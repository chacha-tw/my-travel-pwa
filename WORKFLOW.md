# My Travel PWA 全旅程玩法與資料流程圖 (`WORKFLOW.md`)

本文件用圖解方式說明 `my-travel-pwa` 從**行前爬蟲找靈感 → 排行程與打包 → 旅途現場實戰（離線可用）→ 旅後一鍵產出遊記**的完整玩法與系統資料流。

---

## 1. 全旅程四大階段玩法總覽

```mermaid
flowchart TD
    Start(["✈️ 決定旅遊目的地"]) --> S1_1

    subgraph Stage1["階段一：行前情報收集（依 trip_id 獨立爬蟲管線）"]
        S1_1["📝 建立該旅程網址清單 scraper/trips/{trip_id}.txt"]
        S1_2["🦀 啟動 firecrawl-local serve 抓取文章 Markdown"]
        S1_3["🧠 Gemini 萃取景點/餐廳/飲料/購物/飯店、原文名與國別碼"]
        S1_4["📍 Nominatim 鎖定國別查詢精準經緯度"]
        S1_5["📦 獨立產出 pois/{trip_id}.json（每趟旅程分檔不混雜）並 git push"]
        S1_6["🚀 GitHub Actions 自動打包部署 GitHub Pages"]
        S1_1 --> S1_2 --> S1_3 --> S1_4 --> S1_5 --> S1_6
    end

    subgraph Stage2["階段二：開新旅程、排行程與打包（Multi-Trip PWA）"]
        S2_1["🔐 輸入 APP_PASSCODE 解鎖 → 頁首建立／切換旅程"]
        S2_2["🗺️ 進入「地圖」只讀取該旅程專屬 pois/{trip_id}.json 推薦景點池"]
        S2_3["➕ 一鍵加入 Day 1 ~ Day N 每日行程"]
        S2_4["🗓️ 在「行程」微調時間、交通接駁與該旅程專屬雙時區"]
        S2_5["🏨 在「住宿」填入飯店當地地址、訂房代號與 Wi-Fi"]
        S2_6["🎒 套用通用打包範本並勾選證件、3C、換匯與票券"]
        S2_1 --> S2_2 --> S2_3 --> S2_4 --> S2_5 --> S2_6
    end

    subgraph Stage3["階段三：旅途現場實戰（離線優先 Offline-First）"]
        S3_1["🌅 每日 07:30 接收 LINE 晨間行程、住宿與預算簡報"]
        S3_2["🧭 行程卡點「從飯店出發／從上一站／目前位置導航」"]
        S3_3["🚕 搭計程車點「給司機看」全螢幕放大當地地址大字卡"]
        S3_4["💰 現場消費點「快速記帳」多幣別即時換算台幣與佔比"]
        S3_5["📸 行程卡點 📷 拍照上傳（可選馬賽克打碼與旅行貼圖）"]
        S3_6{"📶 現場是否有網路？"}
        S3_Online["☁️ 即時寫入 Google Sheets / Google Drive"]
        S3_Offline["💾 暫存本機離線待同步佇列，連網後自動補寫"]
        S3_1 --> S3_2 --> S3_3 --> S3_4 --> S3_5 --> S3_6
        S3_6 -->|"有訊號"| S3_Online
        S3_6 -->|"無訊號 / 飛航模式"| S3_Offline
        S3_Offline -->|"恢復連線自動同步"| S3_Online
    end

    subgraph Stage4["階段四：旅後回憶整理（一鍵輸出遊記）"]
        S4_1["🖼️ 進入「打包/相簿 → 每日相簿」回顧 Day N 照片"]
        S4_2["📝 點「複製／下載今日遊記 Markdown」"]
        S4_3["✨ 自動彙整行程、交通、住宿、花費與附心得照片連結"]
        S4_4(["📖 貼上 Notion / HackMD / Blog 完成旅遊日記"])
        S4_1 --> S4_2 --> S4_3 --> S4_4
    end

    S1_6 --> S2_1
    S2_6 --> S3_1
    S3_Online --> S4_1

    classDef startEnd fill:#0f766e,stroke:#042f2e,stroke-width:2px,color:#ffffff
    classDef scraper fill:#fef3c7,stroke:#b45309,stroke-width:2px,color:#78350f
    classDef plan fill:#e0f2fe,stroke:#0369a1,stroke-width:2px,color:#0c4a6e
    classDef travel fill:#dcfce7,stroke:#15803d,stroke-width:2px,color:#14532d
    classDef decision fill:#fde68a,stroke:#b45309,stroke-width:2px,color:#451a03
    classDef journal fill:#f3e8ff,stroke:#7e22ce,stroke-width:2px,color:#3b0764

    class Start,S4_4 startEnd
    class S1_1,S1_2,S1_3,S1_4,S1_5,S1_6 scraper
    class S2_1,S2_2,S2_3,S2_4,S2_5,S2_6 plan
    class S3_1,S3_2,S3_3,S3_4,S3_5,S3_Online,S3_Offline travel
    class S3_6 decision
    class S4_1,S4_2,S4_3 journal
```

