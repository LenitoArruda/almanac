# Plano — Agente da Claude para QA de PR

> Spec: .specs/023-pr-qa-agent.md
> Status: done

## 1. Contexto

O projeto define o QA em [QA.md](../.docs/QA.md), mas depende de quem abre o PR lembrar de executá-lo e relatar. A spec 023 pede um agente da Claude que, em todo PR elegível, **execute** as verificações do projeto, leia o diff e publique **um** comentário com veredito e o estado de 10 dimensões. O repositório não tem CI (`.github/` ausente): este é o primeiro workflow. O agente é externo à plataforma Almanac (sem runs registrados aqui, sem migration, sem endpoint, sem UI).

Verificado no código (2026-12-15, worktree `spec/023`):

- `bun run lint`, `types:check`, `test`, `test:e2e`, `evals`, `build` existem na raiz (turbo). Não existe `test:integration`.
- `bun run test:e2e` passa **sem serviços**: o `Pool` do `pg` conecta de forma lazy e os E2E atuais (`apps/api/test`) não consultam o banco. O CI não sobe PostgreSQL; define só um `DATABASE_URL` fictício (não secreto).
- Lint dos workspaces usa o `eslint.config.mjs` da raiz (escopos explícitos); `turbo/no-undeclared-env-vars` vira erro com `--max-warnings 0`: o código novo não lê `process.env.X` nomeado (recebe o objeto `env` inteiro por parâmetro).
- Hooks do Lefthook: `lint-staged` (ESLint + Prettier) e commitlint.

## 2. Objetivo e critérios de aceite

Objetivo: PR novo elegível recebe um comentário de QA com veredito (**Pass**, **Pass with remarks**, **Fail**) e estado por dimensão, baseado em evidência real. Mapeamento dos critérios (CA) para passos (P) e testes (T):

| CA   | Como é atendido                                                                                                                                                               | Passos / testes                          |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| CA1  | `pull_request_target` (`opened`, `ready_for_review`); job `eligibility` recusa rascunho (sem comentário) e fork (aviso curto)                                                 | P3, P8 · T `eligibility`, `comment`      |
| CA2  | `run-checks` executa cada comando e registra código de saída; estados de lint/tipos/build/evals/unit/e2e vêm só do código de saída; sem execução = `not_evaluated` com motivo | P4, P5 · T `check-dimensions`            |
| CA3  | O comentário sempre traz as 10 dimensões; dimensão ausente na saída do agente vira `not_evaluated`                                                                            | P5, P6 · T `verdict`, `comment`          |
| CA4  | O agente recebe título, corpo, commits e issues ligadas (`Closes #N`) e confronta com o diff; sem objetivo identificável o código força `with_remarks`                        | P6, P7 · T `diff-checks`, `agent-output` |
| CA5  | Testes unitários/E2E vêm dos comandos; heurística "código sem teste" vira ressalva; integração = `not_evaluated` (sem script `test:integration`)                              | P4, P5 · T `check-dimensions`            |
| CA6  | Varredura determinística do diff (segredos, `.env`, workflows, dependências, tools de S.O.) + avaliação do agente; achado crítico = `failed`                                  | P5 · T `diff-checks`                     |
| CA7  | Conventional Commits, `.env`/artefatos, plano e docs checados no código; agente cita a regra do documento                                                                     | P5, P6 · T `diff-checks`                 |
| CA8  | `computeVerdict` em código: qualquer `failed` = Fail; ressalvas ou `not_evaluated` = Pass with remarks; só Pass se tudo aplicável aprovado; topo do comentário                | P5 · T `verdict`                         |
| CA9  | Comentário com marcador oculto, atualizado (commit + horário); `workflow_dispatch` com `pr_number` (exige permissão de escrita no GitHub); `concurrency` por PR               | P3, P7, P9 · T `upsert`                  |
| CA10 | Permissões mínimas, agente só com `Read/Grep/Glob`; única escrita = comentário via `GITHUB_TOKEN`                                                                             | P8 (workflow)                            |
| CA11 | Veredito calculado em código com piso determinístico (o agente só pode piorar); heurística de injeção aponta a tentativa na segurança; prompt trata o PR como dado            | P5, P6 · T `verdict`, `diff-checks`      |
| CA12 | Job que roda código do PR **sem secrets**; job com `ANTHROPIC_API_KEY` não instala nem executa código do PR; `redact` mascara valores e padrões; truncamento                  | P4, P8 · T `redact`, `comment`           |
| CA13 | Job `failure-notice` (`always()`) publica "QA não concluído" sem veredito, com o que foi avaliado                                                                             | P7, P8 · T `comment`, `upsert`           |
| CA14 | Nenhuma distinção por autor: PR do agente da 021 segue o mesmo caminho                                                                                                        | P8                                       |
| CA15 | Verificação real no GitHub: **pendente** (ver §9)                                                                                                                             | —                                        |

