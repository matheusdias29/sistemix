// Design tokens for the admin module.
//
// Colors are derived from the brand primary #00a65a.
// Tokens are consumed statically (via clsx/tailwind arbitrary values); there is
// no runtime theme provider, so this works alongside `darkMode: 'class'`.

export const colors = {
  // Brand (derived from #00a65a)
  primary: '#00a65a',
  primaryHover: '#007a44',
  primaryActive: '#005c33',
  primaryLight: '#e8f5ee',
  primaryLighter: '#f3faf6',

  // Neutral surface / text (work with darkMode: 'class')
  white: '#ffffff',
  gray50: '#f8fafc',
  gray100: '#f1f5f9',
  gray200: '#e2e8f0',
  gray300: '#cbd5e1',
  gray400: '#94a3b8',
  gray500: '#64748b',
  gray600: '#475569',
  gray700: '#334155',
  gray800: '#1e293b',
  gray900: '#0f1724',

  // Semantic
  success: '#00a65a',
  successLight: '#dcfcee',
  warning: '#f59e0b',
  warningLight: '#fef3c7',
  danger: '#ef4444',
  dangerLight: '#fee2e2',
  info: '#0ea5e9',
  infoLight: '#e0f2fe',

  // Layout
  bg: '#ffffff',
  bgDark: '#0f1724',
  sidebar: '#f6f7f8',
  sidebarDark: '#111827',
  card: '#ffffff',
  cardDark: '#1f2937',
  border: '#e2e8f0',
  borderDark: '#374151',
  text: '#0f1724',
  textDark: '#f3f4f6',
  textMuted: '#64748b',
  textMutedDark: '#9ca3af',
};

export const spacing = {
  xs: '0.5rem',
  sm: '0.75rem',
  md: '1rem',
  lg: '1.5rem',
  xl: '2rem',
  '2xl': '3rem',
};

export const radius = {
  sm: '0.375rem',
  md: '0.5rem',
  lg: '0.75rem',
  xl: '1rem',
  full: '9999px',
};

export const shadows = {
  sm: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
};

export const typography = {
  fontFamily: "'Montserrat', sans-serif",
  fontSize: {
    xs: '0.75rem',
    sm: '0.875rem',
    md: '1rem',
    lg: '1.125rem',
    xl: '1.25rem',
    '2xl': '1.5rem',
    '3xl': '1.875rem',
  },
  fontWeight: {
    normal: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },
  lineHeight: {
    tight: '1.25',
    normal: '1.5',
    relaxed: '1.75',
  },
};

export const zIndex = {
  dropdown: 100,
  sticky: 200,
  modal: 300,
  tooltip: 400,
};

export default { colors, spacing, radius, shadows, typography, zIndex };
