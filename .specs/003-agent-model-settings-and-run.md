# 003 - Configuração de modelo, status e execução manual de agentes

- **Status:** done
- **Data:** 2026-12-09
- **Atualizado em:** 2026-12-09
- **Aprovação:** pedido direto do usuário no chat (com captura de tela de referência); defaults abaixo adotados sem questionar e passíveis de revisão.
- **Relacionado:** [001-agent-crud.md](./001-agent-crud.md), [002-web-agent-console.md](./002-web-agent-console.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md)

## 1. Contexto e problema

O console web (spec 002) mostra apenas nome, descrição, instruções e triggers. O usuário precisa ver e editar o **modelo**, a **temperatura** e o **status** (draft/active) do agente — como na tela de referência — e **executar o agente** com um prompt direto ("Run"), recebendo a resposta na própria tela. A spec 002 deixava novos campos e execução sob demanda fora de escopo; esta spec os inclui.

## 2. Objetivo

Persistir `model`, `temperature` e `status` no agente; expor `POST /agents/:id/run` (síncrono, só para agentes `active`); e exibir/editar esses dados no web, com um painel de execução.

## 3. Escopo

### Inclui

- Migration `002_add_agent_model_settings.sql` (colunas com default, constraints de status e temperatura) e runner de migrations que aplica todos os `.sql` em ordem.
- API: `model` (texto 1–120, default `MASTRA_MODEL` ou `openai/gpt-4o-mini`), `temperature` (0–2, default 1), `status` (`draft` | `active`, default `draft`) em create/update/response; `POST /agents/:id/run` com `{ input }` → `200 { output }`.
- O runtime passa a usar o `model` e a `temperature` do agente também nos disparos de webhook/cron.
- **Schedule prompt:** `trigger.cron.prompt` (opcional, ≤20000) guarda o texto enviado ao agente em cada execução agendada; vazio usa a mensagem padrão. Fica no JSONB do trigger (sem migration).
- **Histórico de runs:** tabela `agent_runs` (migration `003`) registra toda execução — manual, webhook e cron — com origem, status (`succeeded`/`failed`), entrada, saída, erro sanitizado e duração; `GET /agents/:id/runs` lista as 50 mais recentes (mais nova primeiro). O registro é best-effort (falha ao gravar não derruba a execução) e é removido junto com o agente (`ON DELETE CASCADE`).
- Web: seção **Run history** no detalhe (loading/vazio/erro, botão Refresh, detalhes expansíveis de entrada/saída/erro); campos Model/Temperature/Status no formulário; detalhe com faixa Model · Temperature · Created · Updated, selo de status, rótulo "System prompt" e painel **Run** ("Ask the agent something", botão "Run agent", "Only active agents can run.").

### Fora de escopo

- Status além de `draft`/`active`; gating de webhook/cron por status (continuam disparando como na spec 001).
- Paginação/filtros do histórico, retenção/limpeza automática, streaming, execução assíncrona, validação do modelo contra o provider.
- Seleção de modelo por lista/catálogo (texto livre nesta versão).
- Timezone configurável do agendamento (continua UTC) e toggle separado de "Schedule enabled".

## 4. Critérios de aceite

