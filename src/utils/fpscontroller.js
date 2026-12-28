// ============================================================
// FPS CONTROLLER — viết lại theo kiến trúc THREE.PointerLockControls
// (examples/jsm/controls/PointerLockControls.js) + ground movement
// kiểu Minecraft/Source.
//
// Khác biệt CỐT LÕI so với controller cũ (và là điểm ăn tiền của
// PointerLockControls): XOAY CAMERA NGAY TRONG MOUSE EVENT — không
// gom delta chờ đến frame sau. Đây chính là cách demo pointerlock
// chính chủ của three.js làm, và là cảm giác "bám tay" của nó.
//
// Movement: đúng moveForward/moveRight của PointerLockControls —
// basis lấy TRỰC TIẾP từ cột ma trận camera (không sin/cos riêng,
// không thể lệch pha với hướng nhìn dù chỉ 1 frame).
// Direct: pos += dir · speed · dt. Không accel/inertia/easing/lerp.
// ============================================================
import * as THREE from 'three';

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _right = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _wish = new THREE.Vector3();

export function createFPSController({ camera, player, collide, EYE, isUIOpen, getPose, hasPoseAnim, cam }) {
  camera.rotation.order = 'YXZ';

  // ---------------- keyboard: state only, movement only in rAF ----------------
  const keys = {};
  // ═══ TAP BUFFER (root-cause fix #2 — in-game, không cần blur) ═══
  // Khi frame dài hơn cú gõ phím (máy tải nặng: frame 100-300ms, tap 50-80ms)
  // thì keydown+keyup ĐỀU xử lý xong TRƯỚC rAF kế → update() đọc keys[k]=false
  // → cú gõ bị NUỐT TRỌN ("bấm không ăn"). tapped[] giữ lại xung bấm cho tới
  // khi update() tiêu thụ nó ít nhất MỘT frame.
  const tapped = {};
  const pressSeq = {};          // thứ tự nhấn TOÀN CỤC — không bị keyup xóa
  let seqCounter = 0;
  function setKey(code, pressed) {
    if (pressed && !keys[code]) {
      tapped[code] = true;
      pressSeq[code] = ++seqCounter;
    }
    keys[code] = pressed;
  }
  addEventListener('keydown', e => {
    if (e.defaultPrevented || isUIOpen() || e.target.closest?.('input,select,textarea')) return;
    if (e.code === 'Space' && e.target.closest?.('button')) return;
    setKey(e.code, true);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code))
      e.preventDefault();
  });
  addEventListener('keyup', e => setKey(e.code, false));
  // ═══ ROOT-CAUSE FIX: PHANTOM STUCK KEYS ═══
  // Browser KHÔNG đảm bảo giao keyup khi: mất focus giữa chừng, alt-tab,
  // OS/browser shortcut nuốt phím, chuyển tab. Bản trước đã gỡ clear-on-blur
  // (vì lỗi interval 250ms) nhưng gỡ QUÁ TAY → keyup mất = phím MA kẹt
  // `true` vĩnh viễn trong `keys`:
  //   • wish bị cộng thêm hướng ma → các phím khác "yếu/lệch chéo"
  //   • phím đối nghịch với phím ma → "chết" (bị last-wins đè)
  //   • bấm+nhả đúng phím ma → hết — chính là "random recovery"
  //   • chuột không có state nên luôn sống
  // Fix chuẩn ngành game web: NHẢ TOÀN BỘ tại các biên mà keyup có thể
  // thất lạc (blur / tab ẩn). Sau khi quay lại, phím giữ tiếp sẽ được OS
  // auto-repeat hoặc lần nhấn mới đăng ký lại — giống mọi game web khác.
  function releaseAll() {
    for (const k in keys) keys[k] = false;
    for (const k in tapped) tapped[k] = false;
  }
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  function clearKeys() { releaseAll(); }

  // ---------------- look: applied IMMEDIATELY in the event ----------------
  // (PointerLockControls.onMouseMove — rotation không đợi frame)
  let lastDX = 0, lastDY = 0;
  function addLook(dx, dy) {
    const pose = getPose();
    if (hasPoseAnim() || pose === 'sleeping') { lastDX = dx; return; }
    _euler.setFromQuaternion(camera.quaternion);
    _euler.y -= dx * 0.0022 * (cam.sens || 1);
    _euler.x -= dy * 0.0022 * (cam.sens || 1);
    _euler.x = Math.max(-1.5, Math.min(1.5, _euler.x));
    camera.quaternion.setFromEuler(_euler);
    // mirror cho phần còn lại của app (pose system, debug):
    cam.yaw = _euler.y - Math.PI;
    cam.pitch = -_euler.x;
    lastDX = dx; lastDY = dy;
  }

  // opposite keys: last-pressed wins (Minecraft)
  function axis(negA, posA, negB, posB) {
    // active = đang giữ HOẶC vừa tap trong frame (tap-buffer)
    const n = keys[negA] || keys[negB] || tapped[negA] || tapped[negB];
    const p = keys[posA] || keys[posB] || tapped[posA] || tapped[posB];
    if (n && p) {
      // last-wins so bằng pressSeq (thứ tự NHẤN toàn cục, keyup không xóa)
      const sq = k => (keys[k] || tapped[k]) ? (pressSeq[k] || 0) : -1;
      const ni = Math.max(sq(negA), sq(negB));
      const pi = Math.max(sq(posA), sq(posB));
      return pi > ni ? 1 : -1;
    }
    return p ? 1 : n ? -1 : 0;
  }
  function movementKeyHeld() {
    return keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD ||
           keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight;
  }

  let lastWishX = 0, lastWishZ = 0;

  // ---------------- per-frame movement (rotation đã ở trong event) ----------------
  function update(dt) {
    if (getPose() !== 'free' || hasPoseAnim()) return;
    // suppression khi UI mở (được phép theo rule 1.3): KHÔNG xóa state,
    // chỉ không TIÊU THỤ — đóng UI là đi tiếp đúng phím đang giữ.
    if (isUIOpen()) return;

    // basis từ MA TRẬN CAMERA hiện tại — hệt PointerLockControls:
    //   right   = cột 0 của camera.matrix
    //   forward = up × right  (luôn nằm ngang, không phụ thuộc pitch)
    camera.updateMatrix();
    _right.setFromMatrixColumn(camera.matrix, 0);
    _forward.crossVectors(camera.up, _right);

    const az = axis('KeyS', 'KeyW', 'ArrowDown', 'ArrowUp');
    const ax = axis('KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight');
    _wish.set(0, 0, 0);
    if (az) _wish.addScaledVector(_forward, az);
    if (ax) _wish.addScaledVector(_right, ax);
    if (_wish.lengthSq() > 0) {
      const speed = (keys.ShiftLeft || keys.ShiftRight) ? 4.4 : 2.8;
      _wish.normalize().multiplyScalar(speed);       // chéo chuẩn hóa
      // Keep each step smaller than the player radius so a slow frame cannot skip a closed door.
      const steps = Math.max(1, Math.ceil(speed * dt / 0.14));
      for (let i = 0; i < steps; i++) {
        player.pos.addScaledVector(_wish, dt / steps);
        collide(player.pos);
      }
    } else {
      collide(player.pos);
    }
    lastWishX = _wish.x; lastWishZ = _wish.z;
    // tap-buffer được tiêu thụ đúng 1 frame rồi xả (phím còn giữ thì keys[] lo)
    for (const k in tapped) tapped[k] = false;

    // jump / gravity
    if (keys.Space && player.grounded) { player.vy = 4.2; player.grounded = false; }
    if (!player.grounded) {
      player.vy -= 12.5 * dt;
      player.pos.y += player.vy * dt;
      if (player.pos.y <= 0) { player.pos.y = 0; player.vy = 0; player.grounded = true; }
    }

    // camera follows body (rotation đã do event sở hữu)
    camera.position.set(player.pos.x, player.pos.y + EYE, player.pos.z);
  }

  // đồng bộ camera theo cam.yaw/pitch khi pose system trả quyền (đứng dậy)
  function syncFromCam() {
    _euler.set(-cam.pitch, cam.yaw + Math.PI, 0, 'YXZ');
    camera.quaternion.setFromEuler(_euler);
  }

  return {
    keys, setKey, update, addLook, movementKeyHeld, clearKeys, syncFromCam,
    debug: () => ({ dx: lastDX, dy: lastDY, wishX: lastWishX, wishZ: lastWishZ }),
  };
}
