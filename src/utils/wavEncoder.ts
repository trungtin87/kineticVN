import { SubtitleCue, WordTiming } from '../types/studio';
import { AlignedCueTiming, WasmTtsAlignmentMode } from '../types/wasmTts';
import { tokenizeCueText } from './srtParser';

/**
 * Làm sạch văn bản phụ đề trước khi đưa vào mô hình TTS (bỏ thẻ nhấn mạnh [], *, xuống dòng).
 */
export function cleanCueTextForTts(rawText: string): string {
  return rawText
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Kiểm tra xem văn bản sau khi làm sạch có chứa ký tự chữ/số đọc được hay không.
 */
export function hasSpeakableText(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/**
 * Cắt bỏ khoảng lặng thừa ở đầu/cuối mỗi đoạn giọng nói để khoảng nghỉ giữa các câu đều và tự nhiên.
 */
export function trimSilence(
  samples: Float32Array,
  threshold = 0.008,
  padSamples = 640
): Float32Array {
  const len = samples.length;
  if (len === 0) return samples;

  let start = 0;
  while (start < len && Math.abs(samples[start]) < threshold) {
    start++;
  }
  if (start >= len) {
    return new Float32Array(0);
  }

  let end = len - 1;
  while (end > start && Math.abs(samples[end]) < threshold) {
    end--;
  }

  const paddedStart = Math.max(0, start - padSamples);
  const paddedEnd = Math.min(len, end + 1 + padSamples);
  return samples.subarray(paddedStart, paddedEnd).slice();
}

/**
 * Làm mượt đầu/cuối đoạn âm thanh ngắn (~8ms) để tránh tiếng "tách/bụp" khi ghép câu.
 */
function applyMicroFade(samples: Float32Array, sampleRate: number, fadeMs = 8): void {
  const len = samples.length;
  if (len < 4) return;
  const fadeSamples = Math.min(Math.floor(len / 2), Math.max(1, Math.round((sampleRate * fadeMs) / 1000)));
  for (let i = 0; i < fadeSamples; i++) {
    const gain = i / fadeSamples;
    samples[i] *= gain;
    samples[len - 1 - i] *= gain;
  }
}

/**
 * Chuẩn hóa biên độ đỉnh (peak normalize) về khoảng -1 dB (0.89) để âm lượng đều, không vỡ tiếng.
 */
export function peakNormalizeSamples(samples: Float32Array, targetPeak = 0.89): Float32Array {
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs < 1e-4) return samples;
  const gain = Math.min(4.0, targetPeak / maxAbs);
  if (Math.abs(gain - 1) < 0.01) return samples;
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.max(-1, Math.min(1, samples[i] * gain));
  }
  return samples;
}

/**
 * Mã hóa mảng mẫu mono Float32Array thành tệp WAV PCM 16-bit chuẩn RIFF.
 */
export function encodeMonoWavBlob(samples: Float32Array, sampleRate: number): Blob {
  const safeSampleRate = Math.max(8000, Math.round(sampleRate || 16000));
  const numSamples = samples.length;
  const dataByteLength = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, safeSampleRate, true);
  view.setUint32(28, safeSampleRate * 2, true); // byteRate = sampleRate * channels * bytesPerSample
  view.setUint16(32, 2, true); // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    const pcm = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    view.setInt16(offset, pcm, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Giải mã tệp WAV chuẩn RIFF (PCM 16-bit, 24-bit hoặc IEEE float 32-bit) về mảng mono Float32Array.
 */
