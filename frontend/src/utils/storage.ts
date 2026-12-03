import type { CrudAction, SheetName, TravelBootstrapData } from '../types/travel';

const CACHE_KEY = 'my_travel_pwa_bootstrap_v2';
const PHOTOS_CACHE_PREFIX = 'my_travel_pwa_photos_v2_';
const PASSCODE_KEY = 'my_travel_pwa_passcode_v1';
const PENDING_QUEUE_KEY = 'my_travel_pwa_pending_queue_v2';
const ACTIVE_TRIP_KEY = 'my_travel_pwa_active_trip_v2';

export interface PendingMutation {
  id: string;
  sheet: SheetName;
  action: CrudAction;
  payload: Record<string, unknown>;
  queuedAt: string;
}

export function loadActiveTripId(): string | null {
  try {
    const val = localStorage.getItem(ACTIVE_TRIP_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveActiveTripId(tripId: string): void {
  try {
    localStorage.setItem(ACTIVE_TRIP_KEY, tripId);
  } catch {
    // ignore
  }
}

export function loadPasscode(): string | null {
  try {
    const val = localStorage.getItem(PASSCODE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function savePasscode(passcode: string): void {
  try {
    localStorage.setItem(PASSCODE_KEY, passcode.trim());
  } catch (err) {
    console.warn('無法儲存通行碼:', err);
  }
}

export function clearPasscode(): void {
  try {
    localStorage.removeItem(PASSCODE_KEY);
  } catch {
    // ignore
  }
}

export function loadPendingMutations(): PendingMutation[] {
  try {
    const raw = localStorage.getItem(PENDING_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingMutation[]) : [];
  } catch {
    return [];
  }
}

export function savePendingMutations(queue: PendingMutation[]): void {
  try {
    localStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(queue));
  } catch (err) {
    console.warn('無法儲存離線同步佇列:', err);
  }
}

export function clearPendingMutations(): void {
  try {
    localStorage.removeItem(PENDING_QUEUE_KEY);
  } catch {
    // ignore
  }
}

export function loadCachedBootstrap(): TravelBootstrapData | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TravelBootstrapData;
    if (
      !Array.isArray(parsed.trips) ||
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

export function clearTravelCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(PENDING_QUEUE_KEY);
    localStorage.removeItem(ACTIVE_TRIP_KEY);
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PHOTOS_CACHE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
  } catch {
    // ignore
  }
}

export function loadCachedPhotos<T>(photoCacheKey: string): T[] | null {
  try {
    const raw = localStorage.getItem(`${PHOTOS_CACHE_PREFIX}${photoCacheKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

export function saveCachedPhotos<T>(photoCacheKey: string, photos: T[]): void {
  try {
    localStorage.setItem(
      `${PHOTOS_CACHE_PREFIX}${photoCacheKey}`,
      JSON.stringify(photos)
    );
  } catch (err) {
    console.warn('無法寫入相簿快取:', err);
  }
}
