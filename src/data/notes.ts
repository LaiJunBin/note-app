import { db } from '../db';
import { newId } from '../lib/id';
import { notePath } from '../lib/frontmatter';
import { nowIso } from '../lib/time';
import type { Note, NoteKind } from '../types';
import { emitLocalChange } from './changes';

export type NotePatch = Partial<
  Pick<Note, 'title' | 'content' | 'category' | 'tags' | 'color' | 'pinned' | 'deleted'>
>;

export async function createNote(init: NotePatch & { kind?: NoteKind } = {}): Promise<Note> {
  const id = newId();
  const kind = init.kind ?? 'note';
  const now = nowIso();
  const note: Note = {
    id,
    kind,
    path: notePath(kind, id),
    title: init.title ?? '',
    content: init.content ?? '',
    category: init.category ?? null,
    tags: init.tags ?? [],
    color: init.color ?? null,
    pinned: init.pinned ?? false,
    created: now,
    updated: now,
    deleted: null,
    remoteSha: null,
    dirty: 1,
    rev: 1,
  };
  await db.notes.add(note);
  emitLocalChange();
  return note;
}

export async function updateNote(id: string, patch: NotePatch): Promise<void> {
  await db.transaction('rw', db.notes, async () => {
    const cur = await db.notes.get(id);
    if (!cur) return;
    const next: Note = { ...cur, ...patch, updated: nowIso(), dirty: 1, rev: cur.rev + 1 };
    if (patch.tags) next.tags = [...new Set(patch.tags.map((t) => t.trim()).filter(Boolean))];
    await db.notes.put(next);
  });
  emitLocalChange();
}

export function trashNote(id: string) {
  return updateNote(id, { deleted: nowIso(), pinned: false });
}

export function restoreNote(id: string) {
  return updateNote(id, { deleted: null });
}

/** 永久刪除：本機移除，已同步過的檔案記錄到 pendingDeletes，下次同步時從 repo 刪除 */
export async function deleteForever(ids: string[]): Promise<void> {
  await db.transaction('rw', db.notes, db.pendingDeletes, db.conflicts, async () => {
    for (const id of ids) {
      // 使用者主動刪除，這篇的衝突也一併移除
      await db.conflicts.where('noteId').equals(id).delete();
      const cur = await db.notes.get(id);
      if (!cur) continue;
      if (cur.remoteSha) await db.pendingDeletes.put({ path: cur.path });
      await db.notes.delete(id);
    }
  });
  emitLocalChange();
}

export async function emptyTrash(): Promise<void> {
  const ids = (await db.notes.filter((n) => !!n.deleted).toArray()).map((n) => n.id);
  await deleteForever(ids);
}

export async function duplicateNote(id: string, kind: NoteKind = 'note'): Promise<Note | null> {
  const cur = await db.notes.get(id);
  if (!cur) return null;
  return createNote({
    kind,
    title: cur.title,
    content: cur.content,
    category: cur.category,
    tags: cur.tags,
    color: cur.color,
  });
}
