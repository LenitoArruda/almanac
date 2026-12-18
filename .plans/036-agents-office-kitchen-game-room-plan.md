# Plano — Cozinha e sala de jogos no escritório 3D

> Spec: .specs/036-agents-office-kitchen-game-room.md
> Status: done

## 1. Contexto

Fatia 1 de 4 do épico [036-agents-office-life-breakdown.md](./036-agents-office-life-breakdown.md). O escritório 3D (specs 027, 028, 031) tem mesas, estação de ferramentas, gerente e uma área de descanso (faixa de pontos em pé, sofás, copa). Esta fatia entrega **cozinha** e **sala de jogos** com **pontos de atividade** alcançáveis pelo roteamento. Quem usa os ambientes vem nas specs 037 a 039. O frontend não tem API nem dados novos: só a cena 3D.

## 2. Objetivo e critérios de aceite

Mapa dos critérios para passos e testes:

- CA1 (ambientes reconhecíveis, sem cobrir mesas): passos 2, 4, 5; teste de sobreposição e de zonas em `scene-plan.test.ts`; QA manual visual.
- CA2 (1, 10 e 30 agentes sem sobreposição): passo 3; testes de contrato do layout (`layout-contract.test.ts` segue verde) e de sobreposição de 1 a 30 agentes em `activities.test.ts` e `scene-plan.test.ts`.
- CA3 (caminho sem atravessar móveis, sem beco): passo 3; `routing.test.ts` e `activities.test.ts` (rota de cada mesa a cada ponto e de volta).
- CA4 (capacidade e lugar único): passo 1; `activities.test.ts` (`claimSpot`).
- CA5 (60 fps nos níveis médio e baixo, peso): passos 4 e 5 (peças mescladas, objetos pequenos só nos níveis altos); teste de peso do kit (verificado). **60 fps com 30 agentes NÃO foi medido** (navegador em segundo plano, sem hardware real): fica como pendência de QA em máquina real.
- CA6 (licença registrada): passo 6; teste de créditos em `credits.test.ts`.
- CA7 (reduced motion): passo 5; TV entra em `ambient.screens` (parada com reduced motion), bolinha é estática; teste em `engine/furniture.test.ts`.

## 3. Escopo

### Dentro

- Módulo puro `lib/office/activities.ts`: salas, pontos de atividade (tipo, sala, postura, capacidade, lugares com posição e olhar), peças, malha de corredores e `claimSpot`/`releaseSpots`.
- `layout.ts` expõe `layout.activities` e o fundo do escritório cresce (só `maxZ`); a faixa de móveis da área de descanso (sofás e copa) vira a faixa das duas salas.
- Roteamento: a malha de rotas da 028 ganha os corredores das salas e os nós dos lugares (`graph.activitySpots`); lugares sentados são só destino, como as cadeiras das mesas.
- Cena: móveis do kit Kenney onde existem; mesa de ping-pong, pebolim, sinuca, tela da TV e objetos pequenos construídos no código; pisos próprios, placas no piso, luz de cada sala.

### Fora

Pessoas usando os ambientes (037, 038), celular (039), som, física de bolinha, placar, mudar mesas, telemetria ou painel.

## 4. Abordagem técnica

- **Posição (decisão aberta 1 da spec):** cozinha à direita e sala de jogos à esquerda da faixa em frente à área de descanso, com larguras fixas (6,6 m e 5,5 m) que cabem no escritório mais estreito (12,9 m). Em escritórios largos sobra um miolo que mantém o lounge de sofás da 031. As pessoas em descanso (lugares em pé da 031) continuam como estavam.
- **Modelos (decisão aberta 2):** kit onde existir (geladeira, balcão, pia, fogão elétrico, mesa, cadeiras, sofá, TV com armário, plantas, estantes) e peças construídas no código para ping-pong, pebolim, sinuca, tela da TV, bolinha, pratos, copos. Nenhum download; só `table` e `kitchenStoveElectric` (já no repositório) entram na lista carregada.
- **Contrato:** os pontos de atividade não são `StationKind` nem desejo de estação; `stationFor` não muda. O contrato congelado de 028 (mesas, ferramentas, gerente, `laneZ`, limites) segue idêntico; só `bounds.maxZ` cresce.
- **Lugares:** cada ponto tem lugares com `x`, `z`, `facing` (rad, `atan2(dx,dz)`) e `posture` (`stand` ou `sit`); `together` marca os jogos de dupla (todos os lugares jogam juntos). `claimSpot` entrega o lugar já seu, o primeiro livre, ou `null` quando cheio.
- **Rotas:** uma coluna de entrada (espinha) em cada sala, pendurada nas colunas de lugares de descanso, e corredores internos que passam a pelo menos 0,4 m dos móveis (raio de uma pessoa); lugares em pé ficam sobre corredores e sentados ligam por um nó de aproximação.
- **Qualidade:** mesas, tela e móveis no nível 1; pecinhas (prato, copo, bolinha, bolas de sinuca, controle) a partir do nível 2 ou 3, como a decoração da 031. Tudo mescla por material.

