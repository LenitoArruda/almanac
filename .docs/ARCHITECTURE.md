# ARCHITECTURE.md — Arquitetura

> **Status:** ativo · **Atualizado em:** 2026-12-17

Este documento descreve a estrutura do monorepo, a stack, o fluxo de dados alvo e as decisões arquiteturais do projeto.

---

## 1. Visão geral

**multi-agents** é um monorepo para gerenciamento de agentes customizados, personalizados e privados. O sistema expõe uma API para as regras de negócio e uma interface web para operação do ciclo de vida dos agentes (criar, listar, atualizar, remover, executar e verificar).

Estado atual:

- ✅ Monorepo com Turborepo + Bun
- ✅ `apps/api` com NestJS 12 (ESM) e observabilidade via `@nestjs/observe`
- ✅ `packages/typescript-config` compartilhado (disponível; `apps/api` mantém `tsconfig` próprio com `strict`)
- ✅ `packages/eslint-config` compartilhado
- ✅ Domínio de agentes (CRUD + triggers webhook/cron + disparo mínimo via Mastra)
- ✅ Persistência PostgreSQL (`pg` + migration SQL) para agentes
- ✅ `apps/web` com React + Vite + Tailwind + shadcn/ui (console de agentes, spec 002)
- ✅ CORS na API restrito à origem `WEB_ORIGIN`
- ✅ Modelo/temperatura/status por agente, execução manual síncrona (`POST /agents/:id/run`) e histórico de runs persistido (`GET /agents/:id/runs`, spec 003)
- ✅ Tools de agentes: registro central (`GET /tools`), habilitação por agente e tool `get_temperature` via Open-Meteo (spec 004)
- ✅ Tools `run_command` (allowlist, sem shell), `web_search` (fetch em google.com; hoje bloqueado pelo Google) e `openai` (specs 006–008, verificação real pendente)
- ✅ Trigger `agent`: ao fim de um run bem-sucedido, executa outro agente ativo; limite de profundidade `AGENT_CHAIN_MAX_DEPTH` (spec 005)
- ✅ Loop do agente controlado pela plataforma (Perceber → Raciocinar → Agir → Observar → Iterar) com estado, objetivo e transições registradas no histórico de runs (spec 009); a Mastra é usada só como cliente do modelo
- ✅ Memória dos agentes como tools (spec 012): longo prazo (fatos chave/valor persistidos por agente, até 100 chaves: `memory.save`, `memory.forget`, `memory.recall`) e curto prazo (notas só do run: `memory.soft.save`); os fatos principais são injetados na percepção do loop e a consulta somente leitura é `GET /agents/:id/memory`. Só no modo loop
- ✅ Ingestão de conhecimento em `/rag` (spec 013): banco vetorial Pinecone Local em Docker (`docker compose up -d`, em memória, sem manutenção desde 2026-10-07: os dados somem ao reiniciar), acessado por REST (`fetch`); embeddings OpenAI `text-embedding-3-small`. A lista de documentos vem do próprio banco (registro `doc:<id>` + trechos `chunk:<id>#<n>`), então nunca diverge dele. Endpoints: `POST /rag/texts`, `POST /rag/files`, `GET /rag/documents`, `DELETE /rag/documents/:id`. Opcional no boot Os agentes consultam o corpus pelas tools `rag.search` (busca semântica, top-k trechos) e `rag.list_sources` (só metadados), habilitáveis por agente no modo Loop.
- ✅ Cache em duas camadas (spec 014): Redis (memória, TTL 1 h) e PostgreSQL (`cache_entries`, TTL 24 h) para a geração do modelo e para `rag.search` (embedding + Pinecone). Leitura Redis → PostgreSQL → origem; uma falha de camada vira miss e nunca derruba o run. Chave = hash do input completo + agente/modelo/temperatura/instruções (isolamento por agente); ingestão e remoção em `/rag` limpam o escopo `rag.search`. Endpoints `GET /cache/stats` e `DELETE /cache[?scope=llm|rag.search]`; o histórico do run marca as etapas servidas pelo cache. Desligável por `CACHE_ENABLED=false`
- ✅ Aprovação prévia (spec 015): `agents.requires_approval`. Em agente com o toggle ligado, `execute()` só faz a fase de plano (uma geração do modelo, sem tools, estado `planning`) e estaciona o run em `awaiting_approval` com o plano gravado (sobrevive a reinício; guarda histórico e origem para executar depois). `POST /agents/:id/run` responde `202 { runId, status, plan }`; `POST /agents/:id/runs/:runId/approve` reivindica o run de forma atômica e executa o loop retomando a linha do tempo (`200 { output }`; `409` se já decidido ou agente não ativo) e `…/reject` (`{ reason? }` ≤ 500) encerra como `rejected` sem executar nem encadear. Webhook, cron e encadeamento pausam do mesmo modo. Migration `011`
- ✅ Tool `github.create_issue` (spec 020, `modules/tools/github-issue.tool.ts` e `github-cli.ts`): executa o `gh` sem shell (título e rótulos como elementos do vetor de argumentos, corpo por stdin), no repositório fixo da configuração, com o ambiente do processo filho reduzido ao que o `gh` precisa. O limite por run vive em `ToolContext.issueQuota` (um objeto por run, criado no runtime); sem ele a tool recusa. Falhas viram mensagens fixas (nunca a saída do `gh`, token ou caminho). Verificação real pendente (CA11)
- ✅ Servidor MCP (spec 024, `modules/mcp/`): Streamable HTTP **stateless** em `POST /mcp` (`GET`/`DELETE` respondem `405`), feito com `@modelcontextprotocol/sdk`; um `McpServer` novo por requisição, com as tools `list_agents`, `create_agent` e `update_agent` sobre o `AgentsService` (mesma validação, unicidade, triggers e guardrails da API; erros viram resultado `isError` com mensagem sem stack). Desde a spec 025 a rota exige **API key como Bearer** (`@ApiKeyOnly()`: sem chave, ou só com cookie, responde `401`) e cada chamada age na **conta da chave**; `MCP_ACCOUNT_EMAIL` foi aposentada e `/mcp` deixou a lista de rotas públicas dos evals. O token do webhook é removido dos resultados. Conectar o MCP Inspector: `npx @modelcontextprotocol/inspector`, transporte _Streamable HTTP_, URL `http://localhost:3333/mcp`, cabeçalho `Authorization: Bearer <API key criada no console>`.
- ⏳ Verificação de agente e streaming

---

## 2. Estrutura do repositório

