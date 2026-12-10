# 005 - Trigger "Agent" (encadeamento de agentes)

- **Status:** in-progress
- **Data:** 2026-12-10
- **Atualizado em:** 2026-12-10
- **Aprovação:** pedido direto do usuário no chat; aguardando aprovação desta spec.
- **Implementação:** API (`agents.service.ts`, `agent-runtime.service.ts`, migration `006`) e web (formulário, detalhe e Run history) com testes passando. Decisões abertas adotadas com os valores propostos (profundidade 5; todo run bem-sucedido dispara; entrada = texto do output). Pendente: verificação real com PostgreSQL e modelo.
- **Relacionado:** [001-agent-crud.md](./001-agent-crud.md), [002-web-agent-console.md](./002-web-agent-console.md), [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md)

## 1. Contexto e problema

Hoje um agente só é executado por ação manual, webhook ou cron (specs 001 e 003). Não há como compor fluxos em que o resultado de um agente alimente outro. O usuário quer um novo tipo de trigger, **Agent**: ao final da execução de um agente, outro agente é disparado automaticamente.

## 2. Objetivo

Permitir configurar, em cada agente, que outro agente ativo seja executado ao final de cada run, escolhido por dropdown no console web, com registro do encadeamento no histórico de runs.

## 3. Escopo

### Inclui

- Novo bloco de trigger `agent` (junto de `webhook` e `cron`; os três são independentes e combináveis), com o agente-alvo escolhido.
- Disparo ao final de qualquer run do agente de origem (manual, webhook, cron ou outro agente) que termine com sucesso; o output do run de origem é a entrada do agente-alvo.
- Novo valor de origem de run `agent` no histórico, identificando qual agente originou o disparo.
- Web: no formulário, ao ativar o trigger Agent, exibir um dropdown com todos os agentes **ativos** (status `active`), exceto o próprio agente; no detalhe, exibir o agente-alvo configurado.
- Proteção contra ciclos e cadeias infinitas.

### Fora de escopo

- Disparo condicional (por falha, por conteúdo do output) e múltiplos agentes-alvo por trigger.
- Template/transformação do output antes de passar ao agente-alvo.
- Retry durável, fila ou execução distribuída do encadeamento.
- Visualização gráfica da cadeia.

## 4. Requisitos e critérios de aceite

- [ ] **CA1 — Configurar:** dado um agente, quando o cliente salvar `trigger.agent` habilitado com um agente-alvo existente e ativo, então a configuração é persistida e retornada no agente; sem `webhook`/`cron` o agente continua válido.
- [ ] **CA2 — Validação:** dado `trigger.agent` habilitado, quando o alvo estiver ausente, não existir, estiver em `draft` ou for o próprio agente, então a API retorna `400` com o campo inválido e não persiste nada.
- [ ] **CA3 — Disparo:** dado o agente A com trigger Agent apontando para B (ativo), quando um run de A terminar com sucesso, então B é executado automaticamente tendo o output de A como entrada, e o run de B aparece no histórico de B com origem `agent` referenciando A.
- [ ] **CA4 — Falha na origem:** dado o agente A com trigger Agent, quando o run de A falhar, então B não é disparado.
- [ ] **CA5 — Falha no alvo:** dado que o run de B disparado por A falhe, então a falha é registrada no histórico de B e o run de A permanece `succeeded`.
- [ ] **CA6 — Alvo indisponível em runtime:** dado que B foi removido ou passou a `draft` depois da configuração, quando A terminar, então nenhum run de B é criado, o motivo é registrado de forma observável e o run de A não é afetado.
- [ ] **CA7 — Cadeia:** dado A→B→C, quando A terminar, então B e C executam em sequência, cada um recebendo o output do anterior; uma cadeia que exceda o limite de profundidade (decisão aberta 1) é interrompida com registro observável, sem criar novo run.
- [ ] **CA8 — Ciclos:** dado que o salvamento de um trigger criaria um ciclo (A→B→A), então a API retorna `400`; ciclos formados por mudanças posteriores (ex.: reativação) são cortados em runtime pelo limite de profundidade.
- [ ] **CA9 — Dropdown:** dado o formulário de um agente, quando o usuário ativar o trigger Agent, então um dropdown lista todos os agentes ativos exceto o atual, mostra estado vazio ("No active agents available") quando não houver, e exige seleção antes de salvar.
- [ ] **CA10 — Remoção/desativação:** dado um agente com trigger Agent, quando o usuário desativar o trigger, então nenhum agente é disparado ao final dos próximos runs; remover o agente-alvo não impede salvar ou executar o agente de origem (aplica-se CA6).
- [ ] **CA11 — Não bloqueante:** dado o agente A com trigger Agent, quando A for executado manualmente, então a resposta do run de A é entregue sem esperar a conclusão do run de B.
- [ ] **CA12 — Compatibilidade:** dado um agente existente sem `trigger.agent`, então seu comportamento e contrato continuam inalterados; o status do agente de origem não condiciona o encadeamento (coerente com a spec 003, em que webhook/cron não dependem do status).
- [ ] **CA13 — Detalhe e histórico:** o detalhe mostra o agente-alvo (com nome) e o Run history exibe a tag de origem "Agent" com o nome do agente que disparou.

## 5. Contratos / impacto técnico

- API/endpoints: contrato de agente (create/update/response) ganha `trigger.agent: { enabled: boolean, agentId: string }`; `AgentRun.source` ganha o valor `agent` e um campo com o id do agente de origem (nulo nas demais origens). Nenhum endpoint novo. A restrição atual de valores de origem no histórico precisa aceitar `agent` (migration; detalhes no plano).
- Modelo de dados: trigger continua em JSONB; histórico de runs precisa guardar o agente de origem. Detalhes no plano.
- UI: seção de trigger do formulário e do detalhe; tag de origem no Run history (tokens `--tag-*` nos temas claro e escuro).
- Configuração/env: possível variável para o limite de profundidade (decisão aberta 1).

## 6. Riscos e dependências

- Riscos: loops infinitos e custo de modelo descontrolado (mitigação: CA2, CA7, CA8); a saída de um agente vira entrada de outro sem filtro, sujeita a prompt injection entre agentes (mitigação: o output é tratado como entrada comum do agente-alvo; as tools habilitadas nele, como `run_command` da spec 006, seguem suas próprias restrições).
- Dependências: histórico de runs (spec 003) e status do agente (spec 003).

## 7. Plano de testes

- Testes automatizados: validação (alvo ausente/draft/próprio/ciclo), disparo no sucesso, não disparo na falha, alvo indisponível, limite de profundidade, tag de origem; web: dropdown (lista, vazio, exclusão do próprio agente), payload do PATCH, detalhe.
- QA manual: criar A e B ativos, configurar A→B, executar A manualmente e conferir o run de B com origem `agent`.

## 8. Decisões abertas

1. **Limite de profundidade da cadeia** — padrão proposto: 5 saltos. Impacto: custo e proteção contra loops. Dono: usuário/produto.
2. **Quais runs disparam o encadeamento** — proposto: todos os que terminam com sucesso (manual, webhook, cron, agent). Impacto: execuções inesperadas. Dono: usuário.
3. **Formato da entrada do agente-alvo** — proposto: apenas o texto do output. Impacto: perda de contexto sobre a origem. Dono: produto.
