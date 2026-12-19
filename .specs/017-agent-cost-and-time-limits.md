# 017 - Limites de custo e de tempo dos runs (tamanho, tokens, frequência e timeout rígido)

- **Status:** implementing
- **Data:** 2026-12-15
- **Atualizado em:** 2026-12-15
- **Aprovação:** aprovada pelo usuário no chat em 2026-12-15, com as propostas das decisões abertas valendo até o usuário decidir diferente. Origem: Pedido direto do usuário no chat ("constraints importantes sobre tokens, tamanho de input para evitar cobranças indevidas" e "verificar limite máximo de execução (nosso timeout atual)"). Fatia 2 de 4 do épico de segurança (mapa em [.plans/016-agent-security-breakdown.md](../.plans/016-agent-security-breakdown.md)). Decisão do usuário no chat que vale aqui: o webhook é exceção de autenticação protegida por token secreto, e por isso precisa dos próprios limites de payload e frequência.
- **Relacionado:** [016-account-auth-and-isolation.md](./016-account-auth-and-isolation.md) (depende), [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [005-agent-trigger-chain.md](./005-agent-trigger-chain.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [011-run-conversation.md](./011-run-conversation.md), [014-agent-cache.md](./014-agent-cache.md), [015-agent-approval.md](./015-agent-approval.md), [QA.md](../.docs/QA.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Esta é a segunda fatia do épico de segurança dos agentes: depois que existem contas (spec 016), o custo e o tempo de cada run precisam de teto. Hoje:

- **Entrada sem teto agregado:** o texto de um run aceita até 20.000 caracteres, mas o histórico da conversa aceita até 40 turnos de 20.000 caracteres cada, sem limite somado; o payload do webhook entra no prompt sem limite próprio.
- **Saída e gasto sem teto:** a chamada ao modelo não tem limite de tokens de saída, não há orçamento de tokens por run e o consumo de tokens não é registrado.
- **Sem controle de frequência:** um cron de alta frequência (a expressão aceita até segundos) ou um webhook chamado em laço gera runs e cobranças sem limite; não há limite de runs simultâneos.
- **Tempo não rígido:** o limite de 120 s só é verificado **entre** as etapas do loop; uma chamada ao modelo ou a uma tool que trave não é interrompida (spec 009, CA9), e o modo de resposta única não tem como parar uma geração lenta.

O usuário pediu constraints de tokens e de tamanho de entrada para evitar cobranças indevidas e que o limite máximo de execução atual seja verificado.

## 2. Objetivo

Ao final desta entrega, o custo e o tempo de um run são **limitados e observáveis**: a entrada tem tamanho máximo, cada geração e cada run têm teto de tokens, o consumo fica registrado no histórico, a frequência e a simultaneidade de runs por conta são limitadas, e o tempo máximo de execução vale também durante chamadas em curso.

## 3. Escopo

### Inclui

- Limite de tamanho da entrada por campo e agregado (entrada + histórico), inclusive o payload do webhook.
- Limite de tokens de saída por geração e orçamento de tokens por run.
- Contabilização de tokens por run, exibida no Run history.
- Limite de runs simultâneos e por minuto por conta; limite de frequência por agente no webhook.
- Tempo máximo de execução rígido (interrompe chamada em curso) e verificação/documentação do limite atual.
- Casos determinísticos de limites na suíte de evals criada na spec 016.
- **Web:** tokens por run no Run history e mensagens claras para os erros de limite.
- **Documentação:** DEVELOPMENT.md, ARCHITECTURE.md e `.env.example` (variáveis dos limites); spec 009 (CA9).

### Fora de escopo

- Quota diária/mensal de tokens por conta, billing e painel de custos (ficam fora do épico; ver mapa).
- Limites configuráveis pela interface ou por agente.
- Rate limit distribuído entre várias instâncias da API.
- Verificação de conteúdo da entrada e da saída (guardrails: spec 018).

## 4. Requisitos e critérios de aceite

**Métricas de sucesso** (verificadas pelos evals): 0 runs acima do tempo máximo + tolerância nos testes com modelo/tool lentos simulados; 100% dos runs gravam os tokens consumidos; nenhum run ultrapassa o orçamento de tokens além de uma geração.

### Valores padrão propostos (confirmar na decisão aberta 1)

| Limite                                        | Valor proposto              | Situação hoje                |
| --------------------------------------------- | --------------------------- | ---------------------------- |
| Entrada de um run (prompt/payload/reply)      | 20.000 caracteres           | 20.000 (prompt); webhook sem |
| Entrada agregada (entrada + histórico)        | 60.000 caracteres           | sem limite (até 40 × 20.000) |
| Tokens de saída por geração                   | 2.048                       | sem limite                   |
| Orçamento de tokens por run (entrada + saída) | 50.000                      | sem limite                   |
| Tempo máximo de um run                        | 120 s (+ tolerância de 5 s) | 120 s, só entre etapas       |
| Runs simultâneos por conta                    | 5                           | sem limite                   |
| Runs iniciados por minuto por conta           | 30                          | sem limite                   |
| Chamadas por minuto ao webhook de um agente   | 10                          | sem limite                   |

### Critérios de aceite

- [ ] **CA1 — Tamanho da entrada:** dado um campo de entrada acima de 20.000 caracteres ou a soma de entrada + histórico acima de 60.000 caracteres, então a resposta é `400` (webhook: `413`, sem criar run) e o modelo não é chamado; dentro dos limites o comportamento atual se mantém.
- [ ] **CA2 — Tokens de saída por geração:** dada qualquer chamada ao modelo (resposta, decisão do loop, plano de aprovação), então ela respeita o limite de tokens de saída; uma geração cortada pelo limite é sinalizada no histórico do run e nunca tratada como sucesso silencioso.
- [ ] **CA3 — Orçamento de tokens por run:** dado um run em que a soma de tokens de **todas as chamadas ao modelo feitas em nome do run** (e da tool `openai`) alcance o orçamento, então nenhuma nova chamada é iniciada e o run termina `exhausted` com o motivo "token budget reached" (status `failed`; `POST /agents/:id/run` responde `502` como na spec 009, CA12b); o excesso máximo é o de uma geração. Chamadas ao modelo que specs posteriores introduzirem também contam no orçamento.
- [ ] **CA4 — Contabilização:** dado qualquer run, então o histórico guarda tokens de entrada e de saída (valores do provider, ou estimativa conservadora marcada como estimada quando o provider não informar) e o Run history os exibe; runs anteriores a esta entrega continuam listados com os campos vazios.
- [ ] **CA5 — Frequência e simultaneidade:** dado acima de 5 runs simultâneos ou 30 runs iniciados por minuto pela mesma conta, então um run manual recebe `429` e um webhook recebe `429`; um disparo de cron ou de cadeia é descartado com registro no log de eventos de segurança (spec 016), sem criar run; dado acima de 10 chamadas por minuto ao webhook do mesmo agente, então a chamada recebe `429` sem criar run; runs `awaiting_approval` (spec 015) não contam como simultâneos.
- [ ] **CA6 — Tempo máximo rígido:** dado um run (single shot, loop ou plano) cuja chamada ao modelo ou a uma tool trave ou demore, quando o tempo máximo (120 s) for atingido, então a chamada em curso é **interrompida**, o processo filho de tool é encerrado, o run termina `exhausted` com o motivo "time limit reached" e a duração total não passa do limite mais a tolerância de 5 s; `POST /agents/:id/run` responde `502` genérico. Isto **substitui** a frase "uma chamada em curso não é interrompida" do CA9 da spec 009.
- [ ] **CA7 — Relógio e aprovação:** dado um run com aprovação (spec 015), então o tempo de espera pela decisão humana **não** conta no limite; ao aprovar, a execução começa com o tempo e o orçamento de tokens inteiros.
- [ ] **CA8 — Limites não desligáveis:** dado um limite configurado por ambiente com valor ausente, inválido, zero ou negativo, então vale o padrão seguro; nenhum limite pode ser desativado por configuração nem por agente.
- [ ] **CA9 — Verificação do limite atual:** dado o limite de tempo configurado hoje, então o valor efetivo (padrão 120 s e a variável que o altera) está documentado e provado por teste com modelo e tool lentos simulados (CA6), e a diferença entre o comportamento anterior ("só entre etapas") e o novo fica registrada no relatório final.
- [ ] **CA10 — Evals:** dado o comando de evals da spec 016, então a suíte inclui casos determinísticos (modelo e tools simulados, sem custo) para tamanho de entrada, tokens por geração, orçamento, frequência, simultaneidade, tempo máximo e configuração inválida.
- [ ] **CA11 — Web:** dado o Run history, então cada run mostra os tokens consumidos (com indicação de estimativa) e o motivo de `exhausted` por orçamento ou tempo; dados os erros `400`, `413` e `429`, então o console mostra mensagens claras em en-US, sem detalhes internos.

## 5. Contratos / impacto técnico

- **API/endpoints:** nenhum endpoint novo. `POST /agents/:id/run` e o webhook ganham os códigos `400`/`413`/`429` descritos; `AgentRun` ganha tokens de entrada/saída (com indicação de estimativa) e indicação de geração truncada, nulos em runs antigos.
- **Modelo de dados:** campos aditivos no histórico de runs; contadores de frequência/simultaneidade em memória do processo (sem persistência nesta versão).
- **UI:** tokens por run e mensagens de erro de limite no console.
- **Configuração/env:** limites da seção 4 configuráveis por ambiente com padrão seguro (nomes no plano; documentar em `.env.example`).
- **Rollout/rollback:** sem feature flag; limites ativos por padrão e não desligáveis (CA8). Migration aditiva; voltar o código preserva os dados.

## 6. Riscos e dependências

- **Valores sem medição:** os padrões são propostas; muito baixos geram falsos erros, muito altos não protegem. Mitigação: contabilização (CA4) permite ajustar com dados reais. Dono: produto.
- **Estimativa de tokens:** sem dados do provider a contagem é aproximada (conservadora). Dono: engenharia.
- **Interromper chamada em curso:** pode deixar efeitos parciais (ex.: comando de S.O. já iniciado). Mitigação: encerrar o processo filho e registrar no histórico. Dono: engenharia.
- **Limites em memória por instância:** valem por processo; com várias instâncias o limite efetivo multiplica. Aceito (uma instância hoje). Dono: engenharia.
- **Mudança do contrato do loop:** substitui parte do CA9 da spec 009. Mitigação: atualizar a spec 009 na mesma mudança. Dono: engenharia.
- Dependências: contas por conta e log de eventos de segurança (spec 016), loop e estados (009), aprovação (015), cache (014). Parte do épico: [.plans/016-agent-security-breakdown.md](../.plans/016-agent-security-breakdown.md).

## 7. Plano de testes

- **Testes automatizados:** tamanho (campo, agregado, webhook), tokens por geração, orçamento (incluindo chamadas do plano e da tool `openai`), contabilização real e estimada, frequência e simultaneidade por conta e por agente no webhook, tempo máximo com modelo e tool lentos simulados (inclusive single shot), relógio com aprovação, configuração inválida, web (tokens, mensagens de erro, run antigo sem campos novos).
- **Evals:** CA10.
- **QA manual:** (1) enviar entrada gigante e histórico longo → recusados; (2) agente com loop forçado e orçamento baixo → `exhausted` por token budget; (3) simular modelo lento e conferir que o run termina em até 125 s; (4) chamar o webhook em laço → `429`; (5) conferir os tokens no Run history.

## 8. Decisões abertas

1. **Valores padrão dos limites:** os da tabela da seção 4 são propostas, sem base em medição. Impacto: custo, usabilidade e falsos erros. Dono: usuário/produto.
2. **Estimativa de tokens quando o provider não informa:** proposto: estimativa conservadora marcada como estimada. Alternativa: recusar modelos sem contagem. Impacto: precisão do orçamento. Dono: engenharia.
3. **Disparo de cron/cadeia acima do limite:** proposto: descartar com registro. Alternativa: enfileirar para depois. Impacto: perda de execuções versus acúmulo. Dono: produto.
