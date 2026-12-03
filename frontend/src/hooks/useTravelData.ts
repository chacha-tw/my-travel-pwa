import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchBootstrapFromGas,
  fetchLocalPois,
  GasAuthError,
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
import {
  clearPasscode,
  clearPendingMutations,
  clearTravelCache,
  loadCachedBootstrap,
  loadPasscode,
  loadPendingMutations,
  saveCachedBootstrap,
  savePasscode,
  savePendingMutations,
  type PendingMutation,
} from '../utils/storage';

export type SyncMode = 'synced' | 'offline' | 'demo';
export type AuthState = 'demo_unconfigured' | 'locked' | 'guest' | 'authenticated';

const EMPTY_DATA: TravelBootstrapData = {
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

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3000);
  }, []);

  const persist = useCallback(
    (next: TravelBootstrapData) => {
      setData(next);
      // 訪客示範模式不覆寫個人離線快取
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

  /**
   * Flush queued offline mutations FIFO to Google Sheets.
   * Returns true if all pending items synced cleanly (or queue was empty).
   */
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
        setAuthState('authenticated');
        setSyncMode('synced');
        showToast('解鎖成功，已載入你的私人行程資料');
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
    showToast('已進入訪客示範模式（所有操作僅為本機假資料）');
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
        // 先補送離線期間的本地異動，避免被雲端舊資料覆蓋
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
    void fetchLocalPois().then(setPois).catch(() => setPois([]));
  }, [authState, syncFromCloud]);

  // 裝置恢復網路連線時自動補同步離線佇列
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

      // 若已有未送出的離線佇列，維持順序加入佇列並嘗試依序送出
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
    authState,
    passcode,
    authError,
    isUnlocking,
    syncMode,
    isSyncing,
    pendingCount: pendingQueue.length,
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
  };
}
