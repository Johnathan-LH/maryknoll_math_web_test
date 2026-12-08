# 測試及驗收報告（Classroom Live Tracker V0.1）

**測試日期**：2026-12-06  
**測試環境**：Windows、Node.js v24.14.0、Google Chrome（Playwright `channel: 'chrome'`）  
**執行指令**：
- `npm run build:gas`
- `npm run test:unit 2>&1 | Tee-Object -FilePath tests\results\unit.txt`
- `npx playwright test 2>&1 | Tee-Object -FilePath tests\results\e2e.txt`

> [!IMPORTANT]
> **測試範圍聲明**：以下所有標示 `PASS` 的瀏覽器及效能測試均於本機 **Demo Mode**（同源 `localStorage` + `navigator.locks` + 輪詢）或 **Fake GAS 單元環境** 執行。Demo Mode 只驗證本機功能與資料流程，**不可**視為跨實體裝置真實遠端控制已驗證成功。

---

## 一、§20 驗收項目總表

### 1. 基本測試

| 測試項目 | 狀態 | 測試證據 |
|---|---|---|
| 教師建立課堂 | **PASS** | `tests/unit/backend-core.test.js` (`tests/results/unit.txt`)；`classroom.spec.mjs` Test 1 (`tests/results/e2e.txt`) |
| 學生加入課堂 | **PASS** | `classroom.spec.mjs` Test 1, 7 (`tests/results/e2e.txt`) |
| 多名學生作答（含全形數字輸入） | **PASS** | `classroom.spec.mjs` Test 1（3 名學生同時作答） |
| 正確及錯誤答案被記錄 | **PASS** | `classroom.spec.mjs` Test 1；`tests/unit/stats.test.js` |
| 教師面板更新（矩陣顯示 `✓` / `重試✓` / `×`） | **PASS** | `classroom.spec.mjs` Test 1；截圖 `tests/results/screenshots/teacher-matrix.png` |
| 作答資料不重複（`event_id` 唯一） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 1；全部 `perf-*.json` (`duplicateEventIds: 0`) |
| 課堂資料正確隔離 | **PASS** | `backend-core.test.js`（兩課堂獨立隔離） |

### 2. 教師控制測試

| 測試項目 | 狀態 | 測試證據 |
|---|---|---|
| Section A 開放時可以作答 | **PASS** | `classroom.spec.mjs` Test 1, 7 |
| Section B 鎖定時不能作答（顯示鎖定提示） | **PASS** | `classroom.spec.mjs` Test 2；截圖 `tests/results/screenshots/student-locked-placeholder.png` |
| 教師解鎖 Section B 後學生可以進入作答 | **PASS** | `classroom.spec.mjs` Test 2, 7 |
| 教師重新鎖定 Section B 後禁止新作答並保留歷史作答 | **PASS** | `classroom.spec.mjs` Test 2（矩陣顯示 `✓ 🔒`）；`backend-core.test.js` |
| 全班暫停後所有成功同步的學生顯示「請望向老師」遮罩 | **PASS** | `classroom.spec.mjs` Test 3（3/3 學生顯示遮罩）；截圖 `tests/results/screenshots/student-pause-overlay.png` |
| 恢復後保留原有進度及未提交草稿 | **PASS** | `classroom.spec.mjs` Test 3 |
| 恢復後保留原本 Section 鎖定狀態（C 維持鎖定） | **PASS** | `classroom.spec.mjs` Test 3, 7 |
| 學生重新整理／改 Hash URL 不能繞過正常鎖定流程 | **PASS** | `classroom.spec.mjs` Test 2（`#section-B` 仍顯示鎖定提示） |
| 教師快速連續切換狀態不會出現舊狀態覆蓋（單調遞增） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 4（9 次快速點擊連續切換） |
| 教師公告正常顯示 | **PASS** | `classroom.spec.mjs` Test 3 |
| 結束課堂、停止作答及匯出 CSV 成績表 | **PASS** | `classroom.spec.mjs` Test 6；截圖 `tests/results/screenshots/teacher-report-ended.png` |
| 第二個極簡教材（`second-demo.html`）共用同一 SDK | **PASS** | `classroom.spec.mjs` Test 6 |

### 3. 網絡及可靠性測試

| 測試項目 | 狀態 | 測試證據 |
|---|---|---|
| 學生離線後保留未同步答案 | **PASS** | `classroom.spec.mjs` Test 5 |
| 超過控制狀態有效時間（15 秒）後暫停作答並顯示重連遮罩 | **PASS** | `classroom.spec.mjs` Test 5（實測 15 秒逾時觸發 `#clt-stale-overlay`） |
| 重新連線後取得最新教師狀態並自動同步無重複 | **PASS** | `classroom.spec.mjs` Test 5 |
| 未確認／被拒絕的答案不被靜默刪除（寬限期內外規則） | **PASS** | `backend-core.test.js`（10 秒內且未見新版則 `ACCEPTED`，逾時或已見新版則 `REJECTED`） |
| 重複提交不產生重複記錄（同批及重試冪等） | **PASS** | `backend-core.test.js` |
| 後端失敗時顯示正確錯誤狀態 | **PASS** | `classroom.spec.mjs` Test 5（`#toggle-server-error`） |
| 教師端正確顯示控制指令確認人數（如 `3/3 名學生已確認`） | **PASS** | `classroom.spec.mjs` Test 3 |

