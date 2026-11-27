import { forwardRef, useId } from 'react';
import { cn } from '../../utils';

const SIZES = {
  sm: 'px-2.5 py-1.5 text-xs',
  md: 'px-3 py-2 text-sm',
  lg: 'px-4 py-2.5 text-base',
};

/** Labeled text input. */
export const Input = forwardRef(function Input(
  { label, hint, error, size = 'md', containerClassName, className, id, ...props },
  ref
) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className={cn('w-full', containerClassName)}>
      {label && (
        <label htmlFor={inputId} className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400">
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        className={cn(
          'w-full rounded-md border bg-white text-gray-900 placeholder-gray-400 shadow-sm transition-colors',
          'focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25',
          'dark:bg-gray-900 dark:text-gray-100 dark:placeholder-gray-500',
          error
            ? 'border-danger focus:border-danger focus:ring-danger/25'
            : 'border-gray-300 dark:border-gray-600',
          SIZES[size],
          className
        )}
        aria-invalid={error ? true : undefined}
        {...props}
      />
      {error ? (
        <p className="mt-1 text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">{hint}</p>
      ) : null}
    </div>
  );
});

export default Input;
