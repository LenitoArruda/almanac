# 029 - Encadeamento de agentes na cena (linhas e pulso)

- **Status:** done
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 4 de 4 do épico "escritório 3D")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, specs 026-029 e execução com `orchestrate-me`).
- **Depende de:** 027
- **Mapa:** [026-agents-live-office-breakdown.md](../.plans/026-agents-live-office-breakdown.md)
- **Relacionado:** [mapa do épico](../.plans/026-agents-live-office-breakdown.md), [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [026-agents-live-telemetry.md](./026-agents-live-telemetry.md), [005-agent-trigger-chain.md](./005-agent-trigger-chain.md), [018-agent-guardrails.md](./018-agent-guardrails.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Um agente pode disparar outro ao final de um run (trigger "Agent", spec 005). Hoje a relação só existe na configuração de cada agente: não há visão do conjunto nem sinal de quando um encadeamento acontece. Em uma demonstração, ver um agente **acionando outro** é um dos momentos mais claros do funcionamento da plataforma.

## 2. Objetivo

Ao final desta entrega, a cena mostra uma **linha entre o agente de origem e o de destino** de cada encadeamento ativo e um **pulso** que percorre a linha quando um run dispara o outro.

## 3. Escopo

### Inclui

- **Evento de encadeamento** na telemetria (spec 026): disparo aceito e disparo recusado, com origem e destino, sem conteúdo do run.
- **Linhas de encadeamento** na cena: uma por trigger "Agent" ativo, criada, alterada ou removida ao vivo quando o trigger muda.
- **Pulso** que percorre a linha da origem ao destino no disparo; no disparo recusado, o pulso não chega ao destino.
- Representação sem movimento com `prefers-reduced-motion` (destaque estático e breve).
- Estado inicial: ao carregar, as linhas já refletem os encadeamentos configurados.

### Fora de escopo

- Editar encadeamentos pela cena.
- Mostrar a entrada e a saída passadas entre os agentes.
- Mudar as regras da spec 005 (profundidade máxima, agente ativo no destino).

## 4. Requisitos e critérios de aceite

- [x] **CA1:** dado agentes com trigger "Agent", quando a cena carrega, então cada encadeamento ativo aparece como uma linha entre origem e destino.
- [x] **CA2:** dado a cena aberta, quando um trigger "Agent" é criado, alterado ou removido, então a linha aparece, muda ou some sem recarregar.
- [x] **CA3:** dado um run que dispara outro agente, quando o disparo é aceito, então um pulso percorre a linha da origem ao destino e o destino passa a mostrar o novo run.
- [x] **CA4:** dado um disparo recusado (destino inativo, profundidade máxima da cadeia, entrada bloqueada por guardrail), quando ocorre, então o pulso não chega ao destino e nenhum run aparece nele.
- [x] **CA5:** dado uma cadeia de três ou mais agentes, quando os disparos se sucedem, então os pulsos aparecem em ordem, cada um na sua linha.
- [x] **CA6:** dado `prefers-reduced-motion` ativo, quando um disparo ocorre, então a linha recebe um destaque estático e breve, sem animação contínua.
- [x] **CA7:** dado o evento de encadeamento, quando entregue, então não contém entrada, saída ou conteúdo bloqueado, e só chega a quem assinou os agentes envolvidos da própria conta.

## 5. Contratos / impacto técnico

- **API/endpoints:** novo tipo de evento de telemetria (disparo aceito ou recusado, com origem e destino); sem endpoint novo. A informação dos encadeamentos configurados vem do estado inicial da spec 026.
- **Modelo de dados / Configuração:** não aplicável.
- **UI:** linhas e pulsos na cena da spec 027.

## 6. Riscos e dependências

- **Riscos:** poluição visual com muitos encadeamentos (mitigação: linhas discretas, destaque só ao selecionar ou disparar); vazar conteúdo pelo evento (CA7).
- **Dependências:** spec 027 (cena), spec 026 (telemetria), spec 005 (trigger "Agent"), spec 018 (bloqueio).

## 7. Plano de testes

- **Testes automatizados:** API: evento aceito e recusado, ausência de conteúdo, isolamento. Web: linhas a partir do estado inicial, criação e remoção ao vivo, ordem dos pulsos, movimento reduzido. Animação em canvas fica para o QA manual.
- **QA manual:** montar uma cadeia A → B → C e executar A; testar destino inativo e profundidade máxima; movimento reduzido.

## 8. Decisões abertas

1. **Destaque das linhas:** sempre visíveis ou só ao selecionar ou disparar. _Proposta:_ discretas sempre, destacadas ao disparar. _Dono:_ usuário. **Resolvida na implementação (2026-12-17):** discretas sempre, destacadas ao disparar e também enquanto origem ou destino está selecionado. Entrada bloqueada por guardrail: o pulso para antes do destino, mas o destino registra o run `blocked` (spec 018, auditoria).
