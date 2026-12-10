# 002 - Atualização da documentação de contexto do produto

- **Status:** done
- **Data:** 2026-12-09
- **Relacionado:** `.docs/`, `README.md`, `apps/api/README.md`

## 1. Contexto e problema

O produto foi definido como um monorepo com API Nest.js e web React.js + Vite
para gerenciar agentes customizados/personalizados/privados. O ciclo de vida
central do produto é: criar, executar, atualizar e verificar agentes (com
listagem e remoção como suporte).

Os documentos em `.docs/` já existiam, mas apresentavam corrupção de encoding
(mojibake) e precisavam ser revisados para refletir com clareza esse contexto.

## 2. Objetivo e critérios de aceite

- [x] `.docs/` descreve o produto como gerenciador de agentes
      customizados/personalizados/privados.
- [x] O ciclo de vida (criar, listar, atualizar, remover, executar, verificar)
      está explícito e coerente entre os documentos.
- [x] Stack monorepo (Turborepo + Bun), API (NestJS) e web (React + Vite,
      planejado) está consistente.
- [x] Corrupção de encoding dos arquivos `.docs/` corrigida.
- [x] Links relativos e comandos citados conferidos.

## 3. Escopo

### Inclui

- Reescrita limpa (UTF-8) de `.docs/AGENTS.md`, `.docs/BUSINESS.md`,
  `.docs/ARCHITECTURE.md`, `.docs/DEVELOPMENT.md`, `.docs/QA.md`,
  `.docs/RULES.md`.
- Ajustes pontuais em `README.md` e `apps/api/README.md` se necessários.
- Atualização de `.plans/README.md`.

### Fora de escopo

- Implementação de features, API, web ou persistência.
- Mudança de dependências/configurações.
- Criação de specs de domínio.

## 4. Abordagem técnica

1. Ler todos os documentos e identificar divergências/encoding corrompido.
2. Reescrever `.docs/` com conteúdo alinhado ao contexto informado.
3. Validar links relativos e consistência com `package.json`/código.

## 5. Arquivos/áreas previstos

- `.docs/AGENTS.md`
- `.docs/ARCHITECTURE.md`
- `.docs/BUSINESS.md`
- `.docs/DEVELOPMENT.md`
- `.docs/QA.md`
- `.docs/RULES.md`
- `.plans/002-atualizacao-documentacao-contexto-plan.md`
- `.plans/README.md`

## 6. Riscos e mitigação

| Risco                               | Mitigação                                                               |
| ----------------------------------- | ----------------------------------------------------------------------- |
| Alterar regra normativa sem querer  | Preservar significado de `RULES.md`; apenas corrigir encoding e clareza |
| Prometer features não implementadas | Manter status ✅/🔲 e decisões em aberto                                |
| Encoding quebrar novamente          | Gravar arquivos em UTF-8                                                |

## 7. Plano de testes e QA

- Manual: conferir links relativos, comandos citados e coerência entre docs.
- Automatizado: não aplicável (somente documentação); registrar dispensa.

## 8. Resultado

- Documentação `.docs/` reescrita em UTF-8 limpo, alinhada ao contexto do produto.
- QA automatizado não executado por ser alteração exclusiva de documentação
  (sem impacto em código executável).
