import React from 'react'

// Bolinha carregando dos botões de salvar (item 9 ditado por MT em 20/12/2026).
// Mesmo padrão visual já usado na loja (ClientsPage/ProductsPage): círculo
// com borda e topo transparente girando. Uso: {saving && <SaveSpinner />}
// dentro do botão, junto do texto "Salvando...".
export default function SaveSpinner({ className = '' }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-4 w-4 shrink-0 rounded-full border-2 border-current border-t-transparent animate-spin ${className}`}
    />
  )
}
