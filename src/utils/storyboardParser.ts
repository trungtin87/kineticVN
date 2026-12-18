import { AspectRatioId, SubtitleCue, WordStyleOverride } from '../types/studio';
import {
  balanceTwoLines,
  computeSpokenTextWeightPublic,
  tokenizeCueText,
} from './srtParser';

export type StoryboardExtractMode =
  | 'narration_and_dialogue'
  | 'dialogue_only'
  | 'notes_summary';

export interface StoryboardExtractOptions {
  mode: StoryboardExtractMode;
  maxCharsPerCue: number; // e.g. 48..84, default 62
  autoEmphasis: boolean;
  showSpeakerPrefix: boolean;
  includeCaptions: boolean;
  includeCredits: boolean;
  keepOriginalTiming: boolean; // keep timeline positions in dialogue_only mode
  emphasisTemplate?: WordStyleOverride;
}

export const DEFAULT_STORYBOARD_OPTIONS: StoryboardExtractOptions = {
  mode: 'narration_and_dialogue',
  maxCharsPerCue: 62,
  autoEmphasis: true,
  showSpeakerPrefix: false,
  includeCaptions: true,
  includeCredits: false,
  keepOriginalTiming: true,
};

export interface RawStoryboardScriptLine {
  id?: string;
  type?: string;
  text?: string;
}

export interface RawStoryboardShot {
  id?: string;
  sceneId?: string;
  properties?: {
    duration?: number;
    notes?: string;
    shotSize?: string;
    cameraAngle?: string;
    movement?: string;
  };
  scriptLines?: RawStoryboardScriptLine[];
}

export interface RawStoryboardScene {
  id?: string;
  title?: string;
  synopsis?: string;
}

export interface RawStoryboardScreenplayItem {
  id?: string;
  type?: string;
  text?: string;
  sceneNumber?: string;
  synopsis?: string;
}

export interface RawStoryboardBibleEntry {
  id?: string;
  kind?: string;
  name?: string;
}

export interface RawStoryboardProject {
  id?: string;
  title?: string;
  info?: string;
  synopsis?: string;
  canvasWidth?: number;
  canvasHeight?: number;
  scriptDetails?: {
    scriptTitle?: string;
  };
  scenes?: RawStoryboardScene[];
  shots?: RawStoryboardShot[];
  screenplay?: RawStoryboardScreenplayItem[];
  bibleEntries?: RawStoryboardBibleEntry[];
}

export interface StoryboardSummary {
  title: string;
  sceneCount: number;
  shotCount: number;
  totalDurationSec: number;
  recommendedAspectRatio: AspectRatioId;
  characterNames: string[];
  dialogueCount: number;
  actionCount: number;
}

export interface StoryboardExtractionResult {
  summary: StoryboardSummary;
  cues: SubtitleCue[];
}

export function isStoryboardJsonObject(data: unknown): data is RawStoryboardProject {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  const hasShots =
    Array.isArray(obj.shots) &&
    obj.shots.some(
      (s) =>
        s &&
        typeof s === 'object' &&
        ('scriptLines' in s || 'properties' in s)
    );
  const hasScreenplay =
    Array.isArray(obj.screenplay) &&
    obj.screenplay.some(
      (sp) =>
        sp &&
        typeof sp === 'object' &&
        typeof (sp as Record<string, unknown>).type === 'string' &&
        typeof (sp as Record<string, unknown>).text === 'string'
    );
  return hasShots || hasScreenplay;
}

function inferAspectRatio(width?: number, height?: number): AspectRatioId {
  const w = Number(width) || 1920;
  const h = Number(height) || 1080;
  const ratio = w / Math.max(1, h);
  if (ratio <= 0.72) return '9:16';
  if (ratio <= 0.9) return '4:5';
  if (ratio <= 1.15) return '1:1';
  return '16:9';
}

function stripUrlsAndExcessSpaces(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?…])/g, '$1')
    .replace(/:\s*$/g, '')
    .trim();
}

