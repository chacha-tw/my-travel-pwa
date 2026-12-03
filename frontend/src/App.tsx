import { useState } from 'react';
import { Cloud, CloudOff, Compass, RefreshCw, Sparkles } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { useTravelData } from './hooks/useTravelData';
import { AccommodationsPage } from './pages/AccommodationsPage';
import { BudgetPage } from './pages/BudgetPage';
import { ItineraryPage } from './pages/ItineraryPage';
import { MapPoiPage } from './pages/MapPoiPage';
import { PackingAndPhotosPage } from './pages/PackingAndPhotosPage';
import type { TabKey } from './types/travel';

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

  const {
    data,
    pois,
    syncMode,
    isSyncing,
    toast,
    showToast,
    syncFromCloud,
    createItinerary,
    updateItinerary,
    deleteItinerary,
    createAccommodation,
    deleteAccommodation,
    createExpense,
    deleteExpense,
    createChecklistItem,
    toggleChecklistItem,
    deleteChecklistItem,
  } = useTravelData();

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

          <div className="flex items-center gap-2">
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
              {syncMode === 'synced'
                ? '已同步'
                : syncMode === 'offline'
                  ? '離線快取'
                  : '示範資料'}
            </span>

            <button
              type="button"
              onClick={() => void syncFromCloud(false)}
              disabled={isSyncing}
              title="重新與 Google Sheets 同步"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              aria-label="重新同步"
            >
              <RefreshCw
                className={`h-4 w-4 ${isSyncing ? 'animate-spin text-teal-700' : ''}`}
              />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-xl px-4 py-4">
        {activeTab === 'itinerary' && (
          <ItineraryPage
            items={data.itinerary}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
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
            onDelete={deleteAccommodation}
          />
        )}

        {activeTab === 'budget' && (
          <BudgetPage
            expenses={data.expenses}
            selectedDay={selectedDay}
            onCreate={createExpense}
            onDelete={deleteExpense}
          />
        )}

        {activeTab === 'packing' && (
          <PackingAndPhotosPage
            checklist={data.checklist}
            itinerary={data.itinerary}
            accommodations={data.accommodations}
            expenses={data.expenses}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onCreateChecklist={createChecklistItem}
            onToggleChecklist={toggleChecklistItem}
            onDeleteChecklist={deleteChecklistItem}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 inset-x-0 z-40 mx-auto flex max-w-md justify-center px-4 pointer-events-none">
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
