# Plano — Slash commands de agentes no chat

> Spec: .specs/041-chat-slash-commands.md
> Status: done

## 1. Contexto

O `/chat` (spec 040) só roteia pela JEV. A spec 041 deixa o usuário fixar o agente com `/`.

## 2. Objetivo e critérios de aceite

CA1–CA16 da spec. Mapa: popup/filtro/setas/Enter/Esc/estados (CA1–CA6, CA11, CA13, CA14, CA16) em `chat-slash.test.tsx` e `slash-commands.test.ts`; envio com agente (CA7–CA10, CA12) em web + `chat.service.spec.ts` + `flow-chat.eval.ts`; CA15 reaproveita o bloqueio de envio já existente (`busy`).

## 3. Escopo

Dentro: popup, filtro, teclado, `agentId` opcional no `POST /chat`, selo "chosen by you". Fora: o da spec.

## 4. Abordagem técnica

- API: `ChatService.validate` separa `agentId` (uuid) do payload (o schema do run é `strict`); com `agentId`, pula a JEV e exige agente ativo da conta (`findRoutable`); evento `agent` ganha `chosenBy`, `none` ganha `agent_unavailable`.
- Web: helpers puros em `lib/slash-commands.ts`; `SlashMenu`; `chat-page` mantém o agente escolhido e só o considera enquanto o campo traz o comando; Enter/Tab/setas/Esc só interceptados com o popup aberto e fora de composição IME. Nomes com espaço: o comando é `/<nome completo>`.

## 5. Arquivos

`apps/api/src/modules/chat/{chat.service,chat.types}.ts` (+ spec), `apps/api/evals/flow-chat.eval.ts`, `apps/web/src/{pages/chat-page.tsx,components/chat/*,lib/api/chat.ts,lib/slash-commands*.ts,pages/chat-slash.test.tsx}`, docs.

## 6. Passos

- [x] API: agentId, evento e testes
- [x] Web: helpers, popup, página, mensagem
- [x] Testes web e eval
- [x] Docs (BUSINESS, QA, 040, README)

## 7. Riscos e mitigação

Enter acidental (só intercepta com popup aberto); IME (ignora `isComposing`); lista desatualizada (servidor revalida).

## 8–10. Testes, QA, rollout

Ver spec §7 e `.docs/QA.md`. Sem migração nem flag; rollback = reverter o commit.
