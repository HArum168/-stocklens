-- รันครั้งเดียวใน Supabase SQL Editor ก่อนใช้เว็บ: เพิ่มคอลัมน์ลำดับสำหรับลากเรียง Watchlist
ALTER TABLE watchlist_items ADD COLUMN IF NOT EXISTS position INT NOT NULL DEFAULT 0;
