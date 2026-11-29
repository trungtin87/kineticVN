/**
 * WSOLA (Waveform Similarity Overlap-Add) pitch-preserving time-stretcher for AudioBuffer.
 * Allows slowing down or speeding up voice audio in WebCodecs offline export
 * while preserving the speaker's natural vocal pitch.
 */
export function timeStretchAudioBufferWsola(
  ctx: BaseAudioContext,
  input: AudioBuffer,
  rate: number
): AudioBuffer {
  const safeRate = Math.max(0.5, Math.min(1.5, Number.isFinite(rate) ? rate : 1));
  if (Math.abs(safeRate - 1) <= 0.005) {
    return input;
  }

  const numChannels = input.numberOfChannels;
  const sampleRate = input.sampleRate;
  const inLength = input.length;
  const outLength = Math.max(1, Math.round(inLength / safeRate));

  const output = ctx.createBuffer(numChannels, outLength, sampleRate);

  // ~44ms analysis frame with 50% overlap and ±12ms similarity search window
  const frameLen = Math.max(256, Math.round(sampleRate * 0.044));
  const synthesisHop = Math.floor(frameLen / 2);
  const analysisHop = synthesisHop * safeRate;
  const searchRadius = Math.round(sampleRate * 0.012);

  // Symmetric Hanning window (periodic)
  const hann = new Float32Array(frameLen);
  for (let i = 0; i < frameLen; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / frameLen));
  }

  // Reference channel for phase/similarity alignment across all channels (prevents stereo drift)
  const refIn = input.getChannelData(0);

  // Copy initial first half-frame smoothly
  const channelsOut: Float32Array[] = [];
  const channelsIn: Float32Array[] = [];
  const normWeights = new Float32Array(outLength);

  for (let ch = 0; ch < numChannels; ch++) {
    channelsIn.push(input.getChannelData(ch));
    channelsOut.push(output.getChannelData(ch));
  }

  // Seed first frame directly at offset 0
  for (let i = 0; i < frameLen && i < outLength && i < inLength; i++) {
    const w = hann[i];
    normWeights[i] += w;
    for (let ch = 0; ch < numChannels; ch++) {
      channelsOut[ch][i] += channelsIn[ch][i] * w;
    }
  }

  let prevNaturalEnd = Math.round(analysisHop);
  let outPos = synthesisHop;
  let frameIdx = 1;

  while (outPos < outLength) {
    const nominalInPos = Math.round(frameIdx * analysisHop);
    if (nominalInPos >= inLength) break;

    const minCand = Math.max(0, nominalInPos - searchRadius);
    const maxCand = Math.min(inLength - 1, nominalInPos + searchRadius);

    // Find candidate start in [minCand, maxCand] whose first half matches natural continuation
    let bestOffset = nominalInPos;
    let bestScore = -Infinity;
    const cmpLen = Math.min(synthesisHop, inLength - prevNaturalEnd, inLength - minCand);

    if (cmpLen > 16 && prevNaturalEnd >= 0 && prevNaturalEnd + cmpLen <= inLength) {
      // Subsample correlation by step=2 for fast execution while remaining phase-accurate
      for (let cand = minCand; cand <= maxCand; cand += 2) {
        if (cand + cmpLen > inLength) break;
        let dot = 0;
        let energyA = 0;
        let energyB = 0;
        for (let k = 0; k < cmpLen; k += 2) {
          const a = refIn[prevNaturalEnd + k];
          const b = refIn[cand + k];
          dot += a * b;
          energyA += a * a;
          energyB += b * b;
        }
        const denom = Math.sqrt(energyA * energyB) + 1e-8;
        const ncc = dot / denom;
        if (ncc > bestScore) {
          bestScore = ncc;
          bestOffset = cand;
        }
      }
    }

    for (let i = 0; i < frameLen; i++) {
      const oIdx = outPos + i;
      const iIdx = bestOffset + i;
      if (oIdx >= outLength || iIdx >= inLength) break;
      const w = hann[i];
      normWeights[oIdx] += w;
      for (let ch = 0; ch < numChannels; ch++) {
        channelsOut[ch][oIdx] += channelsIn[ch][iIdx] * w;
      }
    }

    prevNaturalEnd = Math.min(inLength - 1, bestOffset + synthesisHop);
    outPos += synthesisHop;
    frameIdx++;
  }

  // Normalize overlapping window weights
  for (let i = 0; i < outLength; i++) {
    const nw = normWeights[i];
    if (nw > 1e-4) {
      const inv = 1 / nw;
      for (let ch = 0; ch < numChannels; ch++) {
        channelsOut[ch][i] *= inv;
      }
    }
  }

  return output;
}
