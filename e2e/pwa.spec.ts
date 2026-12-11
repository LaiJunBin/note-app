import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('PWA：manifest 帶 credentials、離線可開啟、資料保留', async ({ page, context }) => {
  await page.goto('./');
  // Cloudflare Access：manifest 需要 crossorigin="use-credentials"
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'crossorigin',
    'use-credentials',
  );
  const manifest = await (await page.request.get('manifest.webmanifest')).json();
  expect(manifest.name).toBe('Note APP');
  expect(manifest.display).toBe('standalone');

  await page.getByTestId('new-note').click();
  await page.getByTestId('title-input').fill('離線也看得到');
  await page.waitForTimeout(500);

  // 等 Service Worker 接管並完成預先快取
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.ready;
    return !!reg.active && (await caches.keys()).length > 0;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('note-item')).toContainText('離線也看得到');
  await page.getByTestId('note-item').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await context.setOffline(false);
});

test('防止被其他網站用 iframe 嵌入', async ({ page, baseURL }) => {
  await page.route('http://evil.localhost/', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<iframe id="f" src="${baseURL}" width="800" height="600"></iframe>`,
    }),
  );
  await page.goto('http://evil.localhost/');
  const frame = page.frameLocator('#f');
  await page.waitForTimeout(1500);
  await expect(frame.locator('html')).toBeHidden();
  await expect(frame.getByTestId('list-title')).toHaveCount(0);
});
