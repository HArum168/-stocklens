'use client';
import { useEffect, useState, createContext, useContext } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/components/Providers';
import ChatBubble from '@/components/ChatBubble';

const Session = createContext(null);
export const useSession = () => useContext(Session);

export default function AppShell({ title, children }) {
  const { t, lang, setLang, theme, setTheme } = useApp();
  const router = useRouter();
  const path = usePathname();
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      if (!data.session) router.replace('/login');
      else { setSession(data.session); setReady(true); }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      if (!s) router.replace('/login'); else setSession(s);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [router]);

  useEffect(() => {
    if (!session) return;
    supabase.from('users').select('user_id,email,display_name,role').eq('auth_uid', session.user.id).maybeSingle()
      .then(({ data }) => setProfile(data));
  }, [session]);

  if (!ready) return <div style={{ padding: 24 }} className="muted">{t('loading')}</div>;

  const nav = [['/dashboard', 'dashboard'], ['/manage', 'manage'], ['/views', 'views']];
  return (
    <Session.Provider value={{ session, profile }}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">📈 {t('appName')}</div>
          {nav.map(([href, key]) => (
            <Link key={href} href={href} className={`navlink ${path === href ? 'active' : ''}`}>{t(key)}</Link>
          ))}
          <div className="side-spacer" />
          <div className="side-row">
            <button className="btn ghost small" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
            <button className="btn ghost small" onClick={() => setLang(lang === 'th' ? 'en' : 'th')}>
              {lang === 'th' ? 'EN' : 'ไทย'}
            </button>
          </div>
          <div className="side-user">{profile?.display_name || session.user.email}{profile?.role === 'admin' ? ' (admin)' : ''}</div>
          <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>{t('logout')}</button>
        </aside>
        <div className="main-col">
          <main className="main">
            <h1>{title}</h1>
            {children}
          </main>
          <div className="footer">{t('disclaimer')}</div>
        </div>
      </div>
      <ChatBubble />
    </Session.Provider>
  );
}
