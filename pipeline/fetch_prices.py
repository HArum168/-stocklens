"""ดึงราคารายวันของทองคำ (iTick) และคู่เงิน (Twelve Data) ลง Supabase

    python pipeline/fetch_prices.py                          ดึงทองคำและคู่เงินที่ is_active แล้วบันทึกลงฐานข้อมูล
    python pipeline/fetch_prices.py --try GOLD EURUSD          ลองดึงแล้วพิมพ์ผล ไม่แตะฐานข้อมูล

รันซ้ำได้ ราคาเดิมจะถูกเขียนทับ ไม่ซ้ำแถว
"""
import argparse
import os
import sys
import time as clock
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests
from dotenv import load_dotenv

HISTORY_DAYS = 730  # 2 ปี: หน้าเว็บโหลดกราฟได้ไม่เกิน 1,000 แถวต่อตัว
TWELVE_URL = "https://api.twelvedata.com/time_series"
# คีย์ฟรีของ iTick ใช้โดเมนแรก คีย์แบบเสียเงินใช้โดเมนที่สอง
ITICK_URLS = ("https://api-free.itick.org/forex/kline", "https://api.itick.org/forex/kline")


def number(value):
    return None if value in (None, "") else float(value)


def to_rows(bars, last_day):
    """แปลงแท่งราคา [{day, open, high, low, close}] เป็นแถวของ price_raw"""
    rows = {}
    for b in bars:
        # มีแท่งวันเสาร์-อาทิตย์ ทั้งที่ตลาดปิดเกือบทั้งวัน จึงข้าม
        if b["day"] > last_day or b["day"].weekday() >= 5:
            continue
        rows[b["day"]] = {
            "trade_date": b["day"].isoformat(),
            "open_price": number(b.get("open")),
            "high_price": number(b.get("high")),
            "low_price": number(b.get("low")),
            "close_price": number(b.get("close")),
        }
    return [rows[d] for d in sorted(rows)]


def get_json(url, params, headers):
    """โควตาฟรีคิดเป็นรายนาที ถ้าเกินให้รอขึ้นนาทีใหม่แล้วลองอีกครั้ง"""
    for attempt in range(3):
        res = requests.get(url, params=params, headers=headers, timeout=30)
        try:
            body = res.json()
        except ValueError:
            body = {}
        if res.status_code != 429 and body.get("code") != 429:
            break
        if attempt < 2:
            print("  waiting a minute for the request limit")
            clock.sleep(61)
    return res.status_code, body


def fetch_twelve(symbol, start, key):
    status, body = get_json(TWELVE_URL, {
        "symbol": f"{symbol[:3]}/{symbol[3:]}", "interval": "1day",
        "start_date": start.isoformat(), "order": "asc",
    }, {"Authorization": f"apikey {key}"})
    if body.get("status") != "ok":
        raise RuntimeError(f"Twelve Data {body.get('code', status)}: {body.get('message', 'unknown error')}")
    return [{**v, "day": date.fromisoformat(v["datetime"][:10])} for v in body["values"]]


def fetch_itick(start, key):
    for url in ITICK_URLS:
        status, body = get_json(url, {"region": "GB", "code": "XAUUSD", "kType": "8", "limit": "500"},
                                {"token": key, "accept": "application/json"})
        if status != 401:
            break
    if body.get("code") != 0:
        message = body.get("msg") or body.get("message") or "unknown error"
        raise RuntimeError(f"iTick {body.get('code', status)}: {message}")
    bars = [{"day": datetime.fromtimestamp(b["t"] / 1000, timezone.utc).date(),
             "open": b["o"], "high": b["h"], "low": b["l"], "close": b["c"]} for b in body.get("data") or []]
    return [b for b in bars if b["day"] >= start]


# asset_type -> (ชื่อใน data_sources, ชื่อคีย์, ฟังก์ชันดึงราคา)
SOURCES = {
    "forex": ("Twelve Data", "TWELVE_DATA_API_KEY", fetch_twelve),
    "gold": ("iTick", "ITICK_API_KEY", lambda symbol, start, key: fetch_itick(start, key)),
}


