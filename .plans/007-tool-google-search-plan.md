# Plano — 007-tool-google-search

> Spec: .specs/007-tool-google-search.md
> Status: implementing

## Abordagem

Tool nova em `apps/api/src/modules/tools/`, registrada em `tools.registry.ts` (sem mudança de contrato de `GET /tools`). Config por env (`.env.example`, `turbo.json`). Sem migrations nem mudanças no web.

## Passos

- [x] Módulo da tool + schema zod
- [x] Registro e listagem
- [x] Testes unitários (ver `*.tool.spec.ts`) e lint/types/build
- [ ] Verificação real com agente e modelo (depende de chaves/DB)

## Resultado

Implementada em `web-search.tool.ts` (testes com fixtures passando). **Verificação real (2026-12-10): o Google responde com a página "enablejs" (JavaScript obrigatório) a clientes sem navegador, então a busca ao vivo falha com erro de bloqueio. Contornar exige imitar navegador, o que está fora de escopo; CA7 não é atendível com `fetch` direto. Decisão necessária (decisão aberta 1): voltar à Programmable Search API.**
