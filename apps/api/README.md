# API

API em [NestJS 12](https://nestjs.com/) do projeto **multi-agents**.

Responsável pelas regras de negócio e pelo gerenciamento de agentes customizados,
personalizados e privados.

## Stack

- NestJS 12 em **ESM** (`"type": "module"`; imports relativos com `.js`).
- TypeScript `strict` (configuração própria em `tsconfig.json`).
- Vitest + Supertest (testes unitários e e2e).
- `@nestjs/observe` para observabilidade (opcional).

## Desenvolvimento

Na raiz do monorepo:

```sh
bun install
cp .env.example .env
bunx turbo run dev --filter=api
```

No PowerShell, use `Copy-Item .env.example .env`.

Ou dentro de `apps/api`:

```sh
bun run dev
```

A API sobe em `http://localhost:3333` quando `.env` define `PORT=3333`
(sem `.env`, o default do código é `3000`).

## Endpoints atuais

| Método | Rota | Resposta           |
| ------ | ---- | ------------------ |
| `GET`  | `/`  | `200 Hello World!` |

O domínio de agentes ainda não foi implementado.

## Scripts

```sh
bun run dev          # desenvolvimento com watch
bun run build        # build de produção
bun run start:prod   # executa o build
bun run lint         # lint com eslint
bun run types:check  # verificação de tipos
bun run test         # testes unitários
bun run test:watch   # testes em watch
bun run test:e2e     # testes end-to-end
bun run test:cov     # cobertura de testes
```

## Observabilidade

- O `ObserveModule` está registrado em `src/app.module.ts`.
- As chaves vêm de `OBSERVE_APP_KEY` e `OBSERVE_APP_SECRET`.
- Para linkar o app, rode `npx @nestjs/observe link` dentro de `apps/api`.
- Sem `OBSERVE_APP_KEY`, nenhuma telemetria é enviada.

## Notas

- A API está em estágio de scaffold; os endpoints de domínio de agentes ainda serão definidos por specs.
- Orientações específicas do NestJS: [`AGENTS.md`](./AGENTS.md).
- Contratos e regras de negócio devem seguir [`.docs/ARCHITECTURE.md`](../../.docs/ARCHITECTURE.md) e [`.docs/RULES.md`](../../.docs/RULES.md).
