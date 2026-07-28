// ============================================================
// IME WARNING — cảnh báo UniKey/EVKey (UI/UX ONLY).
// KHÔNG detect IME trực tiếp (không thể). KHÔNG đụng controller.
// Chỉ QUAN SÁT hành vi bất thường lặp lại rồi hiện toast 1 lần/phiên.
//
// Heuristic kích hoạt (tất cả phải đúng, kéo dài):
//   • người chơi ĐANG CHỦ ĐỘNG chơi (pointer lock HOẶC vừa xoay chuột)
//   • có nhiều lần "nhấn phím di chuyển" (keydown thật)
//   • nhưng tỉ lệ frame có-phím-giữ-mà-không-di-chuyển cao bất thường
//     trong cửa sổ vài giây — LẶP LẠI ≥ 2 cửa sổ
//   • chuột vẫn hoạt động (có mousemove) → loại trừ treo toàn cục
// ============================================================

let shown = false;               // once per session
let refs = null;

// observation window state
const WINDOW_S = 4;              // mỗi cửa sổ quan sát 4 giây
let winTime = 0;
let framesHeld = 0;              // frame có phím di chuyển giữ
let framesHeldNoMove = 0;        // ...mà không di chuyển
let keydownsInWin = 0;           // keydown THẬT trong cửa sổ
let mouseAliveInWin = false;     // chuột còn sống trong cửa sổ
let badWindows = 0;              // số cửa sổ bất thường LIÊN TIẾP

export function initIMEWarn(r) {
  refs = r;   // { isLocked, movementKeyHeld, getDelta, getPose }

  // đếm keydown vật lý của phím di chuyển (không đụng controller logic)
  addEventListener('keydown', e => {
    if (!e.isTrusted) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code))
      keydownsInWin++;
  }, true);
  addEventListener('mousemove', e => { if (e.isTrusted) mouseAliveInWin = true; }, true);
}

// gọi mỗi frame từ tick — chi phí O(1), không alloc
export function imeWarnFrame(dt) {
  if (shown || !refs) return;
  if (refs.getPose() !== 'free') { resetWindow(); return; }

  if (refs.movementKeyHeld()) {
    framesHeld++;
    if (refs.getDelta() < 1e-7) framesHeldNoMove++;
  }
  winTime += dt;
  if (winTime < WINDOW_S) return;

  // ---- đánh giá cửa sổ ----
  const active = refs.isLocked() || mouseAliveInWin;   // đang chơi thật
  const enoughSignal = keydownsInWin >= 6 && framesHeld >= 30;
  const badRatio = framesHeld > 0 ? framesHeldNoMove / framesHeld : 0;
  // >35% số frame giữ-phím mà đứng yên, chuột vẫn sống → bất thường
  const isBad = active && enoughSignal && badRatio > 0.35 && mouseAliveInWin;

  badWindows = isBad ? badWindows + 1 : 0;
  resetWindow();

  if (badWindows >= 2) {           // lặp lại ≥ 2 cửa sổ (~8s) mới cảnh báo
    shown = true;
    showToast();
  }
}

function resetWindow() {
  winTime = 0; framesHeld = 0; framesHeldNoMove = 0;
  keydownsInWin = 0; mouseAliveInWin = false;
}

function showToast() {
  const el = document.createElement('div');
  el.id = 'imeWarn';
  el.style.cssText =
    'position:fixed;right:16px;bottom:16px;z-index:60;max-width:360px;' +
    'background:rgba(20,26,36,.97);border:1px solid rgba(255,215,138,.4);' +
    'border-left:4px solid #ffd98a;border-radius:10px;padding:14px 16px;' +
    'font:13px/1.6 "Segoe UI",system-ui,sans-serif;color:#e8edf4;' +
    'box-shadow:0 10px 40px rgba(0,0,0,.5);pointer-events:auto';
  el.innerHTML =
    '<div style="display:flex;gap:10px;align-items:flex-start">' +
    '<i class="fa-solid fa-keyboard" style="color:#ffd98a;margin-top:2px"></i>' +
    '<div style="flex:1">' +
    '<b>Phím di chuyển đang hoạt động bất thường.</b><br>' +
    '<span style="color:#b9c6d6">Nếu bạn đang dùng bộ gõ tiếng Việt ' +
    '(<b>UniKey</b> hoặc <b>EVKey</b> ở chế độ V), nó có thể can thiệp phím WASD ' +
    '(W→ư, S→sắc, D→đ, A→â).<br><br>' +
    'Hãy chuyển UniKey/EVKey sang chế độ <b>E (English)</b> ' +
    'hoặc tạm tắt bộ gõ. Chuột không bị ảnh hưởng.</span>' +
    '</div>' +
    '<button id="imeWarnX" style="background:none;border:0;color:#8a97a8;' +
    'font-size:15px;cursor:pointer;padding:0 2px;line-height:1">✕</button>' +
    '</div>';
  document.body.appendChild(el);
  document.getElementById('imeWarnX').onclick = () => el.remove();
  // tự ẩn sau 30s nếu người chơi không đóng — không bao giờ chặn gameplay
  setTimeout(() => { if (el.parentNode) el.remove(); }, 30000);
}
