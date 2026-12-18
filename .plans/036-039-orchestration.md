# Orquestração — specs 036–039

> **Range:** 036-039
> **Criado em:** 2026-12-18
> **Branch base:** feat/rag-ingestion @ c9b8ce6
> **Status:** running

## 1. Specs do range

| Spec | Título                                            | Status   | Worktree            | Branch   | Estado   | Observações                           |
| ---- | ------------------------------------------------- | -------- | ------------------- | -------- | -------- | ------------------------------------- |
| 036  | Cozinha e sala de jogos no escritório 3D          | approved | ../almanac-spec-036 | spec/036 | pendente | onda 1                                |
| 037  | Rotina do agente ocioso: comer e cochilar         | approved | —                   | spec/037 | pendente | onda 2; depende de 036                |
| 038  | Sala de jogos: jogar sozinho e em dupla           | approved | —                   | spec/038 | pendente | onda 3; mexe na pessoa e no movimento |
| 039  | Celular a caminho da mesa quando chega uma tarefa | approved | —                   | spec/039 | pendente | onda 3; mexe na pessoa e no movimento |

Estados: `pendente | executando | mesclada | bloqueada | falhou | pulada`.

## 2. Ondas

| Onda | Specs    | Lançada em | Concluída em | Merge/push |
| ---- | -------- | ---------- | ------------ | ---------- |
| 1    | 036      | 2026-12-18 | —            | —          |
| 2    | 037      | —          | —            | —          |
| 3    | 038, 039 | —          | —            | —          |

## 3. Grafo de dependências

```text
036 → 037 → 038
          → 039
```

## 4. Log de progresso

- 2026-12-18 — specs 036-039 aprovadas pelo usuário no chat e commitadas (`c9b8ce6`).
- 2026-12-18 — decisões de orquestração: integração local em `feat/rag-ingestion` (push bloqueado pelo 403 de permissão no GitHub, não contornado); infra via `docker compose`; commits com o trailer `Co-Authored-By: Claude Sonnet 5.5`; 038 e 039 integradas em ordem numérica por mexerem nos mesmos arquivos.

- 2026-12-18 — [036] subagente lançado (background) no worktree `../almanac-spec-036`.

## 5. Resultado consolidado

| Spec | Resultado | Commit da spec | Merge | QA  | Bloqueios |
| ---- | --------- | -------------- | ----- | --- | --------- |