## 5. Arquivos e áreas afetadas

- Novos: `apps/web/src/lib/office/activities.ts` e `.test.ts`, `apps/web/src/lib/office/credits.test.ts`.
- Também alterado: `engine/camera-rig.ts` (a câmera centra no meio do piso, pois o escritório ficou mais fundo na frente).
- Alterados: `lib/office/layout.ts`, `stations.ts`, `routing.ts`, `scene-plan.ts` (e testes), `engine/furniture.ts`, `engine/office-materials.ts`, `engine/textures.ts` e seus testes, `public/CREDITS.md`, spec e plano.
- Não tocados: API, banco, `.docs/ARCHITECTURE.md` e `BUSINESS.md` (o orquestrador registra na integração).

## 6. Passos de implementação

- [x] Passo 0: spec e plano em `implementing`; leitura de código e docs.
- [x] Passo 1: `activities.ts` (geometria das salas, pontos, malha, ocupação) e testes.
- [x] Passo 2: `layout.ts`/`stations.ts` (maxZ, `layout.activities`); contrato de 028 verde.
- [x] Passo 3: `routing.ts` com a malha das salas; testes de rota de todas as mesas a todos os pontos e de ausência de colisão.
- [x] Passo 4: `scene-plan.ts` com peças, pisos, zonas e placas das salas; testes de sobreposição de 1 a 30 agentes.
- [x] Passo 5: engine (`furniture.ts`, materiais, texturas): peças construídas no código, TV acesa, pisos, placas, luz.
- [x] Passo 6: `CREDITS.md`, QA completo, verificação visual no navegador (três distâncias, três qualidades, tema claro e escuro) e finalização.

## 7. Riscos e mitigação

- Escritório mais fundo com a câmera mais longe: a distância de enquadramento agora é achada projetando os cantos do piso e do fundo da parede (`engine/camera-rig.ts`), com teste de 1 a 30 agentes em três proporções de tela.
- Corredores apertados: testes de colisão (raio 0,4) para cada rota; folgas mínimas desenhadas nas constantes.
- Peso e custo: peças mescladas por material, kit sem novos pacotes, pecinhas só nos níveis altos.

## 8. Plano de testes

Contrato do layout (1 a 30 agentes), sobreposição de peças e limites, rotas de toda mesa a todo ponto e de volta, capacidade e ocupação, peso do kit, créditos, reduced motion (TV parada), construção e descarte da mobília nos três níveis com e sem kit.

## 9. QA manual

Feito em 2026-12-18 numa página de teste temporária (apagada) com o `OfficeEngine`: 4, 6 e 30 agentes; níveis alto, médio e baixo; tema claro e escuro; três distâncias de câmera. Resultado: as duas salas aparecem com piso, placa no piso e mobília distintos; no nível baixo somem só pratos, copos, bola, bolas de sinuca e controle; TV acesa com imagem; sem erros no console. Quadros por segundo não foram medidos (navegador em segundo plano).

Ver as salas em três distâncias de câmera, nos três níveis de qualidade e nos temas claro e escuro, com 4 e 30 agentes, em página de teste temporária que instancia o `OfficeEngine`.

## 10. Rollout e rollback

Só front-end estático, sem flag nem migração. Rollback é reverter o commit.
