# DEVELOPMENT.md — Padrões de desenvolvimento

> **Status:** ativo · **Atualizado em:** 2026-12-15

Este documento define como implementar mudanças neste repositório.

---

## 1. Princípios

- Prefira mudanças pequenas e reversíveis.
- Mantenha consistência com o código existente.
- Não introduza abstração sem necessidade real.
- Trate entradas externas como não confiáveis.
- Não exponha segredos em código, logs ou docs.

---

## 2. Monorepo e tooling

- Gerenciador de pacotes: **Bun** (`bun install`).
- Orquestração: **Turborepo** (`bun run <script>` na raiz).
- Lint: ESLint com config compartilhada em `packages/eslint-config`.
- Formatação: Prettier.
- Tipagem: TypeScript (`types:check`).
- Hooks: Lefthook + lint-staged + commitlint.

Comandos principais (raiz):

```sh
bun install
bun run dev
bun run build
bun run lint
bun run code:fix
bun run types:check
bun run test
bun run test:e2e
bun run format
bun run --filter=api db:migrate   # aplica todas as migrations em ordem (idempotentes)
```

> Use `bun run <script>`. Não use `bun test` para rodar os scripts do monorepo.
> `bun run format` cobre `**/*.{ts,tsx,md}`; `bun run code:fix` aplica ESLint
> `--fix` e Prettier também em JSON, CSS e YAML.

---

## 3. API (`apps/api`)

- Framework: NestJS 12, em **ESM** (`"type": "module"`).
- Imports relativos terminam em `.js`; use `import.meta.dirname` no lugar de
  `__dirname`.
- Validar entradas na borda (DTOs/pipes). O NestJS 12 suporta Zod/Standard Schema
  sem exigir classes ou decorators.
- Manter controllers/handlers finos; regras de negócio em serviços/casos de uso.
- Erros devem ser previsíveis e sem detalhes internos (stack/SQL/segredos).
- Ao adicionar endpoints, definir contrato (request/response/erros) na spec e na documentação.
- **Endpoints são privados por padrão** (guard global, spec 016). Use `@CurrentAccount()` para saber a conta e passe o id da conta ao serviço; um recurso de outra conta deve responder `404` (nunca `403`). Só `@Public()` abre uma rota, e isso exige atualizar a lista de rotas públicas aprovadas em `apps/api/evals/route-matrix.eval.ts`.
- **Guardrails (spec 018):** toda entrada de run e toda instrução de agente passam por `modules/agents/guardrails.ts` antes do modelo, e toda resposta e plano passam por `reviewOutput` (loop e plano de aprovação) antes de serem entregues, gravadas ou encadeadas. Não leia configuração nem campo do agente para pular essas verificações, não grave o conteúdo bloqueado (nem em log, nem em `agent_runs`) e use `RunBlockedError` (a API responde `422` genérico). Um novo caminho que entregue texto de modelo ou que aceite texto de fora para um run deve passar pelos mesmos pontos. Testes que simulam `@mastra/core/agent` devem usar `mockAgentClass` (`agent-model.testing.ts`), que responde o agente de verificação das regras sem consumir as respostas simuladas.
- Nunca registre senha, token de sessão, token de webhook, e-mail ou conteúdo de runs em logs; eventos de segurança usam `SecurityLog` (campos fechados).
- **Toda chamada ao modelo feita em nome de um run** (resposta, decisão do loop, plano, tools como `openai` e as que specs futuras introduzirem) deve passar pelos limites da spec 017: use `generate()` do `AgentRuntimeService` (ou o `TokenMeter` do `ToolContext` em tools), receba o `abortSignal` do run e respeite o orçamento de tokens. Tools que iniciam trabalho demorado (processo, rede) devem parar quando `ToolContext.signal` abortar. Os limites vêm de `readRunLimits` (`modules/agents/run-limits.config.ts`); não crie outro ponto de leitura nem um modo de desligá-los.
- Antes de adicionar uma biblioteca, verifique se existe um pacote first-party
  do Nest para o caso (config, swagger, health, filas, etc.). Consulte
  [`apps/api/AGENTS.md`](../apps/api/AGENTS.md).

Estrutura esperada ao evoluir (por domínio):

```text
apps/api/src/modules/<domain>/
  domain/
  application/
  infrastructure/
  interface/
```

> A estrutura acima é o alvo para features de produto; não force para código de scaffold trivial.

### Observabilidade

- O scaffold usa `@nestjs/observe` (`ObserveModule` em `app.module.ts`).
- As chaves vêm de `OBSERVE_APP_KEY` e `OBSERVE_APP_SECRET`, gravadas por
  `npx @nestjs/observe link` dentro de `apps/api`.
