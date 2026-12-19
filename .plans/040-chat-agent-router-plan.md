# Plano — Chat com roteamento de agente pela JEV

> Spec: .specs/040-chat-agent-router.md
> Status: done

## 1. Contexto

Falta uma porta de entrada em formato de conversa: o usuário escreve, a JEV (TypeSafe AI) escolhe o agente ativo da conta, o run executa e a resposta chega em streaming. Aprovação, guardrails, limites e isolamento já existem no `AgentsService`/`AgentRuntimeService` e são reaproveitados.

## 2. Objetivo e critérios de aceite

CA1–CA17 da spec. Decisões abertas fechadas com as recomendações (aprovadas pelo usuário em "pode mandar bala"):

- Streaming: saída **já verificada** entregue em trechos (SSE). Nada sai antes dos guardrails de saída (CA6).
- JEV recebe, de cada agente ativo, só `id` (rótulo), nome e descrição (sem descrição: primeiros 200 caracteres das instruções), com segredos mascarados. Instruções completas nunca saem.
- Acesso direto pelo SDK `@typesafe-ai/sdk` (MIT, v0.7.0), chave em `TYPESAFE_API_KEY` no servidor.
- Cancelar: **desvio da recomendação.** Abortar o run exigiria propagar um sinal externo pelo `RunDeadline` e um estado novo (`cancelled`) em runs, telemetria e web; fica como follow-up. Nesta entrega, cancelar fecha a conexão, o chat mostra "interrompido" e o run termina no servidor sem ser exibido (segundo ramo da decisão da spec). O servidor para de enviar trechos quando a conexão cai.

## 3. Escopo

### Dentro

API `POST /chat` (SSE, só sessão), roteador JEV, origem `chat` em runs (migration 016, tipos), página `/chat`, link no menu, aprovar/rejeitar no chat, testes, evals, docs.

### Fora

Persistência de conversas, abortar run, escolha manual, Markdown avançado, API key no chat.

## 4. Abordagem técnica

- `modules/chat/`: `chat.controller.ts` (`POST /chat`, resposta `text/event-stream`), `chat.service.ts` (orquestra), `agent-router.ts` (porta `AgentRouter` + implementação `JevAgentRouter` com `TypeSafeClient.systemOne` e uma pergunta `choice`; rótulo `none` = nenhum agente; timeout 5 s, sem retry), `chat.types.ts`.
- O serviço lista os agentes ativos da conta (`AgentsService.findAll`), pergunta à JEV (estado = histórico + prompt), valida que o agente escolhido está na lista, e chama `AgentsService.run(..., source 'chat')`. Resultado `output` → eventos `chunk`; `awaiting_approval` → evento `approval` (aprovar/rejeitar pelos endpoints existentes; a resposta aprovada vem do `POST /agents/:id/runs/:runId/approve`, mostrada em trechos no cliente).
- Eventos SSE: `routing`, `agent {id,name}`, `chunk {text}`, `approval {agentId,runId,plan}`, `done`, `error {code}`. Erros HTTP-equivalentes (400 payload, 422 bloqueado, 429 limite, 502 falha) viram `error` com código e mensagem genérica.
- Admissão: a chamada à JEV passa pelo limite de frequência da conta (`RunAdmission.acquire` já cobre o run; a JEV só é chamada depois de reservar a vaga, via o mesmo contador de runs por minuto — a decisão é feita dentro do slot).
- `AgentsService.run` ganha parâmetro opcional `source` (`'manual' | 'chat'`), repassado ao runtime (`run` já chama `execute`).
- Web: `pages/chat-page.tsx` (fora do `AppShell`), `lib/api/chat.ts` (fetch com `ReadableStream` + parser SSE, `AbortController`), `components/chat/*`. Aprovação reaproveita as chamadas de approve/reject existentes. Histórico só em estado React.

## 5. Arquivos e áreas afetadas

API: `modules/chat/*` (novo), `app.module.ts`, `agents.service.ts`, `agent-runtime.service.ts`, `agent-runs.repository.ts` (`AgentRunSource`), `migrations/016_add_agent_run_chat_source.sql`, `evals/route-matrix.eval.ts`, novo `evals/flow-chat.eval.ts` + `flows.ts`, `.env.example`, `package.json`.
Web: `routes.tsx`, `app-shell.tsx`, `pages/chat-page.tsx`, `components/chat/*`, `lib/api/chat.ts`, tipos de origem.
Docs: ARCHITECTURE, BUSINESS, DEVELOPMENT (env), QA, spec (decisões fechadas), README de specs.

## 6. Passos de implementação

- [x] 1. Migration 016 + `AgentRunSource` com `chat`; `source` opcional em `AgentsService.run`.
- [x] 2. `agent-router.ts` (JEV) com testes (escolha, none, id inválido, erro, timeout, chave ausente).
- [x] 3. `ChatService` + `ChatController` SSE com testes (CA5–CA13, CA17).
- [x] 4. Rota na matriz de evals, `flow-chat.eval.ts`, `.env.example`.
- [x] 5. Web: cliente SSE, página, rota, link no menu, aprovação, cancelar, nova conversa, testes.
- [x] 6. Docs e spec.
- [x] 7. QA: lint, types:check, test, evals, build, test:e2e.
- [x] 8. Commit e push.

## 7. Riscos e mitigação

- JEV escolhe errado: nome do agente sempre visível. Resposta inválida (rótulo fora da lista) → tratada como "nenhum agente".
- Vazamento de instruções à JEV: só nome/descrição/200 caracteres mascarados.
- Streaming fatiado não reduz latência real: documentado.
- Dependência nova: `@typesafe-ai/sdk` — justificada (pedido explícito do produto; cliente tipado, timeout e erros próprios; alternativa `fetch` manual descartada por contrato não documentado).

## 8. Plano de testes

Vitest na API (router com SDK simulado, serviço, controller + guard, isolamento), eval funcional `[flow:chat]`, rota na matriz; Vitest + MSW no web. CA → testes: CA1–4 web; CA5–11 serviço/controller; CA12 serviço + web; CA13 serviço; CA14 serviço (origem) ; CA15/15b web; CA16 web (a11y básica); CA17 eval de isolamento.

## 9. QA manual

Ver QA.md (seção acrescentada): conversa com dois agentes, seguimento, agente com aprovação, conta sem agentes, chave da JEV inválida, celular/teclado.

## 10. Rollout e rollback

Sem `TYPESAFE_API_KEY` o chat responde erro genérico (CA11) e nada mais é afetado. Migration só amplia o CHECK (rollback: reverter o código; valores `chat` existentes exigiriam limpeza antes de restaurar o CHECK antigo).
