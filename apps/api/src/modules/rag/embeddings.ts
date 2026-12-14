import { z } from 'zod';
import { RagUnavailableError } from './rag.errors.js';

const EMBEDDINGS_URL = 'https://api.openai.com/v1/embeddings';
const BATCH_SIZE = 100;
const TIMEOUT_MS = 60_000;

const responseSchema = z.object({
  data: z.array(
    z.object({ index: z.number(), embedding: z.array(z.number()) }),
  ),
});

export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
  assertConfigured(): void;
}

/** OpenAI embeddings through fetch (spec 013, open decision 4). */
export class OpenAiEmbedder implements Embedder {
  constructor(
    private readonly model: string,
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  assertConfigured(): void {
    if (!this.env.OPENAI_API_KEY?.trim()) {
      throw new RagUnavailableError(
        'embeddings',
        'The embeddings provider is not configured.',
      );
    }
  }

  async embed(texts: string[]): Promise<number[][]> {
    this.assertConfigured();
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
      const batch = texts.slice(i, i + BATCH_SIZE);
      vectors.push(...(await this.embedBatch(batch)));
    }
    return vectors;
  }

  private async embedBatch(input: string[]): Promise<number[][]> {
    let response: Response;
    try {
      response = await this.fetchImpl(EMBEDDINGS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.env.OPENAI_API_KEY?.trim() ?? ''}`,
        },
        body: JSON.stringify({ model: this.model, input }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new RagUnavailableError(
        'embeddings',
        'The embeddings provider could not be reached.',
      );
    }
    if (!response.ok) {
      throw new RagUnavailableError(
        'embeddings',
        `The embeddings provider refused the request (${response.status}).`,
      );
    }
    const parsed = responseSchema.safeParse(await response.json());
    if (!parsed.success || parsed.data.data.length !== input.length) {
      throw new RagUnavailableError(
        'embeddings',
        'The embeddings provider returned an unexpected response.',
      );
    }
    return parsed.data.data
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((item) => item.embedding);
  }
}
