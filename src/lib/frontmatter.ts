import YAML from 'yaml';
import type { Note, NoteKind } from '../types';
import { nowIso } from './time';

export type NoteFile = Pick<
  Note,
  | 'id'
  | 'title'
  | 'content'
  | 'category'
  | 'tags'
  | 'color'
  | 'pinned'
  | 'created'
  | 'updated'
  | 'deleted'
>;

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

function str(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return nowIso(v);
  return String(v);
}

/** 解析 repo 裡的 .md 檔。沒有 frontmatter 的檔案（例如在 VS Code 新增的）也能處理。 */
export function parseNoteFile(text: string, fallbackId: string): NoteFile {
  const m = text.match(FM_RE);
  let data: Record<string, unknown> = {};
  let content = text;
  if (m) {
    try {
      const parsed = YAML.parse(m[1]);
      if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
      content = text.slice(m[0].length);
    } catch {
      // frontmatter 壞掉時整份當內文，不丟資料
    }
  }
  const now = nowIso();
  const tags = Array.isArray(data.tags)
    ? data.tags.map((t) => String(t).trim()).filter(Boolean)
    : typeof data.tags === 'string'
      ? data.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];
  return {
    id: str(data.id) ?? fallbackId,
    title: str(data.title) ?? '',
    content,
    category: str(data.category),
    tags: [...new Set(tags)],
    color: str(data.color),
    pinned: data.pinned === true,
    created: str(data.created) ?? now,
    updated: str(data.updated) ?? str(data.created) ?? now,
    deleted: str(data.deleted),
  };
}

export function serializeNoteFile(note: NoteFile): string {
  const data = {
    id: note.id,
    title: note.title,
    category: note.category,
    tags: note.tags,
    color: note.color,
    pinned: note.pinned,
    created: note.created,
    updated: note.updated,
    deleted: note.deleted,
  };
  const yaml = YAML.stringify(data, {
    lineWidth: 0,
    defaultStringType: 'QUOTE_DOUBLE',
    defaultKeyType: 'PLAIN',
  });
  return `---\n${yaml}---\n${note.content}`;
}

export function notePath(kind: NoteKind, id: string): string {
  return `${kind === 'template' ? 'templates' : 'notes'}/${id}.md`;
}

export function idFromPath(path: string): string {
  return path.replace(/^.*\//, '').replace(/\.md$/, '');
}
