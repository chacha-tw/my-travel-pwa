import { useState } from 'react';
import {
  CalendarRange,
  Check,
  Edit3,
  Globe2,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type { TripItem } from '../types/travel';

interface TripManagerModalProps {
  trips: TripItem[];
  activeTripId: string;
  onSelectTrip: (tripId: string) => void;
  onCreateTrip: (
    trip: Omit<TripItem, 'id'>,
    applyPackingTemplate: boolean
  ) => Promise<void>;
  onUpdateTrip: (trip: TripItem) => Promise<void>;
  onDeleteTrip: (tripId: string) => Promise<void>;
  onClose: () => void;
}

interface CountryPreset {
  code: string;
  label: string;
  flag: string;
  timezone: string;
  currency: string;
  rate: number;
}

export const COUNTRY_PRESETS: CountryPreset[] = [
  { code: 'kr', label: '韓國', flag: '🇰🇷', timezone: 'Asia/Seoul', currency: 'KRW', rate: 0.024 },
  { code: 'jp', label: '日本', flag: '🇯🇵', timezone: 'Asia/Tokyo', currency: 'JPY', rate: 0.215 },
  { code: 'th', label: '泰國', flag: '🇹🇭', timezone: 'Asia/Bangkok', currency: 'THB', rate: 0.95 },
  { code: 'vn', label: '越南', flag: '🇻🇳', timezone: 'Asia/Bangkok', currency: 'VND', rate: 0.0013 },
  { code: 'sg', label: '新加坡', flag: '🇸🇬', timezone: 'Asia/Singapore', currency: 'SGD', rate: 24.2 },
  { code: 'fr', label: '歐洲', flag: '🇪🇺', timezone: 'Europe/Paris', currency: 'EUR', rate: 35.0 },
  { code: 'gb', label: '英國', flag: '🇬🇧', timezone: 'Europe/London', currency: 'GBP', rate: 41.0 },
  { code: 'au', label: '澳洲', flag: '🇦🇺', timezone: 'Australia/Sydney', currency: 'AUD', rate: 21.0 },
  { code: 'us', label: '美國（西岸）', flag: '🇺🇸', timezone: 'America/Los_Angeles', currency: 'USD', rate: 32.5 },
  { code: 'tw', label: '台灣', flag: '🇹🇼', timezone: 'Asia/Taipei', currency: 'TWD', rate: 1 },
];

export function getCountryFlag(countryCode: string): string {
  const code = (countryCode || '').toLowerCase();
  return COUNTRY_PRESETS.find((c) => c.code === code)?.flag ?? '✈️';
}

export function TripManagerModal({
  trips,
  activeTripId,
  onSelectTrip,
  onCreateTrip,
  onUpdateTrip,
  onDeleteTrip,
  onClose,
}: TripManagerModalProps) {
  const [formMode, setFormMode] = useState<'none' | 'create' | 'edit'>('none');
  const [editingTrip, setEditingTrip] = useState<TripItem | null>(null);

  const [name, setName] = useState('');
  const [destination, setDestination] = useState('');
  const [countryCode, setCountryCode] = useState('jp');
  const [timezone, setTimezone] = useState('Asia/Tokyo');
  const [currency, setCurrency] = useState('JPY');
  const [exchangeRate, setExchangeRate] = useState('0.215');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [applyPackingTemplate, setApplyPackingTemplate] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const applyPreset = (code: string) => {
    setCountryCode(code);
    const preset = COUNTRY_PRESETS.find((p) => p.code === code);
    if (preset) {
      setTimezone(preset.timezone);
      setCurrency(preset.currency);
      setExchangeRate(String(preset.rate));
    }
  };

  const openCreateForm = () => {
    setEditingTrip(null);
    setName('');
    setDestination('');
    applyPreset('jp');
    setStartDate('');
    setEndDate('');
    setApplyPackingTemplate(true);
    setFormMode('create');
  };

  const openEditForm = (trip: TripItem) => {
    setEditingTrip(trip);
    setName(trip.name);
    setDestination(trip.destination);
    setCountryCode(trip.country_code || 'kr');
    setTimezone(trip.timezone || 'Asia/Seoul');
    setCurrency(trip.default_currency || 'KRW');
    setExchangeRate(String(trip.default_exchange_rate || 1));
    setStartDate(trip.start_date || '');
    setEndDate(trip.end_date || '');
    setFormMode('edit');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);

    const parsedRate = Number(exchangeRate);
    const payload: Omit<TripItem, 'id'> = {
      name: name.trim(),
      destination: destination.trim() || name.trim(),
      country_code: countryCode.trim().toLowerCase() || 'kr',
      timezone: timezone.trim() || 'Asia/Seoul',
      default_currency: currency.trim().toUpperCase() || 'KRW',
      default_exchange_rate:
        Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 1,
      start_date: startDate,
      end_date: endDate,
      status: editingTrip?.status ?? 'active',
    };

    try {
      if (formMode === 'edit' && editingTrip) {
        await onUpdateTrip({ ...payload, id: editingTrip.id });
      } else {
        await onCreateTrip(payload, applyPackingTemplate);
      }
      setFormMode('none');
      if (formMode === 'create') {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              切換與管理旅程
            </h2>
            <p className="text-[11px] text-slate-500">
              每趟旅程的行程、時區、地圖景點、住宿、記帳與相簿各自獨立
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="關閉"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Create / Edit Form */}
        {formMode !== 'none' ? (
          <form onSubmit={handleSubmit} className="space-y-3.5 text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-teal-900">
                {formMode === 'edit' ? '編輯旅程設定' : '建立新旅程'}
              </h3>
              <button
                type="button"
                onClick={() => setFormMode('none')}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                返回列表
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                旅程名稱 *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例：2026 日本東京 6 天自由行"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  國家快速套用（自動設時區與幣別）
                </label>
                <select
                  value={countryCode}
                  onChange={(e) => applyPreset(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold"
                >
                  {COUNTRY_PRESETS.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.flag} {p.label} ({p.currency})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  主要城市 / 目的地
                </label>
                <input
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="例：東京、京都、釜山"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  預設幣別
                </label>
                <input
                  type="text"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  預設台幣匯率
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  出發日期
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  回程日期
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                />
              </div>
            </div>

            {formMode === 'create' && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-xs text-teal-950">
                <input
                  type="checkbox"
                  checked={applyPackingTemplate}
                  onChange={(e) => setApplyPackingTemplate(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-teal-700"
                />
                <span>
                  <strong>自動建立通用行前打包範本</strong>（護照、海外網卡、行動電源、常備藥品等 5 項）
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-50"
            >
              {submitting
                ? '儲存中...'
                : formMode === 'edit'
                  ? '更新旅程設定'
                  : '建立並切換至此旅程'}
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="space-y-2">
              {trips.map((trip) => {
                const isActive = trip.id === activeTripId;
                return (
                  <div
                    key={trip.id}
                    className={`flex items-center gap-3 rounded-2xl border p-3.5 transition ${
                      isActive
                        ? 'border-teal-600 bg-teal-50/70 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTrip(trip.id);
                        onClose();
                      }}
                      className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    >
                      <span className="mt-0.5 text-2xl leading-none">
                        {getCountryFlag(trip.country_code)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-slate-900">
                            {trip.name}
                          </p>
                          {isActive && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-teal-700 px-2 py-0.5 text-[10px] font-bold text-white">
                              <Check className="h-2.5 w-2.5" />
                              使用中
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                          {(trip.start_date || trip.end_date) && (
                            <span className="inline-flex items-center gap-1">
                              <CalendarRange className="h-3 w-3" />
                              {trip.start_date || '?'} → {trip.end_date || '?'}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Wallet className="h-3 w-3" />
                            {trip.default_currency} ({trip.default_exchange_rate})
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Globe2 className="h-3 w-3" />
                            {trip.timezone}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditForm(trip)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
                        aria-label="編輯旅程"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      {trips.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                `確定要刪除整趟旅程「${trip.name}」及旗下所有行程、住宿、記帳與打包資料嗎？`
                              )
                            ) {
                              void onDeleteTrip(trip.id);
                            }
                          }}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label="刪除旅程"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-teal-700 py-3 text-xs font-bold text-white shadow-sm hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              建立新旅程（例如日本、泰國、歐洲...）
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
