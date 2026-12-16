import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Type,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useHopThoai } from '../hooks/useHopThoai';
import {
  CORE_OFFLINE_FONT_IDS,
  getOfflineDiagnostics,
  OfflineDiagnostics,
  precacheCoreFonts,
  precacheFFmpegCore,
  requestPersistentStorage,
} from '../utils/offlineManager';

interface OfflineModeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const OfflineModeModal: React.FC<OfflineModeModalProps> = ({ isOpen, onClose }) => {
  const [diag, setDiag] = useState<OfflineDiagnostics | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);

  const [fontBusy, setFontBusy] = useState(false);
  const [fontProgress, setFontProgress] = useState<{ done: number; total: number; name: string } | null>(
    null
  );
  const [ffmpegBusy, setFfmpegBusy] = useState(false);
  const [ffmpegMsg, setFfmpegMsg] = useState('');
  const [persistBusy, setPersistBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);

  const khungRef = useRef<HTMLDivElement>(null);
  useHopThoai(isOpen, fontBusy || ffmpegBusy ? null : onClose, khungRef);

  const refreshDiagnostics = useCallback(async () => {
    setLoadingDiag(true);
    try {
      const next = await getOfflineDiagnostics();
      setDiag(next);
    } finally {
      setLoadingDiag(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    refreshDiagnostics();

    const onNetChange = () => {
      refreshDiagnostics();
    };
    window.addEventListener('online', onNetChange);
    window.addEventListener('offline', onNetChange);
    return () => {
      window.removeEventListener('online', onNetChange);
      window.removeEventListener('offline', onNetChange);
    };
  }, [isOpen, refreshDiagnostics]);

  if (!isOpen) return null;

  const isOnline = diag?.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  const usagePct =
    diag && diag.quotaMB > 0 ? Math.min(100, Math.round((diag.usageMB / diag.quotaMB) * 100)) : 0;

  const handlePrecacheFonts = async () => {
    if (fontBusy || !isOnline) return;
    setFontBusy(true);
    setNotice(null);
    setFontProgress({ done: 0, total: CORE_OFFLINE_FONT_IDS.length, name: '' });
    try {
      const count = await precacheCoreFonts((done, total, name) => {
        setFontProgress({ done, total, name });
      });
      setNotice({
        type: 'ok',
        text: `Đã tải và lưu sẵn ${count}/${CORE_OFFLINE_FONT_IDS.length} font tiếng Việt thông dụng để dùng khi mất mạng.`,
      });
      await refreshDiagnostics();
    } catch {
      setNotice({
        type: 'warn',
        text: 'Không thể tải đầy đủ font chữ lúc này. Vui lòng thử lại khi kết nối ổn định hơn.',
      });
    } finally {
      setFontBusy(false);
      setFontProgress(null);
    }
  };

  const handlePrecacheFFmpeg = async () => {
    if (ffmpegBusy || !isOnline) return;
    setFfmpegBusy(true);
    setNotice(null);
    setFfmpegMsg('Đang chuẩn bị tải...');
    try {
      const ok = await precacheFFmpegCore((msg) => setFfmpegMsg(msg));
      if (ok) {
        setNotice({
          type: 'ok',
          text: 'Đã lưu bộ xuất dự phòng FFmpeg (~30 MB). Giờ bạn có thể xuất video ngay cả khi không có mạng.',
        });
      } else {
        setNotice({
          type: 'warn',
          text: 'Chưa tải được FFmpeg từ máy chủ CDN. Bạn vẫn có thể xuất MP4 qua WebCodecs nếu máy hỗ trợ.',
        });
      }
      await refreshDiagnostics();
    } finally {
      setFfmpegBusy(false);
      setFfmpegMsg('');
    }
  };

  const handleRequestPersist = async () => {
    if (persistBusy) return;
    setPersistBusy(true);
    setNotice(null);
    try {
      const granted = await requestPersistentStorage();
      setNotice(
        granted
          ? {
              type: 'ok',
              text: 'Trình duyệt đã bật chế độ bảo vệ dữ liệu — dự án, âm thanh và font đã lưu sẽ ít bị tự xóa khi đầy bộ nhớ.',
            }
          : {
              type: 'warn',
              text: 'Thiết bị chưa cấp quyền lưu trữ cố định tự động. Hãy cài ứng dụng ra Màn hình chính để ổn định hơn.',
            }
      );
      await refreshDiagnostics();
    } finally {
      setPersistBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Chế độ hoạt động ngoại tuyến"
    >
      <div
        ref={khungRef}
        className="w-full sm:max-w-lg max-h-[92dvh] bg-[#14171F] border border-white/12 rounded-t-2xl sm:rounded-xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/8 bg-[#11131A] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                isOnline ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/20 text-amber-400'
              }`}
            >
              {isOnline ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                Hoạt động ngoại tuyến trên điện thoại
              </h2>
              <p className="text-[11px] text-[#8E95A5] truncate">
                {isOnline
                  ? 'Đang trực tuyến — Chuẩn bị sẵn để dùng khi không có mạng'
                  : 'Đang mất mạng — Dữ liệu & bộ xuất đã lưu sẵn trên máy'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={refreshDiagnostics}
              disabled={loadingDiag || fontBusy || ffmpegBusy}
              title="Kiểm tra lại"
              aria-label="Kiểm tra lại trạng thái ngoại tuyến"
              className="p-1.5 text-[#8E95A5] hover:text-white hover:bg-white/8 rounded-md transition-colors cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-4 h-4 ${loadingDiag ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={fontBusy || ffmpegBusy}
              aria-label="Đóng"
              className="p-1.5 text-[#8E95A5] hover:text-white hover:bg-white/8 rounded-md transition-colors cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Status Summary Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3 space-y-1">
              <div className="text-[10.5px] text-[#7C8496]">Bộ nhớ ứng dụng (SW)</div>
              <div className="text-xs font-semibold flex items-center gap-1.5">
                {diag?.swControlled ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300">Sẵn sàng mở offline</span>
                  </>
                ) : (
                  <>
                    <Loader2 className="w-3.5 h-3.5 text-[#8E95A5] shrink-0" />
                    <span className="text-[#CBD5E1]">
                      {diag?.swSupported ? 'Đang kích hoạt...' : 'Chưa hỗ trợ'}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3 space-y-1">
              <div className="text-[10.5px] text-[#7C8496]">Xuất MP4 trực tiếp</div>
              <div className="text-xs font-semibold flex items-center gap-1.5">
                {diag?.webCodecsSupported ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300">WebCodecs sẵn có</span>
                  </>
                ) : diag?.ffmpegCached ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300">FFmpeg đã lưu</span>
                  </>
                ) : (
                  <span className="text-amber-300">Cần tải FFmpeg</span>
                )}
              </div>
            </div>

            <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3 space-y-1">
              <div className="text-[10.5px] text-[#7C8496]">Bộ xuất dự phòng FFmpeg</div>
              <div className="text-xs font-semibold flex items-center gap-1.5">
                {diag?.ffmpegCached ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300">Đã lưu (~30 MB)</span>
                  </>
                ) : (
                  <span className="text-[#CBD5E1]">Chưa tải về máy</span>
                )}
              </div>
            </div>

            <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3 space-y-1">
              <div className="text-[10.5px] text-[#7C8496]">Font chữ trong bộ đệm</div>
              <div className="text-xs font-semibold text-[#F4F5F7]">
                {diag ? `${diag.fontsCachedCount} tệp đã lưu` : 'Đang kiểm tra...'}
              </div>
            </div>
          </div>

          {/* Storage Usage Bar */}
          <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-medium text-[#E2E5EC]">
                <HardDrive className="w-3.5 h-3.5 text-[#FF5A1F]" />
                Bộ nhớ máy đã dùng (dự án, audio, video nền)
              </span>
              <span className="font-mono-tabular text-[11px] text-[#9BA3B4]">
                {diag ? `${diag.usageMB.toFixed(1)} MB` : '—'}
                {diag && diag.quotaMB > 0 ? ` / ${Math.round(diag.quotaMB)} MB` : ''}
              </span>
            </div>
            {diag && diag.quotaMB > 0 && (
              <div className="h-1.5 w-full rounded-full bg-white/8 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#FF5A1F] transition-all"
                  style={{ width: `${Math.max(2, usagePct)}%` }}
                />
              </div>
            )}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10.5px] text-[#7C8496]">
                {diag?.storagePersisted
                  ? 'Đã bật bảo vệ chống tự xóa bộ nhớ tạm.'
                  : 'Tự động lưu giọng nói (≤60 MB) & video nền (≤160 MB) trên máy.'}
              </span>
              {!diag?.storagePersisted && (
                <button
                  type="button"
                  onClick={handleRequestPersist}
                  disabled={persistBusy}
                  className="px-2.5 py-1 rounded bg-[#1B1F2A] hover:bg-[#242A38] border border-white/10 text-[10.5px] font-medium text-[#E2E5EC] flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  <span>{persistBusy ? 'Đang bật...' : 'Bảo vệ bộ nhớ'}</span>
                </button>
              )}
            </div>
          </div>

          {notice && (
            <div
              className={`px-3 py-2.5 rounded-lg text-xs border leading-relaxed ${
                notice.type === 'ok'
                  ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200'
                  : 'bg-amber-500/12 border-amber-400/25 text-amber-100'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* One-Tap Preparation Actions */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider">
              Chuẩn bị dữ liệu ngoại tuyến (làm 1 lần khi có Wi‑Fi)
            </div>

            <button
              type="button"
              onClick={handlePrecacheFonts}
              disabled={!isOnline || fontBusy || ffmpegBusy}
              className="w-full p-3 rounded-lg bg-[#171B24] hover:bg-[#1E2330] disabled:opacity-50 border border-white/10 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#FF5A1F]/15 text-[#FF7A48] flex items-center justify-center shrink-0">
                  {fontBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Type className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    Tải sẵn {CORE_OFFLINE_FONT_IDS.length} font tiếng Việt thông dụng
                  </div>
                  <div className="text-[11px] text-[#8E95A5] truncate">
                    {fontBusy && fontProgress
                      ? `Đang tải ${fontProgress.done}/${fontProgress.total}: ${fontProgress.name || 'Hoàn tất...'}`
                      : 'Hiển thị đúng kiểu chữ đẹp ngay cả khi ngắt mạng.'}
                  </div>
                </div>
              </div>
              <CloudDownload className="w-4 h-4 text-[#9BA3B4] shrink-0" />
            </button>

            <button
              type="button"
              onClick={handlePrecacheFFmpeg}
              disabled={!isOnline || ffmpegBusy || fontBusy}
              className="w-full p-3 rounded-lg bg-[#171B24] hover:bg-[#1E2330] disabled:opacity-50 border border-white/10 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                  {ffmpegBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : diag?.ffmpegCached ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <CloudDownload className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    {diag?.ffmpegCached
                      ? 'Cập nhật lại bộ xuất dự phòng FFmpeg (~30 MB)'
                      : 'Tải bộ xuất dự phòng FFmpeg (~30 MB)'}
                  </div>
                  <div className="text-[11px] text-[#8E95A5] truncate">
                    {ffmpegBusy
                      ? ffmpegMsg
                      : 'Hỗ trợ xuất MP4/MOV offline trên mọi dòng điện thoại.'}
                  </div>
                </div>
              </div>
              <CloudDownload className="w-4 h-4 text-[#9BA3B4] shrink-0" />
            </button>
          </div>

          {/* Mobile Tip */}
          <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3.5 flex items-start gap-2.5 text-[11px] text-[#A9B1C2] leading-relaxed">
            <Smartphone className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p>
                <strong className="text-white">Mẹo dùng trên điện thoại:</strong> Bấm{' '}
                <strong className="text-white">Cài App</strong> (hoặc Thêm vào Màn hình chính trên
                Safari) để mở nhanh không cần mạng và tránh bị dọn bộ nhớ tạm.
              </p>
              <p className="text-[#7C8496]">
                Khi mất mạng: Chỉnh sửa câu chữ, audio, video nền, tự lưu trên máy và xuất MP4 đều
                hoạt động bình thường. Riêng <strong>AI Đạo Diễn</strong> cần có mạng.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/8 bg-[#11131A] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={fontBusy || ffmpegBusy}
            className="px-4 py-2 min-h-[40px] rounded-md bg-[#FF5A1F] hover:bg-[#E84D14] disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};
