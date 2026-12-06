# 安全性與威脅模型說明（SECURITY）

## 一、架構安全邊界與限制

1. **靜態教材公開限制**：
   - 學生端 HTML、JavaScript 與測試題目（`activities/registry.js`）託管於公開的 GitHub Pages。任何學生皆可透過瀏覽器開發者工具（DevTools）檢視原始碼及靜態題目內容。
   - 因此，本系統的遠端「鎖定 Section」與「暫停全班」機制定位為**正常課堂教學流程控制**，**並非**防作弊鎖機或高風險考試監考系統；亦不聲稱鎖定後靜態題目內容在技術上完全不可讀取。
   - **伺服器端權限驗證**：雖然前端已隱藏內容並停止輸入，真正的作答寫入權限仍由後端（`student-core.js`）強制驗證課堂狀態（`ACTIVE`/`ENDED`、`globalPaused`、`sections[sectionId]`），絕不只依賴前端 CSS 遮罩。

2. **前端批改與寬限期（PoC 設計取捨）**：
   - V0.1 測試教材於前端計算 `correct` 布林值並傳送至後端；日後若用於較嚴謹評估，應改由後端比對標準答案。
   - 伺服器端的 10 秒作答寬限規則（`T - blocker.t <= 10000 && observedStateVersion < blocker.v`）依賴學生端回報的 `observedStateVersion`（且最小為 `1`）。惡意客戶端理論上可偽造較低版本號，但最多只能影響教師按下封鎖／暫停後的 10 秒窗口，對於日常形成性評估屬於可接受風險。

3. **教師與學生完全分離**：
   - Teacher Web App 與 Student Web App 為兩個獨立 Google Apps Script 專案。Student App 不包含任何教師控制函式或 `TeacherCore.gs`。
   - Teacher Web App 設定為 `"access": "MYSELF"` 及 `"executeAs": "USER_DEPLOYING"`，且 `doGet`、`teacherApi` 與 `setupSheets` 均於伺服器端檢查 `Session.getActiveUser().getEmail()` 是否符合 Script Property `TEACHER_EMAIL`（未設定時比對 `Session.getEffectiveUser().getEmail()`）。
   - 私人 Google Sheets 不公開分享；學生端無法直接讀寫 Google Sheets。
   - **嚴禁在 Repository 存放任何密碼或密鑰**：`assets/config.js` 僅包含公開的匿名 Student Web App `/exec` 網址（不包含教師網址、密碼或試算表 ID）。

4. **學生身份與跨課堂隔離**：
   - 學生加入課堂後取得 32-byte 隨機 Session Token，伺服器僅儲存 SHA-256 雜湊值（`token_hash`）。
   - 重複以同一學號從另一裝置加入（無有效 `existingToken`）將被拒絕（`STUDENT_ALREADY_JOINED`），需由教師於 Dashboard 執行「重設裝置」（將 `token_hash` 設為 `"RELEASED"`）。
   - `authenticateParticipant` 強制驗證 `participant.session_id === payload.sessionId`，且 `getOwnProgress` 僅回傳該學生自己的作答列。

---

## 二、安全與競爭條件審查發現及修復紀錄

系統實作完成後，已由獨立的 Security & Race Reviewer Subagent 審查 `backend/shared/`、`backend/gas/`、`sdk/classroom-tracker.js`、`teacher/dashboard.js` 與 `teacher/stats.js`，並完成以下修復與驗證：

