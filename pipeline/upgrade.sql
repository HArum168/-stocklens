-- StockLens: อัปเกรดฐานข้อมูลเดิมให้รองรับทองคำและคู่เงิน
-- รันใน Supabase SQL Editor รันซ้ำได้ ไม่ลบข้อมูลหุ้นเดิม และถ้ามีข้อผิดพลาดจะไม่เปลี่ยนอะไรเลย
BEGIN;

DO $$
DECLARE absent text;
BEGIN
  SELECT string_agg(t, ', ') INTO absent
  FROM unnest(ARRAY['companies','data_sources','ingestion_runs','price_raw','price_clean',
                    'imputation_log','technical_indicators']) AS t
  WHERE to_regclass('public.' || t) IS NULL;
  IF absent IS NOT NULL THEN
    RAISE EXCEPTION 'Missing tables: %. Nothing was changed. This script upgrades an existing StockLens database.', absent;
  END IF;
END $$;

-- ---------- ชนิดสินทรัพย์ (แถวเดิมทั้งหมดเป็น stock) ----------
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS asset_type TEXT NOT NULL DEFAULT 'stock',
  ADD COLUMN IF NOT EXISTS source_symbol TEXT;   -- หน้าจัดการข้อมูลอ่านช่องนี้ ตัวดึงราคาไม่ใช้
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_asset_type_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_asset_type_check CHECK (asset_type IN ('stock', 'gold', 'forex'));

-- ---------- วันที่เติมค่า และปริมาณที่ว่างได้ ----------
ALTER TABLE public.price_clean ALTER COLUMN volume DROP NOT NULL;   -- ทองคำและคู่เงินไม่มีปริมาณ
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'price_clean' AND column_name = 'is_filled') THEN
    ALTER TABLE public.price_clean ADD COLUMN is_filled BOOLEAN NOT NULL DEFAULT FALSE;
    -- วันที่เติมค่า = ข้อมูลดิบไม่มีราคาปิด (เกณฑ์เดียวกับ v_calendar_gaps) ถ้าไม่มีข้อมูลดิบให้ดูจากปริมาณ 0
    UPDATE public.price_clean pc SET is_filled = TRUE
    WHERE CASE WHEN pc.source_price_raw_id IS NULL THEN pc.volume = 0
               ELSE EXISTS (SELECT 1 FROM public.price_raw pr
                            WHERE pr.price_raw_id = pc.source_price_raw_id AND pr.close_price IS NULL) END;
  END IF;
END $$;

-- ---------- แหล่งข้อมูลและรายการสินทรัพย์ ----------
INSERT INTO public.data_sources (source_name, source_type, base_url) VALUES
  ('Twelve Data', 'api', 'https://api.twelvedata.com'),
  ('iTick',       'api', 'https://api.itick.org')
ON CONFLICT (source_name) DO NOTHING;

INSERT INTO public.companies (symbol, company_name, exchange, sector, currency, asset_type) VALUES
  -- ทองคำ spot ดอลลาร์ต่อออนซ์ (ไม่ใช่ราคาทองไทยต่อบาท)
  ('GOLD',   'Gold spot (USD/oz)',             'SPOT',  'Gold',  'USD', 'gold'),
  ('EURUSD', 'Euro / US Dollar',               'FOREX', 'Forex', 'USD', 'forex'),
  ('GBPUSD', 'British Pound / US Dollar',      'FOREX', 'Forex', 'USD', 'forex'),
  ('USDJPY', 'US Dollar / Japanese Yen',       'FOREX', 'Forex', 'JPY', 'forex'),
  ('USDCHF', 'US Dollar / Swiss Franc',        'FOREX', 'Forex', 'CHF', 'forex'),
  ('AUDUSD', 'Australian Dollar / US Dollar',  'FOREX', 'Forex', 'USD', 'forex'),
  ('USDCAD', 'US Dollar / Canadian Dollar',    'FOREX', 'Forex', 'CAD', 'forex'),
  ('NZDUSD', 'New Zealand Dollar / US Dollar', 'FOREX', 'Forex', 'USD', 'forex'),
  ('USDTHB', 'US Dollar / Thai Baht',          'FOREX', 'Forex', 'THB', 'forex')
ON CONFLICT (symbol) DO UPDATE SET asset_type = EXCLUDED.asset_type;

