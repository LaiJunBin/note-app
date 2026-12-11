import { create } from 'zustand';

interface DialogRequest {
  kind: 'confirm' | 'prompt';
  message: string;
  defaultValue?: string;
  danger?: boolean;
  resolve: (value: string | boolean | null) => void;
}

interface DialogState {
  current: DialogRequest | null;
  open: (r: DialogRequest) => void;
  close: () => void;
}

export const useDialog = create<DialogState>()((set) => ({
  current: null,
  open: (current) => set({ current }),
  close: () => set({ current: null }),
}));

/** 取代 window.confirm（在 iOS 主畫面 App 中外觀比較一致） */
export function askConfirm(message: string, danger = false): Promise<boolean> {
  return new Promise((resolve) =>
    useDialog
      .getState()
      .open({ kind: 'confirm', message, danger, resolve: (v) => resolve(v === true) }),
  );
}

export function askText(message: string, defaultValue = ''): Promise<string | null> {
  return new Promise((resolve) =>
    useDialog.getState().open({
      kind: 'prompt',
      message,
      defaultValue,
      resolve: (v) => resolve(typeof v === 'string' ? v : null),
    }),
  );
}
