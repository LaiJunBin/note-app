import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { EditorView } from '@codemirror/view';
import {
  ArrowLeft,
  Bold,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Code,
  Copy,
  Download,
  FileCode2,
  FileStack,
  GitCompareArrows,
  Heading1,
  Heading2,
  Heading3,
  History,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  MoreHorizontal,
  Paperclip,
  Pin,
  Printer,
  Quote,
  RotateCcw,
  Sigma,
  SquareCode,
  Strikethrough,
  Table,
  Trash2,
  Workflow,
  Link as LinkIcon,
  Camera,
} from 'lucide-react';
import { useAllNotes, useConflictNoteIds, useTags } from '../../app/hooks';
import { addAttachment, AttachmentTooLargeError } from '../../data/assets';
import { registerFlusher } from '../../data/changes';
import {
  createNote,
  deleteForever,
  duplicateNote,
  restoreNote,
  trashNote,
  updateNote,
} from '../../data/notes';
import { displayTitle, wikiLinks } from '../../lib/note';
import { formatDateTime } from '../../lib/time';
import { syncNow } from '../../sync/controller';
import { askConfirm } from '../../store/dialog';
import { toast } from '../../store/toast';
import { isDark, useUI } from '../../store/ui';
import type { Note } from '../../types';
import {
  ColorDot,
  ColorPicker,
  IconButton,
  MenuItem,
  MenuSeparator,
  Popover,
  Segmented,
  cx,
} from '../../components/ui';
import { exportNoteHtml, exportNoteMarkdown, printNote } from '../exportImport';
import { CodeEditor } from './CodeEditor';
import { commands, insertText } from './commands';
import { CategorySelect, TagInput } from './NoteMetaBar';
import { Preview } from './Preview';

const SAVE_DELAY = 600;

