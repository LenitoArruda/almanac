# Orquestração — specs 017–019

> **Range:** 017-019
> **Criado em:** 2026-12-15
> **Branch base:** feat/rag-ingestion @ 0679d11
> **Status:** running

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
| 2    | 018   |            |              |            |
| 3    | 019   |            |              |            |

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
