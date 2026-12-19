/// <reference lib="webworker" />

import { env, pipeline, type ProgressInfo, type TextToAudioPipeline } from '@huggingface/transformers';
import type { WasmTtsDtype, WasmTtsModelId } from '../types/wasmTts';

// Cấu hình chạy an toàn trong Web Worker mà không cần COOP/COEP (SharedArrayBuffer)
env.allowLocalModels = false;
env.useBrowserCache = true;
const onnxBackend = env.backends?.onnx as
  | { wasm?: { numThreads?: number; proxy?: boolean } }
  | undefined;
if (onnxBackend?.wasm) {
  onnxBackend.wasm.numThreads = 1;
  onnxBackend.wasm.proxy = false;
}

export type WorkerCueInput = {
  cueId: string;
  text: string;
};

export type WasmTtsWorkerRequest =
  | {
      type: 'preview';
      requestId: string;
      modelId: WasmTtsModelId;
      dtype: WasmTtsDtype;
      text: string;
    }
  | {
      type: 'batch';
      requestId: string;
      modelId: WasmTtsModelId;
      dtype: WasmTtsDtype;
      cues: WorkerCueInput[];
    }
  | {
      type: 'cancel';
      requestId: string;
    };

export type WasmTtsWorkerResponse =
  | {
      type: 'model-progress';
      requestId: string;
      percent: number;
      file?: string;
      status: string;
    }
  | {
      type: 'model-ready';
      requestId: string;
      modelId: WasmTtsModelId;
      dtype: WasmTtsDtype;
    }
  | {
      type: 'preview-done';
      requestId: string;
      samples: Float32Array;
      sampleRate: number;
    }
  | {
      type: 'cue-start';
      requestId: string;
      cueIndex: number;
      totalCues: number;
      cueId: string;
      text: string;
    }
  | {
      type: 'cue-done';
      requestId: string;
      cueIndex: number;
      totalCues: number;
      cueId: string;
      samples: Float32Array;
      sampleRate: number;
      skipped: boolean;
    }
  | {
      type: 'batch-done';
      requestId: string;
      sampleRate: number;
      cancelled: boolean;
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };

const ctx: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;

let cachedPipeline: TextToAudioPipeline | null = null;
let cachedKey = '';
let cancelledRequestIds = new Set<string>();

function extractMonoFloat32(audio: Float32Array | Float32Array[]): Float32Array {
  if (audio instanceof Float32Array) {
    // Tạo bản copy độc lập để transfer zero-copy an toàn
    return new Float32Array(audio);
  }
  if (Array.isArray(audio) && audio.length > 0 && audio[0] instanceof Float32Array) {
    return new Float32Array(audio[0]);
  }
  return new Float32Array(0);
}

async function getOrLoadSynthesizer(
  requestId: string,
  modelId: WasmTtsModelId,
  dtype: WasmTtsDtype
): Promise<TextToAudioPipeline> {
  const key = `${modelId}:${dtype}`;
  if (cachedPipeline && cachedKey === key) {
    ctx.postMessage({
      type: 'model-ready',
      requestId,
      modelId,
      dtype,
    } satisfies WasmTtsWorkerResponse);
    return cachedPipeline;
  }

  // Giải phóng mô hình cũ nếu người dùng đổi ngôn ngữ hoặc độ chính xác
  if (cachedPipeline && typeof cachedPipeline.dispose === 'function') {
    try {
      await cachedPipeline.dispose();
    } catch {
      // Bỏ qua lỗi dispose
    }
    cachedPipeline = null;
    cachedKey = '';
  }

  const fileProgress = new Map<string, number>();

  const onProgress = (info: ProgressInfo) => {
    if (info.status === 'progress' && 'file' in info) {
      const pct = typeof info.progress === 'number' ? info.progress : 0;
      fileProgress.set(info.file, pct);
      let sum = 0;
      fileProgress.forEach((v) => {
        sum += v;
      });
      const avg = fileProgress.size > 0 ? Math.round(sum / fileProgress.size) : Math.round(pct);
      ctx.postMessage({
        type: 'model-progress',
        requestId,
        percent: Math.max(0, Math.min(100, avg)),
        file: info.file,
        status: 'progress',
      } satisfies WasmTtsWorkerResponse);
    } else if (info.status === 'done' && 'file' in info) {
      fileProgress.set(info.file, 100);
      ctx.postMessage({
        type: 'model-progress',
        requestId,
        percent: 99,
        file: info.file,
        status: 'done',
      } satisfies WasmTtsWorkerResponse);
    } else if (info.status === 'initiate' && 'file' in info) {
      if (!fileProgress.has(info.file)) {
        fileProgress.set(info.file, 0);
      }
      ctx.postMessage({
        type: 'model-progress',
        requestId,
        percent: 0,
        file: info.file,
        status: 'initiate',
      } satisfies WasmTtsWorkerResponse);
    }
  };

  const pipe = await pipeline('text-to-speech', modelId, {
    dtype,
    device: 'wasm',
    progress_callback: onProgress,
  });

  cachedPipeline = pipe as unknown as TextToAudioPipeline;
  cachedKey = key;

  ctx.postMessage({
    type: 'model-ready',
    requestId,
    modelId,
    dtype,
  } satisfies WasmTtsWorkerResponse);

  return cachedPipeline;
}

