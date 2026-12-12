// 台股資料層：TWSE / TPEx OpenAPI（股票清單、盤後排行）、TWSE MIS（即時報價）、Yahoo Finance（K 線）
// App 內透過 CapacitorHttp 走原生請求，因此沒有瀏覽器 CORS 限制
import { Capacitor } from '@capacitor/core';
import { demoBars, demoList, demoQuote } from './demo.js';

export const DEMO = new URLSearchParams(location.search).has('demo');
const NATIVE = Capacitor.isNativePlatform();
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36', Accept: 'application/json' };

async function getJSON(url, timeout = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const txt = await r.text();
    return JSON.parse(txt);
  } finally {
    clearTimeout(t);
  }
}

const num = (v) => {
  if (v === null || v === undefined) return NaN;
  const n = parseFloat(String(v).replace(/,/g, '').replace(/^\+/, ''));
  return Number.isFinite(n) ? n : NaN;
};
const pick = (o, ...keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== '') return o[k]; return undefined; };

/* ===== 股票清單（上市＋上櫃），每日快取 ===== */
const LIST_KEY = 'twsa:list';
let listMem = null;

export async function stockList(force = false) {
  if (listMem && !force) return listMem;
  const today = new Date().toISOString().slice(0, 10);
  if (!force) {
    try {
      const c = JSON.parse(localStorage.getItem(LIST_KEY) || 'null');
      if (c && c.date === today && c.items?.length) return (listMem = c.items);
    } catch { /* 忽略 */ }
  }
  if (DEMO) return (listMem = demoList());

  const [twse, tpex] = await Promise.allSettled([
    getJSON('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL'),
    getJSON('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes'),
  ]);
  const items = [];
  if (twse.status === 'fulfilled') {
    for (const r of twse.value) {
      const close = num(r.ClosingPrice), chg = num(r.Change);
      items.push({
        code: r.Code, name: r.Name, market: 'tse',
        close, change: chg, pct: close && Number.isFinite(chg) ? (chg / (close - chg)) * 100 : NaN,
        volume: num(r.TradeVolume), value: num(r.TradeValue),
      });
    }
  }
  if (tpex.status === 'fulfilled') {
    for (const r of tpex.value) {
      const code = pick(r, 'SecuritiesCompanyCode', 'Code', 'code');
      if (!code) continue;
      const close = num(pick(r, 'Close', 'ClosingPrice')), chg = num(pick(r, 'Change'));
      items.push({
        code, name: pick(r, 'CompanyName', 'Name') || code, market: 'otc',
        close, change: chg, pct: close && Number.isFinite(chg) ? (chg / (close - chg)) * 100 : NaN,
        volume: num(pick(r, 'TradingShares', 'TradeVolume')), value: num(pick(r, 'TransactionAmount', 'TradeValue')),
      });
    }
  }
  if (!items.length) {
    const c = JSON.parse(localStorage.getItem(LIST_KEY) || 'null');
    if (c?.items?.length) return (listMem = c.items); // 離線時用舊資料
    throw new Error('無法取得股票清單，請確認網路');
  }
  localStorage.setItem(LIST_KEY, JSON.stringify({ date: today, items }));
  return (listMem = items);
}

export async function findStock(code) {
  const list = await stockList().catch(() => []);
  return list.find((s) => s.code === code) || { code, name: code, market: guessMarket(code) };
}
const guessMarket = () => 'tse'; // 清單取不到時預設上市

export async function searchStocks(q) {
  q = q.trim().toLowerCase();
  if (!q) return [];
  const list = await stockList();
  const starts = [], contains = [];
  for (const s of list) {
    const c = s.code.toLowerCase(), n = s.name.toLowerCase();
    if (c.startsWith(q) || n.startsWith(q)) starts.push(s);
    else if (n.includes(q)) contains.push(s);
    if (starts.length > 40) break;
  }
  return [...starts, ...contains].slice(0, 40);
}

