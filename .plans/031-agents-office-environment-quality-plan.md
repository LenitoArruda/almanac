# Plano — Qualidade do escritório 3D (ambiente mais rico)

> Spec: .specs/031-agents-office-environment-quality.md
> Status: implementing

## 1. Contexto

Fatia 2 de 6 do épico [030](./030-agents-office-v2-breakdown.md). A cena (specs 026-029) é toda procedural. O usuário autorizou o download do Kenney Furniture Kit (CC0, 140 `.glb`, 2,3 MB) para `apps/web/public/office/furniture/`; o orquestrador baixou. A spec 030 (outro subagente) troca os robôs por pessoas em `robot-rig.ts`, `robots.ts`, `appearance.ts` e `motion-system.ts`: esta spec não toca nesses arquivos.

## 2. Objetivo e critérios de aceite

Ambiente com qualidade claramente superior, mantendo estações, roteamento e desempenho. Mapa dos critérios:

| CA  | Como é atendido                                                                                              | Verificação                                        |
| --- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| CA1 | Mobiliário Kenney + props procedurais; zonas trabalho, ferramentas, gerente, descanso/copa (`scene-plan.ts`) | `scene-plan.test.ts`, QA manual por qualidade      |
| CA2 | Contrato de estações congelado em fixture (n=1..30); `officeObstacles` testado contra o grafo de rotas       | `layout-contract.test.ts`, `routing.test.ts`       |
| CA3 | Cada mesa tem cadeira, monitor, teclado; decoração mantém o espaço vivo com poucos agentes                   | `scene-plan.test.ts` (1..30)                       |
| CA4 | Materiais PBR da `Palette` (tema claro/escuro), tela emissiva tingida pelo estado                            | QA manual nos dois temas                           |
| CA5 | Peças estáticas mescladas por material; nível `props` no preset; luzes pontuais só no alto                   | `quality.test.ts`, contagem de draw calls, QA      |
| CA6 | Cena procedural síncrona; kit carregado depois, só o grupo do mobiliário é trocado; falha mantém procedural  | `kit.test.ts` (loader falso que resolve e rejeita) |
| CA7 | `CREDITS.md` (seção 031) e peso do kit                                                                       | revisão + `du`                                     |
| CA8 | Animações ambientes (rolagem das telas, balanço de plantas/cortinas) param com `prefers-reduced-motion`      | teste do sistema ambiente                          |

## 3. Escopo

### Dentro

Mobiliário, materiais e texturas, zonas (inclui área de descanso/copa, uma estação nova em `OfficeLayout.service.rest`), iluminação, vida discreta, níveis de qualidade.

### Fora

Pessoas (030), contrato de estações/roteamento (só ampliado com o descanso), editor de escritório, áudio. Nenhum móvel da 031 altera `Station`, `StationKind`, `stationFor` ou `routing.ts` além de um campo novo `restSpots`.

## 4. Abordagem técnica