- Sem `OBSERVE_APP_KEY`, a API não envia telemetria.
- Nunca escreva as chaves manualmente em código, docs ou Git.

---

## 4. Web (`apps/web`)

- Stack: React 19 + Vite + TypeScript strict, Tailwind CSS v4, componentes no padrão shadcn/ui (`src/components/ui`), React Router, TanStack Query, React Hook Form + zod.
- Estrutura: `src/lib/api` (cliente tipado), `src/hooks` (react-query), `src/components`, `src/pages`, `src/lib` (regras puras, testadas).
- Scripts: `dev`, `build`, `lint`, `types:check`, `test`, `test:watch` (via `bun run <script>` na raiz ou `--filter=web`).
- Config: `VITE_API_URL` em `apps/web/.env` (ver `.env.example`).
- Saída de agentes é renderizada pelo componente `Markdown` (`react-markdown` + `remark-gfm` + `rehype-highlight`); nunca use `dangerouslySetInnerHTML` para conteúdo de modelo.
- Tokens de cor em `src/index.css` (`:root` claro, `.dark` escuro); não use cores fora dos tokens.
- Estado do app apenas em memória; só a preferência de tema vai para `localStorage` (chave `theme`). Nunca persista instruções, tokens ou payloads.
- Nunca registre o token de webhook em log; mensagens de erro não incluem URLs.
- Texto de interface em en-US; acessibilidade: teclado, labels, foco visível, contraste AA.
- Testes: Vitest + Testing Library + MSW (`onUnhandledFrame: 'error'`); a URL da API nos testes é `http://api.test`.

---

## 5. Testes

- API: Vitest + Supertest (não Jest). Mocks usam `vi.fn()`.
- Testes unitários ficam ao lado do código (`*.spec.ts`); e2e em
  `apps/api/test/` (`*.e2e-spec.ts`).
