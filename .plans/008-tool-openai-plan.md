# Plano — 008-tool-openai

> Spec: .specs/008-tool-openai.md
> Status: implementing

## Abordagem

Tool nova em `apps/api/src/modules/tools/`, registrada em `tools.registry.ts` (sem mudança de contrato de `GET /tools`). Config por env (`.env.example`, `turbo.json`). Sem migrations nem mudanças no web.

## Passos

- [x] Módulo da tool + schema zod
- [x] Registro e listagem
- [x] Testes unitários (ver `*.tool.spec.ts`) e lint/types/build
- [ ] Verificação real com agente e modelo (depende de chaves/DB)

## Resultado

Implementada em `openai.tool.ts` via `fetch` (Chat Completions), sem dependência nova; o SDK do Claude foi removido. Pendente: verificação real com `OPENAI_API_KEY` (CA7).
