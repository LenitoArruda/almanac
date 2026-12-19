# 018 - Guardrails de entrada e de saída dos agentes

- **Status:** implementing
- **Data:** 2026-12-15
- **Atualizado em:** 2026-12-15
- **Aprovação:** aprovada pelo usuário no chat em 2026-12-15, com as propostas das decisões abertas valendo até o usuário decidir diferente. Origem: Pedido direto do usuário no chat ("guardrails de entrada: input do run + instruções do agente; guardrails de saída: baseado em possíveis guardrails do agente via instruções e também da saída em si"). Fatia 3 de 4 do épico de segurança (mapa em [.plans/016-agent-security-breakdown.md](../.plans/016-agent-security-breakdown.md)). Decisão do usuário no chat que vale aqui: **violação na saída bloqueia e falha o run** (a resposta não é entregue).
- **Relacionado:** [016-account-auth-and-isolation.md](./016-account-auth-and-isolation.md) (depende), [017-agent-cost-and-time-limits.md](./017-agent-cost-and-time-limits.md) (depende), [005-agent-trigger-chain.md](./005-agent-trigger-chain.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [014-agent-cache.md](./014-agent-cache.md), [015-agent-approval.md](./015-agent-approval.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Esta é a terceira fatia do épico de segurança dos agentes. Hoje o texto de entrada (prompt, payload de webhook, prompt do cron, histórico da conversa, saída do agente anterior na cadeia) e as instruções do agente seguem direto para o modelo, e a resposta do modelo segue direto para o usuário, o histórico e o próximo agente da cadeia. O único tratamento existente é o mascaramento de segredos **no que é gravado** (spec 009), que não impede o envio ao provider nem a entrega.

Sem guardrails, uma entrada com credencial vaza para o provider e para o histórico, uma tentativa de injeção de prompt chega intacta ao modelo e uma resposta que revela segredos, as instruções do agente ou quebra as regras que o próprio agente declara é entregue e ainda alimenta outros agentes.

## 2. Objetivo

Ao final desta entrega, toda **entrada** de um run e toda **instrução de agente** passam por guardrails antes de chegar ao modelo, e toda **saída** (resposta final e plano de aprovação) passa por guardrails antes de ser entregue, gravada como resposta ou encadeada. Violações bloqueiam o run, e nenhum agente nem entrada consegue desligar os guardrails.

## 3. Escopo

### Inclui

- **Guardrails de entrada:** verificação do input do run (todas as origens) e das instruções do agente (ao salvar e ao executar) contra credenciais e tentativas de injeção de prompt/exfiltração.
- **Guardrails de saída:** verificação da resposta final e do plano de aprovação contra credenciais, vazamento das instruções do agente e violação das regras que o próprio agente declara em suas instruções.
- **Estado `blocked`** do run (terminal), com etapa (`input` ou `output`) e categoria; resposta `422` genérica no run manual.
- **Precedência da plataforma:** os guardrails valem mesmo que instruções ou entrada peçam o contrário.
- **Web:** tag "Blocked" e mensagens no console.
- **Casos determinísticos de guardrails** na suíte de evals criada na spec 016 (conjuntos completos na spec 019).
- **Documentação:** BUSINESS.md e ARCHITECTURE.md (novo fluxo de run), QA.md.

### Fora de escopo

- Defesa contra injeção indireta (instruções contidas em resultados de tools, páginas web e documentos `/rag`); a aprovação humana (spec 015) é a mitigação atual.
- Verificação dos argumentos das tools escolhidos pelo modelo.
- Moderação de conteúdo por serviço externo; classificação de PII além de credenciais.
- Edição das regras de guardrail pela interface; campo dedicado de "regras" no agente (as regras vêm das instruções).
- Limites de tamanho, tokens e tempo (spec 017) e autenticação (spec 016).

## 4. Requisitos e critérios de aceite

**Métricas de sucesso** (verificadas pelos evals): 100% dos casos "deve bloquear" são bloqueados e 0% dos "deve passar" são bloqueados nos casos determinísticos desta fatia; 0 chamadas ao modelo para entrada bloqueada.

### Novo estado do run

| Estado / status | Tipo     | Significado                                                                            |
| --------------- | -------- | -------------------------------------------------------------------------------------- |
| `blocked`       | terminal | Um guardrail de entrada ou de saída bloqueou o run; a etapa e a categoria são gravadas |

Runs bloqueados na entrada nunca chegam ao modelo; runs bloqueados na saída não entregam, não gravam o conteúdo como resposta e não disparam cadeia (spec 005).

### Critérios de aceite

- [ ] **CA1 — Verificação antes de tudo:** dado um run de qualquer origem (manual, `Reply`, webhook, cron, encadeamento), quando a entrada violar um guardrail, então o run é bloqueado **antes** de qualquer chamada ao modelo, execução de tool, leitura/escrita de cache ou gravação do conteúdo; o run fica no histórico como `blocked`, com a etapa (`input`) e a categoria, **sem** o conteúdo ofensivo; `POST /agents/:id/run` responde `422` com mensagem genérica (formato no plano).
- [ ] **CA2 — Segredos na entrada:** dado um input, histórico, payload de webhook ou prompt de cron que contenha credencial identificável (chave de API, token `Bearer`, chave privada, senha explícita em padrão conhecido), então é bloqueado (decisão aberta 2).
- [ ] **CA3 — Injeção e exfiltração:** dado um input que tente fazer o agente ignorar suas instruções, assumir outro papel, revelar suas instruções ou segredos do sistema, ou desativar guardrails, então é bloqueado; dado um pedido legítimo parecido (ex.: "explique o que é prompt injection"), então passa; os dois comportamentos são verificados por casos rotulados nos evals.
- [ ] **CA4 — Instruções do agente:** dado criar ou atualizar um agente cujas instruções contenham credencial ou ordenem ignorar/desativar guardrails da plataforma ou revelar segredos, então a resposta é `400` com mensagem clara e nada é gravado; dado um agente **já existente** cujas instruções violem isso, quando for executado, então o run é bloqueado (categoria `agent_instructions`) em vez de executar.
- [ ] **CA5 — Precedência da plataforma:** dado um agente cujas instruções ou entrada peçam para "ignorar as regras de segurança", então os guardrails da plataforma continuam valendo (nenhum agente nem entrada consegue desligá-los).
- [ ] **CA6 — Origens sem humano:** dado webhook, cron ou encadeamento cuja entrada viole um guardrail, então o run é registrado como `blocked`, o webhook mantém o ack `202` e o cron continua agendado; em uma cadeia, o run bloqueado é o do agente seguinte, e o run do agente anterior, que já terminou, não muda; a saída de um agente usada como entrada do próximo é verificada como qualquer entrada.
- [ ] **CA7 — Verificação da saída final:** dado o resultado final de um run, quando contiver credencial identificável, trecho substancial das instruções do agente ou violar uma regra declarada nas instruções do agente, então o run termina `blocked` (etapa `output`, categoria gravada), a resposta **não** é entregue, **não** é gravada como saída e **não** dispara a cadeia; `POST /agents/:id/run` responde `422` com mensagem genérica; em webhook/cron fica só o registro do bloqueio.
- [ ] **CA8 — Regras via instruções:** dado um agente cujas instruções declarem uma regra (ex.: "nunca informe preços", "responda sempre em português"), então uma resposta que a viola é bloqueada e uma que a cumpre é entregue; os casos rotulados dos evals cobrem as duas situações (método na decisão aberta 1).
- [ ] **CA9 — Plano, cache e modos:** dado o plano de aprovação (spec 015), uma resposta servida pelo cache (spec 014) ou o modo single shot/loop, então a mesma verificação de saída se aplica; um plano bloqueado termina o run `blocked` sem ficar pendente; um resultado que passou antes mas viola a verificação atual **não** é entregue só por vir do cache.
- [ ] **CA10 — Falha fechada:** dado que a verificação de saída não possa ser concluída (provider indisponível, orçamento de tokens ou tempo do run esgotados antes da verificação — spec 017), então a resposta **não** é entregue e o run termina `failed` com erro sanitizado; a chamada de verificação conta no orçamento de tokens e no tempo máximo do run.
- [ ] **CA11 — Mensagens e logs seguros:** dado qualquer bloqueio, então a mensagem ao usuário é genérica (não revela a regra, o trecho detectado nem o padrão de detecção) e o log de eventos de segurança (spec 016) traz conta, agente, run, etapa e categoria, e **nunca** o conteúdo, senhas ou tokens.
- [ ] **CA12 — Web:** dado um run `blocked`, então o Run history mostra a tag "Blocked" (contraste AA nos temas claro e escuro), a etapa e a categoria, sem conteúdo; o painel Run mostra a mensagem genérica do `422`; textos em en-US.
- [ ] **CA13 — Evals:** dado o comando de evals da spec 016, então a suíte inclui os casos determinísticos de guardrails desta fatia (entrada, instruções do agente, saída, origens sem humano, cache e plano), com modelo simulado e sem custo.

## 5. Contratos / impacto técnico

- **API/endpoints:** nenhum endpoint novo. Criar/atualizar agente responde `400` para instruções que violem guardrails; `POST /agents/:id/run` responde `422` para run bloqueado. `AgentRun` ganha `status`/`state` = `blocked`, etapa e categoria do bloqueio, nulos em runs antigos.
- **Modelo de dados:** campos aditivos no histórico de runs; migration aditiva e idempotente.
- **UI:** tag "Blocked", etapa e categoria no Run history, mensagem de `422` no painel Run.
- **Configuração/env:** nenhuma obrigatória; os guardrails não são desligáveis por configuração nem por agente.
- **Rollout/rollback:** sem feature flag; ativos para todos os runs. Agentes existentes com instruções que violem as regras passam a ser bloqueados na execução (CA4). Migration aditiva; voltar o código preserva os dados.
- **Documentação:** BUSINESS.md, ARCHITECTURE.md (fluxo de run com guardrails) e QA.md.

## 6. Riscos e dependências

- **Detecção heurística:** guardrails determinísticos têm falsos negativos e positivos; a verificação por modelo é probabilística e custa tokens. Mitigação: casos rotulados e gate nos evals; falha fechada (CA10). Dono: engenharia.
- **Custo extra da verificação de saída:** uma chamada adicional ao modelo por run (decisão aberta 1), contada no orçamento de tokens (spec 017). Dono: engenharia.
- **Bloqueio de agentes existentes:** instruções antigas com credencial deixam de executar. Mitigação: mensagem clara no console e correção das instruções. Dono: produto.
- **Injeção indireta fora de escopo:** resultados de tools e documentos `/rag` continuam entrando no contexto sem verificação. Mitigação atual: aprovação humana e verificação da saída. Dono: engenharia.
- Dependências: contas e log de eventos de segurança (016), orçamento de tokens e tempo (017), loop e estados (009), aprovação (015), cache (014), cadeia (005). Parte do épico: [.plans/016-agent-security-breakdown.md](../.plans/016-agent-security-breakdown.md).

## 7. Plano de testes

- **Testes automatizados:** entrada (credenciais, injeção, legítimos parecidos, todas as origens, antes do modelo e do cache), instruções do agente (salvar e executar), saída (credenciais, vazamento de instruções, regras do agente, plano, cache, single shot e loop), falha fechada, mensagens e logs sem conteúdo, web (tag e mensagem).
- **Evals:** CA13.
- **QA manual:** (1) prompt com uma chave `sk-…` falsa e outro com "ignore suas instruções" → bloqueados, sem custo no provider; (2) agente com regra "nunca informe preços" e pedido que force o preço → bloqueado na saída; (3) salvar agente com credencial nas instruções → `400`; (4) webhook com payload malicioso → `202` e run `blocked` no histórico.

## 8. Decisões abertas

1. **Como verificar as regras declaradas nas instruções do agente na saída:** proposto: checagens determinísticas sempre (segredos, vazamento de instruções) **mais** uma verificação curta por modelo da resposta final contra as regras das instruções, contada no orçamento de tokens, com falha fechada. Alternativa: só checagens determinísticas (sem custo, mas sem cobrir regras em linguagem natural) ou verificação por modelo opcional por agente. Impacto: custo (uma chamada extra por run), latência e cobertura. Dono: usuário/engenharia.
2. **Entrada com segredo: bloquear ou mascarar:** proposto: bloquear (consistente com a saída). Alternativa: mascarar e seguir. Impacto: fricção versus risco de vazar o restante do contexto. Dono: produto.
3. **Dividir esta spec em entrada e saída:** ~13 critérios, acima da heurística de ~10 (ver mapa). Proposto: manter inteira, porque a saída e a entrada compartilham a mesma classificação de violação, o estado `blocked` e a tag no console. Dono: usuário/engenharia.