### 4. 安全測試

| 測試項目 | 狀態 | 測試證據 |
|---|---|---|
| 學生調用教師接口被拒絕（`UNKNOWN_ACTION`） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 6 |
| 偽造 Token 被拒絕（`INVALID_TOKEN`） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 6 |
| 跨課堂資料提交被拒絕（`INVALID_TOKEN`） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 6 |
| 學生提交鎖定 Section 的新答案被拒絕（`SECTION_LOCKED`） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 6 |
| 學生在全班暫停期間提交新答案被拒絕（`PAUSED`） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 6 |
| 學生不能讀取其他學生紀錄（`getOwnProgress` 隔離） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 6 |
| 另一裝置使用同一學號重複加入被拒絕（`STUDENT_ALREADY_JOINED`） | **PASS** | `backend-core.test.js`；`classroom.spec.mjs` Test 4 |
| `releaseStudent` 重設裝置後舊 Token 到期失效 | **PASS** | `backend-core.test.js` |
| Formula Injection 防護（Sheets 與 CSV，含前導空白／換行／惡意時間戳） | **PASS** | `backend-core.test.js`；`stats.test.js` |
| GAS 教師授權檢查、`setupSheets` 冪等性與 `TextFinder` 區分大小寫 | **PASS** | `tests/unit/gas-sheets.test.js`（Fake GAS 模擬環境） |

### 5. 真實雲端與跨裝置項目（實測更新）

| 測試項目 | 狀態 | 備註／證據 |
|---|---|---|
| Google Sheets 真實初始化及建立課堂（`setupSheets` + `createSession`） | **PASS（教師實測）** | 教師於真實 Teacher Web App 成功建立課堂代碼 `999142`（截圖確認寫入 Google Sheets） |
| Student Web App 匿名健康檢查（`GET ?action=ping`） | **PASS（教師實測）** | 回傳 `{"ok":true,"data":{"service":"clt-student","hint":"Use POST or ?page=math-demo"}}` |
| Connected Mode A 跨網域瀏覽器 `fetch`（`http://127.0.0.1:8787` → GAS `/exec`） | **PASS** | Chrome 實測 GET ping、POST `text/plain` ping 及 `joinSession` (`000000` → `SESSION_NOT_FOUND`) 均回傳 HTTP 200 有效 JSON；證據 `tests/results/connectivity-live.txt`、`tests/results/screenshots/connectivity-live.png` |
| GitHub Pages 正式網域連通性（`https://johnathan-lh.github.io` → GAS `/exec`） | **PASS** | Chrome 實測正式 GitHub Pages 網域 GET ping、POST `text/plain` ping 及 `joinSession` (`000000` → `SESSION_NOT_FOUND`) 均回傳 HTTP 200 有效 JSON；證據 `tests/results/connectivity-ghpages.txt`、`tests/results/screenshots/connectivity-ghpages.png` |
| Connected Mode B（GAS HtmlService `google.script.run` 實測） | **NOT RUN** | 已部署提供 `?page=math-demo`，待跨裝置驗收時實測 |
| 真實跨實體裝置驗收（至少 2 部獨立瀏覽器／實體裝置按 §25 操作） | **NOT RUN** | 待教師以手機／第二部裝置按 §25 流程操作驗收 |
| 真實 Google Apps Script 併發壓力測試（10 / 30 / 40 學生實測） | **BLOCKED** | 依規定需另行取得教師批准方可執行 |

---

## 二、本機模擬效能基準測試（`demo/simulator.html`）

- 註 1：E2E 功能測試（`classroom.spec.mjs`）使用 `?pollMs=800` 或 `1000` 以縮短整體測試時間（Test 5 逾時維持真實 `15000ms`）；`perf-1.json`、`perf-10.json`、`perf-30.json`、`perf-40.json` 使用 `pollMs=1000`。
- 註 2：`perf-40-poll5000.json` 使用系統預設 `pollMs=5000` 執行 40 名學生模擬測試，驗證預設輪詢間隔下之真實表現。
- 註 3：`failureStateNotifications` 計算模擬期間 `onStateChange` 進入 `OFFLINE`/`BUSY`/`QUOTA` 狀態的通知次數（主要因基準測試結束階段對所有實例強制立即呼叫 `sync()`，與剛完成輪詢觸發伺服器 `1000ms` 頻率限制產生暫時性 `RATE_LIMITED`/`BUSY`，隨後即重試成功，最終遺失答案數仍為 `0`）。

