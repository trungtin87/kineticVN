import React, { useMemo, useState } from 'react';
import {
  AudioLines,
  Check,
  Combine,
  Download,
  FileText,
  Gauge,
  Highlighter,
  Music,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { ProjectTimingMode, SubtitleCue } from '../types/studio';
import { formatTimecodeShort, tokenizeCueText } from '../utils/srtParser';

interface CueListPanelProps {
  cues: SubtitleCue[];
  selectedCueId: string | null;
  currentTimeSec: number;
  audioName: string | null;
  hasCustomVoiceAudio?: boolean;
  audioDurationSec: number;
  totalDurationSec?: number;
  timingMode?: ProjectTimingMode;
  onOpenProjectSettings?: () => void;
  voicePlaybackRate?: number;
  onChangeVoicePlaybackRate?: (rate: number, coalesceKey?: string) => void;
  onSyncCuesWithAudio?: () => void;
  onShiftCuesOffset?: (deltaSec: number) => void;
  onStretchCuesTempo?: (factor: number) => void;
  audioSyncNeedsSync?: boolean;
  audioSyncDeltaSec?: number;
  justSyncedAudio?: boolean;
  emphasisDefaultColor: string;
  onSelectCue: (cueId: string, seek?: boolean) => void;
  onQuickToggleWord?: (cueId: string, wordIdx: number) => void;
  onAddCue: () => void;
  onDeleteCue: (cueId: string) => void;
  onSplitCue?: (cueId: string) => void;
  onMergeNextCue?: (cueId: string) => void;
  onExportSrt?: () => void;
  onOpenImport: () => void;
  onOpenAiDirector?: () => void;
  onOpenWasmTts?: () => void;
  onQuickUploadSrt: (file: File) => void;
  onQuickUploadAudio: (file: File) => void;
  className?: string;
}

export const CueListPanel: React.FC<CueListPanelProps> = ({
  cues,
  selectedCueId,
  currentTimeSec,
  audioName,
  hasCustomVoiceAudio = false,
  audioDurationSec,
  totalDurationSec,
  timingMode = 'auto_by_cues',
  onOpenProjectSettings,
  voicePlaybackRate = 1,
  onChangeVoicePlaybackRate,
  onSyncCuesWithAudio,
  onShiftCuesOffset,
  onStretchCuesTempo,
  audioSyncNeedsSync = false,
  audioSyncDeltaSec = 0,
  justSyncedAudio = false,
  emphasisDefaultColor,
  onSelectCue,
  onQuickToggleWord,
  onAddCue,
  onDeleteCue,
  onSplitCue,
  onMergeNextCue,
  onExportSrt,
  onOpenImport,
  onOpenAiDirector,
  onOpenWasmTts,
  onQuickUploadSrt,
  onQuickUploadAudio,
  className = '',
}) => {
  const [query, setQuery] = useState('');
  const [quickEmphasizeMode, setQuickEmphasizeMode] = useState(true);

  const filteredCues = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cues;
    return cues.filter((c) => c.text.toLowerCase().includes(q));
  }, [cues, query]);

  return (
    <aside
      className={`w-full lg:w-[var(--rong-trai,20rem)] lg:max-w-[42vw] bg-[#111318] lg:border-r border-white/8 flex flex-col shrink-0 min-h-0 ${className}`}
    >
      {/* Media Sources Strip */}
      <div className="p-3.5 border-b border-white/8 space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#E2E5EC]">Nguồn dữ liệu</h2>
          <div className="flex items-center gap-1.5">
            {onExportSrt && cues.length > 0 && (
              <button
                type="button"
                onClick={onExportSrt}
                title="Tải xuống file phụ đề .SRT hiện tại"
                className="text-[11px] font-medium text-[#38BDF8] hover:text-[#7DD3FC] transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                <span>.SRT</span>
              </button>
            )}
            {onOpenAiDirector && (
              <button
                type="button"
                onClick={onOpenAiDirector}
                title="AI tự đọc SRT & Audio để chọn từ nhấn và chỉnh video"
                className="px-2 py-0.5 rounded bg-[#A855F7]/18 hover:bg-[#A855F7]/28 border border-[#A855F7]/45 text-xs font-semibold text-[#E9D5FF] hover:text-white transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3 text-[#C084FC]" />
                <span>AI</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenImport}
              className="px-2 py-0.5 rounded bg-[#FF5A1F]/15 hover:bg-[#FF5A1F]/25 border border-[#FF5A1F]/40 text-xs font-semibold text-[#FF7A48] hover:text-[#FF9670] transition-colors cursor-pointer whitespace-nowrap"
            >
              Soạn nhanh / SRT
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center gap-2 px-2.5 py-2 bg-[#171A21] hover:bg-[#1D212B] border border-white/8 rounded-md cursor-pointer transition-colors min-w-0">
            <FileText className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />
            <span className="text-xs text-[#D5D9E2] truncate">Tải file .SRT</span>
            <input
              type="file"
              accept=".srt,.txt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onQuickUploadSrt(file);
                e.target.value = '';
              }}
            />
          </label>

          <label className="flex items-center gap-2 px-2.5 py-2 bg-[#171A21] hover:bg-[#1D212B] border border-white/8 rounded-md cursor-pointer transition-colors min-w-0">
            <Music className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            <span className="text-xs text-[#D5D9E2] truncate">Tải Audio</span>
            <input
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onQuickUploadAudio(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {onOpenWasmTts && (
          <button
            type="button"
            onClick={onOpenWasmTts}
            title="Chuyển toàn bộ câu phụ đề SRT thành giọng đọc Audio (Piper/VITS WASM ngoại tuyến hoặc VieNeu-TTS 48 kHz)"
            className="w-full py-1.5 px-2.5 rounded-md bg-gradient-to-r from-[#FF5A1F]/16 to-[#38BDF8]/12 hover:from-[#FF5A1F]/24 hover:to-[#38BDF8]/20 border border-[#FF5A1F]/35 text-[11px] font-semibold text-[#F4F5F7] flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5 truncate">
              <AudioLines className="w-3.5 h-3.5 text-[#FF8C66] shrink-0" />
              <span className="truncate">Tạo Audio AI từ SRT</span>
            </span>
            <span className="text-[10px] font-medium px-1.5 py-px rounded bg-black/30 text-[#7DD3FC] shrink-0">
              Piper
            </span>
          </button>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#8E95A5] pt-0.5">
          <span
            className="truncate max-w-[155px]"
            title={
              audioName ||
              (timingMode === 'fit_voice_audio'
                ? 'Nhạc mẫu tổng hợp 15.6s'
                : 'Chưa tải Audio giọng nói — thời lượng tính theo từng câu')
            }
          >
            {hasCustomVoiceAudio && audioName
              ? audioName
              : timingMode === 'fit_voice_audio'
              ? 'Audio mẫu (112 BPM)'
              : 'Không có Audio riêng'}
          </span>
          <span className="font-mono-tabular shrink-0 flex items-center gap-1.5 text-[#CBD5E1]">
            {Math.abs(voicePlaybackRate - 1) >= 0.005 && (
              <span className="px-1 py-px rounded bg-[#38BDF8]/18 text-[#7DD3FC] text-[10px] font-semibold">
                {voicePlaybackRate.toFixed(2)}x
              </span>
            )}
            <span>
              {cues.length} câu · {formatTimecodeShort(totalDurationSec ?? audioDurationSec)}
            </span>
          </span>
        </div>

        {onOpenProjectSettings && (
          <button
            type="button"
            onClick={onOpenProjectSettings}
            title="Xem cách tính thời lượng video & tùy chỉnh cài đặt cho dự án này"
            className="w-full px-2.5 py-1.5 rounded-md bg-[#171A21] hover:bg-[#1E232D] border border-white/8 flex items-center justify-between gap-2 text-[11px] text-[#CBD5E1] cursor-pointer transition-colors"
          >
            <span className="flex items-center gap-1.5 truncate">
              <Settings2 className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span className="truncate">
                {hasCustomVoiceAudio && timingMode === 'auto_by_cues'
                  ? `Cần khớp Audio (${formatTimecodeShort(audioDurationSec)})`
                  : timingMode === 'auto_by_cues'
                  ? 'Thời lượng: Ước lượng từ câu'
                  : timingMode === 'fixed_seconds'
                  ? `Thời lượng: Cố định ${formatTimecodeShort(totalDurationSec ?? audioDurationSec)}`
                  : `Thời lượng: Theo Audio (${formatTimecodeShort(audioDurationSec)})`}
              </span>
            </span>
            <span className="text-[10px] text-[#FF8C66] font-semibold shrink-0">Cài đặt</span>
          </button>
        )}

        {onChangeVoicePlaybackRate && (
          <div className="flex items-center gap-2 pt-1 border-t border-white/6">
            <span
              title="Giảm nhịp hoặc tăng tốc giọng Voice nhưng vẫn giữ đồng bộ hoàn toàn với phụ đề"
              className="flex items-center gap-1 text-[10.5px] text-[#9BA3B4] shrink-0"
            >
              <Gauge className="w-3 h-3 text-[#38BDF8]" />
              <span>Nhịp</span>
            </span>
            <button
              type="button"
              onClick={() =>
                onChangeVoicePlaybackRate(
                  Math.max(0.5, voicePlaybackRate - 0.05),
                  'cuepanel-rate-step'
                )
              }
              title="Giảm 5%"
              className="px-1.5 py-0.5 bg-[#171A21] hover:bg-[#222734] border border-white/10 rounded text-[10px] font-mono-tabular text-[#D5D9E2] cursor-pointer shrink-0"
            >
              -
            </button>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.01}
              value={voicePlaybackRate}
              onChange={(e) =>
                onChangeVoicePlaybackRate(Number(e.target.value), 'cuepanel-rate-slider')
              }
              aria-label="Nhịp audio voice"
              className="flex-1 min-w-0"
            />
            <button
              type="button"
              onClick={() =>
                onChangeVoicePlaybackRate(
                  Math.min(1.5, voicePlaybackRate + 0.05),
                  'cuepanel-rate-step'
                )
              }
              title="Tăng 5%"
              className="px-1.5 py-0.5 bg-[#171A21] hover:bg-[#222734] border border-white/10 rounded text-[10px] font-mono-tabular text-[#D5D9E2] cursor-pointer shrink-0"
            >
              +
            </button>
            <span
              className={`font-mono-tabular text-[10.5px] w-10 text-right shrink-0 ${
                Math.abs(voicePlaybackRate - 1) >= 0.005
                  ? 'text-[#7DD3FC] font-semibold'
                  : 'text-[#9BA3B4]'
              }`}
            >
              {voicePlaybackRate.toFixed(2)}x
            </span>
            {Math.abs(voicePlaybackRate - 1) >= 0.005 && (
              <button
                type="button"
                onClick={() => onChangeVoicePlaybackRate(1, 'cuepanel-rate-reset')}
                title="Về chuẩn 1.00x"
                className="p-0.5 text-[#8E95A5] hover:text-white cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {onSyncCuesWithAudio && cues.length > 0 && (() => {
          const isAudioSynced = hasCustomVoiceAudio || timingMode !== 'auto_by_cues';
          return (
            <button
              type="button"
              onClick={onSyncCuesWithAudio}
              title={
                isAudioSynced
                  ? 'Luôn lấy Audio làm chuẩn để căn chỉnh toàn bộ chữ và word-timing khớp theo giọng đọc'
                  : 'Chưa có Audio giọng nói — tạm ước lượng thời lượng từng câu dựa trên độ dài chữ'
              }
              className={`w-full py-1.5 px-2.5 rounded-md border text-[11px] font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                justSyncedAudio
                  ? 'bg-[#34D399]/18 border-[#34D399]/60 text-[#6EE7B7]'
                  : isAudioSynced && audioSyncNeedsSync
                  ? 'bg-[#38BDF8]/15 hover:bg-[#38BDF8]/24 border-[#38BDF8]/55 text-[#E0F2FE]'
                  : 'bg-[#171A21] hover:bg-[#20242E] border-white/10 text-[#D5D9E2]'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                {justSyncedAudio ? (
                  <Check className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                ) : (
                  <RefreshCw className="w-3 h-3 text-[#38BDF8] shrink-0" />
                )}
                <span className="truncate">
                  {justSyncedAudio
                    ? isAudioSynced
                      ? 'Đã cân chữ khớp Audio'
                      : 'Đã ước lượng nhịp chữ'
                    : isAudioSynced
                    ? 'Đồng bộ chữ theo Audio'
                    : 'Ước lượng nhịp từ chữ'}
                </span>
              </span>
              {!justSyncedAudio && isAudioSynced && audioSyncNeedsSync && (
                <span className="text-[10px] font-mono-tabular px-1.5 py-px rounded bg-[#38BDF8]/20 text-[#7DD3FC] shrink-0">
                  {Math.abs(audioSyncDeltaSec) >= 0.1
                    ? `Lệch ${audioSyncDeltaSec > 0 ? '+' : ''}${audioSyncDeltaSec.toFixed(1)}s`
                    : 'Khớp lại'}
                </span>
              )}
            </button>
          );
        })()}

        {(onStretchCuesTempo || onShiftCuesOffset) && cues.length > 0 && (
          <div className={`grid gap-1 ${hasCustomVoiceAudio ? 'grid-cols-2' : 'grid-cols-4'}`}>
            {!hasCustomVoiceAudio && onStretchCuesTempo && (
              <>
                <button
                  type="button"
                  onClick={() => onStretchCuesTempo(0.92)}
                  title="Thu gọn khoảng cách & nhịp chạy chữ nhanh hơn 8%"
                  className="py-1 px-1 bg-[#171A21] hover:bg-[#222734] border border-white/8 rounded text-[10px] font-mono-tabular text-[#B6BDCB] hover:text-white cursor-pointer"
                >
                  Thu -8%
                </button>
                <button
                  type="button"
                  onClick={() => onStretchCuesTempo(1.08)}
                  title="Kéo giãn khoảng cách giữa các từ & câu chậm lại +8%"
                  className="py-1 px-1 bg-[#171A21] hover:bg-[#38BDF8]/18 border border-[#38BDF8]/30 rounded text-[10px] font-mono-tabular text-[#BAE6FD] hover:text-white cursor-pointer"
                >
                  Giãn +8%
                </button>
              </>
            )}
            {onShiftCuesOffset && (
              <>
                <button
                  type="button"
                  onClick={() => onShiftCuesOffset(-0.2)}
                  title="Dịch tinh toàn bộ phụ đề sớm hơn 0.2 giây (giữ nguyên độ dài khớp Audio)"
                  className="py-1 px-1 bg-[#171A21] hover:bg-[#222734] border border-white/8 rounded text-[10px] font-mono-tabular text-[#B6BDCB] hover:text-white cursor-pointer"
                >
                  Dịch -0.2s
                </button>
                <button
                  type="button"
                  onClick={() => onShiftCuesOffset(0.2)}
                  title="Dịch tinh toàn bộ phụ đề trễ hơn 0.2 giây (giữ nguyên độ dài khớp Audio)"
                  className="py-1 px-1 bg-[#171A21] hover:bg-[#222734] border border-white/8 rounded text-[10px] font-mono-tabular text-[#B6BDCB] hover:text-white cursor-pointer"
                >
                  Dịch +0.2s
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Search & Add Header */}
      <div className="px-3.5 py-2.5 border-b border-white/8 space-y-2 shrink-0">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#8B93A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm lời phụ đề..."
              className="w-full bg-[#171A21] text-xs text-[#F4F5F7] placeholder:text-[#8B93A3] pl-8 pr-2.5 py-1.5 rounded-md border border-white/8 focus:outline-none focus:border-[#FF5A1F]"
            />
          </div>
          <button
            type="button"
            onClick={onAddCue}
            title="Thêm câu mới"
            className="px-2.5 py-1.5 bg-[#171A21] hover:bg-[#20242E] border border-white/10 text-xs font-medium text-[#E2E5EC] rounded-md flex items-center gap-1 transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm</span>
          </button>
        </div>

        {onQuickToggleWord && (
          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className="text-[#8E95A5] truncate">
              {quickEmphasizeMode
                ? 'Chạm thẳng vào từ bất kỳ để nhấn nhanh'
                : 'Chạm câu để mở trình sửa chi tiết'}
            </span>
            <button
              type="button"
              onClick={() => setQuickEmphasizeMode((v) => !v)}
              className={`px-2 py-0.5 rounded border flex items-center gap-1 font-medium cursor-pointer shrink-0 transition-colors ${
                quickEmphasizeMode
                  ? 'bg-[#FF5A1F]/16 border-[#FF5A1F]/45 text-[#FF8C66]'
                  : 'bg-[#171A21] border-white/10 text-[#9BA3B4] hover:text-white'
              }`}
            >
              <Highlighter className="w-3 h-3" />
              <span>{quickEmphasizeMode ? 'Nhấn nhanh: BẬT' : 'Nhấn nhanh: TẮT'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Cue List */}
      <div className="flex-1 overflow-y-auto divide-y divide-white/6 min-h-0">
        {filteredCues.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <Upload className="w-6 h-6 text-[#8B93A3] mx-auto" />
            <p className="text-xs text-[#8E95A5]">
              {cues.length === 0
                ? 'Chưa có câu phụ đề nào. Hãy tải file .srt hoặc dán nội dung.'
                : 'Không tìm thấy câu phụ đề phù hợp.'}
            </p>
          </div>
        ) : (
          filteredCues.map((cue) => {
            const realIndex = cues.findIndex((c) => c.id === cue.id);
            const isSelected = cue.id === selectedCueId;
            const isActiveAtPlayhead =
              currentTimeSec >= cue.startSec && currentTimeSec <= cue.endSec;
            const canSplit = cue.endSec - cue.startSec >= 0.35;
            const hasNext = realIndex >= 0 && realIndex < cues.length - 1;
            const hasWordTimings = Boolean(cue.wordTimings && cue.wordTimings.length > 0);
            const { lines } = tokenizeCueText(cue.text);

            return (
              <div
                key={cue.id}
                onClick={() => onSelectCue(cue.id, true)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectCue(cue.id, true);
                  }
                }}
                className={`group px-3.5 py-3 transition-colors cursor-pointer focus:outline-none ${
                  isSelected
                    ? 'bg-[#1B1F29]'
                    : isActiveAtPlayhead
                    ? 'bg-[#161922]'
                    : 'hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] mb-1.5">
                  <div className="flex items-center gap-1.5 font-mono-tabular min-w-0">
                    <span
                      className={`font-semibold ${
                        isSelected
                          ? 'text-[#FF5A1F]'
                          : isActiveAtPlayhead
                          ? 'text-[#38BDF8]'
                          : 'text-[#7C8496]'
                      }`}
                    >
                      #{String((realIndex >= 0 ? realIndex : 0) + 1).padStart(2, '0')}
                    </span>
                    <span className="text-[#8B93A3]">·</span>
                    <span className="text-[#9BA3B4] truncate">
                      {formatTimecodeShort(cue.startSec)} → {formatTimecodeShort(cue.endSec)}
                    </span>
                    {hasWordTimings && (
                      <span
                        title="Có timing chi tiết từng từ"
                        className="px-1 py-px text-[9px] font-semibold bg-[#34D399]/15 text-[#34D399] border border-[#34D399]/30 rounded"
                      >
                        WT
                      </span>
                    )}
                  </div>

                  <div
                    className={`flex items-center gap-0.5 transition-opacity shrink-0 ${
                      isSelected ? 'opacity-100' : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectCue(cue.id, true);
                      }}
                      title="Mở bảng sửa chi tiết câu & màu nhấn"
                      className="px-1.5 py-0.5 text-[10px] text-[#D5D9E2] hover:text-white bg-white/5 hover:bg-white/10 rounded flex items-center gap-1 cursor-pointer mr-0.5"
                    >
                      <SlidersHorizontal className="w-3 h-3 text-[#FF5A1F]" />
                      <span>Sửa</span>
                    </button>
                    {onSplitCue && canSplit && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSplitCue(cue.id);
                        }}
                        title="Tách câu tại kim phát / chia đôi"
                        className="p-1 text-[#7C8496] hover:text-[#FF5A1F] cursor-pointer"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onMergeNextCue && hasNext && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMergeNextCue(cue.id);
                        }}
                        title="Gộp với câu tiếp theo"
                        className="p-1 text-[#7C8496] hover:text-[#38BDF8] cursor-pointer"
                      >
                        <Combine className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteCue(cue.id);
                      }}
                      title="Xóa câu"
                      className="p-1 text-[#7C8496] hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-xs leading-relaxed text-[#E7E9EE] space-y-1">
                  {lines.map((line, lIdx) => (
                    <div key={lIdx} className="flex flex-wrap gap-x-1 gap-y-1">
                      {line.length === 0 ? (
                        <span className="text-[#8B93A3] italic">(dòng trống)</span>
                      ) : (
                        line.map((tok) => {
                          const ws = cue.wordStyles[tok.wordIndex];
                          const isEmph = Boolean(ws?.emphasized);
                          const emphColor = ws?.color || emphasisDefaultColor;

                          if (quickEmphasizeMode && onQuickToggleWord) {
                            return (
                              <button
                                key={tok.wordIndex}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQuickToggleWord(cue.id, tok.wordIndex);
                                }}
                                style={
                                  isEmph
                                    ? {
                                        color: emphColor,
                                        borderColor: `${emphColor}66`,
                                        backgroundColor: `${emphColor}18`,
                                      }
                                    : undefined
                                }
                                className={`px-1.5 py-0.5 rounded border text-xs transition-colors cursor-pointer ${
                                  isEmph
                                    ? 'font-bold'
                                    : 'border-transparent hover:border-white/20 hover:bg-white/6 text-[#E7E9EE]'
                                }`}
                              >
                                {tok.word}
                              </button>
                            );
                          }

                          return (
                            <span
                              key={tok.wordIndex}
                              style={
                                isEmph
                                  ? {
                                      color: emphColor,
                                      fontWeight: 700,
                                    }
                                  : undefined
                              }
                            >
                              {tok.word}
                            </span>
                          );
                        })
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
