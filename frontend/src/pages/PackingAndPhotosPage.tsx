import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  CheckSquare,
  Copy,
  Download,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { fetchDrivePhotosFromGas, GasAuthError, isGasConfigured } from '../api/gasClient';
import { MOCK_PHOTOS_BY_DAY } from '../data/mockData';
import type { AuthState } from '../hooks/useTravelData';
import type {
  AccommodationItem,
  ChecklistCategory,
  ChecklistItem,
  DrivePhoto,
  ExpenseItem,
  ItineraryItem,
} from '../types/travel';
import {
  downloadMarkdownFile,
  generateDailyJournalMarkdown,
} from '../utils/markdownExport';
import { loadCachedPhotos, saveCachedPhotos } from '../utils/storage';

interface PackingAndPhotosPageProps {
  checklist: ChecklistItem[];
  itinerary: ItineraryItem[];
  accommodations: AccommodationItem[];
  expenses: ExpenseItem[];
  selectedDay: number;
  authState: AuthState;
  passcode: string | null;
  onSelectDay: (day: number) => void;
  onCreateChecklist: (item: Omit<ChecklistItem, 'id'>) => Promise<void>;
  onToggleChecklist: (item: ChecklistItem) => Promise<void>;
  onDeleteChecklist: (id: string) => Promise<void>;
  onUnauthorized: (message?: string) => void;
  onNotify: (msg: string) => void;
}

const CHECKLIST_CATEGORIES: ChecklistCategory[] = [
  '證件金錢',
  '電子3C',
  '衣物日用',
  '常備藥品',
  '其他',
];

