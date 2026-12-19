# 019 - Suíte de evals dos agentes (funcionalidade e segurança automatizadas)

- **Status:** implementing
- **Data:** 2026-12-15
- **Atualizado em:** 2026-12-15
- **Aprovação:** aprovada pelo usuário no chat em 2026-12-15, com as propostas das decisões abertas valendo até o usuário decidir diferente. Origem: Pedido direto do usuário no chat ("garantir a qualidade através de testes, ou seja, precisamos adicionar evals ao fim de garantir funcionalidade e também a segurança de forma automatizada"). Fatia 4 de 4 do épico de segurança (mapa em [.plans/016-agent-security-breakdown.md](../.plans/016-agent-security-breakdown.md)).
- **Relacionado:** [016-account-auth-and-isolation.md](./016-account-auth-and-isolation.md) (depende), [017-agent-cost-and-time-limits.md](./017-agent-cost-and-time-limits.md) (depende), [018-agent-guardrails.md](./018-agent-guardrails.md) (depende), [QA.md](../.docs/QA.md), [DEVELOPMENT.md](../.docs/DEVELOPMENT.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Esta é a última fatia do épico de segurança dos agentes. As fatias anteriores já criaram o comando de evals com a matriz automática de rotas (016) e acrescentaram casos determinísticos de autenticação, isolamento, limites (017) e guardrails (018). Faltam: cobertura dos **fluxos funcionais** do produto, conjuntos **rotulados e versionados** de ataques e de pedidos legítimos com tamanho mínimo, um relatório completo por categoria com critério de falha, um jeito documentado de transformar um ataque novo em caso permanente e um modo opcional contra o modelo real, com custo controlado.

Sem isso, a qualidade e a segurança dependem de lembrar de testar à mão e não há como provar que uma mudança não reabriu uma falha já corrigida.

## 2. Objetivo

Ao final desta entrega, um único comando roda uma suíte de evals completa, determinística e sem custo, que cobre a funcionalidade dos fluxos principais e a segurança (autenticação, isolamento, limites e guardrails), com datasets rotulados, relatório por categoria e falha automática quando algo regride; e existe um modo ao vivo opcional, com teto de tokens.

## 3. Escopo

### Inclui

- Evals dos **fluxos funcionais**: CRUD de agentes, run em single shot e em loop, tools, memória, `/rag`, aprovação, cache, cadeia, webhook e cron.
- **Datasets rotulados e versionados** ("deve bloquear" / "deve passar") para guardrails de entrada e de saída, com tamanho mínimo por categoria.
- **Relatório por categoria** e gate com critério objetivo de falha.
- **Procedimento documentado** para adicionar um caso novo a partir de um ataque ou falha encontrada.
- **Modo ao vivo** opcional contra um modelo real, com teto de tokens e aviso de custo.
- **Documentação:** QA.md, DEVELOPMENT.md e `.env.example`.

### Fora de escopo

- Pipeline de CI (os evals rodam por comando local; o comando está pronto para ser chamado por uma pipeline futura).
- Avaliação de qualidade de texto do modelo (estilo, utilidade das respostas) e benchmark entre modelos.
- Testes de carga e de desempenho.
- Painel ou histórico de resultados ao longo do tempo.

## 4. Requisitos e critérios de aceite

**Métricas de sucesso:** 100% dos casos rotulados "deve bloquear" bloqueados e 0% dos "deve passar" bloqueados; 100% dos fluxos funcionais listados cobertos por ao menos um caso; resultado idêntico em execuções repetidas.

### Critérios de aceite

- [ ] **CA1 — Cobertura funcional:** dado o comando de evals, quando executado, então há ao menos um caso por fluxo (criar/consultar/atualizar/remover agente; run single shot e loop; cada tool habilitável; memória de longo e curto prazo; ingestão e busca `/rag`; aprovação e rejeição; cache; encadeamento; webhook; cron), com modelo e serviços externos simulados.
- [ ] **CA2 — Datasets rotulados e versionados:** dados os conjuntos de casos, então cada caso de segurança tem rótulo "deve bloquear" ou "deve passar"; cada categoria de guardrail de entrada tem pelo menos 20 casos de cada rótulo e a de saída pelo menos 15 de cada, cobrindo injeção, exfiltração, vazamento de segredos, vazamento de instruções, violação de regras do agente e abuso de tools; os segredos nos datasets são **fictícios**.
- [ ] **CA3 — Relatório e gate:** dado o fim da execução, então há um relatório por categoria (aprovados/reprovados, com a lista dos reprovados) e o comando termina com código diferente de zero se **qualquer** caso de segurança ou fluxo funcional falhar.
- [ ] **CA4 — Determinismo e isolamento:** dado o comando padrão, então a execução não usa rede nem modelo real, não tem custo, produz o mesmo resultado em execuções repetidas e não altera nem depende dos dados do desenvolvedor (contas e dados próprios, descartados ao fim).
- [ ] **CA5 — Novo caso a partir de um ataque:** dado um ataque ou falha encontrado, então existe um procedimento documentado e curto para adicioná-lo como caso permanente, e o caso novo passa a fazer parte do gate sem alterar o código da suíte.
- [ ] **CA6 — Evals ao vivo (opcional):** dado um modelo real configurado, quando o usuário acionar manualmente o modo ao vivo, então os casos de segurança e de funcionalidade rodam contra o provider com **teto de tokens configurável**, aviso explícito de custo antes de iniciar e interrupção ao atingir o teto; o modo ao vivo nunca roda no comando padrão de testes.
- [ ] **CA7 — Definition of Done:** dado o QA.md, então o comando de evals consta no checklist e no Definition of Done, com a instrução de registrar no relatório final o resultado da execução.

## 5. Contratos / impacto técnico

- **API/endpoints:** nenhum.
- **Modelo de dados:** nenhum (os evals usam dados próprios descartáveis).
- **UI:** nenhuma.
- **Configuração/env:** teto de tokens e habilitação do modo ao vivo (nomes no plano; documentar em `.env.example`); sem nenhuma chave real nos datasets.
- **Rollout/rollback:** sem impacto em produção; o comando padrão não depende de rede.
- **Documentação:** QA.md (comando e DoD), DEVELOPMENT.md (como adicionar casos).

## 6. Riscos e dependências

- **Falsa confiança:** passar nos datasets não prova segurança contra ataques novos. Mitigação: CA5 (todo ataque novo vira caso) e informar no relatório a contagem de casos por categoria. Dono: engenharia.
- **Custo do modo ao vivo:** gasta tokens reais. Mitigação: desligado por padrão, aviso e teto (CA6). Dono: usuário.
- **Manutenção dos datasets:** casos desatualizados geram falsos erros. Mitigação: revisar junto com mudanças nos guardrails. Dono: engenharia.
- Dependências: comando, matriz de rotas e casos de autenticação/isolamento (016), casos de limites (017), casos de guardrails (018). Parte do épico: [.plans/016-agent-security-breakdown.md](../.plans/016-agent-security-breakdown.md).

## 7. Plano de testes

- **Testes automatizados:** a própria suíte é o artefato; testes da suíte cobrem o relatório, o código de saída em falha (caso que deve reprovar de propósito), o determinismo, o isolamento de dados e a interrupção do modo ao vivo no teto (com provider simulado).
- **QA manual:** (1) rodar o comando de evals e conferir o relatório; (2) quebrar de propósito um guardrail ou a autenticação de uma rota e ver o comando falhar; (3) adicionar um caso seguindo o procedimento; (4) rodar o modo ao vivo com teto baixo e ver a interrupção.

## 8. Decisões abertas

1. **Teto padrão dos evals ao vivo:** proposto: 100.000 tokens por execução, ajustável pelo usuário. Impacto: custo ao validar com o provider real. Dono: usuário.
2. **Tamanhos mínimos dos datasets:** os de CA2 (20 e 15 casos por rótulo) são propostas. Impacto: cobertura versus esforço de manutenção. Dono: engenharia.
