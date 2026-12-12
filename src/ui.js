// 共用 UI 工具
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
export const sign = (v) => (v > 0 ? '+' : '');
export function fmt(v, d = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
}
export const fmtP = (v) => (Number.isFinite(v) ? v.toLocaleString('zh-TW', { maximumFractionDigits: v >= 1000 ? 0 : 2, minimumFractionDigits: v >= 1000 ? 0 : 2 }) : '—');
export const fmtPct = (v, d = 2) => (Number.isFinite(v) ? `${sign(v)}${v.toFixed(d)}%` : '—');
export const fmtInt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('zh-TW') : '—');
export function fmtBig(v) {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e8) return (v / 1e8).toFixed(2) + ' 億';
  if (a >= 1e4) return (v / 1e4).toFixed(1) + ' 萬';
  return fmtInt(v);
}
export const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

let toastTimer;
export function toast(msg, ms = 2200, onClick = null) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  el.classList.toggle('clickable', !!onClick);
  el.onclick = onClick ? () => { el.classList.remove('show', 'clickable'); el.onclick = null; onClick(); } : null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show', 'clickable'); el.onclick = null; }, ms);
}

/* ===== Bottom sheet ===== */
let sheetClose = null;
export function openSheet(html, onMount) {
  closeSheet();
  const root = $('#sheet-root');
  root.innerHTML = `<div class="sheet-backdrop"></div><div class="sheet" role="dialog"><div class="grabber"></div>${html}</div>`;
  const sheet = $('.sheet', root);
  $('.sheet-backdrop', root).onclick = closeSheet;
  sheetClose = () => { root.innerHTML = ''; sheetClose = null; };
  onMount?.(sheet);
  return sheet;
}
export function closeSheet() { if (sheetClose) { sheetClose(); return true; } return false; }

export function setTopbar(html) { $('#topbar').innerHTML = html; }

export const ICONS = {
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3l2.2 5.3L20 9l-4.4 3.8L17 18.5 12 15.6 7 18.5l1.4-5.7L4 9l5.8-.7z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
};

/* ===== 精簡 Markdown 轉 HTML（AI 回覆用，先跳脫再轉換避免注入）===== */
export function md(src) {
  const inline = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>');
  const lines = src.replace(/\r/g, '').split('\n');
  let html = '', list = null, i = 0;
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
      closeList();
      const row = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(l);
      i += 2;
      let body = '';
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { body += `<tr>${row(lines[i]).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`; i++; }
      html += `<div class="tbl"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
      continue;
    }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { closeList(); html += `<h3>${inline(m[2])}</h3>`; }
    else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { closeList(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; }
    else if (/^\s*(---|\*\*\*)\s*$/.test(l)) { closeList(); html += '<hr style="border:0;border-top:1px solid var(--border)">'; }
    else if (l.trim()) { closeList(); html += `<p>${inline(l)}</p>`; }
    else closeList();
    i++;
  }
  closeList();
  return html;
}