| 嚴重性 | 審查發現 | 修復措施 | 驗證方式 |
|---|---|---|---|
| **Critical** | `processSync` 每 20 秒重寫 `'tok:' + tokenHash` 快取（60 秒 TTL），導致持續輪詢的舊裝置在教師執行 `releaseStudent` 後仍無限續期 | 移除 `processSync` 中對 `'tok:'` 快取的重寫；改用獨立 `'seen:'` 快取鍵記錄節流時間，並將 `'tok:'` TTL 縮短為不可續期之 15 秒 | 單元測試驗證到期後回傳 `INVALID_TOKEN` |
| **High** | `clientTimestamp` 未驗證格式且未經 `escapeFormula` 跳脫；`className`／`eventId` 允許 `-` 開頭 | 新增 ISO-8601 時間戳正規表示式驗證並以 `escapeFormula` 處理；`validateClassName`／`validateEventId` 強制首字元為英數字；`setupSheets` 將相關字串欄設為 `'@'` 純文字格式 | `backend-core.test.js` 驗證拒絕惡意時間戳與 `-` 開頭 `eventId` |
| **High** | `escapeFormula` 與 `escapeCsvCell` 僅檢查未修剪字串首字元，導致 `" =CMD()"` 或 `"\n=1+1"` 可繞過公式跳脫 | 改以 `trimmed` 檢查 `[=+\-@]` 並對前導空白／換行加以保護 | `backend-core.test.js` 與 `stats.test.js` 通過 |
| **High** | GAS `TextFinder` 預設不區分大小寫（可能導致僅大小寫不同的 `eventId` 誤判重複），且 `Participants!C:C` 缺乏 `'@'` 格式會將 `1E02` 班別學號轉成科學記號 `100` | 於所有 `createTextFinder` 加上 `.matchCase(true)`；`setupSheets` 為 `Participants!A:F` 與 `Sessions!A:H` 設定 `'@'`；`gas-fakes.js` 同步改為預設不區分大小寫以真實覆蓋測試 | `gas-sheets.test.js` 驗證 `1E02` 與大小寫相異 `eventId` |
| **Medium** | 教師端重疊 `refreshDashboard` 可重覆附加相同 `event_id` 答案或因切換課堂被舊請求覆寫 | 合併排隊 `refreshDashboard`、檢查 `reqSessionId === currentSessionId`、於 `dashboard.js` 與 `stats.js` 依 `event_id` 去重，並將 `releaseStudent` 納入 `controlChain` | E2E 全套回歸通過（無專屬單元測試） |
| **Medium** | `ackTimer` 與 3 秒 `state:` 快取或 1000ms 頻率限制衝突導致確認遺失或 `RATE_LIMITED` | `getFreshBundle`／`joinSession` 同步更新 `state:` 快取、當 `ackStateVersion` 較新時繞過舊快取、SDK `ackTimer`／`answerTimer`／`rerun` 遵守 `>= 1150ms` 間隔 | `perf-*.json` 與 Playwright 驗證 |
| **Medium** | SDK 在 `leave`／`joinSession`／`finish` 期間可能發生舊回應覆寫新課堂或 `stopped` 未生效 | 加入 `sessionEpoch` 檢核、檢查 `!stopped` 才重試、將 `finish()` 序列化接續於 `inFlightPromise` 後並統一交由 `applySyncResult` 處理錯誤 | E2E 全套回歸通過（無專屬單元測試） |
| **Medium** | 超長 `sessionId` 超過 GAS `CacheService` 250 字元鍵上限；空字串觸發 `createTextFinder("")`；`doPost` 未拒絕 `null`/陣列 JSON | 新增 `validateId`（1–64 英數字元）、`makeGasCacheAdapter_` 鍵長檢查與 `try/catch`、`doPost` 檢查非陣列物件 | `gas-sheets.test.js` 驗證 `null` `doPost` 回傳 `INVALID_REQUEST` |
| **Low** | SDK 重試答對但被伺服器拒絕時仍鎖死為正確；`getOwnProgress` 缺少頻率限制；`listParticipants` N+1 RPC；`setupSheets` 缺少教師權限檢查 | SDK 獨立追蹤 `acceptedCorrect`；`getOwnProgress` 加入 `enforceRateLimit`；`listParticipants`/`findParticipant` 改為單次批次讀取；`setupSheets` 加入 `assertTeacherAuthorized_()`；擴充配額錯誤比對關鍵字 | `backend-core.test.js` 與 `gas-sheets.test.js` 通過 |
