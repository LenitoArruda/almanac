# 009 - Loop do agente (Perceber → Raciocinar → Agir → Observar → Iterar) com estado, objetivo e transições

- **Status:** done
- **Data:** 2026-12-10
- **Atualizado em:** 2026-12-10
- **Aprovação:** pedido direto do usuário no chat; implementação solicitada pelo usuário (`implement-me`), adotando as propostas das decisões abertas 1, 2, 6 e 7 (Mastra só como cliente do modelo; limites 10/120 s/2.000; sem flag; 502 no esgotamento).
- **Relacionado:** [001-agent-crud.md](./001-agent-crud.md), [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [004-agent-tools.md](./004-agent-tools.md), [005-agent-trigger-chain.md](./005-agent-trigger-chain.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [BUSINESS.md](../.docs/BUSINESS.md)

## 1. Contexto e problema

Hoje um run é uma chamada única ao runtime de agentes (Mastra): a plataforma entrega o prompt e só recebe de volta o texto final. O ciclo de decisão do agente (quando chamar uma tool, quantas vezes, quando parar) acontece **dentro** do Mastra e é opaco: não há como saber em que etapa o agente está, o que ele tentou, por que parou, nem impor limites próprios. O histórico de runs (spec 003) guarda só entrada e saída final, e a spec 004 deixou explicitamente fora o registro das chamadas de tool.

O usuário quer que o **loop do agente seja da plataforma**, fora da Mastra, com cinco etapas explícitas — Perceber, Raciocinar, Agir, Observar, Iterar — e com um modelo de execução observável: **estado atual**, **objetivo** e **transições** entre estados.

## 2. Objetivo

Ao final desta entrega:

- Todo run de agente é conduzido por um loop controlado pela plataforma, com as cinco etapas, limites de parada e término bem definido.
- Cada run tem um **objetivo** explícito, um **estado atual** consultável e um **registro de transições** que explica, passo a passo, como o agente chegou ao resultado.
- O console web exibe esse estado e a linha do tempo das transições no histórico de runs.

## 3. Escopo

### Inclui

- **Loop de execução** com o ciclo abaixo, repetido até o objetivo ser atingido ou um limite ser alcançado:
  1. **Perceber:** montar o que o agente "sabe" naquele momento — objetivo do run, instruções do agente, tools habilitadas e o resumo das iterações anteriores (ações e observações).
  2. **Raciocinar:** o modelo decide o próximo passo: chamar uma tool habilitada (com seus argumentos) **ou** declarar o objetivo atingido com a resposta final.
  3. **Agir:** executar a tool escolhida.
  4. **Observar:** registrar o resultado da ação (sucesso ou erro) como observação.
  5. **Iterar:** avaliar se o objetivo foi atingido ou se algum limite foi alcançado; se não, iniciar nova iteração em Perceber.
- **Objetivo (goal):** o que o run precisa alcançar — o texto de entrada do run (prompt manual, payload de webhook ou prompt do cron) — e o critério de término: o modelo declarar o objetivo atingido, com a resposta final.
- **Estado atual:** todo run possui exatamente um estado a cada instante, consultável durante a execução e após o término.
- **Transições:** registro ordenado de cada mudança de estado com estado de origem, estado de destino, motivo e instante.
- **Limites de parada:** número máximo de iterações e tempo máximo total do run, com valores padrão da plataforma.
- **Aplicação a todos os runs:** manual, webhook, cron (e, quando existir, agente — spec 005). Um agente sem tools habilitadas conclui em uma iteração.
- **Histórico enriquecido:** o run guarda objetivo, estado final, número de iterações e transições; o run passa a existir no histórico desde o início (estado em andamento), não só ao final.
- **Web:** no Run history, tag de estado, contador de iterações e linha do tempo das transições (com ação e observação de cada iteração).
- **Independência da Mastra:** a ordem das etapas, as condições de parada, os limites e a gestão de estado são responsabilidade da plataforma e não dependem do laço interno de tools da Mastra (ver decisão aberta 1 sobre o papel que a Mastra ainda possa ter).

### Fora de escopo

- Planejamento multi-etapa explícito (plano prévio com lista de tarefas), sub-objetivos e hierarquia de objetivos.
- Streaming em tempo real das etapas (o estado em andamento é consultado por atualização do histórico, não por push).
- Cancelamento manual de um run em andamento, pausa/retomada e execução durável após reinício da API.
- Memória entre runs distintos (cada run começa do zero).
- Aprovação humana de ações (human-in-the-loop) e novas tools.
- Edição de limites do loop pela interface (nesta versão são da plataforma; ver decisão aberta 2).
- Visualização gráfica da máquina de estados.

## 4. Requisitos e critérios de aceite

### Modelo de estados

Estados de um run:

| Estado       | Tipo     | Significado                                                      |
| ------------ | -------- | ---------------------------------------------------------------- |
| `perceiving` | ativo    | Montando o contexto da iteração (etapa Perceber)                 |
| `reasoning`  | ativo    | Aguardando a decisão do modelo (etapa Raciocinar)                |
| `acting`     | ativo    | Executando a tool escolhida (etapa Agir)                         |
| `observing`  | ativo    | Registrando o resultado da ação (etapa Observar)                 |
| `iterating`  | ativo    | Avaliando objetivo e limites (etapa Iterar)                      |
| `achieved`   | terminal | O modelo declarou o objetivo atingido                            |
| `exhausted`  | terminal | Limite de iterações ou de tempo alcançado sem atingir o objetivo |
| `failed`     | terminal | Erro não recuperável (ex.: falha do provider do modelo)          |

Transições permitidas (qualquer outra é inválida e nunca deve ocorrer):

| De             | Para         | Motivo registrado                                      |
| -------------- | ------------ | ------------------------------------------------------ |
| (início)       | `perceiving` | run iniciado                                           |
| `perceiving`   | `reasoning`  | contexto montado                                       |
| `reasoning`    | `acting`     | modelo escolheu uma tool                               |
| `reasoning`    | `achieved`   | modelo declarou o objetivo atingido (resposta final)   |
| `reasoning`    | `iterating`  | decisão inválida do modelo (sem ação executável)       |
| `acting`       | `observing`  | ação concluída (sucesso ou erro da tool)               |
| `observing`    | `iterating`  | observação registrada                                  |
| `iterating`    | `perceiving` | objetivo não atingido e limites respeitados            |
| `iterating`    | `exhausted`  | limite de iterações alcançado                          |
| qualquer ativo | `exhausted`  | limite de tempo alcançado (verificado entre as etapas) |
| qualquer ativo | `failed`     | erro não recuperável                                   |

Uma **iteração** é uma passagem completa por Perceber → Raciocinar → (Agir → Observar) → Iterar; quando o modelo declara o objetivo atingido em Raciocinar, essa passagem conta como uma iteração. O limite máximo de N iterações significa que a iteração N+1 nunca começa.

Mapeamento para o status já existente do run: `achieved` → `succeeded`; `exhausted` e `failed` → `failed`; run em andamento → `running` (novo valor).

### Critérios de aceite

- [ ] **CA1 — Ciclo completo:** dado um agente ativo com uma tool habilitada e um objetivo que exige usar a tool, quando o run for executado, então as etapas ocorrem na ordem Perceber → Raciocinar → Agir → Observar → Iterar, o loop repete até o modelo declarar o objetivo atingido e o run termina em `achieved` com a resposta final como saída.
- [ ] **CA2 — Sem tools:** dado um agente sem tools habilitadas, quando o run for executado, então ele conclui em uma única iteração (Perceber → Raciocinar → `achieved`), sem passar por Agir/Observar, e a saída é a resposta do modelo.
- [ ] **CA3 — Objetivo:** dado qualquer run (manual, webhook ou cron), então o objetivo registrado no run é o texto de entrada daquele run (para webhook e cron, o mesmo prompt que o runtime já monta hoje, spec 003), e é incluído no contexto de todas as iterações.
- [ ] **CA4 — Estado atual:** dado um run em andamento, quando o histórico do agente for consultado, então o run aparece com status `running` e o estado ativo corrente (refletindo a última transição já registrada); dado um run terminado, aparece o estado terminal.
- [ ] **CA5 — Transições registradas:** dado um run terminado, então o histórico contém todas as transições em ordem cronológica, cada uma com estado de origem, estado de destino, motivo e instante, e a sequência respeita a tabela de transições permitidas.
- [ ] **CA6 — Observação de ação:** dado que o agente executou uma tool, então o registro mostra, para a iteração, qual tool foi chamada, os argumentos e o resultado observado (ou o erro), com cada argumento/observação truncado em até 2.000 caracteres (valor proposto na decisão aberta 2) e segredos mascarados (ex.: `sk-***`, `Bearer ***`).
- [ ] **CA7 — Erro de tool:** dado que a tool falhe, então o erro vira observação, o run **não** falha por isso e o modelo recebe a observação na iteração seguinte para decidir (tentar de novo, outra tool ou concluir).
- [ ] **CA8 — Limite de iterações:** dado um agente que nunca declara o objetivo atingido, quando o número máximo de iterações for concluído sem objetivo atingido, então o run termina em `exhausted`, com status `failed`, motivo legível ("iteration limit reached") e nenhuma nova iteração é iniciada.
- [ ] **CA9 — Limite de tempo:** dado um run cuja duração total ultrapasse o tempo máximo, então ele termina em `exhausted` com motivo legível ("time limit reached") e o run é marcado como `failed`. _Atualizado pela [spec 017](./017-agent-cost-and-time-limits.md) (CA6): o limite é rígido: uma chamada ao modelo ou tool em curso é interrompida quando o tempo máximo é atingido (antes, o tempo só era verificado entre as etapas e uma chamada travada não era interrompida), e a duração total não passa do limite mais 5 s de tolerância._
- [ ] **CA10 — Decisão inválida:** dado que o modelo devolva uma decisão que não seja nem uma tool habilitada com argumentos válidos nem a declaração de objetivo atingido (ex.: tool inexistente ou argumentos fora do schema), então a decisão vira observação de erro, o loop segue para Iterar e conta como iteração, sem executar nenhuma ação.
- [ ] **CA11 — Falha do modelo:** dado que a chamada ao modelo falhe (provider indisponível, chave inválida), então o run termina em `failed`, com erro sanitizado (sem chaves) e o contrato atual do `POST /agents/:id/run` é mantido (`502` com mensagem genérica).
- [ ] **CA12 — Contrato manual preservado:** dado um agente ativo, quando `POST /agents/:id/run` for chamado, então a resposta continua `200 { output }` com a resposta final, ainda síncrona; `draft` continua `409` e `input` inválido continua `400`.
- [ ] **CA12b — Run manual sem conclusão:** dado um run manual que termine em `exhausted`, então `POST /agents/:id/run` retorna `502` com mensagem genérica indicando que o agente não concluiu o objetivo (sem detalhes internos), e o run fica no histórico com o motivo (ver decisão aberta 7).
- [ ] **CA13 — Histórico:** dado um agente com runs, quando `GET /agents/:id/runs` for consultado, então cada run inclui objetivo, estado, iterações e transições; runs anteriores a esta entrega continuam listados sem erro, sem transições e com campos novos vazios.
- [ ] **CA14 — Web:** dado um run no Run history, então a interface exibe a tag de estado (cores por estado nos temas claro e escuro, com contraste AA), o número de iterações e a linha do tempo das transições com a ação e a observação de cada iteração; um run `running` é exibido como em andamento e atualiza ao usar Refresh.
- [ ] **CA15 — Independência da Mastra:** dado o loop em execução, então as decisões de ordem, parada e limite não dependem do laço de tools interno da Mastra: a plataforma decide quando iterar e quando parar, mesmo que o runtime de modelo seja trocado.
- [ ] **CA16 — Compatibilidade com triggers:** dados webhook, cron e (spec 005) encadeamento de agentes, então continuam disparando como antes; o output de um run que termina em `achieved` é o que alimenta o próximo agente da cadeia, e runs em `exhausted`/`failed` não disparam a cadeia.
- [ ] **CA17 — Resiliência do registro:** dado que gravar uma transição falhe, então o run não é interrompido (registro best-effort, como na spec 003) e o problema fica observável no log da API.

## 5. Contratos / impacto técnico

- API/endpoints: nenhum endpoint novo. `AgentRun` (resposta de `GET /agents/:id/runs`) ganha `objective: string | null`, `state: 'perceiving' | 'reasoning' | 'acting' | 'observing' | 'iterating' | 'achieved' | 'exhausted' | 'failed' | null`, `iterations: number | null` e `transitions: [{ from: string | null, to: string, reason: string, at: string, iteration: number | null, action?: { tool: string, args: object }, observation?: string }]`; `AgentRun.status` ganha o valor `running`. Os campos novos são nulos/vazios em runs antigos. `POST /agents/:id/run` mantém request e response.
- Modelo de dados: o histórico de runs precisa guardar objetivo, estado, iterações e transições, e permitir atualização incremental enquanto o run está em andamento; compatível com runs existentes e com remoção em cascata junto do agente. Detalhes no plano.
- UI: Run history com tag de estado, contador de iterações e linha do tempo; tokens de cor para os estados nos temas claro e escuro.
- Rollout/rollback: sem feature flag; todos os runs passam pelo loop ao mesmo tempo. Migração aditiva (runs antigos preservados, campos novos vazios), o que permite voltar o código sem perda de dados. Aberto na decisão 6 se um modo de compatibilidade é necessário.
- Configuração/env: limites padrão de iterações e de tempo (valores propostos na decisão aberta 2); sem novas credenciais.

## 6. Riscos e dependências

- **Custo e latência:** cada iteração é uma chamada ao modelo; runs com tools passam a custar várias chamadas e `POST /agents/:id/run` pode demorar mais (já é síncrono). Mitigação: limites de iterações e de tempo; indicador "Running…" já existente. Dono: engenharia.
- **Mudança de comportamento em runs existentes:** agentes com tools passam a ser conduzidos pelo loop da plataforma, que pode se comportar diferente da Mastra. Mitigação: CA2, CA12 e CA16 garantem o contrato; QA comparando runs antes/depois. Dono: engenharia.
- **Qualidade da decisão do modelo:** a decisão (tool vs. concluir) depende de o modelo seguir um formato estruturado; modelos fracos podem errar. Mitigação: CA10 (decisão inválida vira observação) e limite de iterações. Dono: engenharia.
- **Dados sensíveis no histórico:** argumentos e resultados de tools passam a ser gravados. Mitigação: sanitização de segredos e truncamento de tamanho (RULES.md, seção 5). Dono: engenharia.
- **Tamanho do histórico:** linha do tempo longa por run aumenta o volume gravado. Mitigação: limite de iterações e de tamanho por observação; retenção/limpeza continua fora de escopo (spec 003). Dono: produto.
- **Execução em andamento perdida em reinício da API:** um run `running` pode ficar preso. Mitigação: fora de escopo nesta versão; registrar como limitação conhecida e tratar em evolução. Dono: produto.
- Dependências: histórico de runs e status (spec 003), registro de tools (spec 004), runtime de modelo atual; a spec 005 deve ser compatível (CA16).

## 7. Plano de testes

- Testes automatizados: loop (ciclo completo com tool, sem tools, erro de tool, decisão inválida, limite de iterações, limite de tempo, falha do modelo), máquina de estados (todas as transições permitidas e rejeição das inválidas), registro das transições (ordem, motivo, truncamento, sanitização), contrato de `POST /agents/:id/run` e de `GET /agents/:id/runs` (campos novos, runs antigos), web (tag de estado, linha do tempo, run em andamento, run antigo sem transições).
- QA manual: (1) agente ativo com `get_temperature` e pedido "temperatura atual em São Paulo" → conferir no Run history as iterações, a chamada da tool, a observação e o estado final `achieved`; (2) agente sem tools → uma iteração; (3) provocar limite (ex.: prompt que force repetição, com limite baixo de teste) → `exhausted`; (4) chave de provider inválida → `failed` sem vazar chave; (5) executar um run longo e dar Refresh para ver o estado em andamento.

## 8. Decisões abertas

1. **Papel da Mastra após a mudança** — "fora da Mastra" foi interpretado como: o controle do loop (ordem, parada, limites, estado) é da plataforma. Aberto: a Mastra ainda pode ser usada apenas como cliente do modelo (uma geração por etapa Raciocinar) ou deve ser substituída por chamadas diretas ao provider. Impacto: dependências, compatibilidade de modelos/providers e escopo do plano. Dono: usuário/engenharia.
2. **Limites padrão** — proposto: 10 iterações, 120 s por run e 2.000 caracteres por argumento/observação gravados, definidos pela plataforma. Aberto: se devem ser configuráveis por agente no futuro. Impacto: custo e latência. Dono: usuário/produto.
3. **Objetivo configurável no agente** — nesta versão o objetivo é a entrada do run. Aberto: se o agente deve ter um objetivo/critério de sucesso próprio (campo no cadastro) além do texto de entrada. Impacto: contrato de agente, formulário e prompt. Dono: produto.
4. **Visibilidade do estado em tempo real** — proposto: consulta por atualização do histórico (Refresh). Aberto: se streaming/atualização automática será necessário em seguida. Impacto: UX e arquitetura de entrega. Dono: produto.
5. **Run preso em `running` após reinício da API** — aceito como limitação nesta versão. Aberto: política de recuperação (marcar como `failed` na subida). Impacto: confiabilidade do histórico. Dono: engenharia.
6. **Flag de compatibilidade** — proposto: sem flag (todos os runs usam o loop). Aberto: se vale manter temporariamente o caminho antigo para rollback rápido. Impacto: complexidade de código vs. segurança de rollout. Dono: engenharia.
7. **Resposta do run manual quando o loop se esgota** — proposto: `502` com mensagem genérica (o run está `failed`, coerente com a spec 003). Alternativas: `200` com a última observação ou um status novo (ex.: `422`). Impacto: contrato do `POST /agents/:id/run` e tratamento de erro no painel Run. Dono: usuário/produto.