- [x] **CA1:** criar/atualizar agente aceita e persiste `model`, `temperature` (0–2) e `status`; omitidos usam defaults; valores inválidos retornam `400`.
- [x] **CA2:** `PATCH` parcial preserva os campos de modelo não enviados.
- [x] **CA3:** `POST /agents/:id/run` com agente `active` e `input` válido retorna `200 { output }`; `draft` retorna `409`; `input` vazio retorna `400`; id inexistente/malformado retorna `404`; falha do provider retorna `502` com mensagem genérica (sem vazar detalhes).
- [x] **CA4:** o detalhe exibe modelo, temperatura, criado/atualizado, status e o "System prompt" (instruções).
- [x] **CA5:** o formulário edita modelo, temperatura (0–2) e status, valida localmente e envia apenas campos alterados no `PATCH`.
- [x] **CA6:** o painel Run fica desabilitado para `draft` com a explicação "Only active agents can run."; em `active` executa, mostra "Running…" e depois a saída ou um erro legível.
- [x] **CA8 — Schedule prompt:** o formulário permite informar o Schedule prompt junto do cron; ele é salvo em `trigger.cron.prompt`, exibido no detalhe e usado como prompt das execuções agendadas (sem ele, a mensagem padrão).
- [x] **CA9 — Histórico de runs:** toda execução (manual, webhook, cron) gera um registro; `GET /agents/:id/runs` retorna a lista (404 para agente inexistente); o detalhe exibe o histórico com origem, status, data, duração, entrada e saída/erro, e atualiza após uma execução manual; erros de provider são gravados sem chaves (`sk-***`).
- [x] **CA10 — Toggle de status e painel Run por trigger:** o detalhe tem um toggle "Active" que ativa/desativa o agente na hora (`PATCH { status }`), sem abrir a edição, com estado de progresso e toast de sucesso/erro (o estado anterior é mantido em caso de falha); o painel Run não é exibido quando o agente tem trigger de Schedule (cron), mas continua para agentes só com webhook ou sem trigger.
- [x] **CA11 — Saída em Markdown:** a saída do agente (painel Run e Run history) é renderizada como Markdown (títulos, listas, tabelas, citações, links, código inline) com blocos de código com syntax highlight nos temas claro e escuro; HTML bruto nunca é renderizado e links abrem em nova aba com `noopener noreferrer`. Entrada e erro continuam texto puro.
- [x] **CA12 — Run history visual:** cada run é exibido expandido (sem clique), em linha compacta com tags coloridas por status (Succeeded verde, Failed vermelho) e por origem (Manual neutra, Webhook âmbar, Schedule azul), duração e data à direita, e colunas Input | Output (ou Error) lado a lado a partir de `md` e empilhadas no mobile; cabeçalho com contador de runs e rodapé "Showing N most recent runs"; cores definidas por tokens `--tag-*` nos temas claro e escuro com contraste AA.
- [x] **CA7:** a migration é idempotente e aplicável a bancos existentes sem perda de dados.

## 5. Contratos

`AgentResponse` ganha `model: string`, `temperature: number`, `status: 'draft' | 'active'`.

`GET /agents/:id/runs` → `200 AgentRun[]` com `{ id, agentId, source: 'manual'|'webhook'|'cron', status: 'succeeded'|'failed', input, output|null, error|null, durationMs, createdAt }`; `404` se o agente não existir.

`POST /agents/:id/run` — body `{ "input": string (1–20000) }` · `200 { "output": string }` · `400` validação · `404` · `409` agente não ativo · `502` falha na execução. A requisição fica aberta até o modelo responder (síncrono). Requer a chave do provider (ex.: `OPENAI_API_KEY`) no ambiente da API.

## 6. Riscos

- Sem `OPENAI_API_KEY` válida, toda execução retorna `502`. Mitigação: mensagem orientando verificar modelo/chave; detalhes só no log da API.
- Requisições longas (sem streaming/timeout próprio). Mitigação: fora de escopo; indicador de progresso no painel.
- `model` livre pode apontar para um modelo inexistente. Mitigação: erro `502` legível; catálogo fica para evolução.

## 7. Plano de testes

API: unitários do service (defaults, faixas, partial update, run active/draft/validação/502) e integração do controller (200/409/400). Web: schema/payload (modelo, temperatura, status), formulário (criar com campos, validação local, PATCH só de status), painel Run (draft desabilitado, execução, prompt vazio, 502 sem vazamento). Verificação manual da API real com PostgreSQL via curl (criar → run draft 409 → ativar → run).

## 8. Decisões tomadas

- Gating por `status` apenas na execução manual, para não alterar o comportamento dos triggers (spec 001).
- Campo `instructions` mantido no contrato; no web o rótulo passa a ser "System prompt", como na referência.
- Sem catálogo de modelos: texto livre com default.
