'use client';
import { useEffect, useMemo, useState, useCallback } from 'react';
import AppShell, { useSession } from '@/components/AppShell';
import { useApp } from '@/components/Providers';
import WatchlistBar from '@/components/WatchlistBar';
import Candles from '@/components/Candles';
import { supabase } from '@/lib/supabase';
import AssetFilter, { AssetBadge } from '@/components/AssetFilter';
import { trendSignal, pearson, fmt, indicatorsFrom } from '@/lib/analysis';
import { assetType, displaySymbol, isShown, priceDigits } from '@/lib/assets';
import { fetchPrices } from '@/lib/prices';
import { useLivePrices } from '@/lib/useLivePrices';
import QuoteTime from '@/components/QuoteTime';

const RECENT_ROWS = 150;   // ต่อตัว: พอสำหรับ SMA50 และความสัมพันธ์ 60 วัน แม้ตัดวันที่เติมค่าออก
const CHART_ROWS = 1000;

function DashboardInner() {
  const { t, theme } = useApp();
  const { profile } = useSession();
  const [companies, setCompanies] = useState([]);
  const [recent, setRecent] = useState({});      // company_id -> [{date, close}] (วันที่ตลาดเปิดจริง)
  const [ind, setInd] = useState({});            // symbol -> {sma_20, sma_50, volatility_30d}
  const [wlId, setWlId] = useState(null);
  const [items, setItems] = useState([]);        // [{watchlist_item_id, company_id, position}]
  const [type, setType] = useState('all');       // all | gold | forex
  const [selected, setSelected] = useState(null);
  const [candles, setCandles] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // โหลดข้อมูลหลัก
  useEffect(() => {
    (async () => {
      const cs = await supabase.from('companies').select('*').eq('is_active', true).order('company_id');
      if (cs.error) { setError(cs.error.message); setLoading(false); return; }
      const assets = cs.data.filter(isShown);
      setCompanies(assets);
      const [px, vi] = await Promise.all([
        Promise.all(assets.map((c) => fetchPrices(c, RECENT_ROWS))),
        supabase.from('v_volatility_30d').select('symbol,sma_20,sma_50,volatility_30d'),
      ]);
      const failed = px.find((p) => p.error);
      if (failed) setError(failed.error.message);
      const grouped = {};
      assets.forEach((c, i) => { grouped[c.company_id] = px[i].rows.map((r) => ({ date: r.trade_date, close: Number(r.close_price) })); });
      setRecent(grouped);
      const fromView = Object.fromEntries((vi.data || []).map((r) => [r.symbol, r]));
      const m = {};
      assets.forEach((c) => {
        const calc = indicatorsFrom(grouped[c.company_id].map((p) => p.close));
        const v = fromView[c.symbol] || {};
        m[c.symbol] = Object.fromEntries(Object.keys(calc).map((k) => [k, v[k] ?? calc[k]]));
      });
      setInd(m);
      setSelected((s) => s ?? assets[0]?.company_id ?? null);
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

  const byId = useMemo(() => Object.fromEntries(companies.map((c) => [c.company_id, c])), [companies]);
  const sel = byId[selected];
  const { prices: live, errors: liveErrors, now } = useLivePrices(companies, sel?.symbol);

  // กราฟเทียนของตัวที่เลือก
  useEffect(() => {
    setCandles([]);
    if (!sel) return;
    let alive = true;
    fetchPrices(sel, CHART_ROWS).then(({ rows, error: e }) => {
      if (!alive) return;
      if (e) setError(e.message);
      setCandles(rows);
    });
    return () => { alive = false; };
  }, [sel]);

  // รายการตามประเภทที่เลือก (Watchlist แสดงทุกประเภทเสมอ)
  const shown = useMemo(() => companies.filter((c) => type === 'all' || assetType(c) === type), [companies, type]);

  function changeType(next) {
    setType(next);
    if (next === 'all' && sel) return;
    if (sel && assetType(sel) === next) return;
    setSelected(companies.find((c) => next === 'all' || assetType(c) === next)?.company_id ?? null);
  }

  // เลือกจาก Watchlist: ถ้าอยู่คนละประเภทกับตัวกรอง ให้สลับตัวกรองตาม
  function selectFromWatchlist(id) {
    setSelected(id);
    if (type !== 'all') setType(assetType(byId[id]));
  }

  const cardFor = useCallback((c) => {
    const series = recent[c.company_id] || [];
    const last = series[series.length - 1], prev = series[series.length - 2];
    const i = ind[c.symbol];
    const quote = live[c.symbol];
    // ราคาสดเทียบราคาปิดก่อนหน้า ถ้าไม่มีราคาสดใช้ราคาปิดสองวันล่าสุด
    const change = (a, b) => (a != null && b ? ((a - b) / b) * 100 : null);
    return {
      company_id: c.company_id, symbol: c.symbol, asset_type: c.asset_type,
      quote, close: last?.close, closeDate: last?.date, price: quote?.price ?? last?.close,
      pct: quote ? quote.change_pct ?? change(quote.price, quote.previous_close ?? last?.close) : change(last?.close, prev?.close),
      spark: series.slice(-30).map((p) => p.close),
      signal: trendSignal(last?.close, i?.sma_20, i?.sma_50),
    };
  }, [recent, ind, live]);

  const cards = useMemo(() => items.map((it) => byId[it.company_id]).filter(Boolean).map(cardFor), [items, byId, cardFor]);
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
    // รายการหุ้นที่ซ่อนไว้คงอยู่ในฐานข้อมูลตามเดิม
    setItems([...next, ...items.filter((i) => !ids.includes(i.company_id))]);
    await Promise.all(next.map((i) => supabase.from('watchlist_items').update({ position: i.position }).eq('watchlist_item_id', i.watchlist_item_id)));
  }

  // ตารางสัญญาณ + กราฟความผันผวน
  const allCards = useMemo(() => shown.map(cardFor), [shown, cardFor]);
  const vols = useMemo(() => shown
    .map((c) => ({ symbol: c.symbol, label: displaySymbol(c), v: ind[c.symbol]?.volatility_30d != null ? Number(ind[c.symbol].volatility_30d) * Math.sqrt(252) : null }))
    .filter((r) => r.v != null).sort((a, b) => b.v - a.v), [shown, ind]);

  // เมทริกซ์ความสัมพันธ์ (ผลตอบแทนรายวัน 60 วันล่าสุด เฉพาะวันที่ซื้อขายตรงกัน)
  const corr = useMemo(() => {
    const rets = {};
    shown.forEach((c) => {
      const s = (recent[c.company_id] || []).slice(-61), m = new Map();
      for (let i = 1; i < s.length; i++) m.set(s[i].date, (s[i].close - s[i - 1].close) / s[i - 1].close);
      rets[c.company_id] = m;
    });
    const mat = shown.map(({ company_id: a }) => shown.map(({ company_id: b }) => {
      const common = [...rets[a].keys()].filter((d) => rets[b].has(d));
      return pearson(common.map((d) => rets[a].get(d)), common.map((d) => rets[b].get(d)));
    }));
    return { syms: shown.map(displaySymbol), mat };
  }, [shown, recent]);

  const selCard = sel && cardFor(sel);
  const liveNotes = Object.entries(companies.reduce((m, c) => {
    const code = liveErrors[c.symbol];
    if (code) (m[code] ||= []).push(displaySymbol(c));
    return m;
  }, {}));

  if (loading) return <div className="muted">{t('loading')}</div>;

  return (
    <>
      {error && <div className="err">{error}</div>}
      {liveNotes.map(([code, names]) => <div key={code} className="muted" role="status">{t(`live_${code}`)}: {names.join(', ')}</div>)}
      <section className="card">
        <h2>⭐ {t('watchlist')}</h2>
        <WatchlistBar cards={cards} selectedId={selected} onSelect={selectFromWatchlist} onToggle={toggleStar} onReorder={reorder} now={now} />
        <div className="muted" style={{ fontSize: 13, margin: '14px 0 6px' }}>{t('allStocks')}</div>
        <div style={{ marginBottom: 10 }}><AssetFilter assets={companies} value={type} onChange={changeType} /></div>
        {shown.length === 0 && <div className="muted">{t('noAssets')}</div>}
        <div className="stock-chips">
          {shown.map((c) => (
            <span key={c.company_id} className={`stock-chip ${selected === c.company_id ? 'sel' : ''}`} onClick={() => setSelected(c.company_id)}>
              <button className={`star ${starred.has(c.company_id) ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); toggleStar(c.company_id); }}>
                {starred.has(c.company_id) ? '★' : '☆'}
              </button>
              {displaySymbol(c)}
              {type === 'all' && <AssetBadge asset={c} />}
            </span>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>{t('priceChart')} {sel ? `— ${displaySymbol(sel)} · ${sel.company_name}` : ''} {sel && <AssetBadge asset={sel} />}</h2>
        {selCard?.price != null && (
          <div className="live-row">
            <span className="live-price">{fmt(selCard.price, priceDigits(sel))}</span>
            {selCard.pct != null && <span className={selCard.pct >= 0 ? 'up' : 'down'}>{selCard.pct >= 0 ? '▲' : '▼'} {fmt(Math.abs(selCard.pct))}%</span>}
            <QuoteTime quote={selCard.quote} closeDate={selCard.closeDate} now={now} />
          </div>
        )}
        {candles.length ? <Candles rows={candles} theme={theme} digits={priceDigits(sel)} livePrice={selCard?.quote?.price} liveLabel={t('latest')} /> : <div className="muted">{t('noData')}</div>}
      </section>

      <div className={shown.length > 6 ? 'stack' : 'grid2'}>
        <section className="card">
          <h2>{t('volChart')}</h2>
          {vols.length === 0 && <div className="muted">{t('noData')}</div>}
          {vols.map((r) => (
            <div className="bar-row" key={r.symbol}>
              <span>{r.label}</span>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(100, (r.v / vols[0].v) * 100)}%` }} /></div>
              <span style={{ textAlign: 'right' }}>{fmt(r.v, 1)}</span>
            </div>
          ))}
        </section>
        <section className="card">
          <h2>{t('corrChart')}</h2>
          {corr.syms.length === 0 && <div className="muted">{t('noData')}</div>}
          <div className="heat" style={{ gridTemplateColumns: `auto repeat(${corr.syms.length}, minmax(52px, 1fr))` }}>
            <div />
            {corr.syms.map((s) => <div key={s} className="heat-label" style={{ textAlign: 'center' }}>{s}</div>)}
            {corr.syms.map((a, i) => (
              <div key={a} style={{ display: 'contents' }}>
                <div className="heat-label">{a}</div>
                {corr.mat[i].map((v, j) => (
                  <div key={j} className="heat-cell" title={`${a} ↔ ${corr.syms[j]}`}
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
            <thead><tr><th>{t('symbol')}</th><th>{t('assetType')}</th><th className="num">{t('latest')}</th><th className="num">%</th><th>{t('asOf')}</th><th className="num">{t('close')}</th><th className="num">SMA20</th><th className="num">SMA50</th><th>{t('signal')}</th></tr></thead>
            <tbody>
              {allCards.map((c) => (
                <tr key={c.company_id}>
                  <td>{displaySymbol(c)}</td>
                  <td><AssetBadge asset={c} /></td>
                  <td className="num">{fmt(c.price, priceDigits(c))}</td>
                  <td className={`num ${c.pct == null ? '' : c.pct >= 0 ? 'up' : 'down'}`}>{c.pct == null ? '-' : fmt(c.pct)}</td>
                  <td><QuoteTime quote={c.quote} closeDate={c.closeDate} now={now} /></td>
                  <td className="num">{fmt(c.close, priceDigits(c))}</td>
                  <td className="num">{fmt(ind[c.symbol]?.sma_20, priceDigits(c))}</td>
                  <td className="num">{fmt(ind[c.symbol]?.sma_50, priceDigits(c))}</td>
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