export function PackingAndPhotosPage({
  checklist,
  itinerary,
  accommodations,
  expenses,
  selectedDay,
  authState,
  passcode,
  onSelectDay,
  onCreateChecklist,
  onToggleChecklist,
  onDeleteChecklist,
  onUnauthorized,
  onNotify,
}: PackingAndPhotosPageProps) {
  const [subTab, setSubTab] = useState<'packing' | 'photos'>('packing');

  // Packing form state
  const [newItemName, setNewItemName] = useState('');
  const [newCategory, setNewCategory] = useState<ChecklistCategory>('證件金錢');
  const [newNote, setNewNote] = useState('');

  // Photos state
  const dayFolder = `Day${selectedDay}`;
  const [photos, setPhotos] = useState<DrivePhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<DrivePhoto | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);

  const dayList = useMemo(() => {
    const maxDay = Math.max(3, selectedDay, ...itinerary.map((it) => it.day_num || 1));
    return Array.from({ length: maxDay }, (_, i) => i + 1);
  }, [itinerary, selectedDay]);

  const packedCount = checklist.filter((c) => c.is_packed).length;
  const progressPct =
    checklist.length > 0 ? Math.round((packedCount / checklist.length) * 100) : 0;

  const groupedChecklist = useMemo(() => {
    return CHECKLIST_CATEGORIES.map((category) => ({
      category,
      items: checklist.filter((c) => c.category === category),
    })).filter((group) => group.items.length > 0);
  }, [checklist]);

  const loadPhotos = useCallback(async () => {
    setLoadingPhotos(true);
    try {
      if (!isGasConfigured() || authState !== 'authenticated' || !passcode) {
        setPhotos(MOCK_PHOTOS_BY_DAY[dayFolder] ?? []);
        return;
      }
      const remote = await fetchDrivePhotosFromGas(dayFolder, passcode);
      setPhotos(remote);
      saveCachedPhotos(dayFolder, remote);
    } catch (err) {
      if (err instanceof GasAuthError) {
        onUnauthorized(err.message);
        return;
      }
      const cached = loadCachedPhotos<DrivePhoto>(dayFolder);
      setPhotos(cached ?? []);
    } finally {
      setLoadingPhotos(false);
    }
  }, [authState, dayFolder, onUnauthorized, passcode]);

  useEffect(() => {
    if (subTab === 'photos') {
      void loadPhotos();
    }
  }, [subTab, loadPhotos]);

  const handleAddChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;
    await onCreateChecklist({
      category: newCategory,
      item_name: newItemName.trim(),
      is_packed: false,
      note: newNote.trim(),
    });
    setNewItemName('');
    setNewNote('');
  };

  const buildDayJournal = () => {
    const dayItinerary = itinerary.filter((it) => it.day_num === selectedDay);
    const dayDate = dayItinerary[0]?.date ?? '';
    const dayExpenses = expenses.filter((exp) => exp.day_num === selectedDay);
    const tonightHotel = accommodations.find(
      (acc) =>
        dayDate &&
        dayDate >= acc.check_in_date &&
        dayDate < acc.check_out_date
    );

    return generateDailyJournalMarkdown({
      dayNum: selectedDay,
      date: dayDate,
      itinerary: dayItinerary,
      accommodation: tonightHotel,
      expenses: dayExpenses,
      photos,
    });
  };

  const handleDownloadJournal = () => {
    const md = buildDayJournal();
    downloadMarkdownFile(`travel-journal-${dayFolder.toLowerCase()}.md`, md);
    onNotify(`已下載 ${dayFolder} 遊記 Markdown 檔案`);
  };

  const handleCopyJournal = async () => {
    try {
      const md = buildDayJournal();
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      onNotify(`已複製 ${dayFolder} 遊記 Markdown 至剪貼簿`);
      setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      handleDownloadJournal();
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-tab switcher */}
      <div className="grid grid-cols-2 rounded-2xl bg-slate-200/75 p-1 text-xs font-bold">
        <button
          type="button"
          onClick={() => setSubTab('packing')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 transition ${
            subTab === 'packing'
              ? 'bg-white text-teal-800 shadow-xs'
              : 'text-slate-600'
          }`}
        >
          <CheckSquare className="h-4 w-4" />
          行前打包清單
        </button>
        <button
          type="button"
          onClick={() => setSubTab('photos')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 transition ${
            subTab === 'photos'
              ? 'bg-white text-teal-800 shadow-xs'
              : 'text-slate-600'
          }`}
        >
          <Camera className="h-4 w-4" />
          每日相簿與遊記
        </button>
      </div>

      {subTab === 'packing' ? (
        <div className="space-y-4">
          {/* Progress Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">打包完成度</span>
              <span className="font-mono text-xs font-bold text-teal-700">
                {packedCount} / {checklist.length} ({progressPct}%)
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-teal-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Quick Add Bar */}
          <form
            onSubmit={handleAddChecklist}
            className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs"
          >
            <div className="flex gap-2">
              <select
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as ChecklistCategory)
                }
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700"
              >
                {CHECKLIST_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                placeholder="新增物品或待辦（例：轉接頭）"
                className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-teal-600 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex shrink-0 items-center justify-center rounded-xl bg-teal-700 px-3 py-2 text-white hover:bg-teal-800"
                aria-label="新增清單項目"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="備註（選填，例：放隨身防盜包）"
              className="w-full rounded-xl border border-slate-100 bg-slate-50 px-3 py-1.5 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </form>

          {/* Grouped items */}
          <div className="space-y-3">
            {groupedChecklist.map(({ category, items }) => (
              <section
                key={category}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
              >
                <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-600">
                  {category}（{items.filter((i) => i.is_packed).length}/{items.length}）
                </div>
                <ul className="divide-y divide-slate-100">
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start gap-3 px-4 py-3"
                    >
                      <button
                        type="button"
                        onClick={() => void onToggleChecklist(item)}
                        className="mt-0.5 shrink-0 text-teal-700"
                        aria-label={`標記 ${item.item_name}`}
                      >
                        {item.is_packed ? (
                          <CheckSquare className="h-5 w-5 text-emerald-600" />
                        ) : (
                          <Square className="h-5 w-5 text-slate-400" />
                        )}
                      </button>
                      <div
                        onClick={() => void onToggleChecklist(item)}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <p
                          className={`text-sm font-medium ${
                            item.is_packed
                              ? 'text-slate-400 line-through'
                              : 'text-slate-800'
                          }`}
                        >
                          {item.item_name}
                        </p>
                        {item.note && (
                          <p className="mt-0.5 text-xs text-slate-500">
                            {item.note}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteChecklist(item.id)}
                        className="rounded-lg p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="刪除項目"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Day selector & refresh */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {dayList.map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => onSelectDay(day)}
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold ${
                    day === selectedDay
                      ? 'bg-teal-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  Day {day}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadPhotos()}
              disabled={loadingPhotos}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingPhotos ? 'animate-spin' : ''}`}
              />
              重載
            </button>
          </div>

          {/* One-click Markdown Journal Export */}
          <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4">
            <h3 className="mb-1 text-sm font-bold text-teal-950">
              📝 一鍵匯出 {dayFolder} 遊記 Markdown
            </h3>
            <p className="mb-3 text-xs text-teal-800/80">
              自動彙整當日行程、交通備註、今晚住宿、花費明細與精選照片連結，方便貼到 Notion / HackMD / Blog。
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopyJournal}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-xs font-bold text-teal-800 shadow-xs hover:bg-teal-100"
              >
                {copiedMd ? (
                  <Check className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copiedMd ? '已複製 Markdown' : '複製 Markdown'}
              </button>
              <button
                type="button"
                onClick={handleDownloadJournal}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-2 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
              >
                <Download className="h-4 w-4" />
                下載 .md 檔案
              </button>
            </div>
          </div>

          {/* Photo Grid */}
          {loadingPhotos ? (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="h-40 animate-pulse rounded-2xl bg-slate-200" />
              <div className="h-40 animate-pulse rounded-2xl bg-slate-200" />
            </div>
          ) : photos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <ImageIcon className="mx-auto mb-2 h-8 w-8 text-slate-300" />
              <p className="text-xs font-semibold text-slate-600">
                Google Drive 的 <code className="font-mono">{dayFolder}</code> 資料夾尚無照片
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                將精選照片上傳至 Travel_Daily_Photos/{dayFolder} 後點選重載即可顯示。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {photos.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => setLightboxPhoto(photo)}
                  className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 text-left shadow-xs"
                >
                  <img
                    src={photo.thumbnailUrl}
                    alt={photo.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent p-2.5">
                    <p className="truncate text-[11px] font-medium text-white">
                      {photo.name}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxPhoto && (
        <div
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/95 p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxPhoto(null)}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
            aria-label="關閉預覽"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={lightboxPhoto.thumbnailUrl}
            alt={lightboxPhoto.name}
            className="max-h-[80vh] max-w-full rounded-2xl object-contain"
          />
          <p className="mt-3 text-xs font-medium text-slate-200">
            {lightboxPhoto.name}
          </p>
        </div>
      )}
    </div>
  );
}
