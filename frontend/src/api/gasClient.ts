import type {
  AccommodationItem,
  ChecklistItem,
  CrudAction,
  DrivePhoto,
  ExpenseItem,
  ItineraryItem,
  PoiItem,
  SheetName,
  TravelBootstrapData,
  TripItem,
} from '../types/travel';

const GAS_API_URL = (import.meta.env.VITE_GAS_API_URL ?? '').trim();

export class GasAuthError extends Error {
  code: string;

  constructor(message: string, code = 'UNAUTHORIZED') {
    super(message);
    this.name = 'GasAuthError';
    this.code = code;
  }
}

export function isGasConfigured(): boolean {
  return Boolean(GAS_API_URL && !GAS_API_URL.includes('YOUR_GAS_DEPLOYMENT_ID'));
}

function toNumberOrNull(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.toLowerCase() === 'true';
  return Boolean(value);
}

function normalizeCategory(raw: unknown): string {
  const str = String(raw || '景點').trim();
  if (str === '飲料/甜點') return '飲料';
  return str;
}

const FALLBACK_TRIP_ID = 'trip-busan-2026';

function normalizeTrips(raw: Record<string, unknown>[]): TripItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `trip-${idx}`),
    name: String(item.name || '我的自助旅行'),
    destination: String(item.destination || ''),
    country_code: String(item.country_code || 'kr').toLowerCase(),
    timezone: String(item.timezone || 'Asia/Seoul'),
    default_currency: String(item.default_currency || 'KRW').toUpperCase(),
    default_exchange_rate: Number(item.default_exchange_rate) || 1,
    start_date: String(item.start_date || ''),
    end_date: String(item.end_date || ''),
    status: item.status === 'archived' ? 'archived' : 'active',
  }));
}

function normalizeItinerary(
  raw: Record<string, unknown>[],
  defaultTripId: string
): ItineraryItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `it-${idx}`),
    trip_id: String(item.trip_id || defaultTripId),
    day_num: Number(item.day_num) || 1,
    date: String(item.date || ''),
    time_slot: String(item.time_slot || '09:00'),
    duration_min: Number(item.duration_min) || 60,
    title: String(item.title || '未命名行程'),
    category: normalizeCategory(item.category),
    transit_note: String(item.transit_note || ''),
    note: String(item.note || ''),
    lat: toNumberOrNull(item.lat),
    lng: toNumberOrNull(item.lng),
    maps_url: String(item.maps_url || ''),
    status:
      item.status === 'done' || item.status === 'skipped' ? item.status : 'planned',
  }));
}

function normalizeAccommodations(
  raw: Record<string, unknown>[],
  defaultTripId: string
): AccommodationItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `acc-${idx}`),
    trip_id: String(item.trip_id || defaultTripId),
    check_in_date: String(item.check_in_date || ''),
    check_out_date: String(item.check_out_date || ''),
    hotel_name: String(item.hotel_name || ''),
    local_address: String(item.local_address || ''),
    booking_ref: String(item.booking_ref || ''),
    wifi_password: String(item.wifi_password || ''),
    lat: toNumberOrNull(item.lat),
    lng: toNumberOrNull(item.lng),
    notes: String(item.notes || ''),
  }));
}

function normalizeExpenses(
  raw: Record<string, unknown>[],
  defaultTripId: string
): ExpenseItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `exp-${idx}`),
    trip_id: String(item.trip_id || defaultTripId),
    date: String(item.date || ''),
    day_num: Number(item.day_num) || 1,
    item_name: String(item.item_name || ''),
    category: (item.category as ExpenseItem['category']) || '其他',
    amount_local: Number(item.amount_local) || 0,
    currency: String(item.currency || 'KRW'),
    exchange_rate: Number(item.exchange_rate) || 1,
    payment_method: (item.payment_method as ExpenseItem['payment_method']) || '現金',
  }));
}

function normalizeChecklist(
  raw: Record<string, unknown>[],
  defaultTripId: string
): ChecklistItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `chk-${idx}`),
    trip_id: String(item.trip_id || defaultTripId),
    category: (item.category as ChecklistItem['category']) || '其他',
    item_name: String(item.item_name || ''),
    is_packed: toBoolean(item.is_packed),
    note: String(item.note || ''),
  }));
}

async function postToGas<
  TResponse extends { status: string; code?: string; message?: string },
