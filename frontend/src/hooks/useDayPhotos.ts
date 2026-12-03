import { useCallback, useEffect, useState } from 'react';
import {
  deleteDrivePhotoFromGas,
  fetchDrivePhotosFromGas,
  GasAuthError,
  isGasConfigured,
  uploadDrivePhotoToGas,
} from '../api/gasClient';
import { MOCK_PHOTOS_BY_DAY } from '../data/mockData';
import type { DrivePhoto } from '../types/travel';
import { compressImageFile } from '../utils/imageCompress';
import { loadCachedPhotos, saveCachedPhotos } from '../utils/storage';
import type { AuthState } from './useTravelData';

export interface UploadPhotoResult {
  ok: boolean;
  error?: string;
}

interface UseDayPhotosOptions {
  selectedDay: number;
  authState: AuthState;
  passcode: string | null;
  onUnauthorized: (message?: string) => void;
  onNotify: (message: string) => void;
  onError: (message: string) => void;
}

export function useDayPhotos({
  selectedDay,
  authState,
  passcode,
  onUnauthorized,
  onNotify,
  onError,
}: UseDayPhotosOptions) {
  const dayFolder = `Day${selectedDay}`;
  const [photosByFolder, setPhotosByFolder] = useState<Record<string, DrivePhoto[]>>(
    () => ({ ...MOCK_PHOTOS_BY_DAY })
  );
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);

  const photos = photosByFolder[dayFolder] ?? [];

  const refreshPhotos = useCallback(
    async (silent = false) => {
      if (!isGasConfigured() || authState !== 'authenticated' || !passcode) {
        setPhotosByFolder((prev) =>
          prev[dayFolder] !== undefined
            ? prev
            : { ...prev, [dayFolder]: MOCK_PHOTOS_BY_DAY[dayFolder] ?? [] }
        );
        return;
      }

      setLoading(true);
      try {
        const remote = await fetchDrivePhotosFromGas(dayFolder, passcode);
        setPhotosByFolder((prev) => ({ ...prev, [dayFolder]: remote }));
        saveCachedPhotos(dayFolder, remote);
      } catch (err) {
        if (err instanceof GasAuthError) {
          onUnauthorized(err.message);
          return;
        }
        const cached = loadCachedPhotos<DrivePhoto>(dayFolder) ?? [];
        setPhotosByFolder((prev) => ({ ...prev, [dayFolder]: cached }));
        if (!silent) {
          onNotify('無法連線相簿，已顯示本機快取照片');
        }
      } finally {
        setLoading(false);
      }
    },
    [authState, dayFolder, onNotify, onUnauthorized, passcode]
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

        // 示範模式或尚未設定 GAS：本機即時預覽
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
          setPhotosByFolder((prev) => ({
            ...prev,
            [dayFolder]: [...(prev[dayFolder] ?? []), demoPhoto],
          }));
          onNotify(`示範模式：已加入 ${dayFolder} 本機預覽（${compressed.sizeKb} KB）`);
          return { ok: true };
        }

        const uploaded = await uploadDrivePhotoToGas(
          {
            dayFolder,
            fileName: compressed.fileName,
            mimeType: compressed.mimeType,
            base64Data: compressed.base64Data,
            itineraryId: params.itineraryId,
            caption: params.caption,
          },
          passcode
        );

        setPhotosByFolder((prev) => {
          const nextList = [...(prev[dayFolder] ?? []), uploaded];
          saveCachedPhotos(dayFolder, nextList);
          return { ...prev, [dayFolder]: nextList };
        });

        onNotify(`已壓縮（${compressed.sizeKb} KB）並上傳至 Drive/${dayFolder}`);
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
    [authState, dayFolder, onError, onNotify, onUnauthorized, passcode]
  );

  const deletePhoto = useCallback(
    async (photo: DrivePhoto): Promise<void> => {
      // 樂觀移除
      setPhotosByFolder((prev) => {
        const nextList = (prev[dayFolder] ?? []).filter((p) => p.id !== photo.id);
        if (authState === 'authenticated') {
          saveCachedPhotos(dayFolder, nextList);
        }
        return { ...prev, [dayFolder]: nextList };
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
    [authState, dayFolder, onError, onNotify, onUnauthorized, passcode, refreshPhotos]
  );

  return {
    dayFolder,
    photos,
    loadingPhotos: loading,
    uploadingPhoto: uploading,
    refreshPhotos,
    uploadPhoto,
    deletePhoto,
  };
}
