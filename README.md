# My Travel PWA (`my-travel-pwa`)

零伺服器成本、離線優先（Offline-First）的個人自助旅行 PWA 網頁應用程式。

完整系統規格請參閱 [SPEC.md](./SPEC.md)，全旅程玩法流程圖請參閱 [WORKFLOW.md](./WORKFLOW.md)，帳號與環境變數說明請參閱 [ENV_GUIDE.md](./ENV_GUIDE.md)。

## 核心功能
- **多旅程管理中心（Multi-Trip）**：點擊頁首旅程選單即可建立／編輯／切換不同趟旅行（例如韓國釜山、日本京都），切換時**行程、專屬時區、地圖國別景點池、住宿、記帳預設幣別與總支出、行前打包清單、Google Drive 相簿（`{tripId}/DayN`）**全部自動隔離切換；建立新旅程可一鍵套用通用打包範本。
- **行程時間軸（每週總覽 / 單日時間軸）**：支援當地與台灣**雙時區同步顯示**（依旅程時區自動切換，含即時雙時區小鐘與跨日標記）、交通接駁提醒、站點距離估算、**自動帶入起點的 Google Maps 導航**（從飯店出發／從上一站導航／目前位置導航）、可讀地標資訊卡片與完整 CRUD（分類含景點／餐廳／飲料／購物／飯店／交通／其他）。
- **地圖與景點探索池**：整合 Google Maps (`@vis.gl/react-google-maps` `AdvancedMarker`)，藍／橘雙色區分當日已排行程與部落格爬蟲推薦景點；每趟旅程讀取各自獨立的 `public/data/pois/{trip_id}.json`（完全不混雜其他旅程景點），並支援依 `景點 / 餐廳 / 飲料 / 購物 / 飯店` 篩選及一鍵加入單日行程。
- **住宿與司機大字卡**：集中管理訂房代號、Wi-Fi／門禁密碼、全螢幕「給司機看」當地語言地址大字卡，支援新增／編輯／刪除。
- **背包客預算記帳**：多幣別快記（支援 KRW / JPY / TWD / USD / EUR）、即時換算台幣總支出與各類別佔比長條圖，支援新增／編輯／刪除。
- **行前打包、隨手拍貼圖與每日相簿**：分類打包進度清單、PWA 直接拍照／選圖上傳至 Google Drive（可選「直接原圖上傳」或開啟原生 HTML5 Canvas **隨手拍貼圖與馬賽克編輯器**進行路人打碼、蓋郵戳章、加自訂文字泡泡對話框，自動壓縮並建立 `DayN` 資料夾）；採用**分級縮圖（`w320`/`w480`/`w1200`）＋快取優先零閃爍＋行程卡 3 張 `+N`／頂部 6 張可收合／相簿 12 張分批載入＋燈箱左右切圖**，並支援一鍵匯出當日遊記 Markdown。
- **離線優先、自動更新與隱私保護**：內建 `localStorage` 快取與**離線待同步佇列**（斷網修改、連網自動補寫回 Google Sheets）；PWA 切回前台、恢復連線或點擊同步鍵時會自動檢查新版本並無縫重載（`pwaUpdate.ts`）；後端強制驗證 `APP_PASSCODE`，未解鎖訪客僅能進入假資料示範模式。

## 專案結構

```text
my-travel-pwa/
├── .github/workflows/deploy.yml   # GitHub Actions 自動部署至 GitHub Pages
├── frontend/                      # Vite + React (TypeScript) + Tailwind CSS + vite-plugin-pwa
├── scraper/                       # Firecrawl Local (v2) + Gemini + Nominatim 景點萃取管線
├── gas/Code.gs                    # Google Apps Script 後端 (Sheets CRUD + Drive 相簿上傳 + LINE 推播)
├── SPEC.md                        # 技術規格書
├── WORKFLOW.md                    # 全旅程玩法與系統資料流程圖
└── ENV_GUIDE.md                   # 環境與帳號設定指引
```

## 快速啟動前端開發伺服器

```powershell
cd frontend
Copy-Item .env.example .env.local
# 填入 VITE_GAS_API_URL 與 VITE_GOOGLE_MAPS_API_KEY（不填也可直接以示範資料啟動）
npm install
npm run dev
```

## 本機執行爬蟲管線（Firecrawl Local + uv）

本專案爬蟲採用輕量 Rust 版 **Firecrawl Local**（免 Docker、v2 API、免 API Key）與 **Gemini Structured Outputs**：

1. 在 `scraper/` 建立 `.env`（由 `.env.example` 複製）並填入 `GEMINI_API_KEY`（`FIRECRAWL_API_KEY=fc-local-dev` 維持預設即可），並於 `scraper/trips/{trip_id}.txt` 建立該趟旅程的目標文章清單（如 `trips/trip-kyoto-2026.txt`）。
2. 開啟第一個終端機啟動 Firecrawl Local（預設 Port `3002`）：
   ```powershell
   firecrawl-local serve
   ```
3. 開啟第二個終端機使用 `uv` 指定 `--trip <trip_id>` 執行爬蟲（自動讀取 `trips/{trip_id}.txt` 並只覆寫該旅程的 `pois/{trip_id}.json`，完全不影響其他旅程；同旅程想追加新文章時再加 `--merge`）：
   ```powershell
   cd scraper
   # 爬京都：讀 trips/trip-kyoto-2026.txt → 產出 frontend/public/data/pois/trip-kyoto-2026.json
   uv run --with-requirements requirements.txt scraper_pipeline.py --trip trip-kyoto-2026
   # 爬釜山：讀 trips/trip-busan-2026.txt → 產出 frontend/public/data/pois/trip-busan-2026.json
   uv run --with-requirements requirements.txt scraper_pipeline.py --trip trip-busan-2026
   ```
   *(若未使用 `uv`，亦可用傳統 `pip install -r requirements.txt && python scraper_pipeline.py --trip ...`)*
4. 執行完畢會自動分類為 `景點 / 餐廳 / 飲料 / 購物 / 飯店 / 交通/其他` 並輸出至 `frontend/public/data/pois/{trip_id}.json`。

## 建置、部署與 GAS 初始化

推送至 `main` 分支時，GitHub Actions 會自動執行 `frontend` 建置並部署至 GitHub Pages。請在 Repository **Settings → Secrets and variables → Actions** 中設定：
- `VITE_GAS_API_URL`
- `VITE_GOOGLE_MAPS_API_KEY`

### GAS 後端設定重點（`gas/Code.gs`）
1. 將最新版 [gas/Code.gs](./gas/Code.gs) 貼入 Apps Script 並存檔。
2. 於 **專案設定 → 指令碼屬性** 填入 `APP_PASSCODE`、`DRIVE_ROOT_FOLDER_ID`、`LINE_CHANNEL_ACCESS_TOKEN`、`LINE_USER_ID`。
3. 內建實用輔助函式（可於 Apps Script 編輯器上方下拉選單手動執行）：
   - `resetAndSeedMultiTripData`：一鍵重建 v2.0 6 張工作表（含 `Trips` 總表與 `trip_id` 欄位）並寫入「韓國釜山＋日本京都」雙旅程測試資料。
   - `authorizeDriveWritePermission`：首次啟用照片上傳時執行一次，完成 Google Drive 讀寫授權與資料夾驗證。
   - `testLineBriefing`：立即發送一則測試簡報至 LINE，驗證 Bot Token 與 User ID。
4. 點選 **部署 → 管理部署作業 → 建立新版本 → 部署** 即可正式生效。
