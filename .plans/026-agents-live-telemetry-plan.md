# Plano — Telemetria dos agentes em tempo real e lista ao vivo

> Spec: .specs/026-agents-live-telemetry.md
> Status: done

## 1. Contexto

Fatia 1 de 4 do épico "escritório 3D dos agentes" (mapa: `.plans/026-agents-live-office-breakdown.md`). A 027, a 028 e a 029 consomem esta telemetria, então o contrato de eventos e o estado inicial precisam ser claros e estáveis. Hoje o estado de um run só aparece no painel Run e no Run history do agente aberto, depois de recarregar a tela.

Pontos do código confirmados antes de planejar:

- Todo estado de run passa por `AgentRuntimeService` (`startRecord`, `recordProgress`, `recordFinish`, `planForApproval`, `reject`, `blockInput`, `blockPending`), qualquer que seja a origem (manual, webhook, cron, encadeamento). É o ponto único de emissão.
- Criar, alterar e remover agentes passam por `AgentsService` (também usado pelo MCP, spec 024).
- A sessão do console é o cookie `almanac_session`; o `AuthGuard` global só protege contexto HTTP (`context.getType() !== 'http'` devolve `true`), então o WebSocket faz a própria autenticação no handshake.
- `@nestjs/websockets` e `@nestjs/platform-ws` **não** estavam no `package.json`; a API usa NestJS 12.6 (`@nestjs/core`) e os dois pacotes first-party existem na 12.7.2 com peer `^12.0.0`.

## 2. Objetivo e critérios de aceite

Os CA1 a CA18 da spec. Mapa de cobertura (passo → teste):

| CA                 | Passo | Teste                                                                                                              |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------ |
| CA1, CA2           | 4, 8  | `telemetry-snapshot.service.spec.ts`, `live-agents-page.test.tsx`, `live-agents.test.ts`                           |
| CA3, CA4, CA5, CA7 | 2     | `agent-runtime.telemetry.spec.ts`, `flow-telemetry.eval.ts`, `run-telemetry.spec.ts`                               |
| CA6, CA13          | 2     | `run-telemetry.spec.ts`, `agent-runtime.telemetry.spec.ts` (sem conteúdo), `telemetry-snapshot.service.spec.ts`    |
| CA8                | 3, 8  | `flow-telemetry.eval.ts`, `live-agents-page.test.tsx`                                                              |
| CA9                | 8     | `live-agents.test.ts`, `live-agents-page.test.tsx`                                                                 |
| CA10, CA11         | 5, 6  | `telemetry.hub.spec.ts`, `telemetry.gateway.spec.ts`, `flow-telemetry.eval.ts`                                     |
| CA12               | 5, 8  | `telemetry.hub.spec.ts`, `telemetry.gateway.spec.ts`, `live-agents-page.test.tsx`                                  |
| CA14               | 4, 8  | `telemetry-snapshot.service.spec.ts` (seq antes do banco), `live-agents-page.test.tsx`, `telemetry-socket.test.ts` |
| CA15               | 5, 8  | `telemetry.hub.spec.ts`, `telemetry.gateway.spec.ts`, `live-agents-page.test.tsx`, `telemetry-socket.test.ts`      |
| CA16               | 1, 5  | `telemetry.service.spec.ts`, `telemetry.hub.spec.ts`, `agent-runtime.telemetry.spec.ts`                            |
| CA17               | 8     | `live-agents-page.test.tsx`                                                                                        |
| CA18               | 5     | `telemetry.hub.spec.ts`, `telemetry.gateway.spec.ts`                                                               |

## 3. Escopo

### Dentro

- Barramento de telemetria em memória, hub de conexões e gateway WebSocket (`/telemetry`).
- Emissão pelo runtime (run) e pelo `AgentsService` (agente criado, alterado, removido).
- `GET /telemetry/agents` (estado inicial e ressincronização), rota privada, na matriz dos evals.
- Página "Live agents" (`/live`) e link no menu.
- Limites, eventos de segurança, testes, evals e documentação (BUSINESS, ARCHITECTURE, QA).

### Fora

Cena 3D, painel, balão (027, 028), encadeamento visual (029), histórico de telemetria, API key no WebSocket, mais de uma instância da API.

## 4. Abordagem técnica

