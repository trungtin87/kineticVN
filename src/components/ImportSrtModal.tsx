import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHopThoai } from '../hooks/useHopThoai';
import {
  AlignLeft,
  AudioLines,
  Braces,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  CornerDownLeft,
  Download,
  FileText,
  Film,
  FolderOpen,
  Highlighter,
  Music,
  Scissors,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DEFAULT_DURATION_SETTINGS,
  ProjectDurationSettings,
  SubtitleCue,
  WordStyleOverride,
} from '../types/studio';
import {
  buildTimedCuesFromReadingPace,
  buildTimedCuesFromScript,
  cuesToScriptText,
  exportSrt,
  formatTimecodeShort,
  getCursorLineInfo,
  parseSrt,
  previewScriptSplitAtCursor,
  scriptToWordPerLine,
  splitScriptAtCursor,
  stepScriptCursorByWord,
  toggleBracketAtCursor,
  tokenizeCueText,
} from '../utils/srtParser';
import {
  DEFAULT_STORYBOARD_OPTIONS,
  extractSubtitlesFromStoryboardJson,
  isStoryboardJsonObject,
  RawStoryboardProject,
  StoryboardExtractionResult,
  StoryboardExtractMode,
  StoryboardExtractOptions,
} from '../utils/storyboardParser';

type EditorMode = 'script' | 'srt' | 'storyboard';
type ChipActionMode = 'bracket' | 'split';

interface ImportSrtModalProps {
  isOpen: boolean;
  cues: SubtitleCue[];
  audioName?: string | null;
  hasCustomVoiceAudio?: boolean;
  audioDurationSec: number;
  voicePlaybackRate?: number;
  audioEnvelope?: Float32Array | null;
  durationSettings?: ProjectDurationSettings;
  emphasisTemplate?: WordStyleOverride;
  onClose: () => void;
  onOpenProjectSettings?: () => void;
  onOpenWasmTts?: () => void;
  onImportCues: (cues: SubtitleCue[]) => void;
  onImportSrtText: (srtText: string) => void;
  onImportWordJson?: (jsonText: string) => void;
  onImportStoryboard?: (
    result: StoryboardExtractionResult,
    syncProjectMeta: boolean
  ) => void;
  onUploadAudio: (file: File) => void;
}

