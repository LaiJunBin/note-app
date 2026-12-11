import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CheckCircle2, Download, Loader2, Upload } from 'lucide-react';
import { db, getSetting, setSetting } from '../db';
import { setLanguage, type Lang } from '../i18n';
import {
  clearConfig,
  defaultDeviceName,
  getConfig,
  saveConfig,
  syncNow,
  testConnection,
  useSyncStatus,
} from '../sync/controller';
import { DEFAULT_API_BASE } from '../sync/github';
import { askConfirm } from '../store/dialog';
import { toast } from '../store/toast';
import { useUI, type Theme } from '../store/ui';
import type { GitHubConfig } from '../types';
import { Button, Kbd, MOD, Modal, Segmented } from '../components/ui';
import { exportAllZip, importFiles } from './exportImport';

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 dark:border-gray-600 dark:bg-gray-900 dark:focus:ring-indigo-900';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-b border-gray-200 py-4 first:pt-0 last:border-0 dark:border-gray-700">
      <h3 className="text-xs font-semibold tracking-wide text-gray-500 uppercase">{title}</h3>
      {children}
    </section>
  );
}

const EMPTY_CFG: GitHubConfig = {
  token: '',
  owner: '',
  repo: 'my-notes',
  branch: 'main',
  apiBase: DEFAULT_API_BASE,
};

