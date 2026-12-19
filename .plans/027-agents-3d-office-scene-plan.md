# Plano — Escritório 3D dos agentes em tela cheia e painel de detalhes

> Spec: .specs/027-agents-3d-office-scene.md
> Status: done

## 1. Contexto

Fatia 2 de 4 do épico "escritório 3D" ([mapa](./026-agents-live-office-breakdown.md)). A spec 026 já entrega a telemetria por WebSocket e a página `/live` (lista): `lib/telemetry-socket.ts`, `lib/live-agents.ts` (reducer puro), `hooks/live-agents.ts` (`useLiveAgents`: snapshot, reconexão, ressincronização), `components/live/*`. Esta fatia **consome** esse estado e adiciona a cena e o painel; não há mudança na API. As fatias 028 (caminhada, balão, estações) e 029 (linhas de encadeamento) estendem a cena, então ela deixa pontos de extensão explícitos.

Confirmado no código: `AgentRow = { agent, run, activeCount }`; `RunLive` traz estado, motivo, ação, observação, iteração, origem; a API persiste `transitions`, objetivo, tokens e saída do run **durante** a execução (`agent-runs.repository.ts`, `SET transitions`), então o painel pode buscar o histórico do run (`useAgentRuns`) e rebuscá-lo quando o `seq` do run exibido muda. `RoomEnvironment`, `EffectComposer`, `GTAOPass`, `UnrealBloomPass`, `OutputPass` e `RoundedBoxGeometry` existem em `three@0.187.0` (`examples/jsm`).

## 2. Objetivo e critérios de aceite

Página `/office` em tela cheia, fora do `AppShell`, com escritório 3D visto de cima, um robô e uma mesa por agente, estado por aparência, painel de detalhes ao clicar, níveis de qualidade e alternativa sem WebGL. Mapa critério → passo/teste:

| CA   | Onde é atendido                                                                                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------- |
| CA1  | passos 2, 5, 8; teste `robots.test.ts` (N robôs, N mesas), QA manual 1/10/30                                                            |
| CA2  | passo 3; teste `appearance.test.ts` (15 aparências, pose e glifo únicos, não só cor)                                                    |
| CA3  | passos 4, 5; modelo derivado a cada render de `rows` (atualização imediata), teste `office-page.test.tsx` (troca de estado ao vivo)     |
| CA4  | passos 2, 4; testes `robots.test.ts` (diff entra/sai/renomeia/desativa) e `layout.test.ts` (mesa livre estável)                         |
| CA5  | passo 6 (câmera: zoom, pan, foco com tween, inclinação fixa); QA manual                                                                 |
| CA6  | passos 7, 8; teste `agent-detail-panel.test.tsx` e `office-page.test.tsx` (troca de conteúdo, Esc, clique fora)                         |
| CA7  | passo 8; teste `office-page.test.tsx` (agente removido fecha o painel e avisa)                                                          |
| CA8  | passo 8; teste `office-page.test.tsx` (sem WebGL: aviso, lista ao vivo, painel pelo teclado)                                            |
| CA9  | passo 8; testes de vazio (ação "New agent") e erro ("Try again")                                                                        |
| CA10 | passos 6, 7; cena lê o tema, painel usa os tokens do console; QA manual nos dois temas                                                  |
| CA11 | passos 5, 6; geometria estática mesclada, materiais e geometrias compartilhados, níveis e degradação acima de 30; medição manual de FPS |
| CA12 | passo 9; rota com `lazy`, canvas em `import()` dinâmico; teste de que `three` não é importado fora de `/office` + evidência do build    |
| CA13 | passo 5; teste `quality.test.ts` (detecção e persistência); troca em tempo real sem remontar                                            |
| CA14 | passo 10; `apps/web/public/CREDITS.md`                                                                                                  |

## 3. Escopo

### Dentro

