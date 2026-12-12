// 背景 AI 任務管理：任務與頁面生命週期脫鉤，切頁、進個股都不會中斷
// 頁面只「訂閱」任務狀態；離開頁面時取消訂閱，任務本身繼續執行
import { toast } from './ui.js';
import { NativeBridge, isNative } from './native.js';

/* ===== 背景保持：分析期間啟動前景服務、螢幕常亮；全部完成後關閉 ===== */
async function keepAlive(on, label) {
  if (!isNative) return;
  try {
    if (on) {
      if (!localStorage.getItem('twsa:notifAsked')) { localStorage.setItem('twsa:notifAsked', '1'); await NativeBridge.requestNotificationPermission(); }
      await NativeBridge.startKeepAlive({ text: `${label} 進行中…鎖定螢幕也會繼續` });
      await NativeBridge.keepScreenOn({ on: true });
    } else {
      await NativeBridge.stopKeepAlive();
      await NativeBridge.keepScreenOn({ on: false });
    }
  } catch { /* 舊版原生層沒有這些方法時略過 */ }
}

const SAVE_KEY = 'twsa:tasks';
const tasks = new Map(); // key -> {key, label, status: running|done|error, progress:{text,pct}, result, error, at, route, seen}
const subs = new Set();

// 啟動時載入上次完成的結果（App 重開仍可查看）
try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
  for (const [k, t] of Object.entries(saved)) tasks.set(k, { ...t, seen: true });
} catch { /* 忽略 */ }

function persist() {
  const done = {};
  for (const [k, t] of tasks) if (t.status === 'done') done[k] = { key: k, label: t.label, status: 'done', result: t.result, at: t.at, route: t.route };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(done)); } catch { /* 容量不足時略過 */ }
}

function emit(key) {
  subs.forEach((fn) => { try { fn(key, tasks.get(key)); } catch { /* 單一訂閱者錯誤不影響其他 */ } });
  updateBadge();
}

export const getTask = (key) => tasks.get(key);
export const isRunning = (key) => tasks.get(key)?.status === 'running';
export const anyRunning = () => [...tasks.values()].some((t) => t.status === 'running');

export function subscribe(fn) {
  subs.add(fn);
  return { destroy: () => subs.delete(fn) };
}

export function markSeen(key) {
  const t = tasks.get(key);
  if (t && !t.seen) { t.seen = true; updateBadge(); }
}

/**
 * 啟動背景任務；同一 key 執行中則直接回傳現有任務
 * @param {string} key 任務識別（buy / sell / stock:2330）
 * @param {object} opt {label, route（完成後點通知前往的頁面）}
 * @param {(progress:(text,pct)=>void)=>Promise<any>} fn 實際工作
 */
export function runTask(key, { label, route }, fn) {
  if (isRunning(key)) return tasks.get(key);
  const prev = tasks.get(key)?.status === 'done' ? tasks.get(key) : null; // 中止時恢復上次結果
  // ctl：交給工作函式的中止控制；aborted 為 true 時工作應盡快結束
  const ctl = { aborted: false, ids: new Set(), cancelers: new Set() };
  const t = { key, label, route, status: 'running', progress: { text: '準備中…', pct: 2 }, result: null, error: null, at: Date.now(), seen: false, ctl, prev };
  tasks.set(key, t);
  emit(key);
  keepAlive(true, label);
  const progress = (text, pct) => { if (ctl.aborted) return; t.progress = { text, pct: pct ?? t.progress.pct }; emit(key); };
  fn(progress, ctl).then((result) => {
    if (ctl.aborted) return;
    Object.assign(t, { status: 'done', result, at: Date.now(), prev: null });
    persist();
    notify(t, `${label} 已完成`);
  }).catch((e) => {
    if (ctl.aborted) return;
    Object.assign(t, { status: 'error', error: e?.message || String(e), at: Date.now() });
    notify(t, `${label} 失敗：${t.error}`);
  }).finally(() => {
    if (ctl.aborted) return;
    emit(key);
    if (!anyRunning()) keepAlive(false);
  });
  return t;
}

// 清除任務結果（記憶體與已儲存的結果都移除）；執行中的任務不處理
export function clearTask(key) {
  if (isRunning(key)) return;
  tasks.delete(key);
  persist();
  emit(key);
}

// 中止任務：斷開進行中的 AI 連線（伺服器也會停止生成），畫面恢復上次結果
export function cancelTask(key) {
  const t = tasks.get(key);
  if (!t || t.status !== 'running') return;
  t.ctl.aborted = true;
  t.ctl.cancelers.forEach((fn) => { try { fn(); } catch { /* 忽略 */ } });
  if (t.prev) tasks.set(key, { ...t.prev, cancelledAt: Date.now() });
  else tasks.set(key, { key, label: t.label, route: t.route, status: 'cancelled', at: Date.now(), seen: true });
  emit(key);
  if (!anyRunning()) keepAlive(false);
}

// 使用者不在該頁時，跳出可點擊的通知
function notify(t, msg) {
  // App 在背景（鎖螢幕或切到別的 App）：用系統通知，點擊直接開啟結果頁
  if (isNative && document.hidden) {
    NativeBridge.notifyDone({ title: msg, text: '點此查看結果', route: t.route }).catch(() => {});
    return;
  }
  const onPage = t.route && location.hash.startsWith(t.route);
  if (onPage) { t.seen = true; return; }
  toast(`${msg}　點此查看`, 6000, t.route ? () => { location.hash = t.route; } : null);
}

// 底部「AI 顧問」分頁：執行中顯示轉圈點，完成未讀顯示紅點
export function updateBadge() {
  const a = document.querySelector('#tabbar a[data-tab="advisor"]');
  if (!a) return;
  const vals = [...tasks.values()];
  a.classList.toggle('busy', vals.some((t) => t.status === 'running'));
  a.classList.toggle('unread', !vals.some((t) => t.status === 'running') && vals.some((t) => t.status !== 'running' && !t.seen));
}
