# Plano — CRUD de agentes com triggers

> Spec: .specs/001-agent-crud.md
> Status: done

## 1. Contexto

O projeto possui apenas scaffold NestJS em `apps/api`. A spec 001 define o CRUD de agentes com persistência em PostgreSQL (fonte de verdade), triggers (webhook/cron) ativados e disparo mínimo via Mastra.ai. Usuário aprovou implementação com defaults.

## 2. Objetivo e critérios de aceite

Entregar endpoints CRUD + endpoint de webhook inbound + agendamento cron, persistidos em PostgreSQL, com invocação mínima via `@mastra/core`.

Mapeamento:

- CA1-CA4: POST /agents + validação Zod + unicidade name.
- CA5-CA7: GET /agents, GET /agents/:id, 404.
- CA8-CA10: PATCH /agents/:id, DELETE /agents/:id, reconciliação de triggers.
- CA11-CA14: config/validação/reconciliação webhook+cron.
- CA15-CA17: disparo webhook (202) e cron (invocação) via Mastra runtime.
- CA18-CA19: Postgres fonte de verdade, erros previsíveis.

## 3. Escopo

### Dentro

- Módulo `agents` na API (controller/service/repository/DTOs).
- Módulo de DB (pg Pool) + migration SQL.
- Tabela `agents` com trigger JSONB e webhook_token.
- Scheduler com `@nestjs/schedule` para cron.
- Serviço de runtime Mastra (`@mastra/core`).
- Testes unitários/integrados dos fluxos principais.
- Atualização de `.env.example` e docs afetadas.

### Fora

- Auth de usuário/multi-tenancy.
- UI web.
- Histórico de runs/fila durável/streaming.
- Assinatura HMAC de webhook.

## 4. Abordagem técnica

- DB: `pg` Pool como provider Nest (simples, ESM-friendly). Migration SQL em `apps/api/migrations/001_create_agents.sql` + script npm.
- Validação: Zod schemas com pipe simples (Nest 12 Standard Schema/pipe manual leve).
- IDs: UUID (`crypto.randomUUID()`). `name` único normalizado por comparação case-insensitive (`lower(name)` índice único).
- Trigger: JSONB com blocos `{ webhook?: { enabled, token }, cron?: { enabled, expression } }`.
- Webhook: token aleatório gerado ao habilitar; endpoint público `POST /webhooks/agents/:token` retorna `202` com ack.
- Cron: `@nestjs/schedule` SchedulerRegistry + CronJob; timezone UTC; expressão validada.
- Mastra: `new Agent({ id, name, instructions, model })` e `generate()` com payload do trigger; model via `MASTRA_MODEL` (default `openai/gpt-4o-mini`).
- Erros: Nest exceptions mapeadas para respostas previsíveis.

Decisões/defaults aprovados pelo usuário:

- Postgres fonte de verdade; Mastra runtime.
- Ativar triggers (webhook+cron).
- Campos v1 conforme spec.
- Ack async mínimo (202), sem persistência de runs.
- Webhook por URL não adivinhável com token.
- Trigger em blocos independentes.
- Hard delete; PATCH parcial.
- UUID; name único case-insensitive (trim).
- Cron 5 campos, UTC.

## 5. Arquivos e áreas afetadas

- `.specs/001-agent-crud.md` (status)
- `.plans/001-agent-crud-plan.md`
- `apps/api/package.json` (deps/scripts)
- `apps/api/src/app.module.ts`
- `apps/api/src/main.ts` (validation pipe / http config se necessário)
- `apps/api/src/modules/agents/*`
- `apps/api/src/modules/database/*`
- `apps/api/migrations/*`
- `apps/api/src/modules/agents/**/*.spec.ts` / tests
- `.env.example`
- `.docs/ARCHITECTURE.md` (estado/decisão registrada)
- `.docs/BUSINESS.md` (estado MVP)
- `.docs/DEVELOPMENT.md` / `README.md` se necessário para setup DB

## 6. Passos de implementação

- [x] 1. Criar plano e atualizar status da spec para implementing.
- [x] 2. Adicionar dependências e scripts (pg, @nestjs/schedule, @nestjs/config, @mastra/core, zod, types).
- [x] 3. Implementar módulo de database (Pool + config) e migration SQL.
- [x] 4. Implementar domínio agents (tipos, schemas zod, repository, service, controller).
- [x] 5. Implementar triggers (webhook token endpoint + cron scheduler + reconciliação).
- [x] 6. Implementar runtime Mastra e integração de disparo.
- [x] 7. Escrever/ajustar testes (unit + integração HTTP).
- [x] 8. Rodar lint/types/test/build e QA manual.
- [x] 9. Atualizar docs/spec/plan e preparar relatório/commit-push.

## 7. Riscos e mitigação

- Compatibilidade de pacotes com Nest 12/ESM: usar imports .js e APIs suportadas; testar build.
- Mastra exige API key/model: tornar model/env configurável e falhar com erro controlado no disparo.
- Cron órfão: reconciliar em create/update/delete.
- DB indisponível em teste: mockar repository/pool em unit tests; integração usa app com providers mockados.

## 8. Plano de testes

- Unit: schemas (validação/trigger inválido), service (CRUD, conflito, reconciliação), trigger service (register/unregister).
- Integração HTTP (Supertest): POST/GET/PATCH/DELETE/POST webhook com repos/runtime/scheduler mockados.
- Comandos: `bun run lint`, `bun run types:check`, `bun run test`, `bun run build` (e e2e se aplicável).

## 9. QA manual

- Subir Postgres, aplicar migration, configurar `.env`.
- Criar agente com webhook; chamar webhook e observar 202.
- Criar agente com cron curto; observar disparo.
- Atualizar/remover e confirmar reconciliação.

## 10. Rollout e rollback

- Rollout: aplicar migration 001 e deploy da API.
- Rollback: rollback de deploy; migration de rollback manual (`DROP TABLE agents`) apenas se ambiente limpo (registrar risco de perda de dados).
