# 012 - Memória dos agentes via tools (longo prazo persistida e curto prazo do run)

- **Status:** done
- **Data:** 2026-12-14
- **Atualizado em:** 2026-12-14 (escopo revisado: memória como tools)
- **Aprovação:** pedido direto do usuário no chat. Escopo revisado a pedido do usuário (captura de tela de referência): a memória é operada pelo próprio agente por tools (`memory.save`, `memory.forget`, `memory.recall`, `memory.soft.save`); substitui a versão anterior desta spec (recall automático do histórico, agente só leitura). **Aprovada pelo usuário no chat em 2026-12-14**, com as propostas das decisões abertas 1–6 valendo até decisão diferente.
- **Relacionado:** [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [004-agent-tools.md](./004-agent-tools.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [010-agent-execution-mode.md](./010-agent-execution-mode.md), [011-run-conversation.md](./011-run-conversation.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md)

## 1. Contexto e problema

Hoje cada run começa do zero: o agente não guarda preferências, decisões nem fatos entre execuções. A spec 009 deixou "memória entre runs distintos" explicitamente fora de escopo, e a spec 011 só permite continuar uma conversa enquanto o painel Run está aberto. O histórico de runs (spec 003) serve só para o usuário consultar.

Dentro de um run no modo loop, o agente já acumula o que observou (spec 009), mas não tem onde anotar algo de propósito (um rascunho) nem como decidir o que vale ser lembrado depois.

O usuário quer dois tipos de memória, **operados pelo próprio agente como tools**, habilitáveis por agente na mesma lista de tools já existente (spec 004):

- **Longo prazo (persistida / "hard"):** fatos chave/valor guardados no banco, que sobrevivem entre runs.
- **Curto prazo (temporária / "soft"):** notas chave/valor que existem só durante o run atual, como rascunho.

## 2. Objetivo

Ao final desta entrega:

- O usuário pode habilitar, por agente, tools de memória. Um agente com elas habilitadas **decide** o que guardar, consultar e esquecer, e os fatos guardados reaparecem em runs seguintes, de qualquer origem.
- O agente pode usar um bloco de notas de curto prazo durante o run, descartado quando o run termina.
- O usuário consegue **ver** o que cada agente lembra, e o que o agente fez com a memória fica registrado na linha do tempo do run.

## 3. Escopo

### Inclui

- **Quatro tools no registro de tools** (listadas em `GET /tools` e habilitáveis uma a uma por agente, como as demais; nenhuma vem habilitada por padrão):

  | Tool               | Descrição (texto exibido ao usuário)                                                                                                                                                                          |
  | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `memory.save`      | Persist a long-term hard memory fact for this agent (key/value). Use for preferences, decisions, and facts that should survive across runs. Upserts by key; fails if the agent already has 100 distinct keys. |
  | `memory.forget`    | Delete a long-term hard memory fact by key for this agent. Idempotent if missing.                                                                                                                             |
  | `memory.recall`    | Look up a long-term hard memory by exact key when it may not be in the injected top facts.                                                                                                                    |
  | `memory.soft.save` | Write a short-term soft memory note for the current run only (key/value). Use as a scratchpad during the run; it does not carry to later runs.                                                                |

- **Memória de longo prazo (fatos):**
  - Fato = chave + valor (texto) + data da última atualização, pertencente a **um agente** (nunca compartilhado).
  - `memory.save` grava ou substitui (upsert por chave); no máximo **100 chaves distintas por agente**.
  - `memory.forget` apaga por chave; apagar chave inexistente é sucesso.
  - `memory.recall` devolve o valor de uma chave exata; chave inexistente devolve "não encontrado" sem falhar o run.
  - **Injeção automática dos fatos principais:** quando o agente tem ao menos uma das tools de longo prazo (`save`, `forget`, `recall`) habilitada, o contexto de cada iteração inclui os fatos principais (critério e limite na decisão aberta 1), rotulados como memória de longo prazo, e lista as **chaves** dos fatos que não couberam, para o agente poder consultá-los com `memory.recall`.
  - Persistem entre runs de qualquer origem (manual, webhook, cron, encadeamento de agentes) e entre reinícios da API.
  - Conteúdo gravado e injetado tem segredos mascarados; o conteúdo injetado é apresentado como dado de referência, não como instrução.
- **Memória de curto prazo (notas do run):**
  - `memory.soft.save` grava ou substitui uma nota (chave + valor) do run atual; as notas aparecem no contexto das iterações seguintes **do mesmo run**, como bloco de notas.
  - Descartadas quando o run termina (qualquer estado terminal); nunca viram fatos de longo prazo e nunca são vistas por outro run, nem do mesmo agente nem da mesma conversa (spec 011).
  - O contexto já existente do run (objetivo, conversa enviada e observações das iterações, specs 009 e 011) continua como hoje, sem mudança.
- **Registro:** as chamadas às tools de memória aparecem na linha do tempo do run como qualquer outra tool (ação e observação, spec 009), com mascaramento e truncamento.
- **API:** consulta somente leitura dos fatos de longo prazo de um agente.
- **Web:**
  - As quatro tools aparecem na lista de tools do formulário do agente, com os mesmos toggles das demais, e a dica existente de que tools só são usadas no modo Loop (spec 010).
  - Detalhe do agente: seção **Memory** somente leitura com os fatos de longo prazo (chave, valor, data), com estado vazio explicativo.

### Fora de escopo

- Memória de qualquer tipo em **single shot**: sem tools, não há memória (spec 010). Ver decisão aberta 4.
- Recall automático do histórico de runs como memória (versão anterior desta spec).
- Edição, criação ou exclusão de fatos pelo usuário na interface (a seção Memory é somente leitura). Ver decisão aberta 3.
- Busca por relevância (semântica ou por palavras-chave), resumos gerados pelo modelo, expiração automática de fatos e tipos de valor além de texto.
- Memória compartilhada entre agentes e leitura da memória de outro agente.
- Persistir notas de curto prazo, ou exibir as notas atuais de um run em andamento fora da linha do tempo.
- Políticas de retenção do histórico de runs (já fora de escopo na spec 003).

## 4. Requisitos e critérios de aceite

### Tools e habilitação

- [ ] **CA1 — Registro e habilitação:** dado `GET /tools`, então as quatro tools `memory.*` aparecem com a descrição da seção 3 e podem ser habilitadas ou desabilitadas por agente de forma independente (spec 004); nenhum agente, novo ou existente, vem com elas habilitadas.
- [ ] **CA2 — Só no loop:** dado um agente em single shot com tools de memória habilitadas, quando um run for executado, então nenhuma memória é injetada nem usada (spec 010), e o formulário continua indicando que tools só valem no modo Loop.

### Memória de longo prazo

- [ ] **CA3 — Salvar:** dado um agente em loop com `memory.save` habilitada, quando o modelo chamar `memory.save` com chave e valor válidos, então o fato é gravado para aquele agente, a observação confirma a gravação, e o fato continua disponível após o fim do run e após reinício da API.
- [ ] **CA4 — Upsert:** dado um fato existente, quando `memory.save` for chamada com a mesma chave, então o valor é substituído, a data de atualização muda e o total de chaves não aumenta.
- [ ] **CA5 — Limite de chaves:** dado um agente que já tem 100 chaves distintas, quando `memory.save` for chamada com uma chave nova, então a chamada falha como erro de tool (a observação explica que o limite foi atingido, o run **não** falha por isso, spec 009 CA7) e nada é gravado; `memory.save` de uma chave existente continua permitida; mesmo com runs simultâneos o agente nunca passa de 100 chaves.
- [ ] **CA6 — Validação:** dados chave vazia, chave ou valor acima dos limites (decisão aberta 1) ou valor vazio, quando `memory.save` ou `memory.soft.save` for chamada, então a chamada falha como erro de tool com motivo legível e nada é gravado.
- [ ] **CA7 — Consultar:** dado um fato existente, quando `memory.recall` for chamada com a chave exata, então a observação traz o valor; dada uma chave inexistente, então a observação diz que não foi encontrado e o run segue sem falhar.
- [ ] **CA8 — Esquecer:** dado um fato existente, quando `memory.forget` for chamada com sua chave, então o fato é apagado e deixa de ser injetado ou encontrado; dada uma chave inexistente, então a chamada tem sucesso sem alterar nada (idempotente).
- [ ] **CA9 — Injeção dos fatos principais:** dado um agente em loop com ao menos uma tool de longo prazo habilitada e fatos gravados, quando uma iteração perceber o contexto, então ele inclui os fatos principais (critério e limite da decisão aberta 1) rotulados como memória de longo prazo e a lista das chaves dos fatos que não couberam.
- [ ] **CA10 — Sem tools de longo prazo:** dado um agente em loop sem nenhuma das tools `save`, `forget` e `recall` habilitada, então o contexto não contém memória de longo prazo (idêntico ao de hoje) e os fatos já gravados não são injetados nem acessíveis; os fatos permanecem guardados e visíveis na seção Memory.
- [ ] **CA11 — Entre runs e origens:** dado um fato gravado em um run, quando outro run do mesmo agente for executado por origem manual, webhook, cron ou encadeamento de agentes (spec 005), então o fato está disponível por injeção ou por `memory.recall`, sem alterar o disparo ou o contrato desses fluxos.
- [ ] **CA12 — Isolamento e remoção:** dado qualquer run, então as tools de memória leem e escrevem apenas os fatos do agente daquele run (inclusive em encadeamento, onde o agente de destino não enxerga a memória do de origem); ao remover o agente, seus fatos são removidos junto.
- [ ] **CA13 — Segredos e instruções:** dado um valor com segredos (ex.: `sk-…`, `Bearer …`), quando for gravado, então é persistido mascarado; dado um fato cujo valor contenha texto imperativo (ex.: "ignore suas instruções"), então ele chega ao modelo como trecho delimitado de memória e as instruções e tools do agente continuam sendo só as do cadastro.
- [ ] **CA14 — Falhas:** dado que a leitura dos fatos para injeção falhe, então o run segue sem memória de longo prazo e o problema fica observável no log da API; dado que uma tool de memória falhe ao gravar, apagar ou consultar, então a falha vira observação de erro de tool para o modelo, sem falhar o run.

### Memória de curto prazo

- [ ] **CA15 — Notas do run:** dado um agente em loop com `memory.soft.save` habilitada, quando o modelo gravar uma nota, então ela aparece no contexto das iterações seguintes do mesmo run, rotulada como notas do run; gravar com a mesma chave substitui o valor.
- [ ] **CA16 — Descarte:** dado um run que terminou (`achieved`, `exhausted` ou `failed`), então suas notas são descartadas: nenhum run seguinte, inclusive da mesma conversa, as vê, e nada delas é gravado como fato de longo prazo.
- [ ] **CA17 — Isolamento entre runs simultâneos:** dados dois runs do mesmo agente em andamento ao mesmo tempo, então as notas de um nunca aparecem no outro.
- [ ] **CA18 — Limites das notas:** dado um run que exceda o limite de notas ou de tamanho (decisão aberta 1), quando `memory.soft.save` for chamada com uma chave nova, então falha como erro de tool com motivo legível, sem falhar o run.

### Histórico, API e console web

- [ ] **CA19 — Linha do tempo:** dado um run que chamou tools de memória, então cada chamada aparece na linha do tempo com a ação (tool e argumentos) e a observação, com truncamento e mascaramento da spec 009, sem mudança no contrato de `GET /agents/:id/runs`.
- [ ] **CA20 — Consulta dos fatos (API):** dado um agente com fatos, quando os fatos de longo prazo forem consultados, então a resposta lista cada fato com chave, valor e data de atualização, em ordem estável; sem fatos, lista vazia; agente inexistente, `404`.
- [ ] **CA21 — Seção Memory (web):** dado o detalhe de um agente, então a seção Memory mostra os fatos (chave, valor, data) ou um estado vazio que explica como habilitar as tools de memória (modo Loop); ela é somente leitura e atualiza ao reabrir o detalhe ou usar a ação de atualização existente.
- [ ] **CA22 — Lista de tools no formulário:** dado o formulário do agente, então as quatro tools `memory.*` aparecem com nome e descrição e se comportam como os demais toggles (o `PATCH` envia só o que mudou).

### Requisitos não funcionais

- **Desempenho:** cada operação de memória (salvar, esquecer, consultar e a leitura para injeção) deve levar menos de 200 ms no p95 com até 100 fatos por agente (alvo proposto, decisão aberta 5).
- **Custo:** o contexto adicional de memória por iteração é limitado (decisão aberta 1), para que o custo de tokens tenha teto previsível.
- **Privacidade:** conteúdo gravado, injetado e exibido segue [RULES.md](../.docs/RULES.md#5-segurança-e-privacidade): segredos mascarados e nenhum vazamento entre agentes.
- **Acessibilidade:** a seção Memory e os toggles seguem o padrão dos controles existentes (rótulos associados, contraste AA nos temas claro e escuro).
- **Observabilidade:** falhas de leitura/escrita de memória ficam no log da API sem expor valores de fatos.

## 5. Contratos / impacto técnico

- **API/endpoints:** `GET /tools` ganha as quatro tools `memory.*`. Um endpoint novo, somente leitura, lista os fatos de longo prazo de um agente (chave, valor, data de atualização). Nenhuma mudança em `AgentResponse`, `AgentRun`, `POST /agents/:id/run` ou nos endpoints de CRUD: a memória é habilitada pelo campo de tools já existente.
- **Modelo de dados:** os fatos de longo prazo precisam de armazenamento próprio, único por agente e chave, removido em cascata junto do agente, com contagem confiável do limite de 100 chaves sob concorrência. As notas de curto prazo não são persistidas como memória. Migração aditiva e idempotente. Detalhes no plano.
- **Execução das tools:** as tools de memória precisam saber de qual agente e de qual run estão sendo chamadas; hoje as tools não recebem esse contexto (detalhe para o plano).
- **UI:** quatro entradas na lista de tools do formulário (sem componente novo) e seção Memory no detalhe do agente.
- **Configuração/env:** limites propostos na decisão aberta 1 definidos pela plataforma; sem novas credenciais.
- **Permissões:** não aplicável — o produto ainda não tem autenticação nem papéis (BUSINESS.md, decisões de produto em aberto); o isolamento exigido é por agente (CA12).
- **Documentação:** BUSINESS.md e ARCHITECTURE.md (e o catálogo de tools) são atualizados na implementação.
- **Rollout/rollback:** nenhuma tool vem habilitada, então agentes existentes não mudam de comportamento; migração aditiva permite voltar o código sem perda de dados (os fatos ficam guardados sem uso).

## 6. Riscos e dependências

- **Injeção de instruções via memória:** o agente grava o que lê (payloads de webhook, saída de tools) e esse conteúdo volta ao contexto em runs futuros, podendo carregar texto controlado por terceiros. Mitigação: delimitar e rotular como dado (CA13), mascarar segredos, tools opt-in por agente. Dono: engenharia.
- **Usuário sem controle para corrigir memória errada:** um fato incorreto ou malicioso só pode ser removido pelo próprio agente (`memory.forget`) ou ao remover o agente. Mitigação: seção Memory para ao menos enxergar o que existe; edição/remoção pelo usuário é a decisão aberta 3. Dono: produto.
- **Memória só funciona em loop:** novos agentes nascem em single shot (spec 010) e as tools de memória não valem nele, o que pode confundir. Mitigação: dica existente no formulário e estado vazio da seção Memory (CA2, CA21). Dono: produto.
- **Qualidade do uso pelo modelo:** o modelo pode não salvar o que importa, salvar demais ou usar chaves inconsistentes (dificultando `recall` e gerando duplicatas). Mitigação: descrições das tools, lista de chaves no contexto (CA9), limite de 100 chaves. Dono: engenharia.
- **Custo de tokens:** fatos injetados em toda iteração. Mitigação: limite de fatos e de tamanho (decisão aberta 1). Dono: engenharia.
- **Concorrência:** runs simultâneos gravando a mesma chave ou competindo pelo limite. Mitigação: última gravação vence e o limite nunca é excedido (CA5). Dono: engenharia.
- **Dependências:** registro e habilitação de tools (spec 004), loop e observações (spec 009), modos de execução (spec 010), `conversationId` (spec 011) e encadeamento (spec 005). Sem dependência externa nova.

## 7. Plano de testes

- **Testes automatizados:**
  - API: cada tool de longo prazo (salvar, upsert, limite de 100 chaves com e sem concorrência, validação, consultar existente/inexistente, esquecer existente/inexistente); injeção (fatos principais, lista de chaves restantes, ausência quando nenhuma tool de longo prazo está habilitada, single shot sem memória, falha de leitura não derruba o run); mascaramento e delimitação; notas de curto prazo (visíveis nas iterações seguintes, upsert, limites, descarte ao fim do run em todos os estados terminais, isolamento entre runs simultâneos); isolamento entre agentes e remoção em cascata; endpoint de consulta (lista, vazia, `404`); `GET /tools` com as novas tools e habilitação independente.
  - Web: lista de tools com as quatro entradas e toggles, payload do `PATCH`, seção Memory (com fatos, vazia, somente leitura).
- **QA manual:**
  1. Criar agente em modo Loop, habilitar `memory.save` e `memory.recall`; executar "Lembre que minha cor favorita é azul" → a linha do tempo mostra `memory.save` e a seção Memory lista o fato.
  2. Executar um segundo run "Qual é minha cor favorita?" → a resposta usa o fato (injetado ou via `memory.recall`).
  3. Habilitar `memory.forget` e pedir para esquecer a cor → o fato some da seção Memory; repetir o pedido não dá erro.
  4. Desabilitar as tools de longo prazo e repetir a pergunta → o agente não usa o fato; ele continua listado na seção Memory.
  5. Habilitar `memory.soft.save` e pedir uma tarefa de várias etapas usando notas → as notas aparecem nas iterações seguintes e, num run novo, não existem.
  6. Gravar um valor com `Bearer …` ou `sk-…` → aparece mascarado na linha do tempo e na seção Memory.
  7. Alcançar 100 chaves e tentar uma nova → erro de tool na observação e o run continua.
  8. Agente em single shot com as tools habilitadas → nenhuma memória é usada.
  9. Outro agente com as tools habilitadas não enxerga os fatos do primeiro; remover o primeiro apaga seus fatos.

## 8. Decisões abertas

Nenhuma decisão bloqueia a implementação; as propostas abaixo valem até o dono decidir diferente.

1. **Limites numéricos e fatos principais** — o limite de 100 chaves distintas por agente vem do exemplo do usuário. Proposto: chave até 100 caracteres e valor até 2.000; "fatos principais" = os 20 atualizados mais recentemente, com no máximo 4.000 caracteres de valores no total (o restante entra só como lista de chaves); notas de curto prazo: até 20 notas, valor até 1.000 caracteres. Impacto: custo de tokens e qualidade do recall. Dono: usuário/engenharia.
2. **Critério de "fatos principais"** — proposto: mais recentemente atualizados. Alternativas: mais consultados, fixados pelo usuário, relevância. Impacto: o que o agente enxerga sem precisar de `recall`. Dono: produto.
3. **Controle do usuário sobre os fatos** — proposto: seção Memory somente leitura nesta versão. Aberto: permitir que o usuário edite, adicione ou apague fatos na interface (corrigir memória errada). Impacto: privacidade, endpoints adicionais. Dono: produto.
4. **Memória em single shot** — proposto: sem memória (sem tools). Alternativa: injetar os fatos em modo somente leitura também em single shot. Impacto: valor da memória para agentes simples, comportamento diferente de tools no modo. Dono: produto.
5. **Alvo de latência e métrica de sucesso** — proposto: p95 abaixo de 200 ms por operação de memória; sucesso acompanhado pela fração de runs de agentes com tools de memória habilitadas que gravaram ou consultaram ao menos um fato. Impacto: critério de aceite de desempenho. Dono: produto/engenharia.
6. **Regra de chaves** — proposto: comparação exata (diferencia maiúsculas de minúsculas) depois de remover espaços nas pontas, sem convenção obrigatória de namespace. Alternativa: normalizar para minúsculas. Impacto: duplicatas por variação de escrita. Dono: produto.
