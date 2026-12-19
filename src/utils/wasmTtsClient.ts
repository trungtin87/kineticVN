import { SubtitleCue } from '../types/studio';
import {
  WasmTtsDtype,
  WasmTtsGenerationResult,
  WasmTtsModelId,
  WasmTtsOptions,
  WasmTtsPreviewResult,
  WasmTtsProgressEvent,
} from '../types/wasmTts';
import type {
  WasmTtsWorkerRequest,
  WasmTtsWorkerResponse,
} from '../engine/wasmTtsWorker';
import {
  assembleMasterAudioFromSegments,
  cleanCueTextForTts,
  encodeMonoWavBlob,
  peakNormalizeSamples,
  RawSynthesizedSegment,
  trimSilence,
} from './wavEncoder';

let sharedWorker: Worker | null = null;
let activeRequestId: string | null = null;

function getWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('../engine/wasmTtsWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return sharedWorker;
}

function makeRequestId(): string {
  return `tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Kiểm tra xem mô hình TTS WASM đã được lưu sẵn trong bộ nhớ đệm trình duyệt (dùng ngoại tuyến) hay chưa.
 */
export async function isWasmTtsModelCached(modelId: WasmTtsModelId): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open('transformers-cache');
    const keys = await cache.keys();
    return keys.some((req) => req.url.includes(modelId) && req.url.includes('.onnx'));
  } catch {
    return false;
  }
}

export function cancelWasmTts(): void {
  if (sharedWorker && activeRequestId) {
    const msg: WasmTtsWorkerRequest = {
      type: 'cancel',
      requestId: activeRequestId,
    };
    sharedWorker.postMessage(msg);
  }
}

function formatFriendlyError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return 'Không tải được mô hình AI từ mạng. Vui lòng kiểm tra kết nối Internet cho lần tải đầu tiên.';
  }
  if (lower.includes('memory') || lower.includes('oom') || lower.includes('allocation')) {
    return 'Thiết bị không đủ bộ nhớ để chạy mô hình. Hãy thử chọn bản lượng tử hóa Nhẹ (~38 MB) hoặc giảm số câu xử lý cùng lúc.';
  }
  return raw;
}

/**
 * Tổng hợp giọng đọc thử cho 1 câu đơn lẻ mà không ghi đè audio dự án.
 */
export function previewSingleCue(
  text: string,
  options: { modelId: WasmTtsModelId; dtype: WasmTtsDtype },
  onProgress?: (event: WasmTtsProgressEvent) => void
): Promise<WasmTtsPreviewResult> {
  const cleaned = cleanCueTextForTts(text);
  if (!cleaned) {
    return Promise.reject(new Error('Không có nội dung chữ hợp lệ để đọc thử.'));
  }

  return new Promise<WasmTtsPreviewResult>((resolve, reject) => {
    const worker = getWorker();
    const requestId = makeRequestId();
    activeRequestId = requestId;

    const cleanup = () => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      if (activeRequestId === requestId) activeRequestId = null;
    };

    const handleMessage = (event: MessageEvent<WasmTtsWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === 'model-progress') {
        onProgress?.({
          phase: 'loading-model',
          message: msg.file
            ? `Đang tải mô hình AI (${msg.percent}%)...`
            : `Đang chuẩn bị mô hình AI...`,
          percent: msg.percent,
        });
      } else if (msg.type === 'model-ready') {
        onProgress?.({
          phase: 'synthesizing',
          message: 'Đang tổng hợp giọng đọc thử...',
          percent: 60,
        });
      } else if (msg.type === 'preview-done') {
        cleanup();
        const trimmed = trimSilence(msg.samples, 0.008, Math.round(msg.sampleRate * 0.04));
        const finalSamples = trimmed.length > 0 ? peakNormalizeSamples(trimmed, 0.89) : msg.samples;
        const wavBlob = encodeMonoWavBlob(finalSamples, msg.sampleRate);
        const durationSec = Math.round((finalSamples.length / msg.sampleRate) * 1000) / 1000;
        onProgress?.({
          phase: 'done',
          message: 'Sẵn sàng phát thử.',
          percent: 100,
        });
        resolve({
          wavBlob,
          durationSec,
          sampleRate: msg.sampleRate,
          text: cleaned,
        });
      } else if (msg.type === 'error') {
        cleanup();
        reject(new Error(formatFriendlyError(msg.message)));
      }
    };

    const handleError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(formatFriendlyError(err.message || 'Lỗi tiến trình AI WebAssembly.')));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);

    const payload: WasmTtsWorkerRequest = {
      type: 'preview',
      requestId,
      modelId: options.modelId,
      dtype: options.dtype,
      text: cleaned,
    };
    worker.postMessage(payload);
  });
}

/**
 * Chuyển toàn bộ danh sách câu phụ đề SRT thành 1 tệp WAV duy nhất + mốc thời gian căn chỉnh chính xác theo từng câu.
 */
export function generateSpeechFromCues(
  cues: SubtitleCue[],
  options: WasmTtsOptions,
  projectName: string,
  onProgress?: (event: WasmTtsProgressEvent) => void
): Promise<WasmTtsGenerationResult> {
  if (cues.length === 0) {
    return Promise.reject(new Error('Dự án chưa có câu phụ đề nào để chuyển thành giọng đọc.'));
  }

  return new Promise<WasmTtsGenerationResult>((resolve, reject) => {
    const worker = getWorker();
    const requestId = makeRequestId();
    activeRequestId = requestId;

    const segmentsById = new Map<string, RawSynthesizedSegment>();
    for (const c of cues) {
      segmentsById.set(c.id, {
        cueId: c.id,
        origStartSec: c.startSec,
        origEndSec: c.endSec,
        samples: new Float32Array(0),
        skipped: false,
      });
    }

    let synthesizedCount = 0;
    let skippedCount = 0;

    const cleanup = () => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      if (activeRequestId === requestId) activeRequestId = null;
    };

    const handleMessage = (event: MessageEvent<WasmTtsWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;

      if (msg.type === 'model-progress') {
        onProgress?.({
          phase: 'loading-model',
          message: `Đang tải mô hình giọng nói AI (${msg.percent}%)...`,
          percent: msg.percent,
        });
      } else if (msg.type === 'model-ready') {
        onProgress?.({
          phase: 'model-ready',
          message: 'Đã nạp mô hình AI. Bắt đầu đọc từng câu...',
          percent: 0,
          currentCueIndex: 0,
          totalCues: cues.length,
        });
      } else if (msg.type === 'cue-start') {
        onProgress?.({
          phase: 'synthesizing',
          message: `Đang tạo câu ${msg.cueIndex + 1}/${msg.totalCues}...`,
          percent: Math.round((msg.cueIndex / Math.max(1, msg.totalCues)) * 100),
          currentCueIndex: msg.cueIndex,
          totalCues: msg.totalCues,
          currentCueText: msg.text,
        });
      } else if (msg.type === 'cue-done') {
        const slot = segmentsById.get(msg.cueId);
        if (slot) {
          slot.samples = msg.samples;
          slot.skipped = msg.skipped;
        }
        if (msg.skipped) skippedCount++;
        else synthesizedCount++;

        onProgress?.({
          phase: 'synthesizing',
          message: `Đã xong ${msg.cueIndex + 1}/${msg.totalCues} câu...`,
          percent: Math.round(((msg.cueIndex + 1) / Math.max(1, msg.totalCues)) * 100),
          currentCueIndex: msg.cueIndex + 1,
          totalCues: msg.totalCues,
        });
      } else if (msg.type === 'batch-done') {
        cleanup();
        if (msg.cancelled) {
          reject(new Error('__CANCELLED__'));
          return;
        }

        onProgress?.({
          phase: 'assembling',
          message: 'Đang ghép câu, chuẩn hóa âm lượng và đồng bộ SRT...',
          percent: 98,
        });

        const orderedSegments: RawSynthesizedSegment[] = cues.map(
          (c) =>
            segmentsById.get(c.id) ?? {
              cueId: c.id,
              origStartSec: c.startSec,
              origEndSec: c.endSec,
              samples: new Float32Array(0),
            }
        );

        const assembled = assembleMasterAudioFromSegments(orderedSegments, msg.sampleRate, {
          alignmentMode: options.alignmentMode,
          gapSec: options.gapSec,
        });

        const wavBlob = encodeMonoWavBlob(assembled.samples, assembled.sampleRate);
        const slug = (projectName || 'hoattu_voice')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 36);
        const langTag = options.modelId.endsWith('-vie') ? 'vie' : 'eng';
        const fileName = `${slug || 'hoattu'}_ai_${langTag}.wav`;
        const wavFile = new File([wavBlob], fileName, { type: 'audio/wav' });

        onProgress?.({
          phase: 'done',
          message: 'Hoàn tất chuyển đổi phụ đề sang giọng đọc AI.',
          percent: 100,
          currentCueIndex: cues.length,
          totalCues: cues.length,
        });

        resolve({
          wavBlob,
          wavFile,
          fileName,
          durationSec: assembled.durationSec,
          sampleRate: assembled.sampleRate,
          cueCount: cues.length,
          synthesizedCount,
          skippedCount,
          alignedTimings: assembled.alignedTimings,
          modelId: options.modelId,
          dtype: options.dtype,
          voicePlaybackRate: options.voicePlaybackRate,
          alignmentMode: options.alignmentMode,
        });
      } else if (msg.type === 'error') {
        cleanup();
        reject(new Error(formatFriendlyError(msg.message)));
      }
    };

    const handleError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(formatFriendlyError(err.message || 'Lỗi tiến trình AI WebAssembly.')));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);

    const payload: WasmTtsWorkerRequest = {
      type: 'batch',
      requestId,
      modelId: options.modelId,
      dtype: options.dtype,
      cues: cues.map((c) => ({
        cueId: c.id,
        text: cleanCueTextForTts(c.text),
      })),
    };
    worker.postMessage(payload);
  });
}
