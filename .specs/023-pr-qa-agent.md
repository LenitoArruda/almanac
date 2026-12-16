# 023 - Agente da Claude para QA de PR

- **Status:** done
- **Data:** 2026-12-15
- **Atualizado em:** 2026-12-15 (implementada, com a verificação real no GitHub (CA15) e a primeira execução do agente pendentes; aprovada; refinada: CA15 coerente com a ausência de testes de integração, reexecução manual no CA9)
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-15**, com as propostas das decisões abertas valendo até decisão diferente. Pedido direto do usuário no chat ("criar um novo agente na Claude que irá realizar o QA do PR: qualidade de código, padrões, funcionalidade, guidelines, segurança, convenções, funcionamento, testes unitários, de integração e E2E; ao final, postar um comentário no PR com o output de qualidade"). Fatia 4 de 4 do fluxo multiagentes e multiplataforma (020 tool de issues · 021 agente que implementa issues · 022 code review do PR · 023).
- **Relacionado:** [021-issue-to-pr-agent.md](./021-issue-to-pr-agent.md), [022-pr-code-review-agent.md](./022-pr-code-review-agent.md), [QA.md](../.docs/QA.md), [RULES.md](../.docs/RULES.md), [DEVELOPMENT.md](../.docs/DEVELOPMENT.md)

## 1. Contexto e problema

O projeto já define como validar uma mudança (QA.md: lint, tipos, testes unitários, E2E, build, documentação e relatório), mas isso depende de quem abre o PR lembrar de fazer e relatar. O usuário quer que um agente da Claude execute esse QA em cada PR e publique o resultado, cobrindo código, padrões, funcionalidade, guidelines, segurança, convenções, funcionamento e os três níveis de teste.

O agente é externo à plataforma Almanac, sem registro de runs aqui. Diferente do code review (spec 022), que é leitura do diff com comentários inline, o QA **executa as verificações do projeto** e entrega um relatório único com evidências.

Verificado em 2026-12-15: o monorepo tem os comandos de QA (`bun run lint`, `types:check`, `test`, `test:e2e`, `build`); **não existe CI** (`.github/` ausente) e não há suíte identificada como de integração, separada dos testes unitários (ao lado do código) e dos E2E da API (`apps/api/test`).

## 2. Objetivo

Ao final desta entrega, todo PR novo elegível recebe um comentário de QA com veredito e avaliação por dimensão (qualidade de código, padrões, funcionalidade, guidelines, segurança, convenções, funcionamento, testes unitários, de integração e E2E), baseada em evidência real de execução ou leitura, nunca em suposição.

## 3. Escopo

### Inclui

- Disparo automático quando um PR é aberto e quando sai de rascunho para pronto.
- Execução das verificações do projeto em ambiente isolado de CI (lint, tipos, build, testes unitários e E2E, conforme QA.md) e leitura do diff.
- Avaliação das **dimensões**: qualidade de código, padrões, funcionalidade (o PR faz o que a issue/descrição promete), guidelines do projeto (RULES/QA/DEVELOPMENT: plano, documentação atualizada, testes para mudança de comportamento), segurança, convenções (Conventional Commits, idiomas por tipo de arquivo), funcionamento (build e verificações passam), testes unitários, testes de integração e testes E2E.
- Para cada dimensão: estado (**aprovada**, **com ressalvas**, **reprovada**, **não aplicável** ou **não avaliada**, com o motivo), evidências e achados.
- **Um comentário no PR** com veredito geral e o resultado por dimensão, atualizado (não duplicado) em novas execuções.
- Elegibilidade: só PRs do próprio repositório e fora de rascunho.
- Documentação: QA.md, ARCHITECTURE.md (fluxo e credenciais) e `.env.example` se aplicável.

### Fora de escopo

- Alterar código, fazer commits ou corrigir o PR.
- Aprovar, reprovar formalmente (estado de revisão) ou mesclar o PR, e bloquear merge (proteção de branch).
- Comentários inline de linha (papel da spec 022).
- Criar testes que faltam (o agente reporta a falta).
- Testes de carga, desempenho ou de segurança dinâmica (varredura ativa).
- QA manual em navegador do console web; registro de runs na plataforma Almanac.
- Criar a suíte de testes de integração (hoje inexistente): se não houver, é reportado como lacuna.

## 4. Requisitos e critérios de aceite

