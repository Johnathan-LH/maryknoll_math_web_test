# 新增或替換 HTML 教學活動標準流程（SOP）

本文件給 **教師本人** 與 **任何接手修改本 Repository 的 AI Agent** 使用，說明如何在**完全不改動 Google Apps Script（GAS）後端**的情況下，新增、改造或替換學生 HTML 教學活動，並確保與教師 Dashboard 及 Google Sheets 100% 兼容。

---

## 一、6 條必須遵守的兼容規則

1. **檔案位置與共用腳本**：新教材 HTML 放於 `activities/` 資料夾內（例如 `activities/ch3-eq.html`），必須引入：
   - `../assets/common.css`
   - `../assets/config.js`
   - `../sdk/classroom-tracker.js`
   - （若支援本機 Demo Mode，一併保留帶 `data-demo-only="true"` 的 `../backend/shared/*` 與 `../demo/mock-backend.js`）
2. **Section 命名規範**：每個 `sectionId` 必須是**單一大寫英文字母**（`"A"`、`"B"`、`"C"`…）。
3. **題號格式規範**：每題 `questionId` 必須符合 `^[A-Z][0-9]{1,2}$`，且**首字母必須與所屬 `sectionId` 相同**（例如 Section `A` 內題目只能叫 `A1`、`A2`…`A99`）。
4. **答案長度上限**：傳給 `Classroom.recordAnswer({ ..., answer })` 的 `answer` 轉為字串後必須為 **1 至 40 字元**（支援數字、分數 `"3/4"`、選項 `"B"`、座標 `"(2,5)"` 等）。
5. **遵守鎖定與全班暫停狀態**：
   - 對每個 Section 的題目容器呼叫 `Classroom.bindSection(sectionId, containerEl)`。
   - 在 `Classroom.onStateChange(...)` 中檢查 `Classroom.canInteract(sectionId)`，為 `false` 時必須禁用所有自訂按鈕、畫布或輸入元件，且不得提供繞過暫停／鎖定遮罩的按鈕。
6. **可讀答案與選項對照（`answerLabel` 與 `options`，必填於選擇題與代碼式作答）**：
   - 教師 Dashboard（「全班答案／選項分布」、「學生作答紀錄」、「最常見錯答」）與匯出 CSV 會依 `activities/registry.json` 將 `Classroom.recordAnswer({ answer })` 的原始值翻譯成老師看得懂的文字。
   - **選擇題／判斷題**：若提交的是選項代碼（例如 `"std"`、`"diff"`、`"A"`、`"yes-h"`），**必須**同時填寫 `answerLabel`（標準答案可讀文字）與完整的 `options` 物件，涵蓋**正確選項及每一個錯誤干擾選項**；`options` 的 key 必須與 `recordAnswer({ answer })` 傳出的字串**完全一致（區分大小寫）**。
   - **多欄位填空題／非數字答案**：例如坐標、半徑、切線方程等，須填寫 `answerLabel`（`teacher/stats.js` 內建支援 `(h,k),r=R`、`(h,k),r2=R2`、`y=a,b` 與 `_` 轉為「未填」的可讀轉換）；其他自訂題型建議直接在 `recordAnswer({ answer })` 傳送簡潔可讀字串（1–40 字元，非純數字時避免以 `=`、`+`、`-`、`@` 開頭，以免觸發試算表公式轉義）。

---

## 二、依情境選擇執行路徑

### 路徑 A：只換題目／快速建立同版面新練習（最快，無需寫新 UI）

1. 複製 [`activities/second-demo.html`](../activities/second-demo.html) 並改名（例如 `activities/ch3-eq.html`）。
2. 修改檔案最底下呼叫的教材編號，例如改成 `'MATH-CH3-001'`：
   ```html
   <script>
     CLTActivityRunner.initActivityPage('MATH-CH3-001');
   </script>
   ```
3. 在 [`activities/registry.json`](../activities/registry.json) 新增（或替換）該筆教材定義（見下方 JSON 範例）。

---

### 路徑 B：將外部 AI 生成的獨立 HTML 互動教材改造成兼容頁面

當老師貼來一份全新生成的 HTML（例如 GeoGebra 模擬、圖形拖拽、選擇題互動頁），Agent 應依以下步驟整合：

1. 將檔案存進 `activities/<activity-slug>.html`。
2. 在 `<head>` 引入 `../assets/common.css`（或在既有樣式後保留 `.clt-overlay`、`.clt-locked-placeholder`、`.hidden` 等類別），並在 `<body>` 最底引入：
   ```html
   <script src="../assets/config.js"></script>
   <script src="../backend/shared/common.js" data-demo-only="true"></script>
   <script src="../backend/shared/memory-store.js" data-demo-only="true"></script>
   <script src="../backend/shared/student-core.js" data-demo-only="true"></script>
   <script src="../backend/shared/teacher-core.js" data-demo-only="true"></script>
   <script src="../demo/mock-backend.js" data-demo-only="true"></script>
   <script src="../sdk/classroom-tracker.js"></script>
   ```
