# 014 - Cache em duas camadas (Redis e PostgreSQL) para chamadas ao LLM e ao banco vetorial

- **Status:** done
- **Data:** 2026-12-14
- **Atualizado em:** 2026-12-14 (refinada: CA18 deixou de supor registro de custo/tokens, que não existe hoje)
- **Aprovação:** pedido direto do usuário no chat (duas camadas: memória via Redis e storage via PostgreSQL). **Aprovada pelo usuário no chat em 2026-12-14**, com as propostas das decisões abertas 1–6 valendo até decisão diferente.
- **Relacionado:** [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md), [009-agent-loop-and-state.md](./009-agent-loop-and-state.md), [010-agent-execution-mode.md](./010-agent-execution-mode.md), [012-agent-memory.md](./012-agent-memory.md), [013-rag-ingestion.md](./013-rag-ingestion.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Todo run de agente faz chamadas caras e lentas a serviços externos: o **modelo de linguagem** (uma geração por run no modo single shot, uma por iteração no modo loop, spec 009/010) e, quando o agente usa `rag.search` (spec 013), um **embedding da pergunta na OpenAI** mais uma **consulta ao banco vetorial (Pinecone)**.

Hoje, repetir o mesmo input repete tudo: mesma geração, mesmo custo, mesma espera. Isso acontece com frequência real: o mesmo cron rodando a mesma instrução, um webhook reenviado, o usuário reexecutando um agente para conferir, ou o agente buscando a mesma pergunta no corpus em runs diferentes. O usuário quer **não bater no Pinecone nem no LLM a todo momento para o mesmo input**.

## 2. Objetivo

Ao final desta entrega:

- Uma chamada ao LLM ou uma busca no corpus **idêntica a uma já feita e ainda válida** é respondida pelo cache, sem chamar o provedor nem o Pinecone.
- O cache tem **duas camadas**: uma **em memória (Redis)**, rápida e descartável, e uma **em storage (PostgreSQL)**, durável e que sobrevive a reinícios do Redis e da API.
- O usuário enxerga no histórico do run **o que veio do cache** e consegue ver os números de acerto, e uma falha do cache **nunca derruba um run**.

## 3. Escopo

### Inclui

- **Dois pontos cacheáveis** (e só eles):
  1. **Geração do modelo:** a resposta de cada chamada ao LLM feita pelo harness do agente (single shot e cada iteração do loop).
  2. **Busca no corpus (`rag.search`):** o resultado da pergunta (embedding + consulta ao Pinecone) para a mesma pergunta e o mesmo `topK`.
- **Camada 1 (Redis):** consultada primeiro; entradas com validade curta (TTL).
- **Camada 2 (PostgreSQL):** consultada quando a camada 1 não tem a entrada; entradas com validade mais longa.
- **Ordem de leitura e escrita:**
  - Leitura: camada 1 → camada 2 → origem (LLM ou Pinecone).
  - Acerto na camada 2 **repõe** a entrada na camada 1.
  - Resposta vinda da origem é gravada nas **duas** camadas.
- **Degradação segura:** Redis fora do ar → só a camada 2 é usada; PostgreSQL do cache com erro → só a camada 1; ambas fora → vai direto à origem. O run não falha por causa do cache.
- **Invalidação ligada ao corpus:** qualquer ingestão ou remoção de documento em `/rag` torna inválidos os resultados de busca em cache feitos antes dela.
- **Registro no run:** ação/observação cacheada fica marcada no histórico do run (spec 009) como vinda do cache e de qual camada; a origem nunca é chamada nesses casos.
- **Consulta e limpeza:** endpoint de estatísticas (acertos e erros por camada e por ponto cacheável) e endpoint para limpar o cache (tudo, ou só um ponto cacheável).
- **Configuração:** liga/desliga global, TTL por camada e tamanho máximo por entrada.
- **Infra local:** Redis disponível no mesmo `docker compose` já usado para o Pinecone Local.

### Fora de escopo

- Cache **semântico** (reaproveitar resposta de input "parecido"): só input idêntico após normalização simples.
- Cache das **tools com efeito ou dado vivo** (`run_command`, `web_search`, `openai`, `get_temperature`, tools de memória): a resposta delas pode mudar ou o ato importa.
- Cache dos **embeddings de ingestão** (spec 013) e do trabalho de ingestão em si.
- Streaming parcial de respostas (não existe hoje).
- Tela dedicada no web para administrar o cache (o histórico do run mostra o que veio do cache; o resto é via API).
- Cache compartilhado entre agentes diferentes (ver decisão aberta 1).

## 4. Requisitos e critérios de aceite

- [ ] CA1: dado um agente em single shot e uma resposta já em cache para o mesmo input, quando o agente roda de novo com o mesmo input e as mesmas configurações, então a resposta é devolvida sem nova chamada ao provedor do modelo e o run termina com sucesso.
- [ ] CA2: dado um input igual a um já respondido, mas com outro modelo, outra temperatura ou outras instruções do agente, quando o agente roda, então o cache **não** é usado e o provedor é chamado.
- [ ] CA3: dado um agente em loop, quando uma iteração produz exatamente o mesmo contexto de uma iteração já respondida e válida, então a decisão vem do cache; quando o contexto muda em qualquer parte (observações, memória, conversa), então vai ao provedor.
- [ ] CA4: dado um `rag.search` idêntico (mesma pergunta normalizada e mesmo `topK`) a um já feito e válido, quando o agente o chama, então o resultado vem do cache, sem chamar a OpenAI nem o Pinecone.
- [ ] CA5: dado um resultado de `rag.search` em cache, quando um documento é ingerido ou removido em `/rag`, então a mesma busca seguinte vai ao Pinecone e reflete o novo corpus.
- [ ] CA6: dado um acerto na camada 1, quando a leitura ocorre, então a camada 2 e a origem não são consultadas.
- [ ] CA7: dado um erro de camada 1 e acerto na camada 2, quando a leitura ocorre, então a entrada volta para a camada 1 (se ela estiver disponível) e o run segue normalmente.
- [ ] CA8: dado Redis indisponível, quando um run lê e grava cache, então o cache funciona só com PostgreSQL, o run termina com sucesso e a indisponibilidade fica registrada em log (sem expor segredos).
- [ ] CA9: dadas as duas camadas indisponíveis, quando um run roda, então ele chama a origem normalmente e termina com sucesso.
- [ ] CA10: dada uma entrada cuja validade expirou, quando é lida, então conta como erro de cache (miss) e a origem é chamada; entradas expiradas não são devolvidas nem da camada 1 nem da 2.
- [ ] CA11: dada uma chamada à origem que falhou (erro do provedor, timeout, resposta vazia), quando termina, então **nada** é gravado em cache.
- [ ] CA12: dada uma resposta maior que o tamanho máximo por entrada, quando seria gravada, então não é gravada e o run segue normalmente.
- [ ] CA13: dado o cache desligado por configuração, quando um run acontece, então nenhuma camada é lida nem gravada e o comportamento é idêntico ao anterior a esta spec.
- [ ] CA14: dado um acerto de cache, quando o usuário abre o histórico do run, então a etapa correspondente indica que veio do cache e de qual camada.
- [ ] CA15: dado o endpoint de estatísticas, quando consultado, então devolve acertos e erros por camada e por ponto cacheável, coerentes com os runs executados.
- [ ] CA16: dado o endpoint de limpeza, quando chamado (tudo ou um ponto cacheável), então as entradas somem das duas camadas e a próxima chamada equivalente vai à origem.
- [ ] CA17: dado conteúdo com segredo (chave de API, token) no input ou na resposta, quando é gravado em cache, então o segredo está mascarado conforme a regra já usada no histórico, e o texto original do input não é guardado em claro na chave do cache.
- [ ] CA18: dado um acerto de cache em uma etapa do run, quando o run termina, então o resultado final e o status do run são os mesmos de uma resposta vinda da origem (o cache não altera o comportamento observável, só a origem da resposta).

## 5. Contratos / impacto técnico

- **API/endpoints:**
  - `GET /cache/stats`: contadores por camada (`redis`, `postgres`) e por ponto cacheável (`llm`, `rag.search`): acertos, erros, gravações, entradas ativas (quando disponível).
  - `DELETE /cache`: limpa tudo; aceita filtro opcional por ponto cacheável (`?scope=llm|rag.search`). Resposta com a quantidade removida.
  - Respostas e validações seguem o padrão dos demais endpoints (spec 001/013).
- **Modelo de dados:** uma tabela de entradas de cache (chave de identificação da entrada, ponto cacheável, valor, criada em, expira em, contador de acertos, versão do corpus quando aplicável), com migration nova. Entradas expiradas são limpas periodicamente.
- **UI:** a linha do tempo do run mostra um selo "cache" (com a camada) nas etapas servidas pelo cache. Nenhuma tela nova.
- **Configuração/env:** variáveis novas e documentadas em `.env.example`: URL do Redis, liga/desliga, TTL da camada 1, TTL da camada 2 e tamanho máximo por entrada (valores propostos na decisão aberta 3). Serviço Redis no `docker-compose.yml`. Redis é **opcional no boot** (ausente → degrada para PostgreSQL), como o Pinecone na spec 013.
- **Chave de cache (conceitual):** identidade do ponto cacheável + tudo que muda a resposta (modelo, temperatura, instruções do agente, contexto completo enviado; ou pergunta normalizada + `topK` + versão do corpus), reduzido a um hash. A normalização é só de espaços em branco; maiúsculas/minúsculas e pontuação contam.

## 6. Riscos e dependências

- **Resposta velha ou "congelada":** um LLM com temperatura > 0 produz respostas diferentes; cachear transforma isso em respostas repetidas. Mitigação: TTL, cache desligável e limpeza (decisão aberta 2 sobre temperatura). Dono: produto.
- **Corpus desatualizado:** resultado de busca antigo após ingestão. Mitigação: invalidação por versão do corpus (CA5). Como o Pinecone Local perde dados ao reiniciar (spec 013), a versão do corpus também deve mudar quando isso for detectado; se não for detectável, o TTL curto limita o dano. Dono: engenharia.
- **Taxa de acerto menor que a esperada no loop:** o contexto de cada iteração carrega histórico, memória e notas, então só se repete em reexecuções idênticas. Mitigação: expectativa registrada; métrica de acerto por ponto cacheável para medir o ganho real. Dono: produto.
- **Dados sensíveis em storage durável:** respostas do modelo e do corpus ficam no PostgreSQL. Mitigação: mascaramento (CA17), isolamento por agente (decisão aberta 1) e limpeza. Dono: produto/segurança.
- **Crescimento do storage:** Mitigação: TTL, limpeza periódica, tamanho máximo por entrada. Dono: engenharia.
- **Dependências:** nova dependência de Redis (justificar custo/alternativas no plano, conforme RULES.md §2); Docker disponível para o Redis local; PostgreSQL já existente; specs 009, 010 e 013.

## 7. Plano de testes

- **Testes automatizados (unidade/integração, com camadas falsas):**
  - Ordem de leitura e escrita nas duas camadas, reposição na camada 1 e TTL (CA6, CA7, CA10).
  - Degradação: Redis fora, PostgreSQL fora, ambos fora, cache desligado (CA8, CA9, CA13).
  - Chave: muda com modelo, temperatura, instruções e contexto; igual para input idêntico e espaços normalizados (CA1–CA3).
  - Não gravar falha nem resposta grande (CA11, CA12); mascaramento (CA17).
  - `rag.search` com e sem invalidação por ingestão/remoção (CA4, CA5).
  - Endpoints `GET /cache/stats` e `DELETE /cache` (CA15, CA16).
  - Marcação no histórico do run (CA14) e equivalência do resultado com e sem cache (CA18); teste de interface do selo.
- **QA manual:** subir `docker compose up -d`, rodar o mesmo agente duas vezes com o mesmo input e conferir a segunda execução marcada como cache; reiniciar só o Redis e conferir acerto vindo do PostgreSQL; ingerir um documento e conferir que a mesma busca deixa de vir do cache; parar o Redis e rodar um agente.

## 8. Decisões abertas

Nenhuma decisão bloqueia a implementação; as propostas valem até o dono decidir diferente.

1. **Isolamento entre agentes** — proposto: a entrada de cache é **por agente** (agentes são privados, e as instruções fazem parte do input). Alternativa: compartilhar respostas idênticas entre agentes, com mais acertos e risco de vazar conteúdo de um agente para outro. Impacto: taxa de acerto e privacidade. Dono: usuário.
2. **Temperatura e determinismo** — proposto: cachear qualquer temperatura, com TTL curto por padrão, e permitir desligar o cache globalmente. Alternativas: cachear só com temperatura 0, ou um toggle de cache por agente. Impacto: variedade das respostas versus economia. Dono: usuário/produto.
3. **TTLs e tamanho máximo** — proposto: camada 1 com 1 hora, camada 2 com 24 horas, entrada de até 256 KB; busca no corpus com os mesmos TTLs. Impacto: frescor versus custo evitado. Dono: engenharia/usuário.
4. **Meta de sucesso** — proposto: medir a fração de chamadas servidas pelo cache em reexecuções idênticas (meta: 100% dentro do TTL) e acompanhar a taxa de acerto real em uso normal sem meta fixa até haver dados. Impacto: critério de "valeu a pena". Dono: usuário.
5. **Tools cacheáveis no futuro** — proposto: nesta spec só LLM e `rag.search`; `web_search`/`openai` podem entrar em outra spec com regras próprias. Impacto: escopo. Dono: usuário.
6. **Observabilidade do ganho** — proposto: contadores no endpoint de stats e selo no histórico; sem estimativa em dinheiro/tokens economizados (o projeto ainda não registra uso de tokens nem custo por run). Alternativa: registrar uso e estimar o custo evitado, o que exige uma spec própria. Impacto: esforço e confiança no número. Dono: produto.
