import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  CheckCircle2,
  CloudDownload,
  Download,
  HardDrive,
  Loader2,
  Play,
  Square,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { SubtitleCue } from '../types/studio';
import {
  DEFAULT_WASM_TTS_OPTIONS,
  WASM_TTS_MODELS,
  WasmTtsAlignmentMode,
  WasmTtsDtype,
  WasmTtsGenerationResult,
  WasmTtsModelId,
  WasmTtsOptions,
  WasmTtsProgressEvent,
} from '../types/wasmTts';
import { useHopThoai } from '../hooks/useHopThoai';
import { formatTimecodeShort } from '../utils/srtParser';
import {
  cancelWasmTts,
  generateSpeechFromCues,
  isWasmTtsModelCached,
  previewSingleCue,
} from '../utils/wasmTtsClient';
import { applyAlignedTimingsToCues, cleanCueTextForTts } from '../utils/wavEncoder';

interface WasmTtsModalProps {
  isOpen: boolean;
  projectName: string;
  cues: SubtitleCue[];
  selectedCueId?: string | null;
  onClose: () => void;
  onApplyAudio: (
    wavFile: File,
    displayName: string,
    syncedCues: SubtitleCue[],
    voicePlaybackRate: number,
    switchToFitAudioMode: boolean
  ) => void;
}

