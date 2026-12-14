# Almanac — multi-agents

A monorepo for managing custom, personalized and private AI agents.

The project centralizes the whole agent lifecycle: create, list, update, delete, run and verify.

> **Status:** Agent CRUD is implemented in the API (PostgreSQL, webhook and cron triggers), along with model settings, agent runs and tools. The web console (`apps/web`) drives the full agent lifecycle from the browser.
>
> The project's source of truth lives in [`.docs/`](./.docs/). Start with [`.docs/AGENTS.md`](./.docs/AGENTS.md).

---

## Stack

| Layer                 | Technology                                                      |
| --------------------- | --------------------------------------------------------------- |
| Monorepo              | Turborepo + Bun (Node >= 24)                                    |
| API                   | NestJS 12 + TypeScript (ESM)                                    |
| Web                   | React + Vite + Tailwind + shadcn/ui                             |
| Lint / format / hooks | ESLint + Prettier + Lefthook + lint-staged + commitlint         |
| Tests                 | Vitest + Supertest (API) · Vitest + Testing Library + MSW (web) |
| Observability         | NestJS Observe (optional)                                       |
| Database              | PostgreSQL (`pg`)                                               |
| Agent runtime         | Mastra                                                          |

---

## Prerequisites

- **Node.js** `>= 24`
- **Bun** `1.4.4`
- **PostgreSQL** (local or remote)
- **Docker** (optional): only for the `/rag` local vector database

---

## Setup

```sh
bun install
cp .env.example .env        # Linux/macOS
# Copy-Item .env.example .env   # PowerShell
# set DATABASE_URL in .env
bun run --filter=api db:migrate
bun run dev
```

Variables in `.env.example`:

| Variable         | Purpose                                                                              |
| ---------------- | ------------------------------------------------------------------------------------ |
| `PORT`           | API port (`3333` in the example; code default: `3000`)                               |
| `NODE_ENV`       | Environment (`development`)                                                          |
| `WEB_ORIGIN`     | Web origin allowed by the API's CORS (`http://localhost:5173`); unset disables CORS  |
| `DATABASE_URL`   | PostgreSQL connection string                                                         |
| `MASTRA_MODEL`   | Mastra runtime model (default: `openai/gpt-4o-mini`)                                 |
| `OPENAI_API_KEY` | Provider key (depends on the model); required to run agents (`POST /agents/:id/run`) |

RAG (`/rag`, spec 013) needs a local vector database. Start it with `docker compose up -d` (Pinecone Local on `http://localhost:5080`, override with `PINECONE_URL`); embeddings reuse `OPENAI_API_KEY`. It is an **in-memory emulator**: ingested documents are lost whenever the container stops or restarts. The API boots without it; only `/rag` is unavailable.

The web app uses `apps/web/.env` (copy from `apps/web/.env.example`):

| Variable       | Purpose                                               |
| -------------- | ----------------------------------------------------- |
| `VITE_API_URL` | API base URL (required; e.g. `http://localhost:3333`) |

The web app runs at `http://localhost:5173` (`bun run dev`); the API needs `WEB_ORIGIN=http://localhost:5173`.

> The NestJS Observe keys (`OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET`) are optional and written by `npx @nestjs/observe link` in `apps/api`.

---

## Commands

Run from the monorepo root:

| Command               | What it does                                       |
| --------------------- | -------------------------------------------------- |
| `bun run dev`         | Start the apps in development mode                 |
| `bun run build`       | Build all apps/packages via Turbo                  |
| `bun run lint`        | ESLint across all apps/packages                    |
| `bun run lint:commit` | Validate the commit message (Conventional Commits) |
| `bun run code:fix`    | ESLint `--fix` + Prettier                          |
| `bun run format`      | Prettier on `**/*.{ts,tsx,md}`                     |
| `bun run types:check` | Type checking                                      |
| `bun run test`        | Tests                                              |
| `bun run test:watch`  | Tests in watch mode                                |
| `bun run test:e2e`    | End-to-end tests                                   |

> Always use `bun run <script>`. `bun test` and `bun build` are native Bun commands and do **not** run the monorepo scripts.

Run in a specific package:

```sh
bunx turbo run dev --filter=api
bunx turbo run lint --filter=api --only
bun run --filter=api db:migrate
```

---

## Commits

Messages follow [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<optional scope>): <imperative description>
```

Accepted types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` and `revert`.

The Lefthook `commit-msg` hook validates the message with **commitlint**.

---

## Structure

```text
.
├── apps/
│   ├── api/                 # NestJS API
│   └── web/                 # React + Vite agent console
├── packages/
│   ├── eslint-config/       # Shared ESLint configs
│   └── typescript-config/   # Shared TypeScript configs
├── .docs/                   # Project documentation
├── .specs/                  # Feature specs
├── .plans/                  # Execution plans
├── scripts/                 # Support scripts
├── turbo.json
└── package.json
```

---

## Documentation

| Document                                           | Content                    |
| -------------------------------------------------- | -------------------------- |
| [`.docs/AGENTS.md`](./.docs/AGENTS.md)             | Guide for coding agents    |
| [`.docs/RULES.md`](./.docs/RULES.md)               | Project rules              |
| [`.docs/ARCHITECTURE.md`](./.docs/ARCHITECTURE.md) | Architecture and decisions |
| [`.docs/BUSINESS.md`](./.docs/BUSINESS.md)         | Product and scope          |
| [`.docs/DEVELOPMENT.md`](./.docs/DEVELOPMENT.md)   | Development standards      |
| [`.docs/QA.md`](./.docs/QA.md)                     | Verification and DoD       |
| [`.specs/README.md`](./.specs/README.md)           | Spec conventions and index |
| [`apps/api/AGENTS.md`](./apps/api/AGENTS.md)       | API-specific guidance      |
