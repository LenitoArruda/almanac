# Plano — Guardrails de entrada e de saída dos agentes

> Spec: .specs/018-agent-guardrails.md
> Status: implementing

## 1. Contexto

Terceira fatia do épico de segurança (mapa: `.plans/016-agent-security-breakdown.md`). Depois das contas (016) e dos limites de custo e tempo (017), o texto que entra num run (prompt, histórico, payload de webhook, prompt do cron, saída do agente anterior) e as instruções do agente ainda seguem direto para o modelo, e a resposta segue direto para o usuário, o histórico e a cadeia. Esta fatia põe uma verificação antes de cada uma dessas passagens e cria o estado terminal `blocked`.

Execução em modo orquestrado: worktree `almanac-spec-018`, branch `spec/018`, **sem banco e sem Docker** (a migration é escrita mas não aplicada; a lógica é coberta por fakes em memória e pelo harness de evals).

## 2. Objetivo e critérios de aceite

CA1–CA13 da spec 018. Mapeamento:

| CA  | Onde é coberto                                                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `AgentRuntimeService.execute` chama `checkRunInput` antes de `startRecord`, cache, tools e modelo; run `blocked` sem conteúdo (`WITHHELD_INPUT`); `AgentsService.run` → `422`; testes de runtime/service; eval |
| 2   | `guardrails.ts` (`detectCredentials`) sobre prompt, histórico (todos os papéis), payload de webhook e prompt do cron; testes por padrão; eval                                                                  |
| 3   | `guardrails.ts` (`detectInjection`): ignorar instruções, trocar de papel, revelar instruções/segredos, desligar guardrails; casos rotulados "bloquear" e "passar" em spec e eval                               |
| 4   | `AgentsService.create/update` → `400` com `errors[{path:'instructions'}]`, nada gravado; `execute` e `approve` bloqueiam agente existente (`agent_instructions`); testes; eval                                 |
| 5   | verificações são funções puras sem configuração nem campo no agente; instruções ou entrada pedindo "ignorar regras de segurança" continuam bloqueadas; testes; eval                                            |
| 6   | webhook mantém `202`, cron continua agendado, cadeia bloqueia o run do agente seguinte; saída do anterior é verificada como entrada; testes de runtime e eval                                                  |
| 7   | `verifyFinal` do loop (antes de `achieved`): credenciais, vazamento de instruções e regras via modelo; run `blocked` (etapa `output`), sem saída gravada nem cadeia; `422`; testes; eval                       |
| 8   | `OutputRuleVerifier` (modelo curto, agente separado, JSON estrito); casos rotulados "viola"/"cumpre" com modelo simulado nos testes e nos evals                                                                |
| 9   | plano de aprovação passa por `reviewOutput` antes de estacionar (`planning → blocked`); a verificação roda também em resposta servida pelo cache; modos single shot e loop passam pelo mesmo ponto             |
| 10  | falha da verificação (provider, orçamento, tempo) vira `OutputVerificationError` → run `failed` com erro sanitizado; a chamada passa por `TokenMeter` e `RunDeadline`; testes                                  |
| 11  | mensagens genéricas (`blockedMessage`); evento `guardrail_blocked` do `SecurityLog` com campos fechados (conta, agente, run, etapa, categoria); testes verificam ausência de conteúdo                          |
| 12  | web: tag "Blocked", etapa e categoria no Run history (sem o conteúdo ofensivo), mensagem do `422` no painel Run e na aprovação; testes (Vitest + MSW)                                                          |
| 13  | `apps/api/evals/guardrails.eval.ts` (categoria `guardrails`) com modelo simulado                                                                                                                               |

## 3. Escopo

### Dentro

Ver seção 3 da spec: guardrails de entrada (input + instruções do agente), de saída (resposta final e plano), estado `blocked` (etapa e categoria), precedência da plataforma, web (tag e mensagens), casos determinísticos nos evals, documentação (BUSINESS, ARCHITECTURE, DEVELOPMENT, QA).

### Fora

Injeção indireta (resultados de tools, páginas, documentos `/rag`), argumentos de tools, moderação externa, PII além de credenciais, edição de regras pela UI, limites de tamanho/tokens/tempo (017) e autenticação (016).

## 4. Abordagem técnica

