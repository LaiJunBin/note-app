export type NoteKind = 'note' | 'template';

/** 存在 IndexedDB 裡的筆記 */
export interface Note {
  id: string;
  kind: NoteKind;
  /** repo 中的路徑，例如 notes/01J....md */
  path: string;
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  color: string | null;
  pinned: boolean;
  created: string;
  updated: string;
  /** 移到垃圾桶的時間 */
  deleted: string | null;
  /** 上次同步時遠端的 blob SHA；null = 尚未推送過 */
  remoteSha: string | null;
  /** 1 = 本機有尚未同步的修改（用數字才能建索引） */
  dirty: 0 | 1;
  /** 每次本機修改 +1，用來判斷同步期間是否又被修改 */
  rev: number;
}

export interface Asset {
  id: string; // 例如 01J....webp（含副檔名）
  path: string; // assets/01J....webp
  name: string; // 原始檔名
  mime: string;
  size: number;
  /** null = 遠端有，但還沒下載 */
  blob: Blob | null;
  remoteSha: string | null;
  dirty: 0 | 1;
  created: string;
}

export interface Category {
  id: string;
  name: string;
  parentId: string | null;
  color: string | null;
  order: number;
  updated: string;
  /** 刪除時保留墓碑，讓刪除也能同步 */
  deleted?: string | null;
}

export interface TagInfo {
  name: string;
  color: string | null;
  updated: string;
  deleted?: string | null;
}

export interface NoteFilters {
  categoryId: string | null;
  tags: string[];
  tagMode: 'and' | 'or';
  colors: string[];
  dateField: 'created' | 'updated';
  from: string | null; // YYYY-MM-DD
  to: string | null;
  pinnedOnly: boolean;
  hasAttachments: boolean;
}

export interface SavedFilter {
  id: string;
  name: string;
  query: string;
  filters: NoteFilters;
  updated: string;
  deleted?: string | null;
}

export interface MetaData {
  version: 1;
  categories: Category[];
  tags: TagInfo[];
  savedFilters: SavedFilter[];
}

export interface MetaRow {
  key: 'meta';
  data: MetaData;
  remoteSha: string | null;
  dirty: 0 | 1;
  rev: number;
}

export interface GitHubConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
  /** 進階：API 位址，預設 https://api.github.com（測試時可以指向模擬伺服器） */
  apiBase: string;
}

export interface SyncStateRow {
  key: 'sync';
  lastCommitSha: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  tokenExpiresAt: string | null;
}

export type SortKey = 'updated' | 'created' | 'title';
export type View = 'notes' | 'trash' | 'calendar' | 'templates';

/** 同步衝突：兩台裝置都改了同一篇筆記。筆記本身已更新成 GitHub 上的版本，這裡保存這台裝置的版本，等使用者選擇 */
export interface ConflictRow {
  id: string;
  noteId: string;
  /** 這台裝置在衝突當下的版本 */
  local: Pick<Note, 'title' | 'content' | 'category' | 'tags' | 'color' | 'pinned' | 'updated'>;
  /** 發生衝突的時間 */
  created: string;
}