>(payload: Record<string, unknown>): Promise<TResponse> {
  if (!isGasConfigured()) {
    throw new Error('GAS_NOT_CONFIGURED');
  }

  const response = await fetch(GAS_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`GAS API 請求失敗 (HTTP ${response.status})`);
  }

  const json = (await response.json()) as TResponse;

  if (json.status === 'unauthorized') {
    throw new GasAuthError(json.message || '通行碼錯誤或未授權存取', json.code);
  }

  if (json.status !== 'success') {
    throw new Error(json.message || 'GAS 回傳錯誤狀態');
  }

  return json;
}

export async function fetchBootstrapFromGas(token: string): Promise<TravelBootstrapData> {
  const json = await postToGas<{
    status: string;
    code?: string;
    message?: string;
    timestamp?: string;
    trips?: Record<string, unknown>[];
    itinerary?: Record<string, unknown>[];
    accommodations?: Record<string, unknown>[];
    expenses?: Record<string, unknown>[];
    checklist?: Record<string, unknown>[];
  }>({
    action: 'getBootstrap',
    token,
  });

  let trips = normalizeTrips(json.trips ?? []);
  if (trips.length === 0) {
    // 向下相容尚未重建 Trips 表頭的舊版試算表
    trips = [
      {
        id: FALLBACK_TRIP_ID,
        name: '2026 韓國釜山 5 天自由行',
        destination: '釜山',
        country_code: 'kr',
        timezone: 'Asia/Seoul',
        default_currency: 'KRW',
        default_exchange_rate: 0.024,
        start_date: '2026-05-15',
        end_date: '2026-05-19',
        status: 'active',
      },
    ];
  }

  const defaultTripId = trips[0].id;

  return {
    trips,
    itinerary: normalizeItinerary(json.itinerary ?? [], defaultTripId),
    accommodations: normalizeAccommodations(json.accommodations ?? [], defaultTripId),
    expenses: normalizeExpenses(json.expenses ?? [], defaultTripId),
    checklist: normalizeChecklist(json.checklist ?? [], defaultTripId),
    lastSyncedAt: json.timestamp || new Date().toISOString(),
  };
}

export async function mutateGasSheet<T extends Record<string, unknown>>(
  sheet: SheetName,
  action: CrudAction,
  data: T,
  token: string
): Promise<{ status: string; result?: unknown; message?: string }> {
  if (!isGasConfigured() || !token) {
    return { status: 'local_only', result: data };
  }

  return postToGas<{
    status: string;
    code?: string;
    result?: unknown;
    message?: string;
  }>({
    action,
    sheet,
    data,
    token,
  });
}

export async function fetchDrivePhotosFromGas(
  tripId: string,
  dayFolder: string,
  token: string
): Promise<DrivePhoto[]> {
  const json = await postToGas<{
    status: string;
    code?: string;
    message?: string;
    photos?: DrivePhoto[];
  }>({
    action: 'getPhotos',
    tripId,
    dayFolder,
    token,
  });

  return json.photos ?? [];
}

export interface UploadPhotoPayload {
  tripId: string;
  dayFolder: string;
  fileName: string;
  mimeType: string;
  base64Data: string;
  itineraryId?: string;
  caption?: string;
}

export async function uploadDrivePhotoToGas(
  payload: UploadPhotoPayload,
  token: string
): Promise<DrivePhoto> {
  const json = await postToGas<{
    status: string;
    code?: string;
    message?: string;
    photo?: DrivePhoto;
  }>({
    action: 'uploadPhoto',
    ...payload,
    token,
  });

  if (!json.photo) {
    throw new Error('GAS 未回傳上傳後的照片資訊');
  }
  return json.photo;
}

export async function deleteDrivePhotoFromGas(
  fileId: string,
  token: string
): Promise<void> {
  await postToGas<{
    status: string;
    code?: string;
    message?: string;
  }>({
    action: 'deletePhoto',
    fileId,
    token,
  });
}

export async function fetchLocalPois(tripId: string): Promise<PoiItem[]> {
  if (!tripId) return [];
  const baseUrl = import.meta.env.BASE_URL || '/';
  const safeId = encodeURIComponent(tripId);
  const response = await fetch(`${baseUrl}data/pois/${safeId}.json`);
  if (!response.ok) {
    return [];
  }
  const data = (await response.json()) as PoiItem[];
  if (!Array.isArray(data)) return [];
  return data.map((p) => ({
    ...p,
    category: normalizeCategory(p.category),
  }));
}
