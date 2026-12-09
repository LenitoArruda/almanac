# multi-agents

Monorepo para gerenciamento de agentes customizados, personalizados e privados.

O projeto centraliza o ciclo de vida dos agentes: criação, listagem, atualização, remoção, execução e verificação.

> **Estado:** CRUD de agentes implementado na API (spec 001) com PostgreSQL e triggers webhook/cron. O app web ainda não existe.
>
> A fonte de verdade do projeto está em [`.docs/`](./.docs/). Comece por [`.docs/AGENTS.md`](./.docs/AGENTS.md).

---

## Stack

| Camada                 | Tecnologia                                              |
| ---------------------- | ------------------------------------------------------- |
| Monorepo               | Turborepo + Bun (Node >= 24)                            |
| API                    | NestJS 12 + TypeScript (ESM)                            |
| Web                    | React + Vite (planejado)                                |
| Lint / formato / hooks | ESLint + Prettier + Lefthook + lint-staged + commitlint |
| Testes                 | Vitest + Supertest (API)                                |
| Observabilidade        | NestJS Observe (opcional)                               |
| Banco de dados         | PostgreSQL (`pg`)                                       |

---

## Pré-requisitos

- **Node.js** `>= 24`
- **Bun** `1.4.4`
- **PostgreSQL** (local ou remoto)

---

## Setup

```sh
bun install
cp .env.example .env        # Linux/macOS
# Copy-Item .env.example .env   # PowerShell
# ajuste DATABASE_URL no .env
bun run --filter=api db:migrate
bun run dev
```

Variáveis em `.env.example`:

| Variável         | Uso                                                           |
| ---------------- | ------------------------------------------------------------- |
| `PORT`           | Porta da API (`3333` no exemplo; default do código: `3000`)   |
| `NODE_ENV`       | Ambiente (`development`)                                      |
| `WEB_ORIGIN`     | Origem do web para CORS (`http://localhost:5173`) — reservada |
| `DATABASE_URL`   | Conexão PostgreSQL                                            |
| `MASTRA_MODEL`   | Modelo do runtime Mastra (default: `openai/gpt-4o-mini`)      |
| `OPENAI_API_KEY` | Chave do provider (conforme modelo)                           |

> As chaves do NestJS Observe (`OBSERVE_APP_KEY`/`OBSERVE_APP_SECRET`) são opcionais e gravadas por `npx @nestjs/observe link` em `apps/api`.

---

## Comandos

Execute na raiz do monorepo:

| Comando               | O que faz                                          |
| --------------------- | -------------------------------------------------- |
| `bun run dev`         | Sobe os apps em modo desenvolvimento               |
| `bun run build`       | Build de todos os apps/pacotes via Turbo           |
| `bun run lint`        | ESLint em todos os apps/pacotes                    |
| `bun run lint:commit` | Valida a mensagem de commit (Conventional Commits) |
| `bun run code:fix`    | ESLint `--fix` + Prettier                          |
| `bun run format`      | Prettier em `**/*.{ts,tsx,md}`                     |
| `bun run types:check` | Checagem de tipos                                  |
| `bun run test`        | Testes                                             |
| `bun run test:watch`  | Testes em modo watch                               |
| `bun run test:e2e`    | Testes end-to-end                                  |

> Use sempre `bun run <script>`. `bun test` e `bun build` são comandos nativos do Bun e **não** executam os scripts do monorepo.

Executar em um pacote específico:

```sh
bunx turbo run dev --filter=api
bunx turbo run lint --filter=api --only
bun run --filter=api db:migrate
```

---

## Commits

As mensagens seguem [Conventional Commits](https://www.conventionalcommits.org/):

```text
<tipo>(<escopo opcional>): <descrição no imperativo>
```

Tipos aceitos: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` e `revert`.

O hook `commit-msg` do Lefthook valida a mensagem com o **commitlint**.

---

## Estrutura

```text
.
├── apps/
│   ├── api/                 # NestJS (API)
│   └── web/                 # React + Vite (planejado)
├── packages/
│   ├── eslint-config/       # Configurações ESLint compartilhadas
│   └── typescript-config/   # Configurações TypeScript compartilhadas
├── .docs/                   # Documentação do projeto
├── .specs/                  # Specs de features
├── .plans/                  # Planos de execução
├── scripts/                 # Scripts de suporte
├── turbo.json
└── package.json
```

---

## Documentação

| Documento                                          | Conteúdo                       |
| -------------------------------------------------- | ------------------------------ |
| [`.docs/AGENTS.md`](./.docs/AGENTS.md)             | Guia para agentes de código    |
| [`.docs/RULES.md`](./.docs/RULES.md)               | Regras do projeto              |
| [`.docs/ARCHITECTURE.md`](./.docs/ARCHITECTURE.md) | Arquitetura e decisões         |
| [`.docs/BUSINESS.md`](./.docs/BUSINESS.md)         | Produto e escopo               |
| [`.docs/DEVELOPMENT.md`](./.docs/DEVELOPMENT.md)   | Padrões de desenvolvimento     |
| [`.docs/QA.md`](./.docs/QA.md)                     | Verificação e DoD              |
| [`.specs/README.md`](./.specs/README.md)           | Convenções e índice de specs   |
| [`apps/api/AGENTS.md`](./apps/api/AGENTS.md)       | Orientações específicas da API |
