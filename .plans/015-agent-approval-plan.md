# Plano — Aprovação prévia de execução (plano revisado antes de agir)

> Spec: .specs/015-agent-approval.md
> Status: done

## 1. Contexto

Agentes com `requiresApproval` devem gerar um plano sem executar nada, aguardar decisão humana e só então executar (specs 009/010). Respostas do usuário: plano primeiro; triggers pausam e aguardam.

## 2. Objetivo e critérios de aceite

CA1–CA19 da spec. Mapeamento: CA1/2/16 → passos 1, 3, 6; CA3–CA7, CA11, CA15 → passo 2/4; CA8, CA12, CA13 → passo 2/3; CA9/CA10 → passo 4; CA14/CA19 → passos 1/2/3; CA17/CA18 → passo 6.

## 3. Escopo

Dentro: campo `requiresApproval`, fase de plano, aprovar/rejeitar, UI. Fora: aprovação por tool, edição do plano, auth, notificações, expiração.

## 4. Abordagem técnica

- Migration `011`: `agents.requires_approval`; em `agent_runs`: `plan`, `approval_decision`, `decided_at`, `rejection_reason`, `conversation_history` (jsonb), `origin_depth`; constraints de `status`/`state` ampliadas.
- Runtime: `execute()` com `requiresApproval` (e sem `resume`) só gera o plano (uma geração do modelo, sem tools, via `generate` com cache) e deixa o run `awaiting_approval`; devolve `{ runId, plan }`. `approve` valida agente ativo, reivindica o run de forma atômica (`UPDATE … WHERE status='awaiting_approval'`) e executa com `resume` (mesmo run, mesma entrada/histórico/origem; plano entra na percepção/mensagem). `reject` é um UPDATE atômico e anexa a transição.
- Loop: aceita `startFrom` (estado e transições anteriores) para continuar a linha do tempo a partir de `awaiting_approval`; estados novos `planning`, `awaiting_approval`, `rejected`.
- API: `POST /agents/:id/run` → `202 { runId, status, plan }` quando pendente; `POST /agents/:id/runs/:runId/approve` (200 `{ output }`) e `/reject` (200, corpo `{ reason? }` ≤ 500).
- Web: toggle, tags, plano em Markdown e botões no painel Run e no Run history.

## 5. Arquivos e áreas afetadas

`apps/api/migrations/011_*`, `agent.types/schema`, `agents.repository/service/controller`, `agent-runs.repository/controller`, `agent-loop`, `agent-runtime.service`; `apps/web` (types, formulário, detalhe, painel Run, run-history); `.docs/BUSINESS.md`, `ARCHITECTURE.md`.

## 6. Passos de implementação

- [x] 1. Migration + tipos + schema + repositórios (agente e runs)
- [x] 2. Loop e runtime (plano, approve, reject)
- [x] 3. Service/controllers (run 202, approve, reject)
- [x] 4. Triggers (webhook/cron/cadeia) cobertos por `execute`
- [x] 5. Testes da API
- [x] 6. Web: toggle, painel Run, Run history + testes
- [x] 7. Docs, lint, types, test, build, QA

## 7. Riscos e mitigação

Contrato do `POST /run` muda só com toggle ligado; plano não restringe a execução (decisão aberta 1); run em `planning` preso após reinício (limitação já conhecida da spec 009).

## 8. Plano de testes

Unitários (runtime, service, controller, loop) e web (Vitest/Testing Library). Detalhes na seção 7 da spec.

## 9. QA manual

Ver seção 7 da spec.

## 10. Rollout e rollback

Migration aditiva e idempotente; padrão `false` preserva o comportamento atual.
