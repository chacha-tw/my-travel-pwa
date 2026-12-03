import { ExternalLink, MapPin, Trash2, X } from 'lucide-react';
import type { DrivePhoto } from '../types/travel';

interface PhotoLightboxModalProps {
  photo: DrivePhoto;
  linkedTitle?: string;
  onClose: () => void;
  onDelete?: (photo: DrivePhoto) => Promise<void>;
}

export function PhotoLightboxModal({
  photo,
  linkedTitle,
  onClose,
  onDelete,
}: PhotoLightboxModalProps) {
  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onDelete) return;
    if (!window.confirm(`確定要刪除照片「${photo.caption || photo.name}」嗎？`)) {
      return;
    }
    await onDelete(photo);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/95 p-4"
    >
      <div className="absolute right-4 top-4 flex items-center gap-2">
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

      <img
        src={photo.thumbnailUrl}
        alt={photo.caption || photo.name}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[75vh] max-w-full rounded-2xl object-contain shadow-2xl"
      />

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
