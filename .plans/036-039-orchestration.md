# Orquestração — specs 036–039

> **Range:** 036-039
> **Criado em:** 2026-12-18
> **Branch base:** feat/rag-ingestion @ c9b8ce6
> **Status:** done (integração local; push pendente)

## 1. Specs do range

| Spec | Título                                            | Status   | Worktree            | Branch   | Estado   | Observações                           |
| ---- | ------------------------------------------------- | -------- | ------------------- | -------- | -------- | ------------------------------------- |
| 036  | Cozinha e sala de jogos no escritório 3D          | approved | ../almanac-spec-036 | spec/036 | pendente | onda 1                                |
| 037  | Rotina do agente ocioso: comer e cochilar         | approved | —                   | spec/037 | pendente | onda 2; depende de 036                |
| 038  | Sala de jogos: jogar sozinho e em dupla           | approved | —                   | spec/038 | pendente | onda 3; mexe na pessoa e no movimento |
| 039  | Celular a caminho da mesa quando chega uma tarefa | approved | —                   | spec/039 | pendente | onda 3; mexe na pessoa e no movimento |

Estados: `pendente | executando | mesclada | bloqueada | falhou | pulada`.

## 2. Ondas

| Onda | Specs    | Lançada em | Concluída em | Merge/push        |
| ---- | -------- | ---------- | ------------ | ----------------- |
| 1    | 036      | 2026-12-18 | 2026-12-18   | `a2bd3ad` (local) |
| 2    | 037      | 2026-12-18 | —            | —                 |
| 3    | 038, 039 | 2026-12-18 | —            | —                 |

## 3. Grafo de dependências

```text
036 → 037 → 038
          → 039
```

## 4. Log de progresso

- 2026-12-18 — specs 036-039 aprovadas pelo usuário no chat e commitadas (`c9b8ce6`).
- 2026-12-18 — decisões de orquestração: integração local em `feat/rag-ingestion` (push bloqueado pelo 403 de permissão no GitHub, não contornado); infra via `docker compose`; commits com o trailer `Co-Authored-By: Claude Sonnet 5.5`; 038 e 039 integradas em ordem numérica por mexerem nos mesmos arquivos.

- 2026-12-18 — [036] subagente lançado (background) no worktree `../almanac-spec-036`.
- 2026-12-18 — [036] concluído: RESULTADO ok, commits `e27269b` e `5a2d246` (CA5 parcial: 60 fps não medido; colisão de rotas amostrada).
- 2026-12-18 — onda 1 integrada: merge `a2bd3ad`, QA verde (lint, tipos, build, testes web 561, api 842, pr-qa 240, issue-agent 178); push bloqueado pelo 403.
- 2026-12-18 — [037] subagente lançado (background) no worktree `../almanac-spec-037`.
- 2026-12-18 — [037] concluído: RESULTADO ok, commit `cc7ee73`.
- 2026-12-18 — onda 2 integrada: merge `e6900ce`, QA verde (web 580, api 842, pr-qa 240, issue-agent 178); push bloqueado pelo 403.
- 2026-12-18 — [038] e [039] subagentes lançados (background) em `../almanac-spec-038` e `../almanac-spec-039`.
- 2026-12-18 — [038] concluído: RESULTADO ok, commits `12514cd` e `d0ae04e`. [039] concluído: RESULTADO ok, commit `6e86ca5`.
- 2026-12-18 — onda 3 integrada: merges `2372659` (038) e `51ab367` (039); conflitos em `motion-system.ts`, `person-rig.ts` e `CREDITS.md` resolvidos mantendo as duas lógicas; QA verde (lint, tipos, build, web 637, api 842, pr-qa 240, issue-agent 178) e smoke no navegador com os três comportamentos juntos, sem erros no console.
- 2026-12-18 — docs registrados em `ARCHITECTURE.md` e `BUSINESS.md`; worktrees e branches `spec/*` removidos. Push pendente (403).

## 5. Resultado consolidado

| Spec | Resultado | Commit da spec       | Merge     | QA    | Bloqueios            |
| ---- | --------- | -------------------- | --------- | ----- | -------------------- |
| 036  | ok        | `e27269b`, `5a2d246` | `a2bd3ad` | verde | CA5 (60 fps) parcial |
| 037  | ok        | `cc7ee73`            | `e6900ce` | verde | nenhum               |
| 038  | ok        | `12514cd`, `d0ae04e` | `2372659` | verde | nenhum               |
| 039  | ok        | `6e86ca5`            | `51ab367` | verde | nenhum               |