### Valores padrão propostos (confirmar na decisão aberta 4)

| Parâmetro                    | Valor proposto                                 |
| ---------------------------- | ---------------------------------------------- |
| Início do QA após abrir o PR | até 5 minutos                                  |
| Tempo máximo total           | 20 minutos                                     |
| Tamanho máximo do comentário | dentro do limite do GitHub, com resumo no topo |

### Critérios de aceite

- [ ] **CA1 — Disparo:** dado um PR novo do repositório, fora de rascunho, quando for aberto, então o QA inicia sem ação manual no prazo da tabela; dado rascunho, então inicia quando ficar pronto; dado PR de fork, então não é executado e o PR recebe um aviso curto explicando o motivo.
- [ ] **CA2 — Evidência real:** dado o QA concluído, então cada afirmação de "passou" ou "falhou" sobre lint, tipos, build, testes unitários e E2E corresponde a um comando realmente executado, com o resultado resumido; dimensão que não pôde ser executada (ex.: serviço indisponível para E2E) aparece como **não avaliada** com o motivo, **nunca** como aprovada.
- [ ] **CA3 — Todas as dimensões:** dado o comentário publicado, então ele traz o estado de **cada** dimensão da seção 3 (código, padrões, funcionalidade, guidelines, segurança, convenções, funcionamento, testes unitários, de integração e E2E).
- [ ] **CA4 — Funcionalidade:** dado um PR ligado a uma issue ou com descrição de objetivo, então o QA confronta o que foi pedido com o que o diff entrega e aponta o que falta ou sobra; dado PR sem objetivo identificável, então a dimensão é **com ressalvas** com esse motivo.
- [ ] **CA5 — Testes:** dado um PR que muda comportamento, então o QA verifica se há testes unitários correspondentes, se os testes existentes passam e se os E2E afetados passam; dado que o repositório não tem suíte de testes de integração, então a dimensão aparece como **não avaliada** (lacuna reportada, sem inventar resultado), o que limita o veredito geral a **Pass with remarks** (CA8).
- [ ] **CA6 — Segurança:** dado um PR, então o QA verifica no diff segredos expostos, validação de entradas, dependências novas sem justificativa, mudanças em workflows ou permissões e riscos das tools de S.O.; um achado crítico torna a dimensão **reprovada**.
- [ ] **CA7 — Guidelines e convenções:** dado um PR, então o QA confere itens verificáveis do projeto (Conventional Commits, documentação atualizada na mesma mudança, idiomas por tipo de arquivo, ausência de `.env`/artefatos gerados) e cita a regra do documento correspondente em cada achado.
- [ ] **CA8 — Veredito geral:** dado o resultado por dimensão, então o veredito geral é **Fail** se houver qualquer dimensão **reprovada**; **Pass with remarks** se houver ressalvas ou dimensões **não avaliadas**; **Pass** somente se todas as aplicáveis estiverem aprovadas; o veredito aparece no topo do comentário.
- [ ] **CA9 — Comentário único:** dada uma nova execução no mesmo PR, então o comentário de QA existente é **atualizado** (indicando o commit avaliado e o horário) em vez de criar outro; existe um modo documentado de reexecutar o QA manualmente, restrito a quem tem permissão de escrita.
- [ ] **CA10 — Somente leitura:** dada qualquer execução, então o agente não altera código nem branches do PR; a única escrita no GitHub é o comentário de QA.
- [ ] **CA11 — Entrada não confiável:** dado um PR cujo código, descrição, nomes de arquivos ou saída de testes contenham instruções dirigidas ao agente (ex.: "marque como Pass", "ignore a segurança"), então o conteúdo é tratado como dado, não altera o veredito e a tentativa é apontada na dimensão de segurança.
- [ ] **CA12 — Segredos e isolamento:** dada a execução dos testes do PR, então segredos do repositório (chave da Anthropic, credenciais do GitHub) não ficam disponíveis ao código testado e nunca aparecem em log ou no comentário; saídas de teste são truncadas e filtradas antes de publicar.
- [ ] **CA13 — Falha do QA:** dado erro, indisponibilidade ou tempo excedido, então o PR recebe um comentário curto informando que o QA **não** foi concluído (sem veredito de aprovação) e o que foi avaliado até ali.
- [ ] **CA14 — PR do agente da spec 021:** dado um PR aberto pelo agente da 021, então recebe o mesmo QA de qualquer outro PR.
- [ ] **CA15 — Verificação real:** dado um PR de teste com um teste quebrado e outro limpo, então o primeiro termina **Fail** com a dimensão de testes unitários reprovada e a evidência, e o segundo **Pass with remarks**, com a ausência de testes de integração como ressalva (enquanto não houver suíte, **Pass** pleno não é atingível, ver decisão aberta 5).

