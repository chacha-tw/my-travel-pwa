import type { TravelBootstrapData } from '../types/travel';

const CACHE_KEY = 'my_travel_pwa_bootstrap_v1';
const PHOTOS_CACHE_PREFIX = 'my_travel_pwa_photos_v1_';

export function loadCachedBootstrap(): TravelBootstrapData | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TravelBootstrapData;
    if (
      !Array.isArray(parsed.itinerary) ||
      !Array.isArray(parsed.accommodations) ||
      !Array.isArray(parsed.expenses) ||
      !Array.isArray(parsed.checklist)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedBootstrap(data: TravelBootstrapData): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn('無法寫入 localStorage 快取:', err);
  }
}

export function loadCachedPhotos<T>(dayFolder: string): T[] | null {
  try {
    const raw = localStorage.getItem(`${PHOTOS_CACHE_PREFIX}${dayFolder}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

export function saveCachedPhotos<T>(dayFolder: string, photos: T[]): void {
  try {
    localStorage.setItem(`${PHOTOS_CACHE_PREFIX}${dayFolder}`, JSON.stringify(photos));
  } catch (err) {
    console.warn('無法寫入相簿快取:', err);
  }
}
