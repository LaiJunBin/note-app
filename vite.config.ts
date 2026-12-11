/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

/**
 * 子路徑：GitHub Pages 的專案網站是 https://<帳號>.github.io/<repo>/。
 * 部署時由 actions/configure-pages 提供（fork、改名、自訂網域都會自動正確），本機開發與測試預設為 /。
 */
function normalizeBase(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}
const base = normalizeBase(process.env.BASE_PATH);

/** E2E 測試時放行本機的模擬 GitHub API（只影響測試用的 build） */
const mockOrigin = process.env.MOCK_GITHUB_ORIGIN;
/** 錄製示範影片時允許 App 被放進 iframe（只影響錄影用的 build） */
const allowFrames = process.env.ALLOW_FRAMES === '1';

/**
 * GitHub Pages 不能設定自訂回應標頭，所以 CSP 寫在 <meta> 裡。
 * 注意：frame-ancestors 在 <meta> 中無效，防止被嵌入改由 src/frame-guard.ts 處理。
 */
function contentSecurityPolicy(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    `connect-src 'self' https://api.github.com${mockOrigin ? ` ${mockOrigin}` : ''}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: csp },
        injectTo: 'head-prepend',
      },
      {
        tag: 'meta',
        attrs: { name: 'referrer', content: 'no-referrer' },
        injectTo: 'head-prepend',
      },
    ],
  };
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __ALLOW_FRAMES__: JSON.stringify(allowFrames),
  },
  plugins: [
    react(),
    tailwindcss(),
    contentSecurityPolicy(),
    VitePWA({
      registerType: 'prompt',
      // 若之後在網址前面加上登入關卡（例如 Cloudflare Access），manifest 要帶 cookie 才不會被擋
      useCredentials: true,
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
      manifest: {
        name: 'Note APP',
        short_name: 'Note APP',
        description: 'Markdown 筆記，透過 GitHub 私有 repo 同步',
        theme_color: '#4f46e5',
        background_color: '#ffffff',
        lang: 'zh-TW',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // Mermaid 等大型套件也要能離線使用
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // 使用 # 網址，所有頁面都是同一個 index.html
        navigateFallback: `${base}index.html`,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
  },
});
