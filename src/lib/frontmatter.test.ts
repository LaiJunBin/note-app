import { describe, expect, it } from 'vitest';
import { parseNoteFile, serializeNoteFile } from './frontmatter';
import { deriveTitle, assetRefs, wikiLinks } from './note';

describe('frontmatter', () => {
  it('round-trips', () => {
    const n = {
      id: '01ABC',
      title: '週會: "紀錄"',
      content: '# 標題\n\n內容\n',
      category: 'C1',
      tags: ['會議', 'Q1'],
      color: '#4f8cff',
      pinned: true,
      created: '2026-12-11T10:30:00+08:00',
      updated: '2026-12-11T11:02:00+08:00',
      deleted: null,
    };
    const text = serializeNoteFile(n);
    expect(text.startsWith('---\nid: "01ABC"\n')).toBe(true);
    expect(parseNoteFile(text, 'x')).toEqual(n);
  });
  it('handles files without frontmatter', () => {
    const f = parseNoteFile('# Hello\nworld', 'FILEID');
    expect(f.id).toBe('FILEID');
    expect(f.content).toBe('# Hello\nworld');
    expect(f.tags).toEqual([]);
  });
  it('keeps content when frontmatter is broken', () => {
    const f = parseNoteFile('---\n: : [\n---\nbody', 'X');
    expect(f.content).toContain('body');
  });
  it('derives titles and references', () => {
    expect(deriveTitle('\n\n## 會議 **重點**\n內容')).toBe('會議 重點');
    expect(deriveTitle('- [ ] 待辦事項')).toBe('待辦事項');
    expect(deriveTitle('```mermaid\ngraph LR\n```\n說明')).toBe('說明');
    expect(assetRefs('![a](../assets/01A.webp) [b](assets/01B.pdf)')).toEqual([
      '01A.webp',
      '01B.pdf',
    ]);
    expect(wikiLinks('見 [[週會紀錄]] 與 [[讀書|別名]]')).toEqual(['週會紀錄', '讀書']);
  });
});
