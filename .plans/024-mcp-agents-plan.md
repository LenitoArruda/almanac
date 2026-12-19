# Plano — MCP da plataforma: listar, criar e atualizar agentes

> Spec: .specs/024-mcp-agents.md
> Status: done

## 1. Contexto

A API já tem `AgentsService` (create/findAll/update) com validação, nome único, reconciliação de triggers e guardrails, sempre por `accountId`. O MCP é uma nova porta de entrada sobre esse serviço.

## 2. Objetivo e critérios de aceite

CA1–CA18 da spec. Mapa: CA1/CA16 → teste de `tools/list`; CA2–CA4 → testes de listar e de segredo; CA5–CA9, CA13 → testes de criar/atualizar com o serviço real e repositório em memória; CA10–CA12 → idem; CA14/CA15 → paridade e mensagens; CA17 → teste de 200 agentes; CA18 → QA manual com cliente MCP.

## 3. Escopo

Dentro: três tools, rota `POST /mcp`, configuração da conta, docs. Fora: auth, remover/executar, stdio.

## 4. Abordagem técnica

- Dependência nova: `@modelcontextprotocol/sdk` (SDK oficial do MCP; `@nestjs/mcp` não foi usado para ficar no SDK de referência e controlar a conta por chamada).
- Transporte: Streamable HTTP **stateless** em `POST /mcp` dentro da API (decisão aberta 2). `GET`/`DELETE` respondem 405.
- Conta única: `MCP_ACCOUNT_EMAIL` (decisão aberta 1). Sem a variável, o MCP fica desligado (`404`). A conta é resolvida a cada chamada.
- A rota é `@Public()` (sem autenticação, por decisão do usuário) e entra na lista de rotas públicas aprovadas dos evals. O guard continua recusando `Origin` de navegador diferente do console.
- Tools reusam `AgentsService`; o token do webhook é removido do resultado (decisão 3); `run_command` não é bloqueada (decisão 4, como na API).
- Erros do serviço viram resultado `isError` com mensagem legível, sem stack.

## 5. Arquivos e áreas afetadas

`apps/api/src/modules/mcp/*` (novo), `agents.module.ts` (exporta `AgentsService`), `app.module.ts`, `evals/route-matrix.eval.ts`, `.env.example`, docs.

## 6. Passos de implementação

- [x] Config e módulo MCP
- [x] Tools listar/criar/atualizar + mapeamento de erros
- [x] Controller `POST /mcp`
- [x] Testes
- [x] Evals (matriz de rotas) e docs

## 7. Riscos e mitigação

Sem autenticação: desligado por padrão e uso local. Contornar regras: tudo passa pelo `AgentsService`.

## 8. Plano de testes

Vitest com cliente MCP em memória (`InMemoryTransport`) contra o `AgentsService` real com repositório fake.

## 9. QA manual

MCP Inspector em `http://localhost:3333/mcp`: listar tools, listar, criar, conflito, atualizar, id inexistente.

## 10. Rollout e rollback

Desligado sem `MCP_ACCOUNT_EMAIL`; rollback = remover a variável.
