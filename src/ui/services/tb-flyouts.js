// ============================================================
// TASKBAR FLYOUTS: Calendar, Alt+Tab, Task View (ADR-34/57/58) — extracted
// ============================================================
function renderCalFlyout() {
  if (!calFlyoutEl) return;
  const now = new Date();
  const { y, mo } = calView;
  const firstDow = (new Date(y, mo, 1).getDay() + 6) % 7;   // Mon=0
  const daysInMonth = new Date(y, mo + 1, 0).getDate();
  const monthName = new Date(y, mo, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const isThisMonth = y === now.getFullYear() && mo === now.getMonth();
  let cells = '';
  // đuôi tháng trước (mờ) như Win11
  const prevDays = new Date(y, mo, 0).getDate();
  for (let i = 0; i < firstDow; i++) cells += `<div class="cal-d dim">${prevDays - firstDow + 1 + i}</div>`;
  for (let d = 1; d <= daysInMonth; d++)
    cells += `<div class="cal-d ${isThisMonth && d === now.getDate() ? 'today' : ''}">${d}</div>`;
  let next = 1;
  while ((firstDow + daysInMonth + next - 1) % 7 !== 0) cells += `<div class="cal-d dim">${next++}</div>`;
  // ═══ ADR-18: NC panel — đọc ncHistory (source of truth), group theo nguồn, DND ═══
  const notifs = ncGet();
  const relT = t => clockRelative(t, 'nc');   // ADR-30: engine duy nhất
  // grouping theo title (= nguồn), giữ thứ tự xuất hiện
  const groups = [];
  for (const n of notifs) {
    let g = groups.find(x => x.title === n.title);
    if (!g) { g = { title: n.title, icon: n.icon, items: [] }; groups.push(g); }
    g.items.push(n);
  }
  calFlyoutEl.innerHTML = `
    <div class="nc-panel">
      <div class="nc-head"><span>Notifications</span>
        <button class="nc-dnd ${ncDnd ? 'on' : ''}" id="ncDndBtn" title="${ncDnd ? 'Do not disturb: on' : 'Do not disturb: off'}">${fi('moon', 12)}</button>
        ${notifs.length ? `<button class="nc-clear" id="ncClear">Clear all</button>` : ''}</div>
      ${notifs.length ? groups.map(g => `
        <div class="nc-group">
          <div class="nc-gh">${g.icon || ''} <b>${esc(g.title)}</b> <span class="nc-gcount">${g.items.length > 1 ? g.items.length : ''}</span></div>
          ${g.items.map(n => `
          <div class="nc-item" data-ni="${n.id}">
            <div class="nc-body"><div>${esc(n.body)}</div>
              ${(NC_ACTIONS[n.title] || []).length ? `<div class="nc-acts">${NC_ACTIONS[n.title].map((a, ai) => `<button class="nc-act" data-na="${n.id}:${ai}">${esc(a.label)}</button>`).join('')}</div>` : ''}</div>
            <span class="nc-time">${relT(n.t)}</span>
            <button class="nc-x" data-nx="${n.id}">${fi('close', 10)}</button>
          </div>`).join('')}
        </div>`).join('')
      : `<div class="nc-empty">${ncDnd ? 'Do not disturb is on' : 'No new notifications'}</div>`}
    </div>
    <div class="cal-head">${now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
    <div class="cal-nav">
      <span class="cal-month">${monthName}</span>
      <button class="cal-btn" id="calUp">${fi('chevU', 12)}</button>
      <button class="cal-btn" id="calDn">${fi('chevD', 12)}</button>
    </div>
    <div class="cal-grid">
      ${['Mo','Tu','We','Th','Fr','Sa','Su'].map(d2 => `<div class="cal-dow">${d2}</div>`).join('')}
      ${cells}
    </div>`;
  // ADR-18: clear thao tác ncHistory (store.notifications = producer, không đụng)
  const ncClear = calFlyoutEl.querySelector('#ncClear');
  if (ncClear) ncClear.onclick = e => {
    e.stopPropagation(); audio.click();
    ncHistory = []; ncPersist();
    renderCalFlyout();
  };
  calFlyoutEl.querySelector('#ncDndBtn').onclick = e => {
    e.stopPropagation(); audio.click();
    ncDnd = !ncDnd; uiSet('ncDnd', ncDnd);
    renderCalFlyout();
  };
  calFlyoutEl.querySelectorAll('[data-nx]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    ncHistory = ncGet().filter(n => n.id !== b.dataset.nx);
    ncPersist();
    renderCalFlyout();
  });
  calFlyoutEl.querySelectorAll('[data-na]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    const [id, ai] = b.dataset.na.split(':');
    const n = ncGet().find(x => x.id === id);
    if (n) { (NC_ACTIONS[n.title] || [])[+ai]?.run(); closeCalFlyout(); }
  });
  calFlyoutEl.querySelector('#calUp').onclick = e => {
    e.stopPropagation();
    calView.mo--; if (calView.mo < 0) { calView.mo = 11; calView.y--; }
    renderCalFlyout();
  };
  calFlyoutEl.querySelector('#calDn').onclick = e => {
    e.stopPropagation();
    calView.mo++; if (calView.mo > 11) { calView.mo = 0; calView.y++; }
    renderCalFlyout();
  };
}

