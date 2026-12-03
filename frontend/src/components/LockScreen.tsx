import { useState } from 'react';
import {
  AlertCircle,
  Compass,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Sparkles,
} from 'lucide-react';

interface LockScreenProps {
  error: string | null;
  isUnlocking: boolean;
  onUnlock: (passcode: string) => Promise<boolean>;
  onEnterGuestDemo: () => void;
}

export function LockScreen({
  error,
  isUnlocking,
  onUnlock,
  onEnterGuestDemo,
}: LockScreenProps) {
  const [input, setInput] = useState('');
  const [showText, setShowText] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isUnlocking) return;
    await onUnlock(input);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-teal-900 via-slate-900 to-slate-950 px-5 py-10 text-white">
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/95 p-6 text-slate-900 shadow-2xl backdrop-blur-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-md">
            <Compass className="h-8 w-8" />
          </div>
          <h1 className="text-xl font-black tracking-tight text-slate-900">
            My Travel PWA
          </h1>
          <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
            <Lock className="h-3 w-3" />
            私人行程與個資保護中
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="travel-passcode"
              className="mb-1.5 block text-xs font-bold text-slate-700"
            >
              請輸入解鎖通行碼（GAS `APP_PASSCODE`）
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="travel-passcode"
                type={showText ? 'text' : 'password'}
                autoComplete="current-password"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="輸入你的專屬通行碼"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-11 text-sm font-medium text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowText((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                aria-label={showText ? '隱藏通行碼' : '顯示通行碼'}
              >
                {showText ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isUnlocking || !input.trim()}
            className="w-full rounded-2xl bg-teal-700 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-50"
          >
            {isUnlocking ? '驗證通行碼中...' : '解鎖進入我的行程'}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-slate-200" />
          <span className="text-[11px] font-medium text-slate-400">或</span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        <button
          type="button"
          onClick={onEnterGuestDemo}
          className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
        >
          <Sparkles className="h-4 w-4 text-amber-500" />
          訪客示範模式瀏覽（僅顯示假資料）
        </button>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-400">
          驗證成功後會記憶於此裝置本機，離線時仍可檢視快取行程；公用裝置使用完請點右上角「鎖定登出」。
        </p>
      </div>
    </div>
  );
}
