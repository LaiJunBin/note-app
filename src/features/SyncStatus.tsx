import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CloudOff, Cloud, CloudUpload, RefreshCw, KeyRound } from 'lucide-react';
import { db } from '../db';
import { formatDateTime } from '../lib/time';
import { syncNow, useSyncStatus } from '../sync/controller';
import { useUI } from '../store/ui';
import { cx } from '../components/ui';

export function useTokenWarning(): 'expired' | 'expiring' | null {
  const { tokenExpiresAt, authError } = useSyncStatus();
  if (authError) return 'expired';
  if (!tokenExpiresAt) return null;
  const days = (new Date(tokenExpiresAt).getTime() - Date.now()) / 86_400_000;
  if (days < 0) return 'expired';
  return days < 14 ? 'expiring' : null;
}

export function SyncStatus({ pendingNotes }: { pendingNotes: number }) {
  const { t, i18n } = useTranslation();
  const s = useSyncStatus();
  const openSettings = () => useUI.getState().set({ settingsOpen: true, sidebarOpen: false });
  const extra =
    useLiveQuery(
      async () =>
        (await db.assets.where('dirty').equals(1).count()) +
        (await db.pendingDeletes.count()) +
        ((await db.meta.get('meta'))?.dirty ? 1 : 0),
      [],
    ) ?? 0;
  const pending = pendingNotes + extra;
  const tokenWarning = useTokenWarning();

  if (!s.configured) {
    return (
      <button
        type="button"
        onClick={openSettings}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
      >
        <CloudOff size={15} />
        <span>{t('sync.notConfigured')}</span>
      </button>
    );
  }

  let icon = <Cloud size={15} className="text-emerald-500" />;
  let label = t('sync.synced');
  if (s.phase === 'syncing') {
    icon = <RefreshCw size={15} className="animate-spin text-indigo-500" />;
    label = t('sync.syncing');
  } else if (s.phase === 'offline') {
    icon = <CloudOff size={15} className="text-gray-400" />;
    label = t('sync.offline');
  } else if (s.phase === 'error') {
    icon = <AlertTriangle size={15} className="text-red-500" />;
    label = t('sync.error');
  } else if (pending > 0) {
    icon = <CloudUpload size={15} className="text-amber-500" />;
    label = t('sync.pending', { count: pending });
  }

  const title = [
    s.lastSyncedAt
      ? t('sync.lastSynced', { time: formatDateTime(s.lastSyncedAt, i18n.language) })
      : t('sync.never'),
    s.phase === 'error' ? s.error : null,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div>
      {tokenWarning && (
        <button
          type="button"
          onClick={openSettings}
          className="mb-1 flex w-full items-start gap-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-left text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200"
        >
          <KeyRound size={14} className="mt-0.5 shrink-0" />
          <span>
            {tokenWarning === 'expired'
              ? t('sync.tokenExpired')
              : t('sync.tokenExpiring', {
                  date: new Date(s.tokenExpiresAt!).toLocaleDateString(i18n.language),
                })}
          </span>
        </button>
      )}
      <button
        type="button"
        data-testid="sync-status"
        title={title}
        onClick={() => void syncNow()}
        className={cx(
          'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
        )}
      >
        {icon}
        <span className="flex-1 truncate">{label}</span>
        {s.phase !== 'syncing' && <RefreshCw size={12} className="text-gray-400" />}
      </button>
    </div>
  );
}
