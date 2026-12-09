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

- [`001-agent-crud.md`](./001-agent-crud.md) — CRUD de agentes com persistência em PostgreSQL, configuração de trigger (webhook/cron) e integração de runtime via Mastra.ai. `draft`
