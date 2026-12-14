export type RagConfig = {
  pineconeUrl: string;
  pineconeApiKey: string;
  indexName: string;
  embeddingModel: string;
  embeddingDimension: number;
  maxFilesPerRequest: number;
  maxFileBytes: number;
  maxTextChars: number;
  maxIndexVectors: number;
  chunkSize: number;
  chunkOverlap: number;
};

export const RAG_CONFIG = Symbol('RAG_CONFIG');

// Limits proposed in spec 013, open decision 3.
export const RAG_LIMITS = {
  maxFilesPerRequest: 10,
  maxFileBytes: 10 * 1024 * 1024,
  maxTextChars: 100_000,
  // Pinecone Local documents a cap of 100k records per index.
  maxIndexVectors: 100_000,
} as const;

export function readRagConfig(env: NodeJS.ProcessEnv = process.env): RagConfig {
  return {
    pineconeUrl: (env.PINECONE_URL?.trim() || 'http://localhost:5080').replace(
      /\/+$/,
      '',
    ),
    pineconeApiKey: env.PINECONE_API_KEY?.trim() || 'local',
    indexName: env.RAG_INDEX_NAME?.trim() || 'almanac-rag',
    embeddingModel: env.RAG_EMBEDDING_MODEL?.trim() || 'text-embedding-3-small',
    embeddingDimension: 1536,
    ...RAG_LIMITS,
    chunkSize: 1000,
    chunkOverlap: 150,
  };
}
