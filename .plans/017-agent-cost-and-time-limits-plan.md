# Plano — Limites de custo e de tempo dos runs

> Spec: .specs/017-agent-cost-and-time-limits.md
> Status: implementing

## 1. Contexto

Segunda fatia do épico de segurança (mapa: `.plans/016-agent-security-breakdown.md`). Depois das contas (spec 016), o custo e o tempo de cada run precisam de teto: hoje a entrada agregada, o payload do webhook, os tokens de saída e o gasto não têm limite; não há limite de frequência nem de simultaneidade; e o limite de 120 s só é verificado entre etapas do loop (uma chamada travada não é interrompida).

Execução em modo orquestrado: worktree `almanac-spec-017`, branch `spec/017`, **sem banco e sem Docker** (a migration é escrita mas não aplicada; a lógica é coberta por fakes em memória).

## 2. Objetivo e critérios de aceite

CA1–CA11 da spec 017. Mapeamento:

| CA  | Onde é coberto                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `AgentsService.run` (campo e agregado, 400) e webhook controller (413); `run-limits.config`; testes de service/controller; eval `limits`          |
| 2   | `generate()` passa `maxOutputTokens`; `finishReason === 'length'` vira `truncated` (transição + coluna); testes do runtime; eval                  |
| 3   | `TokenMeter` por run (inclui plano e tool `openai`); `LimitReachedError('token budget reached')` → `exhausted`; testes do loop/runtime; eval      |
| 4   | colunas `input_tokens`, `output_tokens`, `tokens_estimated`, `output_truncated` em `agent_runs`; `AgentRunResponse`; Run history (web); testes    |
| 5   | `RunAdmission` (simultâneos + por minuto por conta + webhook por agente) chamado em manual, aprovação, webhook, cron e cadeia; testes; eval       |
| 6   | `RunDeadline` (AbortController + timer + `Promise.race`) no loop e no plano; `runCommand` mata o filho ao abortar; testes com timers falsos; eval |
| 7   | execução aprovada cria `TokenMeter`/`RunDeadline` novos (espera humana fora do relógio); teste do runtime                                         |
| 8   | `readRunLimits` (positivo inteiro ou padrão seguro); sem campo de limite no schema do agente; testes por variável; eval                           |
| 9   | `AGENT_LOOP_MAX_DURATION_MS` (padrão 120000) documentada e provada com modelo/tool lentos (timers falsos); diferença anterior × nova no relatório |
| 10  | `apps/api/evals/limits.eval.ts` (categoria `limits`)                                                                                              |
| 11  | web: tokens e motivo de `exhausted` no Run history; mensagens para 400/413/429 no console e no testador de webhook; testes                        |

## 3. Escopo

### Dentro

Ver seção 3 da spec: tamanho de entrada, tokens por geração e por run, contabilização, frequência/simultaneidade, tempo rígido, evals, web (tokens e mensagens), documentação (DEVELOPMENT, ARCHITECTURE, QA, `.env.example`, spec 009 CA9).

### Fora

Quota diária/mensal, billing, limites configuráveis pela UI ou por agente, rate limit distribuído, guardrails de conteúdo (018).

## 4. Abordagem técnica

