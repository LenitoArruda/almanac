# Plano — Robôs que caminham e balão de raciocínio

> Spec: .specs/028-agents-office-motion.md
> Status: done

## 1. Contexto

Fatia 3 de 4 do épico "escritório 3D" ([mapa](./026-agents-live-office-breakdown.md)). A 027 deixou a cena com robôs parados nas mesas e pontos de extensão (`RobotRig.target`, `anchors.head`, `layout`). Esta fatia só consome a telemetria da 026 (`reason`, `action`, estado); sem mudança na API nem migration. Corre em paralelo com a 029 (linhas de encadeamento), por isso as mudanças ficam em arquivos novos e as edições nos arquivos compartilhados são mínimas.

## 2. Objetivo e critérios de aceite

Cada robô anda entre estações conforme o estado e mostra um balão com ação e motivo da etapa, respeitando `prefers-reduced-motion`.

| CA  | Onde é atendido                                                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| CA1 | `stations.ts` (`stationFor`, `settleStation`), `motion.ts`; testes `stations.test.ts`, `motion.test.ts`; QA manual 1                                |
| CA2 | idem (`awaiting_approval` → mesa do gerente; estado final volta à mesa e permanece); `appearance.test.ts`                                           |
| CA3 | `assignSpots` (vagas distintas, quem não cabe espera na mesa) e `routing.test.ts` (rotas amostradas contra mesas, cadeiras e móveis, 4 a 30 mesas)  |
| CA4 | `retarget` replaneja da posição atual (segue ou volta ao último nó); teste de continuidade (nenhum salto maior que velocidade × dt) e de rota única |
| CA5 | `speech.ts` (`bubbleOf`, `clip`, 72 caracteres, sem controle, só `reason`/`action`/categoria); `speech.test.ts`; `textContent` no DOM               |
| CA6 | `MotionSystem.forget` + `SpeechBubbles.remove` na remoção; desativado: `appearanceOf` → dormindo e vai para a mesa; testes `motion.test.ts`         |
| CA7 | `usePrefersReducedMotion` → `engine.setReducedMotion` (robôs na mesa, relógio das poses parado, sem pulso/flutuação); QA manual 5                   |
| CA8 | Estrutura barata (Dijkstra só ao mudar de destino, passo O(1) por robô, balões HTML com transform só se mudou). **Não verificado em hardware real** |

## 3. Escopo

### Dentro

- Estações (ferramentas, mesa do gerente) numa faixa de serviço atrás da primeira fileira; caminhada por corredores; balão; movimento reduzido; estado final permanente.

### Fora

- Linhas de encadeamento (029), texto gerado por modelo, edição do escritório, áudio. Colisão entre robôs que se cruzam em corredor (follow-up).

## 4. Abordagem técnica

Decisões (a proposta da spec foi implementada e registrada):

