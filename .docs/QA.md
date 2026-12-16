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