---

## 2. 隨手拍貼圖、馬賽克與 Google Drive 上傳流程

```mermaid
flowchart LR
    Pick(["📷 點擊上傳或行程卡相機"]) --> Preview["🖼️ 選圖／拍照並顯示預覽"]
    Preview --> Choice{"要編輯照片嗎？"}

    Choice -->|"急著傳：直接原圖上傳"| Compress
    Choice -->|"要打碼／加貼圖"| Editor["🎨 開啟 HTML5 Canvas 編輯器"]

    subgraph CanvasOps["純前端 Canvas 即時處理（零後端成本）"]
        Editor --> Mosaic["🔲 馬賽克筆刷遮蔽路人／車牌／房號（可復原）"]
        Mosaic --> Sticker["📮 加上郵戳章、必吃推薦、日期章或自訂文字泡泡框"]
        Sticker --> Merge["🧩 合成高畫質 JPEG 成品（可隨時還原原圖）"]
    end

    Merge --> Compress["🗜️ 前端自動縮放壓縮至 1600px JPEG"]
    Compress --> Meta["🏷️ 選填關聯行程點與照片心得"]
    Meta --> Upload["☁️ POST 至 GAS 驗證 APP_PASSCODE"]
    Upload --> Drive["📁 自動建立 Drive/{tripId}/DayN 資料夾並存檔"]
    Drive --> SyncUI(["✅ 分級縮圖同步顯示於行程卡片（限3張）與分批相簿"])

    classDef startEnd fill:#0f766e,stroke:#042f2e,stroke-width:2px,color:#ffffff
    classDef step fill:#e0f2fe,stroke:#0369a1,stroke-width:2px,color:#0c4a6e
    classDef decision fill:#fde68a,stroke:#b45309,stroke-width:2px,color:#451a03
    classDef edit fill:#ffedd5,stroke:#c2410c,stroke-width:2px,color:#7c2d12
    classDef cloud fill:#dcfce7,stroke:#15803d,stroke-width:2px,color:#14532d

    class Pick,SyncUI startEnd
    class Preview,Compress,Meta step
    class Choice decision
    class Editor,Mosaic,Sticker,Merge edit
    class Upload,Drive cloud
```

---

## 3. 系統資料流與離線同步架構圖

