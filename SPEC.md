# 自助旅行 PWA 專案技術規格書 (`my-travel-pwa` v2.0 多旅程架構)

## 1. 專案願景與架構總覽
本專案旨在打造一個**零伺服器成本、離線優先（Offline-First）、支援多旅程長期管理（Multi-Trip）**的個人自助旅行 PWA 網頁應用程式，融入背包客實戰規劃邏輯（多趟旅程隔離、預算控管、交通接駁細節、住宿大字卡、行前打包範本、隨手拍貼圖打碼），同時作為團隊新人練習全端開發、API 串接與自動化資料管線（Data Pipeline）的實戰專案。

### 定案技術棧 (Tech Stack)
* **前端框架與託管**：**Vite + React (TypeScript) + Tailwind CSS + `vite-plugin-pwa`**，部署於 **GitHub Pages**。
* **地圖與導航**：**Google Maps JavaScript API (`@vis.gl/react-google-maps` `AdvancedMarker`)**（依旅程國別自動篩選景點池與距離估算）＋ **Google Maps URL Scheme**（可讀地名與自動起點導航）。
* **後端 / BFF (Backend for Frontend)**：**Google Apps Script (GAS)** 部署為 Web App，強制 `APP_PASSCODE` 驗證，提供多旅程 JSON API 並處理定時排程。
* **資料庫 (Database)**：**Google Sheets**（6 張核心資料表：`Trips` 總表＋以 `trip_id` 隔離的 4 張業務表＋`POI_Pool`）。
* **爬蟲與資料萃取管線**：本機執行 **Python (`uv`) + Firecrawl Local (Rust v2 API) + Gemini API (Structured Outputs) + Nominatim Geocoding**，支援分類 `景點 / 餐廳 / 飲料 / 購物 / 飯店 / 交通/其他`，並依旅程 ID 獨立輸出至 `public/data/pois/{trip_id}.json`。
* **每日精選照片與隨手拍貼圖**：**Google Drive 特定資料夾**（依 `{tripId}/DayN` 分層自動建立子資料夾；PWA 前端透過 HTML5 `<canvas>` 支援局部馬賽克打碼、旅行蓋章與自訂文字泡泡對話框後自動壓縮上傳）。
* **通知推播**：**LINE Messaging API**（由 GAS 定時觸發器每日早晨自動依當日日期對應旅程，發送當日行程、住宿與**該趟旅程**累積預算摘要，另附 `testLineBriefing` 測試函式）。

---

## 2. 建議專案目錄結構

```text
my-travel-pwa/
├── .github/
│   └── workflows/
│       └── deploy.yml          # GitHub Actions 自動打包部署至 GitHub Pages
├── frontend/                   # 前端 React PWA 專案根目錄
│   ├── public/
│   │   ├── data/
│   │   │   └── pois/
│   │   │       ├── trip-busan-2026.json   # 釜山旅程專屬景點池 (含經緯度)
│   │   │       └── trip-kyoto-2026.json   # 京都旅程專屬景點池 (含經緯度)
│   │   └── icons/              # PWA 應用程式圖示 (192x192, 512x512)
│   ├── src/
│   │   ├── api/                # 串接 GAS Web App 的 POST/token fetch 封裝
│   │   ├── components/         # UI 元件 (底部導覽、旅程切換管理、行程彈窗、大字住宿卡、解鎖頁、照片上傳、Canvas 貼圖馬賽克編輯器與燈箱)
│   │   ├── data/               # 內建釜山五天四夜示範資料 (mockData.ts)
│   │   ├── hooks/              # useTravelData (含離線待同步佇列)、useDayPhotos
│   │   ├── pages/              # 五大分頁 (行程、地圖與景點池、住宿大字卡、預算記帳、打包與相簿)
│   │   ├── types/              # TypeScript 核心型別定義
│   │   └── utils/              # geo.ts、timezone.ts、storage.ts、imageCompress.ts、photoUrl.ts、markdownExport.ts、pwaUpdate.ts
│   ├── .env.example            # VITE_GAS_API_URL, VITE_GOOGLE_MAPS_API_KEY
│   ├── package.json
│   └── vite.config.ts          # 設定 base 路徑與 VitePWA manifest
├── scraper/                    # 本機資料萃取管線（依 trip_id 從源頭分檔）
│   ├── trips/
│   │   ├── trip-busan-2026.txt # 釜山旅程攻略網址清單
│   │   └── trip-kyoto-2026.txt # 京都旅程攻略網址清單
│   ├── scraper_pipeline.py     # Firecrawl Local (v2) + Gemini + Geocoding 分旅程景點萃取腳本
│   ├── requirements.txt        # Python 依賴套件
│   └── .env.example            # FIRECRAWL_API_URL, FIRECRAWL_API_KEY, GEMINI_API_KEY
├── gas/                        # Google Apps Script 後端程式碼
│   └── Code.gs                 # APP_PASSCODE 驗證、5 張 Sheets CRUD、Drive 相簿讀寫刪、LINE 推播與資料種子
├── ENV_GUIDE.md                # 環境、帳號與安全設定指南
├── README.md                   # 專案快速啟動手冊
├── WORKFLOW.md                 # 全旅程玩法與系統資料流程圖
└── SPEC.md                     # 本專案技術規格書
```