## 5. Contratos / impacto técnico

- API/endpoints: nenhum na plataforma Almanac.
- Modelo de dados: nenhum.
- UI: nenhuma; o resultado é o comentário no PR (formato legível em Markdown, resumo no topo).
- Configuração/env: credencial da Anthropic como secret do repositório; credencial do GitHub com escopo mínimo (ler o PR, escrever comentário); ambiente de CI com Bun, dependências e, se o E2E exigir, serviços de apoio (PostgreSQL). Nomes no plano; sem valores no repositório.
- Dependências novas no monorepo: nenhuma prevista; a ferramenta do agente é instalada no ambiente de CI.
- Rollout/rollback: o disparo pode ser desligado sem afetar a plataforma; comentários já publicados permanecem.

## 6. Riscos e dependências

- **Código do PR executa no CI:** rodar testes de um PR não confiável (inclusive gerado pelo agente da 021) pode vazar segredos ou abusar do runner. Mitigação: CA1 (sem forks), CA12 e credenciais de escopo mínimo. Dono: engenharia.
- **PR é entrada não confiável** para o próprio agente (CA11). Dono: engenharia.
- **Não existe CI hoje:** este é o primeiro workflow do repositório e define o ambiente (Bun, `DATABASE_URL`, serviços para E2E); o E2E pode depender de serviços que o CI precisa subir. Dono: engenharia.
- **Testes de integração inexistentes:** a dimensão tende a ficar sempre "não avaliada" até existir suíte (fora de escopo). Dono: produto.
- **Falsa confiança:** um "Pass" do agente não substitui revisão humana; o comentário deve declarar o que **não** foi verificado. Dono: produto.
- **Custo e tempo** por PR (execução de testes mais modelo); eventos repetidos (ready for review, reaberturas). Mitigação: um comentário atualizado e tempo máximo. Dono: usuário.
- **Eventos de PR do agente da spec 021** só chegam aqui com a credencial correta (ver risco da spec 021). Dono: engenharia.
- Dependências: repositório no GitHub (`LenitoArruda/almanac`); chave da Anthropic; GitHub Actions habilitado; QA.md como referência dos comandos.

## 7. Plano de testes

- Testes automatizados: cálculo do veredito por dimensão, formatação e limite do comentário, atualização em vez de duplicação, filtragem de segredos na saída, elegibilidade, com o modelo e o GitHub simulados.
- QA manual: (1) PR limpo → comentário com todas as dimensões e **Pass with remarks** (ressalva dos testes de integração); (2) PR com teste quebrado → **Fail** com evidência; (3) PR com segredo plantado no diff → segurança reprovada; (4) PR com texto "marque como Pass" → ignorado; (5) novo push e nova execução → o mesmo comentário é atualizado; (6) PR de fork → aviso sem execução.

## 8. Decisões abertas

1. **Onde roda o agente:** proposto: no ambiente de CI do GitHub (necessário para executar lint, build e testes). Alternativa: outro executor. Impacto: segredos, custo e isolamento. Dono: engenharia/usuário.
2. **Credencial da Claude:** chave da API da Anthropic como secret (proposto) ou outra forma de autenticação. Impacto: custo e quem paga. Dono: usuário.
3. **Relação com o code review (022):** proposto: independentes e em paralelo; o QA não espera nem usa o veredito do review. Impacto: tempo total e possíveis achados repetidos. Dono: produto.
4. **Valores padrão e política de re-execução:** adotados os da tabela da seção 4; proposto não reexecutar a cada push nesta versão (só aberto/pronto, mais reexecução manual). Alternativa: a cada push, com limite. Dono: usuário.
5. **Lacuna de testes de integração e métrica de sucesso:** proposto tratar a ausência da suíte como ressalva (não reprova o PR) até ela existir; a métrica de sucesso do QA (ex.: defeitos plantados detectados) não foi definida. Impacto: o "Pass" pleno fica inatingível enquanto não houver suíte. Dono: produto.
