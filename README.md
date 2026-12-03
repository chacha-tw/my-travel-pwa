# My Travel PWA (`my-travel-pwa`)

零伺服器成本、離線優先（Offline-First）的個人自助旅行 PWA 應用程式。

完整系統規格請參閱 [SPEC.md](./SPEC.md)，帳號與環境變數說明請參閱 [ENV_GUIDE.md](./ENV_GUIDE.md)。

## 專案結構

```text
my-travel-pwa/
├── .github/workflows/deploy.yml   # GitHub Actions 自動部署至 GitHub Pages
├── frontend/                      # Vite + React (TypeScript) + Tailwind CSS + vite-plugin-pwa
├── scraper/                       # Firecrawl + Gemini + Nominatim 景點萃取管線
├── gas/Code.gs                    # Google Apps Script 後端 (Sheets CRUD + Drive 相簿 + LINE 推播)
├── SPEC.md                        # 技術規格書
└── ENV_GUIDE.md                   # 環境與帳號設定指引
```

## 快速啟動前端開發伺服器

```bash
cd frontend
cp .env.example .env.local
# 填入 VITE_GAS_API_URL 與 VITE_GOOGLE_MAPS_API_KEY（不填也可直接以示範資料啟動）
npm install
npm run dev
```

## 本機執行爬蟲管線

```bash
cd scraper
cp .env.example .env
# 填入 GEMINI_API_KEY 與本機 Firecrawl 設定，並在 urls.txt 加入文章網址
pip install -r requirements.txt
python scraper_pipeline.py
```

## 建置與部署

推送至 `main` 分支時，GitHub Actions 會自動執行 `frontend` 建置並部署至 GitHub Pages。請在 Repository **Settings → Secrets and variables → Actions** 中設定：
- `VITE_GAS_API_URL`
- `VITE_GOOGLE_MAPS_API_KEY`

### 私人資料保護（Passcode 驗證）
為避免公開的 GitHub Pages 暴露個人 Google Sheets 與 Drive 照片：
1. 請將最新版 [gas/Code.gs](./gas/Code.gs) 貼入 Apps Script 並更新部署。
2. 於 GAS **專案設定 → 指令碼屬性** 新增 `APP_PASSCODE`（自訂專屬通行碼）。
3. 打開 PWA 時會顯示解鎖畫面：輸入正確通行碼後可同步個人資料（並快取於本機供離線使用）；未輸入通行碼的訪客僅能點擊「訪客示範模式」檢視假資料。

