# Classroom Live Tracker V0.1（PoC）

香港中學數學及 ICT 教師實時課堂控制與學習追蹤系統 Proof of Concept。

---

## 正式上線網址（課堂直接使用，無需啟動本機伺服器）

本系統已正式託管於 **GitHub Pages + Google Apps Script + 私人 Google Sheets**，平常上課**不需要**開啟本機電腦或執行任何指令，直接瀏覽以下網址即可：

- **系統統一入口（老師與學生共用）**：https://johnathan-lh.github.io/maryknoll_math_web_test/
  - **老師上課**：打開上述入口頁 → 點綠色按鈕 **「開啟正式教師 Dashboard（Google Sheets）」**（只限已授權教師 Google 帳戶進入）→ 建立課堂取得 6 位數代碼。
  - **學生上課**：手機／平板／電腦打開同一個入口頁 → 點選教材 → 輸入 6 位數代碼、班別與學號即可作答。
- **常用教材直達連結**：
  - 主測試教材（9 題）：https://johnathan-lh.github.io/maryknoll_math_web_test/activities/math-demo.html
  - 第二教材（2 題）：https://johnathan-lh.github.io/maryknoll_math_web_test/activities/second-demo.html
  - 圓方程探究（互動課件，19 個檢查點）：https://johnathan-lh.github.io/maryknoll_math_web_test/activities/circle-eq.html
  - GAS 跨網域連通性測試：https://johnathan-lh.github.io/maryknoll_math_web_test/tests/connectivity.html
- **查看 Google Sheets 資料庫紀錄**：打開你的私人 Google Sheets 後，請切換至底部這 **5 個工作表分頁** 查看即時紀錄（不要停在空白的 `Sheet1`）：`Sessions`、`Participants`、`Answers`、`ClassroomState`、`ControlLogs`。

---

## 專案特色

- **HK$0 額外營運成本架構**：HTML5 + CSS3 + Vanilla JS（GitHub Pages）+ Google Apps Script + 私人 Google Sheets。不使用 Firebase、Supabase、付費資料庫或付費 AI API。
- **教師遠端課堂控制**：
  - 個別 Section 鎖定／解鎖（LOCKED / OPEN），重新鎖定保留歷史作答紀錄。
  - 一鍵暫停全班（「請望向老師」全頁遮罩，保留未提交草稿並停止作答計時）與恢復作答。
  - 教師公告與控制狀態確認比例追蹤（例如 `28/30 名學生已確認`）。
- **即時課堂錯答總結（免點擊即時反饋）**：
  - 矩陣表頭第 4 列即時顯示各題最常見錯答與人數，點擊即可開啟完整答案分布。
  - 專屬「即時錯答總結」卡片區自動列出各題 Top 3 錯答排名、人數與佔比長條圖，支援切換「曾犯錯（含已改對）」／「僅目前仍錯」、依最多人錯排序、隱藏標準答案、匿名投影保護（不外洩學號）及一鍵複製講解摘要。
  - 區域 D「最常見錯答」與題目詳情面板同步顯示多項常見錯答及仍錯人數。
- **共用 SDK（`sdk/classroom-tracker.js`）**：不同獨立 HTML 教材只需引入同一份 SDK 即可共用相同後端與資料結構（附 `math-demo.html` 9 題主教材及 `second-demo.html` 2 題跨教材驗證）。
- **本機 Demo Mode**：免設定雲端即可於單一瀏覽器開多份頁測試完整流程與 1–40 名學生模擬器。

---

## 快速開始（本機 Demo Mode）

```bash
cd classroom-live-tracker-poc
npm install
npm run serve
```

開啟瀏覽器前往 `http://127.0.0.1:8787/`：
1. 開啟 **教師 Dashboard**（`teacher/index.html`），建立一節課堂取得 6 位數代碼。
2. 開啟多個分頁前往 **學生測試教材**（`activities/math-demo.html`），以不同虛構學號（`2A01`、`2A02`…）加入測試。

執行自動化測試：
- 單元測試：`npm run test:unit`
- 打包 Google Apps Script 檔案：`npm run build:gas`
- Playwright E2E 與模擬效能測試：`npm run test:e2e`

