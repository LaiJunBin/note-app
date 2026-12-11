# Note APP

個人用的 Markdown 筆記 PWA。電腦和手機共用同一個 App，透過 GitHub 私有 repo 同步，不需要後端。

![電腦版](docs/images/desktop-light.png)

<table>
  <tr>
    <td width="50%"><img src="docs/images/desktop-dark.png" alt="深色模式"></td>
    <td width="50%"><img src="docs/images/desktop-search.png" alt="中文全文檢索"></td>
  </tr>
  <tr>
    <td align="center">深色模式</td>
    <td align="center">中文全文檢索與關鍵字高亮</td>
  </tr>
</table>

<p>
  <img src="docs/images/mobile-list.png" alt="手機：筆記列表" width="240">
  &nbsp;
  <img src="docs/images/mobile-preview.png" alt="手機：預覽" width="240">
</p>

> 截圖使用示範資料，由 `npm run screenshots` 產生。

## 功能

- **Markdown**：HackMD 式「編輯 / 並排 / 預覽」切換與同步捲動；GFM 表格、待辦清單（點預覽也能打勾）、程式碼高亮、KaTeX 數學公式、Mermaid 圖表、註腳、emoji
- **圖片**：Ctrl+V 貼上、拖曳、手機拍照；自動壓縮成 WebP（最長邊 1920px）；附件上限 20MB
- **整理**：最多 3 層的分類（可以拖拉）、標籤、顏色（分類 / 標籤 / 筆記）、釘選
- **搜尋**：中文全文檢索（單字 + 兩字詞斷詞）、關鍵字高亮、組合篩選（分類、標籤 AND/OR、顏色、日期區間、釘選、有附件）、智慧資料夾、⌘K 指令面板
- **時間**：建立與修改時間、日曆檢視
- **同步**：GitHub Git Data API，一次同步 = 一個 commit；兩台裝置都改了同一篇時，用類似 git diff 的紅綠對照讓你選擇保留哪個版本（或兩份都保留），不會覆蓋資料
- **其他**：版本歷史（比較差異、還原）、`[[筆記連結]]` 與反向連結、範本、垃圾桶（30 天）、深色模式、繁中 / 英文、匯出（MD / HTML / PDF / zip）與匯入、離線使用

## 架構

```
note-app（公開，程式碼）── push ──▶ GitHub Actions（測試 → 部署）──▶ GitHub Pages ──▶ PWA
                                                                    │
                                                  直接呼叫 api.github.com（PAT）
                                                                    ▼
                                                      my-notes（私有 repo：.md + 圖片）
```

詳細設計見 [docs/PLAN.md](docs/PLAN.md)，上線步驟見 [docs/SETUP.md](docs/SETUP.md)。

## 開發

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # 單元測試
npm run e2e       # E2E（需要先 build，指令會自動處理）
npm run screenshots # 重新產生 README 截圖
npm run demo      # 錄製操作示範影片（輸出到 demo-videos/，不進 repo）
```

## 專案結構

```
src/
├─ app/          App 外框、路由、資料 hooks
├─ components/   共用 UI（按鈕、對話框、選單、顏色選擇器）
├─ data/         筆記 / 分類 / 標籤 / 附件的操作
├─ db/           IndexedDB（Dexie）
├─ features/     側欄、列表、編輯器、指令面板、設定、版本歷史、匯出匯入
├─ i18n/         繁中、英文
├─ lib/          frontmatter、時間、圖片壓縮等工具
├─ markdown/     markdown-it 渲染管線（含 DOMPurify 消毒）
├─ search/       中文斷詞、全文索引、篩選
├─ store/        UI 狀態（Zustand）
└─ sync/         GitHub API 客戶端、同步引擎、排程
mock-github/     模擬 GitHub API（測試與錄影用）
e2e/             Playwright E2E 與示範影片腳本
```

## 授權

[MIT](LICENSE)