```text
.
├── apps/
│   ├── api/                 # NestJS — API do produto
│   └── web/                 # React + Vite — console de agentes (spec 002)
├── .github/workflows/       # CI: `pr-qa.yml` (QA do PR com agente da Claude, spec 023), `issue-agent.yml` (issue → PR com agente da OpenAI, spec 021), `pr-review.yml` (code review do PR com agente da OpenAI, spec 022)
├── packages/
│   ├── eslint-config/       # Configurações ESLint compartilhadas
│   ├── issue-agent/         # Lógica testável e CLI do agente issue → PR (spec 021); fora do runtime da API
│   ├── pr-qa/               # Lógica testável e CLI do QA do PR (spec 023) e do code review do PR (`src/review/`, spec 022); fora do runtime da API
│   └── typescript-config/   # Configurações TypeScript compartilhadas
├── .docs/                   # Documentação do projeto (fonte de verdade)
├── .specs/                  # Specs de features
├── .plans/                  # Planos de execução
├── scripts/                 # Scripts de suporte ao repositório
├── turbo.json
├── package.json
└── bun.lock
```

Estrutura atual de `apps/api` (resumo):

```text
apps/api/
├── migrations/
│   ├── 001_create_agents.sql
│   ├── 002_add_agent_model_settings.sql
│   ├── 003_create_agent_runs.sql
│   ├── 004_add_agent_tools.sql
│   ├── 005_add_agent_run_loop.sql
│   ├── 006_add_agent_run_origin.sql
│   ├── 007_add_agent_execution_mode.sql
│   ├── 008_add_agent_run_conversation.sql
│   ├── 009_create_agent_memory.sql
│   ├── 010_create_cache_entries.sql
│   └── 011_add_agent_approval.sql
├── scripts/
│   └── migrate.mjs
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   ├── app.controller.ts
│   ├── app.service.ts
│   └── modules/
│       ├── database/
│       │   ├── database.constants.ts
│       │   └── database.module.ts
│       ├── cache/           # cache em duas camadas (Redis + PostgreSQL): serviço, camadas, controller /cache
│       ├── telemetry/       # telemetria ao vivo (spec 026): barramento, hub, gateway WebSocket `/telemetry`, `GET /telemetry/agents`
│       ├── rag/             # ingestão /rag: controller, service, vector-store (Pinecone), embeddings, extract, chunker
│       └── agents/
│           ├── agents.module.ts
│           ├── agents.controller.ts
│           ├── agent-webhooks.controller.ts
│           ├── agents.service.ts
│           ├── agents.repository.ts
│           ├── agent-runs.repository.ts
│           ├── agent-runs.controller.ts
│           ├── agent-trigger.service.ts
│           ├── agent-runtime.service.ts
│           ├── agent-memory.repository.ts
│           ├── agent-memory.service.ts
│           ├── agent-memory.controller.ts
│           ├── agent-loop.ts
│           ├── agent.schema.ts
│           └── agent.types.ts
├── test/
│   └── app.e2e-spec.ts
├── nest-cli.json
├── tsconfig.json
├── vitest.config.ts
└── vitest.config.e2e.ts
```

---

## 3. Stack

| Camada             | Tecnologia                                                | Estado        |
| ------------------ | --------------------------------------------------------- | ------------- |
| Monorepo           | Turborepo 2 + Bun                                         | ✅            |
| API                | NestJS 12 + TypeScript (ESM)                              | ✅            |
| Web                | React + Vite + Tailwind + shadcn/ui                       | ✅            |
| Testes (web)       | Vitest + Testing Library + MSW                            | ✅            |
| Lint               | ESLint (config compartilhada) + Prettier                  | ✅            |
| Tipagem            | TypeScript strict                                         | ✅            |
| Testes             | Vitest + Supertest (API)                                  | ✅            |
| Observabilidade    | `@nestjs/observe` (opcional)                              | ✅            |
| Git hooks          | Lefthook + lint-staged + commitlint                       | ✅            |
| Banco de dados     | PostgreSQL (`pg`)                                         | ✅            |
| Agendamento        | `@nestjs/schedule` (cron)                                 | ✅            |
| Runtime de agentes | `@mastra/core`                                            | ✅ (mínimo)   |
| Cache              | Redis (`redis`) + PostgreSQL                              | ✅ (spec 014) |
| Banco vetorial     | Pinecone Local (Docker, volátil) via REST                 | ✅ (spec 013) |
| Embeddings         | OpenAI `text-embedding-3-small` via REST                  | ✅ (spec 013) |
| Extração de texto  | `unpdf` (PDF), `mammoth` (.docx), `word-extractor` (.doc) | ✅ (spec 013) |
| WebSocket          | `@nestjs/websockets` + `@nestjs/platform-ws` (`ws`)       | ✅ (spec 026) |
| 3D (web)           | `three` 0.187 (MIT), carregado sob demanda                | ✅ (spec 027) |

---

## 4. Fluxo de dados alvo

```text
Usuário
  ↓
apps/web (React + Vite)
  ↓ HTTP
apps/api (NestJS)
  ├── validação de entrada
  ├── casos de uso / regras de negócio
  └── persistência (PostgreSQL)
```

Fluxo atual do domínio de agentes:

1. O usuário cria um agente com suas configurações.
2. A API valida e persiste o agente no PostgreSQL.
3. O usuário lista/consulta agentes existentes.
4. O usuário atualiza ou remove agentes.
5. O sistema reconcilia triggers (webhook/cron) em toda escrita/remoção.
6. Um webhook ou cron dispara a execução mínima do agente via Mastra.
7. O usuário solicita verificação do agente (definição pendente).

> O fluxo de verificação permanece pendente. A execução atual é mínima (ack assíncrono no webhook, sem histórico de runs).

---

## 5. Configuração e ambiente

Variáveis de ambiente relevantes:

