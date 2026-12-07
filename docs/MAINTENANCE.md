# 系統維護與擴充手冊（MAINTENANCE）

本文件給**教師本人**及**日後接手維護或擴充本專案的 AI Agent** 參考，說明系統運作邊界、常見改動流程與重要陷阱。

---

## 一、系統運作邊界（哪些檔案只影響 GitHub Pages，哪些要重貼 GAS）

| 改動範圍 | 影響位置 | 是否需要重貼 Google Apps Script？ |
|---|---|---|
| 新增／替換 `activities/*.html`、修改 `activities/registry.json`、修改 `index.html`、`assets/*`、`sdk/classroom-tracker.js`（Mode A） | GitHub Pages 靜態網站 | **不需要**（只要執行 `npm run build:gas` 同步 `registry.js` 並 `git push` 上 GitHub Pages；教師 Dashboard 會自動讀取 `registry.json`） |
| 修改 `teacher/dashboard.js`、`teacher/stats.js`、`teacher/index.html`、`backend/shared/teacher-core.js`、`backend/shared/common.js`、`backend/gas/teacher/*` | `CLT_Teacher_App` | **需要**：執行 `npm run build:gas` 後，將 [backend/dist/teacher-app](file:///c:/Users/User/Documents/Antigravity/2627mathwebtest/classroom-live-tracker-poc/backend/dist/teacher-app) 對應檔案貼回 `CLT_Teacher_App` 並建立 **New version** 部署 |
| 修改 `backend/shared/student-core.js`、`backend/shared/common.js`、`backend/gas/student/*`、`backend/gas/shared/SheetsStore.gs.js` | `CLT_Student_App` | **需要**：執行 `npm run build:gas` 後，將 [backend/dist/student-app](file:///c:/Users/User/Documents/Antigravity/2627mathwebtest/classroom-live-tracker-poc/backend/dist/student-app) 對應檔案貼回 `CLT_Student_App` 並建立 **New version** 部署 |

---

## 二、常見擴充與修改指南（Recipes）

### Recipe 1：新增或替換 HTML 教學活動（零 GAS 改動）

> 完整一步步操作及改寫外部 AI HTML 的詳細檢查清單，請直接參閱 **[`docs/ADD-OR-REPLACE-ACTIVITY.md`](ADD-OR-REPLACE-ACTIVITY.md)**。

1. 在 `activities/` 放入新 HTML（例如 `activities/ch3-linear.html`），可複製 `activities/second-demo.html` 或依 [`ADD-OR-REPLACE-ACTIVITY.md`](ADD-OR-REPLACE-ACTIVITY.md) 接入 `sdk/classroom-tracker.js`。
   - **題號規則**：`questionId` 必須符合 `^[A-Z][0-9]{1,2}$` 且開頭字母與 `sectionId` 相同（例如 Section `A` 內題目為 `A1`, `A2`…；見 `backend/shared/common.js` `validateAnswerRecord`）。
2. 在 [`activities/registry.json`](../activities/registry.json) 新增（或替換）對應物件：
   ```json
   {
     "id": "MATH-CH3-001",
     "version": "0.1.0",
     "title": "中二線性方程互動練習",
     "description": "一元一次方程基礎與應用（共 6 題）",
     "url": "activities/ch3-linear.html",
     "gasPage": "math-demo",
     "sections": [
       {
         "id": "A",
         "title": "Section A：基礎練習",
         "questions": [
           { "id": "A1", "text": "1. 2x + 1 = 9，求 x。", "answer": 4 }
         ]
       }
     ]
   }
   ```
3. 執行 `npm run build:gas`（自動同步 `activities/registry.js`）與 `npm run test:unit`（含 `tests/unit/registry.test.js` 結構與檔案存在驗證）。
4. `git add -A && git commit && git push`。
5. 教師開啟已部署的 GAS Dashboard（或按一次「手動刷新」），下拉選單即自動出現新教材，入口頁 `index.html` 亦自動更新卡片。

### Recipe 2：修改批改邏輯或支援非數字答案（如分數、選擇題、文字）

- **純前端調整**：`activities/math-demo.js` 的 `isNumericAnswerCorrect()` 目前只接受數字；若某個自訂 HTML 活動需要選擇題或分數（如 `"3/4"`、`"(2, 5)"`），該活動可直接自訂評分並將選項／字串傳給 `Classroom.recordAnswer({ ..., answer: '3/4', correct: true/false })`。
- **後端欄位上限**：`backend/shared/common.js` `validateAnswerRecord()` 限制 `answer` 長度 `1–40` 字元；`escapeFormula()` 會自動對公式字元前綴加上 `'` 以防 Sheets／CSV 注入，且純數字（含 `-3`）保留原樣。若未來需要伺服器端批改（防學生在 DevTools 偽造 `correct: true`），須在 `CLTStudentCore` 加入活動答案表驗證。

### Recipe 3：調整輪詢頻率、離線逾時或配額降級

- 學生輪詢預設在活動呼叫 `Classroom.init({ controlPollInterval: 3000, answerSyncInterval: 6000, controlStaleMs: 15000 })` 設定。
- 伺服器端亦可動態調控：`CLTCommon.DEFAULT_POLL_MS`（預設 `3000`）會透過 `publicState.pollMs` 回傳，SDK（`http`/`gas` 模式）會自動採用新的 `pollMs` 作為基礎輪詢間隔，無須改學生端網頁即可在尖峰期放慢全班輪詢。

### Recipe 4：日後遷移後端至 Supabase Realtime 或 Cloudflare Workers + D1

本專案將通訊層完全封裝於兩個函式，遷移時**無須修改任何教材 HTML 或 `Classroom` SDK 公開介面**：
1. **學生端**：修改 [`sdk/classroom-tracker.js`](../sdk/classroom-tracker.js) 內的 `callTransport(action, payload)`（並可新增即時訂閱取代或輔佐 `startPollingLoop()`）。
2. **教師端**：修改 [`teacher/dashboard.js`](../teacher/dashboard.js) 內的 `callTeacherApi(action, payload)`（以及登入身份驗證）。
3. **資料模型對照**：`Sessions`、`Participants`、`Answers`、`ClassroomState`、`ControlLogs` 5 張表欄位可一對一對應至 PostgreSQL (Supabase) 或 SQLite (D1)。

---

## 三、關鍵陷阱與除錯清單（Pitfalls）

1. **GAS 多帳戶／無痕 Cookie 限制**：`HtmlService`（Mode B）在 Chrome 無痕視窗或多 Google 帳戶登入下容易被第三方 Cookie 封鎖而出現 Google Drive 警告；公開教材請堅持使用 **Mode A**（GitHub Pages 靜態頁 + `fetch` 至 GAS `/exec`）。
2. **GAS `TextFinder` 預設不區分大小寫**：`SheetsStore.gs.js` 所有 `createTextFinder` 必須保留 `.matchCase(true)`，否則僅大小寫不同的 `eventId` 會誤判為 `DUPLICATE`。
3. **香港班別 `1E01`–`6E40` 科學記號問題**：Google Sheets 會把 `"1E02"` 自動轉成數字 `100`；`setupSheets()` 必須維持 `Participants!A:F` 與 `Sessions!A:H` 的 `@` 純文字格式。
4. **1000 ms 頻率限制與 SDK 1150 ms 節流**：`student-core.js` 對同一 `participant_id` 的 `sync` 與 `getOwnProgress` 設有 `< 1000 ms` 頻率限制。`sdk/classroom-tracker.js` 的 `ackTimer`、`answerTimer` 與 `rerun` 已保持 `>= 1150 ms` 間隔，切勿縮短至 `< 1050 ms`。
5. **GAS 跨檔案載入順序未定義**：`backend/shared/*.js` 嚴禁在檔案最外層存取其他檔案的全域變數（一律透過 `getCommon()` 等函式於呼叫時解析）。
6. **`tok:` 快取不可續期**：為確保教師按下「重設裝置（`releaseStudent`）」後舊裝置必在 15 秒內失效，`processSync` 不可延長 `'tok:'` 快取壽命。
