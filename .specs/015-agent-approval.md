# 015 - Aprovação prévia de execução (plano revisado antes de agir)

- **Status:** done
- **Data:** 2026-12-14
- **Atualizado em:** 2026-12-14 (refinada: CA9 sem dedupe inventado para cron, CA10 preserva o limite de profundidade da cadeia, métricas explícitas)
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-14**, com as propostas das decisões abertas 1–6 valendo até decisão diferente. Pedido direto do usuário no chat (toggle booleano por agente; "nada pode ser executado sem aprovação/revisão, similar ao modo plano"). Decisões do usuário no chat: **plano primeiro, depois execução** e **runs de trigger pausam e aguardam**.
- **Relacionado:** [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [005-agent-trigger-chain.md](./005-agent-trigger-chain.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [010-agent-execution-mode.md](./010-agent-execution-mode.md), [011-run-conversation.md](./011-run-conversation.md), [014-agent-cache.md](./014-agent-cache.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Hoje todo run roda do início ao fim sem intervenção humana: ao receber um prompt, webhook ou disparo de cron, o agente decide e executa tools (comandos no S.O., buscas, chamadas à OpenAI, gravação de memória) sem que ninguém veja antes o que ele pretende fazer. Para agentes com tools de efeito real (ex.: `run_command`), isso é arriscado: o usuário só descobre o que aconteceu depois, no Run history.

O usuário quer poder marcar um agente como **"exige aprovação"**: nada é executado até que uma pessoa revise e aprove o que o agente pretende fazer, de forma semelhante ao modo plano de ferramentas de código.

## 2. Objetivo

Ao final desta entrega:

- Cada agente tem um booleano **"exige aprovação"**, ligável e desligável por um toggle no console web.
- Em agente com o toggle ligado, todo run primeiro **produz um plano** (sem executar nada); o run fica aguardando; **somente após aprovação humana** o agente executa (incluindo suas tools).
- Rejeitar o plano encerra o run sem executar nada.
- O comportamento de agentes com o toggle desligado não muda.

## 3. Escopo

### Inclui

- Campo booleano `requiresApproval` por agente (padrão **desligado**), em criar, atualizar e resposta; toggle "Require approval" no formulário e exibição no detalhe do agente.
- **Fase de planejamento** (só em agente com aprovação ligada): a plataforma pede ao modelo um plano do que pretende fazer para atender ao pedido (passos e tools que pretende usar, com argumentos previstos). Nessa fase **nenhuma tool é executada** e nenhum efeito externo ocorre; a única atividade permitida é a chamada ao modelo para redigir o plano.
- **Estado "aguardando aprovação":** ao terminar o plano, o run para e fica pendente, com o plano gravado, visível e sobrevivendo a reinício da API.
- **Decisão humana** sobre um run pendente: **aprovar** (inicia a execução normal do agente, conforme specs 009/010, tendo o plano aprovado como orientação) ou **rejeitar** (run termina como rejeitado, com motivo opcional informado por quem rejeitou).
- **Todas as origens de run** (manual, webhook, cron, encadeamento de agentes) respeitam o toggle. Runs disparados por webhook/cron/encadeamento **pausam e aguardam** a decisão no console, sem prazo de expiração nesta versão.
- **Modos de execução:** vale para `single_shot` e `loop`. Em `single_shot` o plano é um breve roteiro da resposta; a resposta só é gerada após aprovação.
- **Conversas (spec 011):** um run que continua uma conversa também passa por aprovação; ao aprovar, executa com a mesma entrada e o mesmo histórico da solicitação original.
- **Web:** no painel Run e no Run history, o run pendente mostra o plano em Markdown e os botões **Approve** e **Reject** (rejeição com campo opcional de motivo); tags de estado para "aguardando aprovação" e "rejeitado".
- **Documentação:** atualizar BUSINESS.md e ARCHITECTURE.md na mesma mudança.

### Fora de escopo

- Aprovar cada tool individualmente durante a execução (granularidade por ação); depois da aprovação do plano a execução segue livre.
- Editar o plano antes de aprovar, ou pedir revisão com feedback para gerar um plano novo no mesmo run (rejeitar e iniciar novo run cumpre esse papel).
- Autenticação e papéis (quem pode aprovar): o produto não tem usuários hoje; qualquer pessoa com acesso ao console pode decidir (ver decisão aberta 2). **Atualização (spec 016):** passou a haver contas; só a conta dona do agente pode aprovar/rejeitar e a decisão registra a conta. Papéis (quem, dentro da conta, pode aprovar) continuam fora de escopo.
- Notificações (e-mail, push, Slack) de que há aprovação pendente; expiração automática de pedidos pendentes; aprovação em lote.
- Cancelar um run em andamento depois de aprovado.
- Garantia de que a execução siga o plano à risca: o plano orienta, mas não restringe tools nem argumentos nesta versão (ver decisão aberta 1).

## 4. Requisitos e critérios de aceite

**Métricas:** não aplicável nesta entrega (recurso de controle, sem meta numérica); o sucesso é verificado pelos critérios abaixo, em especial CA4 (nada executa antes da aprovação).

### Estados novos do run

| Estado / status     | Tipo     | Significado                                                      |
| ------------------- | -------- | ---------------------------------------------------------------- |
| `planning`          | ativo    | O modelo está redigindo o plano; nada é executado                |
| `awaiting_approval` | pausado  | Plano pronto; o run espera decisão humana, sem consumir execução |
| `rejected`          | terminal | Plano rejeitado; nada foi executado                              |

Após a aprovação, o run segue o modelo de estados da spec 009 (`perceiving` em diante). Mapeamento para o status do run: `planning` → `running`; `awaiting_approval` → `awaiting_approval` (novo); `rejected` → `rejected` (novo).

### Critérios de aceite

- [ ] **CA1 — Toggle e persistência:** dado o formulário de agente, quando o usuário ligar "Require approval" e salvar, então `requiresApproval` é gravado como `true`, aparece no detalhe e a API devolve o valor; criar sem o campo resulta em `false`; `PATCH` parcial que não envia o campo preserva o valor; valor não booleano retorna `400`.
- [ ] **CA2 — Agentes existentes:** dado um agente criado antes desta entrega, então ele continua funcionando exatamente como antes (`requiresApproval = false`), sem ação do usuário.
- [ ] **CA3 — Toggle desligado não muda nada:** dado um agente com `requiresApproval = false`, quando um run for disparado por qualquer origem, então não há fase de plano nem pausa, e `POST /agents/:id/run` mantém a resposta `200 { output }` síncrona de hoje.
- [ ] **CA4 — Plano antes de qualquer execução:** dado um agente ativo com `requiresApproval = true` e tools habilitadas, quando um run manual for iniciado, então o run grava um plano, termina a fase de planejamento em `awaiting_approval` e **nenhuma tool é executada** (nem de leitura, como `rag.search` ou `memory.*`), nem há efeito externo; a única chamada permitida é a do modelo para redigir o plano.
- [ ] **CA5 — Resposta do run manual pendente:** dado o CA4, então a resposta a `POST /agents/:id/run` indica que o run aguarda aprovação e traz o identificador do run e o plano (sem `output` final); o contrato `200 { output }` fica reservado para runs que executaram.
- [ ] **CA6 — Aprovar executa:** dado um run `awaiting_approval`, quando o usuário aprovar, então o agente executa normalmente (single shot ou loop conforme a spec 010), com o mesmo pedido, histórico e `conversationId` da solicitação original, o plano aprovado como orientação, e o run termina como em qualquer run (`succeeded` ou `failed`), com a saída disponível ao usuário.
- [ ] **CA7 — Rejeitar não executa:** dado um run `awaiting_approval`, quando o usuário rejeitar (com ou sem motivo), então o run termina como `rejected`, nenhuma tool nem geração de resposta é executada, o motivo (se houver) fica registrado e o encadeamento de agentes (spec 005) **não** é disparado.
- [ ] **CA8 — Decisão única:** dado um run que não está `awaiting_approval` (já aprovado, rejeitado, concluído, inexistente ou de outro agente), quando alguém tentar aprovar ou rejeitar, então a API retorna erro sem efeito (`404` para inexistente/de outro agente, `409` para estado inválido); duas aprovações simultâneas do mesmo run resultam em **uma** execução.
- [ ] **CA9 — Triggers pausam e aguardam:** dado um agente com aprovação ligada, quando um webhook, cron ou encadeamento de agentes o disparar, então o run é criado, planeja, fica `awaiting_approval` e **não executa** até alguém aprovar no console; o webhook continua respondendo o ack assíncrono de hoje (`202`), e cada disparo do cron cria seu próprio run pendente (sem deduplicação nesta versão; o acúmulo é um risco conhecido, ver decisão aberta 5).
- [ ] **CA10 — Cadeia de agentes:** dado um agente A com trigger "Agent" apontando para B, quando B exigir aprovação, então o run de B nasce pendente; e a cadeia que sai de um agente com aprovação só dispara depois da aprovação e do término com sucesso (spec 005), preservando a origem e o limite de profundidade da cadeia (`AGENT_CHAIN_MAX_DEPTH`) do run pendente.
- [ ] **CA11 — Falha do plano:** dado que o modelo falhe ao redigir o plano (provider indisponível, chave inválida), então o run termina `failed` com erro sanitizado (sem chaves), sem ficar pendente, e nada é executado.
- [ ] **CA12 — Alterações do agente durante a espera:** dado um run pendente, então (a) desligar o toggle do agente **não** dispensa a aprovação desse run, que continua pendente; (b) se o agente estiver `draft` ou tiver sido removido ao decidir, aprovar retorna erro sem executar (`409` para `draft`, `404` para removido; remover o agente remove seus runs pendentes, como o histórico hoje); (c) rejeitar continua possível mesmo com o agente `draft`.
- [ ] **CA13 — Persistência da pendência:** dado um run `awaiting_approval`, quando a API reiniciar, então o run continua pendente com o plano intacto e pode ser aprovado ou rejeitado depois.
- [ ] **CA14 — Histórico:** dado `GET /agents/:id/runs`, então cada run inclui o plano (quando houver), a decisão (aprovado/rejeitado), o instante da decisão e o motivo da rejeição; as transições registram planejamento, espera e decisão; runs anteriores a esta entrega continuam listados sem erro, com os campos novos vazios.
- [ ] **CA15 — Cache não contorna a aprovação:** dado que o plano (ou a geração) venha do cache (spec 014), então a aprovação humana ainda é exigida; a decisão de aprovar/rejeitar nunca é cacheada nem reaproveitada entre runs.
- [ ] **CA16 — Web, toggle:** dado o formulário, então existe o toggle "Require approval" com dica ("Runs wait for your approval of a plan before anything is executed."), o `PATCH` envia só o que mudou e o detalhe exibe se a aprovação é exigida.
- [ ] **CA17 — Web, painel Run:** dado um run manual pendente, então o painel mostra o plano em Markdown, o estado "Awaiting approval" e os botões **Approve** e **Reject** (rejeição com motivo opcional); ao aprovar, mostra "Running…" e depois a resposta; ao rejeitar, indica que nada foi executado. A caixa "Reply" (spec 011) só aparece depois que houver uma resposta executada.
- [ ] **CA18 — Web, Run history:** dado um run pendente (inclusive de webhook, cron ou encadeamento), então o Run history do agente mostra a tag "Awaiting approval", o plano e os botões Approve/Reject, e permite decidir sem recarregar a página; runs `rejected` mostram a tag "Rejected" e o motivo. Cores de tag com contraste AA nos temas claro e escuro.
- [ ] **CA19 — Segurança do registro:** dado o plano e o motivo de rejeição, então segredos são mascarados e o tamanho é limitado, como nas observações do loop (spec 009, CA6); o motivo de rejeição aceita até 500 caracteres e retorna `400` acima disso.

## 5. Contratos / impacto técnico

- API/endpoints:
  - `AgentResponse`, criar e atualizar ganham `requiresApproval: boolean` (opcional na entrada; padrão `false`).
  - `POST /agents/:id/run` em agente com aprovação ligada responde com o run pendente (identificador, estado `awaiting_approval` e plano) em vez de `{ output }`; formato exato e código HTTP no plano (ver decisão aberta 3).
  - Novos endpoints de decisão sobre um run do agente: aprovar e rejeitar (corpo opcional `{ reason }` na rejeição); aprovar devolve a saída como `POST /run` faz hoje.
  - `AgentRun` ganha o plano, a decisão, o instante da decisão e o motivo da rejeição; `status` ganha `awaiting_approval` e `rejected`; `state` ganha `planning`, `awaiting_approval` e `rejected`. Todos nulos em runs antigos.
- Modelo de dados: coluna booleana no agente (existentes = `false`) e campos de plano/decisão no histórico de runs, retrocompatíveis; migration aditiva e idempotente, na sequência das existentes.
- UI: toggle no formulário e no detalhe; plano, Approve/Reject e tags no painel Run e no Run history.
- Configuração/env: nenhuma nova variável.
- Documentação: atualizar [BUSINESS.md](../.docs/BUSINESS.md) (nova regra de negócio) e [ARCHITECTURE.md](../.docs/ARCHITECTURE.md) (novo fluxo de run).

## 6. Riscos e dependências

- **Falsa sensação de segurança:** o plano orienta mas não restringe; na execução o modelo pode agir diferente do plano aprovado. Mitigação: comunicar na dica da UI; avaliar restrição ao plano/aprovação por ação como evolução (decisão aberta 1). Dono: produto.
- **Sem autenticação:** qualquer pessoa com acesso ao console aprova. Mitigação: aceitar para o uso local/single-user atual; revisitar quando a pergunta de autenticação do BUSINESS.md for decidida. Dono: produto.
- **Pendências acumuladas:** cron frequente em agente com aprovação ligada pode gerar muitos runs pendentes. Mitigação: o acúmulo fica visível no Run history; limite, deduplicação e expiração ficam para evolução (decisão aberta 5). Dono: produto.
- **Custo extra:** cada run com aprovação faz uma chamada adicional ao modelo (o plano). Mitigação: cache da spec 014 (CA15 preserva a aprovação). Dono: engenharia.
- **Quebra do contrato síncrono do `POST /run`** apenas para agentes com o toggle ligado; o painel Run e quem consome a API precisam tratar o run pendente. Mitigação: CA3 e CA5. Dono: engenharia.
- Dependências: histórico de runs e estados (003, 009), modo de execução (010), conversas (011), encadeamento (005), cache (014).

## 7. Plano de testes

- Testes automatizados: validação e persistência do campo (padrão, parcial, inválido); runtime (plano sem executar tools, pausa, aprovação que executa em single shot e em loop, rejeição, decisão dupla/concorrente, falha do modelo no plano, agente `draft` ou removido, toggle desligado durante a espera, run antigo); triggers (webhook, cron e encadeamento pausam; cadeia só após aprovação); cache não dispensa aprovação; migration; web (toggle e dica, payload do `PATCH`, painel Run com plano e botões, Run history com pendente/rejeitado, run antigo sem campos novos).
- QA manual: (1) criar agente com `run_command` e "Require approval" ligado, pedir uma ação → conferir plano e que nada foi executado (checar o S.O.); (2) aprovar → execução e resposta; (3) repetir e rejeitar com motivo → run `rejected`, nada executado; (4) disparar o webhook do agente → run pendente no Run history, aprovar por lá; (5) reiniciar a API com um run pendente → ele continua pendente; (6) desligar o toggle com um run pendente → continua exigindo decisão.

## 8. Decisões abertas

1. **Plano orienta ou restringe a execução?** Proposto: o plano apenas orienta (sem bloquear tools ou argumentos fora dele). Alternativa: restringir às tools e argumentos do plano, ou pedir nova aprovação ao desviar. Impacto: força da garantia de segurança e complexidade do loop. Dono: usuário/produto.
2. **Quem pode aprovar e auditoria da decisão:** proposto: qualquer pessoa com acesso ao console, sem identificar o aprovador. Impacto: rastreabilidade; depende da decisão de autenticação do BUSINESS.md. Dono: produto.
3. **Formato do `POST /agents/:id/run` pendente:** proposto: `202` com `{ runId, status: 'awaiting_approval', plan }`. Alternativa: `200` com campo de status. Impacto: contrato e tratamento no painel Run. Dono: engenharia.
4. **Visibilidade de pendências fora do agente:** proposto: só no Run history e painel do próprio agente. Alternativa: indicador global (lista/contador de aprovações pendentes no menu). Impacto: descoberta de pendências de webhook/cron. Dono: produto.
5. **Limite ou expiração de pendências:** proposto: sem expiração nem limite nesta versão (escolha do usuário: pausam e aguardam). Impacto: acúmulo em crons frequentes. Dono: produto.
6. **Aprovação ao executar via `Reply` (spec 011):** proposto: cada mensagem da conversa gera um novo plano e uma nova aprovação. Alternativa: aprovar uma vez por conversa. Impacto: fricção em conversas longas vs. segurança. Dono: usuário/produto.
