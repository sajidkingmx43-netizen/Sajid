import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Timestamp } from 'firebase/firestore';
import type { AppLanguage, AppTheme, AppThemeMode, UserPublic } from '../types';
import {
  formatMessageTimeBn,
  formatPresenceBn,
  formatRelativeTimeBn,
  isUserOnline,
  toBanglaNumber,
} from './image';

const THEME_STORAGE_KEY = 'brothers_theme';
const THEME_MODE_STORAGE_KEY = 'brothers_theme_mode';
const LANG_STORAGE_KEY = 'brothers_lang';

interface AppPreferencesContextValue {
  theme: AppTheme;
  themeMode: AppThemeMode;
  setTheme: (next: AppTheme) => void;
  setThemeMode: (next: AppThemeMode) => void;
  toggleTheme: () => void;
  lang: AppLanguage;
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
  t: (bn: string, en: string) => string;
  num: (value: number) => string;
  relTime: (timestamp?: Timestamp | null) => string;
  msgTime: (timestamp?: Timestamp | null) => string;
  presence: (user?: UserPublic | null) => string;
}

function readSystemPrefersDark(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  } catch {
    // Ignore media query failure
  }
  return false;
}

function readInitialThemeMode(): AppThemeMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const savedMode = localStorage.getItem(THEME_MODE_STORAGE_KEY);
      if (savedMode === 'light' || savedMode === 'dark' || savedMode === 'auto') {
        return savedMode;
      }
      const legacy = localStorage.getItem(THEME_STORAGE_KEY);
      if (legacy === 'dark' || legacy === 'light') return legacy;
    }
  } catch {
    // Ignore storage read failure
  }
  return 'light';
}

function readInitialLang(): AppLanguage {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'en' || saved === 'bn') return saved;
    }
  } catch {
    // Ignore storage read failure
  }
  return 'bn';
}

const AppPreferencesContext = createContext<AppPreferencesContextValue | null>(null);

export const AppPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [themeMode, setThemeModeState] = useState<AppThemeMode>(() => readInitialThemeMode());
  const [systemDark, setSystemDark] = useState<boolean>(() => readSystemPrefersDark());
  const [lang, setLangState] = useState<AppLanguage>(() => readInitialLang());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const update = (e?: MediaQueryListEvent) => {
      setSystemDark(e ? e.matches : mq.matches);
    };
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  const theme: AppTheme =
    themeMode === 'auto' ? (systemDark ? 'dark' : 'light') : themeMode;

  useEffect(() => {
    try {
      const root = document.documentElement;
      if (theme === 'dark') {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_MODE_STORAGE_KEY, themeMode);
        localStorage.setItem(THEME_STORAGE_KEY, theme);
      }
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute('content', theme === 'dark' ? '#081020' : '#FFFFFF');
      }
    } catch {
      // Ignore DOM errors
    }
  }, [theme, themeMode]);

  useEffect(() => {
    try {
      document.documentElement.lang = lang;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LANG_STORAGE_KEY, lang);
      }
    } catch {
      // Ignore DOM errors
    }
  }, [lang]);

  const setTheme = (next: AppTheme) => {
    setThemeModeState(next);
  };

  const setThemeMode = (next: AppThemeMode) => {
    setThemeModeState(next);
  };

  const toggleTheme = () => {
    setThemeModeState((prev) => {
      const currentResolved = prev === 'auto' ? (systemDark ? 'dark' : 'light') : prev;
      return currentResolved === 'dark' ? 'light' : 'dark';
    });
  };

  const setLang = (next: AppLanguage) => setLangState(next);
  const toggleLang = () => setLangState((prev) => (prev === 'bn' ? 'en' : 'bn'));

  const t = (bn: string, en: string) => (lang === 'en' ? en : bn);

  const num = (value: number) => {
    const safe = Math.max(0, Math.floor(value));
    return lang === 'en' ? String(safe) : toBanglaNumber(safe);
  };

  const relTime = (timestamp?: Timestamp | null) => {
    if (lang === 'bn') return formatRelativeTimeBn(timestamp);
    if (!timestamp || typeof timestamp.toMillis !== 'function') return 'Just now';
    const diffSec = Math.max(0, Math.floor((Date.now() - timestamp.toMillis()) / 1000));
    if (diffSec < 45) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `${diffDay}d ago`;
    return timestamp.toDate().toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  };

  const msgTime = (timestamp?: Timestamp | null) => {
    if (lang === 'bn') return formatMessageTimeBn(timestamp);
    if (!timestamp || typeof timestamp.toMillis !== 'function') return 'Sending...';
    const date = timestamp.toDate();
    const now = new Date();
    const isToday =
      date.getDate() === now.getDate() &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear();
    if (isToday) {
      return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const presence = (user?: UserPublic | null) => {
    if (lang === 'bn') return formatPresenceBn(user);
    if (isUserOnline(user)) return 'Active now';
    if (user?.lastSeen && typeof user.lastSeen.toMillis === 'function') {
      return `Last active ${relTime(user.lastSeen)}`;
    }
    return 'Offline';
  };

  return (
    <AppPreferencesContext.Provider
      value={{
        theme,
        themeMode,
        setTheme,
        setThemeMode,
        toggleTheme,
        lang,
        setLang,
        toggleLang,
        t,
        num,
        relTime,
        msgTime,
        presence,
      }}
    >
      {children}
    </AppPreferencesContext.Provider>
  );
};

export function useAppPreferences(): AppPreferencesContextValue {
  const ctx = useContext(AppPreferencesContext);
  if (!ctx) {
    throw new Error('useAppPreferences must be used within AppPreferencesProvider');
  }
  return ctx;
}
