/// <reference lib="webworker" />

import * as ort from 'onnxruntime-web';
import { PIPER_PHONEMIZE_BASE_URL, type TtsModelId } from '../types/wasmTts';

// Chạy an toàn trong Web Worker mà không cần header COOP/COEP (SharedArrayBuffer)
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

const PIPER_CACHE_NAME = 'hoattu-piper-cache-v1';

interface PiperModelConfig {
  audio?: { sample_rate?: number };
  espeak?: { voice?: string };
  num_symbols?: number;
  num_speakers?: number;
  inference?: {
    noise_scale?: number;
    length_scale?: number;
    noise_w?: number;
  };
  phoneme_id_map?: Record<string, number[]>;
  speaker_id_map?: Record<string, number>;
}

type PiperPhonemizeFactory = (moduleArg: {
  print?: (text: string) => void;
  printErr?: (text: string) => void;
  locateFile?: (url: string) => string;
  wasmBinary?: ArrayBuffer;
  noInitialRun?: boolean;
}) => Promise<{
  callMain: (args: string[]) => void;
}>;

export type WorkerCueInput = {
  cueId: string;
  text: string;
};

export type WasmTtsWorkerRequest =
  | {
      type: 'preview';
      requestId: string;
      modelId: TtsModelId;
      onnxUrl: string;
      configUrl: string;
      espeakVoice: string;
      speakerId: number;
      speed: number;
      text: string;
    }
  | {
      type: 'batch';
      requestId: string;
      modelId: TtsModelId;
      onnxUrl: string;
      configUrl: string;
      espeakVoice: string;
      speakerId: number;
      speed: number;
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
      label: string;
    }
  | {
      type: 'model-ready';
      requestId: string;
      modelId: TtsModelId;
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

let cachedPhonemizeFactory: PiperPhonemizeFactory | null = null;
let cachedPhonemizeWasm: ArrayBuffer | null = null;
let cachedPhonemizeDataUrl: string | null = null;

let cachedSession: ort.InferenceSession | null = null;
let cachedConfig: PiperModelConfig | null = null;
let cachedModelKey = '';

const cancelledRequestIds = new Set<string>();

function hasReadableChars(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

async function openPiperCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    return await caches.open(PIPER_CACHE_NAME);
  } catch {
    return null;
  }
}

