import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useDialog } from '../store/dialog';
import { toast, useToasts } from '../store/toast';
import { Button, Modal, cx } from './ui';

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  const icons = {
    info: <Info size={16} className="text-indigo-500" />,
    success: <CheckCircle2 size={16} className="text-emerald-500" />,
    warning: <AlertTriangle size={16} className="text-amber-500" />,
    error: <XCircle size={16} className="text-red-500" />,
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-end">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm shadow-lg dark:border-gray-700 dark:bg-gray-800"
        >
          <span className="mt-0.5">{icons[t.kind]}</span>
          <span className="flex-1">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            className="text-gray-400 hover:text-gray-700"
            aria-label="dismiss"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function DialogHost() {
  const { t } = useTranslation();
  const { current, close } = useDialog();
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (current?.kind === 'prompt') {
      setValue(current.defaultValue ?? '');
      setTimeout(() => inputRef.current?.select(), 30);
    }
  }, [current]);

  if (!current) return null;
  const finish = (v: string | boolean | null) => {
    current.resolve(v);
    close();
  };
  return (
    <Modal
      open
      onClose={() => finish(current.kind === 'confirm' ? false : null)}
      footer={
        <>
          <Button onClick={() => finish(current.kind === 'confirm' ? false : null)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={current.danger ? 'danger' : 'primary'}
            data-testid="dialog-confirm"
            onClick={() => finish(current.kind === 'confirm' ? true : value.trim() || null)}
          >
            {t('common.confirm')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm whitespace-pre-line">{current.message}</p>
      {current.kind === 'prompt' && (
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish(value.trim() || null);
          }}
          className={cx(
            'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 dark:border-gray-600 dark:bg-gray-900 dark:focus:ring-indigo-900',
          )}
        />
      )}
    </Modal>
  );
}

/** PWA 更新提示 */
export function UpdatePrompt() {
  const { t } = useTranslation();
  const {
    needRefresh: [needRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // 每小時檢查一次新版本
      if (reg) setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000);
    },
  });

  useEffect(() => {
    if (offlineReady) {
      toast(t('pwa.offlineReady'), { kind: 'success' });
      setOfflineReady(false);
    }
  }, [offlineReady, setOfflineReady, t]);

  useEffect(() => {
    if (needRefresh) {
      toast(t('pwa.updateAvailable'), {
        duration: 0,
        action: { label: t('pwa.reload'), run: () => void updateServiceWorker(true) },
      });
    }
  }, [needRefresh, t, updateServiceWorker]);

  return null;
}
