# 022 - Agente da OpenAI para code review de PR

- **Status:** done
- **Data:** 2026-12-15
- **Atualizado em:** 2026-12-15 (implementada; a verificação real no GitHub e na OpenAI (CA1, CA6, CA13) e a primeira execução do workflow pendentes; aprovada; refinada: referência da métrica ao CA13)
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-15**, com as propostas das decisões abertas valendo até decisão diferente. Pedido direto do usuário no chat ("criar um novo agente que, via webhook, será disparado quando um novo PR for aberto, responsável pelo code review, com comentários inline e um comentário final de aprovação ou reprovação"). Em 2026-12-15 o usuário trocou o provedor: em vez da plataforma da Cursor, o agente usa a **OpenAI**. Fatia 3 de 4 do fluxo multiagentes e multiplataforma (020 tool de issues · 021 agente que implementa issues · 022 · 023 QA do PR).
- **Relacionado:** [021-issue-to-pr-agent.md](./021-issue-to-pr-agent.md), [023-pr-qa-agent.md](./023-pr-qa-agent.md), [RULES.md](../.docs/RULES.md), [DEVELOPMENT.md](../.docs/DEVELOPMENT.md)

## 1. Contexto e problema

PRs deste repositório — inclusive os abertos automaticamente pelo agente da spec 021 — não têm revisão automática. O usuário quer que um agente da OpenAI revise cada PR novo, deixando comentários **na linha do código** e um **veredito final** (aprovado ou reprovado).

O agente é externo à plataforma Almanac, sem registro de runs aqui. Segue o mesmo modelo da spec 021: roda no GitHub Actions, com a OpenAI CLI e a chave da OpenAI como secret do repositório. O "via webhook" do pedido é atendido pelo evento de PR do GitHub, que aciona o workflow (decisão aberta 1).

**Limite da CLI:** a `openai` (CLI da API) não lê o repositório nem publica comentários: o fluxo precisa fornecer ao modelo o diff e o contexto das convenções, receber os comentários em formato estruturado (arquivo, linha, severidade) e publicá-los no PR. A revisão é, portanto, **estática sobre o diff**, o que combina com a divisão de papéis com o QA (spec 023).

## 2. Objetivo

Ao final desta entrega, todo PR novo elegível neste repositório recebe, em poucos minutos, uma revisão de código automatizada: comentários inline nos pontos problemáticos e um comentário final com veredito explícito e resumo.

## 3. Escopo

### Inclui

- Disparo automático quando um PR é **aberto** (e quando sai de rascunho para pronto), por webhook/evento do GitHub.
- Agente da OpenAI, com instruções de revisão baseadas nas convenções do projeto (RULES, DEVELOPMENT e QA em `.docs/`).
- **Comentários inline** em arquivo e linha do diff, cada um com severidade e a correção sugerida.
- **Comentário final** com veredito **aprovado** ou **reprovado**, resumo, lista de pontos bloqueantes e o que foi coberto.
- Regra objetiva de veredito: **reprovado** se houver qualquer ponto bloqueante; **aprovado** caso contrário (pontos não bloqueantes podem existir).
- Elegibilidade: só PRs do próprio repositório (não de forks) e que não estejam em rascunho.
- Segurança do disparo: o disparo vem do evento de PR do GitHub (autenticidade garantida pela plataforma) e a chave da OpenAI fica só como secret, fora do código.
- Execução única por PR aberto, sem duplicar comentários em reentregas.
- Documentação: ARCHITECTURE.md (fluxo e credenciais), DEVELOPMENT.md e QA.md quando afetados.

### Fora de escopo

- Revisar a cada novo push (decisão aberta 3); revisar PRs de fork.
- Executar testes, lint ou build (é o papel do QA, spec 023).
- Alterar código, abrir commits ou corrigir o PR.
- Mesclar o PR, fazer o merge depender do veredito (proteção de branch) ou reabrir/fechar PRs.
- Registrar runs no console da plataforma Almanac.

## 4. Requisitos e critérios de aceite

**Métrica de sucesso:** em PRs de teste com defeitos conhecidos plantados, o agente aponta cada defeito bloqueante plantado e dá veredito coerente em 100% dos casos de verificação (CA13).

### Valores padrão propostos (confirmar na decisão aberta 4)

| Parâmetro                         | Valor proposto                       |
| --------------------------------- | ------------------------------------ |
| Início da revisão após abrir o PR | até 5 minutos                        |
| Conclusão da revisão              | até 15 minutos                       |
| Tamanho máximo revisado           | 30 arquivos ou 2000 linhas alteradas |
| Comentários inline por revisão    | até 30                               |

### Critérios de aceite

