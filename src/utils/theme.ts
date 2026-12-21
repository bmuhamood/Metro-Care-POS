export type ThemeMode = 'light' | 'dark';

const THEME_KEY = 'jj-pos-theme';

export function getStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const stored = window.sessionStorage.getItem(THEME_KEY);
  if (stored === 'dark' || stored === 'light') return stored;
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.classList.toggle('dark', mode === 'dark');
}

export function initTheme(): ThemeMode {
  const mode = getStoredTheme();
  applyTheme(mode);
  return mode;
}

export function setStoredTheme(mode: ThemeMode): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(THEME_KEY, mode);
  applyTheme(mode);
}

export function toggleTheme(current: ThemeMode): ThemeMode {
  const next: ThemeMode = current === 'dark' ? 'light' : 'dark';
  setStoredTheme(next);
  return next;
}