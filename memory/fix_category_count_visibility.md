---
name: fix-category-count-visibility
description: Fixed category chip count visibility in dark mode by removing opacity from bg-gray-200 class
metadata:
  type: project
---

Corrigido problema de visibilidade da contagem nos chips de categoria no modo escuro.

**Arquivo alterado:** `src/components/PublicCatalogPage.jsx:827`

**Mudança:** Substituí `bg-gray-200/70 text-gray-500` por `bg-gray-200 text-gray-700`.

**Motivo:** A classe `bg-gray-200/70` usa opacidade (`/70`), o que impede o override de tema escuro em `src/index.css` (linha 21: `.dark .bg-gray-200 { background-color: #374151 !important }`). Sem o override, o fundo permanecia `#f3f4f6` (gray-100) no escuro, e `text-gray-500` ficava `#9ca3af`, perdendo contraste. Removendo a opacidade, `bg-gray-200` recebe corretamente `#374151` no modo escuro, e `text-gray-700` recebe `#e5e7eb`, tornando o número legível em ambos os temas.