---

## 3. Google Sheets 資料庫結構設計（v2.0 多旅程 6 張工作表）

請於 Google 試算表內建立以下六個工作表（或直接在 Apps Script 執行 `resetAndSeedMultiTripData` 自動建立表頭與釜山＋京都雙旅程範例資料）：

### 0. `Trips`（旅程總表 — 多旅程隔離核心）
| 欄位名稱 | 類型 | 說明 | 範例 |
| :--- | :--- | :--- | :--- |
| `id` | String | 旅程唯一識別碼（亦作為 Drive 子資料夾名） | `trip-busan-2026` |
| `name` | String | 旅程顯示名稱 | `2026 韓國釜山 5 天自由行` |
| `destination` | String | 主要城市／目的地 | `釜山` |
| `country_code` | String | ISO 兩碼小寫國別碼（供地圖自動篩選景點池） | `kr` |
| `timezone` | String | IANA 當地時區（供雙時區自動換算） | `Asia/Seoul` |
| `default_currency` | String | 預設記帳幣別 | `KRW` |
| `default_exchange_rate` | Number | 預設換算台幣匯率 | `0.024` |
| `start_date` / `end_date` | String | 出發與回程日期 (YYYY-MM-DD) | `2026-05-15` / `2026-05-19` |
| `status` | String | 狀態（`active` / `archived`） | `active` |

### 1. `Itinerary`（每週與單日行程＋交通接駁）
| 欄位名稱 | 類型 | 說明 | 範例 |
| :--- | :--- | :--- | :--- |
| `id` | String | 唯一識別碼 | `it-bs-101` |
| `trip_id` | String | **所屬旅程 ID（關聯 `Trips.id`）** | `trip-busan-2026` |
| `day_num` | Integer | 第幾天（1, 2, 3...） | `1` |
| `date` | String | 日期 (YYYY-MM-DD) | `2026-05-15` |
| `time_slot` | String | 預計時間 (HH:mm) | `14:00` |
| `duration_min` | Integer | 預計停留分鐘數 | `60` |
| `title` | String | 行程/地點名稱 | `密陽血腸豬肉湯飯（海雲台店）` |
| `category` | String | 分類（`景點` / `餐廳` / `飲料` / `購物` / `飯店` / `交通` / `其他`） | `餐廳` |
| `transit_note` | String | **交通接駁方式/車次/轉乘提醒** | `地鐵海雲台站 5 號出口步行 6 分` |
| `note` | String | 備註 / 必點項目 / 預約代號 | `必點豬肉湯飯＋蝦醬與辣韭菜` |
| `lat` / `lng` | Float | 經緯度（供 Google Maps 標記） | `35.1615` / `129.1602` |
| `maps_url` | String | Google Maps 可讀地名搜尋連結 | `https://www.google.com/maps/search/?api=1&query=...` |
| `status` | String | 狀態（`planned` / `done` / `skipped`） | `planned` |

### 2. `Accommodations`（住宿資訊集中與司機大字卡）
* 欄位：`id`, **`trip_id`**, `check_in_date`, `check_out_date`, `hotel_name`, `local_address`, `booking_ref`, `wifi_password`, `lat`, `lng`, `notes`。

