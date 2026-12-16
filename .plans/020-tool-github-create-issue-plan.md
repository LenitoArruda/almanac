# Plano — Tool `github.create_issue`

> Spec: .specs/020-tool-github-create-issue.md
> Status: done

## 1. Contexto

Fatia 1 de 4 do fluxo multiagentes. As tools da plataforma ficam em `apps/api/src/modules/tools/` e são registradas em `tools.registry.ts` (spec 004; `run_command` e `os.shell` são o padrão para processos). O runtime (`agent-runtime.service.ts`, `act`) chama `executeTool` com um `ToolContext` por run.

Execução em modo orquestrado: worktree `almanac-spec-020`, branch `spec/020`, **sem GitHub real** (o token do `gh` deste computador é inválido). Tudo é feito com o CLI simulado; CA11 (verificação real) fica pendente. Sem migration, sem dependência nova.

## 2. Objetivo e critérios de aceite

CA1–CA11 da spec 020. Mapeamento:

| CA  | Onde é coberto                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `github-issue.tool.spec.ts` (criação, retorno número/URL/título, log com agente e número, sem credenciais) e eval `[tool:github.create_issue]`                                                            |
| 2   | `github-issue.tool.spec.ts` (título vazio/longo, corpo longo, rótulos demais; o CLI não é chamado) e `tools.registry.spec.ts` (`validateToolCall`)                                                        |
| 3   | schema `.strict()` (campo extra recusado) + repositório lido só da configuração; teste confere `--repo` fixo em todas as chamadas, mesmo com "owner/outro" no título/corpo                                |
| 4   | `github-cli.spec.ts` roda o executor real (`node` no lugar do `gh`) e confere argumentos e corpo (stdin) literais; `github-issue.tool.spec.ts` confere que título/corpo vão como elementos de argv/stdin  |
| 5   | `github-issue.tool.spec.ts` (duplicata aberta, caixa e espaços ignorados, devolve a existente com `created: false`; também dentro do mesmo run, sem depender do índice de busca do GitHub)                |
| 6   | `github-issue.tool.spec.ts` (limite por run; a chamada seguinte falha sem chamar o CLI)                                                                                                                   |
| 7   | `github-issue.tool.spec.ts` (CLI ausente `ENOENT`, não autenticado, token inválido; mensagens fixas, sem saída bruta, token ou caminho)                                                                   |
| 8   | `github-issue.tool.spec.ts` (rótulo inexistente, sem permissão, limite de taxa, timeout, rede; mensagens gerais; nenhuma issue parcial)                                                                   |
| 9   | `github-issue.tool.spec.ts` (rótulo de marca criado se faltar e aplicado; corpo com a linha do agente)                                                                                                    |
| 10  | `tools.registry.spec.ts` (catálogo e parâmetros), `github-issue.tool.spec.ts` (desabilitada por configuração recusa sem chamar o CLI), eval `[tool:github.create_issue]` e `tool-policy` (não habilitada) |
| 11  | **Pendente**: exige o `gh` autenticado (usuário). Roteiro no QA manual.                                                                                                                                   |

## 3. Escopo

### Dentro

Ver seção 3 da spec. Decisões abertas (propostas valem): (1) tool **desligada** por padrão, só executa com `GITHUB_ISSUES_ENABLED=true`; (2) limites da tabela da seção 4; (3) rótulo fixo `almanac-agent` (criado se não existir; configurável por env) mais linha no corpo com o agente.

### Fora

Editar/comentar/fechar/listar issues, outros repositórios, PRs, autenticar o `gh`, UI nova.

## 4. Abordagem técnica

- `github-cli.ts`: único ponto que executa o `gh` (`runGh(args, { input, signal, timeoutMs, command })`). `spawn` com `shell: false`, argumentos em array; corpo enviado por **stdin** (`--body-file -`). Ambiente do filho: `safeEnv` + o que o `gh` precisa para achar a sessão (`APPDATA`, `LOCALAPPDATA`, `XDG_CONFIG_HOME`, `GH_CONFIG_DIR`, `GH_TOKEN`, `GITHUB_TOKEN`) e `GH_HOST=github.com`, `GH_PROMPT_DISABLED=1`, `NO_COLOR=1`; nenhuma chave de provider herdada. Timeout e `AbortSignal` do run encerram o processo. `ENOENT` vira `GhNotInstalledError`. Módulo separado para que testes e evals simulem o CLI com `vi.mock`.
- `github-issue.tool.ts`:
  - `githubCreateIssueInputSchema` (zod `.strict()`): `title` (trim, 1–256), `body` (opcional, ≤ 10000), `labels` (opcional, ≤ 5, cada um 1–50 caracteres, sem vírgula/quebra de linha).
  - `readGithubIssueConfig(env)`: `GITHUB_ISSUES_ENABLED` (só `true` liga), `GITHUB_ISSUES_REPO` (padrão `LenitoArruda/almanac`; formato `owner/name` validado, senão erro de configuração), `GITHUB_ISSUES_MAX_PER_RUN` (3), `GITHUB_ISSUES_TIMEOUT_MS` (30000), `GITHUB_ISSUES_ORIGIN_LABEL` (`almanac-agent`).
  - Fluxo: configuração habilitada → limite do run → duplicata do run (memória) → `gh issue list --state open --search` (comparação exata normalizada: trim + minúsculas) → rótulos do usuário existem (`gh label list`) → rótulo de marca (`gh label create`; "already exists" é ok) → `gh issue create --repo R --title T --body-file - --label ...` → valida a URL devolvida (mesmo repositório) → conta no run, registra no log (`agent=<id> issue=#N`) e devolve `{ created: true, number, url, title }`. Duplicata devolve `{ created: false, number, url, title, reason }`.
  - Todo erro vira `GithubIssueError` com **mensagem fixa** (classificação por padrões em stderr/exit code: não autenticado, não instalado, rótulo, permissão/não encontrado, limite de taxa, rede, timeout); saída bruta, caminhos e token nunca entram na mensagem nem no log.
  - Corpo final: texto do agente + rodapé `Created by agent "<nome saneado>" (<id>) with the Almanac github.create_issue tool.` (nome reduzido a `[A-Za-z0-9 _.-]`, evita menções e HTML).
