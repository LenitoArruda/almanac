# Plano — Sala de jogos: jogar sozinho e em dupla

> Spec: .specs/038-agents-office-game-room-play.md
> Status: done

## 1. Contexto

Fatia 3 de 4 do épico [036-agents-office-life-breakdown.md](./036-agents-office-life-breakdown.md). A 036 entregou a sala de jogos (pontos `games-pingpong`, `games-foosball`, `games-pool`, `games-console`, lugares com `facing`, `claimSpot`) e a 037 a rotina do agente ocioso (`ROUTINE_ACTIVITIES` com comer e cochilar). Esta fatia acrescenta "jogar" ao rodízio. Tudo é cena 3D: sem API, banco ou dados novos. A 039 (celular a caminho da mesa) corre em paralelo e mexe nos mesmos arquivos de movimento e de pessoa: aqui as mudanças nos arquivos compartilhados são ganchos pequenos, e a lógica fica em arquivos próprios.

## 2. Objetivo e critérios de aceite

- CA1 (sozinho: videogame ou sinuca, nunca ping-pong/pebolim): `play.ts` (`playableGames`, `pickGame`) e `play.test.ts`; `motion-system-play.test.ts` (agente único).
- CA2 (convite, caminham, jogam voltados e em sincronia): `startPlay`/`arrivePlay`/`beginMatch` no `MotionSystem`; `Matches`; teste de integração com dois agentes (cabeças opostas, relógio comum com meia volta de diferença, fim no mesmo instante).
- CA3 (run no meio: sai do jogo; o outro continua sozinho em outra atividade): `leaveGame` (ponto único de saída, gancho para a 039), `Matches.leave`, `endPlay`; testes de integração (run, desativação, remoção).
- CA4 (bolinha/barras/tacos coerentes com os gestos, sem atravessar): `engine/play-props.ts` (props presos às mãos de cada jogador; a bolinha do ping-pong passa acima da rede e quica na metade do recebedor, `rallyBallHeight`) e `engine/play-poses.ts`; QA no navegador (mão e bolinha medidas).
- CA5 (pontos cheios: outra atividade ou jogo): `playableGames` com `free`; uma partida por mesa (`freeForMatch`); `menuFor` tira "jogar" do menu sem jogo possível; teste de ocupação sem sobreposição e sem duas partidas na mesma mesa.
- CA6 (30 agentes, 60 fps): sem custo por quadro relevante (poucas malhas, funções do tempo); NÃO medido em máquina real (ver 9).
- CA7 (`prefers-reduced-motion`): relógio fixo (`STATIC_CLOCK`), bolinha parada, props nas mãos; teste e QA.

## 3. Escopo

### Dentro

- `lib/office/play.ts` (puro): jogos, regras de escolha, `Matches` (partida compartilhada), relógio do jogo, altura da bolinha do ping-pong.
- `lib/office/routine.ts`: `"play"` no registro (30 a 90 s, peso 1,5), `inviteToPlay`, `endPlay`.
- `engine/motion-system.ts`: ganchos (`startPlay`, `arrivePlay`, `leaveGame`, `animateGames`, `menuFor`), destino e direção do olhar no lugar do jogo.
- `engine/play-poses.ts`: poses de ping-pong, pebolim, sinuca e videogame, funções só do tempo da partida.
- `engine/play-props.ts`: bolinha, raquetes, bolinha do pebolim e barras sob as mãos, taco e bola branca, controles.
- `engine/person-rig.ts`: `playClock`, `handWorld`, suavização mais firme nas poses de jogo.
- 036: a bolinha, as raquetes e a bola branca saem das peças estáticas (agora desenhadas por `play-props.ts`, em repouso sobre a mesa quando ninguém joga).

### Fora

Celular (039), placar, regras reais, som, torneios, convidar agentes ocupados com run.

## 4. Abordagem técnica

- **Partida compartilhada:** `Matches` guarda jogadores, lado de cada um (fixo durante a partida), quem chegou e `liveAt`. A partida só começa quando todos estão no lugar; o primeiro a chegar espera de frente para a mesa. Duas pessoas compartilham um sorteio de 30 a 90 s (`until` igual); um jogador solo usa o da própria rotina. Uma mesa hospeda uma partida de cada vez.
- **Relógio único:** poses e props leem `time - liveAt` (com meia volta de diferença para o segundo lado no ping-pong e na sinuca). Nada depende da taxa de quadros: a bolinha do ping-pong vai da mão de quem rebateu (capturada na rebatida) à mão de quem recebe, passando acima da rede, com um quique.
- **Convite:** quem sorteia "jogar" escolhe o jogo (`pickGame`), reserva o lugar, e para jogos de dupla chama um agente ocioso (rotina ativa, sem viagem de cadeia, fora de partida); ele larga o que fazia (libera o lugar da cozinha, levanta do cochilo) e vai ao jogo. Convidar conta como caminhante: sem convite quando o limite de 8 está cheio.
- **Saída:** `leaveGame` é o único ponto onde um jogador deixa a partida (nova atividade, run, desativação, remoção, viagem de cadeia). Ping-pong e pebolim terminam para quem fica (`endPlay`: sorteia outra atividade na hora, sem repetir "jogar"); sinuca e videogame continuam com quem ficou. Esta fatia volta ao posto como na 028; a 039 troca o que acontece depois em `endRoutine`. A continuação solo de sinuca/videogame é da própria partida, não do sorteio (que não repete a atividade anterior).
- **Props:** `PlayProps` mantém uma malha de cada coisa e a reposiciona a cada quadro; fora de partida tudo repousa sobre a mesa. No pebolim as barras estáticas da 036 ficam e barras curtas deslizantes acompanham as mãos (até o meio da mesa, sem alcançar as mãos do adversário). A bola branca da sinuca surge na ponta do taco quando o jogador mira.
- **Poses:** base do clipe (em pé ou sentado) mais rotações de poucos ossos; o ping-pong tem golpe de 0,45 s com recuo lento; a sinuca alterna turnos de 9 s (debruça, três treinos, tacada, levanta).
- **Movimento reduzido:** relógio fixo (`STATIC_CLOCK`), jogadores em pose parada, bolinha em repouso.

