# 系統架構設計（Classroom Live Tracker V0.1）

## 1. 運行模式

### Demo Mode（本機模擬模式）
- 學生頁、教師 Dashboard 及模擬器共用 `demo/mock-backend.js`，在瀏覽器內執行與後端完全相同的共享核心（`backend/shared/*.js`），並以 `localStorage` 作為資料庫，透過 `navigator.locks.request('clt-demo-db', ...)` 序列存取。
- 輪詢（Polling）及狀態機行為與真實模式相同。
- **重要限制**：Demo Mode 僅驗證單一瀏覽器同源分頁間的功能與資料流程，**不可**視為跨裝置真實遠端控制的驗證結果。

### Connected Mode A（主要方案：GitHub Pages + Apps Script Web App）
- 學生端靜態 HTML 託管於 GitHub Pages，透過 `fetch(endpoint, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, payload }) })` 呼叫獨立部署的 Student Web App（`/exec`，Execute as: Me，Access: Anyone/anonymous）。
- 使用 `text/plain;charset=utf-8` 簡單請求（Simple Request），避免 CORS preflight（Apps Script Web App 不回應 OPTIONS preflight），亦不使用自訂標頭或 `no-cors`。必須讀取 JSON 回應並驗證 `res.ok && body.ok === true`。
- 健康檢查：`GET <endpoint>?action=ping`。
- **目前狀態**：Mode A implemented & verified end-to-end from live GitHub Pages HTTPS origin (`https://johnathan-lh.github.io/maryknoll_math_web_test` → deployed Student Web App `/exec`, GET + POST `text/plain` + JSON error envelope PASS). Mode B implemented as fallback.

### Connected Mode B（備援方案：Apps Script HtmlService）
- 若學校 Google Workspace 網域限制匿名 Web App 跨網域請求，或真實環境下瀏覽器重導向 / 跨網域出現問題，由 Student Web App `doGet?page=math-demo`（或 `second-demo`）直接提供由 `tools/build-gas.mjs` 打包的單檔 HTML。
- SDK 偵測 `CLT_CONFIG.mode === 'gas'` 時，改用 `google.script.run.withSuccessHandler(...).withFailureHandler(...).studentApi(action, payloadJson)` 通訊，共用同一套 `student-core.js` 及教材邏輯。

### 教師端架構
- 獨立的 Teacher Web App（Execute as: Me，Access: Only myself）透過 HtmlService 提供教師 Dashboard，使用 `google.script.run.teacherApi(action, payloadJson)`。
- 伺服器端額外比對 `Session.getActiveUser().getEmail()` 與 Script Property `TEACHER_EMAIL`（若未設定則比對 `Session.getEffectiveUser().getEmail()`）。
- 學生專案完全不包含任何教師端程式碼或管理接口。

## 2. 資料庫隔離與單一寫入分區（Single-Writer Partition）

兩個 Apps Script 專案共用同一個私人 Google Sheets（透過 Script Property `SPREADSHEET_ID` 指定）。由於 `LockService` 與 `CacheService` 只在各自 Apps Script 專案內有效，系統採用嚴格的**單一寫入者分區**：

- **Teacher App 唯一寫入**：`Sessions`、`ClassroomState`、`ControlLogs`。
- **Student App 唯一寫入**：`Participants`、`Answers`。
- **唯一例外**：教師執行 `releaseStudent` 時，僅直接覆寫 `Participants` 該列 `token_hash` 儲存格為 `"RELEASED"`（單一儲存格原子寫入，不影響學生新增列）。
- 此設計確保教師的暫停與鎖定操作永遠不會被大量學生的作答寫入鎖阻塞。

## 3. 回應格式與錯誤碼（API Contract）

所有 API（Demo、HTTP、GAS）均回傳統一信封格式：

```json
{ "ok": true, "data": {}, "serverTime": 1700000000000 }
```
或
```json
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "香港繁體中文訊息" }, "serverTime": 1700000000000 }
```

錯誤碼：`INVALID_REQUEST`, `PAYLOAD_TOO_LARGE`, `UNKNOWN_ACTION`, `SESSION_NOT_FOUND`, `SESSION_ENDED`, `ACTIVITY_MISMATCH`, `INVALID_STUDENT`, `STUDENT_ALREADY_JOINED`, `INVALID_TOKEN`, `RATE_LIMITED`, `BUSY`, `QUOTA`, `SERVER_ERROR`, `FORBIDDEN`。