function subscribeMedia(cb: () => void) {
  const mq = matchMedia('(max-width: 767px)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
export function useIsMobile() {
  return useSyncExternalStore(subscribeMedia, () => matchMedia('(max-width: 767px)').matches);
}

function subscribeScheme(cb: () => void) {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
export function useDark() {
  const theme = useUI((s) => s.theme);
  useSyncExternalStore(subscribeScheme, () => matchMedia('(prefers-color-scheme: dark)').matches);
  return isDark(theme);
}

// ───────────── 捲動同步 ─────────────

interface Anchor {
  line: number;
  top: number;
}

function previewAnchors(preview: HTMLElement): Anchor[] {
  const base = preview.getBoundingClientRect().top - preview.scrollTop;
  const out: Anchor[] = [{ line: 0, top: 0 }];
  for (const el of preview.querySelectorAll<HTMLElement>('[data-line]')) {
    const line = Number(el.dataset.line);
    const top = el.getBoundingClientRect().top - base;
    if (!Number.isNaN(line)) out.push({ line, top });
  }
  out.sort((a, b) => a.line - b.line || a.top - b.top);
  // 只保留位置單調遞增的錨點
  const mono: Anchor[] = [];
  for (const a of out)
    if (!mono.length || (a.line > mono[mono.length - 1].line && a.top >= mono[mono.length - 1].top))
      mono.push(a);
  return mono;
}

function editorTopLine(view: EditorView): number {
  const top = view.scrollDOM.scrollTop;
  const block = view.lineBlockAtHeight(top - view.documentPadding.top);
  const line = view.state.doc.lineAt(block.from).number - 1;
  const frac = block.height
    ? Math.min(1, Math.max(0, (top - view.documentPadding.top - block.top) / block.height))
    : 0;
  return line + frac;
}

function editorScrollForLine(view: EditorView, line: number): number {
  const total = view.state.doc.lines;
  const n = Math.min(total, Math.floor(line) + 1);
  const block = view.lineBlockAt(view.state.doc.line(n).from);
  return block.top + (line - Math.floor(line)) * block.height + view.documentPadding.top;
}

function interpolate(
  anchors: Anchor[],
  value: number,
  from: 'line' | 'top',
  to: 'line' | 'top',
): number {
  let prev = anchors[0];
  let next: Anchor | undefined;
  for (const a of anchors) {
    if (a[from] <= value) prev = a;
    else {
      next = a;
      break;
    }
  }
  if (!next) return prev[to] + (to === 'top' ? 0 : 0);
  const span = next[from] - prev[from];
  const ratio = span ? (value - prev[from]) / span : 0;
  return prev[to] + ratio * (next[to] - prev[to]);
}

// ───────────── 工具列 ─────────────

function Toolbar({
  view,
  onImage,
  onAttach,
  mobile,
}: {
  view: EditorView | null;
  onImage: () => void;
  onAttach: () => void;
  mobile: boolean;
}) {
  const { t } = useTranslation();
  const run = (fn: (v: EditorView) => void) => () => view && fn(view);
  const btn = (key: string, label: string, icon: React.ReactNode, onClick: () => void) => (
    <IconButton
      key={key}
      label={label}
      onClick={onClick}
      onMouseDown={(e) => e.preventDefault()}
      className="h-7 min-w-7 shrink-0"
    >
      {icon}
    </IconButton>
  );
  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
      data-testid="toolbar"
    >
      {mobile && btn('camera', t('editor.camera'), <Camera size={15} />, onImage)}
      {btn('bold', t('editor.bold'), <Bold size={15} />, run(commands.bold))}
      {btn('italic', t('editor.italic'), <Italic size={15} />, run(commands.italic))}
      {btn('strike', t('editor.strike'), <Strikethrough size={15} />, run(commands.strike))}
      <span className="mx-1 h-4 w-px shrink-0 bg-gray-200 dark:bg-gray-700" />
      {btn('h1', t('editor.heading1'), <Heading1 size={15} />, run(commands.h1))}
      {btn('h2', t('editor.heading2'), <Heading2 size={15} />, run(commands.h2))}
      {btn('h3', t('editor.heading3'), <Heading3 size={15} />, run(commands.h3))}
      <span className="mx-1 h-4 w-px shrink-0 bg-gray-200 dark:bg-gray-700" />
      {btn('ul', t('editor.bulletList'), <List size={15} />, run(commands.bullet))}
      {btn('ol', t('editor.orderedList'), <ListOrdered size={15} />, run(commands.ordered))}
      {btn('task', t('editor.taskList'), <CheckSquare size={15} />, run(commands.task))}
      {btn('quote', t('editor.quote'), <Quote size={15} />, run(commands.quote))}
      <span className="mx-1 h-4 w-px shrink-0 bg-gray-200 dark:bg-gray-700" />
      {btn('code', t('editor.code'), <Code size={15} />, run(commands.code))}
      {btn('codeblock', t('editor.codeBlock'), <SquareCode size={15} />, run(commands.codeBlock))}
      {btn(
        'table',
        t('editor.table'),
        <Table size={15} />,
        run((v) => insertText(v, t('editor.tableTemplate'), true)),
      )}
      {btn(
        'link',
        t('editor.link'),
        <Link2 size={15} />,
        run((v) => commands.link(v, t('editor.linkText'))),
      )}
      {btn('wiki', t('editor.wikiLink'), <LinkIcon size={15} />, run(commands.wiki))}
      {btn('math', t('editor.math'), <Sigma size={15} />, run(commands.math))}
      {btn(
        'mermaid',
        t('editor.mermaid'),
        <Workflow size={15} />,
        run((v) =>
          insertText(
            v,
            '```mermaid\ngraph LR\n  A[開始] --> B{判斷}\n  B -->|是| C[結果]\n```',
            true,
          ),
        ),
      )}
      <span className="mx-1 h-4 w-px shrink-0 bg-gray-200 dark:bg-gray-700" />
      {!mobile && btn('image', t('editor.image'), <ImagePlus size={15} />, onImage)}
      {btn('attach', t('editor.attach'), <Paperclip size={15} />, onAttach)}
    </div>
  );
}

// ───────────── 主元件 ─────────────

export function EditorPane({ note }: { note: Note }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const ui = useUI();
  const mobile = useIsMobile();
  const dark = useDark();
  const allNotes = useAllNotes();
  const allTags = useTags(allNotes).map((x) => x.name);
  const readOnly = !!note.deleted;
  const hasConflict = useConflictNoteIds().has(note.id);

  const [view, setView] = useState<EditorView | null>(null);
  const [draft, setDraft] = useState(note.content);
  const [title, setTitle] = useState(note.title);
  const [showBacklinks, setShowBacklinks] = useState(false);
  const pending = useRef<{ id: string; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const previewRef = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleFocused = useRef(false);
  const scrollLock = useRef<{ source: 'editor' | 'preview'; until: number } | null>(null);
  const anchorsCache = useRef<Anchor[] | null>(null);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const p = pending.current;
    pending.current = null;
    if (p) await updateNote(p.id, { content: p.text });
  }, []);

  useEffect(() => registerFlusher(flush), [flush]);

  // 切換筆記或離開時儲存
  useEffect(() => {
    setDraft(note.content);
    setTitle(note.title);
    return () => void flush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  // 外部更新（同步）時更新草稿與標題
  useEffect(() => {
    if (!pending.current) setDraft(note.content);
  }, [note.content]);
  useEffect(() => {
    if (!titleFocused.current) setTitle(note.title);
  }, [note.title]);

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && void flush();
    const onPageHide = () => void flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flush]);

  const onChange = useCallback(
    (text: string) => {
      pending.current = { id: note.id, text };
      setDraft(text);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY);
    },
    [note.id, flush],
  );

  const deferredDraft = useDeferredValue(draft);

  const effectiveMode = mobile ? ui.mobileTab : readOnly ? 'preview' : ui.editorMode;
  const showEditor = effectiveMode === 'edit' || effectiveMode === 'split';
  const showPreview = effectiveMode === 'preview' || effectiveMode === 'split';

  // 編輯器從隱藏（display: none）變回可見時，CodeMirror 需要重新量測行高
  useEffect(() => {
    if (showEditor) view?.requestMeasure();
  }, [showEditor, effectiveMode, view]);

  const onFiles = useCallback(
    async (files: File[], v: EditorView | null, pos?: number) => {
      const target = v ?? view;
      if (!target) return;
      if (pos !== undefined) target.dispatch({ selection: { anchor: pos } });
      const parts: string[] = [];
      for (const f of files) {
        try {
          const { markdown } = await addAttachment(f);
          parts.push(markdown);
        } catch (e) {
          toast(
            e instanceof AttachmentTooLargeError
              ? t('editor.tooLarge', { name: f.name })
              : t('editor.attachFailed', { name: f.name }),
            { kind: 'error' },
          );
        }
      }
      if (parts.length) insertText(target, parts.join('\n'), false);
    },
    [view, t],
  );

  const toggleTask = useCallback(
    (line: number) => {
      if (readOnly) return;
      const lines = draft.split('\n');
      if (!lines[line]) return;
      lines[line] = lines[line].replace(/\[( |x|X)\]/, (_m, c: string) =>
        c === ' ' ? '[x]' : '[ ]',
      );
      const text = lines.join('\n');
      if (view) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      } else {
        onChange(text);
      }
    },
    [draft, view, onChange, readOnly],
  );

  const openWiki = useCallback(
    async (target: string) => {
      const lower = target.toLowerCase();
      const found = allNotes.find(
        (n) => !n.deleted && n.kind === 'note' && displayTitle(n, '').toLowerCase() === lower,
      );
      if (found) return navigate(`/note/${found.id}`);
      if (await askConfirm(t('note.wikiCreate', { title: target }))) {
        const created = await createNote({ title: target, content: '' });
        navigate(`/note/${created.id}`);
      }
    },
    [allNotes, navigate, t],
  );

  const getWikiTitles = useCallback(
    () => [
      ...new Set(
        allNotes
          .filter((n) => !n.deleted && n.kind === 'note' && n.id !== note.id)
          .map((n) => displayTitle(n, ''))
          .filter(Boolean),
      ),
    ],
    [allNotes, note.id],
  );

  const myTitle = displayTitle(note, '');
  const backlinks = useMemo(
    () =>
      myTitle
        ? allNotes.filter(
            (n) =>
              n.id !== note.id &&
              !n.deleted &&
              wikiLinks(n.content).some((l) => l.toLowerCase() === myTitle.toLowerCase()),
          )
        : [],
    [allNotes, note.id, myTitle],
  );

  // 捲動同步
  const onEditorScroll = useCallback(() => {
    if (effectiveMode !== 'split' || !view || !previewRef.current) return;
    const lock = scrollLock.current;
    if (lock && lock.source === 'preview' && Date.now() < lock.until) return;
    anchorsCache.current ??= previewAnchors(previewRef.current);
    const top = interpolate(anchorsCache.current, editorTopLine(view), 'line', 'top');
    scrollLock.current = { source: 'editor', until: Date.now() + 120 };
    previewRef.current.scrollTop = top;
  }, [effectiveMode, view]);

  const onPreviewScroll = useCallback(() => {
    if (effectiveMode !== 'split' || !view || !previewRef.current) return;
    const lock = scrollLock.current;
    if (lock && lock.source === 'editor' && Date.now() < lock.until) return;
    anchorsCache.current ??= previewAnchors(previewRef.current);
    const line = interpolate(anchorsCache.current, previewRef.current.scrollTop, 'top', 'line');
    scrollLock.current = { source: 'preview', until: Date.now() + 120 };
    view.scrollDOM.scrollTop = editorScrollForLine(view, line);
  }, [effectiveMode, view]);

  const invalidateAnchors = useCallback(() => {
    anchorsCache.current = null;
  }, []);
  useEffect(() => {
    window.addEventListener('resize', invalidateAnchors);
    return () => window.removeEventListener('resize', invalidateAnchors);
  }, [invalidateAnchors]);

  const untitled = t('common.untitled');

  return (
    <div className="flex h-full min-w-0 flex-col" data-testid="editor-pane">
      {/* 標題列 */}
      <div className="safe-top border-b border-gray-200 dark:border-gray-800">
        <div className="flex items-center gap-1 px-2 pt-2 md:px-4">
          <IconButton
            label={t('common.back')}
            className="md:hidden"
            onClick={() => (void flush(), navigate('/'))}
            data-testid="back"
          >
            <ArrowLeft size={18} />
          </IconButton>
          {note.color && <ColorDot color={note.color} size={10} className="mx-1" />}
          <input
            value={title}
            readOnly={readOnly}
            data-testid="title-input"
            onFocus={() => (titleFocused.current = true)}
            onBlur={() => (titleFocused.current = false)}
            onChange={(e) => {
              setTitle(e.target.value);
              void updateNote(note.id, { title: e.target.value });
            }}
            placeholder={t('note.titlePlaceholder')}
            className="min-w-0 flex-1 bg-transparent py-1 text-lg font-semibold outline-none placeholder:font-normal placeholder:text-gray-400 md:text-xl"
          />
          {note.kind === 'template' && (
            <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[11px] text-violet-700 dark:bg-violet-900 dark:text-violet-200">
              {t('note.templateBadge')}
            </span>
          )}
          {!readOnly && (
            <>
              <IconButton
                label={note.pinned ? t('note.unpin') : t('note.pin')}
                active={note.pinned}
                data-testid="pin-toggle"
                onClick={() => void updateNote(note.id, { pinned: !note.pinned })}
              >
                <Pin size={16} className={note.pinned ? 'fill-amber-400 text-amber-500' : ''} />
              </IconButton>
              <Popover
                align="right"
                trigger={({ toggle }) => (
                  <IconButton label={t('common.color')} onClick={toggle} data-testid="note-color">
                    <ColorDot color={note.color ?? null} size={14} />
                  </IconButton>
                )}
              >
                {() => (
                  <ColorPicker
                    value={note.color}
                    onChange={(c) => void updateNote(note.id, { color: c })}
                  />
                )}
              </Popover>
            </>
          )}
          <Popover
            align="right"
            trigger={({ toggle }) => (
              <IconButton label={t('common.more')} onClick={toggle} data-testid="note-menu">
                <MoreHorizontal size={18} />
              </IconButton>
            )}
          >
            {(close) => (
              <>
                {readOnly ? (
                  <>
                    <MenuItem
                      icon={<RotateCcw size={14} />}
                      onClick={() => (close(), void restoreNote(note.id))}
                    >
                      {t('note.restore')}
                    </MenuItem>
                    <MenuItem
                      danger
                      icon={<Trash2 size={14} />}
                      onClick={async () => {
                        close();
                        if (await askConfirm(t('note.confirmDeleteForever'), true)) {
                          await deleteForever([note.id]);
                          navigate('/');
                        }
                      }}
                    >
                      {t('note.deleteForever')}
                    </MenuItem>
                  </>
                ) : (
                  <>
                    <MenuItem
                      icon={<History size={14} />}
                      onClick={() => (close(), void flush(), ui.set({ historyNoteId: note.id }))}
                    >
                      {t('note.history')}
                    </MenuItem>
                    <MenuItem
                      icon={<Copy size={14} />}
                      onClick={async () => {
                        close();
                        await flush();
                        const copy = await duplicateNote(note.id, note.kind);
                        if (copy) navigate(`/note/${copy.id}`);
                      }}
                    >
                      {t('note.duplicate')}
                    </MenuItem>
                    {note.kind === 'note' && (
                      <MenuItem
                        icon={<FileStack size={14} />}
                        onClick={async () => {
                          close();
                          await flush();
                          await duplicateNote(note.id, 'template');
                          toast(t('note.saveAsTemplate') + ' ✓', { kind: 'success' });
                        }}
                      >
                        {t('note.saveAsTemplate')}
                      </MenuItem>
                    )}
                    <MenuSeparator />
                    <MenuItem
                      icon={<Download size={14} />}
                      onClick={() => (
                        close(),
                        void flush(),
                        exportNoteMarkdown({ ...note, content: draft, title }, untitled)
                      )}
                    >
                      {t('note.exportMd')}
                    </MenuItem>
                    <MenuItem
                      icon={<FileCode2 size={14} />}
                      onClick={() => (
                        close(),
                        void exportNoteHtml({ ...note, content: draft, title }, untitled)
                      )}
                    >
                      {t('note.exportHtml')}
                    </MenuItem>
                    <MenuItem
                      icon={<Printer size={14} />}
                      onClick={() => (
                        close(),
                        void printNote({ ...note, content: draft, title }, untitled)
                      )}
                    >
                      {t('note.print')}
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem
                      danger
                      icon={<Trash2 size={14} />}
                      onClick={async () => {
                        close();
                        await flush();
                        await trashNote(note.id);
                        navigate('/');
                        toast(t('note.trashed'), {
                          action: {
                            label: t('note.undo'),
                            run: () =>
                              void restoreNote(note.id).then(() => navigate(`/note/${note.id}`)),
                          },
                        });
                      }}
                    >
                      {t('note.moveToTrash')}
                    </MenuItem>
                  </>
                )}
              </>
            )}
          </Popover>
        </div>

        {/* 分類與標籤 */}
        {note.kind === 'note' && (
          <div className="flex flex-wrap items-center gap-1 px-3 pb-1.5 md:px-5">
            <CategorySelect note={note} disabled={readOnly} />
            <span className="h-4 w-px bg-gray-200 dark:bg-gray-700" />
            <TagInput note={note} allTags={allTags} disabled={readOnly} />
          </div>
        )}

        {/* 模式切換與工具列 */}
        <div className="flex items-center gap-2 border-t border-gray-100 px-2 py-1 md:px-4 dark:border-gray-800">
          {mobile ? (
            <Segmented
              size="sm"
              value={ui.mobileTab}
              onChange={(v) => ui.setMobileTab(v)}
              options={[
                { value: 'edit', label: t('editor.edit') },
                { value: 'preview', label: t('editor.preview') },
              ]}
            />
          ) : (
            !readOnly && (
              <Segmented
                size="sm"
                value={ui.editorMode}
                onChange={(v) => ui.setEditorMode(v)}
                options={[
                  { value: 'edit', label: t('editor.edit'), title: '⌘/' },
                  { value: 'split', label: t('editor.split'), title: '⌘/' },
                  { value: 'preview', label: t('editor.preview'), title: '⌘/' },
                ]}
              />
            )
          )}
          {showEditor && !readOnly && (
            <Toolbar
              view={view}
              mobile={mobile}
              onImage={() => imageInput.current?.click()}
              onAttach={() => fileInput.current?.click()}
            />
          )}
        </div>
      </div>

      {hasConflict && (
        <div
          className="flex items-center gap-3 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
          data-testid="conflict-banner"
        >
          <GitCompareArrows size={15} className="shrink-0" />
          <span className="flex-1">{t('conflict.banner')}</span>
          <button
            type="button"
            className="shrink-0 font-medium underline"
            onClick={() => (void flush(), ui.set({ conflictNoteId: note.id }))}
            data-testid="open-conflict"
          >
            {t('conflict.review')}
          </button>
        </div>
      )}

      {readOnly && (
        <div className="flex items-center gap-3 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <Trash2 size={15} />
          <span className="flex-1">{t('note.inTrash')}</span>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => void restoreNote(note.id)}
            data-testid="restore-note"
          >
            {t('note.restore')}
          </button>
        </div>
      )}

      {/* 編輯區 / 預覽區 */}
      <div
        className={cx('min-h-0 flex-1', effectiveMode === 'split' ? 'grid grid-cols-2' : 'flex')}
      >
        <div
          className={cx(
            'min-h-0 min-w-0',
            showEditor ? 'flex-1' : 'hidden',
            effectiveMode === 'split' && 'border-r border-gray-200 dark:border-gray-800',
          )}
        >
          <CodeEditor
            docId={note.id}
            value={note.content}
            dark={dark}
            readOnly={readOnly}
            placeholder={t('editor.placeholder')}
            isPending={() => pending.current !== null}
            onChange={onChange}
            onReady={setView}
            onScroll={onEditorScroll}
            onBlur={() => void flush()}
            onFiles={(files, v, pos) => void onFiles(files, v, pos)}
            getWikiTitles={getWikiTitles}
            onSync={() => void syncNow()}
          />
        </div>
        {showPreview && (
          <Preview
            ref={previewRef}
            content={deferredDraft}
            dark={dark}
            onToggleTask={toggleTask}
            onWikiLink={(title) => void openWiki(title)}
            onScroll={onPreviewScroll}
            onRendered={invalidateAnchors}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto"
          />
        )}
      </div>

      {/* 底部資訊與反向連結 */}
      <div className="safe-bottom border-t border-gray-200 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
        {showBacklinks && (
          <div
            className="max-h-40 overflow-y-auto border-b border-gray-100 px-4 py-2 dark:border-gray-800"
            data-testid="backlinks"
          >
            {backlinks.length === 0 ? (
              <span>{t('note.noBacklinks')}</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {backlinks.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => navigate(`/note/${b.id}`)}
                    className="rounded bg-indigo-50 px-2 py-0.5 text-indigo-700 hover:underline dark:bg-indigo-950 dark:text-indigo-300"
                  >
                    {displayTitle(b, untitled)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="flex items-center gap-3 px-4 py-1.5">
          <span title={note.created}>
            {t('note.created')} {formatDateTime(note.created, i18n.language)}
          </span>
          <span title={note.updated} className="max-sm:hidden">
            {t('note.updated')} {formatDateTime(note.updated, i18n.language)}
          </span>
          <span className="flex-1" />
          <span className="max-sm:hidden">
            {t('note.chars', { count: [...draft.replace(/\s/g, '')].length })}
          </span>
          <button
            type="button"
            onClick={() => setShowBacklinks(!showBacklinks)}
            className="inline-flex items-center gap-1 hover:text-gray-800 dark:hover:text-gray-200"
            data-testid="toggle-backlinks"
          >
            {t('note.backlinks')} ({backlinks.length})
            {showBacklinks ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
          </button>
        </div>
      </div>

      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (mobile) ui.setMobileTab('edit');
          void onFiles(files, view);
        }}
      />
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          void onFiles(files, view);
        }}
      />
    </div>
  );
}
