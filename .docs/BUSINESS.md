# BUSINESS.md — Produto

> **Status:** rascunho ativo · **Atualizado em:** 2026-12-09

## 1. Problema

Agentes customizados/personalizados ficam espalhados, sem um ponto central para cadastrar, executar, evoluir e validar. Isso dificulta controle, manutenção e confiança no uso desses agentes.

## 2. Proposta de valor

Oferecer uma plataforma única para gerenciar agentes privados/customizados, com operações básicas de ciclo de vida, execução e verificação.

## 3. Público-alvo (inicial)

- Pessoas/times que criam e mantêm agentes personalizados para uso próprio ou interno.

## 4. Escopo inicial (MVP)

- ✅ Cadastro de agente (API)
- ✅ Listagem e consulta de agentes (API)
- ✅ Atualização de agente (API)
- ✅ Remoção de agente (API)
- ✅ Modelo, temperatura e status do agente; execução manual com prompt direto e histórico de runs (spec 003)
- ✅ Tools para agentes: listagem de todas as tools e habilitação por agente; primeira tool de temperatura (spec 004)
- ✅ Console web para operar o ciclo de vida (criar, consultar, editar, remover, triggers e teste de webhook — spec 002)
- ✅ Loop de execução com estado, objetivo e transições visíveis no histórico de runs (spec 009)
- ✅ Memória dos agentes como tools: fatos de longo prazo persistidos por agente e notas de curto prazo do run, habilitáveis por agente no modo loop, com seção Memory somente leitura no console (spec 012)
- ✅ Fonte de dados externa e ingestão de conhecimento: banco vetorial local (Pinecone Local em Docker, **volátil**) e página/API `/rag` para ingerir texto e arquivos `.md`, `.txt`, `.pdf`, `.doc`/`.docx`, listar e remover documentos (spec 013). Os agentes ainda não consultam esse conteúdo Os agentes consultam o corpus pelas tools `rag.search` (busca semântica, top-k trechos) e `rag.list_sources` (só metadados), habilitáveis por agente no modo Loop.
- ✅ Aprovação prévia por agente (spec 015): com "Require approval" ligado, todo run (manual, webhook, cron ou encadeamento) só gera um plano, sem executar nada, e fica aguardando a decisão humana no console; aprovar executa o agente, rejeitar encerra o run sem executar. O plano orienta, mas não restringe a execução; a decisão registra a conta que aprovou ou rejeitou (spec 016)
- ✅ Contas e isolamento (spec 016): cadastro e login com e-mail e senha; todo endpoint exige sessão (exceto criar conta, login e o webhook, protegido por token); cada conta só vê e opera os próprios agentes, runs, memória, documentos `/rag` e cache; dados anteriores às contas ficam com a primeira conta criada. Evals automatizados (`bun run evals`) verificam rotas privadas e isolamento
- ✅ Limites de custo e tempo dos runs (spec 017): tamanho máximo da entrada (campo e entrada + histórico, inclusive o payload do webhook), teto de tokens por geração e por run, tempo máximo rígido (a chamada em curso é interrompida) e limites de runs simultâneos e por minuto por conta e de chamadas por minuto ao webhook de cada agente; o consumo de tokens de cada run aparece no histórico. Não há quota diária/mensal nem painel de custos
- ✅ Guardrails de entrada e de saída (spec 018): toda entrada de um run (prompt, histórico, payload de webhook, prompt do cron, saída do agente anterior) e as instruções do agente são verificadas antes de chegar ao modelo (credenciais, tentativa de injeção de prompt ou de exfiltração); toda resposta e todo plano de aprovação são verificados antes de serem entregues, gravados ou encadeados (credenciais, trecho substancial das instruções, regra que o próprio agente declara nas instruções). Uma violação bloqueia o run (estado `blocked`, com etapa e categoria no histórico e **sem** o conteúdo); no run manual a resposta é `422` genérica. Instruções com credencial ou que mandem desligar os guardrails são recusadas ao salvar o agente (`400`). Os guardrails não são desligáveis por agente, entrada ou configuração. A verificação das regras do agente usa uma chamada curta extra ao modelo por run, contada no orçamento de tokens. Fora de escopo: injeção indireta (resultados de tools, páginas, documentos `/rag`) e moderação por serviço externo
- ✅ Tool `github.create_issue` (spec 020): o agente cria uma issue no repositório que o operador configurou (`GITHUB_ISSUES_REPO`; o agente não escolhe o repositório), pelo GitHub CLI (`gh`) do servidor e com a identidade dele, e recebe número, URL e título. **Desligada por padrão** (`GITHUB_ISSUES_ENABLED=true` para ligar), com limite de issues por run, recusa de duplicata de issue aberta com o mesmo título (devolve a existente), recusa de texto com credencial e rótulo fixo de origem (`almanac-agent`, criado se faltar) mais uma linha no corpo com o agente. Cada issue pode disparar outros agentes (spec 021). A verificação real (CA11) depende do `gh` autenticado pelo operador
- ✅ MCP da plataforma (spec 024): um cliente MCP (assistente de IA) lista, cria e atualiza agentes pelo endpoint `POST /mcp`, com as mesmas regras da API de agentes (validação, nome único, triggers, guardrails). Só essas três operações. **Exige API key** (spec 025) e age na conta da chave. O token do webhook nunca é devolvido pelo MCP.
- ✅ Telemetria ao vivo e página "Live agents" (spec 026): cada agente tem um canal de telemetria por WebSocket e a conta tem um canal de criação e remoção de agentes; a página **Live agents** do console lista todos os agentes da conta (nome, ativo/inativo, estado atual do run, origem manual/webhook/cron/agente e a última etapa, com motivo e ação) e se atualiza sozinha, qualquer que seja a origem do run, inclusive aprovação pendente e bloqueio por guardrail (só estágio e categoria, nunca o conteúdo bloqueado). O estado final do último run fica visível até o próximo. Entra pela sessão do console (sem API key), só mostra a própria conta, reconecta sozinha e se ressincroniza. Primeira fatia do épico "escritório 3D"; os eventos não são persistidos e a telemetria vale para **uma** instância da API.
- ✅ Escritório 3D (spec 027): a página **3D office** do console abre em tela cheia um escritório visto de cima com um robô e uma mesa por agente da conta; o estado do run aparece na pose, no rosto e no ícone do robô (e o agente inativo dorme), tudo ao vivo pela telemetria da spec 026. Clicar num robô abre um painel com configuração (modelo, modo, tools), run atual (objetivo, iteração, origem, tempo, tokens, linha do tempo) e último resultado. Há níveis de qualidade (alto, médio, baixo), tema claro e escuro e, sem WebGL, a lista da 026 com o mesmo painel. Ativos todos procedurais (sem downloads). - ✅ Caminhada e balão (spec 028): os robôs andam pelos corredores do escritório conforme o estado do run (estação de ferramentas ao agir e observar, mesa do gerente ao aguardar aprovação, mesa própria nos demais estados) e mostram um balão com a ação e o motivo da etapa atual (curtos, sem conteúdo bloqueado), que esmaece quando o robô fica ocioso. O estado final do run permanece visível até o próximo run (na 027 voltava a ocioso após 2 minutos). Com movimento reduzido do sistema, os robôs ficam nas mesas, sem animação contínua. Linhas de encadeamento (029) ainda não existem.
- ✅ Escritório 3D (spec 027): a página **3D office** do console abre em tela cheia um escritório visto de cima com um robô e uma mesa por agente da conta; o estado do run aparece na pose, no rosto e no ícone do robô (e o agente inativo dorme), tudo ao vivo pela telemetria da spec 026. Clicar num robô abre um painel com configuração (modelo, modo, tools), run atual (objetivo, iteração, origem, tempo, tokens, linha do tempo) e último resultado. Há níveis de qualidade (alto, médio, baixo), tema claro e escuro e, sem WebGL, a lista da 026 com o mesmo painel. Ativos todos procedurais (sem downloads). Robôs caminhando e balões (028) ainda não existem.
- ✅ Linhas de encadeamento no escritório 3D (spec 029): cada trigger "Agent" ativo aparece como uma linha discreta entre o agente de origem e o de destino, criada, alterada ou removida ao vivo quando o trigger muda. Quando um run dispara o outro, um pulso percorre a linha e o destino passa a mostrar o novo run; se o disparo é recusado (destino inativo, profundidade máxima, saída grande demais, limite de capacidade ou entrada bloqueada por guardrail), o pulso para antes do destino. Com movimento reduzido, a linha só recebe um destaque estático e breve. O evento não carrega entrada nem saída e só chega à própria conta.
- ✅ Pessoas, ambiente e prompt no escritório 3D (specs 030, 031 e 032): cada agente é uma pessoa (homem ou mulher, com aparência própria e estável), num escritório mobiliado com zonas de trabalho, ferramentas, gerente, descanso e copa; ao clicar numa pessoa, o painel permite digitar o prompt e executar o agente (mesmas regras da página do agente: só agente ativo, aprovação de plano, guardrails e limites), e a pessoa reage ao vivo.
- ✅ Abrir no 3D, caminhada no encadeamento e Zzz (specs 033, 034 e 035): a página do agente tem o toggle "Abrir no 3D" (desligado por padrão); ligado, ao enviar o prompt o usuário vai ao escritório e a execução acontece lá. Quando um agente aciona outro, a pessoa de origem caminha até o destino, entrega a tarefa e volta (no disparo recusado, para antes e volta). Agentes inativos mostram "Zzz" animados acima da cabeça.
- ✅ Vida no escritório 3D (specs 036 a 039): o escritório tem uma cozinha e uma sala de jogos (ping-pong, pebolim, sinuca e videogame com TV). O agente ocioso (ativo, sem run) reveza sozinho entre comer na cozinha, jogar e cochilar na própria mesa; dois agentes ociosos podem jogar juntos (ping-pong e pebolim só com par). O agente inativo continua dormindo na mesa com "Zzz". Quando chega uma tarefa e o agente está fora da mesa, ele pega o celular e volta andando para a mesa usando o celular, e ao sentar guarda o celular e usa o computador; se dormia na mesa, só acorda e usa o computador. É só visual: não muda o estado real do agente nem a telemetria.
- ✅ API keys e Bearer (spec 025): cada conta cria, lista e revoga as próprias API keys no console (página "API keys"); a chave completa aparece uma única vez. Enviada como `Authorization: Bearer`, autentica a API privada como a conta dona, com o mesmo isolamento, e é **obrigatória no MCP**, que passa a agir na conta da chave (a conta única `MCP_ACCOUNT_EMAIL` deixou de existir e a decisão "sem autenticação" da spec 024 foi substituída). Chaves não criam nem revogam chaves; expiração é opcional; sem escopos por chave (a chave tem os direitos da conta).
- ✅ Chat (spec 040): a página `/chat` (sem cabeçalho nem rodapé, botão de voltar para `/agents`, link "Chat" no menu) é uma conversa em que o usuário escreve o que precisa e a JEV (TypeSafe AI) escolhe, entre os agentes **ativos da conta**, qual executa; a resposta chega em streaming, com o nome do agente. A conversa tem memória só na tela (some ao recarregar). Sem agente adequado, o chat avisa e não executa nada; agente com aprovação prévia mostra o plano com Aprovar/Rejeitar no próprio chat. Vale tudo o que vale para qualquer run (guardrails, limites, isolamento); o run aparece no histórico com origem "Chat". A JEV só recebe nome e descrição dos agentes, nunca as instruções. Fora: conversas persistidas, escolha manual do agente e cancelar o run no servidor.
- ✅ Slash commands no chat (spec 041): ao digitar `/` no início do campo do `/chat`, um popup lista os agentes **ativos da conta**; filtra ao digitar (sem diferenciar maiúsculas e acentos), navega com setas, e Enter, Tab ou clique completam o comando. Enviada a mensagem, o agente escolhido executa **sem passar pela JEV** (a mensagem mostra "escolhido por você"); editar o comando desfaz a escolha. Um agente inativo, removido ou de outra conta é tratado como indisponível. Vale tudo o que vale para qualquer run (guardrails, limites, aprovação, origem "Chat").
- ✅ Personal AI (spec 042): `/personal-ai` é um assistente pessoal fixo, com cara de outro produto (fora do console, sem link no menu), liberado só às contas configuradas. Conversa por texto (resposta em streaming) ou voz (a resposta volta em áudio). Consulta os dados da plataforma (menos credenciais e segredos), cria e usa as próprias tabelas, **aprende** preferências e padrões de uso (o usuário vê, edita e apaga as memórias), guarda trechos de conhecimento para recuperar depois e busca na internet citando a origem. Não altera nem apaga dados da plataforma; tudo o que faz fica numa auditoria. Vale o que vale para qualquer run (guardrails, limites).
- ⏳ Execução de agente (disparo mínimo por trigger webhook/cron implementado; contrato completo pendente)
- ⏳ Verificação de agente (critério a definir em spec)

