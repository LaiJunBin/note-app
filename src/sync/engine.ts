import type { NoteDB } from '../db';
import { base64ToBytes, base64ToUtf8, blobToBase64, mimeFromExt, utf8ToBase64 } from '../lib/files';
import { idFromPath, notePath, parseNoteFile, serializeNoteFile } from '../lib/frontmatter';
import { newId } from '../lib/id';
import { assetRefs, deriveTitle } from '../lib/note';
import { daysBetween, nowIso } from '../lib/time';
import type { Asset, MetaRow, Note, SyncStateRow } from '../types';
import { GitHubError, type GitHubClient, type NewTreeEntry } from './github';
import { emptyMeta, mergeMeta, parseMeta, serializeMeta } from './meta';

export const TRASH_RETENTION_DAYS = 30;

export interface SyncOptions {
  deviceName: string;
  /** 衝突副本標題後綴，例如「（衝突副本）」 */
  conflictSuffix: string;
  untitled: string;
  now?: () => string;
}

export interface SyncResult {
  pulled: number;
  pushed: number;
  deleted: number;
  /** 產生的衝突副本筆記 ID */
  conflicts: string[];
  commitSha: string | null;
  tokenExpiresAt: string | null;
}

const NOTE_RE = /^(notes|templates)\/[^/]+\.md$/;
const ASSET_RE = /^assets\/[^/]+$/;
const META_PATH = 'meta.json';
const MAX_ATTEMPTS = 4;

class RetrySync extends Error {}

export async function getSyncRow(db: NoteDB): Promise<SyncStateRow> {
  return (
    (await db.sync.get('sync')) ?? {
      key: 'sync',
      lastCommitSha: null,
      lastSyncedAt: null,
      lastError: null,
      tokenExpiresAt: null,
    }
  );
}

async function loadMeta(db: NoteDB): Promise<MetaRow> {
  return (
    (await db.meta.get('meta')) ?? {
      key: 'meta',
      data: emptyMeta(),
      remoteSha: null,
      dirty: 0,
      rev: 0,
    }
  );
}

/** 執行一次完整同步：拉取 → 清理垃圾桶 → 推送。遠端剛好有新 commit 時會自動重試。 */
export async function runSync(
  db: NoteDB,
  client: GitHubClient,
  opts: SyncOptions,
): Promise<SyncResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const result = await syncOnce(db, client, opts);
      await db.sync.put({
        ...(await getSyncRow(db)),
        lastSyncedAt: (opts.now ?? nowIso)(),
        lastError: null,
        tokenExpiresAt: client.tokenExpiresAt,
      });
      return { ...result, tokenExpiresAt: client.tokenExpiresAt };
    } catch (e) {
      lastErr = e;
      if (!(e instanceof RetrySync)) break;
    }
  }
  const message = lastErr instanceof Error ? lastErr.message : String(lastErr);
  await db.sync.put({ ...(await getSyncRow(db)), lastError: message });
  throw lastErr instanceof RetrySync ? new Error('Sync failed: remote keeps changing') : lastErr;
}

async function syncOnce(
  db: NoteDB,
  client: GitHubClient,
  opts: SyncOptions,
): Promise<Omit<SyncResult, 'tokenExpiresAt'>> {
  const now = opts.now ?? nowIso;
  const result = {
    pulled: 0,
    pushed: 0,
    deleted: 0,
    conflicts: [] as string[],
    commitSha: null as string | null,
  };

  let headSha = await client.getRefSha();
  if (!headSha) {
    // 空的 repo：先用 Contents API 建立 meta.json 當作第一個 commit
    const meta = await loadMeta(db);
    await client.createFile(META_PATH, utf8ToBase64(serializeMeta(meta.data)), 'init: Note APP');
    headSha = await client.getRefSha();
    if (!headSha) throw new Error('Failed to initialize repository');
  }
  const baseTreeSha = await client.getCommitTreeSha(headSha);
  const syncRow = await getSyncRow(db);

  if (headSha !== syncRow.lastCommitSha) {
    const tree = await client.getTree(baseTreeSha);
    await pull(
      db,
      client,
      new Map(tree.map((e) => [e.path, { sha: e.sha, size: e.size ?? 0 }])),
      opts,
      result,
    );
    await db.sync.put({ ...(await getSyncRow(db)), lastCommitSha: headSha });
  }

  result.deleted += await purgeExpiredTrash(db, now());

  const commitSha = await push(db, client, headSha, baseTreeSha, opts, result);
  result.commitSha = commitSha ?? headSha;
  return result;
}

