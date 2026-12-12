// AI 顧問：依投資期間/期望報酬推薦買進標的；依持股狀況判斷賣出時機
import { stockList, bars, quotes, pool } from '../api.js';
import { store, positions } from '../store.js';
import { analyze, sellSignal } from '../indicators.js';
import { aiReady, chat, SYSTEM_PROMPT } from '../ai.js';
import { setTopbar, esc, fmt, fmtPct, fmtP, cls, $, md, toast } from '../ui.js';

const H = { short: '短期（1–4 週）', mid: '中期（1–6 個月）', long: '長期（1 年以上）' };
const R = { conservative: '保守', balanced: '穩健', aggressive: '積極' };
let tab = 'buy';
let running = false;

export const metricsText = (a) => [
  `收 ${fmt(a.close)}`, `MA5 ${fmt(a.ma5)}`, `MA20 ${fmt(a.ma20)}`, `MA60 ${fmt(a.ma60)}`, a.ma120 ? `MA120 ${fmt(a.ma120)}` : '',
  `5日 ${fmtPct(a.chg5, 1)}`, `20日 ${fmtPct(a.chg20, 1)}`, `60日 ${fmtPct(a.chg60, 1)}`,
  `RSI ${fmt(a.rsi, 0)}`, `K/D ${fmt(a.k, 0)}/${fmt(a.d, 0)}`, `MACD柱 ${fmt(a.hist)}`,
  `量比 ${fmt(a.volRatio, 1)}`, `年化波動 ${fmt(a.vola, 0)}%`, `距52週高 ${fmtPct(a.fromHi, 1)}`, `技術分數 ${a.score}`,
].filter(Boolean).join('，');

export async function advisorView(view, ctx) {
  setTopbar('<h1>AI 投資顧問</h1>');
  const ready = aiReady();
  const ai = store.get().ai;
  view.innerHTML = `
    ${ready ? `<div class="status-line ok">● 已連線：${esc(ai.model)}</div>` : `<div class="status-line err">尚未設定本地 AI，以下僅提供規則式技術分析。<a href="#/settings" style="margin-left:auto;font-weight:700">前往設定</a></div>`}
    <div class="seg" id="atab" style="margin-bottom:12px"><button data-v="buy">現在買什麼</button><button data-v="sell">何時賣出</button><button data-v="hist">歷史紀錄</button></div>
    <div id="apane"></div>`;
  const render = () => {
    document.querySelectorAll('#atab button').forEach((b) => b.classList.toggle('on', b.dataset.v === tab));
    ({ buy: buyPane, sell: sellPane, hist: histPane })[tab]($('#apane'));
  };
  $('#atab').onclick = (e) => { const b = e.target.closest('button'); if (b && !running) { tab = b.dataset.v; render(); } };
  render();
}

/* ===== 買進建議 ===== */
function buyPane(el) {
  const f = store.get().advisorForm;
  el.innerHTML = `<div class="card">
    <label class="field"><span>投資期間</span><div class="seg" id="hz">${Object.entries(H).map(([k, v]) => `<button data-v="${k}" class="${f.horizon === k ? 'on' : ''}">${v.split('（')[0]}</button>`).join('')}</div></label>
    <label class="field"><span>風險承受度</span><div class="seg" id="rk">${Object.entries(R).map(([k, v]) => `<button data-v="${k}" class="${f.risk === k ? 'on' : ''}">${v}</button>`).join('')}</div></label>
    <div class="grid2">
      <label class="field"><span>期望報酬 %</span><input class="input num" id="er" type="number" inputmode="decimal" value="${f.expectReturn}"></label>
      <label class="field"><span>可投入資金</span><input class="input num" id="bg" type="number" inputmode="numeric" value="${f.budget}"></label>
    </div>
    <label class="field"><span>偏好產業 / 條件（選填）</span><input class="input" id="sc" value="${esc(f.sectors)}" placeholder="例如：AI 伺服器、高股息、ETF、半導體"></label>
    <button class="btn primary block" id="go">產生建議</button>
    <div id="prog"></div></div>
  <div id="result"></div>`;
  const segPick = (id, key) => ($('#' + id).onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#' + id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    store.set({ advisorForm: { ...store.get().advisorForm, [key]: b.dataset.v } });
  });
  segPick('hz', 'horizon'); segPick('rk', 'risk');
  $('#go').onclick = runBuy;
}

