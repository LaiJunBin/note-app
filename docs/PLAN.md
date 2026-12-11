# Note APP 開發計畫

> 狀態：Phase 0–5 已實作完成，待部署與實機驗證
> 最後更新：2026-12-11

---

## 1. 目標與原則

一個個人使用的 Markdown 筆記 PWA，電腦和手機共用同一個 App，透過 GitHub 私有 repo 同步。

**設計原則**

- **架構盡量簡單**：只有一個 PWA，不需要後端，也不做桌面 App
- **本機優先**：所有讀寫都先存在裝置上，離線也能用；同步是背景的附加功能
- **同步可以有延遲**：不追求即時，但**絕不遺失資料**
- **資料不被綁住**：筆記就是普通的 `.md` 檔，可以 clone 下來用任何編輯器打開

---

## 2. 架構

```
 note-app（公開 repo，程式碼，MIT）
     │ push main → GitHub Actions：測試通過才 build 並部署
     ▼
 GitHub Pages（https://<帳號>.github.io/note-app/，網址公開，不設登入關卡）
     │ 下載 App 程式（之後由 Service Worker 快取）
     ▼
 ┌───────────────────────┐        ┌───────────────────────┐
 │ 電腦：Chrome 安裝 PWA  │        │ 手機：iOS Safari 加到主畫面 │
 │ IndexedDB（本機資料）   │        │ IndexedDB（本機資料）       │
 └──────────┬────────────┘        └────────────┬──────────┘
            └──── 直接呼叫 api.github.com（PAT）──┘
                              ▼
                 my-notes（私有 repo，筆記資料）
```

- **GitHub Pages 只提供 App 程式**，裡面沒有任何筆記
- **筆記由裝置直接和 GitHub 同步**
- **網址不設登入關卡**：App 程式裡沒有任何筆記或秘密，私有 repo 才是唯一的資料來源，沒有 PAT 就讀不到。其他人也可以用這個 App，搭配自己的私有 repo 和 PAT
- 不使用 WARP / Zero Trust，也不使用 Cloudflare Pages（2026-12-11 決定）：改用 GitHub Pages，少依賴一個服務；程式碼 repo 公開（沒有任何機密）
- 兩個 repo 的角色：
  - `note-app`：程式碼（公開），GitHub Actions 部署時讀取
  - `my-notes`：筆記資料，只有你的裝置會讀寫

---

## 3. 技術選型

| 用途 | 選擇 | 備註 |
|---|---|---|
| 建置工具 | Vite + React + TypeScript | |
| PWA | vite-plugin-pwa（Workbox） | 離線快取、更新提示 |
| 樣式 | Tailwind CSS | 深色模式用 `class` 策略 |
| 狀態管理 | Zustand | 輕量 |
| 路由 | React Router（HashRouter） | GitHub Pages 不會把找不到的路徑導回 index.html，所以用 `#/note/<id>` 這種網址 |
| 本機資料庫 | Dexie（IndexedDB） | |
| 編輯器 | CodeMirror 6 | Markdown 語法高亮、快捷鍵、貼圖 |
| Markdown 渲染 | markdown-it | 每個區塊都帶 `data-line`，用來同步捲動 |
| ├ GFM | 表格、刪除線、待辦清單、自動連結 | |
| ├ 程式碼高亮 | highlight.js（common 語言包，約 35 種） | |
| ├ 數學公式 | KaTeX | |
| ├ 圖表 | Mermaid（用到時才載入） | 體積大，不放進主程式 |
| ├ 其他 | 註腳、`[[wiki 連結]]`、emoji | |
| HTML 消毒 | DOMPurify | **必要**：防止 XSS 竊取 PAT |
| 全文檢索 | MiniSearch + 自訂中文斷詞 | 見第 6 節 |
| Frontmatter | yaml | 解析和產生檔案開頭的資料區 |
| GitHub API | 直接用 `fetch` | 只會用到少數幾個 API，不需要 Octokit |
| ID | ULID | 依時間排序，可以直接當檔名 |
| i18n | i18next + react-i18next | 繁體中文、英文 |
| 測試 | Vitest（單元測試）、Playwright（之後的 E2E 測試） | |

---

## 4. 資料格式

### 4.1 my-notes repo 結構

