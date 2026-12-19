import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Info,
  Lock,
  Music,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  VolumeX,
  X,
} from 'lucide-react';
import { useHopThoai } from '../hooks/useHopThoai';
import {
  DEFAULT_DURATION_SETTINGS,
  ProjectDurationSettings,
  ProjectTimingMode,
  SubtitleCue,
} from '../types/studio';
import {
  formatTimecodeShort,
  rebalanceExistingCuesByPace,
  syncCuesWithAudio,
} from '../utils/srtParser';

interface ProjectSettingsModalProps {
  isOpen: boolean;
  projectName: string;
  cues: SubtitleCue[];
  settings: ProjectDurationSettings;
  hasCustomVoiceAudio: boolean;
  audioName: string | null;
  effectiveAudioDurationSec: number;
  audioEnvelope?: Float32Array | null;
  voicePlaybackRate: number;
  onSave: (next: ProjectDurationSettings) => void;
  onSaveAndRebalance: (next: ProjectDurationSettings) => void;
  onClose: () => void;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  isOpen,
  projectName,
  cues,
  settings,
  hasCustomVoiceAudio,
  audioName,
  effectiveAudioDurationSec,
  audioEnvelope = null,
  voicePlaybackRate,
  onSave,
  onSaveAndRebalance,
  onClose,
}) => {
  const [draft, setDraft] = useState<ProjectDurationSettings>(() => ({
    ...DEFAULT_DURATION_SETTINGS,
    ...settings,
  }));

  useEffect(() => {
    if (isOpen) {
      setDraft({ ...DEFAULT_DURATION_SETTINGS, ...settings });
    }
  }, [isOpen, settings]);

  const khungRef = useRef<HTMLDivElement>(null);
  useHopThoai(isOpen, onClose, khungRef);

  const currentCuesEndSec = useMemo(
    () => cues.reduce((max, c) => Math.max(max, c.endSec), 0),
    [cues]
  );

  const currentProjectTotalSec = useMemo(() => {
    if (draft.timingMode === 'fixed_seconds') {
      return Math.max(2, draft.fixedDurationSec || 60);
    }
    if (draft.timingMode === 'fit_voice_audio') {
      return Math.max(2, effectiveAudioDurationSec, currentCuesEndSec + draft.endPaddingSec);
    }
    return Math.max(2, currentCuesEndSec + draft.endPaddingSec);
  }, [draft, effectiveAudioDurationSec, currentCuesEndSec]);

  const isAudioFirst = hasCustomVoiceAudio || draft.timingMode !== 'auto_by_cues';

  const rebalancedPreview = useMemo(() => {
    if (cues.length === 0) {
      return { totalSec: Math.max(2, draft.endPaddingSec + 2), avgCueSec: 0 };
    }
    const targetDur =
      draft.timingMode === 'fixed_seconds'
        ? Math.max(2, draft.fixedDurationSec || 60)
        : effectiveAudioDurationSec;
    const nextCues = isAudioFirst
      ? syncCuesWithAudio(cues, targetDur, audioEnvelope, voicePlaybackRate)
      : rebalanceExistingCuesByPace(cues, draft, voicePlaybackRate);
    const lastEnd = nextCues[nextCues.length - 1]?.endSec ?? 0;
    const avgDur =
      nextCues.reduce((sum, c) => sum + Math.max(0, c.endSec - c.startSec), 0) /
      nextCues.length;
    const totalSec =
      draft.timingMode === 'fixed_seconds'
        ? Math.max(2, draft.fixedDurationSec || 60)
        : isAudioFirst
        ? Math.max(2, effectiveAudioDurationSec, lastEnd + draft.endPaddingSec)
        : Math.max(2, lastEnd + draft.endPaddingSec);
    return { totalSec, avgCueSec: avgDur };
  }, [cues, draft, isAudioFirst, audioEnvelope, voicePlaybackRate, effectiveAudioDurationSec]);

  if (!isOpen) return null;

  const isDemoAudioSilenced =
    !hasCustomVoiceAudio &&
    draft.timingMode !== 'fit_voice_audio' &&
    draft.muteDemoAudioOnCustomCues;

  const modeCards: {
    id: ProjectTimingMode;
    title: string;
    desc: string;
    icon: React.ReactNode;
    recommended?: boolean;
  }[] = [
    {
      id: 'fit_voice_audio',
      title: 'Luôn cân chữ theo Audio',
      desc: hasCustomVoiceAudio
        ? `Dùng "${audioName}" (${formatTimecodeShort(effectiveAudioDurationSec)}) làm chuẩn duy nhất để căn toàn bộ chữ & word-timing.`
        : `Dùng thời lượng Audio (${formatTimecodeShort(effectiveAudioDurationSec)}) làm chuẩn duy nhất khi bạn có file giọng nói.`,
      icon: <Music className="w-4 h-4 text-[#38BDF8]" />,
      recommended: hasCustomVoiceAudio,
    },
    {
      id: 'auto_by_cues',
      title: 'Tự ước lượng khi chưa có Audio',
      desc: 'Chỉ dùng khi dựng kịch bản thuần chữ (chưa có giọng đọc). Mỗi câu tự tính thời lượng theo độ dài đọc.',
      icon: <Sparkles className="w-4 h-4 text-[#34D399]" />,
      recommended: !hasCustomVoiceAudio,
    },
    {
      id: 'fixed_seconds',
      title: 'Khung thời lượng cố định',
      desc: 'Khóa tổng độ dài video đúng số giây chỉ định (slot 15s, 30s, 60s...) rồi căn đều chữ theo khung.',
      icon: <Lock className="w-4 h-4 text-[#F59E0B]" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        ref={khungRef}
        role="dialog"
        aria-modal="true"
        aria-label="Cài đặt dự án & thời lượng"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#14171F] sm:border border-white/12 rounded-none sm:rounded-lg overflow-hidden shadow-2xl flex flex-col h-[100dvh] sm:h-auto sm:max-h-[92dvh]"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-white/8 flex items-center justify-between bg-[#111318] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sliders className="w-4 h-4 text-[#FF5A1F] shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-[#F4F5F7] truncate">
                Cài đặt Dự án &amp; Thời lượng Video
              </h3>
              <p className="text-[11px] text-[#8E95A5] truncate">
                {projectName} · {cues.length} câu phụ đề
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt dự án"
            className="p-1.5 text-[#8E95A5] hover:text-white rounded cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
          {/* Plain-language Live Behavior Summary */}
          <div className="p-3.5 rounded-lg bg-[#0E1118] border border-[#38BDF8]/30 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#BAE6FD]">
                <Info className="w-4 h-4 text-[#38BDF8] shrink-0" />
                <span>Ứng dụng sẽ xử lý dự án này như thế nào?</span>
              </div>
              <span className="font-mono-tabular text-xs font-bold text-[#34D399] px-2 py-0.5 rounded bg-[#34D399]/14 border border-[#34D399]/35">
                Tổng video: {formatTimecodeShort(currentProjectTotalSec)}
              </span>
            </div>

            <ul className="text-[11.5px] text-[#CBD5E1] space-y-1.5 leading-relaxed list-disc pl-4">
              <li>
                <strong>Tính thời lượng video:</strong>{' '}
                {draft.timingMode === 'auto_by_cues' && (
                  <>
                    Tự động tính từ câu cuối cùng (
                    <span className="font-mono-tabular text-white">
                      {formatTimecodeShort(currentCuesEndSec)}
                    </span>
                    ) +{' '}
                    <span className="font-mono-tabular text-white">
                      {draft.endPaddingSec.toFixed(1)}s
                    </span>{' '}
                    nghỉ cuối ={' '}
                    <strong className="text-[#34D399]">
                      {formatTimecodeShort(currentProjectTotalSec)}
                    </strong>
                    . Hoàn toàn độc lập với nhạc mẫu 15.6s.
                  </>
                )}
                {draft.timingMode === 'fit_voice_audio' && (
                  <>
                    Khớp theo độ dài Audio (
                    <span className="font-mono-tabular text-white">
                      {formatTimecodeShort(effectiveAudioDurationSec)}
                    </span>
                    ) và điểm kết thúc câu cuối, tổng thời lượng là{' '}
                    <strong className="text-[#38BDF8]">
                      {formatTimecodeShort(currentProjectTotalSec)}
                    </strong>
                    .
                  </>
                )}
                {draft.timingMode === 'fixed_seconds' && (
                  <>
                    Khóa cứng tổng độ dài Timeline &amp; file xuất đúng{' '}
                    <strong className="text-[#F59E0B]">
                      {formatTimecodeShort(currentProjectTotalSec)}
                    </strong>
                    .
                  </>
                )}
              </li>

              <li>
                <strong>Âm thanh giọng nói:</strong>{' '}
                {hasCustomVoiceAudio ? (
                  <span>
                    Đang dùng file bạn tải lên (<strong>{audioName}</strong>,{' '}
                    {formatTimecodeShort(effectiveAudioDurationSec)} ở tốc độ{' '}
                    {voicePlaybackRate.toFixed(2)}x).
                  </span>
                ) : isDemoAudioSilenced ? (
                  <span>
                    Bạn chưa tải Audio giọng nói riêng — nhạc mẫu 15.6s sẽ{' '}
                    <strong className="text-[#34D399]">tự động tắt tiếng</strong> khi phát thử và
                    xuất video để không phát đè nhạc lạ lên kịch bản của bạn.
                  </span>
                ) : (
                  <span>
                    Chưa tải Audio giọng nói riêng — vẫn phát nhạc mẫu mặc định 15.6s (bạn có thể
                    tắt bên dưới hoặc tải file ghi âm của mình).
                  </span>
                )}
              </li>

              <li>
                <strong>Nếu bấm nút đồng bộ bên dưới:</strong>{' '}
                {isAudioFirst ? (
                  <>
                    Hệ thống sẽ <strong className="text-[#38BDF8]">luôn cân chữ theo âm thanh</strong>{' '}
                    (không ước lượng tách rời) để tránh lệch tiếng. Trung bình{' '}
                    <strong className="text-white">
                      {rebalancedPreview.avgCueSec.toFixed(2)}s/câu
                    </strong>
                    , tổng video{' '}
                    <strong className="text-[#34D399]">
                      {formatTimecodeShort(rebalancedPreview.totalSec)}
                    </strong>
                    .
                  </>
                ) : (
                  <>
                    Chưa có Audio giọng nói riêng — với tốc độ đọc{' '}
                    <span className="font-mono-tabular text-white">
                      {draft.readingCharsPerSec} ký tự/giây
                    </span>{' '}
                    (tối thiểu {draft.minCueDurationSec.toFixed(1)}s/câu), {cues.length} câu sẽ có
                    thời lượng trung bình{' '}
                    <strong className="text-white">
                      {rebalancedPreview.avgCueSec.toFixed(2)}s/câu
                    </strong>{' '}
                    và tổng video ước tính{' '}
                    <strong className="text-[#34D399]">
                      {formatTimecodeShort(rebalancedPreview.totalSec)}
                    </strong>
                    .
                  </>
                )}
              </li>
            </ul>
          </div>

          {hasCustomVoiceAudio && (
            <div className="px-3 py-2 rounded-md bg-[#38BDF8]/10 border border-[#38BDF8]/35 text-[11px] text-[#BAE6FD] leading-snug">
              Dự án đang có Audio giọng đọc riêng (<strong>{audioName}</strong>). Để tránh tình
              trạng cân chữ xong lại lệch tiếng, khi áp dụng đồng bộ ứng dụng sẽ luôn lấy Audio làm
              chuẩn duy nhất và tự giữ chế độ <strong>Luôn cân chữ theo Audio</strong>.
            </div>
          )}

          {/* Timing Mode Cards */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#E2E5EC] block">
              Chế độ xác định thời lượng dự án
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {modeCards.map((card) => {
                const selected = draft.timingMode === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, timingMode: card.id }))}
                    className={`p-3 rounded-md border text-left transition-colors cursor-pointer flex flex-col gap-1.5 ${
                      selected
                        ? 'bg-[#FF5A1F]/14 border-[#FF5A1F]'
                        : 'bg-[#171A21] border-white/8 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5 text-xs font-semibold text-white">
                      <span className="flex items-center gap-1.5">
                        {card.icon}
                        <span>{card.title}</span>
                      </span>
                      {card.recommended && (
                        <span className="text-[9.5px] font-semibold px-1.5 py-px rounded bg-[#38BDF8]/20 text-[#7DD3FC] shrink-0">
                          Chuẩn
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#9BA3B4] leading-snug">{card.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fixed Duration Input when fixed_seconds */}
          {draft.timingMode === 'fixed_seconds' && (
            <div className="p-3 bg-[#171A21] border border-[#F59E0B]/35 rounded-md flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#FDE68A] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span>Tổng thời lượng cố định (giây)</span>
                </div>
                <p className="text-[11px] text-[#9BA3B4] mt-0.5">
                  Áp dụng trực tiếp cho thanh Timeline và thời lượng file MP4/ProRes xuất ra.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={2}
                  max={3600}
                  step={1}
                  value={draft.fixedDurationSec}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      fixedDurationSec: Math.max(2, Math.min(3600, Number(e.target.value) || 2)),
                    }))
                  }
                  className="w-24 bg-[#0D0F14] border border-white/15 focus:border-[#F59E0B] rounded px-2.5 py-1.5 text-xs font-mono-tabular text-white focus:outline-none"
                />
                <span className="text-xs text-[#9BA3B4]">giây</span>
              </div>
            </div>
          )}

          {/* Reading Pace Parameters */}
          <div className="p-3.5 bg-[#171A21] border border-white/8 rounded-md space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E2E5EC]">
                Công thức cân thời lượng cho từng câu
              </span>
              <button
                type="button"
                onClick={() =>
                  setDraft((p) => ({
                    ...DEFAULT_DURATION_SETTINGS,
                    timingMode: p.timingMode,
                  }))
                }
                className="text-[11px] text-[#9BA3B4] hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Mặc định chuẩn</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#CBD5E1]">Tốc độ đọc (ký tự / giây)</span>
                  <span className="font-mono-tabular text-[#34D399] font-semibold">
                    {draft.readingCharsPerSec} ký tự/s
                  </span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={24}
                  step={1}
                  value={draft.readingCharsPerSec}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, readingCharsPerSec: Number(e.target.value) }))
                  }
                  className="w-full"
                />
                <p className="text-[10px] text-[#8E95A5]">
                  Thấp (8–10): đọc chậm sâu lắng · Chuẩn (12–14): tự nhiên · Cao (18+): đọc nhanh.
                </p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#CBD5E1]">Thời lượng tối thiểu mỗi câu</span>
                  <span className="font-mono-tabular text-[#FF8C66] font-semibold">
                    {draft.minCueDurationSec.toFixed(1)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={6.0}
                  step={0.1}
                  value={draft.minCueDurationSec}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, minCueDurationSec: Number(e.target.value) }))
                  }
                  className="w-full"
                />
                <p className="text-[10px] text-[#8E95A5]">
                  Câu ngắn vẫn hiển thị ít nhất ngần này giây (đặt 0.5–0.8s nếu tách mỗi từ 1 câu).
                </p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#CBD5E1]">Khoảng nghỉ chuyển giữa các câu</span>
                  <span className="font-mono-tabular text-[#E2E5EC]">
                    {draft.gapBetweenCuesSec.toFixed(2)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.0}
                  step={0.02}
                  value={draft.gapBetweenCuesSec}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, gapBetweenCuesSec: Number(e.target.value) }))
                  }
                  className="w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#CBD5E1]">Khoảng chờ sau câu cuối video</span>
                  <span className="font-mono-tabular text-[#E2E5EC]">
                    +{draft.endPaddingSec.toFixed(1)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={5.0}
                  step={0.1}
                  value={draft.endPaddingSec}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, endPaddingSec: Number(e.target.value) }))
                  }
                  className="w-full"
                />
              </div>
            </div>
          </div>

          {/* Demo Audio Option */}
          <label className="flex items-start gap-3 p-3 bg-[#171A21] border border-white/8 rounded-md cursor-pointer">
            <input
              type="checkbox"
              checked={draft.muteDemoAudioOnCustomCues}
              onChange={(e) =>
                setDraft((p) => ({ ...p, muteDemoAudioOnCustomCues: e.target.checked }))
              }
              className="w-4 h-4 mt-0.5 accent-[#34D399]"
            />
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[#E2E5EC] flex items-center gap-1.5">
                <VolumeX className="w-3.5 h-3.5 text-[#34D399]" />
                <span>Tự tắt nhạc mẫu 15.6s khi chưa tải Audio giọng nói riêng</span>
              </div>
              <p className="text-[11px] text-[#9BA3B4] leading-snug">
                Khi bạn nhập SRT, phân cảnh (như Sintel) hoặc soạn kịch bản mới ở chế độ tự tính theo
                câu, ứng dụng sẽ tắt audio mẫu 15.6s để tránh hiểu nhầm và không phát nhạc demo vào
                video xuất.
              </p>
            </div>
          </label>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-white/8 flex flex-wrap items-center justify-end gap-2 bg-[#111318] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-[#A1A8B8] hover:text-white rounded-md cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="px-3.5 py-2 bg-[#1E2330] hover:bg-[#282F40] border border-white/12 text-xs font-semibold text-[#E2E5EC] rounded-md cursor-pointer"
          >
            Lưu cài đặt
          </button>
          {cues.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onSaveAndRebalance(draft);
                onClose();
              }}
              className="px-4 py-2 bg-[#FF5A1F] hover:bg-[#E84D14] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>
                {isAudioFirst
                  ? draft.timingMode === 'fixed_seconds'
                    ? `Áp dụng & Khớp ${cues.length} câu`
                    : `Áp dụng & Đồng bộ ${cues.length} câu theo Audio`
                  : `Áp dụng & Ước lượng ${cues.length} câu`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