async function gatherCandidates(onProgress) {
  const list = await stockList();
  const s = store.get();
  const held = positions().filter((p) => p.shares > 0).map((p) => p.code);
  const byValue = [...list].filter((x) => Number.isFinite(x.value) && x.close > 5);
  const topTse = byValue.filter((x) => x.market === 'tse').sort((a, b) => b.value - a.value).slice(0, 30).map((x) => x.code);
  const topOtc = byValue.filter((x) => x.market === 'otc').sort((a, b) => b.value - a.value).slice(0, 10).map((x) => x.code);
  const etf = ['0050', '006208', '00878', '0056', '00919'];
  const codes = [...new Set([...s.watchlist, ...held, ...topTse, ...topOtc, ...etf])];
  const res = await pool(codes, 5, async (code) => {
    const { bars: b } = await bars(code, '1y', '1d');
    const a = analyze(b);
    if (!a) return null;
    const info = list.find((x) => x.code === code);
    return { code, name: info?.name || code, a };
  }, onProgress);
  return res.filter(Boolean);
}

async function runBuy() {
  if (running) return;
  const form = { ...store.get().advisorForm, expectReturn: +$('#er').value || 0, budget: +$('#bg').value || 0, sectors: $('#sc').value.trim() };
  store.set({ advisorForm: form });
  running = true;
  const go = $('#go'); go.disabled = true;
  const prog = $('#prog');
  const setProg = (txt, p) => { if (prog) prog.innerHTML = `<div class="progress"><i style="width:${p}%"></i></div><div class="small muted">${txt}</div>`; };
  try {
    setProg('取得候選股票資料…', 3);
    const cands = await gatherCandidates((d, n) => setProg(`分析技術指標 ${d}/${n}`, 5 + (d / n) * 60));
    // 依期間調整排序：短期重動能，長期重趨勢穩定
    const rank = (c) => {
      const a = c.a;
      if (form.horizon === 'short') return a.score + (a.volRatio > 1.2 ? 10 : 0) - (a.rsi > 75 ? 15 : 0);
      if (form.horizon === 'long') return (a.close > a.ma120 ? 20 : -10) + (a.chg60 > 0 ? 10 : 0) - a.vola / 3 + (/^00/.test(c.code) ? 15 : 0) + a.score / 3;
      return a.score + (a.close > a.ma60 ? 10 : 0);
    };
    const top = cands.map((c) => ({ ...c, r: rank(c) })).sort((x, y) => y.r - x.r).slice(0, 15);
    let aiOut = null;
    if (aiReady()) {
      setProg(`本地 AI 分析中（${top.length} 檔候選）…可能需要 1–3 分鐘`, 75);
      const prompt = `我的條件：投資期間 ${H[form.horizon]}、風險承受 ${R[form.risk]}、期望報酬 ${form.expectReturn}%、可投入資金 ${form.budget} 元${form.sectors ? `、偏好：${form.sectors}` : ''}。
今天 ${new Date().toLocaleDateString('zh-TW')}。以下是經技術面初篩的候選股（代號 名稱：指標）：
${top.map((c) => `- ${c.code} ${c.name}：${metricsText(c.a)}`).join('\n')}

請從中挑選最適合我的 3–5 檔，輸出：
## 市場判讀（2–3 句）
## 推薦清單（表格：代號｜名稱｜建議進場區間｜目標價｜停損價｜建議持有期間｜配置比例）
## 各檔理由（每檔 2–3 點，引用上面指標）
## 資金配置與分批策略（依我的資金計算張數/股數，台股 1 張 = 1000 股，可零股）
## 風險提示`;
      aiOut = await chat([{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }]);
    }
    setProg('完成', 100);
    renderBuyResult(top, aiOut, form);
    pushHistory('買進建議', `${H[form.horizon]}・${R[form.risk]}・期望 ${form.expectReturn}%`, aiOut || ruleBuyText(top));
  } catch (e) {
    if (prog) prog.innerHTML = `<div class="status-line err">${esc(e.message)}</div>`;
  } finally { running = false; if (go) go.disabled = false; }
}

