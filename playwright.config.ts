import { defineConfig, devices } from '@playwright/test';

const MOCK_PORT = 8787;
const APP_PORT = 4173;
/** 和 build 時的 BASE_PATH 一致（npm run e2e 用 /note-app/ 模擬 GitHub Pages 的子路徑） */
const BASE = (() => {
  const t = (process.env.BASE_PATH ?? '').trim().replace(/^\/+|\/+$/g, '');
  return t ? `/${t}/` : '/';
})();

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${APP_PORT}${BASE}`,
    serviceWorkers: 'block',
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `node mock-github/server.mjs ${MOCK_PORT}`,
      port: MOCK_PORT,
      reuseExistingServer: false,
    },
    {
      // vite preview 依照 BASE_PATH 在子路徑提供檔案；CSP 等設定在 build 時就寫進 HTML 了
      command: `npx vite preview --host --port ${APP_PORT} --strictPort`,
      url: `http://localhost:${APP_PORT}${BASE}`,
      reuseExistingServer: false,
      env: { BASE_PATH: BASE },
    },
  ],
  projects: [
    {
      name: 'e2e',
      testMatch: /(app|pwa)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 860 } },
    },
    {
      name: 'mobile',
      testMatch: /mobile\.spec\.ts/,
      // macOS 12 上 Playwright 的 WebKit 無法啟動，改用 Chromium 模擬 iPhone 13（尺寸、觸控、UA）
      use: { ...devices['iPhone 13'], browserName: 'chromium' },
    },
    {
      name: 'screenshots',
      testMatch: /screenshots\.spec\.ts/,
      timeout: 300_000,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'demo',
      testMatch: /demo\.spec\.ts/,
      timeout: 900_000,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        video: { mode: 'on', size: { width: 1440, height: 900 } },
      },
    },
  ],
});
