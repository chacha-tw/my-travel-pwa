const EARTH_RADIUS_KM = 6371;

const COORD_ONLY_MAPS_URL_REGEX =
  /^https?:\/\/(?:www\.)?google\.com\/maps\/search\/\?api=1&query=-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/i;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Haversine formula: calculate great-circle distance in kilometers between two coordinates.
 */
export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function formatDistance(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(1)} km`;
}

/**
 * Estimate walking time (at ~4.5 km/h) or transit hint based on straight-line distance.
 */
export function formatTravelEstimate(km: number): string {
  if (km < 0.15) return '步行約 2 分';
  if (km < 1.5) {
    const walkMin = Math.max(2, Math.round(((km * 1.25) / 4.5) * 60));
    return `步行約 ${walkMin} 分`;
  }
  const transitMin = Math.max(8, Math.round(((km * 1.3) / 22) * 60));
  return `車程約 ${transitMin} 分`;
}

/**
 * Clean up human-friendly itinerary title for Google Maps search
 * (e.g. "返回西面取行李 → 金海國際機場辦理退稅搭機" -> "金海國際機場",
 *  "海雲台海水浴場＆BUSAN X the SKY 觀景台" -> "海雲台海水浴場 BUSAN X the SKY 觀景台").
 */
export function normalizePlaceQuery(rawName: string, regionHint?: string): string {
  let cleaned = rawName.trim();
  if (!cleaned) return '';

  // 若包含「→」，取箭頭後面的主要目的地（例如「返回西面取行李 → 金海國際機場」）
  if (cleaned.includes('→')) {
    const parts = cleaned.split('→').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) {
      cleaned = parts[parts.length - 1];
    }
  }

  // 若包含「＆ / & / ＋」，取第一個主要地標作為導航定位目標，避免 Google Maps 無法辨識複合標題
  if (/[＆&＋]/.test(cleaned)) {
    const firstPart = cleaned.split(/[＆&＋]/)[0]?.trim();
    if (firstPart && firstPart.length >= 2) {
      cleaned = firstPart;
    }
  }

  // 移除括號與斜線等裝飾符號，保留乾淨搜尋關鍵字
  cleaned = cleaned
    .replace(/[＋+／/]/g, ' ')
    .replace(/[（）()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (regionHint && !cleaned.includes(regionHint)) {
    return `${regionHint} ${cleaned}`;
  }
  return cleaned;
}

/**
 * Check if a stored maps_url only contains raw lat,lng coordinates (which turns into Plus Codes).
 */
export function isRawCoordinateMapsUrl(url: string): boolean {
  return COORD_ONLY_MAPS_URL_REGEX.test(url.trim());
}

/**
 * Extract a clean place query from an existing non-coordinate Google Maps search URL.
 */
export function extractPlaceQueryFromMapsUrl(url: string | undefined): string | null {
  if (!url || !url.trim() || isRawCoordinateMapsUrl(url)) return null;
  try {
    const parsed = new URL(url.trim());
    const q = parsed.searchParams.get('query') || parsed.searchParams.get('q');
    if (q && q.trim() && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(q.trim())) {
      return q.trim();
    }
  } catch {
    // ignore malformed URLs
  }
  return null;
}

/**
 * Resolve the cleanest human-readable place name for Google Maps Directions / Search.
 */
export function resolveReadablePlaceName(
  title: string,
  mapsUrl?: string,
  regionHint?: string
): string {
  return extractPlaceQueryFromMapsUrl(mapsUrl) ?? normalizePlaceQuery(title, regionHint);
}

/**
 * Build Google Maps Search URL using human-readable place name first
 * so Google Maps opens the full Place Card (name, photos, hours, reviews) instead of Plus Codes.
 */
export function buildGoogleMapsSearchUrl(
  placeName: string,
  lat?: number | null,
  lng?: number | null,
  regionHint?: string
): string {
  const readable = normalizePlaceQuery(placeName, regionHint);
  if (readable) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(readable)}`;
  }
  if (lat !== null && lat !== undefined && lng !== null && lng !== undefined) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  return 'https://www.google.com/maps';
}

/**
 * Resolve friendly Place Info link: keeps custom Google Maps links,
 * but automatically upgrades raw-coordinate links to human-readable place search.
 */
export function resolveFriendlyPlaceUrl(
  existingUrl: string | undefined,
  placeName: string,
  lat?: number | null,
  lng?: number | null,
  regionHint?: string
): string {
  if (existingUrl && existingUrl.trim() && !isRawCoordinateMapsUrl(existingUrl)) {
    return existingUrl.trim();
  }
  return buildGoogleMapsSearchUrl(placeName, lat, lng, regionHint);
}

interface DirectionsOptions {
  destinationName: string;
  destinationLat?: number | null;
  destinationLng?: number | null;
  originName?: string;
  regionHint?: string;
  travelMode?: 'transit' | 'walking' | 'driving';
  launchNavigation?: boolean;
}

/**
 * Build Google Maps Directions URL using readable place names (avoiding Plus Codes like 8Q7F556R+GJH).
 * - When `originName` is provided, Google Maps immediately draws the full route without asking for a start point.
 * - When `originName` is omitted and `launchNavigation` is true, mobile Google Maps starts GPS navigation directly.
 */
export function buildGoogleMapsDirectionsUrl({
  destinationName,
  destinationLat,
  destinationLng,
  originName,
  regionHint,
  travelMode = 'transit',
  launchNavigation = false,
}: DirectionsOptions): string {
  const readableDest = normalizePlaceQuery(destinationName, regionHint);
  const destination =
    readableDest ||
    (destinationLat !== null &&
    destinationLat !== undefined &&
    destinationLng !== null &&
    destinationLng !== undefined
      ? `${destinationLat},${destinationLng}`
      : '');

  const params = new URLSearchParams();
  params.set('api', '1');

  if (originName) {
    const readableOrigin = normalizePlaceQuery(originName, regionHint);
    if (readableOrigin) {
      params.set('origin', readableOrigin);
    }
  }

  if (destination) {
    params.set('destination', destination);
  }

  params.set('travelmode', travelMode);

  if (launchNavigation && !originName) {
    params.set('dir_action', 'navigate');
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
