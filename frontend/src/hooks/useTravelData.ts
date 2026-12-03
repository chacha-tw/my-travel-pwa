import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchBootstrapFromGas,
  fetchLocalPois,
  GasAuthError,
  isGasConfigured,
  mutateGasSheet,
} from '../api/gasClient';
import {
  DEFAULT_PACKING_TEMPLATE,
  MOCK_BOOTSTRAP_DATA,
} from '../data/mockData';
import type {
  AccommodationItem,
  ChecklistItem,
  ExpenseItem,
  ItineraryItem,
  PoiItem,
  SheetName,
  TravelBootstrapData,
  TripItem,
} from '../types/travel';
import {
  clearPasscode,
  clearPendingMutations,
  clearTravelCache,
  loadActiveTripId,
  loadCachedBootstrap,
  loadPasscode,
  loadPendingMutations,
  saveActiveTripId,
  saveCachedBootstrap,
  savePasscode,
  savePendingMutations,
  type PendingMutation,
} from '../utils/storage';

export type SyncMode = 'synced' | 'offline' | 'demo';
export type AuthState = 'demo_unconfigured' | 'locked' | 'guest' | 'authenticated';

const FALLBACK_TRIP: TripItem = MOCK_BOOTSTRAP_DATA.trips[0];

const EMPTY_DATA: TravelBootstrapData = {
  trips: [],
  itinerary: [],
  accommodations: [],
  expenses: [],
  checklist: [],
};