- **Configuração (`run-limits.config.ts`):** `readRunLimits(env)` com `positiveInt` (ausente, inválido, zero ou negativo → padrão). Variáveis: `RUN_MAX_INPUT_CHARS` (20000), `RUN_MAX_TOTAL_INPUT_CHARS` (60000), `RUN_MAX_OUTPUT_TOKENS` (2048), `RUN_TOKEN_BUDGET` (50000), `AGENT_LOOP_MAX_DURATION_MS` (120000, já existente), `RUN_MAX_CONCURRENT` (5), `RUN_MAX_PER_MINUTE` (30), `WEBHOOK_MAX_PER_MINUTE` (10). Tolerância de 5 s é constante documentada (não configurável). Nenhum limite aparece no schema do agente (CA8). Valores lidos do ambiente a cada uso (compatível com `vi.stubEnv`).
- **Admissão (`RunAdmission`, injetável, relógio injetável):** concorrência por conta (lease com `release()` idempotente) + `RateLimiter` (de `auth/throttle.ts`, janela fixa de 1 min) por conta e por agente de webhook. Fica **fora** do `AgentRuntimeService` para que valha também nos evals que trocam o runtime por stub. Chamada em: `AgentsService.run` (release em `finally`; `awaiting_approval` libera ao terminar a chamada, logo não conta), `approveRun` (só simultaneidade, **antes** de `claimApproval`, para não deixar o run preso em `running`), webhook controller (404 → 413 → 429 por agente → 429 por conta; release no `.finally` da execução em segundo plano), cron (`AgentTriggerService`: descarta + `SecurityLog`) e cadeia (`triggerNextAgent`: descarta + `SecurityLog`). Chave da conta: `ownerId ?? 'legacy'`. Novo evento `run_limit_exceeded` (campos fechados: `accountId`, `reason`).
- **Tamanho (CA1):** `AgentsService.run` valida, depois do zod, cada campo (`RUN_MAX_INPUT_CHARS`) e a soma entrada + histórico (`RUN_MAX_TOTAL_INPUT_CHARS`) → `400` no formato `errors[]` existente. O schema zod mantém só estrutura; os máximos literais de 20000 saem do schema de run (agora vêm da configuração). Webhook: `JSON.stringify(body).length` acima do limite → `413`.
- **Tokens (CA2–CA4):** `TokenMeter` por run (`ensureAvailable()` lança `LimitReachedError('token budget reached')` quando soma ≥ orçamento; `record()` usa `totalUsage ?? usage` do provider; sem uso informado → estimativa conservadora `ceil(chars/3)` marcada `estimated`). `generate()` verifica o orçamento antes da chamada, passa `maxOutputTokens` e `abortSignal`, não conta tokens em cache hit e não cacheia resposta truncada; `maxOutputTokens` entra na chave de cache. A tool `openai` recebe o meter pelo `ToolContext`, checa orçamento antes, registra `prompt_tokens`/`completion_tokens` (ou estimativa) e usa `min(OPENAI_TOOL_MAX_TOKENS, RUN_MAX_OUTPUT_TOKENS)`.
- **Truncamento (decisão registrada):** `finishReason === 'length'` → `truncated`. Modo loop: decisão inválida "reply was cut off by the output token limit" (transição marcada `truncated`, o loop tenta de novo dentro do orçamento). Resposta única: o run **conclui com a flag** `output_truncated` e a transição final marcada; nunca silencioso (badge no Run history). Plano de aprovação truncado: o run **falha** (um humano não pode aprovar um plano cortado).
- **Tempo rígido (CA6/CA7/CA9):** `RunDeadline` (AbortController + `setTimeout` com `unref`, `race()` via `Promise.race` com `.catch` no perdedor, `dispose()`). `runAgentLoop` corre cada `decide`/`act` contra o deadline e checa orçamento/tempo nos dois pontos do `checkTime`; `LimitReachedError` vira `exhausted` com o motivo (tempo/orçamento), nunca `failed`, e não é engolido pelo `catch` de tool. O plano tem deadline próprio (`planning → exhausted`). `ToolContext.signal` chega a `run_command` (mata o filho com SIGKILL) e às tools com `fetch` (openai). Aprovação cria meter/deadline novos. `POST /run` continua `502` genérico.
- **Contabilização (migration `013_add_agent_run_limits.sql`):** colunas nulas aditivas; tokens do plano gravados em `awaitApproval`; ao aprovar o runtime soma os do plano (lidos em `findPending`) e grava o total em `finish`.
- **Web:** `formatTokens`, chip de tokens (com "est.") e badge "Output truncated" no Run history; mensagens do `exhausted` legíveis; `runErrorMessage` do console e do testador de webhook com texto específico para 400/413/429 (o texto de 429 do `client.ts` é de login). Novos textos em helper próprio para diminuir conflito com alterações locais não commitadas.
- **Sem dependências novas.**

## 5. Arquivos e áreas afetadas

- Novo: `apps/api/migrations/013_add_agent_run_limits.sql`; `apps/api/src/modules/agents/{run-limits.config,run-admission,run-meter,run-deadline}.ts` (+ specs); `agent-runs.store.fake.ts`; `apps/api/evals/limits.eval.ts`; `apps/web/src/lib/run-limits.ts` (+ teste).
- Alterado: `agent-loop.ts`, `agent-runtime.service.ts`, `agents.service.ts`, `agent.schema.ts`, `agents.module.ts`, `agent-webhooks.controller.ts`, `agent-trigger.service.ts`, `agent-runs.repository.ts`, `auth/security-log.ts`, `tools/{tool-context,tools.registry,command.tool,openai.tool}.ts`, `evals/harness.ts`; specs existentes afetadas.
- Web: `lib/api/types.ts`, `run-history.tsx`, `agent-run-panel.tsx`, `webhook-tester.tsx`, `test/factories.ts`.
- Docs: `.docs/{DEVELOPMENT,ARCHITECTURE,QA}.md`, `.env.example`, spec 009 (somente a frase do CA9, exigida pela spec 017).

## 6. Passos de implementação

