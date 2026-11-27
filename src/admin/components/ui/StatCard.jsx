import React from 'react'

export const StatCard = ({
  title,
  value,
  subtitle,
  icon: Icon,
  color = 'blue',
  trend,
  className = '',
}) => {
  const colors = {
    blue: 'from-blue-500 to-blue-600 text-blue-600 dark:text-blue-400 ring-blue-500/30',
    green: 'from-green-500 to-green-600 text-green-600 dark:text-green-400 ring-green-500/30',
    amber: 'from-amber-500 to-amber-600 text-amber-600 dark:text-amber-400 ring-amber-500/30',
    red: 'from-red-500 to-red-600 text-red-600 dark:text-red-400 ring-red-500/30',
    purple: 'from-purple-500 to-purple-600 text-purple-600 dark:text-purple-400 ring-purple-500/30',
    indigo: 'from-indigo-500 to-indigo-600 text-indigo-600 dark:text-indigo-400 ring-indigo-500/30',
  }

  const colorClass = colors[color] || colors.blue

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800 bg-gradient-to-br from-white to-gray-50 dark:from-gray-900 dark:to-gray-950 p-6 sm:p-8 shadow-sm ${className}`}
    >
      <div className="absolute -right-4 -top-4 w-20 h-20 rounded-full opacity-50 blur-2xl bg-blue-200" />
      <div className="relative z-10 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-gray-600 dark:text-gray-400">{title}</p>
          <div
            className={`p-2.5 rounded-xl ${colorClass.replace('text-', 'bg-').replace('dark:text-', 'dark:bg-')}`}
            style={{ opacity: 0.15 }}
          >
            {Icon ? <Icon className="w-5 h-5" /> : null}
          </div>
        </div>
        <div className="flex items-baseline gap-1">
          <span className="text-3xl sm:text-4xl font-extrabold text-gray-900 dark:text-white tracking-tight">
            {value}
          </span>
          {subtitle && <span className="text-sm font-medium text-gray-500 dark:text-gray-400">{subtitle}</span>}
        </div>
        {trend && (
          <div className="mt-1 flex items-center gap-1">
            <span
              className={`text-xs font-semibold ${
                trend.up
                  ? 'text-green-600 dark:text-green-400'
                  : trend.down
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              {trend.up ? '▲' : trend.down ? '▼' : '●'} {trend.value}
            </span>
            <span className="text-xs text-gray-500 dark:text-gray-500/60">{trend.label}</span>
          </div>
        )}
      </div>
    </div>
  )
}

export const StatGrid = ({ children, className = '' }) => {
  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 ${className}`}
    >
      {children}
    </div>
  )
}
