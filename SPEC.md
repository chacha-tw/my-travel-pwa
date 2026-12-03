# 自助旅行 PWA 專案技術規格書 (`my-travel-pwa` 定案版)

## 1. 專案願景與架構總覽
本專案旨在打造一個**零伺服器成本、離線優先（Offline-First）**的個人自助旅行 PWA 網頁應用程式，融入背包客實戰規劃邏輯（預算控管、交通接駁細節、住宿大字卡、行前打包清單），同時作為團隊新人練習全端開發、API 串接與自動化資料管線（Data Pipeline）的實戰專案。

### 定案技術棧 (Tech Stack)
* **前端框架與託管**：**Vite + React (TypeScript / JSX) + Tailwind CSS + `vite-plugin-pwa`**，部署於 **GitHub Pages**。
* **地圖與導航**：**Google Maps JavaScript API (`@vis.gl/react-google-maps`)**（單日路線圖釘與距離估算）＋ **Google Maps URL Scheme**（點擊一鍵喚起手機原生導航）。
* **後端 / BFF (Backend for Frontend)**：**Google Apps Script (GAS)** 部署為 Web App，提供 RESTful 風格的 JSON API 並處理定時排程。
* **資料庫 (Database)**：**Google Sheets**（5 張核心資料表，免架設資料庫且方便手動微調）。
* **爬蟲與資料萃取管線**：本機執行 **Python + Firecrawl Local + Gemini API (Structured Outputs) + Nominatim Geocoding**，將旅遊部落格轉為含經緯度座標的標準 `pois.json`。
* **每日精選照片**：**Google Drive 特定資料夾**（依日期建立 `Day1`, `Day2` 子資料夾，透過 GAS 讀取高畫質縮圖連結）。
* **通知推播**：**LINE Messaging API**（由 GAS 定時觸發器每日早晨發送當日行程、住宿與預算摘要）。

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
│   │   ├── api/                # 串接 GAS Web App 的 fetch 封裝
│   │   ├── components/         # UI 元件 (行程卡片、Google Map 視圖、大字住宿卡、記帳彈窗)
│   │   ├── pages/              # 頁面 (每週總覽、單日行程 CRUD、景點探索、預算記帳、行前打包、每日相簿)
│   │   └── utils/              # Haversine 距離計算、LocalStorage 離線快取管理
│   ├── .env.example            # VITE_GAS_API_URL, VITE_GOOGLE_MAPS_API_KEY
│   ├── package.json
│   └── vite.config.js          # 設定 base 路徑與 VitePWA manifest
├── scraper/                    # 本機資料萃取管線
│   ├── scraper_pipeline.py     # Firecrawl + Gemini + Geocoding 景點萃取腳本
│   ├── urls.txt                # 待爬取的旅遊文章網址清單
│   ├── requirements.txt        # Python 依賴套件
│   └── .env.example            # FIRECRAWL_API_URL, GEMINI_API_KEY
├── gas/                        # Google Apps Script 後端程式碼
│   └── Code.gs                 # 處理 5 張 Sheets CRUD、Drive 照片讀取與 LINE 推播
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

為避開跨網域 CORS Preflight（`OPTIONS`）限制，所有寫入操作統一透過 `POST`（`Content-Type: text/plain;charset=utf-8`）傳送 JSON 字串。

### 端點總覽（單一 GAS Web App URL）
* **一次取得全站初始化資料（離線快取用）**：
  * `GET {GAS_URL}?action=getBootstrap`
  * 回傳：`{ "status": "success", "itinerary": [...], "accommodations": [...], "expenses": [...], "checklist": [...] }`
* **取得指定日期的 Google Drive 精選照片**：
  * `GET {GAS_URL}?action=getPhotos&dayFolder=Day1`
  * 邏輯：在指定的根資料夾下尋找名為 `Day1` 的子資料夾，回傳所有圖片的高畫質縮圖連結（`https://drive.google.com/thumbnail?id={fileId}&sz=w1200`）。
