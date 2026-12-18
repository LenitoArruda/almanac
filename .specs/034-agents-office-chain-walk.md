# 034 - O agente caminha até o outro no encadeamento

- **Status:** done
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 5 de 6 do épico "escritório 3D, rodada 2")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, download de pacotes CC0 e execução com `orchestrate-me`).
- **Depende de:** 028, 029, 030
- **Mapa:** [030-agents-office-v2-breakdown.md](../.plans/030-agents-office-v2-breakdown.md)
- **Relacionado:** [029-agents-chain-visualization.md](./029-agents-chain-visualization.md), [028-agents-office-motion.md](./028-agents-office-motion.md), [005-agent-trigger-chain.md](./005-agent-trigger-chain.md)

## 1. Contexto e problema

Na spec 029, o encadeamento aparece como uma linha com pulso entre os agentes. O usuário quer algo mais humano para a demonstração: quando um agente **aciona** o outro, a **pessoa** do agente de origem **vai até a mesa do destino**, como quem passa uma tarefa a um colega.

## 2. Objetivo

Ao final desta entrega, quando um run dispara outro agente, a pessoa da origem **caminha pelos corredores até a pessoa do destino**, faz um gesto de passar a tarefa e volta à própria mesa; a linha e o pulso da 029 continuam como reforço.

## 3. Escopo

### Inclui

- Disparo aceito: a pessoa de origem se levanta, caminha até a mesa do destino (roteamento da 028), faz o gesto de entrega, e volta ao seu lugar. O destino passa a mostrar o novo run no instante em que a telemetria o informa, sem esperar a animação.
- Disparo recusado (destino inativo, profundidade máxima, entrada bloqueada, capacidade): a pessoa vai em direção ao destino, para antes, faz um gesto de recusa e volta; o destino não muda.
- Vários disparos ao mesmo tempo ou em cadeia (A → B → C): cada um usa a sua origem, em ordem, e as pessoas não se atravessam nem ocupam a mesma posição.
- Se a origem já estiver caminhando por outro motivo (028), o deslocamento do encadeamento entra na fila dela.
- Origem ou destino removido, ou cena fechada no meio do trajeto: a animação se encerra sem erro.
- `prefers-reduced-motion`: sem caminhada; destaque estático breve na origem e no destino, mais a linha da 029.

### Fora de escopo

- Mudar as regras do encadeamento (spec 005) ou os eventos da telemetria (029).
- Mostrar a entrada ou a saída passada entre os agentes.
- Reposicionar mesas ou criar uma "sala de reunião".

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado A que dispara B com sucesso, quando o disparo ocorre, então a pessoa de A caminha até a de B pelos corredores, faz o gesto de entrega e volta à sua mesa.
- [ ] **CA2:** dado o disparo aceito, quando o destino recebe o run, então o estado de B muda ao vivo no instante do evento, mesmo que A ainda esteja a caminho.
- [ ] **CA3:** dado um disparo recusado, quando ocorre, então a pessoa de origem vai até perto do destino, para e volta, o destino não mostra run novo e o motivo aparece no painel e no balão.
- [ ] **CA4:** dado uma cadeia A → B → C, quando os disparos se sucedem, então cada pessoa caminha na sua vez, em ordem, sem atravessar a outra.
- [ ] **CA5:** dado a origem em deslocamento por outro motivo, quando um disparo ocorre, então o deslocamento do encadeamento entra em seguida, sem teletransporte.
- [ ] **CA6:** dado um agente removido no meio do trajeto ou o usuário saindo da página, quando acontece, então a animação termina sem erro e sem recursos presos.
- [ ] **CA7:** dado `prefers-reduced-motion`, quando um disparo ocorre, então não há caminhada, apenas destaque estático e a linha da 029.
- [ ] **CA8:** dado 30 agentes e vários disparos, quando ocorrem juntos, então a cena mantém 60 quadros por segundo nos níveis médio e baixo.

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** nenhum; usa o evento de encadeamento da spec 029.
- **UI:** sistema de movimento da spec 028 e pessoas da spec 030 (animação de caminhada, gesto de entrega e de recusa).
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** caos visual com muitas pessoas se cruzando (mitigação: fila e rotas por corredores, limite de simultaneidade); animação atrasar a leitura do estado (CA2: a telemetria manda); gestos exigirem clipes que o pacote não tem (mitigação: compor com poses).
- **Dependências:** specs 028 (roteamento e movimento), 029 (evento de encadeamento), 030 (pessoas e animações). Se a spec 031 mudar o layout, o contrato de estações e corredores da 028 deve continuar valendo.

## 7. Plano de testes

- **Testes automatizados:** planejamento da rota até o destino e volta, ordem em cadeia, fila com deslocamento anterior, recusa, remoção no meio do trajeto, movimento reduzido. Animação em canvas fica para o QA manual.
- **QA manual:** montar A → B → C e executar A; testar destino inativo e profundidade máxima; várias cadeias ao mesmo tempo.

## 8. Decisões abertas

1. **Tempo máximo do trajeto:** se a rota for longa, limitar a duração (proposta: ≤ 6 s, acelerando a caminhada). **Ajustado em 2026-12-18:** a 5 u/s as pessoas pareciam correr; a caminhada ficou em 2,2 u/s e a ida do encadeamento leva no máximo 14 s, com 4 u/s (trote leve) só em rotas longas. _Dono:_ plano.
