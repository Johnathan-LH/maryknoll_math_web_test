# 通用 SDK 接入指南（Classroom Tracker SDK V0.1）

`sdk/classroom-tracker.js` 讓任何獨立 HTML 互動教材（無論是否由 AI 生成）皆可共用同一套課堂管理、遠端鎖定、全班暫停與 Google Sheets 同步後端，無需為新教材重寫後端程式碼。

---

## 一、快速接入步驟

### 1. 引入必要腳本與樣式

```html
<link rel="stylesheet" href="../assets/common.css" />
<script src="../assets/config.js"></script>
<!-- Demo Mode 模擬後端（正式部署打包時會因 data-demo-only 自動移除） -->
<script src="../backend/shared/common.js" data-demo-only="true"></script>
<script src="../backend/shared/memory-store.js" data-demo-only="true"></script>
<script src="../backend/shared/student-core.js" data-demo-only="true"></script>
<script src="../backend/shared/teacher-core.js" data-demo-only="true"></script>
<script src="../demo/mock-backend.js" data-demo-only="true"></script>
<script src="../sdk/classroom-tracker.js"></script>
```

### 2. 初始化 SDK

```javascript
await Classroom.init({
  activityId: 'MY-NEW-ACTIVITY-001',
  activityVersion: '0.1.0',
  sections: [
    { id: 'A', title: '熱身練習' },
    { id: 'B', title: '主要探究' }
  ],
  controlPollInterval: 5000,
  answerSyncInterval: 10000
});
```

### 3. 綁定 Section 容器（自動鎖定／解鎖遮罩）

```javascript
Classroom.bindSection('A', document.getElementById('section-A-body'));
Classroom.bindSection('B', document.getElementById('section-B-body'));
```

當教師鎖定某個 Section 時，SDK 會隱藏該容器內容並顯示「此部分尚未開放，請等待老師指示」。

### 4. 加入課堂、監聽控制狀態與記錄作答

```javascript
await Classroom.joinSession({
  joinCode: '123456',
  className: '2A',
  studentNo: 1
});

Classroom.onStateChange((state) => {
  // state = { sessionId, sessionStatus, globalPaused, sections, announcement, stateVersion, connection, canInteract }
  myCustomCanvas.setDisabled(!Classroom.canInteract('A'));
});

if (Classroom.canInteract('A')) {
  await Classroom.recordAnswer({
    sectionId: 'A',
    questionId: 'A1',
    answer: '42',
    correct: true,
    attempt: 1,
    durationMs: 3200
  });
}
```

### 5. 註冊新教材到教師 Dashboard（零 GAS 改動）

將新教材的 `id`、`title`、`description`、`version`、`url` 及 `sections` 題目清單加入 [`activities/registry.json`](../activities/registry.json)，並為所有選擇題／代碼式作答補齊 `answerLabel` 與完整 `options` 對照表（包含所有正確與錯誤干擾選項，key 須與 `recordAnswer({ answer })` 完全一致），讓教師 Dashboard 直接顯示可讀選項而非原始代碼；執行 `npm run build:gas`（自動同步 `activities/registry.js`）並推送至 GitHub Pages。
已部署的教師 Dashboard 與首頁 `index.html` 會在開啟或按「手動刷新」時自動讀取 `registry.json`，無需重新部署 Google Apps Script。

---

## 二、SDK 公開方法參考

| 方法 | 說明 |
|---|---|
| `Classroom.init(config)` | 初始化設定、載入同分頁既有身份並啟動控制狀態輪詢 |
| `Classroom.joinSession({ joinCode, className, studentNo })` | 加入課堂，取得 Session Token 與初始控制狀態 |
| `Classroom.recordAnswer({ sectionId, questionId, answer, correct, attempt, durationMs })` | 若 `canInteract(sectionId)` 為真，產生唯一 `eventId` 並排入同步佇列 |
| `Classroom.sync()` | 立即同步待上傳答案並取得最新控制狀態（防止重疊請求） |
| `Classroom.getProgress()` | 回傳本機進度、待同步數、已同步數與被拒絕清單 |
| `Classroom.getSectionState(sectionId?)` | 取得單一或全部 Section 的 `'OPEN' / 'LOCKED'` 狀態 |
| `Classroom.onStateChange(cb)` | 註冊狀態／連線變化回呼，回傳取消訂閱函式 |
| `Classroom.canInteract(sectionId?)` | 判斷目前是否允許操作（已加入、進行中、未暫停、未逾時且 Section 開放） |
| `Classroom.finish()` | 強制同步並回傳伺服器統計的作答總結 `{ answered, correct }` |
| `Classroom.getConnectionStatus()` | 回傳 `{ status, lastSyncAt, pending, rejected, errorMessage }` |
| `Classroom.bindSection(sectionId, el)` | 綁定 DOM 容器以自動切換鎖定提示與原本內容 |
| `Classroom.saveDraft(qid, val)` / `getDraft(qid)` | 暫存未提交輸入草稿（全班暫停或重新整理後可恢復） |
| `Classroom.timer.start/stop/elapsed(qid)` | 題目作答計時器（暫停或離線時自動暫停計時） |

---

## 三、日後新 HTML 教材接入 SDK 的標準 AI Prompt

當你需要用 AI 生成新的獨立 HTML 教學網頁並直接接入本系統時，可複製以下 Prompt：

```text
請為香港中學數學／ICT 課堂製作一個獨立 HTML5 教學網頁，使用香港繁體中文介面，並接入現有的 Classroom Live Tracker SDK（sdk/classroom-tracker.js）。

嚴格要求：
1. 引入 ../assets/common.css、../assets/config.js、../sdk/classroom-tracker.js（以及帶 data-demo-only="true" 的 Demo Mode 模擬後端腳本）。
2. 所有題目與互動區必須劃分為明確的 Section（例如 A、B、C），題號格式必須為「Section代碼 + 數字」（例如 A1、A2、B1）。
3. 提供學生加入表單（六位數代碼、班別、學號 01–40；支援從 URL ?code= 自動填入）。
4. 使用 Classroom.init({ activityId, activityVersion, sections }) 初始化，並對每個 Section 內容容器呼叫 Classroom.bindSection(sectionId, element)。
5. 透過 Classroom.onStateChange(state) 更新 UI，所有自訂互動元件、按鈕與輸入框在 !Classroom.canInteract(sectionId) 時必須禁用。
6. 學生每次提交作答時呼叫 Classroom.recordAnswer({ sectionId, questionId, answer, correct, attempt, durationMs })，並保留未提交草稿（Classroom.saveDraft/getDraft）。
7. 不得在前端隱藏或自行解除鎖定／暫停遮罩，亦不得包含任何教師控制密鑰或直接寫入 Google Sheets 的程式碼。
8. 同時輸出可加入 activities/registry.json 的設定物件（含 id、version、title、description、url、gasPage 與 sections）；每條選擇題／編碼答案題目必須附上 answerLabel（標準答案可讀文字）及完整的 options 物件（涵蓋所有正確與錯誤選項，key 須與 recordAnswer({ answer }) 傳出的字串完全一致），非選擇題的自訂 answer 字串亦須簡潔可讀（1–40 字元）。
```
