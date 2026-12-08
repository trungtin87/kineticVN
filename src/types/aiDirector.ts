import {
  AnimationPresetId,
  DynamicBgPresetId,
  EmphasisStyle,
  TransitionPresetId,
} from './studio';

export interface AiDirectorCueInput {
  id: string;
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface AiDirectorRequestOptions {
  selectEmphasisWords: boolean;
  applyVisualStyle: boolean;
  optimizeLineBreaks: boolean;
  transcribeOrRefineTiming: boolean;
  userPrompt?: string;
  moodPreset?: string;
  voicePlaybackRate?: number;
  audioDurationSec?: number;
  aspectRatio?: string;
  isDemoAudio?: boolean;
}

export interface AiWordEmphasisChoice {
  wordIndex: number;
  style?: EmphasisStyle;
  color?: string;
  scale?: number;
}

export interface AiDirectorCueDecision {
  cueId?: string;
  index: number;
  startSec?: number;
  endSec?: number;
  text?: string;
  formattedText?: string;
  emphasizedWordIndices: number[];
  emphasizedWords?: string[];
  wordEmphasisStyles?: AiWordEmphasisChoice[];
  cueAnimationOverride?: AnimationPresetId | null;
  cueTransitionOverride?: TransitionPresetId | null;
  cueScaleBoost?: number | null;
  emotionTag?: string;
}

export interface AiDirectorStyleDecision {
  templateId: string;
  emphasisColor: string;
  emphasisStyle: EmphasisStyle;
  emphasisScale: number;
  animationPreset: AnimationPresetId;
  transitionPreset: TransitionPresetId;
  inSpeed: number;
  staggerAmount: number;
  backgroundPresetId: DynamicBgPresetId;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  vignette: number;
  filmGrain: number;
  cameraFloat: boolean;
  textCardOpacity: number;
  recommendedVoicePlaybackRate?: number;
  soundscapePresetId?: string | null;
}

export interface AiDirectorResult {
  detectedGenre: string;
  moodLabel: string;
  reasoningSummary: string;
  styleDirection: AiDirectorStyleDecision;
  cues: AiDirectorCueDecision[];
  totalEmphasizedWords: number;
  generatedTranscriptFromAudio: boolean;
}
