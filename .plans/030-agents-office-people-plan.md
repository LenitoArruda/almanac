# Plano — Pessoas no escritório 3D

> Spec: .specs/030-agents-office-people.md
> Status: done

## 1. Contexto

Fatia 1 de 6 do épico "escritório 3D, rodada 2" ([mapa](./030-agents-office-v2-breakdown.md)). As specs 027-029 entregam a cena (`apps/web/src/lib/office`), os movimentos e as linhas de encadeamento; hoje cada agente é um robô de código (`engine/robot-rig.ts`). Esta fatia troca o robô por uma pessoa, mantendo os pontos de extensão que a 028 e a 029 usam: `rig.target`, `rig.anchors.head`, `engine.robotPosition(id)`, `motion-system` (`root.position`, `heading`, `moving`, `deskFactor`), `speech-bubble` e `chain-lines`. Em paralelo, a 031 mexe no ambiente (`furniture.ts`, `station-furniture.ts`, `materials.ts`, `layout.ts`); por isso as edições em arquivos compartilhados foram mínimas.

Confirmado nos arquivos baixados pelo orquestrador (pastas de `apps/web/public/office/people/`, todos CC0 de Quaternius):

- **2 corpos** de proporção "superhero" (1 mulher, 1 homem), em roupa íntima, com 65 ossos; os cabelos/barba são malhas "rigged to head bone" com o mesmo esqueleto (mesmos nomes de ossos); a textura de pele existe em duas variantes por corpo (clara e escura).
- **43 clipes** num esqueleto de 65 ossos com os mesmos nomes. **Não há clipe de digitar nem de dormir.** O pelve nos clipes sentados fica 0,33 atrás e 0,34 mais baixo que em pé.
- O peso original era 20 MB (PNG de 1024 px, normal maps, roughness, 43 clipes, malhas com 4 a 5 conjuntos de UV e 3 de cor por vértice).

## 2. Objetivo e critérios de aceite

Cada agente aparece como uma pessoa com aparência própria e estável, executando os estados, caminhadas e balões que o robô executava.

| CA  | Onde é atendido                                                                                                                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CA1 | passos 2, 4, 6; `people.test.ts` (homens e mulheres em qualquer equipe de 4 ou mais), `robots.test.ts`; QA manual (nenhum robô na cena, uma pessoa por mesa)                                                            |
| CA2 | passos 2, 3; `people.test.ts` (determinístico por id, 30 ids sem repetição, pares "iguais à primeira vista" < 2%); QA manual com 12 e 30 agentes                                                                        |
| CA3 | passo 5; `person-poses.test.ts` (pose e clipe por estado, nenhum par de poses idêntico, digitar/dormir/celebrar), `person-rig.test.ts`; QA manual por estado                                                            |
| CA4 | passos 5, 6; `person-poses.test.ts` (`gaitFor`), `person-rig.test.ts` (andar e parar); QA manual (caminhada com o pé acompanhando o chão, balão, nome e glifo acompanhando a cabeça)                                    |
| CA5 | passo 6 (`pickMesh` com `userData.robotId` mantido), `person-rig.test.ts`; QA manual                                                                                                                                    |
| CA6 | passos 4, 6; `person-assets.test.ts` (falha vira estado, nunca exceção; carrega uma vez), `person-rig.test.ts` (substituto, pessoa aparece quando chega); QA manual com rede com falha e rede lenta                     |
| CA7 | passos 3, 6; quadro de custo de CPU por nível medido na cena com 30 agentes (ver "QA manual"); níveis do `quality.ts` aplicados (detalhe 1: sem jaqueta, sapatos, olhos e sobrancelhas, animação em metade dos quadros) |
| CA8 | passo 5; `person-rig.test.ts` (movimento reduzido mantém a pose parada); QA manual                                                                                                                                      |
| CA9 | passo 7; `apps/web/public/CREDITS.md` (autor, fonte, licença e uso de cada arquivo)                                                                                                                                     |

## 3. Escopo

### Dentro

Ativos otimizados, carregador sob demanda com fallback, derivação do estilo por id, roupas por região de ossos, rig com clipes e poses compostas, testes, `CREDITS.md`.

### Fora

