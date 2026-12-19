import { describe, expect, it, vi } from 'vitest';
import { OpenAiVoiceService, speakable } from './voice.service.js';

const models = { transcription: 'stt', speech: 'tts', voice: 'alloy' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('OpenAiVoiceService', () => {
  it('transcribes with the provider and returns the text', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(json({ text: ' hello there ' }));
    const voice = new OpenAiVoiceService(
      models,
      { OPENAI_API_KEY: 'k' },
      fetchImpl,
    );
    expect(
      await voice.transcribe(Buffer.from('a'), 'audio/webm;codecs=opus'),
    ).toBe('hello there');
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/audio/transcriptions');
    expect((init.body as FormData).get('model')).toBe('stt');
  });

  it('reports no speech for an empty transcript (CA18)', async () => {
    const voice = new OpenAiVoiceService(
      models,
      { OPENAI_API_KEY: 'k' },
      vi.fn().mockResolvedValue(json({ text: '  ' })),
    );
    await expect(
      voice.transcribe(Buffer.from('a'), 'audio/webm'),
    ).rejects.toMatchObject({ code: 'no_speech' });
  });

  it('maps provider failures to generic errors without leaking the key', async () => {
    const voice = new OpenAiVoiceService(
      models,
      { OPENAI_API_KEY: 'sk-secret' },
      vi.fn().mockResolvedValue(json({}, 500)),
    );
    const error = await voice
      .transcribe(Buffer.from('a'), 'audio/webm')
      .catch((e: Error) => e);
    expect(error).toMatchObject({ code: 'unavailable' });
    expect((error as Error).message).not.toContain('sk-secret');
    const unreadable = new OpenAiVoiceService(
      models,
      { OPENAI_API_KEY: 'k' },
      vi.fn().mockResolvedValue(json({}, 400)),
    );
    await expect(
      unreadable.transcribe(Buffer.from('a'), 'audio/webm'),
    ).rejects.toMatchObject({ code: 'audio_invalid' });
  });

  it('is unavailable without a key', async () => {
    const voice = new OpenAiVoiceService(models, {}, vi.fn());
    await expect(voice.synthesize('hi')).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('synthesizes speech as mp3', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(Buffer.from('mp3')));
    const voice = new OpenAiVoiceService(
      models,
      { OPENAI_API_KEY: 'k' },
      fetchImpl,
    );
    const speech = await voice.synthesize('Hello **world**');
    expect(speech.mime).toBe('audio/mpeg');
    expect(
      JSON.parse(
        (fetchImpl.mock.calls[0] as [string, RequestInit])[1].body as string,
      ),
    ).toMatchObject({ input: 'Hello world', voice: 'alloy' });
  });
});

describe('speakable', () => {
  it('cuts long text at a sentence boundary under the provider limit', () => {
    const text = `${'Sentence one is here. '.repeat(300)}`;
    const spoken = speakable(text);
    expect(spoken.length).toBeLessThanOrEqual(4000);
    expect(spoken.endsWith('.')).toBe(true);
  });
});
