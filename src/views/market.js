// 市場頁：加權/櫃買指數、自選股、盤後排行
import { quotes, bars, stockList, DEMO } from '../api.js';
import { store } from '../store.js';
import { miniChart } from '../charts.js';
import { setTopbar, ICONS, esc, fmtP, fmtPct, cls, sign, fmt, fmtBig, $ } from '../ui.js';
import { openSearch } from '../components.js';
import { term, info } from '../glossary.js';

let rankTab = 'value';

export async function marketView(view, ctx) {
  setTopbar(`<h1>台股 AI <span class="sub">${DEMO ? '示範資料' : ''}</span></h1>
    <button class="icon-btn" id="refresh">${ICONS.refresh}</button>
    <button class="icon-btn" id="search">${ICONS.search}</button>`);
  $('#search').onclick = () => openSearch((s) => (location.hash = `#/stock/${s.code}`));
  $('#refresh').onclick = () => marketView(view, ctx);

  view.innerHTML = `<div class="cols"><div class="col">
    <div class="card index-card" id="taiex">
      <div class="name">${term('加權指數', '加權指數 TAIEX')}</div>
      <div class="skeleton" style="height:36px;width:60%;margin:6px 0"></div>
      <div class="mini-chart" id="taiex-chart"></div>
    </div>
    <div class="index-strip" id="strip"></div>
    <div class="section-title">自選股 ${info('自選股')} <a class="more" id="add-watch">＋ 新增</a></div>
    <div class="card flush"><ul class="list" id="watch"><li class="empty">載入中…</li></ul></div>
    </div><div class="col">
    <div class="section-title">盤後排行 ${info('盤後排行')} <span class="tag" style="margin-left:auto">${term('上市')}</span></div>
    <div class="seg" id="rank-tab" style="margin-bottom:10px">
      <button data-v="value">成交值</button><button data-v="gain">漲幅</button><button data-v="loss">跌幅</button><button data-v="volume">成交量</button>
    </div>
    <div class="small muted" style="margin:-4px 4px 10px">${term('成交值')}　${term('漲跌幅')}　${term('成交量')}</div>
    <div class="card flush"><ul class="list" id="rank"><li class="empty">載入中…</li></ul></div>
    </div></div>`;

  $('#add-watch').onclick = () => openSearch((s) => {
    const w = store.get().watchlist;
    if (!w.includes(s.code)) store.set({ watchlist: [...w, s.code] });
    marketView(view, ctx);
  });

  // 指數
  (async () => {
    try {
      const q = await quotes(['t00', 'o00', '0050']);
      const t = q.t00;
      const el = $('#taiex');
      if (!el) return;
      el.querySelector('.skeleton').outerHTML = t ? `
        <div class="row" style="align-items:baseline;gap:12px;margin-top:2px">
          <div class="val num ${cls(t.change)}">${fmt(t.price)}</div>
          <div class="chg num ${cls(t.change)}">${sign(t.change)}${fmt(t.change)}　${fmtPct(t.pct)}</div>
        </div>` : '<div class="muted">無法取得指數</div>';
      const o = q.o00;
      $('#strip').innerHTML = [
        o && { n: '櫃買指數', q: o },
        q['0050'] && { n: '元大台灣50', q: q['0050'] },
      ].filter(Boolean).map((x) => `<div class="card"><div class="small muted">${x.n === '櫃買指數' ? term('櫃買指數') : x.n === '元大台灣50' ? term('ETF', '元大台灣50') : x.n}</div>
        <div class="val num ${cls(x.q.change)}">${fmt(x.q.price)}</div><div class="small num ${cls(x.q.change)}">${sign(x.q.change)}${fmt(x.q.change)} (${fmtPct(x.q.pct)})</div></div>`).join('');
      const { bars: b } = await bars('t00', '1d', '5m');
      const chartEl = $('#taiex-chart');
      if (chartEl && b.length) ctx.track(miniChart(chartEl, b, t?.prev));
    } catch (e) {
      const el = $('#taiex .skeleton'); if (el) el.outerHTML = `<div class="muted small">指數載入失敗：${esc(e.message)}</div>`;
    }
  })();

  renderWatch();
  renderRank();
  $('#rank-tab').onclick = (e) => { const b = e.target.closest('button'); if (b) { rankTab = b.dataset.v; renderRank(); } };
}

async function renderWatch() {
  const ul = $('#watch');
  const codes = store.get().watchlist;
  if (!codes.length) { ul.innerHTML = '<li class="empty">尚無自選股，點右上「＋ 新增」</li>'; return; }
  try {
    const [q, list] = await Promise.all([quotes(codes), stockList().catch(() => [])]);
    if (!$('#watch')) return;
    ul.innerHTML = codes.map((c) => {
      const x = q[c] || {}, name = list.find((s) => s.code === c)?.name || x.name || c;
      return `<li data-code="${esc(c)}">
        <div class="grow"><div class="t1">${esc(name)}</div><div class="t2">${esc(c)}</div></div>
        <div class="r"><div class="price num">${fmtP(x.price)}</div></div>
        <span class="pill ${cls(x.change)}">${fmtPct(x.pct)}</span></li>`;
    }).join('');
    ul.onclick = (e) => { const li = e.target.closest('li[data-code]'); if (li) location.hash = `#/stock/${li.dataset.code}`; };
  } catch (e) { ul.innerHTML = `<li class="empty">${esc(e.message)}</li>`; }
}

async function renderRank() {
  document.querySelectorAll('#rank-tab button').forEach((b) => b.classList.toggle('on', b.dataset.v === rankTab));
  const ul = $('#rank');
  try {
    const list = (await stockList()).filter((s) => s.market === 'tse' && Number.isFinite(s.close) && s.close > 0);
    const sorted = {
      value: [...list].sort((a, b) => b.value - a.value),
      volume: [...list].sort((a, b) => b.volume - a.volume),
      gain: [...list].filter((s) => s.volume > 5e5).sort((a, b) => b.pct - a.pct),
      loss: [...list].filter((s) => s.volume > 5e5).sort((a, b) => a.pct - b.pct),
    }[rankTab].slice(0, 20);
    ul.innerHTML = sorted.map((s, i) => `<li data-code="${esc(s.code)}">
      <span class="muted num" style="width:20px;font-weight:700">${i + 1}</span>
      <div class="grow"><div class="t1">${esc(s.name)}</div><div class="t2">${esc(s.code)} · ${rankTab === 'volume' ? fmtBig(s.volume) + ' 股' : fmtBig(s.value) + ' 元'}</div></div>
      <div class="r"><div class="price num">${fmtP(s.close)}</div><div class="t2 num ${cls(s.pct)}">${fmtPct(s.pct)}</div></div></li>`).join('') || '<li class="empty">無資料</li>';
    ul.onclick = (e) => { const li = e.target.closest('li[data-code]'); if (li) location.hash = `#/stock/${li.dataset.code}`; };
  } catch (e) { ul.innerHTML = `<li class="empty">${esc(e.message)}</li>`; }
}
