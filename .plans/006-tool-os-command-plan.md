# Plano — 006-tool-os-command

> Spec: .specs/006-tool-os-command.md
> Status: implementing

## Abordagem

Tool nova em `apps/api/src/modules/tools/`, registrada em `tools.registry.ts` (sem mudança de contrato de `GET /tools`). Config por env (`.env.example`, `turbo.json`). Sem migrations nem mudanças no web.

## Passos

- [x] Módulo da tool + schema zod
- [x] Registro e listagem
- [x] Testes unitários (ver `*.tool.spec.ts`) e lint/types/build
- [ ] Verificação real com agente e modelo (depende de chaves/DB)

## Resultado

Implementada em `apps/api/src/modules/tools/command.tool.ts` (testes unitários passando). Pendente: verificação real com um agente e modelo (CA7 parcial).