// ============================================================
// SNAP LAYOUTS (Windows 11) — flyout trên nút maximize
// 4 layout nhóm chuẩn của Win11 @16:9: 1/2+1/2, 2/3+1/3, 3 cột, 1/2 + 2 quarter
// Zone = fraction của work area (màn trừ taskbar 48px).
// ============================================================
let snapTimer = null, snapHideTimer = null, snapFlyoutEl = null;
const SNAP_LAYOUTS = [
  // mỗi layout: mảng zone {x,y,w,h} theo fraction work-area; zone được click sẽ nhận cửa sổ
  [{ x: 0, y: 0, w: .5, h: 1 }, { x: .5, y: 0, w: .5, h: 1 }],
  [{ x: 0, y: 0, w: 2 / 3, h: 1 }, { x: 2 / 3, y: 0, w: 1 / 3, h: 1 }],
  [{ x: 0, y: 0, w: 1 / 3, h: 1 }, { x: 1 / 3, y: 0, w: 1 / 3, h: 1 }, { x: 2 / 3, y: 0, w: 1 / 3, h: 1 }],
  [{ x: 0, y: 0, w: .5, h: 1 }, { x: .5, y: 0, w: .5, h: .5 }, { x: .5, y: .5, w: .5, h: .5 }],
  // lưới 2×2 — layout thứ tư của Windows 11 Snap Layouts
  [{ x: 0, y: 0, w: .5, h: .5 }, { x: .5, y: 0, w: .5, h: .5 },
   { x: 0, y: .5, w: .5, h: .5 }, { x: .5, y: .5, w: .5, h: .5 }],
];
function workArea() {
  const sb = document.getElementById('screenEl').getBoundingClientRect();
  return { w: sb.width, h: sb.height - 48 };   // trừ taskbar
}
function snapWindowTo(rec, zone, { assist = true } = {}) {
  const wa = workArea();
  const el = rec.el;
  rec.maximized = false;
  rec._snapZone = { ...zone };     // nhớ vùng đang snap để Win+↑/↓ chia tiếp thành góc phần tư
  el.classList.remove('max');
  el.style.left = (zone.x * wa.w) + 'px';
  el.style.top = (zone.y * wa.h) + 'px';
  el.style.width = (zone.w * wa.w) + 'px';
  el.style.height = (zone.h * wa.h) + 'px';
  el.style.right = 'auto'; el.style.bottom = 'auto';
  el.classList.add('snapping');
  setTimeout(() => el.classList.remove('snapping'), 220);
  // PASS3: SNAP ASSIST — sau snap nửa màn, nửa kia hiện chooser (không áp cho snap GÓC)
  if (assist && zone.h === 1 && zone.w === 0.5) {
    const id = [...windows.entries()].find(([, w]) => w === rec)?.[0];
    if (id) setTimeout(() => showSnapAssist(id, zone), 240);
  }
}
// P4: snap preview mờ khi kéo cửa sổ chạm mép
let snapPrevEl = null;
function showSnapPreview(zone) {
  hideSnapPreview();
  if (!zone) return;
  const wa = workArea();
  const p = document.createElement('div');
  p.className = 'snap-preview';
  const rect = zone === 'top' ? { l: 0, t: 0, w: wa.w, h: wa.h }
    : zone === 'left' ? { l: 0, t: 0, w: wa.w / 2, h: wa.h }
    : { l: wa.w / 2, t: 0, w: wa.w / 2, h: wa.h };
  p.style.cssText = `left:${rect.l}px;top:${rect.t}px;width:${rect.w}px;height:${rect.h}px`;
  document.getElementById('screenEl').appendChild(p);
  requestAnimationFrame(() => p.classList.add('open'));
  snapPrevEl = p;
}
function hideSnapPreview() {
  if (snapPrevEl) { snapPrevEl.remove(); snapPrevEl = null; }
}
function hideSnapFlyout() {
  clearTimeout(snapTimer); clearTimeout(snapHideTimer);
  if (snapFlyoutEl?.__snapKey) { snapFlyoutEl.__snapKey(); snapFlyoutEl.__snapKey = null; }   // ADR-46: gỡ raw key
  if (snapFlyoutEl) { snapFlyoutEl.remove(); snapFlyoutEl = null; }
}
function scheduleSnapHide() {
  clearTimeout(snapHideTimer);
  snapHideTimer = setTimeout(() => hideSnapFlyout(), 350);
}
function showSnapFlyout(anchorBtn, id, rec, setMax) {
  hideSnapFlyout();
  const fly = document.createElement('div');
  fly.className = 'snap-flyout';
  fly.innerHTML = SNAP_LAYOUTS.map((layout, li) => `
    <div class="snap-layout" data-li="${li}">
      ${layout.map((z, zi) => `<div class="snap-zone" data-li="${li}" data-zi="${zi}"
        style="left:${z.x * 100}%;top:${z.y * 100}%;width:${z.w * 100}%;height:${z.h * 100}%"></div>`).join('')}
    </div>`).join('');
  document.body.appendChild(fly);
  // vị trí: ngay dưới nút maximize, canh giữa (như Win11), kẹp bounds màn ảo
  const br = anchorBtn.getBoundingClientRect();
  const sb = document.getElementById('screenEl').getBoundingClientRect();
  const fr = fly.getBoundingClientRect();
  let L = br.left + br.width / 2 - fr.width / 2;
  L = Math.max(sb.left + 6, Math.min(L, sb.right - fr.width - 6));
  fly.style.left = L + 'px';
  fly.style.top = Math.min(br.bottom + 6, sb.bottom - fr.height - 6) + 'px';
  requestAnimationFrame(() => fly.classList.add('open'));
  // giữ flyout khi chuột ở trong nó
  fly.addEventListener('mouseenter', () => clearTimeout(snapHideTimer));
  fly.addEventListener('mouseleave', scheduleSnapHide);
  // CỬA COMMIT DUY NHẤT của flyout — click và bàn phím dùng chung (ADR-46)
  const commitZone = zEl => {
    const zone = SNAP_LAYOUTS[+zEl.dataset.li][+zEl.dataset.zi];
    hideSnapFlyout();
    setMax(false);
    snapWindowTo(rec, zone);
    focusWin(id);
    wsSave(id);   // ADR-26: cửa ghi duy nhất
  };
  fly.querySelectorAll('.snap-zone').forEach(zEl => {
    zEl.onclick = e => { e.stopPropagation(); commitZone(zEl); };
  });
  // ═══ ADR-46: điều hướng BÀN PHÍM trong flyout (Win11: mũi tên chọn zone, Enter áp dụng) ═══
  // Trước đây flyout chỉ dùng được bằng chuột: không zone nào được đánh dấu, mũi tên/Enter
  // không làm gì, và Escape KHÔNG đóng được (đo được ở probe-snapnav.mjs).
  const zones = [...fly.querySelectorAll('.snap-zone')];
  let snapIdx = -1;
  const paintSel = () => zones.forEach((z, i) => z.classList.toggle('sel', i === snapIdx));
  fly.__snapKey = inputRawKey('popup', e => {
    if (!snapFlyoutEl || !fly.isConnected) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;      // để system shortcut xuyên qua (ADR-31)
    if (e.key === 'Escape') { e.preventDefault(); hideSnapFlyout(); return; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'Tab') {
      e.preventDefault(); snapIdx = (snapIdx + 1) % zones.length; paintSel(); return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault(); snapIdx = (snapIdx - 1 + zones.length) % zones.length; paintSel(); return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (snapIdx < 0) return;                            // chưa chọn zone nào ⇒ không đoán bừa
      e.preventDefault(); commitZone(zones[snapIdx]); return;
    }
  });
  snapFlyoutEl = fly;
}

