// ============================================================
// ADR-31 INPUT SERVICE + Shared DOM Refs — extracted from wm.js
// ============================================================
// ============================================================
// DESKTOP UI — Windows 11 shell with a real window manager:
// multiple concurrent windows, drag, z-order, minimize/maximize.
// Apps: Edge (real web via iframe), Explorer, Terminal, Notepad,
// Calculator, Photos, Settings, Task Manager.
// ============================================================
import { store, uiGet, uiSet, fsResolve, fsList, fsParent, fsCanon, fsIsVirtual, fsWritable, fsDisplayPath, driveInfo, fmtBytes, DISK_C_GB, DISK_D_GB } from '../core/state.js';
import * as audio from '../engine/audio.js';
import { fi, fc, ffile } from './fluent.js';

// shorthand cây fs: children của path (mảng), node folder tại path
const dirList = path => fsList(store.get().fs, path);
const withDir = (st, path, fn) => { const n = fsResolve(st.fs, path); if (n) fn(n.children, n); };

const overlay  = document.getElementById('deskOverlay');
const winArea  = document.getElementById('winArea');
const deskIcons= document.getElementById('deskIcons');
const tbCenter = document.getElementById('tbCenter');
const tbTray   = document.getElementById('tbTray');
const startMenu= document.getElementById('startMenu');
const powerFly = document.getElementById('powerFlyout');

let visible = false;

// ════════════════════════════════════════════════════════════════════════════
// ADR-31 — INPUT SERVICE
// SOURCE OF TRUTH DUY NHẤT về input của shell. Trước ADR-31: 12 listener keydown
// toàn cục rải 5 file, thắng thua theo THỨ TỰ ĐĂNG KÝ module → shortcut xuyên
// lock screen / modal / context menu, desktop nuốt phím của cửa sổ đang focus.
// Giờ: MỘT listener keydown toàn cục (inputDispatch) + bảng shortcut có priority.
//
// Đặt ở ĐẦU module (trước mọi consumer) — bài học TDZ của ADR-30.
// ════════════════════════════════════════════════════════════════════════════

// ── inputState: trạng thái phiên, KHÔNG persist (Windows cũng không lưu phím đang giữ) ──
const inputState = {
  focusOwner:   { kind: 'desktop', id: null },   // ai sở hữu bàn phím
  captureOwner: null,                            // {kind,id,onMove,onUp,onCancel} — pointer độc quyền
  keyboardLayout: { altGr: false },              // AltGr ≠ Ctrl+Alt (bug 17)
  pressedKeys:  new Set(),
  modifierState: { ctrl: false, alt: false, shift: false, meta: false },
};
const inputSubs = new Set();
// SCOPE PRIORITY — lock > modal > menu > popup > window > desktop > shell.
// Số lớn thắng. Không duplicate routing: scope cao chặn hẳn scope thấp.
const INPUT_SCOPE = { lock: 60, modal: 50, menu: 40, popup: 35, window: 30, desktop: 20, shell: 10 };

