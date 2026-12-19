# Plano — Digitar o prompt no escritório 3D (painel do agente)

> Spec: .specs/032-agents-office-prompt-panel.md
> Status: done

## 1. Contexto

Fatia 3 de 6 do épico [030](./030-agents-office-v2-breakdown.md). O painel de detalhes da cena (027) é de leitura; a execução vive em `components/agents/agent-run-panel.tsx` (conversa, aprovação 015, guardrail 018, limites, erros), usada na página do agente.

## 2. Objetivo e critérios de aceite

Clicar num agente e executá-lo no painel. Mapa: CA1-CA5 e CA8 reaproveitam `AgentRunPanel` (testes em `office-prompt.test.tsx` e `agent-run-panel.test.tsx`); CA6 passo 3; CA7 passo 2.

## 3. Escopo

### Dentro

Campo/execução no painel da cena; teclado; texto por agente.

### Fora

Criar/editar agentes pela cena; vários agentes de uma vez; regras de execução; histórico completo.

## 4. Abordagem técnica

Decisão aberta da spec (quanto da página cabe): o painel reaproveita o `AgentRunPanel` inteiro (prompt, andamento, resultado, conversa e aprovação), sem duplicar lógica; o histórico continua por link. Para preservar texto, conversa e run em andamento ao trocar de agente (CA7), cada agente aberto tem seu `AgentRunPanel` montado em um elemento destacado (portal) que é anexado ao painel só quando selecionado (`agent-prompt-dock.tsx`). O estado vive enquanto a página `/office` está aberta. O run aparece na cena pela telemetria (026), sem código novo.

## 5. Arquivos e áreas afetadas

- novo `components/office/agent-prompt-dock.tsx`, `pages/office-prompt.test.tsx`
- `components/office/agent-detail-panel.tsx` (seção "Run this agent" via `promptHost`, opcional), `pages/office-page.tsx` (hook, portais, Esc).

## 6. Passos de implementação

- [x] 1. Dock com portais por agente (`usePromptHosts`, `PromptSessions`, `PromptSlot`)
- [x] 2. Ligar no painel e na página (texto por agente)
- [x] 3. Esc sai do campo antes de fechar; o painel fica fora do contêiner da cena, então teclas não chegam à câmera
- [x] 4. Testes e QA

## 7. Riscos e mitigação

Duplicar lógica: evitado. Conflito de foco: painel fora do `data-office-canvas`. Clique duplo: botão desabilitado durante o envio (herdado).

## 8. Plano de testes

`office-prompt.test.tsx`: executa (CA1), inativo (CA2), aprovação (CA3), guardrail e nova tentativa (CA4, CA8), troca de agente e reabertura (CA7), teclado e Esc (CA6). Conversa (CA5) coberta por `agent-run-panel.test.tsx` (mesmo componente).

## 9. QA manual

Executar agente no `/office`, acompanhar a pessoa; aprovação, bloqueio e troca de agente com texto digitado.

## 10. Rollout e rollback

Sem migração nem flag; reverter o commit.
