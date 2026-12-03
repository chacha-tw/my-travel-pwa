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

function normalizeItinerary(raw: Record<string, unknown>[]): ItineraryItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `it-${idx}`),
    day_num: Number(item.day_num) || 1,
    date: String(item.date || ''),
    time_slot: String(item.time_slot || '09:00'),
    duration_min: Number(item.duration_min) || 60,
    title: String(item.title || '未命名行程'),
    category: String(item.category || '景點'),
    transit_note: String(item.transit_note || ''),
    note: String(item.note || ''),
    lat: toNumberOrNull(item.lat),
    lng: toNumberOrNull(item.lng),
    maps_url: String(item.maps_url || ''),
    status:
      item.status === 'done' || item.status === 'skipped' ? item.status : 'planned',
  }));
}

function normalizeAccommodations(raw: Record<string, unknown>[]): AccommodationItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `acc-${idx}`),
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

function normalizeExpenses(raw: Record<string, unknown>[]): ExpenseItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `exp-${idx}`),
    date: String(item.date || ''),
    day_num: Number(item.day_num) || 1,
    item_name: String(item.item_name || ''),
    category: (item.category as ExpenseItem['category']) || '其他',
    amount_local: Number(item.amount_local) || 0,
    currency: String(item.currency || 'JPY'),
    exchange_rate: Number(item.exchange_rate) || 1,
    payment_method: (item.payment_method as ExpenseItem['payment_method']) || '現金',
  }));
}

function normalizeChecklist(raw: Record<string, unknown>[]): ChecklistItem[] {
  return raw.map((item, idx) => ({
    id: String(item.id || `chk-${idx}`),
    category: (item.category as ChecklistItem['category']) || '其他',
    item_name: String(item.item_name || ''),
    is_packed: toBoolean(item.is_packed),
    note: String(item.note || ''),
  }));
}

async function postToGas<TResponse extends { status: string; code?: string; message?: string }>(
  payload: Record<string, unknown>
): Promise<TResponse> {
  if (!isGasConfigured()) {
    throw new Error('GAS_NOT_CONFIGURED');
  }

  // 統一以 POST + text/plain;charset=utf-8 傳送，避開 CORS OPTIONS 且避免 token 曝光於 URL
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
    itinerary?: Record<string, unknown>[];
    accommodations?: Record<string, unknown>[];
    expenses?: Record<string, unknown>[];
    checklist?: Record<string, unknown>[];
  }>({
    action: 'getBootstrap',
    token,
  });

  return {
    itinerary: normalizeItinerary(json.itinerary ?? []),
    accommodations: normalizeAccommodations(json.accommodations ?? []),
    expenses: normalizeExpenses(json.expenses ?? []),
    checklist: normalizeChecklist(json.checklist ?? []),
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
    dayFolder,
    token,
  });

  return json.photos ?? [];
}

export interface UploadPhotoPayload {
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

export async function fetchLocalPois(): Promise<PoiItem[]> {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const response = await fetch(`${baseUrl}data/pois.json`);
  if (!response.ok) {
    return [];
  }
  const data = (await response.json()) as PoiItem[];
  return Array.isArray(data) ? data : [];
}
