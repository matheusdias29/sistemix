import React from 'react';
import { cn } from '../../utils';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

const TONE_CLASSES = {
  primary: 'bg-primary/10 text-primary',
  info: 'bg-info/10 text-info',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
  neutral: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

/**
 * Single metric tile: icon + label + value + optional trend / delta.
 * `onClick` makes the card a clickable drill-through target.
 */
export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'primary',
  trend, // 'up' | 'down' | undefined
  delta, // display string, e.g. "+12%"
  onClick,
  footer,
  className,
}) {
  const interactive = Boolean(onClick);
  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (interactive && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
      className={cn(
        'rounded-lg border border-gray-200 bg-white p-5 shadow-sm transition-shadow dark:border-gray-700 dark:bg-gray-800',
        interactive && 'cursor-pointer hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-gray-500 dark:text-gray-400">{label}</p>
          <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100">{value}</p>
        </div>
        {Icon && (
          <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-md', TONE_CLASSES[tone])}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
        )}
      </div>
      {(delta || trend) && (
        <p className="mt-2 flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
          {trend === 'up' && <ArrowUpRight className="h-3.5 w-3.5 text-success" aria-hidden="true" />}
          {trend === 'down' && <ArrowDownRight className="h-3.5 w-3.5 text-danger" aria-hidden="true" />}
          {delta}
        </p>
      )}
      {footer && <div className="mt-2 text-xs text-gray-400 dark:text-gray-500">{footer}</div>}
    </div>
  );
}

/** Responsive grid for StatCards: 1 col mobile → 2 sm → 4 xl. */
export function StatGrid({ children, className }) {
  return (
    <div className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4', className)}>
      {children}
    </div>
  );
}

export default StatCard;
