// 共用元件：搜尋、新增交易
import { searchStocks, quotes } from './api.js';
import { store, uid, calcFee, calcTax } from './store.js';
import { term } from './glossary.js';
import { openSheet, closeSheet, esc, fmtP, fmtPct, cls, toast, today, $, fmtInt } from './ui.js';

export function openSearch(onPick) {
  openSheet(`
    <h3>搜尋股票</h3>
    <input class="input" id="sq" placeholder="輸入代號或名稱，例如 2330、台積" autocomplete="off" inputmode="search" />
    <ul class="list search-results" id="sr"><li class="empty" style="cursor:default">輸入關鍵字開始搜尋</li></ul>`,
  (sheet) => {
    const input = $('#sq', sheet), ul = $('#sr', sheet);
    let t;
    input.oninput = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        try {
          const rs = await searchStocks(input.value);
          ul.innerHTML = rs.length ? rs.map((s) => `
            <li data-code="${esc(s.code)}">
              <div class="grow"><div class="t1">${esc(s.name)}</div><div class="t2">${esc(s.code)} · ${s.market === 'otc' ? '上櫃' : '上市'}</div></div>
              <div class="r"><div class="price num">${fmtP(s.close)}</div><div class="t2 ${cls(s.pct)}">${fmtPct(s.pct)}</div></div>
            </li>`).join('') : '<li class="empty">找不到符合的股票</li>';
        } catch (e) { ul.innerHTML = `<li class="empty">${esc(e.message)}</li>`; }
      }, 180);
    };
    ul.onclick = (e) => {
      const li = e.target.closest('li[data-code]');
      if (!li) return;
      const s = { code: li.dataset.code, name: li.querySelector('.t1').textContent };
      closeSheet();
      onPick(s);
    };
    setTimeout(() => input.focus(), 250);
  });
}

