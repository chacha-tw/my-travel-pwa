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

export async function fetchBootstrapFromGas(): Promise<TravelBootstrapData> {
  if (!isGasConfigured()) {
    throw new Error('GAS_NOT_CONFIGURED');
  }

  const separator = GAS_API_URL.includes('?') ? '&' : '?';
  const response = await fetch(`${GAS_API_URL}${separator}action=getBootstrap`, {
    method: 'GET',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`GAS API 請求失敗 (HTTP ${response.status})`);
  }

  const json = (await response.json()) as {
    status: string;
    message?: string;
    timestamp?: string;
    itinerary?: Record<string, unknown>[];
    accommodations?: Record<string, unknown>[];
    expenses?: Record<string, unknown>[];
    checklist?: Record<string, unknown>[];
  };

  if (json.status !== 'success') {
    throw new Error(json.message || 'GAS 回傳錯誤狀態');
  }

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
  data: T
): Promise<{ status: string; result?: unknown; message?: string }> {
  if (!isGasConfigured()) {
    return { status: 'local_only', result: data };
  }

  // 使用 text/plain;charset=utf-8 以避開 CORS OPTIONS Preflight
  const response = await fetch(GAS_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({ action, sheet, data }),
  });

  if (!response.ok) {
    throw new Error(`GAS 寫入失敗 (HTTP ${response.status})`);
  }

  const json = (await response.json()) as {
    status: string;
    result?: unknown;
    message?: string;
  };
  if (json.status !== 'success') {
    throw new Error(json.message || 'GAS 寫入回應錯誤');
  }
  return json;
}

export async function fetchDrivePhotosFromGas(dayFolder: string): Promise<DrivePhoto[]> {
  if (!isGasConfigured()) {
    throw new Error('GAS_NOT_CONFIGURED');
  }

  const separator = GAS_API_URL.includes('?') ? '&' : '?';
  const url = `${GAS_API_URL}${separator}action=getPhotos&dayFolder=${encodeURIComponent(dayFolder)}`;
  const response = await fetch(url, { method: 'GET', cache: 'no-store' });

  if (!response.ok) {
    throw new Error(`無法載入相簿 (HTTP ${response.status})`);
  }

  const json = (await response.json()) as {
    status: string;
    message?: string;
    photos?: DrivePhoto[];
  };

  if (json.status !== 'success') {
    throw new Error(json.message || 'GAS getPhotos 錯誤');
  }

  return json.photos ?? [];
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
