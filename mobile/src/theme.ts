import React from 'react';

export type ThemeMode = 'light' | 'dark';

export interface Palette {
  primary: string;
  primaryDark: string;
  primarySoft: string;
  bg: string;
  card: string;
  text: string;
  sub: string;
  muted: string;
  border: string;
  danger: string;
  warning: string;
  warningSoft: string;
  dangerSoft: string;
  info: string;
  white: string;
  darkBg: string;
  darkCard: string;
}

const light: Palette = {
  primary: '#10b981',
  primaryDark: '#059669',
  primarySoft: '#d1fae5',
  bg: '#f1f5f9',
  card: '#ffffff',
  text: '#1e293b',
  sub: '#64748b',
  muted: '#94a3b8',
  border: '#e2e8f0',
  danger: '#ef4444',
  warning: '#f59e0b',
  warningSoft: '#fef3c7',
  dangerSoft: '#fee2e2',
  info: '#3b82f6',
  white: '#ffffff',
  darkBg: '#0f172a',
  darkCard: '#1e293b',
};

const dark: Palette = {
  primary: '#34d399',
  primaryDark: '#059669',
  primarySoft: '#064e3b',
  bg: '#0b1220',
  card: '#16223a',
  text: '#e2e8f0',
  sub: '#94a3b8',
  muted: '#64748b',
  border: '#24324d',
  danger: '#f87171',
  warning: '#fbbf24',
  warningSoft: '#451a03',
  dangerSoft: '#450a0a',
  info: '#60a5fa',
  white: '#ffffff',
  darkBg: '#0f172a',
  darkCard: '#1e293b',
};

let current: Palette = light;
let currentMode: ThemeMode = 'light';

let listeners: (() => void)[] = [];

export function setTheme(mode: ThemeMode) {
  currentMode = mode;
  current = mode === 'dark' ? dark : light;
  listeners.forEach((l) => l());
}

export function getThemeMode(): ThemeMode {
  return currentMode;
}

export function toggleTheme() {
  setTheme(currentMode === 'light' ? 'dark' : 'light');
}

export function usePalette(): ThemeMode {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => {
    listeners.push(force);
    return () => { listeners = listeners.filter((l) => l !== force); };
  }, []);
  return currentMode;
}

export const colors = new Proxy({} as Palette, {
  get: (_t, key) => {
    const k = String(key);
    if (k === 'palette') return current;
    return current[k as keyof Palette];
  },
  has: () => true,
  ownKeys: () => Object.keys(current) as (keyof Palette)[],
  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
});