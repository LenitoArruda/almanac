# Breakdown — Escritório 3D dos agentes em tempo real

> **Prompt original:** "Precisamos criar uma visualização em 3D dos nossos agentes: (1) abrir uma cena full screen na página em 3D com Three.js; (2) bater na listagem de agentes ao carregar a cena para renderizar todos; (3) WebSockets para comunicação em tempo real, com telemetria nos agentes baseada no ID (um canal de eventos por agente), para manter a cena atualizada quando um agente executa manualmente ou em background; (4) cada agente mostra nome, raciocínio, estado e detalhes adicionais em um painel após o clique."
> **Criado em:** 2026-12-17
> **Status:** approved (corte aprovado pelo usuário no chat em 2026-12-17)
> **Primeira spec:** `.specs/026-agents-live-telemetry.md`

## 1. Resultado do épico

A pessoa abre uma página em tela cheia com um escritório 3D visto de cima, em que cada agente da conta é um robô com mesa própria. O robô mostra nome, estado e um balão com o raciocínio da etapa atual, caminha pelo escritório conforme o que faz, e abre um painel de detalhes ao clique. Runs manuais, por webhook, cron ou encadeamento, e a criação ou remoção de agentes, aparecem ao vivo, sem recarregar. Prioridade: demonstração.

## 2. Fora do épico

- Operar agentes pela cena (criar, editar, executar, aprovar); a cena é só leitura.
- Persistir o histórico de telemetria (o Run history continua sendo a fonte).
- Reposicionar mesas ou personalizar o escritório.
- Texto de "pensamento" gerado por nova chamada ao modelo.
- API key (Bearer, spec 025) nas conexões de telemetria.
- Mais de uma instância da API; aplicativo móvel; áudio e realidade virtual.

## 3. Fatias e ordem de implementação

| Ordem | Spec                                       | Capacidade entregue                                                                                                                                   | Depende de | Status   |
| ----- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------- |
| 1     | `.specs/026-agents-live-telemetry.md`      | Telemetria por agente e da conta por WebSocket, estado inicial e segurança, com a página "Live agents" (lista em tempo real) como primeira superfície | —          | approved |
| 2     | `.specs/027-agents-3d-office-scene.md`     | Escritório 3D em tela cheia com robôs nas mesas, câmera, estado por aparência e painel de detalhes ao clicar                                          | 026        | approved |
| 3     | `.specs/028-agents-office-motion.md`       | Robôs caminham entre estações e mostram o balão de fala com o raciocínio; movimento reduzido                                                          | 027        | approved |
| 4     | `.specs/029-agents-chain-visualization.md` | Linhas de encadeamento entre agentes e pulso quando um dispara o outro                                                                                | 027        | approved |

Cada fatia é testável sozinha: a 026 pela lista em tempo real, a 027 pela cena e o painel, a 028 e a 029 por incrementos visíveis sobre a cena.

## 4. Grafo de dependências

```text
026 → 027 → 028
        └→ 029
```

A 028 e a 029 são independentes entre si (podem ser implementadas em qualquer ordem depois da 027).

## 5. Fundação compartilhada

- **Telemetria e estado inicial** (026): eventos por agente, canal da conta e ressincronização. Todas as fatias seguintes só consomem isso.
- **Decisões fechadas do épico** (entrevista de 2026-12-17), valendo para todas as specs: prioridade é demonstração; escritório visto de cima estilo Roblox, robôs com mesa própria, posições automáticas; robôs caminham; "raciocínio" é o motivo e a ação da etapa atual, em balão, sem nova chamada ao modelo; encadeamento com linhas e pulso; agentes novos ao vivo pelo canal da conta; meta visual elevada (iluminação, sombras, materiais PBR, pós-processamento, níveis de qualidade), desde que **todos** os ativos 3D sejam gratuitos e de licença permissiva, com créditos registrados; o que não houver gratuito é construído no código no mesmo estilo; meta de 30 agentes a 60 quadros por segundo.
- **Escopo preservado do pedido:** Three.js e WebSocket são exigências do usuário.

## 6. Decisões abertas

| Tema                                      | Pergunta                                                                                   | Impacto                      | Dono    | Status |
| ----------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------- | ------- | ------ |
| Corte do épico                            | O usuário confirma esta divisão em 4 fatias?                                               | Ordem e tamanho das entregas | usuário | aberta |
| Limites de volume                         | Conexões por conta (5), assinaturas por conexão (200), eventos por segundo por agente (20) | Specs 026                    | usuário | aberta |
| Mais de um run simultâneo no mesmo agente | Mostrar o mais recente com contador de runs ativos?                                        | Specs 026 e 027              | usuário | aberta |
| Mapeamento estado → estação               | Mesa, ferramentas, mesa do gerente, cama (proposta na 028)                                 | Spec 028                     | usuário | aberta |
| Mais de uma instância da API              | Telemetria restrita a uma instância                                                        | Spec 026                     | usuário | aberta |
| Mais de 30 agentes                        | Sem meta de quadros por segundo nesta entrega                                              | Spec 027                     | usuário | aberta |

## 7. Histórico

- 2026-12-17 — spec 026 criada como spec única (draft), refinada e ampliada na entrevista `feature-concept`.
- 2026-12-17 — spec 027 elevada: qualidade visual acima do estilo blocado, se tudo for gratuito (pedido do usuário).
- 2026-12-17 — breakdown criado: a 026 virou a fatia 1 (telemetria e lista ao vivo) e nasceram as fatias 027, 028 e 029.
