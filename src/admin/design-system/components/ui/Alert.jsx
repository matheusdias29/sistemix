import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '../../utils';

const VARIANTS = {
  info: {
    container:
      'border-info/30 bg-info-light text-sky-800 dark:border-info/40 dark:bg-info/15 dark:text-sky-200',
    icon: 'text-info',
    Icon: Info,
  },
  success: {
    container:
      'border-success/30 bg-success-light text-emerald-800 dark:border-success/40 dark:bg-success/15 dark:text-emerald-200',
    icon: 'text-success',
    Icon: CheckCircle2,
  },
  warning: {
    container:
      'border-warning/30 bg-warning-light text-amber-800 dark:border-warning/40 dark:bg-warning/15 dark:text-amber-200',
    icon: 'text-warning',
    Icon: AlertTriangle,
  },
  danger: {
    container:
      'border-danger/30 bg-danger-light text-red-800 dark:border-danger/40 dark:bg-danger/15 dark:text-red-200',
    icon: 'text-danger',
    Icon: XCircle,
  },
};

/** Inline callout for contextual messages (form errors, notices, confirmations). */
export default function Alert({ variant = 'info', title, children, className, ...props }) {
  const { container, icon, Icon } = VARIANTS[variant] || VARIANTS.info;
  return (
    <div
      role={variant === 'danger' ? 'alert' : undefined}
      className={cn('flex gap-3 rounded-lg border p-4 text-sm', container, className)}
      {...props}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', icon)} aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'break-words')}>{children}</div>}
      </div>
    </div>
  );
}
