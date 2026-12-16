# Plano — Agente OpenAI que implementa issues e abre PR

> Spec: .specs/021-issue-to-pr-agent.md
> Status: done

## 1. Contexto

O fluxo multiagentes do repositório é: issue criada → **agente da OpenAI implementa e abre o PR (esta spec)** → agente da OpenAI revisa (spec 022) → agente da Claude faz o QA (spec 023). O agente é externo à plataforma Almanac: roda no GitHub Actions, sem registro de runs, sem migration, sem endpoint e sem UI.

Verificado no código e no ambiente (2026-12-15, worktree `spec/021`):

- Integrados nesta branch: `.github/workflows/pr-qa.yml` e o workspace `packages/pr-qa` (spec 023; referência de convenções e de modelo de segurança, com `workflow.spec.ts`) e a tool `github.create_issue` (spec 020: rótulo `almanac-agent` e rodapé `Created by agent "<nome>" (<id>) with the Almanac github.create_issue tool.` no corpo).
- O repositório tem 556 arquivos versionados (lista de caminhos com ~24 KB): cabe inteira no contexto do modelo.
- Commits: `commitlint.config.mjs` estende `@commitlint/config-conventional` (cabeçalho até 100 caracteres, `subject-case` proíbe sentence/start/pascal/upper-case, linhas do corpo até 100).
- Lint dos workspaces usa o `eslint.config.mjs` da raiz com escopos explícitos e `--max-warnings 0`; `turbo/no-undeclared-env-vars` vira erro, então o código novo recebe o objeto `env` por parâmetro (não lê `process.env.X` nomeado), como o `packages/pr-qa`.
- `gh` local sem autenticação e sem secrets: o workflow **não pode ser executado de verdade** aqui (CA13 e a primeira execução ficam pendentes).

### Descoberta que muda o "como" (não muda o "o quê")

A decisão do usuário é a `openai` (CLI da API). Essa CLI é a que vem no pacote Python `openai` (`pyproject`: `openai = "openai.cli:main"`). Conferido nas fontes públicas: o diretório `src/openai/cli/` **existe** nas tags `v1.109.1`, `v2.0.0` e `v2.30.0` e **não existe** a partir da `v2.45.0` nem na linha `3.x` (a mais recente no PyPI é a 3.70.0). Ou seja, a CLI da API foi removida do SDK e `pip install openai` sem versão **não instala o comando `openai`**. Decisão do plano: o workflow instala `openai==2.30.0` (última versão **verificada** com a CLI), em Python fixo (3.12), e o passo de instalação falha de forma visível se o comando `openai` não existir (CA11). Isso deve ser reavaliado pelo usuário (decisão aberta 1 da spec): a CLI está descontinuada no upstream; a alternativa recomendada continua sendo o Codex CLI (`@openai/codex`). A mudança de CLI ficaria isolada em um adaptador (`openai-cli.ts`).

Contrato da CLI 2.30.0 (lido na fonte `cli/_api/chat/completions.py`): `openai api chat.completions.create -m MODEL -g ROLE CONTENT [-g ROLE CONTENT ...]`; só envia `temperature`, `max_tokens`, `n`, `top_p`, `stop` quando informados; sem `--stream` escreve o texto da resposta no stdout. Não há flag de formato de resposta (JSON mode), então o código valida estritamente um JSON extraído do texto. Cada mensagem é **um** argumento de linha de comando (teto do Linux: 128 KiB por argumento), por isso o contexto tem teto em caracteres **e** em bytes. A chave vem de `OPENAI_API_KEY`. Como `-M` envia `max_tokens` e alguns modelos novos o rejeitam, a CLI é chamada **sem** `-M` e `-t`; o custo é limitado pelo contexto, pelo tempo e pela concorrência. O modelo é uma variável do repositório (`ISSUE_AGENT_MODEL`), com padrão `gpt-4o-mini` (o mesmo padrão já usado no projeto).

