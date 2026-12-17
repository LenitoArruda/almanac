# 026 - Telemetria dos agentes em tempo real e lista ao vivo

- **Status:** done
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 1 de 4 do épico "escritório 3D"; antes era a spec única de visualização 3D)
- **Plano:** [026-agents-live-telemetry-plan.md](../.plans/026-agents-live-telemetry-plan.md)
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, specs 026-029 e execução com `orchestrate-me`).
- **Depende de:** —
- **Mapa:** [026-agents-live-office-breakdown.md](../.plans/026-agents-live-office-breakdown.md)
- **Relacionado:** [mapa do épico](../.plans/026-agents-live-office-breakdown.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [015-agent-approval.md](./015-agent-approval.md), [016-account-auth-and-isolation.md](./016-account-auth-and-isolation.md), [017-agent-cost-and-time-limits.md](./017-agent-cost-and-time-limits.md), [018-agent-guardrails.md](./018-agent-guardrails.md), [025-api-keys-and-mcp-bearer-auth.md](./025-api-keys-and-mcp-bearer-auth.md), [002-web-agent-console.md](./002-web-agent-console.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [QA.md](../.docs/QA.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

O estado de um run só aparece no painel Run e no Run history do agente aberto, e só depois de atualizar a tela. Runs também nascem em segundo plano (webhook, cron, encadeamento da spec 005), sem ninguém olhando. Quem opera vários agentes não vê, em um só lugar, **quais agentes existem e o que cada um está fazendo agora**.

Esta é a **fatia 1** do épico "escritório 3D dos agentes" (ver o mapa): a base de telemetria em tempo real, mais uma primeira superfície que a torna observável (a página "Live agents", em lista). As fatias seguintes (027 a 029) constroem a cena 3D sobre esta base.

## 2. Objetivo

Ao final desta entrega:

- Cada agente tem um **canal de telemetria próprio**, identificado pelo seu ID, e a conta tem um **canal de criação e remoção de agentes**, ambos por WebSocket.
- A página "Live agents" lista todos os agentes da conta e os mantém atualizados em tempo real, qualquer que seja a origem do run (manual, webhook, cron ou encadeamento).
- O estado inicial é correto ao abrir e ao reconectar, e a telemetria não vaza entre contas nem afeta a execução dos agentes.

## 3. Escopo

### Inclui

- **Conexão WebSocket** (exigência do pedido) autenticada pela sessão do console, com assinatura por ID de agente e pelo canal da conta.
- **Eventos de telemetria** (conteúdo, não formato): início do run (com a origem: manual, webhook, cron ou agente), cada mudança de estado do loop (spec 009) com motivo, ação e observação, fim do run (estado final), aprovação pendente ou decidida (spec 015), bloqueio por guardrail (spec 018) e alteração ou remoção do agente (nome, status ativo/inativo). No canal da conta: criação e remoção de agentes.
- **Estado inicial:** um meio de obter o estado atual de todos os agentes da conta (incluindo run em andamento ou aguardando aprovação), usado ao abrir a página e ao reconectar.
- **Página "Live agents"** no console (link no menu): lista de agentes com nome, status ativo/inativo, estado atual do run, origem, e a última etapa (motivo e ação, truncados); estados de carregando, vazio e erro; indicador de conexão (conectado, reconectando, desconectado).
- Limites de conexões, assinaturas e volume de eventos, com padrão seguro.
- Eventos de segurança para conexão e assinatura (abertura, encerramento, recusa), sem o conteúdo dos eventos.
- Atualizar a matriz de rotas dos evals, a documentação (BUSINESS.md, ARCHITECTURE.md, QA.md) e os testes.

### Fora de escopo

- A cena 3D, o painel de detalhes e o balão de fala (fatias 027 e 028).
- O evento e a visualização de encadeamento entre agentes (fatia 029); aqui o run encadeado aparece como um run com origem "agente".
- Persistir ou reexibir o histórico de telemetria.
- Autenticação por API key (Bearer, spec 025) na conexão: usa só a sessão do console.
- Mais de uma instância da API e clientes que não sejam o console web.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado uma conta com N agentes, quando a pessoa abre "Live agents", então vê exatamente os N agentes, cada um com nome, status ativo/inativo e estado atual; um agente com run em andamento ou aguardando aprovação já aparece no estado correto, sem esperar evento.
- [ ] **CA2:** dado conta sem agentes, carregamento em andamento ou falha ao carregar, quando a página abre, então a pessoa vê o estado vazio (com ação para criar agente), o de carregamento ou um erro com "tentar novamente", e nunca dados parciais como se fossem completos.
- [ ] **CA3:** dado a página aberta, quando um run **manual** é disparado em um agente (por exemplo, em outra aba), então a linha do agente percorre os estados do loop até o final, sem recarregar.
- [ ] **CA4:** dado a página aberta, quando um run é disparado por **webhook**, **cron** ou **encadeamento**, então a linha do agente reflete esse run do mesmo modo, com a origem visível.
- [ ] **CA5:** dado um agente com "Require approval" ligado, quando o run aguarda aprovação e depois é aprovado ou rejeitado, então a linha mostra cada estado em ordem.
- [ ] **CA6:** dado um run bloqueado por guardrail, quando o bloqueio ocorre, então a linha mostra `blocked` com etapa e categoria, e **nenhum conteúdo bloqueado** (entrada ou saída) trafega na telemetria.
- [ ] **CA7:** dado um run que termina em `achieved`, `exhausted`, `failed` ou `rejected`, quando termina, então o estado final fica visível até o próximo run daquele agente.
- [ ] **CA8:** dado a página aberta, quando um agente é **criado**, **removido**, renomeado, ativado ou desativado (inclusive por outro cliente ou pelo MCP), então a lista reflete a mudança sem recarregar.
- [ ] **CA9:** dado dois agentes executando ao mesmo tempo, ou eventos do mesmo agente fora de ordem ou repetidos, quando a página os recebe, então cada agente mostra o estado correto e nunca volta a um estado mais antigo; um agente com mais de um run ativo mostra o mais recente e um contador de runs ativos.
- [ ] **CA10:** dado dois agentes, quando um emite telemetria, então só quem assinou o canal **daquele** agente a recebe; e dado duas contas, o canal da conta de uma não recebe criação ou remoção da outra.
- [ ] **CA11:** dado uma pessoa sem sessão válida, ou uma conexão com `Origin` diferente da do console, quando tenta conectar, então é recusada e nenhum evento é entregue; dado assinatura de agente de **outra conta** ou ID inexistente, a resposta é a mesma nos dois casos (como a spec 016) e nada é entregue.
- [ ] **CA12:** dado a sessão encerrada (logout ou expiração) com a página aberta, quando isso acontece, então a conexão é encerrada em até 30 s e a pessoa é levada ao login.
- [ ] **CA13:** dado qualquer evento, quando entregue, então não contém credenciais, token de webhook, nem conteúdo que o Run history não mostraria à mesma conta; campos longos (motivo, ação, observação) chegam truncados, com o texto completo no histórico do run.
- [ ] **CA14:** dado a conexão perdida (rede ou reinício da API), quando isso acontece, então o indicador mostra "reconectando", a página reconecta sozinha com intervalo crescente e, ao conseguir, recarrega a lista e o estado atual antes de aplicar novos eventos, sem duplicar nem perder um estado final ou uma criação/remoção ocorrida durante a queda.
- [ ] **CA15:** dado a página fechada ou desmontada, quando isso acontece, então a conexão e as assinaturas são encerradas e a API não mantém recursos dela.
- [ ] **CA16:** dado uma falha ao emitir telemetria (cliente lento ou travado, nenhum assinante), quando isso acontece, então o run **não** é afetado nem atrasado.
- [ ] **CA17:** dado uma pessoa que usa só teclado ou leitor de tela, quando percorre a lista, então ouve nome e estado de cada agente e as mudanças de estado são anunciadas de forma discreta (sem repetir a cada etapa).
- [ ] **CA18:** dado excesso de conexões, assinaturas ou eventos por segundo, quando o limite é alcançado, então a plataforma recusa a nova conexão ou assinatura (ou agrupa os eventos no último estado, sem perder o estado final) e registra o evento de segurança, sem derrubar as conexões existentes.

### Requisitos não funcionais

- **Latência:** do instante em que o estado do run muda ao instante em que a lista o mostra, até **1 s** no p95 em ambiente local.
- **Recursos (propostas):** até 5 conexões por conta, 200 assinaturas por conexão e 20 eventos por segundo por agente; sem configuração, valem esses padrões (mesma regra da spec 017).
- **Observabilidade:** abertura, encerramento e recusa de conexão, e assinatura recusada, vão ao log de eventos de segurança (spec 016), sem conteúdo dos eventos.

## 5. Contratos / impacto técnico

- **API/endpoints:** um ponto WebSocket autenticado pelo cookie de sessão, com assinatura por ID de agente e pelo canal da conta; e um meio de obter o estado atual de todos os agentes da conta. Rotas novas são privadas por padrão e entram na matriz de rotas dos evals.
- **Telemetria:** cada evento traz ID do agente, ID do run (quando houver), sequência crescente por agente, tipo, instante e os campos do evento (estado, motivo, ação, observação, origem, tokens, iteração).
- **Modelo de dados:** sem tabelas novas previstas; o estado atual vem dos agentes e runs persistidos. Eventos não são persistidos.
- **UI:** página "Live agents" no `AppShell`, link no menu.
- **Configuração/env:** limites com padrão seguro.

## 6. Riscos e dependências

- **Riscos:** estado divergente na queda de conexão (mitigação: sequência e ressincronização, CA9 e CA14); vazamento entre contas (CA10, CA11); conteúdo sensível em evento (CA6, CA13); telemetria degradando runs (CA16); contadores e estados na memória de **uma** instância da API (spec 017), então a telemetria só vale com uma instância (decisão aberta no mapa).
- **Dependências:** loop e estados (009), aprovação (015), contas e sessão (016), limites (017), guardrails (018), console (002). A spec 025 altera a autenticação em paralelo: a sessão por cookie precisa continuar válida para a conexão e a matriz de rotas dos evals deve ser atualizada sobre a versão da 025.
- **Rollout:** entrega aditiva, sem migração nem feature flag; reverter é remover a rota e os canais.

## 7. Plano de testes

- **Testes automatizados:** API: emissão por transição e por origem de run; autorização (sem sessão, outra conta, ID inexistente, `Origin` inválida); truncamento e ausência de conteúdo bloqueado; ordenação por sequência; criação e remoção no canal da conta; limites; falha de entrega não afeta o run. Evals: nova rota na matriz e isolamento entre contas. Web: lista a partir do estado inicial, atualização por eventos simulados, reconexão e ressincronização, estados vazio/erro, acessibilidade.
- **QA manual:** abrir a página, executar um agente em outra aba, por webhook e por cron e ver a lista mudar; criar e remover agentes; derrubar e subir a API e ver a reconexão; testar aprovação e guardrail.

## 8. Decisões abertas

> **Fechadas na implementação (2026-12-17)** com as propostas desta spec, aprovada pelo usuário: limites de 5 conexões, 200 assinaturas e 20 eventos/s (configuráveis por `TELEMETRY_*`); mais de um run no mesmo agente mostra o mais recente e um contador; telemetria restrita a uma instância da API (registrado na ARCHITECTURE). Itens abaixo mantidos como histórico.

1. **Limites de volume** (5 conexões, 200 assinaturas, 20 eventos/s) sem base de uso real. _Dono:_ usuário, a confirmar no plano.
2. **Mais de um run simultâneo no mesmo agente:** proposta de mostrar o mais recente e um contador (CA9). _Dono:_ usuário.
3. **Mais de uma instância da API:** manter restrito a uma instância e registrar na arquitetura. _Dono:_ usuário, na escala horizontal.