```
my-notes/
├─ notes/
│  ├─ 01JF3K8XQ2....md
│  └─ ...
├─ assets/
│  ├─ 01JF3M2A7B....webp      ← 圖片
│  └─ 01JF3N9C1D....pdf       ← 附件
├─ templates/
│  └─ 01JF....md              ← 範本，格式跟筆記一樣
└─ meta.json                   ← 分類、標籤顏色、設定
```

- 檔名只用 ULID，**改標題時檔名不變**
- 標題、分類等資訊放在檔案開頭的 frontmatter

### 4.2 筆記格式

```markdown
---
id: 01JF3K8XQ2ABCDEF
title: 週會紀錄
category: 01JF2Z...        # 分類 ID（分類改名時不用改到每篇筆記）
tags: [會議, Q1]            # 標籤直接用名稱，顏色存在 meta.json
color: "#4f8cff"            # 筆記顏色，可以不設
pinned: false
created: 2026-12-11T10:30:00+08:00
updated: 2026-12-11T11:02:00+08:00
deleted: null               # 移到垃圾桶時填入時間，30 天後真正刪除
---

# 內文

![截圖](../assets/01JF3M2A7B.webp)
```

- 圖片使用**相對路徑** `../assets/...`，所以在 GitHub 或 VS Code 上也能正常顯示
- 標題：使用者可以自己改；沒填的話自動取內文第一行

### 4.3 meta.json

```json
{
  "version": 1,
  "categories": [
    { "id": "01JF2Z...", "name": "工作", "parentId": null, "color": "#f59e0b", "order": 0, "updated": "..." },
    { "id": "01JF30...", "name": "會議", "parentId": "01JF2Z...", "color": null, "order": 0, "updated": "..." }
  ],
  "tags": [
    { "name": "會議", "color": "#10b981", "updated": "..." }
  ],
  "savedFilters": []
}
```

- 分類最多 3 層
- 同步時**逐項合併**：每個項目以 `updated` 較新的版本為準，所以電腦和手機各自新增分類也不會互相覆蓋

### 4.4 本機 IndexedDB（Dexie）

| 資料表 | 內容 |
|---|---|
| `notes` | 解析後的筆記資料、內文、`remoteSha`（上次同步時遠端的版本）、`dirty`（本機改過、還沒同步） |
| `assets` | 圖片和附件的 Blob、`remoteSha`、`dirty`、`downloaded`（是否已經下載） |
| `meta` | meta.json 的內容 |
| `sync` | `lastCommitSha`、上次同步時間、錯誤紀錄 |
| `settings` | 語言、主題、編輯器模式、GitHub 設定（PAT、owner、repo） |

---

## 5. 同步流程

### 5.1 什麼時候同步

- 打開 App、從背景切回 App
- 按同步按鈕（或 `Cmd/Ctrl + S`）
- 修改後閒置 30 秒
- App 開著時每 5 分鐘一次
- 離線時跳過，恢復連線後自動同步
- 同步前會先把編輯器裡尚未存檔的輸入存起來

### 5.2 拉取（遠端 → 本機）

1. `GET /repos/{o}/{r}/git/ref/heads/main` 取得最新的 commit。跟 `lastCommitSha` 一樣就結束
2. `GET /git/trees/{sha}?recursive=1` 一次取得所有檔案的路徑和 blob SHA
3. 逐一比對每個檔案的 blob SHA 和本機的 `remoteSha`：
   - 遠端有變、本機沒改 → 下載並更新本機
   - 遠端有變、本機也改了 → **衝突**（見 5.4）
   - 遠端刪除、本機沒改 → 刪除本機的資料
4. 圖片**按需下載**：只先記錄有哪些圖片，打開筆記時才下載並快取

### 5.3 推送（本機 → 遠端）

用 Git Data API，**把所有修改合併成一個 commit**：

1. 對每個 dirty 的檔案建立 blob（圖片用 base64）
2. 以遠端最新的 tree 為基礎建立新的 tree（要刪除的檔案把 `sha` 設成 `null`）
3. 建立 commit，parent 是遠端最新的 commit
4. 更新 ref，**不用 force**。如果失敗（代表遠端剛好有新的 commit）→ 先拉取再重試
5. 成功後清除 dirty 標記、更新 `remoteSha` 和 `lastCommitSha`

commit 訊息範例：`sync(MacBook): 更新 3 篇、新增 1 張圖片`