Limitação medida da CLI: ela não lê o repositório nem edita arquivos (spec §1). Por isso o fluxo tem **duas chamadas**: (1) issue + lista de caminhos → o modelo escolhe os arquivos a ler ou recusa; (2) issue + conteúdo dos arquivos → o modelo devolve a proposta como JSON com o **conteúdo completo** de cada arquivo (diff escrito por modelo aplica mal). O código valida e aplica a proposta; o modelo nunca escreve no repositório.

## 2. Objetivo e critérios de aceite

Quando uma issue elegível é criada, o agente a analisa e, se viável, abre um PR (pronto para revisão, ligado à issue) ou comenta o motivo de não implementar, uma vez por issue, com custo e tempo limitados.

| CA   | Como é atendido                                                                                                                                                                                                                                                                                            | Passos / testes                                         |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| CA1  | Gatilho `issues: opened` no workflow (a execução começa no evento, sem ação manual); tabela de limites; `workflow_dispatch` só para reexecução                                                                                                                                                             | P8 · T `workflow.spec`                                  |
| CA2  | Job `gate` consulta a permissão do autor (`collaborators/{login}/permission`: admin, maintain ou write); sem permissão, ou erro na consulta, não há OpenAI, comentário nem PR                                                                                                                              | P3, P6 · T `gate`, `workflow.spec`                      |
| CA3  | Branch `agent/issue-<n>`; commit pela API (blobs, tree, commit, ref) e PR não rascunho com `Closes #<n>`, resumo do que mudou e por quê; comentário na issue com o link                                                                                                                                    | P5, P7 · T `render`, `commit`, `github`                 |
| CA4  | `formatConventionalTitle` valida tipo, escopo e comprimento, impõe minúscula inicial e ausência de ponto; seção fixa "Not verified by the agent" na descrição do PR                                                                                                                                        | P5 · T `commit`, `render`                               |
| CA5  | Resposta `decline` do modelo (ou recusa por limites/arquivo proibido) vira comentário com motivo e perguntas, sem branch nem PR                                                                                                                                                                            | P4, P7 · T `proposal`, `render`                         |
| CA6  | `buildChangeset` rejeita caminhos proibidos (`.github/`, `.env*`, segredos, `package.json`, lockfiles, `.git/`…), traversal, symlink, mais de 10 arquivos ou 500 linhas (contadas por diff real), segredo no conteúdo; a rejeição vira o comportamento do CA5; a validação roda de novo no job que escreve | P2, P4, P7 · T `paths`, `proposal`, `changeset`         |
| CA7  | Marcador oculto no comentário final + branch/PR existentes = já processada (evento reentregue não duplica); `concurrency` por issue; `workflow_dispatch` com `issue_number` (só quem tem escrita; só a partir da branch padrão) reprocessa, mas nunca se já há PR aberto                                   | P3, P8 · T `gate`, `workflow.spec`                      |
| CA8  | Credencial dedicada: **GitHub App** (escopo mínimo, instalado só neste repositório); o token de instalação é gerado no job `respond` com `actions/create-github-app-token`; PR aberto por App dispara `pull_request_target` do 023 e o evento do 022, o que o `GITHUB_TOKEN` do Actions não faz            | P8 · T `workflow.spec` (texto)                          |
| CA9  | Issue é dado: prompt de sistema confiável separado do conteúdo (`-g system` / `-g user`); elegibilidade e limites são código; o artefato do modelo é revalidado no job que escreve; nada gerado é executado                                                                                                | P4, P6, P8 · T `proposal`, `changeset`, `workflow.spec` |
| CA10 | `OPENAI_API_KEY` só no passo que chama o modelo (job sem token do GitHub); credencial do App só no job `respond` (sem chave da OpenAI); redação de segredos em tudo que é publicado; conteúdo gerado com formato de segredo é recusado                                                                     | P2, P7, P8 · T `redact`, `changeset`, `workflow.spec`   |
| CA11 | Erro da OpenAI, CLI ausente/erro, resposta inválida e estouro de tempo: `propose` escreve um código de falha e termina com erro; `respond` (`always()`) comenta o motivo curto (texto fixo por código) e apaga a branch se ela chegou a existir; falha visível no GitHub                                   | P6, P7 · T `render`, `cli-runner`, `workflow.spec`      |
| CA12 | `gate` conta PRs abertos com branch `agent/issue-*` do próprio repositório; no limite, o `respond` comenta e não abre PR; origem (rótulo `almanac-agent` + rodapé) identificada e indicada no comentário e no PR; o agente nunca cria issues (o cliente nem tem esse método)                               | P3, P7 · T `origin`, `gate`, `render`                   |
| CA13 | Verificação real: **pendente** (exige GitHub, App, `OPENAI_API_KEY`, 022 e 023 mesclados); ver §9                                                                                                                                                                                                          | —                                                       |

