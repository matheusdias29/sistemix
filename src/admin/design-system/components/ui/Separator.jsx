import React from 'react';
import { cn } from '../../utils';

/** Horizontal rule with theme-aware color. `vertical` renders a divider inside flex rows. */
export default function Separator({ vertical = false, className, ...props }) {
  return (
    <div
      role="separator"
      className={cn(
        vertical
          ? 'w-px self-stretch bg-gray-200 dark:bg-gray-700'
          : 'h-px w-full bg-gray-200 dark:bg-gray-700',
        className
      )}
      {...props}
    />
  );
}
