import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileText,
  Film,
  Highlighter,
  Loader2,
  Music,
  RefreshCw,
  Sparkles,
  Wand2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ANIMATION_PRESETS,
  DYNAMIC_BG_PRESETS,
  EMPHASIS_STYLE_PRESETS,
  SubtitleCue,
  TRANSITION_PRESETS,
} from '../types/studio';
import {
  AiDirectorRequestOptions,
  AiDirectorResult,
} from '../types/aiDirector';
import { formatTimecodeShort, tokenizeCueText } from '../utils/srtParser';
import { STYLE_TEMPLATES } from '../utils/styleTemplates';
import { SOUNDSCAPE_COMBOS } from '../utils/soundscapeLibrary';
import { useHopThoai } from '../hooks/useHopThoai';

interface AiDirectorModalProps {
  isOpen: boolean;
  cues: SubtitleCue[];
  audioBlob: Blob | null;
  audioName: string | null;
  audioDurationSec: number;
  voicePlaybackRate: number;
  aspectRatio: string;
  onClose: () => void;
  onUploadAudio: (file: File) => void;
  onUploadSrtFile: (file: File) => Promise<void> | void;
  onApplyResult: (result: AiDirectorResult, options: AiDirectorRequestOptions) => void;
}

const MOOD_PRESETS = [
  { id: '', label: 'Tự động theo nội dung' },
  { id: 'Reels / Shorts Viral cuốn hút, nhịp nhanh, tương phản mạnh', label: 'Reels Viral' },
  { id: 'Storytelling tâm sự sâu lắng, chữa lành, chữ hiện nhẹ nhàng', label: 'Tâm sự / Healing' },
  { id: 'Tài liệu điều tra Noir bí ẩn, kịch tính, ánh đèn tối', label: 'Tài liệu / Bí ẩn' },
  { id: 'Cổ phong thơ ca Hoạt Tự trang trọng, nét mực thanh lịch', label: 'Cổ phong / Thơ' },
  { id: 'Review công nghệ hiện đại, sắc nét, năng lượng cao', label: 'Tech / Review' },
];

