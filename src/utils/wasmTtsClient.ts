import { SubtitleCue } from '../types/studio';
import {
  getTtsModelById,
  TTS_MODELS,
  TtsModelId,
  TtsVoiceOption,
  WasmTtsGenerationResult,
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
  decodeWavToFloat32,
  encodeMonoWavBlob,
  hasSpeakableText,
  peakNormalizeSamples,
  RawSynthesizedSegment,
  trimSilence,
} from './wavEncoder';

const PIPER_CACHE_NAME = 'hoattu-piper-cache-v1';

let sharedWorker: Worker | null = null;
let activeRequestId: string | null = null;
let activeCloudAbort: AbortController | null = null;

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
 * Kiểm tra xem mô hình Piper/VITS đã được lưu sẵn trong bộ nhớ đệm trình duyệt (dùng ngoại tuyến) hay chưa.
 */
export async function isWasmTtsModelCached(modelId: TtsModelId): Promise<boolean> {
  const model = getTtsModelById(modelId);
  if (!model.offlineCapable || !model.onnxUrl) return false;
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(PIPER_CACHE_NAME);
    const hit = await cache.match(model.onnxUrl);
    return Boolean(hit);
  } catch {
    return false;
  }
}

/**
 * Tải danh sách giọng nói động từ file .onnx.json đối với các mô hình đa giọng (như VIVOS 65 giọng).
 */
export async function loadDynamicModelVoices(modelId: TtsModelId): Promise<TtsVoiceOption[]> {
  const model = getTtsModelById(modelId);
  if (!model.dynamicSpeakersFromConfig || !model.configUrl) {
    return model.presetVoices;
  }

  const readJson = async (): Promise<{ speaker_id_map?: Record<string, number> } | null> => {
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(PIPER_CACHE_NAME);
        const cached = await cache.match(model.configUrl!);
        if (cached) return (await cached.json()) as { speaker_id_map?: Record<string, number> };
      }
      const res = await fetch(model.configUrl!);
      if (!res.ok) return null;
      const cloned = res.clone();
      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(PIPER_CACHE_NAME);
          await cache.put(model.configUrl!, cloned);
        } catch {
          // Bỏ qua lỗi cache
        }
      }
      return (await res.json()) as { speaker_id_map?: Record<string, number> };
    } catch {
      return null;
    }
  };

  const cfg = await readJson();
  const map = cfg?.speaker_id_map;
  if (!map || Object.keys(map).length === 0) {
    return model.presetVoices;
  }

  return Object.entries(map)
    .sort((a, b) => a[1] - b[1])
    .map(([name, sid]) => ({
      id: String(sid),
      label: `${name.replace(/^VIVOSSPK/i, 'Giọng #')}`,
      gender: 'unknown',
    }));
}

export function cancelWasmTts(): void {
  if (activeCloudAbort) {
    activeCloudAbort.abort();
    activeCloudAbort = null;
  }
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
    return 'Không tải được dữ liệu từ mạng. Vui lòng kiểm tra kết nối Internet.';
  }
  if (lower.includes('memory') || lower.includes('oom') || lower.includes('allocation')) {
    return 'Thiết bị không đủ bộ nhớ để chạy mô hình này. Hãy thử chuyển sang bản Piper VIVOS siêu nhẹ (~27 MB).';
  }
  return raw;
}

function buildOutputFileName(projectName: string, modelId: TtsModelId, voiceId: string): string {
  const slug = (projectName || 'hoattu_voice')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const voiceSlug = voiceId
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 14);
  const tag = modelId === 'vieneu-v3-turbo' ? 'vieneu' : 'piper';
  return `${slug || 'hoattu'}_${tag}_${voiceSlug || 'v0'}.wav`;
}

async function fetchVieNeuAudio(
  text: string,
  voiceName: string,
  signal: AbortSignal
): Promise<{ samples: Float32Array; sampleRate: number }> {
  const res = await fetch('/api/tts/vieneu', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice: voiceName }),
    signal,
  });

  if (!res.ok) {
    let errText = `Không tạo được giọng đọc VieNeu-TTS (HTTP ${res.status}).`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json?.error) errText = json.error;
    } catch {
      // Giữ thông báo mặc định
    }
    throw new Error(errText);
  }

  const arrBuf = await res.arrayBuffer();
  return decodeWavToFloat32(arrBuf);
}

/**
 * Tổng hợp giọng đọc thử cho 1 câu đơn lẻ mà không ghi đè audio dự án.
 */
