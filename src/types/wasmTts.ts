export type TtsEngineKind = 'piper_wasm' | 'vieneu_cloud';

export type TtsModelId =
  | 'cake-vi-v3-multi'
  | 'piper-vi-vivos-xlow'
  | 'piper-vi-vais1000-medium'
  | 'piper-en-lessac-medium'
  | 'vieneu-v3-turbo';

export type WasmTtsAlignmentMode = 'auto_follow_voice' | 'fit_srt_timeline';

export interface TtsVoiceOption {
  /** ID gửi xuống engine: số (0..N) với Piper hoặc tên giọng với VieNeu */
  id: string;
  label: string;
  gender?: 'male' | 'female' | 'unknown';
  region?: string;
  style?: string;
}

export interface TtsModelOption {
  id: TtsModelId;
  engine: TtsEngineKind;
  label: string;
  shortTag: string;
  languageLabel: string;
  espeakVoice?: string;
  description: string;
  approxSize: string;
  sampleRate: number;
  offlineCapable: boolean;
  desktopRecommended?: boolean;
  /** Có hỗ trợ chọn nhiều giọng đọc hay không */
  supportsVoiceSelect: boolean;
  /** Có hỗ trợ chỉnh tốc độ trực tiếp ngay trong lúc mô hình sinh âm hay không */
  supportsNativeSpeed: boolean;
  /** Đường dẫn model ONNX & config JSON (với Piper WASM) */
  onnxUrl?: string;
  configUrl?: string;
  /** Danh sách giọng biết trước; nếu trống và supportsVoiceSelect=true sẽ tự nạp từ config.json */
  presetVoices: TtsVoiceOption[];
  defaultVoiceId: string;
  /** Nếu true, tải danh sách speaker từ speaker_id_map của file .onnx.json */
  dynamicSpeakersFromConfig?: boolean;
}

export const PIPER_PHONEMIZE_BASE_URL =
  'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';

