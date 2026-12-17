# Plano — Encadeamento de agentes na cena (linhas e pulso)

> Spec: .specs/029-agents-chain-visualization.md
> Status: done

## 1. Contexto

Fatia 4 de 4 do épico "escritório 3D" ([mapa](./026-agents-live-office-breakdown.md)). A 026 entrega telemetria e estado inicial; a 027, a cena com os pontos de extensão `engine.layers.overlay`, `engine.addFrameHook` e `engine.robotPosition(id)`. O trigger "Agent" (spec 005) é disparado em `AgentRuntimeService.triggerNextAgent`, ao final de um run bem-sucedido, sem afetar esse run. A 028 (robôs que caminham) corre em paralelo em outro worktree, nos mesmos módulos da cena.

Confirmado no código: `triggerNextAgent` recusa por profundidade (`AGENT_CHAIN_MAX_DEPTH`), destino ausente/inativo/de outra conta, saída grande demais e limite de capacidade; o guardrail de entrada roda dentro de `execute` (e grava um run `blocked` no destino, spec 018). O `AgentsService.announce` já emite `agent.created`/`agent.updated` em toda criação/alteração (inclusive de trigger, e pelo MCP).

## 2. Objetivo e critérios de aceite

Linhas entre origem e destino de cada encadeamento ativo e pulso no disparo. Mapa critério → passo/teste:

| CA  | Onde é atendido                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------- |
| CA1 | passos 2, 5; `telemetry-snapshot.service.spec.ts`, `chain.test.ts` (linhas do estado inicial), eval snapshot                  |
| CA2 | passos 2, 5; `chain.test.ts` (criar/alterar/remover por `agent.updated`), eval "follows a change of the trigger"              |
| CA3 | passos 1, 4, 6; `agent-runtime.telemetry.spec.ts` (aceito antes do run do destino), `chain.test.ts` (`pulseFrame`), hook test |
| CA4 | passos 1, 4; testes de recusa (inativo, profundidade, guardrail), `pulseFrame` refused, eval "refused trigger"                |
| CA5 | passos 4, 6; eval A→B→C (ordem), `ChainPulseTracker` (ordem e ids)                                                            |
| CA6 | passo 4; `pulseFrame` com `reduced` (destaque estático, sem posição, termina em 1,2 s)                                        |
| CA7 | passo 1; testes de ausência de conteúdo (runtime e eval), isolamento por conta (eval e hub já existente da 026)               |

## 3. Escopo

### Dentro

Evento `chain.triggered`, campo `chainTargetId` no snapshot e em `agent.created/updated`, espelho web, estado e hook, `ChainLines` na cena, testes, docs.

### Fora

Editar encadeamentos pela cena, mostrar conteúdo entre agentes, mudar as regras da spec 005, estações/caminhada/balão (028). Indicador na lista `/live`: opcional, não feito (decisão: não é barato sem tocar nos arquivos da 026/028).

## 4. Abordagem técnica

