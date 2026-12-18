# 038 - Sala de jogos: jogar sozinho e em dupla

- **Status:** approved
- **Data:** 2026-12-18
- **Atualizado em:** 2026-12-18 (fatia 3 de 4 do épico "vida no escritório 3D")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-18** (corte do épico e execução com `orchestrate-me`).
- **Depende de:** 036, 037
- **Mapa:** [036-agents-office-life-breakdown.md](../.plans/036-agents-office-life-breakdown.md)
- **Relacionado:** [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [028-agents-office-motion.md](./028-agents-office-motion.md), [030-agents-office-people.md](./030-agents-office-people.md), [031-agents-office-environment-quality.md](./031-agents-office-environment-quality.md), [037-agents-office-idle-routine.md](./037-agents-office-idle-routine.md)

## 1. Contexto e problema

Com a cozinha e o cochilo (037), falta a atividade mais divertida do rodízio: **jogar**. Agentes ociosos devem ir à sala de jogos e, quando há dois disponíveis, **jogar juntos**, o que dá à demonstração movimento e interação entre as pessoas.

## 2. Objetivo

Ao final desta entrega, um agente ocioso pode escolher **jogar** na sala de jogos e, se houver outro agente ocioso, os dois **jogam juntos** (ping-pong, pebolim ou sinuca); sozinho, ele joga videogame no sofá ou treina na sinuca.

## 3. Escopo

### Inclui

- Atividade "jogar" entra no rodízio da 037 com os quatro jogos da 036: ping-pong, pebolim, sinuca e videogame com TV.
- Jogos de dupla (ping-pong e pebolim): só são escolhidos quando há outro agente ocioso para formar o par; o convidado interrompe o que fazia, anda até o jogo e joga. Os dois se olham e jogam em sincronia, com bolinha animada.
- Sinuca: dupla alternando as tacadas ou, sozinho, treino. Videogame: uma ou duas pessoas sentadas no sofá, com controle e TV acesa.
- O jogo termina por sorteio ou quando um dos jogadores recebe um run; o outro segue sozinho (videogame ou sinuca de treino) ou escolhe outra atividade.
- Capacidade e ocupação dos pontos de jogo da 036, sem conflito de lugar.
- Gestos de jogar em velocidade humana (rebatidas, giro das barras e tacadas legíveis, sem tremores).
- `prefers-reduced-motion`: jogadores em pose estática no jogo, sem bolinha em movimento.

### Fora de escopo

- Celular durante runs (039).
- Placar, regras reais, vencedor, som ou física de bolinha realista.
- Jogos entre agentes que não estão ociosos; torneios.
- Convidar agentes ocupados com um run.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado um agente ocioso, quando escolhe jogar e não há par, então joga videogame no sofá ou treina na sinuca e nunca escolhe ping-pong ou pebolim sozinho.
- [ ] **CA2:** dado dois agentes ociosos, quando um escolhe um jogo de dupla, então o outro é convidado, caminha até o jogo e os dois jogam juntos, voltados um para o outro.
- [ ] **CA3:** dado dois agentes jogando, quando um recebe um run, então ele sai do jogo para a regra da 039 ou, se a 039 ainda não existe, volta ao posto como na 028, e o outro continua sozinho em outra atividade sem ficar parado esperando.
- [ ] **CA4:** dado o jogo em andamento, quando visto de perto, então a bolinha, as barras ou os tacos se movem de forma coerente com os gestos dos jogadores e o jogo não atravessa móveis nem pessoas.
- [ ] **CA5:** dado pontos de jogo cheios, quando um agente ocioso quer jogar, então escolhe outra atividade ou outro jogo livre, sem sobrepor pessoas.
- [ ] **CA6:** dado 30 agentes ociosos jogando e comendo, quando a cena roda nos níveis médio e baixo, então mantém 60 quadros por segundo.
- [ ] **CA7:** dado `prefers-reduced-motion`, quando a cena carrega, então os jogadores aparecem em pose estática no jogo, sem movimento da bolinha.

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** não aplicável.
- **UI:** só cena 3D.
- **Contrato do movimento:** "jogar" na atividade da `MotionIntent`, com o convite entre agentes tratado no navegador; a regra de pareamento vive em um módulo puro e testável.
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** sincronizar duas pessoas e a bolinha (mitigação: animação por tempo comum, sem física); modelos de jogos gratuitos (mitigação: construídos no código no estilo do kit); conflitos de arquivos com a 039 no sistema de movimento e na pessoa (mitigação: contratos separados e integração por onda).
- **Dependências:** 036 (jogos e pontos), 037 (rodízio e atividades).

## 7. Plano de testes

- **Automatizados:** pareamento (par disponível, sem par, convite aceito, saída de um jogador), ocupação dos pontos, escolha por jogo, movimento reduzido.
- **QA manual:** observar 5 minutos com 4 e 8 agentes ociosos, iniciar runs no meio de uma partida, medir quadros por segundo com 30 agentes.

## 8. Decisões abertas

1. **Jogo de dupla sem par:** escolher outra atividade (proposta) ou esperar no jogo. _Dono:_ usuário.
2. **Duração da partida.** _Proposta:_ 30 a 90 s. _Dono:_ usuário, depois de ver na cena.
