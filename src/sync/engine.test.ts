import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error JS 模組
import { createMockGitHub } from '../../mock-github/core.mjs';
import { NoteDB, db as appDb } from '../db';
import { resolveConflict } from '../data/conflicts';
import { parseNoteFile, serializeNoteFile } from '../lib/frontmatter';
import type { Note } from '../types';
import { runSync, type SyncOptions } from './engine';
import { GitHubClient } from './github';
import { emptyMeta, parseMeta } from './meta';

type Mock = ReturnType<typeof createMockGitHub>;

let mock: Mock;
let dbCounter = 0;

function device(name: string, useAppDb = false) {
  // useAppDb：使用 App 共用的資料庫（資料層函式如 resolveConflict 用的是它）
  const db = useAppDb ? appDb : new NoteDB(`test-${name}-${++dbCounter}`);
  const client = new GitHubClient({
    token: 'test-token',
    owner: 'me',
    repo: 'my-notes',
    branch: 'main',
    apiBase: 'http://mock.local',
  });
  const opts: SyncOptions = { deviceName: name };
  return { db, client, sync: () => runSync(db, client, opts) };
}

let seq = 0;
function makeNote(partial: Partial<Note> = {}): Note {
  const id = partial.id ?? `01TEST${String(++seq).padStart(4, '0')}`;
  return {
    id,
    kind: 'note',
    path: `notes/${id}.md`,
    title: 'Hello',
    content: '內容',
    category: null,
    tags: [],
    color: null,
    pinned: false,
    created: '2026-12-01T10:00:00+08:00',
    updated: '2026-12-01T10:00:00+08:00',
    deleted: null,
    remoteSha: null,
    dirty: 1,
    rev: 1,
    ...partial,
  };
}

async function edit(db: NoteDB, id: string, patch: Partial<Note>) {
  const cur = (await db.notes.get(id))!;
  await db.notes.put({
    ...cur,
    ...patch,
    dirty: 1,
    rev: cur.rev + 1,
    updated: '2026-12-02T10:00:00+08:00',
  });
}

beforeEach(() => {
  mock = createMockGitHub();
  vi.stubGlobal('fetch', mock.fetch);
});

