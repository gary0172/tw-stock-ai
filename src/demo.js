// 僅供瀏覽器預覽（網址加 ?demo）時使用的模擬資料，App 正式版不會用到
const NAMES = {
  '2330': ['台積電', 1050], '0050': ['元大台灣50', 198], '2317': ['鴻海', 205], '2454': ['聯發科', 1380],
  '2308': ['台達電', 720], '2382': ['廣達', 290], '2881': ['富邦金', 88], '2603': ['長榮', 210],
  '3231': ['緯創', 118], '6488': ['環球晶', 420], '2412': ['中華電', 128], '00878': ['國泰永續高股息', 22.5],
  't00': ['加權指數', 27850], 'o00': ['櫃買指數', 265],
};
function rng(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
const seedOf = (c) => [...c].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 2147483647 || 1;

export function demoList() {
  return Object.entries(NAMES).filter(([c]) => !/^[to]00$/.test(c)).map(([code, [name, p]], i) => {
    const r = rng(seedOf(code))();
    const pct = (r - 0.45) * 8;
    return { code, name, market: code === '6488' ? 'otc' : 'tse', close: p, change: (p * pct) / 100, pct, volume: 1e7 * (i + 1), value: p * 1e7 * (12 - i) };
  });
}

export function demoQuote(code) {
  const [name, base] = NAMES[code] || [code, 100];
  const r = rng(seedOf(code));
  const pct = (r() - 0.45) * 6;
  const prev = base;
  const price = +(prev * (1 + pct / 100)).toFixed(2);
  return { name, price, prev, open: prev, high: price * 1.01, low: price * 0.99, volume: 25000 };
}

export function demoBars(code, range, interval) {
  const [, base] = NAMES[code] || [code, 100];
  const r = rng(seedOf(code + range + interval));
  const intraday = !['1d', '1wk', '1mo'].includes(interval);
  const n = intraday ? 54 : { '1mo': 22, '3mo': 64, '6mo': 125, '1y': 250, '2y': 500, '5y': 260 }[range] || 125;
  const out = [];
  let p = base * (intraday ? 1 : 0.78);
  const now = new Date('2026-12-11T13:30:00+08:00');
  for (let i = n - 1; i >= 0; i--) {
    const drift = intraday ? (r() - 0.48) * 0.004 : (r() - 0.46) * 0.028;
    const o = p, c = p * (1 + drift);
    const h = Math.max(o, c) * (1 + r() * 0.01), l = Math.min(o, c) * (1 - r() * 0.01);
    let time;
    if (intraday) time = Math.floor(now.getTime() / 1000) - i * 300 + 8 * 3600;
    else {
      const d = new Date(now); d.setDate(d.getDate() - Math.round(i * (range === '5y' ? 7 : 1.4)));
      time = d.toISOString().slice(0, 10);
    }
    if (!out.length || out[out.length - 1].time < time) out.push({ time, open: o, high: h, low: l, close: c, volume: Math.round(2e7 * (0.5 + r())) });
    p = c;
  }
  return { bars: out, meta: { chartPreviousClose: out[0].open, regularMarketPrice: p } };
}
