/**
 * 錄製操作示範影片：npm run demo
 * 左邊是電腦（localhost）、右邊是 iPhone（127.0.0.1），兩個不同的網址來源 = 兩份獨立的本機資料，
 * 透過模擬的 GitHub API 互相同步。影片輸出在 test-results/，再複製到 demo-videos/。
 */
import { expect, test, type Frame, type Locator } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resetMock } from './helpers';

const BASE = (() => {
  const t = (process.env.BASE_PATH ?? '').trim().replace(/^\/+|\/+$/g, '');
  return t ? `/${t}/` : '/';
})();
const DESK_URL = `http://localhost:4173${BASE}`;
const PHONE_URL = `http://127.0.0.1:4173${BASE}`;
const API = 'http://localhost:8787';

const STAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} body{margin:0;height:100vh;overflow:hidden;font-family:-apple-system,'PingFang TC','Noto Sans TC',sans-serif;
  background:radial-gradient(circle at 20% 0%,#312e81 0%,#111827 55%,#0b1020 100%);color:#fff}
  #cap{position:absolute;top:0;left:0;right:0;height:62px;display:flex;align-items:center;gap:14px;padding:0 26px;
  background:rgba(15,23,42,.75);backdrop-filter:blur(6px);border-bottom:1px solid rgba(255,255,255,.08);z-index:10}
  #step{background:#6366f1;border-radius:999px;padding:4px 12px;font-weight:700;font-size:15px;white-space:nowrap}
  #text{font-size:21px;font-weight:600;letter-spacing:.3px} #sub{font-size:14px;opacity:.7;margin-left:auto;white-space:nowrap}
  .label{position:absolute;font-size:13px;opacity:.8;letter-spacing:.5px}
  #deskWrap{position:absolute;left:18px;top:96px;width:1001px;height:778px;border-radius:12px;overflow:hidden;
  box-shadow:0 20px 50px rgba(0,0,0,.5);background:#fff}
  #desk{width:1300px;height:1010px;border:0;transform:scale(.77);transform-origin:0 0}
  #phoneWrap{position:absolute;left:1034px;top:84px;width:390px;height:800px;border-radius:38px;padding:10px;background:#000;
  box-shadow:0 20px 50px rgba(0,0,0,.55);border:2px solid #374151}
  #phone{width:366px;height:776px;border:0;border-radius:28px;background:#fff}
</style></head><body>
<div id="cap"><span id="step">Note APP</span><span id="text">操作示範</span><span id="sub"></span></div>
<div class="label" style="left:22px;top:72px">💻 電腦（Chrome 安裝的 PWA）</div>
<div id="deskWrap"><iframe id="desk" name="desk" src="${DESK_URL}"></iframe></div>
<div class="label" style="left:1040px;top:66px;display:none">📱 iPhone</div>
<div id="phoneWrap"><iframe id="phone" name="phone" src="${PHONE_URL}"></iframe></div>
</body></html>`;

/** 在每個 iframe 裡畫一個看得見的游標（無頭瀏覽器錄影不會顯示滑鼠） */
const CURSOR_SCRIPT = `
if (window.top !== window) {
  const init = () => {
    if (document.getElementById('__cursor')) return;
    const c = document.createElement('div');
    c.id = '__cursor';
    c.setAttribute('style', 'position:fixed;left:-100px;top:-100px;width:22px;height:22px;border-radius:50%;background:rgba(239,68,68,.45);border:2px solid #fff;box-shadow:0 0 0 2px rgba(239,68,68,.8),0 2px 8px rgba(0,0,0,.35);pointer-events:none;z-index:2147483647;transform:translate(-50%,-50%);transition:transform .12s');
    document.documentElement.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; c.style.display = 'block'; }, true);
    addEventListener('mousedown', () => (c.style.transform = 'translate(-50%,-50%) scale(.6)'), true);
    addEventListener('mouseup', () => (c.style.transform = 'translate(-50%,-50%) scale(1)'), true);
    document.addEventListener('mouseleave', () => (c.style.display = 'none'));
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', init); else init();
}`;

test('Note APP 操作示範', async ({ page, context }, testInfo) => {
  await resetMock();
  await context.addInitScript(CURSOR_SCRIPT);
  // 舞台頁面也放在 localhost，避免 Chrome 的本機網路存取限制擋住 iframe
  await page.route('http://localhost:4173/__demo_stage', (route) =>
    route.fulfill({ body: STAGE, contentType: 'text/html; charset=utf-8' }),
  );
  await page.goto('http://localhost:4173/__demo_stage');
  await page.waitForTimeout(2000);
  const desk = page.frame({ name: 'desk' })!;
  const phone = page.frame({ name: 'phone' })!;
  await expect(desk.getByTestId('list-title')).toBeVisible();
  await expect(phone.getByTestId('list-title')).toBeVisible();

  let stepNo = 0;
  const caption = async (text: string, sub = '', wait = 1400) => {
    stepNo++;
    await page.evaluate(
      ([n, t, s]) => {
        document.getElementById('step')!.textContent = n;
        document.getElementById('text')!.textContent = t;
        document.getElementById('sub')!.textContent = s;
      },
      [String(stepNo).padStart(2, '0'), text, sub],
    );
    await page.waitForTimeout(wait);
  };
  const pause = (ms = 700) => page.waitForTimeout(ms);

  /** 平滑移動游標後點擊 */
  const click = async (loc: Locator) => {
    await loc.waitFor({ state: 'visible' });
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
      await pause(150);
    }
    await loc.click();
    await pause(350);
  };
  const type = async (text: string, delay = 35) => {
    await page.keyboard.type(text, { delay });
  };
  const fill = async (loc: Locator, text: string) => {
    await click(loc);
    await loc.fill('');
    await type(text, 45);
  };
  const editorType = async (f: Frame, text: string, chunked = true) => {
    await click(f.getByTestId('editor'));
    if (!chunked) return page.keyboard.insertText(text);
    for (const line of text.split('\n')) {
      if (line.length > 40) await page.keyboard.insertText(line);
      else await type(line, 18);
      await page.keyboard.insertText('\n');
    }
  };
  const pasteImage = async (f: Frame, color: string, label: string) => {
    await f.evaluate(
      async ([fill, text]) => {
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 640;
        const ctx = canvas.getContext('2d')!;
        const g = ctx.createLinearGradient(0, 0, 1200, 640);
        g.addColorStop(0, fill);
        g.addColorStop(1, '#111827');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 1200, 640);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 72px sans-serif';
        ctx.fillText(text, 80, 340);
        const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
        const dt = new DataTransfer();
        dt.items.add(new File([blob], 'screenshot.png', { type: 'image/png' }));
        document
          .querySelector('.cm-content')!
          .dispatchEvent(
            new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
          );
      },
      [color, label],
    );
  };
  const dialogInput = async (f: Frame, text: string) => {
    const input = f.getByRole('dialog').locator('input');
    await input.waitFor();
    await type(text, 60);
    await pause(300);
    await click(f.getByTestId('dialog-confirm'));
  };
  const configureSync = async (f: Frame, deviceName: string, mobile: boolean) => {
    if (mobile) await click(f.getByTestId('open-sidebar'));
    await click(f.getByTestId('open-settings'));
    if (deviceName) {
      const dn = f.getByRole('dialog').locator('input').first();
      await fill(dn, deviceName);
    }
    await fill(f.getByTestId('cfg-token'), 'github_pat_demo');
    await f.getByTestId('cfg-token').fill('test-token');
    await fill(f.getByTestId('cfg-owner'), 'me');
    await click(f.getByText('進階：API 位址'));
    await f.getByTestId('cfg-api').fill(API);
    await pause(400);
    await click(f.getByTestId('cfg-save'));
    if (mobile) await click(f.getByTestId('open-sidebar'));
    await expect(f.getByTestId('sync-status')).toContainText('已同步', { timeout: 20_000 });
    await pause(1200);
    if (mobile) await click(f.getByTestId('nav-all'));
  };

  // ───────────────────────── 開場 ─────────────────────────
  await caption(
    '左邊是電腦、右邊是 iPhone，兩台裝置各自有獨立的本機資料',
    'Note APP 操作示範',
    2600,
  );

  // ───────────────────────── 分類 ─────────────────────────
  await caption('建立分類「工作」「生活」，以及子分類「會議」', '分類最多 3 層，可以拖拉調整');
  await click(desk.getByTestId('add-category'));
  await dialogInput(desk, '工作');
  await click(desk.getByTestId('add-category'));
  await dialogInput(desk, '生活');
  const workRow = desk.getByRole('navigation').locator('div.group', { hasText: '工作' }).first();
  await workRow.hover();
  await click(workRow.getByRole('button', { name: '更多' }));
  await click(desk.getByRole('button', { name: '新增子分類' }));
  await dialogInput(desk, '會議');
  await pause();

  // ───────────────────────── 新增筆記與 Markdown ─────────────────────────
  await caption(
    '新增筆記：HackMD 式的左右並排，邊打字邊預覽',
    '支援 GFM 表格、待辦清單、程式碼高亮',
  );
  await click(desk.getByTestId('new-note'));
  await fill(desk.getByTestId('title-input'), 'Q1 預算會議');
  await editorType(
    desk,
    [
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
    ].join('\n'),
  );
  await pause(900);
  await caption('數學公式（KaTeX）、程式碼高亮、Mermaid 流程圖', '', 800);
  await editorType(
    desk,
    [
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
      '  B -->|退回| A',
      '```',
    ].join('\n'),
  );
  await pause(2200);

  await caption('點預覽裡的待辦清單，原始碼也會跟著打勾');
  await click(desk.getByTestId('preview').locator('.task-list-item-checkbox').nth(1));
  await pause(1200);

  await caption('切換「編輯 / 並排 / 預覽」三種模式', '快捷鍵 ⌘/');
  await click(desk.getByRole('button', { name: '預覽', exact: true }));
  await pause(1200);
  await click(desk.getByRole('button', { name: '編輯', exact: true }));
  await pause(1000);
  await click(desk.getByRole('button', { name: '並排', exact: true }));
  await pause(800);

  // ───────────────────────── 貼圖 ─────────────────────────
  await caption('直接 Ctrl+V 貼上截圖，自動壓縮成 WebP（最長邊 1920px）');
  await click(desk.getByTestId('editor'));
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('\n\n## 會議白板\n');
  await pasteImage(desk, '#6366f1', '會議白板截圖');
  await pause(1800);
  await desk
    .getByTestId('preview')
    .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }));
  await pause(1800);

  // ───────────────────────── 分類 / 標籤 / 顏色 / 釘選 ─────────────────────────
  await caption('設定分類、標籤、顏色，並釘選到最上面');
  await click(desk.getByTestId('category-select'));
  await click(desk.getByRole('button', { name: '會議', exact: true }).last());
  await click(desk.getByTestId('tag-input'));
  await type('會議', 80);
  await page.keyboard.press('Enter');
  await type('重要', 80);
  await page.keyboard.press('Enter');
  await click(desk.getByTestId('note-color'));
  await click(desk.getByTitle('#ef4444'));
  await page.keyboard.press('Escape');
  await click(desk.getByTestId('pin-toggle'));
  await pause(900);

  // ───────────────────────── 範本 ─────────────────────────
  await caption('從範本建立筆記（會議紀錄、日記、讀書筆記，也能自訂範本）');
  await click(desk.getByTestId('new-from-template'));
  await click(desk.getByRole('button', { name: '日記' }));
  await pause(800);
  await fill(desk.getByTestId('title-input'), '京都旅行日記');
  await click(desk.getByTestId('editor'));
  await page.keyboard.press('ControlOrMeta+End');
  await type('\n清水寺的夜楓很美，下次想去伏見稻荷。參考 [[Q1 預算會議]]', 25);
  await click(desk.getByTestId('tag-input'));
  await type('旅遊', 80);
  await page.keyboard.press('Enter');
  await click(desk.getByTestId('category-select'));
  await click(desk.getByRole('button', { name: '生活', exact: true }).last());
  await pause(800);

  await caption('[[筆記連結]] 可以直接跳轉，對方也會出現「反向連結」');
  await click(desk.getByTestId('preview').locator('a.wikilink'));
  await pause(900);
  await click(desk.getByTestId('toggle-backlinks'));
  await pause(1500);
  await click(desk.getByTestId('toggle-backlinks'));

  // ───────────────────────── 搜尋與篩選 ─────────────────────────
  await caption('中文全文檢索：輸入「伏見」，命中的文字會高亮', '中文用單字 + 兩字詞斷詞');
  await fill(desk.getByTestId('search-input'), '伏見');
  await pause(1600);
  await fill(desk.getByTestId('search-input'), '預算');
  await pause(1400);
  await desk.getByTestId('search-input').fill('');

  await caption('組合篩選：分類、標籤、顏色、日期、釘選、有附件，還能存成智慧資料夾');
  await click(desk.getByTestId('open-filters'));
  await click(desk.getByTestId('filter-panel').getByRole('button', { name: '重要' }));
  await pause(800);
  await click(desk.getByTestId('filter-panel').getByLabel('#ef4444'));
  await pause(1200);
  await click(desk.getByRole('button', { name: '存成智慧資料夾' }));
  await dialogInput(desk, '重要會議');
  await page.keyboard.press('Escape');
  await click(desk.getByTestId('nav-all'));
  await pause(800);

  await caption('⌘K 指令面板：快速找筆記、執行指令');
  await click(desk.getByTestId('list-title'));
  await page.keyboard.press('ControlOrMeta+k');
  await type('京都', 120);
  await pause(1200);
  await page.keyboard.press('Escape');

  await caption('深色模式、中英文切換');
  await page.keyboard.press('ControlOrMeta+Shift+d');
  await pause(1800);
  await page.keyboard.press('ControlOrMeta+k');
  await type('English', 60);
  await page.keyboard.press('Enter');
  await pause(1800);
  await page.keyboard.press('ControlOrMeta+k');
  await type('繁體', 100);
  await page.keyboard.press('Enter');
  await pause(800);
  await page.keyboard.press('ControlOrMeta+Shift+d');
  await pause(600);

  // ───────────────────────── 同步 ─────────────────────────
  await caption(
    '設定 GitHub 同步（PAT + 私有 repo），電腦推送到 GitHub',
    '示範時連到本機模擬的 GitHub API',
  );
  await configureSync(desk, 'MacBook', false);

  await caption('iPhone 設定同一個 repo，筆記和圖片就同步過來了', '圖片在打開筆記時才下載');
  await configureSync(phone, 'iPhone', true);
  await pause(800);
  await click(phone.getByTestId('note-item').filter({ hasText: 'Q1 預算會議' }));
  await click(phone.getByRole('button', { name: '預覽', exact: true }));
  await pause(1200);
  await phone
    .getByTestId('preview')
    .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }));
  await pause(2000);

  await caption('在手機上修改並同步，電腦就收到更新');
  await click(phone.getByRole('button', { name: '編輯', exact: true }));
  await click(phone.getByTestId('editor'));
  await page.keyboard.press('ControlOrMeta+End');
  await type('\n\n## 手機補充\n- [ ] 下週再確認報價', 40);
  await pause(800);
  await click(phone.getByTestId('back'));
  await click(phone.getByTestId('open-sidebar'));
  await click(phone.getByTestId('sync-status'));
  await expect(phone.getByTestId('sync-status')).toContainText('已同步', { timeout: 20_000 });
  await pause(800);
  await click(phone.getByTestId('nav-all'));
  await click(desk.getByTestId('note-item').filter({ hasText: 'Q1 預算會議' }));
  await click(desk.getByTestId('sync-status'));
  await expect(desk.getByTestId('sync-status')).toContainText('已同步', { timeout: 20_000 });
  await desk
    .getByTestId('preview')
    .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }));
  await pause(2200);

  // ───────────────────────── 衝突 ─────────────────────────
  await caption('兩台裝置同時修改同一篇：不會互相覆蓋，用類似 git diff 的比較讓你選擇');
  await click(desk.getByTestId('editor'));
  await page.keyboard.press('ControlOrMeta+End');
  await type('\n電腦：報價已確認', 40);
  await click(phone.getByTestId('note-item').filter({ hasText: 'Q1 預算會議' }));
  await click(phone.getByTestId('editor'));
  await page.keyboard.press('ControlOrMeta+End');
  await type('\n手機：報價還要再談', 40);
  await pause(700);
  await click(desk.getByTestId('sync-status'));
  await expect(desk.getByTestId('sync-status')).toContainText('已同步', { timeout: 20_000 });
  await click(phone.getByTestId('back'));
  await click(phone.getByTestId('open-sidebar'));
  await click(phone.getByTestId('sync-status'));
  await expect(phone.getByText('請選擇要保留的版本').first()).toBeVisible({ timeout: 20_000 });
  await pause(1200);
  await click(phone.getByTestId('nav-conflicts'));
  await pause(2500);
  await phone
    .getByTestId('conflict-diff')
    .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }));
  await pause(1800);
  await caption('選擇「保留這台裝置的版本」、「保留 GitHub 上的版本」或「兩份都保留」');
  await click(phone.getByTestId('keep-local'));
  await pause(1200);
  await click(phone.getByTestId('back'));
  await click(phone.getByTestId('open-sidebar'));
  await click(phone.getByTestId('sync-status'));
  await expect(phone.getByTestId('sync-status')).toContainText('已同步', { timeout: 20_000 });
  await click(phone.getByTestId('nav-all'));
  await click(desk.getByTestId('sync-status'));
  await expect(desk.getByTestId('sync-status')).toContainText('已同步', { timeout: 20_000 });
  await pause(1800);

  // ───────────────────────── 版本歷史 ─────────────────────────
  await caption('版本歷史：每次同步就是一個 git commit，可以比較差異並還原');
  await click(desk.getByTestId('note-menu'));
  await click(desk.getByRole('button', { name: '版本歷史' }));
  const versions = desk.getByTestId('history-list').locator('button');
  await expect(versions.first()).toBeVisible();
  await click(versions.nth(1));
  await pause(2500);
  await page.keyboard.press('Escape');

  // ───────────────────────── 垃圾桶與日曆 ─────────────────────────
  await caption('刪除會先進垃圾桶（30 天後才真正刪除），可以復原');
  await click(desk.getByTestId('note-item').filter({ hasText: '京都旅行日記' }));
  await click(desk.getByTestId('note-menu'));
  await click(desk.getByRole('button', { name: '移到垃圾桶' }));
  await pause(900);
  await click(desk.getByTestId('nav-trash'));
  await pause(800);
  await click(desk.getByTestId('note-item').first());
  await click(desk.getByTestId('restore-note'));
  await pause(800);

  await caption('日曆檢視：依建立或修改日期瀏覽筆記');
  await click(desk.getByTestId('nav-calendar'));
  await click(desk.getByTestId('calendar').getByRole('button', { name: '今天' }));
  await pause(2200);
  await click(desk.getByTestId('nav-all'));

  await caption('完成！資料都是普通的 .md 檔，存在你的 GitHub 私有 repo', 'Note APP', 3500);

  // 複製影片到 demo-videos/
  await page.close();
  const video = page.video();
  if (video) {
    mkdirSync('demo-videos', { recursive: true });
    // saveAs 會等影片寫完
    await video.saveAs('demo-videos/note-app-demo.webm');
    testInfo.annotations.push({ type: 'video', description: 'demo-videos/note-app-demo.webm' });
  }
});
