# ระบบดึงราคา: หุ้น ทองคำ และคู่เงิน

ดึงราคารายวันย้อนหลัง 2 ปีจาก Yahoo Finance (ผ่านไลบรารี yfinance) ลง Supabase

## ข้อจำกัดของแหล่งข้อมูล (อ่านก่อนใช้)
- [ข้อกำหนดของ Yahoo](https://legal.yahoo.com/us/en/frontier/terms/otos/index.html) ห้ามเก็บข้อมูลด้วยระบบอัตโนมัติ ห้ามเผยแพร่ซ้ำ และห้ามใช้เชิงพาณิชย์ถ้าไม่ได้รับอนุญาต ส่วน [yfinance](https://pypi.org/project/yfinance) ระบุว่าใช้เพื่อการศึกษาและส่วนตัวเท่านั้น
- ถ้าจะเปิดเว็บให้คนทั่วไปหรือหารายได้ ต้องเปลี่ยนไปใช้แหล่งข้อมูลที่ให้สิทธิ์แสดงผล โดยแก้ฟังก์ชัน `fetch` ใน `fetch_prices.py`
- Yahoo ไม่มี API ทางการ จึงอาจเปลี่ยนหรือบล็อกได้ทุกเมื่อ

## 1) ตั้งค่าฐานข้อมูล (ครั้งเดียว)
ใช้กับโปรเจกต์ Supabase ที่ยังไม่มีตารางของ StockLens เท่านั้น ถ้ามีอยู่แล้วสคริปต์จะหยุดโดยไม่แก้อะไร
1. ตรวจรายการท้ายไฟล์ `setup.sql` บรรทัดที่มี `[เดา]` คือตัวที่เดาไว้ แก้หรือลบได้
2. คัดลอกทั้งไฟล์ไปรันใน Supabase > SQL Editor
3. สมัครสมาชิกในเว็บ แล้วตั้งตัวเองเป็น admin:
   `UPDATE public.users SET role = 'admin' WHERE email = 'อีเมลของคุณ';`

## 2) ติดตั้ง (Python 3.10 ขึ้นไป)
รันจากโฟลเดอร์หลักของโปรเจกต์
```
python -m venv pipeline/.venv
pipeline\.venv\Scripts\activate          (Mac/Linux: source pipeline/.venv/bin/activate)
pip install -r pipeline/requirements.txt
copy pipeline\.env.example pipeline\.env  (Mac/Linux: cp pipeline/.env.example pipeline/.env)
```
ใส่ URL และ secret key ใน `pipeline/.env` คีย์นี้ข้ามสิทธิ์ทั้งหมด ห้ามอัปโหลดขึ้น GitHub

## 3) ดึงราคา
```
python pipeline/fetch_prices.py --try AAPL PTT.BK GC=F EURUSD=X   ลองดึงแล้วพิมพ์ผล ไม่แตะฐานข้อมูล
python pipeline/fetch_prices.py                                   ดึงทุกตัวลงฐานข้อมูล
```
รันวันละครั้ง รันซ้ำได้ไม่ซ้ำแถว แท่งราคาของวันที่ตลาดยังไม่ปิดจะไม่ถูกบันทึก ถ้าบางตัวล้มเหลว ตัวอื่นยังบันทึกตามปกติ และดูสถานะได้ที่ `v_pipeline_health`

## เพิ่มสินทรัพย์
หุ้นเพิ่มได้จากหน้า "จัดการข้อมูล" โดยใช้สัญลักษณ์ของ Yahoo ส่วนคู่เงินเพิ่มด้วย SQL:
```sql
INSERT INTO companies (symbol, company_name, exchange, currency, asset_type, source_symbol)
VALUES ('EURTHB', 'Euro / Thai Baht', 'FOREX', 'THB', 'forex', 'EURTHB=X');
```
