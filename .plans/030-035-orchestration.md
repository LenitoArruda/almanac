# Orquestração — specs 030–035

> **Range:** 030-035
> **Criado em:** 2026-12-17
> **Branch base:** feat/rag-ingestion @ 5cb9c0e
> **Status:** done (integração local; push pendente)

## 1. Specs do range

| Spec | Título                     | Status   | Worktree            | Branch   | Estado     | Observações                            |
| ---- | -------------------------- | -------- | ------------------- | -------- | ---------- | -------------------------------------- |
| 030  | Pessoas no lugar dos robôs | approved | —                   | spec/030 | pendente   | onda 1; precisa dos modelos CC0        |
| 031  | Ambiente do escritório     | approved | —                   | spec/031 | pendente   | onda 1; precisa dos ativos CC0         |
| 032  | Prompt no painel do 3D     | approved | ../almanac-spec-032 | spec/032 | executando | onda 1, lote A (não precisa de ativos) |
| 033  | Toggle "Abrir no 3D"       | approved | —                   | spec/033 | pendente   | onda 2                                 |
| 034  | Agente caminha até o outro | approved | —                   | spec/034 | pendente   | onda 2                                 |
| 035  | "Zzz" ao dormir            | approved | —                   | spec/035 | pendente   | onda 2                                 |

## 2. Ondas

| Onda | Specs         | Lançada em | Concluída em | Merge/push                           |
| ---- | ------------- | ---------- | ------------ | ------------------------------------ |
| 1A   | 032           | hoje       | hoje         | merge `008a3d1`; push pendente (403) |
| 1B   | 030, 031      | hoje       | —            | —                                    |
| 2    | 033, 034, 035 | hoje       | —            | —                                    |

A onda 1 foi dividida em lotes: subagentes em segundo plano não baixam arquivos, e a 030 e a 031 dependem de pacotes CC0 que precisam estar em disco antes. A 032 não depende deles e começa já. A 033 depende da 032 e só entra depois do merge dela.

## 3. Grafo de dependências

```text
027+028 → 030 → 034 (também 029)
027+028 → 030 → 035
027+028 → 031
027     → 032 → 033
```

## 4. Log de progresso

- Specs 030-035 aprovadas pelo usuário no chat; commit `5cb9c0e`.
- Decisões do orquestrador: integrar em feat/rag-ingestion; infra com docker compose (já no ar); git direto; push bloqueado por 403 (pendente desde a orquestração anterior).
- [032] subagente lançado em segundo plano (lote 1A).
- [030, 031] aguardando os pacotes CC0 em disco (download depende do OK do usuário).

- [032] concluído: RESULTADO ok, commit `ddaea16`; merge `008a3d1`; QA verde (lint, tipos, build; api 842, web 334).
- Falta registrar em ARCHITECTURE.md e BUSINESS.md que o escritório executa agentes pelo painel (adiado para evitar conflito com 030/031).
- Download dos pacotes CC0 autorizado pelo usuário; o navegador iniciou o salvamento e aguarda o usuário salvar o arquivo.

- Pacotes CC0 baixados com autorização: Quaternius Universal Base Characters e Animation Library (standard), commit `870c401`.
- [030] subagente lançado (background) no worktree ../almanac-spec-030.
- Kenney Furniture Kit baixado com autorização (140 .glb, 2,3 MB, CC0), commit `d18fa4c`.
- [031] subagente lançado (background) no worktree ../almanac-spec-031.

- [030] concluído: RESULTADO ok, commit `b74ee78`. [031] concluído: RESULTADO ok, commits `90d6dc0`, `51b0cc2`, `118c008`.
- Onda 1B integrada: merges sem conflito de código (só README e CREDITS), QA verde (lint, tipos, build; api 842, web 440, pr-qa 240; e2e 7/7); docs `1cbe26c`; worktrees removidos.
- Onda 2 lançada: [033], [034], [035] em paralelo, cada um no seu worktree.

- [033] ok `6169d94`; [034] ok `43f6205`; [035] ok `acd328b`. Onda 2 integrada: merges com conflito só em README (resolvido), QA verde (lint, tipos, build; api 842, web 478, pr-qa 240, issue-agent 178; e2e 7/7); three.js fora do bundle principal.
- Pendências: QA visual no navegador (033, 034, 035, e o conjunto), 60 fps em hardware real, push (403).

## 5. Resultado consolidado

| Spec | Resultado | Commit da spec | Merge | QA  | Bloqueios |
| ---- | --------- | -------------- | ----- | --- | --------- |

| Spec | Resultado | Commit da spec | Merge     | QA    | Bloqueios |
| ---- | --------- | -------------- | --------- | ----- | --------- |
| 030  | ok        | `b74ee78`      | `a1de33d` | verde | —         |
| 031  | ok        | `118c008`      | `a1de33d` | verde | —         |
| 032  | ok        | `ddaea16`      | `008a3d1` | verde | —         |
| 033  | ok        | `6169d94`      | `f536387` | verde | —         |
| 034  | ok        | `43f6205`      | `75fca75` | verde | —         |
| 035  | ok        | `acd328b`      | `52306b8` | verde | —         |
