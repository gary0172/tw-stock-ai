// 深淺主題：跟隨系統 / 淺色 / 深色
import { store } from './store.js';

const mq = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set();

export function currentTheme() {
  const t = store.get().theme;
  return t === 'system' ? (mq.matches ? 'dark' : 'light') : t;
}

export function applyTheme() {
  const t = currentTheme();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').content = t === 'dark' ? '#0b0d11' : '#f4f5f7';
  listeners.forEach((fn) => fn(t));
}

export const onThemeChange = (fn) => listeners.add(fn);
mq.addEventListener('change', () => store.get().theme === 'system' && applyTheme());
