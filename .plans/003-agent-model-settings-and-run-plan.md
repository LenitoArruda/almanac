# Plano — Modelo, status e execução manual de agentes

> Spec: .specs/003-agent-model-settings-and-run.md
> Status: done

## 1. Contexto

Pedido do usuário após a spec 002: mostrar/editar modelo, temperatura e status e rodar o agente por um prompt (tela de referência). Escopo registrado na spec 003.

## 2. Objetivo e critérios de aceite

CA1–CA7 da spec 003.

## 3. Escopo

Dentro/fora conforme a spec 003.

## 4. Abordagem técnica

Migration 002 + runner que aplica todos os `.sql`; colunas no repositório; `AgentsService.run` (valida, exige `active`, delega ao `AgentRuntimeService.run`, converte falhas em `502` genérico); runtime usa `model`/`temperature` do agente. Web: tipos, `runAgent`, `useRunAgent`, `AgentRunPanel`, `StatusBadge`, campos no formulário, faixa de metadados no detalhe.

## 5. Arquivos e áreas afetadas

`apps/api/migrations/002_*.sql`, `apps/api/scripts/migrate.mjs`, `apps/api/src/modules/agents/*`, `apps/web/src/{lib,hooks,components/agents,pages,test}/*`, docs.

## 6. Passos de implementação

- [x] 1. Migration e runner.
- [x] 2. Tipos, schema, repositório e service (defaults/validação).
- [x] 3. Endpoint `run` e runtime com modelo/temperatura.
- [x] 4. Testes da API.
- [x] 5. Tipos e cliente do web; formulário e payload.
- [x] 6. Detalhe (faixa de metadados, selo) e painel Run.
- [x] 7. Testes do web; docs; verificação real com PostgreSQL.
- [x] 9. Saída em Markdown com syntax highlight (`react-markdown`, `remark-gfm`, `rehype-highlight`; tokens `--hl-*` no tema claro/escuro). Justificativa das libs: parser Markdown seguro por padrão (sem HTML bruto), tabelas/GFM e realce via highlight.js, em vez de código próprio.
- [x] 8. Histórico de runs: migration 003, repositório, registro no runtime, `GET /agents/:id/runs`, seção Run history no web e testes.

## 7. Riscos e mitigação

Ver spec 003 §6.

## 8. Plano de testes

Ver spec 003 §7.

## 9. QA manual

API real + PostgreSQL via curl: criar (201 com defaults/valores), run em draft (409), PATCH status ativo, run ativo sem chave do provider (502).

## 10. Rollout e rollback

Migration aditiva (colunas com default). Rollback: remover as colunas/constraints manualmente; o código antigo ignora colunas extras.
