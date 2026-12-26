"""ดึงราคารายวันของหุ้น ทองคำ และคู่เงินจาก Yahoo Finance ลง Supabase

    python pipeline/fetch_prices.py                          ดึงทุกตัวที่ is_active แล้วบันทึกลงฐานข้อมูล
    python pipeline/fetch_prices.py --try AAPL GC=F EURUSD=X  ลองดึงแล้วพิมพ์ผล ไม่แตะฐานข้อมูล

รันซ้ำได้ ราคาเดิมจะถูกเขียนทับ ไม่ซ้ำแถว
"""
import argparse
import math
import os
import sys
import time as clock
from datetime import datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
import yfinance as yf
from dotenv import load_dotenv

SOURCE_NAME = "Yahoo Finance"
HISTORY_DAYS = 730  # 2 ปี: หน้าเว็บโหลดกราฟได้ไม่เกิน 1,000 แถวต่อตัว
PAUSE_SECONDS = 1
yf.config.debug.hide_exceptions = False  # ให้ yfinance แจ้ง error แทนการคืนตารางว่าง

# แท่งของวันนี้ยังไม่จบจนกว่าจะเลยเวลานี้ (เวลาท้องถิ่นของตลาด) ก่อนหน้านั้นจะไม่บันทึก
# None = จบเมื่อขึ้นวันใหม่
SETTLES = {
    "NASDAQ": (ZoneInfo("America/New_York"), time(16, 30)),
    "SET": (ZoneInfo("Asia/Bangkok"), time(17, 30)),
    "COMEX": (ZoneInfo("America/New_York"), time(17, 30)),
    "FOREX": (ZoneInfo("Europe/London"), None),
}
DEFAULT_SETTLE = (ZoneInfo("America/New_York"), None)


def last_finished_day(exchange, now):
    """วันล่าสุดที่แท่งราคารายวันจบแล้วของตลาดนั้น"""
    tz, settle = SETTLES.get((exchange or "").upper(), DEFAULT_SETTLE)
    local = now.astimezone(tz)
    finished_today = settle is not None and local.time() >= settle
    return local.date() if finished_today else local.date() - timedelta(days=1)


def number(value):
    """ค่าว่าง/NaN เป็น None"""
    return None if value is None or not math.isfinite(value) else float(value)


def to_rows(frame, last_day, has_volume=True):
    """แปลงตารางจาก yfinance เป็นแถวของ price_raw"""
    rows = {}
    for stamp, r in frame.iterrows():
        day = stamp.date()
        # Yahoo ส่งราคาล่าสุดของคู่เงินเป็นแท่งวันเสาร์-อาทิตย์ ทั้งที่ตลาดปิด
        if day > last_day or day.weekday() >= 5:
            continue
        volume = number(r["Volume"]) if has_volume else None
        rows[day] = {
            "trade_date": day.isoformat(),
            "open_price": number(r["Open"]),
            "high_price": number(r["High"]),
            "low_price": number(r["Low"]),
            "close_price": number(r["Close"]),
            "volume": None if volume is None else int(volume),
        }
    return [rows[d] for d in sorted(rows)]


def fetch(source_symbol, start):
    # auto_adjust=False: ราคาปิดจริง (Yahoo ปรับการแตกหุ้นให้แล้ว แต่ไม่ปรับปันผล)
    # keepna=True: เก็บวันที่ราคาหาย เพื่อนับในสรุปข้อมูลขาดหาย
    frame = yf.Ticker(source_symbol).history(
        start=start.isoformat(), interval="1d", auto_adjust=False,
        actions=False, keepna=True, timeout=30,
    )
    if frame.empty:
        raise RuntimeError("Yahoo returned no rows")
    return frame