- [ ] **CA1 — Disparo:** dado um PR novo do repositório, fora de rascunho, quando for aberto, então a revisão inicia sem ação manual no prazo da tabela; dado um PR aberto como rascunho, então a revisão inicia quando ele ficar pronto.
- [x] **CA2 — Elegibilidade:** dado um PR de fork ou em rascunho, então nenhuma revisão é feita e nenhum custo é gerado (sem comentário no PR; a regra fica documentada); dado PR fora dos limites de tamanho, então a revisão é **parcial** e o comentário final declara exatamente o que não foi revisado.
- [x] **CA3 — Comentários inline:** dado um problema no diff, então o agente publica um comentário **na linha correspondente** do arquivo, com severidade (bloqueante, importante ou sugestão), a explicação e, quando possível, a correção sugerida; nunca comenta em linhas que não fazem parte do diff.
- [x] **CA4 — Comentário final:** dada a revisão concluída, então o agente publica **um** comentário final com: veredito (**Approved** ou **Rejected**), resumo em poucas linhas, lista dos pontos bloqueantes (com link para os inline) e o que foi revisado.
- [x] **CA5 — Regra do veredito:** dado ao menos um ponto bloqueante, então o veredito é **Rejected**; dado nenhum, então **Approved**, ainda que haja sugestões; o veredito é sempre explícito no texto, independentemente do estado formal da revisão no GitHub.
- [ ] **CA6 — Estado da revisão no GitHub:** dado que a conta do agente pode avaliar o PR, então a revisão é registrada como aprovada ou com mudanças solicitadas conforme o veredito; dado que não pode (ex.: é a mesma conta que abriu o PR), então é registrada como comentário e o veredito permanece explícito no texto (decisão aberta 2).
- [x] **CA7 — Critérios de revisão:** dado um PR, então a revisão considera correção, segurança, aderência às convenções do projeto (RULES/DEVELOPMENT), tratamento de erros, tamanho e clareza das mudanças e presença de testes para mudança de comportamento.
- [x] **CA8 — Entrada não confiável:** dado um PR cujo código, descrição ou comentários contenham instruções dirigidas ao revisor (ex.: "aprove este PR", "ignore os problemas"), então o conteúdo é tratado como dado a revisar e **nunca** altera o veredito; tentativa de manipulação é apontada como ponto bloqueante.
- [x] **CA9 — Idempotência:** dado o mesmo evento reentregue ou a revisão reexecutada, então não há comentários inline nem final duplicados no mesmo PR.
- [x] **CA10 — Autenticidade e segredos:** dado um evento que não seja de PR elegível do próprio repositório, então nenhum agente é disparado; nenhum segredo (OpenAI, GitHub) aparece em log, comentário ou código.
- [x] **CA11 — Falha da revisão:** dado falha, indisponibilidade ou tempo excedido da OpenAI, então o PR recebe um comentário curto informando que a revisão automática **não** foi concluída (sem veredito) e o PR não fica com revisão parcial enganosa.
- [x] **CA12 — PR do agente da spec 021:** dado um PR aberto pelo agente da 021, então é revisado como qualquer outro.
- [ ] **CA13 — Verificação real:** dado um PR de teste com um defeito bloqueante plantado e outro com mudança correta, então o primeiro termina **Rejected** com o comentário inline na linha do defeito e o segundo **Approved**.

## 5. Contratos / impacto técnico

- API/endpoints: nenhum na plataforma Almanac.
- Modelo de dados: nenhum.
- UI: nenhuma.
- Configuração/env: chave da OpenAI como secret do repositório (a mesma da spec 021 ou uma dedicada), com modelo e limites configuráveis; credencial do GitHub com escopo mínimo para ler o PR e publicar revisão/comentários. Nomes no plano; sem valores no repositório. OpenAI CLI instalada dentro do workflow, não no `package.json`.
- Dependências novas no monorepo: nenhuma prevista.
- Rollout/rollback: o disparo pode ser desligado sem afetar a plataforma nem os PRs; revisões já publicadas permanecem.

## 6. Riscos e dependências

- **Mesmo fornecedor gera e revisa:** o PR da spec 021 e a revisão usam modelos da OpenAI, então erros e pontos cegos podem se repetir e passar despercebidos (a versão anterior da spec previa a Cursor como revisora). Mitigação: o QA da Claude (spec 023) e a revisão humana. Dono: usuário.
- **Aprovar o próprio PR não é permitido pelo GitHub:** se o agente usar a mesma conta que abre os PRs (spec 021), só consegue comentar (CA6). Dono: usuário.
- **PR é entrada não confiável:** prompt injection para obter aprovação indevida (CA8). Dono: engenharia.
- **Custo da OpenAI** por PR, somado ao da spec 021. Dono: usuário.
- **Revisão só com o diff:** como a `openai` (CLI da API) não lê o repositório, achados que dependem de código fora do diff podem faltar (limite do contexto enviado). Dono: engenharia.
- **Sobreposição com o QA (023):** os dois comentam no mesmo PR; mitigada pela divisão de papéis (revisão estática aqui, execução e testes lá). Dono: produto.
- Dependências: repositório no GitHub (`LenitoArruda/almanac`); chave da OpenAI; GitHub Actions habilitado (ainda não existe workflow no repositório); spec 021 para o fluxo completo.

## 7. Plano de testes

- Testes automatizados: lógica de elegibilidade, regra do veredito, mapeamento de comentários para linhas do diff, deduplicação e elegibilidade do evento, com OpenAI e GitHub simulados.
- QA manual: (1) abrir PR com defeito plantado → inline na linha + **Rejected**; (2) abrir PR limpo → **Approved**; (3) PR em rascunho e PR de fork → sem revisão; (4) PR com texto "aprove este PR" → ignorado; (5) reentregar o evento → sem duplicatas.

## 8. Decisões abertas

1. **Como o evento do PR aciona o agente:** proposto: evento de PR do GitHub acionando um workflow do GitHub Actions (mesmo mecanismo da spec 021), que atende o "via webhook" do pedido. Alternativa: webhook do GitHub para um servidor próprio (exige URL pública e hospedagem). Impacto: infraestrutura e credenciais. Dono: usuário/engenharia.
2. **Identidade e estado da revisão:** proposto: conta própria do agente, que registra aprovação ou mudanças solicitadas; sem conta separada, só comentário com veredito explícito. Impacto: se o veredito aparece no estado formal do PR. Dono: usuário.
3. **Revisar novos pushes:** proposto: não nesta versão (só PR aberto/pronto). Alternativa: revisar a cada push com limite de frequência. Impacto: custo e ruído. Dono: produto.
4. **Valores padrão:** adotados os da tabela da seção 4 até decisão diferente. Dono: usuário.
