import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useMatch, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileText } from 'lucide-react';
import { db } from '../db';
import { startSyncScheduler, syncNow } from '../sync/controller';
import { isDark, useUI } from '../store/ui';
import { DialogHost, Toasts, UpdatePrompt } from '../components/Overlays';
import { Kbd, MOD, cx } from '../components/ui';
import { Sidebar } from '../features/Sidebar';
import { NoteList, useCreateNote } from '../features/NoteList';
import { EditorPane } from '../features/editor/EditorPane';
import { CommandPalette } from '../features/CommandPalette';
import { SettingsDialog } from '../features/SettingsDialog';
import { HistoryDialog } from '../features/HistoryDialog';
import { ConflictDialog } from '../features/ConflictDialog';

function useGlobalShortcuts() {
  const createNote = useCreateNote();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const ui = useUI.getState();
      if (e.code === 'KeyK' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        ui.set({ paletteOpen: !ui.paletteOpen });
      } else if (e.code === 'KeyN' && (e.altKey || !e.shiftKey)) {
        e.preventDefault();
        void createNote();
      } else if (e.code === 'KeyS' && !e.shiftKey) {
        e.preventDefault();
        void syncNow();
      } else if (e.code === 'Slash') {
        e.preventDefault();
        ui.cycleEditorMode();
      } else if (e.code === 'KeyD' && e.shiftKey) {
        e.preventDefault();
        ui.setTheme(isDark(ui.theme) ? 'light' : 'dark');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [createNote]);
}

function EmptyEditor() {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-gray-400">
      <FileText size={44} strokeWidth={1.2} />
      <p className="text-sm">{t('note.noSelection')}</p>
      <p className="flex items-center gap-1.5 text-xs">
        <Kbd>{MOD}K</Kbd> {t('shortcuts.palette')}
      </p>
    </div>
  );
}

function Shell() {
  const match = useMatch('/note/:id');
  const id = match?.params.id ?? null;
  const navigate = useNavigate();
  const sidebarOpen = useUI((s) => s.sidebarOpen);
  const set = useUI((s) => s.set);
  // 回傳查詢對應的 id，避免切換筆記瞬間拿到上一次的結果而誤判成「筆記不存在」
  const result = useLiveQuery(
    async () => ({ id, note: id ? ((await db.notes.get(id)) ?? null) : null }),
    [id],
  );
  const note = result && result.id === id ? result.note : undefined;
  useGlobalShortcuts();

  useEffect(() => {
    if (id && result?.id === id && result.note === null) navigate('/', { replace: true });
  }, [id, result, navigate]);

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside
        className={cx(
          'w-64 shrink-0 border-r border-gray-200 dark:border-gray-800',
          'max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:w-72 max-md:shadow-xl max-md:transition-transform',
          sidebarOpen ? 'max-md:translate-x-0' : 'max-md:-translate-x-full',
        )}
      >
        <Sidebar />
      </aside>
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/30 md:hidden"
          onClick={() => set({ sidebarOpen: false })}
        />
      )}
      <section
        className={cx(
          'w-full shrink-0 border-r border-gray-200 md:w-80 lg:w-96 dark:border-gray-800',
          id && 'max-md:hidden',
        )}
      >
        <NoteList />
      </section>
      <main className={cx('min-w-0 flex-1', !id && 'max-md:hidden')}>
        {note ? <EditorPane key={note.id} note={note} /> : <EmptyEditor />}
      </main>
    </div>
  );
}

export function App() {
  useEffect(() => startSyncScheduler(), []);
  return (
    <>
      <Routes>
        <Route path="/" element={<Shell />} />
        <Route path="/note/:id" element={<Shell />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <CommandPalette />
      <SettingsDialog />
      <HistoryDialog />
      <ConflictDialog />
      <DialogHost />
      <Toasts />
      <UpdatePrompt />
    </>
  );
}
