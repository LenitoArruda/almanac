# 027 - Escritório 3D dos agentes em tela cheia e painel de detalhes

- **Status:** approved
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 2 de 4 do épico "escritório 3D"; meta visual elevada: qualidade acima do estilo blocado, desde que os ativos sejam gratuitos)
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, specs 026-029 e execução com `orchestrate-me`).
- **Depende de:** 026
- **Mapa:** [026-agents-live-office-breakdown.md](../.plans/026-agents-live-office-breakdown.md)
- **Relacionado:** [mapa do épico](../.plans/026-agents-live-office-breakdown.md), [026-agents-live-telemetry.md](./026-agents-live-telemetry.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [002-web-agent-console.md](./002-web-agent-console.md), [QA.md](../.docs/QA.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Com a telemetria e a lista ao vivo da spec 026, a pessoa já acompanha os agentes, mas em texto. O pedido é uma visualização 3D que mostre todos os agentes de uma vez e que sirva bem a uma demonstração. Esta fatia entrega a **cena** e o **painel de detalhes**, sem movimento de caminhada, balão ou encadeamento (028 e 029).

## 2. Objetivo

Ao final desta entrega, existe uma página em tela cheia com um escritório 3D visto de cima, com **um robô e uma mesa por agente da conta**, que mostra nome e estado de cada um em tempo real e abre um painel de detalhes ao clicar.

## 3. Escopo

### Inclui

- **Página 3D em tela cheia** (rota do console, fora do `AppShell`, com saída para o console e link no menu), renderizada com **Three.js** (exigência do pedido).
- **Escritório visto de cima**, com câmera de jogo (estilo Roblox, mas com qualidade visual superior): câmera elevada com zoom, movimento (pan) e foco no robô selecionado; mesas posicionadas automaticamente e escritório que cresce com o número de agentes.
- **Direção de arte de alta qualidade**, coesa e estilizada ou semi-realista (um único estilo em toda a cena): iluminação e sombras, materiais físicos (PBR), reflexos e pós-processamento (por exemplo, brilho nos elementos ativos e oclusão ambiente), ambiente de escritório rico (mesas, monitores, estações, plantas, luzes). **Tudo gratuito:** só ativos de licença permissiva que permita uso e redistribuição no projeto (por exemplo, CC0 ou equivalente), sem custo; atribuição obrigatória registrada em um arquivo de créditos. Onde não houver ativo gratuito adequado, o elemento é construído no código no mesmo estilo.
- **Níveis de qualidade** (alto, médio e baixo): o padrão é escolhido conforme a máquina e a pessoa pode trocar; o nível baixo mantém o desempenho em hardware fraco.
- **Robôs**, um por agente, **na própria mesa**: nome visível e **estado por aparência** (cor, ícone ou pose no lugar) para cada estado do run e para o agente inativo (dormindo). Se os robôs gratuitos disponíveis não forem coesos ou utilizáveis, eles também são construídos no código, no mesmo estilo.
- **Dados:** a carga inicial e a atualização em tempo real vêm da spec 026; robôs entram e saem da cena quando agentes são criados ou removidos.
- **Painel de detalhes ao clicar**, sem sair da cena: nome, descrição, status, modelo e modo de execução, tools habilitadas, estado atual, objetivo do run, iteração atual e máxima, linha do tempo das transições (ação e observação), origem do run, tokens e tempo decorrido, resultado do último run (trecho truncado) e link para a página do agente; atualiza ao vivo enquanto aberto; fecha com botão ou `Esc`.
- **Alternativa sem WebGL** (a lista da 026 com aviso) e respeito ao tema claro/escuro.
- Carregamento sob demanda dos ativos 3D, só nesta página.

### Fora de escopo

- Robôs caminhando, balão de fala (028) e linhas de encadeamento (029).
- Operar agentes pela cena; reposicionar mesas; áudio e realidade virtual.
- Meta de quadros por segundo acima de 30 agentes.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado uma conta com N agentes (até 30), quando a pessoa abre a página, então a cena ocupa toda a janela e mostra o escritório visto de cima com exatamente N robôs, cada um em uma mesa própria e com seu nome.
- [ ] **CA2:** dado agentes em estados diferentes (ocioso, percebendo, raciocinando, agindo, observando, aguardando aprovação, atingido, falhou, bloqueado, rejeitado, esgotado) e agentes inativos, quando a cena mostra o estado, então cada um é distinguível visualmente sem depender só da cor.
- [ ] **CA3:** dado um run em andamento, quando o estado do agente muda (por qualquer origem), então o robô muda de aparência em até 1 s, sem recarregar.
- [ ] **CA4:** dado a página aberta, quando um agente é criado, removido, renomeado, ativado ou desativado, então o robô aparece em uma mesa livre, sai da cena, ou muda de nome e de aparência.
- [ ] **CA5:** dado a cena, quando a pessoa usa zoom, pan ou seleciona um robô, então a câmera responde sem sair da visão de cima e foca no robô selecionado.
- [ ] **CA6:** dado um clique em um robô, quando o painel abre, então mostra os dados descritos no escopo, atualiza em tempo real, troca de conteúdo ao clicar em outro robô e fecha com clique fora ou `Esc`.
- [ ] **CA7:** dado um agente selecionado que é removido com o painel aberto, quando isso acontece, então o painel fecha e informa a remoção.
- [ ] **CA8:** dado um navegador sem WebGL, quando a página abre, então a pessoa vê um aviso e a lista da spec 026, mantida ao vivo, e consegue abrir o mesmo painel de detalhes a partir dela, inclusive só pelo teclado.
- [ ] **CA9:** dado uma conta sem agentes, ou falha no carregamento, quando a página abre, então vê o escritório vazio com ação para criar um agente, ou o erro com "tentar novamente".
- [ ] **CA10:** dado tema claro ou escuro, quando a página abre, então a cena, o painel e a lista mantêm contraste legível.
- [ ] **CA11:** dado 30 agentes, quando a cena renderiza e atualiza, então mantém **60 quadros por segundo ou mais** nos níveis médio e baixo em um notebook comum sem GPU dedicada, e no nível alto em um computador com GPU dedicada; acima de 30 agentes, o escritório cresce e a cena reduz o detalhe em vez de travar.
- [ ] **CA13:** dado a primeira abertura da página, quando a cena carrega, então escolhe o nível de qualidade conforme a máquina, permite trocá-lo manualmente, e a mudança de nível não recarrega a página nem perde a seleção ou o painel aberto.
- [ ] **CA14:** dado o projeto entregue, quando se confere os ativos 3D, então todos são gratuitos, têm licença permissiva que permite o uso, e cada um está listado com autor, fonte e licença no arquivo de créditos.
- [ ] **CA12:** dado o restante do console, quando a pessoa o usa sem abrir esta página, então os ativos 3D não são carregados.

## 5. Contratos / impacto técnico

- **API/endpoints:** nenhum novo; consome a telemetria e o estado inicial da spec 026.
- **Modelo de dados:** não aplicável (sem persistência nova).
- **UI:** nova página fora do `AppShell`, painel de detalhes e link no menu. Nova dependência Three.js (definida pelo usuário) e eventuais modelos gratuitos, a justificar no plano, com licença conferida.
- **Configuração/env:** não aplicável.

## 6. Riscos e dependências

- **Riscos:** licença dos modelos gratuitos (mitigação: conferir cada ativo, registrar créditos; sem licença clara, construir no código); estilo incoerente ao misturar ativos de fontes diferentes (mitigação: uma direção de arte única e ajuste de materiais e iluminação); peso dos ativos e custo de sombras e pós-processamento (mitigação: níveis de qualidade, compressão dos modelos e carregamento sob demanda, lista alternativa); testar canvas é difícil (mitigação: camada de dados testada à parte e QA manual).
- **Dependências:** spec 026 (telemetria e lista), spec 002 (tema e console).

## 7. Plano de testes

- **Testes automatizados:** web: camada de dados da cena (um robô por agente, estado → aparência, entrada e saída de agentes), painel de detalhes, fallback sem WebGL, estados vazio/erro, carregamento sob demanda. O desenho em canvas não tem teste automatizado.
- **QA manual:** abrir com 1, 10 e 30 agentes; executar agentes por todas as origens e ver a mudança; criar e remover agentes; zoom, pan e foco; painel; temas; medir os quadros por segundo; navegador sem WebGL.

## 8. Decisões abertas

1. **Direção de arte e peso dos ativos:** estilo exato (estilizado ou semi-realista) e tamanho máximo dos ativos baixados (proposta: até 25 MB comprimidos) a definir no plano, com a escolha dos modelos gratuitos. _Dono:_ usuário, vendo as opções no plano.
2. **Mais de 30 agentes:** sem meta de quadros por segundo nesta entrega. _Dono:_ usuário.
3. **"Tela cheia":** interpretada como a cena ocupando toda a janela, sem o `AppShell` (botão de tela cheia do navegador opcional). _Dono:_ usuário.
4. **Detalhe do resultado:** trecho truncado com link para o Run history. _Dono:_ usuário.
