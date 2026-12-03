# 自助旅行 PWA 專案技術規格書 (`my-travel-pwa` 定案版)

## 1. 專案願景與架構總覽
本專案旨在打造一個**零伺服器成本、離線優先（Offline-First）**的個人自助旅行 PWA 網頁應用程式，融入背包客實戰規劃邏輯（預算控管、交通接駁細節、住宿大字卡、行前打包清單），同時作為團隊新人練習全端開發、API 串接與自動化資料管線（Data Pipeline）的實戰專案。

### 定案技術棧 (Tech Stack)
* **前端框架與託管**：**Vite + React (TypeScript) + Tailwind CSS + `vite-plugin-pwa`**，部署於 **GitHub Pages**。
* **地圖與導航**：**Google Maps JavaScript API (`@vis.gl/react-google-maps` `AdvancedMarker`)**（單日路線圖釘與距離估算）＋ **Google Maps URL Scheme**（可讀地名與自動起點導航）。
* **後端 / BFF (Backend for Frontend)**：**Google Apps Script (GAS)** 部署為 Web App，強制 `APP_PASSCODE` 驗證，提供 JSON API 並處理定時排程。
* **資料庫 (Database)**：**Google Sheets**（5 張核心資料表，免架設資料庫且方便手動微調）。
* **爬蟲與資料萃取管線**：本機執行 **Python (`uv`) + Firecrawl Local (Rust v2 API) + Gemini API (Structured Outputs) + Nominatim Geocoding**，將旅遊部落格轉為含經緯度座標的標準 `pois.json`。
* **每日精選照片與隨手拍貼圖**：**Google Drive 特定資料夾**（由 PWA 前端透過 HTML5 `<canvas>` 支援**局部馬賽克打碼、旅行蓋章與自訂文字泡泡對話框**後自動壓縮上傳，並自動建立 `Day1`, `Day2` 子資料夾；透過 GAS 讀取高畫質縮圖、刪除與行程關聯）。
* **通知推播**：**LINE Messaging API**（由 GAS 定時觸發器每日早晨發送當日行程、住宿與預算摘要，另附 `testLineBriefing` 測試函式）。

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
│   │   │   └── pois.json       # 由 Python 爬蟲管線產出的景點池資料庫 (含經緯度)
│   │   └── icons/              # PWA 應用程式圖示 (192x192, 512x512)
│   ├── src/
│   │   ├── api/                # 串接 GAS Web App 的 POST/token fetch 封裝
│   │   ├── components/         # UI 元件 (底部導覽、行程彈窗、大字住宿卡、解鎖頁、照片上傳、Canvas 貼圖馬賽克編輯器與燈箱)
│   │   ├── data/               # 內建釜山五天四夜示範資料 (mockData.ts)
│   │   ├── hooks/              # useTravelData (含離線待同步佇列)、useDayPhotos
│   │   ├── pages/              # 五大分頁 (行程、地圖與景點池、住宿大字卡、預算記帳、打包與相簿)
│   │   ├── types/              # TypeScript 核心型別定義
│   │   └── utils/              # geo.ts、timezone.ts、storage.ts、imageCompress.ts、photoUrl.ts、markdownExport.ts、pwaUpdate.ts
│   ├── .env.example            # VITE_GAS_API_URL, VITE_GOOGLE_MAPS_API_KEY
│   ├── package.json
│   └── vite.config.ts          # 設定 base 路徑與 VitePWA manifest
├── scraper/                    # 本機資料萃取管線
│   ├── scraper_pipeline.py     # Firecrawl Local (v2) + Gemini + Geocoding 景點萃取腳本
│   ├── urls.txt                # 待爬取的旅遊文章網址清單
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

## 3. Google Sheets 資料庫結構設計（5 張工作表）

請建立一個名為 `Travel_PWA_DB` 的 Google 試算表，並建立以下五個工作表（Tabs），第一列（Row 1）請務必與下表「欄位名稱」完全一致：

### 1. `Itinerary`（每週與單日行程＋交通接駁）
| 欄位名稱 | 類型 | 說明 | 範例 |
| :--- | :--- | :--- | :--- |
| `id` | String | 唯一識別碼 | `it-17332001` |
| `day_num` | Integer | 第幾天（1, 2, 3...） | `1` |
| `date` | String | 日期 (YYYY-MM-DD) | `2026-04-10` |
| `time_slot` | String | 預計時間 (HH:mm) | `09:30` |
| `duration_min` | Integer | 預計停留分鐘數 | `90` |
| `title` | String | 行程/地點名稱 | `清水寺` |
| `category` | String | 分類（景點/餐廳/飲料/交通/其他） | `景點` |
| `transit_note` | String | **交通接駁方式/車次/轉乘提醒** | `京都車站搭市營巴士206號至五條坂，步行10分` |
| `note` | String | 備註 / 必點項目 / 預約代號 | `買御守、拍三年坂` |
| `lat` | Float | 緯度（供 Google Maps 標記） | `34.994856` |
| `lng` | Float | 經度（供 Google Maps 標記） | `135.785046` |
| `maps_url` | String | Google Maps 外部導航連結 | `https://www.google.com/maps/search/?api=1&query=...` |
| `status` | String | 狀態（`planned` / `done` / `skipped`） | `planned` |

