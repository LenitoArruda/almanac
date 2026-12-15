# Plano — Contas, autenticação e isolamento por conta

> Spec: .specs/016-account-auth-and-isolation.md
> Status: implementing

## 1. Contexto

Primeira fatia do épico de segurança (mapa: `.plans/016-agent-security-breakdown.md`). Hoje a API não tem autenticação nem donos: todo agente, run, memória, documento `/rag` e entrada de cache é global. Esta entrega cria contas e sessões, torna todos os endpoints privados (exceto criar conta, login e webhook com token), isola os recursos por conta, registra eventos de segurança e cria o comando de evals com a matriz de rotas.

## 2. Objetivo e critérios de aceite

CA1–CA14 da spec 016. Mapeamento:

| CA  | Onde é coberto                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------- |
| 1–3 | `auth.service` + `auth.controller` + `password.ts`; testes `auth.service.spec` e `auth.controller.spec` |
| 4   | `login-throttle.ts` (login por e-mail, cadastro por origem); testes de throttle                         |
| 5   | `auth.service` (sessão com expiração, logout); testes de sessão                                         |
| 6   | `AuthGuard` global (`APP_GUARD`) + `@Public()`; eval da matriz de rotas                                 |
| 7   | webhook marcado `@Public()`, run pertence ao dono do agente; teste do controller                        |
| 8   | `owner_id` em agentes; serviços/repositórios filtram por conta; evals de isolamento                     |
| 9   | namespace por conta no Pinecone; prefixo de conta nas chaves do cache; testes de rag e cache            |
| 10  | `decided_by` em `agent_runs`; teste de aprovação por outra conta → 404                                  |
| 11  | migration 012 + adoção transacional pela primeira conta; teste do repositório                           |
| 12  | `apps/web` (login, cadastro, guarda de rota, sair, sessão expirada); testes web                         |
| 13  | `SecurityLog` (log estruturado sem segredos); testes                                                    |
| 14  | `bun run evals` (vitest + reporter por categoria), `evals/*.eval.ts`                                    |

## 3. Escopo

### Dentro

- Contas/sessões/guard/isolamento/log de segurança/evals iniciais/telas web/documentação (ver spec, seção 3).

### Fora

- Limites de tamanho/tokens/frequência de runs e webhook (spec 017), guardrails (018), evals completos (019), recuperação de senha, papéis, SSO.

## 4. Abordagem técnica

- **Decisão 5 da spec (forma da credencial):** cookie de sessão `HttpOnly`, `SameSite=Lax` (`Secure` quando `NODE_ENV=production`), em vez de token em `localStorage` (DEVELOPMENT.md proíbe persistir tokens no web). O cookie guarda um token aleatório de 32 bytes; o banco guarda só o hash SHA-256. CORS passa a `credentials: true` (origem única `WEB_ORIGIN`). Proteção CSRF: `SameSite=Lax` + verificação do cabeçalho `Origin` em métodos que alteram estado (rejeita origem diferente de `WEB_ORIGIN`; webhook isento por ser server-to-server com token).
- **Senha:** `scrypt` do `node:crypto` (sem dependência nova), formato `scrypt$N$r$p$salt$hash`, comparação em tempo constante. Política 12–128 caracteres. E-mail normalizado (trim + minúsculas), único.
- **Sessão:** 8 h absolutas (`SESSION_TTL_HOURS`, padrão 8), sem renovação; logout apaga a sessão; sessões expiradas são removidas em limpeza periódica.
- **Throttle:** em memória por processo, relógio injetável. Login: 5 falhas consecutivas por e-mail em 15 min → bloqueio de 15 min (`429`, mesmo para senha correta; vale também para e-mails inexistentes). Cadastro: 10 por hora por origem (IP).
- **Guard global:** `AuthGuard` (`APP_GUARD`) lê o cookie, carrega conta+sessão, coloca `request.account`; rotas `@Public()` passam. Falha → `401` com corpo genérico e evento de segurança. `@CurrentAccount()` entrega o principal aos controllers.
- **Propriedade:** `agents.owner_id` (FK para `accounts`). Runs e memória herdam do agente (acesso sempre via agente da conta). Serviços de agentes recebem `accountId` e as consultas filtram por `owner_id`; recurso alheio = `404`. Trigger `agent` só aponta para agente da mesma conta; cron/webhook/cadeia usam `agent.ownerId`. Nome de agente único por conta (índice trocado).
- **Aprovação:** `agent_runs.decided_by` registra a conta que decidiu.
- **RAG:** cada conta tem um `rag_namespace`; a conta que adota os dados legados usa o namespace padrão do Pinecone (`''`), as demais usam o próprio id. `VectorStore` e `RagService` recebem o namespace; a capacidade total do índice continua global.
- **Cache:** chave da camada = `<conta>:<hash>`; `clear`/`size`/estatísticas por conta; ingestão e remoção em `/rag` limpam só `rag.search` da conta.
- **Migração/adoção:** migration 012 cria `accounts`, `sessions`, colunas de dono e `decided_by`; `owner_id` fica nulo para dados legados; a **primeira conta criada** (transação com lock) adota agentes legados e recebe o namespace padrão do RAG.
- **Eventos de segurança:** `SecurityLog` escreve linhas JSON (`event`, `at`, `accountId?`, `route?`) pelo `Logger`; nunca senha, token, token de webhook nem conteúdo; e-mail nunca é logado.
- **Evals:** `apps/api/evals/` com harness que sobe os controllers reais com repositórios/serviços em memória (sem rede, sem custo), matriz de rotas que enumera os controllers pelo metadata do Nest, casos de autenticação e isolamento; reporter por categoria; `bun run evals` (raiz) → `turbo run evals` → `vitest run --config vitest.config.evals.ts`.
- **Sem dependências novas.**

