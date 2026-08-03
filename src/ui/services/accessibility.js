// ============================================================
// ACCESSIBILITY SERVICE (ADR-59) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-59: ACCESSIBILITY SERVICE ═══════════════
// Cùng khuôn với ADR-12 `applySettingsToggles`: state persist MỘT khoá + MỘT effect provider
// bật/tắt class trên #screenEl. Không app nào tự vẽ lại — CSS lo phần hiển thị.
// textScale dùng cơ chế ĐO ĐƯỢC ở pre-check (biến CSS `--tscale`), KHÔNG dùng `zoom`
// (phá hình học màn hình) và KHÔNG dựa vào font-size gốc (238 chỗ px tuyệt đối bỏ qua nó).
const A11Y_DEFAULTS = { textScale: 100, highContrast: false, bigCursor: false, focusRing: false, reduceMotion: false };
let a11yState = null;
function a11yHydrate() {
  if (a11yState) return;
  const raw = uiGet('a11yState', null);
  a11yState = { ...A11Y_DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
}
function a11yGet() { a11yHydrate(); return { ...a11yState }; }
function a11ySet(patch) {
  a11yHydrate();
  a11yState = { ...a11yState, ...patch };
  uiSet('a11yState', a11yState);
  a11yApply();
}
// Độ sáng màn hình — lọc CSS trên #screenEl (không đụng canvas 3D bên ngoài khung máy).
function applyScreenBrightness() {
  const scr = document.getElementById('screenEl');
  if (!scr) return;
  const b = Math.max(30, Math.min(100, uiGet('screenBrightness', 100)));
  scr.style.setProperty('--scr-bright', String(b / 100));
  scr.classList.toggle('dimmed', b < 100);
}
function a11yApply() {
  a11yHydrate();
  const scr = document.getElementById('screenEl');
  if (!scr) return;
  const sc = Math.max(100, Math.min(200, a11yState.textScale || 100)) / 100;
  scr.style.setProperty('--tscale', String(sc));
  scr.classList.toggle('a11y-text', sc !== 1);
  scr.classList.toggle('a11y-hc', a11yState.highContrast === true);
  scr.classList.toggle('a11y-cursor', a11yState.bigCursor === true);
  scr.classList.toggle('a11y-focus', a11yState.focusRing === true);
  // reduce motion tái dùng ĐÚNG class sẵn có của ADR-12 (không thêm cơ chế thứ hai)
  if (a11yState.reduceMotion === true) scr.classList.add('no-animations');
  else {
    const tg = uiGet('settingsToggles', null);
    if (!tg || tg.animations !== false) scr.classList.remove('no-animations');
  }
}
