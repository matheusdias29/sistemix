import React from 'react';
import { cn } from '../../utils';

/** Base surface container. */
export function Card({ className, children, ...props }) {
  return (
    <div
      className={cn(
        'rounded-lg border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/** Top section with bottom border; typically holds CardTitle + actions. */
export function CardHeader({ className, children, ...props }) {
  return (
    <div
      className={cn('flex items-center justify-between gap-3 border-b border-gray-200 px-5 py-4 dark:border-gray-700', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardTitle({ className, children, ...props }) {
  return (
    <h3 className={cn('text-sm font-semibold text-gray-900 dark:text-gray-100', className)} {...props}>
      {children}
    </h3>
  );
}

export function CardBody({ className, children, ...props }) {
  return (
    <div className={cn('px-5 py-4', className)} {...props}>
      {children}
    </div>
  );
}

export function CardFooter({ className, children, ...props }) {
  return (
    <div
      className={cn('flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-3 dark:border-gray-700', className)}
      {...props}
    >
      {children}
    </div>
  );
}

export default Card;
