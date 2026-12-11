# Note APP 上線與安裝步驟

照著做完，就能在 Mac（Chrome）和 iPhone 上使用，並透過 GitHub 私有 repo 同步。

> - **程式碼 repo `note-app` 是公開的**（MIT 授權），裡面沒有任何機密
> - **App 部署在 GitHub Pages**，網址公開、不設登入關卡：App 裡沒有任何筆記
> - **筆記 repo `my-notes` 是私有的**，這是唯一要守住的地方：沒有 PAT 就讀不到

需要準備：
- GitHub 帳號（建議開啟兩步驟驗證）
- Mac 上的 Chrome（macOS Monterey 的 Safari 不能安裝 PWA）
- iPhone 上的 Safari

---

## 1. 把程式碼推上 GitHub（公開 repo `note-app`）

1. 在 GitHub 建立一個**公開** repo，名稱為 `note-app`（也可以取別的名字，網址會跟著變），**不要**勾選 README（保持空的）
2. 在專案資料夾執行：

```bash
cd ~/Desktop/github/note-app
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin git@github.com:<你的帳號>/note-app.git
git push -u origin main
```

> `demo-videos/`、`node_modules/`、`dist/`、`.env*` 都在 `.gitignore` 裡，不會被推上去。
> 公開 repo 的所有歷史紀錄都看得到，**任何 Token 都不要寫進程式碼**（這個專案本來就不需要）。

3. 建議開啟保護：repo **Settings → Code security** → 開啟 **Secret scanning** 與 **Push protection**
   （不小心 commit 了 Token，GitHub 會直接擋下）

## 2. 開啟 GitHub Pages

1. `note-app` repo → **Settings → Pages**
2. **Build and deployment → Source** 選 **GitHub Actions**
3. 到 **Actions** 分頁，把第一次執行失敗的「Test & Deploy」按 **Re-run all jobs**（第 1 步 push 時 Pages 還沒開啟）

之後每次 push 到 `main`：先跑測試（lint、單元測試、E2E），**全部通過才會部署**。

網址：`https://<你的帳號>.github.io/note-app/`
- 子路徑由 GitHub 自動提供，程式碼裡沒有寫死帳號或 repo 名稱；fork、改名、綁自訂網域都不用改程式
- 部署完成的網址也會顯示在 Actions 執行結果的 deploy 步驟

## 3. 建立存放筆記的私有 repo `my-notes`

1. 在 GitHub 建立**私有** repo，名稱為 `my-notes`
2. **勾選「Add a README file」**（App 也能處理空的 repo，但初始化過比較保險）

## 4. 建立 Fine-grained Personal Access Token

1. GitHub 右上角頭像 → **Settings** → 左側最下面 **Developer settings**
2. **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
3. 設定：
   - **Token name**：`note-app`
   - **Expiration**：建議 1 年（快到期時 App 會提醒）
   - **Repository access**：**Only select repositories** → 選 `my-notes`
   - **Permissions** → **Repository permissions** → **Contents**：**Read and write**
     （Metadata: Read-only 會自動加上）
4. 按 **Generate token**，**立刻複製**（之後就看不到了）。先存在密碼管理器裡

> 這個 Token 只能讀寫 `my-notes`，就算外洩也碰不到你其他的 repo。
> 如果 `my-notes` 放在 GitHub **組織**底下，組織要先允許使用 Fine-grained token；放在個人帳號則沒有這個問題。

## 5. 安裝 App

- **Mac**：用 Chrome 打開 `https://<你的帳號>.github.io/note-app/` → 網址列右側的「安裝」圖示 → 安裝
- **iPhone**：用 Safari 打開網址 → 分享 → **加入主畫面**

## 6. 第一次打開：設定同步

在每台裝置上：左下角 ⚙ **設定** →

| 欄位 | 填什麼 |
|---|---|
| 裝置名稱 | 例如 `MacBook`、`iPhone`（會出現在 commit 訊息） |
| Personal Access Token | 第 4 步的 Token |
| 擁有者（帳號） | 你的 GitHub 帳號 |
| Repository | `my-notes` |

按 **儲存並同步**。App 會先測試連線：
- repo 是公開的會**警告**
- Token 沒有寫入權限會**擋下**

## 7. 日常使用須知

- **自動儲存**：打字後 0.6 秒存到本機；離開編輯器時也會立刻存
- **同步時機**：打開 App、切回 App、修改後閒置 30 秒、App 開著時每 5 分鐘一次、手動按左下角同步狀態（或 ⌘S）
- **iPhone**：iOS 不能在背景同步，**打開 App 時才會同步**
- **衝突**：兩台裝置都改了同一篇時，筆記會先顯示 GitHub 上的版本，並出現衝突提示（列表上的 ⇄ 圖示、側欄的「待處理的衝突」）。按「比較並選擇」會看到類似 git diff 的紅綠對照，再選擇「保留 GitHub 上的版本」、「保留這台裝置的版本」或「兩份都保留」。還沒選之前，這台裝置的版本會一直保存在本機，不會遺失
- **Token 到期**：到期前 14 天左下角會出現提醒，重新產生後到設定更新
- **新版本**：push 新程式後，App 會顯示「有新版本可用 → 更新」（GitHub Pages 有約 10 分鐘的快取，可能要等幾分鐘才出現）
- **其他人也想用**：把網址給對方，請對方建立自己的私有 repo 和 PAT，在設定裡填自己的資料即可；你們的筆記完全分開
- **備份**：GitHub repo 本身就是備份；也可以在設定裡「匯出全部（zip）」
- **快捷鍵**：⌘K 搜尋/指令、⌘⌥N 新增筆記、⌘S 同步、⌘/ 切換編輯模式、⌘⇧D 深色模式

## 8. 本機開發

```bash
npm install
npm run dev          # 開發伺服器 http://localhost:5173
npm test             # 單元測試（同步引擎、搜尋、frontmatter）
npm run e2e          # build + E2E（在 /note-app/ 子路徑下測試，模擬 GitHub Pages）
npm run screenshots  # build + 重新產生 README 截圖 → docs/images/
npm run demo         # build + 錄製操作示範影片 → demo-videos/note-app-demo.webm（不進 repo）
npm run mock:github  # 只啟動模擬的 GitHub API（http://localhost:8787，token: test-token，repo: me/my-notes）
```

| 環境變數（都不是機密） | 用途 |
|---|---|
| `BASE_PATH` | 網址子路徑；部署時由 GitHub 自動提供，本機預設 `/` |
| `MOCK_GITHUB_ORIGIN` | 只用於測試：讓 CSP 放行本機的模擬 GitHub |
| `ALLOW_FRAMES` | 只用於錄影：允許 App 被放進 iframe |

> 這台 Mac 是 macOS 12，Playwright 固定在 1.55.1（最後一個支援 macOS 12 的版本）。換到較新的 macOS 可以升級。
