import { forwardRef, useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react';
import { getAssetBlob, getAssetUrl, getCachedAssetUrl } from '../../data/assets';
import { db } from '../../db';
import { applyCachedMermaid, renderMarkdown, renderMermaidIn } from '../../markdown/render';

interface Props {
  content: string;
  dark: boolean;
  onToggleTask?: (line: number) => void;
  onWikiLink?: (title: string) => void;
  onScroll?: () => void;
  onRendered?: () => void;
  className?: string;
}

export const Preview = forwardRef<HTMLDivElement, Props>(function Preview(
  { content, dark, onToggleTask, onWikiLink, onScroll, onRendered, className },
  ref,
) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderMarkdown(content), [content]);

  // 在畫面繪製前套用已快取的圖片與 Mermaid 圖，打字時不會閃
  useLayoutEffect(() => {
    const root = bodyRef.current;
    if (!root) return;
    for (const img of root.querySelectorAll<HTMLImageElement>('img[data-asset]')) {
      const url = getCachedAssetUrl(img.dataset.asset!);
      if (url) img.src = url;
    }
    applyCachedMermaid(root, dark);
  }, [html, dark]);

  useEffect(() => {
    const root = bodyRef.current;
    if (!root) return;
    let cancelled = false;
    (async () => {
      for (const img of root.querySelectorAll<HTMLImageElement>('img[data-asset]')) {
        const url = await getAssetUrl(img.dataset.asset!).catch(() => null);
        if (cancelled) return;
        if (url) img.src = url;
        else img.alt = `⚠ ${img.alt || img.dataset.asset}`;
      }
      onRendered?.();
      await renderMermaidIn(root, dark).catch(() => {});
      if (!cancelled) onRendered?.();
    })();
    return () => {
      cancelled = true;
    };
  }, [html, dark, onRendered]);

  const onClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (
      target instanceof HTMLInputElement &&
      target.classList.contains('task-list-item-checkbox')
    ) {
      e.preventDefault();
      const line = target.closest<HTMLElement>('[data-line]')?.dataset.line;
      if (line !== undefined) onToggleTask?.(Number(line));
      return;
    }
    const wiki = target.closest<HTMLAnchorElement>('a.wikilink');
    if (wiki) {
      e.preventDefault();
      onWikiLink?.(wiki.dataset.wikilink ?? '');
      return;
    }
    // 頁內連結（例如註腳 #fn1）：使用 # 網址路由，所以自己捲動，不能改到網址
    const inPage = target.closest<HTMLAnchorElement>(
      'a[href^="#"]:not(.wikilink):not([data-asset-link])',
    );
    if (inPage) {
      e.preventDefault();
      const id = decodeURIComponent(inPage.getAttribute('href')!.slice(1));
      if (id)
        bodyRef.current
          ?.querySelector(`[id="${CSS.escape(id)}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const assetLink = target.closest<HTMLAnchorElement>('a[data-asset-link]');
    if (assetLink) {
      e.preventDefault();
      const id = assetLink.dataset.assetLink!;
      const blob = await getAssetBlob(id);
      if (!blob) return;
      const asset = await db.assets.get(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      if (blob.type === 'application/pdf' || blob.type.startsWith('image/')) a.target = '_blank';
      else a.download = asset?.name ?? id;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  };

  return (
    <div ref={ref} onScroll={onScroll} className={className} data-testid="preview">
      <div
        ref={bodyRef}
        className="markdown-body mx-auto max-w-3xl px-5 pt-4 pb-[40vh]"
        onClick={onClick}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
});
