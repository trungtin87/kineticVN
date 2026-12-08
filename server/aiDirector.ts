import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  ANIMATION_PRESETS,
  AnimationPresetId,
  DYNAMIC_BG_PRESETS,
  DynamicBgPresetId,
  EMPHASIS_STYLE_PRESETS,
  EmphasisStyle,
  TRANSITION_PRESETS,
  TransitionPresetId,
} from '../src/types/studio';
import { STYLE_TEMPLATES } from '../src/utils/styleTemplates';
import { SOUNDSCAPE_COMBOS } from '../src/utils/soundscapeLibrary';
import {
  AiDirectorCueDecision,
  AiDirectorCueInput,
  AiDirectorRequestOptions,
  AiDirectorResult,
  AiDirectorStyleDecision,
} from '../src/types/aiDirector';

const MODEL_NAME = 'gemini-4-hydrogen';
const INLINE_AUDIO_MAX_BYTES = 15 * 1024 * 1024;

export class AiDirectorHttpError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const VALID_TEMPLATE_IDS = new Set(STYLE_TEMPLATES.map((t) => t.id));
const VALID_ANIMATIONS = new Set<string>(ANIMATION_PRESETS.map((a) => a.id));
const VALID_TRANSITIONS = new Set<string>(TRANSITION_PRESETS.map((t) => t.id));
const VALID_EMPHASIS_STYLES = new Set<string>(EMPHASIS_STYLE_PRESETS.map((e) => e.id));
const VALID_BG_PRESETS = new Set<string>(DYNAMIC_BG_PRESETS.map((b) => b.id));
const VALID_SOUNDSCAPES = new Set<string>(SOUNDSCAPE_COMBOS.map((s) => s.id));

function inferAudioMimeType(filePath: string, providedMime?: string): string {
  const cleanMime = (providedMime || '').split(';')[0].trim().toLowerCase();
  if (cleanMime.startsWith('audio/') && cleanMime !== 'audio/x-unknown') {
    return cleanMime;
  }
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.m4a':
    case '.mp4':
      return 'audio/mp4';
    case '.aac':
      return 'audio/aac';
    case '.ogg':
      return 'audio/ogg';
    case '.flac':
      return 'audio/flac';
    case '.webm':
      return 'audio/webm';
    default:
      return 'audio/mpeg';
  }
}

function tokenizeWordsSimple(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => line.trim().split(/\s+/))
    .filter((w) => w.length > 0);
}

function normalizeWordForCompare(word: string): string {
  return word
    .toLowerCase()
    .replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '')
    .trim();
}

function isValidHex(color: unknown): color is string {
  return typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color.trim());
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function buildCatalogPrompt(): string {
  const templates = STYLE_TEMPLATES.map(
    (t) => `- "${t.id}": ${t.name} [${t.category}] (${t.desc})`
  ).join('\n');
  const animations = ANIMATION_PRESETS.map((a) => `${a.id}`).join(', ');
  const transitions = TRANSITION_PRESETS.map((t) => `${t.id}`).join(', ');
  const emphasisStyles = EMPHASIS_STYLE_PRESETS.map((e) => `${e.id}`).join(', ');
  const bgs = DYNAMIC_BG_PRESETS.map((b) => `${b.id}`).join(', ');
  const soundscapes = SOUNDSCAPE_COMBOS.map((s) => `"${s.id}" (${s.name})`).join(', ');

  return `DANH MỤC PRESET HỢP LỆ TRONG KINETIK STUDIO (BẮT BUỘC CHỈ CHỌN ID CÓ TRONG DANH SÁCH NÀY):

1) STYLE TEMPLATES (templateId):
${templates}

2) ANIMATION PRESETS (animationPreset / cueAnimationOverride):
${animations}

3) TRANSITION PRESETS (transitionPreset / cueTransitionOverride):
${transitions}

4) EMPHASIS STYLES (emphasisStyle / wordEmphasisStyles.style):
${emphasisStyles}

5) DYNAMIC BACKGROUNDS (backgroundPresetId):
${bgs}

6) SOUNDSCAPE COMBOS (soundscapePresetId hoặc null):
${soundscapes}`;
}