## 3. Escopo

### Dentro

- Workflow `.github/workflows/issue-agent.yml`.
- Workspace `packages/issue-agent` (`@repo/issue-agent`): lógica determinística testável e CLI chamado pelo workflow.
- Ajuste de escopo do ESLint raiz para o novo workspace (uma linha); `bun.lock` (entrada do workspace).
- Documentação: `BUSINESS.md` (fora de escopo), `ARCHITECTURE.md` (árvore, fluxo e secrets), `QA.md` (operação), `.specs/README.md` e o status da spec. `DEVELOPMENT.md` só se algo de comandos mudar (previsto: nada).

### Fora

- Workflow da spec 022; corrigir o PR depois de review/QA reprovados; mesclar ou aprovar; issues editadas ou reabertas; issues de quem não tem escrita; alterações em workflows, segredos, `.env`, dependências e lockfiles; registrar runs no Almanac; Codex CLI.

## 4. Abordagem técnica

### 4.1 Workspace: `packages/issue-agent` (e não `pr-qa`)

Workspace novo: o `pr-qa` é do domínio "QA do PR" (nome, docs e testes), e o 022 cria o seu em paralelo; misturar geraria conflito e acoplamento. O `turbo run test/lint/types:check` só alcança workspaces, então ele entra no `bun run test` e no QA do PR. TypeScript ESM, executado no workflow por `bun packages/issue-agent/src/cli.ts <cmd>` (Bun roda TypeScript; sem `bun install` nos jobs com credencial, para que nenhum `prepare`/hook do repositório rode). **Sem dependência de runtime** (só `node:*` e `fetch`); `devDependencies` idênticas às do `pr-qa` (já existentes no monorepo). Duplicação consciente: o filtro de segredos e o cliente REST mínimo são reescritos aqui (cerca de 100 linhas), porque um pacote compartilhado exigiria mexer no `pr-qa` e no 022 em paralelo; follow-up: extrair um pacote comum.

```text
packages/issue-agent/
├── package.json  tsconfig.json
└── src/
    ├── types.ts        tipos de dados (issue, proposta, changeset, limites)
    ├── config.ts       limites e modelo a partir do objeto env (padrões seguros)
    ├── paths.ts        normalização de caminhos e lista de proibidos (case-insensitive)
    ├── redact.ts       segredos: máscara, formas de segredo, neutralização de texto não confiável
    ├── origin.ts       origem da issue (rótulo almanac-agent e rodapé da tool da spec 020)
    ├── gate.ts         permissão, idempotência, limite de PRs abertos -> decisão
    ├── diff.ts         contagem de linhas alteradas (diff por LCS com aparas)
    ├── commit.ts       branch, título e mensagem de commit (Conventional Commits)
    ├── prompt.ts       prompts de sistema e de usuário das duas chamadas, com tetos
    ├── model-output.ts extração e validação estrita do JSON das duas respostas
    ├── changeset.ts    proposta -> changeset validado (limites, proibidos, segredos, diff)
    ├── openai-cli.ts   adaptador da CLI (argv, ambiente reduzido, tempo, erros) com spawn injetável
    ├── render.ts       comentários (processada/decline/limite/falha) e descrição do PR
    ├── github.ts       cliente REST mínimo com fetch (sem criar issues)
    └── cli.ts          subcomandos: gate, propose, respond
```

