'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/components/Providers';

// หน้านี้เปิดจากลิงก์ในอีเมลรีเซ็ตรหัสผ่าน (Supabase ส่งโทเคนมาใน URL แล้วสร้างเซสชันชั่วคราวให้)
export default function ResetPassword() {
  const { t } = useApp();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [expired, setExpired] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (/error/i.test(window.location.hash + window.location.search)) { setExpired(true); return; }
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || session) setReady(true);
    });
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true); });
    const timer = setTimeout(() => setExpired((e) => e), 0);
    return () => { sub.subscription.unsubscribe(); clearTimeout(timer); };
  }, []);

  // ถ้ารอ 6 วินาทีแล้วยังไม่มีเซสชันจากลิงก์ ถือว่าลิงก์ใช้ไม่ได้
  useEffect(() => {
    if (ready || expired) return;
    const id = setTimeout(() => setExpired(true), 6000);
    return () => clearTimeout(id);
  }, [ready, expired]);

  async function submit(e) {
    e.preventDefault(); setErr('');
    if (pw !== pw2) { setErr(t('passwordMismatch')); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setDone(true);
    setTimeout(() => router.replace('/dashboard'), 1500);
  }

  return (
    <div className="login-form" style={{ minHeight: '100vh' }}>
      <form className="card" onSubmit={submit}>
        <h2>{t('resetTitle')}</h2>
        {done ? <div className="ok">{t('resetDone')}</div>
          : expired && !ready ? (
            <>
              <div className="err">{t('resetExpired')}</div>
              <a href="/login">{t('backToLogin')}</a>
            </>
          ) : !ready ? <div className="muted">{t('resetWaiting')}</div> : (
            <>
              <label className="field">{t('newPassword')}
                <input className="input" type="password" required minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} />
              </label>
              <label className="field">{t('confirmPassword')}
                <input className="input" type="password" required minLength={6} value={pw2} onChange={(e) => setPw2(e.target.value)} />
              </label>
              {err && <div className="err">{err}</div>}
              <button className="btn" style={{ width: '100%' }} disabled={busy}>{t('save')}</button>
            </>
          )}
      </form>
    </div>
  );
}
