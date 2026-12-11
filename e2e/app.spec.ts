import { expect, test, type Page } from '@playwright/test';
import {
  configureSync,
  mockState,
  newNote,
  pasteImage,
  resetMock,
  typeInEditor,
  waitSynced,
} from './helpers';

const errors: string[] = [];

function trackErrors(page: Page) {
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()))
      errors.push(`console: ${m.text()}`);
  });
}

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  await resetMock();
  trackErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('list-title')).toHaveText('所有筆記');
});

test.afterEach(() => {
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Markdown 編輯、預覽、三種模式與同步捲動', async ({ page }) => {
  await newNote(page);
  await typeInEditor(
    page,
    [
      '# 週會紀錄',
      '',
      '**重點**：討論 Q1 預算',
      '',
      '- [ ] 準備簡報',
      '- [x] 寄出議程',
      '',
      '| 項目 | 金額 |',
      '| --- | --- |',
      '| 設備 | 3000 |',
      '',
      '行內公式 $E=mc^2$',
      '',
      '```js',
      'const a = 1;',
      '```',
      '',
      '```mermaid',
      'graph LR',
      '  A --> B',
      '```',
      '',
      '註腳[^1]',
      '',
      '[^1]: 說明',
    ].join('\n'),
  );
  const preview = page.getByTestId('preview');
  await expect(preview.locator('h1')).toHaveText('週會紀錄');
  await expect(preview.locator('table td').first()).toHaveText('設備');
  await expect(preview.locator('.katex').first()).toBeVisible();
  await expect(preview.locator('.hljs-keyword').first()).toHaveText('const');
  await expect(preview.locator('.mermaid-block svg')).toBeVisible({ timeout: 20_000 });
  await expect(preview.locator('.footnotes')).toBeVisible();

  // 註腳連結只在預覽內捲動，不能改到 # 網址（否則會跳離筆記）
  const urlBefore = page.url();
  await preview.locator('sup.footnote-ref a').click();
  await expect(page).toHaveURL(urlBefore);
  await expect(page.getByTestId('editor')).toBeVisible();

  // 標題留空時，列表使用第一行
  await expect(page.getByTestId('note-item').first()).toContainText('週會紀錄');

  // 點預覽中的待辦清單會改原始碼
  await preview.locator('.task-list-item-checkbox').first().click();
  await expect(page.getByTestId('editor')).toContainText('- [x] 準備簡報');

  // 三種模式
  await page.getByRole('button', { name: '編輯', exact: true }).click();
  await expect(preview).toBeHidden();
  await page.getByRole('button', { name: '預覽', exact: true }).click();
  await expect(page.getByTestId('editor')).toBeHidden();
  await page.getByRole('button', { name: '並排', exact: true }).click();
  await expect(preview).toBeVisible();

  // 工具列
  await page.getByTestId('editor').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('\n\n');
  await page.getByRole('button', { name: '粗體' }).click();
  await expect(preview.locator('strong', { hasText: 'bold' })).toBeVisible();

  // 同步捲動：捲動編輯器後預覽也會跟著捲
  const long = Array.from({ length: 120 }, (_, i) => `## 段落 ${i}\n\n內容 ${i}`).join('\n\n');
  await page.keyboard.insertText('\n\n' + long);
  await page.waitForTimeout(800);
  await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop = 0));
  await page.waitForTimeout(200);
  await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop = el.scrollHeight / 2));
  await expect.poll(async () => preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(500);
});

test('貼上圖片會壓縮成 WebP 並顯示', async ({ page }) => {
  await newNote(page);
  await typeInEditor(page, '截圖：\n');
  await pasteImage(page);
  await expect(page.getByTestId('editor')).toContainText('../assets/');
  const img = page.getByTestId('preview').locator('img[data-asset]');
  await expect(img).toHaveAttribute('src', /^blob:/);
  await expect(img).toHaveAttribute('data-asset', /\.webp$/);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(640);
});