- [x] 1. Config dos limites (`run-limits.config.ts`) + testes por variável
- [x] 2. `RunAdmission` + `SecurityLog` (`run_limit_exceeded`) + testes
- [x] 3. `TokenMeter` e `RunDeadline` + testes
- [x] 4. Loop: `LimitReachedError`, race com deadline, orçamento, `truncated` + testes
- [x] 5. Runtime: `generate` (maxOutputTokens, usage, truncated, cache), plano com deadline, aprovação com meter novo, tokens no histórico + testes
- [x] 6. Tools: `ToolContext` (meter, signal), `openai`, `run_command` (kill) + testes
- [x] 7. Repositório + migration 013 + fake em memória
- [x] 8. `AgentsService` (tamanho, 429), webhook, cron, cadeia + testes
- [x] 9. Evals `limits` + harness
- [x] 10. Web (tipos, Run history, mensagens, testes)
- [x] 11. Docs (DEVELOPMENT, ARCHITECTURE, QA, `.env.example`, spec 009 CA9)
- [x] 12. QA completo e commits (QA manual contra banco real continua pendente)

## 7. Riscos e mitigação

- Valores padrão sem medição → contabilização (CA4) permite ajustar; todos configuráveis por ambiente.
- Estimativa de tokens aproximada → conservadora (`chars/3`) e marcada como estimada.
- Interromper chamada em curso pode deixar efeito parcial → o filho é morto e o run termina `exhausted`; efeito já executado (ex.: comando) fica no histórico.
- Limites em memória por instância → aceito (uma instância).
- Arquivos tocados que também têm edição local não commitada na árvore principal (`command.tool.ts`, `tools.registry.ts`, `run-history.tsx`, `agent-run-panel.tsx`) → diffs mínimos e localizados; reportado ao orquestrador. A tool `os_shell` (não commitada) precisará do mesmo repasse de `signal` depois.
- Migration não aplicada em banco real → SQL aditivo e idempotente; QA manual pendente.

## 8. Plano de testes

Unit (fakes em memória, timers falsos): config, admissão, meter, deadline, loop, runtime (single shot, loop, plano, aprovação, cache, usage real e estimado, truncamento, orçamento, tempo), service/controller (400/413/429), tools, repositório (SQL por mock do pool), web (Vitest + MSW). Evals `limits` por categoria. QA: `lint`, `types:check`, `test`, `test:e2e`, `evals`, `build`.

## 9. QA manual (PENDENTE neste ambiente: sem banco/Docker; a migration 013 não foi aplicada em banco real)

1. Entrada gigante e histórico longo → 400. 2. Loop forçado com `RUN_TOKEN_BUDGET` baixo → `exhausted` "token budget reached". 3. Modelo lento + `AGENT_LOOP_MAX_DURATION_MS` baixo → termina em até limite + 5 s. 4. Webhook em laço → 429. 5. Tokens no Run history.

## 10. Rollout e rollback

Sem feature flag; limites ativos por padrão e não desligáveis. Migration aditiva; voltar o código preserva os dados (colunas nulas ignoradas).

## 11. Resultado da execução (2026-12-15, worktree `almanac-spec-017`, branch `spec/017`)

- QA automatizado na árvore commitada: `lint`, `types:check`, `test:e2e` (7), `evals` (50, categoria nova `limits` com 21) e `build` passaram. `bun run test` (turbo, api 444 + web 189): a API passa sempre; o web passou em 2 de 4 execuções completas pelo turbo e, nas demais, 3 a 4 testes falharam por timeout de `findBy*` sob carga paralela (`auth-pages`, `tools`, `agent-form-page` e `run-history`, inclusive testes anteriores a esta spec); isoladamente (`vitest run` em `apps/web`) os 189 passam. Tratado como flake de carga pré-existente; os testes novos da spec usam timeout maior para não piorá-lo, e depois disso 3 execuções seguidas de `bun run test` passaram (api 444 + web 189).
- **Pendente:** QA manual da seção 9 e aplicação da migration `013_add_agent_run_limits.sql` em banco real (sem Postgres/Docker nesta máquina). Por isso a spec permanece `implementing`.
- Decisões das propostas aprovadas aplicadas: valores padrão da tabela da spec (decisão aberta 1); estimativa conservadora `ceil(chars/3)` marcada como estimada (2); disparo de cron/cadeia acima do limite é descartado com evento de segurança, sem fila (3).
- Decisões de implementação: resposta única truncada conclui com a flag `output_truncated` (transição e badge no Run history); plano truncado falha; no modo loop a resposta truncada vira decisão inválida sinalizada. Saída de um agente maior que `RUN_MAX_INPUT_CHARS` não é encadeada (CA1 vale também para o próximo agente). Corpos HTTP acima de ~100 kB continuam recusados com `413` pelo parser do Express (anterior a esta spec).
- Diferença para a spec 009 (CA9): antes o tempo só era verificado entre as etapas e uma chamada travada não era interrompida; agora a chamada em curso é abortada (`AbortSignal` + `Promise.race`), o filho de `run_command` é morto e o run termina `exhausted` em até 125 s. A frase foi atualizada na spec 009.
