import { db } from '../db';
import { newId } from '../lib/id';
import { nowIso } from '../lib/time';
import { emptyMeta } from '../sync/meta';
import type { Category, MetaData, MetaRow, NoteFilters, SavedFilter } from '../types';
import { emitLocalChange } from './changes';
import { updateNote } from './notes';

export const MAX_CATEGORY_DEPTH = 3;

export async function loadMetaRow(): Promise<MetaRow> {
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

async function mutateMeta(fn: (data: MetaData) => MetaData): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const row = await loadMetaRow();
    const data = fn(structuredClone(row.data));
    await db.meta.put({ ...row, data, dirty: 1, rev: row.rev + 1 });
  });
  emitLocalChange();
}

export function liveCategories(meta: MetaData | undefined): Category[] {
  return (meta?.categories ?? [])
    .filter((c) => !c.deleted)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export function categoryDepth(cats: Category[], id: string | null): number {
  let depth = 0;
  let cur = cats.find((c) => c.id === id);
  while (cur) {
    depth++;
    const parentId: string | null = cur.parentId;
    cur = parentId ? cats.find((c) => c.id === parentId) : undefined;
  }
  return depth;
}

export function descendantIds(cats: Category[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) {
    for (const c of cats) if (c.parentId === out[i] && !c.deleted) out.push(c.id);
  }
  return out;
}

function subtreeHeight(cats: Category[], id: string): number {
  const kids = cats.filter((c) => c.parentId === id && !c.deleted);
  return 1 + Math.max(0, ...kids.map((k) => subtreeHeight(cats, k.id)));
}

export function categoryPath(cats: Category[], id: string | null): string {
  const names: string[] = [];
  let cur = cats.find((c) => c.id === id);
  while (cur) {
    names.unshift(cur.name);
    const parentId: string | null = cur.parentId;
    cur = parentId ? cats.find((c) => c.id === parentId) : undefined;
  }
  return names.join(' / ');
}

export function canMoveCategory(cats: Category[], id: string, newParent: string | null): boolean {
  if (newParent === id) return false;
  if (newParent && descendantIds(cats, id).includes(newParent)) return false;
  return categoryDepth(cats, newParent) + subtreeHeight(cats, id) <= MAX_CATEGORY_DEPTH;
}

export async function addCategory(name: string, parentId: string | null): Promise<string | null> {
  const row = await loadMetaRow();
  const live = liveCategories(row.data);
  if (categoryDepth(live, parentId) >= MAX_CATEGORY_DEPTH) return null;
  const id = newId();
  await mutateMeta((d) => {
    const siblings = d.categories.filter((c) => c.parentId === parentId && !c.deleted);
    d.categories.push({
      id,
      name: name.trim(),
      parentId,
      color: null,
      order: siblings.length,
      updated: nowIso(),
      deleted: null,
    });
    return d;
  });
  return id;
}

export function updateCategory(
  id: string,
  patch: Partial<Pick<Category, 'name' | 'color' | 'parentId' | 'order'>>,
) {
  return mutateMeta((d) => {
    d.categories = d.categories.map((c) =>
      c.id === id ? { ...c, ...patch, updated: nowIso() } : c,
    );
    return d;
  });
}

export async function moveCategory(id: string, newParent: string | null): Promise<boolean> {
  const row = await loadMetaRow();
  if (!canMoveCategory(liveCategories(row.data), id, newParent)) return false;
  const siblings = row.data.categories.filter(
    (c) => c.parentId === newParent && !c.deleted && c.id !== id,
  );
  await updateCategory(id, { parentId: newParent, order: siblings.length });
  return true;
}

/** 刪除分類（含子分類）；裡面的筆記改成「未分類」 */
export async function deleteCategory(id: string): Promise<void> {
  const row = await loadMetaRow();
  const ids = descendantIds(row.data.categories, id);
  await mutateMeta((d) => {
    const now = nowIso();
    d.categories = d.categories.map((c) =>
      ids.includes(c.id) ? { ...c, deleted: now, updated: now } : c,
    );
    return d;
  });
  const notes = await db.notes.where('category').anyOf(ids).toArray();
  for (const n of notes) await updateNote(n.id, { category: null });
}

export function setTagColor(name: string, color: string | null) {
  return mutateMeta((d) => {
    const now = nowIso();
    const existing = d.tags.find((t) => t.name === name);
    if (existing) Object.assign(existing, { color, updated: now, deleted: null });
    else d.tags.push({ name, color, updated: now, deleted: null });
    return d;
  });
}

export async function renameTag(oldName: string, newName: string): Promise<void> {
  newName = newName.trim();
  if (!newName || newName === oldName) return;
  await mutateMeta((d) => {
    const now = nowIso();
    const old = d.tags.find((t) => t.name === oldName);
    const color = old?.color ?? null;
    if (old) Object.assign(old, { deleted: now, updated: now });
    const target = d.tags.find((t) => t.name === newName);
    if (target)
      Object.assign(target, { deleted: null, updated: now, color: target.color ?? color });
    else d.tags.push({ name: newName, color, updated: now, deleted: null });
    return d;
  });
  const notes = await db.notes.where('tags').equals(oldName).toArray();
  for (const n of notes) {
    await updateNote(n.id, { tags: n.tags.map((t) => (t === oldName ? newName : t)) });
  }
}

export async function deleteTag(name: string): Promise<void> {
  await mutateMeta((d) => {
    const now = nowIso();
    const t = d.tags.find((x) => x.name === name);
    if (t) Object.assign(t, { deleted: now, updated: now });
    else d.tags.push({ name, color: null, updated: now, deleted: now });
    return d;
  });
  const notes = await db.notes.where('tags').equals(name).toArray();
  for (const n of notes) await updateNote(n.id, { tags: n.tags.filter((t) => t !== name) });
}

export async function addSavedFilter(
  name: string,
  query: string,
  filters: NoteFilters,
): Promise<void> {
  await mutateMeta((d) => {
    const f: SavedFilter = { id: newId(), name, query, filters, updated: nowIso(), deleted: null };
    d.savedFilters.push(f);
    return d;
  });
}

export function deleteSavedFilter(id: string) {
  return mutateMeta((d) => {
    const now = nowIso();
    d.savedFilters = d.savedFilters.map((f) =>
      f.id === id ? { ...f, deleted: now, updated: now } : f,
    );
    return d;
  });
}
