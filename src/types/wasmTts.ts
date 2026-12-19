export type WasmTtsModelId = 'Xenova/mms-tts-vie' | 'Xenova/mms-tts-eng';

export type WasmTtsDtype = 'q8' | 'fp32';

export type WasmTtsAlignmentMode = 'auto_follow_voice' | 'fit_srt_timeline';

export interface WasmTtsModelOption {
  id: WasmTtsModelId;
  label: string;
  languageLabel: string;
  description: string;
  approxSizeQ8: string;
  approxSizeFp32: string;
  sampleRate: number;
}

export const WASM_TTS_MODELS: WasmTtsModelOption[] = [
  {
    id: 'Xenova/mms-tts-vie',
    label: 'Tiếng Việt (MMS-TTS VIE)',
    languageLabel: 'Tiếng Việt',
    description: 'Đọc tự nhiên đầy đủ dấu tiếng Việt, chạy hoàn toàn trên máy bằng WebAssembly.',
    approxSizeQ8: '~38 MB',
    approxSizeFp32: '~140 MB',
    sampleRate: 16000,
  },
  {
    id: 'Xenova/mms-tts-eng',
    label: 'English (MMS-TTS ENG)',
    languageLabel: 'Tiếng Anh',
    description: 'Giọng đọc tiếng Anh rõ ràng, nhỏ gọn và hoạt động ngoại tuyến sau lần tải đầu.',
    approxSizeQ8: '~38 MB',
    approxSizeFp32: '~140 MB',
    sampleRate: 16000,
  },
];

export interface WasmTtsOptions {
  modelId: WasmTtsModelId;
  dtype: WasmTtsDtype;
  alignmentMode: WasmTtsAlignmentMode;
  gapSec: number; // Khoảng nghỉ giữa 2 câu khi nối tự động (0..1.5s)
  voicePlaybackRate: number; // Tốc độ phát mặc định giữ cao độ (0.7..1.3)
  alignProjectTimingMode: boolean; // Tự chuyển dự án sang chế độ Khớp Audio
}

export const DEFAULT_WASM_TTS_OPTIONS: WasmTtsOptions = {
  modelId: 'Xenova/mms-tts-vie',
  dtype: 'q8',
  alignmentMode: 'auto_follow_voice',
  gapSec: 0.22,
  voicePlaybackRate: 1,
  alignProjectTimingMode: true,
};

export interface WasmTtsProgressEvent {
  phase: 'loading-model' | 'model-ready' | 'synthesizing' | 'assembling' | 'done';
  message: string;
  /** Tiến độ tải mô hình hoặc tổng hợp (0..100) */
  percent: number;
  currentCueIndex?: number;
  totalCues?: number;
  currentCueText?: string;
}

export interface AlignedCueTiming {
  cueId: string;
  startSec: number;
  endSec: number;
}

export interface WasmTtsSegmentOutput {
  cueId: string;
  startSec: number;
  endSec: number;
  samples: Float32Array;
  sampleRate: number;
}

export interface WasmTtsGenerationResult {
  wavBlob: Blob;
  wavFile: File;
  fileName: string;
  durationSec: number;
  sampleRate: number;
  cueCount: number;
  synthesizedCount: number;
  skippedCount: number;
  alignedTimings: AlignedCueTiming[];
  modelId: WasmTtsModelId;
  dtype: WasmTtsDtype;
  voicePlaybackRate: number;
  alignmentMode: WasmTtsAlignmentMode;
}

export interface WasmTtsPreviewResult {
  wavBlob: Blob;
  durationSec: number;
  sampleRate: number;
  text: string;
}