function inputGet() {
  return {
    focusOwner: { ...inputState.focusOwner },
    captureOwner: inputState.captureOwner ? { kind: inputState.captureOwner.kind, id: inputState.captureOwner.id } : null,
    keyboardLayout: { ...inputState.keyboardLayout },
    pressedKeys: [...inputState.pressedKeys],
    modifierState: { ...inputState.modifierState },
    scope: inputActiveScope(),
  };
}
function inputNotify() { const s = inputGet(); inputSubs.forEach(f => { try { f(s); } catch (e) { console.error(e); } }); }
function inputSubscribe(fn) { inputSubs.add(fn); return () => inputSubs.delete(fn); }
function inputSet(patch) {
  if (!patch) return inputGet();
  if (patch.focusOwner) inputState.focusOwner = { kind: patch.focusOwner.kind, id: patch.focusOwner.id ?? null };
  if ('keyboardLayout' in patch) Object.assign(inputState.keyboardLayout, patch.keyboardLayout);
  if ('pressedKeys' in patch) inputState.pressedKeys = new Set(patch.pressedKeys || []);
  if ('modifierState' in patch) Object.assign(inputState.modifierState, patch.modifierState);
  inputNotify();
  return inputGet();
}
// ── SCOPE HIỆN HÀNH: suy từ DOM thật (một sự thật, không cache lệch) ──
// Thứ tự phản chiếu đúng chuỗi ưu tiên Windows.
// live(el) — chỉ tin element CÒN GẮN trong DOM. Biến module (clipHistEl/qsEl/
// calFlyoutEl) có thể trỏ tới node đã bị gỡ khỏi DOM bởi đường khác → scope kẹt
// ở 'popup' và desktop mất bàn phím vĩnh viễn. Sự thật = DOM, không phải con trỏ.
function live(el) { return !!(el && el.isConnected); }
function inputActiveScope() {
  if (live(lockEl) || document.querySelector('.lock-screen')) return 'lock';
  if (document.querySelector('.w11dlg-wrap') || document.querySelector('.props-dlg')) return 'modal';
  if (document.querySelector('.w11ctx')) return 'menu';
  if (startOpen || searchOpen || live(clipHistEl) || live(qsEl) || live(calFlyoutEl) ||
      document.querySelector('.alttab-wrap') || document.querySelector('.taskview') ||   // ADR-34
      document.querySelector('.snap-flyout') ||                                          // ADR-46
      document.querySelector('.snip-overlay') ||                                         // ADR-51
      (powerFly && !powerFly.classList.contains('hidden'))) return 'popup';
  if (inputState.focusOwner.kind === 'window' && inputState.focusOwner.id && windows.has(inputState.focusOwner.id))
    return 'window';
  return 'desktop';
}
// ── FOCUS OWNER: cửa DUY NHẤT đổi chủ bàn phím ──
function inputSetFocus(kind, id = null, el = null) {
  inputState.focusOwner = { kind, id };
  // hợp nhất HAI sự thật: WM focus ⇔ DOM focus (bug 4/18)
  if (el && typeof el.focus === 'function') {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    const ae = document.activeElement;
    // không cướp focus của ô đang gõ BÊN TRONG chính cửa sổ đó
    if (!(ae && el.contains(ae) && isTextEntry(ae))) el.focus({ preventScroll: true });
  }
  inputNotify();
}
function isTextEntry(el) {
  if (!(el instanceof Element)) return false;
  const t = el.tagName;
  return t === 'INPUT' || t === 'TEXTAREA' || el.isContentEditable === true;
}
// ── POINTER CAPTURE: độc quyền, tự huỷ khi pointercancel/blur (bug 14) ──
let _capToken = 0;
function inputCapture(owner) {
  if (inputState.captureOwner) return null;            // invariant 6: độc quyền
  const token = ++_capToken;
  inputState.captureOwner = { ...owner, token };
  inputNotify();
  return token;
}
function inputRelease(token, { cancelled = false } = {}) {
  const c = inputState.captureOwner;
  if (!c) return false;
  if (token !== undefined && token !== null && c.token !== token) return false;
  inputState.captureOwner = null;
  if (cancelled && typeof c.onCancel === 'function') { try { c.onCancel(); } catch (e) { console.error(e); } }
  inputNotify();
  return true;
}
// ── SHORTCUT REGISTRY: mọi tổ hợp khai báo MỘT chỗ, phát hiện đụng độ ──
const shortcutTable = [];           // {id, scope, combo{...}, system, when, run, source}
function normCombo(str) {
  const parts = String(str).split('+').map(s => s.trim()).filter(Boolean);
  const c = { ctrl: false, alt: false, shift: false, meta: false, key: '' };
  let sawMod = null;
  for (const p of parts) {
    const l = p.toLowerCase();
    if (l === 'ctrl' || l === 'control') { c.ctrl = true; sawMod = 'Control'; }
    else if (l === 'alt') { c.alt = true; sawMod = 'Alt'; }
    else if (l === 'shift') { c.shift = true; sawMod = 'Shift'; }
    else if (l === 'win' || l === 'meta' || l === 'cmd') { c.meta = true; sawMod = 'Meta'; }
    else if (l === 'space' || p === ' ') c.key = ' ';
    else c.key = p.length === 1 ? p.toLowerCase() : p;
  }
  // combo CHỈ có modifier ("Meta" = phím Win đơn) → chính modifier đó là key
  if (!c.key && sawMod) c.key = sawMod;
  return c;
}
function comboKeyOf(e) {
  const k = e.key;
  if (!k) return '';
  return k.length === 1 ? k.toLowerCase() : k;
}
// spec: {id, key:'Win+E'|['Ctrl+Esc','Ctrl+Alt+L'], scope:'shell', system:false, when:fn, run:fn}
function shortcutRegister(spec) {
  const keys = Array.isArray(spec.key) ? spec.key : [spec.key];
  const entries = keys.map(k => ({
    id: spec.id, scope: spec.scope || 'shell', combo: normCombo(k), comboStr: k,
    system: !!spec.system, when: spec.when || null, run: spec.run,
    allowInText: spec.allowInText !== undefined ? spec.allowInText : !!spec.system,
  }));
  for (const en of entries) {
    const dup = shortcutTable.find(x => x.scope === en.scope && sameCombo(x.combo, en.combo));
    if (dup) console.warn(`[input] shortcut conflict: "${en.comboStr}" scope=${en.scope} (${dup.id} vs ${en.id})`);
    shortcutTable.push(en);
  }
  return () => { entries.forEach(en => { const i = shortcutTable.indexOf(en); if (i >= 0) shortcutTable.splice(i, 1); }); };
}
function sameCombo(a, b) {
  return a.ctrl === b.ctrl && a.alt === b.alt && a.shift === b.shift && a.meta === b.meta &&
         String(a.key).toLowerCase() === String(b.key).toLowerCase();
}
// Windows nuốt phím Win ở nhiều môi trường browser → fallback Ctrl+Alt cho shortcut Win.
// AltGr (layout EU) sinh ctrl+alt THẬT khi gõ ký tự → loại trừ, nếu không gõ AltGr sẽ khóa máy (bug 17).
function matchCombo(e, combo) {
  if (comboKeyOf(e) !== String(combo.key).toLowerCase() && comboKeyOf(e) !== combo.key) return false;
  const altGr = e.getModifierState && e.getModifierState('AltGraph');
  if (combo.meta) {
    const metaHit = e.metaKey;
    const fallbackHit = !altGr && e.ctrlKey && e.altKey;      // Ctrl+Alt thay Win, trừ AltGr
    if (!metaHit && !fallbackHit) return false;
    if (combo.shift !== e.shiftKey) return false;
    // ADR-34 (bug PRE-EXISTING, đo được trước khi implement): nhánh meta BỎ QUA
    // combo.ctrl/combo.alt ⇒ Win+Ctrl+← khớp luôn 'Win+←' (snap) và Win+Ctrl+D khớp
    // 'Win+D' (show desktop). Mọi tổ hợp Win+Ctrl+* của Virtual Desktop trở nên KHÔNG
    // thể đăng ký. Phải phân biệt Ctrl/Alt THỪA so với combo — nhưng chỉ khi đang dùng
    // phím Win THẬT; nhánh fallback Ctrl+Alt vốn tiêu thụ cả ctrl lẫn alt.
    if (metaHit) {
      if (combo.ctrl !== e.ctrlKey) return false;
      if (combo.alt !== e.altKey) return false;
    } else {
      // fallback Ctrl+Alt: ctrl+alt đã đóng vai phím Win ⇒ combo yêu cầu THÊM ctrl/alt
      // không thể biểu diễn, từ chối để không khớp nhầm.
      if (combo.ctrl || combo.alt) return false;
    }
    return true;
  }
  if (altGr && combo.ctrl && combo.alt) return false;
  return combo.ctrl === e.ctrlKey && combo.alt === e.altKey &&
         combo.shift === e.shiftKey && combo.meta === e.metaKey;
}
// ── DISPATCH: cửa DUY NHẤT phân phối shortcut theo priority ──
function shortcutDispatch(e) {
  const scope = inputActiveScope();
  const level = INPUT_SCOPE[scope] ?? 0;
  const inText = isTextEntry(e.target);
  // duyệt từ scope CAO xuống — scope cao chặn scope thấp (invariant 2)
  const cands = shortcutTable
    .filter(s => matchCombo(e, s.combo))
    .sort((a, b) => (INPUT_SCOPE[b.scope] ?? 0) - (INPUT_SCOPE[a.scope] ?? 0));
  // Trần xuyên phá của shortcut HỆ THỐNG: tới hết 'popup'. Menu/modal/lock SỞ HỮU
  // bàn phím tuyệt đối (đúng chuỗi ưu tiên Windows) — kể cả Win+E/Win+V/Ctrl+Esc.
  const SYSTEM_PIERCE_MAX = INPUT_SCOPE.popup;
  for (const s of cands) {
    const sLevel = INPUT_SCOPE[s.scope] ?? 0;
    if (sLevel < level) {
      // scope thấp hơn scope đang hoạt động: chỉ shortcut HỆ THỐNG được xuyên,
      // và chỉ khi owner hiện tại KHÔNG phải menu/modal/lock.
      if (!s.system) continue;
      if (level > SYSTEM_PIERCE_MAX) continue;      // invariant 4
    }
    // trong textbox: phím ký tự thuộc về ô nhập, chỉ system shortcut được xuyên qua.
    // Escape KHÔNG phải ký tự → luôn tới được chủ sở hữu (đóng popup/menu/dialog).
    if (inText && !s.allowInText && !s.system && s.combo.key !== 'Escape') continue;
    if (s.when && !s.when()) continue;
    e.preventDefault();
    e.stopPropagation();
    try { s.run(e); } catch (err) { console.error('[input] shortcut', s.id, err); }
    return true;
  }
  return false;
}
// ── RAW KEY HANDLERS theo scope: phím có ngữ nghĩa ngữ cảnh (F2/Delete/arrows/
// type-select) — khác shortcut tổ hợp. Chạy SAU shortcut, chỉ khi scope khớp. ──
const rawKeyHandlers = [];      // {scope, fn}
function inputRawKey(scope, fn) {
  const rec = { scope, fn };
  rawKeyHandlers.push(rec);
  return () => { const i = rawKeyHandlers.indexOf(rec); if (i >= 0) rawKeyHandlers.splice(i, 1); };
}
// ── inputDispatch: LISTENER KEYDOWN TOÀN CỤC DUY NHẤT của shell ──
// ── WIN TAP: Windows mở Start khi NHẢ phím Win mà không có phím nào khác xen vào ──
let _winDown = false, _winClean = false;
function inputDispatch(e) {
  if (e.type === 'keydown') {
    if (e.key === 'Meta') { if (!_winDown) { _winDown = true; _winClean = true; } }
    else _winClean = false;                    // có phím khác → không còn là "tap"
    inputState.pressedKeys.add(e.code || e.key);
    inputState.modifierState = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey };
    inputState.keyboardLayout.altGr = !!(e.getModifierState && e.getModifierState('AltGraph'));
    if (!visible) return false;
    if (shortcutDispatch(e)) return true;
    const scope = inputActiveScope();
    for (const h of rawKeyHandlers) {
      if (h.scope !== scope) continue;
      try { h.fn(e); } catch (err) { console.error('[input] rawkey', err); }
      if (e.defaultPrevented) return true;
    }
    return false;
  }
  if (e.type === 'keyup') {
    inputState.pressedKeys.delete(e.code || e.key);
    inputState.modifierState = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey };
    if (e.key === 'Meta') {
      const tap = _winDown && _winClean;
      _winDown = false; _winClean = false;
      // Start chỉ mở với TAP sạch, và chỉ khi shell đang sở hữu input
      if (tap && visible) {
        const sc = inputActiveScope();
        if (sc !== 'lock' && sc !== 'modal' && sc !== 'menu') {
          e.preventDefault(); toggleStartMenu(); return true;
        }
      }
    }
    return false;
  }
  return false;
}
// ── RELEASE ALL: biên mà keyup có thể thất lạc (bug 10, 15) ──
// Cùng nguyên tắc fpscontroller.js đã áp dụng cho WASD — shell trước đây thiếu.
const inputReleaseSubs = new Set();
function inputOnReleaseAll(fn) { inputReleaseSubs.add(fn); return () => inputReleaseSubs.delete(fn); }
function inputReleaseAll(reason) {
  inputState.pressedKeys.clear();
  inputState.modifierState = { ctrl: false, alt: false, shift: false, meta: false };
  if (inputState.captureOwner) inputRelease(inputState.captureOwner.token, { cancelled: true });
  inputReleaseSubs.forEach(f => { try { f(reason); } catch (e) { console.error(e); } });
  inputNotify();
}
addEventListener('keydown', inputDispatch, true);
addEventListener('keyup', inputDispatch, true);
addEventListener('blur', () => inputReleaseAll('blur'));
document.addEventListener('visibilitychange', () => { if (document.hidden) inputReleaseAll('hidden'); });
addEventListener('pointercancel', () => {
  if (inputState.captureOwner) inputRelease(inputState.captureOwner.token, { cancelled: true });
}, true);