### 3. `Expenses`（背包客預算控管與現場記帳）
* 欄位：`id`, **`trip_id`**, `date`, `day_num`, `item_name`, `category`（食/宿/行/門票/購物/其他）, `amount_local`, `currency`, `exchange_rate`, `payment_method`（現金/信用卡/IC卡/行動支付）。

### 4. `Checklist`（行前打包與待辦清單）
* 欄位：`id`, **`trip_id`**, `category`（證件金錢/電子3C/衣物日用/常備藥品/其他）, `item_name`, `is_packed`, `note`。

### 5. `POI_Pool`（爬蟲景點池同步表，可選）
* 欄位：`id`, `name`, `local_name`, `english_name`, `category`（景點/餐廳/飲料/購物/飯店/交通/其他）, `city_or_area`, `country_code`, `summary`, `recommended_items`, `estimated_stay_minutes`, `lat`, `lng`, `mention_count`, `google_maps_url`。

---

## 4. Google Apps Script (GAS) API 規格 (`Code.gs`)

為避開跨網域 CORS Preflight（`OPTIONS`）限制並防止通行碼曝光於 URL 紀錄，前端所有讀寫操作統一透過 `POST`（`Content-Type: text/plain;charset=utf-8`）傳送 JSON 字串，並強制驗證 GAS 指令碼屬性中的 `APP_PASSCODE`（Fail-Closed）。

### 端點總覽（單一 GAS Web App URL）
* **一次取得全站初始化資料（離線快取用）**：
  * `POST {GAS_URL}`：`{ "action": "getBootstrap", "token": "{APP_PASSCODE}" }`
  * 回傳：`{ "status": "success", "trips": [...], "itinerary": [...], "accommodations": [...], "expenses": [...], "checklist": [...] }`
* **每日精選照片讀取／上傳／刪除（依旅程分層）**：
  * 讀取：`POST {GAS_URL}` → `{ "action": "getPhotos", "tripId": "trip-busan-2026", "dayFolder": "Day1", "token": "..." }`
  * 上傳：`POST {GAS_URL}` → `{ "action": "uploadPhoto", "tripId": "trip-busan-2026", "dayFolder": "Day1", "fileName": "...", "mimeType": "image/jpeg", "base64Data": "...", "itineraryId": "...", "caption": "...", "token": "..." }`（自動建立 `{tripId}/DayN` 資料夾）
  * 刪除：`POST {GAS_URL}` → `{ "action": "deletePhoto", "fileId": "...", "token": "..." }`（僅允許刪除 `DRIVE_ROOT_FOLDER_ID` 底下照片）
* **通用資料表 CRUD 操作（含刪除旅程聯動清理）**：
  * `action` 支援：`create`、`update`、`delete`（刪除 `Trips` 會自動聯動刪除該旅程底下所有行程／住宿／記帳／打包列）。`sheet` 支援：`Trips`、`Itinerary`、`Accommodations`、`Expenses`、`Checklist`。

---

## 5. 四階段開發任務清單 (Milestone Backlog)

### Phase 1：React PWA 基礎與背包客核心介面（靜態 MVP）
* [x] 使用 Vite 建立 React (TypeScript) + Tailwind CSS 專案，設定 `vite-plugin-pwa`（離線快取、加入主畫面圖示，以及 `pwaUpdate.ts` 切回前台自動檢查新版與 Service Worker 無縫自動重載）。
* [x] 實作底部導覽列（Bottom Navigation）與 5 大核心分頁：
  1. **行程（每週總覽＋單日時間軸）**：支援切換 Day 1~N、當地與台灣雙時區同步顯示、**交通接駁提示（`transit_note`）**、自動起點導航、內嵌當日精選照片列、狀態切換與完整 CRUD。
  2. **地圖與景點池**：整合 `@vis.gl/react-google-maps`（`AdvancedMarker` + `Pin`），顯示當日行程（藍色編號圖釘）與爬蟲推薦景點（橘色圖釘），支援一鍵加入單日行程。
  3. **住宿大字卡**：顯示入住資訊與完整 CRUD，點擊「給司機看」全螢幕放大當地語言地址（`local_address`）。
  4. **預算記帳**：支援多幣別快速記帳、編輯／刪除，自動依匯率換算台幣總支出與各類別佔比長條圖。
  5. **打包與相簿**：行前打包分類勾選清單（進度條顯示完成度）＋ 每日精選照片牆與直接上傳。

