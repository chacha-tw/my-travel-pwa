import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Copy,
  ImagePlus,
  Loader2,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { UploadPhotoResult } from '../hooks/useDayPhotos';
import type { ItineraryItem } from '../types/travel';
import { PhotoEditorModal } from './PhotoEditorModal';

interface PhotoUploadModalProps {
  dayNum: number;
  dayItinerary: ItineraryItem[];
  defaultItineraryId?: string;
  uploading: boolean;
  onClose: () => void;
  onUpload: (params: {
    file: File;
    itineraryId?: string;
    caption?: string;
  }) => Promise<UploadPhotoResult>;
}

export function PhotoUploadModal({
  dayNum,
  dayItinerary,
  defaultItineraryId = '',
  uploading,
  onClose,
  onUpload,
}: PhotoUploadModalProps) {
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [editedFile, setEditedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const [itineraryId, setItineraryId] = useState(defaultItineraryId);
  const [caption, setCaption] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedError, setCopiedError] = useState(false);

  const activeFile = editedFile ?? originalFile;

  useEffect(() => {
    if (!activeFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(activeFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [activeFile]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOriginalFile(file);
    setEditedFile(null);
    setErrorMessage(null);
  };

  const handleCopyError = async () => {
    if (!errorMessage) return;
    try {
      await navigator.clipboard.writeText(errorMessage);
      setCopiedError(true);
      setTimeout(() => setCopiedError(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFile || uploading) return;
    setErrorMessage(null);
    const result = await onUpload({
      file: activeFile,
      itineraryId: itineraryId || undefined,
      caption: caption.trim() || undefined,
    });
    if (result.ok) {
      onClose();
    } else {
      setErrorMessage(result.error || '上傳失敗，請稍後再試');
    }
  };

  const linkedStopTitle = dayItinerary
    .find((it) => it.id === itineraryId)
    ?.title.split(/[（(＆&→]/)[0]
    ?.trim();

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4">
        <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Camera className="h-5 w-5 text-teal-700" />
              <h2 className="text-base font-bold text-slate-900">
                上傳 Day {dayNum} 精選照片
              </h2>
            </div>
            <button
              type="button"
              disabled={uploading}
              onClick={onClose}
              className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="關閉"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 text-sm">
            {/* File picker & preview */}
            <label className="group flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 transition hover:border-teal-500 hover:bg-teal-50/40">
              {previewUrl ? (
                <div className="relative w-full">
                  <img
                    src={previewUrl}
                    alt="待上傳預覽"
                    className="max-h-60 w-full object-cover"
                  />
                  {editedFile && (
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-bold text-slate-950 shadow-xs">
                      <Sparkles className="h-3 w-3" />
                      已套用貼圖 / 馬賽克
                    </span>
                  )}
                  <span className="absolute bottom-2 right-2 rounded-full bg-slate-900/75 px-3 py-1 text-[11px] font-semibold text-white">
                    點此更換照片
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-100 text-teal-700">
                    <ImagePlus className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-bold text-slate-700">
                    點此選擇照片或開啟相機拍照
                  </p>
                  <p className="text-xs text-slate-400">
                    選好後可直接原圖上傳，或點編輯加上貼圖與馬賽克
                  </p>
                </div>
              )}
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                disabled={uploading}
                className="hidden"
              />
            </label>

            {/* Optional Sticker / Mosaic Editor trigger */}
            {originalFile && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setEditorOpen(true)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 py-2.5 text-xs font-bold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  {editedFile ? '重新編輯貼圖 / 馬賽克' : '編輯貼圖 / 馬賽克（選用）'}
                </button>
                {editedFile && (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => setEditedFile(null)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    title="捨棄編輯並還原原圖"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    還原原圖
                  </button>
                )}
              </div>
            )}

            {/* Optional bind to itinerary item */}
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                關聯到哪個行程點（選填）
              </label>
              <select
                value={itineraryId}
                onChange={(e) => setItineraryId(e.target.value)}
                disabled={uploading}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                <option value="">不指定（歸類於 Day {dayNum} 當日相簿）</option>
                {dayItinerary.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.time_slot} · {item.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Caption */}
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                照片說明 / 心得（選填，匯出遊記會帶入）
              </label>
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                disabled={uploading}
                placeholder="例：海雲台夕陽超美！一定要搶傍晚班次"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>

            {/* Persistent, copyable error panel */}
            {errorMessage && (
              <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <p className="select-all break-all font-medium leading-relaxed">
                      {errorMessage}
                    </p>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleCopyError}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                  >
                    {copiedError ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedError ? '已複製錯誤訊息' : '複製錯誤訊息'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={uploading}
                onClick={onClose}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={!activeFile || uploading}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-50"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    壓縮上傳中...
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    {editedFile ? `上傳編輯版至 Day ${dayNum}` : `直接上傳至 Day ${dayNum}`}
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      {editorOpen && originalFile && (
        <PhotoEditorModal
          file={originalFile}
          dayNum={dayNum}
          defaultLocationLabel={linkedStopTitle}
          onCancel={() => setEditorOpen(false)}
          onApply={(newFile) => {
            setEditedFile(newFile);
            setEditorOpen(false);
          }}
        />
      )}
    </>
  );
}
