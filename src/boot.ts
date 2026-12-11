// 在 React 載入前執行：防止被嵌入、套用深色模式

// 1. 防止被其他網站用 iframe 嵌入（GitHub Pages 無法設定 X-Frame-Options / frame-ancestors 標頭）。
//    現代瀏覽器也會把第三方 iframe 的儲存空間分開，被嵌入時本來就讀不到你的 PAT 與筆記。
if (window.top !== window.self && !__ALLOW_FRAMES__) {
  document.documentElement.style.display = 'none';
  throw new Error('Note APP cannot be embedded in a frame');
}

// 2. 深色模式（避免畫面閃爍）
try {
  const theme = localStorage.getItem('theme') ?? 'system';
  const dark =
    theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
} catch {
  /* localStorage 不可用時使用預設淺色 */
}

export {};
