# 006 - Tool de execução de comandos no S.O.

- **Status:** in-progress
- **Data:** 2026-12-10
- **Atualizado em:** 2026-12-10
- **Implementação:** Implementada em `apps/api/src/modules/tools/command.tool.ts` (testes unitários passando). Pendente: verificação real com um agente e modelo (CA7 parcial).
- **Aprovação:** pedido direto do usuário no chat; restrições de segurança (allowlist + timeout) escolhidas pelo usuário.
- **Relacionado:** [004-agent-tools.md](./004-agent-tools.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Os agentes só têm a tool `get_temperature` (spec 004). O usuário quer que agentes possam executar comandos no sistema operacional do servidor da API. Como webhook, cron e (spec 005) encadeamento executam sem humano, o risco de execução arbitrária é alto e precisa ser contido.

## 2. Objetivo

Adicionar ao registro de tools uma tool `run_command` que executa um comando permitido no S.O. e devolve o resultado ao agente, habilitável por agente como as demais tools.

## 3. Escopo

### Inclui

- Tool `run_command` com entrada: programa e lista de argumentos (sem interpretação de shell, portanto sem pipes, redirecionamentos ou encadeamento com `&&`).
- Allowlist de programas configurável por ambiente; programa fora da lista é recusado com erro claro. Lista vazia/ausente = tool recusa tudo.
- Timeout por execução e limite de tamanho da saída (truncada com indicação).
- Retorno ao agente: código de saída, stdout e stderr (truncados) e duração.
- Listagem em `GET /tools` e habilitação por agente (spec 004) sem mudanças de contrato.
- Registro das execuções em log da API sem segredos.

### Fora de escopo

- Execução com shell, sessões interativas, comandos em background/longa duração e streaming de saída.
- Sandbox/container, execução remota ou por usuário, permissões por papel.
- Controle de diretório de trabalho e variáveis de ambiente pelo agente (usa valores fixos do servidor).

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado um programa na allowlist, quando o agente chamar `run_command`, então o comando executa e retorna `exitCode`, `stdout`, `stderr` e `durationMs`.
- [ ] **CA2:** dado um programa fora da allowlist (ou allowlist vazia), então a tool retorna erro "command not allowed" sem executar nada.
- [ ] **CA3:** dado `ls; rm -rf /` ou argumentos com metacaracteres de shell, então eles são tratados como texto literal de argumento, nunca interpretados.
- [ ] **CA4:** dado um comando que exceda o timeout, então o processo é encerrado e a tool retorna erro de timeout.
- [ ] **CA5:** dado saída maior que o limite, então a tool devolve a saída truncada com indicação de truncamento.
- [ ] **CA6:** dado um comando com `exitCode` diferente de zero, então o resultado é devolvido ao agente (não é exceção) com o código e o stderr.
- [ ] **CA7:** `GET /tools` lista `run_command` com seus parâmetros; um agente só a usa quando habilitada; a verificação real mostra um agente executando um comando permitido.
- [ ] **CA8 — Webhook/cron/encadeamento:** dado um run sem humano (webhook, cron ou agent), então a tool segue as mesmas regras de allowlist e limites, sem confirmação interativa.
- [ ] **CA9:** nenhum valor de variável de ambiente sensível (chaves de API) é exposto ao processo filho nem aparece em log.

## 5. Contratos / impacto técnico

- API/endpoints: sem endpoints novos; `GET /tools` ganha uma entrada.
- Modelo de dados: nenhum (ids em `agents.tools`).
- UI: nenhuma mudança além da listagem/checkbox existente; a descrição deve alertar o risco.
- Configuração/env: lista de programas permitidos, timeout e tamanho máximo de saída (nomes no plano; documentar em `.env.example`).

## 6. Riscos e dependências

- Riscos: execução arbitrária no servidor por prompt injection ou agente mal configurado, inclusive via webhook/cron/encadeamento (mitigação: allowlist restritiva por padrão vazia, sem shell, timeout, ambiente reduzido); Windows × Linux têm programas diferentes (mitigação: allowlist por ambiente).
- Dependências: registro de tools (spec 004).

## 7. Plano de testes

- Testes automatizados: allowlist, argumentos literais, timeout, truncamento, exit code ≠ 0, ambiente do filho sem segredos, registro e listagem.
- QA manual: agente com a tool habilitada pede para listar o diretório permitido; pedido de comando fora da lista é recusado.

## 8. Decisões abertas

1. **Programas padrão da allowlist** — proposto: vazia (usuário configura). Impacto: usabilidade inicial. Dono: usuário.
2. **Diretório de trabalho do processo** — proposto: diretório fixo de trabalho configurável. Impacto: segurança. Dono: usuário.
3. **Limites padrão** — propostos: timeout 15 s, saída 20 KB. Dono: usuário.