export async function previewSingleCue(
  text: string,
  options: { modelId: TtsModelId; voiceId: string; speed: number },
  onProgress?: (event: WasmTtsProgressEvent) => void
): Promise<WasmTtsPreviewResult> {
  const cleaned = cleanCueTextForTts(text);
  if (!cleaned || !hasSpeakableText(cleaned)) {
    throw new Error('Không có nội dung chữ hợp lệ để đọc thử.');
  }

  const model = getTtsModelById(options.modelId);

  if (model.engine === 'vieneu_cloud') {
    const controller = new AbortController();
    activeCloudAbort = controller;
    onProgress?.({
      phase: 'synthesizing',
      message: `Đang gọi VieNeu-TTS v3 Turbo (giọng ${options.voiceId})...`,
      percent: 40,
    });
    try {
      const decoded = await fetchVieNeuAudio(cleaned, options.voiceId, controller.signal);
      const trimmed = trimSilence(decoded.samples, 0.008, Math.round(decoded.sampleRate * 0.04));
      const finalSamples = trimmed.length > 0 ? peakNormalizeSamples(trimmed, 0.89) : decoded.samples;
      const wavBlob = encodeMonoWavBlob(finalSamples, decoded.sampleRate);
      onProgress?.({
        phase: 'done',
        message: 'Sẵn sàng phát thử.',
        percent: 100,
      });
      return {
        wavBlob,
        durationSec: Math.round((finalSamples.length / decoded.sampleRate) * 1000) / 1000,
        sampleRate: decoded.sampleRate,
        text: cleaned,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('__CANCELLED__');
      }
      throw new Error(formatFriendlyError(err instanceof Error ? err.message : 'Lỗi VieNeu-TTS.'));
    } finally {
      if (activeCloudAbort === controller) activeCloudAbort = null;
    }
  }

  if (!model.onnxUrl || !model.configUrl) {
    throw new Error('Thiếu cấu hình tệp mô hình Piper/VITS.');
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
          message: msg.label,
          percent: msg.percent,
        });
      } else if (msg.type === 'model-ready') {
        onProgress?.({
          phase: 'synthesizing',
          message: 'Đang tổng hợp giọng đọc thử...',
          percent: 65,
        });
      } else if (msg.type === 'preview-done') {
        cleanup();
        const trimmed = trimSilence(msg.samples, 0.008, Math.round(msg.sampleRate * 0.04));
        const finalSamples = trimmed.length > 0 ? peakNormalizeSamples(trimmed, 0.89) : msg.samples;
        const wavBlob = encodeMonoWavBlob(finalSamples, msg.sampleRate);
        onProgress?.({
          phase: 'done',
          message: 'Sẵn sàng phát thử.',
          percent: 100,
        });
        resolve({
          wavBlob,
          durationSec: Math.round((finalSamples.length / msg.sampleRate) * 1000) / 1000,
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
      reject(new Error(formatFriendlyError(err.message || 'Lỗi tiến trình Piper/VITS WASM.')));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);

    const payload: WasmTtsWorkerRequest = {
      type: 'preview',
      requestId,
      modelId: model.id,
      onnxUrl: model.onnxUrl!,
      configUrl: model.configUrl!,
      espeakVoice: model.espeakVoice || 'vi',
      speakerId: Number.isFinite(Number(options.voiceId)) ? Number(options.voiceId) : 0,
      speed: options.speed,
      text: cleaned,
    };
    worker.postMessage(payload);
  });
}

/**
 * Chuyển toàn bộ danh sách câu phụ đề SRT thành 1 tệp WAV duy nhất + mốc thời gian căn chỉnh chính xác theo từng câu.
 */
