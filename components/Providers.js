'use client';
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { DICT } from '@/lib/i18n';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export default function Providers({ children }) {
  const [lang, setLangState] = useState('th');
  const [theme, setThemeState] = useState('light');

  useEffect(() => {
    try {
      const l = localStorage.getItem('sl_lang');
      if (l === 'th' || l === 'en') setLangState(l);
      const th = localStorage.getItem('sl_theme');
      const initial = th || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      setThemeState(initial);
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.lang = lang;
  }, [theme, lang]);

  const setLang = (l) => { setLangState(l); try { localStorage.setItem('sl_lang', l); } catch {} };
  const setTheme = (t) => { setThemeState(t); try { localStorage.setItem('sl_theme', t); } catch {} };
  const t = useCallback((k) => DICT[lang][k] ?? k, [lang]);

  return <Ctx.Provider value={{ lang, setLang, theme, setTheme, t }}>{children}</Ctx.Provider>;
}
