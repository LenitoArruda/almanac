# Plano — Trigger Agent

> Spec: .specs/005-agent-trigger-chain.md
> Status: implementing

## Abordagem

- Migration `006`: coluna `agent_runs.origin_agent_id` (FK, `ON DELETE SET NULL`) e origem `agent` no check de `source`.
- Contrato: `trigger.agent = { enabled, agentId }`; validação no service (alvo existe, ativo, não é o próprio agente, sem ciclo) com `400` em `trigger.agent.agentId`.
- Runtime: após run bem-sucedido, dispara o alvo sem bloquear o run de origem; profundidade limitada por `AGENT_CHAIN_MAX_DEPTH` (5); alvo ausente/inativo é ignorado com log.
- Web: checkbox Agent + dropdown de agentes ativos (exceto o atual), seção no detalhe, tag "Agent · nome" no Run history.

## Passos

- [x] Migration, tipos, schema, repositório de runs
- [x] Validação (service) e encadeamento (runtime)
- [x] Testes da API e do web
- [x] Lint, tipos, testes e build
- [ ] Verificação real com PostgreSQL e modelo (A → B)
