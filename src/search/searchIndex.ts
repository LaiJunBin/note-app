import MiniSearch from 'minisearch';
import type { Note } from '../types';
import { isCjk, tokenize, tokenizeQuery } from './tokenizer';

interface Doc {
  id: string;
  title: string;
  tags: string;
  content: string;
}

function createIndex() {
  return new MiniSearch<Doc>({
    fields: ['title', 'tags', 'content'],
    storeFields: [],
    tokenize: (text, field) => (field === undefined ? tokenizeQuery(text) : tokenize(text)),
    processTerm: (t) => t,
    searchOptions: {
      boost: { title: 3, tags: 2 },
      combineWith: 'AND',
      prefix: (term) => !isCjk(term) && term.length > 1,
      fuzzy: (term) => (!isCjk(term) && term.length > 4 ? 0.2 : false),
    },
  });
}

/** 增量維護的全文索引：只重新索引有變更的筆記 */
export class NoteSearchIndex {
  private index = createIndex();
  private versions = new Map<string, string>();

  sync(notes: Note[]): void {
    const seen = new Set<string>();
    for (const n of notes) {
      seen.add(n.id);
      const ver = `${n.updated}|${n.rev}|${n.title.length}|${n.content.length}`;
      if (this.versions.get(n.id) === ver) continue;
      const doc: Doc = { id: n.id, title: n.title, tags: n.tags.join(' '), content: n.content };
      if (this.versions.has(n.id)) this.index.replace(doc);
      else this.index.add(doc);
      this.versions.set(n.id, ver);
    }
    for (const id of [...this.versions.keys()]) {
      if (!seen.has(id)) {
        this.index.discard(id);
        this.versions.delete(id);
      }
    }
  }

  /** 回傳符合的筆記 ID 與分數 */
  search(query: string): Map<string, number> {
    const q = query.trim();
    if (!q) return new Map();
    const results = this.index.search(q);
    return new Map(results.map((r) => [String(r.id), r.score]));
  }
}

/** 產生搜尋結果的摘要（命中位置前後的文字），用 \u0001 / \u0002 標記關鍵字 */
export function snippet(content: string, query: string, radius = 40): string | null {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  // 去掉 Markdown 符號，摘要比較好讀
  const text = content
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}\s|>\s?|[-*+]\s(\[[ xX]\]\s)?|\d+\.\s)/gm, '')
    .replace(/(\*\*|__|~~|`{1,3}|\[\[|\]\])/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ');
  const lower = text.toLowerCase();
  let pos = -1;
  for (const w of words) {
    const i = lower.indexOf(w);
    if (i >= 0 && (pos < 0 || i < pos)) pos = i;
  }
  if (pos < 0) return null;
  const start = Math.max(0, pos - radius);
  const end = Math.min(text.length, pos + radius * 2);
  let out = (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  for (const w of words) {
    const re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    out = out.replace(re, (m) => `\u0001${m}\u0002`);
  }
  return out;
}