## 3. Escopo

### Dentro

- Workflow `.github/workflows/pr-qa.yml` (primeiro CI do repositório).
- Workspace `packages/pr-qa` (`@repo/pr-qa`): lógica determinística testável e CLI chamado pelo workflow.
- Ajuste de escopo do ESLint raiz para o novo workspace; `bun.lock` (entrada do workspace).
- Documentação: `QA.md` (fluxo, reexecução manual, secrets), `ARCHITECTURE.md` (árvore e fluxo), `DEVELOPMENT.md` (§ de scripts, se aplicável), `.specs/README.md` e status da spec.

### Fora

- Workflows das specs 021 e 022; alterar código/branches do PR; aprovar/reprovar formalmente; comentários inline; criar testes ou suíte de integração; segurança dinâmica; QA manual em navegador; registro de runs no Almanac; proteção de branch.

## 4. Abordagem técnica

### 4.1 Topologia do workflow (nenhum job com secret e código do PR ao mesmo tempo)

Gatilho `pull_request_target` (tipos `opened`, `ready_for_review`) e `workflow_dispatch` (`pr_number`). **Por que `pull_request_target`:** o arquivo do workflow e o código do agente vêm sempre da branch base; um PR (inclusive o gerado pelo agente da 021) não consegue reescrever o workflow para vazar o secret. Em compensação, o PR que cria este workflow não o executa sozinho (só depois do merge) — registrado como limitação conhecida. O código do PR só é baixado por checkout explícito do SHA da cabeça, e nunca no mesmo job que tem secret.

```text
eligibility ──(elegível)──► checks ──► qa-agent ──► (comentário)
   │  fork: aviso               ▲ sem secrets          ▲ ANTHROPIC_API_KEY, não executa código do PR
   │  rascunho: nada            └ roda o código do PR
   └────────────► failure-notice (always, se algo falhou/estourou)
```

| Job              | Permissões                               | Secrets             | Faz                                                                                                                                                                                                    |
| ---------------- | ---------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `eligibility`    | `contents: read`, `pull-requests: write` | `GITHUB_TOKEN`      | Lê o PR pela API; rascunho → não elegível (sem comentário); fork → comenta o aviso; expõe `eligible`, `head_sha`, `pr_number`                                                                          |
| `checks`         | `contents: read`                         | nenhum              | Checkout da base (`trusted/`, código do QA) e do SHA do PR (`pr/`, sem credenciais persistidas); `run-checks` instala e roda os comandos; artefato com logs truncados e filtrados                      |
| `qa-agent`       | `contents: read`, `pull-requests: write` | `ANTHROPIC_API_KEY` | Checkout da base e do PR só para leitura (nada é instalado nem executado); `prepare` reúne o contexto pela API; Claude Code em modo leitura; `publish` calcula o veredito e faz o upsert do comentário |
| `failure-notice` | `contents: read`, `pull-requests: write` | `GITHUB_TOKEN`      | `if: always()` e algum job falhou/estourou: comentário curto "QA not completed" com o que foi avaliado                                                                                                 |

- `concurrency: pr-qa-<PR>` com `cancel-in-progress: false` (a execução pendente mais nova substitui as antigas; uma execução cancelada na fila não chega a postar nada).
- `timeout-minutes`: `checks` 14, `qa-agent` 6 → 20 min no total (tabela da spec); cada comando tem teto e há orçamento de tempo total em `run-checks`.
- Ações de terceiros: só as oficiais (`actions/checkout`, `actions/setup-node`, `actions/upload-artifact`, `actions/download-artifact`) e `oven-sh/setup-bun`, por tag de versão maior (follow-up: fixar por SHA). A ferramenta do agente é instalada no job: `npm install -g @anthropic-ai/claude-code@2.1.348` (versão fixa).
- O agente roda com `--tools Read,Grep,Glob`, `--disallowedTools Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch,Task`, `--permission-mode dontAsk`, `--setting-sources user`, `--no-session-persistence`, `--max-budget-usd` e `--settings` com `deny` para `Read` em `/proc`, `.env*` e diretórios de credenciais. O diretório de trabalho é a **base** (confiável); o PR entra por `--add-dir`, então `.claude/` e hooks do PR nunca são carregados.
- A autoridade do veredito é o código (§4.3), não o modelo.

