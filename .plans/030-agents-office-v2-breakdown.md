# Breakdown — Escritório 3D, rodada 2 (pessoas, ambiente, prompt no 3D)

> **Prompt original:** "Mudanças: (1) em vez de robôs, pessoas reais, cada agente com estilo diferente, homem ou mulher; (2) melhorar a qualidade do escritório; (3) quando uma pessoa digitar no prompt, ir para o mapa 3D, com um toggle de visualização 3D (ligado: vai para o 3D; desligado: fica normal); (4) permitir digitar no prompt no modo 3D, ao clicar no agente; (5) quando um agente aciona o outro, ele vai até o outro no mapa 3D; (6) mostrar os zzz quando estiver dormindo."
> **Criado em:** 2026-12-17
> **Status:** approved (corte aprovado pelo usuário no chat em 2026-12-17)
> **Primeira spec:** `.specs/030-agents-office-people.md`
> **Épico anterior:** [026-agents-live-office-breakdown.md](./026-agents-live-office-breakdown.md) (specs 026-029, entregues)

## 1. Resultado do épico

O escritório 3D passa a ser habitado por **pessoas reais** (homens e mulheres, cada agente com estilo próprio) num ambiente bem mais rico. O usuário pode **executar um agente direto da cena**, clicando nele e digitando o prompt, e pode ligar um toggle na página do agente para ser levado ao 3D ao enviar. Quando um agente aciona outro, a pessoa **caminha até o colega**; quando um agente dorme, aparecem **"Zzz"**.

## 2. Fora do épico

- Criar, editar ou excluir agentes pela cena (só executar, pelo painel do agente selecionado).
- Editor de aparência, voz, áudio, realidade virtual.
- Navegar ao 3D ao **começar a digitar** (decisão: só ao enviar).
- Mudar telemetria, regras de encadeamento (005) ou de execução (011, 015, 018).
- Mais de uma instância da API; persistir preferências fora do navegador.

## 3. Fatias e ordem de implementação

| Ordem | Spec                                              | Capacidade entregue                                                                  | Depende de    | Status   |
| ----- | ------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------- | -------- |
| 1     | `.specs/030-agents-office-people.md`              | Pessoas (homem/mulher, estilo por agente, glTF gratuito) no lugar dos robôs          | 027, 028      | approved |
| 2     | `.specs/031-agents-office-environment-quality.md` | Ambiente muito mais rico: mobiliário, materiais, zonas, iluminação, área de descanso | 027, 028      | approved |
| 3     | `.specs/032-agents-office-prompt-panel.md`        | Digitar o prompt e executar o agente no painel da cena, ao clicar nele               | 027           | approved |
| 4     | `.specs/033-agents-open-in-3d-toggle.md`          | Toggle "Abrir no 3D" na página do agente: ao enviar, vai ao escritório e executa lá  | 032           | approved |
| 5     | `.specs/034-agents-office-chain-walk.md`          | Agente de origem caminha até o destino no encadeamento                               | 028, 029, 030 | approved |
| 6     | `.specs/035-agents-office-sleeping-zzz.md`        | "Zzz" animados quando o agente dorme                                                 | 028, 030      | approved |

Ondas sugeridas para o `orchestrate-me`: **1)** 030, 031 e 032 em paralelo (tocam áreas diferentes: personagens, ambiente, painel); **2)** 033, 034 e 035 em paralelo. A 031 deve preservar o contrato de estações e corredores da 028 para que a 034 não dependa dela.

## 4. Grafo de dependências

```text
027+028 → 030 → 034 (também 029)
027+028 → 030 → 035
027+028 → 031
027     → 032 → 033
```

## 5. Fundação compartilhada

- **Cena, estações, roteamento, balão e telemetria** das specs 026-029 (já entregues).
- **Decisões fechadas** (2026-12-17, no chat): pessoas realistas em glTF **CC0 gratuito**, baixado com autorização do usuário (informando arquivo, fonte e tamanho) e creditado em `CREDITS.md`; o toggle navega **ao enviar** o prompt, não ao digitar; o toggle começa desligado e fica lembrado no navegador; a execução no 3D reaproveita as regras da página do agente.
- **Observação operacional:** subagentes em segundo plano não conseguem baixar arquivos; o download dos pacotes (030 e 031) é feito pelo orquestrador, com autorização, antes de lançar a onda.

## 6. Decisões abertas

| Tema                     | Pergunta                                                                          | Impacto       | Dono    | Status |
| ------------------------ | --------------------------------------------------------------------------------- | ------------- | ------- | ------ |
| Corte do épico           | O usuário confirma esta divisão em 6 fatias e as duas ondas?                      | Ordem/tamanho | usuário | aberta |
| Pacote e peso dos ativos | Qual pacote CC0 e teto de peso total (proposta: 25 MB somando 030 e 031)?         | Specs 030/031 | usuário | aberta |
| Onde o agente dorme      | Mesa ou área de descanso da 031?                                                  | Spec 035      | usuário | aberta |
| Painel do 3D             | Quanto da página do agente cabe no painel (proposta: prompt, andamento, conversa) | Spec 032      | plano   | aberta |

## 7. Histórico

- 2026-12-17 — breakdown criado a partir do pedido de mudanças; respostas do usuário: pessoas CC0 gratuitas e toggle ao enviar.
