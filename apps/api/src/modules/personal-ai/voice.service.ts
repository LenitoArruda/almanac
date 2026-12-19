import { PersonalAiError } from './personal-ai.types.js';

export interface VoiceService {
  /** Audio to text; throws `PersonalAiError` (`no_speech`, `unavailable`). */
  transcribe(audio: Buffer, mime: string): Promise<string>;
  /** Text to speech; throws `PersonalAiError('unavailable')`. */
  synthesize(text: string): Promise<{ audio: Buffer; mime: string }>;
}

export const VOICE_SERVICE = Symbol('VOICE_SERVICE');

const BASE = 'https://api.openai.com/v1/audio';
const TIMEOUT_MS = 60_000;
/** The speech endpoint accepts up to 4096 characters. */
const MAX_SPOKEN_CHARS = 4000;

/** Audio extensions by MIME type, so the provider can tell the container. */
function extensionOf(mime: string): string {
  if (/mp4|m4a|aac/i.test(mime)) return 'm4a';
  if (/mpeg|mp3/i.test(mime)) return 'mp3';
  if (/wav/i.test(mime)) return 'wav';
  if (/ogg/i.test(mime)) return 'ogg';
  return 'webm';
}

export function speakable(text: string): string {
  const clean = text.replace(/[*_`#>]+/g, '').trim();
  if (clean.length <= MAX_SPOKEN_CHARS) return clean;
  const cut = clean.slice(0, MAX_SPOKEN_CHARS);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
  return end > MAX_SPOKEN_CHARS / 2 ? cut.slice(0, end + 1) : cut;
}

/** OpenAI transcription and speech through fetch (spec 042, decision 5). */
export class OpenAiVoiceService implements VoiceService {
  constructor(
    private readonly models: {
      transcription: string;
      speech: string;
      voice: string;
    },
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private key(): string {
    const key = this.env.OPENAI_API_KEY?.trim();
    if (!key) {
      throw new PersonalAiError('unavailable', 'Voice is not configured.');
    }
    return key;
  }

  async transcribe(audio: Buffer, mime: string): Promise<string> {
    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(audio)], { type: mime }),
      `voice.${extensionOf(mime)}`,
    );
    form.append('model', this.models.transcription);
    let response: Response;
    try {
      response = await this.fetchImpl(`${BASE}/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.key()}` },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof PersonalAiError) throw error;
      throw new PersonalAiError(
        'unavailable',
        'Voice transcription is not available right now.',
      );
    }
    if (response.status === 400) {
      throw new PersonalAiError(
        'audio_invalid',
        'That audio could not be read.',
      );
    }
    if (!response.ok) {
      throw new PersonalAiError(
        'unavailable',
        'Voice transcription is not available right now.',
      );
    }
    const body = (await response.json().catch(() => ({}))) as {
      text?: unknown;
    };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (text === '') {
      throw new PersonalAiError(
        'no_speech',
        'No speech was recognized in that audio.',
      );
    }
    return text;
  }

  async synthesize(text: string): Promise<{ audio: Buffer; mime: string }> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${BASE}/speech`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.key()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.models.speech,
          voice: this.models.voice,
          input: speakable(text),
          response_format: 'mp3',
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof PersonalAiError) throw error;
      throw new PersonalAiError(
        'unavailable',
        'Voice reply is not available right now.',
      );
    }
    if (!response.ok) {
      throw new PersonalAiError(
        'unavailable',
        'Voice reply is not available right now.',
      );
    }
    return {
      audio: Buffer.from(await response.arrayBuffer()),
      mime: 'audio/mpeg',
    };
  }
}
