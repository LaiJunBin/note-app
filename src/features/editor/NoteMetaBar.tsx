import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Folder, FolderX } from 'lucide-react';
import { useCategories, useTagColors } from '../../app/hooks';
import { categoryPath } from '../../data/meta';
import { updateNote } from '../../data/notes';
import type { Category, Note } from '../../types';
import { ColorDot, Popover, TagChip, cx } from '../../components/ui';

export function CategorySelect({ note, disabled }: { note: Note; disabled?: boolean }) {
  const { t } = useTranslation();
  const categories = useCategories();
  const flat = useMemo(() => {
    const out: { cat: Category; depth: number }[] = [];
    const walk = (parent: string | null, depth: number) => {
      for (const c of categories.filter((x) => x.parentId === parent)) {
        out.push({ cat: c, depth });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [categories]);
  const current = categories.find((c) => c.id === note.category);
  return (
    <Popover
      trigger={({ toggle }) => (
        <button
          type="button"
          disabled={disabled}
          onClick={toggle}
          data-testid="category-select"
          className="inline-flex max-w-48 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-gray-600 hover:bg-gray-100 disabled:opacity-60 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          {current?.color ? <ColorDot color={current.color} size={8} /> : <Folder size={13} />}
          <span className="truncate">
            {current ? categoryPath(categories, current.id) : t('nav.uncategorized')}
          </span>
        </button>
      )}
    >
      {(close) => (
        <div className="max-h-72 overflow-y-auto">
          <button
            type="button"
            onClick={() => (void updateNote(note.id, { category: null }), close())}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            <FolderX size={14} className="text-gray-400" />
            <span className="flex-1">{t('nav.uncategorized')}</span>
            {!current && <Check size={14} className="text-indigo-600" />}
          </button>
          {flat.map(({ cat, depth }) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => (void updateNote(note.id, { category: cat.id }), close())}
              className="flex w-full items-center gap-2 rounded-lg py-1.5 pr-2.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700"
              style={{ paddingLeft: 10 + depth * 16 }}
            >
              {cat.color ? (
                <ColorDot color={cat.color} size={9} />
              ) : (
                <Folder size={14} className="text-gray-400" />
              )}
              <span className="flex-1 truncate">{cat.name}</span>
              {current?.id === cat.id && <Check size={14} className="text-indigo-600" />}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}

export function TagInput({
  note,
  allTags,
  disabled,
}: {
  note: Note;
  allTags: string[];
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const colors = useTagColors();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestions = useMemo(() => {
    const q = text.trim().toLowerCase();
    return allTags
      .filter((tag) => !note.tags.includes(tag) && (!q || tag.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [allTags, note.tags, text]);

  const add = (raw: string) => {
    const names = raw
      .split(/[,，]/)
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean);
    if (!names.length) return;
    void updateNote(note.id, { tags: [...note.tags, ...names] });
    setText('');
    setHighlight(0);
  };

  return (
    <div className="relative flex min-w-0 flex-1 flex-wrap items-center gap-1">
      {note.tags.map((tag) => (
        <TagChip
          key={tag}
          name={tag}
          color={colors.get(tag)}
          onRemove={
            disabled
              ? undefined
              : () => void updateNote(note.id, { tags: note.tags.filter((x) => x !== tag) })
          }
        />
      ))}
      {!disabled && (
        <input
          ref={inputRef}
          value={text}
          data-testid="tag-input"
          onChange={(e) => {
            setText(e.target.value);
            setHighlight(0);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add(
                suggestions[highlight] &&
                  text.trim() &&
                  suggestions[highlight].toLowerCase().startsWith(text.trim().toLowerCase()) &&
                  e.key === 'Enter'
                  ? suggestions[highlight]
                  : text,
              );
            } else if (e.key === 'Backspace' && !text && note.tags.length) {
              void updateNote(note.id, { tags: note.tags.slice(0, -1) });
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlight((h) => Math.max(h - 1, 0));
            } else if (e.key === 'Escape') {
              inputRef.current?.blur();
            }
          }}
          placeholder={note.tags.length ? '' : t('note.addTag')}
          className="min-w-24 flex-1 bg-transparent py-1 text-xs outline-none placeholder:text-gray-400"
        />
      )}
      {focused && suggestions.length > 0 && (
        <div className="absolute top-full left-0 z-30 mt-1 w-56 rounded-xl border border-gray-200 bg-white p-1 text-sm shadow-lg dark:border-gray-700 dark:bg-gray-800">
          {suggestions.map((s, i) => (
            <button
              key={s}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                add(s);
              }}
              className={cx(
                'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left',
                i === highlight ? 'bg-gray-100 dark:bg-gray-700' : '',
              )}
            >
              <ColorDot color={colors.get(s) ?? '#9ca3af'} size={8} />
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
