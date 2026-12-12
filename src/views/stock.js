// 個股頁：即時報價、K 線＋指標、技術訊號、我的持股、AI 分析
import { quotes, bars, findStock } from '../api.js';
import { store, positions } from '../store.js';
import { stockChart } from '../charts.js';
import { analyze, sellSignal } from '../indicators.js';
import { aiReady, chat, SYSTEM_PROMPT } from '../ai.js';
import { setTopbar, ICONS, esc, fmt, fmtP, fmtPct, fmtInt, fmtBig, cls, sign, $, md, openSheet, toast } from '../ui.js';
import { openTxForm } from '../components.js';
import { metricsText, mdWithTerms } from './advisor.js';
import { runTask, getTask, subscribe, markSeen } from '../tasks.js';
import { term, info as infoI, hasTerm as hasT } from '../glossary.js';

const RANGES = [
  { k: '1D', range: '1d', interval: '5m', intraday: true },
  { k: '5D', range: '5d', interval: '15m', intraday: true },
  { k: '1M', range: '1mo', interval: '1d', show: 22 },
  { k: '3M', range: '6mo', interval: '1d', show: 64 },
  { k: '6M', range: '1y', interval: '1d', show: 125 },
  { k: '1Y', range: '2y', interval: '1d', show: 250 },
  { k: '5Y', range: '5y', interval: '1wk' },
];
let rangeKey = '6M';

