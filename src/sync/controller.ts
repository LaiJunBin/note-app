import { create } from 'zustand';
import { db, getSetting, setSetting } from '../db';
import { setAssetDownloader } from '../data/assets';
import { flushPendingEdits, onLocalChange } from '../data/changes';
import i18n from '../i18n';
import { toast } from '../store/toast';
import type { GitHubConfig } from '../types';
import { downloadAsset, getSyncRow, resetSyncState, runSync } from './engine';
import { DEFAULT_API_BASE, GitHubClient, GitHubError } from './github';

export type SyncPhase = 'idle' | 'syncing' | 'error' | 'offline';

interface SyncStatus {
  configured: boolean;
  phase: SyncPhase;
  lastSyncedAt: string | null;
  error: string | null;
  authError: boolean;
  tokenExpiresAt: string | null;
}

export const useSyncStatus = create<SyncStatus>()(() => ({
  configured: false,
  phase: 'idle',
  lastSyncedAt: null,
  error: null,
  authError: false,
  tokenExpiresAt: null,
}));

const IDLE_SYNC_DELAY = 30_000;
const INTERVAL = 5 * 60_000;

let client: GitHubClient | null = null;
let running: Promise<void> | null = null;
let again = false;

export async function getConfig(): Promise<GitHubConfig | null> {
  const cfg = await getSetting<GitHubConfig | null>('github', null);
  return cfg && cfg.token && cfg.owner && cfg.repo ? cfg : null;
}

export function defaultDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Browser';
}

function applyClient(cfg: GitHubConfig | null) {
  client = cfg ? new GitHubClient(cfg) : null;
  setAssetDownloader(client ? (asset) => downloadAsset(client!, asset) : null);
  useSyncStatus.setState({ configured: !!cfg });
}

export function getClient(): GitHubClient | null {
  return client;
}

export async function initSync(): Promise<void> {
  const row = await getSyncRow(db);
  useSyncStatus.setState({
    lastSyncedAt: row.lastSyncedAt,
    tokenExpiresAt: row.tokenExpiresAt,
    error: row.lastError,
  });
  applyClient(await getConfig());
}

export async function saveConfig(cfg: GitHubConfig): Promise<void> {
  const prev = await getConfig();
  const normalized = {
    ...cfg,
    apiBase: cfg.apiBase || DEFAULT_API_BASE,
    branch: cfg.branch || 'main',
  };
  const repoChanged =
    !prev ||
    prev.owner !== normalized.owner ||
    prev.repo !== normalized.repo ||
    prev.branch !== normalized.branch ||
    prev.apiBase !== normalized.apiBase;
  if (repoChanged) await resetSyncState(db);
  await setSetting('github', normalized);
  applyClient(normalized);
  useSyncStatus.setState({ authError: false, error: null });
}

export async function clearConfig(): Promise<void> {
  await setSetting('github', null);
  applyClient(null);
}

export async function testConnection(cfg: GitHubConfig) {
  const c = new GitHubClient({ ...cfg, apiBase: cfg.apiBase || DEFAULT_API_BASE });
  const repo = await c.getRepo();
  return {
    fullName: repo.full_name,
    isPrivate: repo.private,
    canPush: repo.permissions?.push !== false,
  };
}

export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  if (!client) return Promise.resolve();
  if (!navigator.onLine) {
    useSyncStatus.setState({ phase: 'offline' });
    return Promise.resolve();
  }
  const c = client;
  running = (async () => {
    useSyncStatus.setState({ phase: 'syncing' });
    try {
      await flushPendingEdits();
      const deviceName = await getSetting('deviceName', defaultDeviceName());
      const res = await runSync(db, c, {
        deviceName,
        conflictSuffix: i18n.t('note.conflictSuffix'),
        untitled: i18n.t('common.untitled'),
      });
      const row = await getSyncRow(db);
      useSyncStatus.setState({
        phase: 'idle',
        lastSyncedAt: row.lastSyncedAt,
        error: null,
        authError: false,
        tokenExpiresAt: res.tokenExpiresAt ?? row.tokenExpiresAt,
      });
      if (res.conflicts.length) {
        toast(i18n.t('sync.conflicts', { count: res.conflicts.length }), {
          kind: 'warning',
          duration: 10_000,
        });
      }
    } catch (e) {
      const status = e instanceof GitHubError ? e.status : -1;
      const offline = status === 0 && !navigator.onLine;
      useSyncStatus.setState({
        phase: offline ? 'offline' : 'error',
        error: (e as Error).message,
        authError: status === 401,
      });
    } finally {
      running = null;
      if (again) {
        again = false;
        void syncNow();
      }
    }
  })();
  return running;
}

/** 同步時機：打開 App、切回 App、恢復連線、每 5 分鐘、修改後閒置 30 秒 */
export function startSyncScheduler(): () => void {
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncNow();
  };
  const onOnline = () => void syncNow();
  const onOffline = () => useSyncStatus.setState({ phase: 'offline' });
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  const interval = setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow();
  }, INTERVAL);
  const off = onLocalChange(() => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => void syncNow(), IDLE_SYNC_DELAY);
  });
  void syncNow();
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    clearInterval(interval);
    clearTimeout(idleTimer);
    off();
  };
}
