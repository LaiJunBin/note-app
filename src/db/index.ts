import Dexie, { type EntityTable } from 'dexie';
import type { Asset, ConflictRow, MetaRow, Note, SyncStateRow } from '../types';

export interface SettingRow {
  key: string;
  value: unknown;
}

export interface PendingDelete {
  path: string;
}

export class NoteDB extends Dexie {
  notes!: EntityTable<Note, 'id'>;
  assets!: EntityTable<Asset, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;
  sync!: EntityTable<SyncStateRow, 'key'>;
  settings!: EntityTable<SettingRow, 'key'>;
  pendingDeletes!: EntityTable<PendingDelete, 'path'>;
  conflicts!: EntityTable<ConflictRow, 'id'>;

  constructor(name = 'note-app') {
    super(name);
    this.version(1).stores({
      notes: 'id, &path, kind, updated, created, dirty, deleted, category, *tags',
      assets: 'id, &path, dirty',
      meta: 'key',
      sync: 'key',
      settings: 'key',
      pendingDeletes: 'path',
    });
    // v2：同步衝突改成讓使用者選擇，不再自動建立衝突副本
    this.version(2).stores({
      conflicts: 'id, noteId',
    });
  }
}

export const db = new NoteDB();

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value });
}