test('分類、標籤、顏色、篩選與中文全文檢索', async ({ page }) => {
  // 建立分類與子分類
  page.on('dialog', (d) => d.accept());
  await page.getByTestId('add-category').click();
  await page.getByRole('dialog').locator('input').fill('工作');
  await page.getByTestId('dialog-confirm').click();
  await expect(page.getByRole('navigation').getByText('工作')).toBeVisible();

  // 筆記 A：工作分類 + 標籤
  await newNote(page);
  await page.getByTestId('title-input').fill('季度預算會議');
  await typeInEditor(page, '討論明年的行銷預算與人力規劃');
  await page.getByTestId('category-select').click();
  await page.getByRole('button', { name: '工作' }).last().click();
  await page.getByTestId('tag-input').fill('會議');
  await page.getByTestId('tag-input').press('Enter');
  await page.getByTestId('tag-input').fill('重要');
  await page.getByTestId('tag-input').press('Enter');
  await page.getByTestId('note-color').click();
  await page.getByTitle('#ef4444').click();
  await page.keyboard.press('Escape');

  // 筆記 B
  await newNote(page);
  await page.getByTestId('title-input').fill('京都旅行');
  await typeInEditor(page, '清水寺、伏見稻荷，會議結束後出發');
  await page.getByTestId('tag-input').fill('旅遊');
  await page.getByTestId('tag-input').press('Enter');

  await expect(page.getByTestId('note-item')).toHaveCount(2);

  // 全文檢索（中文詞組）
  await page.getByTestId('search-input').fill('預算');
  await expect(page.getByTestId('note-item')).toHaveCount(1);
  await expect(page.getByTestId('note-item')).toContainText('季度預算會議');
  await expect(page.getByTestId('note-item').locator('mark').first()).toHaveText('預算');
  await page.getByTestId('search-input').fill('伏見');
  await expect(page.getByTestId('note-item')).toContainText('京都旅行');
  await page.getByTestId('search-input').fill('');

  // 依分類
  await page.getByRole('navigation').getByRole('button', { name: '工作', exact: true }).click();
  await expect(page.getByTestId('note-item')).toHaveCount(1);
  await page.getByTestId('nav-all').click();

  // 依標籤（側欄）
  await page.getByRole('navigation').getByRole('button', { name: '旅遊' }).click();
  await expect(page.getByTestId('note-item')).toHaveCount(1);
  await expect(page.getByTestId('note-item')).toContainText('京都旅行');
  await page.getByTestId('nav-all').click();

  // 篩選面板：顏色
  await page.getByTestId('open-filters').click();
  await page.getByTestId('filter-panel').getByLabel('#ef4444').click();
  await expect(page.getByTestId('note-item')).toHaveCount(1);
  await expect(page.getByTestId('note-item')).toContainText('季度預算會議');
  // 存成智慧資料夾
  await page.getByRole('button', { name: '存成智慧資料夾' }).click();
  await page.getByRole('dialog').locator('input').fill('紅色筆記');
  await page.getByTestId('dialog-confirm').click();
  await page.keyboard.press('Escape');
  await page.getByTestId('nav-all').click();
  await expect(page.getByTestId('note-item')).toHaveCount(2);
  await page.getByRole('navigation').getByRole('button', { name: '紅色筆記' }).click();
  await expect(page.getByTestId('note-item')).toHaveCount(1);

  // 釘選
  await page.getByTestId('nav-all').click();
  await page.getByTestId('note-item').filter({ hasText: '京都旅行' }).click();
  await page.getByTestId('pin-toggle').click();
  await expect(page.getByTestId('note-item').first()).toContainText('京都旅行');
});

