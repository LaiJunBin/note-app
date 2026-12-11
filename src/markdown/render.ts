import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import footnote from 'markdown-it-footnote';
import { full as emoji } from 'markdown-it-emoji';
import katexPluginModule from '@vscode/markdown-it-katex';
import hljs from 'highlight.js/lib/common';
import DOMPurify from 'dompurify';

type MD = InstanceType<typeof MarkdownIt>;
type StateInline = Parameters<Parameters<MD['inline']['ruler']['before']>[2]>[0];

const katexPlugin =
  (katexPluginModule as unknown as { default?: typeof katexPluginModule }).default ??
  katexPluginModule;

const ASSET_SRC_RE = /^(?:\.\.\/|\.\/)?assets\/([A-Za-z0-9]+\.[A-Za-z0-9]+)$/;

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

/** [[筆記標題]] 或 [[筆記標題|顯示文字]] */
function wikiLinkPlugin(md: MD) {
  md.inline.ruler.before('link', 'wikilink', (state: StateInline, silent: boolean) => {
    const src = state.src.slice(state.pos);
    const m = src.match(/^\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]/);
    if (!m) return false;
    if (!silent) {
      const token = state.push('wikilink', '', 0);
      token.meta = { target: m[1].trim(), label: (m[2] ?? m[1]).trim() };
    }
    state.pos += m[0].length;
    return true;
  });
  md.renderer.rules.wikilink = (tokens, idx) => {
    const { target, label } = tokens[idx].meta as { target: string; label: string };
    return `<a href="#" class="wikilink" data-wikilink="${escapeHtml(target)}">${escapeHtml(label)}</a>`;
  };
}

/** 每個區塊加上 data-line，用來和編輯器同步捲動、切換待辦清單 */
function sourceLinePlugin(md: MD) {
  md.core.ruler.push('source_line', (state) => {
    for (const token of state.tokens) {
      if (token.map && token.nesting !== -1 && token.type !== 'inline') {
        token.attrSet('data-line', String(token.map[0]));
      }
    }
  });
}

function createMarkdown(): MD {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    breaks: true,
    highlight(code, lang) {
      if (lang && hljs.getLanguage(lang)) {
        try {
          return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
        } catch {
          /* fallthrough */
        }
      }
      return escapeHtml(code);
    },
  });
  md.use(taskLists, { enabled: true });
  md.use(footnote);
  md.use(emoji);
  md.use(katexPlugin, { throwOnError: false, enableFencedBlocks: true });
  md.use(wikiLinkPlugin);
  md.use(sourceLinePlugin);

  // Mermaid：先輸出原始碼，渲染後再交給 mermaid 處理
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token.info.trim() === 'mermaid') {
      const line = token.attrGet('data-line') ?? '';
      return `<div class="mermaid-block" data-line="${line}" data-mermaid="${encodeURIComponent(token.content)}"><pre>${escapeHtml(token.content)}</pre></div>`;
    }
    return fence(tokens, idx, options, env, self);
  };

  // 圖片：repo 內的附件改成 data-asset，渲染後再換成本機的 blob 網址
  const image = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const src = String(token.attrGet('src') ?? '');
    const m = src.match(ASSET_SRC_RE);
    if (m) {
      token.attrSet('src', '');
      token.attrSet('data-asset', m[1]);
      token.attrSet('loading', 'lazy');
    }
    return image(tokens, idx, options, env, self);
  };

  // 連結：附件連結改成 data-asset-link；外部連結開新分頁
  const linkOpen =
    md.renderer.rules.link_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const href = String(token.attrGet('href') ?? '');
    const m = href.match(ASSET_SRC_RE);
    if (m) {
      token.attrSet('href', '#');
      token.attrSet('data-asset-link', m[1]);
    } else if (/^https?:\/\//.test(href)) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener noreferrer');
    }
    return linkOpen(tokens, idx, options, env, self);
  };
  return md;
}

const md = createMarkdown();

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.getAttribute('target') === '_blank') {
    node.setAttribute('rel', 'noopener noreferrer');
  }
  // 外部圖片一律不載入（避免追蹤，也符合 CSP）
  if (node.tagName === 'IMG') {
    const src = node.getAttribute('src') ?? '';
    if (src && !/^(blob:|data:image\/)/.test(src)) node.removeAttribute('src');
  }
});

/** Markdown → 安全的 HTML */
export function renderMarkdown(source: string): string {
  const html = md.render(source);
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    ADD_ATTR: [
      'target',
      'data-line',
      'data-asset',
      'data-asset-link',
      'data-wikilink',
      'data-mermaid',
      'loading',
    ],
    FORBID_TAGS: ['style', 'form', 'iframe', 'object', 'embed'],
  });
}

let mermaidPromise: Promise<typeof import('mermaid').default> | null = null;
let mermaidCounter = 0;
/** 已畫好的圖（主題 + 原始碼 → SVG），打字時不必重畫，也不會閃爍 */
const mermaidCache = new Map<string, string>();

/** 同步套用快取的 Mermaid 圖（在 useLayoutEffect 中呼叫，畫面不會先閃出原始碼） */
export function applyCachedMermaid(root: HTMLElement, dark: boolean): void {
  const theme = dark ? 'dark' : 'default';
  for (const el of root.querySelectorAll<HTMLElement>('.mermaid-block[data-mermaid]')) {
    if (el.dataset.rendered === theme) continue;
    const cached = mermaidCache.get(`${theme}\n${el.getAttribute('data-mermaid')}`);
    if (cached) {
      el.innerHTML = cached;
      el.dataset.rendered = theme;
    }
  }
}

/** 把預覽中的 Mermaid 區塊畫成圖（mermaid 很大，用到時才載入）；切換深淺色時會重畫 */
export async function renderMermaidIn(root: HTMLElement, dark: boolean): Promise<void> {
  const theme = dark ? 'dark' : 'default';
  const blocks = [...root.querySelectorAll<HTMLElement>('.mermaid-block[data-mermaid]')].filter(
    (el) => el.dataset.rendered !== theme,
  );
  if (!blocks.length) return;
  mermaidPromise ??= import('mermaid').then((m) => m.default);
  const mermaid = await mermaidPromise;
  // 用 SVG 文字而不是 HTML 標籤（HTML 標籤在 foreignObject 裡，會被消毒移除）
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme,
    htmlLabels: false,
    flowchart: { htmlLabels: false },
  } as Parameters<typeof mermaid.initialize>[0]);
  for (const el of blocks) {
    // 原始碼以 URI 編碼存放（DOMPurify 會移除含有 --> 的屬性值）
    const encoded = el.getAttribute('data-mermaid') ?? '';
    const code = decodeURIComponent(encoded);
    try {
      const { svg } = await mermaid.render(`mermaid-${++mermaidCounter}`, code);
      const clean = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } });
      if (mermaidCache.size > 200) mermaidCache.clear();
      mermaidCache.set(`${theme}\n${encoded}`, clean);
      el.innerHTML = clean;
    } catch (e) {
      el.innerHTML = `<pre class="mermaid-error">${escapeHtml(String((e as Error).message ?? e))}</pre>`;
    }
    el.dataset.rendered = theme;
  }
}
