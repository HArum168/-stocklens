import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ราคาสดของทองคำ (iTick) และคู่เงิน (Twelve Data) เรียกจากเซิร์ฟเวอร์เท่านั้น คีย์จึงไม่ถึงเบราว์เซอร์
// GET /api/live?symbols=GOLD,EURUSD  ต้องล็อกอิน (Authorization: Bearer <access token>)
const PAIRS = ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD', 'USDTHB'];
const SYMBOLS = ['GOLD', ...PAIRS];

// โควตาแพ็กเกจฟรีต่อนาที และอายุของราคาที่ใช้ซ้ำได้ก่อนถามใหม่
const ITICK = { perMinute: 5, maxAgeMs: 15_000, calls: [] };
const TWELVE = { perMinute: 8, maxAgeMs: 55_000, calls: [] };

// เก็บในหน่วยความจำของเซิร์ฟเวอร์ (หายเมื่อเซิร์ฟเวอร์เริ่มใหม่ ซึ่งแค่ทำให้ถามใหม่หนึ่งครั้ง)
const cache = new Map(); // symbol -> ราคาล่าสุด

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
const fail = (reason) => Object.assign(new Error(reason), { reason });

// จองโควตา n ครั้ง คืน false ถ้าเกินต่อนาที
function reserve(provider, n) {
  const now = Date.now();
  provider.calls = provider.calls.filter((t) => now - t < 60_000);
  if (provider.calls.length + n > provider.perMinute) return false;
  for (let i = 0; i < n; i++) provider.calls.push(now);
  return true;
}

async function getJson(url, headers) {
  const res = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (res.status === 429) throw fail('rate_limited');
  if (res.status === 401) throw fail('unauthorized');
  return res.json();
}

function store(symbol, fields) {
  if (fields.price == null) throw fail('unavailable');
  cache.set(symbol, { symbol, ...fields, fetched_at: iso(Date.now()) });
}

// คีย์ฟรีของ iTick ใช้ api-free ส่วนคีย์แบบเสียเงินใช้ api จำโดเมนที่ใช้ได้ไว้
const itickHosts = ['api-free.itick.org', 'api.itick.org'];

async function getItick(key) {
  const ask = () => getJson(`https://${itickHosts[0]}/forex/quote?region=GB&code=XAUUSD`, { accept: 'application/json', token: key });
  try { return await ask(); } catch (e) {
    if (e.reason !== 'unauthorized') throw e;
    itickHosts.reverse();
    return ask();
  }
}

async function fetchGold(key) {
  const body = await getItick(key);
  const d = body?.data;
  if (body?.code !== 0 || !d) {
    console.error('iTick error', body?.code, String(body?.msg).slice(0, 200));
    throw fail('unavailable');
  }
  const price = num(d.ld), change = num(d.ch);
  store('GOLD', {
    price,
    previous_close: price != null && change != null ? price - change : null,
    change_pct: num(d.chp),
    market_open: null, // iTick ไม่ได้อธิบายความหมายของสถานะตลาดไว้
    quoted_at: iso(num(d.t)),
  });
}

async function fetchPairs(pairs, key) {
  const names = pairs.map((p) => `${p.slice(0, 3)}/${p.slice(3)}`);
  const body = await getJson(`https://api.twelvedata.com/quote?symbol=${encodeURIComponent(names.join(','))}`, { Authorization: `apikey ${key}` });
  if (body?.code) {
    console.error('Twelve Data error', body.code, String(body.message).slice(0, 200));
    throw fail(body.code === 429 ? 'rate_limited' : 'unavailable');
  }
  const errors = {};
  pairs.forEach((p, i) => {
    const q = pairs.length === 1 ? body : body[names[i]]; // ขอหลายคู่ได้ผลเป็นวัตถุแยกตามชื่อคู่
    try {
      store(p, {
        price: num(q?.close),
        previous_close: num(q?.previous_close),
        change_pct: num(q?.percent_change),
        market_open: typeof q?.is_market_open === 'boolean' ? q.is_market_open : null,
        quoted_at: iso(num(q?.last_quote_at) * 1000),
      });
    } catch (e) { errors[p] = e.reason; }
  });
  return errors;
}

export async function GET(req) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return Response.json({ error: 'server not configured' }, { status: 500 });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const { data: u, error: uerr } = await createClient(url, anon, { auth: { persistSession: false } }).auth.getUser(token);
  if (uerr || !u?.user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const asked = new Set((new URL(req.url).searchParams.get('symbols') || '').toUpperCase().split(','));
  const symbols = SYMBOLS.filter((s) => asked.has(s));
  if (!symbols.length) return Response.json({ error: 'bad request', symbols: SYMBOLS }, { status: 400 });

  const errors = {};
  const stale = (s, p) => !cache.has(s) || Date.now() - Date.parse(cache.get(s).fetched_at) >= p.maxAgeMs;
  async function refresh(provider, key, want, run) {
    if (!want.length) return;
    let reason = null;
    if (!key) reason = 'not_configured';
    else if (!reserve(provider, want.length)) reason = 'rate_limited';
    else {
      try { Object.assign(errors, await run(key)); } catch (e) {
        if (!e.reason || e.reason === 'unauthorized') console.error('live price failed', e);
        reason = e.reason === 'rate_limited' ? e.reason : 'unavailable';
      }
    }
    if (reason) want.forEach((s) => { errors[s] = reason; });
  }
  const pairs = symbols.filter((s) => s !== 'GOLD' && stale(s, TWELVE));
  await Promise.all([
    refresh(ITICK, process.env.ITICK_API_KEY, symbols.filter((s) => s === 'GOLD' && stale(s, ITICK)), fetchGold),
    refresh(TWELVE, process.env.TWELVE_DATA_API_KEY, pairs, (key) => fetchPairs(pairs, key)),
  ]);

  return Response.json(
    { prices: symbols.filter((s) => cache.has(s)).map((s) => cache.get(s)), errors },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
