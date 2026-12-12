// App 更新：讀取 GitHub 最新 Release，比對版本後下載 APK 並呼叫系統安裝
import { NativeBridge, isNative, APP_VERSION } from './native.js';
import { store } from './store.js';
import { openSheet, closeSheet, esc, md, toast, $ } from './ui.js';

const REPO = 'gary0172/tw-stock-ai';
const CHECK_KEY = 'twsa:lastUpdateCheck';

// 版本比較：v1.10 > v1.9（依數字逐段比較）
export function cmpVer(a, b) {
  const pa = String(a).replace(/^v/i, '').split('.').map(Number);
  const pb = String(b).replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

export async function fetchLatest() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (r.status === 404) throw new Error('找不到版本資訊（repo 可能設為私有，需改為公開才能在 App 內更新）');
  if (!r.ok) throw new Error(`GitHub 回應 ${r.status}`);
  const j = await r.json();
  const apk = (j.assets || []).find((a) => /\.apk$/i.test(a.name));
  return { version: j.tag_name.replace(/^v/i, ''), notes: j.body || '', url: apk?.browser_download_url, size: apk?.size, page: j.html_url };
}

// silent=true：啟動時背景檢查，沒有新版就不打擾
export async function checkUpdate({ silent = false } = {}) {
  try {
    const latest = await fetchLatest();
    localStorage.setItem(CHECK_KEY, String(Date.now()));
    if (cmpVer(latest.version, APP_VERSION) <= 0) {
      if (!silent) toast(`已是最新版本 v${APP_VERSION}`);
      return null;
    }
    if (silent && store.get().skipVersion === latest.version) return latest;
    showUpdateSheet(latest);
    return latest;
  } catch (e) {
    if (!silent) toast(`檢查更新失敗：${e.message}`);
    return null;
  }
}

// 自動檢查：冷啟動一定檢查；從背景切回 App（resume）時，距上次自動檢查超過 30 分鐘才檢查
// 手動「檢查更新」不影響自動檢查的計時
const AUTO_KEY = 'twsa:lastAutoCheck';
let autoTimer = null;
export function autoCheck({ resume = false } = {}) {
  if (!isNative || store.get().autoUpdate === false) return;
  const last = +localStorage.getItem(AUTO_KEY) || 0;
  if (resume && Date.now() - last < 30 * 60e3) return;
  if (document.querySelector('.sheet')) return; // 已有視窗開著就不打擾
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => {
    localStorage.setItem(AUTO_KEY, String(Date.now()));
    checkUpdate({ silent: true });
  }, resume ? 800 : 2500);
}

function showUpdateSheet(latest) {
  const sizeMB = latest.size ? (latest.size / 1048576).toFixed(1) + ' MB' : '';
  openSheet(`
    <h3>發現新版本 v${esc(latest.version)}</h3>
    <div class="small muted" style="margin:-8px 0 12px">目前 v${esc(APP_VERSION)}${sizeMB ? ` · 下載 ${sizeMB}` : ''}</div>
    <div class="md card" style="max-height:38vh;overflow-y:auto">${md(latest.notes || '（無更新說明）')}</div>
    <div id="up-prog"></div>
    <button class="btn primary block" id="up-go" ${latest.url ? '' : 'disabled'}>下載並安裝</button>
    <button class="btn block" id="up-skip" style="margin-top:8px;background:transparent;color:var(--muted)">略過此版本</button>`,
  (sheet) => {
    $('#up-skip', sheet).onclick = () => { store.set({ skipVersion: latest.version }); closeSheet(); };
    $('#up-go', sheet).onclick = () => install(latest, sheet);
  });
}

async function install(latest, sheet) {
  const btn = $('#up-go', sheet), prog = $('#up-prog', sheet);
  if (!isNative) { window.open(latest.page, '_blank'); return; }
  try {
    const { allowed } = await NativeBridge.canInstall();
    if (!allowed) {
      prog.innerHTML = '<div class="status-line info">請允許「台股 AI」安裝未知應用程式，返回後再按一次「下載並安裝」</div>';
      await NativeBridge.openInstallSettings();
      return;
    }
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> 下載中';
    prog.innerHTML = '<div class="progress"><i style="width:0%"></i></div>';
    const bar = prog.querySelector('i');
    const h = await NativeBridge.addListener('downloadProgress', (p) => {
      if (p.percent >= 0) { bar.style.width = p.percent + '%'; btn.innerHTML = `<span class="spinner"></span> 下載中 ${p.percent}%`; }
    });
    await NativeBridge.downloadAndInstall({ url: latest.url });
    h.remove();
    btn.disabled = false;
    btn.textContent = '重新開啟安裝程式';
    prog.innerHTML = '<div class="status-line ok">下載完成，請在系統視窗按「更新」</div>';
  } catch (e) {
    btn.disabled = false;
    btn.textContent = '重試';
    prog.innerHTML = `<div class="status-line err">${esc(e.message || e)}</div>`;
  }
}