// 新增 / 編輯交易紀錄
export function openTxForm({ code = '', name = '', side = 'buy', tx = null, onSaved } = {}) {
  const t = tx || { code, name, side, date: today(), price: '', shares: 1000, fee: '', tax: '', note: '' };
  openSheet(`
    <h3>${tx ? '編輯交易' : '新增交易紀錄'}</h3>
    <div class="seg" id="side" style="margin-bottom:14px">
      <button data-v="buy" class="${t.side === 'buy' ? 'on' : ''}">買進</button>
      <button data-v="sell" class="${t.side === 'sell' ? 'on' : ''}">賣出</button>
    </div>
    <label class="field"><span>股票</span>
      <input class="input" id="pick" autocomplete="off" placeholder="輸入代號或名稱搜尋" value="${t.code ? `${esc(t.name)}（${esc(t.code)}）` : ''}" />
      <ul class="list" id="pickres" style="margin:6px -4px 0"></ul>
    </label>
    <div class="grid2">
      <label class="field"><span>成交日期</span><input class="input" type="date" id="date" value="${esc(t.date)}" /></label>
      <label class="field"><span>成交價</span><input class="input num" id="price" type="number" step="0.01" inputmode="decimal" value="${esc(t.price)}" /></label>
    </div>
    <label class="field"><span>股數（1 ${term('張')} = 1,000 股，不足 1 張為${term('零股')}）</span>
      <input class="input num" id="shares" type="number" inputmode="numeric" value="${esc(t.shares)}" />
      <div class="chips" style="margin-top:8px">
        <button class="chip" data-add="1">+1 股</button><button class="chip" data-add="100">+100</button>
        <button class="chip" data-add="1000">+1 張</button><button class="chip" data-add="5000">+5 張</button><button class="chip" data-add="0">清除</button>
      </div>
    </label>
    <div class="grid2">
      <label class="field"><span>${term('手續費')}（自動估算）</span><input class="input num" id="fee" type="number" inputmode="numeric" value="${esc(t.fee)}" /></label>
      <label class="field"><span>${term('交易稅')}</span><input class="input num" id="tax" type="number" inputmode="numeric" value="${esc(t.tax)}" /></label>
    </div>
    <label class="field"><span>備註</span><input class="input" id="note" value="${esc(t.note)}" placeholder="例如：存股、波段" /></label>
    <div class="row between small muted" style="margin:-4px 2px 14px"><span>交易總額</span><b class="num" id="total" style="color:var(--text);font-size:16px">—</b></div>
    <div class="row">
      ${tx ? '<button class="btn danger" id="del">刪除</button>' : ''}
      <button class="btn primary grow" id="save">儲存</button>
    </div>`,
  (sheet) => {
    let cur = { ...t };
    let feeTouched = !!tx, taxTouched = !!tx;
    const v = (id) => $('#' + id, sheet);
    const recalc = () => {
      const p = parseFloat(v('price').value), n = parseInt(v('shares').value, 10);
      if (p > 0 && n > 0) {
        if (!feeTouched) v('fee').value = calcFee(p, n);
        if (!taxTouched) v('tax').value = cur.side === 'sell' && cur.code ? calcTax(cur.code, p, n) : 0;
        const fee = +v('fee').value || 0, tax = +v('tax').value || 0;
        const total = cur.side === 'buy' ? p * n + fee : p * n - fee - tax;
        v('total').textContent = `${cur.side === 'buy' ? '支出' : '收入'} $${fmtInt(total)}`;
      }
    };
    v('side').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      cur.side = b.dataset.v;
      sheet.querySelectorAll('#side button').forEach((x) => x.classList.toggle('on', x === b));
      v('save').className = `btn grow ${cur.side === 'buy' ? 'buy' : 'sell'}`;
      taxTouched = false; recalc();
    };
    v('save').className = `btn grow ${cur.side === 'buy' ? 'buy' : 'sell'}`;
    // 內嵌搜尋：不切換 sheet，保留已輸入內容
    const pickIn = v('pick'), pickRes = v('pickres');
    let st;
    pickIn.oninput = () => {
      clearTimeout(st);
      st = setTimeout(async () => {
        const rs = pickIn.value.trim() ? await searchStocks(pickIn.value).catch(() => []) : [];
        pickRes.innerHTML = rs.slice(0, 8).map((s) => `<li data-code="${esc(s.code)}" data-name="${esc(s.name)}" data-close="${s.close}"><div class="grow"><div class="t1">${esc(s.name)}</div><div class="t2">${esc(s.code)}</div></div><div class="price num">${fmtP(s.close)}</div></li>`).join('');
      }, 160);
    };
    pickRes.onclick = async (e) => {
      const li = e.target.closest('li[data-code]'); if (!li) return;
      cur.code = li.dataset.code; cur.name = li.dataset.name;
      pickIn.value = `${cur.name}（${cur.code}）`; pickRes.innerHTML = '';
      if (!v('price').value) {
        let p = parseFloat(li.dataset.close);
        try { p = (await quotes([cur.code]))[cur.code]?.price ?? p; } catch { /* 用清單收盤價 */ }
        if (p > 0) v('price').value = p.toFixed(2);
      }
      taxTouched = false; recalc();
    };
    ['price', 'shares'].forEach((id) => (v(id).oninput = recalc));
    v('fee').oninput = () => { feeTouched = true; recalc(); };
    v('tax').oninput = () => { taxTouched = true; recalc(); };
    sheet.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => {
      const add = +b.dataset.add;
      v('shares').value = add ? (parseInt(v('shares').value, 10) || 0) + add : '';
      recalc();
    }));
    recalc();
    v('save').onclick = () => {
      const rec = {
        id: tx?.id || uid(), code: cur.code, name: cur.name, side: cur.side, date: v('date').value,
        price: parseFloat(v('price').value), shares: parseInt(v('shares').value, 10),
        fee: +v('fee').value || 0, tax: +v('tax').value || 0, note: v('note').value.trim(),
      };
      if (!rec.code) return toast('請選擇股票');
      if (!(rec.price > 0) || !(rec.shares > 0)) return toast('請輸入正確的價格與股數');
      const txs = store.get().txs.filter((x) => x.id !== rec.id);
      store.set({ txs: [...txs, rec] });
      closeSheet(); toast('已儲存交易紀錄'); onSaved?.();
    };
    if (tx) v('del').onclick = () => {
      if (!confirm('確定刪除這筆交易？')) return;
      store.set({ txs: store.get().txs.filter((x) => x.id !== tx.id) });
      closeSheet(); toast('已刪除'); onSaved?.();
    };
  });
}
