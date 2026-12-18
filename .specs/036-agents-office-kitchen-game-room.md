# 036 - Cozinha e sala de jogos no escritório 3D

- **Status:** done
- **Data:** 2026-12-18
- **Atualizado em:** 2026-12-18 (fatia 1 de 4 do épico "vida no escritório 3D")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-18** (corte do épico e execução com `orchestrate-me`).
- **Depende de:** 027, 028, 031
- **Mapa:** [036-agents-office-life-breakdown.md](../.plans/036-agents-office-life-breakdown.md)
- **Relacionado:** [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [028-agents-office-motion.md](./028-agents-office-motion.md), [030-agents-office-people.md](./030-agents-office-people.md), [031-agents-office-environment-quality.md](./031-agents-office-environment-quality.md)

## 1. Contexto e problema

O escritório 3D (spec 031) tem mesas, estação de ferramentas, gerente e uma área de descanso com sofás, ponto de café e copa, mas nada onde uma pessoa possa de fato fazer outra coisa que não trabalhar ou dormir. Para a demonstração, o escritório precisa **parecer um lugar com vida**: uma cozinha de verdade e uma sala de jogos. Esta fatia entrega os dois ambientes e os pontos onde as pessoas poderão ficar; quem os usa vem nas fatias seguintes.

## 2. Objetivo

Ao final desta entrega, o escritório tem uma **cozinha** (bancada, geladeira, fogão, pia, mesa de refeição com cadeiras) e uma **sala de jogos** (mesa de ping-pong, pebolim, mesa de sinuca e sofá com TV e videogame), com **pontos de atividade** (lugares em pé ou sentado, com capacidade e direção do olhar) que o sistema de movimento consegue alcançar.

## 3. Escopo

### Inclui

- Cozinha e sala de jogos como ambientes reconhecíveis de relance: piso próprio, placa ou sinalização, mobília e objetos de cena (pratos, copos, bolinha, tacos, TV acesa).
- Os dois ambientes evoluem a copa e o lounge da área de descanso da 031: nenhuma mesa de trabalho some, e o layout se adapta ao número de agentes.
- Pontos de atividade por ambiente, com capacidade (por exemplo ping-pong 2, pebolim 2, sinuca 2, videogame 2, mesa de refeição 4, bancada 2) e posição, direção do olhar e tipo (em pé ou sentado).
- Roteamento: as pessoas conseguem caminhar da mesa a cada ponto sem atravessar móveis ou outras mesas (ampliação do grafo de rotas da 028).
- Mobília e objetos com modelos gratuitos de licença permissiva (por exemplo o kit já usado da Kenney) ou feitos no código, com créditos em `CREDITS.md`.
- Níveis de qualidade (alto, médio, baixo) da 031: no baixo, os objetos pequenos de cena podem ser omitidos.

### Fora de escopo

- Pessoas usando os ambientes (comer, jogar, cochilar): specs 037 e 038.
- Celular durante runs: spec 039.
- Som, bolinha com física real, placar de jogos.
- Mudar o número de mesas, a telemetria ou o painel de detalhes.

## 4. Requisitos e critérios de aceite

- [x] **CA1:** dado a cena aberta, quando carrega, então a cozinha e a sala de jogos aparecem com piso e mobília distintos e identificáveis de relance, sem cobrir mesas nem o nome de ninguém.
- [x] **CA2:** dado a conta com 1, 10 e 30 agentes, quando a cena carrega, então o layout abre espaço para os dois ambientes sem sobrepor mesas, corredores ou outros ambientes.
- [x] **CA3:** dado cada ponto de atividade, quando o roteamento calcula o trajeto desde qualquer mesa, então existe um caminho que não atravessa móveis e nunca fica sem saída.
- [x] **CA4:** dado a capacidade de um ponto, quando a rota pede um lugar, então o sistema entrega um lugar livre ou informa que está cheio, sem dar o mesmo lugar a duas pessoas.
- [ ] **CA5 (parcial):** dado os níveis médio e baixo e 30 agentes, quando a cena roda, então mantém 60 quadros por segundo e a carga dos ativos novos cabe no teto de peso definido pela 031. _Peso verificado por teste; 60 fps ainda não medido em hardware real (pendência de QA)._
- [x] **CA6:** dado qualquer ativo 3D novo, quando entra no projeto, então tem licença permissiva registrada em `CREDITS.md`.
- [x] **CA7:** dado `prefers-reduced-motion`, quando a cena carrega, então os ambientes aparecem sem animação decorativa (TV e bolinha estáticas).

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** não aplicável.
- **UI:** só cena 3D; nenhum controle novo.
- **Contrato do layout:** novos pontos de atividade (tipo, capacidade, posição, olhar) ao lado das estações da 028; o contrato de estações existente (mesa, ferramentas, gerente, descanso) permanece como está.
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** crescimento do escritório e dos corredores com 30 agentes (mitigação: ambientes em faixas laterais ou ao fundo, com teste de contrato do layout); modelos 3D gratuitos de jogos (ping-pong, pebolim, sinuca) podem não existir no kit atual (mitigação: construir no código no mesmo estilo); custo de renderização (mitigação: instâncias compartilhadas e omissão no nível baixo).
- **Dependências:** specs 027, 028 (estações e rotas), 031 (área de descanso, níveis de qualidade e pacotes CC0).

## 7. Plano de testes

- **Automatizados:** contrato do layout (sem sobreposição, 1, 10 e 30 agentes), roteamento até todos os pontos, capacidade e ocupação, créditos dos ativos.
- **QA manual:** ver os dois ambientes em três distâncias de câmera, nos três níveis de qualidade e em tema claro e escuro; medir quadros por segundo com 30 agentes.

## 8. Decisões abertas

1. **Posição dos ambientes** (faixa ao fundo, ao lado ou substituindo o lounge atual). _Proposta:_ cozinha ao lado da copa e sala de jogos ao lado do lounge. _Dono:_ plano.
2. **Modelos** do kit Kenney versus construídos no código para ping-pong, pebolim, sinuca e TV. _Proposta:_ usar o kit onde existir e construir o resto. _Dono:_ plano, com aviso de download ao usuário se for preciso novo pacote.