- Rota `/office` (tela cheia) com saída para o console e item "Office 3D" no menu.
- Cena Three.js (diretamente, sem camada React), robôs procedurais, mesas, ambiente, iluminação, sombras, PBR, pós-processamento (GTAO + bloom), três níveis de qualidade.
- Camada de dados pura e testada (layout, aparência, modelo de robôs e diff, qualidade).
- Painel de detalhes (reusado na cena e na lista alternativa), alternativa sem WebGL, estados vazio e erro.
- Créditos e documentação (ARCHITECTURE, QA, BUSINESS quando afetado).

### Fora

- Caminhada, balão de fala (028); linhas de encadeamento (029); operar agentes pela cena; reposicionar mesas; áudio e VR; meta de FPS acima de 30 agentes. Nenhuma mudança na API.

## 4. Abordagem técnica

**Decisão aberta 1 (direção de arte e peso): tudo procedural, estilo "brinquedo" estilizado com materiais PBR; 0 MB de ativos baixados** (muito abaixo da proposta de 25 MB). Justificativa:

- O estado precisa mudar **pose, rosto e glifo** de cada robô em tempo real; um robô procedural expõe as juntas (cabeça, braços, antena, rosto) para isso, sem depender de rig e animações de um pacote de terceiros.
- Um estilo único e coeso é garantido por construção (mesmos materiais, mesma paleta); misturar pacotes de fontes diferentes é o risco apontado na spec.
- Licença: nenhum ativo de terceiros a verificar, nenhum arquivo baixado (baixar arquivos exige permissão explícita do usuário, que um subagente em segundo plano não tem). A qualidade vem de iluminação (luz direcional com sombras suaves + ambiente por imagem — `RoomEnvironment` do próprio Three.js, MIT), materiais físicos (clearcoat, metalness, roughness), oclusão ambiente (GTAO) e brilho (bloom) nos elementos ativos.
- Se mais tarde o usuário quiser modelos CC0 (por exemplo Kenney ou Quaternius), o ponto de troca é `lib/office/engine/robot-rig.ts` e `furniture.ts`; `CREDITS.md` já tem a tabela para isso.

**Biblioteca:** `three@0.187.0` (dependência) e `@types/three@0.187.0` (dev). Three.js é exigência do usuário; é agnóstico de framework (sem peer de React), então não há conflito com React 19 nem com Vite 8 (verificado na instalação e no build). **Não** uso `@react-three/fiber`: a cena é dirigida por um laço imperativo com diff de modelo, sem reconciliar React por quadro, e evita duas dependências a mais (fiber + drei).

**Três camadas** (o Vitest nunca importa `three`):

1. **Modelo puro** (`lib/office/`): `layout.ts` (mesas em grade por "degraus" de capacidade, atribuição estável de mesas), `appearance.ts` (estado → cor, glifo, pose, rosto, rótulo; 15 aparências), `robots.ts` (`buildRobots(rows, now)` e `diffRobots`), `quality.ts` (níveis, predefinições, detecção por heurística, persistência, degradação por quantidade), `webgl.ts` (detecção, mockável).
2. **Motor imperativo** (`lib/office/engine/`): `OfficeEngine` dona do renderer; `update(robots)` aplica o diff; `setQuality()` troca pixel ratio, sombras e passes **no lugar**; `setTheme()`; câmera própria (inclinação fixa, zoom, pan, foco com tween); picking por `Raycaster`; rótulos de nome em HTML projetado; geometria estática mesclada por material; geometrias e materiais compartilhados; `dispose()` completo.
3. **React** (`components/office/`, `pages/office-page.tsx`): página, canvas (carregado com `import()`), painel de detalhes, barra, seletor de qualidade.

**Pontos de extensão para 028/029** (sem implementá-los): `Station`/`StationKind` em `layout.ts` (hoje só `desk`; 028 acrescenta ferramentas, mesa do gerente e cama); `RobotRig.root` é movido por um `home`/`target` com interpolação (028 troca o alvo); `RobotRig.anchors.head` (ponto do balão) e `engine.layers.overlay` (balões e linhas, `Group` vazio, com projeção para DOM); `engine.addFrameHook(fn)` para animações extras (pulso das linhas); `engine.robotPosition(id)` para ligar dois agentes.