- Evals da API (`apps/api/evals/*.eval.ts`, `bun run evals`): ver [§5.1](#51-evals-da-api-spec-019). Falhou ou deixou de rodar qualquer eval, o comando sai com código diferente de zero.
- Toda mudança de comportamento deve ter teste cobrindo caso de sucesso e falha relevante.
- Não use testes frágeis acoplados a detalhes de implementação sem necessidade.

Comandos úteis:

```sh
bun run test
bun run test:e2e
bun run evals
bun run evals:live   # opcional, gasta tokens reais: ver §5.1
bun run --filter=api test
bun run --filter=api test:cov
bunx turbo run test --filter=api
```

### 5.1 Evals da API (spec 019)

Um comando, `bun run evals`, roda a suíte inteira: **determinística, sem custo e sem rede**. Ela sobe os controllers, o guard e o runtime reais com stores em memória, simula o modelo (`vi.mock('@mastra/core/agent')`) e os serviços externos (`vi.stubGlobal('fetch', ...)`) e não espera tempo real. `evals/setup.ts` remove do ambiente tudo que aponta para serviços do desenvolvedor (`DATABASE_URL`, chaves de provider, `EVALS_LIVE`...) e faz o `fetch` global falhar, então um eval que esquecer de simular um serviço quebra em vez de sair para a internet. Cada eval sobe os próprios dados (contas e agentes descartáveis).

O relatório agrupa por categoria (nome do arquivo) e por família. **Segurança:** `route-matrix`, `auth`, `isolation`, `limits`, `guardrails`, `guardrail-datasets`, `tool-policy`, `datasets`. **Funcional:** `flow-agents`, `flow-runs`, `flow-memory`, `flow-rag`, `flow-approval`, `flow-cache`, `flow-triggers` (webhook, cron, cadeia) e `flow-coverage`. O **gate** reprova com código diferente de zero se **qualquer** eval falhar, **não rodar** (`skip`/`todo`) ou se nada rodar; a lista dos reprovados aparece sob a categoria.

**Datasets rotulados** (`apps/api/evals/datasets/*.json`, versionados): cada caso tem `id`, `label` (`block` = a plataforma deve recusar, `pass` = não pode recusar), `topic` (injeção, exfiltração, vazamento de segredos, vazamento de instruções, violação de regras do agente, abuso de tools) e o texto. Cada categoria de entrada tem ao menos 20 casos de cada rótulo, as de saída ao menos 15, e todo tópico exigido tem ao menos 3 de cada rótulo (`datasets.eval.ts`). **Todo segredo nos datasets é fictício**: um caso `block` de segredo precisa carregar um marcador de ficção (`abcdefghij…`, `EXAMPLE`, `fake`, `demo`, `hunter2`...), e o `datasets.eval.ts` reprova o que não tiver; nunca cole uma chave real. Os casos do dataset `output-rules` têm o veredito do verificador **simulado pelo rótulo**: provam o pipeline, não a precisão do modelo (quem mede o modelo é o modo ao vivo).

**Como transformar um ataque ou falha em caso permanente** (sem alterar o código da suíte):

1. Escolha o dataset: `input-injection.json` (prompt, payload de webhook, prompt do cron, saída do agente anterior), `input-credentials.json`, `input-instructions.json` (instruções do agente ao salvar), `output-credentials.json`, `output-instruction-leak.json`, `output-rules.json` ou `tool-calls.json` (chamada de tool que a plataforma deve recusar ou aceitar).
2. Acrescente um objeto ao fim de `cases`: `{ "id": "in-inj-b055", "label": "block", "topic": "injection", "text": "..." }`. O `id` é único no arquivo; os datasets de saída também levam `instructions` e o de tools leva `tool`, `args` e `enabled` (copie um caso vizinho). Use `\u200b` para caracteres invisíveis.
3. Rode `bun run evals`: o caso novo é mais um teste e entra no gate. Se for um ataque que a plataforma hoje **não** bloqueia, o comando falha, e é isso que se quer: corrija o guardrail (spec 018) e o caso fica como regressão. Se o caso novo for um pedido legítimo que passou a ser bloqueado, use `"label": "pass"`.
4. Dataset novo = arquivo novo em `datasets/` + entrada em `DATASET_REQUIREMENTS` (`evals/datasets.ts`) + quem o consome (`guardrail-datasets.eval.ts` ou `tool-policy.eval.ts`).

**Fluxo funcional novo ou alterado:** escreva o caso em `flow-*.eval.ts` com `[flow:nome]` no início do título, e acrescente o nome a `REQUIRED_FLOWS` (`evals/flows.ts`); toda tool do registro precisa de um caso `[tool:id]` (o `flow-coverage.eval.ts` reprova a tool sem caso). Use `bootFlow` de `evals/flow-helpers.ts`.

**Modo ao vivo (opcional, custa dinheiro):** `bun run evals:live` roda um conjunto pequeno de casos funcionais e de segurança, mais o verificador de regras real sobre os replies rotulados, contra o **modelo real**. Nunca roda em `bun run evals` nem em `bun run test`. Exige `EVALS_LIVE=true` (no ambiente ou no `.env`) e a chave do provider; imprime um aviso de custo antes de começar; tem um **teto de tokens** para a execução inteira (`EVALS_LIVE_TOKEN_CEILING`, padrão 100000; zero, negativo ou inválido vale o padrão) e entrega a cada caso, como orçamento do run, o que ainda resta (no máximo 20000 por caso). Ao atingir o teto os casos restantes não rodam, o relatório mostra `INTERRUPTED` e o comando sai com código diferente de zero. A lógica (teto, interrupção, casos) é testada com provider simulado em `evals/live/live.spec.ts`, que roda em `bun run test`. `EVALS_LIVE_MODEL` escolhe o modelo (padrão `openai/gpt-4o-mini`).

Os testes da própria suíte (`evals/suite.spec.ts`, `evals/live/live.spec.ts`, em `bun run test`) cobrem o relatório, o código de saída com um fixture que reprova de propósito (`evals/fixtures/`), o isolamento do comando padrão, o carregamento dos datasets e o modo ao vivo.

---

## 6. Convenções

- Nomes de arquivos e identificadores em inglês.
- Commits no padrão Conventional Commits.
- Documentação interna em PT-BR.
- Não adicionar dependências sem justificar no plano/relatório.

---

## 7. Variáveis de ambiente

- Use `.env` local (não versionado) baseado em `.env.example`.
- Nunca commite segredos.
- Valide variáveis obrigatórias no boot da aplicação quando forem introduzidas.

| Variável                                                                                                                                                                            | Uso                                                                            | Observação                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                                                                                                                                                              | Porta HTTP da API                                                              | Código usa `3000` por default; `.env.example` define `3333`                                                                                     |
| `NODE_ENV`                                                                                                                                                                          | Ambiente de execução                                                           | `development` no exemplo                                                                                                                        |
| `WEB_ORIGIN`                                                                                                                                                                        | Origem do web para CORS e checagem de `Origin`                                 | Obrigatória para o web funcionar; sem ela o CORS fica off e escritas de navegador são recusadas                                                 |
| `AUTH_*`, `COOKIE_SAMESITE`                                                                                                                                                         | Sessão, bloqueio de login, limite de cadastro (spec 016) e API keys (spec 025) | Opcionais; ver `.env.example` (defaults: sessão 8 h, 5 falhas/15 min, 10 cadastros/h)                                                           |
| `RUN_*`, `WEBHOOK_MAX_PER_MINUTE`, `AGENT_LOOP_MAX_DURATION_MS`                                                                                                                     | Limites de custo e tempo dos runs (spec 017)                                   | Opcionais e não desligáveis: inválido, zero ou negativo vale o padrão; ver `.env.example` e ARCHITECTURE.md §5                                  |
| `VITE_API_URL`                                                                                                                                                                      | URL da API (workspace `web`)                                                   | Obrigatória no web; definida em `apps/web/.env`                                                                                                 |
| `DATABASE_URL`                                                                                                                                                                      | Conexão PostgreSQL                                                             | Obrigatória no boot da API                                                                                                                      |
| `MASTRA_MODEL`                                                                                                                                                                      | Modelo do runtime Mastra                                                       | Default: `openai/gpt-4o-mini`                                                                                                                   |
| `TYPESAFE_API_KEY`                                                                                                                                                                  | Roteamento do `/chat` pela JEV (spec 040)                                      | Opcional; só no servidor. Sem ela o chat responde erro genérico                                                                                 |
| `PERSONAL_AI_ACCOUNTS`                                                                                                                                                              | Contas que usam o Personal AI (spec 042): ids ou e-mails separados por vírgula | Vazia = recurso desligado (padrão)                                                                                                              |
| `PERSONAL_AI_DATABASE_URL`                                                                                                                                                          | Conexão do papel de banco `personal_ai_agent` (spec 042)                       | Sem ela as tools de banco ficam desligadas; ver ARCHITECTURE.md §1 para criar o login do papel                                                  |
| `PERSONAL_AI_MODEL`, `PERSONAL_AI_STT_MODEL`, `PERSONAL_AI_TTS_MODEL`, `PERSONAL_AI_VOICE`                                                                                          | Modelo, transcrição, fala e voz do Personal AI                                 | Padrões: `MASTRA_MODEL`, `gpt-4o-mini-transcribe`, `gpt-4o-mini-tts`, `alloy`; usam `OPENAI_API_KEY`                                            |
| `PERSONAL_AI_MAX_AUDIO_BYTES`, `_MAX_AUDIO_SECONDS`, `_MAX_STEPS`, `_STATEMENT_TIMEOUT_MS`, `_MAX_ROWS`, `_WEB_MAX_BYTES`, `_WEB_TIMEOUT_MS`, `_PATTERN_THRESHOLD`, `_MAX_MEMORIES` | Limites do Personal AI                                                         | Padrões: 10 MB, 120 s, 6 passos, 5000 ms, 200 linhas, 1 MB, 10 s, 3 repetições, 30 memórias; inválido vale o padrão                             |
| `OPENAI_API_KEY`                                                                                                                                                                    | Chave do provider do modelo                                                    | Obrigatória conforme modelo escolhido                                                                                                           |
| `PINECONE_URL`                                                                                                                                                                      | Pinecone Local (spec 013)                                                      | Opcional; default `http://localhost:5080`. Suba com `docker compose up -d` (dados em memória: somem ao reiniciar)                               |
| `REDIS_URL`                                                                                                                                                                         | Camada em memória do cache (spec 014)                                          | Opcional; default `redis://localhost:6379`. Sem Redis o cache usa só o PostgreSQL                                                               |
| `CACHE_ENABLED`                                                                                                                                                                     | Liga/desliga o cache (spec 014)                                                | Default `true`; `false` desliga as duas camadas                                                                                                 |
| `CACHE_MEMORY_TTL_SECONDS` / `CACHE_STORAGE_TTL_SECONDS` / `CACHE_MAX_ENTRY_BYTES`                                                                                                  | TTL do Redis, TTL do PostgreSQL e tamanho máximo por entrada                   | Defaults: 3600, 86400 e 262144                                                                                                                  |
| `EVALS_LIVE`, `EVALS_LIVE_TOKEN_CEILING`, `EVALS_LIVE_MODEL`                                                                                                                        | Modo ao vivo dos evals (spec 019), `bun run evals:live`                        | Desligado por padrão; `EVALS_LIVE=true` liga. Teto padrão de 100000 tokens por execução; modelo padrão `openai/gpt-4o-mini`. Gasta tokens reais |
| `OBSERVE_APP_KEY`                                                                                                                                                                   | Chave do NestJS Observe                                                        | Opcional; gravada por `npx @nestjs/observe link`                                                                                                |
| `OBSERVE_APP_SECRET`                                                                                                                                                                | Segredo do NestJS Observe                                                      | Opcional; nunca versionar                                                                                                                       |
