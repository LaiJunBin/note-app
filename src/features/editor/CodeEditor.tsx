import { useEffect, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  keymap,
  drawSelection,
  highlightActiveLine,
  placeholder as cmPlaceholder,
  dropCursor,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { syntaxHighlighting, defaultHighlightStyle, HighlightStyle } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { autocompletion, completionKeymap, type CompletionContext } from '@codemirror/autocomplete';
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark';
import { tags } from '@lezer/highlight';
import { commands } from './commands';

const lightMarkdownStyle = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700', fontSize: '1.3em' },
  { tag: tags.heading2, fontWeight: '700', fontSize: '1.15em' },
  { tag: tags.heading3, fontWeight: '700' },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: '#4f46e5' },
  { tag: tags.url, color: '#6b7280' },
  { tag: tags.monospace, color: '#be185d' },
  { tag: tags.quote, color: '#6b7280', fontStyle: 'italic' },
  { tag: tags.processingInstruction, color: '#9ca3af' },
]);

const darkMarkdownStyle = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700', fontSize: '1.3em', color: '#f3f4f6' },
  { tag: tags.heading2, fontWeight: '700', fontSize: '1.15em', color: '#f3f4f6' },
  {
    tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6],
    fontWeight: '700',
    color: '#f3f4f6',
  },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: '#a5b4fc' },
  { tag: tags.url, color: '#9ca3af' },
  { tag: tags.monospace, color: '#f9a8d4' },
  { tag: tags.quote, color: '#9ca3af', fontStyle: 'italic' },
  { tag: tags.processingInstruction, color: '#6b7280' },
]);

function themeFor(dark: boolean) {
  return [
    EditorView.theme(
      {
        '&': { backgroundColor: 'transparent', color: dark ? '#e5e7eb' : '#111827' },
        '.cm-cursor': { borderLeftColor: dark ? '#e5e7eb' : '#111827' },
        '.cm-activeLine': {
          backgroundColor: dark ? 'rgba(255,255,255,0.04)' : 'rgba(79,70,229,0.04)',
        },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
          backgroundColor: dark
            ? 'rgba(129,140,248,0.35) !important'
            : 'rgba(99,102,241,0.2) !important',
        },
        '.cm-placeholder': { color: dark ? '#6b7280' : '#9ca3af' },
        '.cm-tooltip': {
          backgroundColor: dark ? '#1f2937' : '#fff',
          border: `1px solid ${dark ? '#374151' : '#e5e7eb'}`,
          borderRadius: '8px',
        },
        '.cm-tooltip-autocomplete ul li[aria-selected]': {
          backgroundColor: '#4f46e5',
          color: '#fff',
        },
        '.cm-panels': { backgroundColor: dark ? '#111827' : '#f9fafb', color: 'inherit' },
      },
      { dark },
    ),
    syntaxHighlighting(dark ? darkMarkdownStyle : lightMarkdownStyle),
    syntaxHighlighting(dark ? oneDarkHighlightStyle : defaultHighlightStyle, { fallback: true }),
  ];
}

export interface CodeEditorProps {
  docId: string;
  value: string;
  dark: boolean;
  readOnly?: boolean;
  placeholder?: string;
  isPending: () => boolean;
  onChange: (text: string) => void;
  onReady: (view: EditorView | null) => void;
  onScroll?: () => void;
  onBlur?: () => void;
  onFiles: (files: File[], view: EditorView, pos?: number) => void;
  getWikiTitles: () => string[];
  onSync?: () => void;
}

export function CodeEditor(props: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeComp = useRef(new Compartment());
  const roComp = useRef(new Compartment());
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const wikiSource = (ctx: CompletionContext) => {
      const m = ctx.matchBefore(/\[\[[^\]\n]*$/);
      if (!m) return null;
      return {
        from: m.from + 2,
        options: propsRef.current
          .getWikiTitles()
          .map((title) => ({ label: title, apply: `${title}]]`, type: 'text' })),
        validFor: /^[^\]\n]*$/,
      };
    };
    const state = EditorState.create({
      doc: propsRef.current.value,
      extensions: [
        history(),
        drawSelection(),
        dropCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        autocompletion({ override: [wikiSource], icons: false }),
        cmPlaceholder(propsRef.current.placeholder ?? ''),
        keymap.of([
          { key: 'Mod-b', run: (v) => (commands.bold(v), true) },
          { key: 'Mod-i', run: (v) => (commands.italic(v), true) },
          { key: 'Mod-Shift-x', run: (v) => (commands.strike(v), true) },
          { key: 'Mod-s', run: () => (propsRef.current.onSync?.(), true), preventDefault: true },
          ...completionKeymap,
          ...searchKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        themeComp.current.of(themeFor(propsRef.current.dark)),
        roComp.current.of([
          EditorState.readOnly.of(!!propsRef.current.readOnly),
          EditorView.editable.of(!propsRef.current.readOnly),
        ]),
        EditorView.updateListener.of((u) => {
          // 外部同步造成的變更不算使用者輸入，避免又被標記成未同步
          if (u.docChanged && !u.transactions.some((tr) => tr.isUserEvent('sync'))) {
            propsRef.current.onChange(u.state.doc.toString());
          }
        }),
        EditorView.domEventHandlers({
          paste(event, view) {
            const files = [...(event.clipboardData?.files ?? [])];
            if (!files.length) return false;
            event.preventDefault();
            propsRef.current.onFiles(files, view);
            return true;
          },
          drop(event, view) {
            const files = [...(event.dataTransfer?.files ?? [])];
            if (!files.length) return false;
            event.preventDefault();
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined;
            propsRef.current.onFiles(files, view, pos);
            return true;
          },
          scroll() {
            propsRef.current.onScroll?.();
          },
          blur() {
            propsRef.current.onBlur?.();
          },
        }),
        EditorView.contentAttributes.of({
          'data-testid': 'editor',
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'sentences',
        }),
      ],
    });
    const view = new EditorView({ state, parent: hostRef.current! });
    viewRef.current = view;
    propsRef.current.onReady(view);
    return () => {
      propsRef.current.onReady(null);
      view.destroy();
      viewRef.current = null;
    };
  }, [props.docId]);

  // 外部更新（例如同步拉下新版本）且本機沒有尚未儲存的輸入時，更新編輯器內容
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const cur = view.state.doc.toString();
    if (props.value !== cur && !propsRef.current.isPending()) {
      view.dispatch({
        changes: { from: 0, to: cur.length, insert: props.value },
        userEvent: 'sync',
      });
    }
  }, [props.value]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: themeComp.current.reconfigure(themeFor(props.dark)) });
  }, [props.dark]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: roComp.current.reconfigure([
        EditorState.readOnly.of(!!props.readOnly),
        EditorView.editable.of(!props.readOnly),
      ]),
    });
  }, [props.readOnly]);

  return <div ref={hostRef} className="h-full min-h-0" />;
}
