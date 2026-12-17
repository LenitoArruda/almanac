# Orquestração — specs 026–029

> **Range:** 026-029
> **Criado em:** 2026-12-17
> **Branch base:** feat/rag-ingestion
> **Status:** running

## 1. Specs do range

| Spec | Título                             | Status   | Worktree            | Branch   | Estado     | Observações |
| ---- | ---------------------------------- | -------- | ------------------- | -------- | ---------- | ----------- |
| 026  | Telemetria ao vivo e lista         | approved | ../almanac-spec-026 | spec/026 | executando | onda 1      |
| 027  | Escritório 3D e painel de detalhes | approved | —                   | spec/027 | pendente   | onda 2      |
| 028  | Robôs que caminham e balão         | approved | —                   | spec/028 | pendente   | onda 3      |
| 029  | Encadeamento (linhas e pulso)      | approved | —                   | spec/029 | pendente   | onda 3      |

## 2. Ondas

| Onda | Specs    | Lançada em | Concluída em | Merge/push |
| ---- | -------- | ---------- | ------------ | ---------- |
| 1    | 026      | —          | —            | —          |
| 2    | 027      | —          | —            | —          |
| 3    | 028, 029 | —          | —            | —          |

## 3. Grafo de dependências

```text
026 → 027 → 028
        └→ 029
```

## 4. Log de progresso

- Decisões do usuário: integrar em `feat/rag-ingestion`; infra com `docker compose up -d` (não há `infra:up`); commit e push com git comum (não há `commit-and-push`); aprovação das specs dada no chat.

## 5. Resultado consolidado

| Spec | Resultado | Commit da spec | Merge | QA  | Bloqueios |
| ---- | --------- | -------------- | ----- | --- | --------- |