3. 加入學生登入卡片（包含六位數代碼輸入框支援 `?code=` 自動填入、班別預設 `2A`、學號 `01–40` 下拉選單），登入後呼叫 `Classroom.joinSession({ joinCode, className, studentNo })`。
4. 將教材內容依教學進度劃分為 Section `A`、`B`（、`C`…），為每個內容容器呼叫：
   ```javascript
   Classroom.bindSection('A', document.getElementById('section-A-body'));
   ```
5. 初始化並監聽控制狀態：
   ```javascript
   await Classroom.init({
     activityId: 'MATH-CUSTOM-001',
     activityVersion: '0.1.0',
     sections: [
       { id: 'A', title: 'Section A：概念探索' },
       { id: 'B', title: 'Section B：應用題' }
     ]
   });

   Classroom.onStateChange(function (state) {
     // 更新公告欄、連線狀態徽章，並依 Classroom.canInteract('A') 啟用/停用自訂互動元件
   });
   ```
6. 每次學生提交或完成一題時呼叫：
   ```javascript
   if (Classroom.canInteract(sectionId)) {
     await Classroom.recordAnswer({
       sectionId: sectionId,     // 例如 'A'
       questionId: questionId,   // 例如 'A1'
       answer: userAnswerStr,    // 1–40 字元
       correct: isCorrectBool,   // boolean
       attempt: attemptCount,    // 1..99 整數
       durationMs: elapsedMs     // Classroom.timer.stop(questionId)
     });
   }
   ```
   並於輸入變動時呼叫 `Classroom.saveDraft(questionId, value)` 保存未提交草稿。
7. 在 [`activities/registry.json`](../activities/registry.json) 登記這份新教材，讓首頁 `index.html` 與教師 Dashboard 下拉選單自動顯示該教材與其題號矩陣；若教材包含選擇題或代碼式作答，**務必填寫 `answerLabel` 及完整的 `options` 對照表**（包含所有正確與錯誤選項）。

---

### 路徑 B-2：將外部 React / Vite 專案（如 Grok App Builder）抽離核心並打包成單一 HTML

若老師提供的是 React / Vite / Tailwind 專案壓縮包（例如 Grok App Builder 匯出包），不需要把整套平台路由或認證／資料庫樣板搬進來，可依此標準範本整合（實際範例見 [`sources/circle-eq/`](../sources/circle-eq/package.json)）：

1. **僅抽離核心教學元件**：將課程 UI 與互動元件放進 `sources/<activity-slug>/src/`，丟棄 `.grok/`、`.vercel/`、平台 auth／DB／multiplayer 樣板；靜態圖片或 PDF 放入 `activities/refs/`。
2. **改用相對路徑**：將站內資源引用（例如 `/refs/...`）改為 `./refs/...`，確保部署於 GitHub Pages 子路徑（`/maryknoll_math_web_test/`）時不會 404。
3. **Vite 單檔輸出並預載 SDK 腳本**：在 `vite.config.ts` 使用 `vite-plugin-singlefile`（`base: './'`，`outDir: '../../activities'`），並透過 `transformIndexHtml` 在 `<script type="module">` 之前注入 7 個共用 `<script>`（`../assets/config.js`、`data-demo-only="true"` 後端腳本與 `../sdk/classroom-tracker.js`），確保 `window.Classroom` 在 React 掛載前就緒。
4. **React 19 與 `Classroom.bindSection()` 安全雙層包裝**：由於 `bindSection(sectionId, el)` 會搬移容器子節點並切換 `hidden`，在 React 中務必讓外層 `ref` 容器永久掛載（外層 `#work-area` 用 `hidden={!identity}` 控制顯示），並在 `ref` 內包兩層 `<div>`（第二層才放 `key={sessionKey}` 重設作答狀態），避免 React 19 DOM reconciliation 衝突（範例見 `sources/circle-eq/src/components/course/course.tsx` 的 `SdkSectionGate`）。
5. **打包與驗證**：在 [`activities/registry.json`](../activities/registry.json) 為所有 `ChoiceQuestion`／選項代碼補齊 `answerLabel` 與完整 `options` 對照表（確保每個選項 `id` 與 `recordAnswer({ answer })` 一致），然後先執行專屬建置指令（例如 `npm run build:circle`）產出 `activities/<slug>.html`，再跑下方「上線前必跑驗證」。

---

### 路徑 C：替換或下架舊教材