- **Estilo (decisão aberta 2):** low-poly estilizado do Kenney sob iluminação física (PBR, sombras suaves, reflexos, AO), coerente com pessoas realistas: formas simples, cores chapadas e luz realista. Peças que o kit não tem (quadro branco, janelas grandes, telas com conteúdo, quadros de parede, cortinas, placas de zona) são construídas no código no mesmo estilo.
- **Peso (decisão aberta 1):** teto 25 MB comprimidos somando 030 e 031. A 031 carrega só ~30 modelos usados (cerca de 0,35 MB); a pasta inteira tem 2,3 MB. A 030 usa até ~12 MB.
- **Materiais:** os `.glb` do Kenney usam `KHR_materials_unlit` (viram `MeshBasicMaterial`, sem luz). Nenhum material do glTF entra na cena: cada primitiva é mapeada pelo nome (`wood`, `metal`, `carpet`...) para um `MeshStandardMaterial` da `Palette`.
- **Escala e origem:** os modelos têm origem em um canto e metade do tamanho real. O carregador recentra pela caixa e aplica escala 2x (mesa em 0,76 m).
- **Carregamento e fallback (CA6):** `buildFurniture` roda síncrono com o fallback procedural de cada peça; o kit (`GLTFLoader` só em `engine/`, carregador injetável) é carregado sob demanda e, ao resolver, só o grupo do mobiliário é trocado (não reconstrói rotas nem câmera). Falha, desmontagem ou mudança de capacidade no meio do voo são ignoradas.
- **Desempenho:** a posição de cada peça vem de um plano puro (`scene-plan.ts`); o construtor mescla tudo por material (`MergeBin`). Só as telas dos monitores ficam separadas (uma por mesa).
- **Área de descanso (CA2):** faixa nova à frente, depois da última corredor; `buildRest` (em `stations.ts`) devolve `RestStation` (vagas em pé/deitado, frente, pegadas) sem tocar `StationKind`; o grafo ganha `restSpots` ligados ao corredor da frente. Sala de copa (balcão, cafeteira, geladeira) e sala de estar ficam depois das vagas.
- **Qualidade:** o preset ganha `props` (1 básico, 2 completo, 3 completo mais luzes pontuais) e `ambient`.
- **Ambiente vivo:** um único `AmbientSystem` por frame (rolagem do conteúdo das telas, balanço de plantas e cortinas), parado com movimento reduzido.

## 5. Arquivos e áreas afetadas

`lib/office/layout.ts`, `stations.ts`, `quality.ts`, `scene-plan.ts` (novo), `engine/furniture.ts`, `engine/station-furniture.ts`, `engine/materials.ts`, `engine/engine.ts`, `engine/kit.ts` (novo), `engine/textures.ts` (novo), `engine/ambient.ts` (novo), testes correspondentes, `public/CREDITS.md` (só a seção 031).

## 6. Passos de implementação

- [x] 1. Congelar o contrato (fixture de `buildLayout(1..30)`) antes de editar.
- [ ] 2. Área de descanso: `stations.ts`, `layout.ts`, `routing.ts` (`restSpots`), testes.
- [ ] 3. `kit.ts`: carregador, mapeamento de materiais, recentragem; testes com carregador falso.
- [ ] 4. `scene-plan.ts` (posições das peças, obstáculos, zonas) e testes (1..30 agentes, corredores).
- [ ] 5. `textures.ts` e `Palette` (piso por zona, tapete, céu, quadros, placas).
- [ ] 6. `furniture.ts` / `station-furniture.ts` renderizando o plano (kit ou fallback).
- [ ] 7. Iluminação e ambiente vivo (`ambient.ts`, luzes, tema) e integração no `engine.ts`.
- [ ] 8. Qualidade (`props`) e trocas de nível sem recarregar.
- [ ] 9. `CREDITS.md`, QA (lint, types:check, test, build), QA manual, status done.

## 7. Riscos e mitigação

- Estilo incoerente: só o Kenney + código no mesmo estilo; pessoas realistas da 030 sob luz física.
- Quadros por segundo: mesclagem por material, `props` por nível, sem luzes pontuais abaixo do alto.
- Quebrar o roteamento: fixture do contrato, `officeObstacles` testado contra o grafo.
- Conflito com a 030 em `CREDITS.md`: só uma seção própria ao final.

## 8. Plano de testes

`layout-contract.test.ts` (estações e serviço idênticos para 1..30), `stations.test.ts` (descanso), `routing.test.ts` (obstáculos do plano e rotas ao descanso), `scene-plan.test.ts`, `kit.test.ts`, `quality.test.ts`, `ambient.test.ts`.

## 9. QA manual

Percorrer /office em alto, médio e baixo, tema claro e escuro, com 1, 10 e 30 agentes; kit indisponível (bloquear `/office/furniture`); `prefers-reduced-motion`. Registrar o que não puder ser medido (GPU real, quadros por segundo).

## 10. Rollout e rollback

Sem dados, API ou configuração. Rollback: reverter os commits da branch; sem o kit a cena segue procedural.
