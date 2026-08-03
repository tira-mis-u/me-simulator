// ============================================================
// ADR-30 CLOCK & TIME SERVICE — extracted from wm.js
// ============================================================
// ═══════════════ ADR-30: CLOCK & TIME SERVICE ═══════════════
// clockState = SOURCE OF TRUTH duy nhất (persist 'clockState'). clockFormat/clockRelative
// = formatter duy nhất mọi surface. clockNow = Date.now + offset (clockAdvance cho test).
// Date.now() thô CHỈ còn cho đo khoảng cách nội bộ (debounce/dblclick) — không hiển thị.
const CLOCK_DEFAULTS = { format24: null, locale: null, timezone: 'local', autoAdvance: true };
const CLOCK_EPOCH_FALLBACK = Date.parse('2026-07-25T10:24:00');   // mtime fallback MỘT chỗ
let clockState = null;
let clockOffset = 0;
const clockSubs = new Set();
function clockHydrate() {
  if (clockState) return;
  clockState = { ...CLOCK_DEFAULTS, ...(uiGet('clockState', null) || {}) };
}
function clockNow() { return Date.now() + clockOffset; }
// ADR-58: quy đổi mốc thời gian sang múi giờ đang chọn. 'local' ⇒ trả nguyên (hành vi ADR-30 cũ).
// Chỉ dùng CHO HIỂN THỊ (clockFormat); clockNow() vẫn là mốc thật để đo khoảng cách.
function clockShift(t) {
  clockHydrate();
  const off = tzOffsetOf(clockState.timezone);
  if (off === null) return t;
  const d = new Date(t);
  return t + (off + d.getTimezoneOffset()) * 60000;
}
function clockGet() { clockHydrate(); return { ...clockState, offset: clockOffset }; }
function clockSet(patch) {
  clockHydrate();
  clockState = { ...clockState, ...patch };
  uiSet('clockState', clockState);
  clockNotify();
}
function clockAdvance(ms) { clockOffset += ms; clockNotify(); }
function clockNotify() {
  const tc = document.getElementById('trayClock');
  if (tc) tc.innerHTML = clockTime() + '<br>' + clockDateStr();
  refreshFilesWin();   // ADR-30: format đổi → Explorer Modified re-render (surface thời gian sống)
  clockSubs.forEach(f => { try { f(clockNow()); } catch {} });
}
function clockSubscribe(fn) { clockSubs.add(fn); return () => clockSubs.delete(fn); }
// formatter DUY NHẤT — tôn trọng format24 (null = theo locale, như Windows default)
function clockFormat(t, kind = 'time') {
  clockHydrate();
  // ADR-58: `timezone` đã nằm trong CLOCK_DEFAULTS từ ADR-30 nhưng CHƯA hàm nào đọc (trường
  // chết — đo được). Nối vào ĐÚNG formatter duy nhất này để mọi surface thời gian hưởng chung,
  // không sinh formatter thứ hai. 'local' = giữ nguyên hành vi cũ tuyệt đối.
  const d = new Date(clockShift(t ?? clockNow()));
  const loc = clockState.locale || undefined;
  const h12 = clockState.format24 === null ? undefined : !clockState.format24;
  if (kind === 'time') return d.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit', hour12: h12 });
  if (kind === 'date') return d.toLocaleDateString(loc);
  if (kind === 'datetime') return d.toLocaleDateString(loc) + ' ' + d.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit', hour12: h12 });
  if (kind === 'weekday-full') return d.toLocaleDateString(loc, { weekday: 'long', month: 'long', day: 'numeric' });
  return d.toLocaleString(loc);
}
// relative-time DUY NHẤT — style giữ NGUYÊN từng chữ 5 surface cũ (UI không đổi)
function clockRelative(t, style = 'ago-short') {
  const m = (clockNow() - t) / 60000;
  if (style === 'nc') return m < 1 ? 'now' : m < 60 ? Math.round(m) + 'm' : Math.round(m / 60) + 'h';
  if (style === 'clip')
    return m < 1 ? 'Just now' : m < 60 ? Math.round(m) + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago';
  if (style === 'ago-long')
    return m < 1 ? 'Just now' : m < 60 ? Math.round(m) + ' minutes ago' : m < 1440 ? Math.round(m / 60) + ' hours ago' : Math.round(m / 1440) + ' days ago';
  if (style === 'home')
    return m < 2 ? 'Just now' : m < 60 ? Math.round(m) + ' minutes ago' : m < 1440 ? Math.round(m / 60) + ' hours ago' : Math.round(m / 1440) + ' days ago';
  return m < 2 ? 'Just now' : m < 60 ? Math.round(m) + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago';
}
// GIỮ TÊN cũ (tray + interval call-site nguyên vẹn)
function clockTime() { return clockFormat(null, 'time'); }
function clockDateStr() { return clockFormat(null, 'date'); }