-- ---------- บันทึกราคา ----------
-- แทนที่ราคาทั้งหมดของทองคำหรือคู่เงินหนึ่งตัว (สำเร็จทั้งหมดหรือไม่เปลี่ยนเลย) ไม่ยอมแตะหุ้น
-- p_rows: [{trade_date, open_price, high_price, low_price, close_price}]
CREATE OR REPLACE FUNCTION public.save_prices(p_company_id INT, p_run_id INT, p_rows JSONB)
RETURNS INT LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_saved INT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE company_id = p_company_id AND asset_type IN ('gold', 'forex')) THEN
    RAISE EXCEPTION 'company % is not gold or forex', p_company_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r WHERE r ->> 'close_price' IS NOT NULL) THEN
    RAISE EXCEPTION 'no usable prices for company %', p_company_id;
  END IF;

  DELETE FROM public.technical_indicators WHERE company_id = p_company_id;
  DELETE FROM public.price_clean WHERE company_id = p_company_id;
  DELETE FROM public.price_raw WHERE company_id = p_company_id;   -- ลบ imputation_log ของแถวเหล่านี้ด้วย

  -- ข้อมูลดิบ: วันจันทร์-ศุกร์ที่แหล่งข้อมูลไม่มีแถว เก็บเป็นแถวว่าง เหมือนข้อมูลหุ้นเดิม
  WITH src AS (
    SELECT * FROM jsonb_to_recordset(p_rows) AS r(trade_date DATE, open_price NUMERIC, high_price NUMERIC,
                                                  low_price NUMERIC, close_price NUMERIC)
  ), bounds AS (
    SELECT min(trade_date) AS d0, max(trade_date) AS d1 FROM src WHERE close_price IS NOT NULL
  ), days AS (
    SELECT g::date AS d FROM bounds, generate_series(d0::timestamp, d1::timestamp, interval '1 day') g
    WHERE extract(isodow FROM g) < 6
  )
  INSERT INTO public.price_raw (company_id, run_id, trade_date, open_price, high_price, low_price, close_price)
  SELECT p_company_id, p_run_id, days.d, src.open_price, src.high_price, src.low_price, src.close_price
  FROM days LEFT JOIN src ON src.trade_date = days.d;

  -- ข้อมูลพร้อมใช้: วันที่ไม่มีราคาปิดใช้ราคาปิดก่อนหน้า
  INSERT INTO public.price_clean (company_id, trade_date, open_price, high_price, low_price, close_price,
                                  volume, source_price_raw_id, is_filled)
  SELECT r.company_id, r.trade_date,
         CASE WHEN f.filled THEN prev.close_price ELSE COALESCE(r.open_price, r.close_price) END,
         CASE WHEN f.filled THEN prev.close_price ELSE GREATEST(r.high_price, r.open_price, r.close_price) END,
         CASE WHEN f.filled THEN prev.close_price ELSE LEAST(r.low_price, r.open_price, r.close_price) END,
         prev.close_price,
         CASE WHEN f.filled THEN 0 END,
         r.price_raw_id, f.filled
  FROM public.price_raw r
  CROSS JOIN LATERAL (SELECT r.close_price IS NULL AS filled) f
  CROSS JOIN LATERAL (
    SELECT x.close_price FROM public.price_raw x
    WHERE x.company_id = p_company_id AND x.trade_date <= r.trade_date AND x.close_price IS NOT NULL
    ORDER BY x.trade_date DESC LIMIT 1
  ) prev
  WHERE r.company_id = p_company_id;
  GET DIAGNOSTICS v_saved = ROW_COUNT;

  -- MAR [เดา]: การขาดหายขึ้นกับปฏิทินตลาด
  INSERT INTO public.imputation_log (price_raw_id, column_name, missing_mechanism, method_used, imputed_value)
  SELECT source_price_raw_id, 'close_price', 'MAR', 'forward_fill', close_price
  FROM public.price_clean WHERE company_id = p_company_id AND is_filled;

  -- ตัวชี้วัดจากวันที่มีราคาจริงเท่านั้น daily_return และ volatility_30d เป็น % ต่อวัน
  INSERT INTO public.technical_indicators (company_id, trade_date, sma_20, sma_50, volatility_30d, daily_return)
  SELECT p_company_id, trade_date,
         CASE WHEN n >= 20 THEN avg(close_price) OVER (ORDER BY trade_date ROWS 19 PRECEDING) END,
         CASE WHEN n >= 50 THEN avg(close_price) OVER (ORDER BY trade_date ROWS 49 PRECEDING) END,
         CASE WHEN n >= 31 THEN stddev_samp(ret) OVER (ORDER BY trade_date ROWS 29 PRECEDING) END,
         ret
  FROM (
    SELECT trade_date, close_price, row_number() OVER w AS n,
           (close_price / NULLIF(lag(close_price) OVER w, 0) - 1) * 100 AS ret
    FROM public.price_clean WHERE company_id = p_company_id AND NOT is_filled
    WINDOW w AS (ORDER BY trade_date)
  ) t;

  RETURN v_saved;
END $$;

-- เรียกได้เฉพาะตัวดึงราคา (secret key)
REVOKE ALL ON FUNCTION public.save_prices(INT, INT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_prices(INT, INT, JSONB) TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.ingestion_runs_run_id_seq, public.price_raw_price_raw_id_seq,
  public.price_clean_price_clean_id_seq, public.imputation_log_log_id_seq,
  public.technical_indicators_indicator_id_seq TO service_role;

COMMIT;

-- ให้ API เห็นคอลัมน์และฟังก์ชันใหม่ทันที
NOTIFY pgrst, 'reload schema';

-- ผลลัพธ์: จำนวนสินทรัพย์และแถวราคาแยกตามชนิด
SELECT c.asset_type, count(DISTINCT c.company_id) AS assets, count(p.company_id) AS price_rows,
       count(*) FILTER (WHERE p.is_filled) AS filled_rows, max(p.trade_date) AS latest_day
FROM public.companies c LEFT JOIN public.price_clean p USING (company_id)
GROUP BY c.asset_type ORDER BY c.asset_type;
