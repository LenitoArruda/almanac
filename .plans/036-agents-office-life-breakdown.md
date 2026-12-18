# Breakdown — Vida no escritório 3D (cozinha, sala de jogos, rodízio e celular)

> **Prompt original:** "Escritório terá uma sala de jogos e de cozinha. Quando um agente estiver sem fazer ele vai revezar entre comer algo na cozinha, jogar algo na sala de jogos (podendo dois agentes sem fazer nada jogar juntos) e cochilar na mesa do PC. Quando uma atividade cair para o agente, caso ele não esteja no computador ele vai pegar o celular e mexer no celular [indo em direção à mesa], caso esteja no PC dormindo ele só vai acordar e mexer no computador."
> **Criado em:** 2026-12-18
> **Status:** approved (corte aprovado pelo usuário no chat em 2026-12-18)
> **Primeira spec:** `.specs/036-agents-office-kitchen-game-room.md`
> **Épico anterior:** [030-agents-office-v2-breakdown.md](./030-agents-office-v2-breakdown.md) (specs 030-035, entregues)

## 1. Resultado do épico

O escritório 3D ganha **cozinha** e **sala de jogos**. Agentes ociosos **revezam sozinhos** entre comer, jogar (com um colega, quando há) e cochilar na mesa. Quando chega uma tarefa, quem está longe do computador **volta para a mesa usando o celular**; quem dorme na mesa **acorda e usa o computador**.

## 2. Fora do épico

- Som, placar, regras reais de jogo, física de bolinha.
- Novas atividades além de comer, jogar e cochilar; celular com conteúdo real.
- Mudar telemetria, regras de execução ou de encadeamento (034 segue como está).
- Persistir preferências ou histórico do rodízio.

## 3. Fatias e ordem de implementação

| Ordem | Spec                                            | Capacidade entregue                                                                | Depende de         | Status   |
| ----- | ----------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------ | -------- |
| 1     | `.specs/036-agents-office-kitchen-game-room.md` | Cozinha e sala de jogos (mobília, objetos, pontos de atividade, rotas)             | 027, 028, 031      | approved |
| 2     | `.specs/037-agents-office-idle-routine.md`      | Agente ocioso reveza entre comer na cozinha e cochilar na mesa                     | 028, 030, 035, 036 | approved |
| 3     | `.specs/038-agents-office-game-room-play.md`    | Jogar sozinho ou em dupla (ping-pong, pebolim, sinuca, videogame)                  | 036, 037           | approved |
| 3     | `.specs/039-agents-office-phone-on-task.md`     | Tarefa chegando: celular a caminho da mesa; dormindo na mesa, só acorda e usa o PC | 030, 037           | approved |

## 4. Grafo de dependências

```text
036 → 037 → 038
          → 039
```

038 e 039 podem ser feitas em paralelo, mas mexem na mesma pessoa e no mesmo sistema de movimento: o `orchestrate-me` deve integrá-las em ordem numérica.

## 5. Fundação compartilhada

Os **pontos de atividade** (tipo, capacidade, posição e olhar) são introduzidos na 036 e usados por 037, 038 e 039. A **intenção de atividade** no movimento (comer, cochilar, jogar, voltar usando o celular) nasce na 037 e é estendida pela 038 e pela 039.

## 6. Decisões abertas

| Tema                   | Pergunta                                                          | Impacto                                  | Dono    | Status |
| ---------------------- | ----------------------------------------------------------------- | ---------------------------------------- | ------- | ------ |
| Ocioso versus inativo  | Agente inativo dorme na mesa e não entra no rodízio. Confirma?    | Regra de 18/12 passa a valer só para ele | usuário | aberta |
| Jogos de dupla sem par | Escolher outra atividade (proposta) ou esperar no jogo?           | Aparência do rodízio                     | usuário | aberta |
| Intervalos e pesos     | 20 a 60 s e pesos iguais (proposta)                               | Ritmo da cena                            | usuário | aberta |
| Modelos de jogos       | Kit Kenney onde houver; ping-pong, pebolim, sinuca e TV no código | Peso e estilo                            | plano   | aberta |

Decisões já tomadas pelo usuário em 2026-12-18: quatro jogos (ping-pong, pebolim, sinuca, videogame); rodízio por sorteio e tempo; ao chegar tarefa fora do PC, a pessoa **volta andando para a mesa usando o celular** (opção B); dormindo na mesa, só acorda e usa o computador.

## 7. Histórico

- 2026-12-18 — breakdown criado (036-039), todas em `draft`.
