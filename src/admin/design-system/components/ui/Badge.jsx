import React from 'react';
import { cn } from '../../utils';

const VARIANTS = {
  neutral:
    'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600',
  success:
    'bg-success-light text-success border-success/30 dark:bg-success/20 dark:text-success',
  warning:
    'bg-warning-light text-amber-700 border-warning/30 dark:bg-warning/20 dark:text-amber-300',
  danger:
    'bg-danger-light text-red-700 border-danger/30 dark:bg-danger/20 dark:text-red-300',
  info:
    'bg-info-light text-sky-700 border-info/30 dark:bg-info/20 dark:text-sky-300',
  primary:
    'bg-primary-light text-primary border-primary/30 dark:bg-primary/20 dark:text-primary',
};

const SIZES = {
  sm: 'text-[11px] px-1.5 py-0.5',
  md: 'text-xs px-2 py-0.5',
  lg: 'text-sm px-2.5 py-1',
};

/** Small status pill. */
export default function Badge({ variant = 'neutral', size = 'md', dot = false, className, children, ...props }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap',
        VARIANTS[variant],
        SIZES[size],
        className
      )}
      {...props}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}
