// ประเภทสินทรัพย์: ใช้คอลัมน์ companies.asset_type เป็นหลัก
// ฐานข้อมูลรุ่นเก่าที่ยังไม่มีคอลัมน์นี้ เดาจากสัญลักษณ์แทน (EURUSD หรือแบบ Yahoo Finance)
//   ทองคำ: GOLD, GC=F, XAUUSD, XAU/USD    ฟอเร็กซ์: EURUSD=X, THB=X (= USD/THB)    นอกนั้น: หุ้น
const ASSET_TYPES = ['stock', 'gold', 'forex'];

// ประเภทที่เว็บแสดง หุ้นยังอยู่ในฐานข้อมูลแต่ไม่แสดง
export const SHOWN_TYPES = ['gold', 'forex'];

const FX_CODES = new Set(['USD', 'EUR', 'GBP', 'JPY', 'THB', 'AUD', 'NZD', 'CAD', 'CHF', 'CNY', 'HKD', 'SGD', 'KRW', 'INR', 'MYR', 'IDR', 'PHP', 'VND', 'TWD']);

// คืน [สกุลหลัก, สกุลอ้างอิง] หรือ null ถ้าไม่ใช่คู่เงิน/ทองคำสปอต
function pairOf(symbol) {
  const s = String(symbol || '').toUpperCase().replace('/', '');
  const code = s.replace(/=X$/, '');
  const known = (c) => c === 'XAU' || FX_CODES.has(c);
  if (/^[A-Z]{6}$/.test(code)) {
    const pair = [code.slice(0, 3), code.slice(3)];
    // ไม่มี =X ต้องเป็นรหัสที่รู้จักทั้งคู่ เพื่อไม่ให้ชนกับชื่อหุ้น
    return s.endsWith('=X') || pair.every(known) ? pair : null;
  }
  // Yahoo ย่อคู่ที่ขึ้นต้นด้วย USD เหลือสกุลเดียว เช่น THB=X
  return /^[A-Z]{3}=X$/.test(s) ? ['USD', code] : null;
}

function typeFromSymbol(symbol) {
  if (/^(GOLD|M?GC=F)$/i.test(symbol || '')) return 'gold';
  const pair = pairOf(symbol);
  if (!pair) return 'stock';
  return pair[0] === 'XAU' ? 'gold' : 'forex';
}

// company: แถวจากตาราง companies ({ symbol, asset_type? })
export function assetType(company) {
  return ASSET_TYPES.includes(company?.asset_type) ? company.asset_type : typeFromSymbol(company?.symbol);
}

export const isShown = (company) => SHOWN_TYPES.includes(assetType(company));

// ชื่อที่อ่านง่าย: EURUSD -> EUR/USD
export function displaySymbol(company) {
  const pair = assetType(company) === 'stock' ? null : pairOf(company.symbol);
  return pair ? pair.join('/') : company?.symbol;
}

// จำนวนทศนิยมของราคา: คู่เงินขยับทีละน้อย ถ้าแสดง 2 ตำแหน่งจะมองไม่เห็นการเปลี่ยนแปลง
export function priceDigits(company) {
  if (assetType(company) !== 'forex') return 2;
  return pairOf(company.symbol)?.[1] === 'JPY' ? 3 : 4;
}
