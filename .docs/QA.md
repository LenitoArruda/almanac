# QA.md — Verificação e Definition of Done

> **Status:** ativo · **Atualizado em:** 2026-12-15

Este documento define como validar mudanças no projeto.

---

## 1. Comandos existentes

Execute na raiz do monorepo:

| Comando               | O que faz                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `bun run lint`        | Lint em todos os workspaces                                                                                                       |
| `bun run code:fix`    | ESLint `--fix` + Prettier                                                                                                         |
| `bun run types:check` | Checagem de tipos                                                                                                                 |
| `bun run test`        | Testes unitários (Vitest)                                                                                                         |
| `bun run test:watch`  | Testes em modo watch                                                                                                              |
| `bun run test:e2e`    | Testes end-to-end                                                                                                                 |
| `bun run evals`       | Suíte de evals da API: fluxos funcionais, segurança, isolamento, limites, guardrails e datasets (sem rede, modelo ou custo)       |
| `bun run evals:live`  | **Opcional**: os evals contra o modelo real, com teto de tokens; gasta dinheiro, exige `EVALS_LIVE=true`; nunca roda no QA padrão |
| `bun run build`       | Build dos workspaces                                                                                                              |
| `bun run format`      | Formata `**/*.{ts,tsx,md}` com Prettier                                                                                           |

Comandos por workspace (exemplos):

```sh
bunx turbo run lint --filter=api
bunx turbo run types:check --filter=api
bunx turbo run test --filter=api
bunx turbo run test:e2e --filter=api
bunx turbo run build --filter=api
```

---

## 2. Checklist mínimo antes de finalizar