- **原地更新題目／介面**：保留原本 `id`（例如 `MATH-POC-001`）不變，直接修改對應 HTML 或 `registry.json` 內的題目／`title`／`version`。
- **換成全新課題並移除舊卡片**：在 `activities/registry.json` 刪除舊教材物件、加入新教材物件即可。
  - **歷史資料安全**：即使某個舊 `id` 從 `registry.json` 移除，先前已存在私人 Google Sheets 內的課堂紀錄與作答仍安全保留；教師 Dashboard 的 `findActivity()` 亦會自動從歷史 `Answers` 推斷題號顯示報告。

---

## 三、`activities/registry.json` 登記格式範例

```json
{
  "id": "MATH-CH3-001",
  "version": "0.1.0",
  "title": "中二線性方程與圓方程練習",
  "description": "示範純數字題、選擇題（含 options 對照）與多欄位答案（含 answerLabel）",
  "url": "activities/ch3-eq.html",
  "gasPage": "math-demo",
  "sections": [
    {
      "id": "A",
      "title": "Section A：基礎與選擇題",
      "questions": [
        { "id": "A1", "text": "1. 2x + 1 = 9，求 x。", "answer": 4 },
        {
          "id": "A2",
          "text": "2. 畢氏定理標準式是？",
          "answer": "std",
          "answerLabel": "(x − h)² + (y − k)² = r²",
          "options": {
            "std": "(x − h)² + (y − k)² = r²",
            "nor": "(x − h)² + (y − k)² = r",
            "diff": "(x − h)² − (y − k)² = r²"
          }
        }
      ]
    },
    {
      "id": "B",
      "title": "Section B：多欄位坐標與半徑",
      "questions": [
        {
          "id": "B1",
          "text": "1. 圓心 (2, −5)，半徑 4",
          "answer": "(2,-5),r=4",
          "answerLabel": "圓心 (2, −5)，半徑 r = 4"
        }
      ]
    }
  ]
}
```

> 註：
> - 純數字題只需填 `answer`（數字）；非數字或開放式自評題的 `questions[].answer` 需為 1–40 字元字串。
> - 只要 `recordAnswer({ answer })` 傳出的是**選項代碼**（如 `"std"`、`"diff"`）或**編碼格式字串**（如 `"(2,-5),r=4"`），就應填寫 `answerLabel`；**選擇題更必須補齊包含全部正確與錯誤選項的 `options` 對照表**，否則教師 Dashboard 只能看到原始代碼。`tests/unit/registry.test.js` 會自動驗證 `answerLabel`（非空字串）與 `options`（物件且各 key/value 為非空字串）的格式。

---

## 四、上線前必跑驗證與發布步驟（Completion Gate）

每次新增或替換教材後，必須依序執行以下指令，確認全部通過才算完成：

```powershell
cd classroom-live-tracker-poc
npm run build:gas
npm run test:unit
```

1. `npm run build:gas` 會自動依 `activities/registry.json` 同步產生 `activities/registry.js` 及 `backend/dist/`。
2. `npm run test:unit` 內含 [`tests/unit/registry.test.js`](../tests/unit/registry.test.js)，會自動驗證 `registry.json` 欄位格式（包含 `answerLabel` 與 `options` 結構）、題號規則及對應 `activities/*.html` 檔案確實存在。
3. （若有修改 SDK 或自訂互動 UI，建議加跑 `npx playwright test tests/e2e/classroom.spec.mjs` 或啟動 `npm run serve` 在瀏覽器實測加入、鎖定、暫停與提交。）
4. 確認無誤後推送至 GitHub Pages（**無需開啟 Google Apps Script**）：
   ```powershell
   git add -A
   git commit -m "Add/update activity <activityId>"
   git push origin main
   ```
5. 約 **1–3 分鐘**待 GitHub Pages 完成發佈後，學生打開首頁即會自動出現新教材卡片；教師在已部署的 GAS Dashboard 按一下 **「手動刷新」**（或重新整理網頁），建立課堂下拉選單與題目選項翻譯即會自動更新。
   > 提示：若剛 `git push` 完立即開啟 Dashboard 而發現選項仍顯示原始代碼（例如 `std`／`diff`），通常只是 GitHub Pages CDN 尚未完成更新；等待 1–3 分鐘後再按右上角 **「手動刷新」**（或 F5 重整）即可讀取最新 `registry.json`，無需重新部署 GAS。

---

## 五、教師貼給 AI Agent 的快速指令範本

以後有新 HTML 要放上網站或替換舊教材時，直接把新 HTML 貼給 Agent 並加上這句話即可：

```text
請先閱讀 classroom-live-tracker-poc/AGENTS.md 和 classroom-live-tracker-poc/docs/ADD-OR-REPLACE-ACTIVITY.md，
依照裡面的標準流程將這份新的 HTML 教學活動接入 SDK、更新 activities/registry.json（所有選擇題與非純數字題目必須補齊 answerLabel 及包含所有正確與錯誤選項的完整 options 對照表）、執行測試驗證，並推送至 GitHub Pages。
```
