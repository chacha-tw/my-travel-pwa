import { useState } from 'react';
import {
  BedDouble,
  CalendarRange,
  Check,
  Copy,
  Edit3,
  KeyRound,
  Maximize2,
  Navigation,
  Plus,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { DriverCardModal } from '../components/DriverCardModal';
import type { AccommodationItem } from '../types/travel';
import { buildGoogleMapsDirectionsUrl } from '../utils/geo';

interface AccommodationsPageProps {
  accommodations: AccommodationItem[];
  onCreate: (item: Omit<AccommodationItem, 'id' | 'trip_id'>) => Promise<void>;
  onUpdate: (item: AccommodationItem) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function AccommodationsPage({
  accommodations,
  onCreate,
  onUpdate,
  onDelete,
}: AccommodationsPageProps) {
  const [driverCardItem, setDriverCardItem] = useState<AccommodationItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<AccommodationItem | null>(null);

  const [hotelName, setHotelName] = useState('');
  const [localAddress, setLocalAddress] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [notes, setNotes] = useState('');

  const resetForm = () => {
    setEditingItem(null);
    setHotelName('');
    setLocalAddress('');
    setCheckIn('');
    setCheckOut('');
    setBookingRef('');
    setWifiPassword('');
    setNotes('');
  };

  const openCreateForm = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (acc: AccommodationItem) => {
    setEditingItem(acc);
    setHotelName(acc.hotel_name);
    setLocalAddress(acc.local_address);
    setCheckIn(acc.check_in_date);
    setCheckOut(acc.check_out_date);
    setBookingRef(acc.booking_ref);
    setWifiPassword(acc.wifi_password);
    setNotes(acc.notes);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hotelName.trim() || !localAddress.trim()) return;
    const basePayload: Omit<AccommodationItem, 'id' | 'trip_id'> = {
      hotel_name: hotelName.trim(),
      local_address: localAddress.trim(),
      check_in_date: checkIn,
      check_out_date: checkOut,
      booking_ref: bookingRef.trim(),
      wifi_password: wifiPassword.trim(),
      lat: editingItem?.lat ?? null,
      lng: editingItem?.lng ?? null,
      notes: notes.trim(),
    };

    if (editingItem) {
      await onUpdate({
        ...basePayload,
        id: editingItem.id,
        trip_id: editingItem.trip_id,
      });
    } else {
      await onCreate(basePayload);
    }

    resetForm();
    setShowForm(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">住宿資訊與司機大字卡</h2>
          <p className="text-xs text-slate-500">
            搭計程車時點選「給司機看」即可全螢幕放大當地語言地址
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (showForm) {
              resetForm();
              setShowForm(false);
            } else {
              openCreateForm();
            }
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
        >
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showForm ? '收起' : '新增住宿'}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-2xl border border-teal-200 bg-white p-4 text-sm shadow-xs"
        >
          <h3 className="font-bold text-teal-900">
            {editingItem ? '編輯住宿紀錄' : '新增住宿紀錄'}
          </h3>
          <input
            type="text"
            required
            value={hotelName}
            onChange={(e) => setHotelName(e.target.value)}
            placeholder="飯店 / 青旅名稱 *"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-teal-600 focus:outline-none"
          />
          <input
            type="text"
            required
            value={localAddress}
            onChange={(e) => setLocalAddress(e.target.value)}
            placeholder="當地語言完整地址（給計程車司機看）*"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-teal-600 focus:outline-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs text-slate-500">入住日期</label>
              <input
                type="date"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-500">退房日期</label>
              <input
                type="date"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={bookingRef}
              onChange={(e) => setBookingRef(e.target.value)}
              placeholder="訂房代號（如 Agoda #123）"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={wifiPassword}
              onChange={(e) => setWifiPassword(e.target.value)}
              placeholder="Wi-Fi / 大門密碼"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="寄放行李規定 / 電話備註"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="w-full rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white hover:bg-teal-800"
          >
            {editingItem ? '更新住宿資訊' : '儲存住宿'}
          </button>
        </form>
      )}

      {accommodations.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
          尚未建立住宿資訊，點擊「新增住宿」加入第一間飯店。
        </div>
      ) : (
        <div className="space-y-3.5">
          {accommodations.map((acc) => {
            const navUrl = buildGoogleMapsDirectionsUrl({
              destinationName: acc.local_address || acc.hotel_name,
              destinationLat: acc.lat,
              destinationLng: acc.lng,
              travelMode: 'transit',
              launchNavigation: true,
            });
            return (
              <article
                key={acc.id}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
              >
                <div className="border-b border-slate-100 bg-slate-900 px-4 py-3 text-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BedDouble className="h-5 w-5 shrink-0 text-teal-400" />
                      <h3 className="text-base font-bold">{acc.hotel_name}</h3>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditForm(acc)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-teal-300"
                        aria-label="編輯住宿"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`確定刪除住宿「${acc.hotel_name}」？`)) {
                            void onDelete(acc.id);
                          }
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-rose-300"
                        aria-label="刪除住宿"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-300">
                    <CalendarRange className="h-3.5 w-3.5 text-teal-300" />
                    {acc.check_in_date || '待定'} → {acc.check_out_date || '待定'}
                  </p>
                </div>

                <div className="space-y-3 p-4">
                  {/* Local address block */}
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                    <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-amber-800">
                      <span>當地地址（司機辨識用）</span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(`${acc.id}-addr`, acc.local_address)}
                        className="inline-flex items-center gap-1 text-amber-700 hover:underline"
                      >
                        {copiedId === `${acc.id}-addr` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === `${acc.id}-addr` ? '已複製' : '複製'}
                      </button>
                    </div>
                    <p className="text-sm font-bold leading-snug text-slate-900">
                      {acc.local_address}
                    </p>
                  </div>

                  {/* Quick details */}
                  <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                    {acc.booking_ref && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(`${acc.id}-ref`, acc.booking_ref)}
                        className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-1.5 text-slate-700">
                          <KeyRound className="h-3.5 w-3.5 text-teal-600" />
                          <span className="font-semibold">{acc.booking_ref}</span>
                        </span>
                        {copiedId === `${acc.id}-ref` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-slate-400" />
                        )}
                      </button>
                    )}

                    {acc.wifi_password && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(`${acc.id}-wifi`, acc.wifi_password)
                        }
                        className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-1.5 text-slate-700">
                          <Wifi className="h-3.5 w-3.5 text-teal-600" />
                          <span className="font-semibold">{acc.wifi_password}</span>
                        </span>
                        {copiedId === `${acc.id}-wifi` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-slate-400" />
                        )}
                      </button>
                    )}
                  </div>

                  {acc.notes && (
                    <p className="text-xs leading-relaxed text-slate-600">
                      📝 {acc.notes}
                    </p>
                  )}

                  {/* Big actions */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setDriverCardItem(acc)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 shadow-xs hover:bg-amber-400"
                    >
                      <Maximize2 className="h-4 w-4" />
                      給司機看（大字卡）
                    </button>
                    <a
                      href={navUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <Navigation className="h-4 w-4" />
                      導航回飯店
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {driverCardItem && (
        <DriverCardModal
          accommodation={driverCardItem}
          onClose={() => setDriverCardItem(null)}
        />
      )}
    </div>
  );
}
