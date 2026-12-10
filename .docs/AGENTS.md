# AGENTS.md — Guia para agentes de código

> **Status:** ativo · **Atualizado em:** 2026-12-09
> **Público:** agentes de IA e pessoas que alteram este repositório.

Este é o **ponto de entrada** da documentação. Define como navegar pelos documentos,
o fluxo obrigatório de trabalho e o que nunca pode ser feito.

---

## 1. Contexto em 30 segundos

- **Produto:** plataforma para gerenciamento de **agentes customizados, personalizados e privados**.
- **Como funciona:** o sistema centraliza o ciclo de vida dos agentes: criar, listar, consultar, atualizar, remover, executar e verificar. O núcleo operacional pedido é **criar, executar, atualizar e verificar** agentes.
- **Repositório:** monorepo **Turborepo** gerenciado com **Bun**, com API em **NestJS 12 (ESM)** e web em **React + Vite**.
- **Estado atual:** fundação do monorepo com `apps/api` (scaffold NestJS com `@nestjs/observe`) `apps/web` (console React + Vite + Tailwind + shadcn/ui, spec 002) e pacotes compartilhados `@repo/eslint-config` e `@repo/typescript-config`.
- **Não implementado:** domínio/endpoints de agentes, execução e verificação reais, persistência, autenticação, interface web, testes de integração do produto e CI.

> **Regra de ouro:** não presuma que uma biblioteca, app, script ou pasta existe. Confirme no
> `package.json` e na árvore de diretórios antes de usar ou documentar.

> **Fonte de verdade:** o `README.md` da raiz descreve setup e comandos; esta pasta contém as
> regras e a documentação técnica do projeto.

---

## 2. Ordem de leitura

| Momento                  | Documento                                                                 |
| ------------------------ | ------------------------------------------------------------------------- |
| Antes de qualquer tarefa | [RULES.md](./RULES.md) e este arquivo                                     |
| Antes de codar           | [DEVELOPMENT.md](./DEVELOPMENT.md) + [ARCHITECTURE.md](./ARCHITECTURE.md) |
| Antes de mexer na API    | [`apps/api/AGENTS.md`](../apps/api/AGENTS.md)                             |
| Antes de finalizar       | [QA.md](./QA.md)                                                          |
| Para entender o produto  | [BUSINESS.md](./BUSINESS.md)                                              |

**Hierarquia em caso de conflito:** `RULES.md` > `AGENTS.md` > documentos técnicos
(`ARCHITECTURE`, `DEVELOPMENT`, `QA`) > `BUSINESS.md`.

Se um documento divergir do código, **não escolha silenciosamente**: o código mostra o estado
atual; os documentos mostram a intenção. Registre a divergência no relatório final e atualize
o documento afetado na mesma tarefa.

---

## 3. Fluxo obrigatório de trabalho

1. **Entender**
   - Leia os documentos da seção 2 e o código diretamente envolvido.
   - Se a tarefa vier de uma spec (`.specs/<numero>-<slug>.md`), leia-a por completo.
   - Se o pedido descrever um épico ou várias features, use a skill `breakdown-specs`.
   - Se a spec ainda não existir, use a skill `create-spec`.
   - Se a spec existir mas estiver incompleta, use a skill `refine-spec`.
   - Se a ideia ou a spec estiver vaga, use a skill `feature-concept`.
2. **Planejar**
   - Crie `.plans/<numero>-<slug>-plan.md` conforme [RULES.md](./RULES.md#1-planejamento-obrigatório).
   - Não implemente antes do plano, exceto nas mudanças triviais previstas em `RULES.md`.
   - Para executar uma spec existente de ponta a ponta, use a skill `implement-me`.
3. **Implementar**
   - Faça a menor mudança possível, seguindo [DEVELOPMENT.md](./DEVELOPMENT.md).
4. **Verificar**
   - Execute os comandos de [QA.md](./QA.md) e faça o QA manual quando houver impacto de comportamento/UI.
5. **Reportar**
   - Entregue o relatório final no formato de [RULES.md](./RULES.md#8-relatório-final-obrigatório).

---

## 4. Regras não negociáveis

- Leia o arquivo antes de editá-lo.
- Não desabilite lint, tipagem ou testes para fazer a tarefa "passar".
- Não commite segredos, tokens, arquivos `.env` ou credenciais.
- Não edite `node_modules`, `.next`, `.turbo`, `dist`, `coverage` ou artefatos gerados.
- Não adicione dependência sem justificar no plano e no relatório.
- Não misture refatoração ampla com feature ou correção.
- Atualize a documentação afetada **na mesma mudança**.
- Código, identificadores, rotas e endpoints em **inglês**; documentação interna (`.docs/`, `.specs/`, `.plans/`) em **PT-BR**.
- Commits seguem **Conventional Commits**.

---

## 5. Mapa da documentação

| Arquivo                                         | Responsabilidade                                             |
| ----------------------------------------------- | ------------------------------------------------------------ |
| [RULES.md](./RULES.md)                          | Regras obrigatórias de processo, escopo, segurança e entrega |
| [ARCHITECTURE.md](./ARCHITECTURE.md)            | Estrutura do monorepo, stack, camadas e decisões             |
| [BUSINESS.md](./BUSINESS.md)                    | Problema, proposta de valor e escopo do produto              |
| [DEVELOPMENT.md](./DEVELOPMENT.md)              | Padrões de engenharia, testes e convenções                   |
| [QA.md](./QA.md)                                | Comandos, verificações e Definition of Done                  |
| [`apps/api/AGENTS.md`](../apps/api/AGENTS.md)   | Orientações específicas do NestJS e da API                   |
| [`README.md`](../README.md)                     | Setup e comandos do monorepo                                 |
| [`.specs/README.md`](../.specs/README.md)       | Convenções e índice de specs                                 |
| [`.specs/_template.md`](../.specs/_template.md) | Template canônico de spec                                    |
