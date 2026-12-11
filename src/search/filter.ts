import { descendantIds } from '../data/meta';
import { localDay } from '../lib/time';
import { displayTitle, hasAttachments } from '../lib/note';
import type { Category, Note, NoteFilters, SortKey } from '../types';

export function emptyFilters(): NoteFilters {
  return {
    categoryId: null,
    tags: [],
    tagMode: 'and',
    colors: [],
    dateField: 'updated',
    from: null,
    to: null,
    pinnedOnly: false,
    hasAttachments: false,
  };
}

export function activeFilterCount(f: NoteFilters): number {
  return (
    (f.categoryId ? 1 : 0) +
    (f.tags.length ? 1 : 0) +
    (f.colors.length ? 1 : 0) +
    (f.from || f.to ? 1 : 0) +
    (f.pinnedOnly ? 1 : 0) +
    (f.hasAttachments ? 1 : 0)
  );
}

export function applyFilters(notes: Note[], f: NoteFilters, categories: Category[]): Note[] {
  const catIds = f.categoryId
    ? new Set(f.categoryId === '__none__' ? [] : descendantIds(categories, f.categoryId))
    : null;
  return notes.filter((n) => {
    if (catIds) {
      if (f.categoryId === '__none__') {
        if (n.category && categories.some((c) => c.id === n.category && !c.deleted)) return false;
      } else if (!n.category || !catIds.has(n.category)) return false;
    }
    if (f.tags.length) {
      const ok =
        f.tagMode === 'and'
          ? f.tags.every((t) => n.tags.includes(t))
          : f.tags.some((t) => n.tags.includes(t));
      if (!ok) return false;
    }
    if (f.colors.length && (!n.color || !f.colors.includes(n.color))) return false;
    if (f.from || f.to) {
      const day = localDay(n[f.dateField]);
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
    }
    if (f.pinnedOnly && !n.pinned) return false;
    if (f.hasAttachments && !hasAttachments(n.content)) return false;
    return true;
  });
}

export function sortNotes(
  notes: Note[],
  sort: SortKey,
  untitled: string,
  scores?: Map<string, number>,
): Note[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (scores && scores.size) {
      const d = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
      if (d) return d;
    }
    if (sort === 'title')
      return collator.compare(displayTitle(a, untitled), displayTitle(b, untitled));
    return b[sort].localeCompare(a[sort]);
  });
}
