// 持股頁：總覽、配置圓餅、持股列表、交易紀錄
import { quotes } from '../api.js';
import { store, positions } from '../store.js';
import { donut, PALETTE } from '../charts.js';
import { setTopbar, ICONS, esc, fmt, fmtPct, fmtInt, fmtBig, fmtP, cls, sign, $ } from '../ui.js';
import { openTxForm } from '../components.js';
import { term, info } from '../glossary.js';

let tab = 'holdings';

export async function portfolioView(view, ctx) {
  setTopbar(`<h1>我的持股</h1><button class="icon-btn" id="add">${ICONS.plus}</button>`);
  const rerender = () => portfolioView(view, ctx);
  $('#add').onclick = () => openTxForm({ onSaved: rerender });

  const all = positions();
  const held = all.filter((p) => p.shares > 0);
  const realized = all.reduce((a, p) => a + p.realized, 0);

  if (!store.get().txs.length) {
    view.innerHTML = `<div class="card empty" style="padding:40px 20px">
      <div style="font-size:40px">📒</div><p>還沒有交易紀錄</p>
      <p class="small">記錄買進的股票、價格與股數，即可追蹤損益並讓 AI 分析賣出時機</p>
      <button class="btn primary" id="first">新增第一筆交易</button></div>`;
    $('#first').onclick = () => openTxForm({ onSaved: rerender });
    return;
  }

  view.innerHTML = `<div class="cols"><div class="card summary" id="sum"><div class="skeleton" style="height:90px"></div></div>
    <div class="card" id="alloc" style="display:none"></div></div>
    <div class="small muted" style="margin:14px 4px 0">${term('均價')}　${term('未實現損益')}　${term('報酬率')}　${term('張')}</div>
    <div class="seg" id="ptab" style="margin:8px 0 10px"><button data-v="holdings">持股</button><button data-v="txs">交易紀錄</button><button data-v="closed">已出清</button></div>
    <div class="card flush"><ul class="list" id="plist"></ul></div>`;

  let q = {};
  try { q = await quotes(held.map((p) => p.code)); } catch { /* 顯示成本 */ }
  if (!$('#sum')) return;

  let mv = 0, cost = 0, dayPnl = 0;
  const rows = held.map((p) => {
    const x = q[p.code] || {};
    const price = x.price ?? p.avgCost;
    const m = p.shares * price;
    mv += m; cost += p.cost;
    if (Number.isFinite(x.change)) dayPnl += p.shares * x.change;
    return { ...p, price, chg: x.change, pct: x.pct, mv: m, pnl: m - p.cost, pnlPct: p.cost ? (m / p.cost - 1) * 100 : 0 };
  }).sort((a, b) => b.mv - a.mv);
  const pnl = mv - cost;

  $('#sum').innerHTML = `
    <div class="small muted">總${term('市值')}（TWD）</div>
    <div class="big num">${fmtInt(mv)}</div>
    <div class="num ${cls(pnl)}" style="font-weight:700">${sign(pnl)}${fmtInt(pnl)}（${fmtPct(cost ? (pnl / cost) * 100 : 0)}）</div>
    <div class="grid3 kv" style="margin-top:14px">
      <div><span>${term('今日損益')}</span><b class="${cls(dayPnl)}">${sign(dayPnl)}${fmtInt(dayPnl)}</b></div>
      <div><span>${term('投入成本')}</span><b>${fmtBig(cost)}</b></div>
      <div><span>${term('已實現損益', '已實現')}</span><b class="${cls(realized)}">${sign(realized)}${fmtBig(realized)}</b></div>
    </div>`;

  if (rows.length) {
    const top = rows.slice(0, 6), rest = rows.slice(6).reduce((a, r) => a + r.mv, 0);
    const items = [...top.map((r) => ({ label: r.name, value: r.mv })), ...(rest ? [{ label: '其他', value: rest }] : [])];
    $('#alloc').style.display = '';
    $('#alloc').innerHTML = `<h2>持股配置 ${info('持股配置')}</h2><div class="donut-wrap">${donut(items)}
      <div class="donut-legend">${items.map((it, i) => `<div><i style="background:${PALETTE[i % PALETTE.length]}"></i><span>${esc(it.label)}</span><b class="num">${((it.value / mv) * 100).toFixed(1)}%</b></div>`).join('')}</div></div>`;
  }

  const renderList = () => {
    document.querySelectorAll('#ptab button').forEach((b) => b.classList.toggle('on', b.dataset.v === tab));
    const ul = $('#plist');
    if (tab === 'holdings') {
      ul.innerHTML = rows.map((r) => `<li data-code="${esc(r.code)}">
        <div class="grow"><div class="t1">${esc(r.name)} <span class="t2">${esc(r.code)}</span></div>
          <div class="t2 num">${fmtInt(r.shares)} 股 · 均價 ${fmt(r.avgCost)} · 現價 <span class="${cls(r.chg)}">${fmtP(r.price)}</span></div></div>
        <div class="r"><div class="price num ${cls(r.pnl)}">${sign(r.pnl)}${fmtInt(r.pnl)}</div><div class="t2 num ${cls(r.pnl)}">${fmtPct(r.pnlPct)}</div></div></li>`).join('') || '<li class="empty">目前無持股</li>';
      ul.onclick = (e) => { const li = e.target.closest('li[data-code]'); if (li) location.hash = `#/stock/${li.dataset.code}`; };
    } else if (tab === 'txs') {
      const txs = [...store.get().txs].sort((a, b) => b.date.localeCompare(a.date));
      ul.innerHTML = txs.map((t) => `<li data-id="${t.id}">
        <span class="tag ${t.side === 'buy' ? 'up' : 'down'}">${t.side === 'buy' ? '買' : '賣'}</span>
        <div class="grow"><div class="t1" style="font-size:15px">${esc(t.name)} <span class="t2">${esc(t.code)}</span></div><div class="t2">${esc(t.date)}${t.note ? ' · ' + esc(t.note) : ''}</div></div>
        <div class="r"><div class="num" style="font-weight:650">${fmtInt(t.shares)} 股</div><div class="t2 num">@ ${fmt(t.price)}</div></div></li>`).join('');
      ul.onclick = (e) => { const li = e.target.closest('li[data-id]'); if (li) openTxForm({ tx: store.get().txs.find((t) => t.id === li.dataset.id), onSaved: rerender }); };
    } else {
      const closed = all.filter((p) => p.shares === 0);
      ul.innerHTML = closed.map((p) => `<li data-code="${esc(p.code)}"><div class="grow"><div class="t1">${esc(p.name)}</div><div class="t2">${esc(p.code)} · ${p.txs.length} 筆交易</div></div>
        <div class="r"><div class="price num ${cls(p.realized)}">${sign(p.realized)}${fmtInt(p.realized)}</div><div class="t2">已實現</div></div></li>`).join('') || '<li class="empty">尚無已出清的股票</li>';
      ul.onclick = (e) => { const li = e.target.closest('li[data-code]'); if (li) location.hash = `#/stock/${li.dataset.code}`; };
    }
  };
  $('#ptab').onclick = (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.v; renderList(); } };
  renderList();
}
