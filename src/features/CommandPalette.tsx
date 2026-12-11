import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  FileText,
  Globe,
  Moon,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import { useAllNotes, useSearch } from '../app/hooks';
import { setLanguage } from '../i18n';
import { displayTitle } from '../lib/note';
import { formatRelativeShort } from '../lib/time';
import { syncNow } from '../sync/controller';
import { isDark, useUI } from '../store/ui';
import { Kbd, MOD, cx } from '../components/ui';
import { useCreateNote } from './NoteList';

interface Item {
  id: string;
  icon: ReactNode;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette() {
  const { t, i18n } = useTranslation();
  const ui = useUI();
  const navigate = useNavigate();
  const createNote = useCreateNote();
  const notes = useAllNotes();
  const index = useSearch(notes);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = () => ui.set({ paletteOpen: false });

  useEffect(() => {
    if (ui.paletteOpen) {
      setQ('');
      setSel(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [ui.paletteOpen]);

  const commands: Item[] = useMemo(
    () => [
      {
        id: 'new',
        icon: <Plus size={15} />,
        label: t('palette.newNote'),
        hint: `${MOD}⌥N`,
        run: () => void createNote(),
      },
      {
        id: 'sync',
        icon: <RefreshCw size={15} />,
        label: t('palette.sync'),
        hint: `${MOD}S`,
        run: () => void syncNow(),
      },
      {
        id: 'mode',
        icon: <PenLine size={15} />,
        label: t('palette.toggleMode'),
        hint: `${MOD}/`,
        run: () => ui.cycleEditorMode(),
      },
      {
        id: 'theme',
        icon: <Moon size={15} />,
        label: t('palette.toggleTheme'),
        hint: `${MOD}⇧D`,
        run: () => ui.setTheme(isDark(ui.theme) ? 'light' : 'dark'),
      },
      {
        id: 'lang',
        icon: <Globe size={15} />,
        label: t('palette.switchLanguage'),
        run: () => setLanguage(i18n.language === 'en' ? 'zh-TW' : 'en'),
      },
      {
        id: 'calendar',
        icon: <CalendarDays size={15} />,
        label: t('palette.openCalendar'),
        run: () => ui.setView('calendar'),
      },
      {
        id: 'trash',
        icon: <Trash2 size={15} />,
        label: t('palette.openTrash'),
        run: () => ui.setView('trash'),
      },
      {
        id: 'settings',
        icon: <Settings size={15} />,
        label: t('palette.openSettings'),
        run: () => ui.set({ settingsOpen: true }),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, i18n.language, ui.theme],
  );

  const items = useMemo(() => {
    const query = q.trim();
    const live = notes.filter((n) => !n.deleted);
    let noteHits: typeof live;
    if (query) {
      const scores = index.search(query);
      const lower = query.toLowerCase();
      noteHits = live
        .filter((n) => scores.has(n.id) || displayTitle(n, '').toLowerCase().includes(lower))
        .sort((a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0));
    } else {
      noteHits = [...live].sort((a, b) => b.updated.localeCompare(a.updated));
    }
    const noteItems: Item[] = noteHits.slice(0, 8).map((n) => ({
      id: n.id,
      icon: <FileText size={15} />,
      label: displayTitle(n, t('common.untitled')),
      hint: formatRelativeShort(n.updated, i18n.language),
      run: () => {
        if (n.kind === 'template') ui.setView('templates');
        else if (ui.view === 'trash' || ui.view === 'templates') ui.setView('notes');
        navigate(`/note/${n.id}`);
      },
    }));
    const cmdItems = commands.filter(
      (c) => !query || c.label.toLowerCase().includes(query.toLowerCase()),
    );
    return { noteItems, cmdItems, flat: [...noteItems, ...cmdItems] };
  }, [q, notes, index, commands, navigate, t, i18n.language, ui]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  if (!ui.paletteOpen) return null;

  const runItem = (item: Item | undefined) => {
    if (!item) return;
    close();
    item.run();
  };

  const section = (title: string, list: Item[], offset: number) =>
    list.length > 0 && (
      <div>
        <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-gray-400 uppercase">
          {title}
        </div>
        {list.map((item, i) => (
          <button
            key={item.id}
            type="button"
            data-index={offset + i}
            onMouseMove={() => setSel(offset + i)}
            onClick={() => runItem(item)}
            className={cx(
              'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm',
              sel === offset + i &&
                'bg-indigo-50 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100',
            )}
          >
            <span className="text-gray-400">{item.icon}</span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.hint && <span className="text-xs text-gray-400">{item.hint}</span>}
          </button>
        ))}
      </div>
    );

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-3 pt-[12vh]"
      onMouseDown={close}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-800"
        onMouseDown={(e) => e.stopPropagation()}
        data-testid="palette"
      >
        <div className="flex items-center gap-2 border-b border-gray-200 px-4 dark:border-gray-700">
          <Search size={17} className="text-gray-400" />
          <input
            ref={inputRef}
            value={q}
            data-testid="palette-input"
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, items.flat.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runItem(items.flat[sel]);
              } else if (e.key === 'Escape') {
                close();
              }
            }}
            placeholder={t('palette.placeholder')}
            className="flex-1 bg-transparent py-3.5 text-base outline-none"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-1.5">
          {items.flat.length === 0 && (
            <div className="px-3 py-8 text-center text-sm text-gray-500">
              {t('palette.noResults')}
            </div>
          )}
          {section(t('palette.notes'), items.noteItems, 0)}
          {section(t('palette.commands'), items.cmdItems, items.noteItems.length)}
        </div>
      </div>
    </div>,
    document.body,
  );
}
