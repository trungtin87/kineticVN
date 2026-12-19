import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Captions, Layers, Type, Wand2 } from 'lucide-react';
import { AiDirectorModal } from './components/AiDirectorModal';
import { DuongKeoCoGian } from './components/DuongKeoCoGian';
import { ExportModal } from './components/ExportModal';
import { ImportSrtModal } from './components/ImportSrtModal';
import { InspectorPanel } from './components/InspectorPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OfflineModeModal } from './components/OfflineModeModal';
import { PreviewStage } from './components/PreviewStage';
import { ProjectSettingsModal } from './components/ProjectSettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StyleTemplatesModal } from './components/StyleTemplatesModal';
import { TimelineDock } from './components/TimelineDock';
import { TopBar, InspectorTab } from './components/TopBar';
import { WasmTtsModal } from './components/WasmTtsModal';
import { useKichThuocPanel } from './hooks/useKichThuocPanel';
import { khoThoiGian } from './utils/khoThoiGian';
import { AiDirectorRequestOptions, AiDirectorResult } from './types/aiDirector';
import {
  AspectRatioId,
  BackgroundConfig,
  DEFAULT_DURATION_SETTINGS,
  EffectsConfig,
  MotionConfig,
  ProgressBarConfig,
  ProjectDurationSettings,
  SoundscapeConfig,
  StudioProject,
  SubtitleCue,
  TypographyConfig,
  WatermarkConfig,
  WordStyleOverride,
} from './types/studio';
import { preloadWatermarkImage, TIKTOK_SAFE_ZONE } from './engine/kineticRenderer';
import {
  loadLastEmphasisPreset,
  resolveEmphasisTemplate,
  saveLastEmphasisPreset,
} from './utils/emphasisPreset';
import {
  renderSoundscapeMixWavFile,
  SOUNDSCAPE_COMBOS,
} from './utils/soundscapeLibrary';
import {
  buildAudioEnvelope,
  buildWaveformPeaks,
  sampleAudioEnergy,
} from './utils/audioEnvelope';
import {
  createBlankProject,
  createDefaultProject,
  generateDemoAudioWavBlob,
} from './utils/demoProject';
import { ensureGoogleFontLoaded, onFontLoaded, preloadProjectFonts } from './utils/googleFonts';
import { useProjectHistory } from './hooks/useProjectHistory';
import { requestPersistentStorage } from './utils/offlineManager';
import {
  clearAutosaveSnapshot,
  CustomStyleTemplateRecord,
  deleteCustomTemplate,
  deleteSavedProject,
  exportProjectJsonBlob,
  getDefaultNewProjectTemplateId,
  listCustomTemplates,
  listSavedProjects,
  loadAutosaveSnapshot,
  parseProjectJsonText,
  renameSavedProject,
  saveAutosaveProjectMeta,
  saveCustomTemplate,
  SavedProjectRecord,
  saveNamedProject,
  saveOfflineMediaBlob,
  setDefaultNewProjectTemplateId,
} from './utils/projectStorage';
import {
  exportSrt,
  getAudioCueSyncInfo,
  mergeCues,
  parseSrt,
  parseWordTimestampsJson,
  rebalanceExistingCuesByPace,
  scaleCuesByFactor,
  shiftCuesOffset,
  splitAllCuesIntoSingleWordCues,
  splitCueAtTime,
  splitCueAtWordBoundary,
  splitCueIntoSingleWordCues,
  stretchCuesTempo,
  syncCuesWithAudio,
  tokenizeCueText,
} from './utils/srtParser';
import {
  extractSubtitlesFromStoryboardJson,
  isStoryboardJsonObject,
  StoryboardExtractionResult,
} from './utils/storyboardParser';
import { STYLE_TEMPLATES, StyleTemplate } from './utils/styleTemplates';

const RIGHT_PANEL_STORAGE_KEY = 'hoattu.rightPanelOpen.v1';

const DEFAULT_WATERMARK: WatermarkConfig = {
  enabled: false,
  imageDataUrl: null,
  name: null,
  position: 'top-right',
  scale: 0.12,
  opacity: 0.85,
  marginPx: 36,
};

const DEFAULT_PROGRESS_BAR: ProgressBarConfig = {
  enabled: false,
  position: 'bottom',
  style: 'glow',
  heightPx: 8,
  color: '#FF5A1F',
  trackColor: 'rgba(255,255,255,0.18)',
  opacity: 0.9,
};

const DEFAULT_SOUNDSCAPE: SoundscapeConfig = {
  enabled: false,
  presetId: null,
  layers: {},
};

function autoCoalesceKey(
  prefix: string,
  patch: Record<string, unknown>,
  explicit?: string
): string | undefined {
  if (explicit) return explicit;
  const keys = Object.keys(patch);
  if (keys.length === 1) {
    return `${prefix}:${keys[0]}`;
  }
  return undefined;
}