### 5.4 衝突處理

- 同一篇筆記兩邊都改了 → 筆記先更新成 **GitHub 上的版本**（原本的 ID），**這台裝置的版本存進本機的 `conflicts` 資料表**，不會自動建立任何筆記
- 畫面提示：同步完成時的通知、列表上的 ⇄ 圖示、編輯器上方的提示列、側欄的「待處理的衝突」
- 「比較並選擇」：類似 git diff 的逐行比較（紅色 − 是 GitHub 上的版本、綠色 + 是這台裝置的版本，兩邊各有行號，相同的長段落會折疊），標題 / 標籤 / 分類 / 顏色 / 釘選的差異另外列表
- 三種選擇：
  - **保留 GitHub 上的版本**：丟掉這台裝置的版本
  - **保留這台裝置的版本**：覆蓋筆記，下次同步推上 GitHub
  - **兩份都保留**：這台裝置的版本另存成新筆記，標題加上「（裝置名稱 的版本）」
- 衝突只存在發生衝突的那台裝置（只有它有本機版本），還沒選擇之前不會遺失
- 兩邊改成一模一樣的內容不算衝突
- 2026-12-11 改版：原本是自動建立「（衝突副本）」筆記，使用上不直覺，改成讓使用者比較後選擇

### 5.5 垃圾桶

- 刪除筆記時只把 `deleted` 填入時間（會同步）
- 同步時檢查：`deleted` 超過 30 天的筆記，連同只有它引用的圖片，從 repo 真正刪除
- 真正刪除後還是可以從 git 歷史救回

### 5.6 版本歷史

- `GET /repos/{o}/{r}/commits?path=notes/{id}.md` 列出這篇筆記的所有版本
- 選一個版本可以查看內容、和目前版本比較差異、還原（還原就是建立一個新的修改）

---

## 6. 搜尋與篩選

### 6.1 全文檢索

- MiniSearch 索引這幾個欄位：`title`（權重 ×3）、`tags`（×2）、`content`
- **中文斷詞**：
  - 中文、日文、韓文切成**單字和兩字一組（bigram）**，例如「會議紀錄」→「會、議、紀、錄、會議、議紀、紀錄」
  - 英文和數字以單字為單位，支援前綴比對和容錯比對
- 搜尋結果會**高亮關鍵字**，並顯示命中位置前後的文字
- 索引在本機建立，筆記有變更時增量更新

### 6.2 篩選條件（可以組合）

- 分類（包含子分類）
- 標籤（可以選「全部符合」或「任一符合」）
- 顏色
- 建立或修改日期的區間
- 已釘選、有附件
- 垃圾桶（另外的檢視）

### 6.3 排序

依修改時間、建立時間、標題排序。**已釘選的筆記永遠在最上面。**

### 6.4 儲存的篩選條件（智慧資料夾）

可以把目前的搜尋和篩選條件存成一個項目，顯示在側欄。

---

## 7. 介面

### 7.1 版面（電腦）

```
┌────────────┬──────────────────┬────────────────────────────────┐
│ 側欄        │ 筆記列表           │ 編輯器                          │
│            │ [搜尋框]           │ [標題] [分類▾] [標籤] [顏色] [📌] │
│ 📌 已釘選   │ ┃ 週會紀錄     📌  │ [只編輯｜並排｜只預覽] [工具列]    │
│ 📅 日曆     │ ┃ 工作/會議        │ ┌─────────────┬──────────────┐ │
│ 🗑 垃圾桶   │ ┃ #會議 #Q1        │ │ Markdown    │ 預覽           │ │
│            │ ┃ 12/11 11:02      │ │             │（同步捲動）     │ │
│ 分類        │ ───────────────  │ │             │              │ │
│  ▸ 工作     │ ┃ 讀書筆記         │ └─────────────┴──────────────┘ │
│  ▸ 生活     │   ...             │ 建立 12/11 10:30 · 修改 11:02   │
│ 標籤        │                  │ ● 已同步                        │
│  ● 會議     │                  │                                │
│ 智慧資料夾   │                  │                                │
│ ⚙ 設定      │                  │                                │
└────────────┴──────────────────┴────────────────────────────────┘
```

