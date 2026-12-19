import React, { useMemo, useState } from 'react';
import {
  AudioLines,
  Download,
  FileText,
  Highlighter,
  Music,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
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
  embedded?: boolean;
  quickEmphasizeMode?: boolean;
  onToggleQuickEmphasizeMode?: () => void;
  query?: string;
  onQueryChange?: (q: string) => void;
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
  emphasisDefaultColor,
  onSelectCue,
  onQuickToggleWord,
  onAddCue,
  onDeleteCue,
  onExportSrt,
  onOpenImport,
  onOpenWasmTts,
  onQuickUploadSrt,
  onQuickUploadAudio,
  embedded = false,
  quickEmphasizeMode: controlledQuickEmph,
  onToggleQuickEmphasizeMode,
  query: controlledQuery,
  onQueryChange,
  className = '',
}) => {
  const [localQuery, setLocalQuery] = useState('');
  const [localQuickEmph, setLocalQuickEmph] = useState(true);
  const query = controlledQuery !== undefined ? controlledQuery : localQuery;
  const setQuery = (next: string) => {
    if (onQueryChange) onQueryChange(next);
    else setLocalQuery(next);
  };
  const quickEmphasizeMode =
    controlledQuickEmph !== undefined ? controlledQuickEmph : localQuickEmph;
  const toggleQuickEmphasizeMode = () => {
    if (onToggleQuickEmphasizeMode) onToggleQuickEmphasizeMode();
    else setLocalQuickEmph((v) => !v);
  };

  const filteredCues = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cues;
    return cues.filter((c) => c.text.toLowerCase().includes(q));
  }, [cues, query]);

  const WrapperTag = embedded ? 'div' : 'aside';

  return (
    <WrapperTag
      className={
        embedded
          ? `flex-1 flex flex-col min-h-0 min-w-0 bg-[#111318] ${className}`
          : `w-full md:w-[var(--rong-trai,20rem)] md:max-w-[42vw] bg-[#111318] md:border-r border-white/8 flex flex-col shrink-0 min-h-0 ${className}`
      }
    >
      {/* Compact Single-Row Data Sources Strip */}
      <div className="px-3 py-2 border-b border-white/8 space-y-1.5 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenImport}
            title="Soạn kịch bản nhanh, dán SRT hoặc nhập phân cảnh JSON (Ctrl+I)"
            className="flex-1 min-w-0 py-1.5 px-2 rounded bg-[#FF5A1F]/16 hover:bg-[#FF5A1F]/26 border border-[#FF5A1F]/40 text-[11px] font-semibold text-[#FF9670] hover:text-white transition-colors cursor-pointer truncate"
          >
            Soạn / Nhập
          </button>

          <label
            title="Tải file phụ đề .SRT hoặc .TXT"
            className="py-1.5 px-2 bg-[#171A21] hover:bg-[#20242F] border border-white/10 rounded cursor-pointer transition-colors flex items-center gap-1 text-[11px] text-[#E2E5EC] shrink-0"
          >
            <FileText className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />
            <span>SRT</span>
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

          <label
            title="Tải file Audio giọng nói"
            className="py-1.5 px-2 bg-[#171A21] hover:bg-[#20242F] border border-white/10 rounded cursor-pointer transition-colors flex items-center gap-1 text-[11px] text-[#E2E5EC] shrink-0"
          >
            <Music className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            <span>Audio</span>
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

          {onOpenWasmTts && (
            <button
              type="button"
              onClick={onOpenWasmTts}
              title="Tạo Audio AI từ SRT (Piper/VITS WASM ngoại tuyến hoặc VieNeu-TTS 48 kHz)"
              className="py-1.5 px-2 rounded bg-[#171A21] hover:bg-[#20242F] border border-[#38BDF8]/35 text-[11px] font-medium text-[#7DD3FC] hover:text-white flex items-center gap-1 cursor-pointer transition-colors shrink-0"
            >
              <AudioLines className="w-3.5 h-3.5 shrink-0" />
              <span>TTS</span>
            </button>
          )}

          {onExportSrt && cues.length > 0 && (
            <button
              type="button"
              onClick={onExportSrt}
              title="Tải xuống file phụ đề .SRT hiện tại"
              aria-label="Xuất file SRT"
              className="p-1.5 bg-[#171A21] hover:bg-[#20242F] border border-white/10 rounded text-[#8E95A5] hover:text-[#7DD3FC] transition-colors cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Slim 1-line Audio & Duration Status */}
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#8E95A5]">
          <span
            className="truncate min-w-0"
            title={
              audioName ||
              (timingMode === 'fit_voice_audio'
                ? 'Nhạc mẫu tổng hợp 15.6s'
                : 'Chưa tải Audio giọng nói — thời lượng đang ước lượng theo chữ')
            }
          >
            {hasCustomVoiceAudio && audioName
              ? `🔊 ${audioName}`
              : timingMode === 'fit_voice_audio'
              ? 'Audio mẫu (112 BPM)'
              : 'Chưa có Audio riêng'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0 font-mono-tabular text-[#CBD5E1]">
            {Math.abs(voicePlaybackRate - 1) >= 0.005 && (
              <span className="px-1 py-px rounded bg-[#38BDF8]/18 text-[#7DD3FC] text-[9.5px] font-semibold">
                {voicePlaybackRate.toFixed(2)}x
              </span>
            )}
            <span>
              {cues.length} câu · {formatTimecodeShort(totalDurationSec ?? audioDurationSec)}
            </span>
            {onOpenProjectSettings && (
              <button
                type="button"
                onClick={onOpenProjectSettings}
                title="Cài đặt dự án & thời lượng"
                aria-label="Cài đặt dự án"
                className="p-0.5 text-[#34D399] hover:text-white cursor-pointer"
              >
                <Settings2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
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
              onClick={toggleQuickEmphasizeMode}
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
                      isSelected ? 'opacity-100' : 'opacity-100 md:opacity-0 md:group-hover:opacity-100'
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
    </WrapperTag>
  );
};