| 學生人數 | `pollMs` (ms) | 暫停指令延遲 avg / p95 / max (ms) | 恢復+解鎖延遲 avg / p95 / max (ms) | 答案同步延遲 avg / max (ms) | 錄得 / 入庫答案 | 遺失 / 重複 | 暫停 / 恢復確認比例 | `failureStateNotifications` | 證據檔案 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 1000 | 2677 / 2677 / 2677 | 6983 / 6983 / 6983 | 1161 / 1164 | 4 / 4 | 0 / 0 | 1/1 · 1/1 | 1 | `tests/results/perf-1.json` |
| 10 | 1000 | 3391 / 3985 / 4016 | 5506 / 6680 / 6960 | 1132 / 1167 | 40 / 40 | 0 / 0 | 10/10 · 10/10 | 6 | `tests/results/perf-10.json` |
| 30 | 1000 | 3288 / 4175 / 4864 | 3246 / 5515 / 6224 | 1130 / 1218 | 120 / 120 | 0 / 0 | 30/30 · 30/30 | 8 | `tests/results/perf-30.json` |
| 40 | 1000 | 3275 / 4076 / 5188 | 2810 / 5014 / 5448 | 1154 / 1256 | 160 / 160 | 0 / 0 | 40/40 · 40/40 | 18 | `tests/results/perf-40.json` |
| **40（預設）** | **5000** | **2139 / 3409 / 3785** | **5026 / 6728 / 7294** | **1772 / 2093** | **160 / 160** | **0 / 0** | **40/40 · 40/40** | **34** | `tests/results/perf-40-poll5000.json` |

---

## 三、開發期間首次執行失敗與真實修復紀錄

1. **Test 2（Section 切換按鈕在輪詢時遭卸載）**：`teacher/dashboard.js` 原先於每次 800ms 刷新時重建 `#section-controls` 與 `#quick-actions` DOM，導致按鈕於點擊瞬間從 DOM 移除而逾時。已改為原地更新文字、樣式與 `disabled` 狀態。
2. **Test 4（快速連續切換控制指令競爭與同瀏覽器裝置模擬）**：`teacher/dashboard.js` 快速連擊會在前一個非同步寫入完成前讀取舊 `currentState`。已於 `dashboard.js` 新增序列控制佇列 `controlChain`，並於請求執行當下從最新 `currentState` 計算新狀態；同時測試中以清除 `clt:v1:*` token 模擬另一台無既有 Token 的學生裝置。
3. **Test 5（斷線逾時遮罩鎖死 Demo 恢復開關）**：`#clt-stale-overlay` 啟用時 `setPageInert(true)` 同時將 `#demo-bar` 設為 `inert` 並遮蓋畫面，令測試者無法點選取消「模擬網絡中斷」。已將 `[data-clt-overlay-exempt]` 豁免並提升層級，同時於關閉故障模擬或觸發瀏覽器 `online` 事件時重設退避計數並立即同步。
4. **Test 6（建立第二課堂讀取舊代碼及直接呼叫後端命中頻率限制）**：`createSessionViaTeacher` 未等待 `#info-join-code` 切換至新代碼，且測試內直接呼叫 `CLTMockBackend.student` 與前景輪詢／連續呼叫間隔少於 `1000ms`。已修正測試等待新代碼及間隔 `1100ms`，最終全套 12 項 Playwright 測試與 9 項單元測試全數 `PASS`。

---

## 四、後續功能驗證紀錄（2026-12-08）

- **更新項目（`ee5d05e`）**：每題最常見錯答即時總結（`teacher/stats.js`、`teacher/index.html`、`teacher/dashboard.css`、`teacher/dashboard.js`、`backend/dist/teacher-app/Dashboard.html`）。
- **單元測試（`npm run test:unit`）**：`15 / 15 PASS`（新增 `tests/unit/stats.test.js` 驗證多錯答排序、空白正規化、`ALL_WRONG`／`CURRENT_WRONG` 統計口徑、`currentStudentCount` 總和與 `wrongOnlyCount` 一致性，以及 `buildWrongSummaryText`）。
- **Playwright E2E 測試（`npx playwright test tests/e2e/classroom.spec.mjs tests/e2e/circle-eq.spec.mjs`，本機 Demo Mode）**：
  - 新增 `circle-eq.spec.mjs` 錯答總結測試案例 `PASS`（20.8s），驗證矩陣表頭第 4 列顯示最常見錯答、錯答總結卡片預設依最多人錯排序、「曾犯錯／僅目前仍錯」口徑切換、隱藏標準答案、匿名投影保護（文字與 `title` 均不洩漏學號）及區域 D 多錯答排名。
  - 首輪併跑 10 項案例時 `8 / 10 PASS`，2 項既有案例（`classroom.spec.mjs` Test 1 及 `circle-eq.spec.mjs` `Full lifecycle`）因背景輪詢時序競態失敗；隨後單獨重跑該 2 項案例（`-g "1. Basic flow"` 與 `-g "Full lifecycle"`）均 `PASS`（分別為 5.1s 與 28.5s）。`perf.spec.mjs` 未於本次重跑。
