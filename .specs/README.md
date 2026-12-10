# Specs

Este diretório contém as specs de features do projeto.

## Convenções

- Nome: `<numero>-<slug>.md` (3 dígitos, ex.: `001-create-agent.md`).
- Use o template [`_template.md`](./_template.md).
- Status: `draft` · `ready` · `in-progress` · `done` · `blocked`.

## Definition of Ready (resumo)

Uma spec está pronta para implementação quando:

- [ ] Problema e objetivo estão claros.
- [ ] Escopo e fora de escopo estão explícitos.
- [ ] Critérios de aceite são testáveis.
- [ ] Contratos/impactos técnicos relevantes foram mapeados.
- [ ] Dependências e riscos conhecidos estão registrados.

## Índice

- [`001-agent-crud.md`](./001-agent-crud.md) — CRUD de agentes com persistência em PostgreSQL, configuração de trigger (webhook/cron) e integração de runtime via Mastra.ai. `done`
- [`002-web-agent-console.md`](./002-web-agent-console.md) — Web console em React + Vite (Tailwind + shadcn/ui) para operar o ciclo de vida dos agentes, triggers e teste de webhook, com tema claro e escuro. `done`
- [`003-agent-model-settings-and-run.md`](./003-agent-model-settings-and-run.md) — Modelo, temperatura e status do agente + execução manual (`POST /agents/:id/run`) com painel Run no web. `done`
- [`004-agent-tools.md`](./004-agent-tools.md) — Registro de tools, habilitação por agente e primeira tool (`get_temperature` via Open-Meteo). `done`
- [`009-agent-loop-and-state.md`](./009-agent-loop-and-state.md) — Loop do agente fora da Mastra (Perceber → Raciocinar → Agir → Observar → Iterar) com estado atual, objetivo e transições registradas. `done`
