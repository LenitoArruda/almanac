# 037 - Rotina do agente ocioso: comer e cochilar

- **Status:** approved
- **Data:** 2026-12-18
- **Atualizado em:** 2026-12-18 (fatia 2 de 4 do épico "vida no escritório 3D")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-18** (corte do épico e execução com `orchestrate-me`).
- **Depende de:** 028, 030, 035, 036
- **Mapa:** [036-agents-office-life-breakdown.md](../.plans/036-agents-office-life-breakdown.md)
- **Relacionado:** [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [028-agents-office-motion.md](./028-agents-office-motion.md), [030-agents-office-people.md](./030-agents-office-people.md), [031-agents-office-environment-quality.md](./031-agents-office-environment-quality.md), [035-agents-office-sleeping-zzz.md](./035-agents-office-sleeping-zzz.md)

## 1. Contexto e problema

Hoje, depois do ajuste de 18/12, todo agente que não está trabalhando dorme sentado na própria mesa. Para o escritório parecer vivo, o agente **ocioso** (ativo, sem run em andamento) não deve ficar parado: ele passa o tempo, indo comer algo na cozinha e voltando para cochilar na mesa. Esta fatia cria a **rotina de ociosidade** e as duas primeiras atividades; os jogos entram na 038.

## 2. Objetivo

Ao final desta entrega, um agente ocioso **reveza sozinho entre comer na cozinha e cochilar na mesa**, caminhando entre os lugares, e o agente inativo (desativado) segue dormindo na mesa.

## 3. Escopo

### Inclui

- Definição de ocioso: agente ativo, sem run em andamento. Inativo (desativado) não entra no rodízio: dorme na mesa, com "Zzz" (spec 035).
- Rodízio: a cada intervalo (proposta 20 a 60 s) o agente escolhe a próxima atividade por sorteio ponderado, sem repetir a mesma duas vezes seguidas, e caminha até o lugar.
- Atividade "comer": vai à cozinha (ponto livre), pega comida ou bebida (prato ou copo na mão, mesa de refeição ou bancada), come com gestos lentos e naturais e depois escolhe outra atividade.
- Atividade "cochilar": volta à própria mesa, senta e dorme com "Zzz" até o próximo sorteio ou até chegar uma tarefa.
- Estrutura extensível: a 038 acrescenta "jogar" ao mesmo rodízio sem mudar este contrato.
- Quando chega um run durante a rotina, nesta fatia o agente volta ao posto como na 028; o comportamento com celular fica para a 039.
- Sorteio reproduzível em teste (semente) e distribuído entre agentes, para não ficarem todos sincronizados.
- `prefers-reduced-motion`: sem andar; a pessoa aparece na atividade atual, em pose parada.

### Fora de escopo

- Jogar (038) e celular (039).
- Novas atividades além de comer, jogar e cochilar.
- Persistir o histórico do rodízio; preferências por agente.
- Alterar o estado real do agente ou a telemetria: o rodízio é só visual.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado um agente ativo sem run, quando a cena roda, então ele alterna entre comer na cozinha e cochilar na mesa, sem ficar parado indefinidamente.
- [ ] **CA2:** dado dois agentes ociosos, quando a cena roda, então suas escolhas e tempos não ficam sincronizados e nenhum repete a mesma atividade duas vezes seguidas.
- [ ] **CA3:** dado a cozinha com todos os lugares ocupados, quando um agente quer comer, então escolhe outra atividade ou espera sem sobrepor outra pessoa.
- [ ] **CA4:** dado um agente inativo, quando a cena carrega, então dorme na própria mesa com "Zzz" e nunca entra no rodízio; quando é reativado, então passa a revezar.
- [ ] **CA5:** dado um agente em qualquer ponto da rotina, quando chega um run, então volta ao posto do estado atual como na 028, sem teletransporte, sem deixar prato, copo ou lugar ocupado para trás.
- [ ] **CA6:** dado um agente comendo ou cochilando, quando a cena é vista de perto, então os gestos têm velocidade humana (sem tremores nem movimentos rápidos) e a pose é coerente (sentado à mesa, sono com a cabeça caída).
- [ ] **CA7:** dado `prefers-reduced-motion`, quando a cena carrega, então os agentes aparecem na atividade atual em pose parada, sem caminhada.

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** não aplicável; o rodízio é calculado no navegador a partir do estado já recebido pela telemetria.
- **UI:** só cena 3D.
- **Contrato do movimento:** uma intenção "atividade" (comer, cochilar, e depois jogar) ao lado de estação e balão na `MotionIntent` da 028; a aparência "dormindo" continua sendo a da 030/035.
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** conflito com a regra de 18/12 ("ocioso dorme"), que passa a valer só para o inativo e para o cochilo (mitigação: deixar explícito na spec e nos testes); congestionamento nos corredores com 30 agentes ociosos (mitigação: limite de pessoas andando ao mesmo tempo, como no encadeamento da 034); animação de comer sem clipe pronto (mitigação: compor com poses sentadas e props).
- **Dependências:** 036 (cozinha e pontos de atividade), 028 (movimento), 030 (pessoas), 035 ("Zzz").

## 7. Plano de testes

- **Automatizados:** escolha da atividade (peso, sem repetição, semente, ocupação), máquina de estados do rodízio, reação a run e a desativação, movimento reduzido.
- **QA manual:** observar 5 minutos com 6 agentes ociosos, ativar e desativar agentes, iniciar runs no meio de uma refeição e de um cochilo, e medir quadros por segundo com 30 agentes.

## 8. Decisões abertas

1. **Intervalos e pesos** do sorteio. _Proposta:_ 20 a 60 s, pesos iguais. _Dono:_ usuário, depois de ver na cena.
2. **Onde o agente dorme no rodízio.** _Proposta:_ sempre na própria mesa, como pedido. _Dono:_ decidido pelo usuário em 2026-12-18.
3. **Agente com run terminado:** passa a ocioso e volta ao rodízio. _Proposta:_ mostrar o resultado só no painel, como hoje. _Dono:_ usuário.