// ═══════════════ ADR-26: WINDOW SESSION & RESTORE SERVICE ═══════════════
// winSession per-app {left,top,width,height,maximized} — persist 'winpos:'+id (key cũ GIỮ,
// field maximized additive; format cũ đọc null-safe). wsSave = CỬA GHI DUY NHẤT (5 input
// path cũ + keyboard snap bị sót + closeWin đều gọi đây). wsApply = hydrate khi tạo cửa sổ.
// ═══════════ ADR-57 PHASE 5: WINDOW SESSION DUAL-KEY ═══════════
// ADR-26 (frozen) từ chối re-key 'winpos:'+appId vì "phá persist cũ của user". Phase 5 TÔN
// TRỌNG lý do đó thay vì lật lại: thêm key per-instance NHƯNG instance #1 VẪN ghi key cũ.
//   đọc : 'winpos:<appId>#<n>'  →  fallback 'winpos:<appId>'  →  cascade default
//   ghi : instance #1 ghi CẢ HAI · instance #2..N chỉ ghi key per-instance
// Hệ quả: profile cũ mở đúng chỗ · hạ cấp build vẫn đọc được · KHÔNG script migration,
// KHÔNG rewrite, KHÔNG xoá dữ liệu người dùng.
function wsKeyLegacy(winId) { return 'winpos:' + appOfWin(winId); }
function wsKeyInstance(winId) { return 'winpos:' + winId; }
// instance #1 = winId không có '#' (Phase 1-7) hoặc hậu tố '#1' (từ Phase 8)
function wsIsPrimary(winId) {
  const i = String(winId).indexOf('#');
  return i < 0 || String(winId).slice(i + 1) === '1';
}
function wsSave(id) {
  const rec = windows.get(id);
  if (!rec) return;
  const el = rec.el;
  const data = {
    left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height,
    maximized: !!rec.maximized,
  };
  uiSet(wsKeyInstance(id), data);
  if (wsIsPrimary(id)) uiSet(wsKeyLegacy(id), data);   // downgrade-safe: key cũ luôn hiện hành
}
function wsGet(id) {
  const own = uiGet(wsKeyInstance(id), null);
  if (own) return own;
  return uiGet(wsKeyLegacy(id), null);                 // profile cũ / instance mới của app cũ
}
function wsApply(id, el, setMax) {
  const saved = wsGet(id);
  if (!saved) return false;
  el.style.left = saved.left; el.style.top = saved.top;
  el.style.width = saved.width; el.style.height = saved.height;
  el.style.right = 'auto'; el.style.bottom = 'auto';
  if (saved.maximized && setMax) setMax(true);   // Windows: đóng khi max → mở lại max
  return true;
}

