import {
  BedDouble,
  CalendarDays,
  CheckSquare,
  MapPin,
  Wallet,
} from 'lucide-react';
import type { TabKey } from '../types/travel';

interface BottomNavProps {
  activeTab: TabKey;
  onChange: (tab: TabKey) => void;
}

const NAV_ITEMS: { key: TabKey; label: string; icon: typeof CalendarDays }[] = [
  { key: 'itinerary', label: '行程', icon: CalendarDays },
  { key: 'map', label: '地圖', icon: MapPin },
  { key: 'stays', label: '住宿', icon: BedDouble },
  { key: 'budget', label: '記帳', icon: Wallet },
  { key: 'packing', label: '打包/相簿', icon: CheckSquare },
];

export function BottomNav({ activeTab, onChange }: BottomNavProps) {
  return (
    <nav
      aria-label="主導覽列"
      className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md safe-bottom"
    >
      <div className="mx-auto grid max-w-xl grid-cols-5">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange(key)}
              className={`flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium transition-colors ${
                isActive
                  ? 'text-teal-700'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <span
                className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                  isActive ? 'bg-teal-50 text-teal-700' : ''
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.3 : 1.9} />
              </span>
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