test('GitHub 同步：兩台裝置、編輯、衝突比較與選擇、版本歷史', async ({ page, browser }) => {
  await newNote(page);
  await page.getByTestId('title-input').fill('同步測試');
  await typeInEditor(page, '第一版內容\n');
  await pasteImage(page, '#10b981');
  await configureSync(page);
  await waitSynced(page);
  let state = await mockState();
  expect(state.files.some((f) => f.startsWith('notes/'))).toBe(true);
  expect(state.files.some((f) => f.startsWith('assets/') && f.endsWith('.webp'))).toBe(true);

  // 第二台裝置（全新的瀏覽器資料）
  const ctx2 = await browser.newContext({
    viewport: { width: 1200, height: 800 },
    serviceWorkers: 'block',
    locale: 'zh-TW',
  });
  const page2 = await ctx2.newPage();
  trackErrors(page2);
  await page2.goto('./');
  await configureSync(page2);
  await waitSynced(page2);
  await page2.getByTestId('note-item').filter({ hasText: '同步測試' }).click();
  await expect(page2.getByTestId('preview')).toContainText('第一版內容');
  // 圖片按需下載
  await expect(page2.getByTestId('preview').locator('img[data-asset]')).toHaveAttribute(
    'src',
    /^blob:/,
  );

  // 裝置 2 修改並同步
  await page2.getByTestId('editor').click();
  await page2.keyboard.press('ControlOrMeta+End');
  await page2.keyboard.insertText('\n裝置 2 新增的內容');
  await page2.waitForTimeout(900);
  await page2.keyboard.press('ControlOrMeta+s');
  await waitSynced(page2);

  // 裝置 1 拉取
  await page.getByTestId('sync-status').click();
  await waitSynced(page);
  await expect(page.getByTestId('preview')).toContainText('裝置 2 新增的內容');

  // 衝突：兩邊同時修改
  await page.getByTestId('editor').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('\n電腦版修改');
  await page2.getByTestId('editor').click();
  await page2.keyboard.press('ControlOrMeta+End');
  await page2.keyboard.insertText('\n手機版修改');
  await page.waitForTimeout(900);
  await page2.waitForTimeout(900);
  await page.getByTestId('sync-status').click();
  await waitSynced(page);
  await page2.getByTestId('sync-status').click();
  await waitSynced(page2);
  // 不會自動建立副本：手機上提示衝突、筆記標上衝突，內容先顯示 GitHub 上的版本
  await expect(page2.getByText('請選擇要保留的版本').first()).toBeVisible();
  await expect(page2.getByTestId('note-item')).toHaveCount(1);
  await expect(page2.getByTestId('conflict-badge')).toHaveCount(1);
  await expect(page2.getByTestId('conflict-banner')).toBeVisible();
  await expect(page2.getByTestId('editor')).toContainText('電腦版修改');

  // 類似 git diff 的比較：− GitHub 上的版本、+ 這台裝置的版本
  await page2.getByTestId('open-conflict').click();
  const diff = page2.getByTestId('conflict-diff');
  await expect(diff).toContainText('電腦版修改');
  await expect(diff).toContainText('手機版修改');
  await expect(diff.locator('div', { hasText: '手機版修改' }).last()).toContainText('+');

  // 選「保留這台裝置的版本」→ 同步後兩台都是手機版
  await page2.getByTestId('keep-local').click();
  await expect(page2.getByTestId('conflict-dialog')).toBeHidden();
  await expect(page2.getByTestId('conflict-badge')).toHaveCount(0);
  await expect(page2.getByTestId('editor')).toContainText('手機版修改');
  await expect(page2.getByTestId('editor')).not.toContainText('電腦版修改');
  await page2.getByTestId('sync-status').click();
  await waitSynced(page2);
  await page.getByTestId('sync-status').click();
  await waitSynced(page);
  await expect(page.getByTestId('editor')).toContainText('手機版修改');
  await expect(page.getByTestId('note-item')).toHaveCount(1);

  // 再製造一次衝突，這次選「兩份都保留」
  await page.getByTestId('editor').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('\n電腦第二次修改');
  await page2.getByTestId('editor').click();
  await page2.keyboard.press('ControlOrMeta+End');
  await page2.keyboard.insertText('\n手機第二次修改');
  await page.waitForTimeout(900);
  await page2.waitForTimeout(900);
  await page.getByTestId('sync-status').click();
  await waitSynced(page);
  await page2.getByTestId('sync-status').click();
  await waitSynced(page2);
  await page2.getByTestId('nav-conflicts').click();
  await page2.getByTestId('keep-both').click();
  await expect(page2.getByTestId('note-item')).toHaveCount(2);
  await expect(page2.getByTestId('note-item').filter({ hasText: '的版本' })).toHaveCount(1);
  await page2.getByTestId('sync-status').click();
  await waitSynced(page2);
  await page.getByTestId('sync-status').click();
  await waitSynced(page);
  await expect(page.getByTestId('note-item')).toHaveCount(2);

  // 版本歷史 + 還原
  await page
    .getByTestId('note-item')
    .filter({ hasText: '同步測試' })
    .filter({ hasNotText: '的版本' })
    .click();
  await page.getByTestId('note-menu').click();
  await page.getByRole('button', { name: '版本歷史' }).click();
  const list = page.getByTestId('history-list').locator('button');
  await expect(list.first()).toBeVisible();
  expect(await list.count()).toBeGreaterThanOrEqual(2);
  await list.last().click();
  await expect(
    page.getByText('- 裝置 2 新增的內容').or(page.getByText('+ 裝置 2 新增的內容')),
  ).toBeVisible();
  await page.getByTestId('history-restore').click();
  await expect(page.getByTestId('editor')).not.toContainText('裝置 2 新增的內容');

  state = await mockState();
  expect(state.commits).toBeGreaterThanOrEqual(4);
  await ctx2.close();
});

