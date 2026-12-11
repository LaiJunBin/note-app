import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FileStack,
  Folder,
  FolderPlus,
  GitCompareArrows,
  Inbox,
  Moon,
  MoreHorizontal,
  Pin,
  Settings,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../db';
import {
  addCategory,
  canMoveCategory,
  categoryDepth,
  deleteCategory,
  deleteSavedFilter,
  deleteTag,
  MAX_CATEGORY_DEPTH,
  moveCategory,
  renameTag,
  setTagColor,
  updateCategory,
} from '../data/meta';
import { updateNote } from '../data/notes';
import { askConfirm, askText } from '../store/dialog';
import { toast } from '../store/toast';
import { isDark, useUI } from '../store/ui';
import type { Category } from '../types';
import {
  ColorDot,
  ColorPicker,
  IconButton,
  MenuItem,
  MenuSeparator,
  Popover,
  cx,
} from '../components/ui';
import { useAllNotes, useCategories, useMeta, useTags } from '../app/hooks';
import { SyncStatus } from './SyncStatus';
import { openConflict } from '../sync/controller';

const NOTE_DND = 'application/x-note-id';
const CAT_DND = 'application/x-category-id';

function NavItem({
  icon,
  label,
  count,
  active,
  onClick,
  testId,
}: {
  icon: ReactNode;
  label: string;
  count?: number;
  active?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={cx(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors',
        active
          ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
          : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
      )}
    >
      <span className="text-gray-500 dark:text-gray-400">{icon}</span>
      <span className="flex-1 truncate text-left">{label}</span>
      {count !== undefined && <span className="text-xs text-gray-400">{count}</span>}
    </button>
  );
}

function SectionHeader({
  title,
  action,
  onDrop,
}: {
  title: string;
  action?: ReactNode;
  onDrop?: (e: DragEvent) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={cx(
        'mt-4 mb-1 flex items-center justify-between rounded px-2.5',
        over && 'bg-indigo-100 dark:bg-indigo-900',
      )}
      onDragOver={onDrop ? (e) => (e.preventDefault(), setOver(true)) : undefined}
      onDragLeave={() => setOver(false)}
      onDrop={
        onDrop
          ? (e) => {
              setOver(false);
              onDrop(e);
            }
          : undefined
      }
    >
      <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
        {title}
      </span>
      {action}
    </div>
  );
}

function CategoryNode({
  cat,
  all,
  depth,
  counts,
}: {
  cat: Category;
  all: Category[];
  depth: number;
  counts: Map<string, number>;
}) {
  const { t } = useTranslation();
  const { filters, setFilters, setView, view } = useUI();
  const [open, setOpen] = useState(true);
  const [over, setOver] = useState(false);
  const children = all.filter((c) => c.parentId === cat.id);
  const active = view === 'notes' && filters.categoryId === cat.id;

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const noteId = e.dataTransfer.getData(NOTE_DND);
    const catId = e.dataTransfer.getData(CAT_DND);
    if (noteId) await updateNote(noteId, { category: cat.id });
    else if (catId && catId !== cat.id) {
      if (!(await moveCategory(catId, cat.id)))
        toast(t('category.cannotMove'), { kind: 'warning' });
    }
  };

  return (
    <div>
      <div
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(CAT_DND, cat.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cx(
          'group flex items-center rounded-lg pr-1 text-sm',
          active
            ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
            : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
          over && 'ring-2 ring-indigo-400',
        )}
        style={{ paddingLeft: 4 + depth * 14 }}
      >
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className={cx('p-1 text-gray-400', !children.length && 'invisible')}
          aria-label="toggle"
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5"
          onClick={() => {
            setView('notes');
            setFilters({ categoryId: active ? null : cat.id });
          }}
        >
          {cat.color ? (
            <ColorDot color={cat.color} />
          ) : (
            <Folder size={14} className="shrink-0 text-gray-400" />
          )}
          <span className="truncate">{cat.name}</span>
        </button>
        <span className="mr-1 text-xs text-gray-400 group-hover:hidden">
          {counts.get(cat.id) || ''}
        </span>
        <Popover
          align="right"
          trigger={({ toggle }) => (
            <IconButton
              label={t('common.more')}
              onClick={toggle}
              className="hidden h-6 min-w-6 group-hover:inline-flex max-md:inline-flex"
            >
              <MoreHorizontal size={14} />
            </IconButton>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon={<FolderPlus size={14} />}
                disabled={depth + 1 >= MAX_CATEGORY_DEPTH}
                onClick={async () => {
                  close();
                  const name = await askText(t('category.namePrompt'));
                  if (name) await addCategory(name, cat.id);
                }}
              >
                {t('nav.newSubcategory')}
              </MenuItem>
              <MenuItem
                onClick={async () => {
                  close();
                  const name = await askText(t('category.namePrompt'), cat.name);
                  if (name) await updateCategory(cat.id, { name });
                }}
              >
                {t('common.rename')}
              </MenuItem>
              {cat.parentId && (
                <MenuItem
                  onClick={async () => {
                    close();
                    await moveCategory(cat.id, null);
                  }}
                >
                  {t('nav.moveToRoot')}
                </MenuItem>
              )}
              <MenuSeparator />
              <ColorPicker
                value={cat.color}
                onChange={(c) => void updateCategory(cat.id, { color: c })}
              />
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 size={14} />}
                onClick={async () => {
                  close();
                  if (await askConfirm(t('category.deleteConfirm', { name: cat.name }), true)) {
                    if (filters.categoryId === cat.id) setFilters({ categoryId: null });
                    await deleteCategory(cat.id);
                  }
                }}
              >
                {t('common.delete')}
              </MenuItem>
            </>
          )}
        </Popover>
      </div>
      {open &&
        children.map((c) => (
          <CategoryNode key={c.id} cat={c} all={all} depth={depth + 1} counts={counts} />
        ))}
    </div>
  );
}

