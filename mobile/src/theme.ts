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
  primary: '#1e3a5f',
  primaryDark: '#162c4a',
  primarySoft: '#e8eff8',
  bg: '#f3f6fb',
  card: '#ffffff',
  text: '#0f1f33',
  sub: '#5b6f86',
  muted: '#8a9bb0',
  border: '#dbe4ef',
  danger: '#dc2626',
  warning: '#d97706',
  warningSoft: '#fef3c7',
  dangerSoft: '#fee2e2',
  info: '#2563eb',
  white: '#ffffff',
  darkBg: '#0b1524',
  darkCard: '#132238',
};

const dark: Palette = {
  primary: '#5b8fd8',
  primaryDark: '#3f6fb3',
  primarySoft: '#183153',
  bg: '#0b1524',
  card: '#132238',
  text: '#e6edf7',
  sub: '#9fb2c9',
  muted: '#7086a2',
  border: '#223752',
  danger: '#f87171',
  warning: '#fbbf24',
  warningSoft: '#451a03',
  dangerSoft: '#450a0a',
  info: '#60a5fa',
  white: '#ffffff',
  darkBg: '#0b1524',
  darkCard: '#132238',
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