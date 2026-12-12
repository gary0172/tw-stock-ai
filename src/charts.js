// lightweight-charts 封裝：K 線＋均線＋成交量、指標副圖、分時走勢
import { createChart, CrosshairMode, LineStyle } from 'lightweight-charts';
import { sma, macd, kd, rsi } from './indicators.js';
import { fmtP, fmtBig } from './ui.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const colors = () => ({
  bg: css('--surface'), text: css('--muted'), grid: css('--grid'), border: css('--border'),
  up: css('--up'), down: css('--down'), accent: css('--accent'),
  ma5: css('--ma5'), ma20: css('--ma20'), ma60: css('--ma60'),
});

function baseOptions(c, extra = {}) {
  return {
    autoSize: true,
    layout: { background: { color: 'transparent' }, textColor: c.text, fontSize: 11, attributionLogo: false },
    grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, rightOffset: 3, fixLeftEdge: true },
    crosshair: { mode: CrosshairMode.Normal },
    handleScroll: { vertTouchDrag: false },
    localization: { locale: 'zh-TW' },
    ...extra,
  };
}

const toLine = (bars, vals) => bars.map((b, i) => (vals[i] == null ? { time: b.time } : { time: b.time, value: vals[i] })).filter((p, i) => vals[i] != null);

/* ===== 主圖：K 線 + MA5/20/60 + 成交量；可選副圖 MACD/KD/RSI ===== */
export function stockChart(mainEl, subEl, legendEl, bars, { indicator = 'MACD', intraday = false, prevClose } = {}) {
  let c = colors();
  const main = createChart(mainEl, baseOptions(c, { timeScale: { borderVisible: false, rightOffset: 3, timeVisible: intraday, secondsVisible: false } }));
  const closes = bars.map((b) => b.close);
  const series = {};

  if (intraday) {
    // 分時：以昨收為基準線的 Baseline 圖，紅漲綠跌
    series.price = main.addBaselineSeries({
      baseValue: { type: 'price', price: prevClose ?? bars[0]?.open },
      topLineColor: c.up, topFillColor1: c.up + '40', topFillColor2: c.up + '05',
      bottomLineColor: c.down, bottomFillColor1: c.down + '05', bottomFillColor2: c.down + '40',
      lineWidth: 2, priceLineVisible: false,
    });
    series.price.setData(bars.map((b) => ({ time: b.time, value: b.close })));
    if (prevClose) series.price.createPriceLine({ price: prevClose, color: c.text, lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, title: '昨收' });
  } else {
    series.price = main.addCandlestickSeries({ upColor: c.up, downColor: c.down, borderVisible: false, wickUpColor: c.up, wickDownColor: c.down, priceLineVisible: false });
    series.price.setData(bars);
    const mas = [[5, c.ma5], [20, c.ma20], [60, c.ma60]];
    series.ma = mas.map(([n, color]) => {
      const s = main.addLineSeries({ color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      s.setData(toLine(bars, sma(closes, n)));
      return { n, s, vals: sma(closes, n), color };
    });
  }

  series.vol = main.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
  main.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  main.priceScale('right').applyOptions({ scaleMargins: { top: 0.12, bottom: 0.22 } });
  const setVol = () => series.vol.setData(bars.map((b, i) => ({ time: b.time, value: b.volume, color: (b.close >= (i ? bars[i - 1].close : b.open) ? c.up : c.down) + '66' })));
  setVol();
  main.timeScale().fitContent();

  /* 副圖 */
  let sub = null;
  const subSeries = [];
  if (subEl && !intraday) {
    sub = createChart(subEl, baseOptions(c, { timeScale: { visible: false, fixLeftEdge: true } }));
    if (indicator === 'MACD') {
      const m = macd(closes);
      const h = sub.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
      h.setData(bars.map((b, i) => ({ time: b.time, value: m.hist[i], color: m.hist[i] >= 0 ? c.up : c.down })));
      const d1 = sub.addLineSeries({ color: c.ma5, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
      const d2 = sub.addLineSeries({ color: c.ma60, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
      d1.setData(toLine(bars, m.dif)); d2.setData(toLine(bars, m.dea));
      subSeries.push(h, d1, d2);
    } else if (indicator === 'KD') {
      const k = kd(bars);
      const s1 = sub.addLineSeries({ color: c.ma5, lineWidth: 1.5, priceLineVisible: false });
      const s2 = sub.addLineSeries({ color: c.ma20, lineWidth: 1.5, priceLineVisible: false });
      s1.setData(toLine(bars, k.K)); s2.setData(toLine(bars, k.D));
      [80, 20].forEach((p) => s1.createPriceLine({ price: p, color: c.text, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: false }));
      subSeries.push(s1, s2);
    } else {
      const r = rsi(closes);
      const s1 = sub.addLineSeries({ color: c.accent, lineWidth: 1.5, priceLineVisible: false });
      s1.setData(toLine(bars, r));
      [70, 30].forEach((p) => s1.createPriceLine({ price: p, color: c.text, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: false }));
      subSeries.push(s1);
    }
    // 主副圖時間軸同步
    let syncing = false;
    const link = (a, b) => a.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (syncing || !r) return; syncing = true; b.timeScale().setVisibleLogicalRange(r); syncing = false;
    });
    link(main, sub); link(sub, main);
    sub.timeScale().setVisibleLogicalRange(main.timeScale().getVisibleLogicalRange());
  }

  /* 十字線圖例 */
  const idx = new Map(bars.map((b, i) => [b.time, i]));
  const renderLegend = (i) => {
    if (!legendEl) return;
    const b = bars[i]; if (!b) return;
    const prev = i ? bars[i - 1].close : prevClose ?? b.open;
    const cc = b.close >= prev ? 'up' : 'down';
    let h = intraday
      ? `<span>價 <b class="${cc}">${fmtP(b.close)}</b></span><span>量 <b>${fmtBig(b.volume)}</b></span>`
      : `<span>開 <b>${fmtP(b.open)}</b></span><span>高 <b>${fmtP(b.high)}</b></span><span>低 <b>${fmtP(b.low)}</b></span><span>收 <b class="${cc}">${fmtP(b.close)}</b></span><span>量 <b>${fmtBig(b.volume)}</b></span>`;
    if (series.ma) h += series.ma.map((m) => (m.vals[i] ? `<span style="color:${m.color}">MA${m.n} ${fmtP(m.vals[i])}</span>` : '')).join('');
    legendEl.innerHTML = h;
  };
  renderLegend(bars.length - 1);
  main.subscribeCrosshairMove((p) => {
    const i = p.time !== undefined ? idx.get(p.time) : undefined;
    renderLegend(i ?? bars.length - 1);
  });

  return {
    destroy() { main.remove(); sub?.remove(); },
    setRange(n) { if (bars.length > n) main.timeScale().setVisibleLogicalRange({ from: bars.length - n, to: bars.length + 2 }); },
  };
}

/* ===== 指數迷你分時圖 ===== */
export function miniChart(el, bars, prevClose) {
  const c = colors();
  const ch = createChart(el, baseOptions(c, {
    rightPriceScale: { visible: false }, timeScale: { visible: false },
    grid: { vertLines: { visible: false }, horzLines: { visible: false } },
    handleScroll: false, handleScale: false, crosshair: { vertLine: { visible: false }, horzLine: { visible: false } },
  }));
  const s = ch.addBaselineSeries({
    baseValue: { type: 'price', price: prevClose ?? bars[0]?.close },
    topLineColor: c.up, topFillColor1: c.up + '33', topFillColor2: c.up + '00',
    bottomLineColor: c.down, bottomFillColor1: c.down + '00', bottomFillColor2: c.down + '33',
    lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
  });
  s.setData(bars.map((b) => ({ time: b.time, value: b.close })));
  if (prevClose) s.createPriceLine({ price: prevClose, color: c.text, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: false });
  ch.timeScale().fitContent();
  return { destroy: () => ch.remove() };
}

/* ===== 持股配置甜甜圈（SVG）===== */
export const PALETTE = ['#2f6bff', '#e0282e', '#f2a900', '#0e9f55', '#b14be0', '#00a3c4', '#ff7a45', '#7a8599'];
export function donut(items, size = 132) {
  const total = items.reduce((a, b) => a + b.value, 0) || 1;
  const r = size / 2 - 10, C = 2 * Math.PI * r;
  let off = 0;
  const arcs = items.map((it, i) => {
    const len = (it.value / total) * C;
    const s = `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="18" stroke-dasharray="${Math.max(len - 2, 0.1)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
    off += len; return s;
  }).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex:none">${arcs}</svg>`;
}