// ─────────────────────────────── 拉取 ───────────────────────────────

async function pull(
  db: NoteDB,
  client: GitHubClient,
  remote: Map<string, { sha: string; size: number }>,
  opts: SyncOptions,
  result: { pulled: number; conflicts: string[] },
): Promise<void> {
  const now = opts.now ?? nowIso;
  const localNotes = await db.notes.toArray();
  const byPath = new Map(localNotes.map((n) => [n.path, n]));

  // 1. 筆記與範本
  for (const [path, { sha }] of remote) {
    if (!NOTE_RE.test(path)) continue;
    const before = byPath.get(path);
    if (before && before.remoteSha === sha) continue;

    const text = base64ToUtf8(await client.getBlobBase64(sha));
    const kind = path.startsWith('templates/') ? 'template' : 'note';
    const file = { ...parseNoteFile(text, idFromPath(path)), id: idFromPath(path) };

    // 下載完才開交易，並重新讀取本機資料，避免覆蓋同步期間的新修改
    await db.transaction('rw', db.notes, async () => {
      const local = await db.notes.where('path').equals(path).first();
      const incoming: Note = {
        ...file,
        kind,
        path,
        remoteSha: sha,
        dirty: 0,
        rev: (local?.rev ?? 0) + 1,
      };
      if (!local) {
        await db.notes.put(incoming);
        result.pulled++;
        return;
      }
      if (!local.dirty) {
        await db.notes.put(incoming);
        result.pulled++;
        return;
      }
      // 本機也改過：內容一樣就不算衝突
      if (serializeNoteFile(local) === text) {
        await db.notes.update(local.id, { remoteSha: sha, dirty: 0 });
        return;
      }
      // 衝突：遠端版本保留原 ID，本機版本另存成衝突副本
      const copyId = newId();
      const baseTitle = local.title.trim() || deriveTitle(local.content) || opts.untitled;
      await db.notes.put({
        ...local,
        id: copyId,
        path: notePath(local.kind, copyId),
        title: `${baseTitle} ${opts.conflictSuffix}`,
        updated: now(),
        remoteSha: null,
        dirty: 1,
        rev: 1,
      });
      await db.notes.put(incoming);
      result.pulled++;
      result.conflicts.push(copyId);
    });
  }

  // 2. 遠端已刪除的筆記
  for (const local of localNotes) {
    if (!local.remoteSha || remote.has(local.path)) continue;
    await db.transaction('rw', db.notes, async () => {
      const cur = await db.notes.get(local.id);
      if (!cur) return;
      if (cur.dirty)
        await db.notes.update(cur.id, { remoteSha: null }); // 本機有改：保留，下次推送重新建立
      else await db.notes.delete(cur.id);
    });
  }

  // 3. 附件（檔名是 ULID，內容不會改變；只記錄存在，打開筆記時才下載）
  const localAssets = await db.assets.toArray();
  const assetByPath = new Map(localAssets.map((a) => [a.path, a]));
  for (const [path, { sha, size }] of remote) {
    if (!ASSET_RE.test(path)) continue;
    const local = assetByPath.get(path);
    if (!local) {
      const id = path.slice('assets/'.length);
      const asset: Asset = {
        id,
        path,
        name: id,
        mime: mimeFromExt(id.split('.').pop() ?? ''),
        size,
        blob: null,
        remoteSha: sha,
        dirty: 0,
        created: now(),
      };
      await db.assets.put(asset);
    } else if (local.remoteSha !== sha) {
      await db.assets.update(
        local.id,
        local.dirty ? { remoteSha: sha } : { remoteSha: sha, blob: null },
      );
    }
  }
  for (const local of localAssets) {
    if (local.remoteSha && !remote.has(local.path) && !local.dirty)
      await db.assets.delete(local.id);
  }

  // 4. meta.json：逐項合併
  const remoteMeta = remote.get(META_PATH);
  const metaRow = await loadMeta(db);
  if (remoteMeta && remoteMeta.sha !== metaRow.remoteSha) {
    const remoteData = parseMeta(base64ToUtf8(await client.getBlobBase64(remoteMeta.sha)));
    await db.transaction('rw', db.meta, async () => {
      const cur = await loadMeta(db);
      if (!cur.dirty) {
        await db.meta.put({ ...cur, data: remoteData, remoteSha: remoteMeta.sha, dirty: 0 });
      } else {
        const merged = mergeMeta(cur.data, remoteData);
        const same = serializeMeta(merged) === serializeMeta(remoteData);
        await db.meta.put({ ...cur, data: merged, remoteSha: remoteMeta.sha, dirty: same ? 0 : 1 });
      }
    });
  } else if (!remoteMeta && metaRow.remoteSha) {
    await db.meta.put({ ...metaRow, remoteSha: null, dirty: 1 });
  }

  // 5. 已經不存在於遠端的待刪除項目
  for (const d of await db.pendingDeletes.toArray()) {
    if (!remote.has(d.path)) await db.pendingDeletes.delete(d.path);
  }
}

