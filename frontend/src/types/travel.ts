export type ItineraryStatus = 'planned' | 'done' | 'skipped';

export type ItineraryCategory =
  | '景點'
  | '餐廳'
  | '飲料/甜點'
  | '飯店'
  | '交通'
  | '其他';

export interface ItineraryItem {
  id: string;
  day_num: number;
  date: string; // YYYY-MM-DD
  time_slot: string; // HH:mm
  duration_min: number;
  title: string;
  category: string;
  transit_note: string;
  note: string;
  lat: number | null;
  lng: number | null;
  maps_url: string;
  status: ItineraryStatus;
}

export interface AccommodationItem {
  id: string;
  check_in_date: string;
  check_out_date: string;
  hotel_name: string;
  local_address: string;
  booking_ref: string;
  wifi_password: string;
  lat: number | null;
  lng: number | null;
  notes: string;
}

export type ExpenseCategory = '食' | '宿' | '行' | '門票' | '購物' | '其他';
export type PaymentMethod = '現金' | '信用卡' | 'IC卡' | '行動支付';

export interface ExpenseItem {
  id: string;
  date: string;
  day_num: number;
  item_name: string;
  category: ExpenseCategory;
  amount_local: number;
  currency: string;
  exchange_rate: number;
  payment_method: PaymentMethod;
}

export type ChecklistCategory = '證件金錢' | '電子3C' | '衣物日用' | '常備藥品' | '其他';

export interface ChecklistItem {
  id: string;
  category: ChecklistCategory;
  item_name: string;
  is_packed: boolean;
  note: string;
}

export interface PoiItem {
  id: string;
  name: string;
  category: string;
  city_or_area: string;
  summary: string;
  recommended_items: string[];
  estimated_stay_minutes: number;
  lat: number | null;
  lng: number | null;
  mention_count: number;
  google_maps_url: string;
  sources?: string[];
}

export interface DrivePhoto {
  id: string;
  name: string;
  thumbnailUrl: string;
  fullUrl: string;
  createdAt: string;
  itineraryId?: string;
  caption?: string;
}

export interface TravelBootstrapData {
  itinerary: ItineraryItem[];
  accommodations: AccommodationItem[];
  expenses: ExpenseItem[];
  checklist: ChecklistItem[];
  lastSyncedAt?: string;
}

export type SheetName = 'Itinerary' | 'Accommodations' | 'Expenses' | 'Checklist';
export type CrudAction = 'create' | 'update' | 'delete';
export type TabKey = 'itinerary' | 'map' | 'stays' | 'budget' | 'packing';
