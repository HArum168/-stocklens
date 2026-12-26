'use client';
import { useEffect, useRef } from 'react';
import { sma } from '@/lib/analysis';

// กราฟเทียน + SMA20/50 ด้วย TradingView Lightweight Charts (v4)
// rows: [{trade_date, open_price, high_price, low_price, close_price}] เรียงตามวันที่
export default function Candles({ rows, theme, digits = 2, livePrice, liveLabel }) {
  const ref = useRef(null);
  const seriesRef = useRef(null);
  const lineRef = useRef(null);
  const live = useRef({});
  live.current = { price: livePrice, title: liveLabel };

  // เส้นราคาสด: ขยับเส้นอย่างเดียว ไม่สร้างกราฟใหม่ เพื่อไม่ให้การซูมหาย
  function drawLive() {
    const { price, title } = live.current;
    if (!seriesRef.current) return;
    if (price == null) {
      if (lineRef.current) seriesRef.current.removePriceLine(lineRef.current);
      lineRef.current = null;
      return;
    }
    const opts = { price, title, lineWidth: 1, lineStyle: 0, axisLabelVisible: true, color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() };
    if (lineRef.current) lineRef.current.applyOptions(opts);
    else lineRef.current = seriesRef.current.createPriceLine(opts);
  }
  useEffect(drawLive, [livePrice, liveLabel]);

  useEffect(() => {
    if (!ref.current || !rows || rows.length === 0) return;
    let chart, ro, cancelled = false;
    (async () => {
      const { createChart } = await import('lightweight-charts');
      if (cancelled || !ref.current) return;
      const css = getComputedStyle(document.documentElement);
      const v = (n) => css.getPropertyValue(n).trim();
      chart = createChart(ref.current, {
        height: 340,
        layout: { background: { color: v('--panel') }, textColor: v('--muted') },
        grid: { vertLines: { color: v('--line') }, horzLines: { color: v('--line') } },
        rightPriceScale: { borderColor: v('--line') },
        timeScale: { borderColor: v('--line') },
      });
      const priceFormat = { type: 'price', precision: digits, minMove: 1 / 10 ** digits };
      const up = v('--up'), down = v('--down');
      const candle = chart.addCandlestickSeries({
        upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, priceFormat, priceLineVisible: false,
      });
      candle.setData(rows.map((r) => ({
        time: r.trade_date, open: Number(r.open_price), high: Number(r.high_price),
        low: Number(r.low_price), close: Number(r.close_price),
      })));
      const closes = rows.map((r) => Number(r.close_price));
      [[20, '#e9b100'], [50, v('--accent')]].forEach(([n, color]) => {
        const s = sma(closes, n);
        const line = chart.addLineSeries({ color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceFormat });
        line.setData(rows.map((r, i) => (s[i] == null ? null : { time: r.trade_date, value: s[i] })).filter(Boolean));
      });
      seriesRef.current = candle;
      drawLive();
      chart.timeScale().fitContent();
      ro = new ResizeObserver(() => chart && ref.current && chart.applyOptions({ width: ref.current.clientWidth }));
      ro.observe(ref.current);
    })();
    return () => { cancelled = true; seriesRef.current = null; lineRef.current = null; if (ro) ro.disconnect(); if (chart) chart.remove(); };
  }, [rows, theme, digits]);

  return <div ref={ref} style={{ width: '100%', minHeight: 340 }} />;
}