**Decisões desta fatia (as três "decisões abertas" da spec foram fechadas com as propostas da própria spec, que o usuário aprovou ao aprovar a spec e o épico):**

1. **Limites** padrão: 5 conexões por conta, 200 assinaturas por conexão, 20 eventos/s por agente por conexão; configuráveis por `TELEMETRY_MAX_CONNECTIONS`, `TELEMETRY_MAX_SUBSCRIPTIONS`, `TELEMETRY_MAX_EVENTS_PER_SECOND`; valor inválido vale o padrão (regra da spec 017).
2. **Mais de um run no mesmo agente:** a linha mostra o run mais recente e um contador de runs ativos (CA9).
3. **Uma instância da API:** o barramento e a sequência vivem na memória do processo; registrado na ARCHITECTURE.

**Transporte.** `@nestjs/websockets` + `@nestjs/platform-ws` (first-party; `ws` vem como dependência do segundo), no mesmo servidor HTTP, caminho `/telemetry`. `main.ts` troca o adaptador padrão (Socket.IO) por `WsAdapter`. A autenticação acontece no **handshake** (`verifyClient` do `ws`): cookie de sessão válido e `Origin` igual a `WEB_ORIGIN` (ou ausente, como no `AuthGuard`); senão `401`/`403` antes de abrir. Como `verifyClient` é fixo no decorator do gateway, o verificador de cada app é registrado por servidor HTTP (`WeakMap`), o que permite vários apps no mesmo processo (testes).

**Protocolo.** Mensagens JSON `{ event, data }`. Cliente: `subscribe` / `unsubscribe` com `{channel:'account'}` ou `{channel:'agent', agentId}`. Servidor: `subscribed`, `unsubscribed`, `refused` (mesma resposta para agente de outra conta e inexistente) e `telemetry` `{ channel, data: TelemetryEvent }`. Contrato tipado em `telemetry.types.ts` (espelhado em `apps/web/src/lib/api/telemetry.ts`).

**Eventos.** `run.started`, `run.state` (estado, motivo, ação, observação, iteração, `approval`, `blocked`), `run.finished` (estado final, duração, tokens), `agent.created|updated|removed`. Todo evento de run traz `runId`, `source`, `originAgentId` e `startedAt`. Estados terminais saem **só** de `RunTelemetry.finish` (uma vez, com estágio e categoria do bloqueio quando houver; nunca conteúdo). Texto longo é mascarado (`maskSecrets`) e truncado em 200 caracteres.

**Sequência.** `seq` por canal (cada agente e a conta), `max(Date.now(), último + 1)`: estritamente crescente e ainda ordenada depois de reiniciar a API (o contador em memória recomeça, o relógio não).

**Estado inicial.** `GET /telemetry/agents` devolve, por agente, `seq`, runs ativos (`running` há menos de 1 h ou `awaiting_approval`, no máximo 10 listados + contagem total) e o último run (estado final visível, CA7). O `seq` é lido **antes** das consultas, então eventos com `seq` maior são aplicados por cima sem lacuna. A consulta nova é `AgentRunsRepository.findLiveRuns` (só colunas de estado; nunca entrada, saída, plano ou erro).

**Entrega e segurança.** O barramento entrega em `setImmediate`, com `try/catch` por ouvinte (CA16). O hub só entrega a conexões da **mesma conta** com assinatura correspondente (dupla checagem). Excesso de eventos: estados intermediários são agrupados no último; estados finais, `awaiting_approval`, início de run e eventos de agente nunca são agrupados (CA18). Cliente lento (`bufferedAmount` > 4 MB) é desconectado. A sessão é reverificada a cada 15 s (CA12). Heartbeat ping/pong de 30 s libera conexões mortas (CA15). Eventos de segurança novos: `telemetry_opened`, `telemetry_closed`, `telemetry_refused`, `telemetry_subscription_refused`, `telemetry_rate_limited` (sem conteúdo dos eventos nem id de agente de outra conta).

**Web.** Máquina de estados pura (`lib/live-agents.ts`: snapshot + eventos em qualquer ordem, nunca volta a um estado mais antigo), socket com reconexão e intervalo crescente (`lib/telemetry-socket.ts`), hook `useLiveAgents` (a cada abertura: assina a conta, lê o estado, assina cada agente, lê o estado de novo e só então aplica os eventos que chegaram) e a página `/live`.

