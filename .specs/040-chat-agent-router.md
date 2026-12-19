# 040 - Chat com roteamento de agente pela JEV

- **Status:** done (verificação real com a JEV, CA18, pendente: exige `TYPESAFE_API_KEY`)
- **Data:** 2026-12-19 · **Atualizado em:** 2026-12-19
- **Relacionado:** [003](./003-agent-model-settings-and-run.md), [011](./011-run-conversation.md), [015](./015-agent-approval.md), [016](./016-account-auth-and-isolation.md), [017](./017-agent-cost-and-time-limits.md), [018](./018-agent-guardrails.md)

## 1. Contexto e problema

Hoje, para executar um agente, o usuário precisa saber qual agente quer, abri-lo no console e digitar o prompt no painel Run (ou no escritório 3D). Quem tem vários agentes precisa lembrar o que cada um faz.

Falta uma porta de entrada única, em formato de conversa: o usuário escreve o que precisa, a plataforma escolhe o agente mais adequado, executa e devolve a resposta no próprio chat.

A escolha do agente é feita pela **JEV** (modelo de decisão da TypeSafe AI, acessado pelo SDK dela): dado o prompt e a lista de agentes ativos da conta, decide qual executar.

## 2. Objetivo

Ao final desta entrega, o usuário logado abre `/chat`, escreve um prompt e vê, no chat, a resposta do agente que a JEV escolheu, chegando em streaming. Todas as regras de segurança, limites e aprovação dos runs continuam valendo.

## 3. Escopo

### Inclui

- Página `/chat`, só para usuário autenticado, **sem cabeçalho nem rodapé** do console: corpo de conversa ocupando a página e formulário fixo embaixo (campo de texto + botão de enviar).
- Botão no canto superior esquerdo que leva a `/agents`.
- Novo link "Chat" no menu principal do console, levando a `/chat`.
- Roteamento: a JEV recebe o prompt (e o histórico da conversa) e escolhe um entre os **agentes ativos da conta**.
- Execução de um run do agente escolhido e resposta entregue em streaming no chat.
- Conversa multi-turno: cada mensagem leva o histórico da sessão da tela (mesma ideia da spec 011). O histórico vive só na tela e some ao recarregar.
- Indicação, no chat, de qual agente respondeu (nome) e do estado "escolhendo agente / executando".
- Sem agente adequado ou conta sem agentes ativos: mensagem clara no chat, com link para criar agentes, sem executar nada.
- Agente com aprovação prévia (spec 015): o chat mostra o plano com **Aprovar** e **Rejeitar**; aprovar executa e transmite a resposta; rejeitar encerra o run e avisa no chat.
- Estados de erro (JEV indisponível, run falhou, bloqueado por guardrail, limite atingido) com mensagem genérica no chat.

### Fora de escopo

- Persistir conversas ou listar conversas anteriores.
- Encadear vários agentes numa mesma resposta escolhidos pela JEV (a cadeia por trigger da spec 005 continua como está).
- Escolher o agente manualmente no chat (passou a existir pelos slash commands, spec [041](./041-chat-slash-commands.md)), anexar arquivos, voz, edição ou regeneração de mensagens.
- Renderização avançada (Markdown rico, blocos de código com cópia): texto simples com quebras de linha nesta fase.
- Acesso ao chat por API key (só sessão do console).
- Treinar ou ajustar a JEV.

## 4. Requisitos e critérios de aceite

