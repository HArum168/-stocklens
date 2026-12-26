import { supabase } from '@/lib/supabase';
import { assetType } from '@/lib/assets';

// price_clean.is_filled บอกตรงๆ ว่าวันไหนเป็นค่าที่เติม ฐานข้อมูลรุ่นเก่าอาจยังไม่มีคอลัมน์นี้ (ตรวจครั้งเดียวแล้วจำไว้)
let filledCheck = null;
function hasFilledColumn() {
  filledCheck ||= supabase.from('price_clean').select('is_filled').limit(1).then(({ error }) => {
    if (!error) return true;
    if (error.code === '42703') return false;   // undefined_column
    filledCheck = null;                          // ปัญหาอื่น: ลองใหม่ครั้งหน้า และให้คำขอจริงรายงาน error
    return true;
  });
  return filledCheck;
}

// สำรองสำหรับฐานข้อมูลที่ไม่มี is_filled: ตัดวันที่เติมค่าของสินทรัพย์ที่ไม่มีปริมาณซื้อขาย คือเสาร์/อาทิตย์
// และวันที่ราคาทั้งแท่งเท่ากับราคาปิดของวันก่อนหน้า หรือซ้ำกับแท่งก่อนหน้าทุกค่า
export function dropFilledDays(rows) {
  const ohlc = (r) => [r.open_price, r.high_price, r.low_price, r.close_price].map(Number);
  return rows.filter((r, i) => {
    const day = new Date(`${r.trade_date}T00:00:00Z`).getUTCDay();
    if (day === 0 || day === 6) return false;
    if (i === 0) return true;
    const cur = ohlc(r), prev = ohlc(rows[i - 1]);
    return !(cur.every((v) => v === prev[3]) || cur.every((v, k) => v === prev[k]));
  });
}

// ราคาล่าสุดของสินทรัพย์ตัวเดียว เรียงจากเก่าไปใหม่
// ดึงแยกทีละตัว เพราะ Supabase จำกัด 1,000 แถวต่อคำขอ ถ้าดึงรวมกันทุกตัวจะแย่งโควตากัน
export async function fetchPrices(company, limit) {
  const exact = await hasFilledColumn();
  const byVolume = !exact && assetType(company) === 'stock';
  let q = supabase.from('price_clean').select('trade_date,open_price,high_price,low_price,close_price')
    .eq('company_id', company.company_id);
  if (exact) q = q.eq('is_filled', false);
  // รุ่นเก่า: หุ้นใช้ volume>0 ส่วนทองคำ/ฟอเร็กซ์อาจไม่มี volume เลย จึงใช้ dropFilledDays แทน
  else if (byVolume) q = q.gt('volume', 0);
  const { data, error } = await q.order('trade_date', { ascending: false }).limit(limit);
  const rows = (data || []).reverse();
  return { rows: exact || byVolume ? rows : dropFilledDays(rows), error };
}