const ruleBuyText = (top) => top.slice(0, 8).map((c) => `- **${c.code} ${c.name}**（${c.a.label} ${c.a.score}）：${c.a.reasons.filter((r) => r.pts > 0).map((r) => r.txt).join('、') || '—'}`).join('\n');

function renderBuyResult(top, aiOut, form) {
  const el = $('#result'); if (!el) return;
  el.innerHTML = `
    ${aiOut ? `<div class="card"><h2>AI 建議 <span class="tag accent">${H[form.horizon].split('（')[0]}</span></h2><div class="md">${md(aiOut)}</div></div>` : ''}
    <div class="section-title">技術面初篩前 ${top.length} 名</div>
    <div class="card flush"><ul class="list">${top.map((c) => `<li data-code="${esc(c.code)}">
      <div class="grow"><div class="t1">${esc(c.name)} <span class="t2">${esc(c.code)}</span></div>
      <div class="t2">${esc(c.a.reasons.filter((r) => r.pts > 0).slice(0, 2).map((r) => r.txt).join('、') || '—')}</div></div>
      <div class="r"><div class="price num">${fmtP(c.a.close)}</div><span class="tag ${c.a.score >= 30 ? 'up' : c.a.score <= -30 ? 'down' : ''}">${c.a.label} ${c.a.score}</span></div></li>`).join('')}</ul></div>
    <div class="disclaimer" style="margin-top:12px">本功能依公開行情與技術指標產生參考資訊，AI 可能出錯，不構成投資建議；投資前請自行判斷並控管風險。</div>`;
  el.querySelector('.list').onclick = (e) => { const li = e.target.closest('li[data-code]'); if (li) location.hash = `#/stock/${li.dataset.code}`; };
  el.scrollIntoView({ behavior: 'smooth' });
}

