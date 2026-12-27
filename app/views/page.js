'use client';
import { useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { useApp } from '@/components/Providers';
import AssetFilter, { AssetBadge } from '@/components/AssetFilter';
import { assetType, isShown } from '@/lib/assets';
import { supabase } from '@/lib/supabase';

const VIEWS = ['v_latest_prices', 'v_daily_returns', 'v_volatility_30d', 'v_calendar_gaps', 'v_imputation_summary', 'v_missing_data_summary', 'v_pipeline_health'];

// View ที่เป็นข้อมูลรายตัว (มีคอลัมน์ symbol) กรองตามประเภทสินทรัพย์ได้
const SYMBOL_VIEWS = new Set(['v_latest_prices', 'v_daily_returns', 'v_volatility_30d', 'v_calendar_gaps', 'v_missing_data_summary']);

function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`);
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

function ViewsInner() {
  const { t } = useApp();
  const [view, setView] = useState(VIEWS[0]);
  const [type, setType] = useState('all');
  const [companies, setCompanies] = useState(null);
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const perAsset = SYMBOL_VIEWS.has(view);
  const bySym = Object.fromEntries((companies || []).map((c) => [c.symbol, c]));

  useEffect(() => {
    supabase.from('companies').select('*').order('company_id').then(({ data, error }) => {
      if (error) { setErr(error.message); setLoading(false); } else setCompanies(data.filter(isShown));
    });
  }, []);

  // กรองที่ฐานข้อมูล ไม่ใช่หลังดึงมาแล้ว เพื่อไม่ให้แถวของประเภทที่เลือกถูกตัดด้วยเพดาน 500 แถว
  useEffect(() => {
    if (!companies) return;
    let alive = true;
    setLoading(true); setErr('');
    let q = supabase.from(view).select('*');
    if (perAsset) q = q.in('symbol', companies.filter((c) => type === 'all' || assetType(c) === type).map((c) => c.symbol));
    q.limit(500).then(({ data, error }) => {
      if (!alive) return;
      if (error) { setErr(error.message); setRows([]); } else setRows(data);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [view, perAsset, type, companies]);

  function exportCsv() {
    const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${view}.csv`; a.click();
    URL.revokeObjectURL(a.href);
  }
  const cols = rows[0] ? Object.keys(rows[0]) : [];

  return (
    <div className="card">
      <div className="toolbar">
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{t('chooseView')}
          <select className="input" style={{ width: 'auto' }} value={view} onChange={(e) => setView(e.target.value)}>
            {VIEWS.map((v) => <option key={v}>{v}</option>)}
          </select>
        </label>
        <span>
          <span className="muted">{rows.length} {t('rows')} </span>
          <button className="btn ghost small" disabled={!rows.length} onClick={exportCsv}>{t('exportCsv')}</button>
        </span>
      </div>
      {perAsset && <div style={{ marginTop: 10 }}><AssetFilter assets={companies || []} value={type} onChange={setType} /></div>}
      {view === 'v_imputation_summary' && <div className="muted" style={{ marginTop: 10 }}>{t('includesStocks')}</div>}
      {err && <div className="err">{err}</div>}
      {loading ? <div className="muted" style={{ marginTop: 10 }}>{t('loading')}</div> : (
        <div className="tbl-wrap" style={{ marginTop: 10 }}>
          <table className="tbl">
            <thead><tr>{perAsset && rows.length > 0 && <th>{t('assetType')}</th>}{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{perAsset && <td><AssetBadge asset={bySym[r.symbol] || r} /></td>}{cols.map((c) => <td key={c}>{r[c] == null ? '' : String(r[c])}</td>)}</tr>)}</tbody>
          </table>
          {rows.length === 0 && !err && <div className="muted">{t('noData')}</div>}
        </div>
      )}
    </div>
  );
}

export default function ViewsPage() {
  const { t } = useApp();
  return <AppShell title={t('views')}><ViewsInner /></AppShell>;
}