export const ImportSrtModal: React.FC<ImportSrtModalProps> = ({
  isOpen,
  cues,
  audioName = null,
  hasCustomVoiceAudio = false,
  audioDurationSec,
  voicePlaybackRate = 1,
  audioEnvelope = null,
  durationSettings,
  emphasisTemplate,
  onClose,
  onOpenProjectSettings,
  onOpenWasmTts,
  onImportCues,
  onImportSrtText,
  onImportWordJson,
  onImportStoryboard,
  onUploadAudio,
}) => {
  const [mode, setMode] = useState<EditorMode>('script');
  const [scriptTimingMode, setScriptTimingMode] = useState<'auto_by_cues' | 'fit_voice_audio'>(() =>
    hasCustomVoiceAudio ? 'fit_voice_audio' : 'auto_by_cues'
  );
  const [chipMode, setChipMode] = useState<ChipActionMode>('bracket');
  const [scriptText, setScriptText] = useState(() => cuesToScriptText(cues));
  const [srtText, setSrtText] = useState(() => exportSrt(cues, true));
  const [selection, setSelection] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const [cursorBump, setCursorBump] = useState(0);
  const [showMobileFiles, setShowMobileFiles] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);

  const [storyboardObj, setStoryboardObj] = useState<RawStoryboardProject | null>(null);
  const [storyboardOptions, setStoryboardOptions] = useState<StoryboardExtractOptions>(
    () => ({
      ...DEFAULT_STORYBOARD_OPTIONS,
      emphasisTemplate,
    })
  );
  const [syncStoryboardMeta, setSyncStoryboardMeta] = useState(true);
  const [loadingSampleSb, setLoadingSampleSb] = useState(false);

  const scriptTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const srtTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Persists the most recent valid caret/selection across touch blurs on mobile
  const lastValidSelectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  // Queues synchronous selection restoration immediately after React commits text/mode changes
  const pendingSelectionRef = useRef<{ start: number; end: number; focus?: boolean } | null>(null);

  const activeText = mode === 'script' ? scriptText : srtText;

  const updateSelectionSafe = (start: number, end: number, textLen: number) => {
    const s = Math.max(0, Math.min(textLen, start));
    const e = Math.max(0, Math.min(textLen, end));
    lastValidSelectionRef.current = { start: s, end: e };
    setSelection((prev) => (prev.start === s && prev.end === e ? prev : { start: s, end: e }));
  };

  const syncSelectionFromEl = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    const s = el.selectionStart ?? 0;
    const e = el.selectionEnd ?? 0;
    updateSelectionSafe(s, e, el.value.length);
  };

  // Track native selectionchange so mobile touch caret drags (Android/iOS) update React live
  useEffect(() => {
    if (!isOpen) return;
    const onSelectionChange = () => {
      const target = mode === 'script' ? scriptTextareaRef.current : srtTextareaRef.current;
      if (target && document.activeElement === target) {
        syncSelectionFromEl(target);
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [isOpen, mode]);

  // Synchronously restore selection range right after DOM commit so caret never jumps to 0 or end
  useLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    if (!pending) return;
    pendingSelectionRef.current = null;
    const target = mode === 'script' ? scriptTextareaRef.current : srtTextareaRef.current;
    if (!target) return;
    if (pending.focus !== false && document.activeElement !== target) {
      target.focus({ preventScroll: true });
    }
    const maxLen = target.value.length;
    const s = Math.max(0, Math.min(maxLen, pending.start));
    const e = Math.max(0, Math.min(maxLen, pending.end));
    try {
      target.setSelectionRange(s, e);
    } catch {
      // Ignore if textarea is not selectable in current browser state
    }
    lastValidSelectionRef.current = { start: s, end: e };
  }, [scriptText, srtText, mode, selection, cursorBump]);

  const cursorLineInfo = useMemo(
    () => getCursorLineInfo(activeText, selection.start),
    [activeText, selection.start]
  );

  const splitPreview = useMemo(
    () =>
      mode === 'script'
        ? previewScriptSplitAtCursor(scriptText, selection.start, selection.end)
        : null,
    [mode, scriptText, selection.start, selection.end]
  );

  const effectiveDurationSettings = useMemo(
    () => ({ ...DEFAULT_DURATION_SETTINGS, ...durationSettings }),
    [durationSettings]
  );

  const calibratedCues = useMemo(
    () =>
      scriptTimingMode === 'fit_voice_audio'
        ? buildTimedCuesFromScript(
            scriptText,
            audioDurationSec,
            audioEnvelope,
            emphasisTemplate,
            voicePlaybackRate
          )
        : buildTimedCuesFromReadingPace(
            scriptText,
            effectiveDurationSettings,
            emphasisTemplate,
            voicePlaybackRate
          ),
    [
      scriptTimingMode,
      scriptText,
      audioDurationSec,
      audioEnvelope,
      emphasisTemplate,
      voicePlaybackRate,
      effectiveDurationSettings,
    ]
  );

  const calibratedTotalSec = useMemo(() => {
    if (calibratedCues.length === 0) return 0;
    const lastEnd = calibratedCues[calibratedCues.length - 1]?.endSec ?? 0;
    return scriptTimingMode === 'fit_voice_audio'
      ? Math.max(audioDurationSec, lastEnd)
      : lastEnd + effectiveDurationSettings.endPaddingSec;
  }, [calibratedCues, scriptTimingMode, audioDurationSec, effectiveDurationSettings.endPaddingSec]);

  const storyboardResult = useMemo(() => {
    if (!storyboardObj) return null;
    try {
      return extractSubtitlesFromStoryboardJson(storyboardObj, {
        ...storyboardOptions,
        emphasisTemplate,
      });
    } catch {
      return null;
    }
  }, [storyboardObj, storyboardOptions, emphasisTemplate]);

  // Map current lineIndex to calibratedCue index (skipping any blank lines above cursor)
  const activeCalibratedCueIdx = useMemo(() => {
    if (mode !== 'script') return -1;
    const lines = scriptText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    if ((lines[cursorLineInfo.lineIndex] ?? '').trim().length === 0) return -1;
    let nonEmptyBefore = 0;
    for (let i = 0; i < cursorLineInfo.lineIndex; i++) {
      if ((lines[i] ?? '').trim().length > 0) nonEmptyBefore++;
    }
    return nonEmptyBefore;
  }, [mode, scriptText, cursorLineInfo.lineIndex]);

  const khungRef = useRef<HTMLDivElement>(null);
  useHopThoai(isOpen, onClose, khungRef);

  if (!isOpen) return null;

  const getCurrentRange = (): { start: number; end: number } => {
    const isScript = mode === 'script';
    const currentText = isScript ? scriptText : srtText;
    const refEl = isScript ? scriptTextareaRef.current : srtTextareaRef.current;

    if (refEl && document.activeElement === refEl) {
      const s = refEl.selectionStart ?? lastValidSelectionRef.current.start;
      const e = refEl.selectionEnd ?? lastValidSelectionRef.current.end;
      return {
        start: Math.max(0, Math.min(currentText.length, s)),
        end: Math.max(0, Math.min(currentText.length, e)),
      };
    }

    return {
      start: Math.max(0, Math.min(currentText.length, lastValidSelectionRef.current.start)),
      end: Math.max(0, Math.min(currentText.length, lastValidSelectionRef.current.end)),
    };
  };

  const applyCursorMove = (nextPos: number, endPos = nextPos) => {
    const isScript = mode === 'script';
    const currentText = isScript ? scriptText : srtText;
    const s = Math.max(0, Math.min(currentText.length, nextPos));
    const e = Math.max(0, Math.min(currentText.length, endPos));
    pendingSelectionRef.current = { start: s, end: e, focus: true };
    updateSelectionSafe(s, e, currentText.length);
    setCursorBump((v) => v + 1);
  };

  const handleStepWord = (direction: -1 | 1) => {
    const isScript = mode === 'script';
    const currentText = isScript ? scriptText : srtText;
    const { start } = getCurrentRange();
    const nextPos = stepScriptCursorByWord(currentText, start, direction);
    applyCursorMove(nextPos);
  };

  const applyToggleBracket = (customStart?: number, customEnd?: number) => {
    const isScript = mode === 'script';
    const currentText = isScript ? scriptText : srtText;
    const fallback = getCurrentRange();

    const s = customStart !== undefined ? customStart : fallback.start;
    const e = customEnd !== undefined ? customEnd : fallback.end;

    const res = toggleBracketAtCursor(currentText, s, e);
    if (res.action === 'none') return;

    pendingSelectionRef.current = {
      start: res.nextSelStart,
      end: res.nextSelEnd,
      focus: true,
    };
    if (isScript) {
      setScriptText(res.nextText);
    } else {
      setSrtText(res.nextText);
    }
    updateSelectionSafe(res.nextSelStart, res.nextSelEnd, res.nextText.length);
  };

  const handleInsertSplitNewline = (customStart?: number, customEnd?: number) => {
    const isScript = mode === 'script';
    const currentText = isScript ? scriptText : srtText;
    const fallback = getCurrentRange();
    const start = customStart !== undefined ? customStart : fallback.start;
    const end = customEnd !== undefined ? customEnd : fallback.end;

    if (isScript) {
      const res = splitScriptAtCursor(currentText, start, end);
      pendingSelectionRef.current = {
        start: res.nextCursor,
        end: res.nextCursor,
        focus: true,
      };
      setScriptText(res.nextText);
      updateSelectionSafe(res.nextCursor, res.nextCursor, res.nextText.length);
    } else {
      const nextText = currentText.slice(0, start) + '\n' + currentText.slice(end);
      const nextPos = start + 1;
      pendingSelectionRef.current = {
        start: nextPos,
        end: nextPos,
        focus: true,
      };
      setSrtText(nextText);
      updateSelectionSafe(nextPos, nextPos, nextText.length);
    }
  };

  const handleSwitchMode = (nextMode: EditorMode) => {
    if (nextMode === mode) return;
    if (nextMode === 'srt') {
      if (mode === 'storyboard' && storyboardResult && storyboardResult.cues.length > 0) {
        setSrtText(exportSrt(storyboardResult.cues, true));
      } else if (calibratedCues.length > 0) {
        setSrtText(exportSrt(calibratedCues, true));
      }
    } else if (nextMode === 'script') {
      if (mode === 'storyboard' && storyboardResult && storyboardResult.cues.length > 0) {
        setScriptText(cuesToScriptText(storyboardResult.cues));
        if (!hasCustomVoiceAudio) {
          setScriptTimingMode('auto_by_cues');
        }
      } else if (mode === 'srt') {
        const parsed = parseSrt(srtText, emphasisTemplate);
        if (parsed.length > 0) {
          setScriptText(cuesToScriptText(parsed));
        }
      }
    }
    pendingSelectionRef.current = { start: 0, end: 0, focus: false };
    lastValidSelectionRef.current = { start: 0, end: 0 };
    setSelection({ start: 0, end: 0 });
    setMode(nextMode);
  };

  const handleTryLoadStoryboardText = (rawText: string): boolean => {
    const parsed = JSON.parse(rawText);
    if (isStoryboardJsonObject(parsed)) {
      setStoryboardObj(parsed);
      setMode('storyboard');
      setJsonError(null);
      setShowMobileFiles(false);
      return true;
    }
    return false;
  };

  const handleLoadSampleStoryboard = async () => {
    if (loadingSampleSb) return;
    setLoadingSampleSb(true);
    setJsonError(null);
    try {
      const url = `${import.meta.env.BASE_URL}assets/aistudio/sintel-du-an-phim-mo-durian_55788c11.json`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const obj = await res.json();
      if (!isStoryboardJsonObject(obj)) {
        throw new Error('Dữ liệu mẫu phân cảnh không hợp lệ.');
      }
      setStoryboardObj(obj);
      setMode('storyboard');
    } catch (err) {
      setJsonError(
        err instanceof Error
          ? `Không thể mở mẫu phân cảnh Sintel: ${err.message}`
          : 'Không thể mở mẫu phân cảnh Sintel.'
      );
    } finally {
      setLoadingSampleSb(false);
    }
  };

  const handleDownloadSrt = () => {
    const cuesToSave =
      mode === 'storyboard'
        ? storyboardResult?.cues || []
        : mode === 'script'
        ? calibratedCues
        : parseSrt(srtText, emphasisTemplate);
    const content =
      cuesToSave.length > 0 ? exportSrt(cuesToSave, false) : srtText;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      mode === 'storyboard' && storyboardResult
        ? `${storyboardResult.summary.title.toLowerCase().replace(/[^a-z0-9]+/gi, '_')}.srt`
        : 'hoattu_subtitles.srt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeWordToken =
    cursorLineInfo.activeTokenIdx >= 0
      ? cursorLineInfo.tokens[cursorLineInfo.activeTokenIdx]
      : null;

  const hasRangeSelection = selection.end > selection.start;
  const bracketButtonLabel = hasRangeSelection
    ? 'Bọc [cụm]'
    : activeWordToken
    ? activeWordToken.emphasized
      ? `Bỏ [${activeWordToken.word}]`
      : `Bọc [${activeWordToken.word}]`
    : 'Bọc [từ]';

  const splitButtonLabel =
    mode === 'script' && splitPreview?.canSplitSentence
      ? `Tách sau "${splitPreview.beforeWord}"`
      : 'Tách câu';

  const avgCueDuration =
    calibratedCues.length > 0
      ? calibratedCues.reduce((sum, c) => sum + Math.max(0, c.endSec - c.startSec), 0) /
        calibratedCues.length
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-4">
      <div
        ref={khungRef}
        role="dialog"
        aria-modal="true"
        aria-label="Nhập phụ đề / kịch bản"
        className="w-full max-w-2xl bg-[#14171F] sm:border border-white/12 rounded-none sm:rounded-lg overflow-hidden shadow-2xl flex flex-col h-[100dvh] sm:h-auto sm:max-h-[92dvh]">
        {/* Modal Header */}
        <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b border-white/8 flex items-center justify-between shrink-0 bg-[#111318]">
          <h3 className="font-display text-sm font-semibold text-[#F4F5F7] truncate pr-2">
            Soạn thảo nội dung &amp; SRT trực tiếp
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 text-[#8E95A5] hover:text-white rounded cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher + Mobile Files Toggle */}
        <div className="px-3 sm:px-5 pt-1.5 sm:pt-2.5 pb-0 border-b border-white/8 bg-[#10131A] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => handleSwitchMode('script')}
              className={`px-2.5 sm:px-3 py-2 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'script'
                  ? 'border-[#FF5A1F] text-white'
                  : 'border-transparent text-[#8E95A5] hover:text-white'
              }`}
            >
              <AlignLeft className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />
              <span className="sm:hidden">Soạn nhanh</span>
              <span className="hidden sm:inline">Soạn nội dung nhanh (1 dòng = 1 câu)</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchMode('srt')}
              className={`px-2.5 sm:px-3 py-2 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'srt'
                  ? 'border-[#38BDF8] text-white'
                  : 'border-transparent text-[#8E95A5] hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              <span className="sm:hidden">Mã .SRT</span>
              <span className="hidden sm:inline">Mã nguồn .SRT</span>
            </button>

            <button
              type="button"
              onClick={() => handleSwitchMode('storyboard')}
              className={`px-2.5 sm:px-3 py-2 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'storyboard'
                  ? 'border-[#34D399] text-white'
                  : 'border-transparent text-[#8E95A5] hover:text-white'
              }`}
            >
              <Film className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span className="sm:hidden">Phân cảnh</span>
              <span className="hidden sm:inline">Phân cảnh (JSON)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowMobileFiles((v) => !v)}
            className="sm:hidden mb-1 px-2 py-1 rounded bg-[#1A1E28] border border-white/10 text-[11px] text-[#D5D9E2] flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-3 h-3 text-[#38BDF8]" />
            <span>Tệp</span>
            {showMobileFiles ? (
              <ChevronUp className="w-3 h-3 text-[#8E95A5]" />
            ) : (
              <ChevronDown className="w-3 h-3 text-[#8E95A5]" />
            )}
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-2.5 sm:p-5 flex flex-col gap-2 sm:gap-3 min-h-0 flex-1 overflow-y-auto">
          {/* File Pickers Row */}
          <div className={`${showMobileFiles ? 'grid' : 'hidden'} sm:grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:gap-2 shrink-0`}>
            <label className="flex items-center justify-center gap-2 py-2 px-3 bg-[#1A1E28] hover:bg-[#222735] border border-white/10 rounded-md cursor-pointer text-xs font-medium text-[#E2E5EC]">
              <FileText className="w-4 h-4 text-[#FF5A1F] shrink-0" />
              <span>Chọn file .SRT / .TXT</span>
              <input
                type="file"
                accept=".srt,.txt,.json"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const raw = await f.text();
                    setJsonError(null);
                    if (f.name.toLowerCase().endsWith('.json')) {
                      try {
                        if (handleTryLoadStoryboardText(raw)) {
                          e.target.value = '';
                          return;
                        }
                        if (onImportWordJson) {
                          onImportWordJson(raw);
                          onClose();
                          e.target.value = '';
                          return;
                        }
                      } catch (err) {
                        setJsonError(
                          err instanceof Error ? err.message : 'Không thể đọc tệp JSON.'
                        );
                        e.target.value = '';
                        return;
                      }
                    }
                    if (raw.includes('-->')) {
                      setSrtText(raw);
                      const parsed = parseSrt(raw, emphasisTemplate);
                      setScriptText(parsed.length > 0 ? cuesToScriptText(parsed) : raw);
                    } else {
                      setScriptText(raw);
                      setMode('script');
                    }
                    lastValidSelectionRef.current = { start: 0, end: 0 };
                    setSelection({ start: 0, end: 0 });
                    setShowMobileFiles(false);
                  }
                  e.target.value = '';
                }}
              />
            </label>

            {onImportWordJson && (
              <label className="flex items-center justify-center gap-2 py-2 px-3 bg-[#1A1E28] hover:bg-[#222735] border border-white/10 rounded-md cursor-pointer text-xs font-medium text-[#E2E5EC]">
                <Braces className="w-4 h-4 text-[#34D399] shrink-0" />
                <span>JSON Phân cảnh / Word</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      try {
                        setJsonError(null);
                        const raw = await f.text();
                        if (handleTryLoadStoryboardText(raw)) {
                          e.target.value = '';
                          return;
                        }
                        onImportWordJson(raw);
                        onClose();
                      } catch (err) {
                        setJsonError(
                          err instanceof Error
                            ? err.message
                            : 'Không thể đọc JSON Phân cảnh hoặc Word-Timing'
                        );
                      }
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            )}

            <label className="flex items-center justify-center gap-2 py-2 px-3 bg-[#1A1E28] hover:bg-[#222735] border border-white/10 rounded-md cursor-pointer text-xs font-medium text-[#E2E5EC]">
              <Music className="w-4 h-4 text-[#38BDF8] shrink-0" />
              <span className="truncate">
                {audioName ? `Audio: ${audioName}` : 'Chọn Audio'}
              </span>
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    onUploadAudio(f);
                    setShowMobileFiles(false);
                  }
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {jsonError && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-400/25 rounded px-3 py-2 shrink-0">
              {jsonError}
            </p>
          )}

          {/* Cursor-aware Quick Emphasis, Word-Step & Split Action Bar */}
          {mode !== 'storyboard' && (
            <div className="p-1.5 sm:p-2.5 bg-[#0E1015] border border-white/10 rounded-md flex flex-wrap items-center justify-between gap-1.5 shrink-0">
              <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-wrap">
                {/* Word-by-word cursor control buttons (crucial on phone & great on PC) */}
                <div className="flex items-center bg-[#171A21] border border-white/10 rounded overflow-hidden shrink-0">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleStepWord(-1)}
                    title="Lùi con trỏ sang từ trước"
                    className="px-1.5 sm:px-2 py-1.5 text-[11px] font-medium text-[#D5D9E2] hover:bg-[#222733] hover:text-white flex items-center gap-0.5 cursor-pointer border-r border-white/8"
                  >
                    <ChevronLeft className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span className="hidden xs:inline">Từ</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleStepWord(1)}
                    title="Tiến con trỏ sang từ tiếp theo"
                    className="px-1.5 sm:px-2 py-1.5 text-[11px] font-medium text-[#D5D9E2] hover:bg-[#222733] hover:text-white flex items-center gap-0.5 cursor-pointer"
                  >
                    <span className="hidden xs:inline">Từ</span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#38BDF8]" />
                  </button>
                </div>

                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToggleBracket()}
                  className={`px-2 sm:px-2.5 py-1.5 rounded text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    activeWordToken?.emphasized
                      ? 'bg-[#262B38] hover:bg-[#313849] text-[#FF8C66] border border-[#FF5A1F]/45'
                      : 'bg-[#FF5A1F] hover:bg-[#FF703B] text-white'
                  }`}
                >
                  <Highlighter className="w-3.5 h-3.5 shrink-0" />
                  <span className="max-w-[125px] sm:max-w-[180px] truncate">{bracketButtonLabel}</span>
                </button>

                {mode === 'script' && (
                  <>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleInsertSplitNewline()}
                      title="Xuống dòng tách thành câu mới tại con trỏ (Shift+Enter)"
                      className="px-2 sm:px-2.5 py-1.5 rounded text-xs font-medium bg-[#171A21] hover:bg-[#222733] border border-[#34D399]/35 text-[#E2E5EC] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <CornerDownLeft className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                      <span className="max-w-[130px] sm:max-w-none truncate">{splitButtonLabel}</span>
                    </button>

                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        const next = scriptToWordPerLine(scriptText);
                        if (!next) return;
                        pendingSelectionRef.current = { start: 0, end: 0, focus: true };
                        setScriptText(next);
                        updateSelectionSafe(0, 0, next.length);
                      }}
                      title="Tách mỗi từ thành 1 câu riêng biệt (giữ nguyên toàn bộ [nhấn mạnh])"
                      className="px-2 sm:px-2.5 py-1.5 rounded text-xs font-medium bg-[#171A21] hover:bg-[#222733] border border-[#A78BFA]/40 text-[#DDD6FE] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Scissors className="w-3.5 h-3.5 text-[#A78BFA] shrink-0" />
                      <span>Mỗi từ 1 câu</span>
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-auto">
                {mode === 'script' && (
                  <span className="sm:hidden text-[10.5px] font-mono-tabular text-[#34D399] whitespace-nowrap">
                    {calibratedCues.length} câu · {formatTimecodeShort(calibratedTotalSec)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleDownloadSrt}
                  title="Xuất tải .SRT"
                  className="p-1.5 sm:p-0 text-xs text-[#38BDF8] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Xuất tải .SRT</span>
                </button>
              </div>
            </div>
          )}

          {/* Editor Area */}
          {mode === 'storyboard' ? (
            <div className="flex flex-col gap-3 flex-1 min-h-0">
              {!storyboardResult ? (
                <div className="flex-1 min-h-[210px] bg-[#0D0F14] border border-dashed border-white/15 rounded-lg p-5 flex flex-col items-center justify-center text-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                    <Film className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 max-w-md">
                    <h4 className="text-sm font-semibold text-white">
                      Trích xuất phụ đề tối ưu từ JSON Phân cảnh
                    </h4>
                    <p className="text-xs text-[#8E95A5] leading-relaxed">
                      Tự động đọc các cảnh (shots), thời lượng từng cảnh, lời thoại nhân vật và
                      phần dẫn chuyện; tự ngắt câu gọn 1–2 dòng và đánh dấu từ nhấn thông minh.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <label className="px-3.5 py-2 rounded-md bg-[#FF5A1F] hover:bg-[#E84D14] text-xs font-semibold text-white cursor-pointer flex items-center gap-1.5">
                      <Braces className="w-3.5 h-3.5" />
                      <span>Chọn file .JSON phân cảnh</span>
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            try {
                              const raw = await f.text();
                              if (!handleTryLoadStoryboardText(raw)) {
                                setJsonError(
                                  'Tệp JSON này không có cấu trúc shots/screenplay của ứng dụng phân cảnh.'
                                );
                              }
                            } catch (err) {
                              setJsonError(
                                err instanceof Error ? err.message : 'Không thể đọc tệp JSON.'
                              );
                            }
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={loadingSampleSb}
                      onClick={handleLoadSampleStoryboard}
                      className="px-3.5 py-2 rounded-md bg-[#1A1E28] hover:bg-[#222735] border border-white/12 text-xs font-medium text-[#E2E5EC] cursor-pointer disabled:opacity-50"
                    >
                      {loadingSampleSb ? 'Đang nạp mẫu...' : 'Nạp mẫu Sintel (42 cảnh)'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Summary Header */}
                  <div className="bg-[#0E1015] border border-white/10 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {storyboardResult.summary.title}
                      </div>
                      <div className="text-[11px] text-[#8E95A5] font-mono-tabular mt-0.5">
                        {storyboardResult.summary.sceneCount} cảnh ·{' '}
                        {storyboardResult.summary.shotCount} shot ·{' '}
                        {formatTimecodeShort(storyboardResult.summary.totalDurationSec)} ·{' '}
                        <span className="text-[#34D399] font-sans font-semibold">
                          {storyboardResult.cues.length} câu phụ đề
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label className="px-2.5 py-1.5 rounded bg-[#1A1E28] hover:bg-[#222735] border border-white/10 text-[11px] font-medium text-[#E2E5EC] cursor-pointer">
                        Đổi file JSON
                        <input
                          type="file"
                          accept=".json,application/json"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              try {
                                const raw = await f.text();
                                if (!handleTryLoadStoryboardText(raw)) {
                                  setJsonError(
                                    'Tệp JSON này không có cấu trúc phân cảnh hợp lệ.'
                                  );
                                }
                              } catch (err) {
                                setJsonError(
                                  err instanceof Error ? err.message : 'Không thể đọc JSON.'
                                );
                              }
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleDownloadSrt}
                        title="Tải file .SRT từ phân cảnh này"
                        className="px-2.5 py-1.5 rounded bg-[#1A1E28] hover:bg-[#222735] border border-white/10 text-[11px] text-[#38BDF8] flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>.SRT</span>
                      </button>
                    </div>
                  </div>

                  {/* Extraction Mode Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 shrink-0">
                    {(
                      [
                        {
                          id: 'narration_and_dialogue' as StoryboardExtractMode,
                          title: 'Kể chuyện & Thoại',
                          desc: 'Đầy đủ lời dẫn + thoại, ngắt câu gọn khớp từng shot',
                        },
                        {
                          id: 'notes_summary' as StoryboardExtractMode,
                          title: 'Tóm tắt cảnh + Thoại',
                          desc: 'Dùng ghi chú súc tích mỗi cảnh + lời thoại nhân vật',
                        },
                        {
                          id: 'dialogue_only' as StoryboardExtractMode,
                          title: 'Chỉ Lời thoại',
                          desc: `Chỉ giữ ${storyboardResult.summary.dialogueCount} câu nhân vật nói`,
                        },
                      ]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setStoryboardOptions((prev) => ({
                            ...prev,
                            mode: opt.id,
                            showSpeakerPrefix:
                              opt.id === 'dialogue_only' ? true : prev.showSpeakerPrefix,
                          }))
                        }
                        className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                          storyboardOptions.mode === opt.id
                            ? 'bg-[#FF5A1F]/14 border-[#FF5A1F]'
                            : 'bg-[#171A21] border-white/8 hover:border-white/20'
                        }`}
                      >
                        <div className="text-xs font-semibold text-white">{opt.title}</div>
                        <div className="text-[10.5px] text-[#8E95A5] mt-0.5 leading-snug">
                          {opt.desc}
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Fine Controls */}
                  <div className="bg-[#0E1015] border border-white/8 rounded-md p-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-[#CBD5E1] shrink-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#8E95A5]">Độ dài câu:</span>
                      {[
                        { label: 'Ngắn (48)', val: 48 },
                        { label: 'Tối ưu (62)', val: 62 },
                        { label: 'Dài (82)', val: 82 },
                      ].map((preset) => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() =>
                            setStoryboardOptions((p) => ({ ...p, maxCharsPerCue: preset.val }))
                          }
                          className={`px-2 py-0.5 rounded border text-[10.5px] cursor-pointer ${
                            storyboardOptions.maxCharsPerCue === preset.val
                              ? 'bg-[#34D399]/18 border-[#34D399] text-[#34D399] font-semibold'
                              : 'bg-[#171A21] border-white/10 text-[#9BA3B4] hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={storyboardOptions.autoEmphasis}
                        onChange={(e) =>
                          setStoryboardOptions((p) => ({ ...p, autoEmphasis: e.target.checked }))
                        }
                        className="accent-[#FF5A1F]"
                      />
                      <span>Tự nhấn nhân vật &amp; từ khóa</span>
                    </label>

                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={storyboardOptions.showSpeakerPrefix}
                        onChange={(e) =>
                          setStoryboardOptions((p) => ({
                            ...p,
                            showSpeakerPrefix: e.target.checked,
                          }))
                        }
                        className="accent-[#FF5A1F]"
                      />
                      <span>Hiện tên người nói</span>
                    </label>

                    {storyboardOptions.mode === 'dialogue_only' && (
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={storyboardOptions.keepOriginalTiming}
                          onChange={(e) =>
                            setStoryboardOptions((p) => ({
                              ...p,
                              keepOriginalTiming: e.target.checked,
                            }))
                          }
                          className="accent-[#38BDF8]"
                        />
                        <span>Giữ đúng mốc thời gian từng shot</span>
                      </label>
                    )}

                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!storyboardOptions.includeCredits}
                        onChange={(e) =>
                          setStoryboardOptions((p) => ({
                            ...p,
                            includeCredits: !e.target.checked,
                          }))
                        }
                        className="accent-[#FF5A1F]"
                      />
                      <span>Bỏ phần credit / liên kết cuối</span>
                    </label>

                    {onImportStoryboard && (
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={syncStoryboardMeta}
                          onChange={(e) => setSyncStoryboardMeta(e.target.checked)}
                          className="accent-[#34D399]"
                        />
                        <span>
                          Đổi tên &amp; tỉ lệ ({storyboardResult.summary.recommendedAspectRatio})
                        </span>
                      </label>
                    )}
                  </div>

                  {/* Preview Extracted Cues */}
                  <div className="flex-1 min-h-[150px] max-h-[240px] overflow-y-auto space-y-1.5 pr-1">
                    {storyboardResult.cues.map((cue) => {
                      const { flatWords } = tokenizeCueText(cue.text);
                      return (
                        <div
                          key={cue.id}
                          className="px-2.5 py-2 rounded bg-[#0D0F14] border border-white/8 flex items-start gap-2.5 text-xs"
                        >
                          <span className="font-mono-tabular text-[10.5px] text-[#38BDF8] shrink-0 pt-0.5">
                            #{cue.index} · {formatTimecodeShort(cue.startSec)}→
                            {formatTimecodeShort(cue.endSec)}
                          </span>
                          <div className="min-w-0 flex-1 text-[#E2E5EC] leading-snug">
                            {flatWords.map((tok, wi) => {
                              const isEmph = Boolean(cue.wordStyles[tok.wordIndex]?.emphasized);
                              return (
                                <React.Fragment key={tok.wordIndex}>
                                  {wi > 0 && ' '}
                                  <span
                                    className={
                                      isEmph
                                        ? 'text-[#FF8C66] font-semibold bg-[#FF5A1F]/15 px-1 rounded'
                                        : undefined
                                    }
                                  >
                                    {tok.word}
                                  </span>
                                </React.Fragment>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          ) : mode === 'script' ? (
            <div className="flex flex-col gap-2 flex-1 min-h-0">
              <div className="flex items-center justify-between text-[11px] text-[#9BA3B4] flex-wrap gap-2 shrink-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setScriptTimingMode('auto_by_cues')}
                    className={`px-2 py-0.5 rounded border text-[10.5px] font-medium cursor-pointer transition-colors ${
                      scriptTimingMode === 'auto_by_cues'
                        ? 'bg-[#34D399]/18 border-[#34D399]/60 text-[#6EE7B7]'
                        : 'bg-[#171A21] border-white/10 text-[#9BA3B4] hover:text-white'
                    }`}
                  >
                    {hasCustomVoiceAudio ? 'Ước lượng riêng (không theo Audio)' : 'Ước lượng theo độ dài câu'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScriptTimingMode('fit_voice_audio')}
                    className={`px-2 py-0.5 rounded border text-[10.5px] font-medium cursor-pointer transition-colors ${
                      scriptTimingMode === 'fit_voice_audio'
                        ? 'bg-[#38BDF8]/18 border-[#38BDF8]/60 text-[#7DD3FC]'
                        : 'bg-[#171A21] border-white/10 text-[#9BA3B4] hover:text-white'
                    }`}
                  >
                    {hasCustomVoiceAudio
                      ? `Cân chữ theo Audio: ${audioName}`
                      : 'Khớp Audio mẫu'}{' '}
                    ({formatTimecodeShort(audioDurationSec)})
                  </button>
                  {onOpenProjectSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenProjectSettings();
                      }}
                      className="px-2 py-0.5 rounded border border-white/10 bg-[#171A21] hover:bg-[#222735] text-[10.5px] text-[#CBD5E1] cursor-pointer"
                    >
                      Cài đặt đọc...
                    </button>
                  )}
                </div>
                <span className="hidden sm:inline font-mono-tabular text-[#34D399]">
                  {calibratedCues.length} câu · Tổng video {formatTimecodeShort(calibratedTotalSec)}
                  {avgCueDuration > 0 ? ` (~${avgCueDuration.toFixed(1)}s/câu)` : ''}
                </span>
              </div>

              <textarea
                ref={scriptTextareaRef}
                rows={7}
                value={scriptText}
                onChange={(e) => {
                  const el = e.currentTarget;
                  lastValidSelectionRef.current = {
                    start: el.selectionStart ?? 0,
                    end: el.selectionEnd ?? 0,
                  };
                  setScriptText(el.value);
                  syncSelectionFromEl(el);
                }}
                onSelect={(e) => syncSelectionFromEl(e.currentTarget)}
                onClick={(e) => syncSelectionFromEl(e.currentTarget)}
                onKeyUp={(e) => syncSelectionFromEl(e.currentTarget)}
                onMouseUp={(e) => syncSelectionFromEl(e.currentTarget)}
                onTouchEnd={(e) => {
                  const el = e.currentTarget;
                  syncSelectionFromEl(el);
                  window.requestAnimationFrame(() => syncSelectionFromEl(el));
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    e.shiftKey &&
                    !e.ctrlKey &&
                    !e.metaKey &&
                    !e.altKey
                  ) {
                    e.preventDefault();
                    handleInsertSplitNewline(
                      e.currentTarget.selectionStart ?? lastValidSelectionRef.current.start,
                      e.currentTarget.selectionEnd ?? lastValidSelectionRef.current.end
                    );
                    return;
                  }
                  if (
                    (e.ctrlKey || e.metaKey) &&
                    (e.key.toLowerCase() === 'e' || e.key.toLowerCase() === 'b')
                  ) {
                    e.preventDefault();
                    applyToggleBracket(
                      e.currentTarget.selectionStart ?? lastValidSelectionRef.current.start,
                      e.currentTarget.selectionEnd ?? lastValidSelectionRef.current.end
                    );
                  }
                }}
                className="w-full flex-1 min-h-[135px] sm:min-h-[205px] bg-[#0D0F14] border border-white/12 focus:border-[#FF5A1F] rounded-md p-2.5 sm:p-3 text-base sm:text-sm text-[#F4F5F7] focus:outline-none leading-6 sm:leading-7 resize-none sm:resize-y"
                placeholder={`Gõ hoặc dán lời thoại tại đây...\nMỗi dòng (Enter) là 1 câu phụ đề\nChạm vào từ bất kỳ rồi bấm "Bọc [từ]" hoặc "Tách câu"`}
              />

              {/* Interactive Word & Split Strip for Line Under Cursor */}
              {cursorLineInfo.tokens.length > 0 && (
                <div className="p-2 bg-[#0E1015] border border-white/10 rounded-md space-y-1.5 shrink-0">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#8E95A5] flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="shrink-0">
                        Dòng <strong className="text-[#D5D9E2]">#{cursorLineInfo.lineIndex + 1}</strong>
                      </span>
                      {splitPreview?.canSplitSentence ? (
                        <span className="text-[#34D399] truncate">
                          · Điểm ngắt: «{splitPreview.beforeWord}» ✂ «{splitPreview.afterWord}»
                        </span>
                      ) : (
                        <span className="text-[#8E95A5] truncate">
                          {cursorLineInfo.tokens.length >= 2
                            ? chipMode === 'split'
                              ? '· Chạm nút ✂ để tách câu ngay'
                              : '· Chạm từ để nhảy con trỏ / bọc [ ]'
                            : '· Dòng chỉ có 1 từ'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {activeCalibratedCueIdx >= 0 && calibratedCues[activeCalibratedCueIdx] && (
                        <span className="font-mono-tabular text-[#38BDF8]">
                          {formatTimecodeShort(calibratedCues[activeCalibratedCueIdx].startSec)} →{' '}
                          {formatTimecodeShort(calibratedCues[activeCalibratedCueIdx].endSec)}
                        </span>
                      )}

                      {cursorLineInfo.tokens.length >= 2 && (
                        <div className="flex items-center bg-[#171A21] border border-white/10 rounded overflow-hidden">
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setChipMode('bracket')}
                            className={`px-2 py-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                              chipMode === 'bracket'
                                ? 'bg-[#FF5A1F] text-white'
                                : 'text-[#9BA3B4] hover:text-white'
                            }`}
                          >
                            Bọc [ ]
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setChipMode('split')}
                            className={`px-2 py-0.5 text-[10px] font-medium cursor-pointer transition-colors flex items-center gap-0.5 ${
                              chipMode === 'split'
                                ? 'bg-[#34D399] text-[#0B0C0F] font-semibold'
                                : 'text-[#9BA3B4] hover:text-white'
                            }`}
                          >
                            <Scissors className="w-2.5 h-2.5" />
                            <span>Tách câu</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-nowrap sm:flex-wrap items-center overflow-x-auto sm:overflow-visible gap-1.5 pb-0.5">
                    {cursorLineInfo.tokens.map((tok, idx) => {
                      const isCursorHere = idx === cursorLineInfo.activeTokenIdx;
                      const showSplitAfter =
                        chipMode === 'split' && idx < cursorLineInfo.tokens.length - 1;
                      const isActiveSplitBoundary =
                        splitPreview?.canSplitSentence && splitPreview.splitPos === tok.absEnd;

                      return (
                        <React.Fragment key={`${tok.absStart}-${idx}`}>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              if (chipMode === 'bracket') {
                                applyToggleBracket(tok.absStart, tok.absEnd);
                              } else {
                                // In split mode, tapping a word places caret cleanly right after it
                                applyCursorMove(tok.absEnd);
                              }
                            }}
                            className={`px-2.5 py-1 sm:py-0.5 text-xs rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[30px] sm:min-h-0 ${
                              tok.emphasized
                                ? 'bg-[#FF5A1F]/20 border-[#FF5A1F] text-[#FF9B76] font-semibold'
                                : isCursorHere
                                ? 'bg-[#1F2430] border-[#38BDF8]/70 text-white'
                                : 'bg-[#171A21] border-white/10 text-[#D5D9E2] hover:border-white/30'
                            }`}
                          >
                            {tok.emphasized ? `[${tok.word}]` : tok.word}
                          </button>

                          {showSplitAfter && (
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => handleInsertSplitNewline(tok.absEnd, tok.absEnd)}
                              title={`Tách câu ngay sau "${tok.word}"`}
                              className={`px-1.5 py-1 sm:py-0.5 rounded border text-[11px] flex items-center justify-center cursor-pointer shrink-0 min-h-[30px] sm:min-h-0 transition-colors ${
                                isActiveSplitBoundary
                                  ? 'bg-[#34D399] border-[#34D399] text-[#0B0C0F] font-bold shadow-sm'
                                  : 'bg-[#16221E] border-[#34D399]/40 text-[#34D399] hover:bg-[#34D399] hover:text-[#0B0C0F]'
                              }`}
                            >
                              <Scissors className="w-3 h-3" />
                            </button>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 flex-1 min-h-0">
              <div className="text-[11px] sm:text-xs text-[#9BA3B4] shrink-0">
                Bọc từ trong ngoặc vuông <code className="text-[#FF5A1F]">[nhấn mạnh]</code> hoặc dùng <strong className="text-[#38BDF8]">◀ Từ / Từ ▶</strong> rồi bấm Bọc [từ].
              </div>
              <textarea
                ref={srtTextareaRef}
                rows={9}
                value={srtText}
                onChange={(e) => {
                  const el = e.currentTarget;
                  lastValidSelectionRef.current = {
                    start: el.selectionStart ?? 0,
                    end: el.selectionEnd ?? 0,
                  };
                  setSrtText(el.value);
                  syncSelectionFromEl(el);
                }}
                onSelect={(e) => syncSelectionFromEl(e.currentTarget)}
                onClick={(e) => syncSelectionFromEl(e.currentTarget)}
                onKeyUp={(e) => syncSelectionFromEl(e.currentTarget)}
                onMouseUp={(e) => syncSelectionFromEl(e.currentTarget)}
                onTouchEnd={(e) => {
                  const el = e.currentTarget;
                  syncSelectionFromEl(el);
                  window.requestAnimationFrame(() => syncSelectionFromEl(el));
                }}
                onKeyDown={(e) => {
                  if (
                    (e.ctrlKey || e.metaKey) &&
                    (e.key.toLowerCase() === 'e' || e.key.toLowerCase() === 'b')
                  ) {
                    e.preventDefault();
                    applyToggleBracket(
                      e.currentTarget.selectionStart ?? lastValidSelectionRef.current.start,
                      e.currentTarget.selectionEnd ?? lastValidSelectionRef.current.end
                    );
                  }
                }}
                className="w-full flex-1 min-h-[160px] sm:min-h-[220px] bg-[#0D0F14] border border-white/12 focus:border-[#38BDF8] rounded-md p-2.5 sm:p-3 text-sm sm:text-xs font-mono-tabular text-[#E2E5EC] focus:outline-none leading-relaxed resize-none sm:resize-y"
                placeholder={`1\n00:00:00,500 --> 00:00:03,000\nNhập nội dung [SRT] tại đây`}
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-t border-white/8 flex items-center justify-between gap-2 bg-[#111318] shrink-0">
          <div className="hidden sm:flex text-[11px] text-[#8E95A5] items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
              <span>
                {mode === 'storyboard'
                  ? 'Tự động tách câu theo thời lượng shot & đánh dấu từ khóa'
                  : mode === 'script'
                  ? scriptTimingMode === 'fit_voice_audio'
                    ? 'Chia thời lượng câu khớp với độ dài Audio hiện tại'
                    : `Tự cân thời lượng từng câu (${effectiveDurationSettings.readingCharsPerSec} ký tự/s, tối thiểu ${effectiveDurationSettings.minCueDurationSec.toFixed(1)}s/câu)`
                  : 'Giữ nguyên mã thời gian SRT bạn đã nhập'}
              </span>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
              {onOpenWasmTts && cues.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenWasmTts();
                  }}
                  title="Tạo giọng đọc Audio AI trực tiếp từ phụ đề hiện tại"
                  className="hidden sm:flex px-3 py-2 text-xs font-medium text-[#FFAE90] hover:text-white bg-[#FF5A1F]/12 hover:bg-[#FF5A1F]/22 border border-[#FF5A1F]/35 rounded-md cursor-pointer items-center gap-1.5 whitespace-nowrap"
                >
                  <AudioLines className="w-3.5 h-3.5 text-[#FF8C66]" />
                  <span>Tạo Audio AI</span>
                </button>
              )}
              {mode === 'storyboard' && storyboardResult && storyboardResult.cues.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleSwitchMode('script')}
                  className="px-3 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white bg-[#1A1E28] hover:bg-[#242A38] border border-white/10 rounded-md cursor-pointer whitespace-nowrap"
                >
                  Chỉnh tay
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-[#A1A8B8] hover:text-white rounded-md cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={
                  mode === 'storyboard'
                    ? !storyboardResult || storyboardResult.cues.length === 0
                    : mode === 'script'
                    ? calibratedCues.length === 0
                    : !srtText.trim()
                }
                onClick={() => {
                  if (mode === 'storyboard') {
                    if (storyboardResult && storyboardResult.cues.length > 0) {
                      if (onImportStoryboard) {
                        onImportStoryboard(storyboardResult, syncStoryboardMeta);
                      } else {
                        onImportCues(storyboardResult.cues);
                      }
                      onClose();
                    }
                  } else if (mode === 'script') {
                    if (calibratedCues.length > 0) {
                      onImportCues(calibratedCues);
                      onClose();
                    }
                  } else {
                    onImportSrtText(srtText);
                    onClose();
                  }
                }}
                className="flex-1 sm:flex-none px-4 py-2 bg-[#FF5A1F] hover:bg-[#E84D14] disabled:opacity-40 text-white text-xs font-semibold rounded-md cursor-pointer disabled:cursor-not-allowed text-center"
              >
                {mode === 'storyboard'
                  ? 'Áp dụng Phụ đề Phân cảnh'
                  : mode === 'script'
                  ? scriptTimingMode === 'fit_voice_audio'
                    ? 'Cân Audio & Lưu vào Dự án'
                    : 'Lưu vào Dự án (Tự cân câu)'
                  : 'Áp dụng SRT vào Timeline'}
              </button>
          </div>
        </div>
      </div>
    </div>
  );
};