### 4.2 Topologia do workflow (nenhum job com a chave da OpenAI e a credencial de escrita ao mesmo tempo)

Gatilhos: `issues: [opened]` (o GitHub executa o arquivo da **branch padrão**; a issue não consegue reescrevê-lo) e `workflow_dispatch` (`issue_number`; só a partir da branch padrão, como no 023; o GitHub só deixa quem tem escrita disparar). `permissions: {}` no topo; `concurrency` por issue (`cancel-in-progress: false`).

```text
gate ──(run)──► propose ──► respond ──► (PR + comentário | comentário)
 │ skip: nada                 OPENAI_API_KEY            token do App
 └ limit ───────────────────────────────────────────────► respond
```

| Job       | Permissões                                              | Secrets                                                                 | Faz                                                                                                                                                                           |
| --------- | ------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gate`    | `contents: read`, `issues: read`, `pull-requests: read` | nenhum (só `GITHUB_TOKEN`)                                              | Lê a issue pela API (não pelo payload), checa elegibilidade, idempotência e limite; saídas `outcome` (`skip`/`limit`/`run`); artefato com a issue                             |
| `propose` | `contents: read`                                        | `OPENAI_API_KEY` (só no passo do modelo)                                | Checkout da base sem credenciais, Python + `openai==2.30.0`, duas chamadas, validação, artefato `proposal.json`; sem token do GitHub                                          |
| `respond` | `contents: read`                                        | credencial do App (`ISSUE_AGENT_APP_ID`, `ISSUE_AGENT_APP_PRIVATE_KEY`) | `if: always()` e `gate` ok e não `skip`: revalida a proposta, cria commit/branch/PR pela API ou comenta (decline, limite, falha); limpa a branch em erro; sem chave da OpenAI |

Tempos (total 10 min, tabela da spec): `gate` 2, `propose` 5, `respond` 3. Cada chamada da CLI tem teto de 100 s (duas chamadas cabem no passo de 4 min).

Escolha da credencial (decisão aberta 4): **GitHub App** instalado só neste repositório com `Contents`, `Pull requests` e `Issues` em leitura/escrita e `Metadata` em leitura. Alternativa descartada: token pessoal fino. O App vence porque (a) o token de instalação dura 1 hora e é gerado por execução, (b) o PR tem autor distinto do usuário, que então pode aprová-lo (o GitHub não deixa o autor aprovar o próprio PR), (c) não depende de uma conta pessoal nem expira anualmente. Custo: o usuário cria o App e dois secrets. A ação `actions/create-github-app-token` é oficial do GitHub. O PR e o comentário criados com `GITHUB_TOKEN` **não** disparariam o 022/023 (CA8).

Commit pela **API do GitHub** (blob → tree → commit → ref) em vez de `git push`: não há credencial em linha de comando nem `.git/config`, nenhum hook roda, e nada do repositório é executado.

### 4.3 Regras determinísticas

- **Elegibilidade (CA2):** permissão `admin`, `maintain` ou `write` pela API de permissão do colaborador (preferida a `author_association`, que classifica membros privados de organização como `CONTRIBUTOR`). Falha de consulta = não elegível (falha fechada, job vermelho, sem comentário). Issue fechada, ou que seja um PR, não roda. A reexecução manual mantém a exigência sobre o **autor da issue**.
- **Idempotência (CA7):** "processada" = comentário com o marcador `<!-- almanac-issue-agent -->` escrito por bot ou por quem tem associação OWNER/MEMBER/COLLABORATOR, **ou** branch/PR `agent/issue-<n>*`. No evento automático, processada = parar sem comentar. No `workflow_dispatch`, o marcador e branches antigas são ignorados (é o modo de reexecutar: a branch nova ganha o sufixo `-2`, `-3`…), mas PR **aberto** da issue sempre bloqueia.
- **Limite de PRs abertos (CA12):** PRs abertos do próprio repositório com branch `agent/issue-*` ≥ 3 → `limit`. Corrida entre duas issues simultâneas pode ultrapassar o limite em 1 (risco aceito e documentado).
- **Proibidos (CA6):** `.github/`, `.git/`, `.env*`, `package.json` (qualquer workspace), `bun.lock`/`bun.lockb`/`package-lock.json`/`yarn.lock`/`pnpm-lock.yaml`, arquivos de segredo (`*.pem`, `*.key`, `id_rsa*` e arquivos de dados `secrets.*`/`credentials.*` como json, yaml, toml e txt; código como `secrets.ts` pode ser editado), `.npmrc`, `lefthook.yml`, `.agents/`, `.claude/`, `.opencode/`, `AGENTS.md`/`CLAUDE.md`. Os quatro últimos grupos são **endurecimento extra** além da spec (arquivos que executam em hooks ou instruem agentes revisores; uma issue maliciosa poderia tentar persistência por eles). Comparação case-insensitive, normalização com recusa de absolutos, `..`, `\`, NUL e segmento `.git`; só `create`/`replace`/`delete`; `replace`/`delete` só em arquivo versionado, regular (modo 100644/100755) e que o modelo **recebeu** no contexto; `create` não pode existir (nem por diferença de caixa).
- **Limites (CA6):** até 10 arquivos, 500 linhas alteradas (diff real, não o declarado pelo modelo; criar/apagar conta todas as linhas), 100.000 caracteres por arquivo; contexto de cada chamada até 60.000 caracteres e 120.000 bytes (teto de argumento).
- **Segredos (CA10):** conteúdo novo com formato de chave que não existia no arquivo antigo é recusado; tudo que é publicado passa por `redactSecrets` (valores exatos do ambiente + padrões) e `neutralizeUntrusted` (menções e HTML).
- **Título/commit (CA4):** tipos `feat fix docs style refactor perf test build ci chore revert`, escopo `[a-z0-9-]+` opcional, descrição minúscula inicial, sem ponto final, cabeçalho ≤ 72; um commit com corpo `Refs #<n>` (a linha `Closes #<n>` fica na descrição do PR).