async function fetchWithCacheAndProgress(
  url: string,
  onProgress?: (loaded: number, total: number) => void
): Promise<ArrayBuffer> {
  const cache = await openPiperCache();
  if (cache) {
    const hit = await cache.match(url);
    if (hit) {
      const buf = await hit.arrayBuffer();
      onProgress?.(buf.byteLength, buf.byteLength);
      return buf;
    }
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Không tải được tệp mô hình (HTTP ${res.status}): ${url}`);
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  if (!res.body || typeof res.body.getReader !== 'function') {
    const buf = await res.arrayBuffer();
    if (cache) {
      try {
        await cache.put(url, new Response(buf.slice(0), { headers: { 'Content-Type': res.headers.get('content-type') || 'application/octet-stream' } }));
      } catch {
        // Bỏ qua nếu bộ nhớ cache đầy
      }
    }
    onProgress?.(buf.byteLength, contentLength || buf.byteLength);
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onProgress?.(loaded, contentLength);
    }
  }

  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const finalBuf = merged.buffer;
  if (cache && finalBuf.byteLength > 0) {
    try {
      await cache.put(
        url,
        new Response(finalBuf.slice(0), {
          headers: {
            'Content-Type': res.headers.get('content-type') || 'application/octet-stream',
          },
        })
      );
    } catch {
      // Bỏ qua nếu trình duyệt từ chối lưu cache dung lượng lớn
    }
  }

  return finalBuf;
}

async function ensurePhonemizerAssets(
  requestId: string
): Promise<{
  factory: PiperPhonemizeFactory;
  wasmBinary: ArrayBuffer;
  dataUrl: string;
}> {
  if (cachedPhonemizeFactory && cachedPhonemizeWasm && cachedPhonemizeDataUrl) {
    return {
      factory: cachedPhonemizeFactory,
      wasmBinary: cachedPhonemizeWasm,
      dataUrl: cachedPhonemizeDataUrl,
    };
  }

  ctx.postMessage({
    type: 'model-progress',
    requestId,
    percent: 4,
    label: 'Đang nạp bộ phân tích phát âm tiếng Việt (eSpeak WASM ~7 MB)...',
  } satisfies WasmTtsWorkerResponse);

  const [jsBuf, wasmBuf, dataBuf] = await Promise.all([
    fetchWithCacheAndProgress(`${PIPER_PHONEMIZE_BASE_URL}.js`),
    fetchWithCacheAndProgress(`${PIPER_PHONEMIZE_BASE_URL}.wasm`),
    fetchWithCacheAndProgress(`${PIPER_PHONEMIZE_BASE_URL}.data`, (loaded, total) => {
      if (total > 0) {
        const pct = Math.min(20, Math.max(4, Math.round(4 + (loaded / total) * 16)));
        ctx.postMessage({
          type: 'model-progress',
          requestId,
          percent: pct,
          label: `Đang tải bộ từ điển phát âm (${(loaded / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)...`,
        } satisfies WasmTtsWorkerResponse);
      }
    }),
  ]);

  const jsCode = new TextDecoder('utf-8').decode(jsBuf);
  const factoryLoader = new Function(`${jsCode}\nreturn createPiperPhonemize;`) as () => PiperPhonemizeFactory;
  const factory = factoryLoader();

  const dataBlob = new Blob([dataBuf], { type: 'application/octet-stream' });
  const dataUrl = URL.createObjectURL(dataBlob);

  cachedPhonemizeFactory = factory;
  cachedPhonemizeWasm = wasmBuf;
  cachedPhonemizeDataUrl = dataUrl;

  return { factory, wasmBinary: wasmBuf, dataUrl };
}

async function ensureModelLoaded(
  requestId: string,
  modelId: TtsModelId,
  onnxUrl: string,
  configUrl: string
): Promise<{ session: ort.InferenceSession; config: PiperModelConfig }> {
  if (cachedSession && cachedConfig && cachedModelKey === modelId) {
    ctx.postMessage({
      type: 'model-ready',
      requestId,
      modelId,
    } satisfies WasmTtsWorkerResponse);
    return { session: cachedSession, config: cachedConfig };
  }

  // Đảm bảo bộ phonemizer đã sẵn sàng
  await ensurePhonemizerAssets(requestId);

  if (cachedSession) {
    try {
      await cachedSession.release();
    } catch {
      // Bỏ qua lỗi giải phóng session cũ
    }
    cachedSession = null;
    cachedConfig = null;
    cachedModelKey = '';
  }

  ctx.postMessage({
    type: 'model-progress',
    requestId,
    percent: 22,
    label: 'Đang tải cấu hình giọng đọc...',
  } satisfies WasmTtsWorkerResponse);

  const configBuf = await fetchWithCacheAndProgress(configUrl);
  const config = JSON.parse(new TextDecoder('utf-8').decode(configBuf)) as PiperModelConfig;

  const modelBuf = await fetchWithCacheAndProgress(onnxUrl, (loaded, total) => {
    const mbLoaded = (loaded / 1048576).toFixed(1);
    const mbTotal = total > 0 ? (total / 1048576).toFixed(1) : '?';
    const pct = total > 0 ? Math.min(92, Math.round(24 + (loaded / total) * 68)) : 55;
    ctx.postMessage({
      type: 'model-progress',
      requestId,
      percent: pct,
      label: `Đang tải mô hình Piper/VITS (${mbLoaded} / ${mbTotal} MB)...`,
    } satisfies WasmTtsWorkerResponse);
  });

  ctx.postMessage({
    type: 'model-progress',
    requestId,
    percent: 95,
    label: 'Đang khởi tạo ONNX Runtime WebAssembly...',
  } satisfies WasmTtsWorkerResponse);

  const session = await ort.InferenceSession.create(new Uint8Array(modelBuf), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });

  cachedSession = session;
  cachedConfig = config;
  cachedModelKey = modelId;

  ctx.postMessage({
    type: 'model-ready',
    requestId,
    modelId,
  } satisfies WasmTtsWorkerResponse);

  return { session, config };
}

function mapPhonemesWithModelConfig(
  phonemes: string[] | undefined,
  fallbackIds: number[] | undefined,
  config: PiperModelConfig
): number[] {
  const idMap = config.phoneme_id_map;
  if (phonemes && phonemes.length > 0 && idMap) {
    const pad = idMap['_'] ?? [0];
    const bos = idMap['^'] ?? [1];
    const eos = idMap['$'] ?? [2];
    const ids: number[] = [...bos, ...pad];
    for (const rawPh of phonemes) {
      const normalized = rawPh.normalize('NFD');
      for (const ch of Array.from(normalized)) {
        const mapped = idMap[ch];
        if (mapped && mapped.length > 0) {
          for (const id of mapped) ids.push(id);
          for (const p of pad) ids.push(p);
        }
      }
    }
    for (const id of eos) ids.push(id);
    if (ids.length > bos.length + pad.length + eos.length) {
      return ids;
    }
  }

  const maxSym = Math.max(1, (config.num_symbols ?? 256) - 1);
  return (fallbackIds ?? []).filter((id) => Number.isInteger(id) && id >= 0 && id <= maxSym);
}

async function textToPhonemeIds(
  text: string,
  espeakVoice: string,
  config: PiperModelConfig
): Promise<number[]> {
  if (!cachedPhonemizeFactory || !cachedPhonemizeWasm || !cachedPhonemizeDataUrl) {
    throw new Error('Bộ phân tích phát âm eSpeak WASM chưa được khởi tạo.');
  }

  const voiceLang = config.espeak?.voice || espeakVoice || 'vi';
  const payload = JSON.stringify([{ text: text.trim() }]);

  const parsed = await new Promise<{ phonemes?: string[]; phoneme_ids?: number[] }>(
    async (resolve, reject) => {
      let capturedJson = '';
      let settled = false;
      try {
        const mod = await cachedPhonemizeFactory!({
          noInitialRun: true,
          wasmBinary: cachedPhonemizeWasm!.slice(0),
          locateFile: (url: string) => {
            if (url.endsWith('.data')) return cachedPhonemizeDataUrl!;
            return url;
          },
          print: (line: string) => {
            const t = line.trim();
            if (t.startsWith('{')) {
              capturedJson = t;
            }
          },
          printErr: (errLine: string) => {
            if (errLine && /error|failed|invalid/i.test(errLine) && !settled) {
              settled = true;
              reject(new Error(`Lỗi phân tích phát âm: ${errLine}`));
            }
          },
        });

        mod.callMain([
          '-l',
          voiceLang,
          '--input',
          payload,
          '--espeak_data',
          '/espeak-ng-data',
        ]);

        if (!settled) {
          settled = true;
          if (!capturedJson) {
            resolve({ phonemes: [], phoneme_ids: [] });
          } else {
            resolve(JSON.parse(capturedJson) as { phonemes?: string[]; phoneme_ids?: number[] });
          }
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
      }
    }
  );

  return mapPhonemesWithModelConfig(parsed.phonemes, parsed.phoneme_ids, config);
}

async function synthesizePiperChunk(
  session: ort.InferenceSession,
  config: PiperModelConfig,
  text: string,
  espeakVoice: string,
  speakerId: number,
  speed: number
): Promise<Float32Array> {
  const ids = await textToPhonemeIds(text, espeakVoice, config);
  if (ids.length === 0) return new Float32Array(0);

  const safeSpeed = Math.max(0.5, Math.min(2.0, speed || 1));
  const noiseScale = config.inference?.noise_scale ?? 0.667;
  const baseLengthScale = config.inference?.length_scale ?? 1.0;
  const lengthScale = baseLengthScale / safeSpeed;
  const noiseW = config.inference?.noise_w ?? 0.8;

  const feeds: Record<string, ort.Tensor> = {
    input: new ort.Tensor(
      'int64',
      BigInt64Array.from(ids, (v) => BigInt(v)),
      [1, ids.length]
    ),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', new Float32Array([noiseScale, lengthScale, noiseW]), [3]),
  };

  const numSpeakers = config.num_speakers ?? 1;
  const hasSpeakerMap = Boolean(config.speaker_id_map && Object.keys(config.speaker_id_map).length > 0);
  if (numSpeakers > 1 || hasSpeakerMap || session.inputNames.includes('sid')) {
    const safeSid = Math.max(0, Math.min(Math.max(0, numSpeakers - 1), Math.floor(speakerId || 0)));
    feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(safeSid)]), [1]);
  }

  const results = await session.run(feeds);
  const outTensor = results.output ?? results[session.outputNames[0]];
  const rawData = outTensor?.data;
  if (!(rawData instanceof Float32Array)) {
    return new Float32Array(0);
  }
  return new Float32Array(rawData);
}

function splitLongText(text: string, maxLen = 320): string[] {
  const clean = text.trim();
  if (clean.length <= maxLen) return [clean];
  const parts = clean.match(/[^.!?;,…]+[.!?;,…]*\s*/g) ?? [clean];
  const chunks: string[] = [];
  let current = '';
  for (const part of parts) {
    if ((current + part).length > maxLen && current.trim()) {
      chunks.push(current.trim());
      current = part;
    } else {
      current += part;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.length > 0 ? chunks : [clean];
}

async function synthesizePiperSentence(
  session: ort.InferenceSession,
  config: PiperModelConfig,
  text: string,
  espeakVoice: string,
  speakerId: number,
  speed: number
): Promise<Float32Array> {
  const chunks = splitLongText(text, 320);
  if (chunks.length === 1) {
    return synthesizePiperChunk(session, config, chunks[0], espeakVoice, speakerId, speed);
  }

  const sampleRate = config.audio?.sample_rate ?? 22050;
  const pauseLen = Math.round(sampleRate * 0.12);
  const pieces: Float32Array[] = [];
  let totalLen = 0;

  for (let i = 0; i < chunks.length; i++) {
    const piece = await synthesizePiperChunk(session, config, chunks[i], espeakVoice, speakerId, speed);
    if (piece.length > 0) {
      pieces.push(piece);
      totalLen += piece.length + (i < chunks.length - 1 ? pauseLen : 0);
    }
  }

  const merged = new Float32Array(totalLen);
  let pos = 0;
  for (let i = 0; i < pieces.length; i++) {
    merged.set(pieces[i], pos);
    pos += pieces[i].length + (i < pieces.length - 1 ? pauseLen : 0);
  }
  return merged;
}

ctx.addEventListener('message', async (event: MessageEvent<WasmTtsWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'cancel') {
    cancelledRequestIds.add(msg.requestId);
    return;
  }

  const { requestId, modelId, onnxUrl, configUrl, espeakVoice, speakerId, speed } = msg;

  try {
    const { session, config } = await ensureModelLoaded(requestId, modelId, onnxUrl, configUrl);
    const sampleRate = config.audio?.sample_rate ?? 22050;

    if (cancelledRequestIds.has(requestId)) {
      cancelledRequestIds.delete(requestId);
      if (msg.type === 'batch') {
        ctx.postMessage({
          type: 'batch-done',
          requestId,
          sampleRate,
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

      const samples = await synthesizePiperSentence(
        session,
        config,
        clean,
        espeakVoice,
        speakerId,
        speed
      );
      ctx.postMessage(
        {
          type: 'preview-done',
          requestId,
          samples,
          sampleRate,
        } satisfies WasmTtsWorkerResponse,
        [samples.buffer]
      );
      return;
    }

    if (msg.type === 'batch') {
      const totalCues = msg.cues.length;
      for (let i = 0; i < totalCues; i++) {
        if (cancelledRequestIds.has(requestId)) {
          cancelledRequestIds.delete(requestId);
          ctx.postMessage({
            type: 'batch-done',
            requestId,
            sampleRate,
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
              sampleRate,
              skipped: true,
            } satisfies WasmTtsWorkerResponse,
            [empty.buffer]
          );
          continue;
        }

        const samples = await synthesizePiperSentence(
          session,
          config,
          cue.text,
          espeakVoice,
          speakerId,
          speed
        );

        ctx.postMessage(
          {
            type: 'cue-done',
            requestId,
            cueIndex: i,
            totalCues,
            cueId: cue.cueId,
            samples,
            sampleRate,
            skipped: false,
          } satisfies WasmTtsWorkerResponse,
          [samples.buffer]
        );
      }

      ctx.postMessage({
        type: 'batch-done',
        requestId,
        sampleRate,
        cancelled: false,
      } satisfies WasmTtsWorkerResponse);
    }
  } catch (err) {
    cancelledRequestIds.delete(requestId);
    const message =
      err instanceof Error ? err.message : 'Không thể chạy mô hình Piper/VITS trên trình duyệt.';
    ctx.postMessage({
      type: 'error',
      requestId,
      message,
    } satisfies WasmTtsWorkerResponse);
  }
});
