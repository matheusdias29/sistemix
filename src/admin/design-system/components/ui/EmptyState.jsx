import React from 'react';
import { cn } from '../../utils';

/**
 * Friendly placeholder for empty lists / widgets.
 * `icon` is a Lucide component, e.g. `icon={Inbox}`.
 */
export default function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  className,
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'px-4 py-6' : 'px-6 py-12',
        className
      )}
    >
      {Icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700">
          <Icon className="h-6 w-6 text-gray-400 dark:text-gray-500" aria-hidden="true" />
        </div>
      )}
      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-xs text-gray-500 dark:text-gray-400">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
