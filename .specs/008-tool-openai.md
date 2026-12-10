# 008 - Tool OpenAI (delegação a um modelo da OpenAI)

- **Status:** in-progress
- **Data:** 2026-12-10
- **Atualizado em:** 2026-12-10
- **Aprovação:** pedido direto do usuário no chat; em 2026-12-10 o usuário trocou o provedor: em vez do Claude (Claude Agent SDK), a tool usa a OpenAI.
- **Implementação:** `apps/api/src/modules/tools/openai.tool.ts` (testes com `fetch` simulado passando). Pendente: verificação real com `OPENAI_API_KEY` (CA7).
- **Relacionado:** [004-agent-tools.md](./004-agent-tools.md), [006-tool-os-command.md](./006-tool-os-command.md)

## 1. Contexto e problema

O usuário quer que um agente da plataforma possa delegar uma tarefa a um modelo da OpenAI e receber a resposta como retorno de tool. A plataforma já usa `OPENAI_API_KEY` para os agentes (spec 003); a tool reaproveita essa credencial.

## 2. Objetivo

Adicionar ao registro de tools uma tool `openai` que envia um prompt a um modelo da OpenAI e devolve a resposta ao agente, habilitável por agente.

## 3. Escopo

### Inclui

- Tool `openai` com entrada: prompt (obrigatório, até 20000 caracteres).
- Chamada única ao modelo, sem tools, sem acesso a arquivos ou S.O.
- Retorno ao agente: texto da resposta, modelo usado, duração e total de tokens (quando disponível).
- Credencial `OPENAI_API_KEY` do ambiente; sem ela, erro claro de configuração.
- Modelo, timeout e limite de tokens de saída configuráveis por ambiente, com padrões.
- Listagem em `GET /tools` e habilitação por agente (spec 004).

### Fora de escopo

- Conversas com histórico, streaming, anexos e escolha de modelo pelo agente chamador.
- Uso de tools pelo modelo delegado.
- Interface web específica (usa a listagem de tools existente).

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado um prompt válido e `OPENAI_API_KEY` configurada, quando o agente chamar `openai`, então recebe a resposta em texto, o modelo usado e a duração.
- [ ] **CA2:** dado prompt vazio ou acima do limite, então a tool falha com erro de validação sem chamar a OpenAI.
- [ ] **CA3:** dado ambiente sem `OPENAI_API_KEY`, então a tool retorna erro de configuração claro, sem expor valores.
- [ ] **CA4:** dado timeout ou erro de rede, então a tool retorna erro legível com o tempo limite, e o run do agente continua registrado.
- [ ] **CA5:** dado erro HTTP da OpenAI (chave inválida, cota, indisponibilidade), então a tool retorna apenas o status, sem corpo da resposta nem a chave.
- [ ] **CA6:** dado uma resposta em formato inesperado, então a tool retorna erro "unexpected response".
- [ ] **CA7:** `GET /tools` lista `openai`; a verificação real mostra um agente delegando uma pergunta e usando a resposta.

## 5. Contratos / impacto técnico

- API/endpoints: sem endpoints novos; `GET /tools` ganha uma entrada.
- Modelo de dados: nenhum. UI: nenhuma mudança além da listagem/checkbox existente.
- Configuração/env: reaproveita `OPENAI_API_KEY`; novos `OPENAI_TOOL_MODEL` (padrão `gpt-4o-mini`), `OPENAI_TOOL_TIMEOUT_MS` (60000) e `OPENAI_TOOL_MAX_TOKENS` (1024). Sem dependência nova.

## 6. Riscos e dependências

- Riscos: custo e latência por chamada (mitigação: limite de tokens e timeout); um agente que delega a outro modelo pode multiplicar custo, sobretudo com o encadeamento da spec 005.
- Dependências: `OPENAI_API_KEY`; registro de tools (spec 004).

## 7. Plano de testes

- Testes automatizados com `fetch` simulado: sucesso, sem chave, erro HTTP sem vazamento, rede/timeout, formato inesperado, validação e padrões de configuração.
- QA manual: agente com a tool habilitada delega uma pergunta e responde com o resultado.

## 8. Decisões abertas

1. **Modelo padrão** — adotado `gpt-4o-mini`, alinhado ao padrão da plataforma. Dono: usuário.
2. **Limites padrão** — adotados 60 s e 1024 tokens de saída. Dono: usuário.
