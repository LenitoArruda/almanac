import { Module } from '@nestjs/common';
import { CacheService } from '../cache/cache.service.js';
import { RagController } from './rag.controller.js';
import { RAG_CONFIG, readRagConfig } from './rag.config.js';
import { RAG_EMBEDDER, RAG_STORE, RagService } from './rag.service.js';
import { OpenAiEmbedder } from './embeddings.js';
import { PineconeVectorStore } from './vector-store.js';

@Module({
  controllers: [RagController],
  exports: [RagService, RAG_STORE, RAG_EMBEDDER],
  providers: [
    { provide: RAG_CONFIG, useFactory: () => readRagConfig() },
    {
      provide: RAG_STORE,
      useFactory: (config: ReturnType<typeof readRagConfig>) =>
        new PineconeVectorStore(config),
      inject: [RAG_CONFIG],
    },
    {
      provide: RAG_EMBEDDER,
      useFactory: (config: ReturnType<typeof readRagConfig>) =>
        new OpenAiEmbedder(config.embeddingModel),
      inject: [RAG_CONFIG],
    },
    {
      provide: RagService,
      useFactory: (
        config: ReturnType<typeof readRagConfig>,
        store: PineconeVectorStore,
        embedder: OpenAiEmbedder,
        cache: CacheService,
      ) => new RagService(config, store, embedder, cache),
      inject: [RAG_CONFIG, RAG_STORE, RAG_EMBEDDER, CacheService],
    },
  ],
})
export class RagModule {}