> Status real do código: CRUD de agentes implementado na API com persistência PostgreSQL e triggers webhook/cron (spec 001). Execução avançada e verificação ainda pendentes.
>
> Jornada principal: **criar → executar → atualizar → verificar**. Listagem e
> remoção completam o ciclo de vida.

## 5. Conceitos principais

- **Agent**: entidade configurável que representa um agente customizado/privado.
- **Execution**: execução de um agente com uma entrada, produzindo um resultado (definição pendente).
- **Verification**: checagem do estado/configuração do agente (definição pendente).

## 6. Fora de escopo (por enquanto)

- Marketplace público de agentes
- Execução/orquestração complexa multiagente em produção (a execução individual está no MVP). Exceção registrada: existe um fluxo multiagentes **externo à plataforma**, que roda no GitHub Actions e serve ao próprio repositório, não aos usuários do produto. Na spec 021, uma issue aberta por quem tem permissão de escrita é implementada por um agente da OpenAI (OpenAI CLI), que abre um PR ligado à issue ou comenta por que não implementou; os agentes de review (spec 022) e de QA (spec 023) agem sobre o PR. Esse fluxo não usa os agentes, runs, tools nem a API do Almanac, não aparece no console e não muda o escopo do produto; o agente nunca mescla nem aprova PR. Operação: [QA.md §6](./QA.md#6-agente-que-implementa-issues-spec-021)
- Multi-tenancy avançado
- Billing

## 7. Decisões de produto em aberto

- Quais campos compõem o cadastro de um agente?
- O que significa "executar" um agente e como o resultado é entregue (síncrono, streaming, assíncrono)?
- O que significa "verificar" (validação estática, health check, teste de prompt/modelo)?
- O sistema será single-user/local ou terá autenticação?
- Quais integrações/model providers serão suportados?
