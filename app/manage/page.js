'use client';
import { useEffect, useState, useCallback } from 'react';
import AppShell, { useSession } from '@/components/AppShell';
import Modal from '@/components/Modal';
import { useApp } from '@/components/Providers';
import AssetFilter, { AssetBadge } from '@/components/AssetFilter';
import { SHOWN_TYPES, assetType, displaySymbol, isShown } from '@/lib/assets';
import { supabase } from '@/lib/supabase';

const EMPTY_C = { symbol: '', company_name: '', exchange: '', sector: '', currency: 'USD', asset_type: 'forex', source_symbol: '' };
const EMPTY_A = { company_id: '', condition_type: 'price_above', threshold_value: '', is_active: true };

function Companies({ isAdmin }) {
  const { t } = useApp();
  const [rows, setRows] = useState([]);
  const [type, setType] = useState('all');
  const [form, setForm] = useState(null);
  const [err, setErr] = useState('');
  const [hasType, setHasType] = useState(false);   // ฐานข้อมูลรุ่นเก่าไม่มี asset_type/source_symbol
  const shown = rows.filter((r) => type === 'all' || assetType(r) === type);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('companies').select('*').order('company_id');
    if (error) setErr(error.message); else setRows(data.filter(isShown));
    const probe = await supabase.from('companies').select('asset_type,source_symbol').limit(1);
    setHasType(!probe.error);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(e) {
    e.preventDefault(); setErr('');
    const payload = { symbol: form.symbol.trim().toUpperCase(), company_name: form.company_name, exchange: form.exchange || null, sector: form.sector || null, currency: form.currency || 'USD' };
    if (hasType) { payload.asset_type = form.asset_type; payload.source_symbol = form.source_symbol?.trim() || null; }
    if (!isShown(payload)) { setErr(t('goldForexOnly')); return; }
    const q = form.company_id
      ? supabase.from('companies').update(payload).eq('company_id', form.company_id)
      : supabase.from('companies').insert(payload);
    const { error } = await q;
    if (error) { setErr(error.message); return; }
    setForm(null); load();
  }
  async function remove(r) {
    if (!confirm(`${t('confirmDelete')} ${r.symbol}`)) return;
    const { error } = await supabase.from('companies').delete().eq('company_id', r.company_id);
    if (error) setErr(error.message); else load();
  }
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="card">
      <div className="toolbar">
        <AssetFilter assets={rows} value={type} onChange={setType} />
        {isAdmin ? <button className="btn" onClick={() => setForm({ ...EMPTY_C })}>+ {t('add')}</button> : <span className="muted">{t('adminOnly')}</span>}
      </div>
      {err && <div className="err">{err}</div>}
      <div className="tbl-wrap" style={{ marginTop: 10 }}>
        <table className="tbl">
          <thead><tr><th>{t('symbol')}</th><th>{t('assetType')}</th><th>{t('name')}</th><th>{t('exchange')}</th><th>{t('sector')}</th><th>{t('currency')}</th>{isAdmin && <th>{t('actions')}</th>}</tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.company_id}>
                <td>{r.symbol}</td><td><AssetBadge asset={r} /></td><td>{r.company_name}</td><td>{r.exchange}</td><td>{r.sector}</td><td>{r.currency}</td>
                {isAdmin && <td>
                  <button className="btn ghost small" onClick={() => setForm({ ...r })}>{t('edit')}</button>{' '}
                  <button className="btn danger small" onClick={() => remove(r)}>{t('del')}</button>
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && !err && <div className="muted">{t('noAssets')}</div>}
      </div>
      {form && (
        <Modal title={form.company_id ? t('edit') : t('add')} onClose={() => setForm(null)}>
          <form onSubmit={save}>
            <label className="field">{t('symbol')} (GOLD, EURUSD)<input className="input" required value={form.symbol} onChange={set('symbol')} />
            </label>
            {hasType && <>
              <label className="field">{t('assetType')}
                <select className="input" value={form.asset_type} onChange={set('asset_type')}>
                  {SHOWN_TYPES.map((k) => <option key={k} value={k}>{t(k)}</option>)}
                </select>
              </label>
              <label className="field">{t('sourceSymbol')} (XAU/USD)<input className="input" value={form.source_symbol || ''} onChange={set('source_symbol')} /></label>
            </>}
            <label className="field">{t('name')}<input className="input" required value={form.company_name} onChange={set('company_name')} /></label>
            <label className="field">{t('exchange')}<input className="input" value={form.exchange || ''} onChange={set('exchange')} /></label>
            <label className="field">{t('sector')}<input className="input" value={form.sector || ''} onChange={set('sector')} /></label>
            <label className="field">{t('currency')}<input className="input" value={form.currency || ''} onChange={set('currency')} /></label>
            {err && <div className="err">{err}</div>}
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={() => setForm(null)}>{t('cancel')}</button>
              <button className="btn">{t('save')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Alerts() {
  const { t } = useApp();
  const { profile } = useSession();
  const [rows, setRows] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [form, setForm] = useState(null);
  const [err, setErr] = useState('');
  const label = { price_above: t('priceAbove'), price_below: t('priceBelow'), pct_change: t('pctChange') };

  const load = useCallback(async () => {
    const a = await supabase.from('alerts').select('alert_id,company_id,condition_type,threshold_value,is_active,companies(*)').order('alert_id');
    if (a.error) setErr(a.error.message); else setRows(a.data.filter((r) => isShown(r.companies)));
    const c = await supabase.from('companies').select('*').order('symbol');
    setCompanies((c.data || []).filter(isShown));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(e) {
    e.preventDefault(); setErr('');
    const payload = { company_id: Number(form.company_id), condition_type: form.condition_type, threshold_value: Number(form.threshold_value), is_active: form.is_active };
    const q = form.alert_id
      ? supabase.from('alerts').update(payload).eq('alert_id', form.alert_id)
      : supabase.from('alerts').insert({ ...payload, user_id: profile.user_id });
    const { error } = await q;
    if (error) { setErr(error.message); return; }
    setForm(null); load();
  }
  async function remove(r) {
    if (!confirm(t('confirmDelete'))) return;
    const { error } = await supabase.from('alerts').delete().eq('alert_id', r.alert_id);
    if (error) setErr(error.message); else load();
  }

  return (
    <div className="card">
      <button className="btn" disabled={!profile} onClick={() => setForm({ ...EMPTY_A, company_id: companies[0]?.company_id ?? '' })}>+ {t('add')}</button>
      {err && <div className="err">{err}</div>}
      <div className="tbl-wrap" style={{ marginTop: 10 }}>
        <table className="tbl">
          <thead><tr><th>{t('symbol')}</th><th>{t('condition')}</th><th className="num">{t('threshold')}</th><th>{t('active')}</th><th>{t('actions')}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.alert_id}>
                <td>{displaySymbol(r.companies)} {r.companies && <AssetBadge asset={r.companies} />}</td><td>{label[r.condition_type]}</td><td className="num">{r.threshold_value}</td><td>{r.is_active ? '✓' : '—'}</td>
                <td>
                  <button className="btn ghost small" onClick={() => setForm({ ...r })}>{t('edit')}</button>{' '}
                  <button className="btn danger small" onClick={() => remove(r)}>{t('del')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {form && (
        <Modal title={form.alert_id ? t('edit') : t('add')} onClose={() => setForm(null)}>
          <form onSubmit={save}>
            <label className="field">{t('symbol')}
              <select className="input" value={form.company_id} onChange={(e) => setForm({ ...form, company_id: e.target.value })}>
                {SHOWN_TYPES.map((k) => {
                  const group = companies.filter((c) => assetType(c) === k);
                  return group.length > 0 && (
                    <optgroup key={k} label={t(k)}>
                      {group.map((c) => <option key={c.company_id} value={c.company_id}>{displaySymbol(c)}</option>)}
                    </optgroup>
                  );
                })}
              </select>
            </label>
            <label className="field">{t('condition')}
              <select className="input" value={form.condition_type} onChange={(e) => setForm({ ...form, condition_type: e.target.value })}>
                {Object.entries(label).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="field">{t('threshold')}
              <input className="input" type="number" step="any" required value={form.threshold_value} onChange={(e) => setForm({ ...form, threshold_value: e.target.value })} />
            </label>
            <label className="field" style={{ flexDirection: 'row', gap: 8 }}>
              <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> {t('active')}
            </label>
            {err && <div className="err">{err}</div>}
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={() => setForm(null)}>{t('cancel')}</button>
              <button className="btn">{t('save')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function ManageInner() {
  const { t } = useApp();
  const { profile } = useSession();
  const [tab, setTab] = useState('companies');
  return (
    <>
      <div className="tabs">
        <button className={`tab ${tab === 'companies' ? 'active' : ''}`} onClick={() => setTab('companies')}>{t('companies')}</button>
        <button className={`tab ${tab === 'alerts' ? 'active' : ''}`} onClick={() => setTab('alerts')}>{t('alerts')}</button>
      </div>
      {tab === 'companies' ? <Companies isAdmin={profile?.role === 'admin'} /> : <Alerts />}
    </>
  );
}

export default function ManagePage() {
  const { t } = useApp();
  return <AppShell title={t('manage')}><ManageInner /></AppShell>;
}
