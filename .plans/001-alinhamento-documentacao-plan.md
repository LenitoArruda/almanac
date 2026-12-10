# 001 - Alinhamento da documentação com o estado real do projeto

- **Status:** done
- **Data:** 2026-12-09
- **Relacionado:** `.docs/`, `README.md`, `apps/api/README.md`

## 1. Contexto e problema

O projeto é um monorepo Turborepo + Bun com `apps/api` (NestJS) e `apps/web`
(React + Vite) planejado. O objetivo do produto é gerenciar agentes
customizados/personalizados/privados: criar, executar, atualizar e verificar.

A documentação em `.docs/` já existe, mas precisava ser conferida contra o código
real para não prometer estruturas, comandos ou capacidades que ainda não estavam
implementadas (por exemplo: web inexistente, domínio de agentes não iniciado,
observabilidade presente na API e não documentada).

## 2. Objetivo e critérios de aceite

- [x] `.docs/` descreve o estado real do monorepo e do scaffold da API.
- [x] Operações de produto incluem execução de agentes (marcada como pendente).
- [x] Stack, ambiente, comandos e observabilidade estão documentados sem inventar
      funcionalidades.
- [x] `README.md` da raiz e `apps/api/README.md` ficam consistentes com `.docs/`.
- [x] Links relativos e comandos citados existem no repositório/`package.json`.

## 3. Escopo

### Inclui

- Revisão de `.docs/AGENTS.md`, `ARCHITECTURE.md`, `BUSINESS.md`,
  `DEVELOPMENT.md`, `QA.md` e `RULES.md` (somente se necessário).
- Atualização dos READMEs da raiz e de `apps/api` para refletir stack, setup,
  ambiente e estado atual.
- Registro do plano e atualização do índice de planos.

### Fora de escopo

- Implementar domínio, endpoints, persistência, autenticação ou o app web.
- Alterar código de aplicação, dependências, `.env.example` ou configurações.
- Criar specs de features.

## 4. Abordagem técnica

1. Comparar cada documento com `package.json`, `turbo.json`, `apps/api` e
   `packages/`.
2. Corrigir divergências (versões, estrutura, comandos, status ✅/🔲).
3. Adicionar seções ausentes: execução de agentes, variáveis de ambiente,
   portas, NestJS 12/ESM e NestJS Observe.
4. Validar links e rodar os gates de QA disponíveis (lint, types, test, build).

## 5. Arquivos/áreas previstos

- `.docs/AGENTS.md`
- `.docs/ARCHITECTURE.md`
- `.docs/BUSINESS.md`
- `.docs/DEVELOPMENT.md`
- `.docs/QA.md`
- `README.md`
- `apps/api/README.md`
- `.plans/README.md`
- `.plans/001-alinhamento-documentacao-plan.md`

## 6. Riscos e mitigação

| Risco                                                         | Mitigação                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Documentar execução de agentes como implementada              | Marcar explicitamente como 🔲 e registrar a definição como decisão aberta |
| Prometer CORS a partir de `WEB_ORIGIN`                        | Documentar que a variável está reservada e ainda não é consumida          |
| Divergência entre porta padrão (3000) e `.env.example` (3333) | Documentar as duas situações                                              |
| Duplicar informação entre docs                                | Referenciar o documento dono do assunto                                   |

## 7. Plano de testes e QA

- Automatizado: `bun run lint`, `bun run types:check`, `bun run test`,
  `bun run build`.
- Manual: conferir links relativos, comandos citados e leitura cruzada entre
  `.docs/`, READMEs e código.

## 8. Resultado

- `bun install`: executado para sincronizar o lockfile (dependências de lint,
  hooks e commitlint não estavam instaladas).
- `bun run types:check`: passou.
- `bun run test`: passou (1 arquivo, 1 teste).
- `bun run test:e2e`: passou (1 arquivo, 1 teste).
- `bun run build`: passou.
- `bun run lint`: bloqueado por avisos pré-existentes no scaffold da API
  (globais de Node/Vitest e variáveis de ambiente não declaradas). Não faz parte
  do escopo desta tarefa; registrado no relatório final.
- Links relativos conferidos por script: nenhum link quebrado.
