import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { emptyFilters } from '../search/filter';
import type { NoteFilters, SortKey, View } from '../types';

export type EditorMode = 'edit' | 'split' | 'preview';
export type Theme = 'system' | 'light' | 'dark';

interface UIState {
  view: View;
  filters: NoteFilters;
  query: string;
  sort: SortKey;
  editorMode: EditorMode;
  mobileTab: 'edit' | 'preview';
  theme: Theme;
  sidebarOpen: boolean;
  paletteOpen: boolean;
  settingsOpen: boolean;
  historyNoteId: string | null;
  conflictNoteId: string | null;
  activeSavedFilter: string | null;
  calendarField: 'created' | 'updated';
  setView: (v: View) => void;
  setFilters: (f: Partial<NoteFilters>) => void;
  resetFilters: () => void;
  setQuery: (q: string) => void;
  setSort: (s: SortKey) => void;
  setEditorMode: (m: EditorMode) => void;
  cycleEditorMode: () => void;
  setMobileTab: (t: 'edit' | 'preview') => void;
  setTheme: (t: Theme) => void;
  set: (p: Partial<UIState>) => void;
}

export const useUI = create<UIState>()(
  persist(
    (set, get) => ({
      view: 'notes',
      filters: emptyFilters(),
      query: '',
      sort: 'updated',
      editorMode: 'split',
      mobileTab: 'edit',
      theme: 'system',
      sidebarOpen: false,
      paletteOpen: false,
      settingsOpen: false,
      historyNoteId: null,
      conflictNoteId: null,
      activeSavedFilter: null,
      calendarField: 'updated',
      setView: (view) => set({ view, sidebarOpen: false }),
      setFilters: (f) => set({ filters: { ...get().filters, ...f }, activeSavedFilter: null }),
      resetFilters: () => set({ filters: emptyFilters(), query: '', activeSavedFilter: null }),
      setQuery: (query) => set({ query }),
      setSort: (sort) => set({ sort }),
      setEditorMode: (editorMode) => set({ editorMode }),
      cycleEditorMode: () => {
        const order: EditorMode[] = ['edit', 'split', 'preview'];
        set({ editorMode: order[(order.indexOf(get().editorMode) + 1) % order.length] });
      },
      setMobileTab: (mobileTab) => set({ mobileTab }),
      setTheme: (theme) => {
        try {
          localStorage.setItem('theme', theme);
        } catch {
          /* ignore */
        }
        applyTheme(theme);
        set({ theme });
      },
      set: (p) => set(p),
    }),
    {
      name: 'note-app-ui',
      partialize: (s) => ({
        sort: s.sort,
        editorMode: s.editorMode,
        theme: s.theme,
        calendarField: s.calendarField,
      }),
    },
  ),
);

export function isDark(theme: Theme): boolean {
  return (
    theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  );
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', isDark(theme));
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', isDark(theme) ? '#111827' : '#4f46e5');
}
