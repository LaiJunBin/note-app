import type { Note } from '../types';

/** 沒設定標題時，取內文第一個非空行 */
export function deriveTitle(content: string): string {
  let inFence = false;
  for (const raw of content.split('\n')) {
    // 跳過程式碼區塊（例如 ```mermaid）
    if (/^\s*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const line = raw
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*[-*+>]\s+(\[[ xX]\]\s+)?/, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/[*_`~]/g, '')
      .trim();
    if (line) return line.slice(0, 80);
  }
  return '';
}

export function displayTitle(note: Pick<Note, 'title' | 'content'>, untitled: string): string {
  return note.title.trim() || deriveTitle(note.content) || untitled;
}

const ASSET_REF_RE = /\]\((?:\.\.\/)?assets\/([A-Za-z0-9]+\.[A-Za-z0-9]+)\)/g;

/** 找出筆記引用的附件 ID */
export function assetRefs(content: string): string[] {
  return [...content.matchAll(ASSET_REF_RE)].map((m) => m[1]);
}

export function hasAttachments(content: string): boolean {
  return /\]\((?:\.\.\/)?assets\//.test(content);
}

const WIKI_RE = /\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/g;

export function wikiLinks(content: string): string[] {
  return [...content.matchAll(WIKI_RE)].map((m) => m[1].trim());
}
