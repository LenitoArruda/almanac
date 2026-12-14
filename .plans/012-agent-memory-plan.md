# Plano — Memória dos agentes via tools

> Spec: .specs/012-agent-memory.md
> Status: done

## 1. Contexto

Agentes começam cada run do zero. A spec 012 (aprovada em 2026-12-14) adiciona memória operada pelo próprio agente por quatro tools habilitáveis por agente (`memory.save`, `memory.forget`, `memory.recall`, `memory.soft.save`), mais injeção dos fatos principais no contexto do loop e uma seção Memory somente leitura no console.

Estado atual relevante: tools são definições estáticas em `tools.registry.ts` e `executeTool(ids, id, args)` não recebe contexto; o loop (`agent-loop.ts`) é da plataforma e monta a percepção em `buildPerception`; tools só valem em modo `loop` (spec 010); o web lista tools via `GET /tools`.

## 2. Objetivo e critérios de aceite

CA1–CA22 da spec. Mapeamento de testes na seção 8.

## 3. Escopo

### Dentro

- Migration `009_create_agent_memory.sql` (tabela `agent_memory_facts`).
- Repositório e serviço de memória (limites, validação, mascaramento, notas do run).
- Quatro tools no registro, com contexto por run (`agentId` + memória do run).
- Injeção de fatos principais e notas na percepção; falha de leitura não derruba o run.
- Endpoint `GET /agents/:id/memory` (somente leitura).
- Web: seção Memory no detalhe, hook/API/tipos; as tools aparecem sozinhas via `GET /tools`.
- Docs: ARCHITECTURE.md, BUSINESS.md, índice de specs.

### Fora

- Memória em single shot, edição pelo usuário, busca por relevância, memória compartilhada (ver spec, seção 3).

## 4. Abordagem técnica

- **Armazenamento:** tabela `agent_memory_facts (agent_id, key, value, updated_at)` com PK `(agent_id, key)` e `ON DELETE CASCADE`. O limite de 100 chaves é garantido em transação com `pg_advisory_xact_lock` por agente (conta e faz upsert sob o lock), cobrindo runs simultâneos.
- **Contexto por run:** `executeTool` ganha um 4º parâmetro opcional `ToolContext { agentId, memory }`. `memory` é criado por run (`AgentMemoryService.forRun(agentId)`) e guarda as notas de curto prazo em um `Map` na memória do processo: isolamento entre runs simultâneos e descarte ao fim do run por construção, sem persistência.
- **Tools:** schemas Zod só tipam os argumentos (strings); limites e erros legíveis ficam no serviço, para virarem erro de tool/observação (CA6) em vez de "decisão inválida". Nome exibido = id (`memory.save`), descrições do print/spec.
- **Mascaramento:** `maskSecrets` é movido para `secrets.ts` (reexportado pelo runtime para não quebrar imports) e aplicado a chave e valor ao gravar.
- **Injeção:** a cada decisão em loop, se houver tool de longo prazo habilitada, `AgentMemoryService.snapshot(agentId)` lê os fatos (mais recentes primeiro), separa os principais (até 20 e 4.000 caracteres de valores) e lista as chaves restantes. Falha de leitura → log + run segue sem memória. Notas do run entram na percepção quando existirem. Valores são serializados com `JSON.stringify` (uma linha, delimitados) e rotulados como dado de referência.
- **Endpoint:** `GET /agents/:id/memory` em controller próprio; 404 via `AgentsService.findOne`.
- **Web:** `AgentMemorySection` + `useAgentMemory` + `listAgentMemory`, no padrão de `AgentToolsSection`/`RunHistory`.
- **Dependências novas:** nenhuma.

## 5. Arquivos e áreas afetadas

API: `migrations/009_create_agent_memory.sql`; `src/modules/agents/{secrets.ts, agent-memory.repository.ts, agent-memory.service.ts, agent-memory.controller.ts, agents.module.ts, agent-runtime.service.ts}`; `src/modules/tools/{memory.tool.ts, tools.registry.ts}` e specs correspondentes.
Web: `lib/api/{types,agents}.ts`, `hooks/agents.ts`, `components/agents/agent-memory-section.tsx` (+ teste), `pages/agent-detail-page.tsx`.
Docs: `.docs/ARCHITECTURE.md`, `.docs/BUSINESS.md`, `.specs/012-agent-memory.md`, `.specs/README.md`.

## 6. Passos de implementação

- [x] 1. Migration + repositório (list, get, upsert com limite, delete) e `secrets.ts`.
- [x] 2. `AgentMemoryService` (validação, limites, mascaramento, `forRun`, `snapshot`).
- [x] 3. `memory.tool.ts` + registro + `ToolContext` em `executeTool`.
- [x] 4. Runtime: contexto por run, injeção na percepção, best-effort.
- [x] 5. Controller `GET /agents/:id/memory` + módulo.
- [x] 6. Web: tipos, API, hook, seção Memory, página de detalhe.
- [x] 7. Testes (API e web), lint, types, build; teste real contra PostgreSQL local.
- [x] 8. Docs, spec `done`, plano `done`.

### Desvio durante a execução

- O QA real mostrou que os argumentos das ações ficavam sem máscara na linha do tempo (lacuna herdada da spec 009, exigida pelos CA13/CA19 da 012). O loop ganhou `sanitizeArgs` (máscara recursiva + limite de tamanho), com testes.
- `get_temperature` passou a ser chamada por um wrapper, porque o novo parâmetro `context` de `execute` colidia com o `fetchImpl` opcional da função.

## 7. Riscos e mitigação

- **Concorrência no limite:** advisory lock por agente; teste real com inserções simultâneas.
- **Injeção via memória:** valores em JSON de uma linha + rótulo "dados, não instruções"; teste de delimitação.
- **Tools sem contexto:** `executeTool` sem contexto lança erro claro para tools de memória (nunca grava sem agente).
- **Dado pendente no working tree:** há mudanças não commitadas das specs 010/011; não serão tocadas além do necessário.

## 8. Plano de testes

- `agent-memory.service.spec.ts`: CA3–CA8, CA6, CA12 (isolamento por agente), CA13 (mascaramento), CA15–CA18 (notas), snapshot/limite de fatos principais, repositório em memória fake.
- `memory.tool.spec.ts` + `tools.registry.spec.ts`: CA1, resultados das tools, erro sem contexto.
- `agent-runtime.service.spec.ts`: CA2, CA9, CA10, CA14 (falha de leitura), CA15 no loop, CA19.
- `agent-memory.controller.spec.ts`: CA20.
- Web: `agent-memory-section.test.tsx` (CA21), tools no formulário (CA22, já coberto por lista dinâmica) e detalhe.
- Verificação real: migration + upsert/limite/concorrência/cascade em PostgreSQL local.

## 9. QA manual

Conforme spec 012, seção 7 (passos 1–9), com agente em Loop.

## 10. Rollout e rollback

Nenhuma tool vem habilitada; migration aditiva e idempotente; voltar o código mantém os fatos guardados sem uso.
