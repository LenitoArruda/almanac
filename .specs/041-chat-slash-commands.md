# 041 - Slash commands de agentes no chat

- **Status:** done (QA manual no navegador, CA14 com leitor de tela e CA15 sem teste automático dedicado, pendentes)
- **Data:** 2026-12-19 · **Atualizado em:** 2026-12-19 (refinada)
- **Relacionado:** [040](./040-chat-agent-router.md), [003](./003-agent-model-settings-and-run.md), [015](./015-agent-approval.md), [016](./016-account-auth-and-isolation.md), [018](./018-agent-guardrails.md)

## 1. Contexto e problema

No `/chat` (spec 040) a JEV escolhe o agente a partir do prompt. Quando o usuário já sabe qual agente quer, hoje não tem como dizer isso: precisa escrever o pedido torcendo para a JEV acertar, ou sair do chat. Também não há como descobrir, dentro do chat, quais agentes existem.

Ferramentas de chat conhecidas oferecem um padrão familiar: digitar `/` abre uma lista de comandos filtrável, navegável pelo teclado. Aqui, os comandos são os **agentes ativos da conta**.

## 2. Objetivo

Ao final desta entrega, quem digita `/` no campo de mensagem do `/chat` vê um popup com os agentes disponíveis, filtra a lista digitando, navega com as setas para cima e para baixo e confirma com Enter, que completa o comando no campo. Enviada a mensagem, o agente escolhido é o que executa.

## 3. Escopo

### Inclui

- Popup de comandos aberto ao digitar `/` no campo de mensagem do `/chat`, listando os **agentes ativos da conta** (nome e, quando houver, descrição curta).
- Filtragem da lista conforme o texto digitado após a `/`, sem diferenciar maiúsculas de minúsculas nem acentos.
- Navegação por setas para cima e para baixo (com volta ao início/fim da lista), destaque do item atual, **Enter** (e Tab) para selecionar e completar o comando no campo, **Esc** para fechar o popup. Clique do mouse também seleciona.
- Comando completado vira o agente de destino da mensagem: ao enviar, o agente executa **sem passar pela JEV**; o texto que sobra, depois do comando, é o prompt enviado ao agente.
- Indicação, no chat, de que o agente foi escolhido pelo usuário (e não pela JEV).
- Quando a mensagem tem comando, a mensagem do usuário no chat mostra só o texto depois do comando, com o nome do agente como selo.
- Estado do popup sem resultados ("nenhum agente encontrado") e sem agentes ativos (com link para criar agentes).
- Acessibilidade do popup (leitores de tela, teclado, tela pequena).

### Fora de escopo

- Comandos que não sejam agentes (ex.: `/new`, `/clear`, `/help`); a lista é só de agentes nesta fase.
- Agentes inativos ou de outras contas na lista (nem para exibir como desabilitados).
- Vários comandos na mesma mensagem ou comando no meio do texto: só vale um comando no **início** da mensagem.
- Persistir "favoritos" ou "usados recentemente", ordenação por uso, atalhos por tecla.
- Mudanças nas regras do run: guardrails, limites, aprovação prévia, isolamento e origem "Chat" seguem como na spec 040.
- Menções com `@`, ou popup em outras páginas do console.

## 4. Requisitos e critérios de aceite