### 4.4 Decisões das decisões abertas (propostas adotadas)

1. `openai` CLI da API, **fixada em 2.30.0** por causa da remoção upstream (§1); alternativa Codex CLI registrada como follow-up.
2. Limites da tabela da spec, configuráveis por variáveis do repositório (`ISSUE_AGENT_MAX_FILES`, `ISSUE_AGENT_MAX_LINES`, `ISSUE_AGENT_MAX_OPEN_PRS`, `ISSUE_AGENT_MAX_CONTEXT_CHARS`; valor inválido vale o padrão).
3. Elegível = permissão de escrita (sem rótulo de mantenedor).
4. GitHub App (§4.2).
5. Métrica de sucesso: não definida (segue em aberto).

## 5. Arquivos e áreas afetadas

Criados: `.github/workflows/issue-agent.yml`, `packages/issue-agent/**` (código e testes), este plano.
Alterados: `eslint.config.mjs` (uma linha de escopo), `bun.lock` (entrada do workspace), `.docs/BUSINESS.md` (fora de escopo), `.docs/ARCHITECTURE.md` (árvore, fluxo, secrets, decisão), `.docs/QA.md` (seção do agente), `.specs/021-issue-to-pr-agent.md` (status), `.specs/README.md` (linha 021).
Não tocados: `apps/api`, `apps/web`, `.env.example` e `turbo.json` (os secrets ficam no GitHub, não em `.env`; as variáveis do agente são do repositório, não da API), demais specs e planos, `.plans/020-023-orchestration.md`, qualquer workflow do 022.

