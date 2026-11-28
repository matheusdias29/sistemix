# Admin Sidebar Navigation Refactoring Documentation

## Overview

Este documento sumariza a refatoração completa do sistema de navegação e layout da área administrativa (`/admin`) do Sistemix.

## Data

2026-11-27

## Resumo das Decisões de Arquitetura

O painel administrativo continha duas sidebars visíveis em tela simultaneamente:
1. Uma **sidebar externa na extrema esquerda** (do `AdminLayout.jsx`), com visual simplista (ícone quadrado pequeno com 'S', sem descrições nos itens).
2. Uma **sidebar interna** (dentro do `AdminDashboard.jsx`), com design moderno (ícone em gradiente azul/índigo, subtítulo "PAINEL ADMIN", descrições sob cada item, avatar com iniciais em gradiente e botão "Sair" estilizado).

### O que foi feito:
- **A sidebar interna foi promovida para ser a ÚNICA sidebar do sistema**, agora implementada diretamente em `src/admin/components/AdminLayout.jsx`.
- **Todas as funcionalidades reais da aplicação foram transferidas para ela:**
  - Controle de rota/tela via `onViewChange(item.key)`
  - Indicador visual ativo baseado em `currentView === item.key`
  - Dados do usuário autenticado (`user.name`, `user.email`, iniciais no avatar)
  - Função de logout (`onLogout`)
  - Drawer responsivo mobile com overlay e botão fechar (`X`)
- **A sidebar externa antiga foi completamente removida.**
- **A sidebar duplicada dentro de `AdminDashboard.jsx` foi removida**, e o container do dashboard foi limpo para não ter wrappers aninhados com scrollbars duplicadas (`h-screen overflow-hidden`).
- **Componentes mortos foram excluídos:**
  - `AdminSidebar.jsx` (rotas do react-router inexistentes e logout via Firebase auth)
  - `AdminShell.jsx` (sem nenhum uso no projeto)
- **Firebase listeners foram removidos** da barra de navegação (sem requisições desnecessárias em tempo real).

---

## Estrutura da Nova Sidebar Principal (`AdminLayout.jsx`)

### 1. Cabeçalho (Header)
- **Ícone:** Caixa quadrada com cantos arredondados (`rounded-xl`), gradiente de `blue-500` para `indigo-600`, sombra suave e ícone `LayoutDashboard` branco.
- **Marca:** "Sistemix" (em negrito) com subtítulo `PAINEL ADMIN` em caixa alta e tracking aberto.
- **Botão fechar mobile:** Ícone `X` visível apenas em telas menores que `md:`.

### 2. Lista de Navegação (`NAV_ITEMS`)
Cada botão de navegação contém o ícone da seção, o título em destaque, a descrição abaixo e uma seta indicativa quando ativo:

| Chave (`key`) | Label | Descrição | Ícone |
|--------------|-------|-----------|-------|
| `dashboard` | Dashboard | Indicadores e faturamento | `LayoutDashboard` |
| `stores` | Lojas | Lojas cadastradas | `Store` |
| `users` | Usuários | Contas e acessos | `Users` |
| `plans` | Planos | Assinaturas e preços | `CreditCard` |
| `trials` | Em teste | Período de avaliação | `UserCheck` |
| `payments` | Pagamentos | Gateway e faturas | `DollarSign` |
| `notifications` | Notificações | Avisos às lojas | `Bell` |

### 3. Rodapé (Footer)
- **Perfil do Usuário:** Avatar com iniciais em gradiente azul/índigo, nome do usuário (`user?.name` ou 'Administrador') e e-mail.
- **Botão Sair:** Botão com ícone `LogOut` em vermelho com efeito hover suave, executando `onLogout`.

---

## Arquivos Modificados / Removidos