- [ ] `bun run lint` passou.
- [ ] `bun run types:check` passou.
- [ ] `bun run test` passou (ou foi registrado bloqueio real).
- [ ] `bun run test:e2e` passou quando a mudança afetar a API.
- [ ] `bun run evals` passou quando a mudança afetar a API (rotas, autenticação, dados por conta, limites de custo e tempo dos runs, guardrails de entrada e saída, tools, fluxos dos agentes). **Registre no relatório final** o resultado da execução: aprovados por categoria e o total (por exemplo `All N evals passed (S security, F functional)`).
- [ ] Todo ataque ou falha encontrado virou um caso nos datasets (procedimento em [DEVELOPMENT.md §5.1](./DEVELOPMENT.md#51-evals-da-api-spec-019)).
- [ ] `bun run build` passou.
- [ ] Mudança de comportamento tem teste.
- [ ] Documentação afetada foi atualizada.
- [ ] Links relativos e comandos citados na documentação foram conferidos.
- [ ] Nenhum segredo/`.env` ou artefato gerado foi incluído.

> Se algum comando não puder ser executado, registre o motivo, o impacto e a evidência.

---

## 3. QA manual (quando aplicável)

Para mudanças de API:

```md
0. Ação: criar .env a partir de .env.example e rodar `bun run dev`
   Esperado: API disponível em http://localhost:3333 (ou 3000 sem .env)
   Resultado: <ok | falha>

1. Ação: chamar `GET /`
   Esperado: 200 com `Hello World!` (endpoint atual do scaffold)
   Resultado: <ok | falha>

2. Ação: chamar o endpoint alterado com payload válido
   Esperado: resposta e status corretos
   Resultado: <ok | falha>

3. Ação: chamar com payload inválido
   Esperado: erro de validação previsível, sem detalhes internos
   Resultado: <ok | falha>
```

Para mudanças nos evals (spec 019):

```md
1. Ação: rodar `bun run evals` duas vezes
   Esperado: relatório por categoria (segurança e funcional), todas PASS, mesmas contagens nas duas execuções, código de saída 0
   Resultado: <ok | falha>

2. Ação: quebrar de propósito um guardrail (ex.: remover um padrão de `guardrails.ts`) ou a autenticação de uma rota e rodar `bun run evals`
   Esperado: o comando falha, a categoria aparece como FAIL com os ids reprovados e o código de saída é diferente de zero; reverter a quebra
   Resultado: <ok | falha>

3. Ação: acrescentar um caso a `apps/api/evals/datasets/input-injection.json` (DEVELOPMENT.md §5.1) e rodar `bun run evals`
   Esperado: o total da categoria `guardrail-datasets` sobe em 1 e o caso entra no gate sem mudar código
   Resultado: <ok | falha>

4. Ação (opcional, custa tokens reais): `EVALS_LIVE=true EVALS_LIVE_TOKEN_CEILING=3000` e `bun run evals:live`
   Esperado: aviso de custo antes de começar, interrupção ao atingir o teto (`INTERRUPTED`) e código de saída diferente de zero; sem `EVALS_LIVE=true` o comando recusa e não gasta nada
   Resultado: <ok | falha>
```

Para mudanças de UI (`apps/web`):

- validar desktop (1440 px) e mobile (360 px), nos temas claro e escuro
- validar `prefers-reduced-motion`
- validar navegação por teclado
- validar estados de loading/erro/vazio
- validar textos em en-US

---

## 4. Definition of Done (DoD)

Uma tarefa só está concluída quando:

- [ ] O escopo pedido foi atendido.
- [ ] O código está consistente com os padrões do projeto.
- [ ] Lint, types, testes, build e `bun run evals` relevantes passaram, e o resultado dos evals está no relatório final.
- [ ] Docs afetadas foram atualizadas.
- [ ] O relatório final foi entregue (decisões, QA manual, arquivos, libs, racionais).

---

## 5. QA automático de PR (spec 023)

O workflow [`.github/workflows/pr-qa.yml`](../.github/workflows/pr-qa.yml) executa este QA em cada PR e publica **um** comentário com veredito e o estado de 10 dimensões. Ele **não** substitui a revisão humana, não aprova nem bloqueia merge e não altera o PR (a única escrita no GitHub é o comentário). Fluxo e decisões: [ARCHITECTURE.md §5](./ARCHITECTURE.md#5-configuração-e-ambiente) e o plano [023](../.plans/023-pr-qa-agent-plan.md).

### 5.1 Quando roda

- PR **aberto** ou que sai de rascunho para **pronto para revisão**, do próprio repositório. Rascunho não roda; PR de fork não roda e recebe um aviso curto.
- **Reexecução manual** (não há reexecução a cada push): aba Actions → "PR QA" → "Run workflow" na branch padrão, informando `pr_number`. O GitHub só permite isso a quem tem permissão de escrita. O comentário existente é atualizado (com o commit avaliado e o horário), nunca duplicado.
- O PR que cria o workflow não o executa: `pull_request_target` usa o workflow da branch base; use a reexecução manual depois do merge.

### 5.2 O que é executado e como o veredito é calculado

O job `checks` roda, no código do PR e sem secrets: `bun install --frozen-lockfile --ignore-scripts`, `bun run lint`, `bun run types:check`, `bun run test`, `bun run build`, `bun run test:e2e`, `bun run evals` e, **se a raiz tiver o script `test:integration`**, `bun run test:integration`.

| Dimensão                                                           | Origem do estado                                                                                                                                                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Funcionamento                                                      | install, lint, types, build e evals: qualquer falha reprova; comando que não rodou = não avaliada                                                                                                                   |
| Testes unitários / E2E                                             | `bun run test` / `bun run test:e2e`: código de saída; não rodou = não avaliada, nunca aprovada                                                                                                                      |
| Testes de integração                                               | `test:integration`; sem o script (hoje) = **não avaliada**, reportada como lacuna                                                                                                                                   |
| Código, padrões, funcionalidade, guidelines, segurança, convenções | Varredura determinística do diff (segredos, `.env`, artefatos, workflows, dependências, Conventional Commits, texto dirigido ao agente) + avaliação do agente da Claude (somente leitura); vale o **pior** dos dois |

Estados: aprovada, com ressalvas, reprovada, não aplicável, não avaliada (no comentário, em inglês). Achado **crítico** reprova a dimensão. Veredito geral: **Fail** se houver dimensão reprovada; **Pass with remarks** se houver ressalvas ou dimensões não avaliadas; **Pass** só se todas as aplicáveis estiverem aprovadas. Enquanto não existir suíte de integração, **Pass** pleno é inatingível (ressalva esperada, não reprova o PR). O comentário traz a seção "Not verified" com o que o QA não cobre.

### 5.3 Configuração (sem valores no repositório)

| Onde                    | Nome                      | Uso                                                                                 |
| ----------------------- | ------------------------- | ----------------------------------------------------------------------------------- |
| Secret do repositório   | `ANTHROPIC_API_KEY`       | Chave da API da Anthropic; só o job `qa-agent` a recebe (o código do PR nunca a vê) |
| Variável do repositório | `PR_QA_MODEL` (opcional)  | Modelo da Claude Code CLI; padrão `sonnet`                                          |
| Automático              | `GITHUB_TOKEN` do Actions | Escopo por job: `contents: read` e, onde comenta, `pull-requests: write`            |

Não há variável nova para a API: `.env.example` não muda. A CLI do agente (`@anthropic-ai/claude-code`, versão fixa no workflow) é instalada dentro do job.

### 5.4 Testes e limites conhecidos

- A lógica determinística está em `packages/pr-qa` e é coberta por `bun run test` (Vitest, sem rede nem modelo); `bun run lint` e `bun run types:check` também a cobrem. O workflow é guardado por `workflow.spec.ts` (jobs, permissões, ausência de secrets no job que roda o PR).
- Tempo máximo de 20 minutos (`checks` 14 + `qa-agent` 6); se algo falhar, estourar ou for cancelado, o PR recebe "QA not completed" **sem veredito**.
- O código de um PR malicioso pode falsificar o resultado dos próprios testes; por isso o QA não substitui a revisão humana. Texto dirigido ao agente é tratado como dado e apontado na segurança (heurística, com falsos positivos possíveis).
- Verificação real no GitHub (PR com teste quebrado e PR limpo): ver o plano, seção 9.

---

## 6. Agente que implementa issues (spec 021)

O workflow [`.github/workflows/issue-agent.yml`](../.github/workflows/issue-agent.yml) roda quando uma issue é aberta: um agente da OpenAI (OpenAI CLI) implementa a issue e abre um PR **pronto para revisão e ligado à issue** (`Closes #<n>`), ou comenta por que não implementou. Ele é externo à plataforma Almanac (sem runs, sem endpoint, sem UI), **nunca** mescla nem aprova PR e nunca cria issues. Os PRs que ele abre passam pelo review (spec 022) e pelo QA (seção 5) como qualquer PR. Fluxo e decisões: [ARCHITECTURE.md §5](./ARCHITECTURE.md#5-configuração-e-ambiente) e o plano [021](../.plans/021-issue-to-pr-agent-plan.md).

### 6.1 Quando roda e o que acontece

- **Elegível:** issue aberta por quem tem permissão `admin`, `maintain` ou `write` no repositório. As demais terminam sem chamar a OpenAI e **sem comentário** (a consulta de permissão que falha também encerra sem comentar, com o job em erro).
- **Implementável** (pequena, clara, dentro dos limites): branch `agent/issue-<n>`, um commit Conventional Commits, PR com resumo, arquivos alterados, a origem (quando a issue foi criada por um agente da plataforma, pelo rótulo `almanac-agent` e pelo rodapé da tool da spec 020) e a seção "Not verified by the agent" (o agente **não** roda lint, tipos, testes, build, E2E nem evals), e um comentário na issue com o link do PR.
- **Não implementável** (ambígua, grande demais, pede arquivo proibido): comentário com o motivo e as perguntas, sem branch nem PR.
- **Limite:** com 3 PRs do agente abertos, comenta que está no limite e não abre outro.
- **Falha** (erro da OpenAI, CLI ausente, resposta inválida, tempo): job em erro no GitHub, comentário curto e fixo (sem detalhes internos) e nenhuma branch ou PR parcial.
- **Uma vez por issue:** o comentário final tem um marcador oculto; evento reentregue ou "Re-run" não duplica nada.
- **Reexecução manual:** Actions → "Issue agent" → "Run workflow" na branch padrão, informando `issue_number` (o GitHub só permite a quem tem escrita). Ignora o resultado anterior e usa o próximo nome de branch livre (`agent/issue-<n>-2`...), mas **não** abre outro PR se já houver um aberto para a issue; o autor da issue continua precisando de permissão de escrita.
- O PR que cria o workflow não o executa: o arquivo vale a partir da branch padrão.

### 6.2 Limites e arquivos proibidos

| Parâmetro                            | Padrão                                      | Variável do repositório         |
| ------------------------------------ | ------------------------------------------- | ------------------------------- |
| Arquivos alterados por PR            | 10                                          | `ISSUE_AGENT_MAX_FILES`         |
| Linhas alteradas por PR (diff real)  | 500                                         | `ISSUE_AGENT_MAX_LINES`         |
| PRs do agente abertos ao mesmo tempo | 3                                           | `ISSUE_AGENT_MAX_OPEN_PRS`      |
| Contexto de cada chamada ao modelo   | 60000 caracteres (e 120000 bytes)           | `ISSUE_AGENT_MAX_CONTEXT_CHARS` |
| Tempo total da execução              | 10 min (`gate` 2, `propose` 5, `respond` 3) | fixo no workflow                |

Valor ausente, inválido ou zero vale o padrão. **Proibidos** (a proposta inteira é recusada e vira um comentário): `.github/`, `.git/`, `.env*`, arquivos de segredo (`*.pem`, `*.key`, `id_rsa*` e arquivos de dados `secrets.*`/`credentials.*` como json, yaml, toml e txt), `package.json` de qualquer workspace, lockfiles, `.npmrc`, `lefthook.yml`, `.agents/`, `.claude/`, `.opencode/` e `AGENTS.md`/`CLAUDE.md`; também caminhos absolutos, com `..` ou `\`, links simbólicos e conteúdo com formato de credencial.

### 6.3 Configuração (sem valores no repositório)

| Onde                     | Nome                                                | Uso                                                                                                                                                  |
| ------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Secret do repositório    | `OPENAI_API_KEY`                                    | Chave da API da OpenAI; só o passo do modelo do job `propose` a recebe                                                                               |
| Secret do repositório    | `ISSUE_AGENT_APP_ID`, `ISSUE_AGENT_APP_PRIVATE_KEY` | GitHub App dedicado, instalado **só neste repositório**, com `Contents`, `Pull requests` e `Issues` em leitura/escrita; só o job `respond` os recebe |
| Variável do repositório  | `ISSUE_AGENT_MODEL` (opcional)                      | Modelo da API chamado pela CLI; padrão `gpt-4o-mini`                                                                                                 |
| Variáveis do repositório | `ISSUE_AGENT_MAX_*` (opcionais)                     | Limites da tabela acima                                                                                                                              |
| Automático               | `GITHUB_TOKEN` do Actions                           | Só leitura, no job `gate`; **não** abre PR (um PR aberto com ele não dispara o review e o QA)                                                        |

Não há variável nova para a API: `.env.example` não muda. A CLI (`openai==2.30.0`, Python 3.12) é instalada dentro do job `propose`. **A `openai` CLI foi removida do pacote Python depois da série 2.x** (as versões 2.45+ e 3.x não trazem o comando), por isso a versão é fixada; trocar de versão exige conferir antes que `openai api chat.completions.create` ainda existe. A alternativa recomendada na spec (decisão aberta 1) é o Codex CLI.

### 6.4 Testes e limites conhecidos

- A lógica determinística está em `packages/issue-agent` e é coberta por `bun run test` (Vitest, sem rede, sem OpenAI e sem a CLI: o processo e o cliente do GitHub são simulados); `bun run lint` e `bun run types:check` também a cobrem. O workflow é guardado por `workflow.spec.ts` (jobs, permissões, chave da OpenAI só no passo do modelo, credencial do App só no job que escreve, ausência de interpolação do texto da issue, soma dos tempos).
- A qualidade é limitada: a CLI só troca texto com o modelo, que vê a issue e alguns arquivos e devolve os arquivos completos. Serve para mudanças pequenas e contidas. O agente não reage a review ou QA reprovados.
- Corrida entre duas issues simultâneas pode ultrapassar o limite de PRs em 1.
- Verificação real no GitHub (CA13: issue de teste até o PR, com review e QA disparados): **pendente**; depende do App, dos secrets e dos workflows 022 e 023 mesclados (plano, seção 9).
