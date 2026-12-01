'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/components/Providers';

function MiniChart() {
  // กราฟตกแต่งฝั่งซ้าย (ข้อมูลตัวอย่างสำหรับตกแต่งเท่านั้น ไม่ใช่ราคาจริง)
  const pts = [40, 46, 43, 52, 49, 58, 55, 63, 60, 71, 66, 78, 74, 84];
  const d = pts.map((y, i) => `${i === 0 ? 'M' : 'L'}${i * 28 + 6},${100 - y}`).join(' ');
  return (
    <svg viewBox="0 0 380 100" width="100%" style={{ maxWidth: 420, opacity: 0.9 }} aria-hidden="true">
      <path d={d} fill="none" stroke="#8fc2ff" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

export default function Login() {
  const { t, lang, setLang, theme, setTheme } = useApp();
  const router = useRouter();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { if (data.session) router.replace('/dashboard'); });
  }, [router]);

  async function submit(e) {
    e.preventDefault();
    setErr(''); setMsg(''); setBusy(true);
    if (mode === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) setErr(error.message); else setMsg(t('resetSent'));
      setBusy(false);
      return;
    }
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setErr(error.message); else router.replace('/dashboard');
    } else {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { display_name: name } } });
      if (error) setErr(error.message);
      else if (data.session) router.replace('/dashboard');
      else setMsg(t('checkEmail'));
    }
    setBusy(false);
  }

  return (
    <div className="login">
      <div className="login-hero">
        <div style={{ fontSize: 26, fontWeight: 600 }}>📈 {t('appName')}</div>
        <h1>{t('tagline')}</h1>
        <p>{t('loginHero')}</p>
        <MiniChart />
      </div>
      <div className="login-form">
        <form className="card" onSubmit={submit}>
          <div className="toolbar" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>{mode === 'login' ? t('login') : mode === 'forgot' ? t('forgot') : t('signup')}</h2>
            <span>
              <button type="button" className="btn ghost small" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? '☀️' : '🌙'}</button>{' '}
              <button type="button" className="btn ghost small" onClick={() => setLang(lang === 'th' ? 'en' : 'th')}>{lang === 'th' ? 'EN' : 'ไทย'}</button>
            </span>
          </div>
          {mode === 'signup' && (
            <label className="field">{t('displayName')}
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          )}
          <label className="field">{t('email')}
            <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {mode !== 'forgot' && (
            <label className="field">{t('password')}
              <input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
          )}
          {mode === 'login' && (
            <p style={{ margin: '-4px 0 12px', fontSize: 14 }}>
              <a href="#" onClick={(e) => { e.preventDefault(); setMode('forgot'); setErr(''); setMsg(''); }}>{t('forgot')}</a>
            </p>
          )}
          {err && <div className="err">{err}</div>}
          {msg && <div className="ok">{msg}</div>}
          <button className="btn" style={{ width: '100%' }} disabled={busy}>{mode === 'login' ? t('login') : mode === 'forgot' ? t('sendReset') : t('signup')}</button>
          <p style={{ textAlign: 'center', marginBottom: 0 }}>
            <a href="#" onClick={(e) => { e.preventDefault(); setMode(mode === 'login' ? 'signup' : 'login'); setErr(''); setMsg(''); }}>
              {mode === 'login' ? t('noAccount') : mode === 'forgot' ? t('backToLogin') : t('haveAccount')}
            </a>
          </p>
          <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>{t('disclaimer')}</p>
        </form>
      </div>
    </div>
  );
}