export async function stockView(view, ctx, code) {
  const info = await findStock(code);
  const starred = () => store.get().watchlist.includes(code);
  setTopbar(`<button class="icon-btn" id="back">${ICONS.back}</button>
    <h1 style="font-size:18px">${esc(info.name)} <span class="sub">${esc(code)} · ${info.market === 'otc' ? '上櫃' : '上市'}</span></h1>
    <button class="icon-btn ${starred() ? 'on' : ''}" id="star">${ICONS.star}</button>`);
  $('#back').onclick = () => (history.length > 1 ? history.back() : (location.hash = '#/market'));
  $('#star').onclick = (e) => {
    const w = store.get().watchlist;
    store.set({ watchlist: starred() ? w.filter((c) => c !== code) : [...w, code] });
    e.currentTarget.classList.toggle('on', starred());
    toast(starred() ? '已加入自選' : '已移出自選');
  };

  const ind = store.get().prefs.chartIndicator;
  view.innerHTML = `<div class="stock-cols"><div class="col">
    <div class="quote-head" id="qh" style="padding:4px 2px 12px"><div class="skeleton" style="height:44px;width:55%"></div></div>
    <div class="card flush" style="padding-bottom:8px">
      <div class="row" style="margin:10px 10px 4px;gap:6px"><div class="seg grow" id="ranges">${RANGES.map((r) => `<button data-k="${r.k}">${r.k}</button>`).join('')}</div>${infoI('K線')}</div>
      <div class="chart-wrap"><div class="legend" id="legend"></div><div class="chart-main" id="cmain"></div></div>
      <div id="subwrap">
        <div class="row" style="margin:6px 10px;gap:6px"><div class="seg grow" id="inds">${['MACD', 'KD', 'RSI'].map((k) => `<button data-k="${k}" class="${k === ind ? 'on' : ''}">${k}</button>`).join('')}</div><span id="ind-i">${infoI(ind)}</span></div>
        <div class="chart-sub" id="csub"></div>
      </div>
    </div>
    <div class="card"><div class="stats" id="stats"></div></div>
    </div><div class="col">
    <div class="card" id="signal"><h2>技術面訊號 ${infoI('技術面訊號')}</h2><div class="muted small">計算中…</div></div>
    <div id="mypos"></div>
    <div class="grid2" style="margin-bottom:12px">
      <button class="btn buy" id="b-buy">記錄買進</button><button class="btn sell" id="b-sell">記錄賣出</button>
    </div>
    <button class="btn primary block" id="b-ai">AI 分析這檔股票</button>
    <div id="ai-inline" style="margin-top:12px"></div>
    </div></div>`;

  let chart = null, daily = null, quote = null;
  const refreshQuote = async () => {
    try {
      quote = (await quotes([code]))[code];
      if (!quote || !$('#qh')) return;
      $('#qh').innerHTML = `<div class="row" style="align-items:baseline;gap:12px">
        <div class="price num ${cls(quote.change)}">${fmtP(quote.price)}</div>
        <div class="chg num ${cls(quote.change)}">${sign(quote.change)}${fmt(quote.change)}　${fmtPct(quote.pct)}</div></div>
        <div class="small muted">${quote.time ? `更新 ${esc(quote.time)}` : ''}</div>`;
    } catch (e) { $('#qh').innerHTML = `<div class="muted">報價取得失敗：${esc(e.message)}</div>`; }
  };

  const drawChart = async () => {
    const r = RANGES.find((x) => x.k === rangeKey);
    document.querySelectorAll('#ranges button').forEach((b) => b.classList.toggle('on', b.dataset.k === rangeKey));
    $('#subwrap').style.display = r.intraday ? 'none' : '';
    chart?.destroy(); chart = null;
    $('#legend').innerHTML = '<span class="muted">載入中…</span>';
    try {
      const { bars: b, meta } = await bars(code, r.range, r.interval);
      if (!$('#cmain')) return;
      if (!b.length) { $('#legend').innerHTML = '<span class="muted">此區間無資料（可能非交易時段）</span>'; return; }
      chart = stockChart($('#cmain'), $('#csub'), $('#legend'), b, {
        indicator: store.get().prefs.chartIndicator, intraday: r.intraday,
        prevClose: r.intraday ? (quote?.prev ?? meta.chartPreviousClose) : undefined,
      });
      if (r.show) chart.setRange(r.show);
      ctx.track(chart);
    } catch (e) { $('#legend').innerHTML = `<span class="muted">K 線載入失敗：${esc(e.message)}</span>`; }
  };

  $('#ranges').onclick = (e) => { const b = e.target.closest('button'); if (b) { rangeKey = b.dataset.k; drawChart(); } };
  $('#inds').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    store.set({ prefs: { ...store.get().prefs, chartIndicator: b.dataset.k } });
    document.querySelectorAll('#inds button').forEach((x) => x.classList.toggle('on', x === b));
    $('#ind-i').innerHTML = infoI(b.dataset.k);
    drawChart();
  };
  const reload = () => stockView(view, ctx, code);
  $('#b-buy').onclick = () => openTxForm({ code, name: info.name, side: 'buy', onSaved: reload });
  $('#b-sell').onclick = () => openTxForm({ code, name: info.name, side: 'sell', onSaved: reload });

  await refreshQuote();
  drawChart();
  ctx.interval(refreshQuote, 15000);

  // 日線分析（1 年）
  try {
    daily = (await bars(code, '2y', '1d')).bars;
    if (quote?.price && daily.length && daily[daily.length - 1].time < new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)) {
      // 盤中把即時價併入最後一根，讓指標反映當下
      daily = [...daily, { time: 'now', open: quote.open || quote.price, high: Math.max(quote.high || 0, quote.price), low: Math.min(quote.low || Infinity, quote.price), close: quote.price, volume: (quote.volume || 0) * 1000 }];
    }
  } catch { daily = null; }
  const a = analyze(daily);
  renderStats(daily, quote);
  renderSignal(a);
  renderMyPos(code, quote, a, reload);

  $('#b-ai').onclick = () => startStockAI(code, info.name, a, quote);
  paintStockAI(code);
  ctx.track(subscribe((key) => key === `stock:${code}` && paintStockAI(code)));
}

function renderStats(b, q) {
  const el = $('#stats'); if (!el) return;
  const y = b ? b.slice(-250) : [];
  const hi = y.length ? Math.max(...y.map((x) => x.high)) : NaN, lo = y.length ? Math.min(...y.map((x) => x.low)) : NaN;
  const items = [
    ['開盤', fmtP(q?.open)], ['最高', fmtP(q?.high)], ['最低', fmtP(q?.low)],
    ['昨收', fmtP(q?.prev)], ['成交量', q?.volume ? fmtInt(q.volume) + ' 張' : '—'], ['振幅', q?.prev ? fmtPct(((q.high - q.low) / q.prev) * 100).replace('+', '') : '—'],
    ['52週高', fmtP(hi)], ['52週低', fmtP(lo)], ['距高點', q?.price && hi ? fmtPct((q.price / hi - 1) * 100) : '—'],
  ];
  el.innerHTML = items.map(([k, v]) => `<div><span>${hasT(k) ? term(k) : k}</span><b>${v}</b></div>`).join('');
}