export function Sidebar() {
  const { t } = useTranslation();
  const ui = useUI();
  const notes = useAllNotes();
  const categories = useCategories();
  const tags = useTags(notes);
  const meta = useMeta();
  const savedFilters = (meta?.savedFilters ?? []).filter((f) => !f.deleted);
  const conflicts = useLiveQuery(() => db.conflicts.orderBy('id').toArray(), []) ?? [];
  const pendingCount = useLiveQuery(() => db.notes.where('dirty').equals(1).count(), []) ?? 0;

  const live = notes.filter((n) => !n.deleted && n.kind === 'note');
  const counts = useMemo(() => {
    const direct = new Map<string, number>();
    for (const n of live) if (n.category) direct.set(n.category, (direct.get(n.category) ?? 0) + 1);
    return direct;
  }, [live]);

  const isAll =
    ui.view === 'notes' &&
    !ui.filters.categoryId &&
    !ui.filters.pinnedOnly &&
    !ui.filters.tags.length &&
    !ui.activeSavedFilter;
  const roots = categories.filter(
    (c) => !c.parentId || !categories.some((p) => p.id === c.parentId),
  );
  const dark = isDark(ui.theme);

  return (
    <nav className="flex h-full flex-col bg-gray-50 dark:bg-gray-950" aria-label={t('nav.menu')}>
      <div className="safe-top">
        <div className="mb-1 flex items-center justify-between px-4 pt-4 pb-3">
          <div className="flex items-center gap-2.5 pl-0.5">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-8 w-8" />
            <span className="text-[15px] font-semibold tracking-wide">Note APP</span>
          </div>
          <IconButton
            label={t('common.close')}
            className="md:hidden"
            onClick={() => ui.set({ sidebarOpen: false })}
          >
            <X size={18} />
          </IconButton>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <NavItem
          testId="nav-all"
          icon={<Inbox size={16} />}
          label={t('nav.allNotes')}
          count={live.length}
          active={isAll}
          onClick={() => (ui.resetFilters(), ui.setView('notes'))}
        />
        <NavItem
          testId="nav-pinned"
          icon={<Pin size={16} />}
          label={t('nav.pinned')}
          count={live.filter((n) => n.pinned).length}
          active={ui.view === 'notes' && ui.filters.pinnedOnly}
          onClick={() => {
            ui.resetFilters();
            ui.setFilters({ pinnedOnly: true });
            ui.setView('notes');
          }}
        />
        <NavItem
          testId="nav-calendar"
          icon={<CalendarDays size={16} />}
          label={t('nav.calendar')}
          active={ui.view === 'calendar'}
          onClick={() => ui.setView('calendar')}
        />
        <NavItem
          testId="nav-templates"
          icon={<FileStack size={16} />}
          label={t('nav.templates')}
          count={notes.filter((n) => n.kind === 'template' && !n.deleted).length}
          active={ui.view === 'templates'}
          onClick={() => ui.setView('templates')}
        />
        <NavItem
          testId="nav-trash"
          icon={<Trash2 size={16} />}
          label={t('nav.trash')}
          count={notes.filter((n) => n.deleted).length}
          active={ui.view === 'trash'}
          onClick={() => ui.setView('trash')}
        />
        {conflicts.length > 0 && (
          <NavItem
            testId="nav-conflicts"
            icon={<GitCompareArrows size={16} className="text-amber-500" />}
            label={t('conflict.nav')}
            count={conflicts.length}
            onClick={() => openConflict(conflicts[0].noteId)}
          />
        )}

        <SectionHeader
          title={t('nav.categories')}
          onDrop={async (e) => {
            const catId = e.dataTransfer.getData(CAT_DND);
            if (catId && canMoveCategory(categories, catId, null)) await moveCategory(catId, null);
          }}
          action={
            <IconButton
              label={t('nav.newCategory')}
              data-testid="add-category"
              className="h-6 min-w-6"
              onClick={async () => {
                const name = await askText(t('category.namePrompt'));
                if (name) await addCategory(name, null);
              }}
            >
              <FolderPlus size={14} />
            </IconButton>
          }
        />
        <NavItem
          icon={<Folder size={14} />}
          label={t('nav.uncategorized')}
          count={
            live.filter((n) => !n.category || !categories.some((c) => c.id === n.category)).length
          }
          active={ui.view === 'notes' && ui.filters.categoryId === '__none__'}
          onClick={() => {
            ui.setView('notes');
            ui.setFilters({ categoryId: ui.filters.categoryId === '__none__' ? null : '__none__' });
          }}
        />
        {roots.map((c) => (
          <CategoryNode
            key={c.id}
            cat={c}
            all={categories}
            depth={categoryDepth(categories, c.parentId)}
            counts={counts}
          />
        ))}

        {savedFilters.length > 0 && (
          <>
            <SectionHeader title={t('nav.savedFilters')} />
            {savedFilters.map((f) => (
              <div key={f.id} className="group flex items-center">
                <div className="flex-1">
                  <NavItem
                    icon={<Sparkles size={14} />}
                    label={f.name}
                    active={ui.activeSavedFilter === f.id}
                    onClick={() =>
                      ui.set({
                        view: 'notes',
                        filters: f.filters,
                        query: f.query,
                        activeSavedFilter: f.id,
                        sidebarOpen: false,
                      })
                    }
                  />
                </div>
                <IconButton
                  label={t('common.delete')}
                  className="hidden h-6 min-w-6 group-hover:inline-flex"
                  onClick={() => void deleteSavedFilter(f.id)}
                >
                  <X size={12} />
                </IconButton>
              </div>
            ))}
          </>
        )}

        <SectionHeader title={t('nav.tags')} />
        <div className="flex flex-col">
          {tags.map((tag) => {
            const active = ui.filters.tags.includes(tag.name);
            return (
              <div
                key={tag.name}
                className={cx(
                  'group flex items-center rounded-lg pr-1 text-sm',
                  active
                    ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                    : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
                )}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5"
                  onClick={() => {
                    ui.setView('notes');
                    ui.setFilters({
                      tags: active
                        ? ui.filters.tags.filter((x) => x !== tag.name)
                        : [...ui.filters.tags, tag.name],
                    });
                  }}
                >
                  {tag.color ? (
                    <ColorDot color={tag.color} />
                  ) : (
                    <Tag size={13} className="shrink-0 text-gray-400" />
                  )}
                  <span className="truncate">{tag.name}</span>
                </button>
                <span className="mr-1 text-xs text-gray-400 group-hover:hidden">{tag.count}</span>
                <Popover
                  align="right"
                  trigger={({ toggle }) => (
                    <IconButton
                      label={t('common.more')}
                      onClick={toggle}
                      className="hidden h-6 min-w-6 group-hover:inline-flex max-md:inline-flex"
                    >
                      <MoreHorizontal size={14} />
                    </IconButton>
                  )}
                >
                  {(close) => (
                    <>
                      <MenuItem
                        onClick={async () => {
                          close();
                          const name = await askText(t('tag.renamePrompt'), tag.name);
                          if (name) await renameTag(tag.name, name);
                        }}
                      >
                        {t('common.rename')}
                      </MenuItem>
                      <MenuSeparator />
                      <ColorPicker
                        value={tag.color}
                        onChange={(c) => void setTagColor(tag.name, c)}
                      />
                      <MenuSeparator />
                      <MenuItem
                        danger
                        icon={<Trash2 size={14} />}
                        onClick={async () => {
                          close();
                          if (await askConfirm(t('tag.deleteConfirm', { name: tag.name }), true))
                            await deleteTag(tag.name);
                        }}
                      >
                        {t('common.delete')}
                      </MenuItem>
                    </>
                  )}
                </Popover>
              </div>
            );
          })}
        </div>
      </div>

      <div className="border-t border-gray-200 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] dark:border-gray-800">
        <SyncStatus pendingNotes={pendingCount} />
        <div className="mt-1 flex items-center gap-1">
          <IconButton
            label={t('common.settings')}
            data-testid="open-settings"
            onClick={() => ui.set({ settingsOpen: true, sidebarOpen: false })}
          >
            <Settings size={17} />
          </IconButton>
          <IconButton
            label={t('palette.toggleTheme')}
            onClick={() => ui.setTheme(dark ? 'light' : 'dark')}
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </IconButton>
        </div>
      </div>
    </nav>
  );
}

export { NOTE_DND };
