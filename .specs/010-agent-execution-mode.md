# 010 - Modo de execução do agente (single shot ou loop) e run history em Markdown

- **Status:** done
- **Data:** 2026-12-10
- **Atualizado em:** 2026-12-10
- **Aprovação:** pedido direto do usuário no chat (com capturas de tela do formulário de referência).
- **Relacionado:** [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md)

## 1. Contexto e problema

Desde a spec 009 todo run usa o loop da plataforma. O usuário quer escolher por agente se a execução é **single shot** (uma chamada ao modelo) ou **loop** (perceber → raciocinar → agir → observar), com limite de iterações. Além disso, o Run history mostrava entrada e saída de forma pouco legível.

## 2. Objetivo

Persistir o modo de execução e o máximo de iterações por agente, respeitá-los no runtime e exibi-los/editá-los no console; e apresentar entrada e saída do histórico em Markdown formatado.

## 3. Escopo

### Inclui

- `executionMode` (`single_shot` | `loop`) e `maxIterations` (inteiro 1–10, padrão 5) em create/update/response; migration `007`.
- Padrão dos agentes **novos**: `single_shot`. Agentes **existentes** ficam em `loop` (comportamento atual preservado).
- Single shot: uma geração do modelo, sem tools; a resposta é o resultado. Loop: segue a spec 009 com o limite do agente (limitado pelo teto `AGENT_LOOP_MAX_ITERATIONS`).
- Web: seletor "Execution mode" e campo "Max iterations" (visível só em loop, "Between 1 and 10. Default is 5."); detalhe exibe "Single shot" ou "Loop · max N".
- Run history: entrada e saída em Markdown (títulos em negrito, código em caixas com destaque, listas, tabelas, código inline), com mais altura útil.

### Fora de escopo

- Tools em single shot; escolher o modo por execução; outros modos.

## 4. Critérios de aceite

- [x] **CA1:** criar agente sem os campos resulta em `single_shot` e `maxIterations` 5; aceita `loop` com limite 1–10.
- [x] **CA2:** valores inválidos (limite fora de 1–10, não inteiro, modo desconhecido) retornam `400`; `PATCH` parcial preserva modo e limite.
- [x] **CA3:** em single shot o runtime faz exatamente uma geração do modelo e devolve o texto; erro do modelo falha o run sem repetir.
- [x] **CA4:** em loop o run para ao atingir o limite do agente (run `exhausted`/falho, como na 009).
- [x] **CA5:** o formulário mostra o seletor; "Max iterations" só aparece em loop, com validação 1–10 e dica; o `PATCH` envia só o que mudou.
- [x] **CA6:** o detalhe mostra o modo (e o limite em loop).
- [x] **CA7:** Run history renderiza entrada e saída como Markdown: títulos em negrito, blocos de código em caixas, código inline destacado.

## 5. Contratos

`AgentResponse` ganha `executionMode` e `maxIterations`. Migration `007_add_agent_execution_mode.sql` (idempotente; agentes existentes recebem `loop`).

## 6. Riscos

- Agentes novos em single shot não usam tools habilitadas. Mitigação: dica no formulário ("Tools are only used in Loop mode").

## 7. Plano de testes

API: service (defaults, faixa, parcial) e runtime (single shot, erro, limite do loop). Web: schema/payload, formulário (modo, limite, validação), detalhe, Markdown do histórico. Verificação real da API (criar com `loop`/7 e rejeitar 99).