// ─────────────────────────────── 垃圾桶清理 ───────────────────────────────

/** 刪除在垃圾桶超過 30 天的筆記，以及只被它們引用的附件 */
export async function purgeExpiredTrash(db: NoteDB, now: string): Promise<number> {
  const all = await db.notes.toArray();
  const expired = all.filter(
    (n) => n.deleted && daysBetween(n.deleted, now) > TRASH_RETENTION_DAYS,
  );
  if (!expired.length) return 0;
  const expiredIds = new Set(expired.map((n) => n.id));
  const stillUsed = new Set(
    all.filter((n) => !expiredIds.has(n.id)).flatMap((n) => assetRefs(n.content)),
  );
  const orphanAssets = [...new Set(expired.flatMap((n) => assetRefs(n.content)))].filter(
    (id) => !stillUsed.has(id),
  );

  await db.transaction('rw', db.notes, db.assets, db.pendingDeletes, async () => {
    for (const n of expired) {
      if (n.remoteSha) await db.pendingDeletes.put({ path: n.path });
      await db.notes.delete(n.id);
    }
    for (const id of orphanAssets) {
      const a = await db.assets.get(id);
      if (!a) continue;
      if (a.remoteSha) await db.pendingDeletes.put({ path: a.path });
      await db.assets.delete(id);
    }
  });
  return expired.length;
}

// ─────────────────────────────── 推送 ───────────────────────────────