export function decodeWavToFloat32(arrayBuffer: ArrayBuffer): {
  samples: Float32Array;
  sampleRate: number;
} {
  const view = new DataView(arrayBuffer);
  if (arrayBuffer.byteLength < 44) {
    throw new Error('Dữ liệu WAV không hợp lệ (quá ngắn).');
  }
  const readAscii = (offset: number, len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) out += String.fromCharCode(view.getUint8(offset + i));
    return out;
  };
  if (readAscii(0, 4) !== 'RIFF' || readAscii(8, 4) !== 'WAVE') {
    throw new Error('Định dạng âm thanh không phải chuẩn WAV RIFF.');
  }

  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let pos = 12;
  while (pos + 8 <= arrayBuffer.byteLength) {
    const chunkId = readAscii(pos, 4);
    const chunkSize = view.getUint32(pos + 4, true);
    const bodyStart = pos + 8;
    if (chunkId === 'fmt ' && chunkSize >= 16) {
      audioFormat = view.getUint16(bodyStart, true);
      numChannels = Math.max(1, view.getUint16(bodyStart + 2, true));
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, arrayBuffer.byteLength - bodyStart);
      break;
    }
    pos = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error('Không tìm thấy dữ liệu mẫu trong tệp WAV.');
  }

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const frameSize = bytesPerSample * numChannels;
  const numFrames = Math.floor(dataSize / frameSize);
  const out = new Float32Array(numFrames);

  for (let i = 0; i < numFrames; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const samplePos = dataOffset + i * frameSize + ch * bytesPerSample;
      let val = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        val = view.getFloat32(samplePos, true);
      } else if (bitsPerSample === 16) {
        val = view.getInt16(samplePos, true) / 32768;
      } else if (bitsPerSample === 24) {
        const b0 = view.getUint8(samplePos);
        const b1 = view.getUint8(samplePos + 1);
        const b2 = view.getUint8(samplePos + 2);
        let raw = (b2 << 16) | (b1 << 8) | b0;
        if (raw & 0x800000) raw -= 0x1000000;
        val = raw / 8388608;
      } else if (bitsPerSample === 8) {
        val = (view.getUint8(samplePos) - 128) / 128;
      }
      sum += val;
    }
    out[i] = Math.max(-1, Math.min(1, sum / numChannels));
  }

  return { samples: out, sampleRate };
}

export interface RawSynthesizedSegment {
  cueId: string;
  origStartSec: number;
  origEndSec: number;
  samples: Float32Array;
  skipped?: boolean;
}

export interface AssembledMasterAudio {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  alignedTimings: AlignedCueTiming[];
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Ghép các câu giọng nói đã tổng hợp thành 1 track WAV duy nhất và trả về mốc thời gian chính xác tuyệt đối theo từng sample.
 */
export function assembleMasterAudioFromSegments(
  segments: RawSynthesizedSegment[],
  sampleRate: number,
  options: {
    alignmentMode: WasmTtsAlignmentMode;
    gapSec: number;
    leadInSec?: number;
    tailOutSec?: number;
  }
): AssembledMasterAudio {
  const safeRate = Math.max(8000, Math.round(sampleRate || 16000));
  const gapSec = Math.max(0, Math.min(2.0, options.gapSec));
  const leadInSamples = Math.round(Math.max(0, options.leadInSec ?? 0.12) * safeRate);
  const tailOutSamples = Math.round(Math.max(0, options.tailOutSec ?? 0.35) * safeRate);
  const gapSamples = Math.round(gapSec * safeRate);
  const padSamples = Math.round(0.035 * safeRate);
  const emptyFallbackSamples = Math.round(0.55 * safeRate);

  const prepared: {
    cueId: string;
    origStartSec: number;
    origEndSec: number;
    audio: Float32Array;
  }[] = segments.map((seg) => {
    const trimmed = seg.samples.length > 0 ? trimSilence(seg.samples, 0.008, padSamples) : new Float32Array(0);
    if (trimmed.length > 0) {
      applyMicroFade(trimmed, safeRate, 8);
    }
    return {
      cueId: seg.cueId,
      origStartSec: Math.max(0, seg.origStartSec),
      origEndSec: Math.max(seg.origStartSec + 0.15, seg.origEndSec),
      audio: trimmed,
    };
  });

  const placements: { cueId: string; startSample: number; endSample: number; audio: Float32Array }[] = [];
  let cursor = leadInSamples;

  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    const audioLen = item.audio.length > 0 ? item.audio.length : emptyFallbackSamples;

    let startSample: number;
    if (options.alignmentMode === 'fit_srt_timeline') {
      const targetStartSample = Math.round(item.origStartSec * safeRate);
      // Đặt tại mốc SRT gốc, chỉ đẩy tối thiểu để tránh hai câu nói đè lên nhau
      const minAllowed = i === 0 ? 0 : cursor + Math.round(Math.min(0.06, gapSec) * safeRate);
      startSample = Math.max(minAllowed, targetStartSample);
    } else {
      startSample = cursor;
    }

    const endSample = startSample + audioLen;
    placements.push({
      cueId: item.cueId,
      startSample,
      endSample,
      audio: item.audio,
    });
    cursor = options.alignmentMode === 'auto_follow_voice' ? endSample + gapSamples : endSample;
  }

