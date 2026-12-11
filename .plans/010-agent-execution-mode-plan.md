# Plano — Modo de execução do agente

> Spec: .specs/010-agent-execution-mode.md
> Status: done

## Abordagem

Migration `007` (colunas com checks; existentes = `loop`, padrão novo = `single_shot`). Service/schema/repositório propagam `executionMode` e `maxIterations`. Runtime: single shot = uma geração sem tools reaproveitando o loop com 1 iteração; loop usa `min(agent.maxIterations, AGENT_LOOP_MAX_ITERATIONS)`. Web: seletor + campo condicional, detalhe e Markdown no histórico (títulos em negrito, `whitespace-pre-line` em parágrafos).

## Passos

- [x] Migration, tipos, schema, repositório, service, runtime
- [x] Testes da API
- [x] Formulário, detalhe, Markdown do histórico e testes do web
- [x] Lint, tipos, testes e build
