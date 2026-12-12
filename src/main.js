// 進入點：hash 路由、主題、Android 返回鍵
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { applyTheme, onThemeChange } from './theme.js';
import { closeSheet, $ } from './ui.js';
import { marketView } from './views/market.js';
import { stockView } from './views/stock.js';
import { renderSide } from './views/side.js';
import { portfolioView } from './views/portfolio.js';
import { advisorView } from './views/advisor.js';
import { settingsView } from './views/settings.js';
import { autoCheck } from './updater.js';
import { closeTerm } from './glossary.js';
import { updateBadge } from './tasks.js';
import { NativeBridge } from './native.js';

applyTheme();

// 每個頁面的資源（圖表、計時器）在切頁時統一釋放
let disposers = [];
const makeCtx = () => ({
  track: (obj) => { disposers.push(() => obj.destroy?.()); return obj; },
  interval: (fn, ms) => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') fn(); }, ms);
    disposers.push(() => clearInterval(id));
  },
});
function dispose() { disposers.forEach((d) => { try { d(); } catch { /* 忽略 */ } }); disposers = []; }

async function route() {
  dispose();
  closeSheet();
  closeTerm();
  const tt = document.getElementById('toast'); tt.classList.remove('show', 'clickable'); tt.onclick = null;
  const [, page = 'market', arg] = (location.hash || '#/market').split('/');
  const view = $('#view');
  view.innerHTML = '';
  window.scrollTo(0, 0);
  document.querySelectorAll('#tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === (page === 'stock' ? 'market' : page)));
  document.body.classList.toggle('hide-tabbar', page === 'stock');
  const ctx = makeCtx();
  try {
    if (page === 'stock' && arg && isSplit()) {
      // 寬螢幕：左側清單＋右側個股詳情
      const code = decodeURIComponent(arg);
      view.innerHTML = '<div class="split"><aside class="split-side" id="side"></aside><section class="split-detail" id="detail"></section></div>';
      renderSide($('#side'), code);
      await stockView($('#detail'), ctx, code);
    } else if (page === 'stock' && arg) await stockView(view, ctx, decodeURIComponent(arg));
    else if (page === 'portfolio') await portfolioView(view, ctx);
    else if (page === 'advisor') await advisorView(view, ctx, arg);
    else if (page === 'settings') settingsView(view, ctx);
    else await marketView(view, ctx);
  } catch (e) {
    view.innerHTML = `<div class="card empty">頁面載入失敗：${e.message}<br><button class="btn" onclick="location.reload()" style="margin-top:12px">重新載入</button></div>`;
  }
}

window.addEventListener('hashchange', route);

// 版面分級：旋轉螢幕或分割視窗時，跨越分割畫面門檻就重繪個股頁
const isSplit = () => window.innerWidth >= 1100;
let lastSplit = isSplit(), rsTimer;
window.addEventListener('resize', () => {
  clearTimeout(rsTimer);
  rsTimer = setTimeout(() => {
    const now = isSplit();
    if (now !== lastSplit) { lastSplit = now; if ((location.hash || '').startsWith('#/stock/')) route(); }
  }, 250);
});
// 切換主題時重繪目前頁面，讓圖表套用新配色
onThemeChange(() => route());
route();
updateBadge();
autoCheck();

// 市場頁每 30 秒刷新（App 在前景時）
setInterval(() => {
  const p = (location.hash || '#/market').split('/')[1] || 'market';
  if (p === 'market' && document.visibilityState === 'visible' && !document.querySelector('.sheet')) route();
}, 30000);

if (Capacitor.isNativePlatform()) {
  // 點「分析完成」通知開啟 App 時，跳到結果頁
  const openPendingRoute = () => NativeBridge.consumeRoute().then((r) => { if (r?.route && location.hash !== r.route) location.hash = r.route; }).catch(() => {});
  openPendingRoute();
  App.addListener('resume', () => { openPendingRoute(); autoCheck({ resume: true }); }); // 從背景切回 App
  App.addListener('backButton', () => {
    if (closeTerm() || closeSheet()) return;
    const page = (location.hash || '#/market').split('/')[1];
    if (page === 'stock') history.back();
    else if (page && page !== 'market') location.hash = '#/market';
    else App.exitApp();
  });
}
