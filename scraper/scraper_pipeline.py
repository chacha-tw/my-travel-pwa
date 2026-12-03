"""
自助旅行景點萃取管線 (Firecrawl Local v2 + Gemini Structured Outputs + Nominatim Geocoding)

執行方式（推薦搭配 Firecrawl Local Rust 版與 uv）：
1. 複製 .env.example 為 .env 並填入 GEMINI_API_KEY（FIRECRAWL_API_KEY=fc-local-dev 免申請）
2. 終端機 1 啟動本機抓取服務：firecrawl-local serve
3. 終端機 2 執行爬蟲管線：uv run --with-requirements requirements.txt scraper_pipeline.py
4. 完成後自動去重、查詢座標並輸出至 ../frontend/public/data/pois.json
"""

import os
import time
import json
import urllib.parse
import urllib.request
from typing import Any, List, Literal, Optional, Tuple
from dotenv import load_dotenv
from pydantic import BaseModel, Field
from google import genai
from google.genai import types

try:
    from firecrawl import Firecrawl as FirecrawlClient
    FIRECRAWL_IS_V2 = True
except ImportError:
    from firecrawl import FirecrawlApp as FirecrawlClient  # type: ignore[no-redef]
    FIRECRAWL_IS_V2 = False

# 載入環境變數 (.env)
load_dotenv()


# ==========================================
# 1. 定義結構化輸出格式 (Pydantic Schema)
# ==========================================
class TravelSpot(BaseModel):
    name: str = Field(description="景點、餐廳、飲料店或飯店的完整正確名稱")
    category: Literal["景點", "餐廳", "飲料/甜點", "飯店", "交通/其他"] = Field(
        description="地點分類"
    )
    city_or_area: str = Field(
        description="所在的城市或區域，例如：東京新宿、京都祇園、台南中西區"
    )
    summary: str = Field(description="一句話特色亮點或推薦原因（限 30 字以內）")
    recommended_items: List[str] = Field(
        default_factory=list,
        description="文章中提到的必點菜色、必拍角度或必體驗項目，若無則留空陣列",
    )
    estimated_stay_minutes: int = Field(
        default=60,
        description="根據文章內容推估的建議停留時間（分鐘），餐廳預設 60，景點預設 90",
    )


class ArticleExtractionResult(BaseModel):
    spots: List[TravelSpot] = Field(description="從文章中萃取出的所有旅遊地點清單")


# ==========================================
# 2. 初始化客戶端 (Firecrawl & Gemini)
# ==========================================
def init_clients() -> Tuple[Any, genai.Client]:
    firecrawl_url = os.getenv("FIRECRAWL_API_URL", "http://localhost:3002")
    firecrawl_key = os.getenv("FIRECRAWL_API_KEY", "fc-local-dev")
    fc_app = FirecrawlClient(api_key=firecrawl_key, api_url=firecrawl_url)

    gemini_api_key = os.getenv("GEMINI_API_KEY")
    if not gemini_api_key:
        raise ValueError("請在 .env 檔案中設定 GEMINI_API_KEY")
    gemini_client = genai.Client(api_key=gemini_api_key)

    return fc_app, gemini_client


# ==========================================
# 3. 爬取單一網頁並轉為 Markdown (相容 Firecrawl Local v2 與舊版 v1)
# ==========================================
def scrape_blog_to_markdown(fc_app: Any, url: str) -> Optional[str]:
    print(f"🕷️ 正在爬取: {url}")
    try:
        if FIRECRAWL_IS_V2 and hasattr(fc_app, "scrape"):
            scrape_result = fc_app.scrape(
                url,
                formats=["markdown"],
                only_main_content=True,
            )
        else:
            scrape_result = fc_app.scrape_url(
                url,
                params={
                    "formats": ["markdown"],
                    "onlyMainContent": True,
                },
            )

        if isinstance(scrape_result, dict):
            markdown_text = scrape_result.get("markdown", "")
        else:
            markdown_text = getattr(scrape_result, "markdown", "") or ""

        if not markdown_text:
            print(f"⚠️ 警告: {url} 抓不到有效內容")
            return None
        return markdown_text
    except Exception as e:
        print(f"❌ 爬取失敗 ({url}): {e}")
        return None


# ==========================================
# 4. 免費 Geocoding 取得經緯度 (供前端 Google Maps 標記)
# ==========================================
def fetch_coordinates(query: str) -> Tuple[Optional[float], Optional[float]]:
    """
    使用 OpenStreetMap Nominatim 免費 API 查詢經緯度。
    遵守官方規範：帶入自訂 User-Agent 並每次請求間隔 1.1 秒。
    """
    try:
        encoded_q = urllib.parse.quote(query)
        url = f"https://nominatim.openstreetmap.org/search?q={encoded_q}&format=json&limit=1"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "MyTravelPWAScraper/1.0 (personal-study-project)"},
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data and len(data) > 0:
                return float(data[0]["lat"]), float(data[0]["lon"])
    except Exception as e:
        print(f"   ⚠️ 座標查詢略過 ({query}): {e}")
    return None, None


