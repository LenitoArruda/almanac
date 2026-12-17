# 025 - API keys por conta e autenticação Bearer (API e MCP)

- **Status:** done (CA26, verificação com cliente MCP real e com PostgreSQL real, pendente)
- **Data:** 2026-12-17
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17**, com as propostas das decisões abertas valendo até decisão diferente.
- **Atualizado em:** 2026-12-17 (refinada: relação com a decisão aberta 1 da spec 024, rotas públicas e Bearer, CA19 reescrito, CA27 de compatibilidade)
- **Relacionado:** [016-account-auth-and-isolation.md](./016-account-auth-and-isolation.md), [024-mcp-agents.md](./024-mcp-agents.md), [002-web-agent-console.md](./002-web-agent-console.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [QA.md](../.docs/QA.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Hoje a única credencial da plataforma é a sessão de navegador (e-mail + senha, spec 016). Ela serve ao console web, mas não a clientes que não são navegadores: assistentes de IA, scripts e automações. Por isso o servidor MCP (spec 024) nasceu **sem autenticação do cliente** e age em uma conta única definida pelo operador (`MCP_ACCOUNT_EMAIL`). Qualquer cliente que alcance `/mcp` cria e altera agentes, inclusive com tools de alto impacto; a própria spec 024 registrou isso como risco e adiou a autenticação para uma fatia seguinte. Esta é essa fatia: ela **substitui a decisão aberta 1 da spec 024** (conta única e sem autenticação) e passa a valer sobre os trechos da 024 que dizem "sem autenticação".

O pedido do usuário tem duas partes:

1. Cada conta poder **criar e revogar API keys**, usadas como **outro método de autenticação**, ao lado da sessão.
2. O MCP passar a exigir **API key enviada como Bearer** (`Authorization: Bearer <key>`), no lugar do acesso aberto de hoje.

## 2. Objetivo

Ao final desta entrega:

- Uma pessoa logada no console cria, lista e revoga as **próprias** API keys; a chave completa aparece **uma única vez**, na criação.
- Uma API key válida, enviada como Bearer, autentica uma requisição como a conta dona da chave, com o mesmo isolamento por conta da spec 016.
- O MCP **só atende** com uma API key válida; cada chamada age na conta da chave, e a conta única de configuração deixa de existir.
- Revogar uma chave bloqueia seu uso imediatamente.

## 3. Escopo

### Inclui

- Criar API key: o dono informa um nome (rótulo) e, opcionalmente, uma data de expiração. A chave completa é mostrada uma única vez.
- Listar as API keys da conta: nome, identificação parcial (prefixo e últimos caracteres), data de criação, último uso, expiração e estado (ativa, revogada, expirada). Nunca a chave completa.
- Revogar uma API key da própria conta.
- Aceitar `Authorization: Bearer <API key>` como método de autenticação em **todas as rotas privadas** da API, ao lado do cookie de sessão, com o mesmo isolamento por conta.
- Exigir Bearer com API key válida no MCP (`/mcp`); resposta de não autorizado padronizada, com indicação do esquema Bearer.
- Remover o modo de conta única do MCP: a conta passa a vir da chave.
- Tela "API keys" no console web (criar, copiar a chave na criação, listar, revogar) com link no menu.
- Eventos de segurança para uso de chave inválida, revogada ou expirada, sem registrar a chave.
- Atualizar a matriz de rotas dos evals e a documentação (BUSINESS.md, ARCHITECTURE.md, QA.md, `.env.example`).

### Fora de escopo

- Escopos ou permissões por chave (toda chave age com os mesmos direitos da conta, com a restrição do CA10).
- Rotação automática, renovação e alerta de expiração de chaves.
- OAuth, SSO ou fluxo de autorização para clientes MCP (o MCP usa só Bearer com API key).
- Papéis, compartilhamento de chaves entre contas e chaves de organização.
- Cotas de uso e limite de chamadas por chave além do limite de tentativas inválidas (CA13).
- Recuperar uma chave perdida: quem a perdeu revoga e cria outra.
- Tela de auditoria do uso das chaves (os eventos vão para o log da API).

## 4. Requisitos e critérios de aceite

**Métrica de sucesso:** 100% das chamadas ao MCP sem API key válida são recusadas com `401`; 0 chamadas feitas com a chave de uma conta alcançam dados de outra.

### Valores padrão propostos (confirmar nas decisões abertas 1, 2 e 3)

| Parâmetro                                | Valor proposto                              |
| ---------------------------------------- | ------------------------------------------- |
| API keys ativas por conta                | até 20                                      |
| Nome da chave                            | de 1 a 80 caracteres, único entre as ativas |
| Expiração                                | opcional; sem expiração por padrão          |
| Tentativas com chave inválida por origem | 20 por minuto, depois `429`                 |

### Criar e listar

- [x] **CA1 — Criar:** dado um usuário logado, quando criar uma API key com um nome válido, então recebe a chave completa uma única vez, e a chave aparece na listagem sem o valor completo.
- [x] **CA2 — Formato reconhecível:** dado qualquer chave criada, então ela tem um prefixo fixo que identifica a plataforma (para facilitar a detecção de vazamento por ferramentas de varredura de segredos) e é imprevisível, com entropia de pelo menos 128 bits.
- [x] **CA3 — Chave nunca recuperável:** dado que a chave foi criada, quando o dono listar as chaves ou consultar uma delas depois, então a chave completa não é devolvida em nenhuma resposta, e ela não fica armazenada de forma que possa ser lida de volta (apenas uma impressão irreversível dela).
- [x] **CA4 — Validação:** dado nome ausente, vazio, acima do limite, repetido entre as chaves ativas, expiração no passado, campo desconhecido ou limite de chaves ativas atingido, quando o usuário tentar criar, então a criação falha com mensagem do campo inválido e nenhuma chave é criada.
- [x] **CA5 — Isolamento da listagem:** dado que as contas A e B têm chaves, quando A listar, então vê apenas as próprias; tentar revogar uma chave de B devolve "não encontrado" e a chave de B permanece ativa.

### Revogar e expirar

- [x] **CA6 — Revogar:** dado uma chave ativa, quando o dono a revogar, então a chave passa a "revogada", e qualquer requisição seguinte com ela é recusada com `401`, inclusive no MCP.
- [x] **CA7 — Revogação repetida:** dado uma chave já revogada, quando o dono pedir a revogação de novo, então a resposta é a mesma de sucesso, sem erro e sem alterar a data da primeira revogação.
- [x] **CA8 — Expiração:** dado uma chave com expiração, quando a data passar, então a chave passa a "expirada" e é recusada com `401`; chaves sem expiração valem até serem revogadas.

### Autenticar com Bearer

- [x] **CA9 — Bearer na API:** dado uma API key ativa, quando uma requisição a uma rota privada enviar `Authorization: Bearer <key>` sem cookie, então ela é atendida como a conta dona da chave, e vê e opera apenas os recursos dessa conta (spec 016).
- [x] **CA10 — Chave não gerencia chaves nem a conta:** dado uma requisição autenticada por API key, quando tentar criar ou revogar API keys, então recebe `403`; criar e revogar chaves exige sessão de navegador. Assim, uma chave vazada não consegue criar outras chaves nem prolongar o próprio acesso.
- [x] **CA11 — Credencial inválida não cai para outra:** dado uma requisição com `Authorization: Bearer` ausente de valor, desconhecido, revogado ou expirado, quando também houver um cookie de sessão válido, então a resposta é `401` (a credencial enviada explicitamente não é ignorada em favor do cookie).
- [x] **CA12 — Resposta de erro uniforme:** dado chave desconhecida, revogada ou expirada, então todas devolvem o mesmo `401`, com a mesma mensagem genérica, sem indicar qual dos casos ocorreu; o `401` indica o esquema Bearer no cabeçalho de resposta.
- [x] **CA13 — Força bruta:** dado mais de 20 tentativas com chaves inválidas por minuto vindas da mesma origem, então as seguintes recebem `429` até a janela passar, sem afetar origens que usam chaves válidas.
- [x] **CA14 — Origem de navegador:** dado uma requisição autenticada por Bearer, então não há exigência da origem do console web, pois não é navegador; requisições com cookie mantêm a verificação de origem da spec 016.
- [x] **CA14b — Rotas públicas:** dado criar conta, login e o webhook de agente (rotas públicas da spec 016), quando receberem um `Authorization: Bearer` qualquer, então o cabeçalho é ignorado e o comportamento não muda (o webhook segue protegido só pelo token da própria URL).
- [x] **CA15 — Último uso:** dado uma chave usada com sucesso, quando o dono listar as chaves, então "último uso" reflete a chamada com precisão de até 1 minuto.

### MCP

- [x] **CA16 — MCP exige chave:** dado uma chamada a `/mcp` sem `Authorization`, com esquema diferente de Bearer ou com chave inválida, revogada ou expirada, então a resposta é `401` e nenhuma ferramenta é executada.
- [x] **CA17 — MCP age na conta da chave:** dado duas contas, cada uma com sua chave e seus agentes, quando um cliente MCP usar a chave da conta A para listar, criar e atualizar agentes, então só vê e altera agentes de A; atualizar um agente de B devolve "não encontrado".
- [x] **CA18 — Paridade mantida:** dado uma chamada autenticada ao MCP, então listar, criar e atualizar mantêm o comportamento da spec 024 (validação, nome único, triggers, guardrails, token do webhook omitido).
- [x] **CA19 — Fim da conta única:** dado o servidor com ou sem a configuração antiga `MCP_ACCOUNT_EMAIL`, quando um cliente MCP chamar com chave válida, então a conta usada é sempre a da chave e o MCP responde normalmente; a ausência da configuração não desliga mais o MCP.
- [x] **CA20 — Revogação vale no MCP:** dado um cliente MCP conectado com uma chave, quando o dono a revogar, então a chamada seguinte desse cliente falha com `401`.

### Segurança e rastreabilidade

- [x] **CA21 — Sem segredos em log ou erro:** dado qualquer uso ou falha com API key, então a chave completa não aparece em log, erro, histórico de run nem resposta; os eventos de segurança registram apenas o motivo, a rota e a identificação parcial da chave.
- [x] **CA22 — Eventos de segurança:** dado uso de chave inválida, revogada ou expirada, tentativa de gerenciar chaves por chave e limite de tentativas excedido, então cada caso gera um evento no log de segurança da API.
- [x] **CA23 — Matriz de rotas:** dado o comando de evals, então a matriz confirma que `/mcp` deixou de ser público, que toda rota privada aceita Bearer válido e recusa Bearer inválido com `401`, e que as rotas de chaves exigem sessão.

### Console web

- [x] **CA24 — Tela de chaves:** dado um usuário logado, quando abrir "API keys" pelo menu, então vê a lista das próprias chaves, cria uma nova (a chave completa aparece uma vez, com ação de copiar e aviso de que não será exibida de novo) e revoga uma chave após confirmação.
- [x] **CA25 — Estados vazios e de erro:** dado que não há chaves, então a tela mostra estado vazio com orientação; dado falha de validação ou de rede, então a mensagem indica o que corrigir.

### Compatibilidade

- [x] **CA27 — Sessão inalterada:** dado o console web usando o cookie de sessão, então login, navegação, verificação de origem e isolamento da spec 016 continuam iguais, e os testes e evals existentes seguem passando, salvo a mudança de `/mcp` de pública para privada.

### Verificação real

- [ ] **CA26 — Cliente MCP real:** dado o servidor em execução e uma chave criada no console, quando um cliente MCP padrão (MCP Inspector ou um assistente de IA) se conectar enviando a chave como Bearer, então lista as três ferramentas e executa listar, criar e atualizar; e sem a chave a conexão é recusada.

## 5. Contratos / impacto técnico

- **API/endpoints:** novos endpoints privados para criar, listar e revogar API keys da conta (somente com sessão). Todas as rotas privadas passam a aceitar `Authorization: Bearer <API key>`. `/mcp` deixa de ser público. Rotas, formatos e códigos de erro (`401`, `403`, `404`, `429`) definidos no plano.
- **Modelo de dados:** nova entidade de API key por conta, com nome, impressão irreversível da chave, identificação parcial, criação, último uso, expiração e revogação. Sem mudança nas demais.
- **UI:** nova página "API keys" e item no menu do console.
- **Configuração/env:** `MCP_ACCOUNT_EMAIL` é aposentada (removida de `.env.example` e dos docs); novos parâmetros (limite de chaves ativas e de tentativas inválidas) definidos no plano.
- **Documentação:** BUSINESS.md (decisão "sem autenticação" da spec 024 substituída), ARCHITECTURE.md (autenticação por API key, MCP com Bearer, como conectar o cliente), QA.md.

## 6. Riscos e dependências

- **Riscos:**
  - Chave vazada dá acesso total à conta (inclusive a tools de alto impacto como `run_command`, se habilitadas). **Mitigação:** exibição única, armazenamento só da impressão irreversível, prefixo detectável por varredura de segredos, revogação imediata, expiração opcional, CA10 e log sem segredos. Escopos por chave ficam como evolução (decisão aberta 4).
  - Quebra para quem hoje usa o MCP sem chave. **Mitigação:** mudança documentada; o operador cria uma chave no console e a configura no cliente.
  - Dois métodos de autenticação ampliam a superfície. **Mitigação:** CA11 (sem queda para outra credencial) e matriz de rotas (CA23).
  - Enumeração ou força bruta de chaves. **Mitigação:** entropia mínima (CA2), mensagem uniforme (CA12) e limite de tentativas (CA13).
- **Dependências:** contas e sessão (spec 016), MCP (spec 024) e guardrails (spec 018).

## 7. Plano de testes

- **Testes automatizados:**
  - Chaves: criar, validar, listar sem a chave completa, limite, nome repetido, revogar (e repetir), expirar, isolamento entre contas.
  - Autenticação: Bearer válido, ausente, desconhecido, revogado, expirado; Bearer inválido com cookie válido; chave tentando gerenciar chaves; mensagem uniforme; limite de tentativas; último uso.
  - MCP: sem chave, com chave de A e B (isolamento), revogação entre chamadas, paridade com a spec 024.
  - Logs e erros sem a chave completa.
  - Web: criar (exibição única e cópia), listar, revogar com confirmação, estados vazio e de erro.
  - Evals: matriz de rotas atualizada (CA23).
- **QA manual:**
  1. Ação: logar, abrir "API keys" e criar uma chave. Esperado: chave exibida uma vez; ao recarregar, só a identificação parcial.
  2. Ação: chamar uma rota privada com `curl` e Bearer. Esperado: dados da conta; sem Bearer, `401`.
  3. Ação: conectar o MCP Inspector sem chave. Esperado: recusado (`401`).
  4. Ação: conectar com a chave e executar listar, criar e atualizar. Esperado: sucesso, agentes visíveis no console.
  5. Ação: revogar a chave e repetir a chamada. Esperado: `401`.
  6. Ação: com a chave, tentar criar outra chave. Esperado: `403`.
  7. Ação: usar a chave da conta A para atualizar um agente da conta B. Esperado: "não encontrado".

## 8. Decisões abertas

1. **Expiração das chaves.** Proposta: opcional, sem expiração por padrão. Alternativa: expiração obrigatória (por exemplo, 90 dias). Dono: usuário/produto. Impacto: segurança versus conveniência de integrações de longa duração.
2. **Limite de chaves ativas por conta.** Proposta: 20. Dono: produto. Impacto: abuso de armazenamento e superfície de ataque.
3. **Chave gerencia chaves.** Proposta: não (CA10), só a sessão de navegador cria e revoga. Alternativa: permitir, para automação de rotação. Dono: usuário + segurança. Impacto: o que um vazamento de chave permite.
4. **Escopos por chave** (somente leitura, somente MCP). Proposta: fora desta versão; toda chave tem os direitos da conta. Dono: usuário/produto. Impacto: risco de chaves entregues a assistentes de IA com tools de alto impacto.
5. **Alcance do Bearer.** Proposta: vale para toda a API privada, não só para o MCP (o pedido fala em "outro método de autenticação"). Alternativa: restringir ao MCP. Dono: usuário. Impacto: superfície da API e matriz de rotas.
6. **Uso de tools de S.O. por chave.** Proposta: sem diferença em relação à sessão. Alternativa: bloquear `run_command` e `os.shell` em agentes criados ou editados por chave. Dono: segurança. Impacto: paridade com a API e risco de execução remota.
