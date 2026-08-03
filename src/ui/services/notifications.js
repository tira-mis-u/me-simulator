// ============================================================
// NOTIFICATION CENTER (ADR-18) — extracted from taskbar section
// ============================================================
// ═══ ADR-18: NOTIFICATION CENTER MODEL — ncHistory là source of truth của subsystem ═══
// store.notifications (state.js frozen) = producer signal ring-buffer của causal room;
// NC ingest diff theo timestamp → history riêng persist + toast stack + DND + actions.
let ncHistory = null;          // [{id,icon,title,body,t,read}] cap 20 — lazy hydrate
let ncSeq = 1;
let ncLastT = 0;
let ncDnd = null;              // lazy hydrate 'ncDnd'
let notifSubscribed = false;
const NC_PRIORITY_ICONS = ['⚡'];   // xuyên DND (Mất điện — critical)
// action routing theo nguồn (title) — bảng phía NC, không đụng producer
const NC_ACTIONS = {
  'Wi-Fi': [{ label: 'Network settings', run: () => settingsGoto('network') }],
  'PC': [{ label: 'Network settings', run: () => settingsGoto('network') }],
  // ADR-37: từ thông báo in mở thẳng hàng đợi (bảng action phía NC, không đụng producer)
  'Print': [{ label: 'Open print queue', run: () => settingsGoto('printers') }],
};
function ncGet() {
  if (!ncHistory) {
    ncHistory = uiGet('notifHistory', null) || [];
    ncDnd = uiGet('ncDnd', null) || false;
    // migration: seed từ store.notifications hiện có (một lần, khi history rỗng)
    if (!ncHistory.length && store.get().notifications.length) {
      ncHistory = store.get().notifications.map(n => ({ id: 'nc' + (ncSeq++), icon: n.icon, title: n.title, body: n.body, t: n.t, read: true }));
      uiSet('notifHistory', ncHistory);
    }
    ncLastT = Math.max(0, ...store.get().notifications.map(n => n.t));
  }
  return ncHistory;
}
function ncPersist() { uiSet('notifHistory', ncGet().slice(0, 20)); }
// ═══ INGEST — điểm DUY NHẤT nhận notification mới (diff theo t: bắt đủ cả batch) ═══
function subscribeToasts() {
  if (notifSubscribed) return;
  notifSubscribed = true;
  ncGet();
  store.subscribe(() => {
    const fresh = store.get().notifications.filter(n => n.t > ncLastT);
    if (!fresh.length) return;
    ncLastT = Math.max(...fresh.map(n => n.t));
    // oldest-first để thứ tự stack/history đúng chiều thời gian
    for (const n of [...fresh].reverse()) {
      const entry = { id: 'nc' + Date.now() + '_' + (ncSeq++), icon: n.icon, title: n.title, body: n.body, t: n.t, read: false };
      ncGet().unshift(entry);
      if (ncHistory.length > 20) ncHistory.pop();
      const tgs = uiGet('settingsToggles', { notifications: true });
      const allowToast = visible && !store.get().pc.sleeping && tgs.notifications !== false &&   // ADR-29
        (!ncDnd || NC_PRIORITY_ICONS.includes(entry.icon));   // DND: chỉ priority xuyên qua
      if (allowToast) showToast(entry);
    }
    ncPersist();
    if (calFlyoutEl) renderCalFlyout();   // NC đang mở → cập nhật live
  });
}
// ═══ TOAST STACK — tối đa 3, xếp từ dưới lên, mỗi toast tự quản lifecycle ═══
function ncRestack() {
  let y = 60;
  [...document.querySelectorAll('.w11toast')].reverse().forEach(t => {
    t.style.bottom = y + 'px';
    y += t.offsetHeight + 10;
  });
}
function showToast(entry) {
  const cur = document.querySelectorAll('.w11toast');
  if (cur.length >= 3) cur[0].remove();          // đầy → bỏ toast cũ nhất (Windows)
  const t = document.createElement('div');
  t.className = 'w11toast';
  const acts = NC_ACTIONS[entry.title] || [];
  t.innerHTML = `
    <div class="toast-ico">${entry.icon || ''}</div>
    <div class="toast-body"><b>${esc(entry.title)}</b><div>${esc(entry.body)}</div>
      ${acts.length ? `<div class="toast-acts">${acts.map((a, i) => `<button class="toast-act" data-ta="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}</div>
    <button class="toast-x">${fi('close', 12)}</button>`;
  document.getElementById('screenEl').appendChild(t);
  requestAnimationFrame(() => { t.classList.add('open'); ncRestack(); });
  const kill = () => { t.classList.remove('open'); setTimeout(() => { t.remove(); ncRestack(); }, 250); };
  t.querySelector('.toast-x').onclick = e => { e.stopPropagation(); kill(); };
  t.querySelectorAll('[data-ta]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    acts[+b.dataset.ta].run();
    kill();
  });
  t.onclick = e => {
    if (e.target.closest('.toast-x') || e.target.closest('.toast-act')) return;
    kill(); if (!calFlyoutEl) toggleCalFlyout();   // click toast → mở NC (Windows)
  };
  setTimeout(kill, 5200);          // auto-dismiss ~5s như Windows
}

// ============================================================
// CALENDAR FLYOUT (P8) — surface riêng kiểu Win11, KHÔNG phải context menu:
// header ngày đầy đủ + tháng điều hướng ‹ › + today highlight + đóng khi click ngoài
// ============================================================
let calFlyoutEl = null;
let calView = null;             // {y, mo} tháng đang xem
function closeCalFlyout() {
  if (!calFlyoutEl) return;
  calFlyoutEl.classList.remove('open');
  const elx = calFlyoutEl; calFlyoutEl = null;
  setTimeout(() => elx.remove(), 160);
}
function toggleCalFlyout() {
  if (calFlyoutEl) { closeCalFlyout(); return; }
  closeCtxMenu();
  const now = new Date();
  if (!calView) calView = { y: now.getFullYear(), mo: now.getMonth() };
  calView = { y: now.getFullYear(), mo: now.getMonth() };   // mở lại luôn về tháng hiện tại (Win11)
  const fly = document.createElement('div');
  fly.className = 'cal-flyout';
  document.getElementById('screenEl').appendChild(fly);
  calFlyoutEl = fly;
  renderCalFlyout();
  requestAnimationFrame(() => fly.classList.add('open'));
}