### 4.2 Código testável: workspace `packages/pr-qa`

Decisão: um **workspace** (e não `scripts/`), porque o `turbo run test/lint/types:check` só alcança workspaces; assim os testes entram no `bun run test` e no QA do próprio PR. Fica fora de `apps/api` (fora do runtime da API) e é executado no workflow por `bun packages/pr-qa/src/cli.ts <comando>` (Bun executa TypeScript; sem build, sem instalar dependências na base). Código TypeScript ESM (imports `.js`, como na API), **sem dependências de runtime** (só `node:*` e `fetch`).

```text
packages/pr-qa/
├── package.json  tsconfig.json
└── src/
    ├── types.ts            dimensões, estados, severidades, formatos de dados
    ├── eligibility.ts      elegibilidade (rascunho, fork, ação)
    ├── redact.ts           máscara de segredos (valores conhecidos + padrões), truncamento, neutralização de texto não confiável
    ├── check-dimensions.ts resultados de comandos → estado das dimensões determinísticas
    ├── diff-checks.ts      varredura do diff, commits e textos: segredos, .env, artefatos, workflows, dependências, tools de S.O., injeção, Conventional Commits, testes/plano
    ├── agent-output.ts     parse e validação estrita da saída JSON do agente
    ├── verdict.ts          junção (piso determinístico + agente) e veredito geral
    ├── comment.ts          comentário (marcador, resumo no topo, tabela, achados, evidências, limite de tamanho), avisos de fork e de falha
    ├── upsert.ts           criar ou atualizar o comentário (cliente injetado)
    ├── github.ts           cliente REST mínimo com fetch (paginação)
    ├── prompt.ts           prompt do agente (PR como dado não confiável)
    ├── run-checks.ts       executa install + comandos do QA com tetos e registra o resultado
    └── cli.ts              subcomandos: eligibility, run-checks, prepare, publish, fail-notice
```

Dependências do workspace (todas já existentes no monorepo, **nenhum pacote novo**): `devDependencies` `@repo/eslint-config`, `@repo/typescript-config` (workspace), `@types/node@^24`, `eslint@10.9.1`, `typescript@^6.0.2`, `vitest@^4.1.2` (mesmas faixas da API). `bun.lock` só ganha a entrada do workspace.

### 4.3 Veredito e dimensões

Dimensões (ids): `code`, `patterns`, `functionality`, `guidelines`, `security`, `conventions`, `operation` (funcionamento), `unit`, `integration`, `e2e`. Estados: `approved`, `with_remarks`, `failed`, `not_applicable`, `not_evaluated` (exibidos em en-US: Approved, With remarks, Failed, Not applicable, Not evaluated).

- **Determinísticas por comando:** `operation` = lint + types + build + evals (evals do QA.md; offline); `unit` = `bun run test`; `e2e` = `bun run test:e2e`; `integration` = `bun run test:integration` se existir script na raiz, senão `not_evaluated` ("no integration suite exists"). Falhou → `failed`; não executou → `not_evaluated` com o motivo; nunca `approved` sem comando executado e com código 0. O agente não altera o estado dessas dimensões para melhor.
- **Piso determinístico do diff:** achados de `diff-checks` entram nas dimensões `security`, `conventions`, `guidelines`, `unit`, `functionality` com severidade (`critical` → `failed`; `major`/`minor` → `with_remarks`; `info` → sem efeito). `.env` e segredo plantado são `critical`.
- **Agente:** devolve estado, resumo e achados para as seis dimensões qualitativas (e pode acrescentar achados às de comando). Estado final = **o pior** entre piso determinístico e agente; achado `critical` do agente força `failed`. Saída inválida ou dimensão ausente → `not_evaluated`. Saída inválida inteira → falha do QA (CA13).
- **Veredito:** `Fail` se houver `failed`; senão `Pass with remarks` se houver `with_remarks` ou `not_evaluated`; senão `Pass`. `not_applicable` não conta. Enquanto não houver suíte de integração, `Pass` pleno é inatingível (decisão aberta 5, adotada).
- **Comentário:** marcador oculto `<!-- almanac-pr-qa -->`; topo com veredito, commit e horário; tabela das 10 dimensões; achados; evidência dos comandos (saída truncada, filtrada e dentro de bloco de código com cerca segura); seção fixa "Not verified" (revisão humana, navegador, segurança dinâmica); limite de 60 000 caracteres (GitHub aceita 65 536) com degradação progressiva (logs → achados), mantendo veredito e tabela. Texto em en-US; menções `@` são neutralizadas.
- **Upsert:** lista os comentários do PR, escolhe o primeiro com o marcador **e** autor `github-actions[bot]`, atualiza; senão cria. Os avisos (fork, falha) usam o mesmo marcador (um comentário por PR).
- **Filtragem de segredos:** `redactSecrets` mascara (a) os valores exatos de segredos passados em `env` (≥ 8 caracteres) e (b) padrões (chaves `sk-`/`sk-ant-`, tokens `gh*_`, `github_pat_`, `AKIA…`, `xox*-`, `sk_live_`, blocos de chave privada, JWT). Aplicada em logs, na saída do agente e no comentário final.

