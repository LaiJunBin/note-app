import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMatch, useNavigate } from 'react-router-dom';
import {
  ArrowDownUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  FilePlus2,
  GitCompareArrows,
  FileStack,
  Filter,
  Menu,
  Paperclip,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useConflictNoteIds, useTagColors, useVisibleNotes } from '../app/hooks';
import { db } from '../db';
import { flushPendingEdits } from '../data/changes';
import { addSavedFilter, categoryPath } from '../data/meta';
import { createNote, emptyTrash } from '../data/notes';
import { displayTitle, hasAttachments } from '../lib/note';
import { formatRelativeShort, localDay } from '../lib/time';
import { PALETTE } from '../lib/colors';
import { snippet } from '../search';
import { activeFilterCount } from '../search/filter';
import { TRASH_RETENTION_DAYS } from '../sync/engine';
import { useSyncStatus } from '../sync/controller';
import { askConfirm, askText } from '../store/dialog';
import { useUI } from '../store/ui';
import type { Category, Note } from '../types';
import {
  Button,
  ColorDot,
  IconButton,
  MenuItem,
  MenuSeparator,
  Popover,
  Segmented,
  TagChip,
  cx,
} from '../components/ui';
import { NOTE_DND } from './Sidebar';
import { builtinTemplates, fillTemplate } from './templates';

