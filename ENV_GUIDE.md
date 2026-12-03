# 專案環境與帳號設定紀錄 (`ENV_GUIDE.md`)

本文件記錄 `my-travel-pwa` 專案的 Git 雙帳號分流設定、雲端 API 開通紀錄以及各模組環境變數範本。**請注意：真實的 API Key 與 Token 僅能填寫於本地 `.env` 檔案中（已由 `.gitignore` 排除），切勿直接寫入本文件並推上公開 GitHub Repository。**

---

## 1. Git 倉庫與雙帳號 SSH 分流規範

為避免與本機既有的 `your_ssh_account` 帳號混淆，本專案強制使用 `chacha-tw` 進行開發與部署。

* **GitHub Repository (HTTPS)**：`https://github.com/chacha-tw/my-travel-pwa.git`
* **GitHub Repository (SSH 別名)**：`git@github-chacha:chacha-tw/my-travel-pwa.git`
* **GitHub Pages 部署網址**：`https://chacha-tw.github.io/my-travel-pwa/`

### 本機 SSH Config 設定備忘 (`~/.ssh/config`)
```text
# 預設維持原本的 your_ssh_account
Host github.com
  HostName github.com
  User git
  IdentityFile ~/.ssh/id_ed25519

# 新增 chacha-tw 專用別名
Host github-chacha
  HostName github.com
  User git
  IdentityFile ~/.ssh/id_ed25519_chacha
  IdentitiesOnly yes
```

### 新人本機 Clone 與局部 Git 作者鎖定指令
```bash
git clone git@github-chacha:chacha-tw/my-travel-pwa.git
cd my-travel-pwa
git config --local user.name "chacha-tw"
git config --local user.email "chacha.tw@gmail.com"
```

---

## 2. 雲端服務與 API 帳號統一管理

所有 Google 相關服務統一由主控帳號 **`chacha.tw@gmail.com`** 管理：

| 服務項目 | 管理平台 / 識別資訊 | 關鍵設定與安全規範 |
| :--- | :--- | :--- |
| **Google Sheets** | Google Drive (`MyTravelPWA_DB`) | v2.0 多旅程架構，內含 `Trips`、`Itinerary`、`Accommodations`、`Expenses`、`Checklist`、`POI_Pool` 六張工作表（以 `trip_id` 隔離各趟旅程）。 |
| **Google Apps Script** | `MyTravelPWA_Web` | 部署為 Web App（執行身分：**我**、存取權限：**所有人**），強制驗證 `APP_PASSCODE` 並提供多旅程 CRUD 與相簿 API。 |
| **Google Drive** | `Travel_Daily_Photos` 資料夾 | 由 PWA 上傳時依 `{tripId}/DayN` 自動建立兩層子資料夾並存檔；建議將根資料夾共用設為「知道連結的使用者 → 檢視者」避免未登入裝置破圖。 |
| **Google Maps API** | Google Cloud (`my-travel-pwa`) | **應用程式限制**：僅允許 `http://localhost:5173/*` 與 `https://chacha-tw.github.io/*`（務必含末尾 `/*`）。<br>**API 限制**：僅限縮允許 `Maps JavaScript API`。 |
| **Gemini API** | Google AI Studio | 免費申請之 `GEMINI_API_KEY`，供本機 Python 爬蟲萃取結構化旅遊地點使用。 |
| **LINE Messaging API** | LINE Developers (`MyTravelBot`) | **Channel ID**: `2012944808`。<br>需於官方帳號後台關閉「自動回應訊息」，並取得 `Channel access token` 與個人 `User ID`。 |

---

## 3. 各模組環境變數設定範本

請在對應資料夾下建立實際環境檔並填入真實金鑰：

### A. 前端 React PWA (`frontend/.env.local`)
```env
# Google Apps Script 部署後取得的 Web App URL (以 /exec 結尾)
VITE_GAS_API_URL=https://script.google.com/macros/s/你的_GAS_部署_ID/exec

# Google Cloud Console 取得的 Maps JavaScript API Key
VITE_GOOGLE_MAPS_API_KEY=你的_GOOGLE_MAPS_API_KEY

# (選填) Google Maps 自訂 Map ID（未填時預設使用 DEMO_MAP_ID 以支援 AdvancedMarker）
# VITE_GOOGLE_MAPS_MAP_ID=你的_MAP_ID
```

### B. 本機 Python 爬蟲管線 (`scraper/.env`)
```env
# 本地 Firecrawl Local (Rust 版，透過 `firecrawl-local serve` 啟動於 Port 3002，免申請真 Key)
FIRECRAWL_API_URL=http://localhost:3002
FIRECRAWL_API_KEY=fc-local-dev

# Google AI Studio 取得的 Gemini API Key
GEMINI_API_KEY=你的_GEMINI_API_KEY
```

### C. Google Apps Script 指令碼屬性 (`專案設定` -> `指令碼屬性`)
請在 GAS 後台新增以下四組 Key-Value 屬性：
* `APP_PASSCODE`：**前端解鎖與 API 存取通行碼（必填）**，建議設 8 碼以上英數混合；未設定時 GAS 會拒絕所有外部存取以保護個人資料
* `DRIVE_ROOT_FOLDER_ID`：存放每日照片資料夾的 Google Drive 根資料夾 ID（網址 `/folders/` 後方字串）
* `LINE_CHANNEL_ACCESS_TOKEN`：LINE Developers Messaging API 頁面核發的長字串 Token
* `LINE_USER_ID`：LINE Developers Basic settings 頁面最下方的 `U` 開頭 33 碼 User ID
* *(註：因 `Code.gs` 綁定於試算表內，程式直接透過 `SpreadsheetApp.getActiveSpreadsheet()` 存取，無需額外設定 `SHEET_ID`)*

---

## 4. GAS 每日晨間 LINE 推播與初始化檢查步驟
1. **首次啟用 Drive 上傳授權**：在 Apps Script 編輯器上方選擇 `authorizeDriveWritePermission` 執行一次，完成 Google Drive 讀寫權限審查。
2. **立即測試 LINE 推播**：選擇 `testLineBriefing` 執行一次，確認手機 LINE 收到 `🧪 [測試推播]` 訊息。
3. **設定每日晨間排程**：
   - 進入 `MyTravelPWA_Web` 的 Apps Script 編輯器左側選單，點擊 **「觸發條件 (鬧鐘圖示)」**。
   - 點擊右下角 **「+ 新增觸發條件」**：
     * 選擇您要執行的功能：`sendDailyMorningLineBriefing`
     * 選擇活動來源：`時間驅動`
     * 選擇時間型觸發條件類型：`日計時器`
     * 選取時段：`上午 7 點到上午 8 點`
   - 儲存後，系統即會在每天早上自動彙整當日行程、交通提醒、今晚住宿大字地址與累積預算花費推播至 LINE。