// ============================================================
// WINDOW MANAGER
// ============================================================
// ADR-57 Phase 8: `launch` nhận CẢ appId lẫn winId, cộng `{ newInstance }`.
//   launch('notepad')                    → hành vi cũ: có cửa sổ thì restore, không thì tạo
//   launch('notepad', {newInstance:true}) → LUÔN tạo cửa sổ mới (chỉ khi APPS.multiInstance)
//   launch('notepad#2')                   → nhắm đúng một instance đang có
// Với app KHÔNG bật multiInstance, mọi đường đều thu về đúng một cửa sổ ⇒ hành vi cũ nguyên vẹn.
function launch(id, opts) {
  audio.click();
  startOpen = false;
  // ADR-14: Notepad mặc định = Untitled (Notepad Win11 thật) — session hot-exit tự resume file cũ
  persistShell();          // P10: notepadFile/filesDir/settingsPage sống qua reload
  const appId = appOfWin(id) ?? id;
  // App đã gỡ cài đặt: mọi đường mở đều báo lỗi như Windows, không dựng cửa sổ ma.
  if (APPS[appId] && !appInstalled(appId)) {
    w11Dialog({ title: 'Windows', icon: 'warning',
      body: `<b>${esc(APPS[appId].name)}</b> is not installed on this PC.`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  const wantNew = !!(opts && opts.newInstance) && !!(APPS[appId] && APPS[appId].multiInstance);
  // đích: newInstance thắng TẤT CẢ (luôn dựng cửa sổ mới); nếu không, winId chỉ đích danh →
  // chính nó; còn lại → instance MRU-newest của app.
  // BUG bắt được lúc implement: đặt `windows.has(id)` TRƯỚC `wantNew` khiến
  // launch('notepad',{newInstance:true}) trúng cửa sổ đang mở rồi đi nhánh restoreWin ⇒
  // không bao giờ có cửa sổ thứ hai (đo được: sau Ctrl+Shift+N vẫn 1 cửa sổ).
  let target = wantNew ? null : (windows.has(id) ? id : (winOfApp(appId) ?? id));
  let w = target ? windows.get(target) : undefined;
  id = target || appId;
  // AUDIT-FIX (bug C): cửa sổ đang trong animation đóng KHÔNG còn là cửa sổ sống —
  // tháo khỏi registry ngay để dựng instance mới (timer cũ đã guard bằng identity).
  if (w && w._closing) {
    // Cửa sổ CŨ đang chạy animation đóng: gỡ NGAY khỏi DOM + registry tại đây
    // (không đợi timer 160ms của nó) rồi mới dựng instance mới — nếu chỉ delete
    // khỏi Map, element cũ vẫn nằm trong #winArea và timer cũ không còn nhận ra
    // nó (guard identity) → sinh CỬA SỔ MA thứ hai (đo được: 2 File Explorer,
    // cái thứ hai không có z-index).
    clearTimeout(w._closeT); w._closeT = null;
    clearTimeout(w._minT); clearTimeout(w._openT);
    w.el.remove();
    windows.delete(id);
    winEscHandlers.delete(id);
    winIndexRemove(w.appId || id, id);   // ADR-57 Phase 1: index không được rò
    winDesk.delete(id);      // ADR-34: dọn quan hệ của instance cũ
    procExit(id);            // ADR-25: process của instance cũ chết đúng một lần
    if (focusedWinId === id) focusedWinId = null;
    w = undefined;
  }
  if (w) { restoreWin(id); return; }   // P0: một đường lifecycle duy nhất
  // ADR-57 Phase 8: cấp winId TRƯỚC mọi thứ đọc theo cửa sổ (geometry/session đọc winId).
  // Cửa sổ ĐẦU TIÊN của một app giữ winId === appId (giữ nguyên mọi khoá persist appId-keyed
  // và bất biến của Phase 1-7); từ cửa sổ thứ hai trở đi mới sinh 'appId#n'. Đây là chỗ DUY
  // NHẤT bất biến winId===appId được phá — có chủ đích, đúng một lần.
  const winId = windows.has(appId) ? (appId + '#' + (winSeq += 1, winSeq + 1)) : appId;
  const el = document.createElement('div');
  el.className = 'app-window' + (APPS[appId].dark ? ' dark' : '');
  // P10: khôi phục vị trí cửa sổ đã lưu; nếu chưa có thì cascade như Windows
  const savedPos = wsGet(winId);   // ADR-26: đọc qua service (Phase 5: dual-key)
  const scr = document.getElementById('screenEl').getBoundingClientRect();
  if (savedPos) {
    wsApply(winId, el, null);   // geometry; maximized áp sau khi setMax sẵn sàng (dưới)
  } else {
    // DEFAULT GEOMETRY riêng từng app (P2) — như Windows thật, cascade nhẹ
    const g = APPS[appId].geo || { w: 800, h: 540 };
    const n = windows.size;
    const W = Math.min(g.w, scr.width - 40), H = Math.min(g.h, scr.height - 88);
    el.style.width = W + 'px'; el.style.height = H + 'px';
    el.style.left = Math.max(8, (scr.width - W) / 2 + n * 26) + 'px';
    el.style.top = Math.max(4, (scr.height - 48 - H) / 2 + n * 22) + 'px';
    el.style.right = 'auto'; el.style.bottom = 'auto';
  }
  el.innerHTML = `
    <div class="app-title">
      ${appIcon(appId, 16)}<span>${APPS[appId].name}</span>
      <div class="cap-btns">
        <button class="cap" data-c="min" title="Minimize">${fi('minimize', 15)}</button>
        <button class="cap" data-c="max" title="Maximize">${fi('maximize', 13)}</button>
        <button class="cap close" data-c="x" title="Close">${fi('close', 15)}</button>
      </div>
    </div>
    <div class="app-body"></div>`;
  el.classList.add('opening');
  setTimeout(() => el.classList.remove('opening'), 240);
  // ADR-57 Phase 6: chỗ CHỨA state per-instance (Phase 7a-7d đã đổ Calculator/Settings/Photos/Notepad).
  const rec = { el, appId, winId, state: {}, minimized: false, maximized: false };
  windows.set(winId, rec);
  winIndexAdd(appId, winId);
  // từ đây trở xuống mọi handler của cửa sổ phải khoá theo winId, KHÔNG phải appId
  id = winId;
  // ADR-57 Phase 4: các collection của shell khoá theo winId (không phải appId).
  // Hôm nay winId === id nên giá trị không đổi; viết tường minh để Phase 8 không phải sửa lại.
  winDesk.set(winId, vdeskCur);   // ADR-34: cửa sổ mới thuộc desktop ĐANG xem (Windows)
  procSpawn(winId);               // ADR-25: process sinh tại cửa launch duy nhất
  winArea.appendChild(el);

  el.querySelector('[data-c="x"]').onclick = e => {
    e.stopPropagation(); audio.click(); closeWin(id);          // ADR-3: lifecycle chung
  };
  el.querySelector('[data-c="min"]').onclick = e => {
    e.stopPropagation(); audio.click(); minimizeWin(id);       // ADR-3: lifecycle chung
  };
  const maxBtn = el.querySelector('[data-c="max"]');
  const setMax = on => {
    rec.maximized = on;
    // Windows trượt khung cửa sổ khi phóng to/khôi phục — bật transition trong đúng lúc đổi
    el.classList.add('sizing');
    clearTimeout(el.__sizeT);
    el.__sizeT = setTimeout(() => el.classList.remove('sizing'), 240);
    el.classList.toggle('max', on);
    maxBtn.innerHTML = on ? fi('restoreDown', 13) : fi('maximize', 13);
    maxBtn.title = on ? 'Restore Down' : 'Maximize';
  };
  maxBtn.onclick = e => { e.stopPropagation(); audio.click(); hideSnapFlyout(); setMax(!rec.maximized); wsSave(id); };
  // ADR-45: Win+Z cần mở ĐÚNG flyout mà hover nút maximize đang dùng ⇒ lưu seam lại
  // (field phụ trên rec — không đổi identity model của ADR-3).
  rec._snapBtn = maxBtn; rec._setMax = setMax;
  // ADR-26: hydrate maximized (Windows: app đóng khi max → mở lại max)
  if (savedPos?.maximized) setMax(true);
  // ═══ SNAP LAYOUTS (P1) — hover nút maximize ~600ms → flyout chọn zone ═══
  maxBtn.addEventListener('mouseenter', () => {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => showSnapFlyout(maxBtn, id, rec, setMax), 600);
  });
  maxBtn.addEventListener('mouseleave', () => {
    clearTimeout(snapTimer);
    scheduleSnapHide();
  });
  // Win11: double-click titlebar = maximize/restore
  el.querySelector('.app-title').addEventListener('dblclick', e => {
    if (e.target.closest('.cap')) return;
    el.querySelector('[data-c="max"]').click();
  });
  // ADR-31: pointerdown → focusWin đã hợp nhất WM focus + DOM focus (bug 4/18)
  el.setAttribute('tabindex', '-1');
  el.addEventListener('pointerdown', () => focusWin(id));
  // ADR-55: thả file lên CỬA SỔ app ⇒ mở bằng chính app đó (Windows). Chỉ nhận khi app
  // khai báo openFile trong registry ADR-9 — không ép app không mở được file.
  ddRegisterTarget(el, {
    // Explorer không khai báo openFile (nó DUYỆT chứ không mở) nhưng thả FOLDER lên cửa sổ
    // Explorer phải điều hướng tới đó — đúng Windows. Nhận nếu app mở được file HOẶC là Explorer.
    accept: () => !!APPS[id]?.openFile || id === 'files',
    effect: 'copy',
    cls: 'dd-win-over',
    onDrop: entries => {
      focusWin(id);
      if (id === 'files') {                       // Explorer: folder → điều hướng; file → mở mặc định
        const folder = entries.find(x => x.f.type === 'folder');
        if (folder) { navTo(fsCanon(folder.dir) + '/' + folder.f.name); refreshFilesWin(); return; }
        ddOpenWith(entries, null);
        return;
      }
      ddOpenWith(entries, id);
    },
  });

  // drag by title bar (like real Windows) + P4: DRAG-TO-EDGE SNAP với preview
  const title = el.querySelector('.app-title');
  title.addEventListener('pointerdown', e => {
    if (e.target.closest('.cap') || rec.maximized) return;
    const screenR = document.getElementById('screenEl').getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const offX = e.clientX - r.left, offY = e.clientY - r.top;
    let edgeZone = null;      // 'left' | 'right' | 'top' — vùng snap đang trỏ
    const move = ev => {
      let L = ev.clientX - screenR.left - offX;
      let T = ev.clientY - screenR.top - offY;
      L = Math.max(-r.width * 0.6, Math.min(L, screenR.width - 40));
      T = Math.max(0, Math.min(T, screenR.height - 80));
      el.style.left = L + 'px'; el.style.top = T + 'px';
      el.style.right = 'auto'; el.style.bottom = 'auto';
      el.style.width = r.width + 'px'; el.style.height = r.height + 'px';
      // P4: con trỏ chạm mép màn ảo → hiện SNAP PREVIEW mờ (như Win11)
      const px = ev.clientX - screenR.left, py = ev.clientY - screenR.top;
      const z = px <= 8 ? 'left' : px >= screenR.width - 8 ? 'right' : py <= 6 ? 'top' : null;
      if (z !== edgeZone) { edgeZone = z; showSnapPreview(z); }
    };
    const up = ev => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      inputRelease(capTok);                 // ADR-31
      hideSnapPreview();
      if (edgeZone) {
        // thả tại mép → snap thật: left/right = 1/2, top = maximize (Win11)
        if (edgeZone === 'top') { setMax(true); }
        else snapWindowTo(rec, edgeZone === 'left'
          ? { x: 0, y: 0, w: .5, h: 1 } : { x: .5, y: 0, w: .5, h: 1 });
        focusWin(id);
      }
      wsSave(id);   // ADR-26
    };
    // ADR-31 bug 14: capture độc quyền + tự huỷ khi pointercancel/blur — trước đây
    // mất pointerup (đổi tab giữa lúc kéo) làm cửa sổ DÍNH chuột vĩnh viễn.
    const capTok = inputCapture({ kind: 'drag', id, onCancel: () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      hideSnapPreview(); wsSave(id);
    } });
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });

  // ═══ WINDOW EDGE RESIZE (Win11) — kéo 4 cạnh + 4 góc ═══
  ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].forEach(side => {
    const h = document.createElement('div');
    h.className = 'win-rs win-rs-' + side;
    el.appendChild(h);
    // PASS3 P3: double-click cạnh trên/dưới = maximize DỌC (Windows behavior)
    if (side === 'n' || side === 's') {
      h.addEventListener('dblclick', e => {
        e.stopPropagation();
        const wa = workArea();
        const r0 = el.getBoundingClientRect();
        const sr = document.getElementById('screenEl').getBoundingClientRect();
        el.style.top = '0px';
        el.style.height = wa.h + 'px';
        el.style.left = (r0.left - sr.left) + 'px';
        el.style.width = r0.width + 'px';
        el.style.right = 'auto'; el.style.bottom = 'auto';
        el.classList.add('snapping');
        setTimeout(() => el.classList.remove('snapping'), 220);
        wsSave(id);   // ADR-26
      });
    }
    h.addEventListener('pointerdown', e => {
      if (rec.maximized) return;
      e.stopPropagation(); e.preventDefault();
      focusWin(id);
      const r0 = el.getBoundingClientRect();
      const screenR = document.getElementById('screenEl').getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY;
      const move = ev => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        let L = r0.left - screenR.left, T = r0.top - screenR.top, W = r0.width, H = r0.height;
        if (side.includes('e')) W = Math.max(280, r0.width + dx);
        if (side.includes('s')) H = Math.max(200, r0.height + dy);
        if (side.includes('w')) { const w2 = Math.max(280, r0.width - dx); L += r0.width - w2; W = w2; }
        if (side.includes('n')) { const h2 = Math.max(200, r0.height - dy); T += r0.height - h2; H = h2; }
        el.style.left = L + 'px'; el.style.top = Math.max(0, T) + 'px';
        el.style.width = W + 'px'; el.style.height = H + 'px';
        el.style.right = 'auto'; el.style.bottom = 'auto';
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        inputRelease(rsTok);                // ADR-31
        wsSave(id);   // ADR-26
      };
      const rsTok = inputCapture({ kind: 'resize', id, onCancel: () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); wsSave(id);
      } });
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
  });

  focusWin(id);
  renderAppBody(id, el.querySelector('.app-body'));
  renderShell();
}
