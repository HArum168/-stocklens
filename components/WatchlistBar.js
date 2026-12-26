'use client';
import { useState } from 'react';
import { useApp } from '@/components/Providers';
import Sparkline from '@/components/Sparkline';
import { AssetBadge } from '@/components/AssetFilter';
import QuoteTime from '@/components/QuoteTime';
import { fmt } from '@/lib/analysis';
import { displaySymbol, priceDigits } from '@/lib/assets';

export default function WatchlistBar({ cards, selectedId, onSelect, onToggle, onReorder, now }) {
  const { t } = useApp();
  const [dragId, setDragId] = useState(null);

  function drop(targetId) {
    if (dragId == null || dragId === targetId) return;
    const ids = cards.map((c) => c.company_id);
    ids.splice(ids.indexOf(dragId), 1);
    ids.splice(ids.indexOf(targetId), 0, dragId);
    onReorder(ids);
    setDragId(null);
  }

  if (cards.length === 0) return <div className="muted">{t('watchlistEmpty')}</div>;
  return (
    <div>
      <div className="wl-row">
        {cards.map((c) => (
          <div
            key={c.company_id}
            className={`wl-card ${selectedId === c.company_id ? 'sel' : ''} ${dragId === c.company_id ? 'drag' : ''}`}
            draggable
            onDragStart={() => setDragId(c.company_id)}
            onDragEnd={() => setDragId(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => drop(c.company_id)}
            onClick={() => onSelect(c.company_id)}
          >
            <div className="wl-top">
              <span>{displaySymbol(c)} <AssetBadge asset={c} /></span>
              <button className="star on" title="remove" onClick={(e) => { e.stopPropagation(); onToggle(c.company_id); }}>★</button>
            </div>
            <div className="wl-price">{fmt(c.price, priceDigits(c))}</div>
            <QuoteTime quote={c.quote} closeDate={c.closeDate} now={now} />
            <div className={c.pct == null ? 'muted' : c.pct >= 0 ? 'up' : 'down'} style={{ fontSize: 13 }}>
              {c.pct == null ? '-' : `${c.pct >= 0 ? '▲' : '▼'} ${fmt(Math.abs(c.pct))}%`}
            </div>
            <Sparkline values={c.spark} />
            <span className={`chip ${c.signal === 'neutral' ? '' : c.signal}`}>{t('signal')}: {t(c.signal)}</span>
          </div>
        ))}
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{t('dragHint')}</div>
    </div>
  );
}
