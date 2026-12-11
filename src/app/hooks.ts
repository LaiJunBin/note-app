import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { db } from '../db';
import { liveCategories } from '../data/meta';
import { NoteSearchIndex } from '../search';
import { applyFilters, sortNotes } from '../search/filter';
import { useUI } from '../store/ui';
import type { Note } from '../types';

const EMPTY: Note[] = [];

export function useAllNotes(): Note[] {
  return useLiveQuery(() => db.notes.toArray(), []) ?? EMPTY;
}

export function useNotesLoaded(): boolean {
  return useLiveQuery(() => db.notes.count().then(() => true), []) ?? false;
}

export function useMeta() {
  return useLiveQuery(() => db.meta.get('meta'), [])?.data;
}

export function useCategories() {
  const meta = useMeta();
  return useMemo(() => liveCategories(meta), [meta]);
}

export interface TagStat {
  name: string;
  color: string | null;
  count: number;
}

/** 所有標籤（筆記中使用的 + meta.json 裡設定過顏色的） */
export function useTags(notes: Note[]): TagStat[] {
  const meta = useMeta();
  return useMemo(() => {
    const info = new Map((meta?.tags ?? []).map((t) => [t.name, t]));
    const counts = new Map<string, number>();
    for (const n of notes) {
      if (n.deleted || n.kind !== 'note') continue;
      for (const tag of n.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    for (const t of info.values()) if (!t.deleted && !counts.has(t.name)) counts.set(t.name, 0);
    return [...counts.entries()]
      .map(([name, count]) => ({
        name,
        count,
        color: info.get(name)?.deleted ? null : (info.get(name)?.color ?? null),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [notes, meta]);
}

/** 有待處理衝突的筆記 ID */
export function useConflictNoteIds(): Set<string> {
  const rows = useLiveQuery(() => db.conflicts.toArray(), []);
  return useMemo(() => new Set((rows ?? []).map((r) => r.noteId)), [rows]);
}

export function useTagColors(): Map<string, string | null> {
  const meta = useMeta();
  return useMemo(
    () => new Map((meta?.tags ?? []).filter((t) => !t.deleted).map((t) => [t.name, t.color])),
    [meta],
  );
}

const searchIndex = new NoteSearchIndex();

export function useSearch(notes: Note[]) {
  return useMemo(() => {
    searchIndex.sync(notes);
    return searchIndex;
  }, [notes]);
}

/** 依目前的檢視、搜尋、篩選、排序算出列表要顯示的筆記 */
export function useVisibleNotes() {
  const { t } = useTranslation();
  const notes = useAllNotes();
  const categories = useCategories();
  const index = useSearch(notes);
  const { view, filters, query, sort } = useUI();
  return useMemo(() => {
    let base: Note[];
    if (view === 'trash') base = notes.filter((n) => n.deleted);
    else if (view === 'templates') base = notes.filter((n) => n.kind === 'template' && !n.deleted);
    else base = notes.filter((n) => n.kind === 'note' && !n.deleted);
    let scores: Map<string, number> | undefined;
    if (query.trim()) {
      scores = index.search(query);
      base = base.filter((n) => scores!.has(n.id));
    }
    if (view === 'notes' || view === 'calendar') base = applyFilters(base, filters, categories);
    return { notes: sortNotes(base, sort, t('common.untitled'), scores), all: notes, categories };
  }, [notes, categories, index, view, filters, query, sort, t]);
}
