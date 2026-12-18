# 039 - Celular a caminho da mesa quando chega uma tarefa

- **Status:** approved
- **Data:** 2026-12-18
- **Atualizado em:** 2026-12-18 (fatia 3 de 4 do épico "vida no escritório 3D")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-18** (corte do épico e execução com `orchestrate-me`).
- **Depende de:** 030, 037
- **Mapa:** [036-agents-office-life-breakdown.md](../.plans/036-agents-office-life-breakdown.md)
- **Relacionado:** [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [028-agents-office-motion.md](./028-agents-office-motion.md), [030-agents-office-people.md](./030-agents-office-people.md), [037-agents-office-idle-routine.md](./037-agents-office-idle-routine.md)

## 1. Contexto e problema

Hoje, quando chega um run, a pessoa volta ao posto (028) de forma abrupta, mesmo que estivesse comendo ou jogando. O que você pediu é mais natural: se o agente **não está no computador**, ele **pega o celular e volta andando para a mesa usando o celular**, e ao sentar guarda o celular e trabalha no PC; se está **dormindo no PC**, só **acorda e usa o computador**.

## 2. Objetivo

Ao final desta entrega, um agente que recebe um run **fora da mesa** pega o celular, **caminha até a própria mesa mexendo nele** e, ao sentar, guarda o celular e usa o computador; um agente **dormindo na mesa** acorda e usa o computador, sem celular.

## 3. Escopo

### Inclui

- Run chegando com a pessoa fora da mesa (cozinha, sala de jogos ou parada em qualquer lugar): pega o celular (objeto na mão), caminha até a própria mesa olhando para ele e usando-o enquanto anda.
- Ao chegar à mesa: senta, guarda o celular e passa a usar o computador na pose do estado atual (028).
- Run chegando com a pessoa dormindo na mesa: acorda (transição suave) e usa o computador, sem celular.
- Run chegando com a pessoa já no caminho da mesa (voltando de uma atividade ou do encadeamento): segue usando o celular, sem reiniciar o gesto.
- Libera na hora o ponto ocupado (cadeira da cozinha, jogo, sofá) quando a pessoa sai dele; um parceiro de jogo segue a regra da 038.
- Durante o run em andamento, a ida às estações de ferramentas e ao gerente da 028 continua valendo depois que a pessoa senta; a caminhada com celular só existe no trajeto de volta à mesa.
- Gestos lentos e naturais (olhar a tela, rolar com o polegar, caminhada normal), sem tremores.
- `prefers-reduced-motion`: sem andar; a pessoa aparece na mesa, em pose de trabalho, sem celular.

### Fora de escopo

- Chamada, mensagens ou tela do celular com conteúdo real; som.
- Celular em agentes inativos (não têm run).
- Mudar as regras do encadeamento (034).
- Alterar o estado real do agente ou a telemetria.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado um agente fora da mesa, quando chega um run, então pega o celular e caminha até a própria mesa usando o celular, sem teletransporte e sem atravessar móveis ou pessoas.
- [ ] **CA2:** dado o agente chegando à mesa com o celular na mão, quando senta, então guarda o celular e usa o computador na pose do estado atual do run.
- [ ] **CA3:** dado um agente dormindo na mesa, quando chega um run, então acorda sem teletransporte e usa o computador, sem celular.
- [ ] **CA4:** dado um agente que sai de um ponto ocupado (cozinha, jogo, sofá), quando pega o celular, então libera o lugar de imediato e o parceiro de jogo continua pela regra da 038.
- [ ] **CA5:** dado uma sequência rápida de runs no mesmo agente, quando a cena anima, então a pessoa não alterna entre pegar e guardar o celular a cada passo; o celular fica na mão enquanto ela caminha para a mesa.
- [ ] **CA6:** dado um run que termina enquanto a pessoa ainda caminha com o celular, quando termina, então guarda o celular e segue o rodízio da 037 a partir de onde está, sem voltar atrás.
- [ ] **CA7:** dado um run de encadeamento (034) para um agente que está a caminho da mesa, quando o disparo ocorre, então a pessoa de origem caminha como na 034 e depois retoma o que fazia.
- [ ] **CA8:** dado `prefers-reduced-motion`, quando um agente tem run fora da mesa, então aparece sentado na mesa em pose de trabalho, sem caminhada e sem celular.
- [ ] **CA9:** dado o celular e o gesto de usá-lo, quando visto de perto, então a velocidade é humana, o objeto acompanha a mão e não atravessa o corpo.

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** não aplicável.
- **UI:** só cena 3D.
- **Contrato do movimento:** quando há run e a pessoa está fora da mesa, a intenção é "voltar à mesa usando o celular"; ao sentar, volta o fluxo da 028. O trajeto reaproveita o roteamento da 028 e o ritmo de caminhada da 030.
- **Assets:** o celular é um objeto simples feito no código ou de licença permissiva, com créditos.
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** pose de andar mexendo no celular sem clipe pronto (mitigação: compor a caminhada com um braço dobrado e um objeto na mão); regressão do comportamento da 028 para quem já está na mesa (mitigação: testes do estado versus estação); conflito de arquivos com a 038 (mitigação: contratos separados e integração por onda).
- **Dependências:** 037 (rodízio e atividades), 030 (pessoas e mão do corpo).

## 7. Plano de testes

- **Automatizados:** decisão celular, computador ou posto por onde a pessoa está; guardar o celular ao sentar; sequência rápida de runs; liberação de pontos; reação de parceiros; movimento reduzido.
- **QA manual:** iniciar runs com um agente comendo, jogando e dormindo na mesa; encadear agentes; medir quadros por segundo com 30 agentes.

## 8. Decisões abertas

1. **Run durante a caminhada de ida e volta:** segue o celular na mão (proposta). _Dono:_ usuário.
2. **Estado de revisão aprovado:** a escolha "celular a caminho da mesa" foi decidida pelo usuário em 2026-12-18 (opção B). _Dono:_ decidido.
3. **Fim do run:** voltar ao rodízio a partir da mesa. _Proposta:_ sim, como na 037. _Dono:_ usuário.
