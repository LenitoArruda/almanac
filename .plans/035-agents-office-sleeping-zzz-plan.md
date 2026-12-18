# Plano — "Zzz" quando o agente está dormindo

> Spec: .specs/035-agents-office-sleeping-zzz.md
> Status: done

## 1. Contexto

Fatia 6 de 6 do épico [030](./030-agents-office-v2-breakdown.md). A pessoa inativa já dorme (pose da 030, estado `asleep` em `appearance.ts`), mas só com um glifo "zzz" estático na placa sobre a cabeça.

## 2. Objetivo e critérios de aceite

"Zzz" animados acima da cabeça de quem dorme, ao vivo. Mapa: CA1-CA4 e CA6 em `engine/sleep-zzz.test.ts` (presença por estado, transição ao vivo, ancoragem e escala, recursos liberados); CA5 em `sleep-zzz.test.ts` (reduced) e CSS; animação visual no QA manual.

## 3. Escopo

### Dentro

Módulo `engine/sleep-zzz.ts`; ligação mínima em `engine.ts`.

### Fora

Som, novo estado, "Zzz" em outros estados, mover o agente para a área de descanso.

## 4. Abordagem técnica

- Elemento de página por dorminhoco na camada de rótulos (como balões e placas): letras nítidas e do mesmo tamanho em qualquer distância; o `scale` do zoom (o mesmo dos glifos) as reduz com muitos agentes.
- Animação por CSS (`transform`/`opacity`, compositor) com uma única folha de estilo compartilhada e contada por referência: zero script por quadro e custo constante por agente. Letras sobem, crescem e se apagam em ciclo de 3 s com atraso escalonado.
- Posição segue `PersonRig.headWorld` (âncora da cabeça), sobe `LIFT_PX` acima dela, fora do nome (placa na frente da mesa) e do anel de seleção (no chão).
- `prefers-reduced-motion`: `data-reduced` desliga a animação e mantém um quadro parado.
- Ao acordar ou remover o agente, o elemento sai do DOM; a folha sai com o último.
- O glifo estático "zzz" da placa é escondido quando dorme (o "Zzz" ocupa o lugar visual). O balão já é vazio para agente inativo (028).
- Decisão aberta 1 (onde dorme): na própria mesa; a área de descanso da 031 não recebe ninguém (`stationFor` inalterado) por não ser trivial e segura aqui.

## 5. Arquivos e áreas afetadas

`apps/web/src/lib/office/engine/sleep-zzz.ts` (novo), `sleep-zzz.test.ts` (novo), `engine.ts` (campo, `syncLabel`, `removeLabel`, `updateLabels`, `setReducedMotion`, `dispose`).

## 6. Passos de implementação

- [x] Criar `SleepZzz` com folha compartilhada e animação CSS
- [x] Ligar ao engine (set no `syncLabel`, posição por quadro, reduced, dispose)
- [x] Esconder o glifo estático quando dorme
- [x] Testes
- [x] QA

## 7. Riscos e mitigação

Poluição com muitos dormindo: escala por zoom e letras pequenas. Custo: CSS no compositor. Conflito com 033/034: alterações em `engine.ts` mínimas e localizadas.

## 8. Plano de testes

`sleep-zzz.test.ts` (jsdom): presença/ausência, idempotência, acordar, reduced, 30 sleepers e folha compartilhada, ancoragem/escala/fora da tela, dispose.

## 9. QA manual

Desativar e reativar um agente com o escritório aberto; zoom perto e longe; 30 dormindo; reduced motion.

## 10. Rollout e rollback

Sem flag; reverter o commit.