### Phase 2：串接 Google Sheets + GAS 後端（全功能 CRUD、離線補同步與隱私鎖定）
* [x] 建立試算表與 `gas/Code.gs`（含 `APP_PASSCODE` 驗證與 `resetAndSeedMultiTripData` 多旅程 6 表一鍵灌檔），部署為 Web App。
* [x] 前端啟動時呼叫 `getBootstrap` 寫入 `localStorage`；斷網時自動讀取快取並將異動存入待同步佇列，連網後自動補寫回 Google Sheets。
* [x] 完成行程、住宿、記帳與打包清單的完整新增、修改與刪除。

### Phase 3：Firecrawl Local + Gemini + Geocoding 分旅程自動化管線
* [x] 升級 `scraper/scraper_pipeline.py` 相容 Firecrawl Local (Rust v2 API) 與 `uv` 執行流程，加入 Gemini 503/429 自動重試、國別鎖定原文定位、分類 `景點 / 餐廳 / 飲料 / 購物 / 飯店 / 交通/其他`，並以 `trip_id` 從源頭隔離網址清單（`scraper/trips/{trip_id}.txt`）與景點池（`frontend/public/data/pois/{trip_id}.json`）。

### Phase 4：Google Drive 每日精選相簿、隨手拍貼圖編輯器與 LINE 晨間推播
* [x] 實作 PWA 照片前端自動壓縮上傳／刪除、Google Drive 自動建立 `DayN` 資料夾、授權驗證函式（`authorizeDriveWritePermission`）、**分級縮圖效能最佳化**（`photoUrl.ts` 依場景載入 `w320`/`w480`/`w1200`、Stale-While-Revalidate 本機快取優先零閃爍、行程卡限 3 張 `+N`、頂部列限 6 張可收合、相簿 12 張分批載入、燈箱左右切換）與「一鍵匯出今日遊記 Markdown」。
* [x] 實作**隨手拍貼圖與馬賽克編輯器（`PhotoEditorModal.tsx`，純原生 HTML5 Canvas 零依賴）**：
  * **局部馬賽克筆刷**：支援手指／滑鼠塗抹取區塊平均色打碼（保護路人、車牌、房號與護照個資），附可調筆刷大小、格距與多步復原（Undo）。
  * **旅行蓋章與泡泡對話框**：內建郵戳章、必吃推薦、DAY N 日期章、漫畫爆炸框、泡泡對話框與地標貼紙，支援拖曳移動、縮放、旋轉與自訂文字輸入。
  * **無縫整合上傳流程**：於 `PhotoUploadModal.tsx` 提供「直接原圖上傳」或「編輯貼圖 / 馬賽克」雙路徑（含一鍵還原原圖），合成 JPEG 後直接複用既有 `uploadPhoto` GAS API（免改後端）。
* [x] 完成 GAS `sendDailyMorningLineBriefing` 與 `testLineBriefing` 推播函式及每日定時觸發器設定。

---

## 6. 給本機 Coding CLI 的專案初始化 Prompt

你可以將本檔案 (`SPEC.md`) 放入新建的專案目錄後，直接對本機 CLI（如 Gemini CLI / agy cli）輸入以下指令：

> 「請閱讀目錄下的 `SPEC.md`，依照第 2 節的目錄結構幫我初始化整個專案：
> 1. 在 `frontend/` 建立 Vite + React + Tailwind CSS + `vite-plugin-pwa` 專案，安裝 `@vis.gl/react-google-maps` 與 `lucide-react`，並依照第 5 節 Phase 1 規格建立包含 Mock 資料的手機版五大分頁骨架。
> 2. 在 `scraper/` 建立 `requirements.txt` 與 `.env.example`。
> 3. 確認 `gas/Code.gs` 已就位。
> 完成後請告訴我如何設定 `.env` 並啟動本地開發伺服器。」