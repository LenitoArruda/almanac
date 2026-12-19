# Orquestração — specs 020–023

> **Range:** 020-023
> **Criado em:** 2026-12-15
> **Branch base:** feat/rag-ingestion @ 71798ad
> **Status:** done (integrado e publicado em `origin/feat/rag-ingestion`)

## 1. Specs do range

| Spec | Título                                        | Status | Worktree              | Branch   | Estado   | Observações                            |
| ---- | --------------------------------------------- | ------ | --------------------- | -------- | -------- | -------------------------------------- |
| 020  | Tool `github.create_issue`                    | done   | — (removido)          | spec/020 | mesclada | CA11 pendente (exige `gh` autenticado) |
| 021  | Agente OpenAI que implementa issues e abre PR | ready  | `../almanac-spec-021` | spec/021 | pendente | workflow do GitHub Actions             |
| 022  | Agente OpenAI para code review de PR          | ready  | `../almanac-spec-022` | spec/022 | pendente | workflow do GitHub Actions             |
| 023  | Agente Claude para QA de PR                   | done   | — (removido)          | spec/023 | mesclada | CA15 pendente (exige GitHub real)      |

Estados: `pendente | executando | mesclada | bloqueada | falhou | pulada`.

## 2. Ondas

| Onda | Specs    | Lançada em | Concluída em | Merge/push                             |
| ---- | -------- | ---------- | ------------ | -------------------------------------- |
| 1    | 020, 023 | 21:44      | —            | `7e97bbc`, `a2abd3f` (local, sem push) |
| 2    | 021, 022 | —          | —            | —                                      |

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

- 21:46 — onda 1 lançada (020, 023). Os dois subagentes pararam pelo limite de uso e foram retomados.
- [020] concluído: RESULTADO ok, commits `8e34a5f`, `5234154`. [023] concluído: RESULTADO ok, commits `74f7ba8`, `5a00ce2`.
- Onda 1 integrada localmente: merges `7e97bbc` (020) e `a2abd3f` (023); conflito em `.docs/ARCHITECTURE.md` resolvido; QA verde (lint, types:check, test, build, evals, test:e2e). Push não feito (proteção de segredos do GitHub).
- Onda 2 lançada (021, 022) a partir do HEAD já integrado. Os dois subagentes terminaram com RESULTADO ok: 021 (`4d542b5`, `3110a3c`) e 022 (`1b0542e`, `0ba9937`).
- Onda 2 integrada localmente: merges `9f61a3b` (021) e `2705349` (022); conflitos em `.docs/ARCHITECTURE.md`, `.docs/QA.md` (seção da 022 renumerada para 7) e `.specs/README.md` resolvidos; QA verde (lint, types:check, test, build, evals, test:e2e). Push não feito (proteção de segredos do GitHub).
- 2026-12-16 — bloqueio de push resolvido por decisão do usuário: o valor fictício do dataset de guardrails (`apps/api/evals/datasets/input-credentials.json`, caso `in-cred-b020`) foi trocado de `rk_live_` (24 caracteres) para `rk_test_abcdefghijklmnop1234` (20 caracteres, ainda detectado pelo guardrail e com marcador de ficção). Os 44 commits locais, nunca publicados, foram reescritos com `git filter-branch` (merges preservados; única diferença de conteúdo contra o backup local é essa linha); 540 evals verdes; push sem `--force` aceito. Os hashes citados acima são anteriores à reescrita.

## 5. Resultado consolidado

| Spec | Resultado | Commit da spec       | Merge     | QA    | Bloqueios                              |
| ---- | --------- | -------------------- | --------- | ----- | -------------------------------------- |
| 020  | ok        | `8e34a5f`, `5234154` | `7e97bbc` | verde | CA11 pendente (gh sem autenticação)    |
| 023  | ok        | `74f7ba8`, `5a00ce2` | `a2abd3f` | verde | CA15 pendente (GitHub real)            |
| 021  | ok        | `4d542b5`, `3110a3c` | `9f61a3b` | verde | CA13 pendente (GitHub e OpenAI reais)  |
| 022  | ok        | `1b0542e`, `0ba9937` | `2705349` | verde | CA1, CA6, CA13 pendentes (GitHub real) |
