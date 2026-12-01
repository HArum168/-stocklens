'use client';
import { useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { useApp } from '@/components/Providers';
import { supabase } from '@/lib/supabase';

const VIEWS = ['v_latest_prices', 'v_daily_returns', 'v_volatility_30d', 'v_calendar_gaps', 'v_imputation_summary', 'v_missing_data_summary', 'v_pipeline_health'];

function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`);
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

function ViewsInner() {
  const { t } = useApp();
  const [view, setView] = useState(VIEWS[0]);
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true); setErr('');
    supabase.from(view).select('*').limit(500).then(({ data, error }) => {
      if (error) { setErr(error.message); setRows([]); } else setRows(data);
      setLoading(false);
    });
  }, [view]);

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
      {err && <div className="err">{err}</div>}
      {loading ? <div className="muted" style={{ marginTop: 10 }}>{t('loading')}</div> : (
        <div className="tbl-wrap" style={{ marginTop: 10 }}>
          <table className="tbl">
            <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}>{r[c] == null ? '' : String(r[c])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ViewsPage() {
  const { t } = useApp();
  return <AppShell title={t('views')}><ViewsInner /></AppShell>;
}