---

## 檔案與文件導覽

- **AI Agent 開發指引**：[`AGENTS.md`](AGENTS.md)
- **新增／替換 HTML 教材標準流程（SOP）**：[`docs/ADD-OR-REPLACE-ACTIVITY.md`](docs/ADD-OR-REPLACE-ACTIVITY.md)
- **維護與擴充手冊（除錯／遷移後端）**：[`docs/MAINTENANCE.md`](docs/MAINTENANCE.md)
- `sdk/classroom-tracker.js`：通用學生追蹤與控制 SDK
- `activities/`：`registry.json`（單一教材來源）、自動產生的 `registry.js`、`math-demo.html`（9 題）、`second-demo.html`（2 題）、`circle-eq.html`（《圓方程探究》19 檢查點單檔產物）及 `refs/`（靜態參考圖與 PDF）
- `sources/circle-eq/`：《圓方程探究》React + Tailwind + KaTeX + Vite 單檔打包原始碼（執行 `npm run build:circle` 產出 `activities/circle-eq.html`）
- `teacher/`：教師單頁 Dashboard（`index.html`、`dashboard.css`、`dashboard.js`、`stats.js`、`qrcode.js`）
- `backend/shared/`：Node／瀏覽器／GAS 共用核心邏輯（`common.js`、`student-core.js`、`teacher-core.js`、`memory-store.js`）
- `backend/gas/` & `backend/dist/`：Google Apps Script 雙專案原始碼與打包產物
- `demo/`：`mock-backend.js` 本機模擬後端、`simulator.html` 多學生負載模擬器
- `docs/`：`ARCHITECTURE.md`、`DEPLOYMENT.md`、`SDK-INTEGRATION.md`、`MAINTENANCE.md`、`SECURITY.md`、`TEST-REPORT.md`

---

## 已知限制與驗證狀態（誠實揭露）

1. **Google Apps Script 配額與並行限制**：GAS 為免費託管環境，具有官方每日服務呼叫配額、執行時間及同時執行數限制，並非無限制服務；本系統已透過合併輪詢與作答同步、3 秒控制狀態快取、隨機延遲、Exponential Backoff 及降級錯誤提示減輕負載，但仍受 GAS 平台配額約束。
2. **控制延遲屬目標值而非保證**：在 HTTP Polling 架構下，5 至 10 秒的教師控制延遲為正常網路環境之設計目標，非毫秒級即時或服務保證。
3. **離線裝置限制**：完全斷線之裝置無法即時接收遠端暫停指令；SDK 於超過 15 秒未獲新鮮控制狀態後會在本機暫停新作答，教師 Dashboard 亦會標示未確認及可能離線學生。
4. **實測進度**：本機 Demo Mode 與 Fake GAS 單元測試已累積至 15 項單元測試（含錯答分布與摘要測試）及多項 Playwright E2E（含《圓方程探究》及各題錯答總結流程）與 40 人模擬基準測試；真實 Google Apps Script + Google Sheets + GitHub Pages（Connected Mode A）已完成跨網域連通性測試與單學生實機暫停／作答驗證，詳見 [`docs/TEST-REPORT.md`](docs/TEST-REPORT.md)。真實 30–40 人併發 GAS 壓力測試須於真實課堂或經教師批准後執行。
5. **靜態教材限制**：公開於 GitHub Pages 的 HTML/JS 題目內容可被開發者工具檢視，鎖定功能用於課堂節奏管理而非防作弊監考。

---

## 更新紀錄（Changelog）

- **2026-12-08（`ee5d05e`）**：新增「每題最常見錯答即時總結」功能——擴充 `teacher/stats.js` 錯答分布與摘要函式，於教師 Dashboard 新增矩陣表頭錯答列、「即時錯答總結」卡片區（支援口徑切換、排序、隱藏標準答案、匿名投影安全與一鍵複製）及區域 D 多錯答排名，並重新建置 `backend/dist/teacher-app/Dashboard.html` 與補齊單元／E2E 自動化測試。
