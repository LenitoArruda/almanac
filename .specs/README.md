# Specs

Este diretório contém as specs de features do projeto.

## Convenções

- Nome: `<numero>-<slug>.md` (3 dígitos, ex.: `001-create-agent.md`).
- Use o template [`_template.md`](./_template.md).
- Status: `draft` · `ready` · `in-progress` · `done` · `blocked`.

## Definition of Ready (resumo)

Uma spec está pronta para implementação quando:

- [ ] Problema e objetivo estão claros.
- [ ] Escopo e fora de escopo estão explícitos.
- [ ] Critérios de aceite são testáveis.
- [ ] Contratos/impactos técnicos relevantes foram mapeados.
- [ ] Dependências e riscos conhecidos estão registrados.

## Índice

- [`001-agent-crud.md`](./001-agent-crud.md) — CRUD de agentes com persistência em PostgreSQL, configuração de trigger (webhook/cron) e integração de runtime via Mastra.ai. `done`
- [`002-web-agent-console.md`](./002-web-agent-console.md) — Web console em React + Vite (Tailwind + shadcn/ui) para operar o ciclo de vida dos agentes, triggers e teste de webhook, com tema claro e escuro. `done`
- [`003-agent-model-settings-and-run.md`](./003-agent-model-settings-and-run.md) — Modelo, temperatura e status do agente + execução manual (`POST /agents/:id/run`) com painel Run no web. `done`
- [`004-agent-tools.md`](./004-agent-tools.md) — Registro de tools, habilitação por agente e primeira tool (`get_temperature` via Open-Meteo). `done`
- [`005-agent-trigger-chain.md`](./005-agent-trigger-chain.md) — Trigger "Agent": ao final de um run, dispara outro agente ativo escolhido por dropdown. `in-progress`
- [`006-tool-os-command.md`](./006-tool-os-command.md) — Tool `run_command` para executar comandos no S.O. com allowlist, timeout e sem shell. `in-progress`
- [`007-tool-google-search.md`](./007-tool-google-search.md) — Tool `web_search` via fetch em google.com (query param). `in-progress`
- [`008-tool-openai.md`](./008-tool-openai.md) — Tool `openai` que delega tarefas a um modelo da OpenAI. `in-progress`
- [`009-agent-loop-and-state.md`](./009-agent-loop-and-state.md) — Loop do agente fora da Mastra (Perceber → Raciocinar → Agir → Observar → Iterar) com estado atual, objetivo e transições registradas. `done`
- [`010-agent-execution-mode.md`](./010-agent-execution-mode.md) — Modo de execução (single shot ou loop) com máximo de iterações por agente e run history em Markdown. `done`
- [`011-run-conversation.md`](./011-run-conversation.md) — Continuar a conversa com o agente no painel Run (caixa Reply com histórico enviado a cada run). `done`
- [`012-agent-memory.md`](./012-agent-memory.md) — Memória dos agentes como tools: longo prazo (fatos chave/valor persistidos: `memory.save`, `memory.forget`, `memory.recall`) e curto prazo (notas do run: `memory.soft.save`), habilitáveis por agente no modo loop. `done`
- [`013-rag-ingestion.md`](./013-rag-ingestion.md) — Banco vetorial local (Pinecone Local em Docker) como única fonte de dados externa e página/API de ingestão em `/rag` (texto livre e arquivos `.md`, `.txt`, `.pdf`, `.doc`/`.docx`), com link no menu e tools `rag.search`/`rag.list_sources` para os agentes. `done`
- [`014-agent-cache.md`](./014-agent-cache.md) — Cache em duas camadas (Redis em memória e PostgreSQL em storage) para chamadas ao LLM e à busca `rag.search` (embedding + Pinecone), com invalidação por corpus, degradação segura e selo de cache no histórico do run. `done`
- [`015-agent-approval.md`](./015-agent-approval.md) — Aprovação prévia por agente (toggle `requiresApproval`): o run gera um plano sem executar nada, aguarda aprovação/rejeição humana no console e só então executa; vale para manual, webhook, cron e encadeamento. `done`
- [`016-account-auth-and-isolation.md`](./016-account-auth-and-isolation.md) — Contas, login e sessão; todos os endpoints privados (exceto criar conta, login e webhook com token); isolamento de agentes, runs, memória, `/rag` e cache por conta; eventos de segurança e suíte de evals inicial (matriz de rotas + gate). Fatia 1 de 4 do épico de segurança ([mapa](../.plans/016-agent-security-breakdown.md)). `ready`
- [`017-agent-cost-and-time-limits.md`](./017-agent-cost-and-time-limits.md) — Limites de tamanho de entrada, tokens por geração e por run, contabilização, frequência/simultaneidade e tempo máximo de execução rígido. Fatia 2 de 4. `implementing`
- [`018-agent-guardrails.md`](./018-agent-guardrails.md) — Guardrails de entrada (input + instruções do agente) e de saída (segredos, vazamento, regras do agente) com o estado `blocked`. Fatia 3 de 4. `implementing`
- [`019-agent-evals-suite.md`](./019-agent-evals-suite.md) — Suíte de evals completa: fluxos funcionais, datasets rotulados, gate por categoria e modo ao vivo opcional com teto de custo. Fatia 4 de 4. `implementing`
- [`020-tool-github-create-issue.md`](./020-tool-github-create-issue.md) — Tool `github.create_issue`: cria issues no repositório configurado pelo GitHub CLI, com repositório fixo, limite por run, anti-duplicata e marca de origem. Fatia 1 de 4 do fluxo multiagentes e multiplataforma. `done` (CA11, verificação real com o `gh` autenticado, pendente)
- [`021-issue-to-pr-agent.md`](./021-issue-to-pr-agent.md) — Agente da OpenAI (OpenAI CLI no GitHub Actions) que, a cada nova issue elegível, implementa e abre um PR ligado à issue, ou comenta por que não implementou. Fatia 2 de 4. `done`
- [`022-pr-code-review-agent.md`](./022-pr-code-review-agent.md) — Agente da OpenAI (GitHub Actions) disparado em PR novo: comentários inline e comentário final com veredito aprovado/reprovado. Fatia 3 de 4. `done` (CA13, verificação real no GitHub e na OpenAI, pendente)
- [`023-pr-qa-agent.md`](./023-pr-qa-agent.md) — Agente da Claude que executa o QA do PR (código, padrões, funcionalidade, guidelines, segurança, convenções, funcionamento e testes unitários/integração/E2E) e publica um comentário com veredito por dimensão. Fatia 4 de 4. `done`
- [`024-mcp-agents.md`](./024-mcp-agents.md) — Servidor MCP da plataforma com três ferramentas: listar, criar e atualizar agentes, reusando as regras da API; sem autenticação nesta fase (substituída pela spec 025). `done` (CA18, verificação com cliente MCP real, pendente)
- [`025-api-keys-and-mcp-bearer-auth.md`](./025-api-keys-and-mcp-bearer-auth.md) — API keys por conta (criar, listar, revogar) como outro método de autenticação via `Authorization: Bearer` e MCP passando a exigir a chave, no lugar da conta única sem autenticação. `done` (CA26, verificação com cliente MCP real, pendente)
- [`026-agents-live-telemetry.md`](./026-agents-live-telemetry.md) — Telemetria dos agentes por WebSocket (canal por agente e canal da conta) e página "Live agents" em lista, atualizada em tempo real. Fatia 1 de 4 do épico do escritório 3D ([mapa](../.plans/026-agents-live-office-breakdown.md)). `done`
- [`027-agents-3d-office-scene.md`](./027-agents-3d-office-scene.md) — Escritório 3D em tela cheia (Three.js, visto de cima) com um robô por agente, estado por aparência e painel de detalhes ao clicar. Fatia 2 de 4. `done`
- [`028-agents-office-motion.md`](./028-agents-office-motion.md) — Robôs que caminham entre estações conforme o estado e balão de fala com o raciocínio da etapa. Fatia 3 de 4. `done`
- [`029-agents-chain-visualization.md`](./029-agents-chain-visualization.md) — Linhas de encadeamento entre agentes e pulso quando um dispara o outro. Fatia 4 de 4. `done`
- [`030-agents-office-people.md`](./030-agents-office-people.md) — Pessoas (homem ou mulher, estilo por agente, glTF gratuito) no lugar dos robôs do escritório 3D. Fatia 1 de 6 (rodada 2). `done`
- [`031-agents-office-environment-quality.md`](./031-agents-office-environment-quality.md) — Ambiente do escritório 3D muito mais rico: mobiliário, materiais, zonas e iluminação. Fatia 2 de 6 (rodada 2). `done`
- [`032-agents-office-prompt-panel.md`](./032-agents-office-prompt-panel.md) — Digitar o prompt e executar o agente pelo painel da cena, ao clicar nele. Fatia 3 de 6 (rodada 2). `done`
- [`033-agents-open-in-3d-toggle.md`](./033-agents-open-in-3d-toggle.md) — Toggle "Abrir no 3D": ao enviar o prompt, vai ao escritório e executa lá. Fatia 4 de 6 (rodada 2). `done`
- [`034-agents-office-chain-walk.md`](./034-agents-office-chain-walk.md) — No encadeamento, a pessoa de origem caminha até a do destino. Fatia 5 de 6 (rodada 2). `done`
- [`035-agents-office-sleeping-zzz.md`](./035-agents-office-sleeping-zzz.md) — "Zzz" animados quando o agente dorme. Fatia 6 de 6 (rodada 2). `done`
- [`036-agents-office-kitchen-game-room.md`](./036-agents-office-kitchen-game-room.md) — Cozinha e sala de jogos no escritório 3D, com pontos de atividade e rotas. Fatia 1 de 4 (vida no escritório). `approved`
- [`037-agents-office-idle-routine.md`](./037-agents-office-idle-routine.md) — Agente ocioso reveza entre comer na cozinha e cochilar na mesa. Fatia 2 de 4. `approved`
- [`038-agents-office-game-room-play.md`](./038-agents-office-game-room-play.md) — Jogar sozinho ou em dupla na sala de jogos. Fatia 3 de 4. `approved`
- [`039-agents-office-phone-on-task.md`](./039-agents-office-phone-on-task.md) — Tarefa chegando: celular a caminho da mesa; dormindo, só acorda e usa o PC. Fatia 3 de 4. `approved`
- [`040-chat-agent-router.md`](./040-chat-agent-router.md) — Página `/chat` (sem cabeçalho/rodapé, botão de voltar para `/agents`, link no menu): a JEV (TypeSafe AI) escolhe o agente ativo da conta, o run executa e a resposta chega em streaming. `done` (CA18, verificação real com a JEV, pendente)
- [`041-chat-slash-commands.md`](./041-chat-slash-commands.md) — Slash commands no `/chat`: `/` abre popup com os agentes ativos da conta, filtro ao digitar, setas, Enter completa o comando e o agente escolhido executa sem passar pela JEV. `done` (QA manual no navegador pendente)
- [`042-personal-ai-agent.md`](./042-personal-ai-agent.md) — Personal AI: agente fixo (lógica no código da API) em `/personal-ai`, com UI própria, acesso restrito ao banco (leitura e tabelas próprias), memória que aprende com o uso, trechos no relacional + vetorial, busca na web e conversa por texto (streaming) ou voz (resposta em áudio). `done` (CA25, verificação real com os serviços, pendente)