## 5. Arquivos e áreas afetadas

- Novo: `apps/api/migrations/012_create_accounts.sql`; `apps/api/src/modules/auth/*` (password, throttle, repository, service, controller, guard, decorators, security-log, cookies, módulo); `apps/api/evals/*`; `apps/api/vitest.config.evals.ts`; fakes em memória.
- Alterado: `main.ts`, `cors.ts`, `app.module.ts`; agentes (controller, service, repository, runs, memória, runtime, trigger, webhooks); cache (service, camadas, controller, fakes); rag (controller, service, vector-store, fakes, tool); `tools.controller` (só privado); specs existentes; `package.json` (api e raiz), `turbo.json`, `.env.example`.
- Web: `apps/web/src` (cliente de API, páginas login/cadastro, guarda de rota, sair, sessão expirada, testes).
- Docs: BUSINESS, ARCHITECTURE, DEVELOPMENT, QA, AGENTS (`.docs`), spec 015 (decisão aberta 2), `.specs/README.md`.

## 6. Passos de implementação

- [x] 1. Migration 012 (contas, sessões, dono, decided_by, índice de nome por conta)
- [x] 2. Módulo `auth` (senha, throttle, repositório, serviço, controller, guard, security log) + testes
- [x] 3. Cookie de sessão, CORS com credenciais, verificação de `Origin`
- [x] 4. Isolamento de agentes/runs/memória/aprovação/trigger por conta + testes
- [x] 5. Isolamento de `/rag` (namespace) e cache (prefixo de conta) + testes
- [x] 6. Comando de evals (harness, matriz de rotas, auth, isolamento, reporter) e script na raiz
- [x] 7. Web: login, cadastro, guarda de rota, sair, sessão expirada + testes
- [~] 8. Docs, `.env.example`, lint, tipos, testes, build, evals, QA manual

## 7. Riscos e mitigação

- Mudança ampla de assinaturas quebra testes existentes → atualizar os specs junto, sem desabilitar nada.
- Cookie entre origens diferentes em produção exige `SameSite=None; Secure` → configurável por `COOKIE_SAMESITE`, documentado.
- Adoção dos dados legados concorrente → transação com lock de tabela.
- Namespace do Pinecone Local → cobertos por teste com `fetch` simulado; verificação real depende do Docker (registrar se não for possível).

## 8. Plano de testes

Unitários (`*.spec.ts`) para senha, throttle, serviço de auth, guard, repositório (SQL simulado), controllers com sessão, isolamento em agentes/rag/cache; `bun run evals`; web com Vitest + MSW. QA manual conforme a spec (seção 7).

## 9. QA manual

Conforme spec 016, seção 7. **Não executado** (2026-12-15): faltou PostgreSQL/Docker e navegador real neste ambiente. Pendente: aplicar `bun run db:migrate` num banco com dados antigos (confirmar adoção pela primeira conta), subir API+web, criar duas contas e conferir isolamento, login/logout/expiração e o webhook.

## 10. Rollout e rollback

Sem feature flag; migration aditiva e idempotente; voltar o código mantém os dados, mas sem autenticação; API e web publicados juntos.