// ═══ ADR-1v2: DESKTOP LAYOUT ENGINE (module-level, reusable API) ═══
// Metrics theo view mode — đơn vị grid độc lập DPI (suy từ screenBounds mỗi lần dựng).
const DESK_SIZES = {
  small:  { w: 60,  h: 72,  ico: 24, fs: 10 },
  medium: { w: 76,  h: 90,  ico: 34, fs: 11 },
  large:  { w: 104, h: 118, ico: 48, fs: 11.5 },
};
// Factory: MỌI code path đặt icon (saved/auto/sort/drag) đều qua instance này.
// Bất biến: một ô ≤ 1 icon. claim = deterministic column-major; nearestFree = Euclid (drag).
function makeDeskGrid(M) {
  const sb = screenBounds();
  const GX = 14, GY = 10;
  const rows = Math.max(1, Math.floor((sb.height - 58 - GY) / M.h));
  const cols = Math.max(1, Math.floor((sb.width - GX) / M.w));
  const occ = new Set();
  const key = p => p.c + ':' + p.r;
  const inB = p => p && p.c >= 0 && p.r >= 0 && p.r < rows && p.c < cols;
  return {
    rows, cols, GX, GY, M,
    px(p) { return { x: GX + p.c * M.w, y: GY + p.r * M.h }; },
    cellAt(x, y) {
      return { c: Math.max(0, Math.min(cols - 1, Math.round((x - GX) / M.w))),
               r: Math.max(0, Math.min(rows - 1, Math.round((y - GY) / M.h))) };
    },
    occupy(p) { if (inB(p)) occ.add(key(p)); },
    isFree(p) { return inB(p) && !occ.has(key(p)); },
    claim(want) {
      if (this.isFree(want)) { occ.add(key(want)); return want; }
      for (let i = 0; ; i++) {
        const p = { c: Math.floor(i / rows), r: i % rows };
        if (!occ.has(key(p))) { occ.add(key(p)); return p; }
      }
    },
    nearestFree(target) {
      if (this.isFree(target)) return target;
      let best = null, bd = Infinity;
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
        const p = { c, r };
        if (occ.has(key(p))) continue;
        const d0 = (c - target.c) ** 2 + (r - target.r) ** 2;
        if (d0 < bd) { bd = d0; best = p; }
      }
      return best || target;
    },
  };
}
// Selection = state module-level (SOURCE OF TRUTH) — sống qua mọi re-render + persist.
let deskSelection = new Set();
let deskFocusId = null;     // focus rectangle (keyboard navigation)
let deskAnchorId = null;    // anchor cho Shift+Click range
// Thả vào Recycle Bin: rbDelete() gọi renderShell() → thùng rác bị DỰNG LẠI, class animation
// đặt trên element cũ biến mất trước khi kịp chạy (đo được: dd-bin-drop = false ngay sau khi thả).
// Giữ mốc thời gian ở module state; renderShell gắn lại class cho element MỚI.
let deskBinDropAt = 0;
const BIN_DROP_MS = 420;
let _selPersistT = null;
function persistDeskSel() {
  clearTimeout(_selPersistT);
  _selPersistT = setTimeout(() => uiSet('deskSelection', [...deskSelection]), 300);
}
let deskKeyHandler = null;   // gán trong renderShell, gọi qua input service (ADR-31)
let deskTypeHandler = null;  // incremental type-select
let _typeSelBuf = '', _typeSelLast = 0;
// ADR-31: desktop keys CHỈ chạy khi desktop là focusOwner — không còn nuốt phím
// của cửa sổ đang focus / popup / modal / lock (bug 1,2,4,6).
// Đăng ký qua inputRawKey (không phải shortcut table): đây là phím THÔ có ngữ
// nghĩa theo scope (F2/Delete/Enter/arrows/type-select), không phải tổ hợp.
inputRawKey('desktop', e => {
  if (isTextEntry(e.target)) return;
  if (deskKeyHandler) deskKeyHandler(e);
  if (deskTypeHandler) deskTypeHandler(e);
});
let startOpen = false;
let searchOpen = false;
let searchQ = '';
let zTop = 10;

// ---- window manager state: id → { el, minimized, maximized } ----
const windows = new Map();
// ═══════════ ADR-57 PHASE 1: WINDOW IDENTITY (winId) ═══════════