- **筆記列表只顯示文字資訊**：標題、分類、標籤、日期、釘選狀態，並用左側色條表示筆記顏色。**不顯示圖片縮圖**，圖片只出現在內文
- 同步狀態：已同步 / 同步中 / 有尚未同步的修改 / 離線 / 錯誤

### 7.2 版面（手機）

- 一次只顯示一層：側欄（從左邊滑出的抽屜）→ 筆記列表 → 編輯器
- 編輯器只有「編輯 ｜ 預覽」兩種切換
- 有「拍照或從相簿選擇」的按鈕，也支援長按貼上

### 7.3 編輯器（參考 HackMD）

- 三種模式：**只編輯 ｜ 左右並排 ｜ 只預覽**，會記住上次使用的模式
- 左右並排時**雙向同步捲動**，用渲染結果上的 `data-line` 對應原始碼的行號
- 工具列：粗體、斜體、刪除線、H1～H3、項目清單、編號清單、待辦、引用、程式碼、表格、連結、圖片、數學公式
- `Ctrl/Cmd + V` 貼上圖片 → 壓縮 → 存進本機 → 插入 `![](../assets/xxx.webp)`
- 拖曳檔案進來也可以
- 停止輸入 1 秒後自動儲存到本機

### 7.4 快捷鍵

| 快捷鍵 | 功能 |
|---|---|
| `Cmd/Ctrl + K` | 快速搜尋或指令面板 |
| `Cmd/Ctrl + Option/Alt + N` | 新增筆記（`Cmd + N` 會被瀏覽器攔截成開新視窗） |
| `Cmd/Ctrl + S` | 立即同步 |
| `Cmd/Ctrl + /` | 切換編輯器模式 |
| `Cmd/Ctrl + B / I` | 粗體 / 斜體 |
| `Cmd/Ctrl + Shift + D` | 切換深色模式 |

### 7.5 i18n

- 支援 `zh-TW`、`en`
- 預設跟隨瀏覽器語言，可以在設定裡切換
- 日期格式用 `Intl.DateTimeFormat`，跟著語言改變

---

## 8. 圖片與附件

- 貼上或選擇圖片時：
  - 用 Canvas 縮小到**最長邊 1920px**，轉成 **WebP**（品質 0.85）
  - GIF 保留原檔，才不會失去動畫
  - iPhone 的 HEIC 照片：iOS 選擇照片時通常會自動轉成 JPEG，再依上面的規則處理
- 附件（PDF 等）保留原檔，**單一檔案上限 20MB**
- 檔名：`assets/{ULID}.{副檔名}`

---

## 9. 安全性

PAT 存在瀏覽器裡，所以**防止 XSS 是最重要的事**：

- 渲染出來的 HTML 一律經過 DOMPurify 消毒
- 設定嚴格的 CSP（GitHub Pages 不能設定回應標頭，所以 build 時寫進 `index.html` 的 `<meta>`）：
  - `script-src 'self'`
  - `connect-src 'self' https://api.github.com`
  - `img-src 'self' blob: data:`
- 防止被其他網站用 iframe 嵌入：`<meta>` 不支援 `frame-ancestors`，改由 `src/boot.ts` 偵測到被嵌入時不顯示 App。現代瀏覽器也會把第三方 iframe 的儲存空間分開，被嵌入時讀不到 PAT
- 執行時不載入任何第三方 script，所有套件都打包進 App
- PAT 使用 Fine-grained token：只開 `my-notes` 一個 repo，權限只有 Contents 讀寫，並設定到期日（App 會在快到期時提醒）
- 網址不設登入關卡：擋網址保護不到真正的風險（PAT 外洩、XSS、GitHub 帳號被盜），這些要靠上面幾點與帳號的兩步驟驗證

---

## 10. 開發階段

每個階段結束時都要能實際使用。

### Phase 0：專案建置
- [x] Vite + React + TS + Tailwind + ESLint + Prettier + Vitest
- [x] vite-plugin-pwa（manifest、圖示、離線快取、更新提示）
- [x] i18n 架構（zh-TW / en）
- [x] 深色模式架構
- [x] GitHub Pages 部署（GitHub Actions）與 CSP
- **完成標準**：手機和電腦都能打開網址並安裝成 PWA

