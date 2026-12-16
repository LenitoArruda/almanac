# Orquestração — specs 020–023

> **Range:** 020-023
> **Criado em:** 2026-12-15
> **Branch base:** feat/rag-ingestion @ 71798ad
> **Status:** running

## 1. Specs do range

| Spec | Título                                        | Status | Worktree              | Branch   | Estado   | Observações                               |
| ---- | --------------------------------------------- | ------ | --------------------- | -------- | -------- | ----------------------------------------- |
| 020  | Tool `github.create_issue`                    | ready  | `../almanac-spec-020` | spec/020 | pendente | código da API (tool, registro, env, docs) |
| 021  | Agente OpenAI que implementa issues e abre PR | ready  | `../almanac-spec-021` | spec/021 | pendente | workflow do GitHub Actions                |
| 022  | Agente OpenAI para code review de PR          | ready  | `../almanac-spec-022` | spec/022 | pendente | workflow do GitHub Actions                |
| 023  | Agente Claude para QA de PR                   | ready  | `../almanac-spec-023` | spec/023 | pendente | primeiro workflow de CI do repositório    |

Estados: `pendente | executando | mesclada | bloqueada | falhou | pulada`.

## 2. Ondas

| Onda | Specs    | Lançada em | Concluída em | Merge/push |
| ---- | -------- | ---------- | ------------ | ---------- |
| 1    | 020, 023 | —          | —            | —          |
| 2    | 021, 022 | —          | —            | —          |

Decisão do usuário (2026-12-15): duas ondas (020+023, depois 021+022) e commit dos docs antes de lançar. O push por onda foi pedido, mas a proteção de segredos do GitHub recusou o push de `feat/rag-ingestion` (valor com formato de chave Stripe live no dataset da spec 019, commit `68fe49e`); por decisão do usuário a orquestração segue **só local, sem push** até o segredo ser resolvido. Nenhuma spec declara `Depende de:`; todas são implementáveis de forma independente, e a verificação ponta a ponta da 021 depende da 022 e da 023.

## 3. Grafo de dependências

```text
020  (independente)
023  (independente)
021 → verificação ponta a ponta usa 022 e 023
022  (CA12 revisa PR da 021)
```

## 4. Log de progresso

- 21:38 — docs das specs 020-023 commitados (`71798ad`); árvore limpa.
- 21:41 — arquivo de orquestração commitado (`0d7a8ba`); push recusado pela proteção de segredos do GitHub (GH013, `68fe49e`); usuário escolheu seguir só local.

## 5. Resultado consolidado

| Spec | Resultado | Commit da spec | Merge | QA  | Bloqueios |
| ---- | --------- | -------------- | ----- | --- | --------- |
