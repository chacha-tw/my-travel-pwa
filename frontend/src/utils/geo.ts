const EARTH_RADIUS_KM = 6371;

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
    const walkMin = Math.max(2, Math.round((km * 1.25 / 4.5) * 60));
    return `步行約 ${walkMin} 分`;
  }
  const transitMin = Math.max(8, Math.round((km * 1.3 / 22) * 60));
  return `車程約 ${transitMin} 分`;
}

/**
 * Build Google Maps URL Scheme to launch native maps app on mobile devices.
 */
export function buildGoogleMapsSearchUrl(
  query: string,
  lat?: number | null,
  lng?: number | null
): string {
  if (lat !== null && lat !== undefined && lng !== null && lng !== undefined) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildGoogleMapsDirectionsUrl(
  destinationQuery: string,
  lat?: number | null,
  lng?: number | null,
  travelMode: 'transit' | 'walking' | 'driving' = 'transit'
): string {
  const destination =
    lat !== null && lat !== undefined && lng !== null && lng !== undefined
      ? `${lat},${lng}`
      : encodeURIComponent(destinationQuery);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=${travelMode}`;
}