- **Evento `chain.triggered`** (canal do agente de ORIGEM, `publishAgent`): `targetAgentId`, `outcome` (`accepted`/`refused`), `reason` (`target_inactive`, `depth_limit`, `input_too_large`, `capacity`, `guardrail`; `null` se aceito) e `depth`. Só ids e resultado. Destino de outra conta vira `target_inactive` (não revela nada). Quem não assina o agente de origem não recebe; o hub continua filtrando por conta. Entra no hub como evento "sticky" (nunca agrupado).
- **Momento da emissão:** aceito, logo antes de `execute` (portanto antes do `run.started` do destino); recusado, no ponto da recusa. A recusa por guardrail de entrada é prevista antes (mesmas funções puras de `execute`) só para informar a visão; `execute` segue gravando o run `blocked` do destino (spec 018, auditoria). **Decisão:** nesse caso o destino ainda mostra um run `blocked` (o histórico é a fonte da verdade), mas o pulso para antes do destino. Isto atende "o pulso não chega" de CA4; "nenhum run aparece" vale para destino inativo, profundidade, tamanho e capacidade.
- **Linhas no estado inicial e ao vivo:** `chainTargetId` (opcional) no snapshot e nos eventos `agent.created`/`agent.updated`. **Decisão:** reaproveitar `agent.updated` (já emitido em toda mudança de agente, na conta e no canal do agente) em vez de um evento novo de "link": zero caminho novo de emissão e a mesma ordenação por `at`/`seq`. Alternativa descartada: evento `chain.linked/unlinked`, que duplicaria o estado e exigiria ressincronização própria.
- **Web, dados:** `AgentLive.chainTargetId`, `chainLinksOf(state)` (puro; ignora destino desconhecido e auto-laço), `useLiveAgents(options, { onChain })` devolve `links` e chama `onChain` só para eventos ao vivo (não para os do buffer de sincronização). `lib/office/chain.ts` (puro): `ChainPulseTracker` (de-duplica por `seq` por agente, ids em ordem), `pulseFrame` (posição, destaque, chegada, marca de recusa, movimento reduzido), `PulseFeed`.
- **Web, cena:** `engine/chain-lines.ts` (`ChainLines`), arquivo novo: faixa curva por link no `layers.overlay`, atualizada por `addFrameHook` a partir de `robotPosition` (acompanha robôs que andam, 028). Discreta (alfa baixo, cresce rumo ao destino), destacada ao disparar ou quando origem/destino está selecionado. Pulso = esfera percorrendo o arco; aceito termina com flash no destino; recusado para em 55% com marca laranja. Movimento reduzido (`matchMedia`, lido a cada quadro): só destaque estático por 1,2 s. Edições nos arquivos compartilhados: `office-canvas.tsx` (um efeito + duas props) e `office-page.tsx` (feed, tracker, props). `engine.ts` não é tocado.
- **Dependências:** nenhuma.

## 5. Arquivos e áreas afetadas

API: `telemetry.types.ts`, `telemetry-snapshot.service.ts`, `telemetry.hub.ts`, `agent-runtime.service.ts`, `agents.service.ts` (+ specs e `evals/flow-telemetry.eval.ts`). Web: `lib/api/telemetry.ts`, `lib/live-agents.ts`, `hooks/live-agents.ts`, `lib/office/chain.ts`, `lib/office/engine/chain-lines.ts`, `components/office/office-canvas.tsx`, `pages/office-page.tsx` (+ testes). Docs: ARCHITECTURE, BUSINESS, QA, spec, README de specs.

## 6. Passos de implementação

- [x] 1. Contrato e emissão do evento `chain.triggered` na API (+ sticky no hub).
- [x] 2. `chainTargetId` no snapshot e em `agent.created/updated`.
- [x] 3. Testes de API e evals de telemetria.
- [x] 4. Camada pura da web (`chain.ts`, espelho do contrato, estado, hook).
- [x] 5. Testes web da camada de dados.
- [x] 6. `ChainLines` na cena e ligação no canvas e na página.
- [x] 7. Docs, QA completo, QA manual.

## 7. Riscos e mitigação

- Conflito de merge com a 028: mudança da cena em arquivo novo, edições mínimas nos compartilhados, nada reformatado.
- Poluição visual: linhas com alfa baixo; destaque só ao disparar ou selecionar.
- Vazar conteúdo: o evento só tem ids/enum; testes verificam a ausência do texto.
- Relógio do navegador diferente do servidor: não se usa `at` para decidir pulso velho; eventos do buffer de sincronização não animam.

## 8. Plano de testes

API (`agent-runtime.telemetry.spec.ts`, `telemetry-snapshot.service.spec.ts`), evals (`flow-telemetry.eval.ts`), web (`lib/office/chain.test.ts`, `hooks/live-agents.chain.test.tsx`). O canvas não tem teste automatizado: QA manual.

## 9. QA manual

Ver `.docs/QA.md` (seção da spec 029).

## 10. Rollout e rollback

Sem migração e sem flag. Campos novos são opcionais e o evento novo é ignorado por clientes antigos (o reducer descarta tipos desconhecidos). Rollback: reverter o commit.
