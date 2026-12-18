# Plano — Toggle "abrir no 3D" ao executar um agente

> Spec: .specs/033-agents-open-in-3d-toggle.md
> Status: done

## 1. Contexto

Fatia 4 de 6 do épico [030](./030-agents-office-v2-breakdown.md). A spec 032 já executa o agente no painel do escritório com o `AgentRunPanel` reaproveitado (`agent-prompt-dock.tsx`).

## 2. Objetivo e critérios de aceite

Toggle "Open in 3D" na página do agente; ligado, enviar leva ao escritório e executa lá. CA1/CA2/CA3/CA4/CA5/CA6/CA7/CA8 cobertos por `pages/office-open-in-3d.test.tsx` e `lib/office/open-in-3d.test.ts`.

## 3. Escopo

### Dentro

Toggle persistido, navegação só ao enviar, link `/office?agent=<id>`, hand-off único do prompt, aviso sem WebGL.

### Fora

Navegar ao digitar; toggle em outras telas; execução em segundo plano; sincronizar preferência.

## 4. Abordagem técnica

- `lib/office/open-in-3d.ts`: preferência em localStorage (`almanac.office.openIn3d`, ausente = desligado); hand-off do prompt em sessionStorage, lido (`peek`) na montagem do escritório e removido no mount (`clear`), logo recarregar ou voltar no histórico nunca reexecuta. O prompt nunca vai na URL.
- `AgentRunPanel` ganha props opcionais: `openIn3d` (toggle `role="switch"`, só na página do agente) e `autoRun` (executa o prompt recebido uma única vez, guardado por ref). Só um prompt novo navega; resposta numa conversa em andamento continua na página (o histórico da conversa vive no painel).
- `office-page.tsx`: `?agent=` seleciona o agente quando a lista está pronta; id inexistente ou de outra conta mostra o mesmo aviso "That agent is not available." (spec 016). `PromptSessions` passa `autoRun` só ao agente do hand-off.
- Sem WebGL, o toggle explica e o envio executa na página. Se o sessionStorage falhar, executa na página.
- Caminho de volta: link "agent page" já existente no painel de detalhes.

## 5. Arquivos e áreas afetadas

`lib/office/open-in-3d.ts(+test)`, `components/agents/agent-run-panel.tsx`, `components/office/agent-prompt-dock.tsx`, `pages/agent-detail-page.tsx`, `pages/office-page.tsx` (mínimo), `pages/office-open-in-3d.test.tsx`. Sem tocar em `lib/office/engine` nem `office-canvas.tsx`.

## 6. Passos de implementação

- [x] 1. Módulo de preferência e hand-off com testes
- [x] 2. Toggle e `autoRun` no `AgentRunPanel`
- [x] 3. Ligação na página do agente (navegação)
- [x] 4. Link direto, seleção e execução única no escritório
- [x] 5. Testes de integração e QA

## 7. Riscos e mitigação

Execução duplicada: remoção do hand-off no mount + ref de execução única. Prompt na URL: nunca. Conflito com 034/035: sem edições no motor.

## 8. Plano de testes

Ver `office-open-in-3d.test.tsx`: desligado por padrão, persistência, navegar só ao enviar, sem reexecução ao recarregar, agente desconhecido, agente inativo, sem WebGL.

## 9. QA manual

Ligar o toggle, digitar (não navega), enviar (vai ao `/office`, painel executa), recarregar (não reexecuta), voltar à página do agente.

## 10. Rollout e rollback

Sem migração nem flag; reverter o commit.