function renderSignal(a) {
  const el = $('#signal'); if (!el) return;
  if (!a) { el.innerHTML = '<h2>技術面訊號</h2><div class="muted small">資料不足，無法計算</div>'; return; }
  const tag = a.label === '偏多' ? 'up' : a.label === '偏空' ? 'down' : '';
  el.innerHTML = `<h2>技術面訊號 ${infoI('技術面訊號')} <span class="tag ${tag}">${a.label} ${a.score > 0 ? '+' : ''}${a.score}</span></h2>
    <div class="signal-bar"><i style="left:${(a.score + 100) / 2}%"></i></div>
    <div class="row between small muted"><span>偏空</span><span>中性</span><span>偏多</span></div>
    <div class="grid3" style="margin-top:12px;font-size:13px">
      <div><span class="muted">${term('RSI', 'RSI14')}</span><br><b class="num">${fmt(a.rsi, 1)}</b></div>
      <div><span class="muted">${term('K / D', 'K / D')}</span><br><b class="num">${fmt(a.k, 0)} / ${fmt(a.d, 0)}</b></div>
      <div><span class="muted">${term('MACD 柱', 'MACD 柱')}</span><br><b class="num ${cls(a.hist)}">${fmt(a.hist)}</b></div>
      <div><span class="muted">${term('MA20', 'MA20')}</span><br><b class="num">${fmtP(a.ma20)}</b></div>
      <div><span class="muted">${term('MA60', 'MA60')}</span><br><b class="num">${fmtP(a.ma60)}</b></div>
      <div><span class="muted">${term('量比', '量比')}</span><br><b class="num">${fmt(a.volRatio)}x</b></div>
    </div>
    <ul class="reasons">${a.reasons.map((r) => `<li><span class="${cls(r.pts)}">${r.pts > 0 ? '▲' : '▼'}</span> ${esc(r.txt)}</li>`).join('')}</ul>`;
}

