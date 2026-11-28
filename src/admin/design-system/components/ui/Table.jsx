import React from 'react';
import { cn } from '../../utils';

/** Scrollable table surface with border + rounded corners. */
export function Table({ className, children, tableProps, ...props }) {
  return (
    <div className={cn('w-full overflow-x-auto', className)} {...props}>
      <table className="w-full min-w-[480px] text-left text-sm" {...tableProps}>
        {children}
      </table>
    </div>
  );
}

/** Header row wrapper. */
export function TableHead({ className, children, ...props }) {
  return (
    <thead
      className={cn('bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-750 dark:text-gray-400', className)}
      {...props}
    >
      {children}
    </thead>
  );
}

/** Body row wrapper. */
export function TableBody({ className, children, ...props }) {
  return (
    <tbody
      className={cn('divide-y divide-gray-100 dark:divide-gray-700', className)}
      {...props}
    >
      {children}
    </tbody>
  );
}

/**
 * Data row. `onClick` makes it interactive (hover bg + cursor) —
 * keep rows static and put actions in a cell when possible.
 */
export function TableRow({ className, onClick, children, ...props }) {
  const interactive = Boolean(onClick);
  return (
    <tr
      onClick={onClick}
      className={cn(
        'bg-white transition-colors dark:bg-gray-800',
        interactive && 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-750',
        className
      )}
      {...props}
    >
      {children}
    </tr>
  );
}

/** Header cell. */
export function TableHeaderCell({ className, children, ...props }) {
  return (
    <th
      scope="col"
      className={cn(
        'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide whitespace-nowrap',
        className
      )}
      {...props}
    >
      {children}
    </th>
  );
}

/** Body cell. */
export function TableCell({ className, children, ...props }) {
  return (
    <td
      className={cn('px-4 py-3 text-sm text-gray-700 dark:text-gray-300 align-middle', className)}
      {...props}
    >
      {children}
    </td>
  );
}
