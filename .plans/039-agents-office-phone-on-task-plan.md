# Plano — Celular a caminho da mesa quando chega uma tarefa

> Spec: .specs/039-agents-office-phone-on-task.md
> Status: done

## 1. Contexto

Fatia 3 de 4 do épico [036-agents-office-life-breakdown.md](./036-agents-office-life-breakdown.md). A 037 entregou a rotina do agente ocioso e, ao chegar um run, a pessoa voltava ao posto sem celular. Esta fatia faz quem está fora da mesa pegar o celular, caminhar até a própria mesa usando-o e guardá-lo ao sentar; quem dorme na mesa só acorda. Só cena 3D, sem API nem dados.

## 2. Objetivo e critérios de aceite

- CA1, CA2: `phone.ts` (take, settle), `motion-system.phone.test.ts`.
- CA3: teste de cochilo na mesa (sem celular, sem deslocamento).
- CA4: teste de liberação do lugar da cozinha no mesmo quadro (`endRoutine` já chama `releaseSpots`; o parceiro de jogo segue a 038).
- CA5, CA6: histerese `PHONE_HOLD_S` em `phone.ts`; testes puro e de sistema.
- CA7: celular escondido durante a caminhada do encadeamento; a viagem só começa com a pessoa parada.
- CA8: movimento reduzido sem andar nem celular.
- CA9: `phone-prop.test.ts` (taxa angular máxima) e medidas no navegador.

## 3. Escopo

Dentro: objeto celular no código, pose de caminhar olhando a tela, decisão pura, ganchos no `MotionSystem` e no rig. Fora: tela com conteúdo, som, celular em agente inativo, mudar a 034.

## 4. Abordagem técnica

- Decisão: o celular é estado do `MotionSystem` (mapa `phones`), não valor de `MotionIntent.activity`, porque a intenção vem das linhas e não sabe onde a pessoa está. Registrado como desvio consciente do follow-up da 037.
- `lib/office/phone.ts` (puro): `stepPhone` (take na transição para `work` fora da mesa; settle ao sentar; stow ao acabar a graça de 2,5 s ou ao desativar), `holdsDesk` (força a mesa com o celular e 2,5 s após sentar, antes das viagens da 028).
- Ao stow no caminho, a rotina recomeça de imediato a partir de onde a pessoa está.
- Rig: `rig.phone`; braço direito leva ao repouso do clipe idle (a caminhada não balança o celular), mais rotações lentas (cabeça, polegar, olhar para cima a cada 10 s). Objeto pendurado em `lift`, posicionado na mão e voltado para a cabeça.
- Decisões em aberto 1 e 3 resolvidas pelo usuário (celular na mão em sequência de runs; volta ao rodízio).

## 5. Arquivos e áreas afetadas

Novos: `lib/office/phone.ts`, `engine/phone-prop.ts` e testes (`phone.test.ts`, `phone-prop.test.ts`, `motion-system.phone.test.ts`). Alterados: `engine/motion-system.ts`, `engine/person-rig.ts` (e teste), `public/CREDITS.md`, spec e plano.

## 6. Passos de implementação

- [x] Passo 1: `phone.ts` e testes.
- [x] Passo 2: `phone-prop.ts` (objeto, pose, repouso do braço).
- [x] Passo 3: ganchos no rig.
- [x] Passo 4: ganchos no `MotionSystem`.
- [x] Passo 5: testes de sistema e de rig.
- [x] Passo 6: QA no navegador (três níveis, reduzido, 30 agentes), lint, tipos, testes, build.

## 7. Riscos e mitigação

Pose sem clipe: braço fixado ao repouso do idle. Conflito com a 038: lógica em arquivos próprios, ganchos pequenos. Balanço da caminhada passa à mão (ver QA).

## 8. Plano de testes

Unitários da decisão e da pose; sistema com rigs falsos; rig com assets falsos.

## 9. QA manual

Página temporária (apagada) com `OfficeEngine`, quadros dirigidos a mão.

## 10. Rollout e rollback

Front-end estático; reverter o commit.

## 11. Resultado da QA manual (2026-12-18)

- Da cozinha: pega o celular em cerca de 0,5 s, caminha a 2,2 u/s, guarda ao sentar e só depois, se o run pede, vai às ferramentas (após 2,5 s).
- Cochilo na mesa: acorda no lugar, pose `wake`, sem celular.
- Sequência de runs: celular na mão sem guardar. Run acabou no caminho: guarda após 2,5 s e segue o rodízio.
- Movimento reduzido: aparece na mesa sem celular. 30 agentes: 6 fora da mesa pegaram o celular e todos resolveram.
- Medidas (alto): mão relativa ao corpo mediana 0,6 a 0,7 m/s, vindo do balanço da caminhada (cabeça 0,5 m/s); celular fixo à mão (0,07 m). Nível baixo: mesma mediana, pico instantâneo maior.
- Não verificado: quadros por segundo com 30 agentes, Chrome versus Edge.
