# 002 - Web console de agentes

- **Status:** done
- **Data:** 2026-12-09
- **Atualizado em:** 2026-12-09
- **Aprovação:** aprovada pelo usuário no chat em 2026-12-09, incluindo a inclusão do tema escuro (ver decisões tomadas).
- **Estendida por:** [003-agent-model-settings-and-run.md](./003-agent-model-settings-and-run.md) (modelo/temperatura/status e execução manual, antes fora de escopo).
- **Relacionado:** [001-agent-crud.md](./001-agent-crud.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [DEVELOPMENT.md](../.docs/DEVELOPMENT.md), [QA.md](../.docs/QA.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

A API de agentes está implementada (spec 001): CRUD em PostgreSQL, configuração de trigger (webhook/cron) e disparo inbound via `POST /webhooks/agents/:token`. Porém não existe interface web. Hoje o ciclo de vida só é operável por chamadas HTTP manuais, o que torna o trabalho lento e propenso a erro: a configuração de trigger fica escondida em JSON, o token do webhook não tem lugar para ser copiado e não há visão consolidada dos agentes mantidos.

O produto já declara `apps/web` como React + Vite (ver [ARCHITECTURE.md](../.docs/ARCHITECTURE.md)) e o público inicial são pessoas e times que criam e mantêm agentes privados. Sem uma interface, esses usuários não conseguem conferir estado, corrigir instruções ou validar um trigger sem conhecimento técnico da API.

O app será usado por um único operador local nesta v1 (sem autenticação), com texto de interface em en-US conforme [DEVELOPMENT.md](../.docs/DEVELOPMENT.md). O uso é individual e recorrente: sessões curtas para criar um agente, ajustar instruções, conferir triggers e remover agentes obsoletos.

**Por que agora:** a API concluiu o CRUD e os triggers na spec 001 e não há outra dependência bloqueante para o web. Cada dia sem interface mantém o custo de operação manual e adia a validação de uso do produto com o público inicial.

## 2. Objetivo

Ao final desta entrega, deve existir o app `apps/web` (React + Vite + TypeScript, Tailwind + shadcn/ui) capaz de executar todo o ciclo de vida disponível na API pelo navegador: listar, consultar, criar, editar e remover agentes; configurar e remover triggers de webhook e cron; copiar a URL do webhook; e enviar um payload de teste para o webhook de um agente.

A interface deve ser uma ferramenta profissional, responsiva e acessível, com estados de carregamento, vazio, erro e sucesso explícitos, seguindo a direção visual **field guide / editorial** definida na seção 5. A API passa a habilitar CORS para a origem do web via `WEB_ORIGIN`, sem outras mudanças de comportamento.

### Métricas de sucesso

- **Linha de base:** hoje 100% das operações de agente exigem chamada HTTP manual.
- **Meta:** zero chamadas HTTP manuais para criar, consultar, editar, configurar triggers, testar webhook e remover um agente.
- **Meta de eficiência:** cada fluxo (criar, editar, testar webhook, remover) concluído em menos de 2 minutos por um operador familiarizado, medido no QA manual.
- Sem instrumentação de analytics nesta v1; a verificação é manual e registrada no QA.

## 3. Escopo

### Inclui

- Novo workspace `apps/web` no monorepo, integrado ao Turborepo, com scripts `dev`, `build`, `lint`, `types:check`, `test` e `test:watch`, reutilizando `@repo/eslint-config` e `@repo/typescript-config`.
- Camada de acesso à API tipada, com base URL configurável por ambiente (`VITE_API_URL`), normalização de erros e invalidação de dados após mutações.
- Aplicação com rotas: lista de agentes, criação, detalhe, edição e estado de página não encontrada.
- Design system próprio sobre Tailwind + shadcn/ui, com tokens e componentes alinhados à direção visual da seção 5 (não usar o tema neutro padrão do shadcn sem adaptação).
- Lista de agentes com nome, descrição, indicadores de trigger (webhook, cron, nenhum) e data de atualização; busca por nome e filtro por tipo de trigger no cliente; estados de carregamento, vazio, vazio filtrado e erro com retry.
- Detalhe do agente com todos os campos persistidos, instruções preservando quebras de linha, configuração de trigger, URL absoluta do webhook mascarada por padrão (com ações de revelar e copiar) e cron com expressão e nota de UTC.
- Formulário de criação com validação alinhada à API: `name` obrigatório (1–120), `instructions` obrigatório (1–20000), `description` opcional (≤2000), trigger opcional com blocos independentes `webhook` e `cron`; cron exige expressão de 5 ou 6 campos.
- Formulário de edição com atualização parcial no nível superior: envia apenas campos de topo alterados; quando qualquer controle de trigger muda, envia o objeto `trigger` completo desejado; preserva o trigger existente quando não tocado e envia `trigger: null` quando todos os triggers são removidos.
- Remoção com diálogo de confirmação explícito (hard delete), citando o nome do agente, com cancelamento sem efeito.
- Teste de webhook para agentes com webhook habilitado: editor de payload JSON, envio para `POST /webhooks/agents/:token`, estado de aceite (`202`) deixando claro que não há resultado de execução, e tratamento de `404`/falha de rede.
- Guarda de alterações não salvas ao sair de formulário sujo.
- Feedback por toast/estado para sucesso e erro de cada ação, em linguagem humana e sem detalhes internos.
- Acessibilidade: navegação por teclado, foco visível, foco preso em diálogos, rótulos para botões de ícone e contraste AA.
- Responsividade de 360 px a 1440 px, sem rolagem horizontal fora de áreas designadas (JSON/instruções).
- Respeito a `prefers-reduced-motion`.
- Tema claro (padrão) e escuro por tokens em variáveis CSS; o tema inicial segue `prefers-color-scheme` e a alternância manual persiste apenas a escolha (`theme`) em `localStorage`, com script inline mínimo no `index.html` para evitar flash.
- Nenhuma persistência de instruções, tokens ou payloads no navegador (estado apenas em memória; única exceção: a preferência de tema); token do webhook nunca é escrito em console/logs.
- API: habilitar CORS restrito à origem configurada em `WEB_ORIGIN`, com teste automatizado cobrindo origem permitida e não permitida.
- Atualização de documentação e configuração afetadas na mesma mudança: `README.md`, `.docs/ARCHITECTURE.md`, `.docs/DEVELOPMENT.md`, `.docs/QA.md`, `.env.example`/env do web, `.specs/README.md` e `turbo.json` se necessário.

### Fora de escopo

- Autenticação, usuários, papéis, multi-tenancy e sessão.
- Histórico de execuções, resultado de execução, streaming, fila durável ou verificação de agente — a API não expõe esses contratos hoje.
- Novos campos no modelo de agente ou mudanças de regra de negócio na API além do CORS.
- White-label e temas além de claro/escuro.
- Internacionalização; interface e mensagens em en-US.
- Paginação server-side, busca server-side ou filtros que exijam mudança de contrato da API.
- SSR, Next.js ou renderização no servidor.
- Deploy, CI/CD, observabilidade de frontend e telemetria de produto.
- Marketplace, compartilhamento, billing e edição colaborativa.
- Cache offline/PWA.

## 4. Requisitos e critérios de aceite

### Lista e navegação

- [ ] **CA1 — Listar agentes:** dado que a API responde `200` em `GET /agents`, quando o usuário abrir a lista, então cada agente aparece com nome, descrição (ou indicação de ausência), indicadores de trigger ativos e data de atualização, na ordem retornada pela API (mais recente primeiro).
- [ ] **CA2 — Lista vazia:** dado que não há agentes, quando a lista carregar, então é exibido um estado vazio com explicação e ação primária para criar o primeiro agente, sem linhas fictícias.
- [ ] **CA3 — Carregando e erro:** dado que a requisição está em andamento, então a lista mostra carregamento (skeleton ou equivalente); dado que a requisição falha, então a lista mostra erro em linguagem humana com ação de tentar novamente, preservando a navegação.
- [ ] **CA4 — Busca e filtro:** dado que existem agentes, quando o usuário buscar por nome ou filtrar por tipo de trigger, então a lista é reduzida no cliente, o resultado vazio é distinguido do estado "nenhum agente" e há ação para limpar os filtros.
- [ ] **CA5 — Navegação e id inválido:** dado um agente listado, quando o usuário selecionar o agente, então o detalhe abre pelo identificador; dado um identificador inexistente ou malformado, então é exibido um estado de não encontrado com retorno à lista, sem quebrar a aplicação.

### Detalhe

- [ ] **CA6 — Dados completos:** dado um agente existente, quando o detalhe carregar, então são exibidos `name`, `description`, `instructions`, `id`, `createdAt` e `updatedAt`, com instruções preservando quebras de linha e conteúdo longo acessível por rolagem ou expansão.
- [ ] **CA7 — Webhook visível:** dado um agente com webhook habilitado, quando o detalhe carregar, então a URL do webhook é exibida mascarada por padrão, com ações de revelar e copiar a URL completa, e confirmação visual da cópia; a URL copiada é a completa, mesmo com o valor mascarado na tela; dado um agente sem webhook, então a seção mostra estado desabilitado com explicação.
- [ ] **CA8 — Cron visível:** dado um agente com cron habilitado, quando o detalhe carregar, então a expressão cron é exibida junto da indicação de que o agendamento opera em UTC; dado um agente sem cron, então a seção mostra estado desabilitado.

### Criação

- [ ] **CA9 — Criar com sucesso:** dado um payload válido, quando o usuário enviar o formulário, então a API persiste o agente, a interface confirma o sucesso e o novo agente fica acessível no detalhe ou na lista, refletindo o estado persistido.
- [ ] **CA10 — Validação local:** dado `name` ou `instructions` vazio, quando o usuário tentar enviar, então o envio é bloqueado com mensagens por campo, sem chamada à API; erros `400` retornados pela API são associados aos campos quando possível.
- [ ] **CA11 — Nome duplicado:** dado um `name` já usado por outro agente, quando a API responder `409`, então o formulário mantém os dados preenchidos e mostra o conflito no campo de nome.
- [ ] **CA12 — Opcionais e trigger omitido:** dado que `description` está vazia, quando o usuário criar o agente, então a descrição é tratada como ausente; dado que nenhum trigger foi configurado, então o agente é criado sem trigger.
- [ ] **CA13 — Cron inválido:** dado que o usuário habilitou cron com expressão inválida, quando tentar salvar, então o envio é bloqueado no cliente e, se a API responder `400`, a mensagem é exibida no campo de expressão sem persistir estado inconsistente.
- [ ] **CA14 — Envio em andamento:** dado um envio em andamento, quando o usuário acionar o botão novamente, então o envio é impedido e há indicação de progresso.
- [ ] **CA15 — Alterações não salvas:** dado um formulário com alterações não salvas, quando o usuário tentar navegar para fora, então uma confirmação é exibida; confirmar descarta, cancelar permanece no formulário.

### Edição

- [ ] **CA16 — Edição parcial:** dado um agente existente, quando o formulário abrir, então os campos estão preenchidos; ao alterar apenas um campo de topo e salvar, então a requisição `PATCH` envia somente esse campo; ao alterar qualquer controle de trigger, então a requisição envia o objeto `trigger` completo desejado (a API substitui o objeto inteiro); a tela reflete os dados retornados, incluindo novo `updatedAt`.
- [ ] **CA17 — Conflito na edição:** dado que o novo `name` já pertence a outro agente, quando a API responder `409`, então o conflito é exibido no campo de nome e as demais alterações não são perdidas.
- [ ] **CA18 — Remover triggers:** dado um agente com webhook e/ou cron, quando o usuário desabilitar todos os triggers e salvar, então o formulário envia `trigger: null`, a tela passa a indicar ausência de triggers e a URL antiga de webhook deixa de ser acionável (`404` ao testar).
- [ ] **CA19 — Sem alterações:** dado que o usuário abriu a edição e não alterou nada, quando salvar, então nenhuma requisição de escrita é necessária e nenhuma mensagem de sucesso enganosa é exibida.

### Remoção

- [ ] **CA20 — Confirmação:** dado um agente existente, quando o usuário acionar remover, então um diálogo nomeia o agente e exige confirmação explícita; cancelar não altera nada.
- [ ] **CA21 — Remover com sucesso:** dado que o usuário confirmar, quando a API responder `204`, então o agente deixa de aparecer na lista, a navegação retorna à lista e o sucesso é comunicado; dado `404`, então o agente é tratado como já removido, com mensagem coerente e lista atualizada.

### Teste de webhook

- [ ] **CA22 — Enviar payload de teste:** dado um agente com webhook habilitado, quando o usuário enviar um payload JSON válido pelo painel de teste, então a interface chama `POST /webhooks/agents/:token`, exibe o aceite (`202`) e deixa explícito que a execução é assíncrona e não retorna resultado.
- [ ] **CA23 — Falhas do teste:** dado um payload JSON inválido, então o envio é bloqueado com mensagem no editor; dado `404`, então a interface informa que o webhook não está mais ativo e orienta a revisar o trigger; falhas de rede/servidor são exibidas sem stack trace.
- [ ] **CA24 — Teste não altera configuração:** dado o uso do painel de teste, quando o envio terminar, então nenhuma configuração do agente foi alterada e nenhum dado do formulário de edição foi modificado.

### Transversais

- [ ] **CA25 — Feedback de ações:** dado qualquer carregamento, mutação ou falha, então existe estado visível de progresso, bloqueio de ação duplicada e mensagem de erro/sucesso compreensível.
- [ ] **CA26 — Responsividade:** dado viewport de 360 px ou 1440 px, quando o usuário navegar por lista, detalhe e formulários, então o conteúdo é utilizável sem rolagem horizontal, exceto em blocos de JSON/instruções explicitamente roláveis.
- [ ] **CA27 — Teclado e foco:** dado o uso somente de teclado, quando o usuário navegar, então todos os controles são alcançáveis, o foco é visível, diálogos prendem o foco, `Escape` fecha e o foco retorna ao elemento de origem.
- [ ] **CA28 — Semântica e contraste:** dado o uso de leitor de tela, então campos têm rótulos associados, botões somente com ícone têm nome acessível, mensagens de erro são anunciadas e o contraste atende AA.
- [ ] **CA29 — Copy en-US:** dado qualquer texto de interface, então está em en-US, usa vocabulário consistente (Agent, Trigger, Webhook, Schedule, Test webhook) e o nome de uma ação se mantém do botão até o feedback.
- [ ] **CA30 — Configuração da API:** dado que `VITE_API_URL` está definida, então o app usa essa base para todas as chamadas e para montar a URL do webhook; dado que está ausente, então o app falha de forma explícita e compreensível, sem `localhost` fixo no código.
- [ ] **CA31 — CORS:** dado `WEB_ORIGIN=http://localhost:5173`, quando o navegador fizer requisição a partir dessa origem, então a API responde com o cabeçalho de CORS permitindo a origem; quando a origem for diferente, então a resposta não inclui cabeçalho de CORS para essa origem e o navegador bloqueia a leitura.
- [ ] **CA32 — Direção visual:** dado o app implementado, então os tokens e componentes seguem a direção da seção 5 (paleta, tipografia, hairlines, raio pequeno, sem gradiente), e a revisão contra `web-design-guidelines` não deixa violações críticas de acessibilidade/UI.
- [ ] **CA33 — Movimento:** dado `prefers-reduced-motion: reduce`, então animações não essenciais são removidas ou reduzidas, mantendo o feedback de estado.
- [ ] **CA34 — Métrica de sucesso:** dado o roteiro de QA manual, quando um operador familiarizado executar criar, editar, testar webhook e remover, então cada fluxo é concluído sem chamada HTTP manual e em menos de 2 minutos.
- [ ] **CA35 — Volume e desempenho:** dado um conjunto de 100 agentes em rede local, quando a lista carregar, então é exibida em menos de 1 segundo; dado qualquer acionamento, então o feedback visual de progresso aparece em menos de 100 ms.
- [ ] **CA36 — Compatibilidade:** dado as duas últimas versões estáveis de Chrome, Edge, Firefox e Safari, quando o operador navegar pelos fluxos principais, então o app funciona sem quebra de layout ou de interação.
- [ ] **CA37 — Sem persistência ou vazamento:** dado o uso normal do app, então instruções, tokens e payloads não são gravados em `localStorage`, `sessionStorage` ou cookies; o token do webhook não é escrito em console/logs, mesmo quando revelado.
- [ ] **CA38 — Tema escuro:** dado o tema escuro (preferência do sistema ou alternância manual), então os tokens mantêm contraste AA, a escolha manual persiste entre sessões (somente a chave `theme`) e não há flash de tema incorreto no carregamento.

## 5. Contratos / impacto técnico

### API consumida (sem mudanças de contrato)

| Operação       | Rota                           | Resposta                                                                 |
| -------------- | ------------------------------ | ------------------------------------------------------------------------ |
| Listar         | `GET /agents`                  | `200` com `AgentResponse[]` (ordem `created_at DESC`)                    |
| Consultar      | `GET /agents/:id`              | `200` com `AgentResponse`; `404` se não existir                          |
| Criar          | `POST /agents`                 | `201` com `AgentResponse`; `400` validação; `409` nome duplicado         |
| Atualizar      | `PATCH /agents/:id`            | `200` com `AgentResponse`; `400`; `404`; `409`                           |
| Remover        | `DELETE /agents/:id`           | `204` sem corpo; `404`                                                   |
| Testar webhook | `POST /webhooks/agents/:token` | `202` com `{ accepted: true, agentId }`; `404` se token inválido/inativo |

`AgentResponse`:

```ts
type AgentResponse = {
  id: string; // UUID
  name: string;
  description: string | null;
  instructions: string;
  trigger: {
    webhook?: { enabled: true; token: string };
    cron?: { enabled: true; expression: string };
  } | null;
  createdAt: string; // ISO
  updatedAt: string; // ISO
};
```

Regras de escrita que a UI deve respeitar:

- `name`: obrigatório no create, único e normalizado por `trim` + comparação case-insensitive; 1–120 caracteres.
- `instructions`: obrigatório no create, 1–20000 caracteres.
- `description`: opcional/anulável, ≤2000; vazio vira `null`.
- `trigger`: opcional/anulável; quando enviado como objeto, precisa ter ao menos um bloco com `enabled: true`; cron exige `expression` de 5 ou 6 campos; expressão é validada pela API com a biblioteca `cron`, em UTC.
- `PATCH` é parcial no nível superior: campo ausente permanece inalterado. O objeto `trigger` é substituído por inteiro pela API: quando qualquer controle de trigger mudar, a UI envia o `trigger` completo desejado; para remover todos os triggers, envia `trigger: null`; desabilitar todos os triggers com `{ webhook: { enabled: false } }` isolado é rejeitado pela API e não deve ser enviado.
- Erros de validação da API retornam `400` com `message` e `errors[]` contendo `path` e `message`.
- Não há endpoint de execução sob demanda, resultado de execução ou verificação; o teste de webhook confirma apenas o aceite assíncrono.

### CORS na API

- `apps/api` deve habilitar CORS com origem única lida de `WEB_ORIGIN` (já reservada em `.env.example`), sem credenciais, expondo os métodos usados pelo web.
- Sem `WEB_ORIGIN` configurada, o comportamento deve ser explícito e documentado (falha segura: não liberar origem arbitrária).
- Nenhum outro comportamento da API muda nesta entrega.

### Web

- Stack obrigatória: React + Vite + TypeScript (strict), Tailwind CSS + shadcn/ui, em `apps/web`.
- Rotas: `/agents` (lista), `/agents/new` (criação), `/agents/:id` (detalhe), `/agents/:id/edit` (edição), `/` redirecionando para `/agents` e fallback não encontrado.
- Base da API por `VITE_API_URL` (ex.: `http://localhost:3333`); URL do webhook = `${VITE_API_URL}/webhooks/agents/{token}`.
- Textos de interface em en-US; datas exibidas de forma legível com valor absoluto e referência ao fuso quando relevante.
- Acesso a dados exclusivamente pela API; o web não acessa PostgreSQL.
- Testes com Vitest + React Testing Library; chamadas de API mockadas por MSW ou equivalente.
- Sem dependências sem justificativa no plano; preferir bibliotecas first-party/consolidadas do ecossistema React (roteamento, formulários, server state) em vez de código próprio redundante.

### NFRs e compatibilidade

- Volume inicial: até 100 agentes, sem paginação server-side; busca e filtro no cliente.
- Lista completa com 100 agentes renderiza em menos de 1 segundo em rede local.
- Feedback visual de qualquer ação em menos de 100 ms; operações de rede mostram estado pendente.
- Navegadores: duas últimas versões estáveis de Chrome, Edge, Firefox e Safari.
- Acessibilidade AA: teclado, foco visível e gerenciado em diálogos, rótulos acessíveis e contraste.
- Sem meta de observabilidade de frontend nesta v1 (fora de escopo).

### Dados e privacidade

- O web não mantém banco local nem persistência de domínio; todo estado vem da API e vive em memória durante a sessão.
- Instruções, tokens de webhook e payloads de teste não são gravados em `localStorage`, `sessionStorage` ou cookies e não são enviados a serviços de terceiros.
- O token do webhook é mascarado por padrão e nunca aparece em console/logs; a cópia usa a área de transferência do navegador.
- Não há autenticação nesta v1: o app pressupõe operador local único, conforme `BUSINESS.md`.

### Rollout e rollback

- Não há migração de dados nem alteração de modelo; o app é um novo workspace isolado.
- A mudança de CORS é aditiva e compatível com consumidores atuais da API; publicar a API com `WEB_ORIGIN` da origem correta antes ou junto do web.
- Rollback: remover o CORS/`WEB_ORIGIN` desabilita o web sem afetar o CRUD; o app pode ser retirado do build sem impacto na API.
- Sem feature flag nesta v1; o app é um workspace isolado no monorepo e não altera o comportamento da API além do CORS.

### Direção de design (restrição, não sugestão)

**Conceito:** _field guide_ — os agentes são tratados como um catálogo de espécimes privados. A lista é um índice; o detalhe é uma ficha técnica. A operação real disponível (criar → configurar trigger → testar webhook → manter) é a única candidata a numeração; nada recebe números decorativos.

**Paleta (6 valores nomeados):**

| Token     | Hex       | Uso                                              |
| --------- | --------- | ------------------------------------------------ |
| `paper`   | `#F5F4EF` | fundo da aplicação                               |
| `surface` | `#FCFBF7` | superfícies elevadas, inputs, diálogos           |
| `ink`     | `#171A17` | texto principal, ações primárias                 |
| `muted`   | `#5F655D` | texto secundário e metadados                     |
| `line`    | `#D9D8CE` | hairlines, divisores, bordas                     |
| `accent`  | `#7A2B2B` | seleção ativa, foco de marca e ações destrutivas |

**Tipografia:** uma serifada de display para títulos e nomes de agentes (ex.: Fraunces ou Newsreader), uma sans para corpo e UI (ex.: Public Sans ou Inter Tight) e uma mono para tokens, IDs, expressões cron e JSON (ex.: IBM Plex Mono). Escala tipográfica intencional; sem labels em caixa alta decorativos.

**Layout:** em desktop, um índice lateral persistente com os agentes (nome + glifos de trigger) e a área principal como ficha técnica; em mobile, o índice vira topo/drawer. Lista em linhas com hairlines, não em grade de cartões idênticos. Detalhe em duas colunas (conteúdo + metadados) quando houver espaço.

**Princípios:** hierarquia por tipografia, espaço e hairlines; sem sombras, gradientes ou cartões flutuantes; raio pequeno (2–4 px); um único momento visual memorável (a ficha do agente) e o resto disciplinado; movimento apenas como resposta a ações, curto e com `prefers-reduced-motion` respeitado.

**Evitar:** tema neutro padrão do shadcn sem adaptação; creme `#F4F1EA` + serifa + terracota; acento ácido sobre near-black; numeração decorativa fora de sequência real; ícones/`→` anexados a todo link; labels em caixa alta com tracking.

## 6. Riscos e dependências

- **Riscos:**
  - **Expectativa de resultado no teste de webhook:** a API aceita e executa em background (`202`) sem devolver saída. _Mitigação:_ copy explícita de "accepted, runs asynchronously" e ausência de qualquer promessa de resultado (CA22).
  - **Semântica parcial de trigger:** `PATCH` com `trigger` exige ao menos um bloco habilitado e `null` é o único jeito de limpar tudo. _Mitigação:_ mapeamento central no formulário + testes de payload (CA18).
  - **Duplicidade de nome é case-insensitive:** a UI não conhece todos os nomes e pode só descobrir no `409`. _Mitigação:_ tratar `409` no campo e preservar dados (CA11, CA17).
  - **Lista sem paginação:** `GET /agents` retorna tudo; crescer demais degrada a tela. _Mitigação:_ filtros no cliente nesta v1 e registro como decisão aberta para paginação futura.
  - **CORS mal configurado bloqueia todo o app:** erro de configuração de `WEB_ORIGIN` impede qualquer chamada. _Mitigação:_ teste automatizado de CORS + QA manual cross-origin + mensagem de erro de rede clara.
  - **Deriva para UI genérica:** shadcn/ui tende ao visual padrão. _Mitigação:_ tokens e princípios explícitos na seção 5, revisão contra `web-design-guidelines` (CA32).
  - **Exposição do token do webhook:** a URL contém um segredo e pode aparecer em tela compartilhada ou gravação. _Mitigação:_ mascarar por padrão, revelar sob ação explícita, copiar sem exibir e nunca logar (CA7, CA37).
  - **Métrica sem instrumentação:** não há analytics na v1, então a meta depende de QA manual. _Mitigação:_ roteiro de QA com tempo e contagem de chamadas manuais (CA34) e evolução para telemetria em spec futura.
  - **Perda de dados em formulário:** navegação acidental descarta edição. _Mitigação:_ guarda de alterações não salvas (CA15).
  - **Remoção irreversível:** hard delete sem lixeira. _Mitigação:_ confirmação nomeada e irreversibilidade explícita no diálogo (CA20).

- **Dependências:**
  - Spec 001 concluída (API de agentes e triggers) — ✅.
  - PostgreSQL disponível e migrado para a API rodar.
  - Mudança de CORS na API aprovada nesta spec.
  - `WEB_ORIGIN` configurada com a origem do web (`http://localhost:5173`).
  - Versões compatíveis de React, Vite, Tailwind e shadcn/ui no workspace Bun/Turborepo.
  - Skills `frontend-design` e `web-design-guidelines` carregadas e aplicadas na implementação e na revisão de UI.
  - Fonte de verdade de produto/arquitetura permanece em `.docs/`; a spec não duplica essas regras.

## 7. Plano de testes

- **Testes automatizados (web):**
  - Unitários de apresentação: formatação de datas, rótulos de trigger, derivação de URL de webhook, mapeamento de `trigger` do formulário para payload (`undefined`/`null`/blocos habilitados).
  - Unitários de validação: campos obrigatórios, limites de tamanho, cron de 5–6 campos, descrição vazia → ausente, JSON do teste de webhook.
  - Componentes: lista (carregando, vazio, vazio filtrado, erro + retry, busca/filtro), detalhe (com/sem webhook, máscara/revelar/cópia), formulário (validação, envio, `409`, envio duplicado, dirty guard, mapeamento de trigger), diálogo de remoção, painel de teste (`202`, `404`, JSON inválido).
  - Privacidade: nenhuma escrita em `localStorage`/`sessionStorage`/cookies; token não aparece no console.
  - Integração com MSW: cliente da API para `200/201/204/400/404/409/202`; fluxo criar → detalhe; edição envia apenas campos de topo alterados e o `trigger` completo quando tocado; remoção invalida a lista.
  - Acessibilidade: foco em diálogos, nomes acessíveis de botões de ícone e navegação por teclado nos fluxos principais.
- **Testes automatizados (API):** e2e/supertest verificando que a origem de `WEB_ORIGIN` recebe o cabeçalho de CORS e que outra origem não é liberada.
- **QA manual:**
  1. Ação: subir PostgreSQL, API e web (`bun run dev`), com `WEB_ORIGIN` e `VITE_API_URL` corretos. Esperado: lista carrega sem erro de CORS. Resultado: `<ok | falha>`.
  2. Ação: criar agente só com `name` e `instructions`. Esperado: `201`, detalhe mostra o agente e trigger ausente. Resultado: `<ok | falha>`.
  3. Ação: criar agente com webhook e cron válidos. Esperado: badges na lista, URL de webhook mascarada com revelar/copiar (copiar entrega a URL completa) e expressão cron com nota UTC no detalhe. Resultado: `<ok | falha>`.
  4. Ação: criar com nome duplicado e com cron inválido. Esperado: erro no campo, dados preservados, nada persistido. Resultado: `<ok | falha>`.
  5. Ação: editar apenas a descrição. Esperado: `PATCH` parcial, `updatedAt` atualizado, demais campos intactos. Resultado: `<ok | falha>`.
  6. Ação: remover todos os triggers e salvar. Esperado: detalhe sem triggers e teste do webhook antigo retorna `404`. Resultado: `<ok | falha>`.
  7. Ação: enviar payload JSON de teste no webhook. Esperado: aceite `202` com aviso de execução assíncrona sem resultado; JSON inválido bloqueado. Resultado: `<ok | falha>`.
  8. Ação: remover agente e cancelar/confirmar. Esperado: cancelar não altera; confirmar remove e volta à lista. Resultado: `<ok | falha>`.
  9. Ação: navegar em 360 px e 1440 px, somente teclado, com `prefers-reduced-motion`. Esperado: sem rolagem horizontal indevida, foco visível, diálogos acessíveis, sem animação essencial. Resultado: `<ok | falha>`.
  10. Ação: revisar a UI contra `web-design-guidelines`. Esperado: sem violações críticas; direção visual da seção 5 respeitada. Resultado: `<ok | falha>`.
  11. Ação: carregar 100 agentes e cronometrar criar, editar, testar e remover, contando chamadas HTTP manuais. Esperado: lista < 1 s em rede local, cada fluxo < 2 min e zero chamadas manuais. Resultado: `<ok | falha>`.
  12. Ação: inspecionar storage do navegador e console após uso normal. Esperado: nenhuma instrução/token/payload persistido e nenhum token em log. Resultado: `<ok | falha>`.

## 8. Decisões abertas

- **Paginação e busca server-side:** quando o volume de agentes justificar, `GET /agents` precisará de paginação/busca. Dono: tech lead. Impacto: contrato da API e estados da lista. Nesta v1: client-side, com teto de 100 agentes.
- **Próxima execução do cron:** exibir a próxima data calculada ou apenas expressão + UTC? Dono: produto. Impacto: dependência de parser de cron no web e fuso. Nesta v1: apenas expressão + nota UTC.
- **Famílias tipográficas finais:** Fraunces vs. Newsreader e Public Sans vs. Inter Tight. Dono: design. Impacto: licenciamento, performance e personalidade visual. Não bloqueia o plano.
- **Persistência dos filtros na URL:** busca e filtro devem ser compartilháveis via query string? Dono: produto. Impacto: roteamento e testes. Nesta v1: não persistir.
- **Payloads de teste pré-configurados:** haverá modelos salvos além do editor livre? Dono: produto. Impacto: escopo e armazenamento local. Nesta v1: apenas editor livre, sem persistir.
- **Autenticação do webhook:** assinatura/HMAC segue evolução da API (spec 001), fora desta entrega. Dono: produto + segurança.

### Decisões tomadas (nesta revisão)

- **Escopo v1:** CRUD + configuração de triggers + cópia da URL + teste de webhook; sem execução sob demanda, histórico ou verificação (API não expõe). (Decidido pelo usuário.)
- **Direção visual:** field guide / editorial — papel frio, tinta grafite, acento oxblood, serifada de display, sans de corpo e mono para dados. (Decidido pelo usuário.)
- **Tema escuro:** incluído na v1 por pedido do usuário durante a implementação (revoga a decisão anterior de deixá-lo fora). Paleta escura derivada dos mesmos 6 tokens (`paper #121411`, `surface #1A1D19`, `ink #ECEAE2`, `muted #A3A89E`, `line #2F332D`, `accent #E08A84`), com alternância manual e persistência apenas da preferência.
- **Integração:** habilitar CORS na API via `WEB_ORIGIN`, sem outras mudanças de contrato. (Decidido pelo usuário.)
- **Base URL do web:** `VITE_API_URL`, com falha explícita quando ausente. (Decisão técnica registrada para o plano.)
- **Escopo de usuário:** single-user/local, sem autenticação, UI em en-US. (Alinhado a `BUSINESS.md` e `DEVELOPMENT.md`.)
- **Métrica de sucesso:** zero chamadas HTTP manuais e cada fluxo em menos de 2 minutos, medido no QA manual sem analytics. (Decidido pelo usuário.)
- **Token do webhook:** mascarado por padrão, com revelar e copiar; nunca logado nem persistido no navegador. (Decidido pelo usuário.)
- **NFRs:** até 100 agentes, lista < 1 s em rede local, feedback < 100 ms e duas últimas versões de Chrome/Edge/Firefox/Safari. (Decidido pelo usuário.)
- **Uma spec para o app:** a implementação pode ser fatiada em etapas no plano, mas o contrato e o aceite permanecem nesta spec. (Decisão de processo.)