| Variável                                                                                        | Uso                                                                                                                                                             | Estado                                      |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `PORT`                                                                                          | Porta HTTP da API. Default do código: `3000`; `.env.example`: `3333`                                                                                            | ✅                                          |
| `NODE_ENV`                                                                                      | Ambiente de execução (`development` no exemplo)                                                                                                                 | ✅                                          |
| `WEB_ORIGIN`                                                                                    | Origem do web (`http://localhost:5173`) para CORS e para a checagem de `Origin` (spec 016)                                                                      | ✅ CORS da API (sem ela, CORS desabilitado) |
| `AUTH_SESSION_TTL_HOURS`                                                                        | Duração da sessão em horas (default 8, sem renovação; spec 016)                                                                                                 | ✅ opcional                                 |
| `AUTH_LOGIN_MAX_FAILURES` / `AUTH_LOGIN_WINDOW_MINUTES` / `AUTH_LOGIN_LOCK_MINUTES`             | Bloqueio de login: falhas, janela e tempo de bloqueio (defaults 5, 15, 15)                                                                                      | ✅ opcional                                 |
| `AUTH_API_KEYS_MAX_ACTIVE` / `AUTH_API_KEY_FAILURES_PER_MINUTE`                                 | API keys ativas por conta e tentativas com chave inválida por minuto por origem (defaults 20 e 20; spec 025)                                                    | ✅ opcional                                 |
| `AUTH_SIGNUP_MAX_PER_HOUR`                                                                      | Cadastros por hora por origem de rede (default 10)                                                                                                              | ✅ opcional                                 |
| `TELEMETRY_MAX_CONNECTIONS` / `TELEMETRY_MAX_SUBSCRIPTIONS` / `TELEMETRY_MAX_EVENTS_PER_SECOND` | Telemetria ao vivo: conexões por conta, assinaturas por conexão e eventos por segundo por agente (defaults 5, 200 e 20; valor inválido vale o padrão; spec 026) |
| `TELEMETRY_SESSION_CHECK_SECONDS`                                                               | Intervalo em que a sessão de cada conexão WebSocket é verificada de novo (default 15, no máximo 30; spec 026)                                                   |
| `COOKIE_SAMESITE`                                                                               | `lax` (default), `strict` ou `none` (`none` força `Secure`)                                                                                                     | ✅ opcional                                 |
| `DATABASE_URL`                                                                                  | Conexão PostgreSQL da API                                                                                                                                       | ✅                                          |
| `MASTRA_MODEL`                                                                                  | Modelo padrão de novos agentes (default: `openai/gpt-4o-mini`); cada agente guarda o seu                                                                        | ✅                                          |
| `AGENT_LOOP_MAX_ITERATIONS`                                                                     | Máximo de iterações por run do loop (default 10)                                                                                                                | ✅ opcional                                 |
| `AGENT_LOOP_MAX_DURATION_MS`                                                                    | Tempo máximo **rígido** por run em ms (default 120000; spec 017): interrompe a chamada em curso                                                                 | ✅ opcional                                 |
| `RUN_MAX_INPUT_CHARS` / `RUN_MAX_TOTAL_INPUT_CHARS`                                             | Tamanho máximo de um campo de entrada e de entrada + histórico, em caracteres (defaults 20000 e 60000; spec 017)                                                | ✅ opcional                                 |
| `RUN_MAX_OUTPUT_TOKENS` / `RUN_TOKEN_BUDGET`                                                    | Tokens de saída por geração e orçamento de tokens (entrada + saída) por run (defaults 2048 e 50000; spec 017)                                                   | ✅ opcional                                 |
| `RUN_MAX_CONCURRENT` / `RUN_MAX_PER_MINUTE` / `WEBHOOK_MAX_PER_MINUTE`                          | Runs simultâneos e runs por minuto por conta; chamadas por minuto ao webhook de um agente (defaults 5, 30 e 10; spec 017)                                       | ✅ opcional                                 |
| `GITHUB_ISSUES_ENABLED` / `GITHUB_ISSUES_REPO`                                                  | Liga a tool `github.create_issue` (só `true` liga; padrão desligada) e define o repositório `owner/name` (padrão `LenitoArruda/almanac`; spec 020)              |
| `GITHUB_ISSUES_MAX_PER_RUN` / `GITHUB_ISSUES_TIMEOUT_MS` / `GITHUB_ISSUES_ORIGIN_LABEL`         | Issues por run (3), tempo por chamada em ms (30000) e rótulo de origem (`almanac-agent`)                                                                        |
| `OPENAI_API_KEY`                                                                                | Chave do provider (quando o modelo exigir OpenAI)                                                                                                               | ✅ conforme modelo                          |
| `PINECONE_URL`                                                                                  | Endereço do Pinecone Local (default `http://localhost:5080`; spec 013)                                                                                          | ✅ opcional                                 |
| `PINECONE_API_KEY`                                                                              | Chave enviada ao Pinecone (default `local`, o emulador não valida)                                                                                              | ✅ opcional                                 |
| `RAG_INDEX_NAME`                                                                                | Nome do índice vetorial (default `almanac-rag`)                                                                                                                 | ✅ opcional                                 |
| `RAG_EMBEDDING_MODEL`                                                                           | Modelo de embeddings da OpenAI (default `text-embedding-3-small`, usa `OPENAI_API_KEY`)                                                                         | ✅ opcional                                 |
| `OBSERVE_APP_KEY`                                                                               | Chave do NestJS Observe                                                                                                                                         | ✅ opcional                                 |
| `OBSERVE_APP_SECRET`                                                                            | Segredo do NestJS Observe                                                                                                                                       | ✅ opcional                                 |

