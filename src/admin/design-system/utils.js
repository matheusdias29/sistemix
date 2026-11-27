import clsx from 'clsx';

/**
 *Tiny shared helpers for the admin design system.
 */

/** Merge conditional class names (thin wrapper so pages don't import clsx directly). */
export function cn(...args) {
  return clsx(...args);
}

/** Format a number as BRL currency. */
export function formatMoney(value) {
  const n = Number(value || 0);
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Safely convert a Firestore value (Timestamp | Date | ISO string | millis) to a Date, or null. */
export function toDate(value) {
  if (!value) return null;
  if (value.toDate && typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Format a date as dd/MM/yyyy (pt-BR short form). */
export function formatDate(value) {
  const d = toDate(value);
  if (!d) return '—';
  return d.toLocaleDateString('pt-BR');
}

/** Format a date as dd/MM/yyyy HH:mm. */
export function formatDateTime(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Convert a Date to an `yyyy-MM-dd` string for <input type="date">. */
export function toDateInputValue(value) {
  const d = toDate(value);
  if (!d) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Initials from a full name ("Maria Souza" -> "MS"). */
export function initialsOf(name) {
  if (!name) return '?';
  return name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}