/* ===== 即時報價（TWSE MIS，失敗則退回 Yahoo）===== */
// 回傳 {code: {price, prev, open, high, low, volume, name, time}}
export async function quotes(codes) {
  codes = [...new Set(codes)].filter(Boolean);
  if (!codes.length) return {};
  if (DEMO) return Object.fromEntries(codes.map((c) => { const q = demoQuote(c); q.change = q.price - q.prev; q.pct = (q.change / q.prev) * 100; return [c, q]; }));
  const list = await stockList().catch(() => []);
  const mk = (c) => {
    if (c === 't00') return 'tse_t00.tw';
    if (c === 'o00') return 'otc_o00.tw';
    const s = list.find((x) => x.code === c);
    return `${(s?.market || guessMarket(c))}_${c}.tw`;
  };
  const out = {};
  // MIS 一次可帶多檔，分批避免網址過長
  for (let i = 0; i < codes.length; i += 40) {
    const batch = codes.slice(i, i + 40);
    try {
      const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${batch.map(mk).join('|')}&json=1&delay=0&_=${Date.now()}`;
      const j = await getJSON(url, 10000);
      for (const m of j.msgArray || []) {
        const prev = num(m.y);
        let price = num(m.z);
        if (!Number.isFinite(price)) price = num((m.b || '').split('_')[0]); // 未成交時用最佳買價
        if (!Number.isFinite(price)) price = prev;
        out[m.c] = { price, prev, open: num(m.o), high: num(m.h), low: num(m.l), volume: num(m.v), name: m.n, time: m.t };
      }
    } catch { /* 交給下方 Yahoo 補 */ }
  }
  const missing = codes.filter((c) => !out[c]);
  await Promise.all(missing.map(async (c) => {
    try {
      const { meta } = await rawChart(c, '5d', '1d');
      out[c] = { price: meta.regularMarketPrice, prev: meta.chartPreviousClose ?? meta.previousClose, name: c };
    } catch { /* 略過 */ }
  }));
  for (const q of Object.values(out)) {
    q.change = q.price - q.prev;
    q.pct = q.prev ? (q.change / q.prev) * 100 : 0;
  }
  return out;
}

/* ===== K 線（Yahoo Finance）===== */
const chartCache = new Map();
async function yahooSymbol(code) {
  if (code === 't00' || code === '^TWII') return '^TWII';
  if (code === 'o00' || code === '^TWOII') return '^TWOII';
  const s = await findStock(code);
  return `${code}.${s.market === 'otc' ? 'TWO' : 'TW'}`;
}

async function rawChart(code, range, interval) {
  const sym = await yahooSymbol(code);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false`;
  let j;
  try { j = await getJSON(url); } catch { j = await getJSON(url.replace('query1', 'query2')); }
  const res = j?.chart?.result?.[0];
  if (!res) throw new Error(j?.chart?.error?.description || '查無 K 線資料');
  return res;
}

// 回傳 {bars:[{time, open, high, low, close, volume}], meta}
export async function bars(code, range = '6mo', interval = '1d') {
  const key = `${code}|${range}|${interval}`;
  const hit = chartCache.get(key);
  const ttl = interval === '1d' || interval === '1wk' || interval === '1mo' ? 5 * 60e3 : 45e3;
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  if (DEMO) {
    const data = demoBars(code, range, interval);
    chartCache.set(key, { at: Date.now(), data });
    return data;
  }
  const res = await rawChart(code, range, interval);
  const q = res.indicators?.quote?.[0] || {};
  const ts = res.timestamp || [];
  const intraday = !['1d', '1wk', '1mo'].includes(interval);
  const out = [];
  for (let i = 0; i < ts.length; i++) {
    const c = q.close?.[i];
    if (c == null) continue;
    // 日線用 YYYY-MM-DD；分時用 UTC+8 偏移後的秒數，讓圖表顯示台北時間
    const time = intraday ? ts[i] + 8 * 3600 : new Date((ts[i] + 8 * 3600) * 1000).toISOString().slice(0, 10);
    const o = q.open?.[i] ?? c, h = q.high?.[i] ?? c, l = q.low?.[i] ?? c;
    if (out.length && out[out.length - 1].time === time) out.pop();
    out.push({ time, open: o, high: h, low: l, close: c, volume: q.volume?.[i] ?? 0 });
  }
  const data = { bars: out, meta: res.meta || {} };
  chartCache.set(key, { at: Date.now(), data });
  return data;
}

// 依併發上限執行，避免一次打爆資料源
export async function pool(items, limit, fn, onProgress) {
  const out = new Array(items.length);
  let i = 0, done = 0;
  const run = async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx], idx); } catch (e) { out[idx] = null; }
      onProgress?.(++done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

export const isNative = NATIVE;
