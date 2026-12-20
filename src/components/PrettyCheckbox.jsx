import React from 'react'

// Caixinha de seleção bonitinha (pedido MT 20/12): arredondada, verde com
// check branco quando marcada. NÃO é switch de propósito — switch passa
// ideia de ligado/desligado salvo e confundiria com destaque/ativo.
// Uso em todo o código onde há checkbox de marcar/selecionar.
// O wrapper tem altura fixa e o input é block sem margem, para o centro da
// caixinha bater com o centro do texto ao lado (container flex items-center).
const PrettyCheckbox = React.forwardRef(function PrettyCheckbox(
  { checked, indeterminate, disabled, onChange, onClick, id, ariaLabel, title, className = '' },
  ref
) {
  return (
    <span className={`relative inline-flex h-6 w-6 shrink-0 items-center justify-center align-middle leading-none ${className}`}>
      <input
        type="checkbox"
        id={id}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        checked={checked}
        ref={el => {
          if (el) el.indeterminate = !!indeterminate
          if (typeof ref === 'function') ref(el)
          else if (ref) ref.current = el
        }}
        onChange={onChange}
        onClick={onClick}
        className="peer block h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-md border-2 border-gray-300 bg-white m-0 transition-colors checked:border-green-500 checked:bg-green-500 indeterminate:border-green-500 indeterminate:bg-green-500 hover:border-green-400 focus:outline-none focus:ring-2 focus:ring-green-500/40 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-500 dark:bg-gray-700 dark:checked:border-green-500 dark:checked:bg-green-500"
      />
      <svg
        viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"
        className={`pointer-events-none absolute h-3.5 w-3.5 transition-opacity ${(checked || indeterminate) ? 'opacity-100' : 'opacity-0'}`}
      >
        {indeterminate && !checked
          ? <path d="M5 12h14" />
          : <path d="M20 6L9 17l-5-5" />}
      </svg>
    </span>
  )
})

export default PrettyCheckbox
