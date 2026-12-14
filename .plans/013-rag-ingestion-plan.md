# Plano — Banco vetorial local e ingestão em /rag

> Spec: .specs/013-rag-ingestion.md
> Status: done

## 1. Contexto

Spec 013: Pinecone Local (Docker, em memória, em fim de vida) como única fonte de dados externa e página/API de ingestão em `/rag`. Nada no repositório usa Docker, Pinecone ou embeddings hoje.

## 2. Objetivo e critérios de aceite

CA1–CA16 da spec. Mapeamento em "Plano de testes".

## 3. Escopo

### Dentro

`docker-compose.yml` (Pinecone Local), módulo `rag` na API (ingestão de texto e arquivos, listagem, remoção), página `/rag` e link **RAG** no menu, docs e `.env.example`.

### Fora

Consulta pelos agentes, persistência durável, OCR, paginação (spec, seção 3).

## 4. Abordagem técnica

- **Pinecone via REST (`fetch`)**, sem SDK: o plano de controle fica em `PINECONE_URL` (padrão `http://localhost:5080`) e o host do índice vem de `describe index`. Menos uma dependência e comportamento explícito contra o emulador (verificado manualmente: upsert, list por prefixo, fetch e delete por ids funcionam; delete por filtro não é suportado em serverless, então o delete é por ids).
- **A lista de documentos vem do próprio banco vetorial** (CA11): cada documento grava um registro-manifesto `doc:<id>` (nome, origem, tipo, tamanho, nº de trechos, data) e seus trechos `chunk:<id>#<n>` (texto no metadata). Listar = `list` por prefixo `doc:` + `fetch`. Reiniciar o banco esvazia a lista sem nenhum estado paralelo para dessincronizar. Sem tabela no PostgreSQL, sem migração.
- **Ordem de escrita (CA9):** trechos primeiro, manifesto por último; em falha, apaga os trechos pelos ids determinísticos (best effort). Só o manifesto torna o documento visível.
- **Índice criado sob demanda** (CA2): `almanac-rag`, dimensão 1536, cosseno; recriado se o banco foi reiniciado (cache do host é invalidado em erro).
- **Embeddings:** OpenAI `text-embedding-3-small` (1536) via `fetch`, mesma `OPENAI_API_KEY` (decisão aberta 4). Sem chave → 503 identificando a dependência.
- **Extração:** `.md`/`.txt` UTF-8; `.pdf` com `unpdf`; `.docx` com `mammoth`; `.doc` com `word-extractor`. Validação por assinatura do arquivo (CA8) antes de extrair.
- **Trechos:** ~1000 caracteres com 150 de sobreposição, quebrando em parágrafo/frase quando possível.
- **Limites (decisão aberta 3):** 10 arquivos/envio, 10 MB/arquivo (rejeição por arquivo), 100.000 caracteres/texto, 100.000 vetores no índice (CA13, conferido por `describe_index_stats`). O multer tem teto duro de 50 MB por arquivo (aborta o envio inteiro) só como proteção. **Desvio da spec §5:** os limites são constantes no código (`RAG_LIMITS`), não variáveis do `.env.example`; as únicas variáveis são endereço, chave e índice do banco e o modelo de embeddings. Lotes: 25 vetores por upsert (100 gera ~3,2 MB e o Pinecone Local derruba a conexão acima de ~2 MB; achado no QA real), 100 textos por chamada de embeddings, 1000 ids por delete.
- **Endpoints:** `POST /rag/texts`, `POST /rag/files` (multipart, campo `files`), `GET /rag/documents`, `DELETE /rag/documents/:id` (204, idempotente). Resposta de arquivos: `{results:[{name,status:'ingested'|'rejected'|'failed',document?,reason?}]}`.
- **Boot:** nenhuma variável de `/rag` é obrigatória no boot.
- **Web:** rota `/rag`, `RagPage`, hooks react-query, `apiRequest` ganha suporte a `FormData`; item de menu **RAG** (desktop e gaveta).

- **Tools de consulta (pedido do usuário, spec ampliada):** `rag.search` (embedding da pergunta + `query` com filtro `kind = chunk`, títulos vindos dos manifestos) e `rag.list_sources`; o `ToolContext` ganha `rag` (opcional) e `AgentsModule` importa `RagModule`.

## 5. Arquivos e áreas afetadas

`docker-compose.yml`, `.env.example`, `apps/api/src/modules/rag/*`, `apps/api/src/app.module.ts`, `apps/api/package.json`; `apps/web/src/pages/rag-page.tsx`, `components/rag/*`, `hooks/rag.ts`, `lib/api/rag.ts`, `lib/api/client.ts`, `lib/api/types.ts`, `routes.tsx`, `components/layout/app-shell.tsx`; docs (`BUSINESS`, `ARCHITECTURE`, `DEVELOPMENT`, `README`, `.specs/README`).

## 6. Passos de implementação

- [x] 1. Docker Compose + `.env.example`
- [x] 2. API: config, chunker, extração, embeddings, cliente Pinecone
- [x] 3. API: `RagService`, controller, módulo
- [x] 4. API: testes unitários
- [x] 5. Web: cliente, hooks, página, menu, rota
- [x] 6. Web: testes
- [x] 7. Docs, lint, types, build, QA manual com o Pinecone Local real

## 7. Riscos e mitigação

Pinecone Local sem manutenção/volátil (aviso na UI, lista derivada do banco); `.doc` binário (rejeição por arquivo); custo/privacidade dos embeddings (decisão aberta 4); manifesto também é um vetor (a spec de consulta deve filtrar `kind = chunk`).

## 8. Plano de testes

API (Vitest, banco e embeddings simulados): chunker; extração por formato + conteúdo inválido (CA6–CA8); serviço: texto válido/vazio/longo (CA4–CA5), falha parcial entre arquivos (CA7), sem sobras (CA9), capacidade (CA13), listagem ordenada e vazia (CA10–CA11), remoção idempotente (CA12), dependências indisponíveis (CA3); controller. Web (Vitest + MSW): menu (CA14), página (CA15–CA16), remoção com confirmação, aviso de volatilidade, erro/tentar de novo (CA3).

## 9. QA manual

Roteiro da seção 7 da spec, executado contra o Pinecone Local real (`docker compose up -d`), com `OPENAI_API_KEY` quando disponível.

## 10. Rollout e rollback

Aditivo e isolado em `/rag`; reverter = remover módulo, rota e `docker-compose.yml`. Sem migração.
