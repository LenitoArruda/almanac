# Plano — Web console de agentes

> Spec: .specs/002-web-agent-console.md
> Status: done

## 1. Contexto

A API de agentes (spec 001) está pronta, mas não há interface. Esta entrega cria `apps/web` (React + Vite + Tailwind + shadcn/ui) para operar todo o ciclo de vida pelo navegador e habilita CORS na API via `WEB_ORIGIN`. A spec foi aprovada pelo usuário no chat ("ta aprovada pode implementar"); o status `draft` da spec é atualizado para `in-progress` → `done`.

Divergências doc × código encontradas (a resolver na mesma mudança):

- `apps/web` aparece como deletado no `git status` (resto do template Next.js do create-turbo); o diretório não existe em disco. Será criado do zero com Vite.
- `eslint.config.mjs` da raiz já referencia `apps/web/**` com `react-internal`; `packages/eslint-config` possui `react-internal.js` e `eslint-plugin-react-hooks`.
- Docs (`ARCHITECTURE`, `DEVELOPMENT`, `QA`, `README`) marcam web como planejado e `WEB_ORIGIN` como "ainda não consumida".

## 2. Objetivo e critérios de aceite

Entregar `apps/web` com listar/consultar/criar/editar/remover agentes, triggers webhook/cron, cópia da URL, teste de webhook e CORS na API. Critérios: CA1–CA37 da spec.

Mapeamento (resumo):

| CA                   | Passo / teste                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------- |
| CA1–CA5              | Passos 5, 6 — lista, filtros, rotas, not found; testes de componente da lista e rotas     |
| CA6–CA8              | Passo 7 — detalhe, `WebhookUrl` (máscara/revelar/copiar), cron UTC                        |
| CA9–CA15             | Passo 8 — formulário (zod, RHF), 409/400 nos campos, dirty guard; testes de form          |
| CA16–CA19            | Passo 8 — `buildUpdatePayload` + testes unitários e de integração MSW                     |
| CA20–CA21            | Passo 9 — diálogo de remoção                                                              |
| CA22–CA24            | Passo 10 — painel de teste de webhook                                                     |
| CA25–CA29, CA32–CA33 | Passos 3, 11 — design system, a11y, copy, reduced motion; revisão `web-design-guidelines` |
| CA30                 | Passo 2 — `env.ts` com falha explícita; teste                                             |
| CA31                 | Passo 1 — CORS na API; e2e/supertest                                                      |
| CA34–CA36            | QA manual (registrado no relatório; dependem de browser/PostgreSQL)                       |
| CA37                 | Passo 11 — teste de privacidade (storage + console)                                       |
| CA38                 | Passos 3 e 11 — tokens claro/escuro + `ThemeToggle` + teste                               |

## 3. Escopo

> **Mudança de escopo aprovada pelo usuário durante a execução:** incluir tema escuro (antes fora de escopo). Tokens em variáveis CSS (`:root`/`.dark`), `ThemeToggle`, script inline anti-flash e persistência apenas da chave `theme`. Spec atualizada (CA38).

### Dentro

Tudo da seção 3 da spec: workspace `apps/web`, camada de API tipada, rotas, design system field guide, lista/detalhe/criação/edição/remoção, teste de webhook, dirty guard, a11y, responsividade, CORS na API e atualização de documentação.

### Fora

Autenticação, execução/histórico, tema escuro, i18n, paginação server-side, SSR, deploy/CI, telemetria, PWA (seção "Fora de escopo" da spec).

## 4. Abordagem técnica

- **Bootstrap manual** do workspace (sem template CLI) para controlar versões: Vite + `@vitejs/plugin-react`, Tailwind CSS v4 (`@tailwindcss/vite`), TypeScript strict (extende `@repo/typescript-config/react-library.json`, ajustado para bundler).
- **Roteamento:** `react-router` (data router em modo SPA). **Server state:** `@tanstack/react-query` (invalida lista após mutações). **Formulários:** `react-hook-form` + `zod` + `@hookform/resolvers` (zod já é dependência do monorepo). Dirty guard com `useBlocker` + diálogo próprio.
- **shadcn/ui:** componentes escritos à mão, no padrão shadcn (CVA + Radix + `cn`), em `src/components/ui/`, com tokens próprios (paper/surface/ink/muted/line/accent) em `@theme` — sem o tema neutro padrão. Dialog via `radix-ui` (foco preso, Escape, retorno de foco). Toasts via `sonner`.
- **Tipografia:** `@fontsource-variable` (Fraunces, Public Sans) e `@fontsource/ibm-plex-mono` — auto-hospedadas, sem chamadas a terceiros em runtime (decisão aberta de família final resolvida como Fraunces + Public Sans + IBM Plex Mono; não bloqueante).
- **Camada de API** (`src/lib/api/`): `client.ts` (fetch, `ApiError` normalizado com `status`, `message`, `fieldErrors`), `agents.ts` (funções tipadas), `env.ts` (lê `VITE_API_URL`; ausente → `ConfigError` renderizado em tela explícita). Sem `localhost` fixo no código.
- **Payload de edição** (`buildUpdatePayload`): compara valores iniciais × atuais; só envia campos de topo alterados; se qualquer controle de trigger mudou, envia `trigger` completo; todos desabilitados → `trigger: null`; sem alterações → nenhuma requisição (CA19).
- **Privacidade:** nenhum uso de `localStorage`/`sessionStorage`/cookies; token nunca em `console.*`; máscara no DOM com cópia da URL completa em memória.
- **Layout:** índice lateral persistente (desktop) com agentes + glifos de trigger; drawer em mobile; ficha técnica em duas colunas.
- **API CORS:** `app.enableCors({ origin: WEB_ORIGIN, credentials: false, methods })` via função `buildCorsOptions` testável; sem `WEB_ORIGIN` → CORS desabilitado (falha segura). Aplicado em `main.ts` e no teste e2e.
- **Turbo:** adicionar `.env*` já coberto em `build.inputs`; `outputs` já inclui `dist/**`; `VITE_API_URL` em `globalEnv`.

