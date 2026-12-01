'use client';
import { useEffect, useMemo, useState, useCallback } from 'react';
import AppShell, { useSession } from '@/components/AppShell';
import { useApp } from '@/components/Providers';
import WatchlistBar from '@/components/WatchlistBar';
import Candles from '@/components/Candles';
import { supabase } from '@/lib/supabase';
import { trendSignal, pearson, fmt } from '@/lib/analysis';

function DashboardInner() {
  const { t, theme } = useApp();
  const { profile } = useSession();
  const [companies, setCompanies] = useState([]);
  const [recent, setRecent] = useState({});      // company_id -> [{date, close}] (วันที่ตลาดเปิดจริง)
  const [ind, setInd] = useState({});            // symbol -> {sma_20, sma_50, volatility_30d}
  const [wlId, setWlId] = useState(null);
  const [items, setItems] = useState([]);        // [{watchlist_item_id, company_id, position}]
  const [selected, setSelected] = useState(null);
  const [candles, setCandles] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // โหลดข้อมูลหลัก
  useEffect(() => {
    (async () => {
      const cs = await supabase.from('companies').select('company_id,symbol,company_name,exchange').eq('is_active', true).order('company_id');
      if (cs.error) { setError(cs.error.message); setLoading(false); return; }
      setCompanies(cs.data);
      // ราคาล่าสุด ~100 วันทำการต่อหุ้น (volume>0 = ตัดวันที่เติมค่าวันหยุดออก)
      const px = await supabase.from('price_clean').select('company_id,trade_date,close_price')
        .gt('volume', 0).order('trade_date', { ascending: false }).limit(1000);
      if (px.error) setError(px.error.message);
      const grouped = {};
      (px.data || []).forEach((r) => { (grouped[r.company_id] ||= []).push({ date: r.trade_date, close: Number(r.close_price) }); });
      Object.values(grouped).forEach((a) => a.reverse());
      setRecent(grouped);
      const vi = await supabase.from('v_volatility_30d').select('symbol,sma_20,sma_50,volatility_30d');
      const m = {}; (vi.data || []).forEach((r) => { m[r.symbol] = r; });
      setInd(m);
      setSelected((s) => s ?? cs.data[0]?.company_id ?? null);
      setLoading(false);
    })();
  }, []);

  // Watchlist ของผู้ใช้ (สร้างชุดแรกให้อัตโนมัติ)
  const loadWatchlist = useCallback(async () => {
    if (!profile) return;
    let { data: wl } = await supabase.from('watchlists').select('watchlist_id').eq('user_id', profile.user_id).order('watchlist_id').limit(1);
    let id = wl?.[0]?.watchlist_id;
    if (!id) {
      const ins = await supabase.from('watchlists').insert({ user_id: profile.user_id }).select('watchlist_id').single();
      if (ins.error) { setError(ins.error.message); return; }
      id = ins.data.watchlist_id;
    }
    setWlId(id);
    const it = await supabase.from('watchlist_items').select('watchlist_item_id,company_id,position').eq('watchlist_id', id).order('position').order('watchlist_item_id');
    if (it.error) setError(it.error.message + ' (ลืมรัน web_migration.sql หรือเปล่า?)'); else setItems(it.data);
  }, [profile]);
  useEffect(() => { loadWatchlist(); }, [loadWatchlist]);

  // กราฟเทียนของหุ้นที่เลือก
  useEffect(() => {
    if (selected == null) return;
    supabase.from('price_clean').select('trade_date,open_price,high_price,low_price,close_price')
      .eq('company_id', selected).gt('volume', 0).order('trade_date').limit(1000)
      .then(({ data }) => setCandles(data || []));
  }, [selected]);

  const bySymbol = useMemo(() => Object.fromEntries(companies.map((c) => [c.company_id, c])), [companies]);

  const cardFor = useCallback((c) => {
    const series = recent[c.company_id] || [];
    const last = series[series.length - 1], prev = series[series.length - 2];
    const i = ind[c.symbol];
    return {
      company_id: c.company_id, symbol: c.symbol,
      close: last?.close, pct: last && prev ? ((last.close - prev.close) / prev.close) * 100 : null,
      spark: series.slice(-30).map((p) => p.close),
      signal: trendSignal(last?.close, i?.sma_20, i?.sma_50),
    };
  }, [recent, ind]);

  const cards = useMemo(() => items.map((it) => bySymbol[it.company_id]).filter(Boolean).map(cardFor), [items, bySymbol, cardFor]);
  const starred = new Set(items.map((i) => i.company_id));

  async function toggleStar(companyId) {
    if (!wlId) return;
    if (starred.has(companyId)) {
      const it = items.find((i) => i.company_id === companyId);
      setItems(items.filter((i) => i.company_id !== companyId));
      await supabase.from('watchlist_items').delete().eq('watchlist_item_id', it.watchlist_item_id);
    } else {
      const { data, error: e } = await supabase.from('watchlist_items')
        .insert({ watchlist_id: wlId, company_id: companyId, position: items.length }).select('watchlist_item_id,company_id,position').single();
      if (e) setError(e.message); else setItems([...items, data]);
    }
  }

  async function reorder(ids) {
    const byCompany = Object.fromEntries(items.map((i) => [i.company_id, i]));
    const next = ids.map((id, idx) => ({ ...byCompany[id], position: idx }));
    setItems(next);
    await Promise.all(next.map((i) => supabase.from('watchlist_items').update({ position: i.position }).eq('watchlist_item_id', i.watchlist_item_id)));
  }

  // ตารางสัญญาณ + กราฟความผันผวน
  const allCards = useMemo(() => companies.map(cardFor), [companies, cardFor]);
  const vols = useMemo(() => companies
    .map((c) => ({ symbol: c.symbol, v: ind[c.symbol]?.volatility_30d != null ? Number(ind[c.symbol].volatility_30d) * Math.sqrt(252) : null }))
    .filter((r) => r.v != null).sort((a, b) => b.v - a.v), [companies, ind]);

  // เมทริกซ์ความสัมพันธ์ (ผลตอบแทนรายวัน 60 วันล่าสุด เฉพาะวันที่ซื้อขายตรงกัน)
  const corr = useMemo(() => {
    const rets = {};
    companies.forEach((c) => {
      const s = (recent[c.company_id] || []).slice(-61), m = new Map();
      for (let i = 1; i < s.length; i++) m.set(s[i].date, (s[i].close - s[i - 1].close) / s[i - 1].close);
      rets[c.symbol] = m;
    });
    const syms = companies.map((c) => c.symbol);
    const mat = syms.map((a) => syms.map((b) => {
      const common = [...rets[a].keys()].filter((d) => rets[b].has(d));
      return pearson(common.map((d) => rets[a].get(d)), common.map((d) => rets[b].get(d)));
    }));
    return { syms, mat };
  }, [companies, recent]);

  if (loading) return <div className="muted">{t('loading')}</div>;
  const sel = bySymbol[selected];

  return (
    <>
      {error && <div className="err">{error}</div>}
      <section className="card">
        <h2>⭐ {t('watchlist')}</h2>
        <WatchlistBar cards={cards} selectedId={selected} onSelect={setSelected} onToggle={toggleStar} onReorder={reorder} />
        <div className="muted" style={{ fontSize: 13, margin: '14px 0 6px' }}>{t('allStocks')}</div>
        <div className="stock-chips">
          {companies.map((c) => (
            <span key={c.company_id} className={`stock-chip ${selected === c.company_id ? 'sel' : ''}`} onClick={() => setSelected(c.company_id)}>
              <button className={`star ${starred.has(c.company_id) ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); toggleStar(c.company_id); }}>
                {starred.has(c.company_id) ? '★' : '☆'}
              </button>
              {c.symbol}
            </span>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>{t('priceChart')} {sel ? `— ${sel.symbol} · ${sel.company_name}` : ''}</h2>
        {candles.length ? <Candles rows={candles} theme={theme} /> : <div className="muted">{t('noData')}</div>}
      </section>

      <div className="grid2">
        <section className="card">
          <h2>{t('volChart')}</h2>
          {vols.length === 0 && <div className="muted">{t('noData')}</div>}
          {vols.map((r) => (
            <div className="bar-row" key={r.symbol}>
              <span>{r.symbol}</span>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(100, (r.v / vols[0].v) * 100)}%` }} /></div>
              <span style={{ textAlign: 'right' }}>{fmt(r.v, 1)}</span>
            </div>
          ))}
        </section>
        <section className="card">
          <h2>{t('corrChart')}</h2>
          <div className="heat" style={{ gridTemplateColumns: `auto repeat(${corr.syms.length}, minmax(38px, 1fr))` }}>
            <div />
            {corr.syms.map((s) => <div key={s} className="heat-label" style={{ textAlign: 'center' }}>{s.replace('.BK', '')}</div>)}
            {corr.syms.map((a, i) => (
              <div key={a} style={{ display: 'contents' }}>
                <div className="heat-label">{a.replace('.BK', '')}</div>
                {corr.mat[i].map((v, j) => (
                  <div key={j} className="heat-cell" title={`${a} / ${corr.syms[j]}`}
                    style={{ background: v == null ? 'transparent' : `color-mix(in srgb, ${v >= 0 ? 'var(--up)' : 'var(--down)'} ${Math.round(Math.abs(v) * 85)}%, transparent)` }}>
                    {v == null ? '-' : v.toFixed(2)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card">
        <h2>{t('signalsTable')}</h2>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>{t('symbol')}</th><th className="num">{t('close')}</th><th className="num">%</th><th className="num">SMA20</th><th className="num">SMA50</th><th>{t('signal')}</th></tr></thead>
            <tbody>
              {allCards.map((c) => (
                <tr key={c.company_id}>
                  <td>{c.symbol}</td>
                  <td className="num">{fmt(c.close)}</td>
                  <td className={`num ${c.pct == null ? '' : c.pct >= 0 ? 'up' : 'down'}`}>{c.pct == null ? '-' : fmt(c.pct)}</td>
                  <td className="num">{fmt(ind[c.symbol]?.sma_20)}</td>
                  <td className="num">{fmt(ind[c.symbol]?.sma_50)}</td>
                  <td><span className={`chip ${c.signal === 'neutral' ? '' : c.signal}`}>{t(c.signal)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export default function DashboardPage() {
  const { t } = useApp();
  return <AppShell title={t('dashboard')}><DashboardInner /></AppShell>;
}
