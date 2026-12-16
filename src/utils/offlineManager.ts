import { CURATED_GOOGLE_FONTS, ensureGoogleFontLoaded } from './googleFonts';

export const FFMPEG_CACHE_NAME = 'kinetik-ffmpeg-core-v1';

export const FFMPEG_CORE_CDN_BASES = [
  'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm',
  'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm',
];

export const CORE_OFFLINE_FONT_IDS = [
  'Be Vietnam Pro',
  'Montserrat',
  'Plus Jakarta Sans',
  'Anton',
  'Oswald',
  'Archivo',
  'Manrope',
  'Playfair Display',
  'Fraunces',
  'Lora',
  'JetBrains Mono',
  'Bricolage Grotesque',
];

export interface OfflineDiagnostics {
  isOnline: boolean;
  swControlled: boolean;
  swSupported: boolean;
  storagePersisted: boolean;
  usageMB: number;
  quotaMB: number;
  ffmpegCached: boolean;
  webCodecsSupported: boolean;
  fontsCachedCount: number;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return false;
    }
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function isFFmpegCoreCached(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(FFMPEG_CACHE_NAME);
    const keys = await cache.keys();
    const hasJs = keys.some((r) => r.url.includes('ffmpeg-core.js'));
    const hasWasm = keys.some((r) => r.url.includes('ffmpeg-core.wasm'));
    return hasJs && hasWasm;
  } catch {
    return false;
  }
}

export async function readCachedFFmpegFile(
  filename: 'ffmpeg-core.js' | 'ffmpeg-core.wasm'
): Promise<Response | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(FFMPEG_CACHE_NAME);
    for (const base of FFMPEG_CORE_CDN_BASES) {
      const hit = await cache.match(`${base}/${filename}`);
      if (hit && hit.ok) return hit;
    }
    // Fallback substring search in case Workbox cached an alternate URL
    const keys = await cache.keys();
    const matched = keys.find((req) => req.url.endsWith(`/${filename}`));
    if (matched) {
      const res = await cache.match(matched);
      if (res && res.ok) return res;
    }
    return null;
  } catch {
    return null;
  }
}

export async function writeCachedFFmpegFile(url: string, response: Response): Promise<void> {
  if (typeof caches === 'undefined' || !response.ok) return;
  try {
    const cache = await caches.open(FFMPEG_CACHE_NAME);
    await cache.put(url, response.clone());
  } catch {
    // Ignore storage quota errors
  }
}

export async function precacheFFmpegCore(
  onStatus?: (msg: string) => void
): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

  const cache = await caches.open(FFMPEG_CACHE_NAME);
  for (const base of FFMPEG_CORE_CDN_BASES) {
    try {
      onStatus?.('Đang tải ffmpeg-core.js...');
      const jsUrl = `${base}/ffmpeg-core.js`;
      const jsRes = await fetch(jsUrl, { mode: 'cors' });
      if (!jsRes.ok) continue;
      await cache.put(jsUrl, jsRes.clone());

      onStatus?.('Đang tải bộ mã hóa FFmpeg WebAssembly (~30 MB)...');
      const wasmUrl = `${base}/ffmpeg-core.wasm`;
      const wasmRes = await fetch(wasmUrl, { mode: 'cors' });
      if (!wasmRes.ok) continue;
      await cache.put(wasmUrl, wasmRes.clone());

      await requestPersistentStorage();
      onStatus?.('Đã lưu bộ xuất video dự phòng vào máy.');
      return true;
    } catch {
      // Try next CDN base
    }
  }
  return false;
}

export async function precacheCoreFonts(
  onProgress?: (done: number, total: number, currentFont: string) => void
): Promise<number> {
  const validFonts = CORE_OFFLINE_FONT_IDS.filter((id) =>
    CURATED_GOOGLE_FONTS.some((f) => f.id === id)
  );
  let loaded = 0;
  for (let i = 0; i < validFonts.length; i++) {
    const name = validFonts[i];
    onProgress?.(i, validFonts.length, name);
    const ok = await ensureGoogleFontLoaded(name);
    if (ok) loaded++;
  }
  onProgress?.(validFonts.length, validFonts.length, '');
  await requestPersistentStorage();
  return loaded;
}

export async function getOfflineDiagnostics(): Promise<OfflineDiagnostics> {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const swSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  let swControlled = false;
  if (swSupported) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      swControlled = Boolean(navigator.serviceWorker.controller || reg?.active);
    } catch {
      swControlled = false;
    }
  }

  let storagePersisted = false;
  let usageMB = 0;
  let quotaMB = 0;
  try {
    if (navigator.storage?.persisted) {
      storagePersisted = await navigator.storage.persisted();
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usageMB = (est.usage ?? 0) / (1024 * 1024);
      quotaMB = (est.quota ?? 0) / (1024 * 1024);
    }
  } catch {
    // ignore estimate failures
  }

  let fontsCachedCount = 0;
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open('google-fonts-cache');
      const keys = await cache.keys();
      fontsCachedCount = keys.length;
    }
  } catch {
    fontsCachedCount = 0;
  }

  const webCodecsSupported =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  const ffmpegCached = await isFFmpegCoreCached();

  return {
    isOnline,
    swControlled,
    swSupported,
    storagePersisted,
    usageMB,
    quotaMB,
    ffmpegCached,
    webCodecsSupported,
    fontsCachedCount,
  };
}
