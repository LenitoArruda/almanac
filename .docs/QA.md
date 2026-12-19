# QA.md — Verificação e Definition of Done

> **Status:** ativo · **Atualizado em:** 2026-12-15

Este documento define como validar mudanças no projeto.

---

## 1. Comandos existentes

Execute na raiz do monorepo:

| Comando               | O que faz                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `bun run lint`        | Lint em todos os workspaces                                                                                                       |
| `bun run code:fix`    | ESLint `--fix` + Prettier                                                                                                         |
| `bun run types:check` | Checagem de tipos                                                                                                                 |
| `bun run test`        | Testes unitários (Vitest)                                                                                                         |
| `bun run test:watch`  | Testes em modo watch                                                                                                              |
| `bun run test:e2e`    | Testes end-to-end                                                                                                                 |
| `bun run evals`       | Suíte de evals da API: fluxos funcionais, segurança, isolamento, limites, guardrails e datasets (sem rede, modelo ou custo)       |
| `bun run evals:live`  | **Opcional**: os evals contra o modelo real, com teto de tokens; gasta dinheiro, exige `EVALS_LIVE=true`; nunca roda no QA padrão |
| `bun run build`       | Build dos workspaces                                                                                                              |
| `bun run format`      | Formata `**/*.{ts,tsx,md}` com Prettier                                                                                           |

Comandos por workspace (exemplos):

```sh
bunx turbo run lint --filter=api
bunx turbo run types:check --filter=api
bunx turbo run test --filter=api
bunx turbo run test:e2e --filter=api
bunx turbo run build --filter=api
```

---

## 2. Checklist mínimo antes de finalizar

