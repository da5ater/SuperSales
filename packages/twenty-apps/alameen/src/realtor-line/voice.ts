// A voice note on the realtor line (B18 slice 4, #90) becomes text: its bytes go to any speech-to-text service that
// speaks OpenAI's /audio/transcriptions (OpenAI's Whisper, Groq), set by VOICE_BASE_URL, VOICE_API_KEY and
// VOICE_MODEL. The transcript is then read like a typed message; the audio itself is not kept.
import { fetchMedia, type FetchMedia } from 'src/realtor-line/whatsapp';

export type VoiceService = { baseUrl: string; apiKey: string; model: string };

// The key goes with every request, so the service is https, or plain http on this machine (verify's stand-in).
const serviceUrl = (raw: string | undefined): string | null => {
  const value = raw?.trim().replace(/\/+$/, '');
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
    return url.protocol === 'https:' || local ? value : null;
  } catch {
    return null;
  }
};

// null until all three are set: the line then says voice notes are off instead of guessing.
export const voiceServiceOf = (env: Readonly<Record<string, string | undefined>>): VoiceService | null => {
  const baseUrl = serviceUrl(env.VOICE_BASE_URL);
  const apiKey = env.VOICE_API_KEY?.trim();
  const model = env.VOICE_MODEL?.trim();
  return baseUrl && apiKey && model ? { baseUrl, apiKey, model } : null;
};

// Enough for a few minutes of talk; anything longer is cut to what WhatsApp's text limit holds anyway.
const MAX_TRANSCRIPT = 4096;

const EXTENSION: Record<string, string> = { ogg: 'ogg', mpeg: 'mp3', mp4: 'm4a', aac: 'aac', amr: 'amr', webm: 'webm', wav: 'wav' };

// One transcription. Throws with the service's status, never with the key.
export const transcribe = async (
  service: VoiceService,
  audio: { bytes: Uint8Array; mimeType: string },
  fetchImpl: typeof fetch,
): Promise<string> => {
  // The service reads the format from the file name: "audio/ogg; codecs=opus" → voice.ogg.
  const subtype = audio.mimeType.split(/[/;]/)[1]?.trim() ?? '';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio.bytes)], { type: audio.mimeType }), `voice.${EXTENSION[subtype] ?? 'ogg'}`);
  form.append('model', service.model);
  form.append('language', 'ar');
  form.append('response_format', 'json');
  const response = await fetchImpl(`${service.baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${service.apiKey}` },
    body: form,
    // With the voice note's 10 s lookup and 10 s download, at most 35 s of the route's 60.
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`speech-to-text answered ${response.status}`);
  const body: unknown = await response.json();
  const text = typeof body === 'object' && body !== null && 'text' in body && typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw new Error('speech-to-text heard nothing');
  return text.slice(0, MAX_TRANSCRIPT);
};

export type Heard = { outcome: 'heard'; text: string } | { outcome: 'off' } | { outcome: 'failed' };

// A voice note's words: fetched from WhatsApp, then transcribed. 'off' when the service is not set up.
export const hear = async (
  graph: Omit<FetchMedia, 'family'> | null,
  service: VoiceService | null,
  context: { messageId: string },
): Promise<Heard> => {
  if (!service) return { outcome: 'off' };
  if (!graph) return { outcome: 'failed' };
  try {
    // A voice note is a few hundred KB: a shorter download than a video's leaves the route its reply and writes.
    const audio = await fetchMedia({ ...graph, family: 'audio', downloadMs: 10_000 });
    return { outcome: 'heard', text: await transcribe(service, audio, graph.fetch) };
  } catch (error) {
    console.error(`realtor line: voice note ${context.messageId} not heard: ${error instanceof Error ? error.message : String(error)}`);
    return { outcome: 'failed' };
  }
};

export const VOICE_OFF_REPLY = 'الرسايل الصوتية لسه مش شغالة على الخط. اكتبها كتابة لو سمحت.';
export const VOICE_FAILED_REPLY = 'مسمعتش الرسالة الصوتية كويس. ابعتها تاني أو اكتبها.';

// What the line heard, said back first, so the realtor catches a word it got wrong.
export const heardLine = (text: string) => {
  const characters = Array.from(text);
  return `سمعت: «${characters.length > 300 ? `${characters.slice(0, 300).join('')}…` : text}»`;
};
