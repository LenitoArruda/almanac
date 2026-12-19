# 016 - Contas, autenticação e isolamento por conta (endpoints privados)

- **Status:** implementing
- **Data:** 2026-12-15
- **Atualizado em:** 2026-12-15 (aprovada; refinada: preflight de CORS e rotas inexistentes no CA6, dono dos runs de cron/cadeia, corrida da primeira conta, evals sem esperar o tempo dos limites, risco do bloqueio por e-mail)
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-15**, com as propostas das decisões abertas 1–5 valendo até decisão diferente. Pedido direto do usuário no chat ("somente pessoas com contas válidas podem usar e acessar a plataforma; todos os endpoints, exceto criação de conta e login, devem ser privados"). Fatia 1 de 4 do épico de segurança (mapa em [.plans/016-agent-security-breakdown.md](../.plans/016-agent-security-breakdown.md)). Decisões do usuário no chat em 2026-12-15: **agente pertence à conta** (isolamento entre contas) e **webhook é exceção protegida por token secreto**. As demais propostas estão nas decisões abertas.
- **Relacionado:** [001-agent-crud.md](./001-agent-crud.md), [002-web-agent-console.md](./002-web-agent-console.md), [005-agent-trigger-chain.md](./005-agent-trigger-chain.md), [006-tool-os-command.md](./006-tool-os-command.md), [012-agent-memory.md](./012-agent-memory.md), [013-rag-ingestion.md](./013-rag-ingestion.md), [014-agent-cache.md](./014-agent-cache.md), [015-agent-approval.md](./015-agent-approval.md), [BUSINESS.md](../.docs/BUSINESS.md), [ARCHITECTURE.md](../.docs/ARCHITECTURE.md), [QA.md](../.docs/QA.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Esta é a primeira fatia do épico de segurança dos agentes (as seguintes: limites de custo e tempo, guardrails e suíte de evals completa). A plataforma foi construída para uso local e single-user. Hoje **não há autenticação nem donos**: qualquer pessoa que alcance a API cria, edita, executa e aprova agentes, lê memória e documentos `/rag`, limpa o cache e consulta as tools; todos os agentes são globais. Com agentes que executam comandos no S.O., buscam na web e leem documentos privados, isso é inaceitável fora de uma máquina isolada.

O usuário pediu que somente contas válidas usem a plataforma, com todos os endpoints privados exceto criação de conta e login, e escolheu que cada agente pertença à conta que o criou.

## 2. Objetivo

Ao final desta entrega:

- Só **contas válidas** usam a plataforma; todo endpoint exige credencial, exceto criar conta, login e o webhook de agente (protegido por token secreto).
- Cada conta enxerga e opera **apenas os próprios** agentes, runs, memória, documentos `/rag`, entradas de cache e aprovações.
- Eventos de segurança ficam registrados no log da API sem expor conteúdo ou segredos.
- Existe o comando de evals com a **matriz automática de rotas** e o gate, que falha se um endpoint novo ficar público por engano.

## 3. Escopo

### Inclui

- Criação de conta (e-mail + senha), login, logout e sessão com expiração; política de senha; proteção contra força bruta no login e limite de criação de contas por origem.
- Todos os endpoints privados, com **três** exceções: criar conta, login e o webhook de agente `POST /webhooks/agents/:token`. Inclui a rota raiz e as rotas de tools, cache, `/rag`, agentes, run, runs, aprovar/rejeitar e memória.
- Propriedade e isolamento de agentes, runs, memória, documentos `/rag`, entradas de cache e aprovações; destino dos dados existentes.
- Registro de eventos de segurança no log da API (falhas e bloqueios de login, acessos negados), sem senhas, tokens nem conteúdo.
- Telas de criar conta e entrar no console web, saída da sessão e tratamento de sessão expirada.
- Comando de evals da suíte determinística (sem custo) com a matriz de rotas e casos de autenticação e isolamento, relatório por categoria e código de saída diferente de zero em falha.
- Documentação: BUSINESS.md (a decisão "single-user ou autenticação" passa a "autenticação, com isolamento por conta"), ARCHITECTURE.md (decisão em aberto "Autenticação" e variáveis), DEVELOPMENT.md e QA.md (comando de evals e Definition of Done), AGENTS.md dos docs (autenticação deixa de ser "não implementada") e a decisão aberta 2 da spec 015 (quem aprova).

### Fora de escopo

- Login social/SSO, autenticação em dois fatores, verificação de e-mail, recuperação/troca de senha, exclusão de conta.
- Papéis e permissões além da propriedade (admin, equipe, compartilhamento de agentes entre contas, convites).
- Limites de tamanho de entrada, tokens, frequência de runs e do webhook (spec 017) e guardrails (spec 018).
- Rotação ou regeneração do token de webhook; rate limit distribuído entre várias instâncias da API.
- Tela de auditoria de eventos de segurança (os eventos vão para o log da API).
- Sandbox/isolamento de processo para as tools de S.O. (spec 006).
- Fluxos funcionais completos, datasets rotulados e modo ao vivo dos evals (spec 019).

## 4. Requisitos e critérios de aceite

**Métricas de sucesso** (verificadas pelos evals, CA14): 100% das rotas, exceto as três exceções, respondem `401` sem credencial; 0 acessos de uma conta a recursos de outra nos casos de isolamento.

### Valores padrão propostos (confirmar na decisão aberta 4)

| Parâmetro                                 | Valor proposto                    | Situação hoje |
| ----------------------------------------- | --------------------------------- | ------------- |
| Senha                                     | de 12 a 128 caracteres            | não existe    |
| Duração da sessão                         | 8 horas, sem renovação automática | não existe    |
| Login: falhas consecutivas até o bloqueio | 5 em 15 min, bloqueio de 15 min   | não existe    |
| Criação de conta por origem               | 10 por hora                       | não existe    |

### Critérios de aceite

- [ ] **CA1 — Criar conta:** dado um e-mail válido e uma senha que atende à política, quando a conta for criada, então ela passa a existir e já pode fazer login; a senha nunca é armazenada em texto legível, devolvida em resposta ou escrita em log.
- [ ] **CA2 — Validação do cadastro:** dado e-mail inválido, senha fora da política, campos desconhecidos ou corpo vazio, então a resposta é `400` com mensagem previsível e sem detalhes internos; dado um e-mail já cadastrado (ignorando maiúsculas/minúsculas), então a resposta é `409` com mensagem genérica e nenhuma conta duplicada; dois cadastros simultâneos do mesmo e-mail resultam em **uma** conta.
- [ ] **CA3 — Login:** dadas credenciais válidas, então o usuário recebe uma sessão; dadas credenciais inválidas (e-mail inexistente **ou** senha errada), então a resposta é `401` com a **mesma** mensagem e o mesmo formato nos dois casos (sem revelar se o e-mail existe).
- [ ] **CA4 — Força bruta:** dadas 5 falhas consecutivas de login para o mesmo e-mail em 15 minutos, então as tentativas seguintes recebem `429` por 15 minutos **mesmo com a senha correta**, sem revelar se a conta existe; ao fim do bloqueio o login volta a funcionar; a criação de conta acima de 10 por hora pela mesma origem (endereço de rede do chamador) também recebe `429`; o contador vale também para e-mails inexistentes, para que o bloqueio não revele quais contas existem.
- [ ] **CA5 — Sessão:** dada uma sessão com mais de 8 horas, adulterada, inexistente ou encerrada, então qualquer endpoint privado responde `401`; dado o logout, então a sessão deixa de valer imediatamente.
- [ ] **CA6 — Todos os endpoints privados:** dado qualquer endpoint da API (incluindo a rota raiz, tools, cache, `/rag`, agentes, run, runs, aprovar, rejeitar e memória), quando chamado sem credencial válida, então responde `401` sem executar nada e sem revelar se o recurso existe; as **únicas** exceções são criar conta, login e o webhook (CA7); a verificação prévia (preflight) de CORS do console web não carrega credencial e continua respondendo normalmente, e rotas que não existem seguem respondendo "não encontrado".
- [ ] **CA7 — Webhook (exceção):** dado um token de webhook válido de um agente com webhook habilitado, quando chamado sem login, então responde `202` como hoje e o run pertence à conta dona do agente; token inválido ou webhook desabilitado → `404`.
- [ ] **CA8 — Isolamento de agentes:** dadas as contas A e B, quando B tentar consultar, editar, remover, executar, aprovar/rejeitar runs, ver o histórico ou a memória de um agente de A, então recebe `404` (nunca `403`, para não revelar a existência); a listagem de B traz só os agentes de B; um agente criado pertence à conta autenticada, e os runs disparados por cron, webhook ou encadeamento pertencem à conta dona do agente; um trigger "Agent" (spec 005) só pode apontar para agentes da **mesma** conta (outro agente → `400`).
- [ ] **CA9 — Isolamento de `/rag` e cache:** dados documentos ingeridos pela conta A, então eles **não** aparecem na listagem de B, **não** são retornados por `rag.search`/`rag.list_sources` de agentes de B e `DELETE` de documento alheio responde `404`; `GET /cache/stats` e `DELETE /cache` consideram e afetam apenas as entradas da própria conta; uma entrada de cache de busca nunca é servida a outra conta.
- [ ] **CA10 — Aprovação só pelo dono:** dado um run `awaiting_approval` (spec 015), então apenas a conta dona do agente pode aprovar ou rejeitar (outra conta → `404`), e a decisão registra qual conta decidiu.
- [ ] **CA11 — Dados existentes:** dados agentes, runs, memória e documentos criados antes desta entrega (sem dono), quando a primeira conta for criada, então ela os adota conforme a decisão aberta 3 e eles continuam funcionando; dados dois cadastros simultâneos como primeira conta, então **apenas um** adota os dados; depois disso nenhum dado fica acessível sem dono.
- [ ] **CA12 — Web, autenticação:** dado um visitante sem sessão, quando abrir qualquer tela do console, então é levado à tela de login; existem telas de criar conta e de entrar, com validação, erros claros e sem revelar se o e-mail existe; há ação de sair; dada uma sessão expirada durante o uso, então o console avisa e leva ao login; após sair, nenhum dado da conta anterior permanece visível; teclado, labels e foco visível funcionam e os textos estão em en-US.
- [ ] **CA13 — Eventos de segurança:** dado login com falha, bloqueio por tentativas, acesso negado por falta de credencial ou a recurso de outra conta, então o log da API registra o evento com tipo, instante e identificador da conta (quando houver), e **nunca** senhas, tokens, tokens de webhook nem conteúdo de agentes.
- [ ] **CA14 — Evals iniciais:** dado um único comando do monorepo, quando executado, então roda a suíte determinística (modelo simulado, sem rede, sem custo) com a **matriz de rotas** — que enumera sozinha as rotas registradas e falha se qualquer rota fora das três exceções responder diferente de `401` sem credencial — e casos de autenticação e de isolamento entre contas; há relatório por categoria (aprovados/reprovados) e o comando termina com código diferente de zero se qualquer caso falhar; os evals usam contas e dados próprios, descartados ao fim, sem tocar nos dados do desenvolvedor, e não dependem de esperar o tempo real dos limites (bloqueio de login, limite de cadastro e expiração de sessão são verificáveis sem espera); o comando está em QA.md e DEVELOPMENT.md e faz parte do Definition of Done.

## 5. Contratos / impacto técnico

- **API/endpoints:**
  - Novos: criar conta, login e logout (formatos, códigos e forma da credencial no plano; ver decisão aberta 5). A resposta de conta nunca inclui senha.
  - Todos os existentes passam a exigir credencial, exceto o webhook `POST /webhooks/agents/:token`; recursos de outra conta respondem `404`.
  - Novos códigos: `401` (credencial ausente/inválida/expirada) e `429` (bloqueio de login e limite de cadastro).
  - `AgentRun` ganha a conta que decidiu a aprovação, nula em runs antigos.
  - `GET /tools`, `/cache/*` e `/rag/*` passam a operar no escopo da conta.
- **Modelo de dados:** conta (e-mail único sem distinção de maiúsculas, senha apenas na forma irreversível), sessão com expiração, dono em agentes, documentos `/rag`, entradas de cache e runs; contadores de tentativas de login; migrations aditivas e idempotentes que preservam dados existentes (CA11).
- **UI:** telas de cadastro e login, saída da sessão, tratamento de sessão expirada, mensagens para `401`/`429`.
- **Configuração/env:** parâmetros da tabela da seção 4 configuráveis por ambiente com padrão seguro (nomes no plano; documentar em `.env.example`); nenhum segredo no cliente. O CORS precisará acomodar a forma de credencial escolhida (plano).
- **Rollout/rollback:** sem feature flag para autenticação e isolamento (ligados para todos ao mesmo tempo). As migrations são aditivas e preservam os dados existentes (CA11), mas o código anterior não conhece donos nem contas: voltar a versão do código deixa os dados intactos, porém sem autenticação. A API e o console web precisam ser publicados juntos, pois o web antigo não envia credencial.

## 6. Riscos e dependências

- **Contas abertas + tools de S.O.:** com cadastro aberto, qualquer pessoa que crie conta pode habilitar `run_command`/`os.shell` em um agente e atingir o servidor da API (a aprovação da spec 015 é opcional por agente). Mitigação proposta na decisão aberta 2. Dono: produto.
- **Migração de dados sem dono:** a adoção pela primeira conta (decisão aberta 3) pode dar dados antigos a quem cadastrar primeiro. Mitigação: criar a conta do operador logo após o deploy; documentar no relatório. Dono: produto.
- **Bloqueio de login por e-mail:** um terceiro pode bloquear o login de uma conta alheia por 15 minutos errando a senha de propósito (negação de acesso temporária). Aceito nesta versão; evolução possível: contar também por origem. Dono: produto.
- **Sem recuperação de senha:** perder a senha significa perder o acesso à conta. Aceito nesta versão. Dono: produto.
- **Mudança de contrato:** todo cliente da API passa a precisar de credencial; o webhook e a rota raiz mudam de comportamento. Mitigação: CA6/CA7 e documentação.
- **Contadores em memória por instância:** o bloqueio de login vale por processo; com várias instâncias multiplica. Aceito (uma instância hoje). Dono: engenharia.
- **Escopo da fatia:** ~14 critérios (autenticação, isolamento e evals iniciais), acima da heurística de ~10. Mantida inteira porque autenticação sem propriedade contradiz a decisão do usuário e a matriz de rotas precisa existir junto com a autenticação (ver mapa). Dono: usuário/engenharia.
- Dependências: nenhuma spec anterior da fatia; usa o domínio de agentes, `/rag`, cache e aprovação existentes (001, 013–015). Parte do épico: [.plans/016-agent-security-breakdown.md](../.plans/016-agent-security-breakdown.md).

## 7. Plano de testes

- **Testes automatizados:** contas (cadastro, duplicidade concorrente, login, bloqueio por tentativas, expiração, logout); acesso (matriz de rotas, isolamento entre duas contas em agentes, runs, memória, `/rag`, cache e aprovação, webhook com token); migração dos dados existentes; log de eventos sem segredos; web (login, cadastro, redirecionamento, sessão expirada, saída).
- **Evals:** CA14.
- **QA manual:** (1) abrir o console sem sessão → login; criar duas contas A e B; (2) com A, criar agente e documento `/rag`; com B, confirmar que nada aparece e que acessar o id do agente de A dá "não encontrado"; (3) chamar qualquer endpoint sem credencial → `401`; chamar o webhook com token → `202`; (4) errar a senha 5 vezes → `429`; (5) sair e conferir que nenhum dado da conta anterior aparece.

## 8. Decisões abertas

1. **Cadastro aberto ou por convite:** proposto: aberto (pedido do usuário: "criação de conta"), com limite por origem. Impacto: quem pode ter acesso à plataforma; combina com o risco das tools de S.O. Dono: usuário/produto.
2. **Tools de S.O. para contas comuns:** proposto: as tools `run_command` e `os.shell` só ficam disponíveis quando o operador do servidor as habilitar por configuração de ambiente (desligadas por padrão); os papéis (admin) ficam fora de escopo. Alternativa: manter como hoje (qualquer conta habilita). Impacto: superfície de execução remota no servidor. Dono: usuário/produto.
3. **Dados criados antes das contas:** proposto: a **primeira conta criada adota** todos os agentes, runs, memória e documentos existentes. Alternativas: descartar os dados antigos ou associá-los a uma conta definida pelo operador. Impacto: quem herda os dados antigos. Dono: usuário.
4. **Política de senha e sessão:** proposto: os valores da tabela da seção 4, sem regras de composição, sem recuperação de senha nesta versão e `409` no cadastro de e-mail repetido (o que permite descobrir e-mails cadastrados). Impacto: segurança e usabilidade. Dono: produto.
5. **Forma da credencial e CORS:** a escolha entre cabeçalho de autorização e cookie, e o ajuste do CORS, fica para o plano. Impacto: segurança do cliente web (exposição a XSS/CSRF) e integrações. Dono: engenharia.