def fetch(symbol, asset_type, start):
    _, key_name, get = SOURCES[asset_type]
    bars = get(symbol, start, os.environ[key_name])
    if not bars:
        raise RuntimeError("the source returned no prices")
    return bars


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
            "select": "company_id,symbol,asset_type",
            "is_active": "eq.true", "asset_type": "in.(gold,forex)", "order": "company_id"})

    def start_run(self, source_name):
        sources = self.call("GET", "data_sources", params={"select": "source_id", "source_name": f"eq.{source_name}"})
        if not sources:
            raise RuntimeError(f"data_sources has no row named {source_name}")
        run = self.call("POST", "ingestion_runs", json={"source_id": sources[0]["source_id"]},
                        headers={"Prefer": "return=representation"})
        return run[0]["run_id"]

    def finish_run(self, run_id, status, fetched, missing, errors):
        self.call("PATCH", "ingestion_runs", params={"run_id": f"eq.{run_id}"}, json={
            "status": status, "rows_fetched": fetched, "rows_missing": missing,
            "run_finished_at": datetime.now(timezone.utc).isoformat(),
            "notes": "\n".join(errors)[:4000] or None})

    def save_prices(self, company_id, run_id, rows):
        return self.call("POST", "rpc/save_prices", json={
            "p_company_id": company_id, "p_run_id": run_id, "p_rows": rows})


def run_source(db, asset_type, items, start, last_day):
    """ดึงทุกตัวของแหล่งข้อมูลเดียว บันทึกเป็นหนึ่งรอบใน ingestion_runs"""
    source_name = SOURCES[asset_type][0]
    run_id = db.start_run(source_name)
    fetched = missing = 0
    errors = []
    status = "failed"
    try:
        for item in items:
            symbol = item["symbol"]
            # ตัวหนึ่งล้มเหลวไม่ทำให้ตัวอื่นหยุด และราคาเดิมของตัวนั้นยังอยู่
            try:
                rows = to_rows(fetch(symbol, asset_type, start), last_day)
                db.save_prices(item["company_id"], run_id, rows)
            except Exception as e:
                errors.append(f"{symbol}: {e}")
                print(f"  FAILED  {symbol}: {e}", file=sys.stderr)
            else:
                fetched += len(rows)
                missing += sum(r["close_price"] is None for r in rows)
                print(f"  ok      {symbol}: {len(rows)} days, latest {rows[-1]['trade_date']}")
        status = "success" if not errors else "failed" if len(errors) == len(items) else "partial"
    finally:
        db.finish_run(run_id, status, fetched, missing, errors)
    print(f"{source_name} {status}: {fetched} rows, {len(errors)} of {len(items)} symbols failed")
    return status == "success"


def run(db, now):
    start = now.date() - timedelta(days=HISTORY_DAYS)
    last_day = now.date() - timedelta(days=1)  # แท่งของวันนี้ (UTC) ยังไม่จบ
    instruments = db.instruments()
    if not instruments:
        raise RuntimeError("companies has no active gold or forex rows")
    ok = True
    for asset_type in SOURCES:
        items = [i for i in instruments if i["asset_type"] == asset_type]
        if items:
            ok = run_source(db, asset_type, items, start, last_day) and ok
    return ok


def try_symbols(symbols, now):
    ok = True
    for symbol in symbols:
        try:
            bars = fetch(symbol, "gold" if symbol == "GOLD" else "forex", now.date() - timedelta(days=14))
            print(f"\n{symbol}")
            for r in to_rows(bars, now.date())[-5:]:
                print("  ", *r.values())
        except Exception as e:
            ok = False
            print(f"\n{symbol}: FAILED {e}", file=sys.stderr)
    return ok


def main():
    parser = argparse.ArgumentParser(description="Fetch daily gold and forex prices into Supabase")
    parser.add_argument("--try", dest="symbols", nargs="+", metavar="SYMBOL", type=str.upper,
                        help="fetch these symbols and print them, without using the database")
    args = parser.parse_args()
    load_dotenv(Path(__file__).with_name(".env"))
    needed = ["TWELVE_DATA_API_KEY", "ITICK_API_KEY"] + ([] if args.symbols else ["SUPABASE_URL", "SUPABASE_SECRET_KEY"])
    absent = [name for name in needed if not os.environ.get(name)]
    if absent:
        sys.exit(f"Set {', '.join(absent)} in pipeline/.env (see pipeline/.env.example)")

    now = datetime.now(timezone.utc)
    if args.symbols:
        return try_symbols(args.symbols, now)
    return run(Database(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"]), now)


if __name__ == "__main__":
    sys.exit(0 if main() else 1)