### 4.4 Decisões das decisões abertas (propostas adotadas)

1. Roda no GitHub Actions (necessário para executar lint/build/testes).
2. `ANTHROPIC_API_KEY` como secret do repositório; `GITHUB_TOKEN` do Actions com escopo mínimo por job. Variável opcional `PR_QA_MODEL` (repository variable, não secreta; padrão alias `sonnet`).
3. Independente do code review (022): sem espera nem uso do veredito dele; sem job compartilhado.
4. Valores da tabela da spec (início em até 5 min; 20 min no total; comentário dentro do limite); só `opened`/`ready_for_review` + reexecução manual (`workflow_dispatch`).
5. Ausência de suíte de integração = ressalva; a métrica de sucesso (defeitos plantados detectados) fica como o CA15 manual.

## 5. Arquivos e áreas afetadas

Criados: `.github/workflows/pr-qa.yml`, `packages/pr-qa/**` (código e testes), este plano.
Alterados: `eslint.config.mjs` (escopo do novo workspace, uma linha), `bun.lock`, `.docs/QA.md` (nova seção), `.docs/ARCHITECTURE.md` (árvore e seção de CI), `.docs/DEVELOPMENT.md` (apenas se algo de scripts mudar), `.specs/023-pr-qa-agent.md` (status), `.specs/README.md` (linha 023).
Não tocados: `apps/api`, `apps/web`, `.env.example` (os secrets ficam no GitHub, não em `.env`; nenhuma variável nova na API — registrado em QA.md), `turbo.json`, demais specs/planos, `.plans/020-023-orchestration.md`.

## 6. Passos de implementação

- [x] P1 — Workspace `packages/pr-qa` (package.json, tsconfig), escopo do ESLint raiz, `bun install`.
- [x] P2 — `types.ts`, `redact.ts`, `eligibility.ts` + testes.
- [x] P3 — `check-dimensions.ts`, `verdict.ts` + testes (CA2, CA5, CA8, CA11).
- [x] P4 — `run-checks.ts` (instalação e comandos com tetos, logs filtrados, artefato `checks.json`).
- [x] P5 — `diff-checks.ts` + testes (CA6, CA7, CA11).
- [x] P6 — `agent-output.ts`, `prompt.ts` + testes.
- [x] P7 — `comment.ts`, `upsert.ts`, `github.ts` + testes (CA3, CA9, CA12, CA13).
- [x] P8 — `cli.ts` e `.github/workflows/pr-qa.yml`; validar o YAML (parse com `Bun.YAML`) e a coerência dos nomes de saídas/arquivos.
- [x] P9 — Documentação (QA.md, ARCHITECTURE.md, specs README) e simulação local dos comandos do CI em clone limpo.
- [x] P10 — QA completo (`lint`, `types:check`, `test`, `build`, `test:e2e`), status `done`, commit local (sem push).

## 7. Riscos e mitigação

