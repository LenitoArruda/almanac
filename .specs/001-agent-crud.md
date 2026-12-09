# 001 - CRUD de agentes com triggers

- **Status:** done
- **Data:** 2026-12-09
- **Relacionado:** [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [DEVELOPMENT.md](../.docs/DEVELOPMENT.md), [RULES.md](../.docs/RULES.md), [Plano](../.plans/001-agent-crud-plan.md)

## 1. Contexto e problema

O produto precisa de um ponto central para cadastrar e manter agentes customizados/privados. Hoje o repositório tem apenas a fundação do monorepo (`apps/api` scaffold NestJS) e não existe domínio, persistência nem endpoints de agentes (ver [BUSINESS.md](../.docs/BUSINESS.md)).

Sem o CRUD de agentes, não há como registrar a configuração base de um agente (identidade, instruções e forma de disparo), nem evoluir para execução e verificação nas próximas features.

## 2. Objetivo

Ao final desta entrega, deve ser possível criar, consultar, listar, atualizar e remover agentes pela API, com persistência em PostgreSQL como fonte de verdade. Cada agente poderá ter configuração de trigger (webhook e/ou cron) cadastrada e ativada: webhooks expõem um endpoint inbound acionável e cron jobs são agendados/atualizados/removidos conforme a configuração do agente. Quando um trigger dispara, o sistema invoca a execução mínima do agente pela camada de runtime Mastra e registra/retorna um aceite assíncrono (sem histórico completo de runs nesta v1).

## 3. Escopo

### Inclui

- CRUD de agentes via API (criar, listar, consultar por identificador, atualizar, remover).
- Persistência dos agentes em PostgreSQL (fonte de verdade).
- Modelo de agente com campos mínimos: `name`, `description`, `instructions` (system prompt) e `trigger`.
- Configuração de trigger por agente, com blocos independentes:
  - `webhook`: configuração inbound associada ao agente, com endpoint acionável pelo sistema.
  - `cron`: agendamento por expressão cron para disparo automático.
  - Um agente pode ter webhook, cron, ambos ou nenhum trigger.
- Ativação de triggers:
  - Ao criar/atualizar agente, registrar/atualizar o trigger ativo conforme configuração.
  - Ao remover agente (ou remover/desabilitar trigger na atualização), desativar/remover o trigger correspondente.
  - Ao receber chamada HTTP válida no endpoint de webhook do agente, disparar a execução mínima do agente.
  - Ao vencer o agendamento cron, disparar a execução mínima do agente.
- Contrato mínimo de disparo: invocação do runtime Mastra com configuração persistida do agente + entrada do trigger, com resposta de aceite assíncrono (`202 Accepted`) no webhook; sem streaming e sem persistência de histórico de runs nesta v1.
- Integração com Mastra.ai como camada de runtime/orquestração que consome a configuração do agente (PostgreSQL continua sendo a fonte de verdade; o CRUD não exige sincronização de estado interno além do necessário para configurar/runtime).
- Validação de entrada na borda e erros previsíveis (sem vazar detalhes internos).
- Contrato de API de alto nível documentado na seção 5.

### Fora de escopo

- Autenticação/autorização de usuários da API e multi-tenancy (assumir uso single-user/local nesta v1, conforme estado atual do produto).
- Interface web (`apps/web`).
- Execução avançada de agente (streaming, fila durável, retries sofisticados, histórico completo de runs, rastreamento de negócio detalhado por execução).
- Definição completa de "verificação" do agente (health check/teste de prompt/modelo) além do CRUD.
- Versionamento de prompts/configurações, publicação, marketplace ou compartilhamento.
- Suporte a múltiplos providers/modelos configuráveis por agente além do necessário para a integração mínima com Mastra.ai.
- Edição colaborativa, permissões por papel e auditoria completa.

## 4. Requisitos e critérios de aceite

### Cadastro e validação

- [ ] **CA1 — Criar agente (sucesso):** dado um payload válido com `name` e `instructions`, quando o cliente criar um agente, então a API persiste o agente e retorna `201` com identificador único, `name`, `description` (quando informada), `instructions`, `trigger` (quando informado) e timestamps de criação/atualização.
- [ ] **CA2 — Campos obrigatórios:** dado um payload sem `name` ou sem `instructions` (ou com valores vazios após normalização definida no plano), quando o cliente tentar criar um agente, então a API retorna erro de validação previsível indicando os campos inválidos/ausentes e não cria registro.
- [ ] **CA3 — Nome único:** dado um agente já existente com determinado `name`, quando o cliente tentar criar outro agente com o mesmo `name` ou atualizar um agente para um `name` já usado, então a API retorna erro de conflito previsível e não duplica o registro.
- [ ] **CA4 — Campos opcionais:** dado um payload sem `description` e/ou sem `trigger`, quando o cliente criar o agente, então a API cria o agente com sucesso e representa os campos ausentes como não definidos (`null`/ausente) de forma consistente no contrato.

### Consulta

- [ ] **CA5 — Listar agentes:** dado que existem agentes cadastrados, quando o cliente listar agentes, então a API retorna `200` com uma coleção de agentes em formato consistente, incluindo a configuração de trigger de cada agente.
- [ ] **CA6 — Consultar por id:** dado um agente existente, quando o cliente consultá-lo por identificador, então a API retorna `200` com os dados completos do agente.
- [ ] **CA7 — Não encontrado:** dado um identificador inexistente, quando o cliente consultar, atualizar ou remover o agente, então a API retorna erro "não encontrado" previsível (`404`) sem vazar detalhes internos.

### Atualização e remoção

- [ ] **CA8 — Atualizar agente:** dado um agente existente e um payload válido de atualização, quando o cliente atualizar o agente, então a API persiste as alterações, atualiza o timestamp de atualização e retorna `200` com o agente atualizado.
- [ ] **CA9 — Remover agente (hard delete):** dado um agente existente, quando o cliente removê-lo, então a API remove o registro (remoção física nesta v1), retorna confirmação de sucesso (`204` ou `200` conforme contrato final) e o agente deixa de aparecer em listagens/consultas subsequentes.
- [ ] **CA10 — Remoção desativa triggers:** dado um agente com trigger ativo (webhook e/ou cron), quando o cliente removê-lo, então os triggers associados deixam de ser acionáveis/agendados após a remoção; chamadas ao webhook removido retornam `404`.

### Triggers

- [ ] **CA11 — Configurar webhook:** dado um payload de agente com bloco `trigger.webhook` habilitado, quando o agente for criado/atualizado com sucesso, então o sistema persiste a configuração e disponibiliza um endpoint HTTP inbound identificável e não adivinhável para aquele webhook (contendo token/identificador gerado pelo sistema).
- [ ] **CA12 — Configurar cron:** dado um payload de agente com bloco `trigger.cron` habilitado e expressão cron válida, quando o agente for criado/atualizado com sucesso, então o sistema persiste a configuração e agenda o disparo conforme a expressão.
- [ ] **CA13 — Trigger inválido:** dado um payload com trigger malformado (estrutura desconhecida, `webhook`/`cron` inválido, expressão cron inválida ou ausente quando cron habilitado), quando o cliente criar/atualizar o agente, então a API retorna erro de validação previsível (`400`) e não persiste configuração inconsistente nem altera agendamento existente de forma parcial.
- [ ] **CA14 — Atualização de trigger:** dado um agente com trigger ativo, quando o cliente alterar, desabilitar ou remover a configuração de trigger na atualização, então o sistema aplica a nova configuração (substitui, desativa o anterior ou remove) sem deixar agendamentos/endpoints órfãos do estado anterior.
- [ ] **CA15 — Disparo por webhook (ack assíncrono mínimo):** dado um agente com webhook ativo, quando uma chamada HTTP `POST` válida for recebida no endpoint do webhook com payload JSON, então o sistema aceita a solicitação (`202 Accepted`), invoca a execução mínima do agente via runtime Mastra usando as `instructions`/configuração persistida e o payload recebido como entrada, e retorna um corpo de aceite sem resultado final de execução.
- [ ] **CA16 — Disparo por cron:** dado um agente com cron ativo, quando o horário configurado ocorrer, então o sistema invoca a execução mínima do agente via runtime Mastra usando a configuração persistida; falhas de execução não devem remover o agendamento válido e devem ser registradas de forma observável (log/telemetria), sem expor segredos.
- [ ] **CA17 — Ambos os triggers:** dado um agente configurado com `webhook` e `cron` habilitados, quando qualquer um dos dois disparos ocorrer, então o sistema executa o agente de forma independente, sem exigir que o outro trigger exista ou tenha sido disparado.

### Comportamento geral

- [ ] **CA18 — Persistência como fonte de verdade:** dado qualquer operação de escrita bem-sucedida, quando o cliente consultar o agente depois, então os dados retornados refletem exatamente o estado persistido no PostgreSQL.
- [ ] **CA19 — Isolamento de erros:** dado uma falha de validação, conflito ou recurso inexistente, quando a API responder, então o erro segue contrato previsível e não expõe stack trace, SQL, segredos ou detalhes internos.

## 5. Contratos / impacto técnico

- **API/endpoints (alto nível):**
  - `POST /agents` — criar agente.
  - `GET /agents` — listar agentes.
  - `GET /agents/:id` — consultar agente.
  - `PATCH /agents/:id` — atualizar agente (atualização parcial; campos não enviados permanecem inalterados).
  - `DELETE /agents/:id` — remover agente.
  - `POST /webhooks/agents/:webhookToken` (ou rota equivalente estável e não adivinhável) — endpoint inbound de disparo para agentes com webhook ativo.
  - O prefixo/versionamento da API (ex.: `/api/v1`) segue decisão arquitetural em aberto; o plano deve alinhar com o padrão adotado no projeto sem quebrar a clareza do contrato.
- **Modelo de dados (campos mínimos):**
  - `id`: identificador único (UUID recomendado; formato final no plano).
  - `name`: string obrigatória, única.
  - `description`: string opcional (`null`/ausente quando não informada).
  - `instructions`: string obrigatória (system prompt).
  - `trigger`: objeto opcional com blocos independentes (formato decidido):
    - `webhook`: objeto opcional. Quando habilitado, contém ao menos metadado necessário para expor/validar o endpoint (ex.: `enabled`, token/identificador não adivinhável gerado pelo sistema). Pode incluir configuração de auth simples/token no futuro.
    - `cron`: objeto opcional. Quando habilitado, contém ao menos `enabled` e `expression` (expressão cron válida).
    - Exemplo conceitual: `trigger: { "webhook": { "enabled": true }, "cron": { "enabled": true, "expression": "0 9 * * 1-5" } }`.
  - `createdAt` / `updatedAt`: timestamps automáticos.
- **Contrato mínimo de disparo (decidido para v1):**
  - Webhook: `POST` com corpo JSON; resposta `202 Accepted` com confirmação de aceite (sem resultado final da execução).
  - Cron: invocação interna do mesmo fluxo de execução mínima; sem resposta HTTP.
  - Execução mínima: chamar runtime Mastra com as instruções/configuração do agente e a entrada do trigger. Sem streaming e sem persistência de runs nesta v1.
- **Persistência:** PostgreSQL como fonte de verdade. Estratégia (ORM/query builder/migrations) definida no plano, respeitando opções first-party do Nest quando aplicável.
- **Integração Mastra.ai:** usada como runtime/orquestração para executar o agente quando um trigger disparar. A configuração do agente persistida no PostgreSQL é a entrada para essa camada. Pacote/SDK/forma de instanciação ficam para o plano.
- **UI:** sem impacto nesta entrega (`apps/web` fora de escopo).
- **Configuração/env:** novas variáveis serão necessárias para conexão com PostgreSQL e para configuração do runtime/Mastra (nomes e validação definidos no plano). Segredos apenas em `.env`.

## 6. Riscos e dependências

- **Riscos:**
  - O disparo assíncrono mínimo não dá visibilidade de resultado final da execução. **Mitigação:** retornar aceite explícito no webhook, registrar logs/telemetria e deixar histórico de runs para spec futura.
  - Duplicidade ou órfãos de agendamento cron ao atualizar/remover agentes. **Mitigação:** exigir reconciliação de trigger em toda escrita/remoção (CA10, CA14) e cobrir com testes.
  - Endpoint de webhook exposto pode receber chamadas indevidas/abuso. **Mitigação:** URL não adivinhável com token gerado pelo sistema; validar método/payload; deixar auth por segredo/assinatura como evolução (decisão aberta).
  - Acoplamento excessivo com Mastra.ai. **Mitigação:** manter PostgreSQL como fonte de verdade e isolar integração Mastra em fronteira de infraestrutura/runtime.
  - Falhas no runtime Mastra durante cron podem gerar perda silenciosa de execução. **Mitigação:** log/telemetria de erro e contrato claro de "sem retry durável" nesta v1.
- **Dependências:**
  - Decisão/infra de PostgreSQL disponível para desenvolvimento e testes.
  - Definição do pacote/abordagem Mastra.ai compatível com NestJS/ESM do projeto.
  - Definição do formato de cron aceito e timezone padrão.
  - Decisões arquiteturais em aberto em [ARCHITECTURE.md](../.docs/ARCHITECTURE.md): persistência, modelo de agente, execução, verificação e contrato de API.

## 7. Plano de testes

- **Testes automatizados:**
  - Unitários para validação de payload: campos obrigatórios, normalização básica, formato de `trigger`, cron inválido, blocos `webhook`/`cron` independentes.
  - Unitários para regras de negócio: criação, unicidade de `name`, atualização parcial, remoção, reconciliação de triggers e geração/uso de token de webhook.
  - Testes de integração HTTP da API cobrindo sucesso e falhas (`201/200/204`, `400` validação, `404` não encontrado, `409` conflito).
  - Testes do disparo: webhook `POST` válido retorna `202` e invoca runtime; webhook desconhecido/removido retorna `404`; cron agendado dispara invocação; atualização/remove desativa trigger antigo.
  - Mocks externos (Mastra/runtime e scheduler) com `vi.fn()` conforme padrão do projeto.
- **QA manual:**
  1. Ação: subir PostgreSQL local e a API com `.env` configurado. Esperado: API inicia sem erro e conecta ao banco.
  2. Ação: `POST /agents` com payload válido (`name`, `instructions`, `trigger.webhook.enabled=true`). Esperado: `201` com agente persistido e dados de webhook retornados (sem expor segredos desnecessários).
  3. Ação: `GET /agents` e `GET /agents/:id`. Esperado: agente aparece na lista e consulta por id retorna dados consistentes.
  4. Ação: `PATCH /agents/:id` alterando `name`/`instructions`/`trigger`. Esperado: dados atualizados, `updatedAt` alterado e trigger reconciliado.
  5. Ação: criar/atualizar com `name` duplicado ou `trigger.cron.expression` inválida. Esperado: erro previsível (`409`/`400`) sem efeitos colaterais.
  6. Ação: `POST` no endpoint de webhook do agente com JSON válido. Esperado: `202 Accepted` (aceite assíncrono) e invocação do runtime registrada/observável.
  7. Ação: configurar cron curto e aguardar execução. Esperado: disparo ocorre no agendamento; após remover/alterar o agente, o agendamento antigo não dispara mais.
  8. Ação: `DELETE /agents/:id` e consultar novamente. Esperado: agente removido (`404` na consulta) e webhook/cron desativados.

## 8. Decisões abertas

- **Autenticação forte do webhook inbound:** além da URL não adivinhável com token, será exigido segredo/assinatura (ex.: header HMAC) nesta ou em spec futura? Dono: produto + segurança. Impacto: superfície de abuso e configuração do cliente chamador.
- **Formato da expressão cron e timezone:** qual sintaxe de cron será aceita e qual timezone padrão (recomendação: UTC) será usada? Dono: tech lead. Impacto: validação, previsibilidade do agendamento e testes.
- **Formato de identificador e regra de unicidade de `name`:** UUID vs. outro id; `name` único por igualdade exata ou normalizada (trim/case). Dono: tech lead. Impacto: persistência, migração e comportamento de conflito.
- **Limites de campo:** tamanho máximo de `name`, `description` e `instructions`. Dono: produto + tech lead. Impacto: validação, custo de armazenamento/execução e UX.
- **Integração Mastra na v1:** qual pacote/SDK Mastra será usado e qual é o contrato mínimo de "invocar agente" com `instructions` + entrada do trigger. Dono: tech lead. Impacto: dependências, arquitetura e testabilidade.
- **Contrato de erro/observabilidade do disparo:** como expor falhas do runtime (apenas log/telemetria na v1) e se haverá endpoint futuro para consultar runs. Dono: produto + tech lead. Impacto: operação/suporte e evolução para histórico de execuções.
- **Versionamento de rota:** adotar `/api/v1` desde já ou manter sem prefixo até decisão de [ARCHITECTURE.md](../.docs/ARCHITECTURE.md). Dono: tech lead. Impacto: compatibilidade futura de clientes.

### Decisões tomadas (nesta revisão)

- **Papel do Mastra:** PostgreSQL é fonte de verdade; Mastra.ai é camada de runtime/orquestração que consome a configuração persistida. (Decidido pelo usuário na criação da spec.)
- **Escopo de trigger:** cadastrar e ativar triggers (webhook e cron), não apenas persistir configuração. (Decidido pelo usuário na criação da spec.)
- **Modelo v1:** `name` obrigatório/único, `description` opcional, `instructions` obrigatório, `trigger` opcional (webhook e/ou cron), `id`/timestamps automáticos; sem auth de usuário (single-user/local) na v1. (Decidido pelo usuário na criação da spec.)
- **Contrato mínimo de execução:** aceite assíncrono mínimo — webhook retorna `202 Accepted`; cron dispara o mesmo fluxo mínimo; sem streaming e sem persistência de histórico de runs nesta v1. (Decidido pelo usuário na revisão.)
- **Proteção do webhook:** URL não adivinhável com token gerado pelo sistema; autenticação forte (segredo/assinatura) fica em aberto para endurecimento futuro. (Decidido pelo usuário na revisão.)
- **Formato do trigger:** objeto com blocos independentes `webhook` e `cron`. (Decidido pelo usuário na revisão.)
- **Remoção:** hard delete na v1 (simplicidade), com desativação/reconciliação obrigatória de triggers. (Decisão padrão registrada na revisão; pode ser revista antes do plano.)
- **Atualização:** `PATCH` com semântica de atualização parcial. (Decisão padrão registrada na revisão; pode ser revista antes do plano.)