describe('sync engine', () => {
  it('pushes local notes in a single commit and marks them clean', async () => {
    const a = device('mac');
    await a.db.notes.bulkAdd([makeNote({ id: 'N1' }), makeNote({ id: 'N2', title: '第二篇' })]);
    const res = await a.sync();
    expect(res.pushed).toBe(2);
    expect(mock.files()).toEqual(['README.md', 'notes/N1.md', 'notes/N2.md']);
    const file = parseNoteFile(mock.readFile('notes/N2.md'), 'x');
    expect(file.title).toBe('第二篇');
    const n1 = (await a.db.notes.get('N1'))!;
    expect(n1.dirty).toBe(0);
    expect(n1.remoteSha).toMatch(/^[0-9a-f]{40}$/);
    // 沒有變更時不產生新 commit
    const head = mock.head;
    await a.sync();
    expect(mock.head).toBe(head);
  });

  it('pulls notes on another device', async () => {
    const a = device('mac');
    const b = device('iphone');
    await a.db.notes.add(makeNote({ id: 'N1', tags: ['會議'] }));
    await a.sync();
    const res = await b.sync();
    expect(res.pulled).toBe(1);
    const n = (await b.db.notes.get('N1'))!;
    expect(n.tags).toEqual(['會議']);
    expect(n.dirty).toBe(0);
  });

  it('propagates edits both ways', async () => {
    const a = device('mac');
    const b = device('iphone');
    await a.db.notes.add(makeNote({ id: 'N1' }));
    await a.sync();
    await b.sync();
    await edit(b.db, 'N1', { content: '手機改的' });
    await b.sync();
    await a.sync();
    expect((await a.db.notes.get('N1'))!.content).toBe('手機改的');
  });

  async function makeConflict() {
    await appDb.delete();
    await appDb.open();
    const a = device('mac');
    const b = device('iphone', true);
    await a.db.notes.add(makeNote({ id: 'N1', title: '週會', tags: ['會議'] }));
    await a.sync();
    await b.sync();
    await edit(a.db, 'N1', { content: '電腦版' });
    await edit(b.db, 'N1', { content: '手機版', tags: ['會議', '手機'] });
    await a.sync();
    const res = await b.sync();
    return { a, b, res };
  }

  it('keeps the remote version and stores the local version as a conflict (no copy note)', async () => {
    const { b, res } = await makeConflict();
    expect(res.conflicts).toEqual(['N1']);
    expect(await b.db.notes.count()).toBe(1);
    expect((await b.db.notes.get('N1'))!.content).toBe('電腦版');
    const conflicts = await b.db.conflicts.toArray();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].local.content).toBe('手機版');
    expect(conflicts[0].local.tags).toEqual(['會議', '手機']);
    // 沒有多出任何檔案
    expect(mock.files().filter((f: string) => f.startsWith('notes/'))).toEqual(['notes/N1.md']);
  });

  it('resolves a conflict by keeping the remote version', async () => {
    const { b } = await makeConflict();
    const [c] = await b.db.conflicts.toArray();
    await resolveConflict(c, 'remote', '(copy)');
    expect(await b.db.conflicts.count()).toBe(0);
    expect((await b.db.notes.get('N1'))!.content).toBe('電腦版');
    expect((await b.db.notes.get('N1'))!.dirty).toBe(0);
  });

  it('resolves a conflict by keeping the local version and syncs it back', async () => {
    const { a, b } = await makeConflict();
    const [c] = await b.db.conflicts.toArray();
    await resolveConflict(c, 'local', '(copy)');
    await b.sync();
    await a.sync();
    const onA = (await a.db.notes.get('N1'))!;
    expect(onA.content).toBe('手機版');
    expect(onA.tags).toEqual(['會議', '手機']);
    expect(await a.db.notes.count()).toBe(1);
  });

  it('resolves a conflict by keeping both versions', async () => {
    const { a, b } = await makeConflict();
    const [c] = await b.db.conflicts.toArray();
    const copyId = await resolveConflict(c, 'both', '(iPhone)');
    const copy = (await b.db.notes.get(copyId!))!;
    expect(copy.title).toBe('週會 (iPhone)');
    expect(copy.content).toBe('手機版');
    await b.sync();
    await a.sync();
    expect(await a.db.notes.count()).toBe(2);
  });

  it('does not create a conflict when both sides made identical changes', async () => {
    const a = device('mac');
    await a.db.notes.add(makeNote({ id: 'N1' }));
    await a.sync();
    const note = (await a.db.notes.get('N1'))!;
    const edited = { ...note, content: '一樣', updated: '2026-12-03T00:00:00+08:00' };
    mock.commitFiles({ 'notes/N1.md': serializeNoteFile(edited) });
    await a.db.notes.put({ ...edited, dirty: 1, rev: note.rev + 1 });
    const res = await a.sync();
    expect(res.conflicts).toHaveLength(0);
    expect(await a.db.notes.count()).toBe(1);
  });

  it('retries when the remote moves during push', async () => {
    const a = device('mac');
    await a.db.notes.add(makeNote({ id: 'N1' }));
    // 第一次 updateRef 前，另一台裝置推了 commit
    const origFetch = mock.fetch;
    let injected = false;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!injected && init?.method === 'PATCH') {
        injected = true;
        mock.commitFiles({
          'notes/OTHER.md': serializeNoteFile(makeNote({ id: 'OTHER', dirty: 0 })),
        });
      }
      return origFetch(url, init);
    });
    await a.sync();
    expect(mock.files()).toEqual(['README.md', 'notes/N1.md', 'notes/OTHER.md']);
    expect(await a.db.notes.get('OTHER')).toBeTruthy();
  });

  it('propagates permanent deletion and keeps locally edited notes deleted remotely', async () => {
    const a = device('mac');
    const b = device('iphone');
    await a.db.notes.bulkAdd([makeNote({ id: 'N1' }), makeNote({ id: 'N2' })]);
    await a.sync();
    await b.sync();
    // a 永久刪除 N1
    await a.db.pendingDeletes.put({ path: 'notes/N1.md' });
    await a.db.notes.delete('N1');
    // b 同時修改了 N2；b 也修改了 N1（應該保留並重新建立）
    await edit(b.db, 'N1', { content: 'b 修改' });
    await a.sync();
    expect(mock.files()).not.toContain('notes/N1.md');
    await b.sync();
    expect((await b.db.notes.get('N1'))!.content).toBe('b 修改');
    expect(mock.files()).toContain('notes/N1.md');
  });

  it('removes notes deleted remotely when not edited locally', async () => {
    const a = device('mac');
    const b = device('iphone');
    await a.db.notes.add(makeNote({ id: 'N1' }));
    await a.sync();
    await b.sync();
    mock.commitFiles({ 'notes/N1.md': null });
    await b.sync();
    expect(await b.db.notes.get('N1')).toBeUndefined();
  });

  it('purges notes in trash for more than 30 days with their orphan assets', async () => {
    const a = device('mac');
    await a.db.assets.add({
      id: 'IMG1.webp',
      path: 'assets/IMG1.webp',
      name: 'a.webp',
      mime: 'image/webp',
      size: 3,
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }),
      remoteSha: null,
      dirty: 1,
      created: '2026-10-01T00:00:00+08:00',
    });
    await a.db.notes.add(makeNote({ id: 'OLD', content: '![](../assets/IMG1.webp)' }));
    await a.sync();
    expect(mock.files()).toContain('assets/IMG1.webp');
    await edit(a.db, 'OLD', { deleted: '2026-10-01T00:00:00+08:00' });
    const res = await a.sync();
    expect(res.deleted).toBe(1);
    expect(mock.files()).toEqual(
      ['README.md', 'meta.json'].filter((f) => mock.files().includes(f)),
    );
  });

  it('downloads assets lazily on other devices', async () => {
    const a = device('mac');
    const b = device('iphone');
    await a.db.assets.add({
      id: 'IMG1.webp',
      path: 'assets/IMG1.webp',
      name: 'a.webp',
      mime: 'image/webp',
      size: 3,
      blob: new Blob([new Uint8Array([7, 8, 9])], { type: 'image/webp' }),
      remoteSha: null,
      dirty: 1,
      created: '2026-12-01T00:00:00+08:00',
    });
    await a.sync();
    await b.sync();
    const asset = (await b.db.assets.get('IMG1.webp'))!;
    expect(asset.blob).toBeNull();
    const { downloadAsset } = await import('./engine');
    const blob = await downloadAsset(b.client, asset);
    expect([...new Uint8Array(await blob!.arrayBuffer())]).toEqual([7, 8, 9]);
  });

  it('merges meta.json item by item', async () => {
    const a = device('mac');
    const b = device('iphone');
    await a.sync();
    await b.sync();
    const metaA = emptyMeta();
    metaA.categories.push({
      id: 'C1',
      name: '工作',
      parentId: null,
      color: null,
      order: 0,
      updated: '2026-12-01T00:00:00Z',
    });
    await a.db.meta.put({
      key: 'meta',
      data: metaA,
      remoteSha: (await a.db.meta.get('meta'))?.remoteSha ?? null,
      dirty: 1,
      rev: 1,
    });
    const metaB = emptyMeta();
    metaB.tags.push({ name: '會議', color: '#f00', updated: '2026-12-01T00:00:00Z' });
    await b.db.meta.put({
      key: 'meta',
      data: metaB,
      remoteSha: (await b.db.meta.get('meta'))?.remoteSha ?? null,
      dirty: 1,
      rev: 1,
    });
    await a.sync();
    await b.sync();
    await a.sync();
    const remote = parseMeta(mock.readFile('meta.json'));
    expect(remote.categories.map((c) => c.name)).toEqual(['工作']);
    expect(remote.tags.map((t) => t.name)).toEqual(['會議']);
    expect((await a.db.meta.get('meta'))!.data.tags).toHaveLength(1);
  });

  it('initializes an empty repository', async () => {
    mock = createMockGitHub({ empty: true });
    vi.stubGlobal('fetch', mock.fetch);
    const a = device('mac');
    await a.db.notes.add(makeNote({ id: 'N1' }));
    await a.sync();
    expect(mock.files()).toEqual(['meta.json', 'notes/N1.md']);
  });

  it('reads token expiration from response headers', async () => {
    const a = device('mac');
    const res = await a.sync();
    expect(res.tokenExpiresAt).toBe('2027-11-30T16:00:00.000Z');
  });

  it('keeps notes edited during sync dirty', async () => {
    const a = device('mac');
    await a.db.notes.add(makeNote({ id: 'N1' }));
    const origFetch = mock.fetch;
    let edited = false;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!edited && init?.method === 'PATCH') {
        edited = true;
        await edit(a.db, 'N1', { content: '同步中修改' });
      }
      return origFetch(url, init);
    });
    await a.sync();
    expect((await a.db.notes.get('N1'))!.dirty).toBe(1);
    vi.stubGlobal('fetch', origFetch);
    await a.sync();
    expect(parseNoteFile(mock.readFile('notes/N1.md'), 'x').content).toBe('同步中修改');
  });
});