### 2. `Accommodations`（住宿資訊集中與司機大字卡）
| 欄位名稱 | 類型 | 說明 | 範例 |
| :--- | :--- | :--- | :--- |
| `id` | String | 唯一識別碼 | `acc-01` |
| `check_in_date` | String | 入住日期 | `2026-04-10` |
| `check_out_date` | String | 退房日期 | `2026-04-13` |
| `hotel_name` | String | 飯店 / 青旅名稱 | `Piece Hostel Sanjo` |
| `local_address` | String | **當地語言大字版地址（給計程車司機看）** | `京都市中京区富小路通三条下る朝倉町531` |
| `booking_ref` | String | 訂房代號 / 平台 | `Agoda #9823412` |
| `wifi_password` | String | 房內 Wi-Fi 與大門密碼 | `piece2026 / 大門 #1234` |
| `lat` | Float | 緯度 | `35.0084` |
| `lng` | Float | 經度 | `135.7651` |
| `notes` | String | 寄放行李規定 / 聯絡電話 | `075-746-3688，15:00入住` |

### 3. `Expenses`（背包客預算控管與現場記帳）
| 欄位名稱 | 類型 | 說明 | 範例 |
| :--- | :--- | :--- | :--- |
| `id` | String | 唯一識別碼 | `exp-01` |
| `date` | String | 消費日期 | `2026-04-10` |
| `day_num` | Integer | 第幾天 | `1` |
| `item_name` | String | 消費項目 | `一蘭拉麵 午餐` |
| `category` | String | 類別（食/宿/行/門票/購物/其他） | `食` |
| `amount_local` | Number | 當地幣別金額 | `1280` |
| `currency` | String | 幣別代碼 | `JPY` |
| `exchange_rate` | Number | 換算台幣匯率（方便即時加總台幣總花費） | `0.215` |
| `payment_method` | String | 付款方式（現金/信用卡/IC卡） | `現金` |

### 4. `Checklist`（行前打包與待辦清單）
| 欄位名稱 | 類型 | 說明 | 範例 |
| :--- | :--- | :--- | :--- |
| `id` | String | 唯一識別碼 | `chk-01` |
| `category` | String | 分類（證件金錢/電子3C/衣物日用/常備藥品） | `證件金錢` |
| `item_name` | String | 物品或待辦名稱 | `護照、日幣現金、Visit Japan Web QR` |
| `is_packed` | Boolean | 是否已準備完成（`TRUE` / `FALSE`） | `TRUE` |
| `note` | String | 備註 | `放隨身防盜包` |

### 5. `POI_Pool`（爬蟲景點池同步表，可選）
| 欄位名稱 | 類型 | 說明 |
| :--- | :--- | :--- |
| `id`, `name`, `category`, `city_or_area`, `summary`, `recommended_items`, `estimated_stay_minutes`, `lat`, `lng`, `mention_count`, `google_maps_url` | | 結構與 `pois.json` 一致，方便在試算表直接瀏覽或微調。 |

---

## 4. Google Apps Script (GAS) API 規格 (`Code.gs`)

為避開跨網域 CORS Preflight（`OPTIONS`）限制並防止通行碼曝光於 URL 紀錄，前端所有讀寫操作統一透過 `POST`（`Content-Type: text/plain;charset=utf-8`）傳送 JSON 字串，並強制驗證 GAS 指令碼屬性中的 `APP_PASSCODE`（Fail-Closed）。

### 端點總覽（單一 GAS Web App URL）
* **一次取得全站初始化資料（離線快取用）**：
  * `POST {GAS_URL}`：`{ "action": "getBootstrap", "token": "{APP_PASSCODE}" }`
  * 回傳：`{ "status": "success", "itinerary": [...], "accommodations": [...], "expenses": [...], "checklist": [...] }`
* **每日精選照片讀取／上傳／刪除**：
  * 讀取：`POST {GAS_URL}` → `{ "action": "getPhotos", "dayFolder": "Day1", "token": "..." }`
  * 上傳：`POST {GAS_URL}` → `{ "action": "uploadPhoto", "dayFolder": "Day1", "fileName": "...", "mimeType": "image/jpeg", "base64Data": "...", "itineraryId": "...", "caption": "...", "token": "..." }`（自動建立不存在的 `DayN` 資料夾）
  * 刪除：`POST {GAS_URL}` → `{ "action": "deletePhoto", "fileId": "...", "token": "..." }`（僅允許刪除 `DRIVE_ROOT_FOLDER_ID` 底下照片）
* **通用資料表 CRUD 操作**：
  * `POST {GAS_URL}`
  * Payload 範例：
    ```json
    {
      "action": "create",
      "sheet": "Itinerary",
      "token": "{APP_PASSCODE}",
      "data": {
        "day_num": 1,
        "date": "2026-05-15",
        "time_slot": "14:00",
        "title": "密陽血腸豬肉湯飯（海雲台店）",
        "category": "餐廳",
        "transit_note": "地鐵海雲台站 5 號出口步行 6 分鐘",
        "lat": 35.1615,
        "lng": 129.1602
      }
    }
    ```
  * `action` 支援：`create`、`update`、`delete`。`sheet` 支援：`Itinerary`、`Accommodations`、`Expenses`、`Checklist`。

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
* [x] 建立試算表與 `gas/Code.gs`（含 `APP_PASSCODE` 驗證與 `seedBusanSampleData` 一鍵灌檔），部署為 Web App。
* [x] 前端啟動時呼叫 `getBootstrap` 寫入 `localStorage`；斷網時自動讀取快取並將異動存入待同步佇列，連網後自動補寫回 Google Sheets。
* [x] 完成行程、住宿、記帳與打包清單的完整新增、修改與刪除。

### Phase 3：Firecrawl Local + Gemini + Geocoding 自動化管線
* [x] 升級 `scraper/scraper_pipeline.py` 相容 Firecrawl Local (Rust v2 API) 與 `uv` 執行流程，加入 Gemini 503/429 自動重試與國別鎖定原文定位，完成實測並產出釜山 62 筆 `pois.json`。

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