Editor de aparência, rosto/fala, multidão, persistência da aparência, mudanças no ambiente (031), no prompt (032), na caminhada de encadeamento (034) e nos "Zzz" (035). Roupas reais de outros pacotes.

## 4. Abordagem técnica e decisões

1. **Pacote:** só Quaternius (Universal Base Characters + Universal Animation Library), mesmo autor, mesmo esqueleto, CC0. Nenhuma dependência nova: `GLTFLoader` e `SkeletonUtils.clone` vêm de `three/addons` (0.187).
2. **Peso (teto da 030: ~12 MB; fica ~2,6 MB).** Script de uma vez (fora do repositório) reescreve cada glTF em GLB compacto: só `POSITION`, `NORMAL`, `TEXCOORD_0`, `JOINTS_0`, `WEIGHTS_0`; sem materiais nem texturas embutidas; no arquivo de animações, só 8 clipes (Idle, Idle talking, Walk, Jog, Sitting idle, Sitting talking, Interact, Dance), sem escala nem translação de ossos (só do pelve), sem malha. Texturas viram JPEG (pele 1024 px, cabelo 512 px, olhos PNG 256 px) e normal maps/roughness saem. Sobram 2,6 MB para a 031 (25 MB no total).
3. **Variedade com 2 corpos.** `lib/office/people.ts` deriva do id (FNV-1a + mulberry32, ordem fixa de sorteios) gênero, tom de pele (2 mapas × 3 tons por multiplicador), penteado (5, mais barba para homens), cor do cabelo (10), óculos, blusa (curta/longa, 12 cores), jaqueta aberta/fechada opcional, calça/bermuda (7 cores), sapato (5 cores) e altura (±6%). Em equipes de 4 ou mais com um só gênero sorteado, a pessoa de menor hash do id troca de gênero (CA1); em todos os outros casos o estilo depende só do id.
4. **Roupa.** Os pacotes não têm roupa. Cada peça (`engine/person-shells.ts`) é uma casca da malha do corpo: um vértice pertence à peça quando >= 55% do seu peso de pele está nos ossos dela (blusa: tronco, clavículas, braços; calça: pelve, coxas, canelas; sapato: pés; jaqueta: tronco e braços, aberta deixa uma faixa na frente), empurrada ao longo das normais (0,7 a 1,7 cm, para as camadas não brigarem) e com o mesmo esqueleto, então se move com o corpo de graça. As peças de cada pessoa viram **uma** malha com cor por vértice; cabelo e barba, outra. Corpo, roupa, cabelo, olhos e sobrancelhas: 5 chamadas por pessoa (3 no detalhe baixo). Cascas e cabelos mesclados ficam em cache no `PersonKit`.
5. **Poses.** Cada pose é um clipe base (sentado/em pé/andando) mais rotações em poucos ossos (`person-poses.ts`), dadas nos eixos da figura e convertidas para o osso por `P^-1 F D F^-1 P q`, o que dispensa conhecer os eixos locais. Digitar: antebraços à frente e mãos tremendo; dormir: tronco e cabeça caídos sobre `Sitting_Idle` a 25% da velocidade; os demais estados reaproveitam `Sitting_Talking`, `Idle_Talking`, `Interact` e `Dance`. As rotações voltam ao valor do clipe a cada quadro (o mixer só reescreve trilhas que mudam) e suavizam por amortecimento, como o robô. Sentado sobre o assento é um deslocamento da figura (o pelve do clipe fica atrás e baixo).
6. **Caminhada.** `WALK_SPEED` da 028 (5 u/s, teto de 11 s na viagem mais longa) não muda. Acima de 2,4 u/s no tamanho da pessoa o clipe é `Jog_Fwd_Loop`; abaixo, `Walk_Loop`; a velocidade de reprodução é a velocidade real medida / a do clipe, para o pé acompanhar o chão (CA4).
7. **Tamanho.** As pessoas têm ~1,86 (mulher) e ~1,98 (homem) unidades, um pouco acima do natural, para aparecerem acima do monitor na câmera da cena.
8. **Carregamento e falha (CA6).** `PersonAssets` (no chunk do escritório) carrega corpos e clipes (obrigatórios) e cabelos/texturas (melhor esforço); a promessa nunca rejeita, falha é o estado `failed`. Enquanto isso, ou se falhar, cada `PersonRig` mostra um substituto (cápsula e esfera com a cor da blusa e da pele) que continua clicável e com âncora da cabeça; quando os arquivos chegam, o rig vira a pessoa no quadro seguinte.
9. **Pontos de extensão mantidos.** `PersonRig` expõe o mesmo contrato do robô (`root`, `anchors.head`, `pickMesh` com `userData.robotId`, `home`, `target`, `steered`, `heading`, `moving`, `reduced`, `deskFactor`, `model`, `apply`, `headWorld`, `despawn`, `onGone`, `update`, `dispose`). `anchors.head` agora segue o osso da cabeça. `RobotModel`/`buildRobots` mantêm o nome (outros arquivos e specs dependem dele) e ganham o campo `person`.

