# Plano — API keys por conta e autenticação Bearer (API e MCP)

> Spec: .specs/025-api-keys-and-mcp-bearer-auth.md
> Status: done

## 1. Contexto

A autenticação atual é só por cookie de sessão (spec 016, `AuthGuard` global). O MCP (spec 024) é `@Public()` e age na conta de `MCP_ACCOUNT_EMAIL`. Esta spec adiciona API keys por conta, aceitas como `Authorization: Bearer` em toda a API privada, e torna o MCP exclusivo de chave.

## 2. Objetivo e critérios de aceite

CA1–CA27 da spec. Mapa:

| CA                    | Onde é coberto                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| CA1–CA5, CA7          | `api-keys.service.spec.ts`, `api-keys.http.spec.ts` (criar, listar, limite, isolamento, revogar duas vezes)           |
| CA2, CA3              | spec do serviço (prefixo, entropia, só o hash persistido)                                                             |
| CA6, CA8, CA20        | spec HTTP (revogada e expirada → 401; MCP após revogar)                                                               |
| CA9–CA12, CA14, CA14b | `api-keys.http.spec.ts` (Bearer, 403 ao gerenciar, sem fallback ao cookie, mensagem uniforme, origem, rotas públicas) |
| CA13                  | spec do serviço/HTTP (429 após 20 falhas) com relógio injetado                                                        |
| CA15                  | spec do serviço (`lastUsedAt` com precisão de 1 min)                                                                  |
| CA16–CA19             | `mcp.http.spec.ts` + `evals/flow-mcp.eval.ts`                                                                         |
| CA21, CA22            | spec HTTP (log de segurança sem a chave)                                                                              |
| CA23                  | `evals/route-matrix.eval.ts`                                                                                          |
| CA24, CA25            | testes do web (`api-keys-page.test.tsx`)                                                                              |
| CA26                  | QA manual com MCP Inspector                                                                                           |
| CA27                  | suíte existente (testes, evals e e2e) sem regressão                                                                   |

## 3. Escopo

Dentro: tabela e API de chaves, guard com Bearer, MCP com chave, tela no console, evals, docs. Fora: escopos, rotação, OAuth, cotas por chave.

## 4. Abordagem técnica

- Chave: `alm_` + 32 bytes aleatórios em base64url (256 bits). Persistido apenas o SHA-256 (hash rápido é adequado: entropia alta, sem senha humana) e uma dica (`alm_…` + 4 últimos caracteres).
- Tabela `api_keys` (migration 015): `account_id` com `ON DELETE CASCADE`, nome único entre as chaves não revogadas da conta, `last_used_at`, `expires_at`, `revoked_at`.
- Porta `ApiKeysStore` com repositório SQL e fake em memória (padrão da spec 016).
- `AuthGuard`: com `Authorization` presente numa rota privada, valida o Bearer e **não** olha o cookie (CA11); sem o cabeçalho, mantém a sessão. Falhas de chave contam num limitador por origem (só falhas; 20/min; `429`). Requisição com Bearer dispensa a checagem de `Origin` (CA14). Rotas `@Public()` ignoram o cabeçalho.
- Decoradores novos: `@SessionOnly()` (chaves não gerenciam chaves → `403`) e `@ApiKeyOnly()` (o MCP exige chave → `401` com cookie).
- Respostas `401` de Bearer e do MCP levam `WWW-Authenticate: Bearer`; mesma mensagem para chave desconhecida, revogada ou expirada.
- `AccountPrincipal` ganha `authMethod` e `apiKeyId` opcionais.
- MCP: remove `MCP_ACCOUNT_EMAIL`, `MCP_CONFIG` e o modo desligado; a conta vem de `@CurrentAccount()`.
- Web: página `/api-keys` (React Query como as demais), item no menu.
- Sem dependência nova.

## 5. Arquivos e áreas afetadas

`apps/api/migrations/015_create_api_keys.sql`; `apps/api/src/modules/auth/*` (guard, decorators, config, types, security-log, throttle, novos `api-keys.*`); `apps/api/src/modules/mcp/*`; `apps/api/evals/*`; `apps/web/src/{lib/api,hooks,pages,components/api-keys,routes.tsx,components/layout/app-shell.tsx}`; `.env.example`; docs e specs.

## 6. Passos de implementação

- [x] 1. Migration, tipos, porta, repositório e fake
- [x] 2. Serviço de chaves (criar, listar, revogar, autenticar) e testes
- [x] 3. Controller `/api-keys`, decoradores, guard com Bearer e testes HTTP
- [x] 4. MCP exige chave; remover conta única; testes e evals (matriz de rotas, flow-mcp)
- [x] 5. Web: cliente, hooks, página, rota, menu e testes
- [x] 6. Docs (BUSINESS, ARCHITECTURE, QA, DEVELOPMENT se preciso, `.env.example`, spec 024)
- [x] 7. Lint, tipos, testes, evals, build e QA manual

## 7. Riscos e mitigação

Chave vazada: exibição única, só hash, prefixo detectável, revogação imediata, `403` para gerenciar chaves. Quebra do MCP aberto: documentada. Dois métodos de auth: sem fallback (CA11) e matriz de rotas.

## 8. Plano de testes

Vitest (serviço, HTTP com `supertest`, MCP, web) e evals determinísticos. Relógio injetado para expiração, limite e último uso.

## 9. QA manual

Passos 1–7 da seção 7 da spec (console, `curl`, MCP Inspector com e sem chave, revogação, `403`, isolamento).

## 10. Rollout e rollback

Migration aditiva (nova tabela). Rollback: reverter o código; a tabela pode ficar. Operadores que usavam o MCP sem chave criam uma chave e configuram o cliente.