function buildCueDigest(cues: AiDirectorCueInput[]): string {
  return cues
    .map((cue) => {
      const words = tokenizeWordsSimple(cue.text);
      const indexedWords = words.map((w, idx) => `${idx}:${w}`).join(' | ');
      return `Cue #${cue.index} (id="${cue.id}", ${cue.startSec.toFixed(2)}s -> ${cue.endSec.toFixed(
        2
      )}s):
  text: "${cue.text.replace(/\n/g, '\\n')}"
  words: [${indexedWords}]`;
    })
    .join('\n\n');
}

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedGenre: {
      type: Type.STRING,
      description: 'Thể loại nội dung phát hiện được (VD: Storytelling Tâm sự, Reels Viral, Tài liệu Noir, Cổ phong, Review Tech, Podcast...)',
    },
    moodLabel: {
      type: Type.STRING,
      description: 'Nhãn sắc thái cảm xúc ngắn gọn bằng tiếng Việt (2-5 từ).',
    },
    reasoningSummary: {
      type: Type.STRING,
      description: 'Tóm tắt 2-3 câu bằng tiếng Việt giải thích cách AI chọn từ nhấn, nhịp điệu, màu sắc và hiệu ứng phù hợp với giọng đọc/SRT.',
    },
    styleDirection: {
      type: Type.OBJECT,
      properties: {
        templateId: { type: Type.STRING },
        emphasisColor: { type: Type.STRING, description: 'Mã màu Hex #RRGGBB tương phản cao để nhấn chữ.' },
        emphasisStyle: { type: Type.STRING },
        emphasisScale: { type: Type.NUMBER, description: '1.05 đến 1.35' },
        animationPreset: { type: Type.STRING },
        transitionPreset: { type: Type.STRING },
        inSpeed: { type: Type.NUMBER, description: '0.5 đến 2.0' },
        staggerAmount: { type: Type.NUMBER, description: '0.25 đến 0.95' },
        backgroundPresetId: { type: Type.STRING },
        primaryColor: { type: Type.STRING, description: 'Mã màu Hex nền tối chính #RRGGBB' },
        secondaryColor: { type: Type.STRING, description: 'Mã màu Hex nền phụ #RRGGBB' },
        accentColor: { type: Type.STRING, description: 'Mã màu Hex điểm nhấn nền #RRGGBB' },
        vignette: { type: Type.NUMBER, description: '0 đến 0.65' },
        filmGrain: { type: Type.NUMBER, description: '0 đến 0.25' },
        cameraFloat: { type: Type.BOOLEAN },
        textCardOpacity: { type: Type.NUMBER, description: '0 đến 0.65' },
        recommendedVoicePlaybackRate: { type: Type.NUMBER, description: '0.75 đến 1.15, mặc định 1.0' },
        soundscapePresetId: { type: Type.STRING, nullable: true },
      },
      required: [
        'templateId',
        'emphasisColor',
        'emphasisStyle',
        'emphasisScale',
        'animationPreset',
        'transitionPreset',
        'inSpeed',
        'staggerAmount',
        'backgroundPresetId',
        'primaryColor',
        'secondaryColor',
        'accentColor',
        'vignette',
        'filmGrain',
        'cameraFloat',
        'textCardOpacity',
      ],
    },
    cues: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          cueId: { type: Type.STRING, nullable: true },
          index: { type: Type.INTEGER },
          startSec: { type: Type.NUMBER, nullable: true },
          endSec: { type: Type.NUMBER, nullable: true },
          text: { type: Type.STRING, nullable: true },
          formattedText: {
            type: Type.STRING,
            nullable: true,
            description: 'Giữ nguyên từng từ, chỉ chèn \\n hợp lý (2-4 từ/dòng) để hiển thị đẹp trên video.',
          },
          emphasizedWordIndices: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
          emphasizedWords: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          wordEmphasisStyles: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                wordIndex: { type: Type.INTEGER },
                style: { type: Type.STRING, nullable: true },
                color: { type: Type.STRING, nullable: true },
                scale: { type: Type.NUMBER, nullable: true },
              },
              required: ['wordIndex'],
            },
          },
          cueAnimationOverride: { type: Type.STRING, nullable: true },
          cueTransitionOverride: { type: Type.STRING, nullable: true },
          cueScaleBoost: { type: Type.NUMBER, nullable: true },
          emotionTag: { type: Type.STRING, nullable: true },
        },
        required: ['index', 'emphasizedWordIndices'],
      },
    },
  },
  required: ['detectedGenre', 'moodLabel', 'reasoningSummary', 'styleDirection', 'cues'],
};

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 900 * attempt));
    }
  }
  throw lastError;
}

