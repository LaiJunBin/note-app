import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error' | 'warning';
  action?: { label: string; run: () => void };
  duration: number;
}

interface ToastState {
  toasts: Toast[];
  push: (
    t: Omit<Toast, 'id' | 'duration' | 'kind'> & Partial<Pick<Toast, 'kind' | 'duration'>>,
  ) => number;
  dismiss: (id: number) => void;
}

let counter = 0;

export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = ++counter;
    const toast: Toast = { kind: 'info', duration: 4000, ...t, id };
    set({ toasts: [...get().toasts, toast] });
    if (toast.duration > 0) setTimeout(() => get().dismiss(id), toast.duration);
    return id;
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));

export const toast = (message: string, extra: Partial<Omit<Toast, 'id' | 'message'>> = {}) =>
  useToasts.getState().push({ message, ...extra });