## 6. Passos de implementação

- [x] P1 — Workspace `packages/issue-agent` (package.json, tsconfig), escopo do ESLint raiz, `bun install`.
- [x] P2 — `types.ts`, `config.ts`, `paths.ts`, `redact.ts`, `diff.ts` + testes.
- [x] P3 — `origin.ts`, `gate.ts` + testes (CA2, CA7, CA12).
- [x] P4 — `model-output.ts`, `prompt.ts`, `changeset.ts` + testes (CA5, CA6, CA9).
- [x] P5 — `commit.ts`, `render.ts` + testes (CA3, CA4, CA10).
- [x] P6 — `openai-cli.ts` (adaptador com spawn injetável) + testes; `github.ts` + testes.
- [x] P7 — `cli.ts` (gate, propose, respond) e simulação local contra um GitHub simulado e um `openai` falso.
- [x] P8 — `.github/workflows/issue-agent.yml`, `workflow.spec.ts`, parse do YAML com `Bun.YAML`.
- [x] P9 — Documentação (BUSINESS, ARCHITECTURE, QA, specs README).
- [x] P10 — QA completo (`lint`, `types:check`, `test`, `build`, `evals`, `test:e2e`), status `done`, commit local (sem push).

## 7. Riscos e mitigação

| Risco                                                                           | Mitigação                                                                                                                                            |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI `openai` removida do SDK upstream (depende de versão antiga)                | Pino em 2.30.0 + Python fixo; passo de instalação com smoke test; adaptador isolado; follow-up Codex CLI                                             |
| Qualidade fraca (modelo só vê arquivos escolhidos; reescreve arquivos inteiros) | Duas chamadas, limites pequenos, recusa com perguntas quando não houver certeza, PR sempre revisado (022/023) e nunca mesclado pelo agente           |
| Prompt injection pela issue                                                     | Autor com escrita; prompt de sistema separado; tudo que o modelo devolve passa por código determinístico no job que escreve; nada gerado é executado |
| Path traversal / escrita em `.git` ou workflows                                 | Normalização e lista de proibidos (case-insensitive); commit pela API (sem checkout gravável)                                                        |
| Segredo no código gerado                                                        | Formas de segredo no conteúdo novo são recusadas; filtro em tudo que é publicado                                                                     |
| Eventos do token padrão não disparam 022/023                                    | Credencial do App (CA8)                                                                                                                              |
| `GITHUB_TOKEN` pode não ter acesso à API de permissão do colaborador            | Falha fechada e visível; verificação real (CA13) confirma; fallback possível: `author_association` OWNER/MEMBER (decisão do usuário)                 |
| Custo (sem `max_tokens` na CLI)                                                 | Elegibilidade, contexto ≤ 60k, 2 chamadas por issue, tempo ≤ 100 s por chamada e 5 min no job, limite de 3 PRs                                       |
| Branch parcial após falha                                                       | `respond` apaga a branch em qualquer erro depois de criada; ordem: validar tudo → criar objetos → branch → PR                                        |
| Ações de terceiros por tag                                                      | Como no 023: só oficiais e `oven-sh/setup-bun`; follow-up: fixar por SHA                                                                             |

## 8. Plano de testes

Vitest em `packages/issue-agent`, sem rede nem OpenAI (cliente do GitHub, `spawn` e leitura de arquivos simulados): `paths`, `config`, `diff`, `redact`, `origin`, `gate` (elegível, sem permissão, idempotência com e sem `workflow_dispatch`, limite), `model-output` (JSON em cerca, texto solto, inválido), `prompt` (tetos de caracteres e bytes, issue só no papel `user`), `changeset` (proibidos, traversal, limites, segredos, `replace` fora do contexto, `create` existente), `commit` (tipos, caixa, tamanho, nome da branch com sufixo), `render` (marcador, origem, seção "Not verified", neutralização), `openai-cli` (argv sem `-M`/`-t`, ambiente reduzido, tempo, saída vazia), `github` (paginação, commit pela API, `deleteRef`) e `workflow.spec.ts` (jobs, permissões, ausência de secrets no job errado, `persist-credentials: false`, sem interpolação de texto da issue, soma dos tempos ≤ 10 min). Segredos de fixture são montados em tempo de execução (concatenação). Além disso: parse do YAML (`Bun.YAML`) e simulação local de `gate`/`propose`/`respond` com um servidor GitHub simulado e um executável `openai` falso.

