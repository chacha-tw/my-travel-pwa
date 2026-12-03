import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
  Trash2,
  X,
} from 'lucide-react';
import type { DrivePhoto } from '../types/travel';
import { getPhotoDisplayUrl } from '../utils/photoUrl';

interface PhotoLightboxModalProps {
  photos: DrivePhoto[];
  initialIndex: number;
  getLinkedTitle?: (itineraryId?: string) => string | undefined;
  onClose: () => void;
  onDelete?: (photo: DrivePhoto) => Promise<void>;
}

export function PhotoLightboxModal({
  photos,
  initialIndex,
  getLinkedTitle,
  onClose,
  onDelete,
}: PhotoLightboxModalProps) {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1))
  );

  const safeIndex = Math.min(index, Math.max(0, photos.length - 1));
  const photo = photos[safeIndex];
  const hasMultiple = photos.length > 1;

  const goPrev = () => {
    setIndex((prev) => (prev > 0 ? prev - 1 : photos.length - 1));
  };

  const goNext = () => {
    setIndex((prev) => (prev < photos.length - 1 ? prev + 1 : 0));
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && photos.length > 1) {
        setIndex((prev) => (prev > 0 ? prev - 1 : photos.length - 1));
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        setIndex((prev) => (prev < photos.length - 1 ? prev + 1 : 0));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, photos.length]);

  if (!photo) return null;

  const linkedTitle = getLinkedTitle?.(photo.itineraryId);

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onDelete) return;
    if (!window.confirm(`確定要刪除照片「${photo.caption || photo.name}」嗎？`)) {
      return;
    }
    await onDelete(photo);
    if (photos.length <= 1) {
      onClose();
    } else if (safeIndex >= photos.length - 1) {
      setIndex(Math.max(0, safeIndex - 1));
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/95 p-4"
    >
      {/* Top counter & actions */}
      <div className="absolute inset-x-4 top-4 flex items-center justify-between">
        <span className="rounded-full bg-white/15 px-3 py-1 font-mono text-xs font-semibold text-white">
          {safeIndex + 1} / {photos.length}
        </span>

        <div className="flex items-center gap-2">
          {photo.fullUrl && !photo.fullUrl.startsWith('data:') && (
            <a
              href={photo.fullUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
              title="開啟原圖"
              aria-label="開啟原圖"
            >
              <ExternalLink className="h-5 w-5" />
            </a>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={handleDelete}
              className="rounded-full bg-rose-500/20 p-2 text-rose-300 hover:bg-rose-500/40"
              title="刪除照片"
              aria-label="刪除照片"
            >
              <Trash2 className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
            aria-label="關閉預覽"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main high-res image with prev/next buttons */}
      <div className="relative flex w-full max-w-3xl items-center justify-center">
        {hasMultiple && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            className="absolute left-1 z-10 rounded-full bg-black/55 p-2.5 text-white hover:bg-black/80"
            aria-label="上一張"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        <img
          src={getPhotoDisplayUrl(photo, 'full')}
          alt={photo.caption || photo.name}
          onClick={(e) => e.stopPropagation()}
          className="max-h-[74vh] max-w-full rounded-2xl object-contain shadow-2xl"
        />

        {hasMultiple && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            className="absolute right-1 z-10 rounded-full bg-black/55 p-2.5 text-white hover:bg-black/80"
            aria-label="下一張"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-4 max-w-md space-y-1.5 text-center"
      >
        {linkedTitle && (
          <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/20 px-3 py-0.5 text-xs font-semibold text-teal-200">
            <MapPin className="h-3 w-3" />
            {linkedTitle}
          </span>
        )}
        {photo.caption && (
          <p className="text-sm font-semibold text-white">{photo.caption}</p>
        )}
        <p className="text-[11px] text-slate-400">{photo.name}</p>
      </div>
    </div>
  );
}