- [x] CA1: dado um usuário autenticado, quando acessa `/chat`, então vê a conversa vazia, o formulário embaixo e o botão de voltar no canto superior esquerdo, sem cabeçalho, rodapé nem menu lateral do console.
- [x] CA2: dado um usuário não autenticado, quando acessa `/chat`, então é redirecionado para o login, como nas demais páginas privadas.
- [x] CA3: dado o chat aberto, quando o usuário clica no botão de voltar, então navega para `/agents`.
- [x] CA4: dado o console, quando o usuário olha o menu principal, então há o link "Chat" e, ao clicar, vai para `/chat`, com o item marcado como ativo.
- [x] CA5: dado que a conta tem agentes ativos, quando o usuário envia um prompt, então o chat mostra a mensagem dele, um indicador de "escolhendo agente" e, em seguida, o nome do agente escolhido pela JEV.
- [x] CA6: dado um agente escolhido, quando o run executa, então a resposta aparece no chat em trechos sucessivos (streaming) e, ao final, fica completa e igual à saída gravada no histórico do run. Nenhum trecho é exibido antes de passar pelos guardrails de saída da spec 018.
- [x] CA7: dado que a JEV só pode escolher entre agentes **ativos da conta do usuário**, quando há agentes inativos ou de outra conta, então nunca são escolhidos nem revelados.
- [x] CA8: dado um chat com mensagens anteriores, quando o usuário envia nova mensagem, então a escolha do agente e o run recebem o histórico da sessão, e uma pergunta de seguimento ("e para amanhã?") é compreendida.
- [x] CA9: dado que a conta não tem agentes ativos, quando o usuário envia um prompt, então o chat responde que não há agente disponível, com link para criar agentes, e nenhum run é criado.
- [x] CA10: dado que a JEV não encontra agente adequado, quando o usuário envia o prompt, então o chat avisa que nenhum agente atende o pedido, sem executar nenhum run.
- [x] CA11: dado que a JEV está indisponível ou falha (erro, tempo esgotado, chave ausente), quando o usuário envia um prompt, então o chat mostra uma mensagem de erro genérica (sem detalhes internos ou credenciais), nenhum run é criado e o usuário pode tentar de novo.
- [x] CA12: dado um agente com aprovação prévia, quando é escolhido, então o chat mostra o plano com Aprovar e Rejeitar; ao aprovar, a resposta chega em streaming; ao rejeitar, o chat informa que foi rejeitado e nada é executado.
- [x] CA13: dado um prompt (ou histórico da conversa) que viola os guardrails (spec 018) ou excede os limites de entrada, frequência ou simultaneidade (spec 017), quando enviado pelo chat, então o chat mostra a mesma recusa genérica do run manual, sem o conteúdo bloqueado. Um prompt que já viola os guardrails de entrada é recusado **antes** de ser enviado à JEV (nada sai para o serviço externo) e, como nenhum agente foi escolhido, não cria run; os demais bloqueios e limites (saída, orçamento, frequência) acontecem no run e ficam registrados como nos demais caminhos.
- [x] CA14: dado um run iniciado pelo chat, quando termina, então aparece no Run history do agente com origem identificável como "chat", e na telemetria ao vivo como qualquer outro run.
- [x] CA15: dado que o usuário envia um prompt, quando a resposta ainda está chegando, então o formulário impede novo envio e oferece cancelar; ao cancelar, o streaming para e o chat indica "interrompido" (o destino do run em andamento está na seção 8).
- [x] CA15b: dado um prompt vazio ou só com espaços, quando o usuário tenta enviar, então o botão fica desabilitado e nada é enviado; dado que a conversa acumulada passa do limite de entrada (spec 017), então o chat avisa para iniciar uma nova conversa e o botão "Nova conversa" limpa a tela.
- [x] CA16: dado o chat em tela pequena (largura de celular), quando usado, então o campo de texto e o botão ficam acessíveis, o corpo rola sozinho e a mensagem nova fica visível; a navegação funciona por teclado e os leitores de tela anunciam a resposta nova.
- [x] CA17: dado que o usuário A usa o chat, quando B usa o chat, então nenhum conteúdo, agente ou run de A é visível ou acessível a B.
- [ ] CA18: dado a `TYPESAFE_API_KEY` real, quando o usuário envia prompts a uma conta com agentes de funções distintas, então a JEV escolhe o agente coerente (verificação manual contra o serviço real, fora da suíte automática).

### Requisitos não funcionais

- A escolha pela JEV deve concluir em até 5 s ou falhar (CA11); depois que a saída do agente está verificada, o primeiro trecho aparece em até 1 s.
- Sem dados de conversa gravados fora do run: o histórico não é persistido pelo chat; só o run normal é gravado, como hoje.
- A chave e qualquer credencial da JEV nunca chegam ao navegador nem aparecem em logs, respostas ou erros.
- A chamada à JEV conta nos limites de frequência da conta e não pode ser usada para contornar a spec 017.

