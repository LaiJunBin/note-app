import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { diffLines } from 'diff';
import { Cloud, Copy, Laptop, Loader2 } from 'lucide-react';
import { db, getSetting } from '../db';
import { resolveConflict, type ConflictChoice } from '../data/conflicts';
import { categoryPath } from '../data/meta';
import { displayTitle } from '../lib/note';
import { formatDateTime } from '../lib/time';
import { defaultDeviceName, dismissConflictToast } from '../sync/controller';
import { toast } from '../store/toast';
import { useUI } from '../store/ui';
import type { Category, ConflictRow, Note } from '../types';
import { Button, ColorDot, Modal, cx } from '../components/ui';
import { useCategories } from '../app/hooks';

/** 相同的段落超過這個行數就折疊，只留前後幾行 */
const CONTEXT = 3;

interface DiffLine {
  kind: 'same' | 'remote' | 'local' | 'fold';
  text: string;
  remoteNo?: number;
  localNo?: number;
  folded?: number;
}

/** 產生類似 git diff 的逐行比較（remote = GitHub 上的版本，local = 這台裝置的版本） */
function buildDiff(remote: string, local: string): DiffLine[] {
  const out: DiffLine[] = [];
  let r = 1;
  let l = 1;
  const parts = diffLines(remote, local);
  parts.forEach((part, index) => {
    const lines = part.value.replace(/\n$/, '').split('\n');
    if (part.added) {
      for (const text of lines) out.push({ kind: 'local', text, localNo: l++ });
    } else if (part.removed) {
      for (const text of lines) out.push({ kind: 'remote', text, remoteNo: r++ });
    } else {
      const isFirst = index === 0;
      const isLast = index === parts.length - 1;
      const keepHead = isFirst ? 0 : CONTEXT;
      const keepTail = isLast ? 0 : CONTEXT;
      if (lines.length > keepHead + keepTail + 1) {
        for (const text of lines.slice(0, keepHead))
          out.push({ kind: 'same', text, remoteNo: r++, localNo: l++ });
        const hidden = lines.length - keepHead - keepTail;
        out.push({ kind: 'fold', text: '', folded: hidden });
        r += hidden;
        l += hidden;
        for (const text of lines.slice(lines.length - keepTail))
          out.push({ kind: 'same', text, remoteNo: r++, localNo: l++ });
      } else {
        for (const text of lines) out.push({ kind: 'same', text, remoteNo: r++, localNo: l++ });
      }
    }
  });
  return out;
}

function FieldValue({
  field,
  value,
  categories,
}: {
  field: string;
  value: unknown;
  categories: Category[];
}) {
  const { t } = useTranslation();
  if (field === 'tags')
    return (
      <span>
        {(value as string[]).length ? (value as string[]).map((x) => `#${x}`).join(' ') : '—'}
      </span>
    );
  if (field === 'category')
    return (
      <span>
        {value ? categoryPath(categories, value as string) || '—' : t('nav.uncategorized')}
      </span>
    );
  if (field === 'color')
    return value ? <ColorDot color={value as string} size={12} /> : <span>—</span>;
  if (field === 'pinned') return <span>{value ? '✓' : '—'}</span>;
  return <span>{(value as string) || '—'}</span>;
}

