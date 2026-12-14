# 011 - Conversa contínua no painel Run

- **Status:** done
- **Data:** 2026-12-10
- **Atualizado em:** 2026-12-10
- **Aprovação:** pedido direto do usuário no chat (com captura de tela).
- **Relacionado:** [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [010-agent-execution-mode.md](./010-agent-execution-mode.md)

## 1. Contexto e problema

O painel Run só aceita um prompt e mostra uma saída. Quando o agente responde com perguntas ou pede mais informação, o usuário não tem como responder e continuar.

## 2. Objetivo

Permitir continuar a conversa com o agente no painel Run: depois da primeira resposta, uma caixa "Reply" envia a nova mensagem junto com as trocas anteriores.

## 3. Escopo

### Inclui

- `POST /agents/:id/run` aceita `history` opcional (até 40 turnos `{ role: user|assistant, content }`, conteúdo até 20000); o servidor não guarda a conversa.
- Runtime: em single shot, os turnos anteriores vão como mensagens do modelo; em loop, entram na percepção ("CONVERSATION SO FAR"), com a nova mensagem como objetivo.
- Web: a conversa fica visível no painel (trocas anteriores + resposta atual), a caixa vira "Reply" com botão "Send reply" e há "New conversation" para recomeçar. Trocar de agente zera a conversa.
- Cada resposta é um run no histórico, cuja entrada é a mensagem enviada. Os runs de uma mesma conversa compartilham um `conversationId` (opcional no `POST /run`) e aparecem **agrupados em uma única entrada** do Run history, em ordem cronológica.
- A caixa "Reply" só aparece quando a última resposta do agente termina com uma pergunta. Sem pergunta, a caixa principal continua igual e um novo prompt inicia outra conversa; o botão "Continue this conversation" permite continuar mesmo assim.

### Fora de escopo

- Persistir conversas, retomar após recarregar a página, streaming, editar mensagens anteriores.

## 4. Critérios de aceite

- [x] **CA1:** `history` válido é repassado ao runtime; sem `history`, o comportamento é o de antes.
- [x] **CA2:** `history` inválido (papel desconhecido, conteúdo vazio, mais de 40 turnos) retorna `400`.
- [x] **CA3:** o modelo recebe os turnos anteriores (single shot como mensagens; loop na percepção).
- [x] **CA4:** após a primeira resposta, o painel mostra a conversa, a caixa "Reply" e "Send reply"; o corpo enviado inclui os turnos anteriores.
- [x] **CA5:** "New conversation" limpa a conversa e volta ao estado inicial; trocar de agente também zera.
- [x] **CA6:** `conversationId` é repassado e gravado no run; id malformado retorna `400`; migration `008`.
- [x] **CA7:** o Run history mostra os runs de uma mesma conversa como uma única entrada ("N messages"), em ordem cronológica; runs isolados continuam separados.
- [x] **CA8:** a caixa "Reply" só aparece se a última linha da resposta é uma pergunta; caso contrário o campo principal permanece e o próximo prompt inicia uma conversa nova.

## 5. Riscos

- Conversas longas aumentam custo e tamanho da requisição. Mitigação: limite de 40 turnos (os mais antigos são descartados no cliente).
