# StockLens: คู่มือติดตั้งและ Deploy

เว็บ Next.js 16 + Supabase + Groq (Chat) ประกอบด้วย Login/สมัครสมาชิก, Dashboard (Watchlist, กราฟเทียน, ความผันผวน, Correlation, ตารางสัญญาณ), จัดการข้อมูล (CRUD), ข้อมูลจาก View และ Chat ลอยมุมขวาล่าง

## 0) สถานะการทดสอบ (อ่านก่อน)
- ตรวจ syntax ครบทุกไฟล์ และทดสอบตรรกะ API ของ Chat (whitelist, สิทธิ์, การกันคำสั่งแปลกปลอม) ด้วยตัวจำลองแล้ว
- **ยังไม่ได้ build และเปิดในเบราว์เซอร์จริง** (เครื่องที่พัฒนาลง npm ไม่ได้) รอบแรกที่รันอาจมีข้อผิดพลาดเล็กน้อย ให้คัดลอกข้อความ error มาส่ง จะแก้ให้

## 1) เตรียมฐานข้อมูล (Supabase SQL Editor)
1. รัน `web_migration.sql` (เพิ่มคอลัมน์ลำดับ Watchlist) แล้วรัน `pipeline/upgrade.sql` เพื่อรองรับทองคำและคู่เงิน จากนั้นดึงราคาตาม [pipeline/README.md](pipeline/README.md)
2. สมัครสมาชิกในเว็บ 1 ครั้ง แล้วตั้งตัวเองเป็น admin:
   `UPDATE public.users SET role = 'admin' WHERE email = 'อีเมลของคุณ';`
3. (ทางเลือก) Authentication > Providers > Email ปิด "Confirm email" ถ้าไม่ต้องการยืนยันอีเมลระหว่างทดสอบ

## 2) รันในเครื่อง
ต้องติดตั้ง Node.js 20.9 ขึ้นไป
```
npm install
copy .env.example .env.local      (Mac/Linux: cp .env.example .env.local)
```
แก้ `.env.local`:
- `NEXT_PUBLIC_SUPABASE_URL` และ `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Supabase > Project Settings > API (ใช้ anon public key ห้ามใช้ service_role)
- `GROQ_API_KEY`: สมัครที่ console.groq.com แล้วสร้าง API key

```
npm run dev
```
เปิด http://localhost:3000

## 3) Deploy บน Vercel
1. สร้างที่เก็บบน GitHub แล้วอัปโหลดโฟลเดอร์นี้ (ไม่รวม `.env.local` และ `node_modules` ซึ่งอยู่ใน .gitignore แล้ว)
2. vercel.com > Add New Project > เลือกที่เก็บ
3. Settings > Environment Variables ใส่ 4 ตัวตาม `.env.example`
4. Deploy แล้วนำลิงก์ไปใส่รายงาน (ช่อง "ลิงก์ระบบ")

## โครงสร้างสำคัญ
- `app/api/chat/route.js` Chat แบบ Function Calling: LLM เลือกอ่านได้เฉพาะ 7 View ที่กำหนด ไม่เขียน SQL เอง อ่านด้วยสิทธิ์ผู้ใช้ที่ล็อกอิน (RLS) และบันทึกลง `chat_logs`
- `components/` คอมโพเนนต์ (Watchlist, กราฟเทียน, Chat ฯลฯ)
- `lib/i18n.js` ข้อความไทย/อังกฤษ, `app/globals.css` ธีมสว่าง/มืด (ปรับสีที่ตัวแปรด้านบนไฟล์)

## ข้อจำกัดที่ควรรู้
- เว็บแสดงเฉพาะทองคำและคู่เงิน หุ้นยังอยู่ในฐานข้อมูลแต่ไม่แสดง ประเภทอ่านจาก `companies.asset_type` ถ้าฐานข้อมูลยังไม่มีคอลัมน์นี้จะเดาจากสัญลักษณ์ (`lib/assets.js`)
- วันที่เติมค่าถูกซ่อนด้วย `price_clean.is_filled` ถ้ายังไม่มีคอลัมน์นี้จะใช้การตัดเสาร์/อาทิตย์และแท่งที่ราคาซ้ำวันก่อนหน้า (`lib/prices.js`)
- ราคาทองคำ/ฟอเร็กซ์ต้องถูกดึงลงฐานข้อมูลก่อนจึงจะแสดง
- ราคาสดมาจาก `/api/live` ดึงเฉพาะตอนเปิดหน้าเว็บอยู่ (ทองคำ 15 วินาที คู่เงินที่เลือก 1 นาที คู่อื่น 10 นาที) ถ้าไม่มีราคาสดจะแสดงราคาปิดรายวันพร้อมวันที่ ค่าเฉลี่ย สัญญาณ และกราฟเทียนใช้ราคารายวัน
- ชื่อรุ่นและโควตาฟรีของ Groq เปลี่ยนได้ ถ้าเรียกไม่ผ่านให้เปลี่ยน `GROQ_MODEL`