| Arquivo | Status | Descrição |
|---------|--------|-----------|
| `src/admin/components/AdminLayout.jsx` | Modificado | Recebeu o design e estrutura da sidebar interna, unificando navegação, estado ativo, drawer mobile e perfil. |
| `src/admin/pages/AdminDashboard.jsx` | Modificado | Removida a sidebar duplicada e wrappers redundantes (`h-screen overflow-hidden`, `<main>` aninhado). |
| `src/admin/design-system/components/layout/AdminSidebar.jsx` | Excluído | Componente morto com rotas incompatíveis. |
| `src/admin/design-system/components/layout/AdminShell.jsx` | Excluído | Componente não utilizado. |
| `src/admin/design-system/index.js` | Modificado | Removidos os exports de `AdminSidebar` e `AdminShell`. |
| `REFACTORING_DOCUMENTATION.md` | Atualizado | Esta documentação completa das alterações. |

---

## Como Funciona no Código

```jsx
// src/admin/AdminApp.jsx
<AdminLayout
  user={user}
  currentView={view}
  onViewChange={setView}
  onLogout={handleLogout}
>
  {view === 'dashboard' && <AdminDashboard onNavigate={setView} />}
  {view === 'stores' && <ManageStores onManageStore={setManagedStoreId} onOpenSettings={setStoreSettingsId} />}
  {view === 'users' && <ManageUsers />}
  {view === 'plans' && <AdminPlans />}
  {view === 'notifications' && <AdminNotificationsPage adminUser={user} />}
  {view === 'trials' && <AdminTrialUsers />}
  {view === 'payments' && <AdminPayments />}
</AdminLayout>
```

---

## Verificação e Testes Realizados

- [x] Navegação funcional clicando em Dashboard, Lojas, Usuários, Planos, etc.
- [x] Destaque visual (`isActive`) aplicado corretamente no item selecionado.
- [x] Responsividade mobile: drawer abre via botão de menu, fecha com `X` ou clicando no overlay.
- [x] Rodapé exibe as informações do administrador logado e botão Sair funcional.
- [x] Sem erros de compilação ou alertas no console do navegador.

---

## Redesign da Página de Gestão de Lojas (`ManageStores.jsx`)

### O que foi feito:
1. **Cards de Indicadores de Topo (KPIs):**
   - Total de Lojas cadastradas.
   - Proprietários Únicos vinculados.
   - Cidades com Presença atendidas pela plataforma.
   - Ícones estilizados com gradientes temáticos.

2. **Barra de Ferramentas Avançada:**
   - Campo de busca instantânea com botão limpar (`X`) que filtra por nome da loja, dono, e-mail, cidade ou ID.
   - Filtro dropdown por cidade com contagem dinâmica.
   - Alternância entre **Visualização em Grade** (cards modernos) e **Visualização em Tabela** (lista corporativa).

3. **Cards de Lojas Modernos (Grid View):**
   - Avatar com iniciais em gradiente azul/índigo.
   - Botão de cópia rápida do ID da loja com feedback visual de confirmação.
   - Badge de status da loja ("Ativa").
   - Detalhes do proprietário vinculado com micro-avatar.
   - Localização formatada (Cidade - UF) e data de cadastro.
   - Ações rápidas:
     - **Acessar**: abre o PDV / gestão da loja.
     - **Módulos**: gerencia as permissões e páginas liberadas da loja.
     - **Excluir**: abre modal de confirmação com visual de alerta.

4. **Visualização em Tabela (Table View):**
   - Tabela compacta e responsiva para administradores que preferem visão de dados densa.
   - Colunas organizadas: Loja (com avatar e ID), Proprietário (com avatar e e-mail), Localização, Data de Cadastro e Ações.

5. **Modal de Criação de Loja (`CreateStoreModal.jsx`):**
   - Modernizado com suporte completo a dark mode, inputs com cantos arredondados (`rounded-xl`), ícones contextuais e botão com gradiente e loading state.

---

## Redesign da Página de Gestão de Usuários (`ManageUsers.jsx`)