function mapGeminiError(err: unknown): AiDirectorHttpError {
  if (err instanceof AiDirectorHttpError) return err;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const upper = rawMessage.toUpperCase();

  if (
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('INVALID ARGUMENT') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('403')
  ) {
    return new AiDirectorHttpError(
      403,
      'Khóa API Gemini không hợp lệ hoặc thiếu quyền truy cập. Vui lòng kiểm tra lại GEMINI_API_KEY trong phần Settings > Secrets.',
      'API_KEY_INVALID'
    );
  }

  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
    return new AiDirectorHttpError(
      429,
      'Đã chạm giới hạn lượt gọi miễn phí của Gemini API (429). Bạn có thể chờ ít phút hoặc chọn khóa API có thanh toán trong Settings > Secrets.',
      'RESOURCE_EXHAUSTED'
    );
  }

  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return new AiDirectorHttpError(
      404,
      `Không tìm thấy model Gemini được cấu hình (${MODEL_NAME}). Chi tiết: ${rawMessage}`,
      'MODEL_NOT_FOUND'
    );
  }

  if (upper.includes('503') || upper.includes('UNAVAILABLE')) {
    return new AiDirectorHttpError(
      503,
      'Dịch vụ Gemini tạm thời quá tải. Vui lòng thử lại sau vài giây.',
      'UPSTREAM_UNAVAILABLE'
    );
  }

  return new AiDirectorHttpError(500, `Lỗi xử lý AI Đạo Diễn: ${rawMessage}`);
}

