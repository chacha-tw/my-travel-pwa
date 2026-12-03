import { useCallback, useEffect, useState } from 'react';
import {
  fetchBootstrapFromGas,
  fetchLocalPois,
  isGasConfigured,
  mutateGasSheet,
} from '../api/gasClient';
import { MOCK_BOOTSTRAP_DATA } from '../data/mockData';
import type {
  AccommodationItem,
  ChecklistItem,
  ExpenseItem,
  ItineraryItem,
  PoiItem,
  SheetName,
  TravelBootstrapData,
} from '../types/travel';
import { loadCachedBootstrap, saveCachedBootstrap } from '../utils/storage';

export type SyncMode = 'synced' | 'offline' | 'demo';

export function useTravelData() {
  const [data, setData] = useState<TravelBootstrapData>(() => {
    return loadCachedBootstrap() ?? MOCK_BOOTSTRAP_DATA;
  });
  const [pois, setPois] = useState<PoiItem[]>([]);
  const [syncMode, setSyncMode] = useState<SyncMode>(
    isGasConfigured() ? 'offline' : 'demo'
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2800);
  }, []);

  const persist = useCallback((next: TravelBootstrapData) => {
    setData(next);
    saveCachedBootstrap(next);
  }, []);

  const syncFromCloud = useCallback(
    async (silent = false) => {
      if (!isGasConfigured()) {
        setSyncMode('demo');
        if (!silent) {
          showToast('目前為示範模式（設定 VITE_GAS_API_URL 後即連線 Google Sheets）');
        }
        return;
      }

      setIsSyncing(true);
      try {
        const remote = await fetchBootstrapFromGas();
        persist(remote);
        setSyncMode('synced');
        if (!silent) showToast('已與 Google Sheets 同步最新資料');
      } catch (err) {
        console.warn('GAS 同步失敗，改用離線快取:', err);
        setSyncMode('offline');
        if (!silent) showToast('網路或 API 無法連線，已切換至離線快取模式');
      } finally {
        setIsSyncing(false);
      }
    },
    [persist, showToast]
  );

  useEffect(() => {
    void syncFromCloud(true);
    void fetchLocalPois().then(setPois).catch(() => setPois([]));
  }, [syncFromCloud]);

  const syncMutation = useCallback(
    async (
      sheet: SheetName,
      action: 'create' | 'update' | 'delete',
      payload: Record<string, unknown>
    ) => {
      if (!isGasConfigured()) return;
      try {
        await mutateGasSheet(sheet, action, payload);
        setSyncMode('synced');
      } catch (err) {
        console.warn('雲端寫入失敗，保留本地快取:', err);
        setSyncMode('offline');
        showToast('已暫存於本機（離線狀態，稍後可重新同步）');
      }
    },
    [showToast]
  );

  // --- Itinerary CRUD ---
  const createItinerary = useCallback(
    async (item: Omit<ItineraryItem, 'id'>) => {
      const created: ItineraryItem = { ...item, id: `it-${Date.now()}` };
      persist({ ...data, itinerary: [...data.itinerary, created] });
      showToast(`已新增行程：${created.title}`);
      await syncMutation('Itinerary', 'create', { ...created });
    },
    [data, persist, showToast, syncMutation]
  );

  const updateItinerary = useCallback(
    async (item: ItineraryItem) => {
      persist({
        ...data,
        itinerary: data.itinerary.map((it) => (it.id === item.id ? item : it)),
      });
      await syncMutation('Itinerary', 'update', { ...item });
    },
    [data, persist, syncMutation]
  );

  const deleteItinerary = useCallback(
    async (id: string) => {
      persist({
        ...data,
        itinerary: data.itinerary.filter((it) => it.id !== id),
      });
      showToast('已刪除行程項目');
      await syncMutation('Itinerary', 'delete', { id });
    },
    [data, persist, showToast, syncMutation]
  );

  // --- Accommodations CRUD ---
  const createAccommodation = useCallback(
    async (item: Omit<AccommodationItem, 'id'>) => {
      const created: AccommodationItem = { ...item, id: `acc-${Date.now()}` };
      persist({ ...data, accommodations: [...data.accommodations, created] });
      showToast(`已新增住宿：${created.hotel_name}`);
      await syncMutation('Accommodations', 'create', { ...created });
    },
    [data, persist, showToast, syncMutation]
  );

  const updateAccommodation = useCallback(
    async (item: AccommodationItem) => {
      persist({
        ...data,
        accommodations: data.accommodations.map((acc) =>
          acc.id === item.id ? item : acc
        ),
      });
      showToast('已更新住宿資訊');
      await syncMutation('Accommodations', 'update', { ...item });
    },
    [data, persist, showToast, syncMutation]
  );

  const deleteAccommodation = useCallback(
    async (id: string) => {
      persist({
        ...data,
        accommodations: data.accommodations.filter((acc) => acc.id !== id),
      });
      showToast('已刪除住宿資料');
      await syncMutation('Accommodations', 'delete', { id });
    },
    [data, persist, showToast, syncMutation]
  );

  // --- Expenses CRUD ---
  const createExpense = useCallback(
    async (item: Omit<ExpenseItem, 'id'>) => {
      const created: ExpenseItem = { ...item, id: `exp-${Date.now()}` };
      persist({ ...data, expenses: [created, ...data.expenses] });
      showToast(`已記錄花費：${created.item_name}`);
      await syncMutation('Expenses', 'create', { ...created });
    },
    [data, persist, showToast, syncMutation]
  );

  const updateExpense = useCallback(
    async (item: ExpenseItem) => {
      persist({
        ...data,
        expenses: data.expenses.map((exp) => (exp.id === item.id ? item : exp)),
      });
      showToast('已更新記帳紀錄');
      await syncMutation('Expenses', 'update', { ...item });
    },
    [data, persist, showToast, syncMutation]
  );

  const deleteExpense = useCallback(
    async (id: string) => {
      persist({
        ...data,
        expenses: data.expenses.filter((exp) => exp.id !== id),
      });
      showToast('已刪除花費項目');
      await syncMutation('Expenses', 'delete', { id });
    },
    [data, persist, showToast, syncMutation]
  );

  // --- Checklist CRUD ---
  const createChecklistItem = useCallback(
    async (item: Omit<ChecklistItem, 'id'>) => {
      const created: ChecklistItem = { ...item, id: `chk-${Date.now()}` };
      persist({ ...data, checklist: [...data.checklist, created] });
      showToast(`已新增清單：${created.item_name}`);
      await syncMutation('Checklist', 'create', { ...created });
    },
    [data, persist, showToast, syncMutation]
  );

  const toggleChecklistItem = useCallback(
    async (item: ChecklistItem) => {
      const updated: ChecklistItem = { ...item, is_packed: !item.is_packed };
      persist({
        ...data,
        checklist: data.checklist.map((c) => (c.id === item.id ? updated : c)),
      });
      await syncMutation('Checklist', 'update', { ...updated });
    },
    [data, persist, syncMutation]
  );

  const deleteChecklistItem = useCallback(
    async (id: string) => {
      persist({
        ...data,
        checklist: data.checklist.filter((c) => c.id !== id),
      });
      showToast('已移除打包項目');
      await syncMutation('Checklist', 'delete', { id });
    },
    [data, persist, showToast, syncMutation]
  );

  return {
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
    updateAccommodation,
    deleteAccommodation,
    createExpense,
    updateExpense,
    deleteExpense,
    createChecklistItem,
    toggleChecklistItem,
    deleteChecklistItem,
  };
}
