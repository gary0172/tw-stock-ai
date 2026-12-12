// 寬螢幕個股分割畫面的左側清單：自選股＋持股，點選即在右側切換
import { quotes, stockList } from '../api.js';
import { store, positions } from '../store.js';
import { esc, fmtP, fmtPct, cls, $ } from '../ui.js';

export async function renderSide(el, current) {
  const held = positions().filter((p) => p.shares > 0).map((p) => p.code);
  const watch = store.get().watchlist;
  const groups = [['自選股', watch], ['持股', held.filter((c) => !watch.includes(c))]].filter(([, c]) => c.length);
  el.innerHTML = groups.map(([t, codes]) => `<div class="section-title" style="margin-top:4px">${t}</div>
    <div class="card flush"><ul class="list">${codes.map((c) => `<li data-code="${esc(c)}" class="${c === current ? 'cur' : ''}"><div class="grow"><div class="t1" style="font-size:15px">${esc(c)}</div><div class="t2">&nbsp;</div></div><div class="r"><div class="price num" style="font-size:15px">—</div><div class="t2">—</div></div></li>`).join('')}</ul></div>`).join('')
    || '<div class="card empty small">加入自選股或記錄持股後，這裡可快速切換</div>';
  el.onclick = (e) => {
    const li = e.target.closest('li[data-code]');
    if (li && li.dataset.code !== current) location.replace(`#/stock/${li.dataset.code}`); // 不堆疊返回紀錄
  };
  const codes = [...new Set(groups.flatMap(([, c]) => c))];
  if (!codes.length) return;
  try {
    const [q, list] = await Promise.all([quotes(codes), stockList().catch(() => [])]);
    el.querySelectorAll('li[data-code]').forEach((li) => {
      const c = li.dataset.code, x = q[c] || {};
      li.querySelector('.t1').textContent = list.find((s) => s.code === c)?.name || x.name || c;
      li.querySelector('.t2').textContent = c;
      li.querySelector('.price').textContent = fmtP(x.price);
      const pct = li.querySelector('.r .t2');
      pct.textContent = fmtPct(x.pct);
      pct.className = `t2 num ${cls(x.change)}`;
    });
  } catch { /* 報價失敗時保留代號 */ }
}