# ==========================================
# 5. 透過 LLM 萃取結構化地點資訊
# ==========================================
def extract_spots_with_llm(
    client: genai.Client, markdown_text: str, source_url: str
) -> List[dict]:
    print("🧠 正在透過 Gemini 分析並萃取地點...")
    prompt = f"""
    你是一個專業的自助旅行資料整理員。請閱讀以下旅遊部落格文章（Markdown 格式），
    將文章中明確推薦或介紹的「景點、餐廳、咖啡廳/飲料店、飯店」全部萃取出來。

    規則：
    1. 忽略只是一筆帶過、沒有實際介紹的地名（例如單純提到「從台北出發」的台北）。
    2. 名稱請盡量保留當地原文或完整招牌名稱，方便後續在 Google Maps 搜尋。
    3. 嚴格依照指定的 JSON Schema 格式輸出。

    文章內容：
    {markdown_text[:25000]}
    """

    gemini_model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

    try:
        response = client.models.generate_content(
            model=gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=ArticleExtractionResult,
                temperature=0.1,
            ),
        )

        parsed_data = json.loads(response.text)
        spots = parsed_data.get("spots", [])

        for spot in spots:
            spot["source_url"] = source_url
            search_query = f"{spot['city_or_area']} {spot['name']}"
            encoded_query = urllib.parse.quote(search_query)
            spot["google_maps_url"] = (
                f"https://www.google.com/maps/search/?api=1&query={encoded_query}"
            )

        print(f"✅ 成功萃取出 {len(spots)} 個地點")
        return spots

    except Exception as e:
        print(f"❌ LLM 萃取失敗: {e}")
        return []


# ==========================================
# 6. 資料去重、補齊座標並儲存為 JSON
# ==========================================
def deduplicate_and_save(
    all_spots: List[dict], output_path: str = "../frontend/public/data/pois.json"
):
    unique_spots = {}

    for spot in all_spots:
        key = spot["name"].strip().lower()
        if key not in unique_spots:
            spot["id"] = f"poi-{abs(hash(key)) % 1000000}"
            spot["mention_count"] = 1
            spot["sources"] = [spot.pop("source_url")]
            unique_spots[key] = spot
        else:
            unique_spots[key]["mention_count"] += 1
            if spot["source_url"] not in unique_spots[key]["sources"]:
                unique_spots[key]["sources"].append(spot["source_url"])

    # 依照被部落客提及的次數由高到低排序
    sorted_spots = sorted(
        unique_spots.values(),
        key=lambda x: x["mention_count"],
        reverse=True,
    )

    print(f"\n📍 正在為 {len(sorted_spots)} 個不重複地點查詢經緯度座標 (供 Google Maps 使用)...")
    for spot in sorted_spots:
        query = f"{spot['city_or_area']} {spot['name']}"
        lat, lng = fetch_coordinates(query)
        # 若帶區域查不到，改用純店名再試一次
        if lat is None:
            time.sleep(1.1)
            lat, lng = fetch_coordinates(spot["name"])
        spot["lat"] = lat
        spot["lng"] = lng
        print(f"   - {spot['name']}: ({lat}, {lng})")
        time.sleep(1.1)  # 遵守 Nominatim API 速率限制

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(sorted_spots, f, ensure_ascii=False, indent=2)

    print(
        f"\n🎉 處理完成！共整理出 {len(sorted_spots)} 個不重複地點，已儲存至 {output_path}"
    )


# ==========================================
# 主程式執行進入點
# ==========================================
def load_urls(file_path: str = "urls.txt") -> List[str]:
    if os.path.exists(file_path):
        with open(file_path, "r", encoding="utf-8") as f:
            return [
                line.strip()
                for line in f
                if line.strip() and not line.strip().startswith("#")
            ]
    return [
        "https://example-travel-blog.com/kyoto-food-guide",
        "https://example-travel-blog.com/kyoto-5-days-itinerary",
    ]


if __name__ == "__main__":
    target_urls = load_urls("urls.txt")
    fc_app, gemini_client = init_clients()
    collected_spots = []

    for url in target_urls:
        md = scrape_blog_to_markdown(fc_app, url)
        if md:
            spots = extract_spots_with_llm(gemini_client, md, url)
            collected_spots.extend(spots)

    if collected_spots:
        deduplicate_and_save(collected_spots)