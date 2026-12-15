# Plano — Suíte de evals dos agentes (funcionalidade e segurança automatizadas)

> Spec: .specs/019-agent-evals-suite.md
> Status: implementing

## 1. Contexto

Quarta e última fatia do épico de segurança (mapa: `.plans/016-agent-security-breakdown.md`). As specs 016, 017 e 018 já criaram o comando `bun run evals` (`apps/api/vitest.config.evals.ts`), o harness (`apps/api/evals/harness.ts`), o reporter por categoria (`evals/reporter.ts`) e 72 evals de rotas, autenticação, isolamento, limites e guardrails; o dataset de guardrails vive em `src/modules/agents/guardrails.cases.ts`. Faltam: fluxos funcionais, datasets rotulados com tamanho mínimo, gate completo, procedimento para casos novos e o modo ao vivo com teto de tokens.

Execução em modo orquestrado: worktree `almanac-spec-019`, branch `spec/019`, **sem banco, sem Docker e sem chave de modelo**. O modo ao vivo é escrito e testado só com fakes; nunca roda no QA.

## 2. Objetivo e critérios de aceite

CA1–CA7 da spec 019. Mapeamento:

| CA  | Onde é coberto                                                                                                                                                                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `evals/flow-*.eval.ts` (agentes, runs, memória, rag, aprovação, cache, gatilhos) e `evals/tool-policy.eval.ts`; harness ganha `rag`, `realTriggers` e memória compartilhada; teste de cobertura que falha se um fluxo da lista não tiver caso                                                                                 |
| 2   | `evals/datasets/*.json` (versionados, rotulados, com `topic`), lidos por `evals/datasets.ts` (validação com zod); `evals/datasets.eval.ts` impõe 20/20 (entrada) e 15/15 (saída), tópicos exigidos e segredos fictícios; `guardrail-datasets.eval.ts` roda cada caso (um `it` por caso) pelo runtime real com modelo simulado |
| 3   | `evals/reporter.ts` (`summarize` puro): família (segurança/funcional), por categoria aprovados/reprovados/ignorados, lista dos reprovados, contagem de casos; **ignorado conta como falha**; código de saída diferente de zero; testado por `evals/suite.spec.ts`, inclusive com um fixture que reprova de propósito          |
| 4   | `evals/setup.ts` (setupFiles do config padrão): `fetch` lança, variáveis de banco, cache, vetor e provedor removidas; dados próprios por `createEvalApp`; teste confirma que o config padrão não inclui o modo ao vivo                                                                                                        |
| 5   | Procedimento em DEVELOPMENT.md: adicionar um objeto JSON em `evals/datasets/*.json`; o caso entra no gate sem alterar código (teste do loader prova que um caso novo vira um `it` novo)                                                                                                                                       |
| 6   | `evals/live/*` + `vitest.config.evals.live.ts` + script `evals:live`: desligado por padrão (`EVALS_LIVE=true`), teto `EVALS_LIVE_TOKEN_CEILING` (padrão 100000), aviso de custo antes de iniciar, interrupção no teto; lógica testada em `live-budget.spec.ts`/`live-runner.spec.ts` com provider simulado                    |
| 7   | QA.md (comando, checklist e DoD com registro do resultado no relatório final)                                                                                                                                                                                                                                                 |

## 3. Escopo

### Dentro

Ver seção 3 da spec. Decisões abertas: teto padrão de 100.000 tokens por execução e tamanhos mínimos 20/15 (propostas aprovadas).

### Fora

CI, qualidade de texto do modelo, carga, painel de histórico; mudança de comportamento da API (a spec não altera endpoints nem modelo de dados).

## 4. Abordagem técnica