function Highlighted({ text }: { text: string }) {
  // eslint-disable-next-line no-control-regex
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('\u0001') ? (
          <mark
            key={i}
            className="rounded bg-yellow-200 px-0.5 text-gray-900 dark:bg-yellow-600/60 dark:text-white"
          >
            {p.slice(1, -1)}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function NoteListItem({
  note,
  active,
  categories,
  tagColors,
  query,
  onOpen,
  hasConflict,
}: {
  note: Note;
  active: boolean;
  categories: Category[];
  tagColors: Map<string, string | null>;
  query: string;
  onOpen: () => void;
  hasConflict: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { sort } = useUI();
  const snip = query ? snippet(note.content, query) : null;
  const path = note.category ? categoryPath(categories, note.category) : '';
  return (
    <button
      type="button"
      data-testid="note-item"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(NOTE_DND, note.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={onOpen}
      className={cx(
        'note-item relative flex w-full flex-col gap-1 border-b border-gray-100 py-2.5 pr-3 pl-4 text-left transition-colors dark:border-gray-800',
        active
          ? 'bg-indigo-50 dark:bg-indigo-950/60'
          : 'hover:bg-gray-50 dark:hover:bg-gray-800/60',
      )}
    >
      {note.color && (
        <span
          className="absolute top-2 bottom-2 left-1 w-1 rounded-full"
          style={{ background: note.color }}
        />
      )}
      <div className="flex items-center gap-1.5">
        <span className="flex-1 truncate font-medium">
          {displayTitle(note, t('common.untitled'))}
        </span>
        {note.pinned && <Pin size={13} className="shrink-0 fill-amber-400 text-amber-500" />}
        {hasConflict && (
          <span title={t('conflict.banner')} data-testid="conflict-badge" className="shrink-0">
            <GitCompareArrows size={13} className="text-amber-500" />
          </span>
        )}
        {hasAttachments(note.content) && <Paperclip size={12} className="shrink-0 text-gray-400" />}
        {note.dirty === 1 && useSyncStatus.getState().configured && (
          <span
            title={t('note.unsaved')}
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
          />
        )}
      </div>
      {snip && (
        <p className="line-clamp-2 text-xs text-gray-600 dark:text-gray-400">
          <Highlighted text={snip} />
        </p>
      )}
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <span className="shrink-0">
          {formatRelativeShort(sort === 'created' ? note.created : note.updated, i18n.language)}
        </span>
        {path && <span className="truncate">· {path}</span>}
      </div>
      {note.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {note.tags.slice(0, 4).map((tag) => (
            <TagChip key={tag} name={tag} color={tagColors.get(tag)} small />
          ))}
          {note.tags.length > 4 && (
            <span className="text-[11px] text-gray-400">+{note.tags.length - 4}</span>
          )}
        </div>
      )}
    </button>
  );
}

function FilterPanel({
  tags,
  categories,
}: {
  tags: { name: string; color: string | null }[];
  categories: Category[];
}) {
  const { t } = useTranslation();
  const { filters, setFilters, resetFilters, query } = useUI();
  const flat = useMemo(() => {
    const out: { cat: Category; depth: number }[] = [];
    const walk = (parent: string | null, depth: number) => {
      for (const c of categories.filter((x) => x.parentId === parent)) {
        out.push({ cat: c, depth });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [categories]);
  const input =
    'rounded-md border border-gray-300 bg-white px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-900';
  return (
    <div className="w-72 space-y-3 p-2" data-testid="filter-panel">
      <div>
        <div className="mb-1 text-xs font-medium text-gray-500">{t('filter.category')}</div>
        <select
          className={cx(input, 'w-full')}
          value={filters.categoryId ?? ''}
          onChange={(e) => setFilters({ categoryId: e.target.value || null })}
        >
          <option value="">{t('filter.anyCategory')}</option>
          <option value="__none__">{t('nav.uncategorized')}</option>
          {flat.map(({ cat, depth }) => (
            <option key={cat.id} value={cat.id}>
              {'  '.repeat(depth * 2)}
              {cat.name}
            </option>
          ))}
        </select>
      </div>
      {tags.length > 0 && (
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-medium text-gray-500">
            {t('filter.tags')}
            <Segmented
              size="sm"
              value={filters.tagMode}
              onChange={(v) => setFilters({ tagMode: v })}
              options={[
                { value: 'and', label: t('filter.tagAnd') },
                { value: 'or', label: t('filter.tagOr') },
              ]}
            />
          </div>
          <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
            {tags.map((tag) => {
              const on = filters.tags.includes(tag.name);
              return (
                <button
                  key={tag.name}
                  type="button"
                  onClick={() =>
                    setFilters({
                      tags: on
                        ? filters.tags.filter((x) => x !== tag.name)
                        : [...filters.tags, tag.name],
                    })
                  }
                  className={cx(
                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs',
                    on
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                      : 'border-gray-200 dark:border-gray-700',
                  )}
                >
                  <ColorDot color={tag.color ?? '#9ca3af'} size={7} />
                  {tag.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div>
        <div className="mb-1 text-xs font-medium text-gray-500">{t('filter.colors')}</div>
        <div className="flex flex-wrap gap-1.5">
          {PALETTE.map((c) => {
            const on = filters.colors.includes(c);
            return (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() =>
                  setFilters({
                    colors: on ? filters.colors.filter((x) => x !== c) : [...filters.colors, c],
                  })
                }
                className={cx(
                  'h-5 w-5 rounded-full',
                  on && 'ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-gray-800',
                )}
                style={{ background: c }}
              />
            );
          })}
        </div>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between text-xs font-medium text-gray-500">
          {t('filter.date')}
          <Segmented
            size="sm"
            value={filters.dateField}
            onChange={(v) => setFilters({ dateField: v })}
            options={[
              { value: 'updated', label: t('filter.byUpdated') },
              { value: 'created', label: t('filter.byCreated') },
            ]}
          />
        </div>
        <div className="flex items-center gap-1 text-xs">
          <input
            type="date"
            className={cx(input, 'min-w-0 flex-1')}
            value={filters.from ?? ''}
            onChange={(e) => setFilters({ from: e.target.value || null })}
            aria-label={t('filter.from')}
          />
          <span>–</span>
          <input
            type="date"
            className={cx(input, 'min-w-0 flex-1')}
            value={filters.to ?? ''}
            onChange={(e) => setFilters({ to: e.target.value || null })}
            aria-label={t('filter.to')}
          />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={filters.pinnedOnly}
          onChange={(e) => setFilters({ pinnedOnly: e.target.checked })}
          className="accent-indigo-600"
        />
        {t('filter.pinnedOnly')}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={filters.hasAttachments}
          onChange={(e) => setFilters({ hasAttachments: e.target.checked })}
          className="accent-indigo-600"
        />
        {t('filter.hasAttachments')}
      </label>
      <div className="flex justify-between gap-2 border-t border-gray-200 pt-2 dark:border-gray-700">
        <Button variant="ghost" onClick={resetFilters}>
          {t('list.clearFilters')}
        </Button>
        <Button
          variant="secondary"
          disabled={!activeFilterCount(filters) && !query}
          onClick={async () => {
            const name = await askText(t('list.saveFilterPrompt'));
            if (name) await addSavedFilter(name, query, filters);
          }}
        >
          <Sparkles size={14} />
          {t('list.saveFilter')}
        </Button>
      </div>
    </div>
  );
}

function CalendarPanel({ notes }: { notes: Note[] }) {
  const { t, i18n } = useTranslation();
  const { calendarField, set, filters, setFilters } = useUI();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of notes) {
      const day = localDay(n[calendarField]);
      m.set(day, (m.get(day) ?? 0) + 1);
    }
    return m;
  }, [notes, calendarField]);
  const first = month.getDay();
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(first).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const pad = (n: number) => String(n).padStart(2, '0');
  const dayKey = (d: number) => `${month.getFullYear()}-${pad(month.getMonth() + 1)}-${pad(d)}`;
  const today = localDay(new Date().toISOString());
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(i18n.language, { weekday: 'narrow' }).format(new Date(2026, 10, 1 + i)),
  );
  const selected = filters.from && filters.from === filters.to ? filters.from : null;

  return (
    <div className="border-b border-gray-200 p-3 dark:border-gray-800" data-testid="calendar">
      <div className="mb-2 flex items-center justify-between">
        <IconButton
          label="prev"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
        >
          <ChevronLeft size={16} />
        </IconButton>
        <span className="text-sm font-medium">
          {new Intl.DateTimeFormat(i18n.language, { year: 'numeric', month: 'long' }).format(month)}
        </span>
        <IconButton
          label="next"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
        >
          <ChevronRight size={16} />
        </IconButton>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
        {weekdays.map((w, i) => (
          <div key={i} className="py-1 text-gray-400">
            {w}
          </div>
        ))}
        {cells.map((d, i) => {
          if (!d) return <div key={i} />;
          const key = dayKey(d);
          const c = counts.get(key) ?? 0;
          return (
            <button
              key={i}
              type="button"
              onClick={() =>
                setFilters(
                  selected === key
                    ? { from: null, to: null }
                    : { from: key, to: key, dateField: calendarField },
                )
              }
              className={cx(
                'relative flex aspect-square flex-col items-center justify-center rounded-md',
                selected === key
                  ? 'bg-indigo-600 text-white'
                  : 'hover:bg-gray-100 dark:hover:bg-gray-800',
                key === today &&
                  selected !== key &&
                  'font-bold text-indigo-600 dark:text-indigo-400',
              )}
            >
              {d}
              {c > 0 && (
                <span
                  className={cx(
                    'absolute bottom-0.5 h-1 rounded-full',
                    selected === key ? 'bg-white' : 'bg-indigo-400',
                  )}
                  style={{ width: Math.min(4 + c * 3, 18) }}
                  title={t('calendar.count', { count: c })}
                />
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between">
        <Segmented
          size="sm"
          value={calendarField}
          onChange={(v) => {
            set({ calendarField: v });
            if (selected) setFilters({ dateField: v });
          }}
          options={[
            { value: 'updated', label: t('calendar.byUpdated') },
            { value: 'created', label: t('calendar.byCreated') },
          ]}
        />
        <Button
          variant="ghost"
          className="px-2 py-0.5 text-xs"
          onClick={() => {
            const d = new Date();
            setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
            const key = localDay(d.toISOString());
            setFilters({ from: key, to: key, dateField: calendarField });
          }}
        >
          {t('calendar.today')}
        </Button>
      </div>
    </div>
  );
}

export function useCreateNote() {
  const navigate = useNavigate();
  return async (init: { title?: string; content?: string; kind?: 'note' | 'template' } = {}) => {
    const { filters, view } = useUI.getState();
    const kind = init.kind ?? (view === 'templates' ? 'template' : 'note');
    const note = await createNote({
      ...init,
      kind,
      category:
        kind === 'note' && filters.categoryId && filters.categoryId !== '__none__'
          ? filters.categoryId
          : null,
      tags: kind === 'note' ? filters.tags : [],
    });
    if (view === 'trash' || (view !== 'templates' && kind === 'template'))
      useUI.getState().setView(kind === 'template' ? 'templates' : 'notes');
    navigate(`/note/${note.id}`);
    return note;
  };
}

function NewNoteButton({ templates }: { templates: Note[] }) {
  const { t } = useTranslation();
  const create = useCreateNote();
  const { view } = useUI();
  if (view === 'templates') {
    return (
      <Button
        variant="primary"
        className="px-2.5"
        onClick={() => void create({ kind: 'template' })}
        data-testid="new-template"
      >
        <Plus size={16} />
        <span className="max-sm:hidden">{t('templates.newTemplate')}</span>
      </Button>
    );
  }
  return (
    <div className="flex">
      <Button
        variant="primary"
        className="rounded-r-none px-2.5"
        onClick={() => void create()}
        data-testid="new-note"
      >
        <Plus size={16} />
        <span className="max-sm:hidden">{t('note.new')}</span>
      </Button>
      <Popover
        align="right"
        trigger={({ toggle }) => (
          <Button
            variant="primary"
            className="rounded-l-none border-l border-indigo-500 px-1.5"
            onClick={toggle}
            aria-label={t('note.newFromTemplate')}
            data-testid="new-from-template"
          >
            <ChevronDown size={16} />
          </Button>
        )}
      >
        {(close) => (
          <>
            <MenuItem icon={<FilePlus2 size={14} />} onClick={() => (close(), void create())}>
              {t('templates.blank')}
            </MenuItem>
            <MenuSeparator />
            <div className="px-2.5 py-1 text-xs text-gray-400">{t('templates.builtin')}</div>
            {builtinTemplates().map((tpl) => (
              <MenuItem
                key={tpl.key}
                icon={<FileStack size={14} />}
                onClick={() => (close(), void create({ content: tpl.content }))}
              >
                {tpl.title}
              </MenuItem>
            ))}
            {templates.length > 0 && (
              <>
                <MenuSeparator />
                <div className="px-2.5 py-1 text-xs text-gray-400">{t('templates.mine')}</div>
                {templates.map((tpl) => (
                  <MenuItem
                    key={tpl.id}
                    icon={<FileStack size={14} />}
                    onClick={async () => {
                      close();
                      // 先存檔再讀最新的範本內容（範本可能剛剛還在編輯）
                      await flushPendingEdits();
                      const latest = (await db.notes.get(tpl.id)) ?? tpl;
                      void create({
                        title: fillTemplate(latest.title),
                        content: fillTemplate(latest.content),
                      });
                    }}
                  >
                    {displayTitle(tpl, t('common.untitled'))}
                  </MenuItem>
                ))}
              </>
            )}
          </>
        )}
      </Popover>
    </div>
  );
}

export function NoteList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const match = useMatch('/note/:id');
  const selectedId = match?.params.id;
  const ui = useUI();
  const { notes, all, categories } = useVisibleNotes();
  const tagColors = useTagColors();
  const conflictIds = useConflictNoteIds();
  const sync = useSyncStatus();
  const filterCount = activeFilterCount(ui.filters);
  const templates = all.filter((n) => n.kind === 'template' && !n.deleted);
  const tagList = useMemo(() => {
    const names = new Set<string>();
    for (const n of all) if (!n.deleted && n.kind === 'note') n.tags.forEach((x) => names.add(x));
    return [...names].sort().map((name) => ({ name, color: tagColors.get(name) ?? null }));
  }, [all, tagColors]);

  const title =
    ui.view === 'trash'
      ? t('nav.trash')
      : ui.view === 'templates'
        ? t('nav.templates')
        : ui.view === 'calendar'
          ? t('nav.calendar')
          : ui.filters.pinnedOnly && filterCount === 1
            ? t('nav.pinned')
            : ui.filters.categoryId && ui.filters.categoryId !== '__none__'
              ? (categories.find((c) => c.id === ui.filters.categoryId)?.name ?? t('nav.allNotes'))
              : ui.filters.categoryId === '__none__'
                ? t('nav.uncategorized')
                : t('nav.allNotes');

  return (
    <div className="flex h-full flex-col">
      <div className="safe-top border-b border-gray-200 dark:border-gray-800">
        <div className="flex items-center gap-1 px-3 pt-3 pb-2">
          <IconButton
            label={t('nav.menu')}
            className="md:hidden"
            onClick={() => ui.set({ sidebarOpen: true })}
            data-testid="open-sidebar"
          >
            <Menu size={18} />
          </IconButton>
          <h1 className="flex-1 truncate text-lg font-semibold" data-testid="list-title">
            {title}
          </h1>
          <Popover
            align="right"
            trigger={({ toggle }) => (
              <IconButton label={t('list.sortUpdated')} onClick={toggle}>
                <ArrowDownUp size={16} />
              </IconButton>
            )}
          >
            {(close) => (
              <>
                {(['updated', 'created', 'title'] as const).map((s) => (
                  <MenuItem key={s} active={ui.sort === s} onClick={() => (ui.setSort(s), close())}>
                    {t(
                      s === 'updated'
                        ? 'list.sortUpdated'
                        : s === 'created'
                          ? 'list.sortCreated'
                          : 'list.sortTitle',
                    )}
                  </MenuItem>
                ))}
              </>
            )}
          </Popover>
          {ui.view !== 'trash' && <NewNoteButton templates={templates} />}
        </div>
        <div className="flex items-center gap-1.5 px-3 pb-2">
          <div className="relative flex-1">
            <Search
              size={15}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-gray-400"
            />
            <input
              type="search"
              data-testid="search-input"
              value={ui.query}
              onChange={(e) => ui.setQuery(e.target.value)}
              placeholder={t('list.searchPlaceholder')}
              className="w-full rounded-lg border border-gray-200 bg-gray-50 py-1.5 pr-7 pl-8 text-sm outline-none focus:border-indigo-400 focus:bg-white dark:border-gray-700 dark:bg-gray-800 dark:focus:bg-gray-900"
            />
            {ui.query && (
              <button
                type="button"
                onClick={() => ui.setQuery('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-gray-400"
                aria-label={t('common.clear')}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {(ui.view === 'notes' || ui.view === 'calendar') && (
            <Popover
              align="right"
              trigger={({ toggle, open }) => (
                <IconButton
                  label={t('list.filters')}
                  onClick={toggle}
                  active={open || filterCount > 0}
                  data-testid="open-filters"
                  className="relative"
                >
                  <Filter size={16} />
                  {filterCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] text-white">
                      {filterCount}
                    </span>
                  )}
                </IconButton>
              )}
            >
              {() => <FilterPanel tags={tagList} categories={categories} />}
            </Popover>
          )}
        </div>
      </div>

      {!sync.configured && ui.view === 'notes' && (
        <div className="flex items-start gap-2 border-b border-gray-200 bg-indigo-50/60 px-4 py-2.5 text-xs text-indigo-900 dark:border-gray-800 dark:bg-indigo-950/40 dark:text-indigo-200">
          <CloudOff size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{t('sync.setupHint')}</span>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => ui.set({ settingsOpen: true })}
          >
            {t('sync.setupNow')}
          </button>
        </div>
      )}

      {ui.view === 'calendar' && (
        <CalendarPanel notes={all.filter((n) => !n.deleted && n.kind === 'note')} />
      )}

      {ui.view === 'trash' && (
        <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-2 text-xs text-gray-500 dark:border-gray-800">
          <span className="flex-1">{t('note.trashHint', { days: TRASH_RETENTION_DAYS })}</span>
          {notes.length > 0 && (
            <Button
              variant="ghost"
              className="px-2 py-0.5 text-xs text-red-600"
              onClick={async () => {
                if (await askConfirm(t('note.confirmEmptyTrash', { count: notes.length }), true)) {
                  await emptyTrash();
                  navigate('/');
                }
              }}
            >
              <Trash2 size={13} />
              {t('note.emptyTrash')}
            </Button>
          )}
        </div>
      )}

      {(filterCount > 0 || ui.query) && ui.view !== 'trash' && ui.view !== 'templates' && (
        <div className="flex items-center justify-between px-4 py-1.5 text-xs text-gray-500">
          <span data-testid="result-count">{t('list.count', { count: notes.length })}</span>
          <button type="button" className="hover:underline" onClick={ui.resetFilters}>
            {t('list.clearFilters')}
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="note-list">
        {notes.length === 0 ? (
          <div className="px-6 py-16 text-center text-sm text-gray-500">
            {ui.view === 'templates' ? (
              t('templates.empty')
            ) : filterCount || ui.query ? (
              t('note.noMatch')
            ) : (
              <>
                <p className="font-medium">{t('note.empty')}</p>
                {ui.view === 'notes' && <p className="mt-1 text-xs">{t('note.emptyHint')}</p>}
              </>
            )}
          </div>
        ) : (
          notes.map((n) => (
            <NoteListItem
              key={n.id}
              note={n}
              active={n.id === selectedId}
              categories={categories}
              tagColors={tagColors}
              query={ui.query}
              hasConflict={conflictIds.has(n.id)}
              onOpen={() => navigate(`/note/${n.id}`)}
            />
          ))
        )}
      </div>
    </div>
  );
}
