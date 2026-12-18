# Plano — Rotina do agente ocioso: comer e cochilar

> Spec: .specs/037-agents-office-idle-routine.md
> Status: done

## 1. Contexto

Fatia 2 de 4 do épico [036-agents-office-life-breakdown.md](./036-agents-office-life-breakdown.md). A 036 entregou cozinha, sala de jogos, pontos de atividade (`layout.activities`, `claimSpot`, `RouteGraph.activitySpots`). Hoje `appearanceOf` devolve "asleep" para tudo que não é run em andamento. Esta fatia cria a rotina do agente **ocioso** (ativo, sem run em andamento): comer na cozinha e cochilar na própria mesa. O frontend não tem API nem dados novos; tudo é cena 3D.

## 2. Objetivo e critérios de aceite

Mapa dos critérios para passos e testes:

- CA1 (alterna sem ficar parado): passos 2, 4; `routine.test.ts` (máquina de estados) e `motion-system` (QA manual).
- CA2 (dessincronizado, sem repetir): passo 2; `routine.test.ts` (semente por agente, nunca a mesma atividade seguida, sequências diferentes entre ids).
- CA3 (cozinha cheia): passos 2, 4; `routine.test.ts` (atividade indisponível sai do sorteio) e teste de ocupação com `claimSpot`.
- CA4 (inativo dorme e nunca entra no rodízio; reativado passa a revezar): passos 1, 3; `appearance.test.ts`, `motion.test.ts`, `robots.test.ts`.
- CA5 (run volta ao posto sem teletransporte e sem deixar lugar ou objeto): passos 4, 5; `routine.test.ts` (cancelar libera) e QA manual.
- CA6 (velocidade humana, pose coerente): passo 5; `person-poses.test.ts` mede a taxa angular máxima dos gestos (independente de quadros por segundo) e a QA no navegador mede a velocidade da mão.
- CA7 (`prefers-reduced-motion`): passos 4, 5; rotina congelada na atividade atual, pessoa posta no lugar, pose parada.

## 3. Escopo

### Dentro

- `appearanceOf`: ocioso ativo vira `idle`; inativo continua `asleep` com "Zzz".
- Módulo puro `lib/office/routine.ts`: registro de atividades (peso, duração 20 a 60 s), sorteio ponderado por semente por agente, sem repetir a mesma atividade, máquina de estados (`going`, `doing`), cancelamento.
- `MotionIntent.activity`: `"work" | "rotate" | "sleep"` (contrato extensível: a 038 acrescenta atividades ao registro, a 039 um novo valor).
- `MotionSystem`: ocupação das atividades da 036, destino no lugar da cozinha, limite de andarilhos de rotina, retorno ao posto quando chega um run, rotina congelada em movimento reduzido.
- Rig: postura sentada fora da mesa de trabalho (`posture`), atividade na pose (`activity`), poses de comer e de beber, prato e copo construídos no código na mão, "Zzz" também no cochilo.

### Fora

Jogar (038), celular (039), novas atividades, histórico e preferências, mudar telemetria. Comer é uma única parada (um lugar livre da cozinha, de preferência a mesa de refeição sentado, senão a bancada em pé); a geladeira não entra nesta fatia.

## 4. Abordagem técnica

- **Contrato:** a intenção de movimento ganha só `activity`. A atividade escolhida (comer, cochilar) é estado do `MotionSystem`, não da intenção, para a 038 e a 039 não precisarem reescrever.
- **Sorteio:** `mulberry32` semeado com hash FNV do id do agente. Duração de 20 a 60 s sorteada por atividade, contada a partir da chegada. Com só duas atividades e a regra de não repetir, a sequência alterna; a dessincronização vem do deslocamento inicial e das durações semeadas.
- **Cozinha cheia:** o lugar é reservado (`claimSpot`) ao sortear; sem lugar livre, "comer" sai do sorteio e o agente cochila (ou fica mais um tempo no cochilo).
- **Congestionamento:** no máximo 8 agentes caminhando por rotina ao mesmo tempo; os demais adiam a saída por alguns segundos.
- **Posturas:** `rig.posture` (`auto | sit | stand`); `auto` mantém a regra da mesa (`deskFactor`). Sentado na cozinha usa os mesmos deslocamentos de assento da mesa de trabalho.
- **Comer:** pose sentada (garfada: antebraço sobe devagar até a boca, pausa, desce; ciclo de 7 s) e em pé com copo (gole lento). Pose em função só do tempo, com suavização; teste limita a taxa angular. Prato e copo são geometrias do código posicionadas na mão a cada quadro.
- **Cochilar:** pose `sleep` existente, na mesa, com "Zzz" (o `SleepZzz` passa a ser ligado também pela rotina, a cada quadro).
- **Movimento reduzido:** a rotina fica congelada na atividade atual, o agente é posto no lugar sem caminhar, pose parada; ao chegar um run, volta ao posto sem caminhar.
- **Níveis de qualidade:** nenhum custo novo por nível; no baixo o prato e o copo continuam e os membros animam a cada dois quadros (validado).