1. **Mapeamento estado → estação** (decisão aberta 1): `acting`, `observing` → ferramentas; `awaiting_approval` → mesa do gerente; todos os outros (ocioso, iniciando, planejando, percebendo, raciocinando, iterando, finais) → mesa própria. **O inativo dorme na própria mesa** (o texto de escopo cita um "lugar de descanso", mas o mapeamento diz mesa própria; não há cama). Agente desativado cujo último run terminou dorme (CA6).
2. **Estado final permanece até o próximo run** (decisão aberta 2): removido o decaimento de 2 min da 027 (`FINISHED_VISIBLE_MS`, `useNow` na página, parâmetro `now` de `buildRobots`/`appearanceOf`). Exceção: agente inativo sem run em andamento vai a "dormindo".
3. **Permanência entre passos:** um loop alterna `acting` e `reasoning` em menos de um segundo; voltar à mesa a cada iteração seria um vai e vem. O robô vai à estação na hora, mas só volta à mesa depois de 2,5 s querendo a mesa se o run segue em andamento (`midRun`); run terminado, ocioso ou desativado volta na hora.
4. **Estações fora de `layout.stations`:** o motor indexa `stations` por mesa e desenha uma mesa e uma tela por item. Ferramentas e gerente ficam em `layout.service` (`StationKind` ampliado). A faixa aumenta `bounds.minZ`; vagas de cada estação cobrem todos os agentes (até 4 fileiras); quem não tem vaga espera na mesa.
5. **Caminhada por corredores** (`routing.ts`): grafo com corredores verticais entre colunas de mesas (x = ±2,3 do centro da mesa), faixas horizontais entre fileiras e a faixa em frente à estação; a cadeira sai de lado para o corredor; **assentos nunca são atravessados** (a primeira versão do teste pegou um atalho por uma cadeira). Menor caminho (Dijkstra, ~250 nós). Replanejar a partir do meio da aresta escolhe o menor entre seguir ao próximo nó ou voltar ao último: sem teletransporte nem trajetos acumulados. Depois de reconstruir o escritório (capacidade muda) os robôs reentram na rede pelo nó mais barato. Velocidade 5 unidades/s: a viagem mais longa de 30 mesas (~52) leva ~10 s; mais lento deixaria o robô sempre atrasado em relação ao loop.
6. **Movimento reduzido:** robôs ficam na mesa (nenhuma caminhada), relógio das poses parado, sem pulso de brilho, flutuação do ícone, pulso do anel e animação de entrada; o estado muda por ícone, rótulo e balão. Escolhi não teletransportar os robôs para as estações (mudança brusca de lugar não é "sem caminhada" e desorienta).
7. **Balão** (`speech.ts` + `engine/speech-bubble.ts`): HTML na camada de rótulos (texto nítido, quebra de linha), `textContent`, nunca marcação. Ação (principal) e motivo (secundário), 72 caracteres, sem caracteres de controle; sem texto cai numa frase do estado ("Thinking…"). Aguardando aprovação mostra "Waiting for approval" + a ação. Estado final: resultado curto e apagado ("Goal achieved", "Blocked by a guardrail (categoria)"); ocioso/dormindo/desativado: nenhum, com fade. Dados vêm de `buildMotion(rows)`, canal **separado** de `RobotModel` (o `diffRobots` só olha nome e estado e perderia uma ação nova no mesmo estado).
8. **Motor:** `RobotRig` ganha `steered`, `heading`, `moving`, `reduced`, `deskFactor` (mão do motion system; mesa/anel/placa/volume de clique acompanham o robô longe da mesa) e uma pose de caminhada misturada às juntas. Aparência (rosto, ícone) segue o estado durante a caminhada.

**Biblioteca:** nenhuma. Os ativos novos (bancada, racks, mesa do gerente) são procedurais.

## 5. Arquivos e áreas afetadas

Novos: `lib/office/{stations,routing,speech,motion}.ts` (+ testes), `lib/office/engine/{motion-system,speech-bubble,station-furniture}.ts`, `hooks/reduced-motion.ts`.
Alterados (mínimo): `layout.ts` (`service`, `SEAT_OFFSET`, bounds), `appearance.ts`, `robots.ts`, `engine/{engine,robot-rig,furniture}.ts`, `components/office/office-canvas.tsx`, `pages/office-page.tsx`, testes de `appearance`/`robots`; docs (ARCHITECTURE, BUSINESS, QA), spec 028 e `.specs/README.md`.

## 6. Passos de implementação

- [x] 1. Estações, vagas e faixa de serviço puras (`stations.ts`, `layout.service`)
- [x] 2. Grafo de corredores, replanejamento e passo (`routing.ts`)
- [x] 3. Balão puro (`speech.ts`) e canal `buildMotion`
- [x] 4. Estado final permanente (`appearanceOf`, página)
- [x] 5. Rig: caminhada, direção, movimento reduzido
- [x] 6. `MotionSystem`, balões HTML, mobiliário das estações, ligação no motor e no canvas
- [x] 7. Testes, docs, QA completo

## 7. Riscos e mitigação

- 30 robôs andando: custo por quadro baixo (ver CA8); medição real fica para o QA manual.
- Robôs que se cruzam num corredor ou passam por uma vaga ocupada na mesma coluna se sobrepõem por instantes (só a chegada é garantida distinta). Follow-up: deslocamento lateral por robô.
- O robô é "sentado" (pernas dobradas): ao andar desliza com balanço de braços e quique. Follow-up: pernas que andam.

## 8. Plano de testes

Vitest: `stations.test.ts`, `routing.test.ts` (obstáculos em 4, 9, 17 e 30 mesas), `speech.test.ts`, `motion.test.ts`, `appearance.test.ts`/`robots.test.ts` atualizados. O canvas não tem teste automatizado.

## 9. QA manual

Ver [QA.md](../.docs/QA.md) (spec 028).

## 10. Rollout e rollback

Só front-end; reverter os commits desta spec restaura a 027. Sem migration.