## 5. Arquivos e áreas afetadas

- Novos: `lib/office/play.ts` e `.test.ts`; `engine/play-poses.ts` e `.test.ts`; `engine/play-props.ts`; `engine/motion-system-play.test.ts`.
- Alterados (compartilhados com a 039): `engine/motion-system.ts`, `engine/person-rig.ts`, `engine/person-poses.ts`, `routine.ts` (e teste). Alterados (só desta fatia): `engine/engine.ts`, `activities.ts`, `engine/furniture.ts`, `public/CREDITS.md`, spec e plano.
- Não tocados: API, banco, `.docs/ARCHITECTURE.md`, `.docs/BUSINESS.md`, outras specs.

## 6. Passos de implementação

- [x] Passo 0: spec e plano em `implementing`; leitura de código, 036 e 037.
- [x] Passo 1: `play.ts` (jogos, escolha, `Matches`, relógio) e testes.
- [x] Passo 2: `routine.ts` (`play`, `inviteToPlay`, `endPlay`) e testes.
- [x] Passo 3: ganchos no `MotionSystem` (menu, convite, chegada, saída, relógio) e teste de integração com rigs falsos.
- [x] Passo 4: `play-poses.ts`, ligação na pessoa (`playClock`, `handWorld`) e testes de ritmo.
- [x] Passo 5: `play-props.ts`, ligação no engine, retirada da bolinha/raquetes/bola branca estáticas.
- [x] Passo 6: QA (lint, tipos, testes, build) e QA no navegador nos três níveis, medidas, correções (uma partida por mesa, bolinha sobre a rede, barras curtas) e finalização.

## 7. Riscos e mitigação

- Conflito com a 039 em `motion-system.ts`/`person-rig.ts`: mudanças aditivas, lógica em arquivos próprios, ponto único `leaveGame`.
- Pose da pessoa atrasada em relação ao relógio (suavização): suavização mais firme dentro do jogo, com entrada gradual; a bolinha usa a mão real.
- Duas partidas na mesma mesa disputariam taco, controle e bola: uma partida por mesa.
- Reconstrução do rig (qualidade): `playClock` copiado para o rig novo; a postura, a atividade e o objeto já eram.
- Layout reconstruído: partidas e reservas zeradas em `setLayout`.
- Níveis de qualidade: validados nos três (no baixo o instantâneo dobra por animar a cada dois quadros).

## 8. Plano de testes

`play.test.ts` (escolha, par, partida, saída, relógio, voo da bolinha sobre a rede), `routine.test.ts` (play, convite, fim), `play-poses.test.ts` (ritmo humano, golpe, turnos), `motion-system-play.test.ts` (CA1, CA2, CA3 com run/desativação/remoção, CA5 incluindo uma partida por mesa, CA7).

## 9. QA manual

Página temporária (não versionada, apagada) com `OfficeEngine`, `buildRobots` e `buildMotion` em porta própria do vite, quadros dirigidos à mão (o navegador em segundo plano não roda `requestAnimationFrame` normalmente).

- Oito agentes, nível alto: ping-pong (dois), pebolim (dois), videogame (dois no sofá) e sinuca (um) ao mesmo tempo; jogadores voltados um para o outro; raquete, barras, taco e controles nas mãos; bolinha de ida e volta com quique, cruzando a rede a 0,985 m (rede a 0,91 m) em 22 cruzamentos.
- Velocidade medida por quadro a 30, 60 e 144 quadros por segundo e nos três níveis (primeiro segundo descartado): mão no pico da rebatida 0,71 m/s nos níveis alto e médio, igual a 30, 60 e 144 quadros por segundo; em regime 0,3 a 0,6 m/s; cabeça até 0,13 m/s; sinuca 0,35 m/s; pebolim e videogame abaixo de 0,3 m/s; bolinha do ping-pong 3,4 m/s. No nível baixo o instantâneo dobra (1,43 m/s: animação a cada dois quadros), a média é a mesma. Os picos de dezenas de m/s das bolinhas nas medidas brutas são saltos de reposição (fim de partida, bolinha escondida por escala zero), não voo.
- Movimento reduzido: todos em pose parada (mãos a menos de 0,03 m/s), bolinhas paradas.
- 30 agentes por 5 minutos de tempo simulado (médio e baixo) e 12 agentes (alto): no máximo 8 caminhando, nenhum lugar repetido, no máximo 4 partidas simultâneas (uma por mesa), nenhuma mesa com duas partidas.
- Não verificado: 60 quadros por segundo com 30 agentes em máquina real (segundo plano não é confiável); Chrome contra Edge; run no meio da partida no navegador (coberto só por teste de integração); sobreposição fina das bolinhas do pebolim e da sinuca com as figuras.

## 10. Rollout e rollback

Só front-end estático, sem flag nem migração. Rollback é reverter os commits.
