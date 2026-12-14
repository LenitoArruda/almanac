# Plano — Cache em duas camadas (Redis e PostgreSQL)

> Spec: .specs/014-agent-cache.md
> Status: done

## 1. Contexto

Evitar chamadas repetidas ao LLM e à busca `rag.search` (embedding OpenAI + Pinecone) para o mesmo input. Duas camadas: Redis (rápida, TTL curto) e PostgreSQL (durável, TTL longo).

## 2. Objetivo e critérios de aceite

CA1–CA18 da spec. Mapeamento:

| CA                   | Onde é coberto                                                       |
| -------------------- | -------------------------------------------------------------------- |
| CA1–CA3              | `cache.service.spec.ts` (chave) + `agent-runtime.cache.spec.ts`      |
| CA4–CA5              | `rag.service.cache.spec.ts` (hit e invalidação por ingestão/remoção) |
| CA6–CA10, CA11, CA12 | `cache.service.spec.ts` (camadas falsas)                             |
| CA13                 | `cache.service.spec.ts` (disabled) + runtime spec                    |
| CA14                 | `agent-loop.spec.ts` (selo na transição) + `run-history.test.tsx`    |
| CA15–CA16            | `cache.controller.spec.ts`                                           |
| CA17                 | `cache.service.spec.ts` (mascaramento, chave hash)                   |
| CA18                 | `agent-runtime.cache.spec.ts` (mesmo output/status com e sem cache)  |

## 3. Escopo

### Dentro

Módulo `cache` (config, camadas Redis/PG, serviço, controller), migration, integração no runtime (LLM) e no `RagService.search`, selo no histórico do run (API + web), Redis no docker-compose, docs.

### Fora

Cache semântico, tools com efeito, embeddings de ingestão, tela de administração.

## 4. Abordagem técnica

- `CacheService.getOrCompute(scope, keyParts, compute, { cacheable })`: leitura L1 → L2 → origem; hit em L2 repõe L1; origem grava nas duas (best-effort, `allSettled`). Erros de camada são logados e viram miss. Erro da origem propaga sem gravar.
- Chave = `sha256(JSON.stringify(keyParts))`; o texto do input nunca fica em claro. Valor serializado com segredos mascarados (deep-mask nas strings), limitado por `CACHE_MAX_ENTRY_BYTES`.
- LLM: `keyParts` = agente, modelo, temperatura, instruções, modo e input completo (prompt/perception ou conversa). Isolamento por agente (decisão aberta 1).
- `rag.search`: `keyParts` = pergunta normalizada (espaços) + `topK` clampado. Invalidação: ingestão e remoção limpam o escopo `rag.search` nas duas camadas (em vez de uma "versão do corpus" persistida, que precisaria de armazenamento próprio e se perderia a cada restart; o efeito para o usuário é o mesmo). Risco residual: busca em voo durante uma ingestão pode regravar resultado antigo, limitado pelo TTL.
- Redis opcional: cliente com `disableOfflineQueue`, conexão em background e reconexão; sem Redis o serviço usa só o PG.
- PG: tabela `cache_entries` com `expires_at`; leitura ignora expiradas; limpeza periódica (intervalo no `onModuleInit`, `unref`).
- Selo: `cache?: 'redis' | 'postgres'` nas transições (`acting`/`achieved`/`iterating` para o LLM; `observing` para `rag.search`).
- Nova dependência: `redis` (node-redis oficial). Alternativas: `ioredis` (mais pesado, sem vantagem aqui), `@nestjs/cache-manager` (abstração de camada única, não modela as duas camadas com degradação por camada).

## 5. Arquivos e áreas afetadas

- Novos: `apps/api/migrations/010_create_cache_entries.sql`, `apps/api/src/modules/cache/*`, specs.
- Alterados: `app.module.ts`, `rag.module.ts`, `rag.service.ts`, `agent-runtime.service.ts`, `agent-loop.ts`, `docker-compose.yml`, `.env.example`, `apps/api/package.json`/`bun.lock`, web (`types.ts`, `run-history.tsx`), docs (`ARCHITECTURE.md`, `DEVELOPMENT.md`), specs README.

## 6. Passos de implementação

- [x] 1. Migration, config e camadas (Redis/PG)
- [x] 2. `CacheService` + testes
- [x] 3. Controller `/cache` + módulo + testes
- [x] 4. Integração no `RagService` (busca e invalidação) + testes
- [x] 5. Integração no runtime/loop (LLM, selo) + testes
- [x] 6. Web: selo no histórico + teste
- [x] 7. docker-compose, `.env.example`, docs
- [x] 8. lint, types, test, build, QA manual

## 7. Riscos e mitigação

Ver spec §6. Redis ausente no boot não pode travar a API (conexão não bloqueante). Resposta velha: TTL + limpeza + `CACHE_ENABLED=false`.

## 8. Plano de testes

Vitest com camadas falsas em memória (sem Redis/PG reais); testes de controller com Supertest; teste de interface do selo.

## 9. QA manual

`docker compose up -d`, `bun run --filter=api db:migrate`, rodar o mesmo agente duas vezes e ver o selo na segunda; parar o Redis e repetir; ingerir documento e ver a busca voltar à origem.

## 10. Rollout e rollback

Liga/desliga por `CACHE_ENABLED`. Migration aditiva (tabela nova); rollback = desligar a flag e, se quiser, `DROP TABLE cache_entries`.
