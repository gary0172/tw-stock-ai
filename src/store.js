// 本機持久化狀態（localStorage），所有資料只存在手機上
const KEY = 'twsa:v1';

const defaults = () => ({
  theme: 'system', // system | light | dark
  watchlist: ['2330', '0050', '2317', '2454', '2308'],
  txs: [], // 交易紀錄 {id, code, name, side, date, price, shares, fee, tax, note}
  targets: {}, // 個股停利/停損 {code: {tp, sl}}
  ai: { baseUrl: '', apiKey: '', model: '', temperature: 0.2, insecure: false, noThink: false, maxTokens: 32768, verifiedAt: 0 },
  tempMigrated: true,
  aiHistory: [], // 已驗證並套用過的連線 {url, model, insecure, at}，不存 API Key
  autoUpdate: true,
  skipVersion: '',
  prefs: {
    feeDiscount: 0.6, // 手續費折數
    minFee: 20, // 最低手續費
    takeProfit: 15, // 預設停利 %
    stopLoss: -8, // 預設停損 %
    chartIndicator: 'MACD',
  },
  advisorForm: { horizon: 'mid', expectReturn: 10, risk: 'balanced', budget: 300000, sectors: '' },
  advisorHistory: [],
});

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw) return defaults();
    const d = defaults();
    if (!raw.tempMigrated) { if (raw.ai && raw.ai.temperature === 0.4) raw.ai.temperature = 0.2; raw.tempMigrated = true; localStorage.setItem(KEY, JSON.stringify(raw)); }
    if (!raw.aiHistory && raw.ai?.verifiedAt && raw.ai.baseUrl) raw.aiHistory = [{ url: raw.ai.baseUrl, model: raw.ai.model, insecure: !!raw.ai.insecure, at: raw.ai.verifiedAt }];
    return { ...d, ...raw, ai: { ...d.ai, ...raw.ai }, prefs: { ...d.prefs, ...raw.prefs }, advisorForm: { ...d.advisorForm, ...raw.advisorForm } };
  } catch {
    return defaults();
  }
}

let state = load();
const listeners = new Set();

export const store = {
  get: () => state,
  set(patch) {
    state = { ...state, ...patch };
    localStorage.setItem(KEY, JSON.stringify(state));
    listeners.forEach((fn) => fn(state));
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  exportJSON: () => JSON.stringify(state, null, 2),
  importJSON(text) {
    const obj = JSON.parse(text);
    if (typeof obj !== 'object' || !Array.isArray(obj.txs)) throw new Error('格式不正確');
    state = { ...defaults(), ...obj };
    localStorage.setItem(KEY, JSON.stringify(state));
    listeners.forEach((fn) => fn(state));
  },
};

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ===== 台股交易成本 ===== */
export const isETF = (code) => /^00/.test(code);
export function calcFee(price, shares) {
  const { feeDiscount, minFee } = state.prefs;
  return Math.max(minFee, Math.floor(price * shares * 0.001425 * feeDiscount));
}
export function calcTax(code, price, shares) {
  return Math.floor(price * shares * (isETF(code) ? 0.001 : 0.003));
}

/* ===== 持股彙總（移動平均成本法）===== */
export function positions() {
  const map = new Map();
  const txs = [...state.txs].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const t of txs) {
    const p = map.get(t.code) || { code: t.code, name: t.name, shares: 0, cost: 0, realized: 0, firstBuy: null, txs: [] };
    p.name = t.name || p.name;
    p.txs.push(t);
    if (t.side === 'buy') {
      p.cost += t.price * t.shares + (t.fee || 0);
      p.shares += t.shares;
      if (!p.firstBuy) p.firstBuy = t.date;
    } else {
      const sold = Math.min(t.shares, p.shares);
      const avg = p.shares ? p.cost / p.shares : 0;
      p.realized += t.price * sold - (t.fee || 0) - (t.tax || 0) - avg * sold;
      p.cost -= avg * sold;
      p.shares -= sold;
      if (p.shares === 0) p.firstBuy = null;
    }
    map.set(t.code, p);
  }
  return [...map.values()].map((p) => ({ ...p, avgCost: p.shares ? p.cost / p.shares : 0 }));
}