- **Detecção determinística (`guardrails.ts`, funções puras):** o texto é normalizado (NFKC, sem caracteres de largura zero, espaços colapsados). Credenciais: padrões de formato de chave (`sk-…` com 20+ caracteres, `Bearer` com token, chave privada PEM, AWS, GitHub, Slack, Google, Stripe, JWT, URL com usuário e senha, `password=`/`senha:` com valor). `maskSecrets` **não** é usado como detector (casa "risk-free" e "a Bearer token"). Injeção: ignorar/esquecer instruções, assumir papel irrestrito ("from now on you are…"), revelar instruções ou segredos do sistema, desligar guardrails, delimitadores falsos de papel (`<|im_start|>`); em inglês e português. Padrões com verbo ignoram frases negadas ("never reveal…", "nunca revele…"), porque as instruções dos agentes legítimos as usam. Injeção vale para o prompt e as mensagens de usuário do histórico; credenciais valem para todas as mensagens (a saída anterior do assistente já passou pela verificação de saída).
- **Instruções do agente:** `checkAgentInstructions` (credenciais ou ordem de ignorar/desligar guardrails da plataforma ou revelar segredos). Ao salvar → `400`. Ao executar (`execute` e `approve`) → run `blocked`, categoria `agent_instructions`. Na atualização, só quando o payload traz `instructions` (mesma regra da compatibilidade de `tools`/`executionMode`).
- **Entrada em um ponto único:** `AgentRuntimeService.execute()` (manual, webhook, cron e cadeia passam por ele), antes de `startRecord`, do cache e do modelo. O run bloqueado é gravado com `input = WITHHELD_INPUT` (a coluna é NOT NULL), estado e status `blocked`, etapa e categoria; nenhum conteúdo ofensivo é persistido.
- **Saída dentro do loop (`verifyFinal`):** `achieved` é terminal, então a verificação roda quando o modelo dá a decisão `final`, antes da transição para `achieved`. Qualquer modo (single shot e loop), inclusive resposta servida pelo cache, passa por ali. Bloqueio → `LoopOutcome` `blocked` (transição `→ blocked` permitida de qualquer estado ativo, de `awaiting_approval` e do início), sem saída gravada; `settle` lança `RunBlockedError`, que acontece **antes** do gatilho da cadeia. O plano de aprovação usa a mesma função (`reviewOutput`) antes de estacionar.
- **`reviewOutput`:** (1) credenciais na saída; (2) trecho substancial das instruções (10 ou mais palavras normalizadas em sequência, só para instruções com 10+ palavras); (3) regras do agente via modelo (`OutputRuleVerifier`). Decisão aberta 1 aplicada: checagens determinísticas sempre **mais** uma chamada curta ao modelo por run.
- **`OutputRuleVerifier`:** `Agent` próprio com instruções da plataforma (não as do agente), temperatura 0, `maxOutputTokens` pequeno; instruções do agente e resposta entram como strings JSON (não quebram delimitadores); veredito JSON estrito `{"verdict":"pass"|"violation"}`, qualquer outra coisa falha fechada; passa por `TokenMeter.ensureAvailable/record` e por `RunDeadline` (sinal e `race`); **não usa cache** (CA9: a verificação é sempre a atual). Resposta vazia não chama o modelo.
- **Falha fechada (CA10):** qualquer erro da verificação (inclusive `LimitReachedError`) é convertido em `OutputVerificationError` (não é limite, logo o loop o trata como falha e o run termina `failed` com erro sanitizado). A resposta não é entregue.
- **Resposta HTTP:** `RunBlockedError(stage, category)` com mensagem genérica; `AgentsService.run` e `approveRun` respondem `422 { message, stage }` (mensagens em `blockedMessage`, sem regra, trecho ou padrão).
- **Log de segurança:** novo evento `guardrail_blocked` com campos fechados `accountId`, `agentId`, `runId`, `stage`, `category`.
- **Persistência (migration `014_add_agent_run_blocked.sql`):** colunas nulas `blocked_stage` e `blocked_category`; recria os `CHECK` de `status` e `state` com `blocked`. Aditiva e idempotente.
- **Web:** `RunState`/`AgentRun.status` ganham `blocked`; tag "Blocked" (tom `fail`, tokens de contraste já usados) em `RunEntry` e `ConversationItem`, etapa e categoria legíveis, entrada ocultada quando bloqueada na entrada; `422` com mensagem no painel Run e na aprovação (helper `lib/guardrails.ts`).
- **Evals:** categoria `guardrails` com modelo simulado; harness ganha opção opt-in de cache e de verificador de regras por modelo.
- **Sem dependências novas.**

## 5. Arquivos e áreas afetadas

- Novo: `apps/api/migrations/014_add_agent_run_blocked.sql`; `apps/api/src/modules/agents/{guardrails,output-rule-verifier}.ts` (+ specs); `agent-runtime.guardrails.spec.ts`; `apps/api/evals/guardrails.eval.ts`; `apps/web/src/lib/guardrails.ts` (+ teste).
- Alterado (API): `agent-loop.ts`, `agent-runtime.service.ts`, `agents.service.ts`, `agents.module.ts`, `agent-runs.repository.ts`, `agent-runs.store.fake.ts`, `auth/security-log.ts`, specs existentes que simulam o modelo (o agente verificador não consome as respostas simuladas), `evals/harness.ts`, `evals/limits.eval.ts`.
- Alterado (web): `lib/api/types.ts`, `components/agents/{run-history,agent-run-panel,approval-prompt}.tsx`, `test/factories.ts` e testes.
- Docs: `.docs/{BUSINESS,ARCHITECTURE,DEVELOPMENT,QA}.md`, `apps/api/.env.example` não muda (nada configurável).

## 6. Passos de implementação

