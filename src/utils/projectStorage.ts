import { StudioProject } from '../types/studio';

const DB_NAME = 'kinetik_studio_db';
const DB_VERSION = 2;
const STORE_AUTOSAVE = 'autosave';
const STORE_MEDIA = 'media';
const CURRENT_KEY = 'current_project';

export type OfflineMediaSlot = 'voice_audio' | 'bg_video' | 'bg_audio';

const MAX_AUDIO_BYTES = 60 * 1024 * 1024; // 60 MB
const MAX_BG_VIDEO_BYTES = 160 * 1024 * 1024; // 160 MB

export interface AutosaveSnapshot {
  project: StudioProject;
  audioBlob?: Blob | null;
  audioName?: string | null;
  bgVideoBlob?: Blob | null;
  bgVideoName?: string | null;
  bgAudioBlob?: Blob | null;
  bgAudioName?: string | null;
  hasCustomBgAudio?: boolean;
  savedAt: number;
}

interface StoredAutosaveRecord {
  project: StudioProject;
  audioName?: string | null;
  bgVideoName?: string | null;
  bgAudioName?: string | null;
  hasCustomBgAudio?: boolean;
  // Legacy v1 inline field kept for seamless read migration
  audioBlob?: Blob | null;
  savedAt: number;
}

function openStudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_AUTOSAVE)) {
        db.createObjectStore(STORE_AUTOSAVE);
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

/**
 * Lightweight project metadata + cue autosave.
 * Keeps heavy binary blobs in a separate `media` store so slider/text edits
 * stay instantaneous on mobile devices even while offline.
 */
export async function saveAutosaveProjectMeta(meta: {
  project: StudioProject;
  audioName?: string | null;
  bgVideoName?: string | null;
  bgAudioName?: string | null;
  hasCustomBgAudio?: boolean;
  savedAt: number;
}): Promise<boolean> {
  try {
    const db = await openStudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_AUTOSAVE, 'readwrite');
      const record: StoredAutosaveRecord = {
        project: meta.project,
        audioName: meta.audioName ?? null,
        bgVideoName: meta.bgVideoName ?? null,
        bgAudioName: meta.bgAudioName ?? null,
        hasCustomBgAudio: Boolean(meta.hasCustomBgAudio),
        savedAt: meta.savedAt,
      };
      tx.objectStore(STORE_AUTOSAVE).put(record, CURRENT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function saveOfflineMediaBlob(
  slot: OfflineMediaSlot,
  blob: Blob | null,
  name?: string | null
): Promise<boolean> {
  try {
    const maxBytes = slot === 'bg_video' ? MAX_BG_VIDEO_BYTES : MAX_AUDIO_BYTES;
    const db = await openStudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA);
      if (!blob || blob.size > maxBytes) {
        store.delete(slot);
      } else {
        store.put({ blob, name: name ?? null, size: blob.size, savedAt: Date.now() }, slot);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    // Gracefully skip on private browsing or storage quota exhaustion
    return false;
  }
}

export async function saveAutosaveSnapshot(snapshot: AutosaveSnapshot): Promise<void> {
  await saveAutosaveProjectMeta({
    project: snapshot.project,
    audioName: snapshot.audioName,
    bgVideoName: snapshot.bgVideoName,
    bgAudioName: snapshot.bgAudioName,
    hasCustomBgAudio: snapshot.hasCustomBgAudio,
    savedAt: snapshot.savedAt,
  });
  if (snapshot.audioBlob !== undefined) {
    await saveOfflineMediaBlob('voice_audio', snapshot.audioBlob ?? null, snapshot.audioName);
  }
  if (snapshot.bgVideoBlob !== undefined) {
    await saveOfflineMediaBlob('bg_video', snapshot.bgVideoBlob ?? null, snapshot.bgVideoName);
  }
  if (snapshot.bgAudioBlob !== undefined) {
    await saveOfflineMediaBlob('bg_audio', snapshot.bgAudioBlob ?? null, snapshot.bgAudioName);
  }
}

export async function loadAutosaveSnapshot(): Promise<AutosaveSnapshot | null> {
  try {
    const db = await openStudioDb();
    const record = await new Promise<StoredAutosaveRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_AUTOSAVE, 'readonly');
      const req = tx.objectStore(STORE_AUTOSAVE).get(CURRENT_KEY);
      req.onsuccess = () => resolve((req.result as StoredAutosaveRecord) || null);
      req.onerror = () => reject(req.error);
    });

    if (!record || !record.project || !Array.isArray(record.project.cues)) {
      db.close();
      return null;
    }

    const readMediaSlot = (slot: OfflineMediaSlot) =>
      new Promise<{ blob: Blob; name: string | null } | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_MEDIA, 'readonly');
          const req = tx.objectStore(STORE_MEDIA).get(slot);
          req.onsuccess = () => {
            const val = req.result as { blob?: Blob; name?: string | null } | undefined;
            if (val && val.blob instanceof Blob) {
              resolve({ blob: val.blob, name: val.name ?? null });
            } else {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });

    const [voiceEntry, bgVideoEntry, bgAudioEntry] = await Promise.all([
      readMediaSlot('voice_audio'),
      readMediaSlot('bg_video'),
      readMediaSlot('bg_audio'),
    ]);
    db.close();

    // Seamless fallback to legacy v1 inline audioBlob
    const resolvedAudioBlob = voiceEntry?.blob ?? record.audioBlob ?? null;
    const resolvedAudioName = voiceEntry?.name ?? record.audioName ?? null;

    return {
      project: record.project,
      audioBlob: resolvedAudioBlob,
      audioName: resolvedAudioName,
      bgVideoBlob: bgVideoEntry?.blob ?? null,
      bgVideoName: bgVideoEntry?.name ?? record.bgVideoName ?? null,
      bgAudioBlob: record.hasCustomBgAudio ? bgAudioEntry?.blob ?? null : null,
      bgAudioName: record.hasCustomBgAudio
        ? bgAudioEntry?.name ?? record.bgAudioName ?? null
        : null,
      hasCustomBgAudio: Boolean(record.hasCustomBgAudio && bgAudioEntry?.blob),
      savedAt: record.savedAt,
    };
  } catch {
    return null;
  }
}

