# 031 - Qualidade do escritório 3D (ambiente mais rico)

- **Status:** implementing
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 2 de 6 do épico "escritório 3D, rodada 2")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, download de pacotes CC0 e execução com `orchestrate-me`).
- **Depende de:** 027, 028
- **Mapa:** [030-agents-office-v2-breakdown.md](../.plans/030-agents-office-v2-breakdown.md)
- **Relacionado:** [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [028-agents-office-motion.md](./028-agents-office-motion.md), [DESIGN.md](../.docs/DESIGN.md)

## 1. Contexto e problema

O escritório da spec 027 é inteiramente procedural: mesas, cadeiras e plantas simples numa sala. Para uma demonstração convincente com pessoas reais (spec 030), o ambiente precisa parecer um escritório de verdade: mais detalhe, materiais melhores, zonas distintas e iluminação cuidadosa.

## 2. Objetivo

Ao final desta entrega, o escritório tem **qualidade visual claramente superior** à da 027: mobiliário detalhado, materiais e texturas convincentes, zonas de uso (trabalho, ferramentas, gerente, descanso/copa) e iluminação com sombras suaves, mantendo as estações, o roteamento e o desempenho.

## 3. Escopo

### Inclui

- **Mobiliário e props detalhados:** mesas com monitores que exibem conteúdo, cadeiras, luminárias, plantas, estantes, quadro branco, copa com café, sofás, tapetes, quadros na parede, janelas com luz natural.
- **Materiais e texturas** de qualidade (piso, parede, madeira, tecido, metal), com ativos 3D e texturas de licença permissiva e gratuita (por exemplo CC0), baixados somente com autorização do usuário, cada arquivo na sua pasta e listados em `CREDITS.md`. O que não houver gratuito é construído no código no mesmo estilo.
- **Zonas** com identidade visual: área de trabalho, estação de ferramentas, mesa do gerente e uma **área de descanso** (preparada para receber pessoas dormindo, ver spec 035).
- **Iluminação** melhor: luz de janela, luminárias, sombras suaves, reflexos e oclusão ambiente nos níveis que comportam; tema claro/escuro coerente.
- **Vida discreta no ambiente:** telas com atividade, plantas e cortinas sutis, luzes que respondem ao tema; nada que concorra com o estado dos agentes.
- Escala conforme o número de agentes: mais mesas e zonas sem que o escritório pareça vazio com poucos agentes.
- Níveis de qualidade (alto, médio, baixo) aplicados ao novo detalhe.

### Fora de escopo

- Personalizar ou editar o escritório pelo usuário.
- Mudar o contrato de estações e roteamento da 028 (apenas ampliar com a área de descanso).
- Pessoas (spec 030) e animações de personagens.
- Áudio.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado o escritório, quando carrega em qualquer nível de qualidade, então mostra mobiliário detalhado e pelo menos as zonas de trabalho, ferramentas, gerente e descanso/copa, visivelmente mais ricas que na spec 027.
- [ ] **CA2:** dado as estações da spec 028 (mesa, ferramentas, mesa do gerente), quando o layout muda, então os pontos de chegada, a ordem de ocupação e o roteamento continuam funcionando sem alteração no contrato, e nenhum móvel bloqueia um corredor.
- [ ] **CA3:** dado N agentes (de 1 a 30), quando a cena monta, então todas as mesas têm cadeira, monitor e posição estável, e com poucos agentes o escritório não parece vazio nem inacabado.
- [ ] **CA4:** dado o tema claro e o escuro, quando alternado, então a iluminação e os materiais permanecem legíveis, com contraste suficiente entre o estado dos agentes e o ambiente.
- [ ] **CA5:** dado 30 agentes, quando a cena roda nos níveis médio e baixo em notebook sem GPU dedicada (e no alto com GPU dedicada), então mantém 60 quadros por segundo.
- [ ] **CA6:** dado a rede lenta ou um arquivo indisponível, quando a cena carrega, então o ambiente cai para o equivalente procedural sem erro na interface.
- [ ] **CA7:** dado os arquivos baixados, quando se consulta `CREDITS.md`, então cada arquivo tem autor, fonte, licença e uso, e o peso total respeita o teto definido no plano.
- [ ] **CA8:** dado `prefers-reduced-motion`, quando a cena roda, então as animações ambientes ficam estáticas.

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** não aplicável.
- **UI:** apenas o ambiente da cena da spec 027; a área de descanso vira uma estação nova (028) que a spec 035 usa.
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** estilo incoerente ao misturar fontes; peso e quadros por segundo (mitigação: instanciamento, mesclagem de geometria estática, texturas comprimidas, níveis de qualidade); mudar o layout quebrar o roteamento (CA2).
- **Dependências:** specs 027 e 028. Download exige autorização explícita do usuário e é feito pelo orquestrador, não por subagentes em segundo plano.

## 7. Plano de testes

- **Testes automatizados:** layout para 1 a 30 agentes (mesas, corredores livres, estações alcançáveis), contrato de estações inalterado, fallback de carregamento, descarte de recursos.
- **QA manual:** percorrer o escritório em cada qualidade e tema, com 1, 10 e 30 agentes; medir quadros por segundo em hardware real; rede lenta simulada.

## 8. Decisões abertas

1. **Teto de peso total** dos ativos (proposta: 25 MB comprimidos, somando as specs 030 e 031). _Dono:_ usuário.
2. **Estilo exato** (realista ou estilizado) coerente com as pessoas da 030. _Dono:_ plano, com aprovação do usuário.