- `tool-context.ts`: ganha `agentName?` e `issueQuota?` (estado mutável do run: contador e títulos criados). O runtime preenche (um por run) em `act`.
- `tools.registry.ts`: nova definição `github.create_issue`, exigindo contexto (como as tools de memória).
- Config: `.env.example`, `turbo.json` (`globalEnv`), `evals/setup.ts` (remove as variáveis do ambiente dos evals).
- Evals (spec 019): caso `[flow:run-loop] [tool:github.create_issue]` em `flow-runs.eval.ts` com o `github-cli.js` simulado; `tool-policy` já cobre "tool não habilitada" por `tool-calls.json` (acrescentar casos).
- Docs: BUSINESS.md, ARCHITECTURE.md, README de specs (status), plano.

## 5. Arquivos e áreas afetadas

Novos: `apps/api/src/modules/tools/github-cli.ts`, `github-cli.spec.ts`, `github-issue.tool.ts`, `github-issue.tool.spec.ts`.
Alterados: `tool-context.ts`, `tools.registry.ts`, `tools.registry.spec.ts`, `agents/agent-runtime.service.ts`, `evals/flow-runs.eval.ts`, `evals/setup.ts`, `evals/datasets/tool-calls.json`, `.env.example`, `turbo.json`, `.docs/BUSINESS.md`, `.docs/ARCHITECTURE.md`, `.specs/020-...md`, `.specs/README.md`.

## 6. Passos de implementação

- [x] 1. `github-cli.ts` + teste do executor real (CA4, CA7 parcial)
- [x] 2. `github-issue.tool.ts` (schema, config, fluxo, erros) + testes (CA1–CA9)
- [x] 3. Contexto do run, registro e runtime (CA6, CA10)
- [x] 4. Evals, env (`.env.example`, `turbo.json`, `evals/setup.ts`)
- [x] 5. Documentação (BUSINESS, ARCHITECTURE) e status das specs
- [x] 6. QA completo (lint, types, test, evals, build, e2e se possível) e commit local

## 7. Riscos e mitigação

- Ciclo issue → agente → issue: limite por run, duplicata, rótulo de marca; a spec 021 trata a concorrência.
- Índice de busca do GitHub atrasado: a duplicata dentro do mesmo run não depende dele (memória do run); entre runs aceita-se o atraso (registrado).
- Vazamento por stderr do `gh`: nunca é repassado; só mensagens fixas.
- Corpo em local compartilhado: aprovação prévia (spec 015) e guardrails (spec 018) já valem para qualquer tool; a descrição da tool alerta o agente.
- Windows: `spawn` sem shell, argv e stdin literais; `APPDATA` repassado para o `gh` achar a sessão.
- A contagem por run vale por execução do runtime: um run retomado após aprovação recomeça a contagem (limitação aceita e registrada).

## 8. Plano de testes

Unitários com o CLI simulado (`github-issue.tool.spec.ts`), executor real com `node` (`github-cli.spec.ts`), registro, runtime (quota por run), eval funcional. Comandos: `bun run lint`, `types:check`, `test`, `evals`, `build`, `test:e2e` (só se não depender de serviços fora do ar).

## 9. QA manual

Pendente (exige `gh` autenticado): `gh auth login -h github.com`; `GITHUB_ISSUES_ENABLED=true`; subir a API; criar um agente em modo Loop com `github.create_issue`; pedir uma issue de teste; conferir no GitHub (rótulo `almanac-agent`, rodapé com o agente); repetir o pedido e confirmar que não duplica; fechar a issue de teste.

## 10. Rollout e rollback

Aditiva, desligada por padrão. Rollback: remover a definição do registro (ids desconhecidos em agentes existentes são ignorados) ou manter `GITHUB_ISSUES_ENABLED` ausente.