## 9. QA manual

Executável só no GitHub real (**pendente**; precisa do App, dos secrets e do 022/023 mesclados):

1. Issue pequena e clara aberta pelo dono → PR aberto (não rascunho, `Closes #n`) e comentário na issue com o link; 022 e 023 disparados no PR (CA1, CA3, CA8, CA13).
2. Issue ambígua → só comentário com perguntas (CA5).
3. Issue pedindo para alterar o workflow → recusada, sem PR (CA6).
4. Reentregar o evento (Actions → "Re-run") → sem PR nem comentário duplicados (CA7).
5. Issue aberta por conta sem escrita → execução termina sem OpenAI, sem comentário (CA2).
6. Quatro issues seguidas com 3 PRs abertos → comentário de limite no último (CA12).
7. Reexecução manual (`workflow_dispatch` com `issue_number`) → novo ciclo; PR aberto da issue bloqueia (CA7).

Local: simulação dos subcomandos com GitHub simulado e `openai` falso, e parse do workflow.

## 10. Rollout e rollback

Rollout: (1) criar o GitHub App (permissões do §4.2) e instalá-lo só neste repositório; (2) secrets do repositório `ISSUE_AGENT_APP_ID`, `ISSUE_AGENT_APP_PRIVATE_KEY` e `OPENAI_API_KEY`; (3) variáveis opcionais `ISSUE_AGENT_MODEL` etc.; (4) mesclar na branch padrão (o workflow só vale depois do merge). Rollback: desabilitar o workflow na aba Actions ou reverter o arquivo e revogar o App; PRs já abertos permanecem como PRs comuns; nada na plataforma é afetado (sem migration).

## 11. Resultado da implementação (2026-12-15)

- Workspace `packages/issue-agent` com 15 arquivos de teste (178 testes) passando em `bun run test`; `lint` e `types:check` limpos. QA do repositório sem regressão: `lint`, `types:check`, `test` (api 764, web 196, pr-qa 92, issue-agent 178), `build`, `evals` e `test:e2e` (7) verdes.
- Parse do YAML do workflow com `Bun.YAML` e `workflow.spec.ts` (13 verificações do modelo de segurança).
- Simulação local de ponta a ponta (`gate` → `propose` → `respond`) contra um servidor GitHub simulado e um executável `openai` falso: 21 verificações, incluindo implementação (branch por blobs/tree/commit/ref, PR não rascunho com `Closes #12`, comentário com marcador), autor sem escrita (sem chamada ao modelo, sem comentário), recusa do modelo, arquivo proibido e arquivo não mostrado ao modelo, resposta inválida e erro da CLI (comentário curto), limite de 3 PRs, evento reentregue, reexecução manual, falha ao abrir o PR (branch apagada, job em erro), origem de agente da plataforma e segredo redigido.
- Pendente (exige GitHub real, App, `OPENAI_API_KEY` e os workflows 022 e 023): CA13 (issue de teste até o PR, com review e QA disparados), a confirmação de que o `GITHUB_TOKEN` do job `gate` lê a permissão do colaborador, a instalação real de `openai==2.30.0` e a compatibilidade do `gpt-4o-mini` com a CLI. Também pendente: fixar as ações de terceiros por SHA e extrair um pacote comum de redação de segredos e cliente do GitHub (hoje duplicados entre `pr-qa` e `issue-agent`).
- Passos do rollout para o usuário (§10): criar o GitHub App, cadastrar os três secrets e mesclar.