```mermaid
flowchart LR
    subgraph LocalPC["💻 本機電腦（行前按需執行）"]
        Scraper["🐍 scraper_pipeline.py + Firecrawl Local + Gemini"]
    end

    subgraph Hosting["🌐 靜態託管（免費）"]
        GHPages["📄 GitHub Pages（React TS PWA + pois/{trip_id}.json）"]
    end

    subgraph Phone["📱 使用者手機 / 瀏覽器"]
        PWA["🧭 My Travel PWA 介面"]
        Cache[("⚡ localStorage 離線快取 ＋ 待同步佇列")]
        PWA <--> Cache
    end

    subgraph GoogleCloud["☁️ Google 免費個人服務（chacha.tw@gmail.com）"]
        GAS["⚙️ Google Apps Script（APP_PASSCODE 驗證）"]
        Sheets[("📊 Google Sheets：Trips + 4 張業務表（trip_id 隔離）")]
        Drive[("📁 Google Drive：Travel_Daily_Photos/{tripId}/DayN")]
        GAS <--> Sheets
        GAS <--> Drive
    end

    subgraph Notify["💬 每日定時通知"]
        LINE["📱 LINE Bot 每日 07:30 晨間簡報"]
    end

    Scraper -->|"git push 更新 pois/{trip_id}.json"| GHPages
    GHPages -->|"PWA 安裝與離線快取"| PWA
    PWA <-->|"HTTPS POST + token"| GAS
    GAS -->|"時間驅動觸發器"| LINE

    classDef local fill:#fef3c7,stroke:#b45309,stroke-width:2px,color:#78350f
    classDef host fill:#e0f2fe,stroke:#0369a1,stroke-width:2px,color:#0c4a6e
    classDef client fill:#dcfce7,stroke:#15803d,stroke-width:2px,color:#14532d
    classDef storage fill:#f1f5f9,stroke:#334155,stroke-width:2px,color:#0f172a
    classDef line fill:#bbf7d0,stroke:#15803d,stroke-width:2px,color:#14532d

    class Scraper local
    class GHPages host
    class PWA,GAS client
    class Cache,Sheets,Drive storage
    class LINE line
```

---

## 4. 快速操作對照表

| 階段 | 要做什麼 | 操作入口 / 指令 |
| :--- | :--- | :--- |
| **1. 抓景點池** | 建立該趟旅程的旅遊部落格網址清單 | 建立 `scraper/trips/{trip_id}.txt` → 終端機 1 跑 `firecrawl-local serve` → 終端機 2 跑 `uv run --with-requirements requirements.txt scraper_pipeline.py --trip {trip_id}` → `git push` |
| **2. 排每日行程** | 從推薦景點池挑景點排進 Day 1 ~ N | PWA「**地圖**」分頁點橘色景點 → 按「**一鍵加入 Day N**」→ 到「**行程**」調整時間與交通備註（同步看當地／台灣雙時區） |
| **3. 管住宿** | 集中訂房代號、Wi-Fi 與司機大字地址 | PWA「**住宿**」分頁新增／編輯飯店，搭計程車時點「**給司機看（大字卡）**」 |
| **4. 行前打包** | 確認證件、網卡、票券與日用品 | PWA「**打包/相簿 → 行前打包清單**」勾選確認完成進度條 |
| **5. 現場導航** | 依序跑行程不迷路 | PWA「**行程**」卡片點「**從飯店出發**／**從上一站導航**／**目前位置導航**」或「**地標資訊**」 |
| **6. 現場記帳** | 記錄當地幣別支出並掌握預算 | PWA「**記帳**」分頁點「**快速記帳**」（支援編輯與各類別佔比分析，斷網也會先存待同步佇列） |
| **7. 隨手拍貼圖** | 幫路人打碼、蓋郵戳或寫心得存相簿 | 點行程卡 📷 或相簿「**上傳**」→ 可選「**編輯貼圖 / 馬賽克**」或直接原圖上傳至 `Drive/DayN` |
| **8. 晨間推播** | 每天早上自動看今日行程與累積花費 | GAS 定時觸發器每日 07:00–08:00 執行 `sendDailyMorningLineBriefing`（可先跑 `testLineBriefing` 測試） |
| **9. 匯出遊記** | 一鍵整理成 Markdown 旅遊日記 | PWA「**打包/相簿 → 每日相簿**」點「**複製 Markdown**」或「**下載 .md 檔案**」 |