function isCreditsTextOrShot(shotId?: string, sceneTitle?: string, text?: string): boolean {
  const idLower = (shotId || '').toLowerCase();
  const titleLower = (sceneTitle || '').toLowerCase();
  const textLower = (text || '').toLowerCase();
  if (idLower.includes('credit') || idLower.includes('outro')) return true;
  if (
    titleLower.includes('phần kết') ||
    titleLower.includes('tri ân') ||
    titleLower.includes('credit')
  ) {
    return true;
  }
  if (
    textLower.includes('creative commons') ||
    textLower.includes('trân trọng cảm ơn và tri ân') ||
    textLower.includes('xem phim gốc')
  ) {
    return true;
  }
  return false;
}

function cleanSpeakerName(raw: string): string {
  const trimmed = raw.trim().replace(/\s*\([^)]*\)\s*/g, '').trim();
  return trimmed || raw.trim();
}

function buildDialogueSpeakerMap(
  screenplay?: RawStoryboardScreenplayItem[]
): {
  exactMap: Map<string, string[]>;
  speakers: string[];
} {
  const exactMap = new Map<string, string[]>();
  const speakerSet = new Set<string>();
  if (!Array.isArray(screenplay)) return { exactMap, speakers: [] };

  let lastSpeaker = '';
  for (const item of screenplay) {
    const type = (item.type || '').toLowerCase();
    const text = (item.text || '').trim();
    if (!text) continue;
    if (type === 'character') {
      lastSpeaker = cleanSpeakerName(text);
      if (lastSpeaker) speakerSet.add(lastSpeaker);
    } else if (type === 'dialogue' && lastSpeaker) {
      const key = text.toLowerCase().replace(/\s+/g, ' ');
      const list = exactMap.get(key) || [];
      list.push(lastSpeaker);
      exactMap.set(key, list);
    }
  }

  return { exactMap, speakers: Array.from(speakerSet) };
}

