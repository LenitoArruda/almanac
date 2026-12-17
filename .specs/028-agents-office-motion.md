# 028 - Robôs que caminham e balão de raciocínio

- **Status:** done
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 3 de 4 do épico "escritório 3D")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, specs 026-029 e execução com `orchestrate-me`).
- **Depende de:** 027
- **Mapa:** [026-agents-live-office-breakdown.md](../.plans/026-agents-live-office-breakdown.md)
- **Relacionado:** [mapa do épico](../.plans/026-agents-live-office-breakdown.md), [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [026-agents-live-telemetry.md](./026-agents-live-telemetry.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [015-agent-approval.md](./015-agent-approval.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Na cena da spec 027 os robôs ficam parados nas mesas e só mudam de aparência. Para uma demonstração convincente, o usuário quer que os robôs **caminhem pelo escritório conforme o que fazem** e que mostrem o **raciocínio** da etapa atual.

## 2. Objetivo

Ao final desta entrega, cada robô se desloca entre estações do escritório de acordo com o estado do run e exibe um balão de fala com o motivo e a ação da etapa atual, respeitando a preferência por movimento reduzido.

## 3. Escopo

### Inclui

- **Estações do escritório:** mesa própria, estação de ferramentas e mesa do gerente (aprovação), além do lugar de descanso do agente inativo. Mapeamento proposto: ocioso, planejando, percebendo, raciocinando e iterando na própria mesa; agindo e observando na estação de ferramentas; aguardando aprovação na mesa do gerente; inativo dormindo na própria mesa; estados finais com retorno à mesa.
- **Caminhada:** o robô anda até a estação correspondente quando o estado muda e volta à mesa ao terminar, sem atravessar mesas e sem sobreposição ruim quando vários robôs usam a mesma estação (fila ou posições distintas).
- **Balão de fala** acima do robô com o motivo e a ação da etapa atual, como o loop já registra (por exemplo, "calling web_search…"), truncado, que some ou esmaece quando o robô fica ocioso. Sem nova chamada ao modelo.
- **Movimento reduzido:** com `prefers-reduced-motion`, sem caminhada nem animação contínua; a mudança de estado aparece por indicador estático e o balão continua.

### Fora de escopo

- Linhas e pulso de encadeamento (029).
- Texto de "pensamento" gerado por modelo; edição do escritório pela pessoa.
- Áudio.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado um robô na mesa, quando seu agente passa a agir (usa uma tool), então o robô caminha até a estação de ferramentas, e volta à mesa quando o run termina.
- [ ] **CA2:** dado um run que aguarda aprovação, quando o estado muda, então o robô vai à mesa do gerente e, ao ser aprovado ou rejeitado, retorna à mesa com o estado resultante visível.
- [ ] **CA3:** dado vários robôs que vão à mesma estação ao mesmo tempo, quando chegam, então ocupam posições distintas ou esperam sua vez, sem se sobrepor nem atravessar objetos.
- [ ] **CA4:** dado um agente que muda de estado várias vezes em sequência rápida, quando a cena anima, então o robô vai ao destino do estado atual sem teletransportar nem acumular trajetos antigos.
- [ ] **CA5:** dado uma etapa do loop, quando o estado muda, então o balão mostra o motivo e a ação dela (truncados em tamanho limitado, sem credenciais nem conteúdo bloqueado) e esmaece quando o robô fica ocioso.
- [ ] **CA6:** dado um agente removido ou desativado enquanto caminha, quando isso acontece, então o robô sai da cena ou vai dormir sem deixar resíduo (balão ou trajeto).
- [ ] **CA7:** dado `prefers-reduced-motion` ativo, quando a cena renderiza, então os robôs não caminham nem animam continuamente, o estado aparece por indicador estático e o balão continua visível.
- [ ] **CA8:** dado 30 agentes ativos andando ao mesmo tempo, quando a cena renderiza, então mantém **60 quadros por segundo ou mais**.

## 5. Contratos / impacto técnico

- **API/endpoints:** nenhum novo; usa os eventos da spec 026.
- **Modelo de dados / Configuração:** não aplicável.
- **UI:** estações no escritório da spec 027, caminhada e balão.

## 6. Riscos e dependências

- **Riscos:** custo de animação e de desvio de obstáculos com 30 robôs (mitigação: trajetos simples sobre um mapa de estações, e meta de quadros por segundo no CA8); texto do balão vazar conteúdo sensível (mitigação: só motivo e ação, já truncados na telemetria da 026).
- **Dependências:** spec 027 (cena) e spec 026 (eventos), spec 015 (aprovação).

## 7. Plano de testes

- **Testes automatizados:** web: máquina que decide estação por estado, escolha de posições sem conflito, texto e truncamento do balão, modo de movimento reduzido. Animação em canvas fica para o QA manual.
- **QA manual:** acompanhar runs com e sem tools, com aprovação, com vários agentes ao mesmo tempo; ativar movimento reduzido; medir quadros por segundo.

## 8. Decisões abertas

1. **Mapeamento estado → estação:** implementada a proposta (ver plano 028, §4); o inativo dorme na própria mesa, sem cama separada. _Dono:_ usuário (segue aberta para confirmação).
2. **Indicador do estado final:** implementado como proposto: permanece sobre o robô até o próximo run (agente desativado dorme). _Dono:_ usuário (segue aberta para confirmação).
