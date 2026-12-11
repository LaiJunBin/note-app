import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** 用符號包住選取文字（再按一次取消） */
export function wrapSelection(view: EditorView, before: string, after = before, placeholder = '') {
  const { state } = view;
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    const outerFrom = range.from - before.length;
    const outerTo = range.to + after.length;
    if (
      outerFrom >= 0 &&
      state.sliceDoc(outerFrom, range.from) === before &&
      state.sliceDoc(range.to, outerTo) === after
    ) {
      return {
        changes: [
          { from: outerFrom, to: range.from, insert: '' },
          { from: range.to, to: outerTo, insert: '' },
        ],
        range: EditorSelection.range(outerFrom, range.to - before.length),
      };
    }
    const inner = text || placeholder;
    return {
      changes: { from: range.from, to: range.to, insert: before + inner + after },
      range: EditorSelection.range(
        range.from + before.length,
        range.from + before.length + inner.length,
      ),
    };
  });
  view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
  view.focus();
}

/** 切換每一行的前綴（標題、清單、引用、待辦） */
export function toggleLinePrefix(
  view: EditorView,
  prefix: string | ((i: number) => string),
  pattern: RegExp,
) {
  const { state } = view;
  const lines = new Set<number>();
  for (const r of state.selection.ranges) {
    for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++)
      lines.add(l);
  }
  const nums = [...lines].sort((a, b) => a - b);
  const allHave = nums.every((n) => pattern.test(state.doc.line(n).text));
  const changes = nums.map((n, i) => {
    const line = state.doc.line(n);
    const m = line.text.match(pattern);
    if (allHave && m) return { from: line.from, to: line.from + m[0].length, insert: '' };
    const p = typeof prefix === 'function' ? prefix(i) : prefix;
    // 已經有其他前綴（例如從清單換成待辦）就取代
    const existing = line.text.match(/^(\s*)(#{1,6}\s|[-*+]\s\[[ xX]\]\s|[-*+]\s|\d+\.\s|>\s)?/);
    const indent = existing?.[1] ?? '';
    const old = existing?.[2] ?? '';
    return {
      from: line.from + indent.length,
      to: line.from + indent.length + old.length,
      insert: p,
    };
  });
  view.dispatch({ changes, userEvent: 'input', scrollIntoView: true });
  view.focus();
}

/** 在游標處插入文字（區塊內容會確保前後有空行） */
export function insertText(view: EditorView, text: string, block = false) {
  const { state } = view;
  const range = state.selection.main;
  let insert = text;
  if (block) {
    const before = state.sliceDoc(Math.max(0, range.from - 2), range.from);
    if (range.from > 0 && !before.endsWith('\n\n'))
      insert = (before.endsWith('\n') ? '\n' : '\n\n') + insert;
    if (!insert.endsWith('\n')) insert += '\n';
  }
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: EditorSelection.cursor(range.from + insert.length),
    scrollIntoView: true,
    userEvent: 'input',
  });
  view.focus();
}

export const commands = {
  bold: (v: EditorView) => wrapSelection(v, '**', '**', 'bold'),
  italic: (v: EditorView) => wrapSelection(v, '*', '*', 'italic'),
  strike: (v: EditorView) => wrapSelection(v, '~~', '~~', 'text'),
  code: (v: EditorView) => wrapSelection(v, '`', '`', 'code'),
  h1: (v: EditorView) => toggleLinePrefix(v, '# ', /^#\s/),
  h2: (v: EditorView) => toggleLinePrefix(v, '## ', /^##\s/),
  h3: (v: EditorView) => toggleLinePrefix(v, '### ', /^###\s/),
  bullet: (v: EditorView) => toggleLinePrefix(v, '- ', /^\s*[-*+]\s(?!\[[ xX]\])/),
  ordered: (v: EditorView) => toggleLinePrefix(v, (i) => `${i + 1}. `, /^\s*\d+\.\s/),
  task: (v: EditorView) => toggleLinePrefix(v, '- [ ] ', /^\s*[-*+]\s\[[ xX]\]\s/),
  quote: (v: EditorView) => toggleLinePrefix(v, '> ', /^\s*>\s/),
  codeBlock: (v: EditorView) => wrapSelection(v, '```\n', '\n```', ''),
  math: (v: EditorView) => wrapSelection(v, '$', '$', 'E=mc^2'),
  link: (v: EditorView, label: string) => {
    const sel = v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to);
    wrapSelection(v, '[', '](https://)', sel ? '' : label);
  },
  wiki: (v: EditorView) => wrapSelection(v, '[[', ']]', ''),
};