## 5. Arquivos e áreas afetadas

Novos: `lib/office/people.ts` (+ teste), `lib/office/engine/person-{assets,poses,rig,shells}.ts` (+ testes). Alterados: `robots.ts` (+ teste), `engine/engine.ts` (kit, carga, troca de classe), `engine/motion-system.ts` e `engine/speech-bubble.ts` (só o tipo), `public/CREDITS.md`, `public/office/people/*`. Removido: `engine/robot-rig.ts`. Não tocados: `furniture.ts`, `station-furniture.ts`, `materials.ts`, `layout.ts`, `routing.ts`.

## 6. Passos de implementação

- [x] 1. Otimizar os ativos (GLB compactos, JPEG, 8 clipes) e remover o que sobra.
- [x] 2. `people.ts`: estilo por id, mistura de gêneros, testes.
- [x] 3. `person-shells.ts`: cascas por região de ossos, mescla com cor por vértice, testes.
- [x] 4. `person-assets.ts`: carregamento sob demanda e estados, testes com loader simulado.
- [x] 5. `person-poses.ts` e `person-rig.ts`: clipes, poses compostas, caminhada, sentar, movimento reduzido, níveis de qualidade, testes.
- [x] 6. Ligar no motor (`PersonKit`/`PersonRig`/`PersonAssets`), manter contratos, `RobotModel.person`.
- [x] 7. `CREDITS.md`, spec e README.
- [x] 8. QA: lint, tipos, testes, build, QA manual no navegador.

## 7. Riscos e mitigação

- Peso: GLB compactos, 2,6 MB. Rede lenta/falha: substituto e `failed` sem erro.
- Custo de 30 pessoas esqueléticas: malhas mescladas (3 a 5 chamadas por pessoa), animação em metade dos quadros no detalhe baixo, olhos/sobrancelhas/sapatos/jaqueta só no detalhe alto. Corpos de 12,8 mil triângulos (730 mil triângulos no total com 30 pessoas) são o maior custo; um corpo de menor resolução é follow-up.
- Cascas por pesos de ossos podem ter bordas serrilhadas nas emendas de região: a escala da cena esconde; verificado no navegador.
- Mixer só reescreve trilhas que mudam: tratado devolvendo a rotação do clipe a cada quadro (teste "gives the clip's rotations back").
- Câmera da cena é de cima (~65 graus): os monitores escondem as pernas de quem está sentado; as poses dos braços e da cabeça são as que contam.

## 8. Plano de testes

Unitários (Vitest, jsdom): estilo por id, poses, cascas, carregador com falha, rig com corpo sintético (substituto, vestir, animar, movimento reduzido, descarte). Renderização em canvas fica para o QA manual. `bun run lint`, `types:check`, `test`, `build`.

## 9. QA manual

Página de teste local (não versionada) com o motor e N agentes em estados escolhidos: 6, 12 e 30 pessoas; um agente em cada estado visto de lado; caminhada desk -> ferramentas e desk -> gerente; rede com falha (`fetch` rejeitado) e lenta (5 s); `prefers-reduced-motion`; níveis alto, médio e baixo. Resultado no relatório.

## 10. Rollout e rollback

Sem flag, sem migração e sem dados persistidos. Rollback: reverter o commit (volta o robô); os arquivos de `public/office/people` ficam órfãos sem efeito.