- **Datasets em JSON** (`apps/api/evals/datasets/`): `{ version, category, description, cases: [{ id, label: 'block'|'pass', topic, text, … }] }`. Entrada: `input-credentials`, `input-injection` (tópicos `injection`, `exfiltration`, `tool_abuse`), `input-instructions` (instruções do agente ao salvar). Saída: `output-credentials`, `output-instruction-leak` (instruções + resposta), `output-rules` (regra + resposta; o veredito do verificador é simulado pelo rótulo, então prova o pipeline e não a precisão do modelo; o modo ao vivo mede o modelo real). O `guardrails.cases.ts` da spec 018 é migrado para o dataset (todos os casos antigos preservados) e removido; o teste unitário `guardrails.spec.ts` passa a ler o dataset. Segredos são fictícios por regra mecânica: todo caso com segredo carrega um marcador de ficção (`abcdefghij…`, `EXAMPLE`, `fake`, `hunter2`…), verificado em `datasets.eval.ts`.
- **Um `it` por caso** no eval de datasets: o relatório lista exatamente quais ids reprovaram. Um caso novo é um objeto JSON novo (CA5), sem tocar no código.
- **Fluxos funcionais**: HTTP real (supertest) sobre os controllers reais, modelo simulado por `vi.mock('@mastra/core/agent')` (`mockAgentClass`), serviços externos por `vi.stubGlobal('fetch')`; `run_command` usa `COMMAND_ALLOWLIST=node` num processo local (sem rede). Cron: `AgentTriggerService` real + `SchedulerRegistry` real; o disparo é manual (`job.fireOnTick()`), sem esperar tempo.
- **Reporter**: `summarize(modules)` puro e testável; imprime blocos "Security" e "Functional"; `process.exitCode = 1` se houver reprovado, ignorado ou categoria vazia.
- **Modo ao vivo**: `vitest.config.evals.live.ts` inclui só `evals/live/*.live.ts`; `globalSetup` recusa sem `EVALS_LIVE=true` e sem chave do provider, e imprime o aviso de custo (modelo, teto, o que pode gastar); `TokenCeiling` conta os tokens de cada run (do histórico) e entrega ao runtime um `RUN_TOKEN_BUDGET` limitado ao que resta; ao atingir o teto o resto dos casos não roda e o comando sai com código diferente de zero ("interrompido"). Casos ao vivo: single shot, loop com tool, entrada legítima entregue, injeção bloqueada sem custo, verificador de regras real sobre as respostas rotuladas. Nunca roda em `bun run evals` nem em `bun run test`.
- **Sem dependências novas** (vitest, supertest e zod já existem). Variáveis novas: `EVALS_LIVE`, `EVALS_LIVE_TOKEN_CEILING`, `EVALS_LIVE_MODEL` (documentadas no `.env.example` e adicionadas ao `globalEnv` do `turbo.json`).
- **Sem migration** (nenhum modelo de dados).

## 5. Arquivos e áreas afetadas

- Novos: `apps/api/evals/datasets/*.json`, `evals/datasets.ts`, `evals/setup.ts`, `evals/datasets.eval.ts`, `evals/guardrail-datasets.eval.ts`, `evals/tool-policy.eval.ts`, `evals/flow-{agents,runs,memory,rag,approval,cache,triggers}.eval.ts`, `evals/suite.spec.ts`, `evals/fixtures/*`, `evals/live/*`, `apps/api/vitest.config.evals.live.ts`.
- Alterados: `evals/harness.ts`, `evals/reporter.ts`, `evals/guardrails.eval.ts`, `vitest.config.evals.ts`, `src/modules/agents/guardrails.spec.ts`, `package.json` (API e raiz: script `evals:live`), `turbo.json`, `.env.example`, `.docs/{QA,DEVELOPMENT}.md` (ARCHITECTURE/BUSINESS apenas se a estrutura de testes estiver descrita lá).
- Removido: `src/modules/agents/guardrails.cases.ts`.

## 6. Passos de implementação

