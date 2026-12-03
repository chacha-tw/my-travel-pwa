import { Check, Copy, Maximize2, Navigation, X } from 'lucide-react';
import { useState } from 'react';
import type { AccommodationItem } from '../types/travel';
import { buildGoogleMapsDirectionsUrl } from '../utils/geo';

interface DriverCardModalProps {
  accommodation: AccommodationItem;
  onClose: () => void;
}

export function DriverCardModal({ accommodation, onClose }: DriverCardModalProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(accommodation.local_address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures on insecure contexts
    }
  };

  const navUrl = buildGoogleMapsDirectionsUrl({
    destinationName: accommodation.local_address || accommodation.hotel_name,
    destinationLat: accommodation.lat,
    destinationLng: accommodation.lng,
    travelMode: 'driving',
    launchNavigation: true,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="給司機看大字地址卡"
      className="fixed inset-0 z-50 flex flex-col justify-between bg-slate-950 p-6 text-white"
    >
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-xs font-semibold tracking-wide text-amber-300">
          <Maximize2 className="h-3.5 w-3.5" />
          TAXI / 司機專用大字地址卡
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"
          aria-label="關閉全螢幕大字卡"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      <div className="my-auto py-8 text-center">
        <p className="mb-3 text-base font-medium text-teal-300">
          ここへお願いします · Please take me here
        </p>
        <h2 className="mb-6 text-2xl font-bold text-slate-200 sm:text-3xl">
          {accommodation.hotel_name}
        </h2>
        <div className="rounded-3xl border-2 border-amber-400/70 bg-white px-5 py-8 text-slate-950 shadow-2xl">
          <p className="break-words text-3xl font-black leading-snug tracking-wide sm:text-5xl">
            {accommodation.local_address}
          </p>
        </div>
        {accommodation.notes && (
          <p className="mt-5 text-sm text-slate-300">{accommodation.notes}</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 safe-bottom">
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center justify-center gap-2 rounded-2xl bg-white/15 py-3.5 text-sm font-semibold text-white hover:bg-white/25"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
          {copied ? '已複製地址' : '複製當地地址'}
        </button>
        <a
          href={navUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 rounded-2xl bg-teal-600 py-3.5 text-sm font-semibold text-white hover:bg-teal-500"
        >
          <Navigation className="h-4 w-4" />
          開啟車用導航
        </a>
      </div>
    </div>
  );
}
