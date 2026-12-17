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

| Onda | Specs    | Lançada em | Concluída em | Merge/push                           |
| ---- | -------- | ---------- | ------------ | ------------------------------------ |
| 1    | 026      | 18:00      | 18:40        | merge `a6b98be`; push pendente (403) |
| 2    | 027      | —          | —            | —                                    |
| 3    | 028, 029 | —          | —            | —                                    |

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

- [026] concluído: RESULTADO ok, commits `8d4d188` e `82bdbc2`; mesclado em `a6b98be`.
- QA da onda 1: lint, types, build, test (api 836, web 230) verdes. O e2e falhava por regressão da 026 (app de teste sem `WsAdapter`); corrigido pelo orquestrador em `test/app.e2e-spec.ts` (exceção registrada; 7/7 passam). Evals: 3 falhas **pré-existentes** (flow-agents 1, flow-runs 2), confirmadas no commit `2afca0e` antes do merge (565 evals, 3 falhas); nos 570 de agora, as mesmas 3 e nenhuma nova.
- Push da onda 1 **bloqueado**: o remoto recusa o usuário local (403). Nada foi enviado; segue local.
- [027] concluído: RESULTADO ok, commits `2429598`..`d23ba55`; mesclado em `90d4059`. Ativos 100% procedurais (nada baixado; subagente em segundo plano não pode baixar arquivos), `three@0.187.0`. QA da onda 2 verde: lint, types, build, test (api 836, web 271), e2e 7/7, evals com as mesmas 3 falhas pré-existentes. Não verificado: 60 fps (CA11) em hardware real; WebGL ausente real; webhook/cron/encadeamento com modelo real.
- Onda 3 lançada: 028 e 029 em paralelo, worktrees `almanac-spec-028` e `almanac-spec-029`.
