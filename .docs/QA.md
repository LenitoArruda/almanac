# QA.md — Verificação e Definition of Done

> **Status:** ativo · **Atualizado em:** 2026-12-09

Este documento define como validar mudanças no projeto.

---

## 1. Comandos existentes

Execute na raiz do monorepo:

| Comando               | O que faz                                                  |
| --------------------- | ---------------------------------------------------------- |
| `bun run lint`        | Lint em todos os workspaces                                |
| `bun run code:fix`    | ESLint `--fix` + Prettier                                  |
| `bun run types:check` | Checagem de tipos                                          |
| `bun run test`        | Testes unitários (Vitest)                                  |
| `bun run test:watch`  | Testes em modo watch                                       |
| `bun run test:e2e`    | Testes end-to-end                                          |
| `bun run evals`       | Evals de segurança, isolamento, limites e guardrails (API) |
| `bun run build`       | Build dos workspaces                                       |
| `bun run format`      | Formata `**/*.{ts,tsx,md}` com Prettier                    |

Comandos por workspace (exemplos):

```sh
bunx turbo run lint --filter=api
bunx turbo run types:check --filter=api
bunx turbo run test --filter=api
bunx turbo run test:e2e --filter=api
bunx turbo run build --filter=api
```

---

## 2. Checklist mínimo antes de finalizar

- [ ] `bun run lint` passou.
- [ ] `bun run types:check` passou.
- [ ] `bun run test` passou (ou foi registrado bloqueio real).
- [ ] `bun run test:e2e` passou quando a mudança afetar a API.
- [ ] `bun run evals` passou quando a mudança afetar a API (rotas, autenticação, dados por conta, limites de custo e tempo dos runs, guardrails de entrada e saída).
- [ ] `bun run build` passou.
- [ ] Mudança de comportamento tem teste.
- [ ] Documentação afetada foi atualizada.
- [ ] Links relativos e comandos citados na documentação foram conferidos.
- [ ] Nenhum segredo/`.env` ou artefato gerado foi incluído.

> Se algum comando não puder ser executado, registre o motivo, o impacto e a evidência.

---

## 3. QA manual (quando aplicável)

Para mudanças de API:

```md
0. Ação: criar .env a partir de .env.example e rodar `bun run dev`
   Esperado: API disponível em http://localhost:3333 (ou 3000 sem .env)
   Resultado: <ok | falha>

1. Ação: chamar `GET /`
   Esperado: 200 com `Hello World!` (endpoint atual do scaffold)
   Resultado: <ok | falha>

2. Ação: chamar o endpoint alterado com payload válido
   Esperado: resposta e status corretos
   Resultado: <ok | falha>

3. Ação: chamar com payload inválido
   Esperado: erro de validação previsível, sem detalhes internos
   Resultado: <ok | falha>
```

Para mudanças de UI (`apps/web`):

- validar desktop (1440 px) e mobile (360 px), nos temas claro e escuro
- validar `prefers-reduced-motion`
- validar navegação por teclado
- validar estados de loading/erro/vazio
- validar textos em en-US

---

## 4. Definition of Done (DoD)

Uma tarefa só está concluída quando:

- [ ] O escopo pedido foi atendido.
- [ ] O código está consistente com os padrões do projeto.
- [ ] Lint, types, testes e build relevantes passaram.
- [ ] Docs afetadas foram atualizadas.
- [ ] O relatório final foi entregue (decisões, QA manual, arquivos, libs, racionais).
