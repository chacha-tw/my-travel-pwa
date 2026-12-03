import { useState } from 'react';
import { X } from 'lucide-react';
import type { ItineraryItem, ItineraryStatus } from '../types/travel';
import { buildGoogleMapsSearchUrl } from '../utils/geo';
import { convertLocalSlotToTaiwan, getTimeZoneOption } from '../utils/timezone';

interface ItineraryModalProps {
  initialItem?: ItineraryItem | null;
  defaultDay: number;
  defaultDate: string;
  destTimeZone: string;
  onClose: () => void;
  onSave: (
    item: Omit<ItineraryItem, 'id' | 'trip_id'> | ItineraryItem
  ) => Promise<void>;
}

const CATEGORIES = ['景點', '餐廳', '飲料', '購物', '飯店', '交通', '其他'];

export function ItineraryModal({
  initialItem,
  defaultDay,
  defaultDate,
  destTimeZone,
  onClose,
  onSave,
}: ItineraryModalProps) {
  const [dayNum, setDayNum] = useState(initialItem?.day_num ?? defaultDay);
  const [date, setDate] = useState(initialItem?.date ?? defaultDate);
  const [timeSlot, setTimeSlot] = useState(initialItem?.time_slot ?? '10:00');
  const [durationMin, setDurationMin] = useState(initialItem?.duration_min ?? 60);
  const [title, setTitle] = useState(initialItem?.title ?? '');
  const [category, setCategory] = useState(initialItem?.category ?? '景點');
  const [transitNote, setTransitNote] = useState(initialItem?.transit_note ?? '');
  const [note, setNote] = useState(initialItem?.note ?? '');
  const [latStr, setLatStr] = useState(
    initialItem?.lat !== null && initialItem?.lat !== undefined
      ? String(initialItem.lat)
      : ''
  );
  const [lngStr, setLngStr] = useState(
    initialItem?.lng !== null && initialItem?.lng !== undefined
      ? String(initialItem.lng)
      : ''
  );
  const [status, setStatus] = useState<ItineraryStatus>(
    initialItem?.status ?? 'planned'
  );
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    setSubmitting(true);
    const lat = latStr.trim() ? Number(latStr) : null;
    const lng = lngStr.trim() ? Number(lngStr) : null;
    const safeLat = lat !== null && Number.isFinite(lat) ? lat : null;
    const safeLng = lng !== null && Number.isFinite(lng) ? lng : null;

    const payload: Omit<ItineraryItem, 'id' | 'trip_id'> = {
      day_num: Number(dayNum) || 1,
      date: date.trim(),
      time_slot: timeSlot || '09:00',
      duration_min: Number(durationMin) || 60,
      title: title.trim(),
      category,
      transit_note: transitNote.trim(),
      note: note.trim(),
      lat: safeLat,
      lng: safeLng,
      maps_url:
        initialItem?.maps_url ||
        buildGoogleMapsSearchUrl(title.trim(), safeLat, safeLng),
      status,
    };

    try {
      if (initialItem) {
        await onSave({
          ...payload,
          id: initialItem.id,
          trip_id: initialItem.trip_id,
        });
      } else {
        await onSave(payload);
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">
            {initialItem ? '編輯行程項目' : '新增行程項目'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="關閉"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-sm">
          <div>
            <label className="mb-1 block font-medium text-slate-700">
              行程 / 地點名稱 *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例：清水寺、藍瓶咖啡 京都六角店"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block font-medium text-slate-700">第幾天</label>
              <input
                type="number"
                min={1}
                value={dayNum}
                onChange={(e) => setDayNum(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">日期</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                當地時間（{getTimeZoneOption(destTimeZone).shortName}）
              </label>
              <input
                type="time"
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 focus:border-teal-600 focus:outline-none"
              />
              {(() => {
                const preview = convertLocalSlotToTaiwan(date, timeSlot, destTimeZone);
                return preview ? (
                  <p className="mt-1 font-mono text-[11px] font-semibold text-sky-700">
                    台灣 {preview.taiwanDisplay}
                  </p>
                ) : null;
              })()}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block font-medium text-slate-700">分類</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 focus:border-teal-600 focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">停留(分)</label>
              <input
                type="number"
                min={10}
                step={10}
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">狀態</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ItineraryStatus)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 focus:border-teal-600 focus:outline-none"
              >
                <option value="planned">待前往</option>
                <option value="done">已完成</option>
                <option value="skipped">已略過</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">
              交通接駁提醒（車次 / 路線 / 出口）
            </label>
            <input
              type="text"
              value={transitNote}
              onChange={(e) => setTransitNote(e.target.value)}
              placeholder="例：京阪本線至祇園四條站，步行 8 分鐘"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">
              備註 / 必點項目 / 預約代號
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例：11:30 先抽整理券、預約代號 #8821"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                緯度 lat（選填）
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={latStr}
                onChange={(e) => setLatStr(e.target.value)}
                placeholder="34.994856"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                經度 lng（選填）
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={lngStr}
                onChange={(e) => setLngStr(e.target.value)}
                placeholder="135.785046"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-200 py-2.5 font-semibold text-slate-600 hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 rounded-xl bg-teal-700 py-2.5 font-semibold text-white shadow-sm hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? '儲存中...' : '儲存行程'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
