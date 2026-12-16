import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

interface OfflineIndicatorProps {
  onOpenOfflineMode?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = () => {
  const [needRefreshToast, setNeedRefreshToast] = useState(false);

  useEffect(() => {
    const onNeedRefresh = () => {
      setNeedRefreshToast(true);
    };

    window.addEventListener('kinetik:pwa-need-refresh', onNeedRefresh);
    return () => {
      window.removeEventListener('kinetik:pwa-need-refresh', onNeedRefresh);
    };
  }, []);

  if (!needRefreshToast) {
    return null;
  }

  return (
    <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 lg:right-auto z-50 flex items-center justify-between gap-3 rounded-lg bg-[#1A2234] px-3.5 py-2.5 text-xs font-medium text-white shadow-xl border border-sky-400/35">
      <span className="flex items-center gap-2 min-w-0">
        <RefreshCw className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span>Đã có bản cập nhật mới cho ứng dụng.</span>
      </span>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => window.__kinetikUpdateSW?.(true)}
          className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-[#0B1220] text-[11px] font-semibold cursor-pointer"
        >
          Cập nhật
        </button>
        <button
          type="button"
          onClick={() => setNeedRefreshToast(false)}
          aria-label="Đóng thông báo"
          className="p-1 text-white/70 hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
