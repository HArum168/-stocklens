# ระบบดึงราคา: หุ้น ทองคำ และคู่เงิน

ดึงราคารายวันย้อนหลัง 2 ปีจาก [Twelve Data](https://twelvedata.com) ลง Supabase

## แพ็กเกจของ Twelve Data (อ่านก่อนใช้)
- แพ็กเกจฟรีและแบบบุคคล [ห้ามแสดงราคาบนเว็บสาธารณะ](https://support.twelvedata.com/en/articles/18932660-how-you-can-use-the-data) เว็บสาธารณะต้องใช้แพ็กเกจธุรกิจ [Venture ขึ้นไป](https://twelvedata.com/pricing-business.md) (149 ดอลลาร์ต่อเดือน ณ ธ.ค. 2026)
- ข้อมูลนอกสหรัฐฯ รวมถึงหุ้นไทย อาจต้องขออนุมัติเพิ่มก่อนใช้เชิงพาณิชย์ สอบถาม Twelve Data ก่อนซื้อ
- คีย์ฟรีใช้ทดลองได้ แต่หุ้นไทยและทองคำต้องใช้แพ็กเกจที่สูงกว่า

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
ใส่ค่าทั้งสามใน `pipeline/.env` secret key ของ Supabase ข้ามสิทธิ์ทั้งหมด ห้ามอัปโหลดไฟล์นี้ขึ้น GitHub

## 3) ดึงราคา
```
python pipeline/fetch_prices.py --try AAPL PTT.BK XAU/USD EURUSD  ลองดึงแล้วพิมพ์ผล ไม่แตะฐานข้อมูล
python pipeline/fetch_prices.py                                   ดึงทุกตัวลงฐานข้อมูล
```
รันวันละครั้ง รันซ้ำได้ไม่ซ้ำแถว แท่งราคาของวันที่ตลาดยังไม่ปิดจะไม่ถูกบันทึก ถ้าบางตัวล้มเหลว ตัวอื่นยังบันทึกตามปกติ และดูสถานะได้ที่ `v_pipeline_health`

## เพิ่มสินทรัพย์
หุ้นเพิ่มได้จากหน้า "จัดการข้อมูล" เช่น TSLA หรือ PTT.BK (หุ้นไทยลงท้ายด้วย .BK) ส่วนคู่เงินเพิ่มด้วย SQL:
```sql
INSERT INTO companies (symbol, company_name, exchange, currency, asset_type)
VALUES ('EURTHB', 'Euro / Thai Baht', 'FOREX', 'THB', 'forex');
```
