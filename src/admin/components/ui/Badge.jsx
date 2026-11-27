import React from 'react'

const variants = {
  active: 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-800',
  pending: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  atraso: 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
  atrasado: 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
  canceled: 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700',
  cancelado: 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700',
  ativo: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  default: 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700',
}

export const Badge = ({ status, className = '', ...rest }) => {
  const base =
    'inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-medium border transition-colors'
  const variantClass = variants[status] || variants.default
  return (
    <span className={`${base} ${variantClass} ${className}`} {...rest}>
      {status}
    </span>
  )
}

export const StatusBadge = ({ label = 'Sem status', className = '', ...rest }) => {
  const key = String(label || '').toLowerCase()
  const variantClass = variants[key] || variants.default
  const base =
    'inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-medium border transition-colors'
  return (
    <span className={`${base} ${variantClass} ${className}`} {...rest}>
      {label}
    </span>
  )
}
