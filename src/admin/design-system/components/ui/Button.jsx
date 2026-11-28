import React from 'react';
import { cn } from '../../utils';
import { Loader2 } from 'lucide-react';

const VARIANTS = {
  primary:
    'bg-primary text-white hover:bg-primary-hover active:bg-primary-active shadow-sm focus-visible:ring-primary/50',
  secondary:
    'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50 active:bg-gray-100 focus-visible:ring-gray-400/50 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-600 dark:hover:bg-gray-700 dark:active:bg-gray-650',
  danger:
    'bg-danger text-white hover:bg-red-600 active:bg-red-700 shadow-sm focus-visible:ring-red-400/50',
  ghost:
    'bg-transparent text-gray-600 hover:bg-gray-100 hover:text-gray-800 focus-visible:ring-gray-400/50 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-gray-100',
};

const SIZES = {
  xs: 'h-7 px-2.5 text-xs gap-1',
  sm: 'h-8 px-3 text-sm gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-base gap-2',
};

/**
 * Primary interactive element. Renders a <button> by default; pass `href`
 * to render an <a> styled the same way.
 */
export default function Button({
  variant = 'primary',
  size = 'md',
  href,
  className,
  children,
  loading = false,
  disabled = false,
  leftIcon: LeftIcon,
  rightIcon: RightIcon,
  ...props
}) {
  const classes = cn(
    'inline-flex items-center justify-center rounded-md font-medium transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-gray-900',
    'disabled:opacity-50 disabled:pointer-events-none',
    VARIANTS[variant],
    SIZES[size],
    className
  );

  const content = (
    <>
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        LeftIcon && <LeftIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      {children}
      {RightIcon && !loading && <RightIcon className="h-4 w-4 shrink-0" aria-hidden="true" />}
    </>
  );

  if (href && !disabled && !loading) {
    return (
      <a href={href} className={classes} {...props}>
        {content}
      </a>
    );
  }

  return (
    <button type="button" className={classes} disabled={disabled || loading} {...props}>
      {content}
    </button>
  );
}
