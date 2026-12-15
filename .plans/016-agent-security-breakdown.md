# Breakdown — Segurança dos agentes (contas, limites, guardrails e evals)

> **Prompt original:** "Precisamos implementar melhores práticas de segurança em nossos agentes": guardrails de entrada (input do run + instruções do agente) e de saída (instruções do agente e a saída em si); autenticação (só contas válidas, todos os endpoints privados exceto criar conta e login); constraints de tokens e tamanho de entrada para evitar cobranças indevidas; verificar o limite máximo de execução (timeout atual); evals ao final para garantir funcionalidade e segurança de forma automatizada.
> **Criado em:** 2026-12-15
> **Status:** draft
> **Primeira spec:** `.specs/016-account-auth-and-isolation.md`

## 1. Resultado do épico

Só contas válidas usam a plataforma e cada conta opera apenas os próprios agentes; todo run tem entrada e saída verificadas por guardrails, custo e tempo limitados e observáveis; e uma suíte de evals automatizada prova, a cada mudança, a segurança e a funcionalidade dos fluxos principais.

## 2. Fora do épico

- Login social/SSO, 2FA, verificação de e-mail, recuperação/troca de senha, exclusão de conta.
- Papéis e permissões além da propriedade (admin, equipe, compartilhamento, convites).
- Quota diária/mensal de tokens por conta, billing e painel de custos.
- Defesa contra injeção indireta (instruções em resultados de tools, páginas web e documentos `/rag`).
- Sandbox para as tools de S.O.; moderação de conteúdo por serviço externo.
- Rotação do token de webhook, rate limit distribuído entre instâncias, pipeline de CI, tela de auditoria.

## 3. Fatias e ordem de implementação

| Ordem | Spec                                       | Capacidade entregue                                                                                                                                                                    | Depende de    | Status |
| ----- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------ |
| 1     | `.specs/016-account-auth-and-isolation.md` | Contas, login e sessão; todos os endpoints privados (exceto criar conta, login e webhook); isolamento por conta; eventos de segurança; suíte de evals inicial (matriz de rotas + gate) | —             | ready  |
| 2     | `.specs/017-agent-cost-and-time-limits.md` | Limites de tamanho de entrada, tokens por geração e por run, contabilização, frequência/simultaneidade e tempo máximo de execução rígido                                               | 016           | draft  |
| 3     | `.specs/018-agent-guardrails.md`           | Guardrails de entrada (input + instruções do agente) e de saída (segredos, vazamento, regras do agente); estado `blocked`                                                              | 016, 017      | draft  |
| 4     | `.specs/019-agent-evals-suite.md`          | Suíte de evals completa: fluxos funcionais, datasets rotulados, gate por categoria e modo ao vivo opcional com teto de custo                                                           | 016, 017, 018 | draft  |

Origem: as quatro fatias saíram da spec guarda-chuva `016-agent-security-and-evals` (rascunho desta sessão, nunca aprovada). A 016 foi **reaproveitada como fatia 1** (renomeada e reduzida); não existe spec guarda-chuva.

## 4. Grafo de dependências

```text
016 → 017 → 018 → 019
016 ─────────→ 018
016 ───────────────→ 019
017 ───────────────→ 019
```

## 5. Fundação compartilhada

- **Conta e propriedade** (dono de agentes, runs, memória, documentos `/rag` e cache): introduzidas na 016 e usadas por 017 (limites por conta), 018 (logs e escopo) e 019 (contas dos evals).
- **Registro de eventos de segurança** (log da API sem conteúdo nem segredos): introduzido na 016 (falhas de login, bloqueios, acessos negados) e reutilizado por 017 (disparos descartados) e 018 (bloqueios de guardrail).
- **Comando e gate dos evals:** criados na 016 com a matriz automática de rotas; cada fatia seguinte acrescenta os próprios casos determinísticos; a 019 completa cobertura, datasets e modo ao vivo.
- **Orçamento de tokens e relógio do run** (017): toda chamada ao modelo feita em nome do run conta neles, inclusive a verificação de saída introduzida na 018.

## 6. Decisões abertas

| Tema                                                                         | Pergunta                                                                                                                                  | Impacto                                | Dono               | Status                             |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------ | ---------------------------------- |
| Tamanho das fatias 016 e 018                                                 | A 016 (~14 CAs, autenticação + isolamento + evals iniciais) e a 018 (~13 CAs, entrada + saída) passam da heurística de ~10; dividir mais? | Tamanho do plano e risco de revisão    | usuário/engenharia | aberta (proposto: manter inteiras) |
| Cadastro aberto, tools de S.O., dados antigos, senha/sessão, credencial/CORS | Decisões abertas 1 a 5 da spec 016                                                                                                        | Ver spec 016                           | usuário/produto    | aberta, na 016                     |
| Valores padrão dos limites                                                   | Decisões abertas 1 a 3 da spec 017                                                                                                        | Ver spec 017                           | usuário/produto    | aberta, na 017                     |
| Verificação de regras do agente; entrada com segredo                         | Decisões abertas 1 a 3 da spec 018                                                                                                        | Ver spec 018                           | usuário/engenharia | aberta, na 018                     |
| Teto dos evals ao vivo                                                       | Decisões abertas 1 e 2 da spec 019                                                                                                        | Ver spec 019                           | usuário            | aberta, na 019                     |
| Quota diária por conta                                                       | Fora do épico (herdada da spec guarda-chuva); avaliar em spec própria depois de medir o consumo real                                      | Proteção contra abuso lento e contínuo | produto            | fora do épico                      |

Decisões do usuário no chat que valem para o épico (2026-12-15): **agente pertence à conta**; **webhook é exceção com token secreto**; **violação na saída bloqueia o run**; **dividir em quatro specs na ordem contas → limites → guardrails → evals**.

## 7. Histórico

- 2026-12-15 — spec guarda-chuva criada e refinada; usuário aprovou dividir em quatro fatias; breakdown criado, 016 reaproveitada como fatia 1 e 017–019 criadas.
