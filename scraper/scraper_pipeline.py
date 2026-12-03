"""
自助旅行景點萃取管線 (Firecrawl Local v2 + Gemini Structured Outputs + Nominatim Geocoding)

執行方式（推薦搭配 Firecrawl Local Rust 版與 uv）：
1. 複製 .env.example 為 .env 並填入 GEMINI_API_KEY（FIRECRAWL_API_KEY=fc-local-dev 免申請）
2. 終端機 1 啟動本機抓取服務：firecrawl-local serve
3. 終端機 2 執行爬蟲管線：uv run --with-requirements requirements.txt scraper_pipeline.py
4. 完成後自動去重、依國別鎖定查詢精準座標並輸出至 ../frontend/public/data/pois.json
"""

import os
import re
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
    name: str = Field(description="景點、餐廳、飲料店或飯店的繁體中文或常用顯示名稱")
    local_name: str = Field(
        default="",
        description="該地點的當地原文官方名稱（例如韓國填韓文 '부평깡통시장'、日本填日文 '清水寺'），用於地圖精準定位",
    )
    english_name: str = Field(
        default="",
        description="該地點的英文名稱（例如 'Bupyeong Kkangtong Market'、'Huinnyeoul Culture Village'）",
    )
    city_or_area: str = Field(
        description="所在的城市或區域（繁體中文），例如：釜山海雲台、釜山南浦洞、京都祇園"
    )
    city_english: str = Field(
        default="",
        description="所在城市的英文名稱（例如 'Busan'、'Kyoto'、'Seoul'），用於輔助座標搜尋",
    )
    country_code: str = Field(
        default="",
        description="ISO 3166-1 alpha-2 小寫兩碼國家代碼（例如韓國 'kr'、日本 'jp'、台灣 'tw'、泰國 'th'）",
    )
    category: Literal["景點", "餐廳", "飲料/甜點", "飯店", "交通/其他"] = Field(
        description="地點分類"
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
# 4. 免費 Geocoding 取得精準經緯度（鎖定國家代碼＋原文/英文名優先）
# ==========================================
def fetch_coordinates(
    query: str, country_code: Optional[str] = None
) -> Tuple[Optional[float], Optional[float]]:
    """
    使用 OpenStreetMap Nominatim 免費 API 查詢經緯度。
    強制帶入 countrycodes 鎖定目標國家，避免中文同名地標飛到其他國家。
    """
    clean_q = query.strip()
    if not clean_q:
        return None, None

    try:
        params = {
            "q": clean_q,
            "format": "json",
            "limit": "1",
        }
        if country_code and re.fullmatch(r"[a-z]{2}", country_code.strip().lower()):
            params["countrycodes"] = country_code.strip().lower()

        url = f"https://nominatim.openstreetmap.org/search?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "MyTravelPWAScraper/1.1 (personal-study-project)"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data and len(data) > 0:
                return float(data[0]["lat"]), float(data[0]["lon"])
    except Exception as e:
        print(f"   ⚠️ 座標查詢略過 ({clean_q}): {e}")
    return None, None


def geocode_spot(spot: dict) -> Tuple[Optional[float], Optional[float], str]:
    """
    依優先順序嘗試多組查詢字詞（全程鎖定 country_code），
    命中率遠高於純中文搜尋且不會誤標到其他國家。
    """
    cc = (spot.get("country_code") or "").strip().lower() or None
    local_name = (spot.get("local_name") or "").strip()
    english_name = (spot.get("english_name") or "").strip()
    city_en = (spot.get("city_english") or "").strip()
    city_zh = (spot.get("city_or_area") or "").strip()
    name_zh = (spot.get("name") or "").strip()

    candidates: List[str] = []
    if local_name and city_en:
        candidates.append(f"{local_name} {city_en}")
    if local_name:
        candidates.append(local_name)
    if english_name and city_en and city_en.lower() not in english_name.lower():
        candidates.append(f"{english_name} {city_en}")
    if english_name:
        candidates.append(english_name)
    if city_zh and name_zh:
        candidates.append(f"{city_zh} {name_zh}")
    if name_zh and cc:
        # 僅在有鎖定國家代碼時才嘗試純中文名，避免飛到其他國家
        candidates.append(name_zh)

    # 去除重複查詢字詞並保留順序
    seen = set()
    unique_candidates = []
    for q in candidates:
        key = q.lower()
        if key not in seen:
            seen.add(key)
            unique_candidates.append(q)

    for idx, q in enumerate(unique_candidates):
        if idx > 0:
            time.sleep(1.1)  # 遵守 Nominatim API 每秒 1 次速率限制
        lat, lng = fetch_coordinates(q, country_code=cc)
        if lat is not None and lng is not None:
            return lat, lng, q

    return None, None, ""


# ==========================================
# 5. 透過 LLM 萃取結構化地點資訊（含 503/429 指數退避自動重試）
# ==========================================
def extract_spots_with_llm(
    client: genai.Client, markdown_text: str, source_url: str, max_retries: int = 4
) -> List[dict]:
    print("🧠 正在透過 Gemini 分析並萃取地點...")
    prompt = f"""
    你是一個專業的自助旅行資料整理員。請閱讀以下旅遊部落格文章（Markdown 格式），
    將文章中明確推薦或介紹的「景點、餐廳、咖啡廳/飲料店、飯店」全部萃取出來。

    規則：
    1. 忽略只是一筆帶過、沒有實際介紹的地名（例如單純提到「從台北出發」的台北）。
    2. 務必盡可能補齊每個地點的當地原文名稱 `local_name`（如韓文/日文官方名稱）、英文名稱 `english_name`、英文城市名 `city_english` 與兩碼小寫國家代碼 `country_code`（例如韓國填 `kr`、日本填 `jp`），這對後續地圖精準定位非常重要。
    3. 嚴格依照指定的 JSON Schema 格式輸出。

    文章內容：
    {markdown_text[:25000]}
    """

    gemini_model = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

    for attempt in range(1, max_retries + 1):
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
                # Google Maps 連結優先使用乾淨可讀地名，避免純座標變成 Plus Code
                search_query = f"{spot['city_or_area']} {spot['name']}"
                encoded_query = urllib.parse.quote(search_query)
                spot["google_maps_url"] = (
                    f"https://www.google.com/maps/search/?api=1&query={encoded_query}"
                )

            print(f"✅ 成功萃取出 {len(spots)} 個地點")
            return spots

        except Exception as e:
            err_text = str(e)
            is_retryable = any(
                code in err_text.upper()
                for code in ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "OVERLOADED", "TIMEOUT")
            )
            if is_retryable and attempt < max_retries:
                wait_sec = 4 * (2 ** (attempt - 1))  # 4s -> 8s -> 16s
                print(
                    f"⏳ Gemini 暫時忙碌（第 {attempt}/{max_retries} 次失敗），"
                    f"等待 {wait_sec} 秒後自動重試..."
                )
                time.sleep(wait_sec)
                continue

            print(f"❌ LLM 萃取失敗: {e}")
            return []

    return []


