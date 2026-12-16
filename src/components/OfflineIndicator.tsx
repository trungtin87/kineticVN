import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, Wifi, WifiOff, X } from 'lucide-react';

interface OfflineIndicatorProps {
  onOpenOfflineMode?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ onOpenOfflineMode }) => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [reconnectedToast, setReconnectedToast] = useState(false);
  const [offlineReadyToast, setOfflineReadyToast] = useState(false);
  const [needRefreshToast, setNeedRefreshToast] = useState(false);
  const wasOfflineRef = useRef(typeof navigator !== 'undefined' ? !navigator.onLine : false);

  useEffect(() => {
    let reconnectTimer: number | null = null;
    let readyTimer: number | null = null;

    const onOnline = () => {
      setIsOnline(true);
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setReconnectedToast(true);
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(() => setReconnectedToast(false), 3200);
      }
    };

    const onOffline = () => {
      wasOfflineRef.current = true;
      setIsOnline(false);
      setReconnectedToast(false);
    };

    const onOfflineReady = () => {
      setOfflineReadyToast(true);
      if (readyTimer) window.clearTimeout(readyTimer);
      readyTimer = window.setTimeout(() => setOfflineReadyToast(false), 4500);
    };

    const onNeedRefresh = () => {
      setNeedRefreshToast(true);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('kinetik:pwa-offline-ready', onOfflineReady);
    window.addEventListener('kinetik:pwa-need-refresh', onNeedRefresh);

    return () => {
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (readyTimer) window.clearTimeout(readyTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('kinetik:pwa-offline-ready', onOfflineReady);
      window.removeEventListener('kinetik:pwa-need-refresh', onNeedRefresh);
    };
  }, []);

  if (!isOnline) {
    return (
      <button
        type="button"
        onClick={onOpenOfflineMode}
        className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 lg:right-auto z-50 flex items-center justify-between gap-2.5 rounded-lg bg-amber-600/95 hover:bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg border border-amber-300/35 text-left transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            Đang ngoại tuyến — Chỉnh sửa, xem trước &amp; xuất MP4 vẫn hoạt động
          </span>
        </span>
        {onOpenOfflineMode && (
          <span className="text-[11px] font-semibold underline shrink-0">Chi tiết</span>
        )}
      </button>
    );
  }

  if (needRefreshToast) {
    return (
      <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 lg:right-auto z-50 flex items-center justify-between gap-3 rounded-lg bg-[#1A2234] px-3.5 py-2.5 text-xs font-medium text-white shadow-xl border border-sky-400/35">
        <span className="flex items-center gap-2 min-w-0">
          <RefreshCw className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>Đã có bản cập nhật mới cho chế độ ngoại tuyến.</span>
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
  }

  if (offlineReadyToast) {
    return (
      <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 lg:right-auto z-50 flex items-center justify-between gap-2.5 rounded-lg bg-emerald-700/95 px-3 py-2 text-xs font-medium text-white shadow-lg border border-emerald-300/35">
        <span className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Ứng dụng đã sẵn sàng dùng ngoại tuyến trên thiết bị.</span>
        </span>
        <button
          type="button"
          onClick={() => setOfflineReadyToast(false)}
          aria-label="Đóng thông báo"
          className="p-0.5 text-white/80 hover:text-white cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  if (reconnectedToast) {
    return (
      <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 lg:right-auto z-50 flex items-center gap-2 rounded-lg bg-emerald-700/95 px-3 py-2 text-xs font-medium text-white shadow-lg border border-emerald-300/35">
        <Wifi className="w-3.5 h-3.5 shrink-0" />
        <span>Đã kết nối mạng trở lại.</span>
      </div>
    );
  }

  return null;
};