export default function App() {
  const {
    state: project,
    setState: setProject,
    resetHistory,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useProjectHistory<StudioProject>(() => createDefaultProject());

  const [selectedCueId, setSelectedCueId] = useState<string | null>('demo-1');
  const [activeTab, setActiveTab] = useState<InspectorTab>('subtitles');
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem(RIGHT_PANEL_STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [quickEmphasizeMode, setQuickEmphasizeMode] = useState(true);
  const [subtitleQuery, setSubtitleQuery] = useState('');
  const [autosaveStatus, setAutosaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [savedProjects, setSavedProjects] = useState<SavedProjectRecord[]>([]);
  const [customTemplates, setCustomTemplates] = useState<CustomStyleTemplateRecord[]>([]);
  const [defaultNewTemplateId, setDefaultNewTemplateIdState] = useState<string | null>(() =>
    getDefaultNewProjectTemplateId()
  );

  const [currentTimeSec, setCurrentTimeSec] = useState(0.95);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(true);
  const [isMuted, setIsMuted] = useState(false);

  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioName, setAudioName] = useState<string | null>(null);
  const [audioDurationSec, setAudioDurationSec] = useState(15.6);
  const [audioEnvelope, setAudioEnvelope] = useState<Float32Array | null>(null);
  const [waveformPeaks, setWaveformPeaks] = useState<Float32Array | null>(null);

  const [bgVideoFile, setBgVideoFile] = useState<File | null>(null);
  const [bgVideoName, setBgVideoName] = useState<string | null>(null);
  const [bgVideoEl, setBgVideoEl] = useState<HTMLVideoElement | null>(null);
  const [bgVideoEl2, setBgVideoEl2] = useState<HTMLVideoElement | null>(null);
  const [bgVideoDurationSec, setBgVideoDurationSec] = useState(0);

  const [bgAudioFile, setBgAudioFile] = useState<File | null>(null);
  const [bgAudioName, setBgAudioName] = useState<string | null>(null);
  const [hasCustomBgAudio, setHasCustomBgAudio] = useState(false);
  const [isPreviewingSoundscape, setIsPreviewingSoundscape] = useState(false);
  const [sharedEmphasisPreset, setSharedEmphasisPreset] = useState<WordStyleOverride | null>(() =>
    loadLastEmphasisPreset()
  );

  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [aiDirectorOpen, setAiDirectorOpen] = useState(false);
  const [wasmTtsOpen, setWasmTtsOpen] = useState(false);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSafeGuides, setShowSafeGuides] = useState(true);
  const [justSyncedAudio, setJustSyncedAudio] = useState(false);
  const [fontsTick, setFontsTick] = useState(0);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const bgAudioElRef = useRef<HTMLAudioElement | null>(null);
  const bgAudioUrlRef = useRef<string | null>(null);
  const userUploadedBgAudioRef = useRef(false);
  const isPreviewingSoundscapeRef = useRef(false);
  const videoUrlRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const autosaveReadyRef = useRef(false);
  const syncBadgeTimerRef = useRef<number | null>(null);
  const voicePlaybackRateRef = useRef(1);
  const lastUiTimePushRef = useRef(0);
  const hasRequestedPersistRef = useRef(false);
  const lastPersistedVoiceRef = useRef<Blob | null | undefined>(undefined);
  const lastPersistedBgVideoRef = useRef<File | null | undefined>(undefined);
  const lastPersistedBgAudioRef = useRef<File | null | undefined>(undefined);

  const ensurePersistOnce = useCallback(() => {
    if (hasRequestedPersistRef.current) return;
    hasRequestedPersistRef.current = true;
    requestPersistentStorage().catch(() => {});
  }, []);

  const [rongPhai, datRongPhai, datLaiRongPhai] = useKichThuocPanel(
    'kinetic.rongPhai.v1',
    368,
    280,
    560
  );
  const [caoTimeline, datCaoTimeline, datLaiCaoTimeline] = useKichThuocPanel(
    'kinetic.caoTimeline.v1',
    160,
    112,
    340
  );

  useEffect(() => {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--rong-phai', `${rongPhai}px`);
    rootStyle.setProperty('--cao-timeline', `${caoTimeline}px`);
  }, [rongPhai, caoTimeline]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    if (mq.addEventListener) {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(RIGHT_PANEL_STORAGE_KEY, rightPanelOpen ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [rightPanelOpen]);

  const isMobileNow = () =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : isMobileViewport;

  const openPanelTab = useCallback((tab: InspectorTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setMobileDrawerOpen(true);
    } else {
      setRightPanelOpen(true);
    }
  }, []);

  const openSubtitlesPanel = useCallback(() => {
    setActiveTab('subtitles');
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setMobileDrawerOpen(true);
    } else {
      setRightPanelOpen(true);
    }
  }, []);

  const toggleRightPanel = useCallback(() => {
    if (isMobileNow()) {
      setMobileDrawerOpen((v) => !v);
    } else {
      setRightPanelOpen((v) => !v);
    }
  }, [isMobileViewport]);

  useEffect(() => {
    isPreviewingSoundscapeRef.current = isPreviewingSoundscape;
  }, [isPreviewingSoundscape]);

  const loadAudioBlob = useCallback(async (blob: Blob, name: string | null) => {
    setAudioBlob(blob);
    setAudioName(name);

    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
    }
    const url = URL.createObjectURL(blob);
    audioUrlRef.current = url;

    if (audioElRef.current) {
      const el = audioElRef.current as HTMLAudioElement & {
        webkitPreservesPitch?: boolean;
        mozPreservesPitch?: boolean;
      };
      const rate = voicePlaybackRateRef.current;
      el.src = url;
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
      el.preservesPitch = true;
      el.webkitPreservesPitch = true;
      el.mozPreservesPitch = true;
      el.load();
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const arrayBuf = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const envelope = buildAudioEnvelope(decoded, 60);
      const peaks = buildWaveformPeaks(decoded, 650);
      setAudioDurationSec(decoded.duration);
      setAudioEnvelope(envelope);
      setWaveformPeaks(peaks);
      await ctx.close();
      return { durationSec: decoded.duration, envelope };
    } catch {
      // Fallback duration if browser cannot decode exotic codec in WebAudio
      return null;
    }
  }, []);

  const attachBgVideoFile = useCallback((file: File, displayName?: string) => {
    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    const url = URL.createObjectURL(file);
    videoUrlRef.current = url;

    const makeVideoEl = () => {
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      v.loop = false;
      v.playsInline = true;
      v.preload = 'auto';
      v.crossOrigin = 'anonymous';
      v.load();
      return v;
    };

    const vid1 = makeVideoEl();
    const vid2 = makeVideoEl();
    vid1.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(vid1.duration) && vid1.duration > 0) {
        setBgVideoDurationSec(vid1.duration);
      }
    });

    setBgVideoFile(file);
    setBgVideoName(displayName || file.name);
    setBgVideoEl(vid1);
    setBgVideoEl2(vid2);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      const [snap, projectsList, templatesList] = await Promise.all([
        loadAutosaveSnapshot(),
        listSavedProjects(),
        listCustomTemplates(),
      ]);
      if (cancelled) return;

      setSavedProjects(projectsList);
      setCustomTemplates(templatesList);
      setDefaultNewTemplateIdState(getDefaultNewProjectTemplateId());

      if (snap) {
        resetHistory(snap.project);
        setSelectedCueId(snap.project.cues[0]?.id ?? null);
        if (snap.project.watermark?.imageDataUrl) {
          preloadWatermarkImage(snap.project.watermark.imageDataUrl);
        }
        const isBlankAutoProject =
          snap.project.cues.length === 0 &&
          !snap.audioBlob &&
          snap.project.durationSettings?.timingMode === 'auto_by_cues';
        if (snap.audioBlob) {
          lastPersistedVoiceRef.current = snap.audioBlob;
          await loadAudioBlob(snap.audioBlob, snap.audioName ?? null);
        } else if (isBlankAutoProject) {
          lastPersistedVoiceRef.current = null;
          setAudioBlob(null);
          setAudioName(null);
          setAudioDurationSec(0);
          setAudioEnvelope(null);
          setWaveformPeaks(null);
        } else {
          lastPersistedVoiceRef.current = null;
          await loadAudioBlob(generateDemoAudioWavBlob(15.6), null);
        }

        if (!cancelled && snap.bgVideoBlob) {
          const restoredName = snap.bgVideoName || 'background-video.mp4';
          const restoredVideoFile = new File([snap.bgVideoBlob], restoredName, {
            type: snap.bgVideoBlob.type || 'video/mp4',
          });
          lastPersistedBgVideoRef.current = restoredVideoFile;
          attachBgVideoFile(restoredVideoFile, restoredName);
        } else if (!cancelled) {
          lastPersistedBgVideoRef.current = null;
        }

        if (!cancelled && snap.hasCustomBgAudio && snap.bgAudioBlob) {
          const restoredAudioName = snap.bgAudioName || 'background-audio.mp3';
          const restoredBgAudioFile = new File([snap.bgAudioBlob], restoredAudioName, {
            type: snap.bgAudioBlob.type || 'audio/mpeg',
          });
          lastPersistedBgAudioRef.current = restoredBgAudioFile;
          userUploadedBgAudioRef.current = true;
          setHasCustomBgAudio(true);
          if (bgAudioUrlRef.current) URL.revokeObjectURL(bgAudioUrlRef.current);
          const bgUrl = URL.createObjectURL(restoredBgAudioFile);
          bgAudioUrlRef.current = bgUrl;
          if (bgAudioElRef.current) {
            bgAudioElRef.current.src = bgUrl;
            bgAudioElRef.current.load();
          }
          setBgAudioFile(restoredBgAudioFile);
          setBgAudioName(restoredAudioName);
        } else if (!cancelled) {
          lastPersistedBgAudioRef.current = null;
        }

        if (!cancelled) {
          setAutosaveStatus('saved');
        }
      } else {
        await loadAudioBlob(generateDemoAudioWavBlob(15.6), null);
      }

      if (!cancelled) {
        autosaveReadyRef.current = true;
      }
    };

    init();

    document.fonts.ready.then(() => {
      setFontsTick((t) => t + 1);
    });

    const unsubFont = onFontLoaded(() => {
      setFontsTick((t) => t + 1);
    });

    return () => {
      cancelled = true;
      unsubFont();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      if (bgAudioUrlRef.current) URL.revokeObjectURL(bgAudioUrlRef.current);
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    };
  }, [attachBgVideoFile, loadAudioBlob, resetHistory]);

  // Fast metadata-only autosave (keeps binary media in separate IndexedDB store)
  useEffect(() => {
    if (!autosaveReadyRef.current) return;
    setAutosaveStatus('saving');
    const timer = window.setTimeout(async () => {
      await saveAutosaveProjectMeta({
        project,
        audioName,
        bgVideoName,
        bgAudioName: hasCustomBgAudio ? bgAudioName : null,
        hasCustomBgAudio,
        savedAt: Date.now(),
      });
      setAutosaveStatus('saved');
    }, 500);
    return () => window.clearTimeout(timer);
  }, [project, audioName, bgVideoName, bgAudioName, hasCustomBgAudio]);

  // Persist user-uploaded voice audio separately only when changed
  useEffect(() => {
    if (!autosaveReadyRef.current) return;
    const nextBlob = audioName && audioBlob ? audioBlob : null;
    if (lastPersistedVoiceRef.current === nextBlob) return;
    lastPersistedVoiceRef.current = nextBlob;
    saveOfflineMediaBlob('voice_audio', nextBlob, nextBlob ? audioName : null);
  }, [audioBlob, audioName]);

  // Persist background video separately only when changed
  useEffect(() => {
    if (!autosaveReadyRef.current) return;
    const nextFile = bgVideoFile ?? null;
    if (lastPersistedBgVideoRef.current === nextFile) return;
    lastPersistedBgVideoRef.current = nextFile;
    saveOfflineMediaBlob('bg_video', nextFile, nextFile ? bgVideoName || nextFile.name : null);
  }, [bgVideoFile, bgVideoName]);

  // Persist custom background audio separately (skip synthesized soundscape WAVs)
  useEffect(() => {
    if (!autosaveReadyRef.current) return;
    const nextFile = hasCustomBgAudio && bgAudioFile ? bgAudioFile : null;
    if (lastPersistedBgAudioRef.current === nextFile) return;
    lastPersistedBgAudioRef.current = nextFile;
    saveOfflineMediaBlob('bg_audio', nextFile, nextFile ? bgAudioName || nextFile.name : null);
  }, [hasCustomBgAudio, bgAudioFile, bgAudioName]);

  useEffect(() => {
    const fontsToLoad: (string | null | undefined)[] = [project.typography.fontFamily];
    for (const cue of project.cues) {
      if (cue.customFont) fontsToLoad.push(cue.customFont);
      for (const ws of Object.values(cue.wordStyles)) {
        if (ws?.fontFamily) fontsToLoad.push(ws.fontFamily);
      }
    }
    preloadProjectFonts(fontsToLoad).then(() => {
      setFontsTick((t) => t + 1);
    });
  }, [project.typography.fontFamily, project.cues]);

  const hasCustomVoiceAudio = Boolean(audioName);
  const durationSettings = useMemo<ProjectDurationSettings>(
    () => ({
      ...DEFAULT_DURATION_SETTINGS,
      ...project.durationSettings,
    }),
    [project.durationSettings]
  );

  const isDemoAudioMutedBySettings =
    !hasCustomVoiceAudio &&
    durationSettings.timingMode !== 'fit_voice_audio' &&
    durationSettings.muteDemoAudioOnCustomCues;

  const isVoiceAudioActive = hasCustomVoiceAudio || !isDemoAudioMutedBySettings;

  const voicePlaybackRate = Math.max(
    0.5,
    Math.min(1.5, project.background.voicePlaybackRate ?? 1)
  );
  voicePlaybackRateRef.current = voicePlaybackRate;
  const effectiveAudioDurationSec = useMemo(
    () => audioDurationSec / voicePlaybackRate,
    [audioDurationSec, voicePlaybackRate]
  );

  const totalDurationSec = useMemo(() => {
    const lastCue = project.cues.reduce((max, c) => Math.max(max, c.endSec), 0);
    if (durationSettings.timingMode === 'fixed_seconds') {
      return Math.max(2, durationSettings.fixedDurationSec || 60);
    }
    if (durationSettings.timingMode === 'fit_voice_audio') {
      return Math.max(
        2,
        effectiveAudioDurationSec,
        lastCue + durationSettings.endPaddingSec
      );
    }
    return Math.max(2, lastCue + durationSettings.endPaddingSec);
  }, [durationSettings, effectiveAudioDurationSec, project.cues]);

  useEffect(() => {
    const el = audioElRef.current as
      | (HTMLAudioElement & {
          webkitPreservesPitch?: boolean;
          mozPreservesPitch?: boolean;
        })
      | null;
    if (el) {
      const shouldMute = isMuted || !isVoiceAudioActive;
      el.muted = shouldMute;
      el.volume = shouldMute
        ? 0
        : Math.max(0, Math.min(1, project.background.voiceVolume));
      if (!isVoiceAudioActive && !el.paused) {
        el.pause();
      }
      el.defaultPlaybackRate = voicePlaybackRate;
      if (Math.abs(el.playbackRate - voicePlaybackRate) > 0.001) {
        el.playbackRate = voicePlaybackRate;
      }
      el.preservesPitch = true;
      el.webkitPreservesPitch = true;
      el.mozPreservesPitch = true;
    }
  }, [isMuted, isVoiceAudioActive, project.background.voiceVolume, voicePlaybackRate]);

  const computeBgLoopFrame = useCallback(
    (t: number) => {
      if (!bgVideoEl || bgVideoDurationSec <= 0.1) {
        return {
          primary: bgVideoEl,
          secondary: null as HTMLVideoElement | null,
          blendAlpha: 0,
          primaryTime: 0,
          secondaryTime: 0,
          isReverse: false,
        };
      }

      const rate = Math.max(0.5, Math.min(1.5, project.background.videoPlaybackRate || 1));
      const mode = project.background.videoLoopMode;
      const effD = bgVideoDurationSec / rate;

      if (mode === 'crossfade' && bgVideoDurationSec > 0.6 && bgVideoEl2) {
        const fadeDur = Math.max(0.25, Math.min(project.background.videoCrossfadeSec, effD * 0.4));
        const period = Math.max(0.25, effD - fadeDur);
        const k = Math.floor(t / period);
        const local = t - k * period;

        const currEl = k % 2 === 0 ? bgVideoEl : bgVideoEl2;
        const prevEl = k % 2 === 0 ? bgVideoEl2 : bgVideoEl;
        const currSrcTime = Math.min(bgVideoDurationSec - 0.02, local * rate);

        if (k >= 1 && local < fadeDur) {
          const prevSrcTime = Math.min(bgVideoDurationSec - 0.02, (period + local) * rate);
          const u = Math.max(0, Math.min(1, local / fadeDur));
          const smooth = u * u * (3 - 2 * u);
          return {
            primary: prevEl,
            secondary: currEl,
            blendAlpha: smooth,
            primaryTime: prevSrcTime,
            secondaryTime: currSrcTime,
            isReverse: false,
          };
        }

        return {
          primary: currEl,
          secondary: null,
          blendAlpha: 0,
          primaryTime: currSrcTime,
          secondaryTime: 0,
          isReverse: false,
        };
      }

      if (mode === 'pingpong' && bgVideoDurationSec > 0.2) {
        const period = effD * 2;
        const mod = t % period;
        if (mod <= effD) {
          return {
            primary: bgVideoEl,
            secondary: null,
            blendAlpha: 0,
            primaryTime: Math.min(bgVideoDurationSec - 0.02, mod * rate),
            secondaryTime: 0,
            isReverse: false,
          };
        }
        return {
          primary: bgVideoEl,
          secondary: null,
          blendAlpha: 0,
          primaryTime: Math.max(0, (period - mod) * rate),
          secondaryTime: 0,
          isReverse: true,
        };
      }

      return {
        primary: bgVideoEl,
        secondary: null,
        blendAlpha: 0,
        primaryTime: (t % effD) * rate,
        secondaryTime: 0,
        isReverse: false,
      };
    },
    [
      bgVideoEl,
      bgVideoEl2,
      bgVideoDurationSec,
      project.background.videoPlaybackRate,
      project.background.videoLoopMode,
      project.background.videoCrossfadeSec,
    ]
  );

  const syncBgVideosAtTime = useCallback(
    (t: number, playing: boolean) => {
      if (!bgVideoEl || bgVideoDurationSec <= 0.1) return;
      const rate = Math.max(0.5, Math.min(1.5, project.background.videoPlaybackRate || 1));
      const state = computeBgLoopFrame(t);
      const bgVol = Math.max(0, Math.min(1, project.background.bgAudioVolume));
      const useVideoAudio =
        project.background.mode === 'video' &&
        project.background.bgAudioSource === 'video' &&
        !isMuted &&
        bgVol > 0.005;

      if (!playing) {
        bgVideoEl.muted = true;
        bgVideoEl.pause();
        if (bgVideoEl2) {
          bgVideoEl2.muted = true;
          bgVideoEl2.pause();
        }
        if (state.primary) {
          state.primary.currentTime = state.primaryTime;
        }
        if (state.secondary) {
          state.secondary.currentTime = state.secondaryTime;
        }
        return;
      }

      if (state.isReverse && state.primary) {
        // Browser HTMLVideoElement cannot play backwards natively; step cleanly during reverse half
        state.primary.muted = true;
        state.primary.pause();
        state.primary.currentTime = state.primaryTime;
        if (bgVideoEl2) bgVideoEl2.muted = true;
        return;
      }

      if (state.primary) {
        state.primary.playbackRate = rate;
        if (useVideoAudio) {
          state.primary.muted = false;
          state.primary.volume = state.secondary
            ? Math.max(0, Math.min(1, bgVol * (1 - state.blendAlpha)))
            : bgVol;
        } else {
          state.primary.muted = true;
        }
        if (Math.abs(state.primary.currentTime - state.primaryTime) > 0.25) {
          state.primary.currentTime = state.primaryTime;
        }
        if (state.primary.paused) {
          state.primary.play().catch(() => {});
        }
      }

      if (state.secondary) {
        state.secondary.playbackRate = rate;
        if (useVideoAudio) {
          state.secondary.muted = false;
          state.secondary.volume = Math.max(0, Math.min(1, bgVol * state.blendAlpha));
        } else {
          state.secondary.muted = true;
        }
        if (Math.abs(state.secondary.currentTime - state.secondaryTime) > 0.25) {
          state.secondary.currentTime = state.secondaryTime;
        }
        if (state.secondary.paused) {
          state.secondary.play().catch(() => {});
        }
      } else {
        // Park the idle video at 0 so next loop transition starts cleanly with zero seek lag
        const idle = state.primary === bgVideoEl ? bgVideoEl2 : bgVideoEl;
        if (idle) {
          idle.muted = true;
          if (!idle.paused) idle.pause();
          if (Math.abs(idle.currentTime) > 0.05) {
            idle.currentTime = 0;
          }
        }
      }
    },
    [
      bgVideoEl,
      bgVideoEl2,
      bgVideoDurationSec,
      project.background.videoPlaybackRate,
      project.background.mode,
      project.background.bgAudioSource,
      project.background.bgAudioVolume,
      isMuted,
      computeBgLoopFrame,
    ]
  );

  const syncBgAudioAtTime = useCallback(
    (t: number, playing: boolean) => {
      const bgAudio = bgAudioElRef.current;
      if (!bgAudio) return;

      const isCustomActive =
        project.background.mode !== 'transparent' &&
        (project.background.mode !== 'video' || project.background.bgAudioSource === 'custom') &&
        Boolean(bgAudioFile);
      const bgVol = Math.max(0, Math.min(1, project.background.bgAudioVolume));
      const standalonePreview = !playing && isPreviewingSoundscapeRef.current;

      bgAudio.muted = isMuted || !isCustomActive || bgVol <= 0.005;
      bgAudio.volume = isCustomActive && !isMuted ? bgVol : 0;

      if (!isCustomActive || bgVol <= 0.005) {
        if (!bgAudio.paused) bgAudio.pause();
        return;
      }

      if (!playing) {
        if (standalonePreview) {
          if (bgAudio.paused) {
            bgAudio.play().catch(() => {});
          }
          return;
        }
        if (!bgAudio.paused) bgAudio.pause();
        if (Number.isFinite(bgAudio.duration) && bgAudio.duration > 0.05) {
          bgAudio.currentTime = t % bgAudio.duration;
        }
        return;
      }

      if (Number.isFinite(bgAudio.duration) && bgAudio.duration > 0.05) {
        const target = t % bgAudio.duration;
        if (Math.abs(bgAudio.currentTime - target) > 0.25) {
          bgAudio.currentTime = target;
        }
      }
      if (bgAudio.paused) {
        bgAudio.play().catch(() => {});
      }
    },
    [
      bgAudioFile,
      isMuted,
      project.background.mode,
      project.background.bgAudioSource,
      project.background.bgAudioVolume,
    ]
  );

  useEffect(() => {
    const tNow = khoThoiGian.lay();
    syncBgVideosAtTime(tNow, isPlaying);
    syncBgAudioAtTime(tNow, isPlaying);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isMuted,
    project.background.mode,
    project.background.bgAudioSource,
    project.background.bgAudioVolume,
    bgAudioFile,
    isPreviewingSoundscape,
  ]);

  // Synthesize seamless multi-layer ambient WAV when Soundscape mixer changes
  const soundscapeSerialized = JSON.stringify(project.soundscape ?? DEFAULT_SOUNDSCAPE);
  useEffect(() => {
    const sc = project.soundscape;
    const hasActiveLayers =
      Boolean(sc?.enabled) &&
      Object.values(sc?.layers || {}).some((v) => v > 0.01);

    if (!hasActiveLayers) {
      if (!userUploadedBgAudioRef.current && bgAudioFile) {
        if (bgAudioElRef.current) {
          bgAudioElRef.current.pause();
          bgAudioElRef.current.removeAttribute('src');
          bgAudioElRef.current.load();
        }
        if (bgAudioUrlRef.current) {
          URL.revokeObjectURL(bgAudioUrlRef.current);
          bgAudioUrlRef.current = null;
        }
        setBgAudioFile(null);
        setBgAudioName(null);
        setIsPreviewingSoundscape(false);
      }
      return;
    }

    const timer = window.setTimeout(() => {
      const comboName = sc?.presetId
        ? SOUNDSCAPE_COMBOS.find((c) => c.id === sc.presetId)?.name
        : null;
      const activeCount = Object.values(sc!.layers).filter((v) => v > 0.01).length;
      const label = comboName || `Phối âm Thiên nhiên (${activeCount} lớp)`;
      const wavFile = renderSoundscapeMixWavFile(sc!.layers, comboName || 'hoattu_soundscape');
      if (!wavFile) return;

      userUploadedBgAudioRef.current = false;
      setHasCustomBgAudio(false);
      if (bgAudioUrlRef.current) URL.revokeObjectURL(bgAudioUrlRef.current);
      const url = URL.createObjectURL(wavFile);
      bgAudioUrlRef.current = url;

      if (bgAudioElRef.current) {
        bgAudioElRef.current.src = url;
        bgAudioElRef.current.load();
        if (isPreviewingSoundscapeRef.current || isPlaying) {
          bgAudioElRef.current.play().catch(() => {});
        }
      }
      setBgAudioFile(wavFile);
      setBgAudioName(label);
    }, 160);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soundscapeSerialized]);

  const seekTo = useCallback(
    (nextTime: number) => {
      const clamped = Math.max(0, Math.min(totalDurationSec, nextTime));
      khoThoiGian.dat(clamped);
      setCurrentTimeSec(clamped);
      lastUiTimePushRef.current = performance.now();
      if (audioElRef.current && isVoiceAudioActive && clamped < effectiveAudioDurationSec) {
        audioElRef.current.currentTime = Math.min(
          audioDurationSec,
          clamped * voicePlaybackRate
        );
      }
      syncBgVideosAtTime(clamped, isPlaying);
      syncBgAudioAtTime(clamped, isPlaying);
    },
    [
      totalDurationSec,
      isVoiceAudioActive,
      effectiveAudioDurationSec,
      audioDurationSec,
      voicePlaybackRate,
      isPlaying,
      syncBgVideosAtTime,
      syncBgAudioAtTime,
    ]
  );

  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      setCurrentTimeSec(khoThoiGian.lay());
      audioElRef.current?.pause();
      if (!isPreviewingSoundscapeRef.current) {
        bgAudioElRef.current?.pause();
      }
      if (bgVideoEl) {
        bgVideoEl.muted = true;
        bgVideoEl.pause();
      }
      if (bgVideoEl2) {
        bgVideoEl2.muted = true;
        bgVideoEl2.pause();
      }
      return;
    }

    if (isPreviewingSoundscapeRef.current) {
      setIsPreviewingSoundscape(false);
    }

    const startT = khoThoiGian.lay();
    const audio = audioElRef.current as
      | (HTMLAudioElement & {
          webkitPreservesPitch?: boolean;
          mozPreservesPitch?: boolean;
        })
      | null;
    if (audio && isVoiceAudioActive && startT < effectiveAudioDurationSec) {
      audio.playbackRate = voicePlaybackRate;
      audio.preservesPitch = true;
      audio.webkitPreservesPitch = true;
      audio.mozPreservesPitch = true;
      audio.currentTime = Math.min(audioDurationSec, startT * voicePlaybackRate);
      audio.play().catch(() => {});
    }
    syncBgVideosAtTime(startT, true);
    syncBgAudioAtTime(startT, true);

    lastFrameTsRef.current = performance.now();
    lastUiTimePushRef.current = lastFrameTsRef.current;

    const tick = (now: number) => {
      const dt = (now - lastFrameTsRef.current) / 1000;
      lastFrameTsRef.current = now;

      let next = khoThoiGian.lay() + dt;
      if (
        audio &&
        isVoiceAudioActive &&
        !audio.paused &&
        !audio.ended &&
        next < effectiveAudioDurationSec
      ) {
        next = audio.currentTime / voicePlaybackRate;
      }

      if (next >= totalDurationSec) {
        if (isLooping) {
          if (audio && isVoiceAudioActive) {
            audio.playbackRate = voicePlaybackRate;
            audio.currentTime = 0;
            audio.play().catch(() => {});
          }
          next = 0;
          khoThoiGian.dat(0);
          setCurrentTimeSec(0);
          lastUiTimePushRef.current = now;
          syncBgVideosAtTime(0, true);
          syncBgAudioAtTime(0, true);
        } else {
          khoThoiGian.dat(totalDurationSec);
          setCurrentTimeSec(totalDurationSec);
          setIsPlaying(false);
          return;
        }
      } else {
        khoThoiGian.dat(next);
        if (now - lastUiTimePushRef.current >= 120) {
          lastUiTimePushRef.current = now;
          setCurrentTimeSec(next);
        }
        syncBgVideosAtTime(next, true);
        syncBgAudioAtTime(next, true);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isPlaying,
    isLooping,
    isVoiceAudioActive,
    totalDurationSec,
    effectiveAudioDurationSec,
    audioDurationSec,
    voicePlaybackRate,
    syncBgVideosAtTime,
    syncBgAudioAtTime,
  ]);

  // Keyboard shortcuts effect is mounted below after action handlers are defined.

  const resolveTimingModeOnCueImport = useCallback(
    (prev?: ProjectDurationSettings): ProjectDurationSettings => {
      const merged = { ...DEFAULT_DURATION_SETTINGS, ...prev };
      if (hasCustomVoiceAudio && merged.timingMode === 'auto_by_cues') {
        return { ...merged, timingMode: 'fit_voice_audio' };
      }
      if (!hasCustomVoiceAudio && merged.timingMode === 'fit_voice_audio') {
        return { ...merged, timingMode: 'auto_by_cues' };
      }
      return merged;
    },
    [hasCustomVoiceAudio]
  );

  const handleUploadSrtFile = async (file: File) => {
    const text = await file.text();
    const tpl = resolveEmphasisTemplate(sharedEmphasisPreset, project.typography);
    const parsed = parseSrt(text, tpl);
    if (parsed.length > 0) {
      setProject((p) => ({
        ...p,
        cues: parsed,
        durationSettings: resolveTimingModeOnCueImport(p.durationSettings),
      }));
      setSelectedCueId(parsed[0].id);
      seekTo(parsed[0].startSec + 0.05);
      openSubtitlesPanel();
    }
  };

  const handleImportSrtText = (srtText: string) => {
    const tpl = resolveEmphasisTemplate(sharedEmphasisPreset, project.typography);
    const parsed = parseSrt(srtText, tpl);
    if (parsed.length > 0) {
      setProject((p) => ({
        ...p,
        cues: parsed,
        durationSettings: resolveTimingModeOnCueImport(p.durationSettings),
      }));
      setSelectedCueId(parsed[0].id);
      seekTo(parsed[0].startSec + 0.05);
      openSubtitlesPanel();
    }
  };

  const handleImportCues = (parsed: SubtitleCue[]) => {
    if (parsed.length > 0) {
      setProject((p) => ({
        ...p,
        cues: parsed,
        durationSettings: resolveTimingModeOnCueImport(p.durationSettings),
      }));
      setSelectedCueId(parsed[0].id);
      seekTo(parsed[0].startSec + 0.05);
      openSubtitlesPanel();
    }
  };

  const handleImportWordJson = (jsonText: string) => {
    const parsedJson = JSON.parse(jsonText);
    if (isStoryboardJsonObject(parsedJson)) {
      const tpl = resolveEmphasisTemplate(sharedEmphasisPreset, project.typography);
      const sbResult = extractSubtitlesFromStoryboardJson(parsedJson, {
        emphasisTemplate: tpl,
      });
      if (sbResult.cues.length > 0) {
        handleImportStoryboard(sbResult, true);
      }
      return;
    }
    const parsed = parseWordTimestampsJson(jsonText);
    if (parsed.length > 0) {
      setProject((p) => ({
        ...p,
        cues: parsed,
        durationSettings: resolveTimingModeOnCueImport(p.durationSettings),
      }));
      setSelectedCueId(parsed[0].id);
      seekTo(parsed[0].startSec + 0.05);
      openSubtitlesPanel();
    }
  };

  const handleImportStoryboard = (
    result: StoryboardExtractionResult,
    syncProjectMeta: boolean
  ) => {
    if (result.cues.length === 0) return;
    setProject((p) => ({
      ...p,
      name: syncProjectMeta && result.summary.title ? result.summary.title : p.name,
      aspectRatio: syncProjectMeta ? result.summary.recommendedAspectRatio : p.aspectRatio,
      cues: result.cues,
      durationSettings: resolveTimingModeOnCueImport(p.durationSettings),
    }));
    setSelectedCueId(result.cues[0].id);
    seekTo(result.cues[0].startSec + 0.05);
    openSubtitlesPanel();
  };

  const handleUploadAudioFile = useCallback(
    async (file: File) => {
      setIsPlaying(false);
      ensurePersistOnce();
      setProject((p) => ({
        ...p,
        durationSettings: {
          ...DEFAULT_DURATION_SETTINGS,
          ...p.durationSettings,
          timingMode: 'fit_voice_audio',
        },
      }));
      const decoded = await loadAudioBlob(file, file.name);
      if (decoded && decoded.durationSec > 0.5) {
        const rate = voicePlaybackRateRef.current;
        const effectiveDur = decoded.durationSec / rate;
        setProject((p) => {
          if (p.cues.length === 0) return p;
          const synced = syncCuesWithAudio(p.cues, effectiveDur, decoded.envelope, rate);
          return {
            ...p,
            cues: synced,
            durationSettings: {
              ...DEFAULT_DURATION_SETTINGS,
              ...p.durationSettings,
              timingMode: 'fit_voice_audio',
            },
          };
        });
        openSubtitlesPanel();
        if (syncBadgeTimerRef.current) window.clearTimeout(syncBadgeTimerRef.current);
        setJustSyncedAudio(true);
        syncBadgeTimerRef.current = window.setTimeout(() => {
          setJustSyncedAudio(false);
        }, 2400);
      }
    },
    [ensurePersistOnce, loadAudioBlob, openSubtitlesPanel, setProject]
  );

  const handleApplyWasmTtsAudio = (
    wavFile: File,
    displayName: string,
    syncedCues: SubtitleCue[],
    nextVoiceRate: number,
    _switchToFitAudioMode?: boolean
  ) => {
    setIsPlaying(false);
    ensurePersistOnce();
    voicePlaybackRateRef.current = nextVoiceRate;
    loadAudioBlob(wavFile, displayName);
    setProject((p) => ({
      ...p,
      cues: syncedCues,
      background: {
        ...p.background,
        voicePlaybackRate: nextVoiceRate,
      },
      durationSettings: {
        ...DEFAULT_DURATION_SETTINGS,
        ...p.durationSettings,
        timingMode: 'fit_voice_audio',
      },
    }));
    if (syncedCues[0]) {
      setSelectedCueId(syncedCues[0].id);
      khoThoiGian.dat(syncedCues[0].startSec + 0.05);
      setCurrentTimeSec(syncedCues[0].startSec + 0.05);
    }
    openSubtitlesPanel();
    if (syncBadgeTimerRef.current) window.clearTimeout(syncBadgeTimerRef.current);
    setJustSyncedAudio(true);
    syncBadgeTimerRef.current = window.setTimeout(() => {
      setJustSyncedAudio(false);
    }, 2400);
  };

  const handleUploadBgVideo = (file: File) => {
    ensurePersistOnce();
    attachBgVideoFile(file, file.name);
    setProject((p) => ({
      ...p,
      background: { ...p.background, mode: 'video', videoLoop: true },
    }));
  };

  const handleClearBgVideo = () => {
    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    videoUrlRef.current = null;
    bgVideoEl?.pause();
    bgVideoEl2?.pause();
    setBgVideoFile(null);
    setBgVideoName(null);
    setBgVideoEl(null);
    setBgVideoEl2(null);
    setBgVideoDurationSec(0);
    setProject((p) => ({
      ...p,
      background: { ...p.background, mode: 'preset' },
    }));
  };

  const handleUploadBgAudio = (file: File) => {
    userUploadedBgAudioRef.current = true;
    setHasCustomBgAudio(true);
    ensurePersistOnce();
    if (bgAudioUrlRef.current) URL.revokeObjectURL(bgAudioUrlRef.current);
    const url = URL.createObjectURL(file);
    bgAudioUrlRef.current = url;

    if (bgAudioElRef.current) {
      bgAudioElRef.current.src = url;
      bgAudioElRef.current.load();
    }
    setBgAudioFile(file);
    setBgAudioName(file.name);
    setProject((p) => ({
      ...p,
      background: { ...p.background, bgAudioSource: 'custom' },
      soundscape: { ...DEFAULT_SOUNDSCAPE, enabled: false },
    }));
  };

  const handleClearBgAudio = () => {
    userUploadedBgAudioRef.current = false;
    setHasCustomBgAudio(false);
    setIsPreviewingSoundscape(false);
    if (bgAudioElRef.current) {
      bgAudioElRef.current.pause();
      bgAudioElRef.current.removeAttribute('src');
      bgAudioElRef.current.load();
    }
    if (bgAudioUrlRef.current) {
      URL.revokeObjectURL(bgAudioUrlRef.current);
      bgAudioUrlRef.current = null;
    }
    setBgAudioFile(null);
    setBgAudioName(null);
    setProject((p) => ({
      ...p,
      background: {
        ...p.background,
        bgAudioSource: p.background.mode === 'video' ? 'video' : 'custom',
      },
      soundscape: { ...DEFAULT_SOUNDSCAPE, enabled: false },
    }));
  };

  const handleTogglePreviewSoundscape = () => {
    if (isPreviewingSoundscape) {
      setIsPreviewingSoundscape(false);
      bgAudioElRef.current?.pause();
      return;
    }
    setIsPlaying(false);
    if (project.background.bgAudioVolume <= 0.005) {
      setProject((p) => ({
        ...p,
        background: { ...p.background, bgAudioVolume: 0.3 },
      }));
    }
    setIsPreviewingSoundscape(true);
    const el = bgAudioElRef.current;
    if (el && bgAudioFile) {
      el.muted = isMuted;
      el.volume = isMuted ? 0 : Math.max(0.05, Math.min(1, project.background.bgAudioVolume || 0.3));
      el.play().catch(() => {});
    }
  };

  const handleUpdateCue = (cueId: string, patch: Partial<SubtitleCue>, coalesceKey?: string) => {
    const key = autoCoalesceKey(`cue-${cueId}`, patch as Record<string, unknown>, coalesceKey);
    setProject(
      (p) => ({
        ...p,
        cues: p.cues.map((c) => {
          if (c.id !== cueId) return c;
          let nextWordTimings = patch.wordTimings !== undefined ? patch.wordTimings : c.wordTimings;
          if (
            patch.wordTimings === undefined &&
            (patch.startSec !== undefined || patch.endSec !== undefined) &&
            c.wordTimings &&
            c.wordTimings.length > 0
          ) {
            const oldStart = c.startSec;
            const oldDur = c.endSec - c.startSec;
            const newStart = patch.startSec ?? c.startSec;
            const newEnd = patch.endSec ?? c.endSec;
            const newDur = newEnd - newStart;
            if (Number.isFinite(oldDur) && oldDur > 0.02 && Number.isFinite(newDur) && newDur > 0.02) {
              const round3 = (n: number) => Math.round(n * 1000) / 1000;
              nextWordTimings = c.wordTimings.map((wt) => {
                const relS = Math.max(0, Math.min(1, (wt.startSec - oldStart) / oldDur));
                const relE = Math.max(relS, Math.min(1, (wt.endSec - oldStart) / oldDur));
                const mappedS = round3(newStart + relS * newDur);
                const mappedE = round3(
                  Math.max(mappedS + 0.02, Math.min(newEnd, newStart + relE * newDur))
                );
                return { startSec: mappedS, endSec: mappedE };
              });
            }
          }
          return { ...c, ...patch, wordTimings: nextWordTimings };
        }),
      }),
      key ? { coalesceKey: key } : undefined
    );
  };

  const handleSplitCue = (cueId: string, splitWordCount?: number) => {
    const idx = project.cues.findIndex((c) => c.id === cueId);
    if (idx < 0) return;
    const targetCue = project.cues[idx];
    const res =
      splitWordCount !== undefined && splitWordCount >= 1
        ? splitCueAtWordBoundary(targetCue, splitWordCount)
        : splitCueAtTime(targetCue, khoThoiGian.lay());
    if (!res) return;
    const [first, second] = res;
    setProject((p) => {
      const nextCues = [...p.cues];
      const currentIdx = nextCues.findIndex((c) => c.id === cueId);
      if (currentIdx < 0) return p;
      nextCues.splice(currentIdx, 1, first, second);
      return {
        ...p,
        cues: nextCues.map((c, i) => ({ ...c, index: i + 1 })),
      };
    });
    setSelectedCueId(second.id);
  };

  const handleMergeNextCue = (cueId: string) => {
    const idx = project.cues.findIndex((c) => c.id === cueId);
    if (idx < 0 || idx >= project.cues.length - 1) return;
    const merged = mergeCues(project.cues[idx], project.cues[idx + 1]);
    setProject((p) => {
      const nextCues = [...p.cues];
      const currentIdx = nextCues.findIndex((c) => c.id === cueId);
      if (currentIdx < 0 || currentIdx >= nextCues.length - 1) return p;
      nextCues.splice(currentIdx, 2, merged);
      return {
        ...p,
        cues: nextCues.map((c, i) => ({ ...c, index: i + 1 })),
      };
    });
    setSelectedCueId(merged.id);
  };

  const handleSplitCuePerWord = (cueId: string) => {
    const idx = project.cues.findIndex((c) => c.id === cueId);
    if (idx < 0) return;
    const targetCue = project.cues[idx];
    const expanded = splitCueIntoSingleWordCues(targetCue);
    if (expanded.length <= 1) return;
    setProject((p) => {
      const nextCues = [...p.cues];
      const currentIdx = nextCues.findIndex((c) => c.id === cueId);
      if (currentIdx < 0) return p;
      nextCues.splice(currentIdx, 1, ...expanded);
      return {
        ...p,
        cues: nextCues.map((c, i) => ({ ...c, index: i + 1 })),
      };
    });
    setSelectedCueId(expanded[0].id);
    seekTo(expanded[0].startSec + 0.02);
  };

  const handleSplitAllCuesPerWord = () => {
    const anyMultiWord = project.cues.some((c) => tokenizeCueText(c.text).flatWords.length > 1);
    if (!anyMultiWord) return;
    const expanded = splitAllCuesIntoSingleWordCues(project.cues);
    if (expanded.length === 0) return;
    setProject((p) => ({
      ...p,
      cues: expanded,
    }));
    setSelectedCueId(expanded[0].id);
    seekTo(expanded[0].startSec + 0.02);
  };

  const handleVoicePlaybackRateChange = useCallback(
    (nextRate: number, coalesceKey = 'voice-playback-rate') => {
      const clampedNext = Number(Math.max(0.5, Math.min(1.5, nextRate)).toFixed(2));
      if (Math.abs(voicePlaybackRate - clampedNext) < 0.0001) return;
      const ratio = voicePlaybackRate / clampedNext;

      setProject(
        (p) => {
          const oldRate = Math.max(
            0.5,
            Math.min(1.5, p.background.voicePlaybackRate ?? 1)
          );
          if (Math.abs(oldRate - clampedNext) < 0.0001) return p;
          return {
            ...p,
            background: { ...p.background, voicePlaybackRate: clampedNext },
            cues: scaleCuesByFactor(p.cues, oldRate / clampedNext),
          };
        },
        { coalesceKey }
      );

      const scaled = Math.max(0, khoThoiGian.lay() * ratio);
      khoThoiGian.dat(scaled);
      setCurrentTimeSec(scaled);
      const audio = audioElRef.current;
      if (audio) {
        audio.playbackRate = clampedNext;
        if (scaled < audioDurationSec / clampedNext) {
          audio.currentTime = Math.min(audioDurationSec, scaled * clampedNext);
        }
      }
    },
    [setProject, voicePlaybackRate, audioDurationSec]
  );

  const audioSyncInfo = useMemo(() => {
    if (hasCustomVoiceAudio) {
      const targetDur =
        durationSettings.timingMode === 'fixed_seconds'
          ? Math.max(2, durationSettings.fixedDurationSec || 60)
          : effectiveAudioDurationSec;
      return getAudioCueSyncInfo(project.cues, targetDur);
    }
    if (durationSettings.timingMode === 'auto_by_cues') {
      const info = getAudioCueSyncInfo(project.cues, totalDurationSec);
      return { ...info, needsSync: info.hasOverlaps, deltaSec: 0 };
    }
    const targetDur =
      durationSettings.timingMode === 'fixed_seconds'
        ? Math.max(2, durationSettings.fixedDurationSec || 60)
        : effectiveAudioDurationSec;
    return getAudioCueSyncInfo(project.cues, targetDur);
  }, [hasCustomVoiceAudio, project.cues, durationSettings, totalDurationSec, effectiveAudioDurationSec]);

  const handleSyncCuesWithAudio = useCallback(() => {
    if (project.cues.length === 0) return;
    const shouldFollowAudio = hasCustomVoiceAudio || durationSettings.timingMode !== 'auto_by_cues';
    const nextTimingMode =
      hasCustomVoiceAudio && durationSettings.timingMode === 'auto_by_cues'
        ? 'fit_voice_audio'
        : durationSettings.timingMode;
    const targetDur =
      nextTimingMode === 'fixed_seconds'
        ? Math.max(2, durationSettings.fixedDurationSec || 60)
        : effectiveAudioDurationSec;
    const synced = shouldFollowAudio
      ? syncCuesWithAudio(project.cues, targetDur, audioEnvelope, voicePlaybackRate)
      : rebalanceExistingCuesByPace(project.cues, durationSettings, voicePlaybackRate);
    setProject((p) => ({
      ...p,
      cues: synced,
      durationSettings:
        nextTimingMode !== p.durationSettings?.timingMode && shouldFollowAudio
          ? {
              ...DEFAULT_DURATION_SETTINGS,
              ...p.durationSettings,
              timingMode: nextTimingMode,
            }
          : p.durationSettings,
    }));
    const targetCue =
      (selectedCueId && synced.find((c) => c.id === selectedCueId)) || synced[0] || null;
    if (targetCue) {
      seekTo(
        targetCue.startSec + Math.min(0.25, (targetCue.endSec - targetCue.startSec) * 0.35)
      );
    }
    if (syncBadgeTimerRef.current) window.clearTimeout(syncBadgeTimerRef.current);
    setJustSyncedAudio(true);
    syncBadgeTimerRef.current = window.setTimeout(() => {
      setJustSyncedAudio(false);
    }, 2400);
  }, [
    hasCustomVoiceAudio,
    project.cues,
    durationSettings,
    effectiveAudioDurationSec,
    audioEnvelope,
    voicePlaybackRate,
    setProject,
    selectedCueId,
    seekTo,
  ]);

  const handleSaveProjectSettings = useCallback(
    (nextSettings: ProjectDurationSettings) => {
      setProject((p) => ({
        ...p,
        durationSettings: nextSettings,
      }));
    },
    [setProject]
  );

  const handleSaveAndRebalanceProjectSettings = useCallback(
    (nextSettings: ProjectDurationSettings) => {
      setProject((p) => {
        const shouldFollowAudio =
          hasCustomVoiceAudio || nextSettings.timingMode !== 'auto_by_cues';
        const effectiveSettings: ProjectDurationSettings =
          hasCustomVoiceAudio && nextSettings.timingMode === 'auto_by_cues'
            ? { ...nextSettings, timingMode: 'fit_voice_audio' }
            : nextSettings;
        const nextCues = shouldFollowAudio
          ? syncCuesWithAudio(
              p.cues,
              effectiveSettings.timingMode === 'fixed_seconds'
                ? Math.max(2, effectiveSettings.fixedDurationSec || 60)
                : effectiveAudioDurationSec,
              audioEnvelope,
              voicePlaybackRate
            )
          : rebalanceExistingCuesByPace(p.cues, effectiveSettings, voicePlaybackRate);
        return {
          ...p,
          durationSettings: effectiveSettings,
          cues: nextCues,
        };
      });
    },
    [hasCustomVoiceAudio, setProject, voicePlaybackRate, effectiveAudioDurationSec, audioEnvelope]
  );

  const handleShiftCuesOffset = useCallback(
    (deltaSec: number) => {
      if (project.cues.length === 0) return;
      setProject(
        (p) => ({
          ...p,
          cues: shiftCuesOffset(p.cues, deltaSec),
        }),
        { coalesceKey: 'cues-offset-nudge' }
      );
    },
    [project.cues.length, setProject]
  );

  const handleStretchCuesTempo = useCallback(
    (factor: number) => {
      if (project.cues.length === 0) return;
      setProject(
        (p) => ({
          ...p,
          cues: stretchCuesTempo(p.cues, factor),
        }),
        { coalesceKey: 'cues-tempo-stretch' }
      );
    },
    [project.cues.length, setProject]
  );

  const handleApplyTemplate = (tpl: StyleTemplate) => {
    if (tpl.typography.fontFamily) {
      ensureGoogleFontLoaded(tpl.typography.fontFamily);
    }
    const matchedCombo = tpl.soundscapePresetId
      ? SOUNDSCAPE_COMBOS.find((c) => c.id === tpl.soundscapePresetId)
      : null;

    setProject((p) => {
      const canApplySoundscape =
        Boolean(matchedCombo) &&
        !userUploadedBgAudioRef.current &&
        (!p.soundscape?.enabled || Boolean(p.soundscape?.presetId));

      const nextBg = { ...p.background, ...tpl.background };
      if (canApplySoundscape && nextBg.bgAudioVolume <= 0.01) {
        nextBg.bgAudioVolume = 0.28;
      }

      return {
        ...p,
        typography: { ...p.typography, ...tpl.typography },
        motion: { ...p.motion, ...tpl.motion },
        background: nextBg,
        effects: {
          vignette: 0.22,
          filmGrain: 0.06,
          scanlines: 0,
          chromaticAberration: 0,
          cameraFloat: false,
          textCardOpacity: 0,
          textCardColor: '#0B0C0F',
          ...p.effects,
          ...tpl.effects,
        },
        progressBar: tpl.progressBar
          ? { ...DEFAULT_PROGRESS_BAR, ...p.progressBar, ...tpl.progressBar }
          : p.progressBar,
        soundscape:
          canApplySoundscape && matchedCombo
            ? {
                enabled: true,
                presetId: matchedCombo.id,
                layers: { ...matchedCombo.layers },
              }
            : p.soundscape,
      };
    });
  };

  const handleApplyAiDirection = (
    result: AiDirectorResult,
    options: AiDirectorRequestOptions
  ) => {
    const sd = result.styleDirection;
    const matchedTpl =
      STYLE_TEMPLATES.find((t) => t.id === sd.templateId) || STYLE_TEMPLATES[0];

    if (options.applyVisualStyle && matchedTpl?.typography.fontFamily) {
      ensureGoogleFontLoaded(matchedTpl.typography.fontFamily);
    }

    const matchedCombo = sd.soundscapePresetId
      ? SOUNDSCAPE_COMBOS.find((c) => c.id === sd.soundscapePresetId)
      : null;

    let firstCueStart = 0;
    let firstCueId: string | null = null;

    if (options.selectEmphasisWords) {
      handleChangeSharedEmphasisPreset({
        emphasized: true,
        color: sd.emphasisColor,
        style: sd.emphasisStyle,
        scale: sd.emphasisScale,
      });
    }

    setProject((p) => {
      let nextTypography = p.typography;
      let nextMotion = p.motion;
      let nextBg = p.background;
      let nextEffects = p.effects;
      let nextProgressBar = p.progressBar;
      let nextSoundscape = p.soundscape;

      if (options.applyVisualStyle) {
        nextTypography = {
          ...p.typography,
          ...matchedTpl.typography,
          emphasisColor: sd.emphasisColor,
          emphasisStyle: sd.emphasisStyle,
          emphasisScale: sd.emphasisScale,
        };
        nextMotion = {
          ...p.motion,
          ...matchedTpl.motion,
          preset: sd.animationPreset,
          transition: sd.transitionPreset,
          inSpeed: sd.inSpeed,
          staggerAmount: sd.staggerAmount,
        };
        nextBg = {
          ...p.background,
          ...matchedTpl.background,
          mode: p.background.mode === 'video' ? 'video' : 'preset',
          presetId: sd.backgroundPresetId,
          primaryColor: sd.primaryColor,
          secondaryColor: sd.secondaryColor,
          accentColor: sd.accentColor,
        };
        const baseEffects: EffectsConfig = {
          vignette: 0.22,
          filmGrain: 0.06,
          scanlines: 0,
          chromaticAberration: 0,
          cameraFloat: false,
          textCardOpacity: 0,
          textCardColor: '#0B0C0F',
          ...p.effects,
          ...matchedTpl.effects,
        };
        nextEffects = {
          ...baseEffects,
          vignette: sd.vignette,
          filmGrain: sd.filmGrain,
          cameraFloat: sd.cameraFloat,
          textCardOpacity: sd.textCardOpacity,
        };
        if (matchedTpl.progressBar) {
          nextProgressBar = {
            ...DEFAULT_PROGRESS_BAR,
            ...p.progressBar,
            ...matchedTpl.progressBar,
            color: sd.emphasisColor,
          };
        }

        const canApplySoundscape =
          Boolean(matchedCombo) &&
          !userUploadedBgAudioRef.current &&
          (!p.soundscape?.enabled || Boolean(p.soundscape?.presetId));
        if (canApplySoundscape && matchedCombo) {
          if (nextBg.bgAudioVolume <= 0.01) {
            nextBg.bgAudioVolume = 0.28;
          }
          nextSoundscape = {
            enabled: true,
            presetId: matchedCombo.id,
            layers: { ...matchedCombo.layers },
          };
        }
      }

      const activeEmpColor = options.applyVisualStyle
        ? sd.emphasisColor
        : p.typography.emphasisColor;
      const activeEmpStyle = options.applyVisualStyle
        ? sd.emphasisStyle
        : p.typography.emphasisStyle;
      const activeEmpScale = options.applyVisualStyle
        ? sd.emphasisScale
        : p.typography.emphasisScale;

      let nextCues: SubtitleCue[];
      if (result.generatedTranscriptFromAudio || p.cues.length === 0) {
        const stamp = Date.now();
        nextCues = result.cues.map((rc, idx) => {
          const textVal = (rc.formattedText || rc.text || '').trim();
          const wordStyles: Record<number, WordStyleOverride> = {};
          if (options.selectEmphasisWords) {
            for (const wi of rc.emphasizedWordIndices) {
              const custom = rc.wordEmphasisStyles?.find((ws) => ws.wordIndex === wi);
              wordStyles[wi] = {
                emphasized: true,
                color: custom?.color || activeEmpColor,
                style: custom?.style || activeEmpStyle,
                scale: custom?.scale || activeEmpScale,
              };
            }
          }
          const startSec = rc.startSec ?? idx * 2.0;
          const endSec = rc.endSec ?? startSec + 1.8;
          return {
            id: `ai-cue-${idx + 1}-${stamp}`,
            index: idx + 1,
            startSec,
            endSec,
            text: textVal,
            wordStyles,
            customAnimation: options.applyVisualStyle ? rc.cueAnimationOverride ?? null : null,
            customTransition: options.applyVisualStyle ? rc.cueTransitionOverride ?? null : null,
            customScale: options.applyVisualStyle ? rc.cueScaleBoost ?? null : null,
          };
        });
      } else {
        nextCues = p.cues.map((orig, idx) => {
          const aiCue =
            result.cues.find(
              (rc) => (rc.cueId && rc.cueId === orig.id) || rc.index === orig.index
            ) || result.cues[idx];
          if (!aiCue) return orig;

          const nextText =
            options.optimizeLineBreaks && aiCue.formattedText?.trim()
              ? aiCue.formattedText.trim()
              : orig.text;

          const origWordCount = tokenizeCueText(orig.text).flatWords.length;
          const nextWordCount = tokenizeCueText(nextText).flatWords.length;

          let nextStart = orig.startSec;
          let nextEnd = orig.endSec;
          let nextWordTimings = orig.wordTimings;

          if (
            options.transcribeOrRefineTiming &&
            aiCue.startSec != null &&
            aiCue.endSec != null &&
            aiCue.endSec > aiCue.startSec + 0.1
          ) {
            const oldStart = orig.startSec;
            const oldDur = orig.endSec - orig.startSec;
            nextStart = aiCue.startSec;
            nextEnd = aiCue.endSec;
            const newDur = nextEnd - nextStart;
            if (
              nextWordTimings &&
              nextWordTimings.length > 0 &&
              oldDur > 0.02 &&
              newDur > 0.02 &&
              origWordCount === nextWordCount
            ) {
              nextWordTimings = nextWordTimings.map((wt) => {
                const relS = Math.max(0, Math.min(1, (wt.startSec - oldStart) / oldDur));
                const relE = Math.max(relS, Math.min(1, (wt.endSec - oldStart) / oldDur));
                const mappedS = Number((nextStart + relS * newDur).toFixed(3));
                const mappedE = Number(
                  Math.max(mappedS + 0.02, Math.min(nextEnd, nextStart + relE * newDur)).toFixed(3)
                );
                return { startSec: mappedS, endSec: mappedE };
              });
            }
          } else if (origWordCount !== nextWordCount) {
            nextWordTimings = null;
          }

          let nextWordStyles = orig.wordStyles;
          if (options.selectEmphasisWords) {
            const fresh: Record<number, WordStyleOverride> = {};
            for (const wi of aiCue.emphasizedWordIndices) {
              if (wi >= 0 && wi < nextWordCount) {
                const custom = aiCue.wordEmphasisStyles?.find((ws) => ws.wordIndex === wi);
                fresh[wi] = {
                  emphasized: true,
                  color: custom?.color || activeEmpColor,
                  style: custom?.style || activeEmpStyle,
                  scale: custom?.scale || activeEmpScale,
                };
              }
            }
            nextWordStyles = fresh;
          }

          return {
            ...orig,
            startSec: nextStart,
            endSec: nextEnd,
            text: nextText,
            wordStyles: nextWordStyles,
            wordTimings: nextWordTimings,
            customAnimation: options.applyVisualStyle
              ? aiCue.cueAnimationOverride ?? orig.customAnimation ?? null
              : orig.customAnimation,
            customTransition: options.applyVisualStyle
              ? aiCue.cueTransitionOverride ?? orig.customTransition ?? null
              : orig.customTransition,
            customScale: options.applyVisualStyle
              ? aiCue.cueScaleBoost ?? orig.customScale ?? null
              : orig.customScale,
          };
        });
      }

      if (nextCues[0]) {
        firstCueId = nextCues[0].id;
        firstCueStart = nextCues[0].startSec;
      }

      return {
        ...p,
        cues: nextCues,
        typography: nextTypography,
        motion: nextMotion,
        background: nextBg,
        effects: nextEffects,
        progressBar: nextProgressBar,
        soundscape: nextSoundscape,
      };
    });

    if (firstCueId) {
      setSelectedCueId(firstCueId);
      seekTo(firstCueStart + 0.05);
    }
  };

  const handleExportProjectJson = () => {
    const { blob, filename } = exportProjectJsonBlob(project);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProjectJson = async (file: File) => {
    try {
      const raw = await file.text();
      const parsedObj = JSON.parse(raw);
      if (isStoryboardJsonObject(parsedObj)) {
        const tpl = resolveEmphasisTemplate(sharedEmphasisPreset, project.typography);
        const sbResult = extractSubtitlesFromStoryboardJson(parsedObj, {
          emphasisTemplate: tpl,
        });
        if (sbResult.cues.length === 0) {
          throw new Error('Không tìm thấy lời thoại hoặc nội dung cảnh hợp lệ trong tệp phân cảnh.');
        }
        handleImportStoryboard(sbResult, true);
        setStatusError(null);
        return;
      }

      const loaded = parseProjectJsonText(raw);
      setProject(loaded);
      setSelectedCueId(loaded.cues[0]?.id ?? null);
      if (loaded.cues[0]) {
        seekTo(loaded.cues[0].startSec + 0.05);
      }
      if (loaded.watermark?.imageDataUrl) {
        preloadWatermarkImage(loaded.watermark.imageDataUrl);
      }
      setStatusError(null);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Không thể mở file dự án .kinetik.json.'
      );
      window.setTimeout(() => setStatusError(null), 4500);
    }
  };

  const handleExportSrt = () => {
    const content = exportSrt(project.cues);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const baseName = (project.name || 'subtitles').trim().replace(/\s+/g, '_');
    a.download = `${baseName}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddCue = () => {
    const lastEnd = project.cues.reduce((max, c) => Math.max(max, c.endSec), 0);
    const startSec = Number((lastEnd + 0.2).toFixed(2));
    const endSec = Number((startSec + 2.5).toFixed(2));
    const newCue: SubtitleCue = {
      id: `cue-${Date.now()}`,
      index: project.cues.length + 1,
      startSec,
      endSec,
      text: 'Câu phụ đề mới\nnhấn để chỉnh sửa',
      wordStyles: {},
    };
    setProject((p) => ({ ...p, cues: [...p.cues, newCue] }));
    setSelectedCueId(newCue.id);
    openPanelTab('cue');
    seekTo(startSec + 0.1);
  };

  const handleDeleteCue = (cueId: string) => {
    setProject((p) => ({
      ...p,
      cues: p.cues.filter((c) => c.id !== cueId),
    }));
    if (selectedCueId === cueId) {
      setSelectedCueId(null);
    }
  };

  const clearVoiceAudioState = () => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.removeAttribute('src');
      audioElRef.current.load();
    }
    lastPersistedVoiceRef.current = null;
    setAudioBlob(null);
    setAudioName(null);
    setAudioDurationSec(0);
    setAudioEnvelope(null);
    setWaveformPeaks(null);
  };

  const handleDuplicateCue = (cueId: string) => {
    const idx = project.cues.findIndex((c) => c.id === cueId);
    if (idx < 0) return;
    const source = project.cues[idx];
    const duration = Math.max(0.4, source.endSec - source.startSec);
    const startSec = Number((source.endSec + 0.1).toFixed(2));
    const endSec = Number((startSec + duration).toFixed(2));
    const clonedWordStyles: Record<number, WordStyleOverride> = {};
    for (const [k, v] of Object.entries(source.wordStyles)) {
      clonedWordStyles[Number(k)] = { ...v };
    }
    const newCue: SubtitleCue = {
      ...source,
      id: `cue-${Date.now()}`,
      startSec,
      endSec,
      wordStyles: clonedWordStyles,
      wordTimings: null,
      customPos: source.customPos ? { ...source.customPos } : source.customPos,
    };
    setProject((p) => {
      const next = [...p.cues];
      next.splice(idx + 1, 0, newCue);
      return {
        ...p,
        cues: next.map((c, i) => ({ ...c, index: i + 1 })),
      };
    });
    setSelectedCueId(newCue.id);
    openPanelTab('cue');
    seekTo(startSec + Math.min(0.15, duration * 0.25));
  };

  const handleNewBlankProject = (overrideTemplate?: StyleTemplate | null) => {
    setIsPlaying(false);
    handleClearBgVideo();
    handleClearBgAudio();
    clearVoiceAudioState();
    const resolvedTpl =
      overrideTemplate !== undefined
        ? overrideTemplate
        : defaultNewTemplateId
        ? customTemplates.find((t) => t.id === defaultNewTemplateId) || null
        : null;
    if (resolvedTpl?.typography?.fontFamily) {
      ensureGoogleFontLoaded(resolvedTpl.typography.fontFamily);
    }
    const blank = createBlankProject('Dự án mới', resolvedTpl || undefined);
    resetHistory(blank);
    setActiveProjectId(null);
    setSelectedCueId(null);
    openSubtitlesPanel();
    seekTo(0);
    void saveAutosaveProjectMeta({
      project: blank,
      audioName: null,
      bgVideoName: null,
      bgAudioName: null,
      hasCustomBgAudio: false,
      savedAt: Date.now(),
    });
  };

  const handleSaveProject = async () => {
    const now = Date.now();
    const id = activeProjectId || `proj-${now}`;
    const existing = savedProjects.find((r) => r.id === id);
    const cleanName = (project.name || 'Dự án chưa đặt tên').trim() || 'Dự án chưa đặt tên';
    const record: SavedProjectRecord = {
      id,
      name: cleanName,
      project: { ...project, name: cleanName },
      audioName: audioName || null,
      cuesCount: project.cues.length,
      durationSec: totalDurationSec,
      aspectRatio: project.aspectRatio,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await saveNamedProject(record);
    setActiveProjectId(id);
    setSavedProjects(await listSavedProjects());
  };

  const handleOpenSavedProject = (record: SavedProjectRecord) => {
    setIsPlaying(false);
    const loadedProject = record.project;
    if (loadedProject.watermark?.imageDataUrl) {
      preloadWatermarkImage(loadedProject.watermark.imageDataUrl);
    }
    const matchesCurrentAudio =
      Boolean(record.audioName && audioName && record.audioName === audioName);
    if (!matchesCurrentAudio) {
      clearVoiceAudioState();
    }
    resetHistory(loadedProject);
    setActiveProjectId(record.id);
    const firstCue = loadedProject.cues[0] ?? null;
    setSelectedCueId(firstCue?.id ?? null);
    setActiveTab('cue');
    seekTo(firstCue ? firstCue.startSec + 0.05 : 0);
  };

  const handleRenameSavedProject = async (id: string, newName: string) => {
    const clean = newName.trim();
    if (!clean) return;
    await renameSavedProject(id, clean);
    setSavedProjects(await listSavedProjects());
    if (id === activeProjectId) {
      setProject((p) => ({ ...p, name: clean }), { coalesceKey: 'project-name' });
    }
  };

  const handleDeleteSavedProject = async (id: string) => {
    await deleteSavedProject(id);
    setSavedProjects(await listSavedProjects());
    if (id === activeProjectId) {
      setActiveProjectId(null);
    }
  };

  const handleSaveAsTemplate = async (name: string, desc: string, applyForNew: boolean) => {
    const cleanName = name.trim() || `Mẫu ${project.name || 'Hoạt Tự'}`.slice(0, 40);
    const now = Date.now();
    const id = `tpl-${now}`;
    const bgPatch = { ...project.background };
    // Avoid persisting ephemeral media playback flags into reusable templates
    if (bgPatch.mode === 'video') {
      bgPatch.mode = 'preset';
    }
    const tpl: CustomStyleTemplateRecord = {
      id,
      name: cleanName,
      desc: desc.trim() || `Font ${project.typography.fontFamily} • nhấn ${project.typography.emphasisColor}`,
      category: 'viral',
      swatch: [
        project.background.primaryColor || '#0D111A',
        project.typography.emphasisColor || '#FF5A1F',
        project.typography.baseColor || '#F8FAFC',
      ],
      typography: { ...project.typography },
      motion: { ...project.motion },
      background: bgPatch,
      effects: { ...project.effects },
      progressBar: project.progressBar ? { ...project.progressBar } : undefined,
      createdAt: now,
      isCustom: true,
    };
    await saveCustomTemplate(tpl);
    if (applyForNew) {
      setDefaultNewProjectTemplateId(id);
      setDefaultNewTemplateIdState(id);
    }
    setCustomTemplates(await listCustomTemplates());
  };

  const handleDeleteCustomTemplate = async (id: string) => {
    await deleteCustomTemplate(id);
    setCustomTemplates(await listCustomTemplates());
    setDefaultNewTemplateIdState(getDefaultNewProjectTemplateId());
  };

  const handleSetDefaultNewTemplate = (id: string | null) => {
    setDefaultNewProjectTemplateId(id);
    setDefaultNewTemplateIdState(id);
  };

  const handleResetDemo = () => {
    setIsPlaying(false);
    clearAutosaveSnapshot();
    handleClearBgVideo();
    handleClearBgAudio();
    const demo = createDefaultProject();
    resetHistory(demo);
    setActiveProjectId(null);
    setSelectedCueId(demo.cues[0]?.id ?? null);
    const demoWav = generateDemoAudioWavBlob(15.6);
    loadAudioBlob(demoWav, null);
    seekTo(0.95);
  };

  const selectedCue = useMemo(
    () => project.cues.find((c) => c.id === selectedCueId) || null,
    [project.cues, selectedCueId]
  );

  const canMergeSelectedCue = useMemo(() => {
    if (!selectedCueId) return false;
    const idx = project.cues.findIndex((c) => c.id === selectedCueId);
    return idx >= 0 && idx < project.cues.length - 1;
  }, [project.cues, selectedCueId]);

  const tinhNangLuongAmThanh = useCallback(
    (t: number) =>
      (isVoiceAudioActive ? sampleAudioEnergy(audioEnvelope, t * voicePlaybackRate) : 0) +
      fontsTick * 0,
    [isVoiceAudioActive, audioEnvelope, voicePlaybackRate, fontsTick]
  );

  const handleChangeSharedEmphasisPreset = useCallback(
    (preset: WordStyleOverride | null) => {
      const clean = preset ? { ...preset, emphasized: true } : null;
      setSharedEmphasisPreset(clean);
      saveLastEmphasisPreset(clean);
    },
    []
  );

  const handleQuickSelectCue = useCallback(
    (cueId: string) => {
      setSelectedCueId(cueId);
      const target = project.cues.find((c) => c.id === cueId);
      if (target) {
        seekTo(target.startSec + Math.min(0.35, (target.endSec - target.startSec) * 0.4));
      }
    },
    [project.cues, seekTo]
  );

  const handleQuickToggleWord = useCallback(
    (cueId: string, wordIdx: number) => {
      const target = project.cues.find((c) => c.id === cueId);
      if (!target) return;

      const existing = target.wordStyles[wordIdx];
      const nextStyles = { ...target.wordStyles };
      if (existing?.emphasized) {
        delete nextStyles[wordIdx];
      } else {
        const applied = resolveEmphasisTemplate(sharedEmphasisPreset, project.typography);
        nextStyles[wordIdx] = applied;
        handleChangeSharedEmphasisPreset(applied);
      }

      handleUpdateCue(cueId, { wordStyles: nextStyles });
      setSelectedCueId(cueId);
      const nowT = khoThoiGian.lay();
      if (nowT < target.startSec || nowT > target.endSec) {
        seekTo(target.startSec + Math.min(0.35, (target.endSec - target.startSec) * 0.4));
      }
    },
    [
      project.cues,
      project.typography,
      sharedEmphasisPreset,
      handleChangeSharedEmphasisPreset,
      seekTo,
    ]
  );

  const handleCenterInTikTokSafeZone = useCallback(() => {
    setShowSafeGuides(true);
    const nowT = khoThoiGian.lay();
    const activeCue = project.cues.find(
      (c) => nowT >= c.startSec && nowT <= c.endSec
    );
    const targetCue = activeCue || project.cues.find((c) => c.id === selectedCueId) || null;
    if (targetCue?.customPos) {
      handleUpdateCue(
        targetCue.id,
        {
          customPos: {
            x: TIKTOK_SAFE_ZONE.centerX,
            y: TIKTOK_SAFE_ZONE.centerY,
          },
        },
        `center-safe-${targetCue.id}`
      );
    } else {
      setProject(
        (p) => ({
          ...p,
          typography: {
            ...p.typography,
            posX: TIKTOK_SAFE_ZONE.centerX,
            posY: TIKTOK_SAFE_ZONE.centerY,
          },
        }),
        { coalesceKey: 'center-safe-global' }
      );
    }
  }, [project.cues, selectedCueId, setProject]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditingText =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
        } else if (projectSettingsOpen) {
          e.preventDefault();
          setProjectSettingsOpen(false);
        } else if (offlineModalOpen) {
          e.preventDefault();
          setOfflineModalOpen(false);
        } else if (aiDirectorOpen) {
          e.preventDefault();
          setAiDirectorOpen(false);
        } else if (wasmTtsOpen) {
          e.preventDefault();
          setWasmTtsOpen(false);
        } else if (templatesOpen) {
          e.preventDefault();
          setTemplatesOpen(false);
        } else if (importOpen) {
          e.preventDefault();
          setImportOpen(false);
        } else if (exportOpen) {
          e.preventDefault();
          setExportOpen(false);
        } else if (isFullscreen) {
          e.preventDefault();
          setIsFullscreen(false);
        } else if (mobileDrawerOpen) {
          e.preventDefault();
          setMobileDrawerOpen(false);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 's') {
          e.preventDefault();
          handleExportProjectJson();
          return;
        }
        if (lower === 'i' && !isEditingText) {
          e.preventDefault();
          setIsPlaying(false);
          setImportOpen(true);
          return;
        }
        if (lower === 'e' && e.shiftKey) {
          e.preventDefault();
          setIsPlaying(false);
          setExportOpen(true);
          return;
        }
      }

      if (isEditingText) return;

      if (e.key === '?' || e.key === 'F1') {
        e.preventDefault();
        if (
          !importOpen &&
          !exportOpen &&
          !templatesOpen &&
          !aiDirectorOpen &&
          !wasmTtsOpen &&
          !offlineModalOpen &&
          !projectSettingsOpen
        ) {
          setShortcutsOpen((prev) => !prev);
        }
        return;
      }

      if (
        importOpen ||
        exportOpen ||
        shortcutsOpen ||
        templatesOpen ||
        aiDirectorOpen ||
        wasmTtsOpen ||
        offlineModalOpen ||
        projectSettingsOpen
      )
        return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          undo();
          return;
        }
        if ((key === 'z' && e.shiftKey) || key === 'y') {
          e.preventDefault();
          redo();
          return;
        }
        if (key === 'b') {
          e.preventDefault();
          toggleRightPanel();
          return;
        }
        return;
      }

      if (e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
        return;
      }

      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        seekTo(khoThoiGian.lay() - (e.shiftKey ? 0.5 : 1 / 30));
        return;
      }

      if (e.code === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        seekTo(khoThoiGian.lay() + (e.shiftKey ? 0.5 : 1 / 30));
        return;
      }

      if (e.code === 'ArrowUp' || e.key === '[') {
        e.preventDefault();
        if (project.cues.length > 0) {
          const idx = project.cues.findIndex((c) => c.id === selectedCueId);
          const prevIdx = idx > 0 ? idx - 1 : 0;
          handleQuickSelectCue(project.cues[prevIdx].id);
        }
        return;
      }

      if (e.code === 'ArrowDown' || e.key === ']') {
        e.preventDefault();
        if (project.cues.length > 0) {
          const idx = project.cues.findIndex((c) => c.id === selectedCueId);
          const nextIdx =
            idx >= 0 && idx < project.cues.length - 1 ? idx + 1 : project.cues.length - 1;
          handleQuickSelectCue(project.cues[nextIdx].id);
        }
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === '1') {
        openPanelTab('subtitles');
      } else if (lower === '2') {
        openPanelTab('cue');
      } else if (lower === '3') {
        openPanelTab('typography');
      } else if (lower === '4') {
        openPanelTab('background');
      } else if (lower === 'p') {
        e.preventDefault();
        toggleRightPanel();
      } else if (lower === 'l') {
        setIsLooping((v) => !v);
      } else if (lower === 'm') {
        setIsMuted((v) => !v);
      } else if (lower === 'f') {
        e.preventDefault();
        setIsFullscreen((v) => !v);
      } else if (lower === 'g') {
        setShowSafeGuides((v) => !v);
      } else if (lower === 't') {
        e.preventDefault();
        handleCenterInTikTokSafeZone();
      } else if (lower === 'n') {
        e.preventDefault();
        handleAddCue();
      } else if (lower === 's') {
        if (selectedCueId) {
          e.preventDefault();
          handleSplitCue(selectedCueId);
        }
      } else if (lower === 'j') {
        if (selectedCueId) {
          e.preventDefault();
          handleMergeNextCue(selectedCueId);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedCueId) {
          e.preventDefault();
          handleDeleteCue(selectedCueId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleMobileTabSelect = (tab: InspectorTab) => {
    if (mobileDrawerOpen && activeTab === tab) {
      setMobileDrawerOpen(false);
    } else {
      setActiveTab(tab);
      setMobileDrawerOpen(true);
    }
  };

  return (
    <div className="h-[100dvh] w-screen overflow-hidden bg-[#0B0C0F] text-[#F4F5F7] flex flex-col">
      <audio ref={audioElRef} preload="auto" />
      <audio ref={bgAudioElRef} loop preload="auto" />

      <TopBar
        projectName={project.name}
        activeProjectId={activeProjectId}
        savedProjects={savedProjects}
        cuesCount={project.cues.length}
        hasCustomVoiceAudio={hasCustomVoiceAudio}
        exportFps={30}
        onProjectNameChange={(name) =>
          setProject((p) => ({ ...p, name }), { coalesceKey: 'project-name' })
        }
        onNewBlankProject={() => handleNewBlankProject()}
        onSaveProject={handleSaveProject}
        onOpenProject={handleOpenSavedProject}
        onRenameProject={handleRenameSavedProject}
        onDeleteProject={handleDeleteSavedProject}
        onSaveAsTemplate={handleSaveAsTemplate}
        activeTab={activeTab}
        onTabChange={openPanelTab}
        isPanelOpen={isMobileViewport ? mobileDrawerOpen : rightPanelOpen}
        onTogglePanel={toggleRightPanel}
        aspectRatio={project.aspectRatio}
        onAspectRatioChange={(aspectRatio: AspectRatioId) =>
          setProject((p) => ({ ...p, aspectRatio }))
        }
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        autosaveStatus={autosaveStatus}
        onExportProjectJson={handleExportProjectJson}
        onImportProjectJson={handleImportProjectJson}
        onOpenImport={() => setImportOpen(true)}
        onOpenTemplates={() => setTemplatesOpen(true)}
        onResetDemo={handleResetDemo}
        onOpenProjectSettings={() => setProjectSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenOfflineMode={() => setOfflineModalOpen(true)}
        onOpenExport={() => {
          setIsPlaying(false);
          setExportOpen(true);
        }}
      />

      {statusError && (
        <div className="bg-red-500/15 border-b border-red-400/30 px-4 py-1.5 text-xs text-red-300 flex items-center justify-between">
          <span>{statusError}</span>
          <button
            type="button"
            onClick={() => setStatusError(null)}
            className="text-red-200 hover:text-white underline cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* Unified Studio Workspace: Preview + single collapsible right panel (md+) or bottom drawer (<768px) */}
      <main className="flex-1 flex flex-row min-h-0 min-w-0 overflow-hidden relative">

        <PreviewStage
          project={project}
          projectName={project.name}
          totalDurationSec={totalDurationSec}
          isPlaying={isPlaying}
          isLooping={isLooping}
          isMuted={isMuted}
          tinhNangLuongAmThanh={tinhNangLuongAmThanh}
          fontLoadTick={fontsTick}
          selectedCueId={selectedCueId}
          tinhKhungNenLap={computeBgLoopFrame}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onStepFrame={(delta) => {
            setIsPlaying(false);
            seekTo(khoThoiGian.lay() + delta / 30);
          }}
          onSeek={(t) => {
            setIsPlaying(false);
            seekTo(t);
          }}
          onToggleLoop={() => setIsLooping((l) => !l)}
          onToggleMute={() => setIsMuted((m) => !m)}
          onUpdateCuePosition={(cueId, posX, posY) =>
            handleUpdateCue(cueId, { customPos: { x: posX, y: posY } }, `drag-cue-${cueId}`)
          }
          onUpdateGlobalPosition={(posX, posY) =>
            setProject(
              (p) => ({
                ...p,
                typography: { ...p.typography, posX, posY },
              }),
              { coalesceKey: 'drag-global-pos' }
            )
          }
          onQuickToggleWord={handleQuickToggleWord}
          onQuickSelectCue={handleQuickSelectCue}
          onOpenCueEditor={(cueId) => {
            handleQuickSelectCue(cueId);
            openPanelTab('cue');
          }}
          showGuides={showSafeGuides}
          onToggleGuides={() => setShowSafeGuides((v) => !v)}
          isFullscreen={isFullscreen}
          onToggleFullscreen={() => setIsFullscreen((v) => !v)}
        />

        {rightPanelOpen && (
          <DuongKeoCoGian
            huong="ngang"
            onKeo={(dx) => datRongPhai((w) => w - dx)}
            onDatLai={datLaiRongPhai}
            nhan="Đổi độ rộng bảng chỉnh sửa"
            className="hidden md:block"
          />
        )}

        {isMobileViewport && mobileDrawerOpen && (
          <button
            type="button"
            aria-label="Đóng bảng thuộc tính"
            onClick={() => setMobileDrawerOpen(false)}
            className="fixed inset-0 bg-black/50 z-20 md:hidden cursor-pointer"
          />
        )}

        <InspectorPanel
          activeTab={activeTab}
          onTabChange={(tab) => openPanelTab(tab)}
          selectedCue={selectedCue}
          cues={project.cues}
          currentTimeSec={currentTimeSec}
          onQuickSelectCue={handleQuickSelectCue}
          sharedEmphasisPreset={sharedEmphasisPreset}
          onChangeSharedEmphasisPreset={handleChangeSharedEmphasisPreset}
          typography={project.typography}
          motion={project.motion}
          background={project.background}
          soundscape={project.soundscape ?? DEFAULT_SOUNDSCAPE}
          effects={project.effects}
          watermark={project.watermark ?? DEFAULT_WATERMARK}
          progressBar={project.progressBar ?? DEFAULT_PROGRESS_BAR}
          bgVideoName={bgVideoName}
          bgVideoDurationSec={bgVideoDurationSec}
          totalDurationSec={totalDurationSec}
          rawAudioDurationSec={audioDurationSec}
          effectiveAudioDurationSec={effectiveAudioDurationSec}
          voicePlaybackRate={voicePlaybackRate}
          bgAudioName={bgAudioName}
          isPreviewingSoundscape={isPreviewingSoundscape}
          canMergeNextCue={canMergeSelectedCue}
          onUpdateCue={handleUpdateCue}
          onSplitCue={handleSplitCue}
          onSplitCuePerWord={handleSplitCuePerWord}
          onSplitAllCuesPerWord={handleSplitAllCuesPerWord}
          onMergeNextCue={handleMergeNextCue}
          onChangeVoicePlaybackRate={handleVoicePlaybackRateChange}
          onSyncCuesWithAudio={handleSyncCuesWithAudio}
          onShiftCuesOffset={handleShiftCuesOffset}
          onStretchCuesTempo={handleStretchCuesTempo}
          audioSyncNeedsSync={audioSyncInfo.needsSync}
          audioSyncDeltaSec={audioSyncInfo.deltaSec}
          justSyncedAudio={justSyncedAudio}
          hasCustomVoiceAudio={hasCustomVoiceAudio}
          timingMode={durationSettings.timingMode}
          onUpdateTypography={(patch: Partial<TypographyConfig>, coalesceKey?: string) => {
            const key = autoCoalesceKey('typo', patch as Record<string, unknown>, coalesceKey);
            setProject(
              (p) => ({ ...p, typography: { ...p.typography, ...patch } }),
              key ? { coalesceKey: key } : undefined
            );
          }}
          onUpdateMotion={(patch: Partial<MotionConfig>, coalesceKey?: string) => {
            const key = autoCoalesceKey('motion', patch as Record<string, unknown>, coalesceKey);
            setProject(
              (p) => ({ ...p, motion: { ...p.motion, ...patch } }),
              key ? { coalesceKey: key } : undefined
            );
          }}
          onUpdateBackground={(patch: Partial<BackgroundConfig>, coalesceKey?: string) => {
            const key = autoCoalesceKey('bg', patch as Record<string, unknown>, coalesceKey);
            setProject(
              (p) => ({ ...p, background: { ...p.background, ...patch } }),
              key ? { coalesceKey: key } : undefined
            );
          }}
          onUpdateSoundscape={(patch: Partial<SoundscapeConfig>, coalesceKey?: string) => {
            const key = autoCoalesceKey('sc', patch as Record<string, unknown>, coalesceKey);
            setProject(
              (p) => ({
                ...p,
                soundscape: {
                  ...DEFAULT_SOUNDSCAPE,
                  ...p.soundscape,
                  ...patch,
                },
              }),
              key ? { coalesceKey: key } : undefined
            );
          }}
          onTogglePreviewSoundscape={handleTogglePreviewSoundscape}
          onUpdateEffects={(patch: Partial<EffectsConfig>, coalesceKey?: string) => {
            const key = autoCoalesceKey('fx', patch as Record<string, unknown>, coalesceKey);
            setProject(
              (p) => ({
                ...p,
                effects: {
                  vignette: 0.22,
                  filmGrain: 0.06,
                  scanlines: 0,
                  chromaticAberration: 0,
                  cameraFloat: false,
                  textCardOpacity: 0,
                  textCardColor: '#0B0C0F',
                  ...p.effects,
                  ...patch,
                },
              }),
              key ? { coalesceKey: key } : undefined
            );
          }}
          onUpdateWatermark={(patch: Partial<WatermarkConfig>, coalesceKey?: string) => {
            const key = autoCoalesceKey('wm', patch as Record<string, unknown>, coalesceKey);
            setProject(
              (p) => ({
                ...p,
                watermark: {
                  ...DEFAULT_WATERMARK,
                  ...p.watermark,
                  ...patch,
                },
              }),
              key ? { coalesceKey: key } : undefined
            );
          }}
          onUpdateProgressBar={(patch: Partial<ProgressBarConfig>, coalesceKey?: string) => {
            const key = autoCoalesceKey('pb', patch as Record<string, unknown>, coalesceKey);
            setProject(
              (p) => ({
                ...p,
                progressBar: {
                  ...DEFAULT_PROGRESS_BAR,
                  ...p.progressBar,
                  ...patch,
                },
              }),
              key ? { coalesceKey: key } : undefined
            );
          }}
          onApplyTemplate={handleApplyTemplate}
          onOpenTemplatesModal={() => setTemplatesOpen(true)}
          onUploadBgVideo={handleUploadBgVideo}
          onClearBgVideo={handleClearBgVideo}
          onUploadBgAudio={handleUploadBgAudio}
          onClearBgAudio={handleClearBgAudio}
          isCollapsed={!isMobileViewport && !rightPanelOpen}
          onToggleCollapse={toggleRightPanel}
          onCloseMobileDrawer={isMobileViewport ? () => setMobileDrawerOpen(false) : undefined}
          audioName={audioName}
          audioDurationSec={effectiveAudioDurationSec}
          onOpenProjectSettings={() => setProjectSettingsOpen(true)}
          onSelectCue={(id, shouldSeek) => {
            setSelectedCueId(id);
            if (shouldSeek) {
              const target = project.cues.find((c) => c.id === id);
              if (target) {
                seekTo(target.startSec + Math.min(0.35, (target.endSec - target.startSec) * 0.4));
              }
            }
          }}
          onQuickToggleWord={handleQuickToggleWord}
          onAddCue={handleAddCue}
          onDeleteCue={handleDeleteCue}
          onExportSrt={handleExportSrt}
          onOpenImport={() => setImportOpen(true)}
          onOpenWasmTts={() => {
            setIsPlaying(false);
            setWasmTtsOpen(true);
          }}
          onQuickUploadSrt={handleUploadSrtFile}
          onQuickUploadAudio={handleUploadAudioFile}
          quickEmphasizeMode={quickEmphasizeMode}
          onToggleQuickEmphasizeMode={() => setQuickEmphasizeMode((v) => !v)}
          subtitleQuery={subtitleQuery}
          onSubtitleQueryChange={setSubtitleQuery}
          className={
            isMobileViewport
              ? mobileDrawerOpen
                ? 'fixed inset-x-0 bottom-12 z-30 h-[58dvh] max-h-[62dvh] rounded-t-xl border-t border-white/15 shadow-2xl overflow-hidden'
                : 'hidden'
              : ''
          }
        />
      </main>

      <DuongKeoCoGian
        huong="doc"
        onKeo={(dy) => datCaoTimeline((h) => h - dy)}
        onDatLai={datLaiCaoTimeline}
        nhan="Đổi chiều cao Timeline"
        className="hidden md:block"
      />

      {/* Single Shared Timeline Dock (Desktop + Mobile) */}
      <TimelineDock
        khoaDuAn={project.name}
        cues={project.cues}
        selectedCueId={selectedCueId}
        totalDurationSec={totalDurationSec}
        audioDurationSec={isVoiceAudioActive ? effectiveAudioDurationSec : totalDurationSec}
        waveformPeaks={isVoiceAudioActive ? waveformPeaks : null}
        onSeek={(t) => {
          setIsPlaying(false);
          seekTo(t);
        }}
        onSelectCue={(id) => {
          setSelectedCueId(id);
          if (!isMobileViewport) {
            setActiveTab('cue');
          }
        }}
        onUpdateCueTiming={(cueId, startSec, endSec) =>
          handleUpdateCue(cueId, { startSec, endSec }, `tl-drag-${cueId}`)
        }
        onAddCue={handleAddCue}
        onDuplicateCue={handleDuplicateCue}
        onSplitCue={handleSplitCue}
        onMergeNextCue={handleMergeNextCue}
        onSyncCuesWithAudio={handleSyncCuesWithAudio}
        onShiftCuesOffset={handleShiftCuesOffset}
        onStretchCuesTempo={handleStretchCuesTempo}
        onQuickUploadAudio={handleUploadAudioFile}
        audioSyncNeedsSync={audioSyncInfo.needsSync}
        audioSyncDeltaSec={audioSyncInfo.deltaSec}
        justSyncedAudio={justSyncedAudio}
        hasCustomVoiceAudio={hasCustomVoiceAudio}
        timingMode={durationSettings.timingMode}
        className="flex"
      />

      {/* Mobile Bottom Drawer Navigation Bar (< 768px) */}
      <nav
        aria-label="Mobile studio tabs"
        className="md:hidden h-12 bg-[#111318] border-t border-white/10 grid grid-cols-4 shrink-0 relative z-40"
      >
        <button
          type="button"
          onClick={() => handleMobileTabSelect('subtitles')}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-medium transition-colors cursor-pointer ${
            mobileDrawerOpen && activeTab === 'subtitles' ? 'text-[#FF5A1F]' : 'text-[#8E95A5]'
          }`}
        >
          <Captions className="w-4 h-4" />
          <span>Phụ đề</span>
        </button>

        <button
          type="button"
          onClick={() => handleMobileTabSelect('cue')}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-medium transition-colors cursor-pointer ${
            mobileDrawerOpen && activeTab === 'cue' ? 'text-[#FF5A1F]' : 'text-[#8E95A5]'
          }`}
        >
          <Wand2 className="w-4 h-4" />
          <span>Câu &amp; Từ</span>
        </button>

        <button
          type="button"
          onClick={() => handleMobileTabSelect('typography')}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-medium transition-colors cursor-pointer ${
            mobileDrawerOpen && activeTab === 'typography' ? 'text-[#FF5A1F]' : 'text-[#8E95A5]'
          }`}
        >
          <Type className="w-4 h-4" />
          <span>Font</span>
        </button>

        <button
          type="button"
          onClick={() => handleMobileTabSelect('background')}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] font-medium transition-colors cursor-pointer ${
            mobileDrawerOpen && activeTab === 'background' ? 'text-[#FF5A1F]' : 'text-[#8E95A5]'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Nền</span>
        </button>
      </nav>

      <OfflineIndicator onOpenOfflineMode={() => setOfflineModalOpen(true)} />

      {importOpen && (
        <ImportSrtModal
          isOpen={importOpen}
          cues={project.cues}
          audioName={audioName}
          hasCustomVoiceAudio={hasCustomVoiceAudio}
          audioDurationSec={effectiveAudioDurationSec}
          voicePlaybackRate={voicePlaybackRate}
          audioEnvelope={isVoiceAudioActive ? audioEnvelope : null}
          durationSettings={durationSettings}
          emphasisTemplate={resolveEmphasisTemplate(sharedEmphasisPreset, project.typography)}
          onClose={() => setImportOpen(false)}
          onOpenProjectSettings={() => setProjectSettingsOpen(true)}
          onOpenWasmTts={() => {
            setIsPlaying(false);
            setWasmTtsOpen(true);
          }}
          onImportCues={handleImportCues}
          onImportSrtText={handleImportSrtText}
          onImportWordJson={handleImportWordJson}
          onImportStoryboard={handleImportStoryboard}
          onUploadAudio={handleUploadAudioFile}
        />
      )}

      {exportOpen && (
        <ExportModal
          isOpen={exportOpen}
          project={project}
          audioFile={isVoiceAudioActive ? audioBlob : null}
          bgVideoFile={bgVideoFile}
          bgAudioFile={bgAudioFile}
          totalDurationSec={totalDurationSec}
          audioEnvelope={isVoiceAudioActive ? audioEnvelope : null}
          hasCustomVoiceAudio={hasCustomVoiceAudio}
          timingMode={durationSettings.timingMode}
          onClose={() => setExportOpen(false)}
        />
      )}

      <StyleTemplatesModal
        isOpen={templatesOpen}
        typography={project.typography}
        motion={project.motion}
        background={project.background}
        customTemplates={customTemplates}
        defaultNewTemplateId={defaultNewTemplateId}
        onApplyTemplate={handleApplyTemplate}
        onSaveCurrentAsTemplate={handleSaveAsTemplate}
        onDeleteCustomTemplate={handleDeleteCustomTemplate}
        onSetDefaultNewTemplate={handleSetDefaultNewTemplate}
        onCreateBlankWithTemplate={handleNewBlankProject}
        onOpenAiDirector={() => {
          setIsPlaying(false);
          setAiDirectorOpen(true);
        }}
        onClose={() => setTemplatesOpen(false)}
      />

      <AiDirectorModal
        isOpen={aiDirectorOpen}
        cues={project.cues}
        audioBlob={audioBlob}
        audioName={audioName}
        audioDurationSec={effectiveAudioDurationSec}
        voicePlaybackRate={voicePlaybackRate}
        aspectRatio={project.aspectRatio}
        onClose={() => setAiDirectorOpen(false)}
        onUploadAudio={handleUploadAudioFile}
        onUploadSrtFile={handleUploadSrtFile}
        onApplyResult={handleApplyAiDirection}
      />

      <WasmTtsModal
        isOpen={wasmTtsOpen}
        projectName={project.name}
        cues={project.cues}
        selectedCueId={selectedCueId}
        onClose={() => setWasmTtsOpen(false)}
        onApplyAudio={handleApplyWasmTtsAudio}
      />

      <ProjectSettingsModal
        isOpen={projectSettingsOpen}
        projectName={project.name}
        cues={project.cues}
        settings={durationSettings}
        hasCustomVoiceAudio={hasCustomVoiceAudio}
        audioName={audioName}
        effectiveAudioDurationSec={effectiveAudioDurationSec}
        audioEnvelope={isVoiceAudioActive ? audioEnvelope : null}
        voicePlaybackRate={voicePlaybackRate}
        onSave={handleSaveProjectSettings}
        onSaveAndRebalance={handleSaveAndRebalanceProjectSettings}
        onClose={() => setProjectSettingsOpen(false)}
      />

      <OfflineModeModal
        isOpen={offlineModalOpen}
        onClose={() => setOfflineModalOpen(false)}
      />

      <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