async function push(
  db: NoteDB,
  client: GitHubClient,
  headSha: string,
  baseTreeSha: string,
  opts: SyncOptions,
  result: { pushed: number },
): Promise<string | null> {
  const notes = await db.notes.where('dirty').equals(1).toArray();
  const assets = (await db.assets.where('dirty').equals(1).toArray()).filter((a) => a.blob);
  const metaRow = await loadMeta(db);
  const metaDirty = metaRow.dirty === 1;
  const deletes = await db.pendingDeletes.toArray();
  if (!notes.length && !assets.length && !metaDirty && !deletes.length) return null;

  const entries: NewTreeEntry[] = [];
  for (const a of assets) {
    const sha = await client.createBlob(await blobToBase64(a.blob!));
    entries.push({ path: a.path, mode: '100644', type: 'blob', sha });
  }
  for (const n of notes) {
    entries.push({ path: n.path, mode: '100644', type: 'blob', content: serializeNoteFile(n) });
  }
  if (metaDirty) {
    entries.push({
      path: META_PATH,
      mode: '100644',
      type: 'blob',
      content: serializeMeta(metaRow.data),
    });
  }
  for (const d of deletes) entries.push({ path: d.path, mode: '100644', type: 'blob', sha: null });

  const parts: string[] = [];
  if (notes.length) parts.push(`${notes.length} note${notes.length > 1 ? 's' : ''}`);
  if (assets.length) parts.push(`${assets.length} asset${assets.length > 1 ? 's' : ''}`);
  if (metaDirty) parts.push('meta');
  if (deletes.length) parts.push(`delete ${deletes.length}`);
  const message = `sync(${opts.deviceName}): ${parts.join(', ')}`;

  const treeSha = await client.createTree(baseTreeSha, entries);
  const commitSha = await client.createCommit(message, treeSha, [headSha]);
  try {
    await client.updateRef(commitSha);
  } catch (e) {
    if (e instanceof GitHubError && (e.status === 422 || e.status === 409)) throw new RetrySync();
    throw e;
  }

  const newTree = new Map((await client.getTree(treeSha)).map((e) => [e.path, e.sha]));

  await db.transaction(
    'rw',
    [db.notes, db.assets, db.meta, db.pendingDeletes, db.sync],
    async () => {
      for (const n of notes) {
        const cur = await db.notes.get(n.id);
        const sha = newTree.get(n.path) ?? null;
        if (!cur) {
          // 同步期間被永久刪除了 → 下次同步刪除遠端檔案
          if (sha) await db.pendingDeletes.put({ path: n.path });
          continue;
        }
        await db.notes.update(n.id, { remoteSha: sha, dirty: cur.rev === n.rev ? 0 : 1 });
      }
      for (const a of assets) {
        if (await db.assets.get(a.id))
          await db.assets.update(a.id, { remoteSha: newTree.get(a.path) ?? null, dirty: 0 });
      }
      if (metaDirty) {
        const cur = await loadMeta(db);
        await db.meta.put({
          ...cur,
          remoteSha: newTree.get(META_PATH) ?? null,
          dirty: cur.rev === metaRow.rev ? 0 : 1,
        });
      }
      for (const d of deletes) await db.pendingDeletes.delete(d.path);
      await db.sync.put({ ...(await getSyncRow(db)), lastCommitSha: commitSha });
    },
  );

  result.pushed = notes.length + assets.length + (metaDirty ? 1 : 0) + deletes.length;
  return commitSha;
}

/** 更換 repo 時重設同步狀態：所有本機資料視為尚未同步，下次同步時與遠端比對（內容相同不會產生衝突副本） */
export async function resetSyncState(db: NoteDB): Promise<void> {
  await db.transaction(
    'rw',
    [db.notes, db.assets, db.meta, db.sync, db.pendingDeletes],
    async () => {
      await db.notes.toCollection().modify({ remoteSha: null, dirty: 1 });
      await db.assets.toCollection().modify((a) => {
        a.remoteSha = null;
        a.dirty = a.blob ? 1 : 0;
      });
      const meta = await loadMeta(db);
      await db.meta.put({ ...meta, remoteSha: null, dirty: 1 });
      await db.pendingDeletes.clear();
      await db.sync.put({
        key: 'sync',
        lastCommitSha: null,
        lastSyncedAt: null,
        lastError: null,
        tokenExpiresAt: null,
      });
    },
  );
}

export async function downloadAsset(client: GitHubClient, asset: Asset): Promise<Blob | null> {
  if (!asset.remoteSha) return null;
  const b64 = await client.getBlobBase64(asset.remoteSha);
  return new Blob([base64ToBytes(b64)], { type: asset.mime });
}
