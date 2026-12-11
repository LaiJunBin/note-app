import { db } from '../db';
import { deriveTitle } from '../lib/note';
import type { ConflictRow } from '../types';
import { createNote, updateNote } from './notes';

export type ConflictChoice = 'remote' | 'local' | 'both';

/**
 * 解決同步衝突：
 * - remote：保留 GitHub 上的版本（筆記目前的內容），丟掉這台裝置的版本
 * - local：保留這台裝置的版本，覆蓋筆記，下次同步推上 GitHub
 * - both：兩份都保留，這台裝置的版本另存成一篇新筆記（標題加上後綴）
 * 回傳「兩份都保留」時新建立的筆記 ID。
 */
export async function resolveConflict(
  conflict: ConflictRow,
  choice: ConflictChoice,
  copySuffix: string,
): Promise<string | null> {
  const note = await db.notes.get(conflict.noteId);
  const { title, content, category, tags, color, pinned } = conflict.local;
  let createdId: string | null = null;

  if (choice === 'local') {
    if (note) {
      await updateNote(note.id, { title, content, category, tags, color, pinned, deleted: null });
    } else {
      // GitHub 上已經刪掉這篇：用這台裝置的版本重新建立
      createdId = (await createNote({ title, content, category, tags, color, pinned })).id;
    }
  } else if (choice === 'both') {
    const base = title.trim() || deriveTitle(content);
    createdId = (
      await createNote({
        kind: note?.kind ?? 'note',
        title: `${base} ${copySuffix}`.trim(),
        content,
        category,
        tags,
        color,
      })
    ).id;
  }
  await db.conflicts.delete(conflict.id);
  return createdId;
}
