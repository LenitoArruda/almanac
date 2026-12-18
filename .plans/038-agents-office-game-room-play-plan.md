# Plano - Sala de jogos: jogar sozinho e em dupla

> Spec: .specs/038-agents-office-game-room-play.md
> Status: done

## 1. Contexto

Fatia 3 de 4 do epico [036-agents-office-life-breakdown.md](./036-agents-office-life-breakdown.md). A 036 entregou a sala de jogos (pontos `games-pingpong`, `games-foosball`, `games-pool`, `games-console`, lugares com `facing`, `claimSpot`) e a 037 a rotina do agente ocioso (`ROUTINE_ACTIVITIES` com comer e cochilar). Esta fatia acrescenta "jogar" ao rodizio. Tudo e cena 3D: sem API, banco ou dados novos. A 039 (celular a caminho da mesa) corre em paralelo e mexe nos mesmos arquivos de movimento e de pessoa: aqui as mudancas nos arquivos compartilhados sao so ganchos pequenos.

## 2. Objetivo e criterios de aceite

- CA1 (sozinho: videogame ou sinuca, nunca ping-pong/pebolim): `play.ts` (`playableGames`, `pickGame`) e `play.test.ts`; `motion-system-play.test.ts` (agente unico).
- CA2 (convite, caminham, jogam voltados e em sincronia): `startPlay`/`arrivePlay`/`beginMatch` no `MotionSystem`; `Matches`; teste de integracao com dois agentes (cabecas opostas, relogio comum com meia volta de diferenca, fim no mesmo instante).
- CA3 (run no meio: sai do jogo; o outro continua sozinho em outra atividade): `leaveGame` (ponto unico de saida, gancho para a 039), `Matches.leave`, `endPlay`; testes de integracao (run, desativacao, remocao).
- CA4 (bolinha/barras/tacos coerentes com os gestos, sem atravessar): `engine/play-props.ts` (props presos as maos de cada jogador) e `engine/play-poses.ts`; QA no navegador (mao e bolinha medidas).
- CA5 (pontos cheios: outra atividade ou jogo): `playableGames` com `free`; `menuFor` tira "jogar" do menu sem jogo possivel; teste de ocupacao sem sobreposicao.
- CA6 (30 agentes, 60 fps): sem custo por quadro relevante (poucas malhas, funcoes do tempo); NAO medido em maquina real (ver 9).
- CA7 (`prefers-reduced-motion`): relogio fixo (`STATIC_CLOCK`), bolinha parada, props nas maos; teste e QA.

## 3. Escopo

### Dentro

- `lib/office/play.ts` (puro): jogos, regras de escolha, `Matches` (partida compartilhada), relogio do jogo.
- `lib/office/routine.ts`: `"play"` no registro (30 a 90 s, peso 1,5), `inviteToPlay`, `endPlay`.
- `engine/motion-system.ts`: ganchos (`startPlay`, `arrivePlay`, `leaveGame`, `animateGames`, `menuFor`), destino e direcao do olhar no lugar do jogo.
- `engine/play-poses.ts`: poses de ping-pong, pebolim, sinuca e videogame, funcoes so do tempo da partida.
- `engine/play-props.ts`: bolinha, raquetes, bolinha do pebolim e barras sob as maos, taco e bola branca, controles.
- `engine/person-rig.ts`: `playClock`, `handWorld`, suavizacao mais firme nas poses de jogo.
- 036: a bolinha, as raquetes e a bola branca saem das pecas estaticas (agora desenhadas por `play-props.ts`, em repouso sobre a mesa quando ninguem joga).

### Fora

Celular (039), placar, regras reais, som, torneios, convidar agentes ocupados com run.

## 4. Abordagem tecnica

- **Partida compartilhada:** `Matches` guarda jogadores, lado de cada um (fixo durante a partida), quem chegou e `liveAt`. A partida so comeca quando todos estao no lugar; o primeiro a chegar espera de frente para a mesa. Duas pessoas compartilham um sorteio de 30 a 90 s (`until` igual); um jogador solo usa o da propria rotina.
- **Relogio unico:** poses e props leem `time - liveAt` (com meia volta de diferenca para o segundo lado no ping-pong e na sinuca). Nada depende da taxa de quadros: a bolinha do ping-pong vai da mao de quem rebateu (capturada na rebatida) a mao de quem recebe, com um quique.
- **Convite:** quem sorteia "jogar" escolhe o jogo (`pickGame`), reserva o lugar, e para jogos de dupla chama um agente ocioso (rotina ativa, sem viagem de cadeia, fora de partida); ele larga o que fazia (libera o lugar da cozinha, levanta do cochilo) e vai ao jogo. Convidar conta como caminhante: sem convite quando o limite de 8 esta cheio.
- **Saida:** `leaveGame` e o unico ponto onde um jogador deixa a partida (nova atividade, run, desativacao, remocao, viagem de cadeia). Ping-pong e pebolim terminam para quem fica (`endPlay`: sorteia outra atividade na hora, sem repetir "jogar"); sinuca e videogame continuam com quem ficou. Esta fatia volta ao posto como na 028; a 039 troca o que acontece depois em `endRoutine`.
- **Sem repeticao:** o sorteio continua sem repetir a atividade anterior; a continuacao solo em sinuca/videogame e da propria partida, nao do sorteio.
- **Props:** `PlayProps` mantem uma malha de cada coisa e a reposiciona a cada quadro; fora de partida tudo repousa sobre a mesa. O pebolim reaproveita as barras estaticas da 036 e acrescenta barras deslizantes sob as maos.
- **Poses:** base do clipe (em pe ou sentado) mais rotacoes de poucos ossos; o ping-pong tem golpe de 0,45 s com recuo lento; a sinuca alterna turnos de 9 s (debruca, tres treinos, tacada, levanta).
- **Movimento reduzido:** relogio fixo (`STATIC_CLOCK`), jogadores em pose parada, bolinha em repouso.