## 4. 課堂控制狀態結構

### 公開控制狀態（傳送給學生端與教師端）
```json
{
  "sessionId": "S-20261206-140313-abcd",
  "sessionStatus": "ACTIVE",
  "globalPaused": false,
  "sections": { "A": "OPEN", "B": "LOCKED", "C": "LOCKED" },
  "announcement": "",
  "stateVersion": 1,
  "updatedAt": "2026-12-06T14:03:13.123+08:00",
  "pollMs": 5000
}
```

### 內部紀錄結構（`ClassroomState.section_states_json`）
```json
{
  "sections": { "A": "OPEN", "B": "LOCKED", "C": "LOCKED" },
  "changed": { "B": { "v": 1, "t": 1700000000000 }, "C": { "v": 1, "t": 1700000000000 } },
  "pause": { "v": 0, "t": 0 },
  "end": { "v": 0, "t": 0 }
}
```
- `changed[X]` 僅在 Section `X` 由開放轉為 `LOCKED`（或初始為 `LOCKED`）時更新版本與伺服器時間戳。
- `pause` 僅在 `globalPaused` 由 `false` 轉為 `true` 時更新。
- `end` 在課堂結束時更新。
- 內部欄位永不回傳給學生端。

## 5. 作答寬限與競爭狀態規則（Server-Authoritative）

當學生提交答案（含 `eventId` 與學生作答當時觀察到的 `observedStateVersion`）到達伺服器時（伺服器時間 `T`）：
1. 若 `eventId` 已存在於 `Answers`（快取或 `TextFinder` 檢查）→ 回傳 `DUPLICATE`（冪等成功）。
2. 檢查目前阻擋條件：`ENDED`、`PAUSED`、`SECTION_LOCKED`。
3. 若無阻擋條件 → `ACCEPTED`。
4. 若目前有阻擋條件，僅當**所有**阻擋條件同時滿足：
   - `T - blocker.t <= 10000`（10 秒寬限期，伺服器時間為準）
   - `answer.observedStateVersion < blocker.v`（學生作答時尚未知悉該封鎖狀態）
   才予以 `ACCEPTED`，否則回傳 `REJECTED`（附原因 `PAUSED` / `SECTION_LOCKED` / `SESSION_ENDED`）。
5. 不採信客戶端時間戳決定先後。風險備註：惡意客戶端理論上可偽造較低的 `observedStateVersion`，但最多只影響教師按下封鎖後的 10 秒寬限窗口；對於形成性課堂練習屬於可接受範圍（詳見 `SECURITY.md`）。

## 6. 同步策略與效能設計

- **Teacher Single-Writer 快取與 Optimistic UI**：Teacher App 在 `SheetsStore` 啟用 `teacherSingleWriter: true`，將 `Sessions` 與 `ClassroomState` 列快取 300 秒並直接使用快取列號寫入 `ClassroomState`、`appendRow` 寫入 `ControlLogs`；教師面板點擊控制按鈕時立即套用 Optimistic UI（`< 50ms` 視覺回饋），並跳過冗餘的重查及衝突輪詢。
- **Student App 狀態快取**：將 `Sessions.status` 與 `ClassroomState` 合併快取 2 秒（`CacheService`），吸收高並發輪詢同時縮短控制傳遞延遲。
- **列索引快取**：`Sessions`、`ClassroomState`、`Participants` 列號快取 6 小時（資料只增不刪），讀取前單次 `getValues()` 驗證 ID，失敗時回退 `TextFinder`。
- **增量讀取**：教師 `getDashboard` 透過 `answersCursor`（最後讀取列號）只讀取新增的 `Answers` 列，避免每次掃描全表。
- **學生輪詢**：預設每 3 秒（±20% 隨機抖動，初始 1.15–3.15 秒隨機延遲）合併發送控制狀態查詢與待同步答案（單次最多 30 筆）；收到新 `stateVersion` 後於 1.15–2.0 秒內補發一次同步以快速回報確認（ack）同時避開 1000ms 頻率限制。連續失敗時採用 Exponential Backoff（最高 60 秒）。
- **離線保護**：超過 15 秒未取得新鮮控制狀態時，SDK 自動封鎖新作答並顯示等待重新連線遮罩。離線裝置無法即時接收遠端暫停指令，教師端亦會明確顯示未確認及可能離線的學生名單。