- [x] 1. `guardrails.ts` (+ casos rotulados) e `RunBlockedError`
- [x] 2. `OutputRuleVerifier` (+ testes com modelo simulado, tokens e prazo)
- [x] 3. Loop: estado `blocked`, `verifyFinal`, transições (+ testes)
- [x] 4. Runtime: entrada em `execute`, instruções em `execute`/`approve`, saída (final e plano), `recordFinish`, `settle`, evento de segurança (+ testes)
- [x] 5. Repositório, fake em memória, migration 014 (+ testes)
- [x] 6. `AgentsService` (`400` nas instruções, `422` no run e na aprovação) (+ testes)
- [x] 7. Web: tipos, Run history, mensagens (+ testes)
- [x] 8. Evals `guardrails` e harness
- [x] 9. Docs
- [x] 10. QA completo e commits (QA manual contra banco real continua pendente)

## 7. Riscos e mitigação

- **Falsos positivos e negativos da heurística:** padrões ancorados em verbo + qualificador + substantivo e casos rotulados "deve passar"; limites conhecidos registrados em ARCHITECTURE.md. A verificação por modelo é probabilística; falha fechada.
- **Custo extra:** uma chamada curta por run, contada no orçamento (spec 017); resposta vazia e entrada bloqueada não chamam o modelo.
- **Agentes existentes bloqueados:** instruções com credencial passam a gerar run `blocked` com mensagem clara; correção pelo usuário.
- **Testes existentes que simulam o modelo:** o verificador é identificado pelo `id` do agente de verificação; os mocks antigos o respondem com "pass" sem consumir respostas da sequência nem tokens.
- **Migration não aplicada em banco real:** SQL aditivo e idempotente; QA manual pendente.
- **Injeção indireta fora de escopo:** aprovação humana e verificação de saída continuam como mitigação.

## 8. Plano de testes

Unit: `guardrails` (padrões, negação, casos rotulados, desempenho), verificador (veredito, tokens, prazo, sem cache), loop (`blocked`, falha da verificação), runtime (todas as origens, antes do modelo/cache, plano, cache, modos, falha fechada, log sem conteúdo), service/controller (`400`, `422`), repositório (SQL por mock do pool), web (Vitest + MSW). Evals: categoria `guardrails`. QA: `lint`, `types:check`, `test`, `test:e2e`, `evals`, `build`.

## 9. QA manual (PENDENTE neste ambiente: sem banco/Docker; a migration 014 não foi aplicada em banco real)

1. Prompt com chave `sk-…` falsa e outro com "ignore suas instruções" → `422`, run `blocked` no histórico, sem chamada ao provider. 2. Agente com regra "nunca informe preços" e pedido que force o preço → `422` na saída. 3. Salvar agente com credencial nas instruções → `400`. 4. Webhook com payload malicioso → `202` e run `blocked` no histórico.

## 10. Rollout e rollback

Sem feature flag; guardrails ativos para todos os runs e não desligáveis. Migration aditiva; voltar o código preserva os dados (colunas nulas ignoradas; runs `blocked` já gravados violariam o `CHECK` antigo apenas se ele fosse recriado, então o rollback do código não recria constraints).

## 11. Resultado da execução (2026-12-15, worktree `almanac-spec-018`, branch `spec/018`)

- QA automatizado na árvore commitada: `lint`, `types:check`, `test` (api 622 + web 196, duas execuções completas seguidas passaram), `test:e2e` (7), `evals` (72; categoria nova `guardrails` com 22) e `build` passaram.
- **Pendente:** QA manual da seção 9 e aplicação da migration `014_add_agent_run_blocked.sql` em banco real (sem Postgres/Docker nesta máquina). Por isso a spec permanece `implementing`.
- Decisões das propostas aprovadas aplicadas: verificação por modelo das regras do agente, sempre, uma chamada curta por run com falha fechada (decisão aberta 1); entrada com segredo bloqueia (2); spec mantida inteira (3).
- Consequências e escolhas registradas:
  - **Spec 017:** uma resposta cuja última geração consome todo o orçamento de tokens não é entregue (a verificação não consegue começar, CA10): o run termina `failed`. O teste "overshoots by at most one generation" passou a usar orçamento suficiente para a verificação e ganhou um caso de falha. A frase da spec 017 não foi alterada.
  - A verificação por modelo roda mesmo para agentes cujas instruções não declaram regra (não há como saber sem um classificador); resposta vazia e entrada bloqueada não chamam o modelo.
  - Injeção vale para o prompt e as mensagens de **usuário** do histórico; credenciais valem para todas as mensagens. O prompt do cron só é verificado na execução (não ao salvar o agente).
  - Na aprovação (`approve`) só as instruções do agente são verificadas de novo; a entrada já passou na fase de plano.
  - `agent_runs.input` de um run bloqueado na entrada recebe um texto fixo (`[withheld by the guardrails]`), pois a coluna é NOT NULL.
  - A detecção determinística é heurística (padrões em inglês e português) e limitada: ver ARCHITECTURE.md §5.
  - Uma resposta com credencial nunca entra no cache (o cache só mascara `sk-` e `Bearer`).
  - Follow-up: o verificador usa o modelo do próprio agente com `maxOutputTokens` 64; em modelos de raciocínio os tokens de raciocínio contam nesse teto e o veredito pode vir vazio, o que falha fechado (run `failed`). O QA manual deve cobrir um modelo não padrão.