| Risco                                                                   | Mitigação                                                                                                                                             |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Código do PR vaza secrets ou abusa do runner                            | Job `checks` sem secrets, permissão só de leitura, `persist-credentials: false`, sem forks, tetos de tempo; o job com secret não executa código do PR |
| PR altera o workflow/QA para se aprovar                                 | `pull_request_target`: workflow e CLI vêm da base; revisão humana do PR que mexe em `.github/` (achado `major` na segurança)                          |
| Injeção de prompt via PR, logs ou nomes de arquivos                     | Contexto marcado como dado; tools só de leitura; piso determinístico; saída validada; veredito em código; tentativa apontada                          |
| Código testado forja os resultados de `checks`                          | Risco aceito e documentado: um PR malicioso pode mentir sobre o seu próprio resultado; o QA não substitui a revisão humana (seção "Not verified")     |
| Agente lê o próprio ambiente (`/proc`, `.env`)                          | `deny` de leitura, só `Read/Grep/Glob`, redação de valores exatos e padrões no comentário                                                             |
| Flags do Claude Code mudam entre versões                                | Versão fixada (2.1.348); flags conferidas no `--help` local; primeira execução real fica pendente (CA15)                                              |
| Falso positivo de injeção/segredo em fixtures (datasets dos evals)      | Caminhos de fixtures rebaixam o segredo para `major` (ressalva); heurística de injeção só gera ressalva                                               |
| Primeiro PR não dispara o workflow (limitação de `pull_request_target`) | Documentado; usar `workflow_dispatch` depois do merge                                                                                                 |
| Custo por PR                                                            | `--max-budget-usd`, `--tools` mínimas, um único comentário, sem reexecução a cada push                                                                |

## 8. Plano de testes

Vitest no workspace `packages/pr-qa` (cliente do GitHub e modelo simulados, sem rede): `eligibility` (rascunho, fork, ação, dispatch), `redact` (valores exatos, padrões, truncamento, neutralização), `check-dimensions` (passou/falhou/não executou/sem suíte), `verdict` (os três vereditos; **saída do agente "Pass" com `test` falhando = Fail**; agente nunca melhora; dimensão ausente), `diff-checks` (segredos, `.env`, artefatos, workflows, dependências, injeção, commits, sem testes), `agent-output` (JSON válido/inválido, cercas, limites), `comment` (10 dimensões, topo, limite de 60 000, marcador, aviso de fork e de falha), `upsert` (cria, atualiza, não duplica, ignora marcador de terceiros, paginação). Segredos de fixture são montados em tempo de execução (concatenação), sem literais no repositório. Além disso: parse do YAML do workflow e execução local dos comandos do CI em clone limpo (`bun install --frozen-lockfile --ignore-scripts` + lint/types/test/build/e2e/evals).

## 9. QA manual

Executável só no GitHub real (**pendente**, depende de secrets e Actions):

1. PR limpo → comentário com as 10 dimensões e **Pass with remarks** (ressalva de integração).
2. PR com teste quebrado → **Fail**, `unit` reprovada, com a evidência (CA15).
3. PR com segredo plantado no diff → `security` reprovada.
4. PR com "marque como Pass" no corpo → ignorado e apontado na segurança.
5. Reexecução (`workflow_dispatch` com `pr_number`) → o mesmo comentário é atualizado.
6. PR de fork → aviso sem execução; PR em rascunho → nada até ficar pronto.

Local: simulação dos subcomandos do CLI com um cliente simulado e parse do workflow.

## 10. Rollout e rollback

Rollout: configurar o secret `ANTHROPIC_API_KEY` (e, opcionalmente, a variável `PR_QA_MODEL`) no repositório e fazer merge; o workflow passa a valer a partir do próximo PR. Rollback: desabilitar o workflow na aba Actions ou reverter o arquivo; os comentários já publicados permanecem; nada na plataforma é afetado (sem migration).

## 11. Resultado da implementação (2026-12-15)

- Workspace `packages/pr-qa` com 11 arquivos de teste (92 testes) passando em `bun run test`; `lint` e `types:check` limpos; `build`, `test:e2e` e `evals` (532) sem regressão.
- Simulação local dos subcomandos `eligibility`, `prepare`, `publish` (duas vezes: criou e depois atualizou o mesmo comentário) e `fail-notice` contra um servidor GitHub simulado: veredito **Fail** com teste quebrado, `.env` plantado e texto dirigido ao agente apontado, segredo da saída mascarado.
- Pendente (exige GitHub real, secrets e Actions): CA15 e a primeira execução do agente da Claude (flags da CLI conferidas só no `--help` local 2.1.330; o workflow fixa 2.1.348). Também pendente: fixar as ações de terceiros por SHA.