export async function clearAutosaveSnapshot(): Promise<void> {
  try {
    const db = await openStudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_AUTOSAVE, STORE_MEDIA], 'readwrite');
      tx.objectStore(STORE_AUTOSAVE).delete(CURRENT_KEY);
      tx.objectStore(STORE_MEDIA).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

export interface SerializedKinetikProject {
  format: 'kinetik-studio-project';
  version: number;
  exportedAt: string;
  project: StudioProject;
}

export function exportProjectJsonBlob(project: StudioProject): { blob: Blob; filename: string } {
  const payload: SerializedKinetikProject = {
    format: 'kinetik-studio-project',
    version: 1,
    exportedAt: new Date().toISOString(),
    project,
  };
  const safeName =
    (project.name || 'kinetik-project')
      .trim()
      .replace(/[^a-zA-Z0-9_\-\u00C0-\u024F\u1E00-\u1EFF]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'kinetik-project';

  return {
    blob: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    filename: `${safeName}.kinetik.json`,
  };
}

export function parseProjectJsonText(rawText: string): StudioProject {
  const parsed = JSON.parse(rawText);
  const candidate: StudioProject =
    parsed && parsed.format === 'kinetik-studio-project' && parsed.project
      ? parsed.project
      : parsed;

  if (
    !candidate ||
    typeof candidate !== 'object' ||
    !Array.isArray(candidate.cues) ||
    !candidate.typography ||
    !candidate.motion ||
    !candidate.background
  ) {
    throw new Error('File dự án .kinetik.json không đúng định dạng hợp lệ.');
  }
  return candidate;
}
