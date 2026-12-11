import type { MetaData } from '../types';

export function emptyMeta(): MetaData {
  return { version: 1, categories: [], tags: [], savedFilters: [] };
}

export function parseMeta(text: string): MetaData {
  try {
    const raw = JSON.parse(text) as Partial<MetaData>;
    return {
      version: 1,
      categories: Array.isArray(raw.categories) ? raw.categories : [],
      tags: Array.isArray(raw.tags) ? raw.tags : [],
      savedFilters: Array.isArray(raw.savedFilters) ? raw.savedFilters : [],
    };
  } catch {
    return emptyMeta();
  }
}

export function serializeMeta(meta: MetaData): string {
  return JSON.stringify(meta, null, 2) + '\n';
}

function mergeBy<T extends { updated: string }>(a: T[], b: T[], key: (x: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of a) map.set(key(item), item);
  for (const item of b) {
    const k = key(item);
    const cur = map.get(k);
    if (!cur || item.updated > cur.updated) map.set(k, item);
  }
  return [...map.values()];
}

/** 逐項合併：每個項目以 updated 較新的為準（刪除用墓碑表示，所以刪除也能合併） */
export function mergeMeta(local: MetaData, remote: MetaData): MetaData {
  return {
    version: 1,
    categories: mergeBy(local.categories, remote.categories, (c) => c.id),
    tags: mergeBy(local.tags, remote.tags, (t) => t.name),
    savedFilters: mergeBy(local.savedFilters, remote.savedFilters, (s) => s.id),
  };
}
