# 035 - "Zzz" quando o agente está dormindo

- **Status:** approved
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 6 de 6 do épico "escritório 3D, rodada 2")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, download de pacotes CC0 e execução com `orchestrate-me`).
- **Depende de:** 028, 030
- **Mapa:** [030-agents-office-v2-breakdown.md](../.plans/030-agents-office-v2-breakdown.md)
- **Relacionado:** [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md), [028-agents-office-motion.md](./028-agents-office-motion.md), [031-agents-office-environment-quality.md](./031-agents-office-environment-quality.md)

## 1. Contexto e problema

Na cena, um agente inativo é mostrado "dormindo", mas só por um ícone e uma pose discretos. Para a demonstração, o sono precisa ser **óbvio de relance**: uns "Z z z" flutuando sobre a pessoa, como nos desenhos.

## 2. Objetivo

Ao final desta entrega, todo agente dormindo (inativo) mostra **"Zzz" animados flutuando acima da cabeça** da pessoa, que desaparecem quando o agente acorda.

## 3. Escopo

### Inclui

- "Zzz" animados (letras que sobem, aumentam e se apagam em ciclo) acima da cabeça de toda pessoa em estado "dormindo".
- Aparecem e somem ao vivo quando o agente é desativado ou reativado, sem recarregar.
- Legíveis em qualquer distância da câmera (tamanho que acompanha o zoom, sem poluir a cena com muitos agentes dormindo).
- Coerência com o balão de fala (028): enquanto dorme, o balão não mostra raciocínio; o "Zzz" ocupa o lugar visual.
- Pose de sono da pessoa (spec 030) e, se a spec 031 entregar a área de descanso, a decisão de onde o agente dorme (mesa ou descanso) fica no plano.
- `prefers-reduced-motion`: "Zzz" estático, sem animação.

### Fora de escopo

- Som.
- Novo estado de agente (o "dormindo" já é o agente inativo na cena).
- Mostrar "Zzz" em agentes ociosos ou em outros estados.

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado um agente inativo, quando a cena carrega, então a pessoa dorme com "Zzz" animados acima da cabeça.
- [ ] **CA2:** dado a cena aberta, quando um agente é desativado, então os "Zzz" aparecem e a pessoa adormece, e quando é reativado ou inicia um run, então os "Zzz" somem e a pessoa acorda, sem recarregar.
- [ ] **CA3:** dado vários agentes dormindo, quando vistos de perto e de longe, então os "Zzz" ficam legíveis, não cobrem o nome nem o destaque da seleção e não somem atrás da pessoa.
- [ ] **CA4:** dado um agente que não está dormindo (ocioso ou em qualquer estado do loop), quando visto na cena, então não mostra "Zzz".
- [ ] **CA5:** dado `prefers-reduced-motion`, quando um agente dorme, então os "Zzz" aparecem estáticos.
- [ ] **CA6:** dado 30 agentes dormindo, quando a cena roda nos níveis médio e baixo, então mantém 60 quadros por segundo e os "Zzz" liberam seus recursos ao sumir.

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** não aplicável.
- **UI:** elemento visual ancorado na cabeça da pessoa (spec 030), seguindo a pessoa quando ela muda de lugar.
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** poluição visual com muitos dormindo (mitigação: tamanho e opacidade por distância); custo por agente (mitigação: um único recurso compartilhado entre os "Zzz").
- **Dependências:** specs 028 (estações e balão), 030 (pessoas e âncora da cabeça). A área de descanso da spec 031 é opcional para esta entrega.

## 7. Plano de testes

- **Testes automatizados:** presença e ausência por estado, transição ao vivo, movimento reduzido, descarte de recursos. A animação em canvas fica para o QA manual.
- **QA manual:** desativar e reativar um agente com o escritório aberto; zoom perto e longe; 30 agentes dormindo.

## 8. Decisões abertas

1. **Onde o agente dorme** (na própria mesa ou na área de descanso da 031). _Proposta:_ na mesa se a 031 não estiver pronta; na área de descanso depois. _Dono:_ usuário.