function hasReadableChars(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

ctx.addEventListener('message', async (event: MessageEvent<WasmTtsWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'cancel') {
    cancelledRequestIds.add(msg.requestId);
    return;
  }

  const { requestId, modelId, dtype } = msg;

  try {
    const synthesizer = await getOrLoadSynthesizer(requestId, modelId, dtype);

    if (cancelledRequestIds.has(requestId)) {
      cancelledRequestIds.delete(requestId);
      if (msg.type === 'batch') {
        ctx.postMessage({
          type: 'batch-done',
          requestId,
          sampleRate: 16000,
          cancelled: true,
        } satisfies WasmTtsWorkerResponse);
      }
      return;
    }

    if (msg.type === 'preview') {
      const clean = msg.text.trim();
      if (!hasReadableChars(clean)) {
        ctx.postMessage({
          type: 'error',
          requestId,
          message: 'Câu này không có ký tự chữ hoặc số để đọc thử.',
        } satisfies WasmTtsWorkerResponse);
        return;
      }

      const raw = await synthesizer(clean);
      const samples = extractMonoFloat32(raw.audio);
      const sampleRate = raw.sampling_rate || 16000;
      const response: WasmTtsWorkerResponse = {
        type: 'preview-done',
        requestId,
        samples,
        sampleRate,
      };
      ctx.postMessage(response, [samples.buffer]);
      return;
    }

    if (msg.type === 'batch') {
      let lastSampleRate = 16000;
      const totalCues = msg.cues.length;

      for (let i = 0; i < totalCues; i++) {
        if (cancelledRequestIds.has(requestId)) {
          cancelledRequestIds.delete(requestId);
          ctx.postMessage({
            type: 'batch-done',
            requestId,
            sampleRate: lastSampleRate,
            cancelled: true,
          } satisfies WasmTtsWorkerResponse);
          return;
        }

        const cue = msg.cues[i];
        ctx.postMessage({
          type: 'cue-start',
          requestId,
          cueIndex: i,
          totalCues,
          cueId: cue.cueId,
          text: cue.text,
        } satisfies WasmTtsWorkerResponse);

        if (!hasReadableChars(cue.text)) {
          const empty = new Float32Array(0);
          ctx.postMessage(
            {
              type: 'cue-done',
              requestId,
              cueIndex: i,
              totalCues,
              cueId: cue.cueId,
              samples: empty,
              sampleRate: lastSampleRate,
              skipped: true,
            } satisfies WasmTtsWorkerResponse,
            [empty.buffer]
          );
          continue;
        }

        const raw = await synthesizer(cue.text);
        const samples = extractMonoFloat32(raw.audio);
        lastSampleRate = raw.sampling_rate || lastSampleRate;

        ctx.postMessage(
          {
            type: 'cue-done',
            requestId,
            cueIndex: i,
            totalCues,
            cueId: cue.cueId,
            samples,
            sampleRate: lastSampleRate,
            skipped: false,
          } satisfies WasmTtsWorkerResponse,
          [samples.buffer]
        );
      }

      ctx.postMessage({
        type: 'batch-done',
        requestId,
        sampleRate: lastSampleRate,
        cancelled: false,
      } satisfies WasmTtsWorkerResponse);
    }
  } catch (err) {
    cancelledRequestIds.delete(requestId);
    const message =
      err instanceof Error ? err.message : 'Không thể khởi tạo hoặc chạy mô hình AI TTS trên trình duyệt.';
    ctx.postMessage({
      type: 'error',
      requestId,
      message,
    } satisfies WasmTtsWorkerResponse);
  }
});