export const AiDirectorModal: React.FC<AiDirectorModalProps> = ({
  isOpen,
  cues,
  audioBlob,
  audioName,
  audioDurationSec,
  voicePlaybackRate,
  aspectRatio,
  onClose,
  onUploadAudio,
  onUploadSrtFile,
  onApplyResult,
}) => {
  const [selectEmphasisWords, setSelectEmphasisWords] = useState(true);
  const [applyVisualStyle, setApplyVisualStyle] = useState(true);
  const [optimizeLineBreaks, setOptimizeLineBreaks] = useState(true);
  const [transcribeOrRefineTiming, setTranscribeOrRefineTiming] = useState(cues.length === 0);
  const [includeAudio, setIncludeAudio] = useState(() =>
    Boolean(audioBlob && (audioName || cues.length === 0))
  );
  const [moodPreset, setMoodPreset] = useState('');
  const [userPrompt, setUserPrompt] = useState('');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AiDirectorResult | null>(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setIncludeAudio(Boolean(audioBlob && (audioName || cues.length === 0)));
      if (cues.length === 0) {
        setTranscribeOrRefineTiming(true);
      }
      setErrorMsg(null);
    } else {
      abortRef.current?.abort();
      abortRef.current = null;
      setIsAnalyzing(false);
    }
  }, [isOpen, audioBlob, audioName, cues.length]);

  useEffect(() => {
    if (!isAnalyzing) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 300);
    return () => window.clearInterval(timer);
  }, [isAnalyzing]);

  const styleLabels = useMemo(() => {
    if (!result) return null;
    const sd = result.styleDirection;
    const tpl = STYLE_TEMPLATES.find((t) => t.id === sd.templateId);
    const anim = ANIMATION_PRESETS.find((a) => a.id === sd.animationPreset);
    const trans = TRANSITION_PRESETS.find((t) => t.id === sd.transitionPreset);
    const emp = EMPHASIS_STYLE_PRESETS.find((e) => e.id === sd.emphasisStyle);
    const bg = DYNAMIC_BG_PRESETS.find((b) => b.id === sd.backgroundPresetId);
    const sc = sd.soundscapePresetId
      ? SOUNDSCAPE_COMBOS.find((s) => s.id === sd.soundscapePresetId)
      : null;

    return {
      templateName: tpl?.name || sd.templateId,
      animationName: anim?.name || sd.animationPreset,
      transitionName: trans?.name || sd.transitionPreset,
      emphasisName: emp?.label || sd.emphasisStyle,
      bgName: bg?.name || sd.backgroundPresetId,
      soundscapeName: sc?.name || null,
    };
  }, [result]);

  const khungRef = useRef<HTMLDivElement>(null);
  useHopThoai(isOpen, isAnalyzing ? null : onClose, khungRef);

  if (!isOpen) return null;

  const canRun =
    isOnline && (cues.length > 0 || (includeAudio && Boolean(audioBlob))) && !isAnalyzing;

  const handleAnalyze = async () => {
    if (!canRun) return;
    if (!isOnline) {
      setErrorMsg(
        'AI Đạo Diễn cần kết nối Internet để phân tích SRT và Audio. Bạn vẫn có thể chỉnh sửa và xuất MP4 khi ngoại tuyến.'
      );
      return;
    }
    if (import.meta.env.VITE_STATIC_HOST === 'true') {
      setErrorMsg(
        'Tính năng AI Đạo Diễn cần chạy cùng máy chủ Node.js (/api/ai/direct). Phiên bản static host không hỗ trợ gọi API máy chủ.'
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsAnalyzing(true);
    setErrorMsg(null);

    try {
      const options: AiDirectorRequestOptions = {
        selectEmphasisWords,
        applyVisualStyle,
        optimizeLineBreaks,
        transcribeOrRefineTiming: cues.length === 0 ? true : transcribeOrRefineTiming,
        userPrompt: userPrompt.trim() || undefined,
        moodPreset: moodPreset || undefined,
        voicePlaybackRate,
        audioDurationSec,
        aspectRatio,
        isDemoAudio: !audioName,
      };

      const form = new FormData();
      form.append(
        'cuesJson',
        JSON.stringify(
          cues.map((c) => ({
            id: c.id,
            index: c.index,
            startSec: c.startSec,
            endSec: c.endSec,
            text: c.text,
          }))
        )
      );
      form.append('optionsJson', JSON.stringify(options));

      if (includeAudio && audioBlob) {
        const filename = audioName || 'demo-audio.wav';
        form.append('audio', audioBlob, filename);
      }

      const res = await fetch('/api/ai/direct', {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          `Máy chủ phản hồi không hợp lệ (HTTP ${res.status}). Hãy đảm bảo server backend đang chạy.`
        );
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof data?.error === 'string' && data.error
            ? data.error
            : `Yêu cầu AI thất bại (HTTP ${res.status}).`
        );
      }

      setResult(data as AiDirectorResult);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể kết nối AI Đạo Diễn.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleApply = () => {
    if (!result) return;
    onApplyResult(result, {
      selectEmphasisWords,
      applyVisualStyle,
      optimizeLineBreaks,
      transcribeOrRefineTiming: cues.length === 0 ? true : transcribeOrRefineTiming,
      userPrompt: userPrompt.trim() || undefined,
      moodPreset: moodPreset || undefined,
      voicePlaybackRate,
      audioDurationSec,
      aspectRatio,
      isDemoAudio: !audioName,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AI Đạo Diễn tự động"
    >
      <div
        ref={khungRef}
        className="w-full sm:max-w-3xl max-h-[94dvh] sm:max-h-[90dvh] bg-[#14171F] border border-white/12 rounded-t-2xl sm:rounded-xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/8 flex items-center justify-between gap-3 shrink-0 bg-[#11131A]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#FF5A1F] to-[#A855F7] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                AI Đạo Diễn Video &amp; Phụ Đề
              </h2>
              <p className="text-[11px] text-[#8E95A5] truncate">
                Tự đọc SRT, nghe nhịp Audio để chọn từ nhấn, ngắt dòng &amp; phối hiệu ứng video
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 text-[#8E95A5] hover:text-white hover:bg-white/8 rounded-md transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {!isOnline && (
            <div className="px-3.5 py-2.5 bg-amber-500/12 border border-amber-400/25 rounded-lg flex items-start gap-2.5 text-xs text-amber-100">
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong className="text-amber-200">Đang không có mạng.</strong> Tính năng AI Đạo
                Diễn cần kết nối Internet để gửi phụ đề và âm thanh tới máy chủ. Các tính năng chỉnh
                sửa, xem trước và xuất video MP4 vẫn dùng bình thường offline.
              </div>
            </div>
          )}

          {/* Media Source Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="w-4 h-4 text-[#FF5A1F] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#E2E5EC]">
                    {cues.length > 0 ? `${cues.length} câu phụ đề (.SRT)` : 'Chưa có phụ đề (.SRT)'}
                  </div>
                  <div className="text-[10.5px] text-[#7C8496] truncate">
                    {cues.length > 0
                      ? 'AI sẽ đọc toàn bộ câu & phân tích từ khóa'
                      : 'AI có thể tự nghe Audio để chép lời thành SRT'}
                  </div>
                </div>
              </div>
              <label className="px-2.5 py-1.5 bg-[#1B1F2A] hover:bg-[#242A38] border border-white/10 rounded text-[11px] font-medium text-[#E2E5EC] cursor-pointer shrink-0 transition-colors">
                Tải .SRT
                <input
                  type="file"
                  accept=".srt,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) {
                      setResult(null);
                      await onUploadSrtFile(file);
                    }
                  }}
                />
              </label>
            </div>

            <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Music className="w-4 h-4 text-[#38BDF8] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#E2E5EC] truncate">
                    {audioName || 'Audio mẫu (112 BPM)'}
                  </div>
                  <div className="text-[10.5px] text-[#7C8496]">
                    {formatTimecodeShort(audioDurationSec)} ·{' '}
                    {audioBlob ? (includeAudio ? 'Sẽ gửi cho AI nghe' : 'Đang tắt gửi Audio') : 'Không có'}
                  </div>
                </div>
              </div>
              <label className="px-2.5 py-1.5 bg-[#1B1F2A] hover:bg-[#242A38] border border-white/10 rounded text-[11px] font-medium text-[#E2E5EC] cursor-pointer shrink-0 transition-colors">
                Tải Audio
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) {
                      setResult(null);
                      setIncludeAudio(true);
                      onUploadAudio(file);
                    }
                  }}
                />
              </label>
            </div>
          </div>

          {/* Options Grid */}
          <div className="bg-[#0E1016] border border-white/8 rounded-lg p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-[#E2E5EC]">
              Phạm vi AI tự động chỉnh sửa
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex items-start gap-2 p-2 rounded-md bg-[#151821] border border-white/6 cursor-pointer hover:border-white/15 transition-colors">
                <input
                  type="checkbox"
                  checked={selectEmphasisWords}
                  onChange={(e) => setSelectEmphasisWords(e.target.checked)}
                  className="mt-0.5 accent-[#FF5A1F]"
                />
                <div className="text-[11.5px]">
                  <div className="font-medium text-[#F4F5F7]">Chọn từ nhấn &amp; kiểu nhấn</div>
                  <div className="text-[10.5px] text-[#8E95A5]">
                    Tô sáng 1–3 từ khóa đắt giá nhất mỗi câu
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2 p-2 rounded-md bg-[#151821] border border-white/6 cursor-pointer hover:border-white/15 transition-colors">
                <input
                  type="checkbox"
                  checked={applyVisualStyle}
                  onChange={(e) => setApplyVisualStyle(e.target.checked)}
                  className="mt-0.5 accent-[#FF5A1F]"
                />
                <div className="text-[11.5px]">
                  <div className="font-medium text-[#F4F5F7]">Đạo diễn Style, Font &amp; Nền</div>
                  <div className="text-[10.5px] text-[#8E95A5]">
                    Tự chọn mẫu thiết kế, chuyển động &amp; câu cao trào
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2 p-2 rounded-md bg-[#151821] border border-white/6 cursor-pointer hover:border-white/15 transition-colors">
                <input
                  type="checkbox"
                  checked={optimizeLineBreaks}
                  onChange={(e) => setOptimizeLineBreaks(e.target.checked)}
                  className="mt-0.5 accent-[#FF5A1F]"
                />
                <div className="text-[11.5px]">
                  <div className="font-medium text-[#F4F5F7]">Tối ưu xuống dòng gọn đẹp</div>
                  <div className="text-[10.5px] text-[#8E95A5]">
                    Ngắt nhịp 2–4 từ/dòng chuẩn khung hình {aspectRatio}
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2 p-2 rounded-md bg-[#151821] border border-white/6 cursor-pointer hover:border-white/15 transition-colors">
                <input
                  type="checkbox"
                  checked={includeAudio && Boolean(audioBlob)}
                  disabled={!audioBlob}
                  onChange={(e) => setIncludeAudio(e.target.checked)}
                  className="mt-0.5 accent-[#38BDF8]"
                />
                <div className="text-[11.5px]">
                  <div className="font-medium text-[#F4F5F7]">Nghe file Audio thực tế</div>
                  <div className="text-[10.5px] text-[#8E95A5]">
                    {audioName
                      ? 'Phân tích ngữ điệu, điểm nhấn & nhịp thở giọng nói'
                      : 'Bật nếu muốn AI nghe cả đoạn Audio demo hiện tại'}
                  </div>
                </div>
              </label>
            </div>

            {includeAudio && audioBlob && (
              <label className="flex items-center gap-2 pt-1 text-[11.5px] text-[#B8C0D0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={cues.length === 0 ? true : transcribeOrRefineTiming}
                  disabled={cues.length === 0}
                  onChange={(e) => setTranscribeOrRefineTiming(e.target.checked)}
                  className="accent-[#38BDF8]"
                />
                <span>
                  {cues.length === 0
                    ? 'Tự động chép lời từ Audio thành danh sách câu phụ đề + timing'
                    : 'Cho phép AI căn chỉnh lại thời gian Start/End của các câu cho khớp Audio'}
                </span>
              </label>
            )}
          </div>

          {/* Mood & Custom Prompt */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E2E5EC]">
                Định hướng phong cách / Ghi chú cho AI
              </span>
              <span className="text-[10.5px] text-[#7C8496]">Không bắt buộc</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MOOD_PRESETS.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => setMoodPreset(m.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                    moodPreset === m.id
                      ? 'bg-[#FF5A1F]/20 border-[#FF5A1F]/60 text-[#FF9670]'
                      : 'bg-[#1A1E28] border-white/8 text-[#9BA3B4] hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <textarea
              value={userPrompt}
              onChange={(e) => setUserPrompt(e.target.value)}
              rows={2}
              placeholder="Ví dụ: Hãy nhấn mạnh các động từ hành động và con số, chọn phong cách tối giản điện ảnh chữ trắng nhấn vàng..."
              className="w-full bg-[#0E1016] border border-white/10 focus:border-[#FF5A1F] rounded-lg px-3 py-2 text-xs text-[#F4F5F7] placeholder:text-[#5F6677] focus:outline-none resize-y"
            />
          </div>

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-500/12 border border-red-400/35 text-xs text-red-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium text-red-100">Không thể hoàn tất phân tích AI</p>
                <p className="text-red-200/90 leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          )}

          {/* Result Preview */}
          {result && styleLabels && (
            <div className="bg-[#0D1017] border border-[#A855F7]/35 rounded-xl p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-[#C084FC]" />
                  <span className="text-xs font-semibold text-white">
                    {result.detectedGenre}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#A855F7]/20 border border-[#A855F7]/40 text-[10.5px] font-medium text-[#E9D5FF]">
                    {result.moodLabel}
                  </span>
                </div>
                <span className="text-[11px] font-mono-tabular text-[#9BA3B4]">
                  {result.cues.length} câu · {result.totalEmphasizedWords} từ nhấn
                </span>
              </div>

              <p className="text-xs text-[#C6CCDA] leading-relaxed bg-[#141824] rounded-lg px-3 py-2.5 border border-white/6">
                {result.reasoningSummary}
              </p>

              {applyVisualStyle && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="bg-[#141824] border border-white/8 rounded-lg p-2.5">
                    <div className="text-[10px] text-[#7C8496] mb-0.5 flex items-center gap-1">
                      <Film className="w-3 h-3 text-[#FF5A1F]" /> Mẫu Style
                    </div>
                    <div className="font-medium text-white truncate">
                      {styleLabels.templateName}
                    </div>
                  </div>
                  <div className="bg-[#141824] border border-white/8 rounded-lg p-2.5">
                    <div className="text-[10px] text-[#7C8496] mb-0.5">Chuyển động &amp; Ra</div>
                    <div className="font-medium text-white truncate">
                      {styleLabels.animationName}
                    </div>
                    <div className="text-[10px] text-[#8E95A5] truncate">
                      Ra: {styleLabels.transitionName}
                    </div>
                  </div>
                  <div className="bg-[#141824] border border-white/8 rounded-lg p-2.5">
                    <div className="text-[10px] text-[#7C8496] mb-0.5 flex items-center gap-1">
                      <Highlighter className="w-3 h-3 text-[#FACC15]" /> Kiểu nhấn
                    </div>
                    <div className="font-medium text-white flex items-center gap-1.5 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-sm border border-white/25 shrink-0"
                        style={{ backgroundColor: result.styleDirection.emphasisColor }}
                      />
                      <span className="truncate">{styleLabels.emphasisName}</span>
                    </div>
                  </div>
                  <div className="bg-[#141824] border border-white/8 rounded-lg p-2.5">
                    <div className="text-[10px] text-[#7C8496] mb-0.5">Nền động &amp; Âm thanh</div>
                    <div className="font-medium text-white truncate">{styleLabels.bgName}</div>
                    {styleLabels.soundscapeName && (
                      <div className="text-[10px] text-[#38BDF8] truncate">
                        + {styleLabels.soundscapeName}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Preview Cues List */}
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {result.cues.map((c) => {
                  const rawText = c.formattedText || c.text || '';
                  const { flatWords } = tokenizeCueText(rawText);
                  const emphSet = new Set(c.emphasizedWordIndices || []);
                  return (
                    <div
                      key={`${c.cueId || 'ai'}-${c.index}`}
                      className="px-2.5 py-2 rounded-lg bg-[#141824] border border-white/6 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 text-[10px] font-mono-tabular text-[#7C8496]">
                          <span>#{c.index}</span>
                          {c.startSec != null && c.endSec != null && (
                            <span>
                              {formatTimecodeShort(c.startSec)} → {formatTimecodeShort(c.endSec)}
                            </span>
                          )}
                          {c.emotionTag && (
                            <span className="px-1.5 py-px rounded bg-white/8 text-[#CBD5E1] font-sans">
                              {c.emotionTag}
                            </span>
                          )}
                          {c.cueScaleBoost && c.cueScaleBoost > 1.03 && (
                            <span className="px-1.5 py-px rounded bg-[#FF5A1F]/18 text-[#FF9670] font-sans">
                              Cao trào {Math.round(c.cueScaleBoost * 100)}%
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 text-[12px] leading-snug">
                          {flatWords.map((tok) => {
                            const isEmph = emphSet.has(tok.wordIndex);
                            return (
                              <span
                                key={tok.wordIndex}
                                style={
                                  isEmph
                                    ? {
                                        color: result.styleDirection.emphasisColor,
                                        backgroundColor: `${result.styleDirection.emphasisColor}22`,
                                      }
                                    : undefined
                                }
                                className={
                                  isEmph
                                    ? 'px-1 rounded font-semibold underline decoration-white/30'
                                    : 'text-[#D5D9E2]'
                                }
                              >
                                {tok.word}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-white/8 bg-[#11131A] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            className="px-3.5 py-2 rounded-lg bg-[#1A1E28] hover:bg-[#232836] border border-white/10 text-xs font-medium text-[#CBD5E1] transition-colors cursor-pointer"
          >
            Đóng
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canRun}
              onClick={handleAnalyze}
              className="px-4 py-2 rounded-lg bg-[#232838] hover:bg-[#2C3347] disabled:opacity-45 border border-[#A855F7]/45 text-xs font-semibold text-white flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C084FC]" />
                  <span>Đang phân tích ({elapsedSec}s)...</span>
                </>
              ) : result ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 text-[#C084FC]" />
                  <span>Phân tích lại</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-[#C084FC]" />
                  <span>AI Phân tích &amp; Đạo diễn</span>
                </>
              )}
            </button>

            {result && (
              <button
                type="button"
                onClick={handleApply}
                className="px-4 py-2 rounded-lg bg-[#FF5A1F] hover:bg-[#E84D14] text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer shadow-lg shadow-[#FF5A1F]/20"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Áp dụng vào Video</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