## 5. Contratos / impacto técnico

- API/endpoints: um endpoint privado (só sessão) que recebe prompt + histórico e devolve eventos em streaming: agente escolhido, trechos da resposta, plano de aprovação pendente, fim e erro. Aprovar/rejeitar reaproveita os endpoints da spec 015. Forma exata no plano.
- Modelo de dados: sem tabela nova; a origem do run ganha o valor "chat" (verificar compatibilidade com o Run history e a telemetria, cujo contrato só aceita campos opcionais novos).
- UI: rota `/chat` fora do `AppShell` (tela cheia, como `/office`); novo item no menu principal; botão voltar; estados vazio, carregando, streaming, erro, sem agente e aprovação pendente. Seguir `.docs/DESIGN*.md` se existirem (não há no repositório hoje) e o visual atual do console.
- Configuração/env: credencial da JEV no servidor (variável de ambiente nova, não versionada) e, se preciso, tempo máximo da decisão. A integração usa o SDK TypeScript da TypeSafe; nome do pacote e modo de acesso (direto ou pelo AI Gateway da Vercel) a confirmar na seção 8.

## 6. Riscos e dependências

- Riscos:
  - A JEV é um modelo de decisão probabilístico: pode escolher o agente errado. Mitigação: mostrar o nome do agente escolhido; sem escolha manual nesta fase.
  - Enviar descrições e instruções dos agentes à JEV (serviço externo) expõe esse conteúdo; definir exatamente o que é enviado (ver seção 8).
  - Streaming do run: o loop do agente hoje devolve a saída ao final; é preciso decidir se o streaming é real (do modelo) ou da saída já pronta, sem quebrar guardrails de saída (spec 018) que verificam **antes** de entregar.
  - Custo extra por mensagem (JEV + run) e prompt injection no roteamento (o prompt do usuário influencia a decisão).
- Dependências: conta e chave da JEV (TypeSafe AI); runtime de agentes e aprovação (003, 015); autenticação (016); limites (017); guardrails (018).

## 7. Plano de testes

- Testes automatizados:
  - Web: rota protegida, botão voltar, link no menu, envio, mensagens, streaming incremental, cancelamento, estados de erro/sem agente, aprovação com Aprovar/Rejeitar (mockando a API).
  - API: autenticação obrigatória, só agentes ativos da conta, JEV mockada (escolha, sem escolha, falha, tempo esgotado), origem "chat" no run, guardrails e limites, isolamento entre contas.
  - Evals: incluir o novo endpoint na matriz de rotas privadas e no isolamento por conta.
- QA manual: conversa com 2+ agentes com funções distintas; pergunta de seguimento; agente com aprovação; conta sem agentes; JEV com chave inválida; celular e teclado.

## 8. Decisões abertas

- **Acesso à JEV — fechado (2026-12-19):** SDK direto `@typesafe-ai/sdk`, chave do operador em `TYPESAFE_API_KEY` (servidor). Falta a chave real para o CA18.
- **Streaming — fechado (2026-12-19):** a saída já verificada pelos guardrails (spec 018) é entregue em trechos de cerca de 48 caracteres; nada é exibido antes da verificação. Streaming token a token do modelo fica como follow-up.
- **Cancelar — fechado (2026-12-19), com desvio da recomendação:** cancelar interrompe a exibição ("interrompido"), mas o run termina no servidor sem ser exibido, porque abortá-lo exige propagar um sinal externo pelo limite de tempo e criar um estado `cancelled` em runs, telemetria e web. Abortar de verdade é follow-up.
- **O que a JEV recebe — fechado (2026-12-19):** por agente, só um rótulo de posição (nunca o id), o nome e a descrição (sem descrição: os 200 primeiros caracteres das instruções), com segredos mascarados; as instruções completas nunca saem do servidor. Mais as últimas 8 mensagens (500 caracteres cada) e o prompt.
- **Métrica de sucesso (dono: produto):** métrica de sucesso (ex.: % de mensagens em que o agente escolhido é considerado correto) não definida; sem número, o aceite fica funcional.