export const WasmTtsModal: React.FC<WasmTtsModalProps> = ({
  isOpen,
  projectName,
  cues,
  selectedCueId,
  onClose,
  onApplyAudio,
}) => {
  const [options, setOptions] = useState<WasmTtsOptions>(() => ({
    ...DEFAULT_WASM_TTS_OPTIONS,
  }));
  const [cachedMap, setCachedMap] = useState<Record<string, boolean>>({});
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [isBusy, setIsBusy] = useState(false);
  const [busyKind, setBusyKind] = useState<'preview' | 'batch' | null>(null);
  const [progress, setProgress] = useState<WasmTtsProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewDurationSec, setPreviewDurationSec] = useState<number>(0);

  const [result, setResult] = useState<WasmTtsGenerationResult | null>(null);
  const [resultAudioUrl, setResultAudioUrl] = useState<string | null>(null);

  const previewUrlRef = useRef<string | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const previewAudioElRef = useRef<HTMLAudioElement | null>(null);
  const khungRef = useRef<HTMLDivElement>(null);

  useHopThoai(isOpen, isBusy ? null : onClose, khungRef);

  const refreshCacheStatus = async () => {
    const next: Record<string, boolean> = {};
    for (const m of WASM_TTS_MODELS) {
      next[m.id] = await isWasmTtsModelCached(m.id);
    }
    setCachedMap(next);
  };

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    refreshCacheStatus();
    const updateNet = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', updateNet);
    window.addEventListener('offline', updateNet);
    return () => {
      window.removeEventListener('online', updateNet);
      window.removeEventListener('offline', updateNet);
    };
  }, [isOpen]);

  // Dọn dẹp Object URL khi unmount để tránh rò rỉ bộ nhớ trên điện thoại
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  const sampleCue = useMemo(() => {
    if (cues.length === 0) return null;
    if (selectedCueId) {
      const found = cues.find((c) => c.id === selectedCueId);
      if (found && cleanCueTextForTts(found.text).length > 0) return found;
    }
    return cues.find((c) => cleanCueTextForTts(c.text).length > 0) ?? cues[0];
  }, [cues, selectedCueId]);

  const totalChars = useMemo(
    () => cues.reduce((sum, c) => sum + cleanCueTextForTts(c.text).length, 0),
    [cues]
  );

  const activeModelInfo = useMemo(
    () => WASM_TTS_MODELS.find((m) => m.id === options.modelId) ?? WASM_TTS_MODELS[0],
    [options.modelId]
  );

  const isSelectedModelCached = Boolean(cachedMap[options.modelId]);

  if (!isOpen) return null;

  const setPreviewUrlSafe = (blob: Blob | null) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (blob) {
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewAudioUrl(url);
    } else {
      setPreviewAudioUrl(null);
    }
  };

  const setResultUrlSafe = (blob: Blob | null) => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    if (blob) {
      const url = URL.createObjectURL(blob);
      resultUrlRef.current = url;
      setResultAudioUrl(url);
    } else {
      setResultAudioUrl(null);
    }
  };

  const handlePreviewOneCue = async () => {
    if (isBusy || !sampleCue) return;
    setErrorMsg(null);
    setBusyKind('preview');
    setIsBusy(true);
    setProgress({
      phase: 'loading-model',
      message: isSelectedModelCached
        ? 'Đang nạp mô hình AI từ bộ nhớ máy...'
        : 'Đang chuẩn bị tải mô hình AI...',
      percent: 0,
    });

    try {
      const out = await previewSingleCue(
        sampleCue.text,
        { modelId: options.modelId, dtype: options.dtype },
        (evt) => setProgress(evt)
      );
      setPreviewUrlSafe(out.wavBlob);
      setPreviewText(out.text);
      setPreviewDurationSec(out.durationSec);
      await refreshCacheStatus();
      window.setTimeout(() => {
        if (previewAudioElRef.current) {
          previewAudioElRef.current.playbackRate = options.voicePlaybackRate;
          previewAudioElRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tạo bản đọc thử.';
      if (msg !== '__CANCELLED__') setErrorMsg(msg);
    } finally {
      setIsBusy(false);
      setBusyKind(null);
    }
  };

  const handleGenerateAll = async () => {
    if (isBusy || cues.length === 0) return;
    setErrorMsg(null);
    setResult(null);
    setResultUrlSafe(null);
    setBusyKind('batch');
    setIsBusy(true);
    setProgress({
      phase: 'loading-model',
      message: isSelectedModelCached
        ? 'Đang nạp mô hình AI đã lưu...'
        : 'Đang tải mô hình AI cho lần đầu...',
      percent: 0,
    });

    try {
      const gen = await generateSpeechFromCues(cues, options, projectName, (evt) => {
        setProgress(evt);
      });
      setResult(gen);
      setResultUrlSafe(gen.wavBlob);
      await refreshCacheStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể chuyển SRT thành âm thanh.';
      if (msg === '__CANCELLED__') {
        setProgress(null);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setIsBusy(false);
      setBusyKind(null);
    }
  };

  const handleCancel = () => {
    cancelWasmTts();
    setProgress((prev) =>
      prev
        ? {
            ...prev,
            message: 'Đang dừng sau khi hoàn tất câu hiện tại...',
          }
        : null
    );
  };

  const handleDownloadWav = () => {
    if (!result || !resultAudioUrl) return;
    const a = document.createElement('a');
    a.href = resultAudioUrl;
    a.download = result.fileName;
    a.click();
  };

  const handleApplyToProject = () => {
    if (!result) return;
    const syncedCues = applyAlignedTimingsToCues(
      cues,
      result.alignedTimings,
      options.voicePlaybackRate
    );
    onApplyAudio(
      result.wavFile,
      result.fileName,
      syncedCues,
      options.voicePlaybackRate,
      options.alignProjectTimingMode
    );
    onClose();
  };

  const needsInternetForFirstLoad = !isOnline && !isSelectedModelCached;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        ref={khungRef}
        role="dialog"
        aria-modal="true"
        aria-label="Chuyển phụ đề SRT thành Audio bằng WASM AI"
        className="w-full max-w-2xl bg-[#14171F] sm:border border-white/12 rounded-t-2xl sm:rounded-xl overflow-hidden shadow-2xl flex flex-col max-h-[94dvh]"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-white/8 bg-[#111318] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#FF5A1F]/16 text-[#FF7A48] flex items-center justify-center shrink-0">
              <AudioLines className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-[#F4F5F7] truncate">
                Tạo Audio từ SRT (WASM AI trên máy)
              </h3>
              <p className="text-[11px] text-[#8E95A5] truncate">
                {cues.length} câu phụ đề · {totalChars} ký tự · Chạy trực tiếp trên trình duyệt, không gửi dữ liệu ra ngoài
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Đóng"
            className="p-1.5 text-[#8E95A5] hover:text-white rounded cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {cues.length === 0 ? (
            <div className="bg-[#0E1015] border border-dashed border-white/15 rounded-lg p-6 text-center space-y-2">
              <Volume2 className="w-6 h-6 text-[#8E95A5] mx-auto" />
              <p className="text-xs text-[#CBD5E1]">
                Dự án chưa có câu phụ đề nào. Hãy nhập file .SRT hoặc soạn nội dung trước rồi quay lại đây để tạo giọng đọc AI.
              </p>
            </div>
          ) : (
            <>
              {/* Model Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#E2E5EC]">Chọn giọng đọc AI</span>
                  <span className="text-[10.5px] text-[#8E95A5]">
                    Tự lưu trên thiết bị sau lần tải đầu để dùng ngoại tuyến
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {WASM_TTS_MODELS.map((model) => {
                    const selected = options.modelId === model.id;
                    const cached = Boolean(cachedMap[model.id]);
                    const sizeLabel = options.dtype === 'q8' ? model.approxSizeQ8 : model.approxSizeFp32;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setOptions((prev) => ({
                            ...prev,
                            modelId: model.id as WasmTtsModelId,
                          }))
                        }
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                          selected
                            ? 'bg-[#FF5A1F]/12 border-[#FF5A1F]'
                            : 'bg-[#0E1015] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {model.label}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded flex items-center gap-1 shrink-0 ${
                              cached
                                ? 'bg-[#34D399]/15 text-[#6EE7B7]'
                                : 'bg-white/6 text-[#9BA3B4]'
                            }`}
                          >
                            {cached ? (
                              <>
                                <HardDrive className="w-2.5 h-2.5" />
                                <span>Đã lưu</span>
                              </>
                            ) : (
                              <>
                                <CloudDownload className="w-2.5 h-2.5" />
                                <span>{sizeLabel}</span>
                              </>
                            )}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8E95A5] mt-1 leading-relaxed">
                          {model.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {needsInternetForFirstLoad && (
                <div className="px-3 py-2.5 rounded-lg bg-amber-500/12 border border-amber-400/30 text-xs text-amber-100 flex items-start gap-2">
                  <WifiOff className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    Bạn đang mất mạng và mô hình <strong>{activeModelInfo.label}</strong> chưa được lưu trên máy. Hãy kết nối Wi‑Fi một lần để tải về ({options.dtype === 'q8' ? activeModelInfo.approxSizeQ8 : activeModelInfo.approxSizeFp32}), sau đó bạn có thể dùng ngoại tuyến hoàn toàn.
                  </span>
                </div>
              )}

              {/* Timing & Audio Settings */}
              <div className="bg-[#0E1015] border border-white/8 rounded-lg p-3.5 space-y-3">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#E2E5EC]">
                    Cách đồng bộ phụ đề với giọng đọc AI
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'auto_follow_voice' as WasmTtsAlignmentMode,
                          title: 'Tự cập nhật SRT theo giọng đọc',
                          desc: 'Khuyên dùng — câu nối mượt tự nhiên, chữ bám sát từng nhịp nói.',
                        },
                        {
                          id: 'fit_srt_timeline' as WasmTtsAlignmentMode,
                          title: 'Đặt vào đúng mốc SRT gốc',
                          desc: 'Giữ gần mốc thời gian cũ, chỉ đẩy nhẹ nếu hai câu bị chồng nhau.',
                        },
                      ]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setOptions((prev) => ({
                            ...prev,
                            alignmentMode: opt.id,
                          }))
                        }
                        className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                          options.alignmentMode === opt.id
                            ? 'bg-[#38BDF8]/12 border-[#38BDF8]/65'
                            : 'bg-[#171A21] border-white/8 hover:border-white/20'
                        }`}
                      >
                        <div className="text-[11.5px] font-semibold text-white">{opt.title}</div>
                        <div className="text-[10.5px] text-[#8E95A5] mt-0.5 leading-snug">
                          {opt.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-white/6">
                  {/* Gap between cues */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#CBD5E1]">Khoảng nghỉ giữa 2 câu</span>
                      <span className="font-mono-tabular text-[#38BDF8] font-medium">
                        {options.gapSec.toFixed(2)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.02}
                      disabled={isBusy}
                      value={options.gapSec}
                      onChange={(e) =>
                        setOptions((prev) => ({ ...prev, gapSec: Number(e.target.value) }))
                      }
                      aria-label="Khoảng nghỉ giữa 2 câu"
                      className="w-full"
                    />
                  </div>

                  {/* Playback speed */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#CBD5E1]">Tốc độ giọng phát (giữ cao độ)</span>
                      <span className="font-mono-tabular text-[#34D399] font-medium">
                        {options.voicePlaybackRate.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.7}
                      max={1.3}
                      step={0.05}
                      disabled={isBusy}
                      value={options.voicePlaybackRate}
                      onChange={(e) => {
                        const rate = Number(e.target.value);
                        setOptions((prev) => ({ ...prev, voicePlaybackRate: rate }));
                        if (previewAudioElRef.current) {
                          previewAudioElRef.current.playbackRate = rate;
                        }
                      }}
                      aria-label="Tốc độ giọng phát"
                      className="w-full"
                    />
                  </div>
                </div>

                {/* Precision + Project Timing Mode */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/6 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#8E95A5]">Bản mô hình:</span>
                    {(
                      [
                        { id: 'q8' as WasmTtsDtype, label: 'Nhanh & nhẹ (~38 MB)' },
                        { id: 'fp32' as WasmTtsDtype, label: 'Đầy đủ (~140 MB)' },
                      ]
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        disabled={isBusy}
                        onClick={() => setOptions((prev) => ({ ...prev, dtype: d.id }))}
                        className={`px-2 py-0.5 rounded border cursor-pointer disabled:opacity-50 ${
                          options.dtype === d.id
                            ? 'bg-[#34D399]/16 border-[#34D399]/60 text-[#6EE7B7] font-medium'
                            : 'bg-[#171A21] border-white/10 text-[#9BA3B4] hover:text-white'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>

                  <label className="flex items-center gap-1.5 text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={isBusy}
                      checked={options.alignProjectTimingMode}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          alignProjectTimingMode: e.target.checked,
                        }))
                      }
                      className="accent-[#FF5A1F]"
                    />
                    <span>Chuyển thời lượng dự án sang Khớp Audio</span>
                  </label>
                </div>
              </div>

              {/* Preview single sentence row */}
              {sampleCue && (
                <div className="bg-[#0E1015] border border-white/8 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#CBD5E1]">
                        Câu thử mẫu (#{sampleCue.index})
                      </div>
                      <p className="text-[11px] text-[#8E95A5] truncate">
                        “{cleanCueTextForTts(sampleCue.text)}”
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy || needsInternetForFirstLoad}
                      onClick={handlePreviewOneCue}
                      className="px-3 py-1.5 rounded-md bg-[#1A1F2B] hover:bg-[#23293A] border border-white/12 text-xs font-medium text-[#E2E5EC] flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0"
                    >
                      {busyKind === 'preview' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38BDF8]" />
                      ) : (
                        <Play className="w-3.5 h-3.5 text-[#38BDF8]" />
                      )}
                      <span>Nghe thử 1 câu</span>
                    </button>
                  </div>

                  {previewAudioUrl && (
                    <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2">
                      <audio
                        ref={previewAudioElRef}
                        controls
                        src={previewAudioUrl}
                        className="w-full h-8"
                      />
                      <span
                        title={previewText ?? undefined}
                        className="text-[10.5px] font-mono-tabular text-[#8E95A5] shrink-0"
                      >
                        {previewDurationSec.toFixed(1)}s
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Live Progress */}
              {isBusy && progress && (
                <div className="bg-[#0E1015] border border-[#38BDF8]/30 rounded-lg p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 text-[#E0F2FE] font-medium truncate">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38BDF8] shrink-0" />
                      <span className="truncate">{progress.message}</span>
                    </span>
                    <span className="font-mono-tabular text-[#7DD3FC] font-semibold shrink-0">
                      {progress.percent}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-white/8 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#FF5A1F] to-[#38BDF8] transition-all duration-200"
                      style={{ width: `${Math.max(3, progress.percent)}%` }}
                    />
                  </div>
                  {progress.currentCueText && (
                    <p className="text-[11px] text-[#8E95A5] truncate">
                      “{progress.currentCueText}”
                    </p>
                  )}
                  {busyKind === 'batch' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleCancel}
                        className="px-2.5 py-1 rounded bg-white/8 hover:bg-white/14 text-[11px] text-[#E2E5EC] flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="w-3 h-3 text-red-400" />
                        <span>Dừng tạo</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Error Banner */}
              {errorMsg && (
                <div className="px-3.5 py-2.5 rounded-lg bg-red-500/12 border border-red-400/30 text-xs text-red-200 leading-relaxed">
                  {errorMsg}
                </div>
              )}

              {/* Result Card */}
              {result && resultAudioUrl && (
                <div className="bg-[#0C1714] border border-[#34D399]/40 rounded-lg p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#A7F3D0] truncate">
                          Đã tạo xong Audio AI ({formatTimecodeShort(result.durationSec)})
                        </div>
                        <div className="text-[11px] text-[#8E95A5] font-mono-tabular">
                          {result.synthesizedCount}/{result.cueCount} câu đã đọc
                          {result.skippedCount > 0 ? ` · bỏ qua ${result.skippedCount} câu trống` : ''}
                          {' · '}
                          {(result.wavBlob.size / (1024 * 1024)).toFixed(2)} MB WAV
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadWav}
                      className="px-2.5 py-1.5 rounded-md bg-[#162721] hover:bg-[#1D352C] border border-[#34D399]/35 text-[11px] font-medium text-[#A7F3D0] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải .WAV</span>
                    </button>
                  </div>

                  <audio controls src={resultAudioUrl} className="w-full h-9" />

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#9BA3B4]">
                    <span>
                      Khi nạp vào dự án, các style nhấn chữ, màu sắc và hiệu ứng đã chỉnh đều được giữ nguyên.
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-white/8 bg-[#111318] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="px-3.5 py-2 text-xs font-medium text-[#A1A8B8] hover:text-white rounded-md cursor-pointer disabled:opacity-40"
          >
            Đóng
          </button>

          <div className="flex items-center gap-2 ml-auto">
            {result ? (
              <>
                <button
                  type="button"
                  disabled={isBusy || needsInternetForFirstLoad}
                  onClick={handleGenerateAll}
                  className="px-3.5 py-2 rounded-md bg-[#1A1F2B] hover:bg-[#23293A] border border-white/12 text-xs font-medium text-[#E2E5EC] cursor-pointer disabled:opacity-45"
                >
                  Tạo lại
                </button>
                <button
                  type="button"
                  onClick={handleApplyToProject}
                  className="px-4 py-2 rounded-md bg-[#34D399] hover:bg-[#2CC48D] text-[#07120E] text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Nạp vào dự án &amp; Đồng bộ phụ đề</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isBusy || cues.length === 0 || needsInternetForFirstLoad}
                onClick={handleGenerateAll}
                className="px-4 py-2 rounded-md bg-[#FF5A1F] hover:bg-[#E84D14] disabled:opacity-45 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {busyKind === 'batch' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <AudioLines className="w-3.5 h-3.5" />
                )}
                <span>
                  {busyKind === 'batch'
                    ? 'Đang chuyển đổi...'
                    : `Tạo Audio cho ${cues.length} câu SRT`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
