import { expect, test } from '@playwright/test';
import {
  configureSync,
  mockState,
  pasteImage,
  resetMock,
  typeInEditor,
  waitSynced,
} from './helpers';

test.beforeEach(async () => {
  await resetMock();
});

test('iPhone：單欄導覽、編輯/預覽切換、貼圖、同步', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page.getByTestId('list-title')).toHaveText('所有筆記');

  // 側欄是抽屜
  await expect(page.getByTestId('nav-all')).not.toBeInViewport();
  await page.getByTestId('open-sidebar').click();
  await expect(page.getByTestId('nav-all')).toBeInViewport();
  await page.getByTestId('nav-all').click();
  await expect(page.getByTestId('nav-all')).not.toBeInViewport();

  // 新增筆記 → 進入編輯器（列表隱藏）
  await page.getByTestId('new-note').click();
  await expect(page.getByTestId('note-list')).toBeHidden();
  await page.getByTestId('title-input').fill('手機筆記');
  await typeInEditor(page, '## 從 iPhone 新增\n- [ ] 待辦');
  await pasteImage(page, '#f59e0b');
  await expect(page.getByTestId('editor')).toContainText('../assets/');
  // WebKit 不支援輸出 WebP 時會改用 JPEG
  const ref = await page.getByTestId('editor').innerText();
  expect(ref).toMatch(/assets\/[A-Z0-9]+\.(webp|jpg)/);

  // 只有「編輯 / 預覽」兩種模式
  await expect(page.getByRole('button', { name: '並排', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '預覽', exact: true }).click();
  await expect(page.getByTestId('preview').locator('h2')).toHaveText('從 iPhone 新增');
  await expect(page.getByTestId('preview').locator('img[data-asset]')).toHaveAttribute(
    'src',
    /^blob:/,
  );
  await page.getByRole('button', { name: '編輯', exact: true }).click();

  // 返回列表
  await page.getByTestId('back').click();
  await expect(page.getByTestId('note-item')).toContainText('手機筆記');

  // 設定同步
  await page.getByTestId('open-sidebar').click();
  await configureSync(page);
  await page.getByTestId('open-sidebar').click();
  await waitSynced(page);
  const state = await mockState();
  expect(state.files.filter((f) => f.startsWith('notes/'))).toHaveLength(1);
  expect(errors).toEqual([]);
});
