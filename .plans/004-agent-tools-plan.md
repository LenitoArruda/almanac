# Plano — Tools de agentes

> Spec: .specs/004-agent-tools.md
> Status: done

## 1. Contexto

Primeira tool (temperatura via Open-Meteo) e habilitação por agente.

## 2. Objetivo e critérios de aceite

CA1–CA7 da spec 004.

## 3. Escopo

Conforme a spec 004.

## 4. Abordagem técnica

`apps/api/src/modules/tools` (registro estático + `weather.tool.ts` + `GET /tools`); coluna `tools` JSONB (migration 004); `normalizeTools` no service; `buildMastraTools` no runtime via `createTool` do `@mastra/core/tools`; web com `useTools`, `ToolsField` (form) e `AgentToolsSection` (detalhe). Sem novas dependências.

## 5. Arquivos e áreas afetadas

`apps/api/{migrations,src/modules/tools,src/modules/agents}`, `apps/web/src/{lib,hooks,components/agents,pages,test}`, docs.

## 6. Passos de implementação

- [x] 1. Registro, tool de temperatura e `GET /tools`.
- [x] 2. Migration, tipos, schema, repositório e service.
- [x] 3. Runtime com tools habilitadas.
- [x] 4. Web: tipos, hook, formulário, detalhe.
- [x] 5. Testes e verificação real.

## 7. Riscos e mitigação

Ver spec 004 §6.

## 8. Plano de testes

Ver spec 004 §7.

## 9. QA manual

API real: `GET /tools`, PATCH com tool válida/inválida, run perguntando a temperatura de SP (resposta bateu com o Open-Meteo).

## 10. Rollout e rollback

Migration aditiva (default `[]`). Rollback: remover a coluna; código antigo a ignora.
