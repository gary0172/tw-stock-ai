// 技術指標與規則式評分（AI 未設定時也能提供基本判斷）

export function sma(arr, n) {
  const out = new Array(arr.length).fill(null);
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i];
    if (i >= n) sum -= arr[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

export function ema(arr, n) {
  const out = new Array(arr.length).fill(null);
  const k = 2 / (n + 1);
  let prev = null;
  for (let i = 0; i < arr.length; i++) {
    prev = prev === null ? arr[i] : arr[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  let g = 0, l = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up; l += dn; if (i === n) { g /= n; l /= n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
    else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  }
  return out;
}

export function macd(closes, f = 12, s = 26, sig = 9) {
  const ef = ema(closes, f), es = ema(closes, s);
  const dif = closes.map((_, i) => ef[i] - es[i]);
  const dea = ema(dif, sig);
  const hist = dif.map((v, i) => (v - dea[i]) * 2); // 台灣看盤軟體慣用 OSC×2
  return { dif, dea, hist };
}

// KD（台灣常用 9,3,3）
export function kd(bars, n = 9) {
  const K = new Array(bars.length).fill(null), D = new Array(bars.length).fill(null);
  let k = 50, d = 50;
  for (let i = 0; i < bars.length; i++) {
    if (i < n - 1) continue;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) { hi = Math.max(hi, bars[j].high); lo = Math.min(lo, bars[j].low); }
    const rsv = hi === lo ? 50 : ((bars[i].close - lo) / (hi - lo)) * 100;
    k = (2 / 3) * k + (1 / 3) * rsv;
    d = (2 / 3) * d + (1 / 3) * k;
    K[i] = k; D[i] = d;
  }
  return { K, D };
}

export function bollinger(closes, n = 20, m = 2) {
  const mid = sma(closes, n);
  const up = [], lo = [];
  for (let i = 0; i < closes.length; i++) {
    if (mid[i] === null) { up.push(null); lo.push(null); continue; }
    let v = 0;
    for (let j = i - n + 1; j <= i; j++) v += (closes[j] - mid[i]) ** 2;
    const sd = Math.sqrt(v / n);
    up.push(mid[i] + m * sd); lo.push(mid[i] - m * sd);
  }
  return { mid, up, lo };
}

const last = (a) => a[a.length - 1];
const pctChg = (a, n) => (a.length > n ? (last(a) / a[a.length - 1 - n] - 1) * 100 : null);

// 彙整單一個股的技術面摘要（提供給 UI 與 AI prompt）
export function analyze(bars) {
  if (!bars || bars.length < 30) return null;
  const c = bars.map((b) => b.close), v = bars.map((b) => b.volume);
  const ma5 = sma(c, 5), ma20 = sma(c, 20), ma60 = sma(c, 60), ma120 = sma(c, 120);
  const r = rsi(c), m = macd(c), k = kd(bars), bb = bollinger(c);
  const i = c.length - 1;
  const vol5 = sma(v, 5)[i], vol20 = sma(v, 20)[i];
  const rets = c.slice(-21).map((x, j, a) => (j ? Math.log(x / a[j - 1]) : 0)).slice(1);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const vola = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length) * Math.sqrt(252) * 100;
  const hi52 = Math.max(...bars.slice(-250).map((b) => b.high)), lo52 = Math.min(...bars.slice(-250).map((b) => b.low));

  const a = {
    close: c[i], ma5: ma5[i], ma20: ma20[i], ma60: ma60[i], ma120: ma120[i],
    rsi: r[i], dif: m.dif[i], dea: m.dea[i], hist: m.hist[i], histPrev: m.hist[i - 1],
    k: k.K[i], d: k.D[i], kPrev: k.K[i - 1], dPrev: k.D[i - 1],
    bbUp: bb.up[i], bbLo: bb.lo[i],
    chg5: pctChg(c, 5), chg20: pctChg(c, 20), chg60: pctChg(c, 60),
    volRatio: vol20 ? vol5 / vol20 : null, vola, hi52, lo52,
    fromHi: (c[i] / hi52 - 1) * 100,
    ma20Slope: ma20[i - 5] ? (ma20[i] / ma20[i - 5] - 1) * 100 : null,
  };

  // 規則式評分：-100（強烈偏空）~ +100（強烈偏多）
  let s = 0;
  const reasons = [];
  const add = (pts, txt) => { s += pts; reasons.push({ pts, txt }); };
  if (a.ma20 && a.ma60) {
    if (a.close > a.ma20 && a.ma20 > a.ma60) add(25, '多頭排列：股價 > MA20 > MA60');
    else if (a.close < a.ma20 && a.ma20 < a.ma60) add(-25, '空頭排列：股價 < MA20 < MA60');
    else if (a.close > a.ma20) add(8, '站上 MA20');
    else add(-8, '跌破 MA20');
  }
  if (a.ma20Slope !== null) a.ma20Slope > 0.5 ? add(10, 'MA20 上揚') : a.ma20Slope < -0.5 ? add(-10, 'MA20 下彎') : null;
  if (a.hist > 0 && a.histPrev <= 0) add(15, 'MACD 黃金交叉');
  else if (a.hist < 0 && a.histPrev >= 0) add(-15, 'MACD 死亡交叉');
  else if (a.hist > 0) add(6, 'MACD 柱狀體為正');
  else add(-6, 'MACD 柱狀體為負');
  if (a.k > a.d && a.kPrev <= a.dPrev && a.k < 30) add(12, 'KD 低檔黃金交叉');
  else if (a.k < a.d && a.kPrev >= a.dPrev && a.k > 70) add(-12, 'KD 高檔死亡交叉');
  if (a.rsi > 80) add(-12, `RSI ${a.rsi.toFixed(0)} 過熱`);
  else if (a.rsi > 70) add(-5, `RSI ${a.rsi.toFixed(0)} 偏高`);
  else if (a.rsi < 25) add(10, `RSI ${a.rsi.toFixed(0)} 超賣`);
  if (a.volRatio > 1.5 && a.chg5 > 0) add(8, `量增價漲（5日/20日均量 ${a.volRatio.toFixed(1)}x）`);
  else if (a.volRatio > 1.5 && a.chg5 < 0) add(-8, `量增價跌（${a.volRatio.toFixed(1)}x）`);
  if (a.close > a.bbUp) add(-4, '突破布林上軌，留意拉回');
  else if (a.close < a.bbLo) add(4, '跌破布林下軌，留意反彈');
  a.score = Math.max(-100, Math.min(100, Math.round(s)));
  a.reasons = reasons;
  a.label = a.score >= 30 ? '偏多' : a.score <= -30 ? '偏空' : '中性';
  return a;
}

// 持股賣出時機（規則式）
export function sellSignal(pos, price, a, target) {
  const pnl = (price / pos.avgCost - 1) * 100;
  const out = { pnl, actions: [], level: 'hold' };
  const tp = target?.tp, sl = target?.sl;
  if (Number.isFinite(sl) && pnl <= sl) { out.level = 'sell'; out.actions.push(`已觸及停損 ${sl}%`); }
  if (Number.isFinite(tp) && pnl >= tp) { out.level = out.level === 'sell' ? 'sell' : 'trim'; out.actions.push(`已達停利 ${tp}%，可考慮分批獲利了結`); }
  if (a) {
    if (pnl > 0 && a.close < a.ma20) { out.level = out.level === 'hold' ? 'trim' : out.level; out.actions.push('獲利中但跌破 MA20，移動停利訊號'); }
    if (a.rsi > 78) { out.level = out.level === 'hold' ? 'trim' : out.level; out.actions.push(`RSI ${a.rsi.toFixed(0)} 過熱`); }
    if (a.hist < 0 && a.histPrev >= 0) out.actions.push('MACD 剛死叉，動能轉弱');
    if (a.score <= -40 && pnl < 0) { out.level = 'sell'; out.actions.push('技術面明顯轉空且處於虧損'); }
  }
  if (!out.actions.length) out.actions.push('未出現賣出訊號，續抱觀察');
  return out;
}
