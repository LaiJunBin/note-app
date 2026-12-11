import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { diffLines } from 'diff';
import { Loader2, RotateCcw } from 'lucide-react';
import { db } from '../db';
import { updateNote } from '../data/notes';
import { base64ToUtf8 } from '../lib/files';
import { parseNoteFile, type NoteFile } from '../lib/frontmatter';
import { formatDateTime } from '../lib/time';
import { getClient } from '../sync/controller';
import type { CommitInfo } from '../sync/github';
import { toast } from '../store/toast';
import { useUI } from '../store/ui';
import { Button, Modal, Segmented, cx } from '../components/ui';

export function HistoryDialog() {
  const { t, i18n } = useTranslation();
  const { historyNoteId, set } = useUI();
  const note = useLiveQuery(
    () => (historyNoteId ? db.notes.get(historyNoteId) : undefined),
    [historyNoteId],
  );
  const [commits, setCommits] = useState<CommitInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [version, setVersion] = useState<NoteFile | null | 'loading'>(null);
  const [tab, setTab] = useState<'diff' | 'content'>('diff');
  const client = getClient();
  const close = () => set({ historyNoteId: null });

  useEffect(() => {
    setCommits(null);
    setSelected(null);
    setVersion(null);
    setError(null);
    if (!historyNoteId || !client || !note) return;
    client
      .listCommits(note.path)
      .then(setCommits)
      .catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyNoteId, client, note?.path]);

  useEffect(() => {
    if (!selected || !client || !note) return;
    setVersion('loading');
    client
      .getFileAtRef(note.path, selected)
      .then((b64) => setVersion(b64 ? parseNoteFile(base64ToUtf8(b64), note.id) : null))
      .catch((e: Error) => {
        setError(e.message);
        setVersion(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const diff = useMemo(() => {
    if (!note || !version || version === 'loading') return [];
    return diffLines(version.content, note.content);
  }, [note, version]);

  if (!historyNoteId) return null;

  return (
    <Modal open onClose={close} title={t('history.title')} wide>
      {!client ? (
        <p className="py-8 text-center text-sm text-gray-500">{t('history.notConfigured')}</p>
      ) : (
        <div className="flex min-h-[50vh] flex-col gap-3 md:flex-row">
          <div
            className="max-h-48 shrink-0 overflow-y-auto md:max-h-[60vh] md:w-60"
            data-testid="history-list"
          >
            {error && <p className="text-sm text-red-600">{error}</p>}
            {!commits && !error && <Loader2 className="mx-auto mt-6 animate-spin text-gray-400" />}
            {commits?.length === 0 && <p className="text-sm text-gray-500">{t('history.empty')}</p>}
            {commits?.map((c) => (
              <button
                key={c.sha}
                type="button"
                onClick={() => setSelected(c.sha)}
                className={cx(
                  'mb-1 w-full rounded-lg px-3 py-2 text-left text-sm',
                  selected === c.sha
                    ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100'
                    : 'hover:bg-gray-100 dark:hover:bg-gray-700',
                )}
              >
                <div className="font-medium">{formatDateTime(c.date, i18n.language)}</div>
                <div className="truncate text-xs text-gray-500">{c.message}</div>
              </button>
            ))}
          </div>
          <div className="min-w-0 flex-1 rounded-lg border border-gray-200 dark:border-gray-700">
            {!selected ? (
              <p className="p-6 text-center text-sm text-gray-500">{t('history.select')}</p>
            ) : version === 'loading' ? (
              <Loader2 className="mx-auto mt-10 animate-spin text-gray-400" />
            ) : !version ? (
              <p className="p-6 text-center text-sm text-gray-500">{t('history.notFound')}</p>
            ) : (
              <div className="flex h-full flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-2 dark:border-gray-700">
                  <Segmented
                    size="sm"
                    value={tab}
                    onChange={setTab}
                    options={[
                      { value: 'diff', label: t('history.diff') },
                      { value: 'content', label: t('history.content') },
                    ]}
                  />
                  <Button
                    variant="primary"
                    data-testid="history-restore"
                    onClick={async () => {
                      await updateNote(note!.id, {
                        title: version.title,
                        content: version.content,
                        tags: version.tags,
                        category: version.category,
                        color: version.color,
                      });
                      toast(t('history.restored'), { kind: 'success' });
                      close();
                    }}
                  >
                    <RotateCcw size={14} />
                    {t('history.restore')}
                  </Button>
                </div>
                <div className="max-h-[55vh] min-h-0 flex-1 overflow-auto p-3 font-mono text-xs leading-5">
                  {tab === 'content' ? (
                    <pre className="whitespace-pre-wrap">{version.content}</pre>
                  ) : (
                    diff.map((part, i) => (
                      <pre
                        key={i}
                        className={cx(
                          'whitespace-pre-wrap',
                          part.added &&
                            'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
                          part.removed &&
                            'bg-red-50 text-red-800 line-through decoration-red-300 dark:bg-red-950 dark:text-red-200',
                          !part.added && !part.removed && 'text-gray-500',
                        )}
                      >
                        {part.value
                          .replace(/\n$/, '')
                          .split('\n')
                          .map((l) => (part.added ? '+ ' : part.removed ? '- ' : '  ') + l)
                          .join('\n')}
                      </pre>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
