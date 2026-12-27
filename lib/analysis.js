// ฟังก์ชันคำนวณฝั่งเว็บ (ใช้แสดงผลเท่านั้น ตัวเลขหลักมาจากฐานข้อมูล)

// สัญญาณทางเทคนิค: ขาขึ้น close>SMA20>SMA50, ขาลง close<SMA20<SMA50, นอกนั้นไม่ชัดเจน
export function trendSignal(close, sma20, sma50) {
  if ([close, sma20, sma50].some((v) => v == null || Number.isNaN(Number(v)))) return 'neutral';
  const c = Number(close), a = Number(sma20), b = Number(sma50);
  if (c > a && a > b) return 'up';
  if (c < a && a < b) return 'down';
  return 'neutral';
}

export function sma(values, n) {
  return values.map((_, i) => {
    if (i + 1 < n) return null;
    let s = 0;
    for (let k = i + 1 - n; k <= i; k++) s += values[k];
    return s / n;
  });
}

export function pearson(x, y) {
  const n = Math.min(x.length, y.length);
  if (n < 5) return null;
  const mx = x.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const my = y.slice(0, n).reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

// SMA20/50 และความผันผวน 30 วัน (% รายวัน) จากราคาปิด ใช้เมื่อ v_volatility_30d ไม่มีข้อมูลของตัวนั้น
export function indicatorsFrom(closes) {
  const last = (n) => sma(closes, n).at(-1) ?? null;
  const w = closes.slice(-31);
  let vol = null;
  if (w.length === 31) {
    const r = w.slice(1).map((c, i) => ((c - w[i]) / w[i]) * 100);
    const mean = r.reduce((s, v) => s + v, 0) / r.length;
    vol = Math.sqrt(r.reduce((s, v) => s + (v - mean) ** 2, 0) / (r.length - 1));
  }
  return { sma_20: last(20), sma_50: last(50), volatility_30d: vol };
}

export const fmt = (v, d = 2) =>
  v == null || Number.isNaN(Number(v)) ? '-' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
