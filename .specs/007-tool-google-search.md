# 007 - Tool de busca na internet via Google (fetch em google.com)

- **Status:** in-progress
- **Data:** 2026-12-10
- **Atualizado em:** 2026-12-10
- **Implementação:** Implementada em `web-search.tool.ts` (testes com fixtures passando). **Verificação real (2026-12-10): o Google responde com a página "enablejs" (JavaScript obrigatório) a clientes sem navegador, então a busca ao vivo falha com erro de bloqueio. Contornar exige imitar navegador, o que está fora de escopo; CA7 não é atendível com `fetch` direto. Decisão necessária (decisão aberta 1): voltar à Programmable Search API.**
- **Aprovação:** pedido direto do usuário no chat; abordagem alterada pelo usuário em 2026-12-10: em vez da Programmable Search API, a tool faz `fetch` em google.com com a consulta em query param.
- **Relacionado:** [004-agent-tools.md](./004-agent-tools.md)

## 1. Contexto e problema

Os agentes não têm acesso a informação atual da internet. O usuário quer uma tool de busca via Google.

## 2. Objetivo

Adicionar ao registro de tools uma tool `web_search` que faz uma requisição HTTP (`fetch`) à página de busca do google.com com a consulta em query param, extrai os resultados do HTML e os devolve ao agente, habilitável por agente.

## 3. Escopo

### Inclui

- Tool `web_search` com entrada: texto da consulta (obrigatório) e quantidade de resultados (opcional, 1–10, padrão 5).
- Retorno ao agente: lista de resultados com título, URL e trecho (snippet).
- Sem credenciais nem chave de API: a consulta vai por query param (texto codificado) a google.com.
- Extração de título, URL (já resolvida, sem o redirecionador do Google) e snippet a partir do HTML retornado.
- Timeout e erros claros para bloqueio/CAPTCHA/página de consentimento, HTTP não-2xx e HTML em formato não reconhecido.
- Listagem em `GET /tools` e habilitação por agente (spec 004).

### Fora de escopo

- Leitura/extração do conteúdo das páginas (a tool devolve só os resultados).
- Contornar bloqueios do Google (CAPTCHA, rate limit, rotação de IP/proxy, falsificação de navegador): a tool apenas informa o bloqueio.
- Paginação, busca de imagens, filtros por data e parâmetros de idioma/região escolhidos pelo agente (o padrão da plataforma está na decisão aberta 2).
- Cache e rate limit próprios; fallback para outros provedores.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dada uma consulta válida, quando o agente chamar `web_search`, então recebe até N resultados com título, URL e snippet.
- [ ] **CA2:** dada uma consulta vazia ou quantidade fora de 1–10, então a tool falha com erro de validação sem chamar o Google.
- [ ] **CA3:** dado que o Google responda com CAPTCHA, página de consentimento/bloqueio ou HTTP 429/403, então a tool retorna erro "search blocked by Google" sem tentar contornar e sem novas tentativas automáticas.
- [ ] **CA4:** dado erro de rede, timeout, HTTP 5xx ou HTML sem resultados reconhecíveis (formato alterado), então a tool retorna erro legível e o run do agente continua registrado.
- [ ] **CA5:** dado que o Google devolva uma página de resultados reconhecida, porém sem nenhum resultado orgânico (busca sem correspondências), então a tool devolve lista vazia (não erro); uma página não reconhecida é sempre erro de "formato inesperado" (CA4), nunca lista vazia.
- [ ] **CA6:** `GET /tools` lista `web_search` com seus parâmetros; a consulta do usuário é enviada ao Google apenas como query param codificado, sem cookies nem dados de identificação do agente/usuário.
- [ ] **CA7:** a verificação real mostra um agente com a tool habilitada respondendo a uma pergunta factual recente com base nos resultados.

## 5. Contratos / impacto técnico

- API/endpoints: sem endpoints novos; `GET /tools` ganha uma entrada.
- Modelo de dados: nenhum.
- UI: nenhuma mudança além da listagem/checkbox existente.
- Configuração/env: nenhuma credencial; timeout configurável (nome no plano; documentar em `.env.example`). O User-Agent enviado segue a decisão aberta 3.

## 6. Riscos e dependências

- Riscos: os Termos de Serviço do Google proíbem busca automatizada fora de suas APIs, e o Google bloqueia clientes automatizados com frequência (CAPTCHA/429), o que pode tornar a tool instável ou inutilizável, em especial em webhook/cron/encadeamento (mitigação: erro explícito, sem retry; a Programmable Search API segue como alternativa estável, ver decisão aberta 1); o HTML do Google muda sem aviso e quebra a extração (mitigação: testes com fixtures e erro "formato inesperado"); resultados de terceiros podem conter prompt injection (mitigação: devolvidos como dados).
- Dependências: registro de tools (spec 004); nenhuma conta ou chave externa.

## 7. Plano de testes

- Testes automatizados (fetch mockado com fixtures de HTML): extração de resultados, validação de entrada, bloqueio/CAPTCHA, 4xx/5xx, timeout, formato inesperado, lista vazia, codificação da query.
- QA manual: pergunta com informação recente respondida via busca.

## 8. Decisões abertas

1. **Risco de ToS/bloqueio** — o usuário optou pelo fetch direto; recomenda-se manter a Programmable Search API como fallback futuro caso o bloqueio seja frequente. Impacto: estabilidade e conformidade. Dono: usuário.
2. **Idioma/região padrão da busca** — proposto: sem parâmetros extras. Impacto: relevância. Dono: usuário.
3. **User-Agent** — proposto: identificar o cliente de forma honesta (sem imitar navegador), ciente de que o Google pode servir uma página simplificada ou bloquear mais; imitar navegador contraria o fora de escopo. Impacto: taxa de bloqueio e formato do HTML. Dono: usuário.
4. **Timeout** — proposto: 8 s, como na spec 004. Dono: usuário.
