# Plano — Loop do agente com estado, objetivo e transições

> Spec: .specs/009-agent-loop-and-state.md
> Status: done

## 1. Contexto

Hoje o run é uma única chamada `generate` da Mastra com tools; o laço de tools é interno e opaco. A spec 009 move o controle do loop para a plataforma.

## 2. Objetivo e critérios de aceite

CA1–CA17 da spec 009 (incluindo CA12b). Aprovação: pedido direto do usuário ("implementa") com as propostas das decisões abertas adotadas como padrão.

## 3. Escopo

### Dentro

- Máquina de estados + loop (módulo puro, testável) e integração ao runtime.
- Migration `005` (colunas aditivas + status `running`), repositório com criação no início e atualização incremental.
- `POST /agents/:id/run` mantém contrato; run esgotado → `502` genérico.
- Web: tag de estado, iterações e linha do tempo no Run history.

### Fora

Streaming, cancelamento, recuperação de run preso, objetivo no cadastro, limites por agente.

## 4. Abordagem técnica

- Decisões adotadas: (1) Mastra permanece **apenas como cliente do modelo** — uma geração por etapa Raciocinar, **sem tools** registradas; a decisão volta como JSON validado com zod pela plataforma. (2) Limites por env: `AGENT_LOOP_MAX_ITERATIONS` (10), `AGENT_LOOP_MAX_DURATION_MS` (120000); observações/argumentos truncados em 2000 chars. (6) Sem feature flag. (7) `exhausted` manual → 502.
- `agent-loop.ts`: tabela de transições, `runAgentLoop(deps)` com dependências injetadas (decidir, executar tool, persistir, relógio).
- Tools executadas pela plataforma via novo `executeTool` no registro (valida com o schema zod; inválido vira decisão inválida).
- Persistência best-effort: `AgentRunsRepository.start/update/finish`.

## 5. Arquivos e áreas

`apps/api/migrations/005_add_agent_run_loop.sql`; `apps/api/src/modules/agents/{agent-loop.ts,agent-loop.spec.ts,agent-runs.repository.ts,agent-runtime.service.ts(+spec)}`; `apps/api/src/modules/tools/tools.registry.ts`; `apps/web/src/lib/api/types.ts`, `components/agents/run-history.tsx(+test)`, tokens CSS; docs (`ARCHITECTURE.md`, `BUSINESS.md`, `.env.example`, `.specs/README.md`).

## 6. Passos

- [x] Migration + repositório
- [x] Módulo do loop e máquina de estados + testes
- [x] Runtime/Registry integrados + testes
- [x] Web (tipos, Run history, testes)
- [x] Docs
- [x] lint, types:check, test, build, QA manual

## 7. Riscos e mitigação

Conforme spec 009 §6. Modelo fora do formato JSON → decisão inválida (CA10).

## 8. Plano de testes

Unitário do loop (CA1–CA10), runtime (CA11, CA17, histórico), web (CA14). Mapeamento CA→teste no spec file do loop.

## 9. QA manual

Conforme spec 009 §7 (sem OPENAI_API_KEY real: provider inválido → `failed`).

## 10. Rollout e rollback

Migration aditiva; reverter o código preserva dados.