## 5. Arquivos e áreas afetadas

- `apps/api/src/main.ts`, `apps/api/src/cors.ts` (+ `cors.spec.ts`), `apps/api/test/cors.e2e-spec.ts`.
- `apps/web/**` (novo): `package.json`, `vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `index.html`, `.env.example`, `src/**`.
- `turbo.json` (`VITE_API_URL` em `globalEnv`), `.env.example`, `eslint.config.mjs` (se necessário), `README.md`, `.docs/ARCHITECTURE.md`, `.docs/DEVELOPMENT.md`, `.docs/QA.md`, `.docs/AGENTS.md`, `.specs/README.md`, `.specs/002-web-agent-console.md` (status), este plano.

## 6. Passos de implementação

- [x] 1. CORS na API (`buildCorsOptions`, `main.ts`, testes unit + e2e supertest).
- [x] 2. Scaffold `apps/web` (package.json, Vite, TS, ESLint, Vitest, Tailwind, fontes, `env.ts`) + `bun install`.
- [x] 3. Design system: tokens, `ui/*` (button, input, textarea, label, badge, skeleton, dialog, switch/checkbox), `cn`.
- [x] 4. Camada de API tipada (`client`, `agents`, tipos, `ApiError`) + hooks react-query + testes MSW.
- [x] 5. Shell/rotas: layout com índice lateral/drawer, `/`, `/agents`, not found, config error.
- [x] 6. Lista: linhas, busca/filtro, estados loading/vazio/vazio filtrado/erro+retry.
- [x] 7. Detalhe: ficha técnica, `WebhookUrl`, seção cron UTC, id inválido → not found.
- [x] 8. Formulário criar/editar: schema zod, trigger blocks, mapeamento de erros 400/409, `buildUpdatePayload`, dirty guard, envio único.
- [x] 9. Remoção com diálogo (204/404).
- [x] 10. Painel de teste de webhook (202/404/rede/JSON inválido).
- [x] 11. A11y, reduced motion, privacidade (teste), revisão `web-design-guidelines`.
- [x] 12. Docs, turbo, env; lint/types/test/build/e2e; QA manual; status `done`; commit/push.

## 7. Riscos e mitigação

- Versões de libs (React 19, Tailwind 4, Router 7, TS 6/7 do monorepo) — mitigação: fixar versões instaladas e validar com `types:check`/`build`.
- Deriva para UI genérica — tokens explícitos + revisão `web-design-guidelines`.
- Working tree com muitas mudanças não commitadas anteriores à spec (docs, `.agents`, remoção do template Next) — mitigação: confirmar escopo do commit antes de publicar.
- QA com browser/PostgreSQL pode não estar disponível — registrar o que foi e o que não foi verificado.

## 8. Plano de testes

Seção 7 da spec: unitários (formatação, validação, `buildUpdatePayload`, URL do webhook), componentes (lista, detalhe, formulário, remoção, teste de webhook), integração MSW (200/201/204/400/404/409/202), privacidade (storage/console), a11y básica (foco em diálogo, nomes de botões de ícone). API: teste de CORS (origem permitida/não permitida).

## 9. QA manual

Roteiro 1–12 da seção 7 da spec, registrado no relatório final com resultado ou limitação.

## 10. Rollout e rollback

Sem migração. CORS aditivo; rollback = remover `WEB_ORIGIN`/CORS. `apps/web` é um workspace isolado e pode ser retirado do build sem afetar a API.

## 11. Dependências novas (justificativa)

| Pacote                                                                                             | Motivo                                                   |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| react, react-dom                                                                                   | Stack obrigatória                                        |
| vite, @vitejs/plugin-react                                                                         | Bundler/dev server obrigatório                           |
| tailwindcss, @tailwindcss/vite                                                                     | Estilo (obrigatório)                                     |
| radix-ui, class-variance-authority, clsx, tailwind-merge, lucide-react                             | Base do shadcn/ui (diálogo acessível, variantes, ícones) |
| sonner                                                                                             | Toasts acessíveis (padrão shadcn)                        |
| react-router                                                                                       | Rotas e dirty guard (`useBlocker`)                       |
| @tanstack/react-query                                                                              | Server state e invalidação                               |
| react-hook-form, @hookform/resolvers, zod                                                          | Formulários e validação                                  |
| @fontsource-variable/fraunces, @fontsource-variable/public-sans, @fontsource/ibm-plex-mono         | Fontes auto-hospedadas                                   |
| vitest, jsdom, @testing-library/react, @testing-library/user-event, @testing-library/jest-dom, msw | Testes (spec §5)                                         |