**Dados:** `useLiveAgents` reaproveitado sem alteração. O painel usa `useAgent(id)` (configuração) e `useAgentRuns(id)` (objetivo, transições, tokens, resultado), rebuscados (com debounce) quando o `seq` do run exibido muda ou o agente é atualizado. Estados terminais (atingido, falhou…) aparecem na cena por 2 minutos e depois o robô volta ao "ocioso" (a lista 026 e o painel continuam mostrando o último run); isso evita uma cena cheia de robôs "falhou" de ontem.

**Mais de 30 agentes (decisão aberta 2):** o escritório cresce e o nível efetivo cai um degrau (sombras desligadas acima de 60) em vez de travar; sem meta de FPS.

**"Tela cheia" (decisão aberta 3):** cena ocupa a janela; botão opcional da Fullscreen API. **Resultado (decisão aberta 4):** trecho de 400 caracteres com link para o Run history do agente.

## 5. Arquivos e áreas afetadas

Novos: `apps/web/src/lib/office/{layout,appearance,robots,quality,webgl}.ts` (+ testes), `lib/office/engine/*`, `components/office/*`, `pages/office-page.tsx` (+ teste), `public/CREDITS.md`, este plano. Alterados: `routes.tsx` (rota `lazy`), `components/layout/app-shell.tsx` (item de menu), `components/live/live-agent-row.tsx` (botão opcional "Details"), `apps/web/package.json` e `bun.lock`, docs (`ARCHITECTURE`, `QA`, `BUSINESS` se couber), `.specs/027…` e `.specs/README.md` (status).

## 6. Passos de implementação

- [x] 1. Instalar `three` e `@types/three`; plano; status `implementing`.
- [x] 2. `layout.ts` + testes.
- [x] 3. `appearance.ts` + testes.
- [x] 4. `robots.ts`, `quality.ts`, `webgl.ts` + testes.
- [x] 5. Motor: materiais, glifos, mobiliário, robô, câmera, rótulos, pós-processamento, laço.
- [x] 6. Câmera e interação (zoom, pan, foco, pick).
- [x] 7. Painel de detalhes + testes.
- [x] 8. Página `/office`, rota, menu, lista alternativa, vazio/erro + testes.
- [x] 9. Carregamento sob demanda (teste e verificação do build).
- [x] 10. `CREDITS.md`, docs, QA completo, QA no navegador, status `done`.

## 7. Riscos e mitigação

- **Desempenho (60 fps, 30 agentes):** geometria estática mesclada, materiais compartilhados, nível baixo sem sombras nem pós-processamento, degradação adaptativa (queda de nível no modo automático se o FPS médio ficar baixo).
- **Perda de contexto WebGL:** o motor avisa e a página cai para a lista alternativa.
- **Vazamento em demo de 2 min:** `dispose()` de geometrias, materiais e texturas na saída de robôs e no desmonte; laço pausado com a aba oculta.
- **Canvas sem teste automatizado:** camada de dados testada à parte; canvas verificado no navegador real (o que não for verificado fica registrado).
- **Sem acesso a GPU real no QA:** medição de FPS pode ser só em renderização por software; registrado no relatório.

## 8. Plano de testes

Vitest + Testing Library: layout (capacidade, estabilidade), aparência (todas as aparências, únicas por pose e glifo), modelo (um robô por agente, diff, decaimento de terminais), qualidade (detecção, persistência, degradação), painel (campos, ao vivo, truncamento), página (cena simulada: seleção, troca, Esc, clique fora, remoção; sem WebGL; vazio; erro), carga sob demanda (`three` não importado em `/agents`). `bun run lint`, `types:check`, `test`, `build`, `test:e2e`, `evals`.

## 9. QA manual

Abrir `/office` com 1, 10 e 30 agentes; executar por todas as origens e ver a troca de aparência; criar e remover agentes; zoom, pan, foco e painel; temas claro e escuro; níveis de qualidade; FPS (`?fps=1`); navegador sem WebGL (flag do Chrome).

## 10. Rollout e rollback

Sem migração nem flag: rota nova e dependência nova. Rollback: reverter os commits (a rota some; o resto do console não depende da cena).