// ═══ PASS3 P3: ALT+TAB — giữ Alt + Tab chuyển cửa sổ, thả Alt = commit ═══
let altTabEl = null, altTabIdx = 0, altTabList = [];
// ADR-31 bug 9: Windows xếp Alt+Tab theo MRU (cửa sổ vừa dùng gần nhất đứng
// thứ 2), KHÔNG theo thứ tự tạo cửa sổ. mruOrder cập nhật tại focusWin.
let mruOrder = [];            // [mới nhất → cũ nhất]
function mruTouch(id) {
  const i = mruOrder.indexOf(id);
  if (i >= 0) mruOrder.splice(i, 1);
  mruOrder.unshift(id);
}
function altTabOrder() {
  // AUDIT-FIX (bug C): cửa sổ đang trong animation đóng không nằm trong switcher
  // ADR-34: Alt+Tab chỉ liệt kê cửa sổ của desktop HIỆN HÀNH (Windows 11 default)
  const alive = id => windows.has(id) && !windows.get(id)._closing && vdeskOnCur(id);
  const live = [...windows.keys()].filter(alive);
  const ordered = mruOrder.filter(alive);
  for (const id of live) if (!ordered.includes(id)) ordered.push(id);
  return ordered;
}
function openAltTab() {
  altTabList = altTabOrder();
  if (altTabList.length < 1) return;
  const wrap = document.createElement('div');
  wrap.className = 'alttab-wrap';
  wrap.innerHTML = `<div class="alttab">${altTabList.map((id, i) => {
    const rec = windows.get(id);
    const wr = rec.el.getBoundingClientRect();
    return `<div class="alttab-card ${i === altTabIdx ? 'sel' : ''}" data-ati="${i}">
      <div class="alttab-thumb" data-thumb="${id}"></div>
      <div class="alttab-label">${appIcon(appOfWin(id), 14)} ${winTitleOf(id)}</div>
    </div>`;
  }).join('')}</div>`;
  document.getElementById('screenEl').appendChild(wrap);
  // thumbnail = DOM clone thật (như taskbar preview)
  wrap.querySelectorAll('[data-thumb]').forEach(t => {
    const rec = windows.get(t.dataset.thumb);
    const wr = rec.el.getBoundingClientRect();
    if (!rec.minimized && wr.width > 0) {
      const clone = rec.el.cloneNode(true);
      clone.classList.remove('inactive');
      clone.style.cssText = `position:absolute;left:0;top:0;width:${wr.width}px;height:${wr.height}px;`
        + `transform:scale(${Math.min(168 / wr.width, 94 / wr.height)});transform-origin:0 0;pointer-events:none;box-shadow:none;`;
      t.appendChild(clone);
    } else {
      t.innerHTML = `<div class="tbp-min">${appIcon(t.dataset.thumb, 28)}</div>`;
    }
  });
  requestAnimationFrame(() => wrap.classList.add('open'));
  altTabEl = wrap;
}
function altTabStep(dir) {
  if (!altTabEl) return;
  altTabIdx = (altTabIdx + dir + altTabList.length) % altTabList.length;
  altTabEl.querySelectorAll('.alttab-card').forEach((c, i) => c.classList.toggle('sel', i === altTabIdx));
}
function commitAltTab() {
  if (!altTabEl) return;
  const id = altTabList[altTabIdx];
  altTabEl.classList.remove('open');
  const x = altTabEl; altTabEl = null;
  setTimeout(() => x.remove(), 130);
  restoreWin(id);          // ADR-3: lifecycle chung
  altTabIdx = 0;
}
// ADR-31: qua registry, system:true → Alt+Tab hoạt động cả khi con trỏ trong
// textbox (bug 7) nhưng KHÔNG xuyên lock screen (invariant 4).
shortcutRegister({
  id: 'wm.altTab', scope: 'shell', key: ['Alt+Tab', 'Alt+Shift+Tab'], system: true,
  run: e => {
    if (!altTabEl) { altTabIdx = altTabOrder().length > 1 ? 1 : 0; openAltTab(); }
    else altTabStep(e.shiftKey ? -1 : 1);
  },
});
shortcutRegister({
  id: 'wm.altF4', scope: 'shell', key: 'Alt+F4', system: true,
  run: () => { if (focusedWinId) { audio.click(); closeWin(focusedWinId); } },
});
addEventListener('keyup', e => {
  if (e.key === 'Alt' && altTabEl) { e.preventDefault(); commitAltTab(); }
});
// ADR-31 bug 10: mất focus giữa lúc giữ Alt → keyup Alt KHÔNG BAO GIỜ tới.
// Trước đây switcher kẹt trên màn hình. Giờ release-all đóng nó như Windows.
inputOnReleaseAll(() => { if (altTabEl) commitAltTab(); });

// ═══════════ ADR-34: TASK VIEW SURFACE (Win+Tab / nút taskbar) ═══════════