  const lastEndSample =
    placements.length > 0 ? placements[placements.length - 1].endSample : 0;
  const totalSamples = Math.max(
    safeRate,
    lastEndSample + tailOutSamples
  );

  const master = new Float32Array(totalSamples);
  const alignedTimings: AlignedCueTiming[] = [];

  for (const p of placements) {
    if (p.audio.length > 0) {
      const maxCopy = Math.min(p.audio.length, totalSamples - p.startSample);
      if (maxCopy > 0) {
        master.set(p.audio.subarray(0, maxCopy), p.startSample);
      }
    }
    const startSec = round3(p.startSample / safeRate);
    const endSec = round3(Math.max(startSec + 0.15, p.endSample / safeRate));
    alignedTimings.push({
      cueId: p.cueId,
      startSec,
      endSec,
    });
  }

  peakNormalizeSamples(master, 0.89);

  return {
    samples: master,
    sampleRate: safeRate,
    durationSec: round3(totalSamples / safeRate),
    alignedTimings,
  };
}

/**
 * Áp dụng mốc thời gian đồng bộ từ Audio AI vào danh sách phụ đề mà vẫn giữ nguyên mọi style, màu nhấn và tùy chỉnh vị trí/hiệu ứng.
 */
export function applyAlignedTimingsToCues(
  cues: SubtitleCue[],
  alignedTimings: AlignedCueTiming[],
  voicePlaybackRate = 1
): SubtitleCue[] {
  const safeRate = Math.max(0.5, Math.min(1.5, voicePlaybackRate || 1));
  const map = new Map<string, AlignedCueTiming>();
  for (const t of alignedTimings) {
    map.set(t.cueId, t);
  }

  return cues.map((cue, idx) => {
    const matched = map.get(cue.id);
    if (!matched) return { ...cue, index: idx + 1 };

    const newStart = round3(matched.startSec / safeRate);
    const newEnd = round3(Math.max(newStart + 0.15, matched.endSec / safeRate));
    const oldStart = cue.startSec;
    const oldDur = Math.max(0.01, cue.endSec - oldStart);
    const newDur = Math.max(0.15, newEnd - newStart);

    const { flatWords } = tokenizeCueText(cue.text);
    let nextWordTimings: WordTiming[] | null = null;

    if (cue.wordTimings && cue.wordTimings.length > 0 && cue.wordTimings.length === flatWords.length) {
      nextWordTimings = cue.wordTimings.map((wt) => {
        const relS = Math.max(0, Math.min(1, (wt.startSec - oldStart) / oldDur));
        const relE = Math.max(relS, Math.min(1, (wt.endSec - oldStart) / oldDur));
        const mappedS = round3(newStart + relS * newDur);
        const mappedE = round3(Math.max(mappedS + 0.02, Math.min(newEnd, newStart + relE * newDur)));
        return { startSec: mappedS, endSec: mappedE };
      });
    } else if (flatWords.length > 0) {
      // Tạo wordTimings cân đối theo trọng số độ dài ký tự của từng từ để chữ chạy bám giọng mượt mà
      const weights = flatWords.map((tok) => Math.max(1, tok.word.replace(/[^\p{L}\p{N}]/gu, '').length));
      const totalWeight = weights.reduce((acc, w) => acc + w, 0) || flatWords.length;
      let accW = 0;
      nextWordTimings = flatWords.map((_, wi) => {
        const s = newStart + (accW / totalWeight) * newDur;
        accW += weights[wi];
        const e = wi === flatWords.length - 1 ? newEnd : newStart + (accW / totalWeight) * newDur;
        return {
          startSec: round3(s),
          endSec: round3(Math.max(s + 0.03, e)),
        };
      });
    }

    return {
      ...cue,
      index: idx + 1,
      startSec: newStart,
      endSec: newEnd,
      wordTimings: nextWordTimings,
    };
  });
}