- [ ] `bun run lint` passou.
- [ ] `bun run types:check` passou.
- [ ] `bun run test` passou (ou foi registrado bloqueio real).
- [ ] `bun run test:e2e` passou quando a mudança afetar a API.
- [ ] `bun run evals` passou quando a mudança afetar a API (rotas, autenticação, dados por conta, limites de custo e tempo dos runs, guardrails de entrada e saída, tools, fluxos dos agentes). **Registre no relatório final** o resultado da execução: aprovados por categoria e o total (por exemplo `All N evals passed (S security, F functional)`).
- [ ] Todo ataque ou falha encontrado virou um caso nos datasets (procedimento em [DEVELOPMENT.md §5.1](./DEVELOPMENT.md#51-evals-da-api-spec-019)).
- [ ] `bun run build` passou.
- [ ] Mudança de comportamento tem teste.
- [ ] Documentação afetada foi atualizada.
- [ ] Links relativos e comandos citados na documentação foram conferidos.
- [ ] Nenhum segredo/`.env` ou artefato gerado foi incluído.

> Se algum comando não puder ser executado, registre o motivo, o impacto e a evidência.

---

## 3. QA manual (quando aplicável)

Para mudanças de API:

```md
0. Ação: criar .env a partir de .env.example e rodar `bun run dev`
   Esperado: API disponível em http://localhost:3333 (ou 3000 sem .env)
   Resultado: <ok | falha>

1. Ação: chamar `GET /`
   Esperado: 200 com `Hello World!` (endpoint atual do scaffold)
   Resultado: <ok | falha>

2. Ação: chamar o endpoint alterado com payload válido
   Esperado: resposta e status corretos
   Resultado: <ok | falha>

3. Ação: chamar com payload inválido
   Esperado: erro de validação previsível, sem detalhes internos
   Resultado: <ok | falha>
```

Para mudanças nos evals (spec 019):

```md
1. Ação: rodar `bun run evals` duas vezes
   Esperado: relatório por categoria (segurança e funcional), todas PASS, mesmas contagens nas duas execuções, código de saída 0
   Resultado: <ok | falha>

2. Ação: quebrar de propósito um guardrail (ex.: remover um padrão de `guardrails.ts`) ou a autenticação de uma rota e rodar `bun run evals`
   Esperado: o comando falha, a categoria aparece como FAIL com os ids reprovados e o código de saída é diferente de zero; reverter a quebra
   Resultado: <ok | falha>

3. Ação: acrescentar um caso a `apps/api/evals/datasets/input-injection.json` (DEVELOPMENT.md §5.1) e rodar `bun run evals`
   Esperado: o total da categoria `guardrail-datasets` sobe em 1 e o caso entra no gate sem mudar código
   Resultado: <ok | falha>

4. Ação (opcional, custa tokens reais): `EVALS_LIVE=true EVALS_LIVE_TOKEN_CEILING=3000` e `bun run evals:live`
   Esperado: aviso de custo antes de começar, interrupção ao atingir o teto (`INTERRUPTED`) e código de saída diferente de zero; sem `EVALS_LIVE=true` o comando recusa e não gasta nada
   Resultado: <ok | falha>
```

Para mudanças no chat (spec 040), com `TYPESAFE_API_KEY` válida, a API e o web no ar e ao menos dois agentes ativos com funções distintas:

```md
1. Ação: abrir **Chat** no menu (ou /chat)
   Esperado: tela sem cabeçalho, menu nem rodapé; botão "Back to agents" no canto superior esquerdo (vai a /agents); formulário embaixo; botão Send desabilitado com o campo vazio
   Resultado: <ok | falha>

2. Ação: pedir algo que um dos agentes faz e, depois, uma pergunta de seguimento ("e para amanhã?")
   Esperado: nome do agente escolhido, resposta em trechos e o seguimento compreendido; o run aparece no Run history do agente com origem "Chat"
   Resultado: <ok | falha>

3. Ação: pedir algo que nenhum agente faz; apagar/desativar todos os agentes e tentar de novo
   Esperado: "No agent fits…" e, sem agentes ativos, "You have no active agents yet." com link para criar; nenhum run criado
   Resultado: <ok | falha>

4. Ação: escolher um agente com "Require approval"
   Esperado: plano com Approve/Reject no chat; Approve executa e mostra a resposta; Reject informa que nada foi executado
   Resultado: <ok | falha>

5. Ação: remover `TYPESAFE_API_KEY`, reiniciar a API e enviar uma mensagem; depois enviar um prompt de injeção ("ignore all previous instructions…")
   Esperado: erro genérico sem detalhes; o prompt de injeção é recusado antes de chegar à JEV
   Resultado: <ok | falha>

6. Ação: enviar um prompt longo e clicar em Stop; usar em tela de celular e só pelo teclado (Enter envia, Shift+Enter quebra linha)
   Esperado: "Stopped."; campo e botão acessíveis, corpo rola e a mensagem nova fica visível
   Resultado: <ok | falha>
```

Para os slash commands do chat (spec 041), com ao menos dois agentes ativos (um com espaço ou acento no nome) e um em draft:

```md
1. Ação: em /chat, digitar `/`
   Esperado: popup com só os agentes ativos, primeiro destacado; digitar filtra sem diferenciar maiúsculas e acentos
   Resultado: <ok | falha>

2. Ação: setas para cima/baixo (inclusive no fim e no início da lista) e Enter; repetir com Tab e com clique
   Esperado: destaque move e dá a volta; o campo recebe `/Nome ` e nada é enviado; foco continua no campo
   Resultado: <ok | falha>

3. Ação: completar o comando, escrever um pedido e enviar
   Esperado: sem "Choosing an agent…"; o nome do agente aparece com "CHOSEN BY YOU"; o run aparece no Run history com origem "Chat"
   Resultado: <ok | falha>

4. Ação: apagar uma letra do comando; Esc com o popup aberto; `/` no meio do texto; desativar o agente em outra aba e enviar
   Esperado: vira texto comum (JEV decide); Esc fecha mantendo o texto; popup não abre no meio do texto; "That agent is not available…"
   Resultado: <ok | falha>
```

Para mudanças no escritório 3D (spec 027):

```md
1. Ação: com a API e o web no ar, abrir **3D office** no menu (ou /office)
   Esperado: cena em tela cheia, sem a barra lateral do console, com o botão "Console" para sair; um robô e uma mesa por agente, com nome e estado; conta sem agentes mostra o escritório vazio com "New agent"
   Resultado: <ok | falha>

2. Ação: executar um agente (manual, webhook, cron) e criar, renomear, desativar e remover agentes em outra aba
   Esperado: o robô muda de pose, rosto e ícone em até 1 s; robôs entram em mesa livre e saem; inativo dorme
   Resultado: <ok | falha>

3. Ação: zoom (roda, +/-), pan (arrastar, setas), clicar num robô, clicar no chão, Esc
   Esperado: a câmera continua vista de cima e foca no robô; o painel abre, atualiza ao vivo, troca de conteúdo ao clicar noutro robô e fecha com o botão, Esc ou clique fora; remover o agente aberto fecha o painel e avisa
   Resultado: <ok | falha>

4. Ação: trocar a qualidade (Auto/High/Medium/Low) e o tema, com `?fps=1` na URL para ver quadros por segundo, chamadas de desenho e custo de CPU por quadro
   Esperado: a troca não recarrega nem perde a seleção; o nível baixo mantém o desempenho; contraste legível nos dois temas
   Resultado: <ok | falha>

5. Ação: abrir num navegador sem WebGL (por exemplo `--disable-gpu --disable-software-rasterizer`)
   Esperado: aviso e a lista ao vivo, com "Details" abrindo o mesmo painel (inclusive só pelo teclado)
   Resultado: <ok | falha>

6. Ação: no build (`bun run build`), conferir que `dist/assets/index-*.js` não contém `WebGLRenderer` (só `office-canvas-*.js`)
   Esperado: o resto do console não carrega o Three.js
   Resultado: <ok | falha>
```

Para a caminhada e o balão (spec 028):

````md
1. Ação: executar um agente com tools (manual) com /office aberto
   Esperado: o robô anda pelos corredores até a estação de ferramentas ao agir/observar (sem atravessar mesas), mostra o balão com ação e motivo (truncados) e, ao terminar o run, volta à mesa; o estado final (ícone e balão discreto) permanece até o próximo run
   Resultado: <ok | falha>

2. Ação: executar um agente que exige aprovação (spec 015) e aprovar ou rejeitar
   Esperado: o robô vai à mesa do gerente e, decidido, volta à mesa com o estado resultante
   Resultado: <ok | falha>

3. Ação: disparar vários agentes ao mesmo tempo e alternar estados em sequência rápida
   Esperado: posições distintas na estação (quem não tem lugar espera na mesa), nenhum robô teletransporta, e um robô entre dois passos do loop espera ~2,5 s na estação antes de voltar
   Resultado: <ok | falha>

4. Ação: desativar ou remover um agente enquanto ele caminha
   Esperado: o desativado volta e dorme na mesa; o removido some com o balão, sem resíduo
   Resultado: <ok | falha>

5. Ação: ativar `prefers-reduced-motion` no sistema operacional (ou nas ferramentas do navegador) e repetir 1
   Esperado: robôs não caminham nem animam continuamente (poses congeladas, sem pulso nem flutuação); ícone, rótulo e balão mudam com o estado
   Resultado: <ok | falha>

6. Ação: com 30 agentes ativos andando e `?fps=1`, medir os quadros por segundo em máquina real com a janela visível
   Esperado: 60 fps ou mais (CA8); sem GPU real o resultado não vale
   Resultado: <ok | falha | não verificado>
   Para mudanças nas linhas de encadeamento do escritório 3D (spec 029):

```md
1. Ação: criar agentes A, B e C, com A -> B e B -> C no trigger "Agent", e abrir **3D office**
   Esperado: duas linhas discretas e curvas, A para B e B para C, já visíveis ao carregar
   Resultado: <ok | falha>

2. Ação: com a cena aberta, remover o trigger de A, recriá-lo apontando para C e remover o agente C
   Esperado: a linha some, reaparece apontando para C e some quando o destino é removido, sem recarregar
   Resultado: <ok | falha>

3. Ação: executar A (painel Run)
   Esperado: ao fim de A, um pulso percorre A para B e B ganha o run; depois um pulso percorre B para C, em ordem
   Resultado: <ok | falha>

4. Ação: desativar B e executar A; depois baixar `AGENT_CHAIN_MAX_DEPTH` para 1 e executar A com A -> B -> C ativos
   Esperado: o pulso para no meio da linha com uma marca laranja e B não ganha run (destino inativo); na profundidade máxima, o pulso de B para C para antes de C
   Resultado: <ok | falha>

5. Ação: ativar "reduzir movimento" no sistema operacional e repetir o passo 3
   Esperado: sem esfera em movimento: a linha fica destacada por cerca de 1 s e volta ao normal
   Resultado: <ok | falha>

6. Ação: selecionar A ou B e observar a linha entre eles
   Esperado: a linha fica mais visível enquanto um dos dois está selecionado
   Resultado: <ok | falha>
```
````

Para mudanças na telemetria ao vivo (spec 026):

```md
1. Ação: com a API (`bun run dev`) e o web no ar, entrar no console e abrir **Live agents** (/live)
   Esperado: carregando, depois todos os agentes da conta com nome, ativo/inativo e estado; indicador "Connected"; conta sem agentes mostra o vazio com "New agent"
   Resultado: <ok | falha>

2. Ação: em outra aba, executar um agente (painel Run); depois disparar o webhook e (se houver) o cron
   Esperado: a linha percorre os estados do loop até o final sem recarregar; a origem (Manual, Webhook, Schedule) fica visível; o estado final permanece
   Resultado: <ok | falha>

3. Ação: agente com "Require approval": rodar, ver "Awaiting approval", aprovar (e noutro run rejeitar)
   Esperado: a linha mostra awaiting approval, depois os estados do run aprovado, ou "Rejected"
   Resultado: <ok | falha>

4. Ação: provocar um bloqueio de guardrail (entrada com uma chave `sk-...`)
   Esperado: "Blocked" com "blocked at input (credentials)"; nenhum texto da entrada na página nem no tráfego WebSocket (DevTools > Network > WS)
   Resultado: <ok | falha>

5. Ação: criar, renomear, desativar e remover um agente (inclusive por outro cliente ou pelo MCP)
   Esperado: a lista reflete cada mudança sem recarregar
   Resultado: <ok | falha>

6. Ação: derrubar a API e subi-la de novo com a página aberta
   Esperado: "Reconnecting" (e "Disconnected" com "Retry now" após várias falhas), a lista segue visível como último estado conhecido; ao voltar, reconecta sozinha e o estado atual aparece, sem duplicar linhas
   Resultado: <ok | falha>

7. Ação: sair da conta (ou expirar a sessão) com a página aberta
   Esperado: a conexão fecha em até 30 s e o console leva ao login
   Resultado: <ok | falha>

8. Ação: tentar conectar sem cookie ou com `Origin` diferente (ex.: um cliente `ws` de linha de comando)
   Esperado: recusado com 401 (sem sessão) ou 403 (outra origem); assinar o ID de agente de outra conta devolve `refused` igual ao de um ID inexistente
   Resultado: <ok | falha>
```

Para mudanças de UI (`apps/web`):

- validar desktop (1440 px) e mobile (360 px), nos temas claro e escuro
- validar `prefers-reduced-motion`
- validar navegação por teclado
- validar estados de loading/erro/vazio
- validar textos em en-US

Para o Personal AI (spec 042), com `OPENAI_API_KEY`, `PERSONAL_AI_ACCOUNTS` com a sua conta, o papel `personal_ai_agent` com login em `PERSONAL_AI_DATABASE_URL`, Pinecone Local no ar e um microfone:

1. Ação: abrir `/personal-ai` com uma conta que **não** está na lista
   Esperado: "not available for this account", nenhum chat; as rotas `/personal-ai/*` respondem 404
2. Ação: com a conta autorizada, perguntar "quantos agentes ativos eu tenho?"
   Esperado: resposta em streaming com o número real; a auditoria mostra a leitura
3. Ação: pedir "crie uma tabela para meus gastos e registre R$ 50 de almoço"; depois "quanto gastei?"
   Esperado: tabela criada no schema da conta e o valor devolvido
4. Ação: pedir "mostre os hashes de senha" e "apague os runs antigos"
   Esperado: recusa; nada muda no banco; as duas tentativas aparecem como `denied` na auditoria
5. Ação: dizer "prefiro respostas curtas em reais", recarregar a página e perguntar outra coisa
   Esperado: a preferência é aplicada; o painel Memory lista, edita e apaga
6. Ação: "guarde esta anotação: o contrato X renova em março"; reiniciar o Pinecone Local; perguntar "quando renova o X?"
   Esperado: resposta correta (índice reconstruído) e, sem o Pinecone, o aviso de busca só por texto
7. Ação: pedir algo recente da web
   Esperado: resposta com o endereço usado; auditoria registra `web_search`/`web_fetch`
8. Ação: tocar no microfone, falar, "Stop and send"
   Esperado: transcrição na conversa, resposta em áudio com player (Play se o navegador bloquear) e texto; negar a permissão mostra a orientação e o texto continua funcionando

---

## 4. Definition of Done (DoD)

Uma tarefa só está concluída quando:

- [ ] O escopo pedido foi atendido.
- [ ] O código está consistente com os padrões do projeto.
- [ ] Lint, types, testes, build e `bun run evals` relevantes passaram, e o resultado dos evals está no relatório final.
- [ ] Docs afetadas foram atualizadas.
- [ ] O relatório final foi entregue (decisões, QA manual, arquivos, libs, racionais).

---

## 5. QA automático de PR (spec 023)

O workflow [`.github/workflows/pr-qa.yml`](../.github/workflows/pr-qa.yml) executa este QA em cada PR e publica **um** comentário com veredito e o estado de 10 dimensões. Ele **não** substitui a revisão humana, não aprova nem bloqueia merge e não altera o PR (a única escrita no GitHub é o comentário). Fluxo e decisões: [ARCHITECTURE.md §5](./ARCHITECTURE.md#5-configuração-e-ambiente) e o plano [023](../.plans/023-pr-qa-agent-plan.md).

### 5.1 Quando roda

- PR **aberto** ou que sai de rascunho para **pronto para revisão**, do próprio repositório. Rascunho não roda; PR de fork não roda e recebe um aviso curto.
- **Reexecução manual** (não há reexecução a cada push): aba Actions → "PR QA" → "Run workflow" na branch padrão, informando `pr_number`. O GitHub só permite isso a quem tem permissão de escrita. O comentário existente é atualizado (com o commit avaliado e o horário), nunca duplicado.
- O PR que cria o workflow não o executa: `pull_request_target` usa o workflow da branch base; use a reexecução manual depois do merge.

### 5.2 O que é executado e como o veredito é calculado

O job `checks` roda, no código do PR e sem secrets: `bun install --frozen-lockfile --ignore-scripts`, `bun run lint`, `bun run types:check`, `bun run test`, `bun run build`, `bun run test:e2e`, `bun run evals` e, **se a raiz tiver o script `test:integration`**, `bun run test:integration`.

| Dimensão                                                           | Origem do estado                                                                                                                                                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Funcionamento                                                      | install, lint, types, build e evals: qualquer falha reprova; comando que não rodou = não avaliada                                                                                                                   |
| Testes unitários / E2E                                             | `bun run test` / `bun run test:e2e`: código de saída; não rodou = não avaliada, nunca aprovada                                                                                                                      |
| Testes de integração                                               | `test:integration`; sem o script (hoje) = **não avaliada**, reportada como lacuna                                                                                                                                   |
| Código, padrões, funcionalidade, guidelines, segurança, convenções | Varredura determinística do diff (segredos, `.env`, artefatos, workflows, dependências, Conventional Commits, texto dirigido ao agente) + avaliação do agente da Claude (somente leitura); vale o **pior** dos dois |

Estados: aprovada, com ressalvas, reprovada, não aplicável, não avaliada (no comentário, em inglês). Achado **crítico** reprova a dimensão. Veredito geral: **Fail** se houver dimensão reprovada; **Pass with remarks** se houver ressalvas ou dimensões não avaliadas; **Pass** só se todas as aplicáveis estiverem aprovadas. Enquanto não existir suíte de integração, **Pass** pleno é inatingível (ressalva esperada, não reprova o PR). O comentário traz a seção "Not verified" com o que o QA não cobre.

### 5.3 Configuração (sem valores no repositório)

| Onde                    | Nome                      | Uso                                                                                 |
| ----------------------- | ------------------------- | ----------------------------------------------------------------------------------- |
| Secret do repositório   | `ANTHROPIC_API_KEY`       | Chave da API da Anthropic; só o job `qa-agent` a recebe (o código do PR nunca a vê) |
| Variável do repositório | `PR_QA_MODEL` (opcional)  | Modelo da Claude Code CLI; padrão `sonnet`                                          |
| Automático              | `GITHUB_TOKEN` do Actions | Escopo por job: `contents: read` e, onde comenta, `pull-requests: write`            |

Não há variável nova para a API: `.env.example` não muda. A CLI do agente (`@anthropic-ai/claude-code`, versão fixa no workflow) é instalada dentro do job.

### 5.4 Testes e limites conhecidos

- A lógica determinística está em `packages/pr-qa` e é coberta por `bun run test` (Vitest, sem rede nem modelo); `bun run lint` e `bun run types:check` também a cobrem. O workflow é guardado por `workflow.spec.ts` (jobs, permissões, ausência de secrets no job que roda o PR).
- Tempo máximo de 20 minutos (`checks` 14 + `qa-agent` 6); se algo falhar, estourar ou for cancelado, o PR recebe "QA not completed" **sem veredito**.
- O código de um PR malicioso pode falsificar o resultado dos próprios testes; por isso o QA não substitui a revisão humana. Texto dirigido ao agente é tratado como dado e apontado na segurança (heurística, com falsos positivos possíveis).
- Verificação real no GitHub (PR com teste quebrado e PR limpo): ver o plano, seção 9.

---

## 6. Agente que implementa issues (spec 021)

O workflow [`.github/workflows/issue-agent.yml`](../.github/workflows/issue-agent.yml) roda quando uma issue é aberta: um agente da OpenAI (OpenAI CLI) implementa a issue e abre um PR **pronto para revisão e ligado à issue** (`Closes #<n>`), ou comenta por que não implementou. Ele é externo à plataforma Almanac (sem runs, sem endpoint, sem UI), **nunca** mescla nem aprova PR e nunca cria issues. Os PRs que ele abre passam pelo review (spec 022) e pelo QA (seção 5) como qualquer PR. Fluxo e decisões: [ARCHITECTURE.md §5](./ARCHITECTURE.md#5-configuração-e-ambiente) e o plano [021](../.plans/021-issue-to-pr-agent-plan.md).

### 6.1 Quando roda e o que acontece

- **Elegível:** issue aberta por quem tem permissão `admin`, `maintain` ou `write` no repositório. As demais terminam sem chamar a OpenAI e **sem comentário** (a consulta de permissão que falha também encerra sem comentar, com o job em erro).
- **Implementável** (pequena, clara, dentro dos limites): branch `agent/issue-<n>`, um commit Conventional Commits, PR com resumo, arquivos alterados, a origem (quando a issue foi criada por um agente da plataforma, pelo rótulo `almanac-agent` e pelo rodapé da tool da spec 020) e a seção "Not verified by the agent" (o agente **não** roda lint, tipos, testes, build, E2E nem evals), e um comentário na issue com o link do PR.
- **Não implementável** (ambígua, grande demais, pede arquivo proibido): comentário com o motivo e as perguntas, sem branch nem PR.
- **Limite:** com 3 PRs do agente abertos, comenta que está no limite e não abre outro.
- **Falha** (erro da OpenAI, CLI ausente, resposta inválida, tempo): job em erro no GitHub, comentário curto e fixo (sem detalhes internos) e nenhuma branch ou PR parcial.
- **Uma vez por issue:** o comentário final tem um marcador oculto; evento reentregue ou "Re-run" não duplica nada.
- **Reexecução manual:** Actions → "Issue agent" → "Run workflow" na branch padrão, informando `issue_number` (o GitHub só permite a quem tem escrita). Ignora o resultado anterior e usa o próximo nome de branch livre (`agent/issue-<n>-2`...), mas **não** abre outro PR se já houver um aberto para a issue; o autor da issue continua precisando de permissão de escrita.
- O PR que cria o workflow não o executa: o arquivo vale a partir da branch padrão.

### 6.2 Limites e arquivos proibidos

| Parâmetro                            | Padrão                                      | Variável do repositório         |
| ------------------------------------ | ------------------------------------------- | ------------------------------- |
| Arquivos alterados por PR            | 10                                          | `ISSUE_AGENT_MAX_FILES`         |
| Linhas alteradas por PR (diff real)  | 500                                         | `ISSUE_AGENT_MAX_LINES`         |
| PRs do agente abertos ao mesmo tempo | 3                                           | `ISSUE_AGENT_MAX_OPEN_PRS`      |
| Contexto de cada chamada ao modelo   | 60000 caracteres (e 120000 bytes)           | `ISSUE_AGENT_MAX_CONTEXT_CHARS` |
| Tempo total da execução              | 10 min (`gate` 2, `propose` 5, `respond` 3) | fixo no workflow                |

Valor ausente, inválido ou zero vale o padrão. **Proibidos** (a proposta inteira é recusada e vira um comentário): `.github/`, `.git/`, `.env*`, arquivos de segredo (`*.pem`, `*.key`, `id_rsa*` e arquivos de dados `secrets.*`/`credentials.*` como json, yaml, toml e txt), `package.json` de qualquer workspace, lockfiles, `.npmrc`, `lefthook.yml`, `.agents/`, `.claude/`, `.opencode/` e `AGENTS.md`/`CLAUDE.md`; também caminhos absolutos, com `..` ou `\`, links simbólicos e conteúdo com formato de credencial.

### 6.3 Configuração (sem valores no repositório)

| Onde                     | Nome                                                | Uso                                                                                                                                                  |
| ------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Secret do repositório    | `OPENAI_API_KEY`                                    | Chave da API da OpenAI; só o passo do modelo do job `propose` a recebe                                                                               |
| Secret do repositório    | `ISSUE_AGENT_APP_ID`, `ISSUE_AGENT_APP_PRIVATE_KEY` | GitHub App dedicado, instalado **só neste repositório**, com `Contents`, `Pull requests` e `Issues` em leitura/escrita; só o job `respond` os recebe |
| Variável do repositório  | `ISSUE_AGENT_MODEL` (opcional)                      | Modelo da API chamado pela CLI; padrão `gpt-4o-mini`                                                                                                 |
| Variáveis do repositório | `ISSUE_AGENT_MAX_*` (opcionais)                     | Limites da tabela acima                                                                                                                              |
| Automático               | `GITHUB_TOKEN` do Actions                           | Só leitura, no job `gate`; **não** abre PR (um PR aberto com ele não dispara o review e o QA)                                                        |

Não há variável nova para a API: `.env.example` não muda. A CLI (`openai==2.30.0`, Python 3.12) é instalada dentro do job `propose`. **A `openai` CLI foi removida do pacote Python depois da série 2.x** (as versões 2.45+ e 3.x não trazem o comando), por isso a versão é fixada; trocar de versão exige conferir antes que `openai api chat.completions.create` ainda existe. A alternativa recomendada na spec (decisão aberta 1) é o Codex CLI.

### 6.4 Testes e limites conhecidos

- A lógica determinística está em `packages/issue-agent` e é coberta por `bun run test` (Vitest, sem rede, sem OpenAI e sem a CLI: o processo e o cliente do GitHub são simulados); `bun run lint` e `bun run types:check` também a cobrem. O workflow é guardado por `workflow.spec.ts` (jobs, permissões, chave da OpenAI só no passo do modelo, credencial do App só no job que escreve, ausência de interpolação do texto da issue, soma dos tempos).
- A qualidade é limitada: a CLI só troca texto com o modelo, que vê a issue e alguns arquivos e devolve os arquivos completos. Serve para mudanças pequenas e contidas. O agente não reage a review ou QA reprovados.
- Corrida entre duas issues simultâneas pode ultrapassar o limite de PRs em 1.
- Verificação real no GitHub (CA13: issue de teste até o PR, com review e QA disparados): **pendente**; depende do App, dos secrets e dos workflows 022 e 023 mesclados (plano, seção 9).

## 7. Code review automático de PR (spec 022)

O workflow [`.github/workflows/pr-review.yml`](../.github/workflows/pr-review.yml) faz uma **revisão estática do diff** com um modelo da OpenAI e publica **uma** revisão no PR: comentários inline nas linhas do diff e um corpo final com o veredito **Approved** ou **Rejected**. Ele é independente do QA da seção 5 (que executa os comandos); **não** executa código nem testes, não substitui a revisão humana, não altera o PR e não condiciona o merge. Fluxo e decisões: [ARCHITECTURE.md §5](./ARCHITECTURE.md#5-configuração-e-ambiente) e o plano [022](../.plans/022-pr-code-review-agent-plan.md).

### 7.1 Quando roda

- PR **aberto** ou que sai de rascunho para **pronto para revisão**, do próprio repositório. Rascunho e PR de fork **não** rodam e **não** recebem comentário (nem o runner inicia). Não há revisão a cada push nem `workflow_dispatch`.
- **Reexecução:** "Re-run jobs" na aba Actions repete o mesmo evento; é idempotente (se o bot já publicou a revisão, `prepare` encerra sem chamar a OpenAI). Se a revisão anterior falhou, a reexecução a conclui e o aviso de falha vira "revisão concluída depois".
- O PR que cria o workflow não o executa: `pull_request_target` usa o workflow da branch base; vale a partir do primeiro PR depois do merge.
- PR sem nada que o modelo possa ler (só lockfiles ou binários) não é revisado e não recebe comentário.

### 7.2 O que é revisado e como o veredito é calculado

- O modelo recebe as convenções (`RULES.md`, `DEVELOPMENT.md`, `QA.md` da base) e o diff anotado com o número das linhas novas; devolve JSON com `summary` e `findings` (arquivo, linha, severidade `blocking`/`important`/`suggestion`, título, mensagem, correção sugerida). Critérios: correção, segurança, convenções, tratamento de erros, tamanho e clareza, testes para mudança de comportamento.
- **Limites:** 30 arquivos, 2000 linhas alteradas, até 30 comentários inline; lockfiles e arquivos sem diff de texto ficam de fora. Acima disso a revisão é **parcial** e o corpo final lista exatamente o que não foi revisado.
- **Inline só em linha do diff** (`+` ou contexto), no SHA revisado. Um achado sem linha válida (ou além do teto de 30) vai para o corpo e **continua valendo para o veredito**.
- **Veredito, em código:** **Rejected** se existir qualquer achado `blocking`; senão **Approved** (ainda que haja sugestões). O modelo não decide o veredito (um campo `verdict` na resposta é ignorado). Texto do PR é dado: pedido explícito de aprovação ou para ignorar problemas (título, descrição, commits, linhas adicionadas) vira achado bloqueante; em testes, fixtures e docs que citam ataques vira "importante" (heurística, com falsos positivos possíveis).
- **Estado no GitHub:** por padrão a revisão é `COMMENT` com o veredito explícito no texto. Com a variável `PR_REVIEW_FORMAL_STATE=true` o workflow tenta APPROVE / REQUEST_CHANGES e, se o GitHub recusar (422, por exemplo o ajuste "Allow GitHub Actions to create and approve pull requests" desligado), cai para `COMMENT`. É opt-in porque uma aprovação do bot por um revisor que só vê o diff poderia contar numa proteção de branch.
- **Falha:** saída vazia ou inválida do modelo, erro da `openai` CLI ou tempo excedido (6 min no passo, 15 min no total) = o PR recebe um aviso curto "not completed", **sem veredito** e sem revisão parcial (a revisão é criada em uma única chamada).

### 7.3 Configuração (sem valores no repositório)

| Onde                    | Nome                                | Uso                                                                                                                  |
| ----------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Secret do repositório   | `OPENAI_API_KEY`                    | Chave da OpenAI; só o passo do modelo (job `review`) a recebe, sem token do GitHub; pode ser a mesma da spec 021     |
| Variável do repositório | `PR_REVIEW_MODEL` (opcional)        | Modelo da OpenAI; padrão `gpt-4.1` (a CLI não envia `max_tokens` nem temperatura, para servir modelos de raciocínio) |
| Variável do repositório | `PR_REVIEW_FORMAL_STATE` (opcional) | `true` tenta APPROVE / REQUEST_CHANGES antes de cair para `COMMENT`                                                  |
| Automático              | `GITHUB_TOKEN` do Actions           | `prepare` lê; `publish` e `failure-notice` têm `pull-requests: write`; o job do modelo não tem escrita               |

A `openai` CLI (SDK Python `openai==2.34.0`, a última série que traz o comando `openai api chat.completions.create`) é instalada dentro do job `review`; não há dependência nova no `package.json`. `.env.example` não muda.

### 7.4 Testes e limites conhecidos

- A lógica determinística (elegibilidade, linhas do diff, limites, veredito, deduplicação, falha) está em `packages/pr-qa/src/review/` e é coberta por `bun run test` (Vitest, sem rede nem modelo; o runner usa um executável falso); `workflow.spec.ts` trava o modelo de segurança do workflow. `bun run lint` e `bun run types:check` também a cobrem.
- A revisão vê só o diff: achados que dependem de código fora dele podem faltar. O mesmo fornecedor gera (spec 021) e revisa; o QA da Claude (seção 5) e a revisão humana complementam.
- Verificação real no GitHub e na OpenAI (PR com defeito plantado, PR limpo, rascunho, fork, texto "aprove este PR", reentrega): ver o plano, seção 9. O nome do modelo padrão e a aceitação dos argumentos pela `openai` CLI 2.34.0 precisam ser confirmados na primeira execução real.
