const VIENEU_SPACE_BASE = 'https://pnnbao-ump-vieneu-tts-v3-turbo.hf.space';
const VIENEU_CALL_URL = `${VIENEU_SPACE_BASE}/gradio_api/call/synthesize`;
const VIENEU_ALLOWED_FILE_PREFIX = `${VIENEU_SPACE_BASE}/gradio_api/file=`;

export const VIENEU_ALLOWED_VOICES = new Set<string>([
  'Hải Đăng',
  'Thiện Minh',
  'Adam bựa',
  'Thiền Tâm Đức',
  'Quang Sơn',
  'Trúc Ly',
  'Mai Anh',
  'Ngọc Huyền',
  'Thùy Dung',
  'Ngọc Trân',
]);

export class VieNeuHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface GradioAudioPayload {
  url?: string;
  path?: string;
}

function parseGradioCompleteEvent(sseText: string): GradioAudioPayload {
  const blocks = sseText.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let eventName = '';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (eventName === 'error') {
      const raw = dataLines.join(' ');
      throw new VieNeuHttpError(
        502,
        raw && raw !== 'null'
          ? `VieNeu-TTS báo lỗi: ${raw}`
          : 'Máy chủ VieNeu-TTS gặp lỗi khi tạo giọng đọc.'
      );
    }
    if (eventName === 'complete' && dataLines.length > 0) {
      const parsed = JSON.parse(dataLines.join('\n')) as unknown;
      if (Array.isArray(parsed) && parsed[0] && typeof parsed[0] === 'object') {
        return parsed[0] as GradioAudioPayload;
      }
    }
  }
  throw new VieNeuHttpError(502, 'Không nhận được dữ liệu âm thanh hoàn chỉnh từ VieNeu-TTS.');
}

export async function synthesizeWithVieNeu(input: {
  text: unknown;
  voice: unknown;
}): Promise<{ wavBuffer: Buffer; contentType: string }> {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text) {
    throw new VieNeuHttpError(400, 'Văn bản cần đọc không được để trống.');
  }
  if (text.length > 800) {
    throw new VieNeuHttpError(400, 'Mỗi câu gửi lên VieNeu-TTS tối đa 800 ký tự.');
  }

  const requestedVoice = typeof input.voice === 'string' ? input.voice.trim() : 'Hải Đăng';
  const voice = VIENEU_ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Hải Đăng';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 50_000);

  try {
    const startRes = await fetch(VIENEU_CALL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [
          text,
          voice,
          null, // ref_audio
          0.8,  // temperature
          25,   // top_k
          0.95, // top_p
          1.2,  // repetition_penalty
          260,  // max_new_frames
          256,  // max_chars
        ],
      }),
      signal: controller.signal,
    });

    if (!startRes.ok) {
      throw new VieNeuHttpError(
        502,
        `Không kết nối được tới máy chủ VieNeu-TTS (HTTP ${startRes.status}).`
      );
    }

    const startJson = (await startRes.json()) as { event_id?: string };
    const eventId = startJson?.event_id;
    if (!eventId || !/^[a-zA-Z0-9_-]{8,128}$/.test(eventId)) {
      throw new VieNeuHttpError(502, 'Phản hồi khởi tạo VieNeu-TTS không hợp lệ.');
    }

    const sseRes = await fetch(`${VIENEU_CALL_URL}/${eventId}`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!sseRes.ok) {
      throw new VieNeuHttpError(
        502,
        `Không đọc được kết quả từ VieNeu-TTS (HTTP ${sseRes.status}).`
      );
    }

    const sseText = await sseRes.text();
    const audioMeta = parseGradioCompleteEvent(sseText);

    let fileUrl = typeof audioMeta.url === 'string' ? audioMeta.url : '';
    if (!fileUrl && typeof audioMeta.path === 'string' && audioMeta.path.startsWith('/')) {
      fileUrl = `${VIENEU_ALLOWED_FILE_PREFIX}${audioMeta.path}`;
    }

    // Bảo vệ SSRF: chỉ chấp nhận URL tệp phát sinh từ chính Space VieNeu-TTS
    if (!fileUrl.startsWith(VIENEU_ALLOWED_FILE_PREFIX)) {
      throw new VieNeuHttpError(502, 'Đường dẫn tệp âm thanh từ VieNeu-TTS không hợp lệ.');
    }

    const wavRes = await fetch(fileUrl, { signal: controller.signal });
    if (!wavRes.ok) {
      throw new VieNeuHttpError(
        502,
        `Không tải được tệp âm thanh từ VieNeu-TTS (HTTP ${wavRes.status}).`
      );
    }

    const arrBuf = await wavRes.arrayBuffer();
    if (arrBuf.byteLength < 44) {
      throw new VieNeuHttpError(502, 'Tệp âm thanh trả về từ VieNeu-TTS bị rỗng.');
    }

    return {
      wavBuffer: Buffer.from(arrBuf),
      contentType: wavRes.headers.get('content-type') || 'audio/wav',
    };
  } catch (err) {
    if (err instanceof VieNeuHttpError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new VieNeuHttpError(504, 'VieNeu-TTS phản hồi quá lâu. Vui lòng thử lại hoặc dùng Piper/VITS.');
    }
    const msg = err instanceof Error ? err.message : 'Lỗi kết nối tới VieNeu-TTS.';
    throw new VieNeuHttpError(502, msg);
  } finally {
    clearTimeout(timeout);
  }
}