### O que foi feito:
1. **Cards de Indicadores de Topo (KPIs):**
   - **Total de Usuários**: Contagem geral com ícone em gradiente azul.
   - **Usuários Ativos**: Quantidade e porcentagem com acesso liberado (ícone esmeralda).
   - **Lojistas / Donos**: Quantidade de usuários com lojas vinculadas sob gestão (ícone roxo).
   - **Em Teste / Trial**: Quantidade de contas em período de teste (ícone âmbar).

2. **Barra de Ferramentas Avançada:**
   - Busca instantânea que pesquisa por nome, e-mail, telefone (WhatsApp) e ID do usuário.
   - Filtro por status: Todos, Apenas Ativos, Apenas Inativos ou Em Teste/Trial.
   - Alternância entre **Visualização em Grade** (cards modernos) e **Visualização em Tabela** (lista corporativa com `whitespace-nowrap`).

3. **Cards de Usuários (Grid View):**
   - Avatar com iniciais em gradiente azul/índigo.
   - Botão para copiar o ID do usuário com feedback de confirmação.
   - Badge com indicador de status (Ativo / Inativo / Trial).
   - WhatsApp com formatação de telefone e link direto "Conversar" (`wa.me`).
   - Lojas vinculadas calculadas em tempo real via `listenAllStores`.
   - Ações rápidas:
     - **Editar**: abre o modal de edição completo.
     - **Ativar/Desativar**: alternador rápido de status com 1 clique e spinner de carregamento.
     - **Excluir**: abre modal de confirmação com aviso sobre revogação de acessos.

4. **Visualização em Tabela Corporativa (Table View):**
   - Tabela com colunas: Usuário (com avatar e ID), E-mail, WhatsApp (com link direto de chat), Lojas, Status, Data de Cadastro e Ações.

5. **Modal de Criação e Edição de Usuário (`CreateUserModal.jsx`):**
   - Redesenhado com `backdrop-blur`, suporte a dark mode, ícones contextuais em cada campo, controle do switch "Conta Ativa", campos de senha com suporte a criação ou redefinição opcional e botão com gradiente e loading state.

---

## Correção e Redesign da Página de Módulos da Loja (`AdminStoreSettings.jsx`)

### 1. Diagnóstico do Erro de Tela Branca:
- **Causa Raiz 1 (`ReferenceError: React is not defined`)**:
  - No Vite com React 18 sem runtime automático clássico configurado no esbuild, componentes JSX precisam de `import React from 'react'`.
  - Os componentes do design system (`Button.jsx`, `Card.jsx`, `StatCard.jsx`, `Alert.jsx`, `Table.jsx`, etc.) estavam sem esse import, disparando exceção no console do navegador e interrompendo a renderização.
- **Causa Raiz 2 (Estrutura de layout em `AdminApp.jsx`)**:
  - O estado `storeSettingsId` estava renderizando `<AdminStoreSettings>` diretamente no root do app, fora do container do `AdminLayout`, quebrando a navegação e a hierarquia visual.

### 2. Resolução do Erro:
- Adicionado `import React from 'react'` em todos os 11 componentes do design-system: `Button.jsx`, `Card.jsx`, `Skeleton.jsx`, `Alert.jsx`, `Avatar.jsx`, `Badge.jsx`, `EmptyState.jsx`, `Modal.jsx`, `Separator.jsx`, `StatCard.jsx` e `Table.jsx`.
- Atualizado `src/admin/AdminApp.jsx` para renderizar `<AdminStoreSettings>` perfeitamente aninhado dentro do `<AdminLayout>` sob a rota de `stores`, garantindo a sidebar e o header intactos com navegação de retorno fluida via `onExit`.

### 3. Redesign Visual e Funcional de `AdminStoreSettings.jsx`:
- **Barra Superior de Navegação**:
  - Botão de voltar com ícone de seta ("← Voltar para Lojas").
  - Título com badge estilizado exibindo o nome da loja selecionada.
  - Exibição do ID da loja com botão de cópia de 1 clique e feedback visual.
  - Botão principal "Salvar Alterações" com spinner de loading e gradiente azul/índigo.
