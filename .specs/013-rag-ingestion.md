# 013 - Fonte de dados externa (banco vetorial local) e ingestão de conhecimento em /rag

- **Status:** done
- **Data:** 2026-12-14
- **Atualizado em:** 2026-12-14 (refinada após a criação; escopo ampliado a pedido do usuário: tools `rag.search` e `rag.list_sources` para os agentes)
- **Aprovação:** pedido direto do usuário no chat. **Aprovada pelo usuário no chat em 2026-12-14**, com as propostas das decisões abertas 1–7 valendo até decisão diferente. O usuário confirmou seguir com o Pinecone Local mesmo ciente de que é em memória e está em fim de vida.
- **Relacionado:** [002-web-agent-console.md](./002-web-agent-console.md), [004-agent-tools.md](./004-agent-tools.md), [012-agent-memory.md](./012-agent-memory.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Os agentes só conhecem o que está no próprio cadastro (instruções), no que o usuário digita em cada run e nos fatos que eles mesmos guardam (spec 012). Não existe um lugar para o usuário dar a eles **conteúdo próprio** (anotações, manuais, relatórios) como fonte de consulta.

Para evitar configurar várias integrações externas, a decisão do usuário é ter **uma única fonte de dados externa**: um banco vetorial **Pinecone rodando localmente em Docker**. Separadamente, o usuário precisa de uma forma de **alimentar essa fonte**: uma página e uma API de ingestão, em `/rag`, onde ele cria textos e envia arquivos.

> **Premissa verificada em 2026-12-14:** o Pinecone Local (emulador em Docker) é **em memória** e teve o fim de vida anunciado para 2026-10-07 (documentação oficial do Pinecone). Consequências aceitas pelo usuário neste pedido: os dados ingeridos **somem quando o contêiner do banco é parado ou reiniciado**, e o emulador não recebe mais atualizações. A spec trata isso como requisito (ver CA11, CA13 e riscos), e não como detalhe.

## 2. Objetivo

Ao final desta entrega:

- Existe um banco vetorial local, subido com Docker, que o projeto usa como única fonte de dados externa.
- O usuário abre **RAG** no menu, em `/rag`, e consegue ingerir conteúdo escrevendo um texto ou selecionando arquivos `.md`, `.txt`, `.pdf` e `.doc`/`.docx`.
- O usuário vê o que está ingerido, com o estado de cada item, e consegue remover o que não quer mais.
- A mesma ingestão está disponível por API.

## 3. Escopo

### Inclui

- **Banco vetorial local:** o Pinecone Local rodando em Docker, iniciado por um único comando documentado, com endereço configurável por variável de ambiente. A API **não deixa de subir** se ele estiver desligado: só a funcionalidade `/rag` fica indisponível, com erro claro.
- **Ingestão de texto:** um campo de texto livre, com título opcional, que vira um documento ingerido.
- **Ingestão de arquivos:** seleção de um ou mais arquivos `.md`, `.txt`, `.pdf`, `.doc` e `.docx` (ver decisão aberta 1). Cada arquivo vira um documento; o resultado é informado **por arquivo**, e a falha de um não impede os demais.
- **Processamento:** extração do texto, divisão em trechos, geração dos vetores (embeddings) e gravação no banco vetorial, guardando a ligação de cada trecho com seu documento de origem.
- **Gestão:** listar os documentos ingeridos (nome ou título, origem texto/arquivo, tipo, tamanho, quantidade de trechos, data) e remover um documento (apaga todos os seus trechos).
- **API sob `/rag`:** ingerir texto, ingerir arquivos, listar e remover documentos.
- **Web:** nova página `/rag` e novo link **RAG** no menu de navegação, tanto na barra lateral (desktop) quanto na gaveta (mobile), com indicação da página ativa.
- **Tools de consulta para os agentes** (pedido do usuário no chat, 2026-12-14; substitui a decisão aberta 2), listadas em `GET /tools` e habilitáveis uma a uma por agente, como as demais; nenhuma vem habilitada por padrão:

  | Tool               | Descrição (texto exibido ao usuário)                                                                                                         |
  | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
  | `rag.search`       | Semantic search over the RAG corpus. Returns top-k text chunks with score, source id, and title. Use when answering needs private documents. |
  | `rag.list_sources` | List RAG sources ingested (metadata only: id, title, kind, chunkCount).                                                                      |
  - `rag.search` recebe a pergunta em texto e, opcionalmente, quantos trechos devolver (1 a 10; padrão 5); devolve os trechos mais parecidos, do mais ao menos relevante, cada um com pontuação, id e título do documento de origem e o texto. Sem documentos ou sem resultados, devolve lista vazia, sem falhar o run.
  - `rag.list_sources` não recebe argumentos e devolve, por documento, só id, título, tipo (`text` ou `file`) e quantidade de trechos, sem o conteúdo.
  - **Modo RAG exclusivo (pedido do usuário, 2026-12-14):** enquanto um agente tem `rag.search` ou `rag.list_sources` habilitada, ele só pode buscar informação no RAG: as tools que consultam fontes externas (`web_search`, `openai` e `get_temperature`) ficam indisponíveis para ele, e ele deve responder apenas com o que o RAG devolveu, **citando na resposta o título do documento (nome do arquivo ou título do texto) de onde tirou cada informação**, e dizendo que não encontrou quando não houver trecho relevante. `run_command` e as tools de memória não são afetadas.
  - A base é única e global (sem isolamento por agente, como no restante desta spec).

- **Aviso de volatilidade:** a página informa que o banco local é temporário e que os documentos se perdem se ele for reiniciado.

### Fora de escopo

- Injeção automática de trechos no contexto de todo run: o agente só consulta o RAG quando chama as tools.
- Busca híbrida, filtros por documento e reordenação dos resultados.
- Buscar ou pré-visualizar trechos na própria página `/rag`.
- Persistência durável dos dados após reinício do banco, backup ou migração para o Pinecone em nuvem.
- Outras fontes de dados externas (bancos relacionais, Notion, Drive, URLs, crawlers).
- OCR de PDFs escaneados (imagem sem texto), planilhas, apresentações e outros formatos.
- Edição do conteúdo de um documento já ingerido (para alterar, remove-se e ingere-se de novo).
- Isolamento por agente, por usuário ou por coleção: há uma única base de conhecimento global (o produto não tem autenticação, [BUSINESS.md](../.docs/BUSINESS.md)).
- Reingestão automática após o banco ser reiniciado.
- Detecção de duplicados: ingerir o mesmo arquivo duas vezes cria dois documentos.
- Paginação, busca e filtros na lista de documentos (o volume é limitado pela capacidade do banco local, CA13).
- Mascaramento de segredos no conteúdo ingerido: o texto é guardado como o usuário o enviou (ver riscos).

## 4. Requisitos e critérios de aceite

### Banco vetorial local

- [x] **CA1 — Subir o banco:** dado o repositório recém-clonado com Docker instalado, quando o desenvolvedor executar o comando documentado, então o banco vetorial local fica no ar no endereço configurado, sem outro passo manual além de variáveis de ambiente do `.env.example`.
- [x] **CA2 — Primeira ingestão sem preparo:** dado o banco recém-iniciado e vazio, quando o primeiro documento for ingerido, então a estrutura necessária no banco é criada automaticamente e a ingestão conclui.
- [x] **CA3 — Dependências indisponíveis:** dado o banco vetorial parado, ou o provedor de embeddings sem configuração (ex.: chave ausente), quando a API subir, então ela sobe normalmente e o restante do produto funciona (a configuração de `/rag` é opcional no boot); quando uma operação de `/rag` for chamada, então responde erro claro de indisponibilidade que identifica qual dependência falhou, sem detalhes internos nem segredos, e a página mostra a mensagem e uma ação de tentar de novo.

### Ingestão de texto

- [x] **CA4 — Texto:** dado um texto válido digitado na página, quando o usuário enviar, então o documento aparece na lista com origem "texto", o título informado (ou um título padrão quando vazio) e a quantidade de trechos, e o campo é limpo.
- [x] **CA5 — Texto inválido:** dado um texto vazio, só com espaços ou acima do limite (decisão aberta 3), quando o usuário tentar enviar, então nada é ingerido e a mensagem explica o motivo; o envio de texto vazio nem chega a ser possível na interface.

### Ingestão de arquivos

- [x] **CA6 — Arquivos aceitos:** dados um ou mais arquivos `.md`, `.txt`, `.pdf` e `.doc`/`.docx` com texto extraível, quando o usuário os selecionar e enviar, então cada um vira um documento na lista com nome, tipo, tamanho e quantidade de trechos, e o texto de cada um fica consultável no banco vetorial.
- [x] **CA7 — Arquivos rejeitados:** dado um arquivo de extensão não suportada, acima do limite de tamanho (decisão aberta 3), vazio ou sem texto extraível (ex.: PDF só com imagens), quando for enviado, então ele é recusado com um motivo legível **por arquivo**, nada dele é gravado e os demais arquivos do mesmo envio continuam sendo ingeridos.
- [x] **CA8 — Conteúdo que não corresponde à extensão:** dado um arquivo cuja extensão é permitida mas cujo conteúdo não é daquele formato (ex.: um executável renomeado para `.pdf`), quando for enviado, então é recusado como arquivo inválido e nunca é executado nem aberto fora da extração de texto.
- [x] **CA9 — Falha parcial sem sobras:** dado um documento cuja ingestão falha no meio (ex.: banco cai após gravar parte dos trechos, ou provedor de embeddings recusa), então o documento **não** aparece na lista e nenhum trecho dele permanece no banco; o usuário é avisado e pode tentar de novo.

### Gestão e volatilidade

- [x] **CA10 — Listar:** dado um conjunto de documentos ingeridos, quando o usuário abrir `/rag` ou consultar a listagem pela API, então vê cada documento com nome/título, origem, tipo, tamanho, quantidade de trechos e data, do mais recente ao mais antigo; sem documentos, vê um estado vazio que explica como ingerir.
- [x] **CA11 — Reinício do banco:** dado que o banco vetorial foi reiniciado e perdeu seus dados, quando o usuário listar os documentos, então a lista está **vazia** (nunca mostra documento cujos trechos não existem mais) e a página continua mostrando o aviso de volatilidade; o usuário consegue ingerir de novo sem nenhum passo manual.
- [x] **CA12 — Remover:** dado um documento ingerido, quando o usuário confirmar a remoção, então o documento sai da lista e todos os seus trechos saem do banco; remover um documento que já não existe é tratado como sucesso (idempotente); a remoção pede confirmação antes de executar.
- [x] **CA13 — Capacidade:** dado que a ingestão excederia a capacidade do banco local (limite de 100 mil registros por índice informado na documentação do Pinecone Local), quando o usuário tentar ingerir, então a ingestão falha com mensagem de capacidade e, pelo CA9, não deixa sobras.

### Menu e página

- [x] **CA14 — Menu:** dado o console web em qualquer tela, quando o usuário olhar o menu (barra lateral no desktop; gaveta no mobile), então existe o link **RAG** que leva a `/rag`, é navegável por teclado e fica destacado quando a rota `/rag` está ativa.
- [x] **CA15 — Página:** dado `/rag`, então a página tem duas áreas de ingestão (texto livre e seleção de arquivos, aceitando só as extensões permitidas) e a lista de documentos; mostra estado de carregamento, de erro e vazio; e durante uma ingestão em andamento o botão de envio fica desabilitado e há indicação de progresso por arquivo.
- [x] **CA16 — Resultado por arquivo:** dado um envio com vários arquivos, quando terminar, então a página mostra o resultado de cada um (ingerido ou o motivo da recusa) e a lista é atualizada sem recarregar a página.

### Tools de consulta (agentes)

- [x] **CA17 — Registro e habilitação:** dado `GET /tools`, então `rag.search` e `rag.list_sources` aparecem com a descrição da seção 3, aparecem no formulário do agente como os demais toggles e nenhum agente, novo ou existente, vem com elas habilitadas.
- [x] **CA18 — Buscar:** dado um agente em loop com `rag.search` habilitada e documentos ingeridos, quando o modelo chamar a tool com uma pergunta, então a observação traz até o número pedido de trechos (padrão 5, máximo 10), do mais relevante ao menos, cada um com pontuação, id e título do documento e texto; o trecho de um documento removido não aparece mais.
- [x] **CA19 — Buscar sem resultado ou com erro:** dada uma base vazia, então a resposta é uma lista vazia; dada uma pergunta vazia ou argumentos inválidos, ou banco/provedor de embeddings indisponível, então a chamada falha como erro de tool com motivo legível, sem detalhes internos, e o run **não** falha por isso (spec 009).
- [x] **CA20 — Listar fontes:** dado um agente com `rag.list_sources` habilitada, quando o modelo chamar a tool, então recebe cada documento ingerido com id, título, tipo e quantidade de trechos, sem conteúdo; base vazia devolve lista vazia.
- [x] **CA21 — Só documentos:** dado qualquer busca, então os resultados são trechos de conteúdo ingerido e nunca o registro interno que descreve o documento; o texto devolvido chega ao modelo como dado de referência delimitado, e as instruções e tools do agente continuam sendo só as do cadastro.
- [x] **CA22 — Linha do tempo:** dado um run que chamou as tools, então cada chamada aparece na linha do tempo como ação e observação, com truncamento e mascaramento da spec 009.

- [x] **CA23 — Sem busca fora do RAG:** dado um agente com `rag.search` ou `rag.list_sources` habilitada e também `web_search`, `openai` ou `get_temperature` habilitadas no cadastro, quando um run for executado, então essas tools não são oferecidas ao modelo e qualquer tentativa de chamá-las falha como erro de tool (o run não falha por isso); sem nenhuma tool `rag.*` habilitada, o comportamento anterior é mantido.
- [x] **CA24 — Resposta só com o RAG:** dado um agente com tool `rag.*` habilitada, então a instrução enviada ao modelo manda responder apenas com o conteúdo devolvido pelo RAG a citar, na resposta, o título do documento de origem de cada informação usada (o mesmo título que `rag.search` devolve), e a declarar que não encontrou quando a busca não trouxer nada relevante.
- [x] **CA25 — Formulário:** dado o formulário do agente, quando o usuário habilitar uma tool `rag.*`, então as tools externas são desmarcadas e ficam desabilitadas com a explicação do motivo; ao desabilitar as tools `rag.*`, voltam a poder ser marcadas.
- [x] **CA26 — Tools exigem Loop (regra geral, spec 010):** dado o cadastro de um agente, quando o modo for Single shot e houver qualquer tool habilitada (criação ou edição que mexa em tools ou modo), então a API recusa com `400` no campo `executionMode` ("Tools only work in Loop mode..."); no formulário, Single shot fica indisponível enquanto houver tools marcadas e as tools não podem ser marcadas em Single shot, com a explicação. Agentes salvos antes da regra continuam editáveis em outros campos.

### Requisitos não funcionais

- **Desempenho:** ingerir um arquivo de até 1 MB de texto leva menos de 30 s no p95, e um texto de até 10.000 caracteres, menos de 10 s (alvos propostos, decisão aberta 3).
- **Privacidade e segurança:** o conteúdo ingerido é tratado como dado do usuário: não vai para logs, nem no sucesso nem na falha ([RULES.md](../.docs/RULES.md#5-segurança-e-privacidade)); segredos do `.env` não aparecem em respostas; nomes de arquivo são tratados como texto (sem interpretar caminhos ou HTML); o envio de arquivos valida tipo, tamanho e quantidade na borda. Atenção: o texto ingerido sai da máquina se os vetores forem gerados por um provedor externo (decisão aberta 4).
- **Acessibilidade:** campos com rótulos associados, seleção de arquivos e remoção operáveis por teclado, foco visível, resultados e erros anunciados a leitores de tela, contraste AA nos temas claro e escuro (padrões web em [DEVELOPMENT.md](../.docs/DEVELOPMENT.md#4-web-appsweb)).
- **Observabilidade:** falhas de ingestão e de indisponibilidade do banco ficam no log da API com identificador do documento e motivo, sem o conteúdo.
- **Idioma:** textos da interface em en-US; identificadores, rotas e endpoints em inglês.

## 5. Contratos / impacto técnico

- **API/endpoints:** grupo `/rag` com: ingerir texto, ingerir um ou mais arquivos em um único envio, listar documentos e remover documento. Erros previsíveis e sem detalhe interno: validação (`400`), tipo/tamanho não suportado (`415`/`413`), documento inexistente (`404` na consulta; remoção idempotente), banco ou provedor de embeddings indisponível (`503`). Contratos exatos no plano.
- **Modelo de dados:** o banco vetorial guarda os trechos e os metadados do documento de origem. A fonte de verdade da lista de documentos precisa **refletir o que realmente existe no banco vetorial** (CA11); onde esse registro vive é decisão do plano.
- **UI:** nova rota `/rag`, nova página e novo item de menu, seguindo o padrão do console (componentes shadcn/ui, tokens de tema). O menu hoje só tem o índice de agentes; ele passa a ter também a navegação para RAG.
- **Configuração/env:** variáveis novas e documentadas no `.env.example` (endereço do banco vetorial, nome do índice, limites de tamanho) e a chave do provedor de embeddings conforme a decisão aberta 4; comando único para subir o banco local com Docker.
- **Dependências externas:** Docker instalado na máquina de desenvolvimento; imagem do Pinecone Local; provedor de embeddings (decisão aberta 4).
- **Permissões:** não aplicável: o produto não tem autenticação nem papéis. Qualquer cliente com acesso à API pode ingerir e remover, como nos demais endpoints.
- **Documentação:** BUSINESS.md, ARCHITECTURE.md (stack, variáveis, decisões), DEVELOPMENT.md/README (como subir o banco) e `.specs/README.md` são atualizados na implementação.
- **Rollout/rollback:** nada existente muda de comportamento; a funcionalidade é aditiva e isolada em `/rag`. Remover o contêiner e a rota desfaz a entrega sem impacto em agentes.

## 6. Riscos e dependências

- **Fim de vida e volatilidade do Pinecone Local:** o emulador está sem manutenção desde 2026-10-07 e perde os dados ao reiniciar; futuras versões do cliente podem deixar de ser compatíveis. Mitigação: aviso na página (CA11), lista que nunca mente, ingestão repetível, e a troca do banco fica como decisão aberta 5 para quando os dados precisarem durar. Dono: produto.
- **Capacidade (100 mil registros por índice):** documentos grandes consomem muitos trechos. Mitigação: limites de tamanho (decisão aberta 3) e erro de capacidade (CA13). Dono: engenharia.
- **Provedor de embeddings:** a geração de vetores precisa de um modelo de embeddings; o Pinecone Local não é, por premissa, a fonte de embeddings (suporte a inferência no emulador não foi confirmado). Hoje o projeto só tem chave OpenAI, e usar um provedor externo envia o conteúdo para fora da máquina, o que pesa para agentes "privados". Dono: usuário (decisão aberta 4).
- **Extração de PDF e `.doc`:** PDFs complexos, protegidos por senha ou escaneados podem não render texto; `.doc` (formato binário antigo) é mais difícil de ler que `.docx`. Mitigação: recusa clara por arquivo (CA7). Dono: engenharia.
- **Segredos no conteúdo ingerido:** o usuário pode enviar textos ou arquivos com senhas e chaves, que ficam guardados em claro no banco local e (conforme a decisão aberta 4) seguem para o provedor de embeddings. Mitigação: aviso na página de que o conteúdo não deve incluir segredos; nenhum conteúdo em logs. Dono: produto.
- **Arquivos hostis:** upload de arquivos de terceiros. Mitigação: validação por conteúdo, limites e nenhuma execução (CA8). Dono: engenharia.
- **Qualidade da divisão em trechos:** trechos mal dimensionados prejudicam a futura recuperação. Mitigação: parâmetros definidos no plano e revisados na spec de consulta. Dono: engenharia.
- **Injeção de instruções via documentos:** o texto ingerido volta ao modelo pelas tools e pode conter instruções de terceiros. Mitigação: delimitar e rotular como dado (CA21), tools opt-in por agente. Dono: engenharia.
- **Busca só vale em loop:** como as demais tools, `rag.*` só são usadas no modo Loop (spec 010). Dono: produto.
- **Dependências:** nenhuma spec bloqueia esta; a spec de consulta pelos agentes virá depois (specs 004 e 009 fornecem o mecanismo de tools).

## 7. Plano de testes

- **Testes automatizados:**
  - API: ingestão de texto (válido, vazio, acima do limite); ingestão de cada formato; recusa por extensão, tamanho, vazio, sem texto e conteúdo que não corresponde à extensão; envio de vários arquivos com falha parcial (os demais seguem); falha no meio sem sobras (CA9); listagem (ordem, vazia, após reinício simulado do banco); remoção (existente, inexistente, apaga todos os trechos); banco indisponível com a API de pé (`503`); provedor de embeddings indisponível. Banco vetorial e provedor de embeddings são simulados nos testes.
  - Web: link RAG no menu (desktop e gaveta mobile, ativo na rota), página `/rag` (estados de carregamento/erro/vazio/lista), envio de texto, seleção de arquivos com extensões filtradas, resultado por arquivo, confirmação de remoção, aviso de volatilidade, botão desabilitado durante o envio.
- **QA manual:**
  1. Subir o banco com o comando documentado → o contêiner fica de pé e a API conecta (CA1).
  2. Abrir o console, clicar em **RAG** no menu → vai para `/rag`, item destacado (CA14).
  3. Colar um texto com título e enviar → aparece na lista com origem "texto" e trechos (CA4).
  4. Selecionar um `.md`, um `.txt`, um `.pdf` e um `.docx` juntos → os quatro entram e o resultado aparece por arquivo (CA6, CA16).
  5. Enviar um `.png` renomeado para `.pdf` e um PDF só de imagem → cada um é recusado com motivo e os demais seguem (CA7, CA8).
  6. Remover um documento, confirmando → some da lista (CA12).
  7. Parar e subir de novo o contêiner → a lista fica vazia, o aviso continua visível e é possível ingerir de novo (CA11).
  8. Parar o contêiner e abrir `/rag` → a API segue no ar, a página mostra indisponibilidade com "tentar de novo" (CA3).
  9. Repetir os passos 2 a 4 em viewport mobile e com o tema escuro.

## 8. Decisões abertas

Nenhuma decisão bloqueia a implementação; as propostas valem até o dono decidir diferente.

1. **Formatos Word** — o pedido diz `.doc`. Proposto: aceitar `.doc` (formato antigo) e `.docx` (formato atual, o que a maioria das pessoas chama de "doc"). Alternativa: só `.docx`, mais simples e confiável. Impacto: esforço e confiabilidade da extração. Dono: usuário.
2. **Consulta pelos agentes** — decidida pelo usuário em 2026-12-14: entra nesta spec como as tools `rag.search` e `rag.list_sources`, sem injeção automática no contexto.
3. **Limites, alvos e métrica de sucesso** — proposto: até 10 arquivos por envio, 10 MB por arquivo, 100.000 caracteres por texto; desempenho dos NFRs; sucesso medido pela fração de tentativas de ingestão concluídas sem erro, com meta de 95% em uso normal (sem banco ou provedor fora do ar). Impacto: capacidade do banco local, custo de embeddings e critério de aceite. Dono: usuário/engenharia.
4. **Provedor de embeddings** — o Pinecone Local não gera vetores por si (suporte a inferência não confirmado). Proposto: usar a API da OpenAI, que o projeto já usa (mesma `OPENAI_API_KEY`), mesmo modelo para todos os documentos. Alternativas: modelo local sem enviar dados para fora; outro provedor. Impacto: custo, privacidade do conteúdo e dependência de chave. Dono: usuário.
5. **Futuro do armazenamento** — proposto: seguir com o Pinecone Local nesta spec, como pedido. Aberto: quando os dados precisarem durar entre reinícios, migrar para banco vetorial com persistência (ex.: Qdrant em Docker, pgvector no Postgres atual) ou Pinecone em nuvem. Impacto: perda de dados a cada reinício e dependência de um emulador sem manutenção. Dono: usuário.
6. **Título do texto e documentos repetidos** — proposto: título opcional (padrão com data e hora) e nenhuma detecção de duplicados. Alternativa: título obrigatório e aviso ao repetir um nome. Impacto: organização da lista. Dono: produto.
7. **Gestão mínima** — listar e remover não foram pedidos, mas sem eles o usuário não consegue corrigir uma ingestão errada. Proposto: manter ambos no escopo. Alternativa: só ingerir. Impacto: um endpoint e uma ação de interface a mais. Dono: usuário.
