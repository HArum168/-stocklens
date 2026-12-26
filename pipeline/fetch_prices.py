"""ดึงราคารายวันของหุ้น ทองคำ และคู่เงินจาก Twelve Data ลง Supabase

    python pipeline/fetch_prices.py                          ดึงทุกตัวที่ is_active แล้วบันทึกลงฐานข้อมูล
    python pipeline/fetch_prices.py --try AAPL PTT.BK EURUSD   ลองดึงแล้วพิมพ์ผล ไม่แตะฐานข้อมูล

รันซ้ำได้ ราคาเดิมจะถูกเขียนทับ ไม่ซ้ำแถว
"""
import argparse
import os
import re
import sys
import time as clock
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from dotenv import load_dotenv

SOURCE_NAME = "Twelve Data"
API_URL = "https://api.twelvedata.com/time_series"
HISTORY_DAYS = 730  # 2 ปี: หน้าเว็บโหลดกราฟได้ไม่เกิน 1,000 แถวต่อตัว

# แท่งของวันนี้ยังไม่จบจนกว่าจะเลยเวลานี้ (เวลาท้องถิ่นของตลาด) ก่อนหน้านั้นจะไม่บันทึก
SETTLES = {
    "NASDAQ": (ZoneInfo("America/New_York"), time(16, 30)),
    "SET": (ZoneInfo("Asia/Bangkok"), time(17, 30)),
}
# ทองคำ คู่เงิน และตลาดที่ไม่รู้จัก: จบเมื่อขึ้นวันใหม่ตามเวลา UTC
DEFAULT_SETTLE = (timezone.utc, None)


def last_finished_day(exchange, now):
    """วันล่าสุดที่แท่งราคารายวันจบแล้วของตลาดนั้น"""
    tz, settle = SETTLES.get((exchange or "").upper(), DEFAULT_SETTLE)
    local = now.astimezone(tz)
    finished_today = settle is not None and local.time() >= settle
    return local.date() if finished_today else local.date() - timedelta(days=1)


def source_query(symbol):
    """แปลงสัญลักษณ์ในเว็บเป็นพารามิเตอร์ของ Twelve Data"""
    if symbol.endswith(".BK"):
        return {"symbol": symbol[:-3], "mic_code": "XBKK"}
    if "/" in symbol:
        return {"symbol": symbol}
    if re.fullmatch(r"[A-Z]{6}", symbol):  # คู่เงิน เช่น EURUSD (หุ้นสหรัฐฯ มีไม่เกิน 5 ตัวอักษร)
        return {"symbol": f"{symbol[:3]}/{symbol[3:]}"}
    return {"symbol": symbol, "country": "United States"}


def number(value):
    return None if value in (None, "") else float(value)


def to_rows(values, last_day):
    """แปลงคำตอบของ Twelve Data เป็นแถวของ price_raw"""
    rows = {}
    for v in values:
        day = date.fromisoformat(v["datetime"][:10])
        # คู่เงินมีแท่งวันเสาร์-อาทิตย์ ทั้งที่ตลาดปิดเกือบทั้งวัน จึงข้าม
        if day > last_day or day.weekday() >= 5:
            continue
        volume = number(v.get("volume"))  # ทองคำและคู่เงินไม่มีปริมาณ
        rows[day] = {
            "trade_date": day.isoformat(),
            "open_price": number(v.get("open")),
            "high_price": number(v.get("high")),
            "low_price": number(v.get("low")),
            "close_price": number(v.get("close")),
            "volume": None if volume is None else int(volume),
        }
    return [rows[d] for d in sorted(rows)]


def fetch(symbol, start, key):
    params = {**source_query(symbol), "interval": "1day", "start_date": start.isoformat(),
              "order": "asc", "adjust": "splits"}
    for attempt in range(3):
        res = requests.get(API_URL, params=params, headers={"Authorization": f"apikey {key}"}, timeout=30)
        try:
            body = res.json()
        except ValueError:
            raise RuntimeError(f"Twelve Data returned HTTP {res.status_code} without JSON") from None
        # โควตาคิดเป็นรายนาที (แพ็กเกจฟรี 8 ครั้ง) รอให้ขึ้นนาทีใหม่แล้วลองอีกครั้ง
        if body.get("code") == 429 and attempt < 2:
            print("  waiting a minute for the Twelve Data request limit")
            clock.sleep(61)
            continue
        break
    if body.get("status") != "ok":
        raise RuntimeError(f"Twelve Data {body.get('code', res.status_code)}: {body.get('message', 'unknown error')}")
    if not body.get("values"):
        raise RuntimeError("Twelve Data returned no rows")
    return body["values"]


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
            "select": "company_id,symbol,source_symbol,exchange",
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


def run(db, key, now):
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
                values = fetch(item["source_symbol"] or symbol, start, key)
                rows = to_rows(values, last_finished_day(item["exchange"], now))
                db.save_prices(item["company_id"], run_id, start, rows)
            except Exception as e:
                errors.append(f"{symbol}: {e}")
                print(f"  FAILED  {symbol}: {e}", file=sys.stderr)
            else:
                fetched += len(rows)
                missing += sum(r["close_price"] is None for r in rows)
                print(f"  ok      {symbol}: {len(rows)} days, latest {rows[-1]['trade_date']}")
        status = "success" if not errors else "failed" if len(errors) == len(instruments) else "partial"
    finally:
        db.finish_run(run_id, status, fetched, missing, errors)
    print(f"{status}: {fetched} rows, {missing} without a close, {len(errors)} of {len(instruments)} symbols failed")
    return status == "success"


def try_symbols(symbols, key, now):
    ok = True
    for symbol in symbols:
        try:
            rows = to_rows(fetch(symbol, now.date() - timedelta(days=14), key), now.date())
            print(f"\n{symbol}")
            for r in rows[-5:]:
                print("  ", *r.values())
        except Exception as e:
            ok = False
            print(f"\n{symbol}: FAILED {e}", file=sys.stderr)
    return ok


def main():
    parser = argparse.ArgumentParser(description="Fetch daily prices from Twelve Data into Supabase")
    parser.add_argument("--try", dest="symbols", nargs="+", metavar="SYMBOL",
                        help="fetch these symbols and print them, without using the database")
    args = parser.parse_args()
    load_dotenv(Path(__file__).with_name(".env"))
    needed = ["TWELVE_DATA_API_KEY"] + ([] if args.symbols else ["SUPABASE_URL", "SUPABASE_SECRET_KEY"])
    absent = [name for name in needed if not os.environ.get(name)]
    if absent:
        sys.exit(f"Set {', '.join(absent)} in pipeline/.env (see pipeline/.env.example)")

    key, now = os.environ["TWELVE_DATA_API_KEY"], datetime.now(timezone.utc)
    if args.symbols:
        return try_symbols(args.symbols, key, now)
    return run(Database(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"]), key, now)


if __name__ == "__main__":
    sys.exit(0 if main() else 1)