/* ===== 賣出時機 ===== */
async function sellPane(el) {
  const held = positions().filter((p) => p.shares > 0);
  if (!held.length) { el.innerHTML = '<div class="card empty">目前沒有持股。先到「持股」新增交易紀錄。</div>'; return; }
  el.innerHTML = `<div class="card flush"><ul class="list" id="slist"><li class="empty">分析持股中…</li></ul></div>
    <button class="btn primary block" id="sgo" style="margin-top:4px">${aiReady() ? 'AI 分析全部持股賣出時機' : '設定本地 AI 後可取得 AI 建議'}</button>
    <div id="sres" style="margin-top:12px"></div>`;
  const q = await quotes(held.map((p) => p.code)).catch(() => ({}));
  const s = store.get();
  const data = await pool(held, 4, async (p) => {
    const { bars: b } = await bars(p.code, '1y', '1d');
    const a = analyze(b);
    const price = q[p.code]?.price ?? a?.close ?? p.avgCost;
    const t = s.targets[p.code] || {};
    const target = { tp: t.tp ?? s.prefs.takeProfit, sl: t.sl ?? s.prefs.stopLoss };
    return { p, a, price, target, sig: sellSignal(p, price, a, target) };
  });
  const rows = data.filter(Boolean);
  const lvl = { hold: ['續抱', 'accent'], trim: ['考慮減碼', 'warn'], sell: ['建議出場', 'up'] };
  const order = { sell: 0, trim: 1, hold: 2 };
  rows.sort((x, y) => order[x.sig.level] - order[y.sig.level]);
  if (!$('#slist')) return;
  $('#slist').innerHTML = rows.map((r) => `<li data-code="${esc(r.p.code)}" style="align-items:flex-start">
    <div class="grow"><div class="t1">${esc(r.p.name)} <span class="t2">${esc(r.p.code)}</span></div>
    <div class="t2">${esc(r.sig.actions.join('；'))}</div></div>
    <div class="r"><span class="tag ${lvl[r.sig.level][1]}">${lvl[r.sig.level][0]}</span><div class="num ${cls(r.sig.pnl)}" style="font-weight:700;margin-top:4px">${fmtPct(r.sig.pnl)}</div></div></li>`).join('');
  $('#slist').onclick = (e) => { const li = e.target.closest('li[data-code]'); if (li) location.hash = `#/stock/${li.dataset.code}`; };

  const btn = $('#sgo');
  btn.disabled = !aiReady();
  btn.onclick = async () => {
    if (running) return;
    running = true; btn.disabled = true;
    const out = $('#sres');
    out.innerHTML = '<div class="card"><div class="row muted"><span class="spinner"></span> 本地 AI 分析中…</div></div>';
    const f = store.get().advisorForm;
    const today = new Date();
    const prompt = `我的投資期間偏好 ${H[f.horizon]}、風險承受 ${R[f.risk]}。以下是我的持股：
${rows.map((r) => {
  const days = r.p.firstBuy ? Math.round((today - new Date(r.p.firstBuy)) / 864e5) : '?';
  return `- ${r.p.code} ${r.p.name}：持有 ${r.p.shares} 股，均價 ${r.p.avgCost.toFixed(2)}，現價 ${r.price}，報酬 ${r.sig.pnl.toFixed(2)}%，已持有 ${days} 天，我設定停利 ${r.target.tp}% / 停損 ${r.target.sl}%。指標：${r.a ? metricsText(r.a) : '無'}`;
}).join('\n')}

請逐檔給出：
## 總結（表格：代號｜名稱｜建議（續抱/加碼/分批賣出/全部賣出）｜建議賣出價位或條件｜移動停利/停損價）
## 各檔說明（引用指標、說明短中長期觀點）
## 整體持股風險與調整建議`;
    try {
      const txt = await chat([{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }]);
      out.innerHTML = `<div class="card"><h2>AI 賣出時機分析</h2><div class="md">${md(txt)}</div></div><div class="disclaimer">AI 參考意見，非投資建議。</div>`;
      pushHistory('賣出時機', `${rows.length} 檔持股`, txt);
    } catch (e) { out.innerHTML = `<div class="status-line err">${esc(e.message)}</div>`; }
    finally { running = false; btn.disabled = false; }
  };
}

/* ===== 歷史紀錄 ===== */
function pushHistory(type, sub, content) {
  const h = [{ id: Date.now(), at: new Date().toLocaleString('zh-TW', { hour12: false }), type, sub, content }, ...store.get().advisorHistory].slice(0, 20);
  store.set({ advisorHistory: h });
}

function histPane(el) {
  const h = store.get().advisorHistory;
  if (!h.length) { el.innerHTML = '<div class="card empty">尚無歷史建議</div>'; return; }
  el.innerHTML = h.map((x) => `<details class="card"><summary style="cursor:pointer;font-weight:650">${esc(x.type)} <span class="tag">${esc(x.sub)}</span><div class="small muted">${esc(x.at)}</div></summary>
    <div class="md" style="margin-top:10px">${md(x.content)}</div></details>`).join('') +
    '<button class="btn danger block" id="clr">清除歷史</button>';
  $('#clr').onclick = () => { if (confirm('清除所有歷史建議？')) { store.set({ advisorHistory: [] }); histPane(el); toast('已清除'); } };
}
