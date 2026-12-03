import { useCallback, useEffect, useState } from 'react';
import {
  deleteDrivePhotoFromGas,
  fetchDrivePhotosFromGas,
  GasAuthError,
  isGasConfigured,
  uploadDrivePhotoToGas,
} from '../api/gasClient';
import { MOCK_PHOTOS_BY_TRIP_DAY } from '../data/mockData';
import type { DrivePhoto } from '../types/travel';
import { compressImageFile } from '../utils/imageCompress';
import { loadCachedPhotos, saveCachedPhotos } from '../utils/storage';
import type { AuthState } from './useTravelData';

export interface UploadPhotoResult {
  ok: boolean;
  error?: string;
}

interface UseDayPhotosOptions {
  tripId: string;
  selectedDay: number;
  authState: AuthState;
  passcode: string | null;
  onUnauthorized: (message?: string) => void;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

export function useDayPhotos({
  tripId,
  selectedDay,
  authState,
  passcode,
  onUnauthorized,
  onNotify,
  onError,
}: UseDayPhotosOptions) {
  const dayFolder = `Day${selectedDay}`;
  const cacheKey = `${tripId}::${dayFolder}`;
  const isAuthenticatedCloud =
    isGasConfigured() && authState === 'authenticated' && Boolean(passcode);

  const [photosByKey, setPhotosByKey] = useState<Record<string, DrivePhoto[]>>(() => {
    if (!isAuthenticatedCloud) {
      return { ...MOCK_PHOTOS_BY_TRIP_DAY };
    }
    const initialCached = loadCachedPhotos<DrivePhoto>(cacheKey);
    return initialCached ? { [cacheKey]: initialCached } : {};
  });
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);

  const cachedForDay =
    isAuthenticatedCloud && photosByKey[cacheKey] === undefined
      ? loadCachedPhotos<DrivePhoto>(cacheKey)
      : null;

  const photos: DrivePhoto[] =
    photosByKey[cacheKey] ??
    cachedForDay ??
    (!isAuthenticatedCloud ? (MOCK_PHOTOS_BY_TRIP_DAY[cacheKey] ?? []) : []);

  const refreshPhotos = useCallback(
    async (silent = false) => {
      if (!isGasConfigured() || authState !== 'authenticated' || !passcode) {
        setPhotosByKey((prev) =>
          prev[cacheKey] !== undefined
            ? prev
            : { ...prev, [cacheKey]: MOCK_PHOTOS_BY_TRIP_DAY[cacheKey] ?? [] }
        );
        return;
      }

      const localCached = loadCachedPhotos<DrivePhoto>(cacheKey);
      if (localCached) {
        setPhotosByKey((prev) =>
          prev[cacheKey] !== undefined ? prev : { ...prev, [cacheKey]: localCached }
        );
      }

      setRefreshing(true);
      try {
        const remote = await fetchDrivePhotosFromGas(tripId, dayFolder, passcode);
        setPhotosByKey((prev) => ({ ...prev, [cacheKey]: remote }));
        saveCachedPhotos(cacheKey, remote);
      } catch (err) {
        if (err instanceof GasAuthError) {
          onUnauthorized(err.message);
          return;
        }
        const fallback = loadCachedPhotos<DrivePhoto>(cacheKey) ?? [];
        setPhotosByKey((prev) => ({ ...prev, [cacheKey]: fallback }));
        if (!silent) {
          onNotify('無法連線相簿，已顯示本機快取照片');
        }
      } finally {
        setRefreshing(false);
      }
    },
    [authState, cacheKey, dayFolder, onNotify, onUnauthorized, passcode, tripId]
  );

  useEffect(() => {
    void refreshPhotos(true);
  }, [refreshPhotos]);

  const uploadPhoto = useCallback(
    async (params: {
      file: File;
      itineraryId?: string;
      caption?: string;
    }): Promise<UploadPhotoResult> => {
      setUploading(true);
      try {
        const compressed = await compressImageFile(params.file);

        if (!isGasConfigured() || authState !== 'authenticated' || !passcode) {
          const demoPhoto: DrivePhoto = {
            id: `local-${Date.now()}`,
            name: compressed.fileName,
            thumbnailUrl: compressed.dataUrl,
            fullUrl: compressed.dataUrl,
            createdAt: new Date().toISOString(),
            itineraryId: params.itineraryId || '',
            caption: params.caption?.trim() || '',
          };
          setPhotosByKey((prev) => ({
            ...prev,
            [cacheKey]: [...(prev[cacheKey] ?? []), demoPhoto],
          }));
          onNotify(`示範模式：已加入 ${dayFolder} 本機預覽（${compressed.sizeKb} KB）`);
          return { ok: true };
        }

        const uploaded = await uploadDrivePhotoToGas(
          {
            tripId,
            dayFolder,
            fileName: compressed.fileName,
            mimeType: compressed.mimeType,
            base64Data: compressed.base64Data,
            itineraryId: params.itineraryId,
            caption: params.caption,
          },
          passcode
        );

        setPhotosByKey((prev) => {
          const nextList = [...(prev[cacheKey] ?? []), uploaded];
          saveCachedPhotos(cacheKey, nextList);
          return { ...prev, [cacheKey]: nextList };
        });

        onNotify(`已壓縮（${compressed.sizeKb} KB）並上傳至 Drive/${tripId}/${dayFolder}`);
        return { ok: true };
      } catch (err) {
        if (err instanceof GasAuthError) {
          onUnauthorized(err.message);
          return { ok: false, error: err.message };
        }
        const message =
          err instanceof Error
            ? err.message
            : '上傳失敗，請確認 GAS 已更新部署最新版 Code.gs';
        const fullError = `照片上傳失敗：${message}`;
        onError(fullError);
        return { ok: false, error: fullError };
      } finally {
        setUploading(false);
      }
    },
    [authState, cacheKey, dayFolder, onError, onNotify, onUnauthorized, passcode, tripId]
  );

  const deletePhoto = useCallback(
    async (photo: DrivePhoto): Promise<void> => {
      setPhotosByKey((prev) => {
        const nextList = (prev[cacheKey] ?? []).filter((p) => p.id !== photo.id);
        if (authState === 'authenticated') {
          saveCachedPhotos(cacheKey, nextList);
        }
        return { ...prev, [cacheKey]: nextList };
      });

      if (
        !isGasConfigured() ||
        authState !== 'authenticated' ||
        !passcode ||
        photo.id.startsWith('local-') ||
        photo.id.startsWith('demo-')
      ) {
        onNotify('已移除照片');
        return;
      }

      try {
        await deleteDrivePhotoFromGas(photo.id, passcode);
        onNotify('已將照片移至 Google Drive 垃圾桶');
      } catch (err) {
        if (err instanceof GasAuthError) {
          onUnauthorized(err.message);
          return;
        }
        const message =
          err instanceof Error ? err.message : '刪除雲端照片失敗，請重新整理確認';
        onError(`刪除照片失敗：${message}`);
        void refreshPhotos(true);
      }
    },
    [authState, cacheKey, onError, onNotify, onUnauthorized, passcode, refreshPhotos]
  );

  return {
    dayFolder,
    photos,
    loadingPhotos: refreshing,
    uploadingPhoto: uploading,
    refreshPhotos,
    uploadPhoto,
    deletePhoto,
  };
}