function normalizeTokenForMatch(token: string): string {
  return token
    .replace(/^[("'“‘«\[*]+|[)"'”’»\].,;:!?…*]+$/g, '')
    .trim();
}

function isAllCapsWord(cleanToken: string): boolean {
  if (cleanToken.length < 2) return false;
  // Must contain at least one letter
  if (!/\p{L}/u.test(cleanToken)) return false;
  // Skip pure Roman numerals or scene markers
  if (/^[IVXLCDM]+$/.test(cleanToken)) return false;
  return cleanToken === cleanToken.toUpperCase() && cleanToken !== cleanToken.toLowerCase();
}

/**
 * Splits a long Vietnamese sentence/clause into balanced subtitle chunks
 * targeting `maxCharsPerCue` while avoiding orphan 1-2 word tails.
 */
function splitLongClauseSmart(clause: string, maxCharsPerCue: number): string[] {
  const clean = clause.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxCharsPerCue) return [clean];

  // First try splitting on internal comma / semicolon / dash boundaries
  const subParts = clean
    .split(/(?<=[,;–—])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (subParts.length > 1) {
    const merged: string[] = [];
    for (const part of subParts) {
      const prev = merged[merged.length - 1];
      if (prev && prev.length + 1 + part.length <= maxCharsPerCue) {
        merged[merged.length - 1] = `${prev} ${part}`;
      } else {
        merged.push(part);
      }
    }
    // Check if every merged part fits nicely; recursively split any part that is still too long
    const out: string[] = [];
    for (const m of merged) {
      if (m.length <= maxCharsPerCue) {
        out.push(m);
      } else {
        out.push(...splitByWordsBalanced(m, maxCharsPerCue));
      }
    }
    return rebalanceShortTails(out, maxCharsPerCue);
  }

  return rebalanceShortTails(splitByWordsBalanced(clean, maxCharsPerCue), maxCharsPerCue);
}

const DO_NOT_END_CHUNK_WORDS = new Set([
  'một',
  'hai',
  'ba',
  'những',
  'các',
  'mọi',
  'mỗi',
  'của',
  'với',
  'và',
  'hoặc',
  'hay',
  'nhưng',
  'mà',
  'rồi',
  'để',
  'khi',
  'lúc',
  'từ',
  'vào',
  'ra',
  'lên',
  'xuống',
  'trên',
  'dưới',
  'trong',
  'ngoài',
  'giữa',
  'bên',
  'cạnh',
  'đến',
  'tới',
  'tại',
  'ở',
  'theo',
  'qua',
  'sang',
  'về',
  'đang',
  'đã',
  'sẽ',
  'vừa',
  'mới',
  'còn',
  'rất',
  'quá',
  'khá',
  'hơi',
  'thật',
  'lại',
  'chỉ',
  'vẫn',
  'không',
  'chẳng',
  'chưa',
  'sự',
  'cuộc',
  'cơn',
  'người',
  'con',
  'chú',
  'kẻ',
  'nơi',
  'vùng',
  'lớp',
  'ánh',
  'ngọn',
  'bóng',
]);

const PREFERRED_START_NEXT_WORDS = new Set([
  'và',
  'nhưng',
  'rồi',
  'để',
  'khi',
  'lúc',
  'mà',
  'còn',
  'với',
  'từ',
  'vào',
  'trong',
  'trước',
  'sau',
  'bởi',
  'vì',
  'nên',
  'bằng',
  'cùng',
  'hướng',
  'nhằm',
]);

function splitByWordsBalanced(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 5 || text.length <= maxChars) return [text];

  const numChunks = Math.max(2, Math.ceil(text.length / maxChars));
  const targetChars = text.length / numChunks;
  const chunks: string[] = [];
  let idx = 0;

  for (let c = 0; c < numChunks - 1 && idx < words.length; c++) {
    let bestEnd = idx + 1;
    let bestScore = Infinity;
    let runningLen = 0;

    for (let j = idx; j < words.length - (numChunks - 1 - c); j++) {
      runningLen += words[j].length + (j > idx ? 1 : 0);
      const currLower = words[j].toLowerCase().replace(/[^\p{L}]/gu, '');
      const nextWord = words[j + 1]?.toLowerCase().replace(/[^\p{L}]/gu, '') || '';
      const endsWithPunct = /[,.;:!?…—–]$/.test(words[j]);
      const nextIsPreferred = PREFERRED_START_NEXT_WORDS.has(nextWord);
      const badEnding = !endsWithPunct && DO_NOT_END_CHUNK_WORDS.has(currLower);

      const distPenalty = Math.abs(runningLen - targetChars);
      const bonus = (endsWithPunct ? 20 : 0) + (nextIsPreferred ? 12 : 0);
      const minWordPenalty = j - idx + 1 < 4 ? 26 : 0;
      const badEndingPenalty = badEnding ? 28 : 0;
      const overflowPenalty = runningLen > maxChars * 1.18 ? 22 : 0;
      const score =
        distPenalty + minWordPenalty + badEndingPenalty + overflowPenalty - bonus;

      if (score < bestScore) {
        bestScore = score;
        bestEnd = j + 1;
      }
    }

    chunks.push(words.slice(idx, bestEnd).join(' '));
    idx = bestEnd;
  }

  if (idx < words.length) {
    chunks.push(words.slice(idx).join(' '));
  }

  return chunks.filter(Boolean);
}

function rebalanceShortTails(chunks: string[], maxChars: number): string[] {
  if (chunks.length <= 1) return chunks;
  const res = [...chunks];
  const last = res[res.length - 1];
  const prev = res[res.length - 2];
  const lastWords = last.split(/\s+/).filter(Boolean);
  if (lastWords.length <= 3 && prev.length + 1 + last.length <= maxChars * 1.25) {
    res[res.length - 2] = `${prev} ${last}`;
    res.pop();
  }
  return res;
}

function splitParagraphIntoOptimalCues(rawText: string, maxCharsPerCue: number): string[] {
  const cleaned = stripUrlsAndExcessSpaces(rawText);
  if (!cleaned) return [];

  // Split by sentence-ending punctuation (keeping punctuation attached)
  const rawSentences = cleaned
    .split(/(?<=[.!?…])\s+(?=[\p{L}\p{N}"'“‘(])/u)
    .map((s) => s.trim())
    .filter(Boolean);

  // Merge tiny sentence fragments (like "Suỵt..." + "Này, nằm yên nào.") when short
  const mergedSentences: string[] = [];
  for (const sent of rawSentences) {
    const prev = mergedSentences[mergedSentences.length - 1];
    const sentWords = sent.split(/\s+/).length;
    const prevWords = prev ? prev.split(/\s+/).length : 0;
    if (
      prev &&
      (prevWords <= 2 || sentWords <= 2) &&
      prev.length + 1 + sent.length <= maxCharsPerCue
    ) {
      mergedSentences[mergedSentences.length - 1] = `${prev} ${sent}`;
    } else {
      mergedSentences.push(sent);
    }
  }

  const finalChunks: string[] = [];
  for (const sentence of mergedSentences) {
    finalChunks.push(...splitLongClauseSmart(sentence, maxCharsPerCue));
  }

  return finalChunks.map((chunk) => {
    const words = chunk.split(/\s+/).filter(Boolean);
    if (words.length >= 6 || chunk.length >= 30) {
      return balanceTwoLines(chunk);
    }
    return chunk;
  });
}

function detectWordStylesForCue(
  cueText: string,
  characterPhrases: string[],
  speakerPrefixWordCount: number,
  options: StoryboardExtractOptions
): Record<number, WordStyleOverride> {
  const wordStyles: Record<number, WordStyleOverride> = {};
  const tpl = options.emphasisTemplate;

  const markWord = (idx: number) => {
    wordStyles[idx] = {
      ...(tpl || {}),
      emphasized: true,
    };
  };

  const { flatWords } = tokenizeCueText(cueText);
  if (flatWords.length === 0) return wordStyles;

  // Always lightly highlight speaker label prefix if enabled
  if (speakerPrefixWordCount > 0) {
    for (let i = 0; i < Math.min(speakerPrefixWordCount, flatWords.length); i++) {
      markWord(i);
    }
  }

  if (!options.autoEmphasis) return wordStyles;

  const normalizedWords = flatWords.map((t) => normalizeTokenForMatch(t.word));
  const lowerWords = normalizedWords.map((w) => w.toLowerCase());
  const maxContentEmph = Math.max(1, Math.min(3, Math.ceil(flatWords.length / 4)));
  let contentEmphCount = 0;

  // 1. Highlight ALL-CAPS dramatic words already emphasized in script (e.g., SINTEL, SCALES, CHÍNH LÀ)
  for (let i = speakerPrefixWordCount; i < flatWords.length; i++) {
    if (contentEmphCount >= maxContentEmph) break;
    if (isAllCapsWord(normalizedWords[i])) {
      markWord(i);
      contentEmphCount++;
    }
  }

  // 2. Highlight character/entity names from bibleEntries & screenplay characters
  if (contentEmphCount < maxContentEmph && characterPhrases.length > 0) {
    for (const phrase of characterPhrases) {
      if (contentEmphCount >= maxContentEmph) break;
      const pTokens = phrase
        .toLowerCase()
        .split(/\s+/)
        .map((t) => normalizeTokenForMatch(t))
        .filter(Boolean);
      if (pTokens.length === 0) continue;

      for (let i = speakerPrefixWordCount; i <= lowerWords.length - pTokens.length; i++) {
        let matched = true;
        for (let k = 0; k < pTokens.length; k++) {
          if (lowerWords[i + k] !== pTokens[k]) {
            matched = false;
            break;
          }
        }
        if (matched) {
          let added = false;
          for (let k = 0; k < pTokens.length; k++) {
            if (!wordStyles[i + k]?.emphasized) {
              markWord(i + k);
              added = true;
            }
          }
          if (added) {
            contentEmphCount++;
            break;
          }
        }
      }
    }
  }

  return wordStyles;
}

export function extractSubtitlesFromStoryboardJson(
  rawJsonOrObj: string | RawStoryboardProject,
  partialOptions?: Partial<StoryboardExtractOptions>
): StoryboardExtractionResult {
  const options: StoryboardExtractOptions = {
    ...DEFAULT_STORYBOARD_OPTIONS,
    ...(partialOptions || {}),
  };

  const data: unknown =
    typeof rawJsonOrObj === 'string' ? JSON.parse(rawJsonOrObj) : rawJsonOrObj;

  if (!isStoryboardJsonObject(data)) {
    throw new Error('File JSON không phải định dạng dự án phân cảnh hợp lệ.');
  }

  const title =
    (data.title || data.scriptDetails?.scriptTitle || 'Dự án Phân cảnh').trim();
  const scenes = Array.isArray(data.scenes) ? data.scenes : [];
  const shots = Array.isArray(data.shots) ? data.shots : [];
  const screenplay = Array.isArray(data.screenplay) ? data.screenplay : [];
  const bibleEntries = Array.isArray(data.bibleEntries) ? data.bibleEntries : [];

  const sceneById = new Map<string, RawStoryboardScene>();
  for (const sc of scenes) {
    if (sc.id) sceneById.set(sc.id, sc);
  }

  const { exactMap: speakerMap, speakers: screenplaySpeakers } =
    buildDialogueSpeakerMap(screenplay);
  const speakerQueueCursor = new Map<string, number>();

  const characterSet = new Set<string>();
  for (const b of bibleEntries) {
    if (
      b.name &&
      b.name.trim() &&
      (!b.kind || b.kind.toLowerCase() === 'character')
    ) {
      characterSet.add(cleanSpeakerName(b.name));
    }
  }
  for (const sp of screenplaySpeakers) {
    if (sp) characterSet.add(sp);
  }
  // Sort longest character phrases first so multi-word names match before single words
  const characterPhrases = Array.from(characterSet).sort(
    (a, b) => b.length - a.length
  );

  let dialogueCount = 0;
  let actionCount = 0;
  let totalDurationSec = 0;

  interface ShotCueDraft {
    text: string;
    speakerPrefixWordCount: number;
    startSec: number;
    endSec: number;
    isDialogue: boolean;
  }

  const drafts: ShotCueDraft[] = [];

  if (shots.length > 0) {
    let cursorSec = 0;

    for (const shot of shots) {
      const dur = Math.max(0.5, Number(shot.properties?.duration) || 3.5);
      const shotStart = cursorSec;
      const shotEnd = cursorSec + dur;
      cursorSec = shotEnd;
      totalDurationSec = shotEnd;

      const scene = shot.sceneId ? sceneById.get(shot.sceneId) : undefined;
      const lines = Array.isArray(shot.scriptLines) ? shot.scriptLines : [];

      for (const ln of lines) {
        if (ln.type === 'dialogue') dialogueCount++;
        else if (ln.type === 'action') actionCount++;
      }

      const combinedLineText = lines.map((l) => l.text || '').join(' ');
      if (
        !options.includeCredits &&
        isCreditsTextOrShot(shot.id, scene?.title, combinedLineText)
      ) {
        continue;
      }

      // Collect candidate segments for this shot based on extraction mode
      interface SegmentItem {
        text: string;
        speakerPrefixWords: number;
        isDialogue: boolean;
      }
      const segments: SegmentItem[] = [];

      if (options.mode === 'dialogue_only') {
        for (const ln of lines) {
          if (ln.type !== 'dialogue' && !(options.includeCaptions && ln.type === 'caption')) {
            continue;
          }
          const rawLine = (ln.text || '').trim();
          if (!rawLine) continue;
          let prefix = '';
          let prefixWords = 0;
          if (options.showSpeakerPrefix && ln.type === 'dialogue') {
            const key = rawLine.toLowerCase().replace(/\s+/g, ' ');
            const list = speakerMap.get(key);
            if (list && list.length > 0) {
              const idx = speakerQueueCursor.get(key) || 0;
              const spName = list[Math.min(idx, list.length - 1)];
              speakerQueueCursor.set(key, idx + 1);
              prefix = `${spName}: `;
              prefixWords = spName.split(/\s+/).filter(Boolean).length;
            }
          }
          const chunks = splitParagraphIntoOptimalCues(rawLine, options.maxCharsPerCue);
          chunks.forEach((chunk, ci) => {
            const fullText = ci === 0 && prefix ? `${prefix}${chunk}` : chunk;
            segments.push({
              text: fullText,
              speakerPrefixWords: ci === 0 ? prefixWords : 0,
              isDialogue: true,
            });
          });
        }
      } else if (options.mode === 'notes_summary') {
        const hasDialogue = lines.some((l) => l.type === 'dialogue');
        const notes = (shot.properties?.notes || '').trim();

        if (hasDialogue) {
          for (const ln of lines) {
            if (ln.type !== 'dialogue') continue;
            const rawLine = (ln.text || '').trim();
            if (!rawLine) continue;
            let prefix = '';
            let prefixWords = 0;
            if (options.showSpeakerPrefix) {
              const key = rawLine.toLowerCase().replace(/\s+/g, ' ');
              const list = speakerMap.get(key);
              if (list && list.length > 0) {
                const idx = speakerQueueCursor.get(key) || 0;
                const spName = list[Math.min(idx, list.length - 1)];
                speakerQueueCursor.set(key, idx + 1);
                prefix = `${spName}: `;
                prefixWords = spName.split(/\s+/).filter(Boolean).length;
              }
            }
            const chunks = splitParagraphIntoOptimalCues(rawLine, options.maxCharsPerCue);
            chunks.forEach((chunk, ci) => {
              segments.push({
                text: ci === 0 && prefix ? `${prefix}${chunk}` : chunk,
                speakerPrefixWords: ci === 0 ? prefixWords : 0,
                isDialogue: true,
              });
            });
          }
        } else if (notes) {
          const chunks = splitParagraphIntoOptimalCues(
            notes,
            Math.max(options.maxCharsPerCue, 78)
          );
          chunks.forEach((chunk) => {
            segments.push({ text: chunk, speakerPrefixWords: 0, isDialogue: false });
          });
        } else {
          for (const ln of lines) {
            if (ln.type === 'caption' && !options.includeCaptions) continue;
            const chunks = splitParagraphIntoOptimalCues(ln.text || '', options.maxCharsPerCue);
            chunks.forEach((chunk) => {
              segments.push({ text: chunk, speakerPrefixWords: 0, isDialogue: false });
            });
          }
        }
      } else {
        // narration_and_dialogue: preserve all scriptLines in shot order
        for (const ln of lines) {
          if (ln.type === 'caption' && !options.includeCaptions) continue;
          const rawLine = (ln.text || '').trim();
          if (!rawLine) continue;
          let prefix = '';
          let prefixWords = 0;
          if (options.showSpeakerPrefix && ln.type === 'dialogue') {
            const key = rawLine.toLowerCase().replace(/\s+/g, ' ');
            const list = speakerMap.get(key);
            if (list && list.length > 0) {
              const idx = speakerQueueCursor.get(key) || 0;
              const spName = list[Math.min(idx, list.length - 1)];
              speakerQueueCursor.set(key, idx + 1);
              prefix = `${spName}: `;
              prefixWords = spName.split(/\s+/).filter(Boolean).length;
            }
          }
          const chunks = splitParagraphIntoOptimalCues(rawLine, options.maxCharsPerCue);
          chunks.forEach((chunk, ci) => {
            segments.push({
              text: ci === 0 && prefix ? `${prefix}${chunk}` : chunk,
              speakerPrefixWords: ci === 0 ? prefixWords : 0,
              isDialogue: ln.type === 'dialogue',
            });
          });
        }
      }

      if (segments.length === 0) continue;

      // Distribute shot's [shotStart, shotEnd] across segments proportionally by spoken weight
      const weights = segments.map((s) => computeSpokenTextWeightPublic(s.text));
      const sumW = weights.reduce((a, b) => a + b, 0) || segments.length;
      const gap = segments.length > 1 && dur / segments.length > 0.7 ? 0.03 : 0;

      let segCursor = shotStart;
      segments.forEach((seg, idx) => {
        const share = weights[idx] / sumW;
        const segDur = dur * share;
        const rawStart = segCursor;
        const rawEnd =
          idx === segments.length - 1
            ? shotEnd
            : Math.max(rawStart + 0.25, rawStart + segDur - gap);
        segCursor = rawStart + segDur;

        drafts.push({
          text: seg.text,
          speakerPrefixWordCount: seg.speakerPrefixWords,
          startSec: Number(rawStart.toFixed(2)),
          endSec: Number(Math.max(rawStart + 0.25, rawEnd).toFixed(2)),
          isDialogue: seg.isDialogue,
        });
      });
    }

    // If user chose dialogue_only WITHOUT keeping original sparse shot timing, compact sequentially
    if (options.mode === 'dialogue_only' && !options.keepOriginalTiming && drafts.length > 0) {
      let compactCursor = 0.2;
      for (const d of drafts) {
        const dur = Math.max(0.8, d.endSec - d.startSec);
        d.startSec = Number(compactCursor.toFixed(2));
        d.endSec = Number((compactCursor + dur).toFixed(2));
        compactCursor += dur + 0.15;
      }
    }
  } else {
    // Fallback: extract directly from screenplay array when `shots` is absent
    let cursorSec = 0;
    let lastSpeaker = '';
    for (const item of screenplay) {
      const type = (item.type || '').toLowerCase();
      const rawText = (item.text || '').trim();
      if (!rawText) continue;
      if (type === 'character') {
        lastSpeaker = cleanSpeakerName(rawText);
        continue;
      }
      if (type === 'scene-heading' || type === 'transition') continue;
      if (type === 'dialogue') dialogueCount++;
      else if (type === 'action') actionCount++;

      if (options.mode === 'dialogue_only' && type !== 'dialogue') continue;
      if (!options.includeCredits && isCreditsTextOrShot(item.id, '', rawText)) continue;

      const chunks = splitParagraphIntoOptimalCues(rawText, options.maxCharsPerCue);
      chunks.forEach((chunk, ci) => {
        const prefix =
          ci === 0 && options.showSpeakerPrefix && type === 'dialogue' && lastSpeaker
            ? `${lastSpeaker}: `
            : '';
        const prefixWords = prefix ? lastSpeaker.split(/\s+/).length : 0;
        const text = `${prefix}${chunk}`;
        const estDur = Math.max(1.8, Math.min(5.5, text.length / 15));
        drafts.push({
          text,
          speakerPrefixWordCount: prefixWords,
          startSec: Number(cursorSec.toFixed(2)),
          endSec: Number((cursorSec + estDur).toFixed(2)),
          isDialogue: type === 'dialogue',
        });
        cursorSec += estDur + 0.08;
      });
    }
    totalDurationSec = cursorSec;
  }

  const now = Date.now();
  const cues: SubtitleCue[] = drafts.map((d, idx) => ({
    id: `sb-${now}-${idx}`,
    index: idx + 1,
    startSec: d.startSec,
    endSec: d.endSec,
    text: d.text,
    wordStyles: detectWordStylesForCue(
      d.text,
      characterPhrases,
      d.speakerPrefixWordCount,
      options
    ),
  }));

  return {
    summary: {
      title,
      sceneCount: scenes.length,
      shotCount: shots.length,
      totalDurationSec: Number(totalDurationSec.toFixed(2)),
      recommendedAspectRatio: inferAspectRatio(data.canvasWidth, data.canvasHeight),
      characterNames: characterPhrases,
      dialogueCount,
      actionCount,
    },
    cues,
  };
}