**Dependências novas** (justificadas): `@nestjs/websockets` e `@nestjs/platform-ws` (suporte first-party do Nest a WebSocket, pedido do usuário), `@types/ws` e `ws` como devDependencies (tipos do gateway; cliente real nos testes do gateway). Nenhuma no web.

## 5. Arquivos e áreas afetadas

- `apps/api/src/modules/telemetry/` (novo): types, config, service (barramento), run-telemetry, snapshot service, controller, hub, gateway, módulos e testes.
- `apps/api/src/modules/agents/`: `agent-runtime.service.ts` (emissão), `agents.service.ts` (agente criado/alterado/removido), `agent-runs.repository.ts` e fake (`findLiveRuns`), `agents.module.ts` (importa o barramento; exporta os repositórios).
- `apps/api/src/modules/auth/`: `auth.module.ts` (exporta `AUTH_CONFIG`), `security-log.ts` (novos tipos).
- `apps/api/src/app.module.ts`, `apps/api/src/main.ts` (adaptador `ws`).
- `apps/api/evals/`: `harness.ts`, `flow-telemetry.eval.ts`, `flows.ts`.
- `apps/web/src/`: `lib/api/telemetry.ts`, `lib/live-agents.ts`, `lib/live-labels.ts`, `lib/telemetry-socket.ts`, `hooks/live-agents.ts`, `components/live/*`, `pages/live-agents-page.tsx`, `routes.tsx`, `components/layout/app-shell.tsx`, testes.
- Docs: `.docs/BUSINESS.md`, `.docs/ARCHITECTURE.md`, `.docs/QA.md`, `.specs/README.md`, spec 026.

## 6. Passos de implementação

- [x] 1. Barramento (`TelemetryService`): `seq` por canal, entrega assíncrona isolada por ouvinte.
- [x] 2. `RunTelemetry` e emissão no runtime: início, transições, estados finais, aprovação (planejar, aprovar, rejeitar), bloqueios de entrada e de saída, falha de plano.
- [x] 3. Emissão de agente criado, alterado e removido no `AgentsService`.
- [x] 4. `findLiveRuns` (repositório e fake), `TelemetrySnapshotService` e `GET /telemetry/agents`.
- [x] 5. Hub (conexões, assinaturas, limites, agrupamento, cliente lento, sessão) e gateway WebSocket com autenticação no handshake; `WsAdapter` no `main.ts`; módulos.
- [x] 6. Harness dos evals, `flow-telemetry.eval.ts` e a rota na matriz.
- [x] 7. Testes da API (unitários, hub, gateway com `ws` real, runtime).
- [x] 8. Web: estado puro, socket, hook, página, link no menu e testes.
- [x] 9. Documentação (BUSINESS, ARCHITECTURE, QA, índice de specs) e QA completo.

## 7. Riscos e mitigação

| Risco                                        | Mitigação                                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Estado divergente após queda                 | `seq` lido antes do banco, estado lido duas vezes na conexão, eventos em fila aplicados por cima                   |
| Vazamento entre contas                       | Evento carrega a conta; hub só entrega à mesma conta com assinatura; mesma resposta para outra conta e inexistente |
| Conteúdo sensível em evento                  | Só campos de estado; texto mascarado e truncado; bloqueio com estágio e categoria                                  |
| Telemetria degradando runs                   | Entrega em outro tick, `try/catch` por ouvinte e em toda emissão; cliente lento desconectado                       |
| `running` órfão após reiniciar a API         | Run `running` com mais de 1 h não conta como ativo (constante `LIVE_RUNNING_MAX_AGE_HOURS`)                        |
| Consulta de estado lenta com muito histórico | Índice `(agent_id, created_at DESC)` já existe; follow-up: índice parcial por status se o volume crescer           |

## 8. Plano de testes

Ver o mapa da seção 2. Comandos: `bun run lint`, `bun run types:check`, `bun run test`, `bun run evals`, `bun run build`.

## 9. QA manual

Ver `.docs/QA.md`, seção "QA manual da telemetria ao vivo (spec 026)".

## 10. Rollout e rollback

Aditivo, sem migração nem feature flag. Reverter é remover `TelemetryModule` do `AppModule`, o `useWebSocketAdapter` do `main.ts` e a emissão (opcional no runtime e no `AgentsService`).
