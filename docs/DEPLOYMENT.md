# 部署與跨裝置驗收指南（DEPLOYMENT）

本文件說明如何將 Classroom Live Tracker V0.1 部署至「私人 Google Sheets + 雙 Google Apps Script 專案 + GitHub Pages」架構。

> [!IMPORTANT]
> 本專案所有雲端資源建立、OAuth 授權、部署與公開發布均須由教師本人親自操作或明確批准，系統不會在未經同意下自動建立或部署任何雲端資源。

---

## 一、建立私人 Google Sheets 資料庫

1. 登入你的**個人 Google 帳戶**（或確認學校 Workspace 允許外部／匿名 Web App）。
2. 建立一個全新的私人 Google Sheets（例如命名為 `Classroom_Live_Tracker_DB`），**不要公開分享**。
3. 從網址列複製試算表 ID（位於 `/d/` 與 `/edit` 之間的一串字元），記為 `SPREADSHEET_ID`。

---

## 二、建立兩個獨立 Google Apps Script 專案

為了隔離權限（教師控制程式碼絕不暴露於學生端）並避免學生寫入鎖阻塞教師暫停指令，系統分為兩個 GAS 專案：

### 1. Teacher App（教師專用 Web App）

1. 前往 [script.google.com](https://script.google.com) 建立新專案，命名為 `CLT_Teacher_App`。
2. 在專案設定中勾選「在編輯器中顯示 `appsscript.json` 資訊清單檔案」。
3. 將本專案 `backend/dist/teacher-app/` 內的所有檔案複製至 GAS 專案（覆蓋預設內容，注意檔名與副檔名一致）：
   - `appsscript.json`
   - `Common.gs`
   - `TeacherCore.gs`
   - `SheetsStore.gs`
   - `Code.gs`
   - `Dashboard.html`（建立 HTML 檔案 `Dashboard`）
4. 前往「專案設定」→「指令碼屬性（Script Properties）」新增：
   - `SPREADSHEET_ID` = 你的私人 Google Sheets ID
   - `TEACHER_EMAIL` = 你的 Google 帳戶電郵（小寫）
5. 在編輯器上方選擇函式 `setupSheets` 並按「執行」，完成 OAuth 授權並初始化 5 個工作表（`Sessions`、`Participants`、`Answers`、`ClassroomState`、`ControlLogs`）。可安全重複執行，不會覆蓋既有資料。
6. 點選「部署」→「新增部署作業」→ 類型選擇「網頁應用程式」：
   - **執行身分（Execute as）**：我（Me）
   - **誰可以存取（Who has access）**：只有我自己（Only myself）
7. 複製部署後的教師 Web App `/exec` 網址（僅供教師本人書籤使用，**切勿寫入 GitHub Repository**）。

### 2. Student App（學生同步 Web App）

1. 建立第二個獨立 GAS 專案，命名為 `CLT_Student_App`。
2. 同樣顯示 `appsscript.json`，並複製 `backend/dist/student-app/` 內所有檔案：
   - `appsscript.json`
   - `Common.gs`
   - `StudentCore.gs`
   - `SheetsStore.gs`
   - `Code.gs`
   - `MathDemo.html`（HTML 檔案 `MathDemo`，供 Mode B 備援）
   - `SecondDemo.html`（HTML 檔案 `SecondDemo`，供 Mode B 備援）
3. 在「專案設定」→「指令碼屬性」新增：
   - `SPREADSHEET_ID` = 同一個私人 Google Sheets ID
4. 在編輯器隨便執行一次 `doGet`（或按權限審查）以完成對 Google Sheets 的授權。
5. 點選「部署」→「新增部署作業」→ 類型選擇「網頁應用程式」：
   - **執行身分（Execute as）**：我（Me）
   - **誰可以存取（Who has access）**：所有人（Anyone / Anonymous）
6. 複製部署後的 Student Web App `/exec` 網址。

> [!WARNING]
> **學校 Google Workspace 網域限制**：部分學校的 Google Workspace 管理員會停用「所有人（Anyone / Anonymous）」匿名存取 Web App。若在無痕視窗測試 `?action=ping` 出現 Google 登入畫面或 `401/403`，請改用個人 `@gmail.com` 帳戶建立 GAS 專案，或使用備援模式 **Mode B**（學生直接開啟 `Student Web App /exec?page=math-demo`）。

---

## 三、設定前端與啟用 GitHub Pages（Connected Mode A）

1. 編輯 `assets/config.js`（此檔案內的 `studentEndpoint` 為公開學生入口網址，不含任何教師或管理密鑰）：

```javascript
window.CLT_CONFIG = {
  mode: 'http',
  studentEndpoint: 'https://script.google.com/macros/s/你的STUDENT_DEPLOYMENT_ID/exec',
  studentSiteBase: 'https://你的帳號.github.io/你的REPO名稱'
};
```

2. 若教師 Dashboard 使用 GAS HtmlService 託管（推薦），可在重新打包前（`tools/build-gas.mjs`）設定相同的 `studentSiteBase`，或直接開啟 `Student Web App /exec?page=math-demo`（Mode B）。
3. 將前端檔案推送至 GitHub Repository，並在 Repository `Settings → Pages` 啟用 GitHub Pages。
4. 在無痕瀏覽器開啟 `<GitHub Pages URL>/tests/connectivity.html`，貼上 Student `/exec` 網址並點擊「執行連通性測試」，確認以下三項皆為 `PASS`（且回傳有效 JSON，非 `no-cors` opaque response）：
   - `GET ?action=ping` → `{ "ok": true, "data": { "service": "clt-student" } }`
   - `POST` (`text/plain;charset=utf-8`) `action=ping` → `{ "ok": true }`
   - `POST` `joinSession`（無效代碼 `000000`）→ `{ "ok": false, "error": { "code": "SESSION_NOT_FOUND" } }`

---

## 四、真實跨裝置驗收清單（§25 成功標準）

請至少使用 **2 部獨立實體裝置**（例如教師桌面電腦 + 學生手機／平板，或兩部不同網路/無痕瀏覽器環境）進行真實測試：

1. **建立課堂**：教師開啟 Teacher Web App，建立 `2A` 班 `MATH-POC-001` 課堂，確認取得 6 位數代碼，預設只有 Section A 開放。
2. **學生加入**：兩名虛構學生（如 `2A01`、`2A02`）於不同裝置透過加入連結進入網頁並成功加入課堂。
3. **只開放 Section A**：學生完成 Section A（`5+3=8`、`12-7=5`、`-3+8=5`），嘗試點選 Section B，確認顯示「此部分尚未開放，請等待老師指示」；教師 Dashboard 於 5–10 秒內看到作答紀錄。
4. **全班暫停**：教師按下「暫停全班作答」，確認兩部學生裝置於 5–10 秒內自動出現「請望向老師」全頁遮罩（無需手動刷新），教師端顯示 `2/2 名學生已確認`。
5. **恢復與解鎖 B**：教師按下「恢復全班作答」並解鎖 Section B。學生裝置自動移除遮罩並可作答 Section B，而 Section C 仍維持鎖定。
6. **開放 C 與課後檢視**：教師最後解鎖 Section C；學生完成全部 9 題後，教師結束課堂、匯出 CSV，並於私人 Google Sheets 中確認 `Sessions`、`Participants`、`Answers`、`ClassroomState`、`ControlLogs` 均正確儲存且無重複 `event_id`。
