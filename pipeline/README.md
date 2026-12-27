# ระบบดึงราคา: ทองคำและคู่เงิน

- **ราคาสด** หน้าเว็บเรียก `/api/live` ขณะเปิดอยู่ ไม่ต้องรันอะไรเพิ่ม
- **ราคารายวัน** (กราฟ ค่าเฉลี่ย สัญญาณ) ดึงย้อนหลัง 2 ปีลง Supabase อัตโนมัติทุกเช้า อังคาร-เสาร์ ประมาณ 07:17 เวลาไทย ด้วย GitHub Actions

ทองคำมาจาก [iTick](https://itick.org) และคู่เงินมาจาก [Twelve Data](https://twelvedata.com) ทั้งคู่ใช้แพ็กเกจฟรีซึ่ง **ใช้ส่วนตัวเท่านั้น** ห้ามเปิดให้คนอื่นดูราคา จึงควรปิดการสมัครสมาชิกใหม่ใน Supabase

| แหล่งข้อมูล | โควตาฟรี |
|---|---|
| Twelve Data | 8 คู่เงินต่อนาที 800 ต่อวัน |
| iTick | 5 ครั้งต่อนาที |

## 1) ใส่คีย์
ห้ามอัปโหลดคีย์ขึ้น GitHub หรือส่งในแชต

| ที่ | คีย์ |
|---|---|
| Vercel > Settings > Environment Variables แล้ว Redeploy | `TWELVE_DATA_API_KEY`, `ITICK_API_KEY` |
| GitHub > Settings > Secrets and variables > Actions > New repository secret | สองคีย์ข้างต้น และ `SUPABASE_URL`, `SUPABASE_SECRET_KEY` |
| ไฟล์ `pipeline/.env` ในเครื่อง (เฉพาะถ้าจะรันเอง) | สี่คีย์เดียวกัน |

## 2) อัปเกรดฐานข้อมูล (ครั้งเดียว)
คัดลอก `upgrade.sql` ทั้งไฟล์ไปรันใน Supabase > SQL Editor ข้อมูลหุ้นเดิมยังอยู่ครบ ถ้ามีข้อผิดพลาดจะไม่เปลี่ยนอะไร และรันซ้ำได้
ผลลัพธ์ต้องมี 3 แถว: forex 8 ตัว, gold 1 ตัว และ stock เท่าจำนวนหุ้นเดิม

## 3) รันอัตโนมัติ
หลังใส่คีย์ใน GitHub แล้ว ไปที่แท็บ Actions > Daily prices > Run workflow เพื่อดึงครั้งแรก จากนั้นระบบรันเองทุกเช้า ถ้ารอบไหนล้มเหลวจะเห็นเครื่องหมายสีแดงในหน้านั้น
GitHub จะหยุดการรันตามเวลาถ้าโปรเจกต์ไม่มีความเคลื่อนไหว 60 วัน ให้กด Enable workflow ในหน้าเดิม

## 4) รันเองในเครื่อง (ไม่บังคับ): ติดตั้ง (Python 3.10 ขึ้นไป)
รันจากโฟลเดอร์หลักของโปรเจกต์ (Windows ใช้ `pipeline\.venv\Scripts\activate` และ `copy`)
```
python3 -m venv pipeline/.venv
source pipeline/.venv/bin/activate
pip install -r pipeline/requirements.txt
cp pipeline/.env.example pipeline/.env
```

## 5) รันเองในเครื่อง: ดึงราคารายวัน
```
python pipeline/fetch_prices.py --try GOLD EURUSD   ลองดึงแล้วพิมพ์ผล ไม่แตะฐานข้อมูล
python pipeline/fetch_prices.py                     ดึงทุกตัวลงฐานข้อมูล
```
รันซ้ำได้ไม่ซ้ำแถว แท่งราคาของวันนี้ (เวลา UTC) จะไม่ถูกบันทึกจนกว่าจะจบวัน ถ้าบางตัวล้มเหลว ตัวอื่นยังบันทึกตามปกติ และดูสถานะได้ที่ `v_pipeline_health`