export async function runAiDirector(params: {
  audioPath?: string | null;
  audioMimeType?: string;
  audioFilename?: string | null;
  srtText?: string;
  cues: AiDirectorCueInput[];
  options: AiDirectorRequestOptions;
}): Promise<AiDirectorResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiDirectorHttpError(
      503,
      'Chưa phát hiện khóa GEMINI_API_KEY trên máy chủ. Hãy thêm hoặc chọn khóa API trong phần Settings > Secrets để kích hoạt AI Đạo Diễn.',
      'MISSING_API_KEY'
    );
  }

  const hasAudio = Boolean(params.audioPath && fs.existsSync(params.audioPath));
  const hasCues = params.cues.length > 0;
  const hasSrtText = Boolean(params.srtText && params.srtText.trim().length > 0);

  if (!hasAudio && !hasCues && !hasSrtText) {
    throw new AiDirectorHttpError(
      400,
      'Cần ít nhất phụ đề (.SRT / danh sách câu) hoặc file Audio để AI phân tích.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const uploadedGeminiFileNames: string[] = [];

  try {
    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
      | { fileData: { mimeType: string; fileUri: string } }
    > = [];

    if (hasAudio && params.audioPath) {
      const stat = fs.statSync(params.audioPath);
      const mimeType = inferAudioMimeType(params.audioPath, params.audioMimeType);
      if (stat.size <= INLINE_AUDIO_MAX_BYTES) {
        const b64 = fs.readFileSync(params.audioPath).toString('base64');
        parts.push({
          inlineData: {
            mimeType,
            data: b64,
          },
        });
      } else {
        const uploaded = await ai.files.upload({
          file: params.audioPath,
          config: { mimeType },
        });
        if (uploaded.name) {
          uploadedGeminiFileNames.push(uploaded.name);
        }
        let fileState = uploaded;
        for (let waitTry = 0; waitTry < 15 && fileState.state === 'PROCESSING'; waitTry++) {
          await new Promise((r) => setTimeout(r, 1500));
          if (fileState.name) {
            fileState = await ai.files.get({ name: fileState.name });
          }
        }
        if (fileState.state === 'FAILED') {
          throw new AiDirectorHttpError(500, 'Gemini không thể giải mã tệp audio đã tải lên.');
        }
        parts.push({
          fileData: {
            mimeType: fileState.mimeType || mimeType,
            fileUri: fileState.uri || '',
          },
        });
      }
    }

    const opts = params.options;
    const isAudioOnlyTranscribe = (!hasCues && !hasSrtText) || (hasAudio && !hasCues && hasSrtText === false);
    const shouldGenerateOrRefineTiming =
      hasAudio && (isAudioOnlyTranscribe || opts.transcribeOrRefineTiming);

    const taskInstructions = [
      hasAudio
        ? `Audio đính kèm: "${params.audioFilename || 'voice-audio'}"${
            opts.audioDurationSec ? ` (thời lượng thực tế ~${opts.audioDurationSec.toFixed(2)}s, tốc độ voice hiện tại ${opts.voicePlaybackRate || 1}x)` : ''
          }${opts.isDemoAudio ? ' [LƯU Ý: Đây là audio demo mặc định của Studio]' : ''}. Hãy lắng nghe ngữ điệu, nhịp thở, cao trào, khoảng lặng và nhấn nhá trong giọng nói/nhạc nền.`
        : 'Hiện không có file audio đi kèm; hãy phân tích sâu sắc ngữ nghĩa, nhịp câu và cao trào từ nội dung phụ đề.',
      opts.selectEmphasisWords
        ? '- BẮT BUỘC chọn từ nhấn (emphasizedWordIndices): Mỗi câu chỉ nên nhấn 1–3 từ khóa đắt giá nhất (động từ mạnh, danh từ trọng tâm, con số, cảm xúc cao trào hoặc từ được giọng đọc nhấn mạnh trong audio). Tuyệt đối KHÔNG nhấn tràn lan toàn bộ câu. Dùng chỉ mục từ (0-based index) khớp chính xác với danh sách từ.'
        : '- Không cần thay đổi nhiều từ nhấn nếu không cần thiết (trả về mảng rỗng nếu tắt).',
      opts.applyVisualStyle
        ? '- BẮT BUỘC đề xuất phong cách hình ảnh đồng bộ (styleDirection): chọn 1 templateId phù hợp nhất với thể loại, kèm animationPreset, transitionPreset, backgroundPresetId, màu nhấn tương phản tốt, và có thể gợi ý cueAnimationOverride / cueScaleBoost (1.08-1.22) ở 1-2 câu cao trào (Hook hoặc Climax).'
        : '- Giữ styleDirection ở mức đề xuất tham khảo an toàn.',
      opts.optimizeLineBreaks
        ? '- BẮT BUỘC tối ưu ngắt dòng (formattedText): GIỮ NGUYÊN 100% các từ gốc đúng thứ tự, chỉ thêm ký tự xuống dòng \\n sao cho mỗi dòng gọn 2–4 từ cân đối thị giác (tối đa 2-3 dòng/câu). Không thêm bớt hay sửa chữ khi đang chỉnh câu có sẵn.'
        : '- KHÔNG cần chỉnh lại câu chữ; có thể bỏ qua formattedText hoặc giữ nguyên.',
      shouldGenerateOrRefineTiming
        ? isAudioOnlyTranscribe
          ? '- KHÔNG CÓ SRT SẴN: Hãy nghe kỹ file Audio từ đầu đến cuối, chép lời chính xác (ngôn ngữ gốc trong audio, giữ nguyên dấu tiếng Việt nếu nói tiếng Việt), tách thành các câu phụ đề ngắn gọn 3–7 từ/câu, điền đầy đủ text, startSec, endSec (số giây chính xác khớp với giọng đọc trong audio, không chồng chéo), và emphasizedWordIndices cho mỗi câu.'
          : '- ĐỒNG BỘ TIMING THEO AUDIO: Đối chiếu từng câu hiện có với thời điểm giọng đọc thực sự phát ra trong audio để tinh chỉnh startSec và endSec cho khớp nhịp hơn (giữ thứ tự câu tăng dần, không chồng chéo, nằm trong thời lượng audio).'
        : '- Giữ nguyên startSec và endSec của các câu hiện có (chỉ trả về null hoặc giữ đúng giá trị cũ).',
      opts.moodPreset ? `- Hướng phong cách ưu tiên người dùng chọn: "${opts.moodPreset}"` : '',
      opts.userPrompt?.trim()
        ? `- Yêu cầu riêng từ người dùng: "${opts.userPrompt.trim()}"`
        : '',
      opts.aspectRatio ? `- Khung hình video: ${opts.aspectRatio}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const inputBlock = hasCues
      ? `DANH SÁCH CÂU PHỤ ĐỀ HIỆN TẠI (${params.cues.length} câu):\n\n${buildCueDigest(
          params.cues
        )}`
      : hasSrtText
      ? `NỘI DUNG FILE SRT:\n${params.srtText}`
      : 'HIỆN CHƯA CÓ FILE SRT: Hãy nghe Audio đính kèm để tạo danh sách câu phụ đề hoàn chỉnh.';

    const promptText = `${buildCatalogPrompt()}

NHIỆM VỤ ĐẠO DIỄN VIDEO KINETIC TYPOGRAPHY:
${taskInstructions}

${inputBlock}`;

    parts.push({ text: promptText });

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: MODEL_NAME,
        contents: { parts },
        config: {
          systemInstruction:
            'Bạn là Đạo diễn Nghệ thuật & Biên tập viên Video Kinetic Typography hàng đầu. Bạn thấu hiểu sâu sắc ngữ điệu tiếng Việt và tiếng Anh, cách ngắt nhịp phụ đề Reels/TikTok/Storytelling/Cinema, cách chọn từ khóa đắt giá để nhấn mạnh và phối màu-chuyển động đồng nhất. Luôn trả về JSON hợp lệ đúng schema, không markdown thừa.',
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );

    const rawText = (response.text || '').trim();
    if (!rawText) {
      throw new AiDirectorHttpError(
        502,
        'Gemini trả về phản hồi trống. Vui lòng thử phân tích lại.'
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new AiDirectorHttpError(
        502,
        'Phản hồi từ AI không đúng định dạng JSON hợp lệ. Vui lòng thử lại.'
      );
    }

    const rawStyle = (parsed.styleDirection as Record<string, unknown>) || {};
    const templateId = VALID_TEMPLATE_IDS.has(String(rawStyle.templateId))
      ? String(rawStyle.templateId)
      : 'hormozi-reels';
    const matchedTemplate =
      STYLE_TEMPLATES.find((t) => t.id === templateId) || STYLE_TEMPLATES[0];

    const fallbackPrimary = matchedTemplate.background.primaryColor || '#0D111A';
    const fallbackSecondary = matchedTemplate.background.secondaryColor || '#1B2D48';
    const fallbackAccent = matchedTemplate.background.accentColor || '#FF5A1F';
    const fallbackEmpColor = matchedTemplate.typography.emphasisColor || '#FACC15';

    const styleDirection: AiDirectorStyleDecision = {
      templateId,
      emphasisColor: isValidHex(rawStyle.emphasisColor)
        ? rawStyle.emphasisColor
        : fallbackEmpColor,
      emphasisStyle: VALID_EMPHASIS_STYLES.has(String(rawStyle.emphasisStyle))
        ? (String(rawStyle.emphasisStyle) as EmphasisStyle)
        : (matchedTemplate.typography.emphasisStyle as EmphasisStyle) || 'highlightBox',
      emphasisScale: clamp(
        rawStyle.emphasisScale,
        1.0,
        1.4,
        matchedTemplate.typography.emphasisScale || 1.15
      ),
      animationPreset: VALID_ANIMATIONS.has(String(rawStyle.animationPreset))
        ? (String(rawStyle.animationPreset) as AnimationPresetId)
        : (matchedTemplate.motion.preset as AnimationPresetId) || 'wordPop',
      transitionPreset: VALID_TRANSITIONS.has(String(rawStyle.transitionPreset))
        ? (String(rawStyle.transitionPreset) as TransitionPresetId)
        : (matchedTemplate.motion.transition as TransitionPresetId) || 'fade',
      inSpeed: clamp(rawStyle.inSpeed, 0.3, 2.5, matchedTemplate.motion.inSpeed || 1.1),
      staggerAmount: clamp(
        rawStyle.staggerAmount,
        0.05,
        1.0,
        matchedTemplate.motion.staggerAmount || 0.65
      ),
      backgroundPresetId: VALID_BG_PRESETS.has(String(rawStyle.backgroundPresetId))
        ? (String(rawStyle.backgroundPresetId) as DynamicBgPresetId)
        : (matchedTemplate.background.presetId as DynamicBgPresetId) || 'aurora',
      primaryColor: isValidHex(rawStyle.primaryColor) ? rawStyle.primaryColor : fallbackPrimary,
      secondaryColor: isValidHex(rawStyle.secondaryColor)
        ? rawStyle.secondaryColor
        : fallbackSecondary,
      accentColor: isValidHex(rawStyle.accentColor) ? rawStyle.accentColor : fallbackAccent,
      vignette: clamp(rawStyle.vignette, 0, 0.85, matchedTemplate.effects.vignette ?? 0.25),
      filmGrain: clamp(rawStyle.filmGrain, 0, 0.45, matchedTemplate.effects.filmGrain ?? 0.06),
      cameraFloat:
        typeof rawStyle.cameraFloat === 'boolean'
          ? rawStyle.cameraFloat
          : Boolean(matchedTemplate.effects.cameraFloat),
      textCardOpacity: clamp(
        rawStyle.textCardOpacity,
        0,
        0.75,
        matchedTemplate.effects.textCardOpacity ?? 0
      ),
      recommendedVoicePlaybackRate:
        rawStyle.recommendedVoicePlaybackRate != null
          ? clamp(rawStyle.recommendedVoicePlaybackRate, 0.7, 1.25, 1.0)
          : undefined,
      soundscapePresetId:
        rawStyle.soundscapePresetId && VALID_SOUNDSCAPES.has(String(rawStyle.soundscapePresetId))
          ? String(rawStyle.soundscapePresetId)
          : matchedTemplate.soundscapePresetId || null,
    };

    const rawCues = Array.isArray(parsed.cues) ? (parsed.cues as Record<string, unknown>[]) : [];
    const maxAudioSec =
      opts.audioDurationSec && opts.audioDurationSec > 0 ? opts.audioDurationSec : 3600;

    let sanitizedCues: AiDirectorCueDecision[] = [];
    let totalEmphasizedWords = 0;

    if (hasCues && !isAudioOnlyTranscribe) {
      // Map AI decisions back cleanly onto existing cues
      sanitizedCues = params.cues.map((origCue, idx) => {
        const aiCue =
          rawCues.find(
            (rc) =>
              (rc.cueId && String(rc.cueId) === origCue.id) ||
              Number(rc.index) === origCue.index
          ) ||
          rawCues[idx] ||
          {};

        let resolvedText = origCue.text;
        const rawFormatted =
          typeof aiCue.formattedText === 'string' ? aiCue.formattedText.trim() : '';
        if (opts.optimizeLineBreaks && rawFormatted) {
          const origWords = tokenizeWordsSimple(origCue.text).map(normalizeWordForCompare);
          const nextWords = tokenizeWordsSimple(rawFormatted).map(normalizeWordForCompare);
          if (
            origWords.length > 0 &&
            origWords.length === nextWords.length &&
            origWords.every((w, i) => w === nextWords[i])
          ) {
            resolvedText = rawFormatted;
          }
        }

        const words = tokenizeWordsSimple(resolvedText);
        const wordCount = words.length;
        const indicesSet = new Set<number>();

        if (opts.selectEmphasisWords) {
          if (Array.isArray(aiCue.emphasizedWordIndices)) {
            for (const val of aiCue.emphasizedWordIndices) {
              const wi = Math.round(Number(val));
              if (Number.isInteger(wi) && wi >= 0 && wi < wordCount) {
                indicesSet.add(wi);
              }
            }
          }
          // Fallback match by emphasizedWords text if indices came back empty
          if (indicesSet.size === 0 && Array.isArray(aiCue.emphasizedWords)) {
            const targetWords = aiCue.emphasizedWords
              .map((w) => normalizeWordForCompare(String(w)))
              .filter(Boolean);
            words.forEach((w, wi) => {
              if (targetWords.includes(normalizeWordForCompare(w))) {
                indicesSet.add(wi);
              }
            });
          }
        }

        const emphasizedWordIndices = Array.from(indicesSet).sort((a, b) => a - b);
        totalEmphasizedWords += emphasizedWordIndices.length;

        const wordEmphasisStyles = Array.isArray(aiCue.wordEmphasisStyles)
          ? aiCue.wordEmphasisStyles
              .map((ws) => {
                const item = ws as Record<string, unknown>;
                const wi = Math.round(Number(item.wordIndex));
                if (!Number.isInteger(wi) || wi < 0 || wi >= wordCount) return null;
                return {
                  wordIndex: wi,
                  style: VALID_EMPHASIS_STYLES.has(String(item.style))
                    ? (String(item.style) as EmphasisStyle)
                    : undefined,
                  color: isValidHex(item.color) ? item.color : undefined,
                  scale:
                    item.scale != null ? clamp(item.scale, 0.9, 1.5, 1.15) : undefined,
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null)
          : undefined;

        let nextStart = origCue.startSec;
        let nextEnd = origCue.endSec;
        if (
          shouldGenerateOrRefineTiming &&
          aiCue.startSec != null &&
          aiCue.endSec != null
        ) {
          const candS = Number(aiCue.startSec);
          const candE = Number(aiCue.endSec);
          if (Number.isFinite(candS) && Number.isFinite(candE) && candE > candS + 0.12) {
            nextStart = Math.max(0, Math.min(maxAudioSec - 0.15, candS));
            nextEnd = Math.max(nextStart + 0.15, Math.min(maxAudioSec, candE));
          }
        }

        return {
          cueId: origCue.id,
          index: origCue.index,
          startSec: Number(nextStart.toFixed(3)),
          endSec: Number(nextEnd.toFixed(3)),
          text: origCue.text,
          formattedText: resolvedText,
          emphasizedWordIndices,
          emphasizedWords: emphasizedWordIndices.map((i) => words[i]),
          wordEmphasisStyles,
          cueAnimationOverride:
            aiCue.cueAnimationOverride && VALID_ANIMATIONS.has(String(aiCue.cueAnimationOverride))
              ? (String(aiCue.cueAnimationOverride) as AnimationPresetId)
              : null,
          cueTransitionOverride:
            aiCue.cueTransitionOverride &&
            VALID_TRANSITIONS.has(String(aiCue.cueTransitionOverride))
              ? (String(aiCue.cueTransitionOverride) as TransitionPresetId)
              : null,
          cueScaleBoost:
            aiCue.cueScaleBoost != null
              ? clamp(aiCue.cueScaleBoost, 0.9, 1.35, 1.0)
              : null,
          emotionTag: typeof aiCue.emotionTag === 'string' ? aiCue.emotionTag.trim() : undefined,
        };
      });

      // Ensure monotonic ordering if timing refinement ran
      if (shouldGenerateOrRefineTiming) {
        let prevEnd = 0;
        sanitizedCues = sanitizedCues.map((c) => {
          const s = Math.max(prevEnd, c.startSec ?? prevEnd);
          const e = Math.max(s + 0.16, c.endSec ?? s + 0.8);
          prevEnd = e;
          return {
            ...c,
            startSec: Number(s.toFixed(3)),
            endSec: Number(e.toFixed(3)),
          };
        });
      }
    } else {
      // Audio-only transcription mode (or raw SRT without pre-parsed cues)
      let prevEnd = 0;
      sanitizedCues = rawCues
        .map((rc, idx) => {
          const textVal = String(rc.formattedText || rc.text || '').trim();
          if (!textVal) return null;
          const words = tokenizeWordsSimple(textVal);
          if (words.length === 0) return null;
          const start = Math.max(prevEnd, Number(rc.startSec) || prevEnd);
          const end = Math.max(start + 0.25, Number(rc.endSec) || start + 1.8);
          prevEnd = end;

          const indicesSet = new Set<number>();
          if (opts.selectEmphasisWords && Array.isArray(rc.emphasizedWordIndices)) {
            for (const val of rc.emphasizedWordIndices) {
              const wi = Math.round(Number(val));
              if (Number.isInteger(wi) && wi >= 0 && wi < words.length) {
                indicesSet.add(wi);
              }
            }
          }
          const emphasizedWordIndices = Array.from(indicesSet).sort((a, b) => a - b);
          totalEmphasizedWords += emphasizedWordIndices.length;

          return {
            index: idx + 1,
            startSec: Number(start.toFixed(3)),
            endSec: Number(end.toFixed(3)),
            text: textVal,
            formattedText: textVal,
            emphasizedWordIndices,
            emphasizedWords: emphasizedWordIndices.map((i) => words[i]),
            cueAnimationOverride:
              rc.cueAnimationOverride && VALID_ANIMATIONS.has(String(rc.cueAnimationOverride))
                ? (String(rc.cueAnimationOverride) as AnimationPresetId)
                : null,
            cueTransitionOverride:
              rc.cueTransitionOverride && VALID_TRANSITIONS.has(String(rc.cueTransitionOverride))
                ? (String(rc.cueTransitionOverride) as TransitionPresetId)
                : null,
            cueScaleBoost:
              rc.cueScaleBoost != null ? clamp(rc.cueScaleBoost, 0.9, 1.35, 1.0) : null,
            emotionTag: typeof rc.emotionTag === 'string' ? rc.emotionTag.trim() : undefined,
          } as AiDirectorCueDecision;
        })
        .filter((x): x is AiDirectorCueDecision => x !== null);
    }

    return {
      detectedGenre:
        typeof parsed.detectedGenre === 'string' && parsed.detectedGenre.trim()
          ? parsed.detectedGenre.trim()
          : 'Storytelling / Reels',
      moodLabel:
        typeof parsed.moodLabel === 'string' && parsed.moodLabel.trim()
          ? parsed.moodLabel.trim()
          : 'Sắc nét & Truyền cảm',
      reasoningSummary:
        typeof parsed.reasoningSummary === 'string' && parsed.reasoningSummary.trim()
          ? parsed.reasoningSummary.trim()
          : 'Đã hoàn tất phân tích phụ đề và âm thanh để tối ưu từ nhấn và phong cách hình ảnh.',
      styleDirection,
      cues: sanitizedCues,
      totalEmphasizedWords,
      generatedTranscriptFromAudio: isAudioOnlyTranscribe,
    };
  } catch (err) {
    throw mapGeminiError(err);
  } finally {
    for (const fileName of uploadedGeminiFileNames) {
      await ai.files.delete({ name: fileName }).catch(() => {});
    }
  }
}