export function useTravelData() {
  const gasEnabled = isGasConfigured();

  const [passcode, setPasscode] = useState<string | null>(() =>
    gasEnabled ? loadPasscode() : null
  );

  const [authState, setAuthState] = useState<AuthState>(() => {
    if (!gasEnabled) return 'demo_unconfigured';
    return loadPasscode() ? 'authenticated' : 'locked';
  });

  const [authError, setAuthError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);

  const [data, setData] = useState<TravelBootstrapData>(() => {
    if (!gasEnabled) return loadCachedBootstrap() ?? MOCK_BOOTSTRAP_DATA;
    if (loadPasscode()) return loadCachedBootstrap() ?? EMPTY_DATA;
    return MOCK_BOOTSTRAP_DATA;
  });

  const [activeTripId, setActiveTripId] = useState<string>(() => {
    return loadActiveTripId() ?? MOCK_BOOTSTRAP_DATA.trips[0].id;
  });

  const [pendingQueue, setPendingQueue] = useState<PendingMutation[]>(() =>
    gasEnabled && loadPasscode() ? loadPendingMutations() : []
  );

  const [pois, setPois] = useState<PoiItem[]>([]);
  const [syncMode, setSyncMode] = useState<SyncMode>(
    gasEnabled ? 'offline' : 'demo'
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const flushingRef = useRef(false);

  const activeTrip: TripItem = useMemo(() => {
    if (data.trips.length === 0) return FALLBACK_TRIP;
    return data.trips.find((t) => t.id === activeTripId) ?? data.trips[0];
  }, [activeTripId, data.trips]);

  // Keep activeTripId synchronized whenever trips load or active trip gets removed
  useEffect(() => {
    if (data.trips.length > 0 && !data.trips.some((t) => t.id === activeTripId)) {
      const nextId = data.trips[0].id;
      setActiveTripId(nextId);
      saveActiveTripId(nextId);
    }
  }, [activeTripId, data.trips]);

  const selectTrip = useCallback((tripId: string) => {
    setActiveTripId(tripId);
    saveActiveTripId(tripId);
  }, []);

  // Trip-scoped data views
  const activeItinerary = useMemo(
    () => data.itinerary.filter((it) => it.trip_id === activeTrip.id),
    [activeTrip.id, data.itinerary]
  );

  const activeAccommodations = useMemo(
    () => data.accommodations.filter((acc) => acc.trip_id === activeTrip.id),
    [activeTrip.id, data.accommodations]
  );

  const activeExpenses = useMemo(
    () => data.expenses.filter((exp) => exp.trip_id === activeTrip.id),
    [activeTrip.id, data.expenses]
  );

  const activeChecklist = useMemo(
    () => data.checklist.filter((chk) => chk.trip_id === activeTrip.id),
    [activeTrip.id, data.checklist]
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3000);
  }, []);

  const persist = useCallback(
    (next: TravelBootstrapData) => {
      setData(next);
      if (authState !== 'guest') {
        saveCachedBootstrap(next);
      }
    },
    [authState]
  );

  const updatePendingQueue = useCallback((nextQueue: PendingMutation[]) => {
    setPendingQueue(nextQueue);
    savePendingMutations(nextQueue);
  }, []);

  const handleUnauthorized = useCallback((message?: string) => {
    clearPasscode();
    clearPendingMutations();
    clearTravelCache();
    setPasscode(null);
    setPendingQueue([]);
    setAuthState('locked');
    setSyncMode('offline');
    setData(EMPTY_DATA);
    setAuthError(message || '通行碼已失效或錯誤，請重新解鎖');
  }, []);

  const flushPendingMutations = useCallback(
    async (activeToken: string, silent = false): Promise<boolean> => {
      if (flushingRef.current) return false;
      const currentQueue = loadPendingMutations();
      if (currentQueue.length === 0) return true;

      flushingRef.current = true;
      let remaining = [...currentQueue];
      let flushedCount = 0;

      try {
        while (remaining.length > 0) {
          const item = remaining[0];
          await mutateGasSheet(item.sheet, item.action, item.payload, activeToken);
          remaining = remaining.slice(1);
          flushedCount += 1;
          updatePendingQueue(remaining);
        }

        if (flushedCount > 0 && !silent) {
          showToast(`已自動補同步 ${flushedCount} 筆離線變更至 Google Sheets`);
        }
        return true;
      } catch (err) {
        if (err instanceof GasAuthError) {
          handleUnauthorized(err.message);
          return false;
        }
        console.warn('離線佇列補同步暫時失敗，將於恢復連線時重試:', err);
        setSyncMode('offline');
        return false;
      } finally {
        flushingRef.current = false;
      }
    },
    [handleUnauthorized, showToast, updatePendingQueue]
  );

  const unlockWithPasscode = useCallback(
    async (candidate: string): Promise<boolean> => {
      const trimmed = candidate.trim();
      if (!trimmed) {
        setAuthError('請輸入解鎖通行碼');
        return false;
      }

      setIsUnlocking(true);
      setAuthError(null);
      try {
        const remote = await fetchBootstrapFromGas(trimmed);
        savePasscode(trimmed);
        setPasscode(trimmed);
        saveCachedBootstrap(remote);
        setData(remote);
        if (remote.trips.length > 0) {
          const savedTrip = loadActiveTripId();
          const chosen =
            savedTrip && remote.trips.some((t) => t.id === savedTrip)
              ? savedTrip
              : remote.trips[0].id;
          setActiveTripId(chosen);
          saveActiveTripId(chosen);
        }
        setAuthState('authenticated');
        setSyncMode('synced');
        showToast('解鎖成功，已載入你的多旅程資料');
        return true;
      } catch (err) {
        if (err instanceof GasAuthError) {
          setAuthError(err.message);
        } else {
          setAuthError('無法連線至 GAS 伺服器，請檢查網路或確認 GAS 已部署最新版 Code.gs');
        }
        return false;
      } finally {
        setIsUnlocking(false);
      }
    },
    [showToast]
  );

  const enterGuestDemo = useCallback(() => {
    setAuthError(null);
    setAuthState('guest');
    setSyncMode('demo');
    setData(MOCK_BOOTSTRAP_DATA);
    setActiveTripId(MOCK_BOOTSTRAP_DATA.trips[0].id);
    showToast('已進入訪客示範模式（可自由切換釜山／京都示範旅程）');
  }, [showToast]);

  const openLockScreen = useCallback(() => {
    setAuthError(null);
    setAuthState('locked');
  }, []);

  const lockAndLogout = useCallback(() => {
    clearPasscode();
    clearPendingMutations();
    clearTravelCache();
    setPasscode(null);
    setPendingQueue([]);
    setData(EMPTY_DATA);
    setAuthError(null);
    setAuthState('locked');
    setSyncMode('offline');
    showToast('已登出並清除此裝置的私人行程快取');
  }, [showToast]);

  const syncFromCloud = useCallback(
    async (silent = false) => {
      if (!gasEnabled || authState !== 'authenticated' || !passcode) {
        setSyncMode('demo');
        if (!silent) {
          showToast(
            authState === 'guest'
              ? '目前為訪客示範模式，請先解鎖以同步個人 Google Sheets'
              : '目前為示範模式（設定 VITE_GAS_API_URL 後即連線 Google Sheets）'
          );
        }
        return;
      }

      setIsSyncing(true);
      try {
        const allFlushed = await flushPendingMutations(passcode, silent);
        if (!allFlushed) {
          setSyncMode('offline');
          if (!silent) {
            showToast('網路尚未恢復，離線異動保留於待同步佇列');
          }
          return;
        }

        const remote = await fetchBootstrapFromGas(passcode);
        setData(remote);
        saveCachedBootstrap(remote);
        setSyncMode('synced');
        if (!silent) showToast('已與 Google Sheets 同步最新資料');
      } catch (err) {
        if (err instanceof GasAuthError) {
          handleUnauthorized(err.message);
          return;
        }
        console.warn('GAS 同步失敗，改用離線快取:', err);
        setSyncMode('offline');
        if (!silent) showToast('網路或 API 無法連線，已切換至離線快取模式');
      } finally {
        setIsSyncing(false);
      }
    },
    [authState, flushPendingMutations, gasEnabled, handleUnauthorized, passcode, showToast]
  );

  useEffect(() => {
    if (authState === 'authenticated') {
      void syncFromCloud(true);
    }
  }, [authState, syncFromCloud]);

  // 切換旅程時只載入該旅程專屬的景點池 data/pois/{tripId}.json，完全隔離不混雜
  useEffect(() => {
    let cancelled = false;
    void fetchLocalPois(activeTrip.id)
      .then((list) => {
        if (!cancelled) setPois(list);
      })
      .catch(() => {
        if (!cancelled) setPois([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTrip.id]);

  useEffect(() => {
    if (!gasEnabled || authState !== 'authenticated' || !passcode) return;
    const handleOnline = () => {
      void syncFromCloud(false);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authState, gasEnabled, passcode, syncFromCloud]);

  const syncMutation = useCallback(
    async (
      sheet: SheetName,
      action: 'create' | 'update' | 'delete',
      payload: Record<string, unknown>
    ) => {
      if (!gasEnabled || authState !== 'authenticated' || !passcode) return;

      const existingQueue = loadPendingMutations();
      if (existingQueue.length > 0 || !navigator.onLine) {
        const queuedItem: PendingMutation = {
          id: `mut-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sheet,
          action,
          payload,
          queuedAt: new Date().toISOString(),
        };
        const nextQueue = [...existingQueue, queuedItem];
        updatePendingQueue(nextQueue);
        if (navigator.onLine) {
          const ok = await flushPendingMutations(passcode, true);
          if (ok) {
            setSyncMode('synced');
            return;
          }
        }
        setSyncMode('offline');
        showToast(`離線暫存（待同步 ${nextQueue.length} 筆），連網後自動寫回雲端`);
        return;
      }

      try {
        await mutateGasSheet(sheet, action, payload, passcode);
        setSyncMode('synced');
      } catch (err) {
        if (err instanceof GasAuthError) {
          handleUnauthorized(err.message);
          return;
        }
        console.warn('雲端寫入失敗，加入離線待同步佇列:', err);
        const queuedItem: PendingMutation = {
          id: `mut-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sheet,
          action,
          payload,
          queuedAt: new Date().toISOString(),
        };
        const nextQueue = [...loadPendingMutations(), queuedItem];
        updatePendingQueue(nextQueue);
        setSyncMode('offline');
        showToast(`已暫存於待同步佇列（${nextQueue.length} 筆），恢復連線將自動寫回`);
      }
    },
    [
      authState,
      flushPendingMutations,
      gasEnabled,
      handleUnauthorized,
      passcode,
      showToast,
      updatePendingQueue,
    ]
  );

  // --- Trips CRUD ---
  const createTrip = useCallback(
    async (trip: Omit<TripItem, 'id'>, applyPackingTemplate = true) => {
      const slug = trip.country_code || 'trip';
      const newTrip: TripItem = {
        ...trip,
        id: `trip-${slug}-${Date.now().toString(36)}`,
      };

      const seededChecklist: ChecklistItem[] = applyPackingTemplate
        ? DEFAULT_PACKING_TEMPLATE.map((tpl, idx) => ({
            id: `chk-${Date.now()}-${idx}`,
            trip_id: newTrip.id,
            category: tpl.category,
            item_name: tpl.item_name,
            is_packed: false,
            note: tpl.note,
          }))
        : [];

      persist({
        ...data,
        trips: [...data.trips, newTrip],
        checklist: [...data.checklist, ...seededChecklist],
      });
      selectTrip(newTrip.id);
      showToast(`已建立新旅程：${newTrip.name}`);

      await syncMutation('Trips', 'create', { ...newTrip });
      for (const chk of seededChecklist) {
        await syncMutation('Checklist', 'create', { ...chk });
      }
    },
    [data, persist, selectTrip, showToast, syncMutation]
  );

  const updateTrip = useCallback(
    async (trip: TripItem) => {
      persist({
        ...data,
        trips: data.trips.map((t) => (t.id === trip.id ? trip : t)),
      });
      showToast(`已更新旅程設定：${trip.name}`);
      await syncMutation('Trips', 'update', { ...trip });
    },
    [data, persist, showToast, syncMutation]
  );

  const deleteTrip = useCallback(
    async (tripId: string) => {
      const remainingTrips = data.trips.filter((t) => t.id !== tripId);
      persist({
        ...data,
        trips: remainingTrips,
        itinerary: data.itinerary.filter((it) => it.trip_id !== tripId),
        accommodations: data.accommodations.filter((acc) => acc.trip_id !== tripId),
        expenses: data.expenses.filter((exp) => exp.trip_id !== tripId),
        checklist: data.checklist.filter((chk) => chk.trip_id !== tripId),
      });
      if (remainingTrips.length > 0 && activeTripId === tripId) {
        selectTrip(remainingTrips[0].id);
      }
      showToast('已刪除該旅程與其行程紀錄');
      await syncMutation('Trips', 'delete', { id: tripId });
    },
    [activeTripId, data, persist, selectTrip, showToast, syncMutation]
  );

  // --- Itinerary CRUD (auto-bound to activeTrip.id) ---
  const createItinerary = useCallback(
    async (item: Omit<ItineraryItem, 'id' | 'trip_id'>) => {
      const created: ItineraryItem = {
        ...item,
        id: `it-${Date.now()}`,
        trip_id: activeTrip.id,
      };
      persist({ ...data, itinerary: [...data.itinerary, created] });
      showToast(`已新增行程：${created.title}`);
      await syncMutation('Itinerary', 'create', { ...created });
    },
    [activeTrip.id, data, persist, showToast, syncMutation]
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
    async (item: Omit<AccommodationItem, 'id' | 'trip_id'>) => {
      const created: AccommodationItem = {
        ...item,
        id: `acc-${Date.now()}`,
        trip_id: activeTrip.id,
      };
      persist({ ...data, accommodations: [...data.accommodations, created] });
      showToast(`已新增住宿：${created.hotel_name}`);
      await syncMutation('Accommodations', 'create', { ...created });
    },
    [activeTrip.id, data, persist, showToast, syncMutation]
  );

  const updateAccommodation = useCallback(
    async (item: AccommodationItem) => {
      persist({
        ...data,
        accommodations: data.accommodations.map((acc) =>
          acc.id === item.id ? item : acc
        ),
      });
      showToast(`已更新住宿：${item.hotel_name}`);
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
    async (item: Omit<ExpenseItem, 'id' | 'trip_id'>) => {
      const created: ExpenseItem = {
        ...item,
        id: `exp-${Date.now()}`,
        trip_id: activeTrip.id,
      };
      persist({ ...data, expenses: [created, ...data.expenses] });
      showToast(`已記錄花費：${created.item_name}`);
      await syncMutation('Expenses', 'create', { ...created });
    },
    [activeTrip.id, data, persist, showToast, syncMutation]
  );

  const updateExpense = useCallback(
    async (item: ExpenseItem) => {
      persist({
        ...data,
        expenses: data.expenses.map((exp) => (exp.id === item.id ? item : exp)),
      });
      showToast(`已更新花費：${item.item_name}`);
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
    async (item: Omit<ChecklistItem, 'id' | 'trip_id'>) => {
      const created: ChecklistItem = {
        ...item,
        id: `chk-${Date.now()}`,
        trip_id: activeTrip.id,
      };
      persist({ ...data, checklist: [...data.checklist, created] });
      showToast(`已新增清單：${created.item_name}`);
      await syncMutation('Checklist', 'create', { ...created });
    },
    [activeTrip.id, data, persist, showToast, syncMutation]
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
    trips: data.trips,
    activeTrip,
    activeItinerary,
    activeAccommodations,
    activeExpenses,
    activeChecklist,
    pois,
    authState,
    passcode,
    authError,
    isUnlocking,
    syncMode,
    isSyncing,
    pendingCount: pendingQueue.length,
    toast,
    showToast,
    selectTrip,
    createTrip,
    updateTrip,
    deleteTrip,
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
  };
}