# ==========================================
# 6. 資料去重、補齊精準座標並儲存為 JSON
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
            # 若原先缺少原文或英文名稱，趁合併時補齊
            for field in ("local_name", "english_name", "city_english", "country_code"):
                if not unique_spots[key].get(field) and spot.get(field):
                    unique_spots[key][field] = spot[field]

    # 依照被部落客提及的次數由高到低排序
    sorted_spots = sorted(
        unique_spots.values(),
        key=lambda x: x["mention_count"],
        reverse=True,
    )

    print(
        f"\n📍 正在為 {len(sorted_spots)} 個不重複地點查詢精準經緯度座標（已啟用國別鎖定＋原文優先）..."
    )
    hit_count = 0
    for idx, spot in enumerate(sorted_spots):
        if idx > 0:
            time.sleep(1.1)  # 遵守 Nominatim API 速率限制
        lat, lng, matched_q = geocode_spot(spot)
        spot["lat"] = lat
        spot["lng"] = lng
        if lat is not None:
            hit_count += 1
            print(f"   ✅ {spot['name']} -> ({lat:.5f}, {lng:.5f}) [關鍵字: {matched_q}]")
        else:
            print(
                f"   ⚠️ {spot['name']} -> 查無座標"
                f" (原文: {spot.get('local_name') or '-'}, 英文: {spot.get('english_name') or '-'})"
            )

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(sorted_spots, f, ensure_ascii=False, indent=2)

    hit_rate = round((hit_count / len(sorted_spots)) * 100) if sorted_spots else 0
    print(
        f"\n🎉 處理完成！共整理出 {len(sorted_spots)} 個不重複地點，"
        f"座標命中 {hit_count}/{len(sorted_spots)} ({hit_rate}%)，已儲存至 {output_path}"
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
