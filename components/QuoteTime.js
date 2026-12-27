'use client';
import { useApp } from '@/components/Providers';
import { quoteStatus } from '@/lib/useLivePrices';

// บอกว่าราคาที่เห็นเป็นราคาสด ราคาก่อนหน้า หรือราคาปิดรายวัน และเป็นของเวลาใด
export default function QuoteTime({ quote, closeDate, now }) {
  const { t, lang } = useApp();
  const locale = lang === 'th' ? 'th-TH' : 'en-GB';
  if (!quote) {
    return <span className="quote-time">{closeDate ? `${t('dailyClose')} ${new Date(`${closeDate}T00:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}` : ''}</span>;
  }
  const at = new Date(quote.quoted_at || quote.fetched_at);
  const sameDay = at.toDateString() === new Date(now).toDateString();
  const time = at.toLocaleString(locale, {
    ...(sameDay ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit', second: sameDay ? '2-digit' : undefined, hour12: false,
  });
  const status = quoteStatus(quote, now);
  return <span className={`quote-time ${status}`}>{status === 'live' ? '● ' : ''}{t(`quote_${status}`)} {time}</span>;
}