### Phase 1：本機筆記核心（先不同步）
- [x] Dexie 資料表
- [x] 筆記的新增、讀取、修改、刪除，以及自動儲存
- [x] HackMD 式編輯器：三種模式、同步捲動、工具列
- [x] Markdown 渲染：GFM、程式碼高亮、KaTeX、Mermaid、註腳
- [x] 貼上、拖曳、選擇圖片，並自動壓縮
- [x] 分類（3 層）、標籤、顏色
- [x] 筆記列表、排序、釘選
- [x] 垃圾桶
- [x] 響應式版面（手機和電腦）
- **完成標準**：單一裝置可以完整使用

### Phase 2：GitHub 同步
- [x] 首次設定畫面（PAT、owner、repo，並驗證連線）
- [x] 拉取、推送（Git Data API，合併成一個 commit）
- [x] 衝突處理：比較差異後選擇保留哪個版本（見 5.4）
- [x] 圖片按需下載
- [x] meta.json 逐項合併
- [x] 同步狀態顯示、錯誤處理、離線佇列
- [x] 垃圾桶 30 天後真正刪除
- [x] 同步邏輯的單元測試（模擬 GitHub API）
- **完成標準**：電腦和手機可以互相同步，人為製造衝突也不會遺失資料

### Phase 3：搜尋與篩選
- [x] MiniSearch 和中文斷詞
- [x] 搜尋結果高亮
- [x] 組合篩選條件
- [x] `Cmd/Ctrl + K` 指令面板
- [x] 智慧資料夾
- [x] 其他快捷鍵

### Phase 4：加分功能
- [x] 版本歷史（查看、比較差異、還原）
- [x] `[[筆記連結]]`（輸入時自動完成）和反向連結
- [x] 範本
- [x] 附件（PDF 等）
- [x] 日曆檢視（依建立或修改日期）
- [x] 匯出：單篇 `.md`、HTML、PDF（列印）；全部打包成 zip
- [x] 匯入：`.md` 檔或 zip

### Phase 5：打磨
- [x] iOS 實機細節（安全區域、鍵盤遮擋、主畫面 App 的行為）— 已實作；**尚待 iPhone 實機驗證**（本機 macOS 12 無法執行 Playwright 的 WebKit）
- [x] 效能（大量筆記時的列表虛擬化、索引建立）— 列表用 CSS `content-visibility`，索引為增量更新
- [x] 無障礙
- [x] Playwright E2E 測試

---

## 11. 專案結構

```
note-app/
├─ docs/PLAN.md
├─ public/
│  └─ icons/
├─ src/
│  ├─ app/                  # 路由、版面、全域狀態
│  ├─ features/
│  │  ├─ notes/             # 筆記列表、新增修改刪除
│  │  ├─ editor/            # CodeMirror、工具列、同步捲動
│  │  ├─ preview/           # markdown-it 渲染管線
│  │  ├─ organize/          # 分類、標籤、顏色
│  │  ├─ search/            # MiniSearch、中文斷詞、篩選
│  │  ├─ sync/              # GitHub API、拉取、推送、衝突處理
│  │  ├─ history/           # 版本歷史
│  │  └─ settings/
│  ├─ db/                   # Dexie 資料表
│  ├─ lib/                  # frontmatter、ULID、圖片壓縮等工具
│  ├─ i18n/
│  │  ├─ zh-TW.json
│  │  └─ en.json
│  └─ main.tsx
├─ index.html
└─ vite.config.ts
```

---

## 12. 部署與設定步驟（你需要操作的部分）

### 12.1 GitHub
1. 建立**公開** repo `note-app`（程式碼），推上程式碼；開啟 Secret scanning 與 Push protection
2. **Settings → Pages → Source** 選 **GitHub Actions**
3. 建立**私有** repo `my-notes`（筆記），勾選「Add a README」初始化
4. 建立 Fine-grained PAT：
   - Settings → Developer settings → Fine-grained tokens → Generate
   - Repository access：Only select repositories → `my-notes`
   - Permissions：Contents → Read and write
   - Expiration：建議 1 年

### 12.2 部署（`.github/workflows/deploy.yml`）
- push 到 `main` → lint、單元測試、E2E → 全部通過才 build 並部署到 GitHub Pages
- 子路徑由 `actions/configure-pages` 提供，build 時以 `BASE_PATH` 帶入；程式碼裡不寫死帳號或 repo 名稱
- PR 只跑測試，不部署

