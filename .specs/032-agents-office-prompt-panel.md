# 032 - Digitar o prompt no escritório 3D (painel do agente)

- **Status:** approved
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 3 de 6 do épico "escritório 3D, rodada 2")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, download de pacotes CC0 e execução com `orchestrate-me`).
- **Depende de:** 027
- **Mapa:** [030-agents-office-v2-breakdown.md](../.plans/030-agents-office-v2-breakdown.md)
- **Relacionado:** [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [011-run-conversation.md](./011-run-conversation.md), [015-agent-approval.md](./015-agent-approval.md), [018-agent-guardrails.md](./018-agent-guardrails.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Hoje só dá para mandar um agente executar pela página do agente. A cena 3D (027) é de leitura: o painel de detalhes mostra o run, mas não permite escrever o prompt. Para uma demonstração fluida, o usuário quer **clicar numa pessoa no escritório, digitar o prompt ali mesmo e ver a pessoa trabalhar**.

## 2. Objetivo

Ao final desta entrega, ao clicar num agente na cena, o painel permite **digitar um prompt e executar o agente**, com o mesmo comportamento da página do agente, e a pessoa reage ao vivo ao run iniciado.

## 3. Escopo

### Inclui

- **Campo de prompt e botão de executar** no painel de detalhes do agente selecionado, com o mesmo comportamento da execução na página do agente: só agentes ativos executam, conversa de várias rodadas, aprovação de plano (spec 015), bloqueio por guardrail (018), limites de uso e mensagens de erro.
- A resposta e o andamento aparecem no painel (resultado final e o que a execução pede ao usuário, como aprovar ou responder), reaproveitando o que a página do agente já mostra.
- O run iniciado pelo painel aparece na cena pela telemetria (026), como qualquer outro run: a pessoa começa a trabalhar, mostra o balão e termina.
- **Teclado:** digitar no campo não aciona atalhos da cena (câmera, seleção); Esc sai do campo e depois fecha o painel.
- O escritório deixa de ser puramente de leitura: executar agente passa a ser permitido na cena, **somente por esse painel**.

### Fora de escopo

- Criar, editar ou excluir agentes pela cena.
- Executar vários agentes de uma vez, ou executar sem selecionar um agente.
- Redefinir regras de execução (limites, guardrails, aprovação).
- Mostrar o Run history inteiro no painel (continua com link para a página do agente).

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado um agente ativo selecionado na cena, quando o usuário digita um prompt e executa, então o run inicia, a pessoa passa a mostrar o estado e o balão ao vivo e o resultado final aparece no painel.
- [ ] **CA2:** dado um agente inativo selecionado, quando o painel abre, então o campo fica desabilitado com a explicação de que só agentes ativos executam, como na página do agente.
- [ ] **CA3:** dado um agente com aprovação de plano (015), quando o run para aguardando decisão, então o painel mostra o plano e permite aprovar ou rejeitar, e a cena mostra a pessoa em "aguardando aprovação".
- [ ] **CA4:** dado um prompt bloqueado por guardrail (018) ou um limite de uso, quando o usuário executa, então o painel mostra o mesmo erro que a página do agente e nenhum run inicia.
- [ ] **CA5:** dado um agente que pede resposta, quando responde no painel, então a conversa continua com as rodadas anteriores, como na página do agente (011).
- [ ] **CA6:** dado o foco no campo de prompt, quando o usuário digita (inclusive teclas que a cena usaria), então a cena não reage; Esc tira o foco antes de fechar o painel.
- [ ] **CA7:** dado dois agentes diferentes, quando o usuário troca a seleção no meio da digitação, então o texto de cada agente é preservado enquanto a página estiver aberta e nunca é enviado ao agente errado.
- [ ] **CA8:** dado a rede ou o servidor com erro, quando a execução falha, então o painel mostra o erro e o usuário pode tentar de novo sem recarregar.

## 5. Contratos / impacto técnico

- **API/endpoints:** nenhum endpoint novo; usa a execução existente do agente (mesmas regras de autorização e isolamento por conta).
- **Modelo de dados:** não aplicável.
- **UI:** painel de detalhes da cena (027), reaproveitando a lógica de execução da página do agente em vez de duplicá-la.
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** duplicar a lógica de execução (mitigação: extrair e reutilizar a mesma, ver plano); conflito de foco entre cena e teclado (CA6); execuções repetidas por clique duplo (mitigação: botão desabilitado durante o envio, como na página do agente).
- **Dependências:** spec 027 (painel e seleção), spec 026 (telemetria já reflete o run), specs 011, 015 e 018 (regras da execução).

## 7. Plano de testes

- **Testes automatizados:** painel executa e mostra resultado; inativo desabilitado; aprovação; guardrail e limite; conversa; foco e teclado; texto por agente; erro e nova tentativa.
- **QA manual:** executar agente pelo escritório e acompanhar a pessoa; testar aprovação, bloqueio e troca de agente com texto digitado.

## 8. Decisões abertas

1. **Um painel só ou página de agente embutida:** quanto da página do agente (conversa, histórico) cabe no painel sem poluir a cena. _Proposta:_ prompt, andamento, resultado e conversa; histórico por link. _Dono:_ plano, com aprovação do usuário.
