# Plano — O agente caminha até o outro no encadeamento

> Spec: .specs/034-agents-office-chain-walk.md
> Status: done

## 1. Contexto

Fatia 5 de 6 do épico `.plans/030-agents-office-v2-breakdown.md`. Já existem o movimento (028:
`routing.ts`, `stations.ts`, `engine/motion-system.ts`), o evento `chain.triggered` e o `PulseFeed`
(029) e as pessoas (030: `PersonRig` com `moving`, `heading`, clipes Walk/Jog/Interact).

## 2. Objetivo e critérios de aceite

Quando um run dispara outro agente, a pessoa de origem caminha pelos corredores até o lado da mesa
do destino, faz o gesto (entrega ou recusa) e volta. CA1 a CA8 da spec.

## 3. Escopo

### Dentro

Fila e planejamento das viagens, caminhada, gestos, movimento reduzido, ligação ao `PulseFeed`.

### Fora

Regras do encadeamento, eventos de telemetria, mostrar entrada/saída, reposicionar mesas.

## 4. Abordagem técnica

- `lib/office/chain-walk.ts` (puro): `planTrip` escolhe o ponto de parada (lado da cadeira do destino
  mais próximo e livre; na recusa, para `REFUSE_GAP` antes, sempre sobre a rota), `tripSpeed`
  (decisão aberta 1: ida de no máximo 6 s, acelerando de 5 até 9 u/s), `stepErrand` (ida, gesto,
  fim), `TripQueue` (uma viagem por origem, em ordem de chegada, expira em 20 s).
- `MotionSystem.walkTrip` + `runErrands`: inicia a viagem quando a origem está parada (CA5: entra
  em seguida, partindo de onde terminou), reserva o ponto de parada (CA4), limita a 6 simultâneas,
  espera até 4 s por um ponto ocupado, e sobrepõe o objetivo no `plan()` durante a viagem; depois
  o plano normal leva a pessoa de volta (estação ou mesa). A telemetria nunca espera (CA2).
- Destino removido: a viagem termina sem gesto; origem removida: `forget` limpa tudo (CA6).
- `person-gestures.ts`: entrega usa o clipe Interact; recusa é composta (Idle + palma e cabeça).
  `PersonRig` ganha `gesture` e `emphasis` (destaque estático da aura, CA7).
- Movimento reduzido: sem caminhada; origem e destino destacados por 1,2 s, mais a linha da 029.
- Ligação: `office-canvas.tsx` assina o `PulseFeed` e chama `engine.walkChain`.

## 5. Arquivos e áreas afetadas

Novos: `chain-walk.ts`, `chain-walk.test.ts`, `engine/person-gestures.ts`,
`engine/person-gestures.test.ts`. Alterados: `routing.ts` (`routeBetween`), `engine/motion-system.ts`,
`engine/person-rig.ts`, `engine/engine.ts`, `components/office/office-canvas.tsx`.

## 6. Passos de implementação

- [x] `routeBetween` em `routing.ts`
- [x] `chain-walk.ts` puro e testes
- [x] Gestos e campos do rig
- [x] Integração no `MotionSystem` e no engine
- [x] Assinatura do `PulseFeed` no canvas
- [x] QA e fechamento

## 7. Riscos e mitigação

Caos visual: fila, reserva de pontos, teto de 6 viagens, rotas só pelos corredores. Gesto sem clipe:
recusa composta. Contrato de estações da 031: só usa `seats` e vizinhos do grafo.

## 8. Plano de testes

`chain-walk.test.ts` cobre CA1, CA3, CA4, CA5, CA6 e o limite de tempo (decisão 1) em um escritório
de 30 mesas; `person-gestures.test.ts` cobre os gestos. CA2 vale por construção (estado vem das
linhas, não da viagem). CA7/CA8: QA manual.

## 9. QA manual

Montar A → B → C e executar A; destino inativo; profundidade máxima; várias cadeias; movimento
reduzido; 30 agentes (60 fps nos níveis médio e baixo).

## 10. Rollout e rollback

Sem migração nem flag; reverter o commit desfaz tudo.
