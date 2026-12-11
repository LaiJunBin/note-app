import { db } from '../db';
import { emitLocalChange } from '../data/changes';
import { getAssetBlob, getAssetUrl } from '../data/assets';
import { loadMetaRow } from '../data/meta';
import { blobToDataUrl, downloadBlob, mimeFromExt } from '../lib/files';
import { idFromPath, notePath, parseNoteFile, serializeNoteFile } from '../lib/frontmatter';
import { newId } from '../lib/id';
import { displayTitle } from '../lib/note';
import { localDay, nowIso } from '../lib/time';
import { renderMarkdown, renderMermaidIn } from '../markdown/render';
import { mergeMeta, parseMeta, serializeMeta } from '../sync/meta';
import type { Note } from '../types';

function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|\n\r]+/g, '_').slice(0, 80) || 'note';
}

export function exportNoteMarkdown(note: Note, untitled: string) {
  downloadBlob(
    new Blob([serializeNoteFile(note)], { type: 'text/markdown;charset=utf-8' }),
    `${safeFilename(displayTitle(note, untitled))}.md`,
  );
}

/** 把渲染結果中的附件圖片換成實際網址（data URL 或 blob URL） */
async function resolveImages(root: HTMLElement, mode: 'blob' | 'data') {
  for (const img of root.querySelectorAll<HTMLImageElement>('img[data-asset]')) {
    const id = img.dataset.asset!;
    if (mode === 'blob') {
      const url = await getAssetUrl(id);
      if (url) img.src = url;
    } else {
      const blob = await getAssetBlob(id);
      if (blob) img.src = await blobToDataUrl(blob);
    }
  }
}

const EXPORT_CSS = `body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang TC','Noto Sans TC',sans-serif;max-width:820px;margin:40px auto;padding:0 20px;line-height:1.7;color:#1f2937}
img{max-width:100%}pre{background:#f6f8fa;padding:12px;border-radius:8px;overflow:auto}code{font-family:ui-monospace,Menlo,monospace}
table{border-collapse:collapse}td,th{border:1px solid #d0d7de;padding:4px 10px}blockquote{border-left:4px solid #d0d7de;margin-left:0;padding-left:14px;color:#57606a}
.meta{color:#6b7280;font-size:13px;margin-bottom:24px}`;

export async function exportNoteHtml(note: Note, untitled: string) {
  const title = displayTitle(note, untitled);
  const container = document.createElement('div');
  container.innerHTML = renderMarkdown(note.content);
  await resolveImages(container, 'data');
  await renderMermaidIn(container, false).catch(() => {});
  const katexCss = [...document.styleSheets]
    .flatMap((s) => {
      try {
        return [...s.cssRules].map((r) => r.cssText).filter((t) => t.includes('.katex'));
      } catch {
        return [];
      }
    })
    .join('\n');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title.replace(/</g, '&lt;')}</title><style>${EXPORT_CSS}\n${katexCss}</style></head><body><h1>${title.replace(/</g, '&lt;')}</h1><div class="meta">${note.created} · ${note.updated}${note.tags.length ? ' · #' + note.tags.join(' #') : ''}</div>${container.innerHTML}</body></html>`;
  downloadBlob(
    new Blob([html], { type: 'text/html;charset=utf-8' }),
    `${safeFilename(title)}.html`,
  );
}

/** 列印（可在列印對話框選「存成 PDF」） */
export async function printNote(note: Note, untitled: string) {
  let root = document.getElementById('print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'print-root';
    document.body.appendChild(root);
  }
  root.className = 'markdown-body';
  root.innerHTML =
    `<h1>${displayTitle(note, untitled).replace(/</g, '&lt;')}</h1>` + renderMarkdown(note.content);
  await resolveImages(root, 'blob');
  await renderMermaidIn(root, false).catch(() => {});
  await Promise.all(
    [...root.querySelectorAll('img')].map((img) =>
      img.complete ? null : new Promise((r) => (img.onload = img.onerror = r)),
    ),
  );
  window.print();
}

/** 匯出全部：與 repo 相同的資料夾結構 */
export async function exportAllZip(): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const notes = await db.notes.toArray();
  for (const n of notes) zip.file(n.path, serializeNoteFile(n));
  for (const a of await db.assets.toArray()) {
    const blob = a.blob ?? (await getAssetBlob(a.id).catch(() => null));
    if (blob) zip.file(a.path, blob);
  }
  const meta = await loadMetaRow();
  zip.file('meta.json', serializeMeta(meta.data));
  const out = await zip.generateAsync({ type: 'blob' });
  downloadBlob(out, `note-app-${localDay(nowIso())}.zip`);
}

async function importNoteText(text: string, path: string | null): Promise<void> {
  const kind = path?.startsWith('templates/') ? 'template' : 'note';
  const fallbackId = path ? idFromPath(path) : newId();
  const file = parseNoteFile(text, fallbackId);
  // 檔名必須是安全的 ID；已存在時改用新 ID，避免覆蓋
  let id = /^[A-Za-z0-9_-]{6,40}$/.test(file.id) ? file.id : newId();
  if (await db.notes.get(id)) id = newId();
  const note: Note = {
    ...file,
    id,
    kind,
    path: notePath(kind, id),
    remoteSha: null,
    dirty: 1,
    rev: 1,
  };
  if (!file.title && !path) note.title = '';
  await db.notes.add(note);
}

/** 匯入 .md 檔或 zip（zip 的結構與 repo 相同） */
export async function importFiles(files: File[]): Promise<number> {
  const { default: JSZip } = await import('jszip');
  let count = 0;
  for (const f of files) {
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    const isZip =
      /\.zip$/i.test(f.name) ||
      (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04);
    if (isZip) {
      const zip = await JSZip.loadAsync(f);
      for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;
        const p = entry.name.replace(/^[^/]+\/(?=(notes|templates|assets)\/|meta\.json$)/, '');
        if (/^(notes|templates)\/[^/]+\.md$/.test(p) || (/\.md$/.test(p) && !p.includes('/'))) {
          await importNoteText(await entry.async('string'), p.includes('/') ? p : null);
          count++;
        } else if (/^assets\/[A-Za-z0-9]+\.[A-Za-z0-9]+$/.test(p)) {
          const id = p.slice(7);
          if (await db.assets.get(id)) continue;
          const ext = id.split('.').pop()!;
          const blob = new Blob([await entry.async('arraybuffer')], { type: mimeFromExt(ext) });
          await db.assets.add({
            id,
            path: p,
            name: id,
            mime: blob.type,
            size: blob.size,
            blob,
            remoteSha: null,
            dirty: 1,
            created: nowIso(),
          });
        } else if (p === 'meta.json') {
          const incoming = parseMeta(await entry.async('string'));
          const row = await loadMetaRow();
          await db.meta.put({
            ...row,
            data: mergeMeta(row.data, incoming),
            dirty: 1,
            rev: row.rev + 1,
          });
        }
      }
    } else if (/\.(md|markdown|txt)$/i.test(f.name)) {
      const text = await f.text();
      const hasFm = text.startsWith('---');
      await importNoteText(
        hasFm
          ? text
          : `---\ntitle: "${f.name.replace(/\.[^.]+$/, '').replace(/"/g, '')}"\n---\n${text}`,
        null,
      );
      count++;
    }
  }
  emitLocalChange();
  return count;
}
