# RULES.md — Regras do projeto

> **Normativo.** Em caso de conflito, este documento prevalece sobre os demais.
> **Status:** ativo · **Atualizado em:** 2026-12-09

Estas regras valem para qualquer pessoa ou agente que altere o repositório.

---

## 1. Planejamento obrigatório

Antes de iniciar qualquer desenvolvimento:

1. Crie um plano em `.plans/<numero>-<slug>-plan.md`.
2. Use a skill `feature-concept` para levantar requisitos **quando ela estiver disponível**.
   Caso contrário, faça as perguntas manualmente e registre as respostas no plano.
3. O plano deve conter, no mínimo:
   - Contexto e problema
   - Objetivo e critérios de aceite
   - Escopo e fora de escopo
   - Abordagem técnica
   - Arquivos/áreas previstos
   - Riscos e mitigação
   - Plano de testes e QA manual
4. Se o escopo mudar durante a execução, atualize o plano antes de continuar.
5. Mudanças triviais (typo, link quebrado, formatação) dispensam plano; registre a dispensa no relatório final.
6. Specs de feature ficam em `.specs/<numero>-<slug>.md` e seguem o template [`.specs/_template.md`](../.specs/_template.md).

---

## 2. Escopo e mudanças

- Faça a **menor mudança** que resolve o problema.
- Não faça refatorações, renomeações ou formatações fora do escopo.
- Não adicione dependências sem justificar custo, alternativa e impacto.
- Não altere código gerado nem pastas ignoradas (`node_modules`, `.next`, `.turbo`, `dist`, `coverage`).
- Se encontrar um problema adjacente, registre-o; não o corrija "de carona".

---

## 3. Qualidade

- **É proibido** desabilitar lint, tipagem ou testes para concluir uma tarefa.
- Não use `any`, `@ts-ignore` ou `eslint-disable` sem justificativa explícita no código e no relatório.
- Toda mudança de comportamento deve incluir ou atualizar testes.
- Siga [DEVELOPMENT.md](./DEVELOPMENT.md) para arquitetura, nomenclatura e padrões.

---

## 4. Documentação

- Documentação interna (`.docs/`, `.specs/`, `.plans/`) em **PT-BR**.
- Código, identificadores, rotas, endpoints e textos de produto em **en-US**.
- Atualize o documento afetado na **mesma mudança** de código.
- Evite duplicar informação entre documentos: referencie o documento dono do assunto.
- Todo comando citado deve existir no `package.json` ou estar marcado como **planejado**.
- Todo link relativo criado deve apontar para arquivo existente e ser conferido antes de entregar.
- Use a legenda de status: ✅ implementado · 🔲 planejado · ⛔ fora de escopo.

---

## 5. Segurança e privacidade

- Segredos apenas em variáveis de ambiente; **nunca** no código, em logs, documentação ou no Git.
- Valide entradas na borda do sistema (API, formulários, variáveis de ambiente).
- Não registre PII, tokens ou payloads sensíveis em logs.
- Aplique menor privilégio em tokens e credenciais.

---

## 6. Git

- Commit messages seguem **Conventional Commits**: `<tipo>(<escopo opcional>): <descrição>`.
- Tipos aceitos: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` e `revert`.
- Descrição em inglês, no imperativo, sem ponto final.
- O hook `commit-msg` do Lefthook valida a mensagem com **commitlint**.
- Não commite `.env`, credenciais ou artefatos de build.
- Não reescreva histórico compartilhado nem use `push --force` em branches de outras pessoas.
- Antes de finalizar, confira `git status` e remova arquivos acidentais.

---

## 7. Proibições explícitas

- ⛔ Instalar dependência "para testar" sem registrar no relatório.
- ⛔ Alterar regras de negócio sem atualizar `BUSINESS.md`.
- ⛔ Alterar arquitetura sem atualizar `ARCHITECTURE.md`.
- ⛔ Declarar tarefa concluída sem executar [QA.md](./QA.md).

---

## 8. Relatório final obrigatório

Ao final de **cada interação**, entregue os cinco itens abaixo, nesta ordem:

### 8.1 Decisões arquiteturais

O que foi decidido e por quê. Inclua trade-offs e alternativas descartadas.

### 8.2 QA manual

Passo a passo reproduzível:

```md
1. Ação: <o que fazer>
   Esperado: <resultado>
   Resultado: <ok | falha + evidência>
```

### 8.3 Arquivos modificados

Lista de caminhos criados, alterados ou removidos.

### 8.4 Bibliotecas instaladas

Nome, versão e motivo. Se nenhuma, escreva "nenhuma".

### 8.5 Racionais

Justificativa das escolhas de implementação, mudanças e omissões relevantes.