class Database:
    """เรียก Supabase Data API ด้วย secret key"""

    def __init__(self, url, key):
        self.base = url.rstrip("/") + "/rest/v1/"
        self.http = requests.Session()
        self.http.headers["apikey"] = key
        if key.startswith("eyJ"):  # service_role แบบเดิมเป็น JWT ส่วน sb_secret_ ห้ามส่งเป็น Bearer
            self.http.headers["Authorization"] = f"Bearer {key}"

    def call(self, method, path, **kwargs):
        res = self.http.request(method, self.base + path, timeout=60, **kwargs)
        if not res.ok:
            raise RuntimeError(f"Supabase {method} {path}: {res.status_code} {res.text[:300]}")
        return res.json() if res.content else None

    def instruments(self):
        return self.call("GET", "companies", params={
            "select": "company_id,symbol,source_symbol,exchange,asset_type",
            "is_active": "eq.true", "order": "company_id"})

    def start_run(self):
        sources = self.call("GET", "data_sources", params={"select": "source_id", "source_name": f"eq.{SOURCE_NAME}"})
        if not sources:
            raise RuntimeError(f"data_sources has no row named {SOURCE_NAME}")
        run = self.call("POST", "pipeline_runs", json={"source_id": sources[0]["source_id"]},
                        headers={"Prefer": "return=representation"})
        return run[0]["run_id"]

    def finish_run(self, run_id, status, fetched, missing, errors):
        self.call("PATCH", "pipeline_runs", params={"run_id": f"eq.{run_id}"}, json={
            "status": status, "rows_fetched": fetched, "rows_missing": missing,
            "run_finished_at": datetime.now(timezone.utc).isoformat(),
            "error_message": "\n".join(errors)[:4000] or None})

    def save_prices(self, company_id, run_id, start, rows):
        return self.call("POST", "rpc/save_prices", json={
            "p_company_id": company_id, "p_run_id": run_id, "p_from": start.isoformat(), "p_rows": rows})


def run(db, now):
    start = now.date() - timedelta(days=HISTORY_DAYS)
    instruments = db.instruments()
    if not instruments:
        raise RuntimeError("companies has no active rows")
    run_id = db.start_run()
    fetched = missing = 0
    errors = []
    status = "failed"
    try:
        for item in instruments:
            symbol = item["symbol"]
            # ตัวหนึ่งล้มเหลวไม่ทำให้ตัวอื่นหยุด และราคาเดิมของตัวนั้นยังอยู่
            try:
                frame = fetch(item["source_symbol"] or symbol, start)
                rows = to_rows(frame, last_finished_day(item["exchange"], now), item["asset_type"] != "forex")
                db.save_prices(item["company_id"], run_id, start, rows)
            except Exception as e:
                errors.append(f"{symbol}: {e}")
                print(f"  FAILED  {symbol}: {e}", file=sys.stderr)
            else:
                fetched += len(rows)
                missing += sum(r["close_price"] is None for r in rows)
                print(f"  ok      {symbol}: {len(rows)} days, latest {rows[-1]['trade_date']}")
            clock.sleep(PAUSE_SECONDS)
        status = "success" if not errors else "failed" if len(errors) == len(instruments) else "partial"
    finally:
        db.finish_run(run_id, status, fetched, missing, errors)
    print(f"{status}: {fetched} rows, {missing} without a close, {len(errors)} of {len(instruments)} symbols failed")
    return status == "success"


def try_symbols(symbols, now):
    ok = True
    for symbol in symbols:
        try:
            frame = fetch(symbol, now.date() - timedelta(days=14))
            print(f"\n{symbol}\n{frame[['Open', 'High', 'Low', 'Close', 'Volume']].tail(5)}")
        except Exception as e:
            ok = False
            print(f"\n{symbol}: FAILED {e}", file=sys.stderr)
    return ok


def main():
    parser = argparse.ArgumentParser(description="Fetch daily prices from Yahoo Finance into Supabase")
    parser.add_argument("--try", dest="symbols", nargs="+", metavar="SYMBOL",
                        help="fetch these Yahoo symbols and print them, without using the database")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    if args.symbols:
        return try_symbols(args.symbols, now)

    load_dotenv(Path(__file__).with_name(".env"))
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SECRET_KEY")
    if not url or not key:
        sys.exit("Set SUPABASE_URL and SUPABASE_SECRET_KEY in pipeline/.env (see pipeline/.env.example)")
    return run(Database(url, key), now)


if __name__ == "__main__":
    sys.exit(0 if main() else 1)