export async function generateSpeechFromCues(
  cues: SubtitleCue[],
  options: WasmTtsOptions,
  projectName: string,
  voiceLabel: string,
  onProgress?: (event: WasmTtsProgressEvent) => void
): Promise<WasmTtsGenerationResult> {
  if (cues.length === 0) {
    throw new Error('Dự án chưa có câu phụ đề nào để chuyển thành giọng đọc.');
  }

  const model = getTtsModelById(options.modelId);
  const projectPlaybackRate = model.supportsNativeSpeed ? 1 : options.speed;

  // Nhánh VieNeu-TTS v3 Turbo (48 kHz qua server proxy)
  if (model.engine === 'vieneu_cloud') {
    const controller = new AbortController();
    activeCloudAbort = controller;

    const segments: RawSynthesizedSegment[] = [];
    let synthesizedCount = 0;
    let skippedCount = 0;
    let sampleRate = model.sampleRate;

    try {
      for (let i = 0; i < cues.length; i++) {
        if (controller.signal.aborted) {
          throw new Error('__CANCELLED__');
        }
        const cue = cues[i];
        const clean = cleanCueTextForTts(cue.text);

        onProgress?.({
          phase: 'synthesizing',
          message: `VieNeu đang đọc câu ${i + 1}/${cues.length}...`,
          percent: Math.round((i / Math.max(1, cues.length)) * 100),
          currentCueIndex: i,
          totalCues: cues.length,
          currentCueText: clean,
        });

        if (!clean || !hasSpeakableText(clean)) {
          segments.push({
            cueId: cue.id,
            origStartSec: cue.startSec,
            origEndSec: cue.endSec,
            samples: new Float32Array(0),
            skipped: true,
          });
          skippedCount++;
          continue;
        }

        const decoded = await fetchVieNeuAudio(clean, options.voiceId, controller.signal);
        sampleRate = decoded.sampleRate || sampleRate;
        segments.push({
          cueId: cue.id,
          origStartSec: cue.startSec,
          origEndSec: cue.endSec,
          samples: decoded.samples,
          skipped: false,
        });
        synthesizedCount++;
      }

      onProgress?.({
        phase: 'assembling',
        message: 'Đang ghép câu, chuẩn hóa âm lượng và đồng bộ SRT...',
        percent: 98,
      });

      const assembled = assembleMasterAudioFromSegments(segments, sampleRate, {
        alignmentMode: options.alignmentMode,
        gapSec: options.gapSec,
      });
      const wavBlob = encodeMonoWavBlob(assembled.samples, assembled.sampleRate);
      const fileName = buildOutputFileName(projectName, model.id, options.voiceId);
      const wavFile = new File([wavBlob], fileName, { type: 'audio/wav' });

      onProgress?.({
        phase: 'done',
        message: 'Hoàn tất chuyển đổi phụ đề sang giọng đọc VieNeu-TTS.',
        percent: 100,
        currentCueIndex: cues.length,
        totalCues: cues.length,
      });

      return {
        wavBlob,
        wavFile,
        fileName,
        durationSec: assembled.durationSec,
        sampleRate: assembled.sampleRate,
        cueCount: cues.length,
        synthesizedCount,
        skippedCount,
        alignedTimings: assembled.alignedTimings,
        modelId: model.id,
        voiceId: options.voiceId,
        voiceLabel,
        projectPlaybackRate,
        alignmentMode: options.alignmentMode,
      };
    } catch (err) {
      if (err instanceof Error && (err.name === 'AbortError' || err.message === '__CANCELLED__')) {
        throw new Error('__CANCELLED__');
      }
      throw new Error(formatFriendlyError(err instanceof Error ? err.message : 'Lỗi VieNeu-TTS.'));
    } finally {
      if (activeCloudAbort === controller) activeCloudAbort = null;
    }
  }

  // Nhánh Piper/VITS WASM chạy hoàn toàn trên trình duyệt
  if (!model.onnxUrl || !model.configUrl) {
    throw new Error('Thiếu cấu hình tệp mô hình Piper/VITS.');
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
          message: msg.label,
          percent: msg.percent,
        });
      } else if (msg.type === 'model-ready') {
        onProgress?.({
          phase: 'model-ready',
          message: 'Đã nạp mô hình Piper/VITS. Bắt đầu đọc từng câu...',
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
        const fileName = buildOutputFileName(projectName, model.id, options.voiceId);
        const wavFile = new File([wavBlob], fileName, { type: 'audio/wav' });

        onProgress?.({
          phase: 'done',
          message: 'Hoàn tất chuyển đổi phụ đề sang giọng đọc Piper/VITS.',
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
          modelId: model.id,
          voiceId: options.voiceId,
          voiceLabel,
          projectPlaybackRate,
          alignmentMode: options.alignmentMode,
        });
      } else if (msg.type === 'error') {
        cleanup();
        reject(new Error(formatFriendlyError(msg.message)));
      }
    };

    const handleError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(formatFriendlyError(err.message || 'Lỗi tiến trình Piper/VITS WASM.')));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);

    const payload: WasmTtsWorkerRequest = {
      type: 'batch',
      requestId,
      modelId: model.id,
      onnxUrl: model.onnxUrl!,
      configUrl: model.configUrl!,
      espeakVoice: model.espeakVoice || 'vi',
      speakerId: Number.isFinite(Number(options.voiceId)) ? Number(options.voiceId) : 0,
      speed: options.speed,
      cues: cues.map((c) => ({
        cueId: c.id,
        text: cleanCueTextForTts(c.text),
      })),
    };
    worker.postMessage(payload);
  });
}

export async function refreshAllCachedModels(): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  for (const m of TTS_MODELS) {
    out[m.id] = await isWasmTtsModelCached(m.id);
  }
  return out;
}
