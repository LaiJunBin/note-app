import { expect, type Page } from '@playwright/test';

export const MOCK = 'http://localhost:8787';

export async function resetMock() {
  await fetch(`${MOCK}/__reset`, { method: 'POST' });
}

export async function mockState(): Promise<{ head: string; commits: number; files: string[] }> {
  return (await (await fetch(`${MOCK}/__state`)).json()) as {
    head: string;
    commits: number;
    files: string[];
  };
}

/** 按下按鈕建立筆記，並等到新的筆記真的打開（網址改變、標題是空的） */
export async function newNote(page: Page, testId = 'new-note') {
  const before = page.url();
  await page.getByTestId(testId).click();
  await expect(page).not.toHaveURL(before);
  await expect(page.getByTestId('title-input')).toHaveValue('');
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** 在 CodeMirror 中輸入（一次插入，比逐字打快） */
export async function typeInEditor(page: Page, text: string) {
  const editor = page.getByTestId('editor');
  await editor.click();
  await page.keyboard.insertText(text);
}

export async function configureSync(page: Page) {
  await page.getByTestId('open-settings').click();
  await page.getByTestId('cfg-token').fill('test-token');
  await page.getByTestId('cfg-owner').fill('me');
  await page.getByTestId('cfg-repo').fill('my-notes');
  await page.getByText('進階：API 位址').click();
  await page.getByTestId('cfg-api').fill(MOCK);
  await page.getByTestId('cfg-save').click();
  await expect(page.getByTestId('sync-status')).toBeVisible();
}

export async function waitSynced(page: Page) {
  await expect(page.getByTestId('sync-status')).toContainText('已同步', { timeout: 15_000 });
}

/** 模擬貼上一張圖片（用 canvas 產生 PNG） */
export async function pasteImage(page: Page, color = '#6366f1') {
  // 點擊會把游標移到點的位置，所以再移到文件結尾，圖片才會貼在最後面
  await page.getByTestId('editor').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.evaluate(async (fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText('Screenshot', 140, 200);
    const blob = await new Promise<Blob>((r) =>
      canvas.toBlob((b: Blob | null) => r(b!), 'image/png'),
    );
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'screenshot.png', { type: 'image/png' }));
    const target = document.querySelector('.cm-content')!;
    target.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
    );
  }, color);
}
