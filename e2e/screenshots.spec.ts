/**
 * 產生 README 用的截圖：npm run screenshots → docs/images/
 * 使用示範資料（不是真實筆記），並連到本機的模擬 GitHub API 顯示「已同步」。
 */
import { expect, test, type Page } from '@playwright/test';
import { configureSync, newNote, pasteImage, resetMock, waitSynced } from './helpers';

const OUT = 'docs/images';

async function addCategory(page: Page, name: string, parent?: string) {
  if (parent) {
    const row = page.getByRole('navigation').locator('div.group', { hasText: parent }).first();
    await row.hover();
    await row.getByRole('button', { name: '更多' }).click();
    await page.getByRole('button', { name: '新增子分類' }).click();
  } else {
    await page.getByTestId('add-category').click();
  }
  await page.getByRole('dialog').locator('input').fill(name);
  await page.getByTestId('dialog-confirm').click();
}

async function writeNote(
  page: Page,
  opts: {
    title: string;
    body: string;
    tags?: string[];
    category?: string;
    color?: string;
    pin?: boolean;
  },
) {
  await newNote(page);
  await page.getByTestId('title-input').fill(opts.title);
  await page.getByTestId('editor').click();
  await page.keyboard.insertText(opts.body);
  for (const tag of opts.tags ?? []) {
    await page.getByTestId('tag-input').fill(tag);
    await page.getByTestId('tag-input').press('Enter');
  }
  if (opts.category) {
    await page.getByTestId('category-select').click();
    await page.getByRole('button', { name: opts.category, exact: true }).last().click();
  }
  if (opts.color) {
    await page.getByTestId('note-color').click();
    await page.getByTitle(opts.color).click();
    await page.keyboard.press('Escape');
  }
  if (opts.pin) await page.getByTestId('pin-toggle').click();
}

async function seed(page: Page) {
  await addCategory(page, '工作');
  await addCategory(page, '會議', '工作');
  await addCategory(page, '生活');
  await addCategory(page, '學習');

  await writeNote(page, {
    title: '讀書筆記：原子習慣',
    body: '# 原子習慣\n\n> 每天進步 1%，一年後會進步 37 倍。\n\n## 四大法則\n1. 讓提示顯而易見\n2. 讓習慣有吸引力\n3. 讓行動輕而易舉\n4. 讓獎賞令人滿足',
    tags: ['閱讀'],
    category: '學習',
    color: '#10b981',
  });
  await writeNote(page, {
    title: '京都旅行日記',
    body: '# 京都五日遊\n\n- [x] 訂機票\n- [x] 訂住宿\n- [ ] 買 ICOCA 卡\n\n清水寺的夜楓很美，下次想去伏見稻荷。',
    tags: ['旅遊'],
    category: '生活',
    color: '#f59e0b',
  });
  await writeNote(page, {
    title: '週會 2026-12-04',
    body: '## 進度\n- 前端：同步功能完成\n- 後端：無\n\n## 下週\n- [ ] iPhone 實機測試',
    tags: ['會議'],
    category: '會議',
  });
  await writeNote(page, {
    title: 'Q1 預算會議',
    body: [
      '# Q1 預算會議',
      '',
      '**時間**：2026-12-11　**地點**：3F 會議室',
      '',
      '## 待辦',
      '- [x] 寄出議程',
      '- [ ] 準備簡報',
      '',
      '## 預算表',
      '| 項目 | 金額 |',
      '| --- | ---: |',
      '| 行銷 | 120,000 |',
      '| 設備 | 45,000 |',
      '',
      '成長率 $r = \\frac{x_1 - x_0}{x_0}$',
      '',
      '```ts',
      'const total = 120_000 + 45_000;',
      '```',
      '',
      '```mermaid',
      'graph LR',
      '  A[提案] --> B{主管審核}',
      '  B -->|通過| C[執行]',
      '```',
      '',
      '## 會議白板',
      '',
    ].join('\n'),
    tags: ['會議', '重要'],
    category: '會議',
    color: '#ef4444',
    pin: true,
  });
  await pasteImage(page, '#6366f1');
  await page.keyboard.insertText('\n\n相關：[[京都旅行日記]]');
}

test('README 截圖', async ({ page, browser }) => {
  await resetMock();
  await page.goto('./');
  await expect(page.getByTestId('list-title')).toBeVisible();
  await seed(page);
  await configureSync(page);
  await waitSynced(page);
  await page.getByTestId('note-item').filter({ hasText: 'Q1 預算會議' }).click();
  await page.locator('.mermaid-block svg').first().waitFor();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/desktop-light.png` });

  await page.keyboard.press('ControlOrMeta+Shift+d');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/desktop-dark.png` });
  await page.keyboard.press('ControlOrMeta+Shift+d');

  // 搜尋 + 篩選
  await page.getByTestId('search-input').fill('伏見');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/desktop-search.png` });

  // 手機：另一台裝置（獨立的瀏覽器資料）同步下來
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-TW',
    serviceWorkers: 'block',
  });
  const m = await phone.newPage();
  await m.goto(page.url().replace(/#.*$/, ''));
  await m.getByTestId('open-sidebar').click();
  await configureSync(m);
  await m.getByTestId('open-sidebar').click();
  await waitSynced(m);
  await m.getByTestId('nav-all').click();
  await m.waitForTimeout(500);
  await m.screenshot({ path: `${OUT}/mobile-list.png` });
  await m.getByTestId('note-item').filter({ hasText: 'Q1 預算會議' }).click();
  await m.getByRole('button', { name: '預覽', exact: true }).click();
  await m.locator('.mermaid-block svg').first().waitFor();
  await m.waitForTimeout(800);
  await m.screenshot({ path: `${OUT}/mobile-preview.png` });
  await phone.close();
});
