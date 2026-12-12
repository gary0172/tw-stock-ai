// 設定：本地 AI（驗證通過才可套用）、主題、交易成本、停利停損、備份
import { store } from '../store.js';
import { probeModels, testChat, normalizeBase } from '../ai.js';
import { applyTheme } from '../theme.js';
import { checkUpdate } from '../updater.js';
import { term } from '../glossary.js';
import { APP_VERSION, isNative } from '../native.js';
import { setTopbar, esc, $, toast, openSheet, closeSheet } from '../ui.js';

export function settingsView(view) {
  setTopbar('<h1>設定</h1>');
  const s = store.get();
  const ai = s.ai;
  // 草稿與驗證狀態：任何欄位變動都會讓驗證失效
  const draft = { baseUrl: ai.baseUrl, apiKey: ai.apiKey, model: ai.model, temperature: ai.temperature, insecure: !!ai.insecure };
  let verified = null; // {base, model, apiKey, insecure}
  let models = ai.model ? [ai.model] : [];

  view.innerHTML = `
    <div class="set-cols"><div class="set-sec"><div class="section-title">本地 AI</div>
    <div class="card">
      ${ai.verifiedAt ? `<div class="status-line ok" style="flex-direction:column;align-items:flex-start;gap:2px"><span style="word-break:break-all">● 使用中：${esc(ai.model)}</span><span class="muted small" style="word-break:break-all">${esc(ai.baseUrl)}</span></div>` : '<div class="status-line info">支援 OpenAI 相容 API：Ollama、LM Studio、vLLM、llama.cpp、Open WebUI</div>'}
      <div class="chips" style="margin-bottom:12px">
        <button class="chip" data-preset=":11434/v1">Ollama</button>
        <button class="chip" data-preset=":1234/v1">LM Studio</button>
        <button class="chip" data-preset=":8000/v1">vLLM</button>
        <button class="chip" data-preset=":8080/v1">llama.cpp</button>
      </div>
      <div class="field"><span>API 網址</span>
        <div class="input-group"><input class="input" id="url" inputmode="url" autocomplete="off" placeholder="http://192.168.1.10:11434/v1" value="${esc(draft.baseUrl)}">
        <button class="btn" id="hist-btn" type="button" style="flex:none;width:56px" aria-label="已儲存的網址">▾</button></div>
        <ul class="url-hist" id="hist" hidden></ul></div>
      <label class="field"><span>API Key（本地服務可留空）</span>
        <div class="input-group"><input class="input" id="key" type="password" autocomplete="off" value="${esc(draft.apiKey)}" placeholder="sk-..."><button class="btn" id="eye" style="flex:none;width:56px">👁</button></div></label>
      <label class="field"><span>模型</span><select class="input" id="model">${models.map((m) => `<option ${m === draft.model ? 'selected' : ''}>${esc(m)}</option>`).join('') || '<option value="">請先驗證連線</option>'}</select></label>
      <div class="switch-row" style="border:0;padding:0 0 14px">
        <div><b style="font-size:14px">${term('信任自簽憑證')}</b><div class="small muted">HTTPS 自架伺服器（llama.cpp --ssl）使用，僅套用於此 AI 網址</div></div>
        <input type="checkbox" id="insecure" ${draft.insecure ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--accent)">
      </div>
      <div class="switch-row" style="border:0;padding:0 0 14px">
        <div><b style="font-size:14px">${term('關閉推理模型思考')}</b><div class="small muted">Nemotron、Qwen3、DeepSeek-R1 等推理模型適用：回答更快、避免出現「模型沒有回應內容」</div></div>
        <input type="checkbox" id="nothink" ${ai.noThink ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--accent)">
      </div>
      <label class="field"><span>${term('最大輸出 tokens')}</span>
        <select class="input" id="maxtok">${[4096, 8192, 16384, 32768].map((n) => `<option value="${n}" ${(Number(ai.maxTokens) || 32768) === n ? 'selected' : ''}>${n.toLocaleString()}${n === 32768 ? '（預設）' : ''}</option>`).join('')}</select></label>
      <label class="field"><span>${term('Temperature')}：<b id="tv">${draft.temperature}</b>（越低越保守穩定）</span><input type="range" id="temp" min="0" max="1" step="0.1" value="${draft.temperature}" style="width:100%"></label>
      <div id="vstatus"></div>
      <div class="grid2"><button class="btn" id="verify">驗證連線</button><button class="btn primary" id="apply" disabled>套用設定</button></div>
      ${ai.verifiedAt ? '<button class="btn danger block" id="clear-ai" style="margin-top:10px">清除 AI 設定</button>' : ''}
      <p class="small muted" style="margin:12px 2px 0">提示：llama-server 預設為 HTTP；要用 HTTPS 需啟動時加 <code>--ssl-key-file</code>、<code>--ssl-cert-file</code>，自簽憑證請開啟「信任自簽憑證」。在家連線請用區網 IP。</p>
    </div></div>
    <div class="set-sec"><div class="section-title">App 更新</div>
    <div class="card">
      <div class="row between" style="margin-bottom:12px"><div><b>目前版本 v${esc(APP_VERSION)}</b><div class="small muted">從 GitHub Releases 取得更新</div></div><button class="btn primary" id="chk" style="flex:none">檢查更新</button></div>
      <div class="switch-row" style="border:0;padding:0"><span>啟動時自動檢查</span><input type="checkbox" id="autoup" ${s.autoUpdate !== false ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--accent)"></div>
    </div></div>
    <div class="set-sec"><div class="section-title">外觀</div>
    <div class="card"><div class="seg" id="theme">
      <button data-v="system">跟隨系統</button><button data-v="light">淺色</button><button data-v="dark">深色</button></div></div></div>
    <div class="set-sec"><div class="section-title">交易成本與預設停利停損</div>
    <div class="card">
      <div class="grid2">
        <label class="field"><span>${term('手續費折數')}</span><input class="input num" id="disc" type="number" step="0.05" inputmode="decimal" value="${s.prefs.feeDiscount}"></label>
        <label class="field"><span>最低手續費</span><input class="input num" id="minfee" type="number" inputmode="numeric" value="${s.prefs.minFee}"></label>
        <label class="field"><span>預設${term('停利')} %</span><input class="input num" id="tp" type="number" inputmode="decimal" value="${s.prefs.takeProfit}"></label>
        <label class="field"><span>預設${term('停損')} %</span><input class="input num" id="sl" type="number" inputmode="decimal" value="${s.prefs.stopLoss}"></label>
      </div>
      <p class="small muted" style="margin:0">手續費 = 成交金額 × 0.1425% × 折數；賣出交易稅：股票 0.3%、ETF 0.1%</p>
    </div></div>
    <div class="set-sec"><div class="section-title">資料備份</div>
    <div class="card"><div class="grid2"><button class="btn" id="exp">匯出備份</button><button class="btn" id="imp">匯入備份</button></div>
      <p class="small muted" style="margin:10px 2px 0">所有資料只存在本機。換手機或重裝前請先匯出（含 API Key）。</p></div></div>
    </div>
    <p class="small muted" style="text-align:center;margin:20px 0">台股 AI v${esc(APP_VERSION)} · 行情來源 TWSE / TPEx / Yahoo Finance</p>`;

  const v = (id) => $('#' + id);
  const status = (cls, html) => (v('vstatus').innerHTML = html ? `<div class="status-line ${cls}">${html}</div>` : '');
  const invalidate = () => { verified = null; v('apply').disabled = true; };

  // 已套用過的網址清單（僅網址、模型、憑證設定；API Key 不記憶）
  const renderHist = () => {
    const h = store.get().aiHistory || [];
    v('hist').innerHTML = h.length ? h.map((x, i) => `<li data-i="${i}"><span class="u">${esc(x.url)}<br><span class="small muted">${esc(x.model || '')}${x.insecure ? ' · 自簽憑證' : ''}</span></span><button class="del" data-del="${i}" type="button" aria-label="刪除">✕</button></li>`).join('')
      : '<li class="muted small" style="cursor:default">尚無紀錄：驗證並套用後會自動記住網址</li>';
  };
  v('hist-btn').onclick = (e) => { e.preventDefault(); renderHist(); v('hist').hidden = !v('hist').hidden; };
  v('hist').onclick = (e) => {
    e.preventDefault();
    const del = e.target.closest('[data-del]');
    const h = store.get().aiHistory || [];
    if (del) { store.set({ aiHistory: h.filter((_, i) => i !== +del.dataset.del) }); renderHist(); return; }
    const li = e.target.closest('li[data-i]'); if (!li) return;
    const x = h[+li.dataset.i];
    v('url').value = x.url;
    v('insecure').checked = !!x.insecure;
    draft.model = x.model;
    v('hist').hidden = true;
    invalidate();
    status('info', '已帶入網址，請輸入 API Key（如需要）後按「驗證連線」');
  };

  view.querySelectorAll('[data-preset]').forEach((b) => (b.onclick = () => {
    const cur = normalizeBase(v('url').value);
    const host = (cur.match(/^https?:\/\/([^/:]+)/) || [])[1] || '192.168.1.';
    v('url').value = `http://${host}${b.dataset.preset}`;
    v('url').focus(); invalidate(); status('', '');
  }));
  ['url', 'key'].forEach((id) => (v(id).oninput = () => { invalidate(); status('', ''); }));
  v('insecure').onchange = () => { invalidate(); status('info', '連線方式已變更，請重新驗證'); };
  v('model').onchange = () => { invalidate(); status('info', '模型已變更，請重新驗證'); };
  v('nothink').onchange = () => { store.set({ ai: { ...store.get().ai, noThink: v('nothink').checked } }); toast(v('nothink').checked ? '已關閉模型思考' : '已開啟模型思考'); };
  v('maxtok').onchange = () => { store.set({ ai: { ...store.get().ai, maxTokens: +v('maxtok').value } }); toast('已儲存'); };
  v('temp').oninput = () => (v('tv').textContent = v('temp').value);
  v('eye').onclick = () => (v('key').type = v('key').type === 'password' ? 'text' : 'password');

  v('verify').onclick = async () => {
    const btn = v('verify');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> 驗證中';
    invalidate();
    try {
      status('info', '① 連線並讀取模型清單…');
      const apiKey = v('key').value.trim();
      const insecure = v('insecure').checked;
      const r = await probeModels(v('url').value, apiKey, insecure);
      if (!r.models.length) throw new Error('連線成功但沒有可用模型，請先在主機下載/載入模型');
      v('url').value = r.base;
      const prev = v('model').value;
      models = r.models;
      v('model').innerHTML = models.map((m) => `<option ${m === prev || m === draft.model ? 'selected' : ''}>${esc(m)}</option>`).join('');
      const model = v('model').value;
      status('info', `② 已找到 ${models.length} 個模型，測試 ${esc(model)} 回應中…`);
      const t = await testChat(r.base, apiKey, model, insecure);
      verified = { base: r.base, apiKey, model, insecure };
      v('apply').disabled = false;
      status('ok', `✓ 驗證成功：${esc(model)} 回應「${esc(t.reply)}」，耗時 ${(t.ms / 1000).toFixed(1)} 秒`);
    } catch (e) {
      status('err', `✕ ${esc(e.message)}`);
    } finally { btn.disabled = false; btn.textContent = '驗證連線'; }
  };

  v('apply').onclick = () => {
    if (!verified || verified.model !== v('model').value || verified.insecure !== v('insecure').checked) return status('err', '請先驗證目前的設定');
    const hist = [{ url: verified.base, model: verified.model, insecure: verified.insecure, at: Date.now() },
      ...(store.get().aiHistory || []).filter((x) => x.url !== verified.base)].slice(0, 8);
    store.set({ aiHistory: hist, ai: { baseUrl: verified.base, apiKey: verified.apiKey, model: verified.model, insecure: verified.insecure, noThink: v('nothink').checked, maxTokens: +v('maxtok').value, temperature: +v('temp').value, verifiedAt: Date.now() } });
    toast('已套用 AI 設定');
    settingsView(view);
  };
  v('clear-ai')?.addEventListener('click', () => {
    if (!confirm('清除本地 AI 設定？')) return;
    store.set({ ai: { baseUrl: '', apiKey: '', model: '', temperature: 0.2, insecure: false, verifiedAt: 0 } });
    settingsView(view);
  });
  // Temperature 不影響連線，已驗證狀態下可直接儲存
  v('temp').onchange = () => { if (store.get().ai.verifiedAt && !verified) store.set({ ai: { ...store.get().ai, temperature: +v('temp').value } }); };

  v('chk').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = '<span class="spinner"></span>';
    await checkUpdate();
    b.disabled = false; b.textContent = '檢查更新';
  };
  v('autoup').onchange = () => store.set({ autoUpdate: v('autoup').checked, skipVersion: '' });

  const th = v('theme');
  const markTheme = () => th.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === store.get().theme));
  markTheme();
  th.onclick = (e) => { const b = e.target.closest('button'); if (b) { store.set({ theme: b.dataset.v }); applyTheme(); markTheme(); } };

  const savePrefs = () => store.set({ prefs: { ...store.get().prefs, feeDiscount: +v('disc').value || 1, minFee: +v('minfee').value || 0, takeProfit: +v('tp').value, stopLoss: +v('sl').value } });
  ['disc', 'minfee', 'tp', 'sl'].forEach((id) => (v(id).onchange = () => { savePrefs(); toast('已儲存'); }));

  v('exp').onclick = async () => {
    const txt = store.exportJSON();
    try { await navigator.clipboard.writeText(txt); toast('備份已複製到剪貼簿'); } catch { /* 改顯示文字 */ }
    openSheet(`<h3>匯出備份</h3><p class="small muted">已嘗試複製到剪貼簿，也可長按全選複製，貼到記事本保存。</p><textarea class="input" readonly style="min-height:260px">${esc(txt)}</textarea>`);
  };
  v('imp').onclick = () => openSheet(`<h3>匯入備份</h3><p class="small muted">貼上先前匯出的 JSON，將覆蓋目前所有資料。</p>
    <textarea class="input" id="impt" style="min-height:220px"></textarea><button class="btn primary block" id="impgo" style="margin-top:12px">匯入</button>`,
  (sh) => ($('#impgo', sh).onclick = () => {
    try { store.importJSON($('#impt', sh).value); applyTheme(); closeSheet(); toast('匯入完成'); settingsView(view); } catch (e) { toast('匯入失敗：' + e.message); }
  }));
}
