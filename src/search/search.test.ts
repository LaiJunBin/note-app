import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import { applyFilters, emptyFilters, sortNotes } from './filter';
import { NoteSearchIndex, snippet } from './searchIndex';
import { tokenize, tokenizeQuery } from './tokenizer';

function note(id: string, p: Partial<Note> = {}): Note {
  return {
    id,
    kind: 'note',
    path: `notes/${id}.md`,
    title: '',
    content: '',
    category: null,
    tags: [],
    color: null,
    pinned: false,
    created: '2026-12-01T10:00:00+08:00',
    updated: '2026-12-01T10:00:00+08:00',
    deleted: null,
    remoteSha: null,
    dirty: 0,
    rev: 1,
    ...p,
  };
}

describe('tokenizer', () => {
  it('splits CJK into unigrams and bigrams', () => {
    expect(tokenize('會議紀錄')).toEqual(['會', '議', '紀', '錄', '會議', '議紀', '紀錄']);
  });
  it('keeps latin words and lowercases', () => {
    expect(tokenize('Hello React 19 會議')).toEqual(['hello', 'react', '19', '會', '議', '會議']);
  });
  it('query uses bigrams only for CJK', () => {
    expect(tokenizeQuery('會議紀錄')).toEqual(['會議', '議紀', '紀錄']);
    expect(tokenizeQuery('會')).toEqual(['會']);
  });
});

describe('search index', () => {
  const notes = [
    note('A', { title: '週會紀錄', content: '討論預算與時程' }),
    note('B', { title: '讀書筆記', content: '會議中提到的 TypeScript 技巧' }),
    note('C', { title: '旅行', content: '京都 行程', tags: ['旅遊'] }),
  ];
  const idx = new NoteSearchIndex();
  idx.sync(notes);

  it('finds Chinese phrases precisely', () => {
    expect([...idx.search('預算').keys()]).toEqual(['A']);
    expect([...idx.search('紀錄').keys()]).toEqual(['A']);
  });
  it('does not match scattered characters', () => {
    // 「會議」只出現在 B 的內文；A 的標題是「週會」不含「會議」
    expect([...idx.search('會議').keys()]).toEqual(['B']);
  });
  it('supports latin prefix and tags', () => {
    expect([...idx.search('types').keys()]).toEqual(['B']);
    expect([...idx.search('旅遊').keys()]).toEqual(['C']);
  });
  it('updates incrementally', () => {
    idx.sync([
      ...notes.slice(0, 2),
      { ...notes[2], content: '大阪', updated: '2026-12-02T00:00:00+08:00' },
    ]);
    expect(idx.search('京都').size).toBe(0);
    expect([...idx.search('大阪').keys()]).toEqual(['C']);
    idx.sync(notes.slice(0, 1));
    expect(idx.search('大阪').size).toBe(0);
  });
  it('builds highlighted snippets', () => {
    expect(snippet('今天討論預算與時程', '預算')).toBe('今天討論\u0001預算\u0002與時程');
  });
});

describe('filters', () => {
  const cats = [
    { id: 'W', name: '工作', parentId: null, color: null, order: 0, updated: '' },
    { id: 'M', name: '會議', parentId: 'W', color: null, order: 0, updated: '' },
  ];
  const notes = [
    note('1', { category: 'M', tags: ['a', 'b'], color: '#f00', pinned: true }),
    note('2', { category: 'W', tags: ['a'], updated: '2026-12-10T10:00:00+08:00' }),
    note('3', { tags: ['b'], content: '![](../assets/x.webp)' }),
  ];
  it('includes sub-categories', () => {
    expect(
      applyFilters(notes, { ...emptyFilters(), categoryId: 'W' }, cats).map((n) => n.id),
    ).toEqual(['1', '2']);
    expect(
      applyFilters(notes, { ...emptyFilters(), categoryId: '__none__' }, cats).map((n) => n.id),
    ).toEqual(['3']);
  });
  it('supports tag AND / OR', () => {
    expect(
      applyFilters(notes, { ...emptyFilters(), tags: ['a', 'b'] }, cats).map((n) => n.id),
    ).toEqual(['1']);
    expect(
      applyFilters(notes, { ...emptyFilters(), tags: ['a', 'b'], tagMode: 'or' }, cats),
    ).toHaveLength(3);
  });
  it('filters by color, date, pinned, attachments', () => {
    expect(
      applyFilters(notes, { ...emptyFilters(), colors: ['#f00'] }, cats).map((n) => n.id),
    ).toEqual(['1']);
    expect(
      applyFilters(notes, { ...emptyFilters(), from: '2026-12-05' }, cats).map((n) => n.id),
    ).toEqual(['2']);
    expect(
      applyFilters(notes, { ...emptyFilters(), pinnedOnly: true }, cats).map((n) => n.id),
    ).toEqual(['1']);
    expect(
      applyFilters(notes, { ...emptyFilters(), hasAttachments: true }, cats).map((n) => n.id),
    ).toEqual(['3']);
  });
  it('sorts pinned first', () => {
    expect(sortNotes(notes, 'updated', 'x').map((n) => n.id)).toEqual(['1', '2', '3']);
  });
});

describe('snippet', () => {
  it('strips markdown syntax', () => {
    expect(snippet('# 標題\n**重點**：預算 [連結](http://x) | 表格 |', '預算')).toBe(
      '標題 重點：\u0001預算\u0002 連結 表格 ',
    );
  });
});
