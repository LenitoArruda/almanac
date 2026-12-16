# 020 - Tool `github.create_issue` (criar issues no GitHub)

- **Status:** done
- **Data:** 2026-12-15
- **Atualizado em:** 2026-12-15 (aprovada; refinada: contradição entre repositório padrão e tool recusando sem configuração, registro em log, referência de verificação)
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-15**, com as propostas das decisões abertas valendo até decisão diferente. Pedido direto do usuário no chat ("adicionar uma nova tool para criar issues no GitHub, através do GH CLI, que está instalado e autenticado, neste repositório"). Fatia 1 de 4 do fluxo multiagentes e multiplataforma (020 tool de issues · 021 agente que implementa issues · 022 code review do PR · 023 QA do PR).
- **Relacionado:** [004-agent-tools.md](./004-agent-tools.md), [006-tool-os-command.md](./006-tool-os-command.md), [015-agent-approval.md](./015-agent-approval.md), [016-account-auth-and-isolation.md](./016-account-auth-and-isolation.md), [021-issue-to-pr-agent.md](./021-issue-to-pr-agent.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

Os agentes da plataforma só alteram o mundo externo por tools (spec 004). Hoje nenhuma tool permite registrar trabalho no GitHub: um agente que analisa algo e conclui "isto vira uma tarefa" não tem como abrir a issue. O usuário quer uma tool que crie issues **neste repositório** usando o GitHub CLI (`gh`) do servidor da API.

Verificado em 2026-12-15 neste ambiente: o `gh` está instalado (2.31.0), mas o token de `github.com` **está inválido** (`gh auth status` falha). O pedido assume que está autenticado; a autenticação precisa ser refeita pelo usuário antes da verificação real (CA11).

Cada issue criada também dispara o agente que implementa issues (spec 021), o que cria o risco de um ciclo issue → agente → issue (seção 6).

## 2. Objetivo

Ao final desta entrega, um agente com a tool habilitada consegue criar uma issue no repositório configurado e recebe de volta o número e o link da issue, com limites que impedem abuso e ciclos.

## 3. Escopo

### Inclui

- Tool `github.create_issue` com entrada: título (obrigatório), corpo (opcional) e rótulos (opcional).
- Repositório alvo **fixo por configuração**, com padrão no repositório deste projeto; o agente **não** escolhe o repositório.
- Criação por meio do GitHub CLI já instalado no servidor, usando a autenticação dele; nenhuma credencial passa pelo agente, pelo prompt, pelo resultado da tool ou pelo log.
- Retorno ao agente: número, URL e título da issue criada.
- Limite de issues criadas por run e prevenção de duplicata de issue aberta com o mesmo título.
- Marca identificável nas issues criadas pela tool (rótulo ou nota no corpo), para que o fluxo da spec 021 reconheça a origem.
- Listagem em `GET /tools` e habilitação por agente (spec 004); descrição da tool alerta que cria conteúdo público ou compartilhado e dispara outros agentes.
- Documentação: BUSINESS.md, ARCHITECTURE.md (tool e variáveis) e `.env.example`.

### Fora de escopo

- Editar, comentar, fechar, rotular depois ou listar issues; atribuir pessoas; milestones e projetos.
- Criar issues em outros repositórios ou escolher o repositório por chamada.
- Criar PRs, branches ou qualquer outra operação do GitHub.
- Interface web específica (usa a listagem de tools existente).
- Autenticar o GitHub CLI (ação manual do usuário).

## 4. Requisitos e critérios de aceite

### Valores padrão propostos (confirmar na decisão aberta 2)

| Parâmetro                    | Valor proposto                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------- |
| Título                       | 1 a 256 caracteres                                                                |
| Corpo                        | até 10000 caracteres                                                              |
| Rótulos                      | até 5, só os já existentes (exceto o rótulo de marca de origem, decisão aberta 3) |
| Issues criadas por run       | até 3                                                                             |
| Timeout da chamada ao GitHub | 30 segundos                                                                       |

### Critérios de aceite

- [x] **CA1 — Criar:** dado um título válido e o GitHub CLI autenticado, quando o agente chamar `github.create_issue`, então uma issue é criada **no repositório configurado**, a tool devolve número, URL e título e a criação é registrada no log da API (agente e número da issue), sem credenciais.
- [x] **CA2 — Validação:** dado título vazio ou acima do limite, corpo acima do limite ou rótulos acima do limite, então a tool falha com erro de validação **sem** chamar o GitHub.
- [x] **CA3 — Repositório fixo:** dado qualquer entrada, incluindo tentativas de passar outro repositório (campo extra, texto no título ou no corpo), então a issue só pode ser criada no repositório configurado; campos desconhecidos são recusados.
- [x] **CA4 — Sem interpretação de shell:** dado título ou corpo com metacaracteres (`;`, `&&`, `$(...)`, crases, quebras de linha), então o texto é gravado literalmente na issue e nada é executado.
- [x] **CA5 — Duplicata:** dado que já existe uma issue **aberta** com o mesmo título (ignorando maiúsculas/minúsculas e espaços nas pontas), então nenhuma issue nova é criada e a tool devolve a issue existente indicando que não foi criada.
- [x] **CA6 — Limite por run:** dado um run que já criou o número máximo de issues, então a chamada seguinte falha com mensagem clara e nenhuma issue é criada.
- [x] **CA7 — Autenticação ou CLI ausente:** dado GitHub CLI não instalado, não autenticado ou token inválido, então a tool retorna erro de configuração claro ("GitHub CLI is not authenticated" ou equivalente) e o run continua registrado; nenhum token, saída bruta do CLI ou caminho local aparece na resposta ou no log.
- [x] **CA8 — Falhas do GitHub:** dado rótulo inexistente, repositório sem permissão, limite de taxa, timeout ou erro de rede, então a tool retorna erro legível (apenas o motivo geral), sem criar issue parcial nem expor detalhes internos.
- [x] **CA9 — Marca de origem:** dado uma issue criada pela tool, então ela carrega a marca de origem definida na decisão aberta 3 e o corpo informa qual agente a criou.
- [x] **CA10 — Catálogo e habilitação:** `GET /tools` lista `github.create_issue` com seus parâmetros; um agente só a usa quando habilitada; dado que o operador não habilitou a tool por configuração (decisão aberta 1), então a chamada é recusada com erro claro e nada é criado; run por webhook, cron ou encadeamento segue as mesmas regras e limites, sem confirmação interativa (a aprovação prévia da spec 015, quando ligada no agente, se aplica).
- [ ] **CA11 — Verificação real (pendente: exige o `gh` autenticado pelo usuário):** dado o GitHub CLI autenticado, um agente com a tool cria uma issue de teste no repositório e o usuário a vê no GitHub.

## 5. Contratos / impacto técnico

- API/endpoints: sem endpoints novos; `GET /tools` ganha uma entrada.
- Modelo de dados: nenhum.
- UI: nenhuma mudança além da listagem/checkbox existente.
- Configuração/env: repositório alvo (padrão: o repositório deste projeto), timeout e limites; nomes no plano, documentados em `.env.example`. Sem dependência nova: usa o GitHub CLI já instalado.
- Rollout/rollback: tool aditiva; remover a tool do catálogo não afeta agentes além de ignorar o id desabilitado.

## 6. Riscos e dependências

- **Ciclo de issues:** a issue criada dispara o agente da spec 021, que abre PRs; um agente mal configurado pode multiplicar issues e custo. Mitigação: CA5, CA6, marca de origem (CA9) e a regra de concorrência da spec 021. Dono: engenharia.
- **Identidade única do GitHub:** todas as issues saem com a conta autenticada no `gh` do servidor, qualquer que seja o agente. Com contas múltiplas (spec 016) isso significa que qualquer conta que habilite a tool age com a identidade do operador. Mitigação proposta na decisão aberta 1. Dono: produto.
- **Conteúdo gerado por modelo em local compartilhado:** o corpo pode conter segredos ou conteúdo indevido (prompt injection vinda de outra fonte). Mitigação: aprovação prévia (spec 015) e guardrails de saída (spec 018, em draft). Dono: produto.
- **Autenticação do `gh` inválida hoje** (seção 1). Dependência bloqueante para CA11. Dono: usuário.
- Dependências: registro de tools (spec 004); repositório no GitHub (`LenitoArruda/almanac`, remoto `origin`).

## 7. Plano de testes

- Testes automatizados com o CLI simulado: criação, validação, repositório fixo, argumentos literais, duplicata, limite por run, CLI ausente/não autenticado, falhas do GitHub sem vazamento, marca de origem, catálogo.
- QA manual: após `gh auth login -h github.com`, habilitar a tool em um agente, pedir a criação de uma issue de teste e conferi-la no GitHub; repetir o pedido e confirmar que não duplica.

## 8. Decisões abertas

1. **Quem pode usar a tool com contas múltiplas (spec 016):** proposto: a tool vem **desligada** e só executa quando o operador a habilitar por configuração de ambiente (o exemplo de configuração traz o repositório deste projeto como alvo), alinhado à proposta da spec 016 para tools de S.O.; papéis e gates por conta ficam para a spec 016. Impacto: uso da identidade do operador. Dono: usuário/produto.
2. **Limites padrão:** adotados os valores da tabela da seção 4 até decisão diferente. Dono: usuário.
3. **Formato da marca de origem:** proposto: um rótulo fixo nas issues criadas pela tool, criado se não existir, mais uma linha no corpo com o agente de origem. Impacto: como a spec 021 distingue issues de agentes das de pessoas. Dono: usuário/engenharia.
