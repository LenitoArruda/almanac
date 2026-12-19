# Plano — Personal AI (spec 042)

> Spec: .specs/042-personal-ai-agent.md
> Status: done (QA manual com serviços reais pendente)

## 1. Contexto

Agente fixo, com lógica no código da API, acessado em `/personal-ai`. Reaproveita: autenticação por sessão (016), limites e guardrails dos runs (017/018), Pinecone + embeddings do RAG (013), padrão SSE do `/chat` (040) e o modelo via Mastra `Agent` (só como cliente do modelo, como no runtime).

## 2. Objetivo e critérios de aceite

CA1–CA25 da spec. Mapa de cobertura na seção 8.

## 3. Escopo

### Dentro

- Módulo `apps/api/src/modules/personal-ai/` (config, autorização, banco do agente, memória, conhecimento, web, voz, loop do agente, controller).
- Migration `017_create_personal_ai.sql` (memórias, trechos, auditoria, sinais de uso, papel de banco `personal_ai_agent` com permissões mínimas).
- Rota `/personal-ai` no web, fora do `AppShell`, tema próprio, texto, voz, memórias e auditoria.
- Documentação (`ARCHITECTURE`, `BUSINESS`, `DEVELOPMENT`, `QA`, `.env.example`), evals de rota.

### Fora

Tudo o que a seção "Fora de escopo" da spec lista.

## 4. Abordagem técnica

- **Autorização:** `PERSONAL_AI_ACCOUNTS` (ids ou e-mails, separados por vírgula). Vazia = feature desligada. `PersonalAiGuard` responde `404 Not available` a quem não está na lista. `GET /personal-ai/status` (só sessão) diz `{ available }`.
- **Banco, defesa em profundidade:** (1) papel de banco `personal_ai_agent` (migration) com `SELECT` **apenas** nas tabelas/colunas seguras (lista explícita, deny por padrão: contas, sessões, api keys e token do webhook ficam de fora) e `ALL` só no schema de trabalho da conta; conexão própria via `PERSONAL_AI_DATABASE_URL` (sem ela as tools de banco ficam indisponíveis). (2) Um guarda de SQL (`workspace-sql.ts`): uma instrução, verbos permitidos, DDL só no schema da conta, sem `set_config`/`SET`/`COPY`/funções perigosas, sem referência a schema de outra conta. (3) `statement_timeout` e limite de linhas. Cada conta tem o schema `pai_<hex>`.
- **Loop do agente:** protocolo JSON (como a spec 009): a cada passo o modelo devolve `{"action":"tool"...}` ou `{"action":"answer"...}`; no máximo N passos; tools: `sql`, `remember`, `forget`, `save_knowledge`, `search_knowledge`, `web_search`, `web_fetch`. Conteúdo lido de tools entra como dado marcado (anti-injeção). A resposta passa por `checkOutput` (018) antes de ir à tela; a "streaming" é a resposta verificada em trechos (mesmo modelo do `/chat`).
- **Aprendizado:** memórias (texto + categoria) em Postgres, injetadas por relevância e recência; passe de aprendizado após a resposta (modelo extrai fatos duráveis; filtro de "nunca memoriza": credenciais, pagamento, identificação); sinais de uso (rótulo do tipo de pedido + contagem) geram a memória de padrão ao repetir.
- **Conhecimento:** `chunkText` (RAG) → Postgres (`personal_ai_chunks`, fonte durável) + Pinecone no namespace `pai:<conta>`. Busca vetorial; se o índice estiver vazio/indisponível, reindexa do relacional ou cai para busca textual.
- **Web:** `web_fetch` com proteção SSRF (http/https, IP público, tamanho, tempo, redirecionamento revalidado); `web_search` via buscador sem chave (DuckDuckGo HTML), falha vira "indisponível".
- **Voz:** OpenAI `audio/transcriptions` e `audio/speech` por `fetch` (reusa `OPENAI_API_KEY`); áudio bruto descartado. Resposta de voz em JSON `{ transcript, text, audio(base64), mime }`.
- **Limites:** `validateRunInputSize`, admissão por conta (`RunAdmission`-like local, frequência/simultaneidade), orçamento de tokens, prazo, guardrails de entrada/saída.
- **Web:** página própria, `MediaRecorder`, player, painéis de memórias e auditoria, estados da spec.

## 5. Arquivos e áreas afetadas

- `apps/api/migrations/017_create_personal_ai.sql`, `apps/api/src/modules/personal-ai/*`, `apps/api/src/app.module.ts`, `apps/api/evals/route-matrix.eval.ts` (rotas novas), `.env.example`.
- `apps/web/src/pages/personal-ai-page.tsx`, `apps/web/src/components/personal-ai/*`, `apps/web/src/lib/api/personal-ai.ts`, rota em `App`/router.
- Docs: `.docs/ARCHITECTURE.md`, `BUSINESS.md`, `DEVELOPMENT.md`, `QA.md`, `.specs/README.md`.

## 6. Passos de implementação

- [x] 1. Migration + config + autorização + status (CA1, CA2, CA24)
- [x] 2. Guarda de SQL e acesso ao banco do agente (CA4–CA7)
- [x] 3. Stores, memórias e aprendizado (CA8–CA10)
- [x] 4. Conhecimento em trechos + vetorial + reconstrução (CA11, CA12)
- [x] 5. Web fetch/search seguros (CA13, CA14)
- [x] 6. Voz: transcrever e sintetizar (CA15–CA18)
- [x] 7. Loop do agente + guardrails/limites + auditoria (CA3, CA19–CA22)
- [x] 8. Controller (SSE, voz, memórias, auditoria) + módulo
- [x] 9. Web `/personal-ai` (CA1, CA15–CA17, CA21, CA23)
- [x] 10. Testes, evals de rota, lint, types, build
- [x] 11. Documentação e relatório

## 7. Riscos e mitigação

Ver seção 6 da spec. Extra: a tool `sql` é a maior superfície; tem 3 camadas (papel, guarda, timeout) e testes de ataque. O papel de banco precisa de `CREATEROLE` na migration; sem ele a migration só avisa e a feature de banco fica desligada.

## 8. Plano de testes

Unitários (Vitest) por módulo: guarda de SQL (ataques), stores fake, memória/aprendizado, conhecimento + reconstrução, SSRF do web fetch, voz com `fetch` simulado, loop do agente com modelo simulado, controller (rotas, autorização, SSE, voz), evals de rota. Web: testes de página com `MediaRecorder` e `fetch` simulados.

Cobertura: CA1/2 controller+web; CA3 loop+controller; CA4–7 sql-guard+loop; CA8–10 memory; CA11–12 knowledge; CA13–14 web+loop; CA15–18 voice+web; CA19–20 loop; CA21 web+controller; CA22 audit; CA23 web; CA24 stores; CA25 manual.

## 9. QA manual

Com `OPENAI_API_KEY`, `PERSONAL_AI_ACCOUNTS` e o papel de banco configurados: consulta, criar tabela, aprender preferência em nova sessão, guardar e recuperar trecho, web, gravar e ouvir resposta; negar credenciais e escrita na plataforma.

## 10. Rollout e rollback

Nasce desligada (`PERSONAL_AI_ACCOUNTS` vazio). Migration só aditiva. Rollback: esvaziar a lista.
