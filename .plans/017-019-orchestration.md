# Orquestração — specs 017–019

> **Range:** 017-019
> **Criado em:** 2026-12-15
> **Branch base:** feat/rag-ingestion @ 0679d11
> **Status:** partial

## 1. Specs do range

| Spec | Título                        | Status | Worktree            | Branch   | Estado   | Observações                                    |
| ---- | ----------------------------- | ------ | ------------------- | -------- | -------- | ---------------------------------------------- |
| 017  | Limites de custo e de tempo   | ready  | ../almanac-spec-017 | spec/017 | pendente | depende de 016 (commitada, QA manual pendente) |
| 018  | Guardrails de entrada e saída | ready  | ../almanac-spec-018 | spec/018 | pendente | depende de 016, 017                            |
| 019  | Suíte de evals completa       | ready  | ../almanac-spec-019 | spec/019 | pendente | depende de 016, 017, 018                       |

## 2. Ondas

| Onda | Specs | Lançada em | Concluída em | Merge/push |
| ---- | ----- | ---------- | ------------ | ---------- |
| 1    | 017   | lançada    |              |            |
| 2    | 018   | lançada    |              |            |
| 3    | 019   | lançada    |              |            |

## 3. Grafo de dependências

```text
016 → 017 → 018 → 019
```

## 4. Decisões de execução (exceções registradas)

- A árvore principal tem trabalho não commitado do usuário (os.shell, run panel, specs 020–023). Os worktrees saem do commit e não o tocam; o merge na principal aborta sozinho se tocar um arquivo sujo.
- Sem Docker/Postgres nesta máquina: subagentes não rodam `db:migrate` nem QA manual contra banco.
- `.opencode/commands/commit-and-push.md` não existe e o usuário não autorizou push: a integração termina no merge local; **nenhum push é feito**.

## 5. Log de progresso

- 2026-12-15 — orquestração criada.
- 2026-12-15 — [017] worktree `../almanac-spec-017` criado; subagente lançado (background).

## 6. Resultado consolidado

| Spec | Resultado | Commit da spec | Merge | QA  | Bloqueios |
| ---- | --------- | -------------- | ----- | --- | --------- |

- 2026-12-15 — [017] concluído: RESULTADO ok (commits ea85a80, e75e025, e8e0baf, 3c9a867). Usuário mandou commitar o trabalho local (3c8b421, 7dbf05e). Merge `8a1269b`; QA: lint, types, e2e, evals 50/50, build verdes; web com 1 flake de carga em `tools.test.tsx` (passou isolado e em 2 reruns). os.shell ligado ao prazo rígido (follow-up da 017, commit à parte). Sem push.
- 2026-12-15 — [018] worktree criado; subagente lançado (background).
- 2026-12-15 — [018] concluído: RESULTADO ok (commits c69ebf7, 1bb8aec, 5321046, 7159641). Merge `4e8d2d2`; QA: lint, types, test (api+web), e2e, evals 72/72, build verdes. Sem push.
- 2026-12-15 — [019] worktree criado; subagente lançado (background).
- 2026-12-15 — [019] concluído: RESULTADO ok (68fe49e, 55bf44e, a99f444, 9af40a3, c6032fd). Merge `819aff8`; QA: lint, types, test (api 716 + web), e2e, evals 532/532, build verdes. Sem push.

## 7. Resultado consolidado final

| Spec | Resultado | Merge     | QA    | Pendente                                                                    |
| ---- | --------- | --------- | ----- | --------------------------------------------------------------------------- |
| 017  | ok        | `8a1269b` | verde | migration 013 em banco real; QA manual                                      |
| 018  | ok        | `4e8d2d2` | verde | migration 014 em banco real; QA manual; modelo de raciocínio no verificador |
| 019  | ok        | `819aff8` | verde | `evals:live` com chave real; QA manual                                      |