function ConflictView({
  note,
  conflict,
  total,
  onDone,
}: {
  note: Note | null;
  conflict: ConflictRow;
  total: number;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const categories = useCategories();
  const [busy, setBusy] = useState<ConflictChoice | null>(null);
  const untitled = t('common.untitled');
  const remote = note;
  const local = conflict.local;

  const diff = useMemo(
    () => buildDiff(remote?.content ?? '', local.content),
    [remote?.content, local.content],
  );
  const contentChanged = diff.some((d) => d.kind === 'remote' || d.kind === 'local');

  const fieldDiffs = useMemo(() => {
    if (!remote) return [];
    const rows: { field: string; remote: unknown; local: unknown }[] = [];
    if (displayTitle(remote, untitled) !== displayTitle(local, untitled))
      rows.push({
        field: 'title',
        remote: displayTitle(remote, untitled),
        local: displayTitle(local, untitled),
      });
    if ([...remote.tags].sort().join('\n') !== [...local.tags].sort().join('\n'))
      rows.push({ field: 'tags', remote: remote.tags, local: local.tags });
    if (remote.category !== local.category)
      rows.push({ field: 'category', remote: remote.category, local: local.category });
    if (remote.color !== local.color)
      rows.push({ field: 'color', remote: remote.color, local: local.color });
    if (remote.pinned !== local.pinned)
      rows.push({ field: 'pinned', remote: remote.pinned, local: local.pinned });
    return rows;
  }, [remote, local, untitled]);

  const choose = async (choice: ConflictChoice) => {
    setBusy(choice);
    try {
      const device = await getSetting('deviceName', defaultDeviceName());
      await resolveConflict(conflict, choice, t('conflict.copySuffix', { device }));
      toast(t('conflict.resolved'), { kind: 'success' });
      if (total <= 1) onDone();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="conflict-dialog">
      <p className="text-sm text-gray-600 dark:text-gray-300">{t('conflict.banner')}</p>
      {total > 1 && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          {t('conflict.more', { count: total - 1 })}
        </p>
      )}

      {/* 兩個版本的說明 */}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-red-200 bg-red-50/60 p-3 dark:border-red-900 dark:bg-red-950/40">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-red-800 dark:text-red-200">
            <Cloud size={15} /> <span className="font-mono">−</span> {t('conflict.remote')}
          </div>
          <div className="mt-0.5 text-xs text-red-900/70 dark:text-red-200/70">
            {t('conflict.remoteHint')}
          </div>
          {remote && (
            <div className="mt-1 text-xs text-red-900/70 dark:text-red-200/70">
              {t('conflict.modifiedAt', { time: formatDateTime(remote.updated, i18n.language) })}
            </div>
          )}
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800 dark:text-emerald-200">
            <Laptop size={15} /> <span className="font-mono">+</span> {t('conflict.local')}
          </div>
          <div className="mt-0.5 text-xs text-emerald-900/70 dark:text-emerald-200/70">
            {t('conflict.localHint')}
          </div>
          <div className="mt-1 text-xs text-emerald-900/70 dark:text-emerald-200/70">
            {t('conflict.modifiedAt', { time: formatDateTime(local.updated, i18n.language) })}
          </div>
        </div>
      </div>

      {!remote && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {t('conflict.noteDeleted')}
        </p>
      )}

      {/* 標題、標籤等欄位的差異 */}
      {fieldDiffs.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold tracking-wide text-gray-500 uppercase">
            {t('conflict.fields')}
          </div>
          <table className="w-full overflow-hidden rounded-lg border border-gray-200 text-sm dark:border-gray-700">
            <tbody>
              {fieldDiffs.map((row) => (
                <tr
                  key={row.field}
                  className="border-b border-gray-200 last:border-0 dark:border-gray-700"
                >
                  <td className="w-20 bg-gray-50 px-3 py-1.5 text-xs text-gray-500 dark:bg-gray-800">
                    {t(`conflict.field_${row.field}`)}
                  </td>
                  <td className="bg-red-50/60 px-3 py-1.5 dark:bg-red-950/40">
                    <FieldValue field={row.field} value={row.remote} categories={categories} />
                  </td>
                  <td className="bg-emerald-50/60 px-3 py-1.5 dark:bg-emerald-950/40">
                    <FieldValue field={row.field} value={row.local} categories={categories} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 內文差異（類似 git diff） */}
      {remote && !contentChanged ? (
        <p className="text-sm text-gray-500">{t('conflict.sameContent')}</p>
      ) : (
        <div
          className="max-h-[42vh] overflow-auto rounded-lg border border-gray-200 font-mono text-xs leading-5 dark:border-gray-700"
          data-testid="conflict-diff"
        >
          {diff.map((d, i) =>
            d.kind === 'fold' ? (
              <div
                key={i}
                className="bg-gray-50 px-3 py-1 text-center text-gray-400 dark:bg-gray-800/60"
              >
                {t('conflict.unchanged', { count: d.folded })}
              </div>
            ) : (
              <div
                key={i}
                className={cx(
                  'flex',
                  d.kind === 'remote' &&
                    'bg-red-50 text-red-900 dark:bg-red-950/60 dark:text-red-100',
                  d.kind === 'local' &&
                    'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100',
                )}
              >
                <span className="w-9 shrink-0 pr-1 text-right text-gray-400 select-none">
                  {d.remoteNo ?? ''}
                </span>
                <span className="w-9 shrink-0 pr-1 text-right text-gray-400 select-none">
                  {d.localNo ?? ''}
                </span>
                <span className="w-4 shrink-0 text-center select-none">
                  {d.kind === 'remote' ? '−' : d.kind === 'local' ? '+' : ''}
                </span>
                <span className="flex-1 pr-3 break-all whitespace-pre-wrap">{d.text || ' '}</span>
              </div>
            ),
          )}
        </div>
      )}

      {/* 選擇 */}
      <div className="flex flex-col gap-2 border-t border-gray-200 pt-3 sm:flex-row sm:flex-wrap sm:justify-end dark:border-gray-700">
        <Button
          onClick={() => void choose('remote')}
          disabled={!!busy || !remote}
          data-testid="keep-remote"
        >
          {busy === 'remote' ? <Loader2 size={14} className="animate-spin" /> : <Cloud size={14} />}
          {t('conflict.keepRemote')}
        </Button>
        <Button
          onClick={() => void choose('both')}
          disabled={!!busy}
          data-testid="keep-both"
          title={t('conflict.keepBothHint')}
        >
          {busy === 'both' ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
          {t('conflict.keepBoth')}
        </Button>
        <Button
          variant="primary"
          onClick={() => void choose('local')}
          disabled={!!busy}
          data-testid="keep-local"
        >
          {busy === 'local' ? <Loader2 size={14} className="animate-spin" /> : <Laptop size={14} />}
          {t('conflict.keepLocal')}
        </Button>
      </div>
      <p className="text-right text-xs text-gray-400">
        {t('conflict.keepBoth')}：{t('conflict.keepBothHint')}
      </p>
    </div>
  );
}

export function ConflictDialog() {
  const { t } = useTranslation();
  const { conflictNoteId, set } = useUI();
  const conflicts = useLiveQuery(
    () =>
      conflictNoteId ? db.conflicts.where('noteId').equals(conflictNoteId).sortBy('created') : [],
    [conflictNoteId],
  );
  const note = useLiveQuery(
    async () => (conflictNoteId ? ((await db.notes.get(conflictNoteId)) ?? null) : null),
    [conflictNoteId],
  );
  const close = () => set({ conflictNoteId: null });

  useEffect(() => {
    if (conflictNoteId) dismissConflictToast();
  }, [conflictNoteId]);

  if (!conflictNoteId || !conflicts || note === undefined) return null;
  if (!conflicts.length) return null;
  const current = conflicts[0];

  return (
    <Modal
      open
      onClose={close}
      title={`${t('conflict.title')}：${displayTitle(note ?? current.local, t('common.untitled'))}`}
      wide
    >
      <ConflictView
        key={current.id}
        note={note}
        conflict={current}
        total={conflicts.length}
        onDone={close}
      />
    </Modal>
  );
}