### 12.4 安裝 App
- **Mac**：用 Chrome 打開網址 → 網址列右側的安裝圖示
- **iPhone**：用 Safari 打開網址 → 分享 → 加入主畫面
- 第一次打開時填入 PAT、owner、`my-notes`

---

## 13. 已知限制

| 限制 | 說明 |
|---|---|
| iOS 沒有背景同步 | App 打開時才會同步 |
| Mac Monterey 的 Safari 不能安裝 PWA | 改用 Chrome 或 Edge |
| PAT 存在裝置上 | 用 CSP、DOMPurify、最小權限和到期日降低風險 |
| repo 容量 | GitHub 建議 1GB 以內；因為圖片有壓縮，個人使用多年應該都沒問題 |
| GitHub API 呼叫次數 | 每小時 5000 次，個人使用綽綽有餘 |
| 網址是公開的 | 任何人都能打開 App，但只拿得到空的編輯器；筆記在私有 repo |

---

## 14. 之後可能加入的功能（不在目前範圍內）

- 筆記先加密再推上 GitHub（端對端加密）
- Obsidian 那種邊打邊顯示格式的編輯模式
- App 解鎖密碼（加密存放 PAT）
- AI 摘要、自動建議標籤、語意搜尋
- 把單篇筆記分享成公開連結

---

## 15. 實作紀錄：和原計畫不同的地方

| 項目 | 原計畫 | 實際做法 | 原因 |
|---|---|---|---|
| 新增筆記快捷鍵 | `Cmd + N` | `Cmd + Option + N` | 瀏覽器會攔截 `Cmd + N`（開新視窗） |
| 程式碼高亮 | 各語言按需載入 | highlight.js common 語言包 | 實作簡單，體積可接受 |
| 列表虛擬化 | 虛擬化列表 | CSS `content-visibility: auto` | 個人筆記數量下效果足夠，沒有額外依賴 |
| 同步時機 | 打開 / 切回 / 手動 / 每 5 分鐘 | 另外加上「修改後閒置 30 秒」 | 減少忘記同步的情況 |
| Mermaid 原始碼 | 放在 HTML 屬性 | URI 編碼後再放 | DOMPurify 會移除含有 `-->` 的屬性值 |
| Mermaid 文字標籤 | 預設（HTML 標籤） | 改用 SVG 文字 | HTML 標籤位在 foreignObject 內，會被消毒移除 |
| 網址保護 | Cloudflare Access + WARP | 不設登入關卡 | App 裡沒有資料，私有 repo 才是唯一的資料來源；架構更簡單 |
| 同步衝突 | 自動建立「（衝突副本）」筆記 | git diff 式比較後讓使用者選擇 | 自動副本不直覺，使用者實測後的回饋 |
| 主機 | Cloudflare Pages | GitHub Pages（程式碼 repo 公開，MIT） | 少依賴一個服務 |
| 路由 | 一般網址 `/note/<id>` | `#/note/<id>` | GitHub Pages 沒有 SPA 導回 index.html 的功能 |
| 安全性標頭 | `_headers` 檔 | `<meta>` CSP + `boot.ts` 防嵌入 | GitHub Pages 不能設定回應標頭 |
| E2E 測試 | Playwright（最新版） | Playwright 1.55.1，手機版用 Chromium 模擬 iPhone | 本機是 macOS 12，新版 Playwright 與 WebKit 都不支援 |

## 16. 測試

- **單元測試**（Vitest，34 個）：同步引擎（推送、拉取、衝突保存與三種解決方式、同步中被搶先推送時重試、刪除傳播、垃圾桶清理、附件按需下載、meta.json 合併、空 repo 初始化、Token 到期時間、同步期間的修改）、中文斷詞與搜尋、篩選、frontmatter
- **E2E**（Playwright，9 個）：Markdown 與三種模式與同步捲動、貼圖、分類標籤顏色篩選搜尋、兩台裝置同步、衝突比較與選擇（保留這台裝置 / 兩份都保留）、版本歷史、垃圾桶範本日曆指令面板語言、匯出匯入、PWA 離線、防止被嵌入、iPhone 尺寸流程
- E2E 使用正式 build、在 `/note-app/` 子路徑下執行（模擬 GitHub Pages），CSP 生效，並檢查沒有任何 console 錯誤
- 模擬的 GitHub API 在 `mock-github/`，blob SHA 算法與真正的 git 相同