## 5. Arquivos e areas afetadas

- Novos: `lib/office/play.ts` e `.test.ts`; `engine/play-poses.ts` e `.test.ts`; `engine/play-props.ts`; `engine/motion-system-play.test.ts`.
- Alterados (compartilhados com a 039): `engine/motion-system.ts`, `engine/person-rig.ts`, `engine/person-poses.ts`, `routine.ts` (e teste). Alterados (so desta fatia): `engine/engine.ts`, `activities.ts`, `engine/furniture.ts`, `public/CREDITS.md`, spec e plano.
- Nao tocados: API, banco, `.docs/ARCHITECTURE.md`, `.docs/BUSINESS.md`, outras specs.

## 6. Passos de implementacao

- [x] Passo 0: spec e plano em `implementing`; leitura de codigo, 036 e 037.
- [x] Passo 1: `play.ts` (jogos, escolha, `Matches`, relogio) e testes.
- [x] Passo 2: `routine.ts` (`play`, `inviteToPlay`, `endPlay`) e testes.
- [x] Passo 3: ganchos no `MotionSystem` (menu, convite, chegada, saida, relogio) e teste de integracao com rigs falsos.
- [x] Passo 4: `play-poses.ts`, ligacao na pessoa (`playClock`, `handWorld`) e testes de ritmo.
- [x] Passo 5: `play-props.ts`, ligacao no engine, retirada da bolinha/raquetes/bola branca estaticas.
- [x] Passo 6: QA (lint, tipos, testes, build) e QA no navegador nos tres niveis, medidas, finalizacao.

## 7. Riscos e mitigacao

- Conflito com a 039 em `motion-system.ts`/`person-rig.ts`: mudancas aditivas, logica em arquivos proprios, ponto unico `leaveGame`.
- Pose da pessoa atrasada em relacao ao relogio (suavizacao): suavizacao mais firme dentro do jogo, com entrada gradual; a bolinha usa a mao real.
- Reconstrucao do rig (qualidade): `playClock` copiado para o rig novo; a postura, a atividade e o objeto ja eram.
- Layout reconstruido: partidas e reservas zeradas em `setLayout`.
- Niveis de qualidade: validados nos tres (no baixo o instantaneo dobra por animar a cada dois quadros).

## 8. Plano de testes

`play.test.ts` (escolha, par, partida, saida, relogio), `routine.test.ts` (play, convite, fim), `play-poses.test.ts` (ritmo humano, golpe, turnos), `motion-system-play.test.ts` (CA1, CA2, CA3 com run/desativacao/remocao, CA5, CA7).

## 9. QA manual

Pagina temporaria (nao versionada, apagada) com `OfficeEngine`, `buildRobots` e `buildMotion` em porta propria do vite, quadros dirigidos a mao (o navegador em segundo plano nao roda `requestAnimationFrame` normalmente).

- Oito agentes, nivel alto: ping-pong (dois), pebolim (dois), videogame (dois no sofa) e sinuca (um) ao mesmo tempo; jogadores voltados um para o outro; raquete, barras, taco e controles nas maos; bolinha ida e volta com quique.
- Velocidade medida por quadro a 30, 60 e 144 quadros por segundo e nos tres niveis: mao em regime 0,3 a 0,6 m/s com pico de 0,7 na rebatida; cabeca ate 0,13 m/s; bolinha do ping-pong 3,4 m/s; pebolim 0,5 m/s. No nivel baixo o instantaneo dobra (animacao a cada dois quadros), a media e a mesma. Independente da taxa de quadros.
- Movimento reduzido: todos em pose parada (maos a menos de 0,03 m/s), bolinhas paradas.
- 30 agentes por 5 minutos de tempo simulado (medio e baixo): no maximo 8 caminhando, nenhum lugar repetido, ate 6 partidas simultaneas.
- Nao verificado: 60 quadros por segundo com 30 agentes em maquina real (segundo plano nao e confiavel); Chrome contra Edge; run no meio da partida no navegador (coberto so por teste de integracao).

## 10. Rollout e rollback

So front-end estatico, sem flag nem migracao. Rollback e reverter o commit.