* **通用資料表 CRUD 操作**：
  * `POST {GAS_URL}`
  * Payload 範例：
    ```json
    {
      "action": "create",
      "sheet": "Itinerary",
      "data": {
        "day_num": 1,
        "date": "2026-04-10",
        "time_slot": "14:00",
        "title": "藍瓶咖啡 京都六角店",
        "category": "飲料/甜點",
        "transit_note": "烏丸御池站步行5分鐘",
        "lat": 35.0068,
        "lng": 135.7604
      }
    }
    ```
  * `action` 支援：`create`、`update`、`delete`。`sheet` 支援：`Itinerary`、`Accommodations`、`Expenses`、`Checklist`。

---

## 5. 新人四階段開發任務清單 (Milestone Backlog)

### Phase 1：React PWA 基礎與背包客核心介面（靜態 MVP）
* [ ] 使用 Vite 建立 React + Tailwind CSS 專案，設定 `vite-plugin-pwa`（離線快取與加入主畫面圖示）。
* [ ] 實作底部導覽列（Bottom Navigation）與 5 大核心分頁：
  1. **行程（每週切換＋單日時間軸）**：支援切換 Day 1~N，每張行程卡清楚標示時間、**交通接駁提示（`transit_note`）**、地圖定位與完成勾選。
  2. **地圖與景點池**：整合 `@vis.gl/react-google-maps`，在 Google Maps 上同時顯示「當日已排行程（藍色圖釘）」與「爬蟲抓出的附近推薦景點（橘色圖釘）」，支援一鍵加入單日行程。
  3. **住宿大字卡**：顯示每日入住飯店，點擊「給司機看」按鈕時全螢幕放大顯示當地語言地址（`local_address`）。
  4. **預算記帳**：快速輸入當地幣別花費，自動依匯率換算台幣總支出與各類別圓餅/長條圖佔比。
  5. **打包與相簿**：行前打包分類勾選清單（進度條顯示完成度）＋ 每日精選照片牆。

### Phase 2：串接 Google Sheets + GAS 後端（實現全功能 CRUD 與離線同步）
* [ ] 建立 `Travel_PWA_DB` 試算表，貼入 `gas/Code.gs` 並部署為 Web App。
* [ ] 前端啟動時呼叫 `getBootstrap` 並將資料寫入 `localStorage`；斷網時自動讀取本地快取確保旅遊現場不中斷。
* [ ] 完成行程、記帳與打包清單的即時新增、修改與刪除。

### Phase 3：Firecrawl + Gemini + Geocoding 自動化管線
* [ ] 本機啟動 Firecrawl（Docker 或 API），執行 `scraper/scraper_pipeline.py` 爬取目標旅遊文章。
* [ ] 確認腳本自動萃取出景點、餐廳、飲料店，並透過 Nominatim API 補全經緯度座標（`lat`, `lng`），輸出至 `frontend/public/data/pois.json`。

### Phase 4：Google Drive 每日精選相簿與 LINE 晨間推播
* [ ] 建立 Google Drive 根資料夾並放入 `Day1` 測試照片，驗證前端相簿載入與「一鍵匯出今日遊記 Markdown」功能。
* [ ] 在 GAS 設定 **Script Properties**（填入 `LINE_CHANNEL_ACCESS_TOKEN` 與 `LINE_USER_ID`），並建立每日早上 `07:30` 的時間觸發器，自動發送 LINE 晨間行程與預算提醒。

---

## 6. 給本機 Coding CLI 的專案初始化 Prompt

你可以將本檔案 (`SPEC.md`) 放入新建的專案目錄後，直接對本機 CLI（如 Gemini CLI / agy cli）輸入以下指令：

> 「請閱讀目錄下的 `SPEC.md`，依照第 2 節的目錄結構幫我初始化整個專案：
> 1. 在 `frontend/` 建立 Vite + React + Tailwind CSS + `vite-plugin-pwa` 專案，安裝 `@vis.gl/react-google-maps` 與 `lucide-react`，並依照第 5 節 Phase 1 規格建立包含 Mock 資料的手機版五大分頁骨架。
> 2. 在 `scraper/` 建立 `requirements.txt` 與 `.env.example`。
> 3. 確認 `gas/Code.gs` 已就位。
> 完成後請告訴我如何設定 `.env` 並啟動本地開發伺服器。」