- Crie `.env` a partir de `.env.example`; nunca versione `.env`.
- O boot da API valida `DATABASE_URL`.
- A API habilita CORS apenas para a origem de `WEB_ORIGIN`, **com credenciais** (o cookie de sessão); sem a variável, CORS fica desabilitado.
- **Autenticação (spec 016):** todo endpoint exige sessão, exceto `POST /auth/signup`, `POST /auth/login` e o webhook de agente (protegido por token secreto na URL). A sessão é um cookie `almanac_session` (HttpOnly, `SameSite=Lax`, `Secure` em produção); a API guarda só o hash do token. Requisições que alteram estado e trazem `Origin` diferente de `WEB_ORIGIN` são recusadas (defesa de CSRF). Cada agente pertence a uma conta (`agents.owner_id`); runs e memória herdam o dono pelo agente. Documentos do `/rag` ficam em um _namespace_ vetorial por conta e as entradas do cache têm o prefixo da conta. Agente, run ou documento de outra conta responde `404`, nunca `403`.
- **API keys (spec 025):** método de autenticação alternativo à sessão, em `modules/auth/api-keys.*`. Cada conta cria chaves no console (`POST/GET /api-keys`, `DELETE /api-keys/:id`, só com sessão: uma chave recebe `403`). A chave tem o formato `alm_` + 32 bytes aleatórios em base64url, aparece uma única vez na criação, e a API guarda só o SHA-256 e uma dica (`alm_...` + 4 últimos caracteres) na tabela `api_keys` (migration `015`). Enviada como `Authorization: Bearer <key>`, autentica **toda rota privada** como a conta dona (o `AuthGuard` olha só o Bearer quando o cabeçalho existe: uma chave inválida nunca cai para o cookie). Chave desconhecida, revogada ou expirada devolve o mesmo `401` com `WWW-Authenticate: Bearer`; mais de 20 tentativas inválidas por minuto por origem viram `429`. Requisição Bearer dispensa a checagem de `Origin` (não é sessão de navegador). Rotas públicas ignoram o cabeçalho. Revogação vale na hora; `lastUsedAt` tem precisão de 1 minuto. Eventos de segurança `api_key_denied`, `api_key_rate_limited` e `api_key_manage_denied` registram motivo, rota e dica, nunca a chave.
- **Telemetria ao vivo (spec 026, `modules/telemetry/`):** um WebSocket em `/telemetry` (`@nestjs/websockets` + `@nestjs/platform-ws`, no mesmo servidor HTTP; o `main.ts` troca o adaptador padrão, Socket.IO, por `WsAdapter`) e `GET /telemetry/agents` (estado inicial). **Autenticação no handshake** (`verifyClient`): cookie `almanac_session` válido e `Origin` igual a `WEB_ORIGIN` (ou ausente, como no `AuthGuard`); sem isso `401`/`403` e nada abre; **API key não vale aqui** (só sessão). O `AuthGuard` global ignora contexto que não é HTTP, então o gateway se autentica sozinho; a sessão é reverificada a cada 15 s e a conexão é fechada com o código `4401` quando termina. Mensagens JSON `{ event, data }`: o cliente envia `subscribe`/`unsubscribe` com `{channel:'account'}` ou `{channel:'agent', agentId}`; o servidor responde `subscribed`, `unsubscribed` ou `refused` (**mesma resposta** para agente de outra conta e inexistente) e empurra `telemetry` `{ channel, data }`. Eventos (`telemetry.types.ts`, espelhado em `apps/web/src/lib/api/telemetry.ts`; **contrato estável**, só se acrescentam campos opcionais): `run.started`, `run.state`, `run.finished`, `agent.created`, `agent.updated`, `agent.removed`. Todo evento traz `agentId`, `seq` e `at`; os de run trazem `runId`, `source`, `originAgentId` e `startedAt`; `run.state` traz estado, motivo, ação, observação, iteração, `approval` (`pending`/`approved`/`rejected`) e `blocked` (estágio e categoria, nunca conteúdo). Campos longos saem mascarados e truncados em 200 caracteres. `seq` é por canal (cada agente e a conta) e estritamente crescente (`max(Date.now(), último + 1)`, então segue ordenado após reiniciar a API). Quem emite: o `AgentRuntimeService` (todo run, de qualquer origem, via `RunTelemetry`; estados finais saem uma vez, só por `finish`) e o `AgentsService` (agente criado/alterado/removido, também pelo MCP); o barramento (`TelemetryService`) entrega em outro tick e isola falhas por ouvinte, então a telemetria não atrasa nem afeta um run. O hub só entrega a conexões da **mesma conta** com assinatura correspondente. Limites (padrões em `TELEMETRY_*`): 5 conexões por conta (acima: `429` no handshake), 200 assinaturas por conexão, 20 eventos/s por agente por conexão (acima disso, estados intermediários são agrupados no último; estado final, aprovação pendente, início de run e eventos de agente nunca são agrupados) e cliente que não lê (> 4 MB na fila) é desconectado. **Estado inicial:** `GET /telemetry/agents` devolve por agente nome, ativo/inativo, `seq`, runs ativos (`running` há menos de 1 h ou `awaiting_approval`) e o último run; o `seq` é lido **antes** das consultas, então o cliente aplica por cima os eventos com `seq` maior. Ao (re)conectar o console assina a conta, lê o estado, assina cada agente, lê o estado de novo e só então aplica os eventos que chegaram. Eventos de segurança (sem conteúdo): `telemetry_opened`, `telemetry_closed`, `telemetry_refused`, `telemetry_subscription_refused`, `telemetry_rate_limited`. **Limite conhecido:** barramento, `seq` e contadores ficam na memória de **uma** instância da API (mesma restrição da spec 017); mais de uma instância exige um barramento compartilhado (follow-up). Eventos não são persistidos; o Run history continua a fonte completa.
- **Escritório 3D (spec 027, `apps/web`):** rota `/office` (tela cheia, fora do `AppShell`, carregada por `lazy` de rota e `import()` do canvas: o Three.js vive só nos chunks `office-page` e `office-canvas`, o `index` não o contém). Três camadas: (1) **modelo puro** em `src/lib/office/` (`layout.ts` mesas em grade por degraus de capacidade com atribuição estável, `appearance.ts` estado → cor/glifo/pose/rosto, `robots.ts` um robô por agente e diff, `quality.ts` níveis alto/médio/baixo e detecção, `webgl.ts`), testado no Vitest sem importar `three`; (2) **motor imperativo** em `src/lib/office/engine/` (`OfficeEngine`: renderer, câmera de cima com zoom/pan/foco, robôs e mobiliário procedurais com materiais PBR, `RoomEnvironment` como iluminação por imagem, sombras, GTAO e bloom via `EffectComposer`, rótulos em HTML, picking por `Raycaster`; só recebe dados por `update`, `setSelected`, `setQuality` e `setTheme`); (3) **React** (`pages/office-page.tsx`, `components/office/*`) que reaproveita `useLiveAgents` da 026 e usa `useAgent`/`useAgentRuns` no painel de detalhes. Sem WebGL a página mostra a lista da 026 com o mesmo painel. **Caminhada e balão (spec 028):** módulos puros testados `stations.ts` (estado → estação, permanência de 2,5 s entre passos, vagas distintas, faixa de serviço com bancada de ferramentas e mesa do gerente atrás da primeira fileira, exposta em `layout.service`; `layout.stations` continua só com as mesas), `routing.ts` (grafo de corredores, menor caminho sem passar por cadeiras, replanejamento a partir da posição atual, velocidade 5), `speech.ts` (texto do balão a partir de `reason`/`action`, truncado) e `motion.ts` (`buildMotion(rows)`, canal separado de `RobotModel`); no motor, `engine/motion-system.ts` (liga os módulos puros aos robôs, `rig.steered`), `speech-bubble.ts` (balões HTML na camada de rótulos) e `station-furniture.ts`; `engine.setMotion` e `engine.setReducedMotion` (hook `usePrefersReducedMotion`). O estado final do run fica no robô até o próximo run. **Pontos de extensão** para 029: `engine.layers.overlay`, `engine.addFrameHook`, `RobotRig.anchors.head` e `engine.robotPosition(id)` (agora a posição real, em movimento). Todos os ativos são procedurais (ver `apps/web/public/CREDITS.md`).
- **Telemetria ao vivo (spec 026, `modules/telemetry/`):** um WebSocket em `/telemetry` (`@nestjs/websockets` + `@nestjs/platform-ws`, no mesmo servidor HTTP; o `main.ts` troca o adaptador padrão, Socket.IO, por `WsAdapter`) e `GET /telemetry/agents` (estado inicial). **Autenticação no handshake** (`verifyClient`): cookie `almanac_session` válido e `Origin` igual a `WEB_ORIGIN` (ou ausente, como no `AuthGuard`); sem isso `401`/`403` e nada abre; **API key não vale aqui** (só sessão). O `AuthGuard` global ignora contexto que não é HTTP, então o gateway se autentica sozinho; a sessão é reverificada a cada 15 s e a conexão é fechada com o código `4401` quando termina. Mensagens JSON `{ event, data }`: o cliente envia `subscribe`/`unsubscribe` com `{channel:'account'}` ou `{channel:'agent', agentId}`; o servidor responde `subscribed`, `unsubscribed` ou `refused` (**mesma resposta** para agente de outra conta e inexistente) e empurra `telemetry` `{ channel, data }`. Eventos (`telemetry.types.ts`, espelhado em `apps/web/src/lib/api/telemetry.ts`; **contrato estável**, só se acrescentam campos opcionais): `run.started`, `run.state`, `run.finished`, `agent.created`, `agent.updated`, `agent.removed`, `chain.triggered` (spec 029). Todo evento traz `agentId`, `seq` e `at`; os de run trazem `runId`, `source`, `originAgentId` e `startedAt`; `run.state` traz estado, motivo, ação, observação, iteração, `approval` (`pending`/`approved`/`rejected`) e `blocked` (estágio e categoria, nunca conteúdo). Campos longos saem mascarados e truncados em 200 caracteres. `seq` é por canal (cada agente e a conta) e estritamente crescente (`max(Date.now(), último + 1)`, então segue ordenado após reiniciar a API). Quem emite: o `AgentRuntimeService` (todo run, de qualquer origem, via `RunTelemetry`; estados finais saem uma vez, só por `finish`) e o `AgentsService` (agente criado/alterado/removido, também pelo MCP); o barramento (`TelemetryService`) entrega em outro tick e isola falhas por ouvinte, então a telemetria não atrasa nem afeta um run. O hub só entrega a conexões da **mesma conta** com assinatura correspondente. Limites (padrões em `TELEMETRY_*`): 5 conexões por conta (acima: `429` no handshake), 200 assinaturas por conexão, 20 eventos/s por agente por conexão (acima disso, estados intermediários são agrupados no último; estado final, aprovação pendente, início de run e eventos de agente nunca são agrupados) e cliente que não lê (> 4 MB na fila) é desconectado. **Estado inicial:** `GET /telemetry/agents` devolve por agente nome, ativo/inativo, `seq`, runs ativos (`running` há menos de 1 h ou `awaiting_approval`) e o último run; o `seq` é lido **antes** das consultas, então o cliente aplica por cima os eventos com `seq` maior. Ao (re)conectar o console assina a conta, lê o estado, assina cada agente, lê o estado de novo e só então aplica os eventos que chegaram. Eventos de segurança (sem conteúdo): `telemetry_opened`, `telemetry_closed`, `telemetry_refused`, `telemetry_subscription_refused`, `telemetry_rate_limited`. **Limite conhecido:** barramento, `seq` e contadores ficam na memória de **uma** instância da API (mesma restrição da spec 017); mais de uma instância exige um barramento compartilhado (follow-up). Eventos não são persistidos; o Run history continua a fonte completa.
- **Escritório 3D (spec 027, `apps/web`):** rota `/office` (tela cheia, fora do `AppShell`, carregada por `lazy` de rota e `import()` do canvas: o Three.js vive só nos chunks `office-page` e `office-canvas`, o `index` não o contém). Três camadas: (1) **modelo puro** em `src/lib/office/` (`layout.ts` mesas em grade por degraus de capacidade com atribuição estável, `appearance.ts` estado → cor/glifo/pose/rosto, `robots.ts` um robô por agente e diff, `quality.ts` níveis alto/médio/baixo e detecção, `webgl.ts`), testado no Vitest sem importar `three`; (2) **motor imperativo** em `src/lib/office/engine/` (`OfficeEngine`: renderer, câmera de cima com zoom/pan/foco, robôs e mobiliário procedurais com materiais PBR, `RoomEnvironment` como iluminação por imagem, sombras, GTAO e bloom via `EffectComposer`, rótulos em HTML, picking por `Raycaster`; só recebe dados por `update`, `setSelected`, `setQuality` e `setTheme`); (3) **React** (`pages/office-page.tsx`, `components/office/*`) que reaproveita `useLiveAgents` da 026 e usa `useAgent`/`useAgentRuns` no painel de detalhes. Sem WebGL a página mostra a lista da 026 com o mesmo painel. **Pontos de extensão** para 028/029: `engine.layers.overlay`, `engine.addFrameHook`, `RobotRig.target`/`anchors.head`, `engine.robotPosition(id)` e `Station`/`StationKind` em `layout.ts`. Todos os ativos são procedurais (ver `apps/web/public/CREDITS.md`).
- **Encadeamento na cena (spec 029):** `chain.triggered` sai do `AgentRuntimeService.triggerNextAgent` pelo canal do agente de **origem** (`publishAgent`), com `targetAgentId`, `outcome` (`accepted`/`refused`), `reason` (`target_inactive`, `depth_limit`, `input_too_large`, `capacity`, `guardrail`) e `depth`; só ids e enum, nunca entrada ou saída, e nunca afeta o run (falha de telemetria é engolida). O aceito sai antes do `run.started` do destino; o recusado não cria run no destino, exceto `guardrail`, em que o destino grava o run `blocked` da spec 018. As linhas vêm de `chainTargetId` (opcional) no snapshot e em `agent.created`/`agent.updated`: criar, alterar ou remover o trigger reaproveita `agent.updated`, sem evento novo. Na web, `lib/live-agents.ts` (`chainLinksOf`) deriva as linhas, `lib/office/chain.ts` decide pulsos (`ChainPulseTracker`, `pulseFrame`, `PulseFeed`, puro e testado) e `lib/office/engine/chain-lines.ts` (`ChainLines`) as desenha em `engine.layers.overlay` com `addFrameHook` e `robotPosition(id)`, respeitando `prefers-reduced-motion`.
- **Escritório 3D, rodada 2 (specs 030, 031 e 032, `apps/web`):** os agentes são **pessoas** (homem ou mulher) carregadas de modelos CC0 da Quaternius (`public/office/people/`, ~2,6 MB; `lib/office/people.ts` deriva a aparência do ID do agente; roupa e poses compostas em código sobre a malha do corpo; fallback de cápsula se o carregamento falhar). O mobiliário usa 38 modelos CC0 do Kenney Furniture Kit (`public/office/furniture/`, ~0,4 MB carregados sob demanda) com fallback procedural, planejado por `lib/office/scene-plan.ts`; a área de descanso é `layout.service.rest` (fora de `StationKind`). O painel de detalhes executa o agente reaproveitando o `AgentRunPanel` (`components/office/agent-prompt-dock.tsx`), com um painel por agente. Créditos dos ativos em `apps/web/public/CREDITS.md`.
- **Toggle, caminhada e Zzz (specs 033, 034 e 035, `apps/web`):** `lib/office/open-in-3d.ts` guarda a preferência "Abrir no 3D" em `localStorage` e entrega o prompt ao escritório por `sessionStorage` (uso único, nunca na URL; link `/office?agent=<id>`). `lib/office/chain-walk.ts` planeja a viagem da pessoa de origem até o destino no encadeamento (fila por origem, até 6 viagens simultâneas, rota pelos corredores; o estado do destino vem sempre da telemetria). Os "Zzz" são elementos DOM animados por CSS na camada de rótulos (`engine/sleep-zzz.ts`), ancorados em `PersonRig.headWorld`.
- **Vida no escritório 3D (specs 036 a 039, `apps/web`):** `lib/office/activities.ts` define os pontos de atividade da cozinha e da sala de jogos (`layout.activities`; tipo, capacidade e lugares com posição, olhar e postura; `claimSpot`/`releaseSpots`/`freeSpots`), alcançados pelo grafo de rotas por `RouteGraph.activitySpots`; a mobília vem do kit Kenney onde existe e o resto (ping-pong, pebolim, sinuca, TV em canvas, console, pratos, copos, celular) é construído no código, e a câmera enquadra o piso e a parede inteiros. `lib/office/routine.ts` é o rodízio do agente ocioso (registro `ROUTINE_ACTIVITIES`: comer, cochilar, jogar; sorteio ponderado por semente do ID, 20 a 60 s, sem repetir, no máximo 8 caminhando) e `MotionIntent.activity` (`work`, `rotate`, `sleep`); `lib/office/play.ts` guarda as partidas (uma por mesa, convite de par, relógio único da partida) e `engine/play-props.ts` desenha bolinha, raquetes, taco e barras. O `MotionSystem` decide tudo no navegador: `endRoutine` libera lugares e sai do jogo (`leaveGame`) quando chega um run; `lib/office/phone.ts` e `engine/phone-prop.ts` são o celular na volta à mesa (estado do `MotionSystem`, não da intenção). O `PersonRig` ganhou `posture`, `activity`, `holding`, `phone` e `playClock`; a animação em nível baixo salta um quadro sem tocar nos ossos (corrige a piscada de membros). Nada disso muda a telemetria.
- Rota nova é privada por padrão (guard global). Marcar uma rota como pública exige `@Public()` e a atualização da matriz de rotas dos evals (`apps/api/evals/route-matrix.eval.ts`).
- **Limites de custo e de tempo (spec 017):** os limites acima **não podem ser desligados**: valor ausente, inválido, zero ou negativo vale o padrão seguro, e nenhum agente os altera. Entrada acima do limite responde `400` (webhook: `413`) sem chamar o modelo; runs acima do limite de simultaneidade ou de frequência da conta, ou acima de 10 chamadas por minuto ao webhook de um agente, respondem `429` (cron e cadeia são descartados e registrados no log de eventos de segurança, sem criar run; runs `awaiting_approval` não contam como simultâneos). Cada geração do modelo é limitada em tokens de saída e a soma dos tokens de todas as chamadas feitas pelo run (inclusive a tool `openai`) respeita o orçamento: ao alcançá-lo nenhuma nova chamada começa e o run termina `exhausted` ("token budget reached"). O tempo máximo é rígido: ao expirar, a chamada ao modelo ou à tool em curso é abortada (o processo filho de `run_command` é encerrado) e o run termina `exhausted` ("time limit reached") em até 5 s além do limite; a espera pela aprovação humana não conta e a execução aprovada recomeça com tempo e orçamento inteiros. Os tokens consumidos (do provider, ou estimados e marcados) ficam em `agent_runs` e aparecem no Run history. Os contadores de frequência e simultaneidade vivem na memória do processo (uma instância).
- **Guardrails de entrada e de saída (spec 018):** verificações da plataforma, sem configuração nem opção por agente (código em `modules/agents/guardrails.ts` e `output-rule-verifier.ts`). Fluxo de um run: (1) **entrada**, em `AgentRuntimeService.execute`, antes de gravar o run, de ler o cache, de chamar o modelo ou uma tool: prompt, histórico (credenciais em todas as mensagens; injeção no prompt e nas mensagens do usuário) e instruções do agente; manual, webhook, cron e cadeia passam pelo mesmo ponto (a saída do agente anterior é entrada do seguinte). Violação: run `blocked` (etapa `input`) gravado **sem** o conteúdo (`input` recebe um texto fixo), evento `guardrail_blocked` no log de segurança (conta, agente, run, etapa, categoria) e `422` genérico no run manual; o webhook mantém o `202` e o cron continua agendado. (2) **loop/modelo**, como antes. (3) **saída**, dentro do loop, quando o modelo dá a resposta final e **antes** de `achieved` (também para resposta servida pelo cache, nos modos single shot e loop), e no plano de aprovação antes de ele ficar pendente: credenciais, trecho substancial (10+ palavras seguidas) das instruções e, por uma chamada curta ao modelo (`OutputRuleVerifier`, agente de verificação com instruções da plataforma, temperatura 0, veredito JSON estrito, sem cache), regra declarada nas instruções. Violação: run `blocked` (etapa `output`), sem saída gravada, sem cadeia, `422`. Se a verificação não puder ser concluída (provider, orçamento de tokens ou tempo do run), nada é entregue e o run termina `failed` com erro sanitizado (falha fechada); a chamada da verificação conta no orçamento de tokens e no tempo máximo (spec 017). Instruções de agente com credencial ou que mandem ignorar/desligar guardrails ou revelar segredos: `400` ao salvar e, para agentes já existentes, run `blocked` (categoria `agent_instructions`) ao executar ou aprovar. Categorias: `credentials`, `prompt_injection`, `agent_instructions`, `instruction_leak`, `agent_rule`. Limites conhecidos: a detecção determinística é heurística (padrões em inglês e português; falsos negativos e positivos são possíveis), a verificação por modelo é probabilística, e injeção indireta (resultados de tools, páginas e documentos `/rag`) está fora do escopo. Consequência para a spec 017: uma resposta cuja geração consome todo o orçamento de tokens não é entregue, porque a verificação não consegue começar (`failed`).
- **QA automático de PR (spec 023):** o workflow `.github/workflows/pr-qa.yml` roda em PR aberto ou pronto para revisão (`pull_request_target`, só PR do próprio repositório e fora de rascunho; fork recebe um aviso) e na reexecução manual (`workflow_dispatch` com `pr_number`, restrita a quem tem escrita). Jobs: `eligibility` → `checks` (roda o código do PR **sem secrets** e com token só de leitura: install, `lint`, `types:check`, `test`, `build`, `test:e2e`, `evals`, e `test:integration` se existir) → `qa-agent` (único job com `ANTHROPIC_API_KEY`; não instala nem executa código do PR; a Claude Code CLI roda só com `Read/Grep/Glob`) → um comentário atualizado no PR; `failure-notice` publica "QA not completed" se algo falhar ou estourar. O veredito (**Pass**, **Pass with remarks**, **Fail**) e o estado das 10 dimensões são calculados em código (`packages/pr-qa`): o modelo só pode piorar um estado, nunca melhorá-lo, e o estado dos comandos vem só do código de saída. Segredos ficam como secrets do repositório (`ANTHROPIC_API_KEY`; variável opcional `PR_QA_MODEL`), nunca no `.env` da API. Operação e limites: [QA.md §5](./QA.md#5-qa-automático-de-pr-spec-023).
- **Agente que implementa issues (spec 021):** o workflow `.github/workflows/issue-agent.yml` roda quando uma issue é aberta (`issues: opened`, sempre com o arquivo da branch padrão) e na reexecução manual (`workflow_dispatch` com `issue_number`, restrita a quem tem escrita). Jobs: `gate` (só o `GITHUB_TOKEN` de leitura: o autor precisa ter permissão `admin`, `maintain` ou `write`; idempotência; limite de 3 PRs do agente abertos; ineligível termina sem OpenAI e sem comentário) → `propose` (único job com `OPENAI_API_KEY`, sem token do GitHub; instala a `openai` CLI fixada em `2.30.0` e faz duas chamadas: escolha de arquivos e proposta com o conteúdo completo; o código valida limites de 10 arquivos e 500 linhas, arquivos proibidos e segredos) → `respond` (único job que escreve: gera um token de instalação de um **GitHub App** limitado a este repositório, revalida a proposta, cria a branch `agent/issue-<n>` e o commit pela API do Git, abre o PR e comenta na issue; em recusa, limite ou falha só comenta, e apaga a branch se algo falhar depois de criada). A lógica determinística fica em `packages/issue-agent`. Nada gerado pelo modelo é executado e `bun install` não roda nesses jobs. O PR é aberto com o token do App porque PR aberto com o `GITHUB_TOKEN` do Actions não dispara os workflows de review (022) e de QA (023). Segredos ficam como secrets do repositório (`OPENAI_API_KEY`, `ISSUE_AGENT_APP_ID`, `ISSUE_AGENT_APP_PRIVATE_KEY`; variáveis opcionais `ISSUE_AGENT_MODEL` e `ISSUE_AGENT_MAX_*`), nunca no `.env` da API. Operação e limites: [QA.md §6](./QA.md#6-agente-que-implementa-issues-spec-021).
- **Code review automático de PR (spec 022):** o workflow `.github/workflows/pr-review.yml` roda quando um PR é aberto ou fica pronto para revisão (`pull_request_target`; só PR do próprio repositório e fora de rascunho: fork e rascunho nem iniciam o runner e não recebem comentário; sem revisão a cada push). É uma revisão **estática do diff** por um modelo da OpenAI, chamado pela `openai` CLI da API (a série 3.x do SDK Python removeu a CLI; o workflow fixa `openai==2.34.0`). **O código do PR nunca é baixado, instalado nem executado**: o diff vem da API do GitHub e as convenções (RULES, DEVELOPMENT, QA) vêm do checkout da base. Jobs: `prepare` (só leitura; elegibilidade, "já revisado", limites de 30 arquivos ou 2000 linhas alteradas, prompt) → `review` (único job com `OPENAI_API_KEY`, sem permissão de escrita e sem token do GitHub no passo do modelo; a CLI é iniciada sem shell, com o diff como argumentos) → `publish` (sem a chave da OpenAI; valida a saída, calcula o veredito em código e cria **uma** revisão com os comentários inline mais o corpo final); `failure-notice` publica um aviso curto, sem veredito, se a revisão não terminar (saída inválida, erro ou tempo excedido da OpenAI). O veredito (**Approved** ou **Rejected**: qualquer ponto bloqueante reprova, mesmo o que não pôde ser ancorado em linha ou passou do teto de 30 inline) é calculado em `packages/pr-qa/src/review/`, nunca pelo modelo; o texto do PR é dado entre delimitadores com nonce e a tentativa de manipulação do revisor vira ponto bloqueante. Comentários inline só em linhas do diff (`+` ou contexto), `side: RIGHT`, no SHA revisado; o estado formal (APPROVE / REQUEST_CHANGES) é opt-in (`PR_REVIEW_FORMAL_STATE=true`), padrão: revisão `COMMENT` com o veredito explícito. Idempotência: marcador oculto no corpo (só vale se escrito pelo bot) e `concurrency` por PR. Segredos: secret do repositório `OPENAI_API_KEY`; variáveis opcionais `PR_REVIEW_MODEL` (padrão `gpt-4.1`) e `PR_REVIEW_FORMAL_STATE`; nunca no `.env` da API. Operação e limites: [QA.md §6](./QA.md#7-code-review-automático-de-pr-spec-022).
- O web lê `VITE_API_URL` (`apps/web/.env`, ver `apps/web/.env.example`); sem ela o app mostra um erro de configuração explícito.

---

## 6. Convenções de arquitetura

- A API deve evoluir por **módulos/domínios** (vertical slices), evitando acoplamento entre features.
- Cada fluxo deve ter fronteiras claras: entrada (controller/handler) → aplicação (caso de uso/serviço) → domínio/infra conforme a complexidade da feature.
- Validação de entrada acontece na borda (DTO/schema).
- Erros devem seguir contrato consistente e sem vazar detalhes internos.
- Configuração sensível vem de variáveis de ambiente.
- Não acople o web diretamente ao banco; todo acesso a dados passa pela API.

---

## 7. Decisões arquiteturais

| Decisão                                                                                                                                                          | Motivo                                                                                                                                                | Estado      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Monorepo com Turborepo + Bun                                                                                                                                     | Compartilhar código, cache e execução                                                                                                                 | ✅          |
| API separada em NestJS 12 (ESM)                                                                                                                                  | Isolar regras de negócio do frontend                                                                                                                  | ✅          |
| Web em React + Vite                                                                                                                                              | Interface leve e rápida para operação do produto                                                                                                      | ⏳          |
| TypeScript strict em todos os apps                                                                                                                               | Segurança de tipos no monorepo                                                                                                                        | ✅          |
| ESLint compartilhado em pacote                                                                                                                                   | Padronização de lint entre workspaces                                                                                                                 | ✅          |
| PostgreSQL como fonte de verdade                                                                                                                                 | Persistência relacional simples para CRUD                                                                                                             | ✅          |
| `pg` + SQL migration simples                                                                                                                                     | Menor complexidade para v1; sem ORM pesado                                                                                                            | ✅          |
| Mastra (`@mastra/core`) como runtime mínimo                                                                                                                      | Reaproveitar runtime de agente sem acoplar CRUD ao Mastra                                                                                             | ✅          |
| Loop do agente na plataforma (Mastra só gera, sem tools)                                                                                                         | Controle de etapas, limites e estado observável (spec 009)                                                                                            | ✅          |
| Memória por tools com contexto por run (fatos em tabela própria; notas em memória do processo)                                                                   | Agente decide o que lembrar; isolamento por agente e descarte das notas ao fim do run (spec 012)                                                      | ✅          |
| Pinecone Local (Docker) como única fonte de dados externa; lista de documentos derivada do banco                                                                 | Pedido do produto; evita estado paralelo que dessincroniza quando o emulador reinicia (spec 013)                                                      | ✅ volátil  |
| `@nestjs/schedule` para cron                                                                                                                                     | Pacote first-party Nest para agendamento                                                                                                              | ✅          |
| Observabilidade com `@nestjs/observe`                                                                                                                            | Traces, logs e métricas no scaffold da API                                                                                                            | ✅ opcional |
| Web em Vite + React Router + TanStack Query + RHF/zod                                                                                                            | SPA sem SSR; server state, rotas e formulários com libs consolidadas                                                                                  | ✅          |
| Sessão em cookie HttpOnly (hash no banco), senha com `scrypt` do Node, sem dependências novas                                                                    | O web não pode guardar token em storage (DEVELOPMENT.md); evita biblioteca de auth para um fluxo simples (spec 016)                                   | ✅          |
| Isolamento por conta: `owner_id` no agente, namespace vetorial e prefixo no cache                                                                                | Impedir leitura/uso de agentes e dados de outra conta com mudanças mínimas no modelo (spec 016)                                                       | ✅          |
| Limites de custo e tempo na plataforma (admissão por conta em memória, orçamento de tokens e prazo rígido por run), não desligáveis                              | Evitar cobranças indevidas e runs presos; contadores em memória bastam para uma instância (spec 017)                                                  | ✅          |
| Guardrails determinísticos + verificação curta por modelo das regras do agente, bloqueando o run (estado `blocked`) e falhando fechado                           | Cobrir segredos e injeção sem custo e as regras em linguagem natural com uma chamada extra contada no orçamento (spec 018)                            | ✅          |
| Tool `github.create_issue` pelo `gh` do servidor, desligada por padrão, com repositório fixo por configuração, limite por run, anti-duplicata e rótulo de origem | Agentes registram trabalho no GitHub sem receber credencial nem escolher o repositório; o ciclo issue → agente → issue fica limitado                  | ✅          |
| shadcn/ui sobre Tailwind v4 com tokens próprios (claro/escuro)                                                                                                   | Direção visual "field guide"; tema escuro por variáveis CSS                                                                                           | ✅          |
| QA do PR em `pull_request_target`, código do PR sem secrets, veredito calculado em código                                                                        | Um PR não reescreve o workflow nem o QA; o modelo só piora o veredito (spec 023)                                                                      | ✅          |
| Agente issue → PR no Actions com a `openai` CLI fixada (2.30.0); o modelo só propõe e o código valida e escreve pela API com token de GitHub App                 | A CLI não edita arquivos e foi removida do SDK depois da 2.x; PR de App dispara review e QA, o do `GITHUB_TOKEN` não (spec 021)                       | ✅          |
| Code review do PR em `pull_request_target`, só diff (nada do PR executa), chave da OpenAI em job sem escrita, veredito calculado em código                       | Um PR não reescreve o workflow nem aprova a si mesmo; o modelo só aponta achados e o código decide Approved/Rejected (spec 022)                       | ✅          |
| WebSocket first-party do Nest (`ws`) com autenticação no handshake, telemetria em memória de uma instância, eventos sem persistência                             | Pedido do produto (WebSocket, canal por agente); sessão e isolamento por conta como no resto da API; evita dependência nova de barramento nesta fatia |

---

## 8. Decisões em aberto

| Tema                  | Pergunta                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------- |
| Persistência avançada | Migrar para ORM/query builder first-party (Drizzle/TypeORM) ou manter `pg` + SQL?        |
| Modelo de agente      | Quais campos adicionais entram após v1 (modelo, tools, status etc.)?                     |
| Execução              | Como expor resultado completo da execução (síncrono, streaming, job, histórico de runs)? |
| Verificação           | O que significa "verificar" um agente (ping, validação de config, execução de teste)?    |
| Autenticação          | O projeto terá usuários/sessão ou será uso local/privado inicialmente?                   |
| API contract          | REST versionado (`/api/v1`) ou outro padrão?                                             |
