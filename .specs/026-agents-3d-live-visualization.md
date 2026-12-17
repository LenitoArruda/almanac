# 026 - Escritório 3D dos agentes com telemetria em tempo real

- **Status:** draft
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (refinada após entrevista `feature-concept`: escritório com robôs, balão de raciocínio, encadeamento, canal da conta, foco em demonstração)
- **Aprovação:** pedido direto do usuário no chat (`/create-spec`, com captura de tela do pedido) e decisões da entrevista registradas na seção 8. A spec ainda **não** foi aprovada para implementação.
- **Relacionado:** [005-agent-trigger-chain.md](./005-agent-trigger-chain.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [010-agent-execution-mode.md](./010-agent-execution-mode.md), [015-agent-approval.md](./015-agent-approval.md), [016-account-auth-and-isolation.md](./016-account-auth-and-isolation.md), [017-agent-cost-and-time-limits.md](./017-agent-cost-and-time-limits.md), [018-agent-guardrails.md](./018-agent-guardrails.md), [025-api-keys-and-mcp-bearer-auth.md](./025-api-keys-and-mcp-bearer-auth.md), [002-web-agent-console.md](./002-web-agent-console.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [QA.md](../.docs/QA.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

O console mostra os agentes como lista e o estado de um run só aparece no painel Run e no Run history do agente aberto, e só depois de atualizar a tela. Quem opera vários agentes não tem uma visão única de **quais agentes existem, quais estão trabalhando agora e o que cada um está fazendo**. Isso se agrava porque runs não nascem só do console: um webhook, um cron ou o encadeamento de outro agente (spec 005) executam agentes **em segundo plano**, sem ninguém olhando o painel.

O usuário quer uma visualização 3D de todos os agentes da conta, atualizada em tempo real, e que cada agente publique a própria telemetria para isso. A prioridade declarada é a **demonstração** da plataforma funcionando (por exemplo, na pós-graduação), com a leitura operacional como benefício secundário.

## 2. Objetivo

Ao final desta entrega:

- Existe uma página em tela cheia com um **escritório 3D visto de cima** (câmera no estilo de jogos como Roblox), em que cada agente é um **robô/avatar** com a própria mesa.
- A cena reflete o que acontece com cada agente **enquanto acontece**, qualquer que seja a origem do run (manual, webhook, cron ou encadeamento), sem recarregar a página.
- Cada agente tem o próprio canal de eventos de telemetria, identificado pelo seu ID, e a conta tem um canal próprio para criação e remoção de agentes.
- Cada robô mostra nome, estado e um balão de fala com o raciocínio da etapa atual; ao clicar nele, um painel mostra detalhes adicionais.
- Encadeamentos entre agentes aparecem como linhas com um pulso quando um agente dispara outro.

**Como saberemos que funcionou:** uma demonstração de 2 minutos, sem recarregar a página e sem travar, em que um run manual, um por webhook, um por cron e um por encadeamento aparecem ao vivo na cena, com um agente sendo criado e removido durante a demo, em uma conta com até 30 agentes. Não há linha de base: a visão não existe hoje.

## 3. Escopo

### Inclui

- **Página 3D em tela cheia:** uma rota do console cuja cena ocupa toda a janela, renderizada com **Three.js** (exigência do pedido), sem o `AppShell`, com saída para o restante do console e link no menu.
- **Escritório visto de cima:** câmera elevada, no estilo Roblox, com zoom e movimento (pan) pela cena e foco no robô ao selecioná-lo. Cada agente tem uma **mesa própria** em um escritório que cresce com o número de agentes; o posicionamento é automático (a pessoa não reposiciona mesas).
- **Robôs/avatares:** um robô por agente, com aparência blocada de baixo número de polígonos. O visual usa modelos 3D gratuitos de licença permissiva **somente se todos os ativos forem gratuitos e puderem ser usados e redistribuídos neste projeto**; caso contrário, robôs e mobília são construídos no próprio código com formas básicas (decisão fechada, ver seção 8).
- **Carga inicial:** ao abrir a página, a plataforma lista os agentes da conta e a cena renderiza **todos eles**, cada um com seu estado atual (incluindo um run em andamento ou aguardando aprovação, se houver).
- **Tempo real por WebSocket** (exigência do pedido): a página mantém uma conexão que recebe os eventos de telemetria e atualiza a cena sem polling.
- **Telemetria por agente:** a plataforma emite os eventos de cada agente em um **canal próprio, derivado do ID do agente**. A página assina o canal de cada agente exibido.
- **Canal da conta:** um canal leve, da própria conta, que avisa a **criação e a remoção de agentes**, para que o robô apareça (ou saia) do escritório ao vivo.
- **Eventos de telemetria** (conteúdo, não formato): início do run (com a origem: manual, webhook, cron ou agente), cada mudança de estado do loop (spec 009) com o motivo, a ação escolhida e a observação, fim do run (estado final), aprovação pendente ou decidida (spec 015), bloqueio por guardrail (spec 018), **disparo de encadeamento** (agente de origem e agente de destino, spec 005) e alteração ou remoção do próprio agente (nome, status ativo/inativo).
- **Estado inicial ao assinar:** ao assinar o canal de um agente, a página recebe o estado atual dele (run em andamento, último estado), de modo que nenhum evento anterior à conexão faça a cena divergir.
- **Representação do estado:** cada estado do run (planejando, aguardando aprovação, rejeitado, percebendo, raciocinando, agindo, observando, iterando, atingido, esgotado, falhou, bloqueado) e o agente inativo têm aparência e comportamento distintos. Os robôs **caminham pelo escritório** conforme o que fazem: ficam na própria mesa quando ociosos ou pensando, vão a uma estação de ferramentas ao agir e observar, vão a uma estação de aprovação ao aguardar a decisão humana, e dormem quando o agente está inativo (mapeamento exato na decisão aberta 1).
- **Balão de fala:** acima do robô, um texto curto com o motivo e a ação da etapa atual, tal como o loop já registra (por exemplo, "calling web_search…"). Não é cadeia de pensamento do modelo e não exige nova chamada ao modelo.
- **Encadeamento:** uma linha entre o agente de origem e o de destino de cada trigger "Agent" ativo, e um pulso que percorre a linha quando um run encadeia o outro.
- **Painel de detalhes ao clicar:** abre sem sair da cena e mostra, para o agente selecionado: nome, descrição, status ativo/inativo, modelo e modo de execução, tools habilitadas, estado atual, objetivo do run, iteração atual e máximo, linha do tempo das transições do run (com ação e observação), origem do run, tokens consumidos e tempo decorrido, resultado do último run (sucesso, falha, bloqueio, rejeição, esgotamento, em trecho truncado) e link para a página do agente. Fechar o painel (botão ou `Esc`) volta à cena.
- **Conexão resiliente:** indicador visível do estado da conexão (conectado, reconectando, desconectado); reconexão automática; após reconectar, a página recupera o estado atual de todos os agentes e a lista de agentes antes de voltar a aplicar eventos.
- **Acessibilidade e alternativa textual:** a informação da cena (agentes, nomes, estados) também fica em uma lista navegável por teclado, e a animação respeita `prefers-reduced-motion`.
- **Estados da página:** carregando, conta sem agentes, erro ao carregar, WebGL indisponível (cai na lista textual com aviso).
- Atualizar a matriz de rotas dos evals, a documentação (BUSINESS.md, ARCHITECTURE.md, QA.md) e os testes.

### Fora de escopo

- Criar, editar, executar, aprovar ou rejeitar agentes **a partir da cena** (a cena é só leitura; o painel aponta para a página do agente).
- Persistir ou reexibir o histórico de eventos de telemetria: o histórico continua sendo o Run history (specs 003/009). A telemetria é transmitida ao vivo e não é guardada separadamente.
- Reposicionar mesas ou personalizar o escritório (as posições são automáticas e não são salvas).
- Texto de "pensamento" gerado pelo modelo para a cena (ver decisão fechada 2).
- Autenticação por API key (Bearer, spec 025) nas conexões de telemetria: elas usam só a sessão do console.
- Mais de uma instância da API, telemetria entre contas, e clientes que não sejam o console web.
- Áudio, realidade virtual, câmera guiada e captura/gravação da cena.
- Aplicativo móvel; a página é pensada para desktop, com a lista textual como alternativa em telas pequenas.

## 4. Requisitos e critérios de aceite

### Cena e carga inicial

- [ ] **CA1:** dado uma conta com N agentes (até 30), quando a pessoa abre a página 3D, então a cena ocupa toda a janela, mostra o escritório visto de cima e exatamente N robôs, cada um em uma mesa própria e com seu nome.
- [ ] **CA2:** dado agentes ativos e inativos, quando a cena carrega, então um agente inativo é visivelmente distinto (robô dormindo) de um agente ativo.
- [ ] **CA3:** dado um agente com um run em andamento (ou aguardando aprovação) no momento em que a página é aberta, quando a cena carrega, então esse robô já aparece no estado e no lugar corretos, sem esperar um novo evento.
- [ ] **CA4:** dado uma conta sem agentes, quando a página abre, então a pessoa vê o escritório vazio com ação para criar o primeiro agente, e o robô novo aparece sozinho quando um agente for criado (CA13).
- [ ] **CA5:** dado que o carregamento da lista falha, quando a página abre, então a pessoa vê um erro com ação de tentar novamente, e a cena não mostra dados parciais como se fossem completos.
- [ ] **CA6:** dado um navegador sem WebGL, quando a página abre, então a pessoa vê um aviso e a lista textual dos agentes e estados, que continua sendo atualizada em tempo real.
- [ ] **CA7:** dado a cena aberta, quando a pessoa usa zoom, movimento (pan) ou seleciona um robô, então a câmera responde sem sair da visão de cima e foca no robô selecionado.

### Telemetria em tempo real

- [ ] **CA8:** dado a página aberta, quando um run **manual** é disparado em um agente (por exemplo, em outra aba), então o robô muda de estado conforme as etapas do loop (Perceber, Raciocinar, Agir, Observar, Iterar) até o estado final, sem recarregar a página.
- [ ] **CA9:** dado a página aberta, quando um run é disparado por **webhook**, por **cron** ou por **encadeamento** de outro agente, então a cena reflete esse run do mesmo modo, e a origem do run aparece no painel de detalhes.
- [ ] **CA10:** dado um agente com "Require approval" ligado (spec 015), quando um run entra em planejamento e aguarda aprovação, então o robô vai à estação de aprovação; quando é aprovado ou rejeitado, então a cena mostra o estado resultante e o robô retorna à sua mesa.
- [ ] **CA11:** dado um run bloqueado por guardrail (spec 018), quando o bloqueio ocorre, então a cena mostra o estado `blocked` com a etapa e a categoria, e **nenhum conteúdo bloqueado** (entrada ou saída) trafega na telemetria.
- [ ] **CA12:** dado um run que termina em `achieved`, `exhausted`, `failed` ou `rejected`, quando termina, então o estado final fica visível no robô até o próximo run daquele agente, e o robô volta à sua mesa.
- [ ] **CA13:** dado a página aberta, quando um agente é **criado**, então um novo robô aparece no escritório, em uma mesa livre, sem recarregar; quando é **removido**, então o robô sai da cena; quando é renomeado, ativado ou desativado, então o nome e o estado mudam.
- [ ] **CA14:** dado dois agentes executando ao mesmo tempo, quando ambos mudam de estado, então a cena mostra o estado correto de cada um, sem que o evento de um altere o outro.
- [ ] **CA15:** dado eventos do mesmo agente que chegam fora de ordem ou repetidos, quando a página os recebe, então a cena nunca volta a um estado mais antigo do que o já exibido.
- [ ] **CA16:** dado um agente que tem mais de um run ativo ao mesmo tempo, quando a cena o mostra, então exibe o run mais recente e um contador de runs ativos, e o painel lista todos.

### Balão de fala e encadeamento

- [ ] **CA17:** dado um robô executando uma etapa, quando o estado muda, então o balão mostra o motivo e a ação da etapa atual (texto truncado em tamanho limitado) e some ou fica esmaecido quando o robô fica ocioso.
- [ ] **CA18:** dado agentes com trigger "Agent" (spec 005), quando a cena carrega, então cada encadeamento ativo aparece como uma linha entre o agente de origem e o de destino; quando o trigger é criado, alterado ou removido, então a linha aparece, muda ou some sem recarregar.
- [ ] **CA19:** dado um run que dispara outro agente por encadeamento, quando o disparo ocorre, então um pulso percorre a linha da origem ao destino e o robô de destino passa a mostrar o novo run.
- [ ] **CA20:** dado um encadeamento cujo destino não executa (agente inativo, profundidade máxima da cadeia ou entrada bloqueada), quando o disparo é recusado, então o pulso não chega ao destino e nenhum run aparece nele.

### Canais e segurança

- [ ] **CA21:** dado dois agentes, quando um deles emite telemetria, então apenas quem assinou o canal **daquele** agente a recebe.
- [ ] **CA22:** dado duas contas, quando um agente é criado ou removido em uma, então o canal da conta da outra não recebe nada.
- [ ] **CA23:** dado uma pessoa sem sessão válida, quando tenta abrir a conexão de telemetria, então a conexão é recusada e nenhum evento é entregue.
- [ ] **CA24:** dado uma pessoa autenticada, quando tenta assinar o canal de um agente de **outra conta** ou de um ID inexistente, então a resposta é a mesma nos dois casos (como a spec 016: nunca revela que o agente existe) e nenhum evento é entregue.
- [ ] **CA25:** dado uma conexão cuja origem de navegador (`Origin`) não é a do console, quando tenta conectar, então é recusada (mesma defesa de CSRF da spec 016).
- [ ] **CA26:** dado a sessão encerrada (logout ou expiração) com a página aberta, quando isso acontece, então a conexão é encerrada em até 30 s, a cena para de receber eventos e a pessoa é levada à tela de login.
- [ ] **CA27:** dado qualquer evento de telemetria, quando entregue, então não contém credenciais, token de webhook, nem conteúdo que o Run history já não mostraria à mesma conta; campos de texto longos (ação, observação, motivo) chegam truncados em tamanho limitado, com o texto completo disponível pelo histórico do run.

### Resiliência

- [ ] **CA28:** dado a conexão perdida (rede ou reinício da API), quando isso acontece, então o indicador mostra "reconectando", a página tenta reconectar sozinha com intervalo crescente e, ao conseguir, recarrega a lista de agentes e o estado atual de todos antes de aplicar novos eventos, sem duplicar nem perder o estado final de um run (nem a criação ou remoção de um agente) ocorrido durante a queda.
- [ ] **CA29:** dado a página fechada ou o componente desmontado, quando isso acontece, então a conexão e as assinaturas são encerradas e a API não mantém recursos da conexão.
- [ ] **CA30:** dado uma falha ao emitir telemetria (conexão lenta, cliente que travou, nenhum assinante), quando isso acontece, então o run do agente **não** é afetado nem atrasado: a telemetria nunca derruba, bloqueia ou altera um run.

### Interação e acessibilidade

- [ ] **CA31:** dado a cena, quando a pessoa clica em um robô, então o painel de detalhes abre com os dados descritos no escopo e continua atualizando em tempo real enquanto aberto; clicar em outro robô troca o conteúdo e clicar fora ou `Esc` fecha.
- [ ] **CA32:** dado um agente selecionado que é removido enquanto o painel está aberto, quando isso acontece, então o painel fecha e informa que o agente foi removido.
- [ ] **CA33:** dado uma pessoa que navega só pelo teclado ou por leitor de tela, quando usa a lista textual, então consegue percorrer os agentes, ouvir nome e estado, selecionar um e abrir o mesmo painel de detalhes.
- [ ] **CA34:** dado `prefers-reduced-motion` ativo, quando a cena renderiza, então os robôs não caminham nem há animação contínua; as mudanças de estado aparecem sem movimento (por exemplo, por indicador de cor e ícone) e os pulsos de encadeamento viram um destaque estático e breve.
- [ ] **CA35:** dado tema claro ou escuro (spec 002), quando a página abre, então o painel, o balão e a lista respeitam o tema ativo, e o escritório mantém contraste legível em ambos.

### Requisitos não funcionais

- **Latência:** do instante em que o estado de um run muda ao instante em que a cena o mostra, até **1 s** no p95 em ambiente local, com a página aberta.
- **Desempenho da cena:** **60 quadros por segundo ou mais** com **30 agentes** (robôs andando, balões e linhas ativos) em um notebook comum, sem GPU dedicada. Acima de 30 agentes o escritório cresce e a cena reduz o nível de detalhe em vez de travar; essa faixa não tem meta de quadros por segundo nesta entrega.
- **Peso:** os ativos 3D carregam sob demanda, só nesta página, e não pesam no restante do console.
- **Volume de telemetria:** a telemetria de um agente é limitada a um número de eventos por segundo (proposta: 20); o excedente é agrupado para o último estado, nunca descarta o estado final.
- **Recursos:** no máximo **5 conexões** de telemetria simultâneas por conta e **200 assinaturas** por conexão (propostas; decisão aberta 5).
- **Observabilidade:** abertura, encerramento e recusa de conexão, e assinatura recusada, aparecem no log de eventos de segurança (spec 016), sem conteúdo dos eventos.

## 5. Contratos / impacto técnico

> Nesta seção ficam só os contratos de alto nível. O desenho técnico vai para o plano.

- **API/endpoints:** um ponto de conexão WebSocket autenticado pela mesma sessão do console (cookie), com assinatura por ID de agente e pelo canal da conta, e um meio de obter o **estado atual** de todos os agentes da conta (estado de run em andamento e encadeamentos incluídos) para a carga inicial e a ressincronização. Rota nova é privada por padrão e entra na matriz de rotas dos evals.
- **Telemetria:** cada evento traz ID do agente, ID do run (quando houver), número de sequência crescente por agente, tipo do evento, instante e os campos do evento (estado, motivo, ação, observação, origem, tokens, iteração; no encadeamento, origem e destino). Os eventos do canal da conta trazem criação e remoção.
- **Modelo de dados:** sem tabelas novas previstas; o estado atual vem dos runs e dos agentes já persistidos (specs 001, 003, 005, 009, 015). Os eventos não são persistidos.
- **UI:** nova página em tela cheia (fora do `AppShell`, com saída para o console), link no menu, painel de detalhes e lista textual alternativa. Novas dependências: Three.js (definida pelo usuário) e eventuais modelos 3D gratuitos, a serem justificados e com licença conferida no plano.
- **Configuração/env:** limites de conexões, assinaturas e eventos por segundo configuráveis com padrão seguro; sem eles, vale o padrão (mesma regra da spec 017).

## 6. Riscos e dependências

- **Riscos:**
  - Estado divergente entre a cena e o run real (evento perdido na queda de conexão). Mitigação: ressincronização completa ao reconectar e número de sequência (CA15, CA28).
  - Vazamento entre contas pelos canais. Mitigação: autorização por agente na assinatura e por conta no canal da conta, resposta idêntica para inexistente e de outra conta, entradas na matriz de evals (CA21, CA22, CA24).
  - Conteúdo sensível (entrada/saída de run, bloqueio de guardrail) trafegando em evento ou balão. Mitigação: eventos com campos limitados e truncados; nenhum conteúdo bloqueado (CA11, CA27).
  - Telemetria degradar a execução de agentes. Mitigação: emissão desacoplada do run (CA30).
  - Custo visual: robôs que caminham, balões e linhas aumentam o esforço de animação e o risco de queda de quadros. Mitigação: meta de 30 agentes, ativos leves e carregamento sob demanda.
  - Licença dos modelos 3D gratuitos (uso, redistribuição, atribuição). Mitigação: conferir a licença de cada ativo no plano; sem licença clara, usar os robôs procedurais.
  - Os contadores e os estados de runs vivem na memória de **uma** instância da API (spec 017); com mais de uma instância a telemetria só chegaria a quem estivesse na instância que executa o run. Fora de escopo agora (decisão aberta 6).
  - Desempenho e acessibilidade de uma cena 3D em dispositivos fracos. Mitigação: lista textual alternativa e nível de detalhe adaptativo (CA6, CA33, CA34).
- **Rollout:** entrega aditiva (rota e endpoints novos, sem migração nem mudança de contrato existente); não exige feature flag. Reverter é remover a rota e os canais, sem efeito nos runs.
- **Dependências:** a spec 025 (API keys) altera a autenticação em paralelo: esta spec depende de a sessão por cookie continuar válida para a conexão, e a matriz de rotas dos evals deve ser atualizada sobre a versão da 025. Também dependem: loop e estados (spec 009), trigger "Agent" e profundidade máxima da cadeia (spec 005), aprovação (spec 015), contas e sessão (spec 016), limites (spec 017), guardrails (spec 018), tema e console (spec 002), Three.js e suporte a WebSocket na API (a definir no plano).

## 7. Plano de testes

- **Testes automatizados:**
  - API: emissão de telemetria para cada transição do loop e para cada origem de run (manual, webhook, cron, agente); evento de encadeamento (disparado e recusado); criação e remoção no canal da conta; autorização na assinatura (sem sessão, outra conta, ID inexistente); `Origin` inválida; truncamento e ausência de conteúdo bloqueado; ordenação por sequência; limites de conexões e assinaturas; falha de entrega não afeta o run.
  - Evals: nova rota/conexão na matriz de rotas (privada por padrão) e casos de isolamento entre contas para os dois tipos de canal.
  - Web: o escritório renderiza N robôs; atualização do estado, do balão e dos destinos de caminhada a partir de eventos simulados; chegada e saída de robôs; linhas e pulsos de encadeamento; reconexão e ressincronização; painel de detalhes; lista textual por teclado; estados vazio, erro e sem WebGL; `prefers-reduced-motion`. A cena Three.js é testada por sua camada de dados e pela lista textual; o desenho em canvas é verificado no QA manual.
- **QA manual:** roteiro da demonstração de 2 minutos (run manual, webhook, cron, encadeamento, aprovação, bloqueio por guardrail, criação e remoção de um agente) sem recarregar; derrubar e subir a API e ver a reconexão; conferir tema claro/escuro, teclado e redução de movimento; medir a fluidez com 30 agentes.

## 8. Decisões

### Fechadas (entrevista com o usuário, 2026-12-17)

1. **Prioridade:** demonstração. O critério de sucesso é a demo de 2 minutos descrita no objetivo.
2. **"Raciocínio":** balão de fala com o motivo e a ação da etapa atual, como o loop já registra; nenhuma nova chamada ao modelo para explicar o pensamento.
3. **Metáfora visual:** robôs/avatares em um escritório visto de cima (estilo Roblox), cada um com sua mesa.
4. **Layout:** escritório com mesas posicionadas automaticamente; sem reposicionamento pela pessoa.
5. **Movimento:** os robôs caminham pelo escritório de acordo com o que fazem.
6. **Encadeamento:** linhas entre agentes com pulso ao disparar (entra nesta fatia).
7. **Agentes novos ao vivo:** sim; o canal da conta avisa criação e remoção.
8. **Ativos 3D:** modelos gratuitos de licença permissiva se **todos** forem gratuitos e utilizáveis no projeto; caso contrário, robôs e mobília procedurais no código.
9. **Volume:** até 30 agentes a 60 quadros por segundo.

### Abertas

1. **Estações e mapeamento estado → lugar.** Proposta: mesa própria para ocioso, planejando, percebendo, raciocinando e iterando; "estação de ferramentas" para agindo e observando; "mesa do gerente" para aguardando aprovação; cama/cadeira reclinada para agente inativo; volta à mesa nos estados finais. _Impacto:_ define a animação e o desenho do escritório. _Dono:_ usuário, a confirmar no plano.
2. **Estado final visível.** Proposta: o indicador do estado final (atingido, falhou, bloqueado, rejeitado, esgotado) permanece sobre o robô até o próximo run. _Impacto:_ leitura do último resultado. _Dono:_ usuário.
3. **Mais de um run simultâneo no mesmo agente.** A spec 017 limita runs simultâneos por conta, não por agente (CA16 propõe mostrar o mais recente e um contador). _Dono:_ usuário.
4. **Detalhe do resultado no painel.** Proposta: trecho truncado com link para o Run history (coerente com CA27). _Dono:_ usuário.
5. **Limites de volume.** Conexões por conta (5), assinaturas por conexão (200) e eventos por segundo por agente (20) são propostas sem base de uso real. _Dono:_ usuário, a confirmar no plano.
6. **Mais de uma instância da API.** A telemetria fica restrita a uma instância, como os limites da spec 017. _Proposta:_ manter assim e registrar na arquitetura. _Dono:_ usuário, quando houver escala horizontal.
7. **"Tela cheia".** Interpretada como a cena ocupando toda a janela, sem o `AppShell` (e não a API de tela cheia do navegador). _Proposta:_ manter; botão de tela cheia do navegador como extra opcional. _Dono:_ usuário.
8. **Mais de 30 agentes.** Sem meta de quadros por segundo nesta entrega; o escritório cresce e reduz o detalhe. _Dono:_ usuário, se a conta real passar disso.
