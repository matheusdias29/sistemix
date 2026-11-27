import React from 'react'

export const Card = ({ children, className = '', padding = 'p-6', ...rest }) => {
  return (
    <div
      className={`bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-sm overflow-hidden ${className}`}
      {...rest}
    >
      <div className={padding}>{children}</div>
    </div>
  )
}

Card.Header = ({ children, className = '' }) => (
  <div className={`mb-6 flex items-center justify-between gap-3 ${className}`}>{children}</div>
)

Card.Title = ({ children, className = '' }) => (
  <h3
    className={`text-lg sm:text-xl font-semibold text-gray-900 dark:text-white tracking-tight ${className}`}
  >
    {children}
  </h3>
)

Card.Body = ({ children, className = '' }) => (
  <div className={`${className}`}>{children}</div>
)

Card.Footer = ({ children, className = '' }) => (
  <div className={`mt-6 flex items-start gap-3 ${className}`}>{children}</div>
)
