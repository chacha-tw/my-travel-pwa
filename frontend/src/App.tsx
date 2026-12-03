import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Cloud,
  CloudOff,
  Compass,
  Copy,
  KeyRound,
  LogOut,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { LockScreen } from './components/LockScreen';
import { PhotoUploadModal } from './components/PhotoUploadModal';
import { useDayPhotos } from './hooks/useDayPhotos';
import { useTravelData } from './hooks/useTravelData';
import { AccommodationsPage } from './pages/AccommodationsPage';
import { BudgetPage } from './pages/BudgetPage';
import { ItineraryPage } from './pages/ItineraryPage';
import { MapPoiPage } from './pages/MapPoiPage';
import { PackingAndPhotosPage } from './pages/PackingAndPhotosPage';
import type { TabKey } from './types/travel';
import { checkForAppUpdate } from './utils/pwaUpdate';

const TAB_TITLES: Record<TabKey, string> = {
  itinerary: '行程與交通時間軸',
  map: '地圖與景點探索池',
  stays: '住宿與司機大字卡',
  budget: '背包客預算記帳',
  packing: '行前打包與每日相簿',
};

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('itinerary');
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [uploadModalTargetId, setUploadModalTargetId] = useState<string | null>(null);
  const [persistentError, setPersistentError] = useState<string | null>(null);
  const [copiedBannerError, setCopiedBannerError] = useState(false);

  const {
    data,
    pois,
    authState,
    passcode,
    authError,
    isUnlocking,
    syncMode,
    isSyncing,
    pendingCount,
    toast,
    showToast,
    unlockWithPasscode,
    enterGuestDemo,
    openLockScreen,
    lockAndLogout,
    handleUnauthorized,
    syncFromCloud,
    createItinerary,
    updateItinerary,
    deleteItinerary,
    createAccommodation,
    updateAccommodation,
    deleteAccommodation,
    createExpense,
    updateExpense,
    deleteExpense,
    createChecklistItem,
    toggleChecklistItem,
    deleteChecklistItem,
  } = useTravelData();

  const {
    photos: dayPhotos,
    loadingPhotos,
    uploadingPhoto,
    refreshPhotos,
    uploadPhoto,
    deletePhoto,
  } = useDayPhotos({
    selectedDay,
    authState,
    passcode,
    onUnauthorized: handleUnauthorized,
    onNotify: showToast,
    onError: (msg) => setPersistentError(msg),
  });

  const handleCopyBannerError = async () => {
    if (!persistentError) return;
    try {
      await navigator.clipboard.writeText(persistentError);
      setCopiedBannerError(true);
      setTimeout(() => setCopiedBannerError(false), 2000);
    } catch {
      // ignore
    }
  };

  const selectedDayItinerary = useMemo(() => {
    return data.itinerary
      .filter((it) => it.day_num === selectedDay)
      .sort((a, b) => a.time_slot.localeCompare(b.time_slot));
  }, [data.itinerary, selectedDay]);

  const handleOpenPhotoUpload = (itineraryId?: string) => {
    setUploadModalTargetId(itineraryId ?? '');
  };

  if (authState === 'locked') {
    return (
      <LockScreen
        error={authError}
        isUnlocking={isUnlocking}
        onUnlock={unlockWithPasscode}
        onEnterGuestDemo={enterGuestDemo}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* Sticky App Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold leading-tight text-slate-900">
                My Travel PWA
              </h1>
              <p className="text-[11px] font-medium text-slate-500">
                {TAB_TITLES[activeTab]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                syncMode === 'synced'
                  ? 'bg-emerald-50 text-emerald-700'
                  : syncMode === 'offline'
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-slate-100 text-slate-600'
              }`}
            >
              {syncMode === 'synced' ? (
                <Cloud className="h-3.5 w-3.5" />
              ) : syncMode === 'offline' ? (
                <CloudOff className="h-3.5 w-3.5" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {pendingCount > 0
                ? `待同步 ${pendingCount}`
                : syncMode === 'synced'
                  ? '已同步'
                  : syncMode === 'offline'
                    ? '離線快取'
                    : '示範資料'}
            </span>

            {authState === 'authenticated' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void checkForAppUpdate();
                    void syncFromCloud(false);
                  }}
                  disabled={isSyncing}
                  title="重新與 Google Sheets 同步並檢查 PWA 新版本"
                  className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  aria-label="重新同步並檢查更新"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${isSyncing ? 'animate-spin text-teal-700' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('確定要鎖定登出並清除此裝置的私人行程快取嗎？')) {
                      lockAndLogout();
                    }
                  }}
                  title="鎖定登出"
                  className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  aria-label="鎖定登出"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            )}

            {authState === 'guest' && (
              <button
                type="button"
                onClick={openLockScreen}
                className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-teal-800"
              >
                <KeyRound className="h-3.5 w-3.5" />
                解鎖
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-xl px-4 py-4">
        {/* Persistent Dismissible Error Banner (never auto-hides) */}
        {persistentError && (
          <div
            role="alert"
            className="mb-4 space-y-2 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 shadow-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <p className="select-all break-all font-medium leading-relaxed">
                  {persistentError}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPersistentError(null)}
                className="shrink-0 rounded-lg p-1 text-rose-400 hover:bg-rose-100 hover:text-rose-700"
                aria-label="關閉錯誤訊息"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleCopyBannerError}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
              >
                {copiedBannerError ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedBannerError ? '已複製' : '複製錯誤訊息'}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'itinerary' && (
          <ItineraryPage
            items={data.itinerary}
            accommodations={data.accommodations}
            dayPhotos={dayPhotos}
            loadingPhotos={loadingPhotos}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onOpenPhotoUpload={handleOpenPhotoUpload}
            onDeletePhoto={deletePhoto}
            onCreate={createItinerary}
            onUpdate={updateItinerary}
            onDelete={deleteItinerary}
          />
        )}

        {activeTab === 'map' && (
          <MapPoiPage
            itinerary={data.itinerary}
            pois={pois}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onAddPoiToDay={createItinerary}
          />
        )}

        {activeTab === 'stays' && (
          <AccommodationsPage
            accommodations={data.accommodations}
            onCreate={createAccommodation}
            onUpdate={updateAccommodation}
            onDelete={deleteAccommodation}
          />
        )}

        {activeTab === 'budget' && (
          <BudgetPage
            expenses={data.expenses}
            selectedDay={selectedDay}
            onCreate={createExpense}
            onUpdate={updateExpense}
            onDelete={deleteExpense}
          />
        )}

        {activeTab === 'packing' && (
          <PackingAndPhotosPage
            checklist={data.checklist}
            itinerary={data.itinerary}
            accommodations={data.accommodations}
            expenses={data.expenses}
            dayPhotos={dayPhotos}
            loadingPhotos={loadingPhotos}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onRefreshPhotos={() => refreshPhotos(false)}
            onOpenPhotoUpload={handleOpenPhotoUpload}
            onDeletePhoto={deletePhoto}
            onCreateChecklist={createChecklistItem}
            onToggleChecklist={toggleChecklistItem}
            onDeleteChecklist={deleteChecklistItem}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Shared Photo Upload Modal */}
      {uploadModalTargetId !== null && (
        <PhotoUploadModal
          dayNum={selectedDay}
          dayItinerary={selectedDayItinerary}
          defaultItineraryId={uploadModalTargetId}
          uploading={uploadingPhoto}
          onClose={() => setUploadModalTargetId(null)}
          onUpload={uploadPhoto}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="pointer-events-none fixed bottom-20 inset-x-0 z-40 mx-auto flex max-w-md justify-center px-4">
          <div className="rounded-full bg-slate-900/95 px-4 py-2 text-xs font-semibold text-white shadow-lg">
            {toast}
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <BottomNav activeTab={activeTab} onChange={setActiveTab} />
    </div>
  );
}

export default App;