function renderMyPos(code, q, a, reload) {
  const el = $('#mypos'); if (!el) return;
  const p = positions().find((x) => x.code === code);
  if (!p || !p.txs.length) { el.innerHTML = ''; return; }
  const price = q?.price;
  const mv = p.shares * (price || 0), pnl = mv - p.cost, pnlPct = p.cost ? (pnl / p.cost) * 100 : 0;
  const prefs = store.get().prefs, tgt = store.get().targets[code] || {};
  const target = { tp: tgt.tp ?? prefs.takeProfit, sl: tgt.sl ?? prefs.stopLoss };
  const sig = p.shares && price ? sellSignal(p, price, a, target) : null;
  const lvl = { hold: ['續抱', 'accent'], trim: ['考慮減碼', 'warn'], sell: ['建議出場', 'up'] };
  el.innerHTML = `<div class="card">
    <h2>我的持股 ${sig ? `<span class="tag ${lvl[sig.level][1]}">${lvl[sig.level][0]}</span>` : ''}</h2>
    ${p.shares ? `<div class="grid3" style="font-size:13px">
      <div><span class="muted">持有</span><br><b class="num">${fmtInt(p.shares)} 股</b></div>
      <div><span class="muted">${term('均價', '均價')}</span><br><b class="num">${fmt(p.avgCost)}</b></div>
      <div><span class="muted">${term('市值', '市值')}</span><br><b class="num">${fmtBig(mv)}</b></div>
      <div><span class="muted">${term('未實現損益', '未實現')}</span><br><b class="num ${cls(pnl)}">${sign(pnl)}${fmtInt(pnl)}</b></div>
      <div><span class="muted">${term('報酬率', '報酬率')}</span><br><b class="num ${cls(pnl)}">${fmtPct(pnlPct)}</b></div>
      <div><span class="muted">${term('已實現損益', '已實現')}</span><br><b class="num ${cls(p.realized)}">${sign(p.realized)}${fmtInt(p.realized)}</b></div>
    </div>
    <div class="row" style="margin-top:12px;gap:8px">
      <label class="field grow" style="margin:0"><span>${term('停利')} %</span><input class="input num" id="tp" type="number" inputmode="decimal" value="${target.tp}"></label>
      <label class="field grow" style="margin:0"><span>${term('停損')} %</span><input class="input num" id="sl" type="number" inputmode="decimal" value="${target.sl}"></label>
    </div>
    ${sig ? `<ul class="reasons">${sig.actions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`
    : `<div class="muted small">目前已無持股，已實現損益 <b class="${cls(p.realized)}">${sign(p.realized)}${fmtInt(p.realized)}</b></div>`}
    <div style="margin-top:12px">${p.txs.slice().reverse().map((t) => `
      <div class="tx-row" data-id="${t.id}"><span class="tag ${t.side === 'buy' ? 'up' : 'down'}">${t.side === 'buy' ? '買' : '賣'}</span>
      <span class="grow muted small">${esc(t.date)}${t.note ? ' · ' + esc(t.note) : ''}</span>
      <span class="num">${fmtInt(t.shares)} 股 @ ${fmt(t.price)}</span></div>`).join('')}</div></div>`;
  const save = () => {
    const tp = parseFloat($('#tp').value), sl = parseFloat($('#sl').value);
    store.set({ targets: { ...store.get().targets, [code]: { tp, sl } } });
    renderMyPos(code, q, a, reload);
  };
  $('#tp')?.addEventListener('change', save);
  $('#sl')?.addEventListener('change', save);
  el.querySelectorAll('.tx-row').forEach((r) => (r.onclick = () => openTxForm({ tx: store.get().txs.find((t) => t.id === r.dataset.id), onSaved: reload })));
}

// AI 分析此股：背景任務，關掉或離開頁面都不會中斷；回到此股可看結果
function startStockAI(code, name, a, q) {
  if (!aiReady()) { toast('請先到「設定」完成本地 AI 驗證'); location.hash = '#/settings'; return; }
  const p = positions().find((x) => x.code === code && x.shares > 0);
  const f = store.get().advisorForm;
  const posTxt = p ? `我持有 ${p.shares} 股，平均成本 ${p.avgCost.toFixed(2)}，報酬率 ${((q.price / p.avgCost - 1) * 100).toFixed(2)}%，首次買進 ${p.firstBuy}。` : '我目前沒有持有這檔。';
  const prompt = `請分析 ${name}（${code}），現價 ${q?.price}。
技術數據：${a ? metricsText(a) : '無'}
${posTxt}
我的投資期間偏好：${{ short: '短期 1-4 週', mid: '中期 1-6 個月', long: '長期 1 年以上' }[f.horizon]}，風險承受：${{ conservative: '保守', balanced: '穩健', aggressive: '積極' }[f.risk]}，期望報酬 ${f.expectReturn}%。
請輸出：1. 趨勢判讀 2. ${p ? '續抱/加碼/減碼/出場建議與觸發價位' : '是否適合進場、進場區間'} 3. 短中長期各自的看法（表格：期間｜建議｜目標價｜停損價） 4. 主要風險。`;
  const el = $('#ai-inline'); if (el) el.dataset.at = '';
  runTask(`stock:${code}`, { label: `${name} AI 分析`, route: `#/stock/${code}` }, async (progress) => {
    progress('本地模型思考中，可先瀏覽其他頁面…', 40);
    return chat([{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }], { onRetry: () => progress('連線被中斷，已自動重新送出…') });
  });
}

function paintStockAI(code) {
  const t = getTask(`stock:${code}`), btn = $('#b-ai'), el = $('#ai-inline');
  if (!btn || !el || !t) return;
  if (t.status === 'running') {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> AI 分析中（可離開此頁）';
    el.innerHTML = `<div class="card"><div class="row muted small"><span class="spinner"></span>${esc(t.progress.text)}</div></div>`;
    el.dataset.at = '';
    return;
  }
  btn.disabled = false;
  btn.textContent = t.status === 'done' ? '重新 AI 分析' : 'AI 分析這檔股票';
  if (t.status === 'error') { el.innerHTML = `<div class="status-line err">${esc(t.error)}</div>`; return; }
  if (el.dataset.at === String(t.at)) return;
  const time = new Date(t.at).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  el.innerHTML = `<div class="card"><h2>AI 分析 <span class="small muted" style="margin-left:auto;font-weight:500">${time}</span></h2><div class="md" id="stock-md"></div></div><div class="disclaimer">AI 參考意見，非投資建議。</div>`;
  mdWithTerms($('#stock-md'), t.result);
  el.dataset.at = String(t.at);
  markSeen(`stock:${code}`);
}
