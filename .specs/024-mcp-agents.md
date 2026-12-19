# 024 - MCP da plataforma: listar, criar e atualizar agentes

- **Status:** done
- **Data:** 2026-12-16
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-16**, com as propostas das decisões abertas valendo até decisão diferente.
- **Atualizado em:** 2026-12-16 (aprovada; refinada: contradição entre formato igual ao da API e omissão do token do webhook, que a API hoje devolve; desempenho da listagem; log de entrada)
- **Nota (2026-12-17):** a ausência de autenticação e a conta única (decisão aberta 1 e `MCP_ACCOUNT_EMAIL`) foram **substituídas pela [spec 025](./025-api-keys-and-mcp-bearer-auth.md)**: o MCP exige API key como Bearer e age na conta da chave.
- **Relacionado:** [001-agent-crud.md](./001-agent-crud.md), [016-account-auth-and-isolation.md](./016-account-auth-and-isolation.md), [018-agent-guardrails.md](./018-agent-guardrails.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Hoje os agentes só são gerenciados pela API HTTP e pelo console web. Quem trabalha em um cliente de IA compatível com o Model Context Protocol (MCP), como um assistente de código ou de chat, precisa sair dele para listar, criar ou ajustar um agente da plataforma.

O pedido é expor a plataforma como um **servidor MCP**, para que um assistente de IA gerencie agentes conversando. Nesta primeira entrega, **somente três operações**: listar, criar e atualizar agentes. O pedido também diz que **não é preciso se preocupar com segurança e/ou autenticação por enquanto**.

Ponto de atenção: a API já é privada por padrão e isola os agentes por conta (spec 016). O MCP precisa se encaixar nisso sem abrir uma segunda porta que ignore as regras de validação e de guardrails dos agentes (decisão aberta 1).

## 2. Objetivo

Ao final desta entrega, um cliente MCP conectado à plataforma consegue **listar** os agentes, **criar** um agente e **atualizar** um agente existente, com o mesmo resultado, as mesmas validações e os mesmos erros que a API de agentes já oferece.

## 3. Escopo

### Inclui

- Servidor MCP da plataforma com exatamente três ferramentas (tools MCP):
  - **Listar agentes:** devolve os agentes com seus campos principais (identificador, nome, descrição, instruções, modelo, temperatura, status, tools habilitadas, modo de execução, máximo de iterações, aprovação prévia e trigger).
  - **Criar agente:** aceita os mesmos campos e as mesmas regras do cadastro de agentes da spec 001 e seguintes; devolve o agente criado.
  - **Atualizar agente:** recebe o identificador e **apenas os campos a alterar** (atualização parcial); devolve o agente atualizado.
- Cada ferramenta com nome, descrição e esquema de entrada claros, para que um assistente de IA saiba quando e como usá-la.
- Reuso das regras já existentes: validação de campos, nome único, limites de tamanho, reconciliação de triggers e guardrails sobre as instruções (spec 018). Nada disso é reimplementado com regras diferentes.
- Erros previsíveis e legíveis pelo assistente (campo inválido, nome em conflito, agente não encontrado, instruções bloqueadas), sem detalhes internos.
- Registro em log de cada chamada (ferramenta, resultado e identificador do agente), sem instruções, tokens ou segredos.
- Documentação: BUSINESS.md, ARCHITECTURE.md (servidor MCP, como conectar um cliente e variáveis) e `.env.example`.

### Fora de escopo

- Autenticação e autorização do cliente MCP, limite de chamadas e demais controles de segurança: **adiados por decisão do usuário**; o risco está na seção 6.
- Remover agentes, consultar um agente por identificador, executar agentes, aprovar ou rejeitar runs, consultar runs, memória, RAG e tools.
- Contas: criar conta, login e escolher a conta pelo cliente MCP.
- Interface web para o MCP.
- Publicação do servidor como serviço de terceiros ou em registro público de MCPs.

## 4. Requisitos e critérios de aceite

### Descoberta

- [x] **CA1 — Ferramentas expostas:** dado um cliente MCP conectado, quando ele listar as ferramentas do servidor, então recebe exatamente três (listar, criar e atualizar agentes), cada uma com nome, descrição e esquema de entrada.

### Listar

- [x] **CA2 — Listar:** dado que existem agentes cadastrados na conta do MCP, quando o cliente chamar a ferramenta de listar, então recebe todos os agentes dessa conta com os campos principais, no mesmo formato da API de agentes, **exceto** o token do webhook, omitido conforme o CA4.
- [x] **CA3 — Lista vazia:** dado que não há agentes, quando o cliente chamar a ferramenta de listar, então recebe uma lista vazia, sem erro.
- [x] **CA4 — Sem segredos:** dado um agente com webhook habilitado, quando ele for listado, criado ou atualizado pelo MCP, então o resultado não inclui o token do webhook (que a API de agentes hoje devolve) nem outro segredo; todos os demais campos seguem o formato da API.

### Criar

- [x] **CA5 — Criar com sucesso:** dado `name` e `instructions` válidos, quando o cliente chamar a ferramenta de criar, então o agente é persistido, aparece na API e no console web e a ferramenta devolve o agente com seu identificador.
- [x] **CA6 — Campos opcionais:** dado um pedido com campos opcionais (descrição, modelo, temperatura, status, tools, modo de execução, máximo de iterações, aprovação prévia, trigger), quando o agente for criado, então esses campos são aplicados e os ausentes assumem os mesmos padrões da API.
- [x] **CA7 — Validação:** dado `name` ou `instructions` ausentes ou vazios, campo desconhecido, valor fora dos limites ou trigger inválido, quando o cliente chamar a ferramenta de criar, então a chamada falha com mensagem indicando o campo inválido e nenhum agente é criado.
- [x] **CA8 — Nome único:** dado um agente existente com o mesmo `name`, quando o cliente tentar criar outro, então a chamada falha com erro de conflito e não duplica o registro.
- [x] **CA9 — Guardrails:** dado `instructions` que a spec 018 bloqueia, quando o cliente tentar criar ou atualizar o agente, então a chamada falha com erro genérico de bloqueio, o conteúdo bloqueado não é gravado nem registrado em log e o agente não é criado nem alterado.

### Atualizar

- [x] **CA10 — Atualização parcial:** dado um agente existente e um ou mais campos válidos, quando o cliente chamar a ferramenta de atualizar, então só esses campos mudam, `updatedAt` avança e a ferramenta devolve o agente atualizado.
- [x] **CA11 — Atualizar trigger:** dado um agente com trigger ativo, quando o cliente alterar ou remover o trigger, então os agendamentos e endpoints anteriores são reconciliados como na API (sem órfãos).
- [x] **CA12 — Não encontrado:** dado um identificador inexistente ou de agente fora da conta do MCP, quando o cliente tentar atualizar, então a chamada falha com erro de "não encontrado" e nada é alterado.
- [x] **CA13 — Atualização vazia ou inválida:** dado um pedido sem nenhum campo para alterar, com campo desconhecido, valor inválido ou nome já usado por outro agente, quando o cliente chamar a ferramenta de atualizar, então a chamada falha com erro previsível e o agente permanece intacto.

### Comportamento geral

- [x] **CA14 — Paridade com a API:** dado o mesmo pedido enviado pelo MCP e pela API de agentes, então o estado persistido e os erros de validação, conflito e não encontrado são equivalentes; a única diferença permitida no resultado é a omissão do token do webhook (CA4).
- [x] **CA15 — Erros sem vazamento:** dado qualquer falha, quando a ferramenta responder, então a mensagem não contém stack trace, SQL, caminhos internos nem segredos, e indica ao assistente o que corrigir.
- [x] **CA16 — Sem outras operações:** dado um cliente MCP conectado, então não há como remover, executar ou consultar runs de agentes por este servidor.
- [x] **CA17 — Desempenho da listagem:** dado até 200 agentes na conta, quando o cliente chamar a ferramenta de listar, então a resposta chega em até 2 segundos em ambiente local.
- [ ] **CA18 — Verificação com cliente real:** dado o servidor em execução, quando um cliente MCP padrão (por exemplo o MCP Inspector ou um assistente de IA) se conectar pelo caminho documentado, então ele lista as três ferramentas e executa listar, criar e atualizar com sucesso.

## 5. Contratos / impacto técnico

- **API/endpoints:** a plataforma passa a expor um servidor MCP acessível por clientes MCP padrão. O transporte e o ponto de entrada são decididos no plano (decisão aberta 2). A listagem devolve todos os agentes da conta, sem paginação nesta versão. Os endpoints HTTP de agentes não mudam.
- **Ferramentas (contrato de alto nível):**
  - Listar agentes: sem parâmetros obrigatórios; devolve a coleção de agentes.
  - Criar agente: entrada com os campos do cadastro de agentes; devolve o agente criado.
  - Atualizar agente: entrada com o identificador e os campos opcionais a alterar; devolve o agente atualizado.
- **Modelo de dados:** sem mudança.
- **UI:** sem impacto; agentes criados ou alterados pelo MCP aparecem no console web.
- **Configuração/env:** a conta em nome da qual o MCP age e, conforme o transporte, a porta ou o caminho; nomes definidos no plano e documentados em `.env.example`.

## 6. Riscos e dependências

- **Riscos:**
  - Sem autenticação, **qualquer cliente que alcance o servidor MCP cria e altera agentes**, inclusive agentes com tools de alto impacto (como `run_command`). **Mitigação:** uso local nesta fase, servidor não exposto à rede pública e autenticação como fatia seguinte (decisão aberta 1).
  - O MCP virar um caminho que contorne validação, guardrails e isolamento por conta. **Mitigação:** reusar as mesmas regras (CA9, CA14) e cobrir com testes de paridade.
  - Um assistente de IA pode criar muitos agentes ou alterar instruções por engano. **Mitigação:** descrições das ferramentas deixam o efeito explícito; remoção fica fora do escopo.
  - Vazar o token do webhook ao assistente. **Mitigação:** CA4.
- **Dependências:**
  - Contas e isolamento (spec 016) e guardrails (spec 018).
  - Decisão do transporte MCP e da biblioteca; a documentação do NestJS lista [`@nestjs/mcp`](https://docs.nestjs.com/mcp/overview.md) como opção first-party (ver `apps/api/AGENTS.md`).

## 7. Plano de testes

- **Testes automatizados:**
  - Unitários de cada ferramenta: entrada válida, campos ausentes, campo desconhecido, conflito de nome, agente inexistente, instruções bloqueadas e ausência de token de webhook no resultado.
  - Teste de paridade: o mesmo pedido pelo MCP e pela API de agentes produz o mesmo estado e erros equivalentes.
  - Teste de integração do servidor MCP: listar ferramentas devolve exatamente as três esperadas.
  - Se o servidor estiver na API, a matriz de rotas (evals da spec 016) deve refletir o novo ponto de entrada.
- **QA manual:**
  1. Ação: subir a API e conectar o MCP Inspector pelo caminho documentado. Esperado: três ferramentas listadas.
  2. Ação: chamar listar. Esperado: os agentes do console web aparecem.
  3. Ação: chamar criar com `name` e `instructions`. Esperado: o agente aparece no console web.
  4. Ação: chamar criar com o mesmo `name`. Esperado: erro de conflito.
  5. Ação: chamar atualizar mudando só a descrição. Esperado: só ela muda e `updatedAt` avança.
  6. Ação: chamar atualizar com identificador inexistente. Esperado: erro de não encontrado.
  7. Ação: pedir a um assistente de IA, em linguagem natural, para criar e depois ajustar um agente. Esperado: ele escolhe as ferramentas certas e conclui.

## 8. Decisões abertas

1. **Conta e autenticação do MCP.** Proposta: nesta versão o cliente MCP **não se autentica** (decisão do usuário) e todas as operações valem para **uma conta única designada na configuração do servidor**; autenticação por cliente e escolha de conta ficam para uma fatia de segurança própria. Dono: usuário + segurança. Impacto: isolamento por conta (spec 016), risco da seção 6 e configuração.
2. **Transporte e local do servidor.** Proposta: servidor MCP **na própria API**, por HTTP, para uso local, reaproveitando as regras de agentes; alternativa: processo separado por stdio. Dono: tech lead. Impacto: como o usuário conecta o cliente, evals de rotas e deploy.
3. **Segredos nas respostas.** Proposta: o token do webhook **nunca** é devolvido pelo MCP; quem precisar dele consulta o console web. Dono: produto. Impacto: um assistente não consegue configurar sozinho o chamador do webhook.
4. **Tools de alto impacto.** Proposta: o MCP pode habilitar qualquer tool disponível, como na API. Alternativa: bloquear as de maior impacto (`run_command`) enquanto não houver autenticação. Dono: produto + segurança. Impacto: risco da seção 6 e paridade com a API (CA14).
