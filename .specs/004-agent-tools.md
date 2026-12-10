# 004 - Tools de agentes (primeira tool: temperatura)

- **Status:** done
- **Data:** 2026-12-09
- **Atualizado em:** 2026-12-09
- **Aprovação:** pedido direto do usuário no chat.
- **Relacionado:** [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md)

## 1. Contexto e problema

Agentes só geram texto. O usuário quer dar ferramentas aos agentes: **todo agente lista todas as tools da plataforma e marcamos quais ele pode usar**. A primeira tool busca a temperatura atual a partir de latitude e longitude (Open-Meteo).

## 2. Objetivo

Um registro central de tools na API, a escolha por agente de quais tools ficam habilitadas, a execução dessas tools pelo runtime (manual, webhook e cron) e a UI para listar/habilitar.

## 3. Escopo

### Inclui

- Registro de tools (`tools.registry.ts`): `id`, `name`, `description`, parâmetros (schema zod) e `execute`. `GET /tools` lista todas.
- Tool `get_temperature` — entrada `{ latitude: -90..90, longitude: -180..180 }`; chama `https://api.open-meteo.com/v1/forecast?latitude=..&longitude=..&current=temperature_2m` (timeout 8 s) e devolve `{ latitude, longitude, temperature, unit, time }` (time em UTC).
- Coluna `agents.tools` (JSONB, default `[]`, migration `004`); `tools: string[]` em create/update/response, deduplicado e validado contra o registro (id desconhecido → `400` com `path: "tools"`).
- Runtime: o agente recebe como tools do Mastra apenas as habilitadas.
- Web: seção **Tools** no formulário (lista todas as tools com checkbox, descrição e parâmetros) e no detalhe (todas as tools, marcadas "Enabled" / "Not enabled").

### Fora de escopo

- Tools com credenciais/segredos, MCP, tools customizadas por usuário, permissões por papel.
- Registro das chamadas de tool no histórico de runs (o histórico guarda só entrada e saída final).
- Cache/rate limit do Open-Meteo; geocodificação de nomes de cidade (a tool recebe coordenadas).

## 4. Critérios de aceite

- [x] **CA1:** `GET /tools` retorna todas as tools com `id`, `name`, `description` e `parameters`.
- [x] **CA2:** agentes novos têm `tools: []`; create/update aceitam `tools`, removem duplicados e retornam `400` para ids desconhecidos; `PATCH` sem `tools` preserva a lista.
- [x] **CA3:** `get_temperature` consulta o Open-Meteo com a latitude/longitude recebidas e retorna temperatura, unidade e horário; valida faixas e falha com erro claro se o serviço responder erro ou formato inesperado.
- [x] **CA4:** o runtime expõe ao modelo somente as tools habilitadas do agente (nenhuma por padrão).
- [x] **CA5:** o formulário lista todas as tools, marca as habilitadas, e o `PATCH` envia `tools` só quando a seleção muda.
- [x] **CA6:** o detalhe lista todas as tools indicando quais estão habilitadas para o agente.
- [x] **CA7:** verificação real: agente com `get_temperature` habilitada responde "temperatura atual em São Paulo" com o valor devolvido pelo Open-Meteo.

## 5. Contratos

`GET /tools` → `200 [{ id, name, description, parameters: [{ name, type, description }] }]`. `AgentResponse.tools: string[]`.

## 6. Riscos

- Dependência de serviço externo (Open-Meteo): falhas viram erro da tool e o modelo trata; o run continua registrado. Mitigação: timeout de 8 s e validação do formato.
- O modelo pode não chamar a tool sem coordenadas no prompt. Mitigação: descrição dos parâmetros com exemplo; o prompt do agente deve informar o local.
- Tools habilitadas também valem para webhook/cron (execuções sem humano).

## 7. Plano de testes

API: tool (URL/params, mapeamento, erros, faixas), registro, service (default, dedupe, id inválido, update parcial), controller (`GET /tools`, `400`). Web: payloads, formulário, detalhe, erro de carregamento. Verificação real com PostgreSQL e OpenAI.

## 8. Decisões tomadas

- Registro estático no código (sem tabela de tools); o agente guarda apenas os ids habilitados.
- A tool recebe coordenadas; a geocodificação fica para o agente/prompt ou tool futura.
