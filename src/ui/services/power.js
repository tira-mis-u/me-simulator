// ============================================================
// POWER MANAGEMENT SERVICE (ADR-29) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-29: POWER MANAGEMENT SERVICE ═══════════════
// powerState = store (pc.power + pc.sleeping) + locked (persist 'sessionLocked').
// Các cửa DUY NHẤT: powerSleep/powerWake/powerShutdown/powerRestart/powerLock/powerUnlock.
// Timeline shutdown/restart MỘT bản (trước lặp 3 nơi). app.js case button = tầng vật lý riêng.
let powerLocked = null;
const powerSubs = new Set();
function powerNotify() { powerSubs.forEach(f => { try { f(powerGet()); } catch {} }); }
function powerLockHydrate() { if (powerLocked === null) powerLocked = !!uiGet('sessionLocked', false); }
function powerGet() {
  powerLockHydrate();
  const s = store.get();
  return { power: s.pc.power, sleeping: !!s.pc.sleeping, locked: powerLocked, screen: store.derived().screen };
}
function powerSet(patch) {
  if ('locked' in patch) { powerLockHydrate(); powerLocked = !!patch.locked; uiSet('sessionLocked', powerLocked); }
  if ('power' in patch || 'sleeping' in patch)
    store.set(st => { if ('power' in patch) st.pc.power = patch.power; if ('sleeping' in patch) st.pc.sleeping = !!patch.sleeping; });
  powerNotify();
}
function powerSubscribe(fn) { powerSubs.add(fn); return () => powerSubs.delete(fn); }
let sleepVeilEl = null;
function powerSleep() {
  if (store.get().pc.power !== 'ON' || store.get().pc.sleeping) return false;
  startOpen = false; searchOpen = false; renderShell();
  powerSet({ sleeping: true });                    // screen → DARK qua derive (3D room đồng bộ)
  const veil = document.createElement('div');
  veil.className = 'sleep-veil';
  document.getElementById('screenEl').appendChild(veil);
  requestAnimationFrame(() => veil.classList.add('on'));
  sleepVeilEl = veil;
  const wake = e => { e.stopPropagation(); powerWake(); };
  setTimeout(() => {
    veil.addEventListener('pointerdown', wake);
    addEventListener('keydown', wake, { capture: true, once: true });
  }, 600);
  return true;
}
function powerWake() {
  if (!store.get().pc.sleeping) return false;
  powerSet({ sleeping: false });
  if (sleepVeilEl) { const v = sleepVeilEl; sleepVeilEl = null; v.classList.remove('on'); setTimeout(() => v.remove(), 400); }
  return true;
}
function powerShutdown() {                          // MỘT timeline
  powerSet({ sleeping: false, power: 'SHUTTING_DOWN' });
  setTimeout(() => { if (store.get().pc.power === 'SHUTTING_DOWN') powerSet({ power: 'OFF' }); }, 1500);
}
function powerRestart() {
  powerSet({ sleeping: false, power: 'SHUTTING_DOWN' });
  setTimeout(() => {
    powerSet({ power: 'BOOTING' });
    setTimeout(() => { if (store.get().pc.power === 'BOOTING') { powerSet({ power: 'ON' }); audio.bootBeep(); } }, 2300);
  }, 1500);
}
// ── LOCK SCREEN (Win11): màn khóa time/date → click/key → login pane → Sign in ──
let lockEl = null;
function powerLock() {
  powerLockHydrate();
  if (powerLocked && lockEl) return false;
  powerSet({ locked: true });
  startOpen = false; searchOpen = false; renderShell();
  closeCtxMenu(); closeCalFlyout(); closeQuickSettings(); closeClipHistory();
  const userName = uiGet('userName', 'user');
  const el = document.createElement('div');
  el.className = 'lock-screen';
  const paint = () => {
    const now = new Date();
    el.innerHTML = `
      <div class="lock-time">${now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</div>
      <div class="lock-date">${now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <div class="lock-login hidden">
        <div class="lock-avatar">${esc(userName[0].toUpperCase())}</div>
        <div class="lock-name">${esc(userName)}</div>
        <button class="lock-signin">Sign in</button>
      </div>`;
  };
  paint();
  document.getElementById('screenEl').appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  lockEl = el;
  const showLogin = () => {   // Windows: click/phím trên lock → trượt lên login pane
    el.querySelector('.lock-login')?.classList.remove('hidden');
    el.classList.add('login');
    el.querySelector('.lock-signin').onclick = e2 => { e2.stopPropagation(); powerUnlock(); };
  };
  el.addEventListener('pointerdown', () => { if (!el.classList.contains('login')) showLogin(); });
  // ADR-31 bug 1: lock screen SỞ HỮU input (scope 'lock' = ưu tiên cao nhất).
  // Trước đây chỉ nuốt phím ĐẦU TIÊN → Ctrl+Esc/Win+V/Ctrl+A vẫn chạy sau lưng màn khóa.
  inputSetFocus('lock', null, el);
  inputReleaseAll('lock');                 // không mang phím đang giữ vào màn khóa
  // ADR-42: ở màn đồng hồ, phím BẤT KỲ mở login pane (Windows). Khi ĐÃ ở login pane thì
  // Enter = đăng nhập — trước đây bàn phím đi vào ngõ cụt, buộc phải bấm chuột nút "Sign in".
  el.__rawKey = inputRawKey('lock', e => {
    if (!lockEl) return;
    if (!el.classList.contains('login')) { showLogin(); return; }
    if (e && (e.key === 'Enter' || e.code === 'NumpadEnter')) { e.preventDefault(); powerUnlock(); }
  });
  return true;
}
function powerUnlock() {
  if (!powerGet().locked) return false;
  powerSet({ locked: false });
  if (lockEl) {
    const el = lockEl; lockEl = null;
    el.__rawKey?.();                       // ADR-31: gỡ raw handler (không rò rỉ)
    el.classList.remove('on');
    setTimeout(() => el.remove(), 350);
  }
  inputSetFocus('desktop', null);          // ADR-31: trả quyền cho shell
  focusTopWindow();
  return true;
}
// re-show lock sau reload (Windows: boot vào lock screen) — gọi từ open()
function powerLockRestore() {
  powerLockHydrate();
  if (powerLocked && !lockEl) { powerLocked = false; powerLock(); }
}

function wireStartPower() {
  startMenu.querySelector('#smPower').onclick = () => {
    audio.click(); powerFly.classList.toggle('hidden');
    powerFly.innerHTML = `
      <button id="pfSleep">${fi('moon', 14)} Sleep</button>
      <button id="pfShut">${fi('power', 14)} Shut down</button>
      <button id="pfRestart">${fi('refresh', 14)} Restart</button>`;
    // ADR-29: cả 3 nút qua service — MỘT timeline, sleep là POWER STATE thật
    powerFly.querySelector('#pfShut').onclick = () => { powerFly.classList.add('hidden'); powerShutdown(); };
    powerFly.querySelector('#pfRestart').onclick = () => { powerFly.classList.add('hidden'); powerRestart(); };
    powerFly.querySelector('#pfSleep').onclick = () => { powerFly.classList.add('hidden'); powerSleep(); };
  };
}

// ============================================================
// APPS
// ============================================================

// ---------------- Microsoft Edge (real web) ----------------
