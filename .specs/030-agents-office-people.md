# 030 - Pessoas no escritório 3D (substituem os robôs)

- **Status:** approved
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 1 de 6 do épico "escritório 3D, rodada 2")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, download de pacotes CC0 e execução com `orchestrate-me`).
- **Depende de:** 027, 028
- **Mapa:** [030-agents-office-v2-breakdown.md](../.plans/030-agents-office-v2-breakdown.md)
- **Relacionado:** [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [028-agents-office-motion.md](./028-agents-office-motion.md), [RULES.md](../.docs/RULES.md)

## 1. Contexto e problema

O escritório 3D das specs 027 e 028 representa cada agente como um robô. Para a demonstração, o usuário quer **pessoas reais**: cada agente é uma pessoa diferente, homem ou mulher, com estilo próprio, para que o escritório pareça uma equipe de verdade e cada agente seja reconhecível de relance.

## 2. Objetivo

Ao final desta entrega, cada agente aparece no escritório como **uma pessoa** (homem ou mulher) com aparência própria e estável, no lugar do robô, executando os mesmos estados, caminhadas e balões que o robô já executava.

## 3. Escopo

### Inclui

- **Personagens humanos realistas** em glTF/GLB de **licença permissiva e gratuita** (por exemplo CC0), com esqueleto e animações de ficar parado, digitar, caminhar, dormir e reagir. Baixados somente com a autorização do usuário (arquivo, fonte e tamanho informados antes), cada arquivo na sua pasta em `public/`, todos listados em `CREDITS.md`.
- **Estilo por agente:** gênero, tom de pele, cabelo, roupa e cores variam por agente, de forma **determinística a partir do ID** (o mesmo agente é sempre a mesma pessoa, em qualquer sessão e para qualquer usuário da conta). Variedade vem de mais de um modelo base e de variações de material, não de modelos exclusivos por agente.
- Mapa de estados para poses: os 12 estados do loop, "ocioso" e "dormindo" continuam distinguíveis (digitando, pensando, esperando aprovação, sucesso, falha, bloqueio, dormindo), como já eram nos robôs.
- A pessoa mantém tudo que o robô tinha: nome acima, balão de fala (028), clique para selecionar, destaque da seleção, caminhada pelos corredores, âncora da cabeça e posição consultável pelas linhas de encadeamento (029).
- Carregamento progressivo: enquanto os modelos carregam, a cena já funciona com um substituto simples; falha de carregamento cai no substituto, sem quebrar a cena.
- Níveis de qualidade (027) aplicados às pessoas (detalhe de malha, sombras, número de ossos animados).

### Fora de escopo

- Editor de aparência ou escolha manual do personagem de cada agente.
- Rosto e fala (lip sync), voz ou áudio.
- Pessoas além de uma por agente (visitantes, multidão decorativa).
- Persistir a aparência no banco (ela é derivada do ID).
- Mudar o escritório, as estações ou o roteamento (spec 031).

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado a cena com N agentes, quando carrega, então cada agente é uma pessoa (nenhum robô aparece) com mesa própria, e há homens e mulheres entre elas quando N ≥ 4.
- [ ] **CA2:** dado dois agentes diferentes, quando comparados, então a aparência (gênero, pele, cabelo, roupa) é perceptivelmente diferente na maioria dos pares e igual para o mesmo agente em cargas diferentes.
- [ ] **CA3:** dado um agente em cada um dos estados do loop, ocioso e inativo, quando visto na cena, então a pose distingue os estados como os robôs distinguiam (digitando em ação, parado em ocioso, dormindo em inativo, reação visível em sucesso, falha e bloqueio).
- [ ] **CA4:** dado a pessoa se deslocando entre estações (028), quando anda, então usa animação de caminhada sincronizada com a velocidade e mantém balão, nome e destaque acompanhando a cabeça.
- [ ] **CA5:** dado um clique na pessoa, quando acerta o corpo ou a mesa, então o agente é selecionado e o painel de detalhes abre, como com o robô.
- [ ] **CA6:** dado a rede lenta ou o arquivo de um modelo indisponível, quando a cena carrega, então a cena funciona com o substituto, sem erro na interface, e a pessoa aparece assim que o modelo chega.
- [ ] **CA7:** dado 30 agentes, quando a cena roda nos níveis médio e baixo em notebook sem GPU dedicada (e no alto com GPU dedicada), então mantém 60 quadros por segundo (meta CA11 da 027).
- [ ] **CA8:** dado `prefers-reduced-motion`, quando a cena roda, então as pessoas têm poses estáticas por estado, sem animação contínua (como na 028).
- [ ] **CA9:** dado os arquivos baixados, quando se consulta `CREDITS.md`, então cada arquivo tem autor, fonte, licença e onde é usado, e a licença permite uso e redistribuição.

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** não aplicável (a aparência é derivada do ID no navegador).
- **UI:** substitui a representação do agente na cena da spec 027, mantendo os pontos de extensão (âncora da cabeça, posição consultável, destino de caminhada).
- **Configuração/env:** nenhuma. Os modelos ficam em `public/` e são carregados sob demanda, só no chunk do escritório.

## 6. Riscos e dependências

- **Riscos:** peso dos modelos (proposta de teto: 25 MB comprimidos no total, a confirmar no plano); estilo incoerente ao misturar pacotes de fontes diferentes (preferir um único pacote ou pacotes do mesmo autor); custo de animação de 30 personagens esqueléticos (mitigação: níveis de qualidade e animação reduzida a distância); animações do pacote não cobrirem todos os estados (mitigação: reaproveitar clipes e compor com poses).
- **Dependências:** spec 027 (cena, qualidade), spec 028 (movimento, balão, estações). Download de arquivos exige autorização explícita do usuário; subagentes em segundo plano não conseguem baixar, então o download é feito antes, pelo orquestrador.

## 7. Plano de testes

- **Testes automatizados:** derivação determinística da aparência a partir do ID (estável, distribuição de gêneros, sem colisão visual óbvia), mapeamento estado → pose, fallback do carregamento, descarte de recursos ao remover a pessoa. Renderização em canvas fica para o QA manual.
- **QA manual:** abrir o escritório com vários agentes, conferir variedade, poses por estado, caminhada, clique, falha de rede simulada e movimento reduzido; medir quadros por segundo em hardware real.

## 8. Decisões abertas

1. **Pacote de modelos:** qual pacote CC0 usar (por exemplo Quaternius ou Kenney) e o teto de peso (proposta: 25 MB). _Dono:_ plano, com aprovação do usuário do download.
2. **Aparência por conta de pessoas reais:** nenhuma pessoa real é representada; os personagens são genéricos. _Dono:_ usuário, se quiser avatares personalizados no futuro.