- [x] CA1: dado o `/chat` aberto com agentes ativos na conta, quando o usuário digita `/` como primeiro caractere do campo, então um popup aparece junto ao campo listando todos os agentes ativos, com o primeiro item destacado.
- [x] CA2: dado o popup aberto, quando o usuário digita letras depois da `/` (ex.: `/rev`), então a lista mostra só os agentes cujo nome contém o texto, ignorando maiúsculas e acentos, e atualiza a cada tecla.
- [x] CA3: dado o popup aberto com vários itens, quando o usuário aperta seta para baixo ou para cima, então o destaque move um item por vez, sem mover o cursor do campo; no último item, seta para baixo volta ao primeiro (e vice-versa); o item destacado fica visível mesmo em lista longa com rolagem.
- [x] CA4: dado um item destacado, quando o usuário aperta Enter (ou Tab) ou clica no item, então o campo passa a conter o comando do agente seguido de um espaço, o popup fecha, o foco continua no campo e **nenhuma mensagem é enviada**.
- [x] CA5: dado o popup aberto, quando o usuário aperta Esc, então o popup fecha e o texto digitado permanece; apagar a `/` também fecha o popup.
- [x] CA6: dado que o filtro não casa com nenhum agente, quando o popup está aberto, então ele mostra "nenhum agente encontrado" e Enter não envia a mensagem nem completa nada; ao fechar o popup (Esc) ou apagar a `/`, Enter volta a enviar normalmente.
- [x] CA7: dado um comando completado e um texto depois dele (ex.: `/Reviewer revise este PR`), quando o usuário envia, então o chat mostra a mensagem do usuário, exibe o nome do agente indicado como "escolhido por você" **sem** o indicador de "escolhendo agente", e o run executa esse agente com o texto depois do comando como prompt, com histórico da conversa como na spec 040.
- [x] CA8: dado um comando completado sem texto depois dele, quando o usuário tenta enviar, então o botão de enviar fica desabilitado e nada é enviado.
- [x] CA9: dado um agente selecionado por comando, quando ele exige aprovação prévia, é bloqueado por guardrail, excede limites ou falha, então o chat se comporta exatamente como na spec 040 (plano com Aprovar/Rejeitar, recusa genérica, mensagem de erro), e o run aparece no Run history com origem "Chat".
- [x] CA10: dado um comando completado, quando o usuário apaga ou altera o texto do comando no campo, então a seleção do agente é desfeita e a mensagem passa a ser roteada pela JEV como um texto comum.
- [x] CA11: dado que a conta não tem agentes ativos, quando o usuário digita `/`, então o popup mostra "nenhum agente ativo" com link para criar agentes, e enviar a mensagem não executa nada.
- [x] CA12: dado um agente que ficou inativo, foi removido ou pertence a outra conta, quando o usuário envia uma mensagem com o comando dele, então o chat avisa que o agente não está disponível, nenhum run é criado e a escolha nunca revela agentes de outras contas.
- [x] CA13: dado um `/` que não está no início da mensagem (ex.: `veja /etc/hosts`), quando o usuário digita, então o popup não abre; dado um texto que começa com `/` mas sem agente selecionado no popup (ex.: `/etc/hosts?`, popup fechado com Esc), quando o usuário envia, então a mensagem segue como texto comum, roteada pela JEV (spec 040), sem erro e sem tratar o trecho como comando.
- [x] CA14: dado o popup aberto, quando o usuário usa teclado e leitor de tela, então o campo anuncia que há uma lista de sugestões, o item destacado é anunciado ao mudar e o número de resultados é informado; em tela de celular o popup cabe na largura, não cobre o campo e rola por conta própria.
- [x] CA15: dado que a resposta de um agente está chegando (spec 040, CA15), quando o usuário digita `/`, então o popup abre normalmente, mas o envio continua bloqueado até o fim ou cancelamento da resposta.
- [x] CA16: dado que a lista de agentes ainda carrega ou falhou ao carregar, quando o usuário digita `/`, então o popup mostra "carregando" ou "não foi possível carregar os agentes" com opção de tentar de novo, sem impedir o envio de mensagens comuns.

### Requisitos não funcionais

- O popup abre e filtra em até 100 ms por tecla com até 200 agentes na conta.
- A lista de agentes é obtida da própria conta (mesma regra de acesso do console, spec 016); o popup não revela instruções, ferramentas nem configuração, só nome e descrição.
- O que vai ao servidor continua sujeito aos mesmos guardrails e limites de entrada (specs 017 e 018); o comando em si não contorna nenhuma regra do run.