export function SettingsDialog() {
  const { t, i18n } = useTranslation();
  const ui = useUI();
  const sync = useSyncStatus();
  const [cfg, setCfg] = useState<GitHubConfig>(EMPTY_CFG);
  const [deviceName, setDeviceName] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string; warn?: string } | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const stats = useLiveQuery(
    async () => ({ notes: await db.notes.count(), assets: await db.assets.count() }),
    [],
  );

  useEffect(() => {
    if (!ui.settingsOpen) return;
    void (async () => {
      setCfg((await getConfig()) ?? EMPTY_CFG);
      setDeviceName(await getSetting('deviceName', defaultDeviceName()));
      setResult(null);
    })();
  }, [ui.settingsOpen]);

  const close = () => ui.set({ settingsOpen: false });
  const update = (p: Partial<GitHubConfig>) => {
    setCfg((c) => ({ ...c, ...p }));
    setResult(null);
  };

  const runTest = async (): Promise<boolean> => {
    setTesting(true);
    try {
      const r = await testConnection(cfg);
      const warn = !r.isPrivate
        ? t('settings.notPrivate')
        : !r.canPush
          ? t('settings.noPush')
          : undefined;
      setResult({ ok: true, text: t('settings.testOk', { repo: r.fullName }), warn });
      return r.canPush;
    } catch (e) {
      setResult({ ok: false, text: t('settings.testFail', { message: (e as Error).message }) });
      return false;
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (!(await runTest())) return;
    await saveConfig({
      ...cfg,
      owner: cfg.owner.trim(),
      repo: cfg.repo.trim(),
      token: cfg.token.trim(),
    });
    await setSetting('deviceName', deviceName.trim() || defaultDeviceName());
    close();
    void syncNow();
  };

  return (
    <Modal open={ui.settingsOpen} onClose={close} title={t('settings.title')}>
      <Section title={t('settings.general')}>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">{t('settings.language')}</span>
          <Segmented<Lang>
            value={i18n.language === 'en' ? 'en' : 'zh-TW'}
            onChange={setLanguage}
            options={[
              { value: 'zh-TW', label: '繁體中文' },
              { value: 'en', label: 'English' },
            ]}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">{t('settings.theme')}</span>
          <Segmented<Theme>
            value={ui.theme}
            onChange={ui.setTheme}
            options={[
              { value: 'system', label: t('settings.themeSystem') },
              { value: 'light', label: t('settings.themeLight') },
              { value: 'dark', label: t('settings.themeDark') },
            ]}
          />
        </div>
        <Field label={t('settings.deviceName')} hint={t('settings.deviceNameHint')}>
          <input
            className={inputCls}
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            onBlur={() => void setSetting('deviceName', deviceName.trim() || defaultDeviceName())}
          />
        </Field>
      </Section>

      <Section title={t('settings.github')}>
        <Field label={t('settings.token')} hint={t('settings.tokenHint')}>
          <input
            className={inputCls}
            type="password"
            autoComplete="off"
            data-testid="cfg-token"
            value={cfg.token}
            onChange={(e) => update({ token: e.target.value })}
            placeholder="github_pat_…"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('settings.owner')}>
            <input
              className={inputCls}
              data-testid="cfg-owner"
              value={cfg.owner}
              onChange={(e) => update({ owner: e.target.value })}
              autoCapitalize="off"
            />
          </Field>
          <Field label={t('settings.repo')}>
            <input
              className={inputCls}
              data-testid="cfg-repo"
              value={cfg.repo}
              onChange={(e) => update({ repo: e.target.value })}
              autoCapitalize="off"
            />
          </Field>
        </div>
        <button
          type="button"
          className="text-xs text-gray-500 underline"
          onClick={() => setShowAdvanced(!showAdvanced)}
        >
          {t('settings.apiBase')}
        </button>
        {showAdvanced && (
          <div className="grid grid-cols-3 gap-3">
            <Field label={t('settings.branch')}>
              <input
                className={inputCls}
                value={cfg.branch}
                onChange={(e) => update({ branch: e.target.value })}
              />
            </Field>
            <div className="col-span-2">
              <Field label="API">
                <input
                  className={inputCls}
                  data-testid="cfg-api"
                  value={cfg.apiBase}
                  onChange={(e) => update({ apiBase: e.target.value })}
                />
              </Field>
            </div>
          </div>
        )}
        {sync.tokenExpiresAt && (
          <p className="text-xs text-gray-500">
            {t('settings.tokenExpires', {
              date: new Date(sync.tokenExpiresAt).toLocaleDateString(i18n.language),
            })}
          </p>
        )}
        {result && (
          <div
            className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${result.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200'}`}
            data-testid="cfg-result"
          >
            {result.ok ? (
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            ) : (
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            )}
            <div>
              <div>{result.text}</div>
              {result.warn && (
                <div className="mt-1 font-medium text-amber-700 dark:text-amber-300">
                  {result.warn}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => void runTest()}
            disabled={testing || !cfg.token || !cfg.owner || !cfg.repo}
          >
            {testing && <Loader2 size={14} className="animate-spin" />}
            {t('settings.test')}
          </Button>
          <Button
            variant="primary"
            data-testid="cfg-save"
            onClick={() => void save()}
            disabled={testing || !cfg.token || !cfg.owner || !cfg.repo}
          >
            {t('settings.saveAndSync')}
          </Button>
          {sync.configured && (
            <Button
              variant="ghost"
              className="text-red-600"
              onClick={async () => {
                if (await askConfirm(t('settings.disconnectConfirm'))) {
                  await clearConfig();
                  setCfg(EMPTY_CFG);
                }
              }}
            >
              {t('settings.disconnect')}
            </Button>
          )}
        </div>
        {sync.configured && <p className="text-xs text-gray-500">{t('settings.repoChanged')}</p>}
      </Section>

      <Section title={t('settings.data')}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void exportAllZip()}>
            <Download size={14} />
            {t('settings.exportAll')}
          </Button>
          <Button onClick={() => importRef.current?.click()}>
            <Upload size={14} />
            {t('settings.importFiles')}
          </Button>
          <input
            ref={importRef}
            type="file"
            accept=".md,.markdown,.txt,.zip"
            multiple
            hidden
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              const n = await importFiles(files);
              toast(t('settings.importDone', { count: n }), { kind: 'success' });
            }}
          />
        </div>
        {stats && <p className="text-xs text-gray-500">{t('settings.storage', stats)}</p>}
        <Button
          variant="ghost"
          className="px-0 text-red-600"
          onClick={async () => {
            if (await askConfirm(t('settings.resetLocalConfirm'), true)) {
              await db.delete();
              localStorage.clear();
              location.reload();
            }
          }}
        >
          {t('settings.resetLocal')}
        </Button>
      </Section>

      <Section title={t('settings.shortcuts')}>
        <ul className="space-y-1.5 text-sm">
          {[
            [`${MOD}K`, t('shortcuts.palette')],
            [`${MOD}⌥N`, t('shortcuts.newNote')],
            [`${MOD}S`, t('shortcuts.sync')],
            [`${MOD}/`, t('shortcuts.toggleMode')],
            [`${MOD}B / ${MOD}I`, `${t('shortcuts.bold')} / ${t('shortcuts.italic')}`],
            [`${MOD}⇧D`, t('shortcuts.toggleTheme')],
          ].map(([k, v]) => (
            <li key={k} className="flex items-center justify-between">
              <span>{v}</span>
              <Kbd>{k}</Kbd>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('settings.about')}>
        <p className="text-xs text-gray-500">
          Note APP · {t('settings.version')} {__APP_VERSION__}
        </p>
      </Section>
    </Modal>
  );
}