- **Métricas e KPIs dos Módulos**:
  - **Total de Recursos**: contagem dinâmica de todos os módulos disponíveis (16).
  - **Habilitados**: contagem em tempo real dos recursos liberados para a loja (verde).
  - **Ocultos / Desativados**: contagem dos recursos bloqueados ou ocultos.
- **Barra de Ferramentas e Filtros**:
  - Campo de busca instantânea para localizar módulos por nome, descrição ou categoria.
  - Dropdown com filtro por categorias: *Geral, Vendas & Catálogo, Cadastros, Delivery, Fiscal & Pagamentos, Financeiro, Acessos*.
  - Ações em lote de 1 clique: **"Habilitar Todos"** e **"Desabilitar Todos"**.
- **Cards Interativos de Módulos (Grid View)**:
  - Ícone temático colorido em container com sombra e gradiente.
  - Título e categoria com badge, sem truncamento de texto (`flex-1`).
  - Descrição detalhada sobre o funcionamento do recurso na loja.
  - Interruptores (toggle switches) animados e acessíveis com cor esmeralda (`bg-emerald-500`) quando ativos.
  - O card inteiro é clicável para alternar o status do módulo.
- **Persistência e Feedback**:
  - Salvamento direto no Firestore (`updateStore` atualizando simultaneamente `sidebarPages` e `allowedPages`).
  - Notificação visual de sucesso ou erro.
  - Barra de confirmação inferior adicional para facilitar o salvamento ao final da página.

---

## Alinhamento com a Sidebar da Loja, Mercado Pago e Restrição Fiscal

### 1. Módulos Idênticos às Páginas da Sidebar da Loja:
- Os módulos em `AdminStoreSettings.jsx` foram ajustados para espelhar exatamente os **14 itens da barra lateral do lojista** (`src/components/Sidebar.jsx`):
  1. `inicio`: Início
  2. `termos`: Termos e Condições
  3. `clientes`: Clientes
  4. `produtos`: Produtos
  5. `catalogo`: Catálogo Digital
  6. `vendas`: Vendas
  7. `caixa`: Caixa / PDV
  8. `notas`: Notas Fiscais (NFC-e / NF-e)
  9. `os`: Ordem de Serviço (O.S.)
  10. `areaTecnico`: Área do Técnico
  11. `cpagar`: Contas a Pagar
  12. `creceber`: Contas a Receber
  13. `estatisticas`: Estatísticas
  14. `marketplace`: Marketplace
- Os valores são salvos em `store.sidebarPages` (chave utilizada diretamente na renderização da Sidebar do lojista) e replicados em `allowedPages` para compatibilidade.

### 2. Gateway Exclusivo Mercado Pago para Mensalidades da Sistemix:
- InfinitePay foi completamente removido do sistema.
- A tela de Pagamentos (`AdminPayments.jsx`) e o serviço (`paymentSettings.js`) foram configurados para gerenciar as credenciais do **Mercado Pago** (`mpAccessToken`, `mpPublicKey`, `mpWebhookSecret`, `mpStatementDescriptor`).
- Gateway utilizado **exclusivamente pela Sistemix** para cobrar as mensalidades dos assinantes/lojistas (via PIX e cartão). Lojistas não possuem acesso a essas credenciais.

### 3. Ocultação de Emissão de NF-e e NFC-e em Vendas quando Módulo Fiscal Desativado:
- Em `src/components/SaleDetailModal.jsx` e `src/components/POSPage.jsx`:
  - A permissão do módulo fiscal é validada com base em `store.sidebarPages.notas !== false` e `store.allowedPages.notas !== false`.
  - Caso o módulo de Notas Fiscais esteja desativado ou oculto na loja, os botões **"Emitir NFCe"** e **"Criar NFe"** ficam **completamente ocultos** no modal de detalhes da venda, impedindo tentativas de emissão fiscal pela loja.
  - A função de emissão `handleEmitFiscal` também valida preventivamente a autorização do módulo.




