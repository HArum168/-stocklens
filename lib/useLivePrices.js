'use client';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { assetType } from '@/lib/assets';

const TICK = 15_000;
const SEC = 1000, MIN = 60 * SEC;
const SLACK = 2 * SEC;   // กันตัวจับเวลาคลาดเล็กน้อยแล้วข้ามไปทั้งรอบ

// ราคาสดจาก /api/live เฉพาะตอนที่แท็บนี้เปิดดูอยู่
// แพ็กเกจฟรีจำกัดจำนวนครั้ง จึงถามแต่ละตัวถี่ไม่เท่ากัน: ทองคำ 15 วินาที คู่เงินที่เลือก 1 นาที คู่เงินอื่น 10 นาที
// คืน { prices: { SYMBOL: {...} }, errors: { SYMBOL: code }, now }
export function useLivePrices(assets, selected) {
  const [state, setState] = useState({ prices: {}, errors: {}, now: Date.now() });
  const asked = useRef({});      // symbol -> เวลาที่ถามล่าสุด
  const missing = useRef(false); // ไม่มี /api/live ในเว็บรุ่นนี้

  useEffect(() => {
    if (!assets.length) return;
    let alive = true;

    async function tick() {
      if (document.hidden) return;
      const now = Date.now();
      setState((s) => ({ ...s, now }));
      if (missing.current) return;
      const every = (a) => (assetType(a) === 'gold' ? 15 * SEC : a.symbol === selected ? MIN : 10 * MIN);
      const due = assets.filter((a) => now - (asked.current[a.symbol] ?? 0) >= every(a) - SLACK).map((a) => a.symbol);
      if (!due.length) return;
      due.forEach((s) => { asked.current[s] = now; });

      let body = null;
      try {
        const { data } = await supabase.auth.getSession();
        const res = await fetch(`/api/live?symbols=${due.map(encodeURIComponent).join(',')}`, {
          headers: { Authorization: `Bearer ${data.session?.access_token || ''}` },
        });
        if (res.status === 404) missing.current = true;
        if (res.ok) body = await res.json();
      } catch {}
      if (!alive) return;
      setState((s) => {
        const prices = { ...s.prices }, errors = { ...s.errors };
        due.forEach((d) => { if (body) delete errors[d]; else errors[d] = 'unavailable'; });
        Object.assign(errors, body?.errors);
        (body?.prices || []).forEach((p) => { prices[p.symbol] = p; });
        return { prices, errors, now: Date.now() };
      });
    }

    tick();
    const timer = setInterval(tick, TICK);
    document.addEventListener('visibilitychange', tick);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [assets, selected]);

  return state;
}

// สถานะของราคา: live = ราคาไม่เกิน 2 นาที, old = ราคาก่อนหน้านี้, closed = ตลาดปิด
// fetched = ผู้ให้บริการไม่บอกเวลาของราคา จึงรู้แค่ว่าดึงมาเมื่อไร และไม่เรียกว่าราคาสด
export function quoteStatus(p, now) {
  if (p.market_open === false) return 'closed';
  if (!p.quoted_at) return 'fetched';
  return now - new Date(p.quoted_at).getTime() <= 2 * MIN ? 'live' : 'old';
}
