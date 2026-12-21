import React from 'react'
import { ArrowLeft } from 'lucide-react'

// Setinha de voltar padrao das telas de Configuracoes
// (mesmo estilo que ja existia em Formas de Pagamento).
export default function BackButton({ onClick, className = '', iconClassName = 'text-gray-600' }) {
  if (!onClick) return null
  return (
    <button
      type="button"
      onClick={onClick}
      title="Voltar"
      aria-label="Voltar"
      className={`p-2 hover:bg-gray-100 rounded-full transition-colors shrink-0 ${className}`}
    >
      <ArrowLeft size={20} className={iconClassName} />
    </button>
  )
}