## 5. Contratos / impacto técnico

- API/endpoints: o envio do chat passa a aceitar a indicação opcional de um agente escolhido pelo usuário; com ela, o servidor valida que o agente é **ativo e da conta** e pula a decisão da JEV (nenhuma chamada ao serviço externo). Sem a indicação, o fluxo da spec 040 não muda. A listagem de agentes para o popup reaproveita a listagem existente da conta. Forma exata no plano.
- Modelo de dados: sem tabela nova.
- UI: popup ancorado ao campo de mensagem em `/chat`; destaque do comando completado no campo (o visual exato fica para o plano) e rótulo "escolhido por você" na mensagem do agente. Seguir o visual atual do console.
- Configuração/env: não aplicável.

## 6. Riscos e dependências

- Riscos:
  - Nomes de agente têm até 120 caracteres, aceitam espaços e acentos; o formato do comando que representa o nome precisa ser inequívoco para o usuário e para o envio (ver seção 8).
  - Contradiz a spec 040, que deixou "escolher o agente manualmente" fora de escopo; a decisão de produto está na seção 8.
  - Enter hoje envia a mensagem; passar a selecionar quando o popup está aberto não pode causar envio acidental nem conflitar com composição de texto por IME (acentos, idiomas asiáticos).
  - Lista desatualizada: um agente pode ser desativado ou removido entre abrir o popup e enviar (CA12).
- Dependências: página `/chat` e endpoint de chat (040); listagem de agentes e status ativo (001, 003); autenticação e isolamento (016); aprovação (015).

## 7. Plano de testes

- Testes automatizados:
  - Web: abrir com `/`, filtrar (maiúsculas e acentos), setas com volta circular, Enter/Tab/clique completando sem enviar, Esc, estados vazio, sem agentes, carregando e erro, envio com comando e sem texto, desfazer seleção ao editar, `/` no meio do texto, durante streaming, atributos de acessibilidade do popup.
  - API: envio com agente escolhido (ativo, inativo, de outra conta, inexistente), garantia de que a JEV não é chamada, guardrails e limites iguais aos do fluxo normal, origem "Chat" no run.
  - Evals: manter o endpoint de chat na matriz de rotas privadas e no isolamento por conta, cobrindo o novo parâmetro.
- QA manual: teclado completo, leitor de tela, celular, lista com muitos agentes e nomes com espaço e acento, agente com aprovação, agente desativado em outra aba, composição de texto com IME.

## 8. Decisões abertas

> Implementação (2026-12-19): seguiu as recomendações abaixo, por pedido de implementar a spec sem ressalvas.

- **Comando escolhe o agente sem a JEV — adotado (dono: produto; impacto: escopo da 040).** Premissa adotada nesta spec: completar um comando **fixa** o agente e dispensa a JEV, o que é o motivo de existir dos comandos. Alternativa: o comando só "sugere" ao roteador. Recomendação: manter a premissa, atualizar o "Fora de escopo" da 040 ("escolher o agente manualmente") na mesma entrega.
- **Formato do comando para nomes com espaço — adotado (a): nome completo (dono: produto/design; impacto: UI e envio).** Opções: (a) comando é o nome inteiro, com a seleção feita pela escolha no popup e não pela leitura do texto; (b) identificador curto derivado do nome (ex.: `code-reviewer`); (c) exigir nomes sem espaço. Recomendação: (a), mostrando o nome completo no campo, por não criar regra nova de nome nem identificador novo para o usuário aprender.
- **Tab seleciona além de Enter — adotado (dono: produto; impacto: baixo).** Adotado Tab como atalho extra por ser convenção do padrão; remover se conflitar com navegação por teclado esperada na página.
- **Métrica de sucesso (dono: produto):** não definida (ex.: % de mensagens enviadas com comando, ou queda de agentes errados escolhidos pela JEV). Sem número, o aceite fica funcional.
