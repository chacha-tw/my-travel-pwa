import type { DrivePhoto } from '../types/travel';

export type PhotoSizeVariant = 'mini' | 'grid' | 'full';

const SIZE_WIDTH_MAP: Record<PhotoSizeVariant, number> = {
  mini: 320, // 行程卡與橫向預覽列小縮圖 (~10-15 KB)
  grid: 480, // 每日相簿格狀預覽 (~25-40 KB)
  full: 1200, // 燈箱全螢幕高畫質檢視
};

/**
 * Dynamically pick an appropriate Google Drive thumbnail size without changing GAS backend.
 * Keeps data URLs / non-Drive URLs untouched.
 */
export function getPhotoDisplayUrl(
  photo: DrivePhoto,
  variant: PhotoSizeVariant
): string {
  const url = photo.thumbnailUrl || photo.fullUrl;
  if (!url) return '';

  if (url.includes('drive.google.com/thumbnail')) {
    const targetWidth = SIZE_WIDTH_MAP[variant];
    if (/([?&])sz=w\d+/i.test(url)) {
      return url.replace(/([?&])sz=w\d+/i, `$1sz=w${targetWidth}`);
    }
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}sz=w${targetWidth}`;
  }

  return url;
}