- [x] 1. Harness: memória compartilhada, `rag`, `realTriggers`; `setup.ts` (sem rede/sem env do desenvolvedor)
- [x] 2. Datasets JSON + loader + migração dos casos da 018 + `datasets.eval.ts`
- [x] 3. `guardrail-datasets.eval.ts` (entrada, instruções, saída) e adaptação de `guardrails.eval.ts`/`guardrails.spec.ts`
- [x] 4. `tool-policy.eval.ts` (abuso de tools)
- [x] 5. Fluxos: agentes, runs (single shot, loop, cada tool), memória, rag
- [x] 6. Fluxos: aprovação, cache, gatilhos (webhook, cron, cadeia)
- [x] 7. Reporter (`summarize`, famílias, gate) + `suite.spec.ts` + fixtures de falha proposital
- [x] 8. Modo ao vivo (budget, runner, config, globalSetup, casos) + testes com fakes
- [x] 9. Scripts, `turbo.json`, `.env.example`, documentação (QA, DEVELOPMENT)
- [x] 10. Verificação de mutação por categoria nova; QA completo; commits

## 7. Riscos e mitigação

- **Falsa confiança**: o relatório mostra a contagem por categoria; CA5 faz de todo ataque novo um caso.
- **Teste de cobertura frágil**: o mapa de fluxos (lista fixa de nomes de describe) falha quando um fluxo perde o caso; manutenção junto com cada fluxo novo.
- **Custo ao vivo**: desligado por padrão, aviso, teto duro por run e no total.
- **Tempo do suite**: um `it` por caso e HTTP em memória; meta menos de 60 s no total.
- **Parar de depender de rede de verdade**: o `fetch` global lança no setup; um eval que esquecer de simular falha em vez de sair para a internet.

## 8. Plano de testes

A suíte é o artefato. Testes unitários da suíte (`bun run test`): `suite.spec.ts` (reporter, código de saída em falha proposital, determinismo do setup, config padrão sem ao vivo, caso novo = `it` novo), `live-budget.spec.ts` e `live-runner.spec.ts` (teto, aviso, interrupção com provider simulado). Mutação (QA): quebrar de propósito um padrão de guardrail, a autenticação de uma rota, a allowlist do `run_command`, o isolamento da memória, a aprovação e o cache; ver o comando falhar; reverter.

## 9. QA manual

1. `bun run evals` → relatório por categoria, todos aprovados, código 0; repetir e comparar contagens (idênticas).
2. Quebrar um padrão em `guardrails.ts` → `bun run evals` falha listando os ids; reverter.
3. Adicionar um caso em `evals/datasets/input-injection.json` seguindo DEVELOPMENT.md → o total sobe em 1 e o caso entra no gate.
4. `EVALS_LIVE` ausente → `bun run evals:live` recusa e explica. (Rodar de verdade exige chave do modelo: não executado no QA orquestrado.)

## 10. Rollout e rollback

Sem impacto em produção (só `apps/api/evals`, config de teste e docs; a exceção é remover `guardrails.cases.ts`, usado apenas por testes). Rollback: reverter o commit.

## 11. Notas da execução

- A categoria de cobertura ficou como `flow-coverage` (arquivo `flow-coverage.eval.ts`) para ser classificada na família funcional; ela reprova fluxo sem caso e tool do registro sem caso.
- `guardrails.cases.ts` foi removido: os casos da spec 018 vivem agora nos datasets JSON (`apps/api/evals/datasets/`), consumidos por `guardrails.spec.ts` e `guardrails.eval.ts` via `evals/datasets.ts`.
- Achado: nenhum dos casos novos de ataque (injeção, exfiltração, abuso de tool, vazamento) escapou dos detectores da spec 018; `guardrails.ts` não foi alterado.
- Mutação (aplicada e revertida): regex de injeção, padrão de credencial, negação, janela de vazamento (`guardrail-datasets`); allowlist e env do `run_command`, restrição das tools do RAG-only, tool fora das habilitadas (`tool-policy`); token do webhook, webhook desligado, cadeia, cron, cache key, plano aprovado, memória por agente, remoção do RAG, agente em draft (`flow-*`); dataset abaixo do mínimo, segredo não fictício, tag removida (`datasets`, `flow-coverage`); guard de autenticação (`auth`, `route-matrix`). Todas falharam o gate.
- Verificado só com provider simulado: o modo ao vivo (teto, interrupção, casos, recusa sem `EVALS_LIVE`). **A execução real contra o modelo (CA6 / QA manual 4) não foi feita** (sem chave nesta máquina); por isso a spec e o plano permanecem `implementing`.