export const VIENEU_DEFAULT_VOICES: TtsVoiceOption[] = [
  { id: 'Hải Đăng', label: 'Hải Đăng', gender: 'male', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Thiện Minh', label: 'Thiện Minh', gender: 'male', region: 'Bắc', style: 'Kể chuyện' },
  { id: 'Adam bựa', label: 'Adam bựa', gender: 'male', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Thiền Tâm Đức', label: 'Thiền Tâm Đức', gender: 'male', region: 'Bắc', style: 'Kể chuyện' },
  { id: 'Quang Sơn', label: 'Quang Sơn', gender: 'male', region: 'Trung', style: 'Tự nhiên' },
  { id: 'Trúc Ly', label: 'Trúc Ly', gender: 'female', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Mai Anh', label: 'Mai Anh', gender: 'female', region: 'Bắc', style: 'Tin tức' },
  { id: 'Ngọc Huyền', label: 'Ngọc Huyền', gender: 'female', region: 'Bắc', style: 'Tự nhiên' },
  { id: 'Thùy Dung', label: 'Thùy Dung', gender: 'female', region: 'Nam', style: 'Tin tức' },
  { id: 'Ngọc Trân', label: 'Ngọc Trân', gender: 'female', region: 'Trung', style: 'Tự nhiên' },
];

export const TTS_MODELS: TtsModelOption[] = [
  {
    id: 'cake-vi-v3-multi',
    engine: 'piper_wasm',
    label: 'Piper/VITS v3 (5 giọng · 22 kHz)',
    shortTag: 'WASM · 5 giọng',
    languageLabel: 'Tiếng Việt',
    espeakVoice: 'vi',
    description:
      'Chất lượng tốt nhất chạy trực tiếp trên máy (257 giờ huấn luyện), chọn được 4 giọng nữ & 1 giọng nam, chỉnh tốc độ trực tiếp.',
    approxSize: '~74 MB',
    sampleRate: 22050,
    offlineCapable: true,
    supportsVoiceSelect: true,
    supportsNativeSpeed: true,
    onnxUrl:
      'https://huggingface.co/CakeByVPBank/piper-pgl-v4-vi_VN-version39_epoch39/resolve/main/vi_VN-csa-voice-piper-v3-medium.onnx',
    configUrl:
      'https://huggingface.co/CakeByVPBank/piper-pgl-v4-vi_VN-version39_epoch39/resolve/main/vi_VN-csa-voice-piper-v3-medium.onnx.json',
    presetVoices: [
      { id: '0', label: 'Ngọc Lan', gender: 'female', region: 'Bắc', style: 'Tự nhiên' },
      { id: '1', label: 'Minh Anh', gender: 'female', region: 'Bắc', style: 'Chững chạc' },
      { id: '2', label: 'Quang Huy', gender: 'male', region: 'Bắc', style: 'Nhẹ nhàng' },
      { id: '3', label: 'Thu Hà', gender: 'female', region: 'Bắc', style: 'Thân thiện' },
      { id: '4', label: 'Yến Nhi', gender: 'female', region: 'Nam', style: 'Năng động' },
    ],
    defaultVoiceId: '0',
  },
  {
    id: 'piper-vi-vivos-xlow',
    engine: 'piper_wasm',
    label: 'Piper/VITS VIVOS (65 giọng · Nhẹ)',
    shortTag: 'WASM · 65 giọng',
    languageLabel: 'Tiếng Việt',
    espeakVoice: 'vi',
    description:
      'Bản siêu nhẹ (~27 MB) rất hợp cho điện thoại, hỗ trợ chọn tới 65 mã giọng nói khác nhau từ bộ dữ liệu VIVOS.',
    approxSize: '~27 MB',
    sampleRate: 16000,
    offlineCapable: true,
    supportsVoiceSelect: true,
    supportsNativeSpeed: true,
    onnxUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vivos/x_low/vi_VN-vivos-x_low.onnx',
    configUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vivos/x_low/vi_VN-vivos-x_low.onnx.json',
    presetVoices: [],
    defaultVoiceId: '0',
    dynamicSpeakersFromConfig: true,
  },
  {
    id: 'piper-vi-vais1000-medium',
    engine: 'piper_wasm',
    label: 'Piper/VITS VAIS1000 (1 giọng · 22 kHz)',
    shortTag: 'WASM · 1 giọng',
    languageLabel: 'Tiếng Việt',
    espeakVoice: 'vi',
    description:
      'Mô hình 1 giọng nữ chuẩn tiếng Việt (ổn định, ít nhiễu), chỉnh tốc độ đọc trực tiếp ngay lúc tạo.',
    approxSize: '~60 MB',
    sampleRate: 22050,
    offlineCapable: true,
    supportsVoiceSelect: false,
    supportsNativeSpeed: true,
    onnxUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx',
    configUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx.json',
    presetVoices: [],
    defaultVoiceId: '0',
  },
  {
    id: 'piper-en-lessac-medium',
    engine: 'piper_wasm',
    label: 'Piper/VITS Lessac (Tiếng Anh · 22 kHz)',
    shortTag: 'WASM · EN',
    languageLabel: 'Tiếng Anh',
    espeakVoice: 'en-us',
    description:
      'Giọng tiếng Anh Mỹ rõ nét (1 giọng cố định), chỉnh tốc độ đọc trực tiếp và dùng ngoại tuyến sau lần tải đầu.',
    approxSize: '~60 MB',
    sampleRate: 22050,
    offlineCapable: true,
    supportsVoiceSelect: false,
    supportsNativeSpeed: true,
    onnxUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx',
    configUrl:
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json',
    presetVoices: [],
    defaultVoiceId: '0',
  },
  {
    id: 'vieneu-v3-turbo',
    engine: 'vieneu_cloud',
    label: 'VieNeu-TTS v3 Turbo (10 giọng · 48 kHz)',
    shortTag: 'Máy tính · Cần mạng',
    languageLabel: 'Tiếng Việt / Anh',
    description:
      'Giọng đọc phòng thu 48 kHz siêu tự nhiên (10 giọng Nam/Nữ đủ 3 miền Bắc – Trung – Nam). Xử lý trực tuyến qua máy chủ VieNeu, khuyên dùng trên máy tính.',
    approxSize: 'Trực tuyến',
    sampleRate: 48000,
    offlineCapable: false,
    desktopRecommended: true,
    supportsVoiceSelect: true,
    supportsNativeSpeed: false,
    presetVoices: VIENEU_DEFAULT_VOICES,
    defaultVoiceId: 'Hải Đăng',
  },
];

export interface WasmTtsOptions {
  modelId: TtsModelId;
  voiceId: string;
  speed: number; // Tốc độ nói (0.70..1.30): gốc mô hình với Piper, hoặc giữ cao độ khi phát với VieNeu
  alignmentMode: WasmTtsAlignmentMode;
  gapSec: number; // Khoảng nghỉ giữa 2 câu khi nối tự động (0..1.2s)
  alignProjectTimingMode: boolean; // Tự chuyển dự án sang chế độ Khớp Audio
}

export const DEFAULT_WASM_TTS_OPTIONS: WasmTtsOptions = {
  modelId: 'cake-vi-v3-multi',
  voiceId: '0',
  speed: 1,
  alignmentMode: 'auto_follow_voice',
  gapSec: 0.22,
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
  modelId: TtsModelId;
  voiceId: string;
  voiceLabel: string;
  /** Tốc độ phát áp vào dự án (1.0 nếu Piper đã xử lý tốc độ ngay trong mô hình) */
  projectPlaybackRate: number;
  alignmentMode: WasmTtsAlignmentMode;
}

export interface WasmTtsPreviewResult {
  wavBlob: Blob;
  durationSec: number;
  sampleRate: number;
  text: string;
}

export function getTtsModelById(modelId: TtsModelId): TtsModelOption {
  return TTS_MODELS.find((m) => m.id === modelId) ?? TTS_MODELS[0];
}
