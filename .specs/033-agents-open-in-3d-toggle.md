# 033 - Toggle "abrir no 3D" ao executar um agente

- **Status:** approved
- **Data:** 2026-12-17
- **Atualizado em:** 2026-12-17 (fatia 4 de 6 do épico "escritório 3D, rodada 2")
- **Aprovação:** **aprovada pelo usuário no chat em 2026-12-17** (corte do épico, download de pacotes CC0 e execução com `orchestrate-me`).
- **Depende de:** 032
- **Mapa:** [030-agents-office-v2-breakdown.md](../.plans/030-agents-office-v2-breakdown.md)
- **Relacionado:** [032-agents-office-prompt-panel.md](./032-agents-office-prompt-panel.md), [027-agents-3d-office-scene.md](./027-agents-3d-office-scene.md)

## 1. Contexto e problema

Com o escritório 3D e o prompt no painel (spec 032), quem executa um agente pela página do agente continua vendo só texto. Para a demonstração, o usuário quer **escolher** se, ao enviar um prompt, vai direto para o escritório: ligado, a execução acontece no 3D; desligado, tudo segue como hoje.

## 2. Objetivo

Ao final desta entrega, a página do agente tem um **toggle "Abrir no 3D"** ao lado da execução. Com o toggle ligado, **ao enviar o prompt** o usuário é levado ao escritório com o agente selecionado e a execução em andamento no painel; desligado, a execução permanece na página, sem mudança.

## 3. Escopo

### Inclui

- Toggle "Abrir no 3D" no painel de execução da página do agente, **desligado por padrão**, com a escolha lembrada neste navegador.
- Com o toggle ligado, ao enviar o prompt (botão ou atalho de envio): navega para o escritório, seleciona o agente, abre o painel (032) e **inicia a execução a partir de lá** com o prompt digitado. Digitar não muda de tela.
- **Link direto** para o escritório com um agente selecionado (usado por esta navegação e útil para compartilhar com a própria conta).
- Quando a cena 3D não está disponível (sem WebGL, spec 027), o toggle explica e a execução continua na página.
- Caminho de volta do escritório à página do agente (link já existente no painel, se houver; senão, incluído aqui).

### Fora de escopo

- Navegar ao primeiro caractere digitado (decisão: só ao enviar).
- Toggle na listagem de agentes ou em outras telas.
- Executar o agente em segundo plano e abrir o 3D só para observar.
- Sincronizar a preferência entre dispositivos (fica no navegador).

## 4. Requisitos e critérios de aceite

- [ ] **CA1:** dado o toggle desligado, quando o usuário envia o prompt, então a execução acontece na própria página, exatamente como hoje.
- [ ] **CA2:** dado o toggle ligado, quando o usuário digita no campo, então nada muda de tela; ao enviar, vai para o escritório com o agente selecionado e a execução do prompt digitado em andamento no painel.
- [ ] **CA3:** dado a navegação ao escritório, quando a página recarrega ou o usuário volta e avança no histórico, então o prompt **não é executado de novo** (nenhuma execução duplicada) e o agente continua selecionado.
- [ ] **CA4:** dado o toggle, quando o usuário o liga ou desliga e recarrega a página, então a escolha se mantém neste navegador, e começa desligado em um navegador novo.
- [ ] **CA5:** dado um link direto para o escritório com um agente que não existe ou é de outra conta, quando abre, então nenhum agente é selecionado e aparece um aviso, sem revelar se o agente existe (spec 016).
- [ ] **CA6:** dado um agente inativo ou um erro antes de iniciar (guardrail, limite), quando o usuário envia com o toggle ligado, então o erro aparece no painel do escritório, como na página, e nenhum run inicia.
- [ ] **CA7:** dado um navegador sem WebGL, quando o toggle está ligado, então o envio executa na página com um aviso curto, sem perder o prompt.
- [ ] **CA8:** dado o toggle, quando navegado por teclado, então tem rótulo, estado anunciado e é acessível sem mouse.

## 5. Contratos / impacto técnico

- **API/endpoints e modelo de dados:** não aplicável (preferência só no navegador).
- **UI:** painel de execução da página do agente; rota do escritório com agente selecionado; painel da spec 032.
- **Configuração/env:** nenhuma.

## 6. Riscos e dependências

- **Riscos:** execução duplicada ao recarregar (CA3; mitigação: o prompt passado na navegação é consumido uma única vez); prompt longo perdido na navegação (mitigação: guardar em memória da sessão, nunca na URL, por privacidade).
- **Dependências:** spec 032 (painel com prompt), spec 027 (rota e seleção).

## 7. Plano de testes

- **Testes automatizados:** toggle ligado e desligado, persistência, navegação ao enviar sem executar duas vezes, link direto inválido, sem WebGL, acessibilidade do toggle.
- **QA manual:** digitar com o toggle ligado e conferir que só o envio navega; recarregar o escritório e confirmar que não reexecuta; voltar ao agente.

## 8. Decisões abertas

1. **Texto do prompt na navegação:** nunca na URL (privacidade); guardado só na sessão do navegador. _Dono:_ plano.
