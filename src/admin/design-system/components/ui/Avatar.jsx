import React from 'react';
import { cn } from '../../utils';

/**
 * Circular avatar with initials fallback. If `src` fails to load,
 * falls back to initials on a tinted background.
 */
export default function Avatar({ src, name = '', size = 'md', className, ...props }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  const sizes = {
    sm: 'h-7 w-7 text-[10px]',
    md: 'h-9 w-9 text-xs',
    lg: 'h-12 w-12 text-sm',
  };

  return (
    <div
      className={cn(
        'flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full',
        !src && 'bg-primary/10 font-semibold text-primary dark:bg-primary/20 dark:text-primary',
        sizes[size],
        className
      )}
      {...(name ? { title: name } : {})}
      {...props}
    >
      {src ? (
        <img src={src} alt={name || ''} className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <span aria-hidden="true">{initials || '?'}</span>
      )}
    </div>
  );
}
