// ============================================================
// GLOBAL INPUT WIRING (Win+L, Win+V, light-dismiss, Esc handlers)
// extracted from desktop.js — part of shell initialization
// ============================================================
// ============================================================
// FILE EXPLORER (ADR-2/7/20/35/36/37/55) — extracted from desktop.js
// Includes: Explorer, Drag&Drop, Recycle Bin, Zip, Print, Dialogs
// ============================================================
// ADR-29 + ADR-31: Win+L / Win+V qua registry (fallback Ctrl+Alt tự động, đã
// loại AltGr). system:true → chạy cả trong textbox (bug 8), không xuyên lock.
shortcutRegister({ id: 'power.lock', scope: 'shell', key: 'Win+l', system: true, run: () => powerLock() });
shortcutRegister({ id: 'clipboard.history', scope: 'shell', key: 'Win+v', system: true, run: () => toggleClipHistory() });

// ═══ UNIVERSAL LIGHT-DISMISS (Win11): click ngoài → mọi popup tự đóng ═══
addEventListener('pointerdown', e => {
  // guard: target có thể là document/window (không phải Element) → không có .closest
  const t = e.target instanceof Element ? e.target : null;
  const hit = sel => t ? t.closest(sel) : null;
  if (!hit('.w11ctx')) closeCtxMenu();
  if (!hit('.cal-flyout') && !hit('#trayClock')) closeCalFlyout();
  if (!hit('.clip-flyout')) closeClipHistory();
  if (!hit('.qs-flyout') && !hit('.tray-block')) closeQuickSettings();
  if (!hit('.snap-flyout') && !hit('[data-c="max"]')) hideSnapFlyout();
  // Start / Search: click ngoài menu VÀ ngoài nút mở → đóng
  if ((startOpen || searchOpen) &&
      !hit('#startMenu') && !hit('#tbStart') && !hit('#tbSearch')) {
    startOpen = false; searchOpen = false; renderShell();
  }
  if (!hit('#powerFlyout') && !hit('#smPower'))
    powerFly.classList.add('hidden');
}, true);
// WINDOWS: Esc đóng Start/Search/flyout (bổ sung cho light-dismiss pointerdown).
// ADR-31: qua registry scope 'popup'. Menu/dialog tự xử lý Esc riêng (scope cao hơn
// nên đã chặn trước khi tới đây). Bug 12: Esc khi có CỬA SỔ đang focus phải thuộc về
// cửa sổ, không được rơi xuống app.js để "rời màn hình" — xem shell.escGuard bên dưới.
shortcutRegister({
  id: 'popup.escClose', scope: 'popup', key: 'Escape',
  when: () => startOpen || searchOpen || calFlyoutEl || qsEl || clipHistEl || taskViewEl ||
               !powerFly.classList.contains('hidden'),
  run: () => {
    if (taskViewEl) closeTaskView();          // ADR-34
    if (startOpen || searchOpen) { startOpen = false; searchOpen = false; renderShell(); }
    if (calFlyoutEl) closeCalFlyout();
    if (qsEl) closeQuickSettings();
    if (clipHistEl) closeClipHistory();
    if (!powerFly.classList.contains('hidden')) powerFly.classList.add('hidden');
  },
});
// ADR-31 bug 12: Esc KHÔNG được đăng xuất phiên khi một cửa sổ app đang focus.
// Windows: Esc thuộc về cửa sổ đang focus (Notepad/Explorer/Calc), chỉ khi
// desktop trống mới là "rời màn hình" (hành vi game — GIỮ NGUYÊN).
shortcutRegister({
  id: 'window.escOwned', scope: 'window', key: 'Escape',
  when: () => !!(focusedWinId && windows.get(focusedWinId)),
  run: () => {
    const fn = winEscHandlers.get(focusedWinId);
    if (fn) { try { fn(); } catch (err) { console.error('[input] esc handler', err); } }
  },
});

// items: [{icon, label, shortcut, action, disabled, sep, submenu, check}]
// hoặc {iconrow: [{icon, tip, action, disabled}]} — hàng nút Cut/Copy/… trên
// cùng như menu file của Win11.
//
// WIN11 BEHAVIOR (đối chiếu Windows 11 thật):
// • hover 300ms mở submenu (SPI_MENUSHOWDELAY mặc định ~400ms nhưng menu
//   hiện đại của Explorer nhanh hơn); menu cha KHÔNG biến mất
// • SAFE TRIANGLE: rê chéo từ item cha sang submenu KHÔNG đóng submenu —
//   kiểm tra vector di chuyển hướng về phía submenu ⇒ hoãn đóng
// • Esc đóng ĐÚNG MỘT cấp (submenu hiện tại), root mới đóng cả menu
// • ←  đóng submenu và trả focus về row cha; → mở và focus item đầu
// • không bao giờ tràn ra ngoài MÀN HÌNH ẢO (#screenEl), lật trái/kéo lên
let ctxRoot = null;
// AUDIT-FIX (bug B): mọi dialog đang mở đăng ký hàm huỷ ở đây; power-off gọi hết
// để promise được resolve và raw-key handler được gỡ (không có modal mồ côi).
const dialogCancels = new Set();
function screenBounds() {
  const el = document.getElementById('screenEl');
  return el ? el.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
}
function closeCtxMenu() {
  if (!ctxRoot) return;
  document.querySelectorAll('.w11ctx').forEach(m => {
    m.classList.remove('open');
    m.style.pointerEvents = 'none';
    setTimeout(() => m.remove(), 130);
  });
  ctxRoot = null;
  // ADR-31: trả quyền bàn phím về cửa sổ đang focus / desktop
  inputSetFocus('desktop', null);
  focusTopWindow();
}
// safe-triangle state: vị trí chuột 2 mẫu gần nhất (toàn cục cho mọi menu)
let _mx = 0, _my = 0, _pmx = 0, _pmy = 0;
addEventListener('pointermove', e => { _pmx = _mx; _pmy = _my; _mx = e.clientX; _my = e.clientY; }, true);
function movingToward(rect) {
  // chuột có đang di chuyển VỀ PHÍA hình chữ nhật submenu không?
  const dx = _mx - _pmx, dy = _my - _pmy;
  if (dx === 0 && dy === 0) return false;
  const tx = _mx < rect.left ? rect.left : rect.right;   // cạnh gần nhất theo hướng đi
  const toward = (_mx < rect.left && dx > 0) || (_mx > rect.right && dx < 0);
  if (!toward) return false;
  // chiếu quỹ đạo tới cạnh submenu, kiểm tra y có rơi vào khoảng mở rộng
  const t = (tx - _mx) / dx;
  if (t < 0) return false;
  const yAt = _my + dy * t;
  return yAt > rect.top - 30 && yAt < rect.bottom + 30;
}