test('垃圾桶、範本、日曆、指令面板與語言切換', async ({ page }) => {
  // 從內建範本建立
  await page.getByTestId('new-from-template').click();
  await page.getByRole('button', { name: '會議紀錄' }).click();
  await expect(page.getByTestId('editor')).toContainText('## 議程');
  await expect(page.getByTestId('editor')).not.toContainText('{{date}}');

  // 移到垃圾桶並復原
  await page.getByTestId('note-menu').click();
  await page.getByRole('button', { name: '移到垃圾桶' }).click();
  await expect(page.getByTestId('note-item')).toHaveCount(0);
  await page.getByTestId('nav-trash').click();
  await expect(page.getByTestId('note-item')).toHaveCount(1);
  await page.getByTestId('note-item').click();
  await page.getByTestId('restore-note').click();
  await page.getByTestId('nav-all').click();
  await expect(page.getByTestId('note-item')).toHaveCount(1);

  // 自訂範本
  await page.getByTestId('nav-templates').click();
  await newNote(page, 'new-template');
  await page.getByTestId('title-input').fill('每日站會');
  await typeInEditor(page, '日期：{{date}}\n- 昨天：\n- 今天：');
  await page.getByTestId('nav-all').click();
  await page.getByTestId('new-from-template').click();
  await page.getByRole('button', { name: '每日站會' }).click();
  await expect(page.getByTestId('editor')).toContainText(/日期：\d{4}-\d{2}-\d{2}/);

  // 日曆
  await page.getByTestId('nav-calendar').click();
  await expect(page.getByTestId('calendar')).toBeVisible();
  await page.getByTestId('calendar').getByRole('button', { name: '今天' }).click();
  await expect(page.getByTestId('note-item')).toHaveCount(2);

  // 指令面板
  await page.getByTestId('nav-all').click();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByTestId('palette')).toBeVisible();
  await page.getByTestId('palette-input').fill('站會');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-input')).toHaveValue('每日站會');

  // 反向連結（指令面板開的可能是範本，先回到所有筆記）
  await page.getByTestId('nav-all').click();
  await newNote(page);
  await typeInEditor(page, '參考 [[每日站會]]');
  await page.getByTestId('preview').locator('a.wikilink').click();
  await expect(page.getByTestId('title-input')).toHaveValue('每日站會');
  await page.getByTestId('toggle-backlinks').click();
  await expect(page.getByTestId('backlinks')).toContainText('參考');

  // 切換英文
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByTestId('palette-input').fill('English');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('list-title')).toHaveText('All notes');

  // 深色模式
  await page.keyboard.press('ControlOrMeta+Shift+d');
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('匯出與匯入', async ({ page }) => {
  await newNote(page);
  await page.getByTestId('title-input').fill('匯出測試');
  await typeInEditor(page, '# 匯出\n內容');
  await page.waitForTimeout(800);
  await page.getByTestId('note-menu').click();
  const [md] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '匯出 Markdown' }).click(),
  ]);
  expect(md.suggestedFilename()).toBe('匯出測試.md');

  await page.getByTestId('open-settings').click();
  const [zip] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '匯出全部（zip）' }).click(),
  ]);
  expect(zip.suggestedFilename()).toMatch(/^note-app-\d{4}-\d{2}-\d{2}\.zip$/);
  const zipPath = await zip.path();

  // 清掉資料後匯入 zip
  await page.evaluate(async () => {
    indexedDB.deleteDatabase('note-app');
  });
  await page.reload();
  await expect(page.getByTestId('note-item')).toHaveCount(0);
  await page.getByTestId('open-settings').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '匯入 .md 或 zip' }).click();
  await (await chooser).setFiles(zipPath!);
  await expect(page.getByText('已匯入 1 篇筆記')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('note-item')).toContainText('匯出測試');
});
