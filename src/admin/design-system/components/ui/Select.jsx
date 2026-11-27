import { forwardRef, useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils';

/** Labeled native select. */
export const Select = forwardRef(function Select(
  { label, hint, error, options = [], placeholder, containerClassName, className, id, ...props },
  ref
) {
  const autoId = useId();
  const selectId = id || autoId;
  return (
    <div className={cn('w-full', containerClassName)}>
      {label && (
        <label htmlFor={selectId} className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400">
          {label}
        </label>
      )}
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          className={cn(
            'w-full appearance-none rounded-md border border-gray-300 bg-white px-3 py-2 pr-9 text-sm text-gray-900 shadow-sm transition-colors',
            'focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25',
            'dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100',
            error && 'border-danger focus:border-danger focus:ring-danger/25',
            className
          )}
          aria-invalid={error ? true : undefined}
          {...props}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((opt) =>
            typeof opt === 'string' ? (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ) : (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            )
          )}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
          aria-hidden="true"
        />
      </div>
      {error ? (
        <p className="mt-1 text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">{hint}</p>
      ) : null}
    </div>
  );
});

export default Select;
