import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Moon, Sun } from '../components/icons';
import { cx } from '../components/ui';

/**
 * The diner app is always the dark table. The dashboard is a different job —
 * a shift-long tool — so it can sit on paper without changing what guests see.
 * Preference is remembered; the diner route never inherits it.
 */

export type AdminTheme = 'light' | 'dark';

const KEY = 'FeastoX.admin-theme.v1';
const DINER_THEME_COLOR = '#12100e';
const ADMIN_THEME_COLOR: Record<AdminTheme, string> = {
  light: '#f6f1e7', // Same cream as the landing/get-started page's PAPER constant.
  dark: '#100d0b',
};

interface AdminThemeValue {
  dinerTheme: AdminTheme;
  toggleDiner: () => void;
  theme: AdminTheme;
  setTheme: (theme: AdminTheme) => void;
  toggle: () => void;
}

const AdminThemeContext = createContext<AdminThemeValue | null>(null);

function read(): AdminTheme {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

const DINER_KEY = 'FeastoX.diner-theme.v1';

/** Diner light mode is opt-in (default stays the dark table); remembered per device. */
function readDiner(): AdminTheme {
  try {
    return localStorage.getItem(DINER_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function paint(onAdmin: boolean, theme: AdminTheme, diner: AdminTheme) {
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!onAdmin) {
    root.removeAttribute('data-admin-theme');
    if (diner === 'light') root.setAttribute('data-diner-theme', 'light');
    else root.removeAttribute('data-diner-theme');
    meta?.setAttribute('content', diner === 'light' ? '#ffffff' : DINER_THEME_COLOR);
    return;
  }
  root.removeAttribute('data-diner-theme');
  root.setAttribute('data-admin-theme', theme);
  meta?.setAttribute('content', ADMIN_THEME_COLOR[theme]);
}

export function AdminThemeProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const onAdmin = pathname.startsWith('/admin') || pathname.startsWith('/platform');
  const [theme, setThemeState] = useState<AdminTheme>(read);
  const [dinerTheme, setDinerTheme] = useState<AdminTheme>(readDiner);
  const toggleDiner = useCallback(() => {
    const next = dinerTheme === 'light' ? 'dark' : 'light';
    setDinerTheme(next);
    try {
      localStorage.setItem(DINER_KEY, next);
    } catch {
      /* private mode */
    }
  }, [dinerTheme]);

  const setTheme = useCallback((next: AdminTheme) => {
    setThemeState(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* private mode */
    }
  }, []);

  const toggle = useCallback(() => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  }, [setTheme, theme]);

  useLayoutEffect(() => {
    paint(onAdmin, theme, dinerTheme);
  }, [onAdmin, theme, dinerTheme]);

  const value = useMemo<AdminThemeValue>(() => ({ theme, setTheme, toggle, dinerTheme, toggleDiner }), [theme, setTheme, toggle, dinerTheme, toggleDiner]);

  return <AdminThemeContext.Provider value={value}>{children}</AdminThemeContext.Provider>;
}

export function useAdminTheme(): AdminThemeValue {
  const ctx = useContext(AdminThemeContext);
  if (!ctx) throw new Error('useAdminTheme must be used inside AdminThemeProvider');
  return ctx;
}

/** Compact switch for the dashboard chrome. Staff who never open Settings still get it. */
export function AdminThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useAdminTheme();
  const next = theme === 'light' ? 'dark' : 'light';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={next === 'dark' ? 'Switch to dark theme' : 'Switch to light theme'}
      aria-pressed={theme === 'dark'}
      className={cx(
        'inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold text-ink-3',
        'ring-1 ring-hairline ring-inset transition-colors hover:bg-surface-2 hover:text-ink',
        className,
      )}
    >
      {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
      {next === 'dark' ? 'Dark' : 'Light'}
    </button>
  );
}

/** Round icon switch for the diner menu header. */
export function DinerThemeToggle({ className }: { className?: string }) {
  const { dinerTheme, toggleDiner } = useAdminTheme();
  const light = dinerTheme === 'light';
  return (
    <button type="button" onClick={toggleDiner} aria-label={light ? 'Switch to dark theme' : 'Switch to light theme'} className={className}>
      {light ? <Moon size={19} /> : <Sun size={19} />}
    </button>
  );
}