## 5. Arquivos e áreas afetadas

- Novos: `apps/web/src/lib/office/routine.ts` e `.test.ts`.
- Alterados: `appearance.ts` (e teste), `robots.test.ts`, `motion.ts` (e teste), `engine/motion-system.ts`, `engine/engine.ts`, `engine/person-rig.ts`, `engine/person-poses.ts` (e testes), `pages/office-page.test.tsx`, `public/CREDITS.md` (se couber), spec e plano.
- Não tocados: API, banco, `.docs/ARCHITECTURE.md`, `.docs/BUSINESS.md`, outras specs.

## 6. Passos de implementação

- [x] Passo 0: spec e plano em `implementing`; leitura de código e docs.
- [x] Passo 1: `appearanceOf` (ocioso ativo `idle`, inativo `asleep`) e testes que fixavam o comportamento antigo.
- [x] Passo 2: `routine.ts` (registro, semente, sorteio, máquina de estados) e testes.
- [x] Passo 3: `MotionIntent.activity` em `buildMotion` e testes.
- [x] Passo 4: `MotionSystem` (ocupação, destino, heading, cancelamento, limite, movimento reduzido) e ligação do "Zzz".
- [x] Passo 5: rig (postura, atividade, poses de comer e beber, prato e copo) e testes de pose.
- [x] Passo 6: QA (lint, tipos, testes, build), verificação no navegador nos três níveis e medida de velocidade, finalização.

## 7. Riscos e mitigação

- Conflito com a regra de 18/12: agora vale só para inativo e para o cochilo; explícito nos testes.
- Reconstrução do rig (mudança de qualidade): atividade, postura e objeto são copiados para o rig novo.
- Layout reconstruído: lugares da cozinha mudam; a rotina e a ocupação são zeradas em `setLayout`.
- Altura do assento da cozinha diferente da mesa: verificada no navegador.
- Níveis de qualidade e quadros alternados: validados nos três níveis.

## 8. Plano de testes

Aparência (ativo, inativo, run terminado), construtor de movimento, sorteio (peso, repetição, semente, dessincronia), máquina de estados (chegada, tempo, cancelamento, cozinha cheia, congelada), taxa angular dos gestos de comer, `robots.test.ts` e `office-page.test.tsx` atualizados.

## 9. QA manual

Página de teste temporária (não versionada) com `OfficeEngine`: 6 agentes ociosos por alguns minutos, ativar e desativar, run no meio de refeição e de cochilo, três níveis de qualidade, velocidade da mão e da cabeça medida por quadro. Quadros por segundo com 30 agentes não são confiáveis em segundo plano.

## 10. Rollout e rollback

Só front-end estático, sem flag nem migração. Rollback é reverter o commit.

## 11. Resultado da QA manual (2026-12-18)

Página de teste temporária (apagada) com `OfficeEngine`, `buildRobots` e `buildMotion`, quadros dirigidos a 30 por segundo de tempo simulado (o navegador em segundo plano não roda `requestAnimationFrame`). Seis agentes ociosos, nível alto, médio e baixo, 30 agentes, movimento reduzido.

- Rodízio: os agentes alternam comer (mesa sentado com bocado na mão, bancada em pé com copo) e cochilar na mesa com "Zzz"; lugares da cozinha nunca repetidos; com 30 agentes no máximo 8 andam por rotina.
- Velocidade (sentado, em regime): mão 0,28 a 0,31 m/s no máximo ao comer e 0,26 a 0,28 ao beber; cabeça até 0,07 m/s; cochilo imóvel. No nível baixo a medida instantânea chega a 0,6 m/s por animar a cada dois quadros (média igual à do alto, sem piscar).
- Ajustes feitos por causa da medida: sentar-se no ritmo de 1 s (antes 0,3 s) e giro do corpo limitado a 2,5 rad/s, pois o giro ao chegar à cadeira passava de 2 m/s na cabeça.
- Run no meio da refeição: volta andando ao posto sem salto (2,2 m/s, a velocidade de caminhada), lugar liberado, sem prato na mão. Desativado na cozinha: volta andando e só então aparece o "Zzz". Reativado: volta a revezar.
- Movimento reduzido: aparecem sentados comendo ou dormindo, sem andar; run os põe na mesa sem andar.
- Não verificado: quadros por segundo com 30 agentes em máquina real; navegador Chrome versus Edge.
