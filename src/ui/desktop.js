// ============================================================
// DESKTOP UI — Single unified module
// All shell, WM, apps, and services in one shared scope.
// ============================================================
import { store, uiGet, uiSet, fsResolve, fsList, fsParent, fsCanon, fsIsVirtual, fsWritable, fsDisplayPath, fsReplayTransfer, fsCloneEntry, fsLocateFile, fsFileRef, fsRevision, fsWriteContent, saveDocument, saveNewEntries, saveTransfer, driveInfo, fmtBytes, DISK_C_GB, DISK_D_GB } from '../core/state.js';
import * as audio from '../engine/audio.js';
import { fi, fc, ffile } from './fluent.js';

// ---------- HTML escape helpers (shared) ----------
function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function escT(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

﻿// ============================================================
// ADR-31 INPUT SERVICE + Shared DOM Refs — extracted from wm.js
// ============================================================
// ============================================================
// DESKTOP UI — Windows 11 shell with a real window manager:
// multiple concurrent windows, drag, z-order, minimize/maximize.
// Apps: Edge (real web via iframe), Explorer, Terminal, Notepad,
// Calculator, Photos, Settings, Task Manager.
// ============================================================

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
  if (document.querySelector('.w11dlg-wrap:not([inert]), .props-dlg')) return 'modal';
  if (document.querySelector('.w11ctx')) return 'menu';
  if (startOpen || searchOpen || live(clipHistEl) || live(qsEl) || live(calFlyoutEl) ||
      document.querySelector('.alttab-wrap') || document.querySelector('.taskview') ||   // ADR-34
      live(snapAssistEl) || document.querySelector('.snap-flyout') ||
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
    if (store.get().pc.sleeping) return false;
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


﻿// ============================================================
// ADR-57 WINDOW IDENTITY (winId) — extracted from wm.js
// ============================================================
// ═══════════ ADR-57 PHASE 1: WINDOW IDENTITY (winId) ═══════════
// Tách identity: appId (ứng dụng) ≠ winId (cửa sổ). Ở PHASE 1 ta chỉ dựng KHÁI NIỆM —
// bất biến của pha này: **winId === appId** ⇒ hành vi KHÔNG đổi một chút nào.
// `winsByApp` là INDEX DẪN XUẤT (không phải nguồn sự thật thứ hai): chỉ được mutate tại
// đúng 1 cửa tạo (launch) và 2 cửa huỷ (closeWin timer, destroyAllWindows) — cùng các cửa
// mà ADR-3/ADR-25 đã quy định.
// Cửa sổ sở hữu Esc, nhưng app BÊN TRONG cửa sổ phải được quyền dùng nó trước (đóng find bar,
// huỷ inline rename, thoát chế độ crop…). `winEscHandlers` là cửa đăng ký duy nhất: renderer gọi
// `winOnEscape(el, fn)`, fn trả true nghĩa là đã tiêu thụ Esc.
// Mốc bắt đầu phiên đăng nhập — Task Manager > Users hiển thị, đo bằng đồng hồ hệ thống.
const sessionStartedAt = Date.now();
const winEscHandlers = new Map();          // winId -> fn(): boolean
function winOnEscape(el, fn) {
  const wid = winIdOfEl(el);
  if (!wid) return;
  if (fn) winEscHandlers.set(wid, fn);
  else winEscHandlers.delete(wid);
}
const winsByApp = new Map();          // appId -> Set<winId>
let winSeq = 0;                       // dùng từ Phase 8; Phase 1 chưa sinh id mới
// appId của một winId. rec.appId là nguồn chính; prefix-strip là fallback an toàn.
function appOfWin(winId) {
  if (winId == null) return null;
  const rec = windows.get(winId);
  if (rec && rec.appId) return rec.appId;
  const i = String(winId).indexOf('#');
  return i < 0 ? String(winId) : String(winId).slice(0, i);
}
// winId "đang hoạt động" của một app: ưu tiên MRU mới nhất (Phase 1: luôn có tối đa 1).
function winOfApp(appId) {
  const set = winsByApp.get(appId);
  if (!set || !set.size) return null;
  for (const w of mruOrder) if (set.has(w)) return w;
  return [...set][0];
}
function winsOfApp(appId) {           // tất cả instance (Phase 1: 0 hoặc 1)
  const set = winsByApp.get(appId);
  return set ? [...set] : [];
}
// index maintenance — CHỈ gọi từ các cửa tạo/huỷ sẵn có
function winIndexAdd(appId, winId) {
  if (!winsByApp.has(appId)) winsByApp.set(appId, new Set());
  winsByApp.get(appId).add(winId);
}
function winIndexRemove(appId, winId) {
  const set = winsByApp.get(appId);
  if (!set) return;
  set.delete(winId);
  if (!set.size) winsByApp.delete(appId);
}

// ═══════════════ ADR-34: VIRTUAL DESKTOP SERVICE ═══════════════


﻿// ============================================================
// ADR-34 VIRTUAL DESKTOP + WM Core — extracted from wm.js
// ============================================================
// ═══════════════ ADR-34: VIRTUAL DESKTOP SERVICE ═══════════════
// Windows 11 Task View: nhiều desktop ảo, mỗi cửa sổ THUỘC VỀ đúng một desktop.
//
// MÔ HÌNH (ADDITIVE — KHÔNG đụng identity model của ADR-3):
//   `windows: Map<appId, rec>` GIỮ NGUYÊN. Quan hệ window→desktop nằm ở BẢNG PHỤ
//   `winDesk: Map<appId, deskIdx>`. Nhờ vậy ADR-3/9/25/26 KHÔNG phải mở lại:
//   không đổi key persist 'winpos:'+id (ADR-26), không đổi procTable (ADR-25),
//   không đổi cách registry phân giải appId (ADR-9). DEP-1 (multi-instance) vẫn
//   nguyên trạng — virtual desktop trực giao với số instance mỗi app.
//
// SOURCE OF TRUTH: vdesks (danh sách) + vdeskCur (chỉ số hiện hành) + winDesk (quan hệ).
// Mọi surface (taskbar · Alt+Tab · snap assist · show-desktop · Win+M · Task View)
// chỉ ĐỌC qua vdeskOf()/vdeskOnCur() — không surface nào giữ bản sao riêng.
//
// LUẬT HIỂN THỊ DUY NHẤT: visible ⇔ (cùng desktop hiện hành) && !minimized.
// vdeskSyncWin() là cửa ghi `style.display` DUY NHẤT của service này.
const VDESK_MAX = 12;
let vdesks = [{ name: 'Desktop 1' }];
let vdeskCur = 0;
const winDesk = new Map();          // appId → desktop index

function vdeskOf(id) { const d = winDesk.get(id); return Number.isInteger(d) && d >= 0 && d < vdesks.length ? d : 0; }
function vdeskOnCur(id) { return vdeskOf(id) === vdeskCur; }
function vdeskGet() { return { count: vdesks.length, current: vdeskCur, names: vdesks.map(d => d.name) }; }
function vdeskPersist() { uiSet('vdeskNames', vdesks.map(d => d.name)); }
// cửa ghi display DUY NHẤT: minimize (ADR-3) và virtual desktop là HAI lý do ẩn khác nhau
function vdeskSyncWin(id) {
  const rec = windows.get(id);
  if (!rec) return;
  rec.el.style.display = (vdeskOnCur(id) && !rec.minimized) ? 'flex' : 'none';
}
function vdeskSyncAll() { windows.forEach((_, id) => vdeskSyncWin(id)); }
function vdeskAssign(id) { if (!winDesk.has(id)) winDesk.set(id, vdeskCur); }
function vdeskSwitch(i) {
  if (!Number.isInteger(i) || i < 0 || i >= vdesks.length || i === vdeskCur) return false;
  vdeskCur = i;
  vdeskSyncAll();
  focusedWinId = null;
  focusTopWindow();          // Windows: sang desktop mới → focus cửa sổ trên cùng CỦA NÓ
  renderShell();
  return true;
}
function vdeskNew() {
  if (vdesks.length >= VDESK_MAX) return -1;
  const used = new Set(vdesks.map(d => d.name));
  let n = vdesks.length + 1;
  while (used.has('Desktop ' + n)) n++;
  vdesks.push({ name: 'Desktop ' + n });
  vdeskPersist();
  return vdesks.length - 1;
}
function vdeskRename(i, name) {
  const nm = String(name ?? '').trim();
  if (!nm || !vdesks[i]) return false;
  vdesks[i].name = nm.slice(0, 40);
  vdeskPersist(); renderShell();
  return true;
}
// Windows: đóng desktop KHÔNG đóng app — cửa sổ dồn sang desktop bên trái (đầu tiên → sang kế tiếp)
function vdeskClose(i) {
  if (vdesks.length <= 1 || !vdesks[i]) return false;
  const target = i > 0 ? i - 1 : 0;
  winDesk.forEach((d, id) => { if (d === i) winDesk.set(id, target); });
  vdesks.splice(i, 1);
  winDesk.forEach((d, id) => { if (d > i) winDesk.set(id, d - 1); });
  if (vdeskCur === i) vdeskCur = target;
  else if (vdeskCur > i) vdeskCur--;
  vdeskPersist();
  vdeskSyncAll();
  focusedWinId = null; focusTopWindow();
  renderShell();
  return true;
}
function vdeskMoveWin(id, to) {
  if (!windows.has(id) || !vdesks[to] || vdeskOf(id) === to) return false;
  winDesk.set(id, to);
  vdeskSyncAll();
  if (focusedWinId === id && to !== vdeskCur) { focusedWinId = null; focusTopWindow(); }
  renderShell();
  return true;
}
function vdeskHydrate() {
  // fault tolerance (theo pattern tbPinned): state persist hỏng KHÔNG được làm chết shell
  const raw = uiGet('vdeskNames', null);
  const names = Array.isArray(raw)
    ? raw.filter(n => typeof n === 'string' && n.trim()).slice(0, VDESK_MAX)
    : null;
  vdesks = (names && names.length) ? names.map(name => ({ name })) : [{ name: 'Desktop 1' }];
  vdeskCur = 0;              // Windows: khởi động về desktop đầu (cửa sổ không sống qua reboot)
  winDesk.clear();
}
function vdeskReset() { vdeskCur = 0; winDesk.clear(); }   // power-off: desktop LIST sống, quan hệ chết

// ═══ ADR-9: APPLICATION REGISTRY — SOURCE OF TRUTH DUY NHẤT về ứng dụng ═══
// Một app = MỘT khai báo. Mọi subsystem (desktop icons, taskbar, Start, Search,
// Explorer Open-with, file association, jump list, Task Manager, window chrome)
// chỉ ĐỌC từ đây qua id. Fields:
//   name        display name (window title, taskbar tooltip, Start, Search, Task Manager)
//   assocName   tên trong ngữ cảnh association ("Opens with", open-dialog) nếu khác name
//   deskLabel   nhãn icon desktop nếu khác name (Windows: desktop hay dùng tên ngắn)
//   icon        key fluent.js (fc)
//   geo/dark    default window geometry + dark chrome (WM đọc, không đổi)
//   exe         tên tiến trình (Terminal tasklist đã tự suffix .exe — giữ nguyên behavior)
//   keywords    từ khóa Search bổ sung ngoài name
//   exts        đuôi file mà app là DEFAULT HANDLER (fileAssoc resolve qua đây)
//   openWithTest(name)  có mặt trong menu "Open with"/open-dialog cho file này không
//   openFile(f,dir)     LAUNCHER duy nhất mở file bằng app này
//   jumpList()  provider mục Recent cho taskbar right-click
const APPS = {
  edge:    { name: 'Microsoft Edge', deskLabel: 'Edge', icon: 'edge', geo: { w: 900, h: 600 },
             exe: 'msedge', keywords: ['browser', 'web', 'internet'],
             // Windows: Edge là trình đọc PDF/ảnh SVG mặc định
             exts: ['pdf'],
             openWithTest: name => /\.(pdf|htm|html|svg)$/i.test(name),
             openFile: (f, dir) => edgeOpenPage('pdf:' + fsCanon(dir) + '/' + f.name) },
  files:   { name: 'File Explorer', deskLabel: 'Explorer', icon: 'folderOpen', geo: { w: 860, h: 560 },
             exe: 'explorer', keywords: ['folder', 'files'],
             jumpList: () => uiGet('recentDirs', []).slice(0, 5).map(d2 => ({
               icon: 'folder', label: d2.split('/').pop() || d2, action: () => { navTo(d2); launch('files'); } })) },
  terminal:{ name: 'Terminal', icon: 'terminal', dark: true, geo: { w: 740, h: 420 },
             multiInstance: true,   // ADR-57 Phase 10 (sau 7e)
             exe: 'WindowsTerminal', keywords: ['powershell', 'cmd', 'console', 'shell'],
             jumpList: () => termHist.slice(-5).reverse().map(c => ({
               icon: 'terminal', label: esc(c), action: () => {
                 launch('terminal');
                 setTimeout(() => { const inp = document.querySelector('#wtIn'); if (inp) { inp.value = c; inp.focus(); } }, 300);
               } })) },
  notepad: { name: 'Notepad', icon: 'notepad', geo: { w: 620, h: 460 },
             exe: 'notepad', keywords: ['text', 'editor'],
             exts: ['txt', 'log', 'ini'],
             // ═══ ADR-57 Phase 8: DEP-1 FIX — app đầu tiên được mở nhiều cửa sổ ═══
             // Rollback = đổi cờ này về false, KHÔNG cần revert code.
             multiInstance: true,
             openWithTest: () => true,
             openFile: (f, dir, winId) => npOpenExternal(dir, f.name, winId),
             jumpList: () => uiGet('recentFiles', []).slice(0, 5).map(r => ({
               icon: 'file', label: esc(r.name), action: () => {
                 const ff = fsList(store.get().fs, r.dir).find(x => x.type !== 'folder' && x.name === r.name);
                 if (ff) openEntry(ff, r.dir);
               } })) },
  paint:   { name: 'Paint', icon: 'paint', geo: { w: 820, h: 580 },
             exe: 'mspaint', keywords: ['draw', 'image'],
             // ADR-62: Paint mở được ảnh có sẵn (trước đây KHÔNG khai báo openFile ⇒ Explorer,
             // "Open with" và file-association đều không tới được Paint).
             exts: ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'],
             openWithTest: name => /\.(png|jpe?g|gif|bmp|webp)$/i.test(name),
             openFile: (f, dir) => ptOpenExternal(dir, f.name) },
  code:    { name: 'VS Code', assocName: 'Visual Studio Code', icon: 'code', dark: true, geo: { w: 900, h: 600 },
             multiInstance: true,   // ADR-57 Phase 10 (sau 7f)
             exe: 'Code', keywords: ['editor', 'ide', 'develop', 'visual studio'],
             exts: ['js', 'ts', 'jsx', 'tsx', 'json', 'html', 'css', 'py', 'md', 'c', 'cpp', 'h',
                    'java', 'rs', 'go', 'sh', 'xml', 'yml', 'yaml', 'sql'],
             openWithTest: () => true,
             openFile: (f, dir, winId) => ideOpenExternal(dir + '/' + f.name, winId),
             jumpList: () => ideS().tabs.filter(f => !f.startsWith('untitled:')).slice(0, 5).map(f => ({
               icon: 'file', label: esc(idePathName(f)), action: () => ideOpenExternal(f) })) },
  calc:    { name: 'Calculator', icon: 'calc', geo: { w: 330, h: 510 },
             exe: 'CalculatorApp', keywords: ['math'] },
  photos:  { name: 'Photos', icon: 'photos', geo: { w: 780, h: 540 },
             multiInstance: true,   // ADR-57 Phase 10 (sau 7c + tách container)
             exe: 'Photos', keywords: ['image', 'picture', 'gallery'],
             exts: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'],
             defaultFor: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'],   // Windows mở ảnh bằng Photos
             openWithTest: name => /\.(png|jpe?g|gif|bmp|webp)$/i.test(name),
             openFile: (f, dir, winId) => phOpenExternal(dir, f.name, winId) },
  settings:{ name: 'Settings', icon: 'settings', geo: { w: 860, h: 560 },
             exe: 'SystemSettings', keywords: ['control panel', 'preferences'] },
  snip:    { name: 'Snipping Tool', icon: 'snip', geo: { w: 560, h: 460 },
             exe: 'SnippingTool', keywords: ['snip', 'screenshot', 'capture', 'screen', 'clip'] },
  taskmgr: { name: 'Task Manager', icon: 'taskmgr', geo: { w: 780, h: 540 },
             exe: 'Taskmgr', keywords: ['process', 'performance', 'cpu'] },
};
// defaults pins — cạnh registry, KHÔNG lặp inline ở call-site (ADR-9)
const TB_PIN_DEFAULT = ['edge', 'files', 'terminal', 'paint', 'code', 'calc', 'taskmgr'];
const START_PIN_DEFAULT = ['edge', 'files', 'terminal', 'notepad', 'paint', 'code', 'calc', 'photos', 'snip', 'settings', 'taskmgr'];
const appIcon = (id, size, variant) => fc(APPS[id].icon, size, variant);
const appAssocName = id => APPS[id].assocName || APPS[id].name;
// registry: ext → app id là default handler
// App mặc định của một đuôi file: ưu tiên app khai báo `defaultFor` (đúng Windows —
// ảnh mở bằng Photos chứ không phải Paint), sau đó mới xét thứ tự khai báo trong registry.
function appForExt(ext) {
  for (const [id, a] of Object.entries(APPS)) if (a.defaultFor?.includes(ext)) return id;
  for (const [id, a] of Object.entries(APPS)) if (a.exts && a.exts.includes(ext)) return id;
  return null;
}
// ═══ ADR-21: FILE ASSOCIATIONS & DEFAULT APPS SERVICE ═══
// 2 tầng resolve: user override ('assocOverrides' persist) → registry default (APPS[].exts).
// resolveFileApp = CỬA RESOLVE DUY NHẤT · setDefaultApp/clearDefaultApp = CỬA GHI DUY NHẤT.
// APPS vẫn là source app metadata (invariant ADR-9) — service chỉ tham chiếu id.
let assocOverrides = {};
let _assocHydrated = false;
function assocHydrate() {
  if (_assocHydrated) return; _assocHydrated = true;
  assocOverrides = uiGet('assocOverrides', null) || {};
}
const extOf21 = name => { const d = (name || '').lastIndexOf('.'); return d > 0 ? name.slice(d + 1).toLowerCase() : ''; };
function resolveFileApp(name) {
  assocHydrate();
  const ext = extOf21(name);
  if (!ext) return null;
  const ov = assocOverrides[ext];
  if (ov && APPS[ov]?.openFile) return ov;   // override chỉ hợp lệ khi app còn mở được file
  return appForExt(ext);
}
function setDefaultApp(ext, appId) {
  assocHydrate();
  ext = (ext || '').toLowerCase().replace(/^\./, '');
  if (!ext || !APPS[appId]?.openFile) return false;
  if (appForExt(ext) === appId) delete assocOverrides[ext];   // chọn lại registry default = hết override
  else assocOverrides[ext] = appId;
  uiSet('assocOverrides', assocOverrides);
  refreshFilesWin();
  return true;
}
function clearDefaultApp(ext) {
  assocHydrate();
  ext = (ext || '').toLowerCase().replace(/^\./, '');
  if (!(ext in assocOverrides)) return false;
  delete assocOverrides[ext];
  uiSet('assocOverrides', assocOverrides);
  refreshFilesWin();
  return true;
}
function resetAllDefaults() {
  assocHydrate();
  assocOverrides = {};
  uiSet('assocOverrides', {});
  refreshFilesWin();
}
// registry: các app có thể mở file này — ADR-21: DEFAULT hiện tại lên đầu (Windows Open with)
function appsForFile(name) {
  const ids = Object.entries(APPS).filter(([, a]) => a.openFile && a.openWithTest && a.openWithTest(name)).map(([id]) => id);
  const def = resolveFileApp(name);
  if (def && ids.includes(def)) { ids.splice(ids.indexOf(def), 1); ids.unshift(def); }
  return ids;
}
// ═══ ADR-21: CHOOSER DIALOG dùng chung 3 ngữ cảnh Win11 ═══
// mode 'open'    → "Select an app to open this .ext file" + Always / Just once (unknown ext, Choose another app)
// mode 'default' → "Select a default app for .ext files" + Set default (Properties Change, Settings row)
// 'default' COMMIT qua setDefaultApp bên trong service; 'open' resolve {app, always} cho caller.
function chooseAppDialog(name, { mode = 'open' } = {}) {
  return new Promise(resolve => {
    const ext = extOf21(name);
    const apps = appsForFile(name);
    const cur = resolveFileApp(name);
    document.querySelector('.w11dlg-wrap')?.remove();
    const wrap = document.createElement('div');
    wrap.className = 'w11dlg-wrap';
    const title = mode === 'default'
      ? `Select a default app for ${ext ? '.' + ext : 'these'} files`
      : `Select an app to open this ${ext ? '.' + ext + ' ' : ''}file`;
    wrap.innerHTML = `
      <div class="w11dlg oa-dlg">
        <div class="w11dlg-title">${fi('openwith', 16)}<span>${esc(title)}</span></div>
        <div class="w11dlg-body">
          ${apps.map(id => `<div class="oa-row ${mode === 'default' && id === cur ? 'sel' : ''}" data-oa="${id}">
            ${appIcon(id, 22)}<div class="oa-nm"><b>${esc(appAssocName(id))}</b>${id === cur ? '<small>Current default</small>' : ''}</div>
            <span class="oa-radio"></span></div>`).join('')}
          <div class="oa-row dis">${fi('search', 18)}<div class="oa-nm"><b>Look for an app in the Microsoft Store</b></div></div>
        </div>
        <div class="w11dlg-foot">
          ${mode === 'default'
            ? `<button class="props-btn primary" data-oab="set" disabled>Set default</button>
               <button class="props-btn" data-oab="cancel">Cancel</button>`
            : `<button class="props-btn primary" data-oab="always" disabled ${ext ? '' : 'title="No extension"'}>Always</button>
               <button class="props-btn" data-oab="once" disabled>Just once</button>`}
        </div>
      </div>`;
    document.getElementById('screenEl').appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    let sel = mode === 'default' ? (apps.includes(cur) ? cur : null) : null;
    const sync = () => {
      wrap.querySelectorAll('.oa-row[data-oa]').forEach(r => r.classList.toggle('sel', r.dataset.oa === sel));
      wrap.querySelectorAll('[data-oab]').forEach(b => {
        if (b.dataset.oab === 'cancel') return;
        b.disabled = !sel || (b.dataset.oab === 'always' && !ext);
      });
    };
    sync();
    let offEsc = null;                       // ADR-31: gỡ ở mọi đường thoát
    const done = v => {
      offEsc?.(); offEsc = null;
      dialogCancels.delete(cancel);          // AUDIT-FIX (bug B)
      wrap.classList.remove('open'); setTimeout(() => wrap.remove(), 140);
      inputSetFocus('desktop', null); focusTopWindow();
      resolve(v);
    };
    const cancel = () => done(null);         // AUDIT-FIX (bug B): power-off = huỷ chọn
    dialogCancels.add(cancel);
    wrap.querySelectorAll('.oa-row[data-oa]').forEach(r => {
      r.onclick = () => { audio.click(); sel = r.dataset.oa; sync(); };
      r.ondblclick = () => {   // Windows: double-click app = xác nhận nhanh (Just once / Set default)
        sel = r.dataset.oa;
        if (mode === 'default') { setDefaultApp(ext, sel); done(sel); }
        else done({ app: sel, always: false });
      };
    });
    wrap.querySelectorAll('[data-oab]').forEach(b => b.onclick = () => {
      if (b.disabled) return;
      audio.click();
      if (b.dataset.oab === 'cancel') return done(null);
      if (b.dataset.oab === 'set') { setDefaultApp(ext, sel); return done(sel); }
      done({ app: sel, always: b.dataset.oab === 'always' });
    });
    wrap.onclick = e => { if (e.target === wrap) done(null); };
    // ADR-31 bug 11: gỡ ở mọi đường thoát, không chỉ Escape
    offEsc = inputRawKey('modal', e => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;   // ADR-31: Ctrl+Esc ≠ Escape
      if (e.key === 'Escape') { e.preventDefault(); done(null); }
    });
    inputSetFocus('modal', null, wrap.querySelector('.w11dlg'));
  });
}

// per-app UI state — PERSISTED qua IndexedDB (P10): reload trang giữ nguyên
let filesDir = 'Home', filesSel = null;   // ADR-6: Explorer mặc định mở Home (Win11)
let filesSelSet = new Set();      // MULTI-SELECT (Ctrl/Shift như Explorer thật)
let filesSort = { by: 'name', asc: true };
let filesView = 'details';        // 'details'|'xlarge'|'large'|'medium'|'small'|'tiles'
let filesFilter = 'all';          // ADR-6: 'all' | 'folders' | 'documents' | 'images' (không persist — như Windows)
// ═══ ADR-39: View > Show — Hidden items / File name extensions (Windows có sẵn ở mọi bản) ═══
// Persist qua uiGet/uiSet như filesView/expPane. Đọc qua HAI hàm này ở mọi surface Explorer.
// Windows ẩn theo THUỘC TÍNH (f.hidden) và theo QUY ƯỚC shell: desktop.ini / Thumbs.db /
// tên bắt đầu bằng dấu chấm. Suy ra ở đây để KHÔNG phải sửa state.js (frozen) và để toggle
// có đối tượng thật thay vì seed dữ liệu giả.
const HIDDEN_BY_CONVENTION = /^(desktop\.ini|thumbs\.db|ntuser\.dat)$/i;
function isHiddenEntry(f) {
  return !!f && (f.hidden === true || HIDDEN_BY_CONVENTION.test(f.name || '') || /^\./.test(f.name || ''));
}
function expShowHidden() { return uiGet('expShowHidden', false) === true; }
function expShowExt() { return uiGet('expShowExt', true) !== false; }   // Windows mặc định: HIỆN đuôi
// tên hiển thị: ẩn đuôi chỉ đổi HIỂN THỊ, f.name trong store giữ nguyên (invariant 2)
function expDisplayName(f) {
  if (!f || f.type === 'folder' || expShowExt()) return f?.name ?? '';
  const d = f.name.lastIndexOf('.');
  return d > 0 ? f.name.slice(0, d) : f.name;
}
let filesGroup = 'none';          // PASS3: 'none' | 'name' | 'date' | 'type' | 'size'
let filesGroupByDir = {};         // group persist THEO TỪNG FOLDER
let filesSortByDir = {};          // ADR-7: sort persist THEO TỪNG FOLDER (đối xứng group by)
let expPane = 'none';             // ADR-7: 'none' | 'preview' | 'details' (persist)
let qaPins = null;                // ADR-7: Quick access pins (persist; null = chưa hydrate)
const QA_DEFAULT = ['Desktop', 'Downloads', 'Documents', 'Pictures'];
const USER_ROOTS_X = ['Desktop', 'Documents', 'Downloads', 'Music', 'Pictures', 'Videos', 'OneDrive'];
const ITEM_SEL = '.exp-row, .exp-tile';   // ADR-7: hit-test item DUY NHẤT (mọi view)
let filesAnchor = null;           // ADR-7: anchor cho Shift+Arrow keyboard selection
let typeBuf = '', typeBufT = 0;   // ADR-7: type-select trong list
let filesQuery = '';              // P6: search trong folder
let colWidths = { name: 0, date: 150, type: 130, size: 70 };   // P6: column resize (name = flex)
// ═══════════════ ADR-32: UNDO / REDO SERVICE ═══════════════


﻿// ============================================================
// ADR-32 UNDO / REDO SERVICE — extracted from wm.js
// ============================================================
// ═══════════════ ADR-32: UNDO / REDO SERVICE ═══════════════
// DEP-2 (deferred từ Desktop Shell Finalization) — hạ tầng undo dùng chung
// Desktop + Explorer trước đây MỘT CHIỀU: doUndo() pop op rồi VỨT ĐI, không có
// redo stack ⇒ Ctrl+Y chết, không có mục "Redo" trong context menu (đo runtime).
// Thiết kế: giữ nguyên undoStack + 10 call-site pushUndo (frozen), CHỈ THÊM
// redoStack đối xứng. doUndo ghi lại thông tin đủ để tái lập (op._redo) rồi đẩy
// op sang redoStack; doRedo áp dụng lại chiều thuận rồi đẩy về undoStack.
// Bất biến: một hành động MỚI (pushUndo) xoá redoStack — chuẩn Windows/mọi editor.
let undoStack = [];               // P6: Undo Ctrl+Z — [{type:'delete'|'rename'|'paste-cut', ...}]
let redoStack = [];               // ADR-32: đối xứng, chỉ nạp từ doUndo
const UNDO_CAP = 30;
// nhãn hành động dùng chung cho cả Undo lẫn Redo (trước đây chỉ map 3 type,
// 'new'/'paste'/'deskmove' đều hiện sai là "Delete")
function undoLabelOf(op) {
  if (!op) return '';
  if (op.type === 'transfer') return op.label;
  return { rename: 'Rename', delete: 'Delete',
           paste: 'Copy', new: 'New', deskmove: 'Move' }[op.type] || '';
}
function undoCanUndo() { return undoStack.length > 0; }
function undoCanRedo() { return redoStack.length > 0; }
function undoPeek() { return undoStack[undoStack.length - 1] || null; }
function redoPeek() { return redoStack[redoStack.length - 1] || null; }
function pushUndo(op) {
  undoStack.push(op);
  if (undoStack.length > UNDO_CAP) undoStack.shift();
  redoStack = [];                 // hành động mới ⇒ nhánh redo cũ không còn hợp lệ
}
function doUndo() {
  const op = undoStack.pop();
  if (!op) return;
  audio.click();
  let blocked = 0;
  store.set(st => {
    if (op.type === 'delete') {
      // ADR-20: định danh theo rbId; origin mất/trùng tên ở đích → item GIỮ trong bin (không push mù)
      const tc = st.fs.Trash.children;
      const entries = op.rbIds ? op.rbIds.map((id, k) => ({ id, ...op.items[k] }))
        : (op.items || op.names.map(nm => ({ name: nm, dir: op.dir })));
      const restored = [];        // ADR-32: đủ để redo re-delete đúng item đã phục hồi
      for (const en of entries) {
        const i = en.id ? tc.findIndex(x => x.rbId === en.id) : tc.findIndex(x => x.name === en.name);
        if (i < 0) continue;
        const destNode = fsResolve(st.fs, en.dir);
        if (!destNode?.children || destNode.children.some(x => x.name === tc[i].name)) { blocked++; continue; }
        const [item] = tc.splice(i, 1);
        delete item.rbId; delete item.origin; delete item.delTime;
        destNode.children.push(item);
        restored.push({ file: item, dir: en.dir, id: en.id });
      }
      op._redo = { restored };
    } else if (op.type === 'paste' || op.type === 'new') {
      // ADR-7: Undo Copy/New = xóa hẳn item vừa tạo (Windows không đưa vào Recycle Bin)
      const removed = [];         // ADR-32: giữ nguyên nội dung để redo dựng lại y hệt
      withDir(st, op.dir, ch => {
        for (const nm of (op.names || [op.name])) {
          const i = ch.findIndex(x => x.name === nm);
          if (i >= 0) removed.push(ch.splice(i, 1)[0]);
        }
      });
      op._redo = { removed };
    } else if (op.type === 'rename') {
      withDir(st, op.dir, ch => {
        const file = ch.find(x => x.name === op.to && (!op.file || x === op.file));
        if (file && !ch.some(x => x.name === op.from)) file.name = op.from;
      });
    } else if (op.type === 'deskmove') {
      // ISSUE-1: undo MỘT op nhóm — trả mọi icon về vị trí cũ (positions map)
      const pm = uiGet('deskIconPos', {});
      // ADR-32: chụp vị trí HIỆN TẠI (sau op) trước khi ghi đè → redo dựng lại được
      const after = {};
      for (const id of Object.keys(op.positions)) after[id] = pm[id] ? { ...pm[id] } : null;
      op._redoPositions = after;
      for (const [id, pos] of Object.entries(op.positions)) {
        if (pos) pm[id] = pos; else delete pm[id];
      }
      uiSet('deskIconPos', pm);
    } else if (op.type === 'transfer') {
      op.records = fsReplayTransfer(st.fs, op.records, true);
    }
  });
  if (op.type !== 'transfer' || op.records.length) redoStack.push(op);
  if (redoStack.length > UNDO_CAP) redoStack.shift();
  if (blocked) showToast({ title: 'File Explorer', body: 'Some items are still in the Recycle Bin because their original locations are unavailable or already contain an item with that name.' });
  refreshFilesWin(); renderShell();
}
// ═══ ADR-32: REDO — áp dụng lại CHIỀU THUẬN của op vừa undo ═══
// Không gọi lại rbDelete/pasteClipboard (chúng có dialog + side-effect như
// clipboard/notification); redo tái lập trực tiếp trên fs qua cùng store.set,
// giữ đúng ngữ nghĩa Windows: Redo Delete = đưa lại vào Recycle Bin.
function doRedo() {
  const op = redoStack.pop();
  if (!op) return;
  audio.click();
  store.set(st => {
    if (op.type === 'delete') {
      // đưa lại vào bin qua đúng shape của ADR-20 (rbId/origin/delTime)
      const tc = st.fs.Trash.children;
      const list = (op._redo?.restored) || (op.items || []);
      const ids = op.rbIds || [];
      list.forEach((en, k) => {
        const src = fsResolve(st.fs, en.dir);
        if (!src?.children) return;
        const i = src.children.findIndex(x => en.file ? x === en.file : x.name === en.name);
        if (i < 0) return;
        const [item] = src.children.splice(i, 1);
        item.rbId = en.id || ids[k] || ('rb' + clockNow() + '_' + k);
        item.origin = en.dir;
        item.delTime = clockNow();
        tc.push(item);
      });
    } else if (op.type === 'paste' || op.type === 'new') {
      const items = op._redo?.removed || [];
      withDir(st, op.dir, ch => {
        for (const it of items) if (!ch.some(x => x.name === it.name)) ch.push(it);
      });
    } else if (op.type === 'rename') {
      withDir(st, op.dir, ch => {
        const file = ch.find(x => x.name === op.from && (!op.file || x === op.file));
        if (file && !ch.some(x => x.name === op.to)) file.name = op.to;
      });
    } else if (op.type === 'deskmove') {
      // undo đã ghi vị trí CŨ; redo cần vị trí SAU op — chụp lại lúc undo chạy
      const pm = uiGet('deskIconPos', {});
      const after = op._redoPositions || {};
      for (const [id, pos] of Object.entries(after)) { if (pos) pm[id] = pos; else delete pm[id]; }
      uiSet('deskIconPos', pm);
    } else if (op.type === 'transfer') {
      op.records = fsReplayTransfer(st.fs, op.records, false);
    }
  });
  if (op.type !== 'transfer' || op.records.length) undoStack.push(op);
  if (undoStack.length > UNDO_CAP) undoStack.shift();
  refreshFilesWin(); renderShell();
}
// P3: NAVIGATION HISTORY thật (Back/Forward/Up như Explorer)
let navBack = [], navFwd = [];

// ═══════════════ ADR-40: EXPLORER TABS (Win11 22H2) ═══════════════


﻿// ============================================================
// ADR-40 EXPLORER TABS — extracted from wm.js
// ============================================================
// ═══════════════ ADR-40: EXPLORER TABS (Win11 22H2) ═══════════════
// Tab = {dir, back[], fwd[]} — state TRONG app, KHÔNG phải nhiều cửa sổ ⇒ không đụng DEP-1.
// `filesDir`/`navBack`/`navFwd` là VIEW của tab active; expTabCommit/expTabApply là cửa đồng bộ
// DUY NHẤT, nhờ vậy toàn bộ code Explorer sẵn có chạy nguyên, không phải refactor (invariant 2).
let expTabs = [];            // [] = chưa hydrate (một tab ngầm định = filesDir hiện tại)
let expTabActive = 0;
// ═══ ADR-57 Phase 7g (Explorer): state duyệt thư mục thuộc về CỬA SỔ ═══
// Đây là bề mặt LỚN NHẤT và RỦI RO CAO NHẤT của toàn bộ ADR-57 (203 uses, ADR-57 xếp cuối
// cùng có chủ đích). Điểm mấu chốt ĐO ĐƯỢC: `filesDir`/`navBack`/`navFwd`/`expTabs` bị
// đọc-ghi bởi các dịch vụ MỨC SHELL không có ngữ cảnh cửa sổ —
//   `navTo()` (mọi subsystem gọi: Photos "Open containing folder", search, desktop, Terminal),
//   `doUndo`/`doRedo` (ADR-42), `persistShell()`, `hydrateShellState()`, `expTabsEnsure()`.
// Ép chúng nhận winId sẽ phải sửa hàng chục call-site NGOÀI Explorer ⇒ vi phạm "chỉ đụng
// subsystem của pha này". Vì vậy container Explorer cũng là **PROXY** vào biến module:
// địa chỉ hoá đúng kiến trúc, giá trị vẫn là một ⇒ hành vi giống hệt THEO CÁCH XÂY DỰNG.
// Phase 10 (nếu bật Explorer multi-instance) là pha thay proxy bằng ô nhớ riêng.
const filesProxy0 = {
  get dir() { return filesDir; },            set dir(v) { filesDir = v; },
  get sel() { return filesSel; },            set sel(v) { filesSel = v; },
  get selSet() { return filesSelSet; },      set selSet(v) { filesSelSet = v; },
  get back() { return navBack; },            set back(v) { navBack = v; },
  get fwd() { return navFwd; },              set fwd(v) { navFwd = v; },
  get tabs() { return expTabs; },            set tabs(v) { expTabs = v; },
  get tabActive() { return expTabActive; },  set tabActive(v) { expTabActive = v; },
};
function filesStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return filesProxy0;
  if (!st.files) st.files = wsIsPrimary(winId) ? filesProxy0
    : { dir: 'Home', sel: null, selSet: new Set(), back: [], fwd: [], tabs: [], tabActive: 0 };
  return st.files;
}
function expTabsEnsure() {
  if (!Array.isArray(expTabs) || !expTabs.length) {
    expTabs = [{ dir: filesDir, back: navBack.slice(), fwd: navFwd.slice() }];
    expTabActive = 0;
  }
  if (expTabActive < 0 || expTabActive >= expTabs.length) expTabActive = 0;
  return expTabs;
}
function expTabCommit() {
  expTabsEnsure();
  expTabs[expTabActive] = { dir: filesDir, back: navBack.slice(), fwd: navFwd.slice() };
}
function expTabPersist() {
  uiSet('expTabs', { tabs: expTabs.map(t => ({ dir: t.dir, back: (t.back || []).slice(-20), fwd: (t.fwd || []).slice(-20) })), active: expTabActive });
}
function expTabApply() {
  expTabsEnsure();
  const t = expTabs[expTabActive];
  filesDir = t.dir; navBack = (t.back || []).slice(); navFwd = (t.fwd || []).slice();
  filesSelSet = new Set(); filesSel = null; filesQuery = ''; filesFilter = 'all';
  uiSet('navState', { back: navBack.slice(-20), fwd: navFwd.slice(-20) });
  persistShell();
}
function expTabNew(dir) {
  expTabCommit();
  expTabs.push({ dir: fsCanon(dir || 'Home') || 'Home', back: [], fwd: [] });
  expTabActive = expTabs.length - 1;
  expTabApply(); expTabPersist(); refreshFilesWin();
  return expTabActive;
}
function expTabSelect(i) {
  expTabsEnsure();
  if (i < 0 || i >= expTabs.length || i === expTabActive) return false;
  expTabCommit();
  expTabActive = i;
  expTabApply(); expTabPersist(); refreshFilesWin();
  return true;
}
function expTabClose(i) {
  expTabsEnsure();
  if (i < 0 || i >= expTabs.length) return false;
  if (expTabs.length === 1) { closeWin('files'); return true; }   // Windows: tab cuối = đóng cửa sổ
  expTabCommit();
  expTabs.splice(i, 1);
  if (expTabActive > i) expTabActive--;
  else if (expTabActive === i) expTabActive = Math.min(i, expTabs.length - 1);
  expTabApply(); expTabPersist(); refreshFilesWin();
  return true;
}
// ADR-47: nhân bản tab (Windows: "Duplicate tab") — copy cả lịch sử điều hướng
function expTabDuplicate(i) {
  expTabsEnsure();
  if (!expTabs[i]) return -1;
  expTabCommit();
  const src = expTabs[i];
  expTabs.splice(i + 1, 0, { dir: src.dir, back: (src.back || []).slice(), fwd: (src.fwd || []).slice() });
  expTabActive = i + 1;
  expTabApply(); expTabPersist(); refreshFilesWin();
  return expTabActive;
}
// ADR-47: kéo-thả sắp xếp tab — giữ tab đang active vẫn là tab đó sau khi đổi chỗ
function expTabMove(from, to) {
  expTabsEnsure();
  if (from === to || !expTabs[from] || to < 0 || to >= expTabs.length) return false;
  expTabCommit();
  const cur = expTabs[expTabActive];
  const [moved] = expTabs.splice(from, 1);
  expTabs.splice(to, 0, moved);
  expTabActive = expTabs.indexOf(cur);
  if (expTabActive < 0) expTabActive = to;
  expTabPersist(); refreshFilesWin();
  return true;
}
function expTabStep(d) {
  expTabsEnsure();
  if (expTabs.length < 2) return false;
  return expTabSelect((expTabActive + d + expTabs.length) % expTabs.length);
}
// BUG (đo được): renderFiles gắn `el.onkeydown` HAI lần — bản rút gọn cho mọi view rồi bản
// đầy đủ cho view có danh sách file ghi ĐÈ lên. Nhánh tab inline ở bản đầu bị mất ⇒ Ctrl+1
// im lặng không chạy. Tách thành hàm dùng chung, gọi ở CẢ HAI handler.
function expTabKeys(e) {
  if (!e.ctrlKey) return false;
  if (!e.shiftKey && e.key === 't') { e.preventDefault(); expTabNew('Home'); return true; }
  if (!e.shiftKey && e.key === 'w') { e.preventDefault(); expTabClose(expTabActive); return true; }
  if (e.key === 'Tab') { e.preventDefault(); expTabStep(e.shiftKey ? -1 : 1); return true; }
  if (e.key === '9') { e.preventDefault(); expTabSelect(expTabs.length - 1); return true; }   // ADR-47: tab CUỐI
  if (/^[1-8]$/.test(e.key)) { e.preventDefault(); expTabSelect(Math.min(+e.key - 1, expTabs.length - 1)); return true; }
  return false;
}
function expTabLabel(dir) {
  const c = fsCanon(dir) || dir;
  if (c === 'Home') return 'Home';
  if (c === 'This PC') return 'This PC';
  if (c === 'Trash') return 'Recycle Bin';
  return c.split('/').pop() || c;
}
function expTabsHydrate() {
  const v = uiGet('expTabs', null);
  if (v && Array.isArray(v.tabs) && v.tabs.length) {          // fault-tolerant như tbPinned
    const list = v.tabs.filter(t => t && typeof t.dir === 'string')
      .map(t => ({ dir: t.dir, back: Array.isArray(t.back) ? t.back : [], fwd: Array.isArray(t.fwd) ? t.fwd : [] }));
    if (list.length) { expTabs = list; expTabActive = Number.isInteger(v.active) ? v.active : 0; }
  }
  expTabsEnsure();
}

function navTo(path, { push = true } = {}) {
  path = fsCanon(path) || 'Documents';   // ADR-2: mọi navigation qua canon
  if (push && filesDir !== path) { navBack.push(filesDir); navFwd = []; }
  filesDir = path; filesSelSet = new Set(); filesSel = null;
  filesQuery = '';          // đổi folder = xóa search (Explorer behavior)
  filesFilter = 'all';      // ADR-6: filter cũng reset theo folder
  // PASS3 P4: track recent folders (jump list Explorer)
  const rd = uiGet('recentDirs', []).filter(d => d !== path);
  rd.unshift(path);
  uiSet('recentDirs', rd.slice(0, 8));
  // PASS3 P1: persist navigation state (stack sống qua reload)
  uiSet('navState', { back: navBack.slice(-20), fwd: navFwd.slice(-20) });
  if (expTabs.length) { expTabCommit(); expTabPersist(); }   // ADR-40: nav thuộc về tab active
  persistShell();
}
let notepadFile = null;
let edgeIntent = null;
// ADR-61: banner khởi động PowerShell = hằng số dùng chung (phiên mới của cửa sổ thứ hai).
const TERM_BANNER = ['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', ''];
let termLog = TERM_BANNER.slice();
let termHist = [];                        // lịch sử lệnh (↑/↓ như PowerShell)
let termHistIdx = -1;
let calcExpr = '', calcOut = '0';
let settingsPage = 'system';
// rehydrate SAU KHI IndexedDB nạp xong (loadPersisted → subscribe fire) —
// module-level init chạy trước async load nên phải đọc lại một lần ở đây
let _uiHydrated = false;
function hydrateShellState() {
  if (_uiHydrated) return; _uiHydrated = true;
  filesDir = uiGet('filesDir', filesDir);
  notepadFile = uiGet('notepadFile', notepadFile);
  termLog = uiGet('termLog', termLog);
  termHist = uiGet('termHist', termHist);
  settingsPage = uiGet('settingsPage', settingsPage);
  filesView = uiGet('filesView', filesView);
  deskSelection = new Set(uiGet('deskSelection', []));
  filesGroupByDir = uiGet('filesGroupByDir', {});
  filesSortByDir = uiGet('filesSortByDir', {});
  expPane = uiGet('expPane', 'none');
  qaPins = uiGet('qaPins', QA_DEFAULT.slice());
  const nav0 = uiGet('navState', null);
  if (nav0) { navBack = nav0.back || []; navFwd = nav0.fwd || []; }
  audio.audioRehydrate();   // ADR-28: re-hydrate SAU IDB load (bug-pattern #1 — app.js chạm graph trước load)
  colWidths = uiGet('colWidths', colWidths);
  clipHydrate();   // ADR-19: clipHistory2 + migration từ format cũ
  rbHydrate();     // ADR-20: stamp rbId/delTime/origin cho entry persist format cũ
  assocHydrate();  // ADR-21: assocOverrides (user default-app choices)
  persHydrate();   // ADR-23: personalization2 + migration wallpaper/accent cũ
  themeHydrate();  // ADR-24: themeState (default 'custom' = pixel hiện trạng)
  netHydrate();    // ADR-27: netState (wifi adapter persist)
  vdeskHydrate();  // ADR-34: danh sách desktop ảo (tên) sống qua reload
  expTabsHydrate();// ADR-40: tab Explorer
  ideHydrate();   // ADR-8: ideState mới (+ migration từ ideFiles/ideTabs/ideOpen cũ)
}
function persistShell() {
  uiSet('filesDir', filesDir);
  uiSet('notepadFile', notepadFile);
  uiSet('settingsPage', settingsPage);
}
function persistTerm() {
  uiSet('termLog', termLog.slice(-120));
  uiSet('termHist', termHist.slice(-60));
}
// ADR-8: persistIde định nghĩa trong vùng VS Code (hot-exit: chỉ buffer dirty)

function isOpen() { return visible; }
// ADR-31 bug 12: app.js hỏi trước khi coi Esc là "rời màn hình".
// true = Windows đang sở hữu Esc (popup/menu/modal/lock/cửa sổ đang focus).
function escapeOwned() {
  if (!visible || store.get().pc.sleeping) return false;
  const sc = inputActiveScope();
  return sc !== 'desktop';
}
// ADR-30: minute-aligned — nhảy ĐÚNG đầu phút như Windows (trước: interval 20s trễ tới 20s)
function clockTickSchedule() {
  // Date.now() hợp lệ: đo KHOẢNG CÁCH tới đầu phút (invariant 2) — tránh TDZ với service core phía dưới
  const msToMinute = 60000 - (Date.now() % 60000);
  setTimeout(() => {
    if (visible) clockNotify();
    clockTickSchedule();
  }, msToMinute + 20);
}
clockTickSchedule();

function open() {
  if (store.get().pc.sleeping && store.derived().powered.monitor) powerWake();
  const d = store.derived();
  if (d.screen !== 'DESKTOP') return false;
  hydrateShellState();          // P10: khôi phục trạng thái shell đã lưu
  visible = true;
  overlay.classList.remove('hidden');
  applySettingsToggles();       // P7: transparency/animations theo settings đã lưu
  a11yApply();                  // ADR-59: khôi phục text size/contrast/pointer đã lưu
  applyScreenBrightness();      // độ sáng màn hình đã lưu
  applyPersonalization();       // PASS3 P8: wallpaper + accent đã lưu
  subscribeToasts();            // FINAL: toast notifications
  // ADR-31 bug 15: phím đang giữ trong thế giới 3D (W/A/S/D) phải được NHẢ khi
  // chuyển "focus" sang Windows — tương đương đổi cửa sổ trên OS thật.
  inputReleaseAll('session-enter');
  window.__RELEASE_GAME_KEYS?.();
  inputSetFocus('desktop', null);
  document.getElementById('deskClose').focus({ preventScroll: true });
  renderShell();
  powerLockRestore();           // ADR-29: boot vào lock screen nếu phiên trước đang khóa
  return true;
}
// ═══ WM LIFECYCLE BUG FIX: close() = LEAVE SESSION (rời màn hình trong game 3D,
// tương đương bước khỏi máy/khóa màn hình Windows) — app PHẢI TIẾP TỤC CHẠY.
// Trước đây close() windows.clear() → VS Code biến mất khỏi Taskbar + Task Manager
// sau khi rời màn hình. Destroy giờ CHỈ ở 2 nơi hợp lệ: closeWin(id) (user đóng
// từng app) và destroyAllWindows() (PC power-off / reset phòng).
function close() {
  const wasVisible = visible;
  visible = false; startOpen = false; searchOpen = false;
  inputReleaseAll('session-leave');       // ADR-31: không mang phím/capture ra ngoài
  hideSnapFlyout(); hideTbPreview(); closeCtxMenu(); closeCalFlyout(); closeQuickSettings(); closeClipHistory();
  clearTimeout(snipDelayTimer);
  snipClose();
  overlay.classList.add('hidden');   // windows GIỮ NGUYÊN trong Map + DOM (ẩn theo overlay)
  if (wasVisible) document.querySelector('#c canvas')?.focus({ preventScroll: true });
}
// nơi DUY NHẤT được hủy hàng loạt — chỉ khi máy thật sự tắt
function destroyAllWindows() {
  recoverEditorDrafts();
  ptLoadId++;
  ptRestoring = false;
  clipboard = null;
  undoStack.length = 0;
  redoStack.length = 0;
  windows.forEach(w => { clearTimeout(w._minT); clearTimeout(w._openT); w.el.remove(); });
  windows.clear();
  winEscHandlers.clear();
  winsByApp.clear();                       // ADR-57 Phase 1: index chết cùng registry
  // AUDIT-FIX (bug B): power-off huỷ MỌI cửa sổ nhưng KHÔNG huỷ modal/menu/flyout.
  // Dialog "Delete File" của phiên đã chết sống sót qua power cycle, và vì modal là
  // scope ưu tiên cao nhất sau lock, nó SỞ HỮU bàn phím trên phiên mới: Ctrl+A trên
  // desktop chết, Start không mở được (đo được). Máy thật tắt điện = mọi surface biến mất.
  [...dialogCancels].forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
  dialogCancels.clear();
  snipOverlayEl?.__rawKey?.();
  sleepVeilEl?.remove(); sleepVeilEl = null;
  lockEl?.remove(); lockEl = null;
  document.querySelectorAll('.w11dlg-wrap, .props-dlg, .w11ctx, .clip-flyout, .qs-flyout, .cal-flyout, .alttab-wrap, .snap-assist, .tb-preview, .snap-flyout, .taskview, .snip-overlay')
    .forEach(x => x.remove());
  ctxRoot = null; clipHistEl = null; qsEl = null; calFlyoutEl = null; altTabEl = null; taskViewEl = null; snipOverlayEl = null;
  startOpen = false; searchOpen = false;
  if (powerFly) powerFly.classList.add('hidden');
  procReset();             // ADR-25: power-off/crash = mọi process chết, PID cấp lại khi boot
  vdeskReset();            // ADR-34: quan hệ window→desktop chết cùng session (danh sách desktop giữ)
  focusedWinId = null;
  mruOrder = [];                           // ADR-31: MRU chết cùng session
  inputSetFocus('desktop', null);
  inputReleaseAll('poweroff');             // ADR-31 bug 10/15: không để phím/capture kẹt
}
document.getElementById('deskClose').onclick = close;

// PC tắt/mất điện (screen rời DESKTOP) → app chết THẬT (destroy) — khác với close() = rời màn hình.
// Listener này chạy cả khi overlay đang đóng (visible=false) vì OS vẫn "chạy ngầm" trong game.
store.subscribe(() => {
  const d0 = store.derived();
  // ADR-29: sleep = màn tối nhưng session SỐNG trong RAM (Windows) — không destroy
  if (store.get().pc.sleeping) return;
  // AUDIT-FIX (bug B): điều kiện cũ `windows.size` bỏ sót trường hợp KHÔNG có cửa sổ
  // nào nhưng vẫn còn dialog/menu/flyout mở → chúng SỐNG SÓT qua power-off và modal
  // mồ côi chiếm quyền bàn phím ở phiên boot sau (đo được: Ctrl+A và Start chết).
  if (!d0.pcOn && (windows.size || clipboard || undoStack.length || redoStack.length || dialogCancels.size || sleepVeilEl || lockEl ||
      document.querySelector('.w11dlg-wrap, .props-dlg, .w11ctx, .clip-flyout, .qs-flyout, .cal-flyout, .alttab-wrap, .taskview'))) {
    destroyAllWindows(); if (visible) close();
  }
});
store.subscribe(() => {
  if (!visible) return;
  const d = store.derived();
  // ADR-29: sleep = user vẫn Ở màn hình (session sống) — không close() overlay;
  // thiếu guard này sleep âm thầm set visible=false → Win+L/toast chết sau wake (bug tìm ra ở verify 16)
  if (store.get().pc.sleeping) return;
  if (d.screen !== 'DESKTOP') { close(); return; }
  ideRefreshFromDisk();
  renderShell();
  // live-refresh open reactive apps
  for (const [id, win] of windows) if (!win.minimized && !win._closing) refreshRunningApp(id, win);
});

function refreshRunningApp(id, win) {
  const body = win.el.querySelector('.app-body');
  const current = document.activeElement;
  if (win.appId === 'files' && body.contains(current) && current.matches('.addr-in, .ren-input, #xSearch')) return;
  if (['files', 'taskmgr', 'settings', 'photos', 'code'].includes(win.appId)) renderAppBody(id, body);
  else body.__refreshFileLabels?.();
}

// ═══════════════ ADR-30: CLOCK & TIME SERVICE ═══════════════


﻿// ============================================================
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
  if (tc) {
    tc.querySelector('.tray-time').textContent = clockTime();
    tc.querySelector('.tray-date span').textContent = clockDateStr();
    tc.setAttribute('aria-label', 'Calendar and notifications, ' + clockTime() + ', ' + clockDateStr());
  }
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
      <div class="alttab-label">${appIcon(appOfWin(id), 14)} ${esc(winTitleOf(id))}</div>
    </div>`;
  }).join('')}</div>`;
  document.getElementById('screenEl').appendChild(wrap);
  // thumbnail = DOM clone thật (như taskbar preview)
  wrap.querySelectorAll('[data-thumb]').forEach(t => fillWindowPreview(t, t.dataset.thumb));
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


﻿// ============================================================
// ADR-34 TASK VIEW SURFACE — extracted from wm.js
// ============================================================
// ═══════════ ADR-34: TASK VIEW SURFACE (Win+Tab / nút taskbar) ═══════════
// Win11 thật: overlay TOÀN MÀN HÌNH — lưới cửa sổ của desktop hiện hành phía trên,
// dải desktop ảo + "New desktop" phía dưới. Thumbnail = CLONE DOM thật (đúng
// pattern đã dùng ở taskbar preview / Alt+Tab / snap assist — không fake ảnh chụp).
let taskViewEl = null;
function closeTaskView() {
  if (!taskViewEl) return;
  const x = taskViewEl; taskViewEl = null;
  x.classList.remove('open');
  setTimeout(() => x.remove(), 140);
  inputSetFocus('desktop', null);          // ADR-31: trả bàn phím về desktop
}
function toggleTaskView() { taskViewEl ? closeTaskView() : openTaskView(); }
function openTaskView() {
  closeTaskView();
  const wrap = document.createElement('div');
  wrap.className = 'taskview';
  const cur = [...windows.keys()].filter(id => vdeskOnCur(id) && !windows.get(id)._closing);
  wrap.innerHTML = `
    <div class="tv-grid">${cur.length
      ? cur.map(id => `<div class="tv-card" data-tvid="${id}" tabindex="0">
          <div class="tv-thumb" data-tvthumb="${id}"></div>
          <div class="tv-label">${appIcon(appOfWin(id), 14)}<span>${esc(winTitleOf(id))}</span>
            <button class="tv-x" data-tvx="${id}" title="Close">${fi('close', 11)}</button></div>
        </div>`).join('')
      : '<div class="tv-empty">No open windows on this desktop</div>'}</div>
    <div class="tv-strip">
      ${vdesks.map((d, i) => `<div class="tv-desk ${i === vdeskCur ? 'sel' : ''}" data-tvd="${i}" tabindex="0">
          <div class="tv-desk-mini"></div>
          <div class="tv-desk-name" data-tvname="${i}">${esc(d.name)}</div>
        </div>`).join('')}
      ${vdesks.length < VDESK_MAX
        ? `<div class="tv-desk tv-newdesk" data-tvnew="1" tabindex="0">
             <div class="tv-desk-mini">${fi('plus', 20)}</div><div class="tv-desk-name">New desktop</div></div>`
        : ''}
    </div>`;
  document.getElementById('screenEl').appendChild(wrap);
  wrap.querySelectorAll('[data-tvthumb]').forEach(t => fillWindowPreview(t, t.dataset.tvthumb));
  requestAnimationFrame(() => wrap.classList.add('open'));
  taskViewEl = wrap;

  // click nền = đóng (light dismiss như Windows)
  wrap.addEventListener('pointerdown', e => { if (e.target === wrap) closeTaskView(); });
  // Chuột phải lên thẻ cửa sổ: chuyển sang desktop khác / đóng (đúng Task View của Windows)
  wrap.querySelectorAll('[data-tvid]').forEach(c => {
    c.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const wid = c.dataset.tvid;
      const others = vdesks.map((d, i) => [d, i]).filter(([, i]) => i !== vdeskCur);
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'view', label: 'Move to', disabled: !others.length, submenu: others.map(([d, i]) => ({
          icon: 'display', label: esc(d.name), action: () => { vdeskMoveWin(wid, i); openTaskView(); } })) },
        ...(vdesks.length < VDESK_MAX ? [{ icon: 'plus', label: 'Move to new desktop', action: () => {
          const ni = vdeskNew();
          if (ni >= 0) { vdeskMoveWin(wid, ni); openTaskView(); }
        } }] : []),
        { sep: true },
        { icon: 'close', label: 'Close window', action: () => { closeWin(wid); setTimeout(() => openTaskView(), 220); } },
      ]);
    };
  });
  // chọn cửa sổ
  wrap.querySelectorAll('[data-tvid]').forEach(c => {
    c.onclick = e => {
      if (e.target.closest('[data-tvx]')) return;
      const id = c.dataset.tvid; closeTaskView(); restoreWin(id);
    };
    // Windows: chuột phải cửa sổ trong Task View = "Move to" desktop khác
    c.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const id = c.dataset.tvid;
      const moves = vdesks.map((d, i) => ({ icon: 'view', label: d.name, disabled: i === vdeskOf(id),
        action: () => { vdeskMoveWin(id, i); if (taskViewEl) openTaskView(); } }));
      if (vdesks.length < VDESK_MAX) moves.push({ sep: true },
        { icon: 'plus', label: 'New desktop', action: () => { const i = vdeskNew(); if (i >= 0) { vdeskMoveWin(id, i); if (taskViewEl) openTaskView(); } } });
      showCtxMenu(e.clientX, e.clientY, [{ icon: 'view', label: 'Move to', submenu: moves }]);
    };
  });
  wrap.querySelectorAll('[data-tvx]').forEach(b => b.onclick = e => {
    e.stopPropagation(); closeWin(b.dataset.tvx);
    setTimeout(() => { if (taskViewEl) openTaskView(); }, 200);
  });
  // chọn / tạo / đóng / đổi tên desktop
  wrap.querySelectorAll('[data-tvd]').forEach(d => {
    d.onclick = e => {
      if (e.target.closest('[data-tvname]') && d.classList.contains('sel')) return;  // click tên desktop đang chọn = rename
      vdeskSwitch(+d.dataset.tvd); if (taskViewEl) openTaskView();
    };
    d.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const i = +d.dataset.tvd;
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'rename', label: 'Rename', action: () => tvRename(i) },
        { icon: 'close', label: 'Close', disabled: vdesks.length <= 1,
          action: () => { vdeskClose(i); if (taskViewEl) openTaskView(); } },
      ]);
    };
  });
  wrap.querySelectorAll('[data-tvname]').forEach(n => n.ondblclick = e => {
    e.stopPropagation(); tvRename(+n.dataset.tvname);
  });
  const nd = wrap.querySelector('[data-tvnew]');
  if (nd) nd.onclick = () => { const i = vdeskNew(); if (i >= 0) { vdeskSwitch(i); if (taskViewEl) openTaskView(); } };
}
// rename inline ngay trong strip (Windows 11 cho sửa tại chỗ)
function tvRename(i) {
  const host = taskViewEl?.querySelector(`[data-tvname="${i}"]`);
  if (!host || host.querySelector('input')) return;
  const old = vdesks[i].name;
  host.innerHTML = `<input class="tv-rename" value="${escT(old)}" spellcheck="false">`;
  const inp = host.querySelector('input');
  inp.focus(); inp.select();
  let done = false;
  const commit = ok => {
    if (done) return; done = true;
    const v = inp.value;
    if (ok && v.trim() && v.trim() !== old) vdeskRename(i, v);
    if (taskViewEl) openTaskView(); else renderShell();
  };
  inp.onkeydown = e => {
    e.stopPropagation();                       // ADR-31: ô nhập sở hữu phím khi đang gõ
    if (e.key === 'Enter') { e.preventDefault(); commit(true); }
    else if (e.key === 'Escape') { e.preventDefault(); commit(false); }
  };
  inp.onblur = () => commit(true);
}

// ═══ PASS3 P3: SNAP ASSIST — sau khi snap 1 nửa, nửa còn lại hiện chooser ═══
let snapAssistEl = null;
function hideSnapAssist() {
  if (snapAssistEl) { snapAssistEl.remove(); snapAssistEl = null; }
}
function showSnapAssist(snappedId, zone) {
  hideSnapAssist();
  const snapped = windows.get(snappedId);
  if (!snapped || snapped._closing || snapped.minimized || snapped.maximized || !vdeskOnCur(snappedId) ||
      snapped._snapZone?.x !== zone.x || snapped._snapZone?.h !== zone.h) return;
  // chỉ trigger cho snap nửa trái/phải; cần ≥1 cửa sổ khác đang mở
  const others = [...windows.entries()].filter(([id, w]) => id !== snappedId && !w.minimized && vdeskOnCur(id)).map(([id]) => id);
  if (!others.length || zone.w !== .5 || zone.h !== 1) return;
  const wa = workArea();
  const otherX = zone.x === 0 ? wa.w / 2 : 0;
  const wrap = document.createElement('div');
  wrap.className = 'snap-assist';
  wrap.style.cssText = `left:${otherX}px;top:0;width:${wa.w / 2}px;height:${wa.h}px`;
  wrap.innerHTML = `<div class="sa-grid">${others.map(id => {
    const rec = windows.get(id);
    return `<div class="sa-card" role="button" tabindex="0" data-said="${id}">
      <div class="sa-thumb" data-sathumb="${id}"></div>
      <div class="alttab-label">${appIcon(appOfWin(id), 14)} ${esc(winTitleOf(id))}</div></div>`;
  }).join('')}</div>`;
  document.getElementById('screenEl').appendChild(wrap);
  wrap.querySelectorAll('[data-sathumb]').forEach(t => fillWindowPreview(t, t.dataset.sathumb));
  requestAnimationFrame(() => wrap.classList.add('open'));
  wrap.querySelectorAll('.sa-card').forEach(c => {
    c.onclick = () => {
      const id = c.dataset.said;
      hideSnapAssist();
      if (!windows.has(id)) return;
      snapWindowTo(windows.get(id), { x: otherX === 0 ? 0 : .5, y: 0, w: .5, h: 1 }, { assist: false });
      focusWin(id);
      wsSave(id);
    };
    c.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.click(); }
    };
  });
  snapAssistEl = wrap;
}

// ═══ P4: Win+Arrow (Meta+Arrow; OS thường nuốt phím Win nên hỗ trợ thêm
// Ctrl+Alt+Arrow làm fallback trong browser) — tác động cửa sổ đang focus ═══
// ADR-31: qua registry; fallback Ctrl+Alt nay LOẠI AltGr (bug 17).
let focusedWinId = null;
function winArrowSnap(e) {
  const rec = focusedWinId && windows.get(focusedWinId);
  if (!rec || rec.minimized) return;
  const setMaxCls = rec._setMax;
  // Windows: sau khi đã snap NỬA màn hình, Win+↑/↓ chia tiếp thành GÓC PHẦN TƯ.
  const half = rec._snapZone;
  if (e.key === 'ArrowUp') {
    if (half && half.h === 1 && half.w === 0.5) {              // đang nửa trái/phải ⇒ lên góc trên
      snapWindowTo(rec, { x: half.x, y: 0, w: .5, h: .5 });
      wsSave(focusedWinId); return;
    }
    if (half && half.h === 0.5 && half.y === 0.5) {            // đang góc dưới ⇒ về nửa dọc
      snapWindowTo(rec, { x: half.x, y: 0, w: .5, h: 1 });
      wsSave(focusedWinId); return;
    }
    setMaxCls(true); rec._snapZone = null; wsSave(focusedWinId); return;   // ADR-26: keyboard persist như mouse
  }
  if (e.key === 'ArrowDown') {
    if (rec.maximized) { setMaxCls(false); wsSave(focusedWinId); return; }
    if (half && half.h === 1 && half.w === 0.5) {              // nửa dọc ⇒ xuống góc dưới
      snapWindowTo(rec, { x: half.x, y: .5, w: .5, h: .5 });
      wsSave(focusedWinId); return;
    }
    if (half && half.h === 0.5 && half.y === 0) {              // góc trên ⇒ về nửa dọc
      snapWindowTo(rec, { x: half.x, y: 0, w: .5, h: 1 });
      wsSave(focusedWinId); return;
    }
    rec._snapZone = null;
    minimizeWin(focusedWinId);          // ADR-3: lifecycle chung
    return;
  }
  setMaxCls(false);
  // ←/→ khi đang ở góc: giữ nguyên chiều cao, đổi cột (đúng Windows)
  const zone = (half && half.h === 0.5)
    ? { x: e.key === 'ArrowLeft' ? 0 : .5, y: half.y, w: .5, h: .5 }
    : (e.key === 'ArrowLeft' ? { x: 0, y: 0, w: .5, h: 1 } : { x: .5, y: 0, w: .5, h: 1 });
  snapWindowTo(rec, zone);
  wsSave(focusedWinId);                 // ADR-26
}
shortcutRegister({
  id: 'wm.winArrow', scope: 'shell', system: true,
  key: ['Win+ArrowUp', 'Win+ArrowDown', 'Win+ArrowLeft', 'Win+ArrowRight'],
  when: () => !!(focusedWinId && windows.get(focusedWinId)),
  run: winArrowSnap,
});



﻿// ============================================================
// SHELL RENDERER (renderShell, renderAppBody) — extracted from taskbar section
// ============================================================
// SHELL (icons, taskbar, start menu)
// ============================================================
function renderShell() {
  const s = store.get(), d = store.derived();

  // ═══ DESKTOP = FILESYSTEM SURFACE THẬT: MỌI icon đọc từ thư mục Desktop ═══
  const deskFiles = dirList('Desktop');
  // ═══ ADR-1v2: render qua LAYOUT ENGINE duy nhất (makeDeskGrid) ═══
  const deskView = uiGet('deskView', 'medium');           // small|medium|large — persist
  const M = DESK_SIZES[deskView] || DESK_SIZES.medium;
  // Không hardcode This PC / Recycle Bin nữa — chúng là shortcut system:true trong fs,
  // nên Explorer\Desktop và màn hình nền luôn hiện đúng cùng một danh sách.
  const iconDefs = deskFiles.map(f => ({
    id: 'file:' + f.name, label: deskIconLabel(f),
    ico: shortcutIcoHtml(f, deskIconArt(f, M.ico)),
    file: f.name,
    // Recycle Bin giữ vai trò drop target: nhận diện qua target đã canon hoá
    sys: f.system ? fsCanon(f.target) : null,
  }));
  const showIcons = uiGet('deskShowIcons', true);         // Show desktop icons — persist
  const autoArrange = uiGet('deskAutoArrange', false);
  const alignGrid = uiGet('deskAlignGrid', true);
  const grid = makeDeskGrid(M);
  const savedPosMap = uiGet('deskIconPos', {});
  let posMapDirty = false;
  deskIcons.style.display = showIcons ? '' : 'none';
  deskIcons.innerHTML = iconDefs.map(d0 => {
    let pos, freePx = null;
    if (autoArrange) {
      pos = grid.claim(null);        // nén column-major, deterministic theo thứ tự iconDefs
      const sv = savedPosMap[d0.id];
      if (!sv || sv.c !== pos.c || sv.r !== pos.r) { savedPosMap[d0.id] = pos; posMapDirty = true; }
    } else {
      const saved = savedPosMap[d0.id];
      if (saved && saved.px !== undefined && !alignGrid) freePx = saved;
      else {
        pos = grid.claim(saved && saved.c !== undefined ? saved : null);
        if (!saved || saved.c !== pos.c || saved.r !== pos.r) { savedPosMap[d0.id] = pos; posMapDirty = true; }
      }
    }
    const P = freePx ? { x: freePx.px, y: freePx.py } : grid.px(pos);
    const selCls = deskSelection.has(d0.id) ? ' icon-sel' : '';
    const focCls = deskFocusId === d0.id ? ' icon-focus' : '';
    return `<button class="dicon dicon-${deskView}${selCls}${focCls}" data-icon-id="${escT(d0.id)}" ${d0.sys ? `data-sys="${escT(d0.sys)}"` : ''} ${d0.file ? `data-file="${escT(d0.file)}"` : ''}
      style="left:${P.x}px;top:${P.y}px;width:${M.w}px;height:${M.h - 4}px;font-size:${M.fs}px">${d0.ico}${esc(d0.label)}</button>`;
  }).join('');
  if (posMapDirty) uiSet('deskIconPos', savedPosMap);
  // animation thả-vào-thùng-rác sống sót qua lần dựng lại do rbDelete kích hoạt
  if (deskBinDropAt && Date.now() - deskBinDropAt < BIN_DROP_MS)
    deskIcons.querySelector('[data-sys="Trash"]')?.classList.add('dd-bin-drop');
  // selection API — state module-level là source of truth, DOM chỉ là view
  const syncSelDom = () => {
    deskIcons.querySelectorAll('.dicon').forEach(x => {
      x.classList.toggle('icon-sel', deskSelection.has(x.dataset.iconId));
      x.classList.toggle('icon-focus', deskFocusId === x.dataset.iconId);
    });
  };
  const gridOrderOf = id => {
    const p = savedPosMap[id];
    return p && p.c !== undefined ? p.c * grid.rows + p.r : 99999;
  };
  const selectIcon = (b, ctrlKey) => {
    const id = b.dataset.iconId;
    if (ctrlKey) { deskSelection.has(id) ? deskSelection.delete(id) : deskSelection.add(id); }
    else deskSelection = new Set([id]);
    deskFocusId = id; deskAnchorId = id;
    syncSelDom(); persistDeskSel();
  };
  // Shift+Click: chọn DẢI theo thứ tự grid từ anchor (Windows range-select)
  const rangeSelect = b => {
    const id = b.dataset.iconId;
    const sorted = [...deskIcons.querySelectorAll('.dicon')]
      .sort((a, b2) => gridOrderOf(a.dataset.iconId) - gridOrderOf(b2.dataset.iconId));
    const ai = sorted.findIndex(x => x.dataset.iconId === (deskAnchorId || id));
    const bi = sorted.findIndex(x => x.dataset.iconId === id);
    const [lo, hi] = ai < bi ? [ai, bi] : [bi, ai];
    deskSelection = new Set(sorted.slice(lo, hi + 1).map(x => x.dataset.iconId));
    deskFocusId = id;
    syncSelDom(); persistDeskSel();
  };
  // ═══ ADR-1v2 DRAG (ISSUE-1): kéo icon TRONG selection = kéo CẢ NHÓM.
  // Nhóm giữ offset tương đối; preview + resolve occupancy NGUYÊN TỬ cho cả nhóm;
  // persist tất cả; undo ghi MỘT op nhóm. Icon ngoài selection → kéo đơn như cũ. ═══
  deskIcons.querySelectorAll('.dicon').forEach(b => {
    b.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const sb = screenBounds();
      const startX = e.clientX, startY = e.clientY;
      const bid = b.dataset.iconId;
      // NHÓM: nếu icon nằm trong selection nhiều phần tử → kéo cả selection
      const groupIds = (deskSelection.has(bid) && deskSelection.size > 1)
        ? [...deskSelection] : [bid];
      const members = groupIds
        .map(id => ({ id, el: deskIcons.querySelector(`[data-icon-id="${CSS.escape(id)}"]`) }))
        .filter(m => m.el)
        .map(m => { const r = m.el.getBoundingClientRect(); return { ...m, x0: r.left - sb.left, y0: r.top - sb.top }; });
      const anchor = members.find(m => m.id === bid);
      let dragging = false;
      let previews = [];
      const aa = uiGet('deskAutoArrange', false);
      const ag = uiGet('deskAlignGrid', true);
      const pmStart = uiGet('deskIconPos', {});
      // offset Ô tương đối của từng member so với anchor (cho resolve nhóm)
      const anchorCell0 = pmStart[bid] && pmStart[bid].c !== undefined
        ? pmStart[bid] : makeDeskGrid(M).cellAt(anchor.x0, anchor.y0);
      const relCells = members.map(m => {
        const p = pmStart[m.id] && pmStart[m.id].c !== undefined
          ? pmStart[m.id] : makeDeskGrid(M).cellAt(m.x0, m.y0);
        return { id: m.id, relC: p.c - anchorCell0.c, relR: p.r - anchorCell0.r };
      });
      // resolver NGUYÊN TỬ: occupancy = mọi icon NGOÀI nhóm; member claim tuần tự
      const resolveGroup = anchorCell => {
        const g = makeDeskGrid(M);
        const pm = uiGet('deskIconPos', {});
        deskIcons.querySelectorAll('.dicon').forEach(o => {
          if (groupIds.includes(o.dataset.iconId)) return;
          const p = pm[o.dataset.iconId];
          if (p && p.c !== undefined) g.occupy(p);
        });
        const out = {};
        for (const rc of relCells) {
          const want = { c: anchorCell.c + rc.relC, r: anchorCell.r + rc.relR };
          const res = g.isFree(want) ? want : g.nearestFree(want);
          g.occupy(res);
          out[rc.id] = res;
        }
        return out;
      };
      const move = ev => {
        if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        if (!dragging) {
          dragging = true;
          members.forEach(m => { m.el.classList.add('dragging'); m.el.__didDrag = true; });
          if (ag && !aa) {
            previews = members.map(() => {
              const pv = document.createElement('div');
              pv.className = 'desk-drop-preview';
              pv.style.width = M.w + 'px'; pv.style.height = (M.h - 4) + 'px';
              deskIcons.appendChild(pv);
              return pv;
            });
          }
        }
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        // CẢ NHÓM di chuyển giữ offset tương đối
        members.forEach(m => {
          m.el.style.left = (m.x0 + dx) + 'px';
          m.el.style.top = (m.y0 + dy) + 'px';
        });
        // Rê qua Recycle Bin ⇒ sáng lên như Windows (chỉ khi nhóm kéo là file/shortcut thật)
        const binEl = deskIcons.querySelector('[data-sys="Trash"]');
        if (binEl && members.some(m => deskDeletable(m.id))) {
          const br = binEl.getBoundingClientRect();
          const over = ev.clientX >= br.left && ev.clientX <= br.right &&
                       ev.clientY >= br.top && ev.clientY <= br.bottom;
          binEl.classList.toggle('dd-bin-over', over);
        }
        // INSERTION PREVIEW cho CẢ NHÓM — ô đã resolve nguyên tử
        if (previews.length) {
          const aCell = makeDeskGrid(M).cellAt(anchor.x0 + dx, anchor.y0 + dy);
          const res = resolveGroup(aCell);
          members.forEach((m, i) => {
            const P = makeDeskGrid(M).px(res[m.id]);
            previews[i].style.left = P.x + 'px'; previews[i].style.top = P.y + 'px';
            previews[i].style.display = 'block';
          });
        }
      };
      const up = ev => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        previews.forEach(pv => pv.remove());
        if (!dragging) return;
        members.forEach(m => m.el.classList.remove('dragging'));
        // ═══ THẢ LÊN RECYCLE BIN ═══ xoá qua service ADR-20: shortcut chỉ mất shortcut,
        // file/folder thật vào thùng rác và Restore được. Không bao giờ đụng target của shortcut.
        const binEl0 = deskIcons.querySelector('[data-sys="Trash"]');
        if (binEl0) {
          binEl0.classList.remove('dd-bin-over');
          const br = binEl0.getBoundingClientRect();
          const onBin = ev.clientX >= br.left && ev.clientX <= br.right &&
                        ev.clientY >= br.top && ev.clientY <= br.bottom;
          // This PC / Recycle Bin là shortcut hệ thống: không kéo vào thùng rác được
          const victims = members.filter(m => deskDeletable(m.id)).map(m => m.id.slice(5));
          if (onBin && victims.length) {
            members.forEach(m => { m.el.style.left = m.x0 + 'px'; m.el.style.top = m.y0 + 'px'; });
            deskBinDropAt = Date.now();          // renderShell gắn class cho thùng rác dựng lại
            binEl0.classList.add('dd-bin-drop');
            setTimeout(() => {
              deskBinDropAt = 0;
              deskIcons.querySelector('[data-sys="Trash"]')?.classList.remove('dd-bin-drop');
            }, BIN_DROP_MS);
            rbDelete(victims.map(nm => ({ name: nm, dir: 'Desktop' })));
            setTimeout(() => members.forEach(m => { m.el.__didDrag = false; }), 50);
            return;
          }
        }
        const posMap = uiGet('deskIconPos', {});
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        // UNDO: MỘT op nhóm — vị trí cũ của mọi member
        const oldPositions = {};
        for (const m of members) oldPositions[m.id] = posMap[m.id] ? { ...posMap[m.id] } : null;
        const clearDrag = () => setTimeout(() => members.forEach(m => { m.el.__didDrag = false; }), 50);
        if (aa) {                                   // Auto arrange: engine re-compact
          clearDrag();
          renderShell();
          return;
        }
        if (!ag) {                                  // free drag (Align OFF) — cả nhóm giữ offset
          members.forEach(m => {
            const px = Math.max(0, Math.min(m.x0 + dx, sb.width - M.w - 4));
            const py = Math.max(0, Math.min(m.y0 + dy, sb.height - M.h - 60));
            m.el.style.left = px + 'px'; m.el.style.top = py + 'px';
            posMap[m.id] = { px, py };
          });
          uiSet('deskIconPos', posMap);
          pushUndo({ type: 'deskmove', positions: oldPositions });
          clearDrag();
          return;
        }
        // Align ON: resolve nhóm nguyên tử — đúng các ô preview đã hiện
        const aCell = makeDeskGrid(M).cellAt(anchor.x0 + dx, anchor.y0 + dy);
        const res = resolveGroup(aCell);
        members.forEach(m => {
          const P = makeDeskGrid(M).px(res[m.id]);
          m.el.style.left = P.x + 'px'; m.el.style.top = P.y + 'px';
          posMap[m.id] = { c: res[m.id].c, r: res[m.id].r };
        });
        uiSet('deskIconPos', posMap);
        pushUndo({ type: 'deskmove', positions: oldPositions });
        clearDrag();
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
  });
  // ═══ RUBBER-BAND SELECTION (P1): kéo trên nền → rectangle chọn icon ═══
  const rb = document.getElementById('rubberBand');
  const wpEl = document.getElementById('wallpaper');
  wpEl.onpointerdown = e => {
    if (e.button !== 0) return;
    blurAllWindows();               // P2: desktop click = window mất focus (không minimize)
    const sb = screenBounds();
    const x0 = e.clientX - sb.left, y0 = e.clientY - sb.top;
    let active = false;
    const move = ev => {
      const x1 = ev.clientX - sb.left, y1 = ev.clientY - sb.top;
      if (!active && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      active = true;
      const L = Math.min(x0, x1), T = Math.min(y0, y1);
      const W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
      rb.style.cssText = `display:block;left:${L}px;top:${T}px;width:${W}px;height:${H}px`;
      // icon giao với rectangle → selected (live) — ghi vào STATE, DOM sync theo
      deskIcons.querySelectorAll('.dicon').forEach(ic => {
        const ir = ic.getBoundingClientRect();
        const il = ir.left - sb.left, it = ir.top - sb.top;
        const hit = il < L + W && il + ir.width > L && it < T + H && it + ir.height > T;
        const id2 = ic.dataset.iconId;
        if (hit) deskSelection.add(id2); else deskSelection.delete(id2);
        ic.classList.toggle('icon-sel', hit);
      });
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      rb.style.display = 'none';
      // thả chuột GIỮ selection (Win11); click đơn (không kéo) → bỏ chọn
      if (!active) {
        deskSelection.clear(); deskFocusId = null;
        deskIcons.querySelectorAll('.dicon').forEach(x => x.classList.remove('icon-sel', 'icon-focus'));
      }
      persistDeskSel();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  // MỌI icon desktop là một entry trong thư mục Desktop (kể cả This PC / Recycle Bin)
  deskIcons.querySelectorAll('[data-file]').forEach(b => {
    const f = dirList('Desktop').find(x => x.name === b.dataset.file);
    if (!f) return;
    b.onclick = e => {
      e.stopPropagation(); if (b.__didDrag) return;
      if (e.shiftKey) rangeSelect(b); else selectIcon(b, e.ctrlKey);
    };
    b.ondblclick = () => { if (b.__didDrag) return; openEntry(f, 'Desktop'); };
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation(); selectIcon(b);
      // Recycle Bin: menu riêng của Windows (Empty / Restore all / Properties)
      if (b.dataset.sys === 'Trash') {
        const n = dirList('Trash').length;
        showCtxMenu(e.clientX, e.clientY, [
          { icon: 'open', label: 'Open', action: () => { navTo('Trash'); launch('files'); } },
          { icon: 'delete', label: 'Empty Recycle Bin', disabled: !n, action: () => rbEmpty() },
          { icon: 'restore', label: 'Restore all items', disabled: !n, action: () => rbRestoreAll() },
          { sep: true },
          { icon: 'info', label: 'Properties', action: () => rbShowProperties() },
        ]);
        return;
      }
      if (b.dataset.sys === 'This PC') {
        showCtxMenu(e.clientX, e.clientY, [
          { icon: 'open', label: 'Open', action: () => { navTo('This PC'); launch('files'); } },
          { icon: 'settings', label: 'Manage', action: () => settingsGoto('system') },
          { sep: true },
          { icon: 'info', label: 'Properties', action: () => settingsGoto('about') },
        ]);
        return;
      }
      // menu file desktop nhưng Rename phải mở INLINE RENAME trên desktop (fix QA)
      const items = fileCtxItems(f, 'Desktop');
      const iconrow = items.find(x => x.iconrow);
      if (iconrow) {
        const ren = iconrow.iconrow.find(x => x.tip?.includes('Rename'));
        if (ren) ren.action = () => deskInlineRename(b, f);
      }
      showCtxMenu(e.clientX, e.clientY, items);
    };
  });
  // ═══ INLINE RENAME trên desktop (F2 / menu) — như Windows thật ═══
  function deskInlineRename(btn, f) {
    const label = [...btn.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
    const inp = document.createElement('input');
    inp.className = 'ren-input ren-desk';
    inp.value = f.name;
    if (label) label.textContent = '';
    btn.appendChild(inp);
    setTimeout(() => {
      inp.focus();
      const d = f.name.lastIndexOf('.');
      inp.setSelectionRange(0, f.type === 'folder' ? f.name.length : (d > 0 ? d : f.name.length));
    }, 20);
    const commit = () => {
      const nv = inp.value.trim();
      if (nv && nv !== f.name) {
        const err = validateRename(nv);
        const dup = dirList('Desktop').some(x => x.name === nv);
        if (err || dup) {
          w11Dialog({ title: 'Rename', icon: 'rename',
            body: esc(err || `The destination already has a file named "${nv}".`),
            buttons: [{ label: 'OK', primary: true, value: 'ok' }] }).then(() => renderShell());
          return;
        }
        // ADR-32 fix (cùng lỗi với Explorer): chốt tên CŨ trước khi store.set,
        // nếu không f.name đã bị đổi và undo ghi from===to ⇒ Undo Rename vô tác dụng.
        const prevName = f.name;
        store.set(st => withDir(st, 'Desktop', ch => {
          const ff = ch.find(x => x.name === prevName);
          if (ff) { ff.name = nv; ff.mtime = clockNow(); }
        }));
        pushUndo({ type: 'rename', dir: 'Desktop', from: prevName, to: nv, file: f });
      } else renderShell();
    };
    inp.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') renderShell();
    };
    inp.onblur = commit;
    inp.onclick = e => e.stopPropagation();
  }
  // ═══ ADR-1v2 DESKTOP KEYBOARD — đầy đủ như Windows:
  // F2 · Delete · Shift+Del · Enter · Space · Ctrl+A/C/X/V/Z · Home/End · Arrows ═══
  deskKeyHandler = e => {
    if (e.target instanceof Element &&
        (e.target.closest('.app-window') || e.target.closest('.w11ctx') ||
         e.target.closest('.props-dlg') || e.target.closest('.w11dlg') ||
         e.target.closest('#startMenu, #taskbar, #deskClose') || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key === 'Enter' && !e.altKey && e.target.matches?.('.dicon') && e.target.dataset.iconId !== deskFocusId) {
      const file = dirList('Desktop').find(entry => entry.name === e.target.dataset.file);
      if (file) { e.preventDefault(); openEntry(file, 'Desktop'); }
      return;
    }
    const allIcons = [...deskIcons.querySelectorAll('.dicon')];
    if (!allIcons.length) return;
    const pm = uiGet('deskIconPos', {});
    const order = id2 => { const p = pm[id2]; return p && p.c !== undefined ? p.c * 1000 + p.r : 99999; };
    const sorted = [...allIcons].sort((a, b2) => order(a.dataset.iconId) - order(b2.dataset.iconId));
    const syncDom = () => allIcons.forEach(x => {
      x.classList.toggle('icon-sel', deskSelection.has(x.dataset.iconId));
      x.classList.toggle('icon-focus', deskFocusId === x.dataset.iconId);
    });
    const selFiles = () => dirList('Desktop').filter(f => deskSelection.has('file:' + f.name));
    // ---- Ctrl+A: chọn tất cả ----
    if (e.ctrlKey && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      deskSelection = new Set(allIcons.map(x => x.dataset.iconId));
      syncDom(); persistDeskSel(); return;
    }
    // ---- Ctrl+C / Ctrl+X: file desktop vào clipboard shell ----
    if (e.ctrlKey && (e.key === 'c' || e.key === 'x')) {
      const fs2 = selFiles();
      if (!fs2.length) return;
      e.preventDefault();
      setClipboard(fs2.map(f => structuredClone(f)), e.key === 'x', 'Desktop');
      return;
    }
    // ---- Ctrl+V: paste vào Desktop ----
    if (e.ctrlKey && e.key === 'v' && !e.altKey) {
      if (!clipboard) return;
      e.preventDefault();
      pasteClipboard('Desktop');
      return;
    }
    // ---- Ctrl+Z: undo shell (rename/delete/move desktop dùng chung stack) ----
    if (e.ctrlKey && e.key === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); return; }
    // ADR-32: Redo — Ctrl+Y và Ctrl+Shift+Z (Windows chấp nhận cả hai)
    if (e.ctrlKey && (e.key === 'y' || e.key === 'Y' || (e.shiftKey && (e.key === 'z' || e.key === 'Z')))) {
      e.preventDefault(); doRedo(); return;
    }
    // ---- Arrow navigation: di chuyển focus theo GRID (không phải thứ tự DOM) ----
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      let next = null;
      if (e.key === 'Home') next = sorted[0];
      else if (e.key === 'End') next = sorted[sorted.length - 1];
      else if (!deskFocusId) next = sorted[0];
      else {
        const cur = pm[deskFocusId];
        if (cur && cur.c !== undefined) {
          const want = { c: cur.c, r: cur.r };
          if (e.key === 'ArrowUp') want.r--;
          if (e.key === 'ArrowDown') want.r++;
          if (e.key === 'ArrowLeft') want.c--;
          if (e.key === 'ArrowRight') want.c++;
          next = allIcons.find(x => {
            const p = pm[x.dataset.iconId];
            return p && p.c === want.c && p.r === want.r;
          }) || null;
          // Windows: không có icon đúng ô → tìm icon GẦN NHẤT theo hướng đó
          if (!next) {
            let bd = Infinity;
            for (const x of allIcons) {
              const p = pm[x.dataset.iconId];
              if (!p || p.c === undefined) continue;
              const dc = p.c - cur.c, dr = p.r - cur.r;
              const inDir = (e.key === 'ArrowUp' && dr < 0) || (e.key === 'ArrowDown' && dr > 0) ||
                            (e.key === 'ArrowLeft' && dc < 0) || (e.key === 'ArrowRight' && dc > 0);
              if (!inDir) continue;
              const d0 = dc * dc + dr * dr;
              if (d0 < bd) { bd = d0; next = x; }
            }
          }
        } else next = sorted[0];
      }
      if (next) {
        deskFocusId = next.dataset.iconId;
        if (e.shiftKey && deskAnchorId) {
          const ai = sorted.findIndex(x => x.dataset.iconId === deskAnchorId);
          const bi = sorted.findIndex(x => x === next);
          const [lo, hi] = ai < bi ? [ai, bi] : [bi, ai];
          deskSelection = new Set(sorted.slice(lo, hi + 1).map(x => x.dataset.iconId));
        } else if (!e.ctrlKey) {
          deskSelection = new Set([deskFocusId]);
          deskAnchorId = deskFocusId;
        }
        syncDom();
      }
      return;
    }
    // ---- Space: Ctrl+Space TOGGLE · Space plain CHỌN icon focus (Windows) ----
    if (e.key === ' ' && deskFocusId) {
      e.preventDefault();
      if (e.ctrlKey) {
        deskSelection.has(deskFocusId) ? deskSelection.delete(deskFocusId) : deskSelection.add(deskFocusId);
      } else {
        deskSelection.add(deskFocusId);       // Space plain = thêm chọn (Windows)
      }
      syncDom(); persistDeskSel(); return;
    }
    // ---- các phím cần selection file ----
    const files = selFiles();
    const selBtns = allIcons.filter(x => deskSelection.has(x.dataset.iconId) && x.dataset.file);
    // ADR-41: parity với Explorer — Ctrl+Shift+N tạo folder ngay trên Desktop.
    // Dùng CHUNG newEntry() nên tự có Undo (ADR-32) + inline rename như Windows.
    if (e.ctrlKey && e.shiftKey && (e.key === 'N' || e.key === 'n')) {
      e.preventDefault(); newFileOnDesk('folder'); return;
    }
    // ADR-41: Alt+Enter mở Properties (Explorer đã có, Desktop thì chưa).
    // File/folder → showProperties chung; icon app → đúng nhánh Properties của menu chuột phải.
    if (e.altKey && e.key === 'Enter') {
      // Recycle Bin có hộp Properties RIÊNG (ADR-20) — phải xét trước nhánh file chung,
      // vì giờ nó cũng là một entry trong thư mục Desktop.
      const b3 = allIcons.find(x => deskSelection.has(x.dataset.iconId) && x.dataset.sys === 'Trash');
      if (b3) { e.preventDefault(); rbShowProperties(); return; }
      if (files.length === 1) { e.preventDefault(); showProperties(files[0], 'Desktop'); return; }
    }
    // This PC / Recycle Bin không đổi tên / xoá được
    const userFiles = files.filter(f => !f.system);
    if (e.key === 'F2' && files.length === 1 && !files[0].system) {
      e.preventDefault();
      deskInlineRename(selBtns[0], files[0]);
    } else if (e.key === 'Delete' && userFiles.length) {
      e.preventDefault();
      // ADR-20: cả hai nhánh qua rb pipeline (Shift = permanent, confirm trong rbDelete)
      rbDelete(userFiles.map(f => ({ name: f.name, dir: 'Desktop' })), { permanent: e.shiftKey })
        .then(ok => { if (ok) { deskSelection.clear(); persistDeskSel(); renderShell(); } });
    } else if (e.key === 'Enter' && files.length >= 1) {
      e.preventDefault();
      openEntry(files[0], 'Desktop');
    }
  };
  // ═══ WINDOWS: INCREMENTAL SEARCH — gõ chữ cái trên desktop nhảy tới icon
  // khớp prefix; gõ tiếp trong 1s nối chuỗi (type-select như Explorer/Desktop thật)
  deskTypeHandler = e => {
    if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey) return;
    // ISSUE-3: SPACE là phím SELECT trên Windows (không phải ký tự type-select).
    // Windows dùng "Ctrl+Space" toggle và Space chọn item focus — cả hai do
    // deskKeyHandler xử lý. Type-select bỏ qua Space, KHÔNG reset buffer
    // (timeout 1s tự lo — hành vi lặp phím sau đó không đổi).
    if (e.key === ' ') return;
    if (e.target instanceof Element &&
        (e.target.closest('.app-window') || e.target.closest('.w11ctx') ||
         e.target.closest('#startMenu') || e.target.closest('.w11dlg-wrap') ||
         e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const now = Date.now();
    if (now - _typeSelLast > 1000) _typeSelBuf = '';
    _typeSelBuf += e.key.toLowerCase();
    _typeSelLast = now;
    const icons = [...deskIcons.querySelectorAll('.dicon')];
    const hit = icons.find(b => b.textContent.trim().toLowerCase().startsWith(_typeSelBuf));
    if (hit) {
      deskSelection = new Set([hit.dataset.iconId]);        // qua STATE (source of truth)
      deskFocusId = hit.dataset.iconId; deskAnchorId = hit.dataset.iconId;
      icons.forEach(x => {
        x.classList.toggle('icon-sel', deskSelection.has(x.dataset.iconId));
        x.classList.toggle('icon-focus', deskFocusId === x.dataset.iconId);
      });
      persistDeskSel();
    }
  };
  // (bỏ chọn khi click nền do rubber-band up() xử lý)
  const wp = document.getElementById('wallpaper');
  // WIN11 desktop right-click
  // ADR-1: Sort by = one-shot arrange qua engine (sort → gán ô tuần tự → persist)
  const deskSortBy = key => {
    const files = dirList('Desktop');
    const sorted = [...files].sort((a, b) => {
      if (key === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true });
      if (key === 'size') return ((a.content || '').length) - ((b.content || '').length);
      if (key === 'type') return (a.name.split('.').pop() || '').localeCompare(b.name.split('.').pop() || '');
      return (a.mtime || 0) - (b.mtime || 0);
    });
    const posMap = {};
    const g2 = makeDeskGrid(DESK_SIZES[uiGet('deskView', 'medium')] || DESK_SIZES.medium);
    // Windows giữ icon hệ thống (This PC / Recycle Bin) ở đầu, phần còn lại theo khoá sort
    for (const f of sorted.filter(x => x.system)) posMap['file:' + f.name] = g2.claim(null);
    for (const f of sorted.filter(x => !x.system)) posMap['file:' + f.name] = g2.claim(null);
    uiSet('deskIconPos', posMap);
    uiSet('deskSortMode', key);         // persist sort mode
    renderShell();
  };
  const viewSize = (label, v) => ({ label, check: uiGet('deskView', 'medium') === v,
    action: () => { uiSet('deskView', v); renderShell(); } });
  // ═══ THẢ FILE THẬT TỪ MÁY HOST XUỐNG DESKTOP ═══ (import vào fs ảo, không upload)
  const screenEl0 = document.getElementById('screenEl');
  const tipEl = document.getElementById('hostDropTip');
  let hostDragDepth = 0;
  const hostDragOff = () => { hostDragDepth = 0; screenEl0.classList.remove('host-drop'); };
  screenEl0.ondragenter = e => {
    if (!hostDropHasFiles(e)) return;
    e.preventDefault(); hostDragDepth++;
    if (tipEl) tipEl.textContent = 'Drop to copy into Desktop';
    screenEl0.classList.add('host-drop');
  };
  screenEl0.ondragover = e => {
    if (!hostDropHasFiles(e)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  };
  screenEl0.ondragleave = e => {
    if (!hostDropHasFiles(e)) return;
    if (--hostDragDepth <= 0) hostDragOff();
  };
  screenEl0.ondrop = async e => {
    if (!hostDropHasFiles(e)) return;
    e.preventDefault(); hostDragOff();
    // thả lên một cửa sổ Explorer đang mở ⇒ vào ĐÚNG thư mục đang xem, ngược lại vào Desktop
    const overExp = e.target instanceof Element ? e.target.closest('.app-window') : null;
    const expWin = overExp && winOfApp('files') !== null && overExp === windows.get(winOfApp('files'))?.el;
    const dest = expWin ? (filesStateOf(winOfApp('files')).dir || 'Desktop') : 'Desktop';
    const names = await hostImportFiles(e.dataTransfer.files, fsWritable(dest) ? dest : 'Desktop');
    if (names.length) audio.click();
  };
  wp.oncontextmenu = e => {
    e.preventDefault();
    // Undo label tính LÚC MỞ MENU (không phải lúc render shell) — "Undo Rename/Delete/Move"
    // ADR-32: nhãn qua helper chung — trước đây 'new'/'paste'/'deskmove' đều hiện sai "Delete"
    const undoTop = undoPeek();
    const undoLabel = undoTop ? 'Undo ' + undoLabelOf(undoTop) : 'Undo';
    const redoTop = redoPeek();
    const redoLabel = redoTop ? 'Redo ' + undoLabelOf(redoTop) : 'Redo';
    showCtxMenu(e.clientX, e.clientY, [
      { icon: 'eye', label: 'View', submenu: [
          viewSize('Large icons', 'large'),
          viewSize('Medium icons', 'medium'),
          viewSize('Small icons', 'small'),
          { sep: true },
          { label: 'Auto arrange icons', check: uiGet('deskAutoArrange', false), action: () => {
              uiSet('deskAutoArrange', !uiGet('deskAutoArrange', false)); renderShell(); } },
          { label: 'Align icons to grid', check: uiGet('deskAlignGrid', true), action: () => {
              uiSet('deskAlignGrid', !uiGet('deskAlignGrid', true)); renderShell(); } },
          { sep: true },
          { label: 'Show desktop icons', check: uiGet('deskShowIcons', true), action: () => {
              uiSet('deskShowIcons', !uiGet('deskShowIcons', true)); renderShell(); } } ] },
      { icon: 'sort', label: 'Sort by', submenu: [
          { label: 'Name', check: uiGet('deskSortMode', null) === 'name', action: () => deskSortBy('name') },
          { label: 'Size', check: uiGet('deskSortMode', null) === 'size', action: () => deskSortBy('size') },
          { label: 'Item type', check: uiGet('deskSortMode', null) === 'type', action: () => deskSortBy('type') },
          { label: 'Date modified', check: uiGet('deskSortMode', null) === 'date', action: () => deskSortBy('date') } ] },
      { icon: 'refresh', label: 'Refresh', action: () => renderShell() },
      // ADR-23: CHỈ hiện khi slideshow (Win11 thật)
      ...(persGet().bgMode === 'slideshow' ? [{ icon: 'view', label: 'Next desktop background',
        action: () => persSlideNext() }] : []),
      { sep: true },
      { icon: 'paste', label: 'Paste', shortcut: 'Ctrl+V', disabled: !clipboard,
        action: () => pasteClipboard('Desktop') },
      { label: 'Paste shortcut', disabled: !clipboard, action: () => {
          // tạo SHORTCUT THẬT trỏ tới file trong clipboard (entry {shortcut, target})
          if (!clipboard?.files?.length) return;
          store.set(st => withDir(st, 'Desktop', ch => {
            for (const f of clipboard.files) {
              let n = f.name.replace(/\.[^.]+$/, '') + ' - Shortcut', i = 2;
              while (ch.some(x => x.name === n)) n = f.name.replace(/\.[^.]+$/, '') + ' - Shortcut (' + (i++) + ')';
              ch.push({ name: n, type: 'file', shortcut: true,
                target: (clipboard.fromDir || 'Documents') + '/' + f.name, content: '', mtime: Date.now() });
            }
          }));
        } },
      { icon: 'undo', label: undoLabel, shortcut: 'Ctrl+Z', disabled: !undoCanUndo(),
        action: () => doUndo() },
      { icon: 'undo', label: redoLabel, shortcut: 'Ctrl+Y', disabled: !undoCanRedo(),
        action: () => doRedo() },
      { sep: true },
      { icon: 'plus', label: 'New', submenu: [
          { icon: 'foldernew', label: 'Folder', action: () => newFileOnDesk('folder') },
          { icon: 'link', label: 'Shortcut', action: async () => {
              // wizard rút gọn: nhập path đích (validate qua fsResolve) → shortcut thật
              const res = await w11Dialog({ title: 'Create Shortcut', icon: 'link',
                body: 'Type the location of the item:',
                input: { value: 'C:\\Users\\user\\Documents\\notes.txt' },
                buttons: [{ label: 'Create', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
              if (res.value !== 'ok') return;
              const canon = fsCanon(res.input);
              const parent = canon.includes('/') ? canon.slice(0, canon.lastIndexOf('/')) : null;
              const fname = canon.includes('/') ? canon.slice(canon.lastIndexOf('/') + 1) : canon;
              const exists = parent ? fsList(store.get().fs, parent).some(x => x.name === fname)
                : !!fsResolve(store.get().fs, canon);
              if (!exists) {
                await w11Dialog({ title: 'Create Shortcut', icon: 'link',
                  body: `The file <b>${esc(res.input)}</b> cannot be found.`,
                  buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
                return;
              }
              store.set(st => withDir(st, 'Desktop', ch => {
                let n = fname.replace(/\.[^.]+$/, '') + ' - Shortcut', i = 2;
                while (ch.some(x => x.name === n)) n = fname.replace(/\.[^.]+$/, '') + ' - Shortcut (' + (i++) + ')';
                ch.push({ name: n, type: 'file', shortcut: true, target: canon, content: '', mtime: Date.now() });
              }));
            } },
          { sep: true },
          { icon: 'file', label: 'Text Document', action: () => newFileOnDesk('.txt') },
          { icon: 'file', label: 'Markdown Document', action: () => newFileOnDesk('.md') },
          { icon: 'file', label: 'JSON File', action: () => newFileOnDesk('.json') },
        ] },
      { sep: true },
      { icon: 'terminal', label: 'Open in Terminal', action: () => termOpenAt('Desktop') },
      { icon: 'display', label: 'Display settings', action: () => settingsGoto('personal') },
      { icon: 'personalize', label: 'Personalize', action: () => settingsGoto('personal') },
      { sep: true },
      { icon: 'more', label: 'Show more options', shortcut: 'Shift+F10', submenu: [
        { icon: 'chart', label: 'Task Manager', shortcut: 'Ctrl+Shift+Esc', action: () => launch('taskmgr') },
        { icon: 'gear', label: 'Taskbar settings', action: () => settingsGoto('personal') },
        { icon: 'display', label: 'Screen resolution & scale', action: () => settingsGoto('system') },
        { sep: true },
        { icon: 'refresh', label: 'Refresh desktop', action: () => renderShell() },
        { icon: 'delete', label: 'Empty Recycle Bin', disabled: !dirList('Trash').length, action: () => rbEmpty() },
      ] },
    ]);
  };
  // P3: "New" trên desktop tạo file VÀO fs.Desktop → icon hiện ngay trên desktop
  function newFileOnDesk(ext) {
    let made = '';
    store.set(st => withDir(st, 'Desktop', ch => {
      if (ext === 'folder') {
        let n = 'New folder', i = 2;
        while (ch.some(x => x.name === n)) n = `New folder (${i++})`;
        ch.push({ name: n, type: 'folder', children: [], mtime: Date.now() });
        made = n;
      } else {
        const base = ext === '.txt' ? 'New Text Document' : ext === '.md' ? 'New Markdown Document' : 'New JSON File';
        let n = base + ext, i = 2;
        while (ch.some(x => x.name === n)) n = base + ' (' + (i++) + ')' + ext;
        ch.push({ name: n, type: 'file', content: '', mtime: Date.now() });
        made = n;
      }
    }));
    // ADR-41: Undo phải phủ cả "New" trên Desktop (Explorer đã có qua newEntry) — ADR-32
    if (made) pushUndo({ type: 'new', dir: 'Desktop', name: made });
    // Windows: file mới trên desktop vào THẲNG chế độ rename
    setTimeout(() => {
      const btn = deskIcons.querySelector(`[data-file="${CSS.escape(made)}"]`);
      const f = dirList('Desktop').find(x => x.name === made);
      if (btn && f) { deskSelection = new Set(['file:' + made]); deskInlineRename(btn, f); }
    }, 60);
  }
  // ═══ ADR-3: taskbar = pinned ∪ running (BẤT BIẾN: app đang chạy LUÔN có icon).
  // Sửa tận gốc bug "VS Code/Notepad biến mất sau minimize" — trước đây danh sách CỨNG.
  // AUDIT-FIX (fault injection): pinned list persist có thể chứa id KHÔNG còn trong
  // registry (app đổi tên/gỡ giữa 2 phiên bản, profile cũ, state hỏng) hoặc phần tử
  // null. Trước đây APPS[id].name ném TypeError ngay trong renderShell → taskbar
  // trắng + store.set ném theo (mọi state change chết). Lọc về id hợp lệ.
  const tbPinnedRaw = uiGet('tbPinned', TB_PIN_DEFAULT);
  const tbPinnedList = (Array.isArray(tbPinnedRaw) ? tbPinnedRaw : TB_PIN_DEFAULT).filter(id => APPS[id] && appInstalled(id));
  // ADR-34: taskbar chỉ hiện app đang chạy TRÊN DESKTOP HIỆN HÀNH (Win11 default:
  // "Show all the open windows on the taskbar" = On this desktop only).
  // ADR-57 Phase 8: taskbar GỘP THEO APP (đúng Windows) — N cửa sổ Notepad vẫn là MỘT nút.
  // Trước Phase 8 mỗi winId là một appId nên danh sách không đổi; từ Phase 8 phải khử trùng.
  const tbRunning = [...new Set([...windows.keys()].filter(id => vdeskOnCur(id)).map(id => appOfWin(id) ?? id))];
  const tbAppIds = [...tbPinnedList, ...tbRunning.filter(id => !tbPinnedList.includes(id) && APPS[id])];
  const tbBtn = id => {
    // `id` ở đây là APP id. Cửa sổ của app trên desktop hiện hành:
    const wins = winsOfApp(id).filter(vdeskOnCur);
    const w = wins.length ? windows.get(wins[0]) : null;
    const anyOpen = wins.some(k => !windows.get(k)?.minimized);
    const isFocused = wins.includes(focusedWinId);
    const cls = w ? (!anyOpen ? 'running' : (isFocused ? 'running active-app' : 'running')) : '';
    // N>1 ⇒ chỉ báo xếp chồng (Windows vẽ vạch đôi dưới nút)
    const stacked = wins.length > 1 ? ' stacked' : '';
    // Windows vẽ HUY HIỆU số trên nút taskbar (Edge = số tải đang chạy) và VÒNG TIẾN TRÌNH khi tải.
    let badge = '', ring = '';
    if (id === 'edge') {
      const act = edgeDlsGet().filter(x => x.state === 'downloading');
      if (act.length) {
        const pct = Math.round(act.reduce((n, x) => n + x.received / x.size, 0) / act.length * 100);
        ring = `<span class="tb-dlring" style="--dl:${pct}%"></span>`;
        badge = `<span class="tb-badge">${act.length}</span>`;
      }
    }
    return `<button class="tb-ico ${cls}${stacked}" data-l="${id}" title="${APPS[id].name}${wins.length > 1 ? ` (${wins.length} windows)` : ''}">${appIcon(id, 22)}${ring}${badge}</button>`;
  };
  // P7: taskbar layout Win11 — Start · Search · Task View · Widgets · pinned
  const taskbar = document.getElementById('taskbar');
  const taskbarFocus = taskbar.contains(document.activeElement) ? document.activeElement : null;
  const taskbarScroll = tbCenter.scrollLeft;
  tbCenter.innerHTML = `
    <button class="tb-ico" id="tbStart" title="Start" aria-controls="startMenu" aria-expanded="${startOpen}">
      <svg width="20" height="20" viewBox="0 0 20 20"><g fill="#4cc2ff">
        <rect x="1" y="1" width="8.4" height="8.4" rx="1"/><rect x="10.6" y="1" width="8.4" height="8.4" rx="1"/>
        <rect x="1" y="10.6" width="8.4" height="8.4" rx="1"/><rect x="10.6" y="10.6" width="8.4" height="8.4" rx="1"/>
      </g></svg></button>
    <button class="tb-ico" id="tbSearch" title="Search" aria-controls="startMenu" aria-expanded="${searchOpen}">${fi('search', 19)}</button>
    <button class="tb-ico" id="tbTaskview" title="Task View">${fi('taskview', 19)}</button>
    <button class="tb-ico" id="tbWidgets" title="Room widgets">${fc('widgets', 19)}</button>
    ${tbAppIds.map(tbBtn).join('')}`;
  // ADR-34: Task View = surface toàn màn hình thật (grid cửa sổ + strip desktop ảo)
  tbCenter.querySelector('#tbTaskview').onclick = e => {
    e.stopPropagation(); audio.click();
    toggleTaskView();
  };
  tbCenter.querySelector('#tbWidgets').onclick = e => {
    e.stopPropagation(); audio.click();
    const t = store.get().time;
    showCtxMenu(e.clientX - 120, e.clientY - 140, [
      { icon: 'clock', label: `<b>${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</b>`, disabled: true },
      { sep: true },
      { icon: t === 'day' ? 'display' : 'moon', label: t === 'day' ? 'Daytime in the room' : 'Nighttime in the room', disabled: true },
      { icon: 'chart', label: `PC uptime: ${(() => {
          const ms = Date.now() - sessionStartedAt;
          const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
          return h ? `${h}h ${m}m` : m ? `${m}m ${sec}s` : `${sec}s`;
        })()}`, action: () => launch('taskmgr') },
      { icon: 'display', label: `Windows 11 Pro · ${[...windows.keys()].length} window(s) open`, action: () => settingsGoto('about') },
    ]);
  };
  taskbar.oncontextmenu = e => {
    if (e.target.closest('.tb-ico')) return;
    e.preventDefault();
    // menu mọc LÊN TRÊN từ taskbar (bounds-clamp tự kéo lên vì đụng mép dưới)
    showCtxMenu(e.clientX, e.clientY, [
      { icon: 'chart', label: APPS.taskmgr.name, shortcut: 'Ctrl+Shift+Esc', action: () => launch('taskmgr') },
      { sep: true },
      { icon: 'gear', label: 'Taskbar settings', action: () => settingsGoto('personal') },
    ]);
  };
  tbCenter.querySelector('#tbStart').onclick = () => { audio.click(); toggleStartMenu(); };
  tbCenter.querySelector('#tbSearch').onclick = () => {
    audio.click();
    searchOpen = !searchOpen; startOpen = false;
    if (searchOpen) { searchQ = ''; searchSelIdx = 0; }   // Win11: mở lại = box trống + focus đầu (ADR-22)
    renderShell();
  };
  tbCenter.querySelectorAll('[data-l]').forEach(b => {
    b.onclick = () => {
      hideTbPreview();
      const appId = b.dataset.l;
      audio.click();
      // ADR-57 Phase 9: `data-l` là APP id. Chọn cửa sổ tác động:
      //  N==0 → launch · N==1 → CHÍNH XÁC máy trạng thái ADR-3 cũ · N>1 → mở danh sách instance.
      const wins = winsOfApp(appId).filter(vdeskOnCur);
      if (wins.length > 1) { showTbPreview(b, wins); return; }   // Windows: bấm nhóm = hiện danh sách
      const id = wins.length ? wins[0] : appId;
      const w = windows.get(id);
      // ADR-3 máy trạng thái Windows: not-running→launch · minimized→restore+focus
      // · running-not-focused→bring-to-front · focused→minimize
      // AUDIT-FIX (bug A): trong 180ms animation minimize, w.minimized VẪN false và
      // focusedWinId ĐÃ null → nhánh cũ rơi vào minimizeWin (no-op vì đang minimize)
      // → click của user bị nuốt, rồi timer cũ ẩn cửa sổ. Cửa sổ đang-minimize phải
      // được coi như ĐÃ minimized ⇒ restore.
      if (!w || w._closing) launch(appId);     // AUDIT-FIX (bug C): đang đóng = coi như đã đóng
      else if (w.minimized || w._minT) restoreWin(id);
      else if (focusedWinId !== id) restoreWin(id);            // bring-to-front (fix bug minimize nhầm)
      else minimizeWin(id);
    };
    // ADR-55: thả file lên nút taskbar ⇒ mở bằng app đó (launch nếu chưa chạy)
    ddRegisterTarget(b, {
      accept: () => !!APPS[b.dataset.l]?.openFile,
      effect: 'copy',
      cls: 'dd-tb-over',
      onDrop: entries => ddOpenWith(entries, b.dataset.l),
    });
    // ═══ P3: HOVER PREVIEW — delay 400ms như Win11, thumbnail + title, click focus ═══
    b.addEventListener('mouseenter', () => {
      clearTimeout(tbPrevTimer);
      // ADR-57 Phase 9: hover nhóm ⇒ preview MỌI cửa sổ của app (N==1 giữ nguyên markup cũ)
      const wins = winsOfApp(b.dataset.l).filter(vdeskOnCur);
      if (!wins.length) { hideTbPreview(); return; }       // app không chạy → không preview
      tbPrevTimer = setTimeout(() => showTbPreview(b, wins), 400);
    });
    b.addEventListener('mouseleave', () => {
      clearTimeout(tbPrevTimer);
      tbPrevHide = setTimeout(hideTbPreview, 300);
    });
    // WIN11: right-click icon taskbar = JUMP LIST per-app (PASS3 P4):
    // Explorer → recent folders; Terminal → recent commands; VS Code → recent files
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const id = b.dataset.l;
      // ADR-57 Phase 9: `id` là APP id; cửa sổ của app trên desktop hiện hành
      const jlWins = winsOfApp(id).filter(vdeskOnCur);
      const w = jlWins.length ? windows.get(jlWins[0]) : null;
      // ADR-9: jump list = provider của app trong registry (không if-branch per-app)
      const recentSection = [];
      const jlItems = APPS[id].jumpList ? APPS[id].jumpList() : [];
      if (jlItems.length) recentSection.push(
        { label: '<b style="font-size:11.5px;color:#5f6b78">Recent</b>', disabled: true },
        ...jlItems,
        { sep: true });
      showCtxMenu(e.clientX, e.clientY, [
        ...recentSection,
        { icon: 'maximize', label: APPS[id].name, action: () => launch(id) },
        { sep: true },
        (() => {
          const pinned0 = uiGet('tbPinned', TB_PIN_DEFAULT);
          const isPinned = pinned0.includes(id);
          return { icon: 'link', label: isPinned ? 'Unpin from taskbar' : 'Pin to taskbar', action: () => {
            uiSet('tbPinned', isPinned ? pinned0.filter(x => x !== id) : [...pinned0, id]);
            renderShell();
          } };
        })(),
        // app bật multiInstance ⇒ có mục mở cửa sổ mới (đúng Windows)
        ...(APPS[id].multiInstance ? [{ icon: 'maximize', label: 'New window',
          action: () => launch(id, { newInstance: true }) }] : []),
        ...(jlWins.length > 1
          ? [{ icon: 'close', label: `Close all ${jlWins.length} windows`,
               action: () => jlWins.forEach(k => closeWin(k)) }]
          : (w ? [{ icon: 'close', label: 'Close window', action: () => closeWin(jlWins[0]) }] : [])),
      ]);
    };
  });

  tbTray.innerHTML = `
    <button class="tb-ico" id="tbChevron" title="Show hidden icons" style="width:26px;font-size:11px">${fi('chevU', 12)}</button>
    <button type="button" class="tray-block" id="trayQuick" title="Quick settings · ${d.pcOnline ? 'Internet access' : 'No internet access'}">
      <span class="${d.pcOnline ? '' : 'net-bad'}">${fi(d.pcOnline ? 'ethernet' : 'nonet', 15)}</span>
      ${fi('volume', 15)}
      <span class="tray-battery">${fi('battery', 15)}</span></button>
    <button type="button" id="trayClock" aria-label="Calendar and notifications, ${escT(clockTime())}, ${escT(clockDateStr())}">
      <span class="tray-time">${clockTime()}</span><span class="tray-date"><br><span>${clockDateStr()}</span></span></button>`;
  tbCenter.scrollLeft = taskbarScroll;
  if (taskbarFocus) {
    const button = taskbarFocus.id ? taskbar.querySelector('#' + taskbarFocus.id)
      : tbCenter.querySelector(`[data-l="${CSS.escape(taskbarFocus.dataset.l || '')}"]`);
    button?.focus({ preventScroll: true });
  }
  // Quick Settings flyout (click cụm mạng/loa) + Calendar flyout (click đồng hồ)
  // P3: chevron ^ = hidden icons flyout (tray overflow như Win11)
  tbTray.querySelector('#tbChevron').onclick = e => {
    e.stopPropagation(); audio.click();
    const ss = store.get(), dd = store.derived();
    const sb = screenBounds();
    showCtxMenu(e.clientX - 90, sb.bottom - 220, [
      { icon: 'volume', label: `Realtek HD Audio Manager \u2014 ${audio.audioGet().muted ? 'Muted' : Math.round(audio.audioGet().master * 100) + '%'}`,
        action: () => settingsGoto('sound') },
      { icon: 'lock', label: 'Windows Security \u2014 No action needed', action: () => settingsGoto('accounts') },
      { icon: 'cloud', label: 'OneDrive \u2014 Not signed in', action: () => { navTo('OneDrive'); launch('files'); } },
      { icon: dd.pcOnline ? 'ethernet' : 'nonet', label: dd.pcOnline ? 'Ethernet \u2014 Connected' : 'Ethernet \u2014 Disconnected',
        action: () => settingsGoto('network') },
    ]);
  };
  tbTray.querySelector('.tray-block').onclick = e => {
    e.stopPropagation();
    toggleQuickSettings();          // PASS3 P5: panel thật thay menu disabled
  };
  tbTray.querySelector('#trayClock').onclick = e => {
    e.stopPropagation();
    toggleCalFlyout();
  };

  if (!startOpen && !searchOpen) {
    dismissStartSurface();
    return;
  }
  startMenu.inert = false;
  startMenu.classList.remove('hidden');
  requestAnimationFrame(() => { if (startOpen || searchOpen) startMenu.classList.add('sm-open'); });
  if (startOpen) renderStartMenu();
  else renderSearch();
}
function dismissStartSurface() {
  startOpen = false; searchOpen = false;
  startMenu.inert = true;
  startMenu.classList.remove('sm-open');
  setTimeout(() => { if (startMenu.inert) startMenu.classList.add('hidden'); }, 180);
  powerFly.classList.add('hidden');
  document.getElementById('tbStart')?.setAttribute('aria-expanded', 'false');
  document.getElementById('tbSearch')?.setAttribute('aria-expanded', 'false');
}

// ---------------- Search (actually searches apps + files + web) ----------------
// ═══ P1 REBUILD: SEARCH SUBSYSTEM — Apps · Files · Folders · Recent · Settings ═══
// Live update, ↑↓ navigation, Enter mở, Esc đóng (light-dismiss đã có sẵn).
let searchSelIdx = 0;


﻿// ============================================================
// SHELL INIT FUNCTIONS (context menu, run dialog, power user menu)
// extracted from desktop.js
// ============================================================
function shellRunDialog() {
  w11Dialog({
    title: 'Run', icon: 'terminal',
    body: '<p style="font-size:12px;margin:0 0 8px">Type the name of a program, folder, or document, and Windows will open it for you.</p><label style="font-size:12px">Open:</label>',
    input: { value: '' },
    buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: null }],
  }).then(res => {
    if (!res || res.value !== 'ok') return;
    const q = (res.input || '').trim();
    if (!q) return;
    const byExe = Object.entries(APPS).find(([, a]) => a.exe && a.exe.toLowerCase() === q.toLowerCase().replace(/\.exe$/, ''));
    const byName = Object.entries(APPS).find(([id, a]) => id === q.toLowerCase() || a.name.toLowerCase() === q.toLowerCase());
    const hit = byExe || byName;
    if (hit) { launch(hit[0]); return; }
    if (fsResolve(store.get().fs, fsCanon(q))) { navTo(fsCanon(q)); launch('files'); return; }
    w11Dialog({ title: 'Run', icon: 'warning',
      body: `<p style="font-size:12px">Windows cannot find &lsquo;${esc(q)}&rsquo;. Make sure you typed the name correctly, and then try again.</p>`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
  });
}
// Win+D — toggle: thu nhỏ tất cả / khôi phục lại đúng bộ cửa sổ vừa thu
let _showDeskStash = null;
function shellShowDesktop() {
  // ADR-34: show-desktop chỉ tác động desktop ảo hiện hành
  const openIds = [...windows.entries()].filter(([id, w]) => !w.minimized && vdeskOnCur(id)).map(([id]) => id);
  if (openIds.length) { _showDeskStash = openIds; openIds.forEach(id => minimizeWin(id)); return; }
  if (_showDeskStash) { _showDeskStash.forEach(id => { if (windows.has(id) && vdeskOnCur(id)) restoreWin(id); }); _showDeskStash = null; }
}
// Win+X — power user menu (mục THẬT, không fake)
function shellPowerUserMenu() {
  const wa = workArea();
  const sb = screenBounds();
  showCtxMenu(sb.left + 8, sb.top + wa.h - 12, [
    { icon: 'gear', label: 'Settings', action: () => launch('settings') },
    { icon: 'folderOpen', label: 'File Explorer', action: () => { navTo('Home'); launch('files'); } },
    { icon: 'terminal', label: 'Terminal', action: () => launch('terminal') },
    { icon: 'chart', label: 'Task Manager', action: () => launch('taskmgr') },
    { sep: true },
    { icon: 'search', label: 'Search', action: () => { startOpen = false; searchOpen = true; searchQ = ''; searchSelIdx = 0; renderShell(); } },
    // ADR-51: Snipping Tool cũng vào Win+X cho dễ tìm (Windows để ở Start/All apps)
    { icon: 'cut', label: 'Snipping Tool', shortcut: 'Win+Shift+S', action: () => launch('snip') },
    { sep: true },
    { icon: 'power', label: 'Shut down or sign out', submenu: [
      { icon: 'lock', label: 'Lock', action: () => powerLock() },
      { icon: 'moon', label: 'Sleep', action: () => powerSleep() },
      { icon: 'power', label: 'Shut down', action: () => powerShutdown() },
      { icon: 'restart', label: 'Restart', action: () => powerRestart() },
    ] },
  ]);
}
// Shift+F10 — phím context menu: mở menu cho item đang chọn (đúng Windows)
function shellContextKey() {
  const sel = document.querySelector('#deskIcons .dicon.icon-sel');
  if (sel && inputActiveScope() === 'desktop') {
    const r = sel.getBoundingClientRect();
    sel.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    return;
  }
  const w = focusedWinId && windows.get(focusedWinId);
  if (w) {
    const r = w.el.getBoundingClientRect();
    w.el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 40, clientY: r.top + 60 }));
  }
}
// Alt+Space — system menu của cửa sổ đang focus (Win11: Restore/Move/Size/Min/Max/Close)
function shellSystemMenu() {
  const id = focusedWinId, rec = id && windows.get(id);
  if (!rec) return;
  const r = rec.el.getBoundingClientRect();
  showCtxMenu(r.left + 6, r.top + 34, [
    { icon: 'restoreDown', label: 'Restore', disabled: !rec.maximized && !rec.minimized,
      action: () => { if (rec.minimized) restoreWin(id); else rec.el.querySelector('[data-c="max"]')?.click(); } },
    { icon: 'minimize', label: 'Minimize', action: () => minimizeWin(id) },
    { icon: 'maximize', label: 'Maximize', disabled: rec.maximized,
      action: () => rec.el.querySelector('[data-c="max"]')?.click() },
    { sep: true },
    { icon: 'close', label: 'Close', shortcut: 'Alt+F4', action: () => closeWin(id) },
  ]);
}


﻿// ============================================================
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
  if (!hit('.snap-assist')) hideSnapAssist();
  // Start / Search: click ngoài menu VÀ ngoài nút mở → đóng
  if ((startOpen || searchOpen) &&
      !hit('#startMenu') && !hit('#powerFlyout') && !hit('#tbStart') && !hit('#tbSearch')) {
    dismissStartSurface();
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
  when: () => startOpen || searchOpen || calFlyoutEl || qsEl || clipHistEl || taskViewEl || live(snapAssistEl) ||
               !powerFly.classList.contains('hidden'),
  run: () => {
    if (taskViewEl) closeTaskView();          // ADR-34
    if (live(snapAssistEl)) { hideSnapAssist(); if (focusedWinId) focusWin(focusedWinId); }
    if (startOpen || searchOpen) { startOpen = false; searchOpen = false; renderShell(); }
    if (calFlyoutEl) closeCalFlyout();
    if (qsEl) closeQuickSettings();
    if (clipHistEl) closeClipHistory(true);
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


﻿// ============================================================
// NETWORK SERVICE (ADR-27) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-27: NETWORK SERVICE ═══════════════
// networkState = store (s.wifi + s.router + s.ethernet + derived.pcOnline) — nguồn duy nhất.
// netSet = CỬA GHI DUY NHẤT cho wifi adapter; mọi surface CHỈ ĐỌC (netGet/netInternet/netReason).
const NET_KNOWN = [                                   // SSID, bars, cần router phòng?
  ['StudyRoom-5G', 4, true], ['StudyRoom-2.4G', 3, true],
  ['VNPT-Home-A8', 2, false], ['Cafe_KoPass', 1, false],
];
let _netHydrated = false;
function netHydrate() {
  if (_netHydrated) return; _netHydrated = true;
  const saved = uiGet('netState', null);
  if (saved) store.set(st => { st.wifi.on = !!saved.wifiEnabled; st.wifi.ssid = saved.ssid || null; });
}
function netGet() {
  netHydrate();
  const s = store.get(), d = store.derived();
  return { wifiOn: s.wifi.on, ssid: s.wifi.ssid, routerOn: s.router.on,
    ethernet: s.ethernet.plugged, online: d.pcOnline,
    wifiLinked: !!(s.wifi.on && s.wifi.ssid && s.router.on) };
}
function netSet(patch) {                              // cửa ghi duy nhất
  netHydrate();
  store.set(st => { Object.assign(st.wifi, patch); });
  const s = store.get();
  uiSet('netState', { wifiEnabled: s.wifi.on, ssid: s.wifi.ssid });
}
function netSubscribe(fn) { return store.subscribe(fn); }
function netScan() {                                  // broadcast thật: router off → StudyRoom-* mất
  const { wifiOn, routerOn } = netGet();
  if (!wifiOn) return [];
  return NET_KNOWN.filter(([, , needRouter]) => !needRouter || routerOn)
    .map(([ssid, bars]) => ({ ssid, bars }));
}
function netSignal(ssid) {
  const hit = netScan().find(n => n.ssid === ssid);
  return hit ? hit.bars : 0;
}
function netConnect(ssid) {
  if (!netScan().some(n => n.ssid === ssid)) return false;   // hết broadcast = không connect được
  netSet({ on: true, ssid });
  return true;
}
function netDisconnect() { netSet({ ssid: null }); }
function netInternet() { return store.derived().pcOnline; }
// lý do offline dùng chung (Edge/…) — MỘT bản logic thay các bản inline
function netReason() {
  const s = store.get();
  if (!s.router.on) return 'Router trong phòng đang tắt.';
  if (!s.ethernet.plugged && !(s.wifi.on && s.wifi.ssid)) return 'Dây Ethernet đã bị rút khỏi PC.';
  return 'Không có kết nối.';
}

function toggleQuickSettings() {
  if (qsEl) { closeQuickSettings(); return; }
  closeCtxMenu(); closeCalFlyout();
  const ss = store.get(), dd = store.derived();
  const au = audio.audioGet();   // ADR-28: đọc service — slider hiện MASTER (giữ vị trí khi mute)
  const vol = Math.round(au.master * 100);
  // ADR-27: tile = WLAN ADAPTER (fix nút chết — trước đây đọc router, không handler)
  const net = netGet();
  const scan = netScan();
  const fly = document.createElement('div');
  fly.className = 'qs-flyout';
  fly.innerHTML = `
    <div class="qs-tiles">
      <div class="qs-tile ${net.wifiOn ? 'on' : ''}" id="qsWifi">
        ${fi('wifi', 17)}<span>${net.wifiLinked ? esc(net.ssid) : 'Wi-Fi'}</span>
        <button class="qs-chev" id="qsWifiList">${fi('chevR', 11)}</button></div>
      <div class="qs-tile ${dd.pcOnline ? 'on' : ''}">${fi('ethernet', 17)}<span>Ethernet</span></div>
      <div class="qs-tile ${ss.time === 'night' ? 'on' : ''}" id="qsNight">${fi('moon', 17)}<span>Night light</span></div>
      <div class="qs-tile ${themeGet().mode === 'dark' ? 'on' : ''}" id="qsTheme">${fi('personalize', 17)}<span>Dark mode</span></div>
      <div class="qs-tile ${a11yGet().highContrast ? 'on' : ''}" id="qsContrast">${fi('view', 17)}<span>Contrast</span></div>
      <div class="qs-tile ${uiGet('settingsToggles', {}).animations === false ? 'on' : ''}" id="qsAnim">${fi('play', 17)}<span>Reduce motion</span></div>
    </div>
    <div class="qs-wifilist hidden" id="qsWifiPanel">
      ${scan.map(({ ssid, bars }) => { const conn = net.wifiLinked && net.ssid === ssid; return `
        <div class="qs-net ${conn ? 'conn' : ''}" data-ssid="${escT(ssid)}">${fi('wifi', 15)}
          <span style="flex:1">${esc(ssid)}${conn ? '<br><small style="color:#9fb2c8">Connected, secured</small>' : ''}</span>
          ${conn ? fi('check', 13) : `<button class="qs-connect" data-conn="${escT(ssid)}">Connect</button>`}</div>`; }).join('')}
      <div style="padding:6px 12px;font-size:10.5px;color:#8a95a3">${
        !net.wifiOn ? 'Wi-Fi đang tắt — bật tile Wi-Fi để quét mạng.'
        : !net.routerOn ? 'Router trong phòng đang TẮT — bật router để thấy mạng "StudyRoom".'
        : ''}</div>
    </div>
    <div class="qs-slider">
      <button class="qs-mute" id="qsMute" title="Mute">${fi('volume', 16)}</button>
      <input type="range" id="qsVol" min="0" max="100" value="${vol}">
      <span id="qsVolVal" style="width:28px;text-align:right;font-size:11.5px">${vol}</span>
    </div>
    <div class="qs-slider">
      <button class="qs-mute" title="Brightness">${fi('display', 16)}</button>
      <input type="range" id="qsBright" min="30" max="100" value="${uiGet('screenBrightness', 100)}">
      <span id="qsBrightVal" style="width:28px;text-align:right;font-size:11.5px">${uiGet('screenBrightness', 100)}</span>
    </div>
    <div class="qs-foot">
      <span>${fi('battery', 15)} 87%</span>
      <button class="qs-gear" id="qsSettings" title="All settings">${fi('gear', 14)}</button>
    </div>`;
  document.getElementById('screenEl').appendChild(fly);
  requestAnimationFrame(() => fly.classList.add('open'));
  // volume slider = WebAudio master gain THẬT
  const rng = fly.querySelector('#qsVol');
  rng.oninput = () => {
    audio.audioVolume(rng.value / 100);   // ADR-28: cửa ghi duy nhất (persist + gain + mirror)
    fly.querySelector('#qsVolVal').textContent = rng.value;
    const hudRng = document.getElementById('rngVol');
    if (hudRng) hudRng.value = rng.value / 100;   // sync HUD 3D
  };
  rng.onchange = () => audio.click();
  // Brightness — lọc THẬT trên #screenEl, persist qua reload
  const bri = fly.querySelector('#qsBright');
  bri.oninput = () => {
    uiSet('screenBrightness', +bri.value);
    fly.querySelector('#qsBrightVal').textContent = bri.value;
    applyScreenBrightness();
  };
  bri.onchange = () => audio.click();
  fly.querySelector('#qsTheme').onclick = () => {
    audio.click();
    themeSet(themeGet().mode === 'dark' ? 'light' : 'dark');
    closeQuickSettings(); toggleQuickSettings();
  };
  fly.querySelector('#qsContrast').onclick = () => {
    audio.click();
    a11ySet({ highContrast: !a11yGet().highContrast });
    closeQuickSettings(); toggleQuickSettings();
  };
  fly.querySelector('#qsAnim').onclick = () => {
    audio.click();
    const tg = uiGet('settingsToggles', { notifications: true, nightlight: false, transparency: true, animations: true });
    tg.animations = tg.animations === false;
    uiSet('settingsToggles', tg);
    applySettingsToggles(tg);
    closeQuickSettings(); toggleQuickSettings();
  };
  // WINDOWS: mute = CỜ — slider GIỮ vị trí (ADR-28 fix: trước đây volume bị ghi 0)
  fly.querySelector('#qsMute').onclick = e => {
    e.stopPropagation();
    audio.audioMute();
    const a2 = audio.audioGet();
    fly.querySelector('#qsMute').style.opacity = a2.muted ? .45 : 1;
    // slider giữ master; HUD phản ánh effective (âm lượng nghe được thật)
    const hudRng = document.getElementById('rngVol');
    if (hudRng) hudRng.value = a2.effective;
  };
  fly.querySelector('#qsMute').style.opacity = au.muted ? .45 : 1;
  fly.querySelector('#qsWifiList').onclick = e => {
    e.stopPropagation();
    fly.querySelector('#qsWifiPanel').classList.toggle('hidden');
  };
  // ADR-27: tile toggle adapter; connect/disconnect qua service (fix 2 nhóm nút chết)
  const qsReopen = () => { closeQuickSettings(); toggleQuickSettings();
    document.querySelector('#qsWifiPanel')?.classList.remove('hidden'); };
  fly.querySelector('#qsWifi').onclick = e => {
    if (e.target.closest('#qsWifiList')) return;
    audio.click(); netSet({ on: !netGet().wifiOn }); qsReopen();
  };
  fly.querySelectorAll('[data-conn]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click(); netConnect(b.dataset.conn); qsReopen();
  });
  fly.querySelectorAll('.qs-net.conn').forEach(x => x.onclick = e => {
    e.stopPropagation(); audio.click(); netDisconnect(); qsReopen();
  });
  fly.querySelector('#qsNight').onclick = () => {
    store.set(s => { s.time = s.time === 'day' ? 'night' : 'day'; });
    closeQuickSettings();
  };
  fly.querySelector('#qsSettings').onclick = () => { closeQuickSettings(); launch('settings'); };
  qsEl = fly;
}



﻿// ============================================================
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


﻿// ============================================================
// TASKBAR PREVIEW + WINDOW SESSION (ADR-26/57) — extracted from taskbar section
// ============================================================
// ============================================================
// TASKBAR / START MENU / PREVIEWS (ADR-26/34/57/58/59) — extracted from desktop.js
// ============================================================
// ============================================================
// TASKBAR HOVER PREVIEW (P3 pass2) — thumbnail cửa sổ như Win11.
// Thumbnail = bản CLONE thu nhỏ DOM cửa sổ thật (transform scale) — không canvas
// screenshot được trong DOM, nhưng đây là nội dung THẬT của cửa sổ, không fake ảnh.
// ============================================================
let tbPrevTimer = null, tbPrevHide = null, tbPrevEl = null;
function hideTbPreview() {
  clearTimeout(tbPrevTimer); clearTimeout(tbPrevHide);
  if (tbPrevEl) { tbPrevEl.classList.remove('open'); const x = tbPrevEl; tbPrevEl = null; setTimeout(() => x.remove(), 140); }
}
// ADR-57 Phase 9: preview nhận MỘT HOẶC NHIỀU winId. N==1 dựng ĐÚNG markup cũ (không diff
// hình ảnh); N>1 dựng danh sách instance như Windows (mỗi cửa sổ một thumbnail + nút đóng).
function showTbPreview(anchor, idOrIds) {
  hideTbPreview();
  const ids = (Array.isArray(idOrIds) ? idOrIds : [idOrIds]).filter(k => windows.has(k));
  if (!ids.length) return;
  const id = ids[0];
  const holder = document.createElement('div');
  holder.className = 'tb-preview' + (ids.length > 1 ? ' multi' : '');
  const oneThumb = k => `<div class="tbp-thumb" data-tbpw="${escT(k)}"></div>`;
  holder.innerHTML = ids.length === 1
    ? `<div class="tbp-head">${appIcon(appOfWin(id), 14)}<span>${esc(winTitleOf(id))}</span>
        <button class="tbp-x" data-tbpx="${escT(id)}" title="Close">${fi('close', 11)}</button></div>
       ${oneThumb(id)}`
    : ids.map(k => `<div class="tbp-item">
        <div class="tbp-head">${appIcon(appOfWin(k), 14)}<span>${esc(winTitleOf(k))}</span>
          <button class="tbp-x" data-tbpx="${escT(k)}" title="Close">${fi('close', 11)}</button></div>
        ${oneThumb(k)}</div>`).join('');
  document.getElementById('screenEl').appendChild(holder);
  holder.querySelectorAll('[data-tbpw]').forEach(t => fillWindowPreview(t, t.dataset.tbpw));
  // vị trí: giữa trên icon, kẹp bounds
  const sb = screenBounds();
  const ar = anchor.getBoundingClientRect();
  const hr = holder.getBoundingClientRect();
  let L = ar.left + ar.width / 2 - hr.width / 2 - sb.left;
  L = Math.max(6, Math.min(L, sb.width - hr.width - 6));
  holder.style.left = L + 'px';
  holder.style.bottom = '54px';
  requestAnimationFrame(() => holder.classList.add('open'));
  holder.addEventListener('mouseenter', () => clearTimeout(tbPrevHide));
  holder.addEventListener('mouseleave', () => { tbPrevHide = setTimeout(hideTbPreview, 250); });
  holder.querySelectorAll('[data-tbpw]').forEach(t => {
    t.onclick = () => { restoreWin(t.dataset.tbpw); hideTbPreview(); };
  });
  holder.querySelectorAll('[data-tbpx]').forEach(x => {
    x.onclick = e => {
      e.stopPropagation();
      closeWin(x.dataset.tbpx);
      // còn cửa sổ khác của cùng app ⇒ vẽ lại danh sách thay vì đóng hẳn preview (Windows)
      const rest = ids.filter(k => k !== x.dataset.tbpx && windows.has(k));
      hideTbPreview();
      if (rest.length) showTbPreview(anchor, rest);
    };
  });
  tbPrevEl = holder;
}

// ============================================================
// QUICK SETTINGS (PASS3 P5) — panel thật kiểu Win11: WiFi list, volume slider
// điều khiển WebAudio THẬT, battery %. Không phải context menu disabled.
// ============================================================
let qsEl = null;
function closeQuickSettings() {
  if (qsEl) { qsEl.classList.remove('open'); const x = qsEl; qsEl = null; setTimeout(() => x.remove(), 150); }
}
// ═══════════════ ADR-27: NETWORK SERVICE ═══════════════
// networkState = store (s.wifi + s.router + s.ethernet + derived.pcOnline) — nguồn duy nhất.
// netSet = CỬA GHI DUY NHẤT cho wifi adapter; mọi surface CHỈ ĐỌC (netGet/netInternet/netReason).











// lý do offline dùng chung (Edge/…) — MỘT bản logic thay các bản inline




// ============================================================
// NOTIFICATION CENTER (FINAL) — toast khi có notification mới (nếu Settings
// bật Notifications) + lịch sử trong panel gộp với Calendar (Win11 gộp 2 cái).
// Nguồn dữ liệu: store.notifications (causal system phòng đã ghi sẵn).
// ============================================================


﻿// ============================================================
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
  return { w: winArea.clientWidth, h: winArea.clientHeight };
}
function fitWindow(el) {
  if (el.classList.contains('max')) return;
  const area = workArea();
  const clamp = (pos, size, available) =>
    Math.min(Math.max(0, parseFloat(pos) || 0), Math.max(0, available - size)) + 'px';
  el.style.left = clamp(el.style.left, el.offsetWidth, area.w);
  el.style.top = clamp(el.style.top, el.offsetHeight, area.h);
}
function snapWindowTo(rec, zone, { assist = true } = {}) {
  const wa = workArea();
  const el = rec.el;
  if (!rec._restoreBounds) {
    const { left, top, width, height } = el.style;
    rec._restoreBounds = { left, top, width, height };
  }
  if (rec.maximized) rec._setMax(false, false);
  rec._snapZone = { ...zone };     // nhớ vùng đang snap để Win+↑/↓ chia tiếp thành góc phần tư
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
    if (id) showSnapAssist(id, zone);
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
    snapZone: rec._snapZone || null, restoreBounds: rec._restoreBounds || null,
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

new ResizeObserver(() => {
  if (!visible) return;
  windows.forEach(rec => {
    if (!rec.maximized && rec._snapZone) snapWindowTo(rec, rec._snapZone, { assist: false });
    else fitWindow(rec.el);
  });
  renderShell();
}).observe(winArea);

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
  const savedPos = wantNew && !wsIsPrimary(winId) ? uiGet(wsKeyInstance(winId), null) : wsGet(winId);
  const scr = document.getElementById('screenEl').getBoundingClientRect();
  if (savedPos) {
    wsApply(winId, el, null);   // geometry; maximized áp sau khi setMax sẵn sàng (dưới)
  } else {
    // DEFAULT GEOMETRY riêng từng app (P2) — như Windows thật, cascade nhẹ
    const g = APPS[appId].geo || { w: 800, h: 540 };
    const n = windows.size;
    const area = workArea();
    const W = Math.min(g.w, area.w), H = Math.min(g.h, area.h);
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
  fitWindow(el);

  el.querySelector('[data-c="x"]').onclick = e => {
    e.stopPropagation(); audio.click(); closeWin(id);          // ADR-3: lifecycle chung
  };
  el.querySelector('[data-c="min"]').onclick = e => {
    e.stopPropagation(); audio.click(); minimizeWin(id);       // ADR-3: lifecycle chung
  };
  const maxBtn = el.querySelector('[data-c="max"]');
  const setMax = (on, animate = true) => {
    rec.maximized = on;
    clearTimeout(el.__sizeT);
    el.classList.toggle('sizing', animate);
    if (animate) el.__sizeT = setTimeout(() => el.classList.remove('sizing'), 240);
    el.classList.toggle('max', on);
    if (!on) fitWindow(el);
    maxBtn.innerHTML = on ? fi('restoreDown', 13) : fi('maximize', 13);
    maxBtn.title = on ? 'Restore Down' : 'Maximize';
  };
  maxBtn.onclick = e => { e.stopPropagation(); audio.click(); hideSnapFlyout(); setMax(!rec.maximized); wsSave(id); };
  // ADR-45: Win+Z cần mở ĐÚNG flyout mà hover nút maximize đang dùng ⇒ lưu seam lại
  // (field phụ trên rec — không đổi identity model của ADR-3).
  rec._snapBtn = maxBtn; rec._setMax = setMax;
  // ADR-26: hydrate maximized (Windows: app đóng khi max → mở lại max)
  rec._restoreBounds = savedPos?.restoreBounds || null;
  if (savedPos?.maximized) setMax(true);
  else if (savedPos?.snapZone) snapWindowTo(rec, savedPos.snapZone, { assist: false });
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
  el.addEventListener('focusin', () => {
    if (focusedWinId !== id && visible && !rec.minimized && !rec._closing && vdeskOnCur(id)) focusWin(id);
  });
  // ADR-55: thả file lên CỬA SỔ app ⇒ mở bằng chính app đó (Windows). Chỉ nhận khi app
  // khai báo openFile trong registry ADR-9 — không ép app không mở được file.
  if (APPS[appId].openFile) ddRegisterTarget(el, {
    cls: 'dd-win-over',
    onDrop: entries => ddOpenWith(entries, appId, id),
  });

  // drag by title bar (like real Windows) + P4: DRAG-TO-EDGE SNAP với preview
  const title = el.querySelector('.app-title');
  title.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.cap')) return;
    e.preventDefault();
    const screenR = document.getElementById('screenEl').getBoundingClientRect();
    const area = winArea.getBoundingClientRect();
    let r = el.getBoundingClientRect();
    let offX = e.clientX - r.left, offY = e.clientY - r.top;
    let dragging = false;
    let edgeZone = null;      // 'left' | 'right' | 'top' — vùng snap đang trỏ
    const move = ev => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
        dragging = true;
        if (rec.maximized || rec._snapZone) {
          const anchor = offX / r.width;
          if (rec._restoreBounds) Object.assign(el.style, rec._restoreBounds);
          rec._restoreBounds = rec._snapZone = null;
          setMax(false, false);
          r = el.getBoundingClientRect();
          offX = r.width * anchor;
        }
      }
      const L = Math.max(0, Math.min(ev.clientX - area.left - offX, area.width - r.width));
      const T = Math.max(0, Math.min(ev.clientY - area.top - offY, area.height - r.height));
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
      if (e.button !== 0 || rec.maximized) return;
      e.stopPropagation(); e.preventDefault();
      focusWin(id);
      const r0 = el.getBoundingClientRect();
      const screenR = winArea.getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY;
      const move = ev => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        let L = r0.left - screenR.left, T = r0.top - screenR.top, W = r0.width, H = r0.height;
        const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
        if (side.includes('e')) W = clamp(r0.width + dx, 280, screenR.width - L);
        if (side.includes('s')) H = clamp(r0.height + dy, 200, screenR.height - T);
        if (side.includes('w')) { const w2 = clamp(r0.width - dx, 280, L + W); L += W - w2; W = w2; }
        if (side.includes('n')) { const h2 = clamp(r0.height - dy, 200, T + H); T += H - h2; H = h2; }
        el.style.left = L + 'px'; el.style.top = Math.max(0, T) + 'px';
        el.style.width = W + 'px'; el.style.height = H + 'px';
        el.style.right = 'auto'; el.style.bottom = 'auto';
        rec._snapZone = rec._restoreBounds = null;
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


﻿// ============================================================
// WINDOW LIFECYCLE (ADR-3: minimize/restore/focus) — extracted from taskbar section
// ============================================================
// ═══ ADR-3: LIFECYCLE — minimize/restore/focus là các đường DUY NHẤT,
// mọi caller (cap button, taskbar, Win+↓, preview, jump list) dùng chung ═══
function minimizeWin(id) {
  const rec = windows.get(id);
  if (!rec || rec.minimized || rec._closing) return;   // AUDIT-FIX (bug C)
  // AUDIT-FIX (bug A): timer 180ms trước đây KHÔNG huỷ được. User bấm minimize
  // rồi bấm taskbar để mở lại trong <180ms → restoreWin chạy TRƯỚC, sau đó timer
  // cũ vẫn nổ và set display:none → cửa sổ BIẾN MẤT dù taskbar báo "running",
  // và mỗi lần click taskbar sau đó lại đảo ngược trạng thái (đo được: flex/none/
  // flex/none). Giữ handle để huỷ tại restoreWin/closeWin.
  rec.el.classList.add('minimizing');
  clearTimeout(rec._minT);
  rec._minT = setTimeout(() => {
    rec._minT = null;
    rec.minimized = true;
    vdeskSyncWin(id);                  // ADR-34: cửa ghi display duy nhất
    rec.el.classList.remove('minimizing');
    if (focusedWinId === id) focusTopWindow();   // Windows: minimize → focus cửa sổ dưới
    renderShell();
  }, 180);
}
function restoreWin(id) {
  const rec = windows.get(id);
  if (!rec || rec._closing) return;        // AUDIT-FIX (bug C)
  // AUDIT-FIX (bug A): huỷ minimize ĐANG BAY trước khi khôi phục — nếu không,
  // timer cũ nổ sau đó và ẩn lại cửa sổ vừa mở.
  const wasPending = !!rec._minT;
  const wasMinimized = rec.minimized;
  if (wasPending) { clearTimeout(rec._minT); rec._minT = null; rec.el.classList.remove('minimizing'); }
  // ADR-34: Windows — mở lại app đang nằm ở desktop khác thì CHUYỂN sang desktop đó
  if (windows.has(id) && !vdeskOnCur(id)) vdeskSwitch(vdeskOf(id));
  if (rec.minimized || wasPending) {
    rec.minimized = false;
    vdeskSyncWin(id);                  // ADR-34: cửa ghi display duy nhất
    rec.el.classList.add('opening');
    clearTimeout(rec._openT);
    rec._openT = setTimeout(() => { rec._openT = null; rec.el.classList.remove('opening'); }, 240);
  }
  fitWindow(rec.el);
  focusWin(id);
  if (wasMinimized) refreshRunningApp(id, rec);
  renderShell();
}
function closeWin(id) {
  const rec = windows.get(id);
  if (!rec || rec._closing) return;
  wsSave(id);              // ADR-26: state cuối (kể cả maximized) sống qua close
  // AUDIT-FIX (bug C): cửa sổ vẫn nằm trong `windows` suốt 160ms animation, nên
  // launch() trong khoảng đó đi nhánh "đã mở" → restoreWin trên một cửa sổ SẮP BỊ
  // XOÁ → click mở lại của user bị NUỐT (đo được: wins=[] sau khi bấm mở).
  // Đánh dấu _closing để launch() biết phải dựng cửa sổ mới.
  rec._closing = true;
  recoverEditorDrafts(id);
  clearTimeout(rec._minT); rec._minT = null;
  rec.el.classList.add('closing');
  rec._closeT = setTimeout(() => {
    rec._closeT = null;
    rec.el.remove();
    // chỉ dọn registry/process nếu slot vẫn thuộc về instance NÀY (launch() có thể
    // đã tiếp quản và tự dọn)
    if (windows.get(id) === rec) {
      windows.delete(id);
      winIndexRemove(rec.appId || id, id);   // ADR-57 Phase 1
      winDesk.delete(id);  // ADR-34: quan hệ chết cùng cửa sổ (không rò bảng phụ)
      winEscHandlers.delete(id);   // handler Esc của app chết cùng cửa sổ (không rò)
      procExit(id);        // ADR-25: process chết tại cửa close duy nhất
      if (focusedWinId === id) { focusedWinId = null; focusTopWindow(); }
    }
    renderShell();
  }, 160);
}
// P2: click desktop → MỌI cửa sổ mất focus, desktop active (Windows shell focus rule)
function blurAllWindows() {
  focusedWinId = null;
  windows.forEach(rec => rec.el.classList.add('inactive'));
  inputSetFocus('desktop', null);          // ADR-31: desktop lấy lại quyền bàn phím
  if (document.activeElement && document.activeElement !== document.body &&
      document.activeElement.closest?.('.app-window')) document.activeElement.blur();
}
// focus cửa sổ visible có z cao nhất (sau minimize/close — Windows behavior)
function focusTopWindow() {
  let top = null, topZ = -1;
  windows.forEach((rec, id) => {
    if (rec.minimized || rec._closing) return;   // AUDIT-FIX (bug C)
    if (!vdeskOnCur(id)) return;                 // ADR-34: chỉ cửa sổ của desktop hiện hành
    const z = +rec.el.style.zIndex || 0;
    if (z > topZ) { topZ = z; top = id; }
  });
  if (top) focusWin(top);
  else { focusedWinId = null; inputSetFocus('desktop', null); }   // ADR-31
}
function focusWin(id) {
  const w = windows.get(id);
  if (!w || w._closing) return;            // AUDIT-FIX (bug C)
  focusedWinId = id;           // P4: Win+Arrow biết cửa sổ nào đang focus
  w.el.style.zIndex = ++zTop;
  // P2: active/inactive — cửa sổ mất focus mờ titlebar + shadow nhỏ (Win11)
  windows.forEach((rec, k) => rec.el.classList.toggle('inactive', k !== id));
  // ADR-31 bug 4/18: HỢP NHẤT hai sự thật focus — WM focus ⇔ DOM focus.
  // Trước đây click cửa sổ chỉ đổi z-index, activeElement vẫn là BODY nên
  // guard `e.target.closest('.app-window')` của desktop trượt → Ctrl+A/Delete/
  // F2/type-select của DESKTOP chạy trên cửa sổ đang focus.
  const body = w.el.querySelector('.app-body');
  inputSetFocus('window', id, body || w.el);
  mruTouch(id);                // ADR-31 bug 9: MRU cho Alt+Tab
}
// ADR-57 Phase 6: state per-instance sống ở rec.state. `stateOf(winId)` là cửa đọc DUY NHẤT;
// Phase 7x sẽ seed nó từ biến global hiện có (lazy) khi chuyển từng app.
// ADR-57 Phase 7: renderer nhận `el` (app-body), không nhận winId ⇒ cần cửa quy đổi
// element → winId. Dùng chung cho MỌI app trong các pha 7x.
// ADR-57 Phase 8 (cổng R1): nhãn của MỘT CỬA SỔ. Trước đây các surface liệt kê cửa sổ
// (Alt+Tab, Task View, snap assist, taskbar preview) index thẳng `APPS[<winId>]` — với
// winId 'notepad#2' sẽ là `undefined.name` ⇒ TypeError giữa render (đúng lớp lỗi đã từng
// làm trắng taskbar ở fault-injection desktop.js:2994). Đi qua appOfWin ⇒ luôn an toàn.
function fillWindowPreview(host, id) {
  const rec = windows.get(id);
  if (!rec) return;
  const windowEl = rec.el;
  const { width, height } = windowEl.getBoundingClientRect();
  if (rec.minimized || !width || !height) {
    host.innerHTML = `<div class="tbp-min">${appIcon(rec.appId, 30)}</div>`;
    return;
  }
  const clone = windowEl.cloneNode(true);
  clone.inert = true;
  clone.classList.remove('inactive', 'max', 'sizing', 'opening', 'closing', 'minimizing', 'snapping');
  clone.classList.add('window-preview');
  const scale = Math.min(host.clientWidth / width, host.clientHeight / height);
  clone.style.cssText = `left:${(host.clientWidth - width * scale) / 2}px;top:${(host.clientHeight - height * scale) / 2}px;
    width:${width}px;height:${height}px;right:auto;bottom:auto;transform:scale(${scale});transform-origin:0 0;`;
  const canvases = windowEl.querySelectorAll('canvas');
  clone.querySelectorAll('canvas').forEach((canvas, i) => {
    const source = canvases[i];
    if (source.width && source.height) canvas.getContext('2d')?.drawImage(source, 0, 0);
  });
  host.appendChild(clone);
}
function winTitleOf(winId) {
  const app = appOfWin(winId);
  const state = windows.get(winId)?.state;
  const name = APPS[app]?.name || String(winId);
  let documentName;
  if (app === 'notepad') documentName = state?.notepad?.file?.name || 'Untitled';
  if (app === 'code' && state?.ide?.open) documentName = idePathName(state.ide.open);
  if (app === 'files') documentName = expTabLabel(filesStateOf(winId).dir);
  if (app === 'photos') documentName = state?.photos?.cur?.name;
  if (app === 'paint') documentName = ptDocFile?.name;
  return documentName ? documentName + ' · ' + name : name;
}
// ═══════════════ ADR-61: SESSION RESTORE OWNERSHIP ═══════════════
// Hot-exit của từng app (ADR-14 `npSession`, ADR-13 `termTabs2`, ADR-8 `ideState`, ADR-16
// `phState`, ADR-17B `edgeState2`) là **session của APP**, chỉ có MỘT bản. Trước ADR-57 mỗi app
// chỉ có một cửa sổ nên "khôi phục session" ≡ "khôi phục cửa sổ đó". Từ ADR-57 Phase 8/10, cửa sổ
// THỨ HAI cũng chạy đúng đoạn hydrate ấy và **nhân đôi** tài liệu của cửa sổ thứ nhất.
//
// ĐO ĐƯỢC (probe, 4 app đã bật multi-instance):
//   Notepad  buffers  = ["NP-DIRTY","NP-DIRTY"]   ⇒ SAI (nhân đôi)
//   Terminal has mark = [true,true]               ⇒ SAI (nhân đôi)
//   VS Code  tabs     = [1,0]                     ⇒ ĐÚNG (đã sạch từ 7f)
//   Photos   viewer   = [true,false]              ⇒ ĐÚNG (đã sạch từ Phase 10)
//
// QUY TẮC DUY NHẤT: **chỉ instance PRIMARY được khôi phục session đã lưu**; instance thứ hai trở
// đi mở phiên MỚI — đúng Windows (mở cửa sổ Notepad thứ hai không nhân bản tài liệu đang sửa).
// Dùng lại `wsIsPrimary` của ADR-57 Phase 5 ⇒ không sinh khái niệm identity thứ hai.
function sessionRestoreAllowed(winId) {
  return winId == null ? true : wsIsPrimary(winId);
}
function winIdOfEl(el) {
  const host = el && el.closest ? el.closest('.app-window') : null;
  if (!host) return null;
  for (const [wid, rec] of windows) if (rec.el === host) return wid;
  return null;
}
function stateOf(winId) {
  const rec = windows.get(winId);
  if (!rec) return null;
  if (!rec.state) rec.state = {};
  return rec.state;
}
// ADR-57 Phase 6: nhận CẢ winId lẫn appId (shim tương thích) ⇒ 38 call-site giữ nguyên.
// Dispatch renderer luôn theo appId — `RENDERERS[winId]` sẽ undefined ở Phase 8 (lớp lỗi R1).
const RENDERERS = { edge: renderEdge, terminal: renderTerminal, files: renderFiles,
  notepad: renderNotepad, paint: renderPaint, code: renderCode, calc: renderCalc,
  photos: renderPhotos, settings: renderSettings, taskmgr: renderTaskmgr, snip: renderSnip };
function renderAppBody(idOrWin, body) {
  const s = store.get(), d = store.derived();
  const winId = windows.has(idOrWin) ? idOrWin : (winOfApp(idOrWin) ?? idOrWin);
  const appId = appOfWin(winId) ?? idOrWin;
  // ADR-31: re-render thay innerHTML → DOM focus rơi về BODY, phím của app chết
  // (Explorer sau navigate: Alt+←/Ctrl+A không còn tác dụng). Khôi phục focus cho
  // cửa sổ đang là focusOwner, TRỪ khi người dùng đang gõ trong một ô nhập.
  const wasOwner = inputState.focusOwner.kind === 'window' && inputState.focusOwner.id === winId;
  const typing = isTextEntry(document.activeElement);
  const fn = RENDERERS[appId];
  if (!fn) return;                       // phòng thủ: id lạ không được ném giữa render
  fn(body, s, d);
  if (wasOwner && !typing && !isTextEntry(document.activeElement) &&
      !document.querySelector('.w11ctx, .w11dlg-wrap, .props-dlg, .lock-screen')) {
    if (!body.hasAttribute('tabindex')) body.setAttribute('tabindex', '-1');
    if (!body.contains(document.activeElement)) body.focus({ preventScroll: true });
  }
}

// ============================================================


﻿// ============================================================
// SHORTCUT TABLE + MENU ENGINE (ADR-31/33) — extracted from desktop.js
// ============================================================
// ADR-29 + ADR-31: Win+L / Win+V qua registry (fallback Ctrl+Alt tự động, đã
// loại AltGr). system:true → chạy cả trong textbox (bug 8), không xuyên lock.



// WINDOWS: Esc đóng Start/Search/flyout (bổ sung cho light-dismiss pointerdown).
// ADR-31: qua registry scope 'popup'. Menu/dialog tự xử lý Esc riêng (scope cao hơn
// nên đã chặn trước khi tới đây). Bug 12: Esc khi có CỬA SỔ đang focus phải thuộc về
// cửa sổ, không được rơi xuống app.js để "rời màn hình" — xem shell.escGuard bên dưới.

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

// AUDIT-FIX (bug B): mọi dialog đang mở đăng ký hàm huỷ ở đây; power-off gọi hết
// để promise được resolve và raw-key handler được gỡ (không có modal mồ côi).



// safe-triangle state: vị trí chuột 2 mẫu gần nhất (toàn cục cho mọi menu)

addEventListener('pointermove', e => { _pmx = _mx; _pmy = _my; _mx = e.clientX; _my = e.clientY; }, true);

// ═══════════════ ADR-33: MENU ENGINE — ACCELERATOR KEYS (DEP-3) ═══════════════
// Windows: gõ một chữ cái trong menu đang mở sẽ nhảy tới item bắt đầu bằng chữ đó.
// Một item duy nhất khớp ⇒ KÍCH HOẠT luôn; nhiều item khớp ⇒ chỉ chuyển focus và
// xoay vòng giữa các item đó (đúng hành vi USER32 của Windows).
// buildMenu là engine dùng chung MỌI surface (desktop/explorer/taskbar/notepad/
// jump list/Start) nên accelerator gắn ở ĐÂY = mọi menu có ngay, không fork.
//
// Label có thể chứa HTML (vd. '<b …>Recent</b>') ⇒ lấy chữ cái qua textContent,
// không regex trên chuỗi thô.
function menuAccelOf(label) {
  const d = document.createElement('div');
  d.innerHTML = String(label ?? '');
  const txt = (d.textContent || '').trim();
  const ch = txt.charAt(0);
  return /[a-z0-9]/i.test(ch) ? ch.toLowerCase() : null;
}
function buildMenu(x, y, items, depth, parentRow, focusFirst) {
  const m = document.createElement('div');
  m.className = 'w11ctx';
  m.dataset.depth = depth;
  m.innerHTML = items.map((it, i) => it.sep
    ? '<div class="ctx-sep"></div>'
    : it.iconrow
    ? `<div class="ctx-iconrow">${it.iconrow.map((b, j) =>
        `<button class="ctx-irbtn ${b.disabled ? 'dis' : ''}" data-ir="${i}:${j}" title="${b.tip}">
           ${fi(b.icon, 16)}</button>`).join('')}</div>`
    : `<div class="ctx-item ${it.disabled ? 'dis' : ''}" data-i="${i}" tabindex="-1">
         <span class="ctx-ico">${it.check ? fi('check', 14) : it.icon ? fi(it.icon, 15) : ''}</span>
         <span class="ctx-label">${it.label}</span>
         ${it.submenu ? `<span class="ctx-sub">${fi('chevR', 11)}</span>`
           : it.shortcut ? `<span class="ctx-key">${it.shortcut}</span>` : ''}
       </div>`).join('');
  overlay.appendChild(m);
  // ═══ MONITOR BOUNDS — menu không bao giờ rời màn hình ảo ═══
  const sb = screenBounds();
  m.style.maxHeight = (sb.height - 16) + 'px';
  m.style.maxWidth = (sb.width - 16) + 'px';
  const r = m.getBoundingClientRect();
  let L = x, T = y;
  if (L + r.width > sb.right - 8) {
    // submenu: lật sang TRÁI menu cha (như Explorer); root: kẹp vào mép
    L = depth > 0 && parentRow
      ? parentRow.getBoundingClientRect().left - r.width + 4
      : sb.right - r.width - 8;
  }
  if (T + r.height > sb.bottom - 8) T = Math.max(sb.top + 8, sb.bottom - r.height - 8);
  m.style.left = Math.max(sb.left + 8, L) + 'px';
  m.style.top = Math.max(sb.top + 8, T) + 'px';
  requestAnimationFrame(() => m.classList.add('open'));

  const rows = [...m.querySelectorAll('.ctx-item')];
  let hoverTimer = null;
  let openChild = null;         // { el, forIndex }
  const closeChild = () => {
    if (!openChild) return;
    document.querySelectorAll('.w11ctx').forEach(mm => {
      if (+mm.dataset.depth > depth) { mm.classList.remove('open'); setTimeout(() => mm.remove(), 120); }
    });
    openChild = null;
  };
  m.__closeChild = closeChild;
  const openSub = (row, it, kbFocus) => {
    if (openChild?.forIndex === +row.dataset.i) return;
    closeChild();
    const rr = row.getBoundingClientRect();
    const child = buildMenu(rr.right - 4, rr.top - 6, it.submenu, depth + 1, row, kbFocus);
    openChild = { el: child, forIndex: +row.dataset.i };
  };
  rows.forEach(row => {
    const it = items[+row.dataset.i];
    row.addEventListener('mouseenter', () => {
      rows.forEach(r2 => r2.classList.remove('kbfocus'));
      clearTimeout(hoverTimer);
      const delay = () => {
        // SAFE TRIANGLE: nếu chuột đang rê VỀ PHÍA submenu đang mở → hoãn,
        // thử lại — không giết submenu giữa đường rê chéo
        if (openChild && openChild.forIndex !== +row.dataset.i &&
            movingToward(openChild.el.getBoundingClientRect())) {
          hoverTimer = setTimeout(delay, 150);
          return;
        }
        if (it.submenu && !it.disabled) openSub(row, it, false);
        else closeChild();
      };
      hoverTimer = setTimeout(delay, 300);
    });
    row.addEventListener('mouseleave', () => clearTimeout(hoverTimer));
    row.onclick = e => {
      e.stopPropagation();
      if (it.disabled) return;
      if (it.submenu) { openSub(row, it, false); return; }
      closeCtxMenu();
      it.action && it.action();
    };
  });
  // iconrow buttons (Cut/Copy/Rename/Share/Delete như Win11)
  m.querySelectorAll('.ctx-irbtn').forEach(btn => {
    const [i, j] = btn.dataset.ir.split(':').map(Number);
    const b = items[i].iconrow[j];
    btn.onclick = e => {
      e.stopPropagation();
      if (b.disabled) return;
      closeCtxMenu();
      b.action && b.action();
    };
  });
  // keyboard — focus ảo bằng class .kbfocus (menu element giữ focus thật)
  m.tabIndex = -1;
  let focus = -1;
  const setFocus = i => {
    focus = i;
    rows.forEach((r2, k) => r2.classList.toggle('kbfocus', k === i));
  };
  const step = dir => {
    if (!rows.length) return;
    // Windows menu: mũi tên BỎ QUA item disabled (không dừng lại được trên nó)
    let i = focus < 0 ? (dir > 0 ? -1 : 0) : focus;
    for (let n = 0; n < rows.length; n++) {
      i = (i + dir + rows.length) % rows.length;
      if (!rows[i].classList.contains('dis')) { setFocus(i); return; }
    }
  };
  m.addEventListener('keydown', e => {
    e.stopPropagation(); e.preventDefault();
    // ADR-31: Ctrl+Esc là shortcut SHELL — menu sở hữu bàn phím nên nuốt nó,
    // KHÔNG được hiểu nhầm thành Escape (trước đây menu tự đóng).
    if (e.key === 'Escape' && (e.ctrlKey || e.altKey || e.metaKey)) return;
    if (e.key === 'Escape') {
      if (depth > 0) {         // Esc = đóng ĐÚNG cấp này, focus về menu cha
        m.classList.remove('open'); setTimeout(() => m.remove(), 120);
        const parent = parentRow?.closest('.w11ctx');
        if (parent) { parent.__closeChild && (parent.__closeChild(), 0); parent.focus(); parentRow.classList.add('kbfocus'); }
      } else closeCtxMenu();
      return;
    }
    if (e.key === 'ArrowDown') step(1);
    if (e.key === 'ArrowUp') step(-1);
    if (e.key === 'Home') setFocus(0);
    if (e.key === 'End') setFocus(rows.length - 1);
    if (e.key === 'ArrowRight' && focus >= 0) {
      const it = items[+rows[focus].dataset.i];
      if (it?.submenu && !it.disabled) openSub(rows[focus], it, true);
    }
    if (e.key === 'ArrowLeft' && depth > 0) {
      m.classList.remove('open'); setTimeout(() => m.remove(), 120);
      const parent = parentRow?.closest('.w11ctx');
      if (parent) { parent.focus(); parentRow.classList.add('kbfocus'); }
    }
    if (e.key === 'Enter' && focus >= 0) rows[focus].click();
    // ═══ ADR-33: ACCELERATOR — chữ cái/số đơn (không kèm Ctrl/Alt/Meta) ═══
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      // chỉ xét item KHẢ DỤNG (bỏ disabled/separator/iconrow — như Windows)
      const cands = rows
        .map((r2, i) => ({ r2, i }))
        .filter(({ r2 }) => !r2.classList.contains('dis'))
        .filter(({ i }) => menuAccelOf(items[+rows[i].dataset.i]?.label) === k);
      if (cands.length === 1) {
        setFocus(cands[0].i);
        cands[0].r2.click();               // khớp DUY NHẤT ⇒ kích hoạt (Windows)
      } else if (cands.length > 1) {
        // nhiều item cùng chữ ⇒ xoay vòng focus, không kích hoạt
        const after = cands.find(c => c.i > focus) || cands[0];
        setFocus(after.i);
      }
    }
  });
  if (focusFirst) { m.focus(); setFocus(0); }
  else m.focus();
  // ADR-31 bug 3: menu SỞ HỮU bàn phím (scope 'menu' > shell) — Ctrl+Esc/Win+E
  // không còn chạy sau lưng menu đang mở.
  if (depth === 0) inputSetFocus('menu', null, m);
  return m;
}
function showCtxMenu(x, y, items) {
  closeCtxMenu();
  ctxRoot = buildMenu(x, y, items, 0, null, false);
}
// ═══ ADR-7: FILE ASSOCIATION REGISTRY — CỬA DUY NHẤT ext → {typeName, opensWith, appId} ═══
// type names theo ext (thuộc filesystem/shell semantics, không phải app metadata)
const EXT_TYPE_NAMES = { txt: 'Text Document', js: 'JavaScript File', ts: 'TypeScript File',
  jsx: 'JSX File', tsx: 'TSX File', json: 'JSON File', html: 'HTML File', css: 'CSS File',
  py: 'Python File', md: 'Markdown Source File', c: 'C Source File', cpp: 'C++ Source File',
  h: 'C Header File', java: 'Java File', rs: 'Rust File', go: 'Go File', sh: 'Shell Script',
  xml: 'XML File', yml: 'YAML File', yaml: 'YAML File', sql: 'SQL File',
  zip: 'Compressed (zipped) Folder',   // ADR-35
  pdf: 'PDF Document', xps: 'XPS Document' };   // ADR-36
// ADR-9: association resolve qua REGISTRY (exts) — không hardcode app/tên app ở đây
function fileAssoc(name) {
  const d = (name || '').lastIndexOf('.');
  const ext = d > 0 ? name.slice(d + 1).toLowerCase() : '';
  const app = resolveFileApp(name);   // ADR-21: qua resolver (override → registry)
  return {
    typeName: EXT_TYPE_NAMES[ext] || (ext ? ext.toUpperCase() + ' File' : 'File'),
    opensWith: app ? appAssocName(app) : null,
    app,
  };
}
// mở file bằng app — LAUNCHER duy nhất là registry openFile (ADR-9)
function openWithApp(app, f, dir, winId) { APPS[app]?.openFile?.(f, dir, winId); }
// ═══════════════ ADR-55: SHELL DRAG & DROP SERVICE ═══════════════
// Trước ADR-55: payload 'application/x-fs-drag' CHỈ Explorer/Desktop hiểu ⇒ kéo file thả
// vào cửa sổ app hay nút taskbar KHÔNG làm gì. Đây là hạ tầng dùng chung: một service
// đăng ký drop-target, mọi surface (WM window · taskbar · app body) chỉ khai báo là nhận.
//
// Đọc payload qua MỘT cửa (ddPayload) và mở file qua ĐÚNG registry ADR-9/ADR-21 —
// không app nào tự phân giải "mở bằng gì".
const DD_MIME = 'application/x-fs-drag';
// ═══ KÉO FILE THẬT TỪ MÁY HOST VÀO MÁY ẢO ═══
// Đọc bằng FileReader NGAY TRONG TRÌNH DUYỆT — không upload đi đâu, không đụng file gốc.
// Ảnh giữ nguyên data-URI (Photos/hình nền hiển thị được), còn lại đọc thành text.
// Nội dung nhị phân không đọc được thành text thì lưu mô tả + size thật để Explorer hiện đúng.
const HOST_TEXT_RE = /\.(txt|md|log|ini|csv|json|xml|yml|yaml|js|jsx|ts|tsx|css|html?|c|cpp|h|hpp|java|py|rs|go|sh|sql|bat|ps1)$/i;
function hostDropHasFiles(e) {
  return [...(e.dataTransfer?.types || [])].includes('Files');
}
function hostReadFile(file) {
  return new Promise(resolve => {
    const name = String(file.name || 'file').replace(/[\\/:*?"<>|]/g, '_');
    const done = (content) => resolve({ name, type: 'file', content, size: file.size, mtime: clockNow() });
    const rd = new FileReader();
    rd.onerror = () => done(`[${name}] — ${file.size} bytes imported from the host machine.`);
    if (PH_IMG_RE.test(name) || /^image\//.test(file.type || '')) {
      rd.onload = () => done(String(rd.result || ''));       // data-URI: ảnh hiện được thật
      rd.readAsDataURL(file);
    } else if (HOST_TEXT_RE.test(name) || /^text\//.test(file.type || '')) {
      rd.onload = () => done(String(rd.result || ''));
      rd.readAsText(file);
    } else {
      // nhị phân (pdf/zip/docx…): giữ size thật, nội dung là mô tả đọc được
      done(`[${name}]\nImported from the host machine.\nType: ${file.type || 'unknown'}\nSize: ${file.size} bytes\n`);
    }
  });
}
// Nhập danh sách File của host vào MỘT thư mục ảo. Trả về tên đã lưu (đã chống trùng).
async function hostImportFiles(fileList, destDir = 'Desktop') {
  const files = [...(fileList || [])];
  if (!files.length || !fsWritable(destDir)) return [];
  const entries = [];
  for (const f of files) entries.push(await hostReadFile(f));
  const reserved = [...fsList(store.get().fs, destDir)];
  const filesToSave = entries.map(entry => {
    const named = { ...entry, name: availableFileName(reserved, entry.name) };
    reserved.push(named);
    return named;
  });
  const result = saveNewEntries(destDir, filesToSave);
  if (!result.saved) {
    reportFileWriteFailure(result, 'The files could not be imported. Your original files are still on this device.');
    return [];
  }
  const saved = filesToSave.map(file => file.name);
  phBitmapCache.clear();
  refreshFilesWin(); renderShell();
  store.set(st => {
    st.notifications.unshift({ icon: '📥', title: saved.length > 1 ? `${saved.length} files imported` : 'File imported',
      body: `${saved.join(', ')} → ${fsDisplayPath(destDir)}`, t: clockNow() });
    if (st.notifications.length > 6) st.notifications.pop();
  });
  return saved;
}
function ddHasFiles(e) { return [...(e.dataTransfer?.types || [])].includes(DD_MIME); }
function ddPayload(e) {
  try { return JSON.parse(e.dataTransfer.getData(DD_MIME) || 'null'); } catch { return null; }
}
function ddEntries(data) {
  if (!Array.isArray(data?.items)) return [];
  const entries = [];
  for (const item of data.items) {
    if (typeof item?.dir !== 'string' || typeof item.key !== 'string') continue;
    const dir = fsCanon(item.dir);
    const f = fsList(store.get().fs, dir).find(x => (dir === 'Trash' ? x.rbId : x.name) === item.key);
    if (f) entries.push({ f, dir });
  }
  return entries;
}
function ddOpenWith(entries, appId, winId) {
  const app = APPS[appId];
  const supported = entries.filter(({ f, dir }) =>
    dir !== 'Trash' && f.type !== 'folder' && app.openWithTest(f.name));
  const opened = appId === 'notepad' || appId === 'code' ? supported : supported.slice(0, 1);
  if (winId && opened.length) focusWin(winId);
  for (const { f, dir } of opened) openWithApp(appId, f, dir, winId);
  if (!opened.length) showToast({ title: app.name, body: "Can't open these items." });
  else if (opened.length < entries.length)
    showToast({ title: app.name, body: `Opened ${opened.length} of ${entries.length} items.` });
}
// đăng ký MỘT drop-target. accept(e)->bool quyết định có nhận không; onDrop(entries,e).
function ddRegisterTarget(el, { accept = () => true, effect = 'copy', onDrop, cls = 'dd-over' } = {}) {
  if (!el) return;
  el.addEventListener('dragover', e => {
    if (!ddHasFiles(e) || !accept(e)) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = typeof effect === 'function' ? effect(e) : effect;
    el.classList.add(cls);
  });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove(cls); });
  el.addEventListener('drop', e => {
    if (!ddHasFiles(e) || !accept(e)) return;
    e.preventDefault(); e.stopPropagation();
    el.classList.remove(cls);
    const entries = ddEntries(ddPayload(e));
    if (entries.length) onDrop?.(entries, e);
  });
}

function explorerDropTarget(el, dir) {
  if (dir !== 'Trash' && !fsWritable(dir)) return;
  ddRegisterTarget(el, {
    cls: 'drop-target',
    effect: e => e.ctrlKey && dir !== 'Trash' ? 'copy' : 'move',
    onDrop: (entries, e) => fsDropMove(entries, dir, e.ctrlKey),
  });
}


// Gỡ cài đặt ứng dụng: đóng cửa sổ đang chạy, bỏ ghim Start/taskbar, ẩn khỏi mọi surface.
// Nguồn duy nhất 'appsUninstalled' (persist) — appInstalled() là cửa đọc của mọi surface.
let uninstalledApps = null;
function uninstalledList() {
  if (!uninstalledApps) uninstalledApps = uiGet('appsUninstalled', []).filter(x => APPS[x]);
  return uninstalledApps;
}
function appInstalled(id) { return !uninstalledList().includes(id); }
async function appUninstall(id) {
  if (!APPS[id]) return;
  const ok = await w11Dialog({
    title: 'Uninstall', icon: 'delete',
    body: `<b>${esc(APPS[id].name)}</b> and its settings will be removed from this PC.`,
    buttons: [{ label: 'Uninstall', primary: true, value: 'yes' }, { label: 'Cancel', value: 'no' }],
  });
  if (ok !== 'yes') return;
  winsOfApp(id).forEach(w => closeWin(w));
  uninstalledApps = [...uninstalledList(), id];
  uiSet('appsUninstalled', uninstalledApps);
  uiSet('startPinned', uiGet('startPinned', START_PIN_DEFAULT).filter(x => x !== id));
  uiSet('tbPinned', uiGet('tbPinned', TB_PIN_DEFAULT).filter(x => x !== id));
  store.set(st => {
    st.notifications.unshift({ icon: '🗑', title: 'PC', body: `${APPS[id].name} was uninstalled.`, t: Date.now() });
    if (st.notifications.length > 6) st.notifications.pop();
  });
  renderShell();
  refreshSettingsWin();
}
function appReinstall(id) {
  uninstalledApps = uninstalledList().filter(x => x !== id);
  uiSet('appsUninstalled', uninstalledApps);
  // khôi phục ghim mặc định để app hiện lại đúng chỗ cũ (Start / taskbar)
  if (START_PIN_DEFAULT.includes(id)) {
    const sp = uiGet('startPinned', START_PIN_DEFAULT);
    if (!sp.includes(id)) uiSet('startPinned', [...sp, id]);
  }
  if (TB_PIN_DEFAULT.includes(id)) {
    const tp = uiGet('tbPinned', TB_PIN_DEFAULT);
    if (!tp.includes(id)) uiSet('tbPinned', [...tp, id]);
  }
  renderShell();
  refreshSettingsWin();
}
function refreshSettingsWin() {
  const w = windows.get(winOfApp('settings'));
  if (w && !w.minimized) renderAppBody('settings', w.el.querySelector('.app-body'));
}
// Folder Options (Explorer > … > Options) — mọi tuỳ chọn đều GHI vào state thật đang dùng.
async function expFolderOptions() {
  let read = null;                       // đọc control TRƯỚC khi dialog bị gỡ khỏi DOM
  const res = await w11Dialog({
    title: 'Folder Options', icon: 'folder',
    body: `<div style="font-size:12px;display:flex;flex-direction:column;gap:9px">
      <label style="display:flex;align-items:center;gap:8px">
        <input type="checkbox" id="foExt" ${expShowExt() ? 'checked' : ''}> Show file name extensions</label>
      <label style="display:flex;align-items:center;gap:8px">
        <input type="checkbox" id="foHidden" ${expShowHidden() ? 'checked' : ''}> Show hidden files and folders</label>
      <label style="display:flex;align-items:center;gap:8px">
        <input type="checkbox" id="foPane" ${expPane !== 'none' ? 'checked' : ''}> Show details pane</label>
      <label style="display:flex;align-items:center;gap:8px">
        <input type="checkbox" id="foTabs" ${uiGet('expOpenNewTab', false) ? 'checked' : ''}> Open folders in a new tab</label>
      <div style="border-top:1px solid #e0e5eb;padding-top:8px;color:#5f6b78">Default view</div>
      <select id="foView" style="max-width:180px">
        ${['details', 'large', 'medium', 'small'].map(v =>
          `<option value="${v}" ${filesView === v ? 'selected' : ''}>${v === 'details' ? 'Details' : v[0].toUpperCase() + v.slice(1) + ' icons'}</option>`).join('')}
      </select></div>`,
    buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: null }],
  }, (dlgEl) => {
    const g = id => dlgEl.querySelector('#' + id);
    read = () => ({
      ext: !!g('foExt')?.checked,
      hidden: !!g('foHidden')?.checked,
      pane: !!g('foPane')?.checked,
      newTab: !!g('foTabs')?.checked,
      view: g('foView')?.value || filesView,
    });
    // đọc liên tục để giá trị cuối cùng luôn sẵn sàng khi bấm OK
    dlgEl.addEventListener('change', () => { read.last = read(); });
    read.last = read();
  });
  if (!res || res.value !== 'ok' || !read) return;
  const v = read.last || read();
  uiSet('expShowExt', v.ext);
  uiSet('expShowHidden', v.hidden);
  expPane = v.pane ? (expPane === 'none' ? 'details' : expPane) : 'none';
  uiSet('expPane', expPane);
  uiSet('expOpenNewTab', v.newTab);
  if (v.view && v.view !== filesView) { filesView = v.view; uiSet('filesView', filesView); }
  refreshFilesWin();
}
// Favorites cho FILE (Windows 11 Explorer Home > Favorites). Nguồn duy nhất 'fileFavs', persist.
let fileFavs = null;
function favList() {
  if (!fileFavs) fileFavs = uiGet('fileFavs', []).filter(x => x && x.name && x.dir);
  return fileFavs;
}
function favHas(dir, name) {
  const d = fsCanon(dir);
  return favList().some(x => x.dir === d && x.name === name);
}
function favToggle(dir, name) {
  const d = fsCanon(dir);
  const cur = favList();
  fileFavs = favHas(d, name) ? cur.filter(x => !(x.dir === d && x.name === name))
                             : [...cur, { dir: d, name, t: clockNow() }];
  uiSet('fileFavs', fileFavs);
  refreshFilesWin();
}
// ADR-7: pin/unpin Quick access (nguồn duy nhất qaPins, persist)
function qaTogglePin(path) {
  const c = fsCanon(path);
  if (qaPins.includes(c)) qaPins = qaPins.filter(x => x !== c);
  else qaPins.push(c);
  uiSet('qaPins', qaPins);
  refreshFilesWin();
}



﻿// ============================================================
// SEARCH SERVICE (ADR-22) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-22: SEARCH SERVICE ═══════════════
// Provider registry + ranking engine — SOURCE OF TRUTH duy nhất cho mọi search surface
// (taskbar/Start→search qua searchQuery; Settings Find qua searchSettingsPages;
// Explorer folder-search qua searchFsWalk). Provider chỉ ĐỌC registry nguồn.
// ── ranking engine duy nhất: exact 100 · prefix 80 · word-start 60 · substring 40 (q≥2)
function searchScore(q, text) {
  if (!text) return 0;
  const t = String(text).toLowerCase();
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.split(/[\s._\-()]+/).some((w, i) => i > 0 && w.startsWith(q))) return 60;
  if (q.length >= 2 && t.includes(q)) return 40;
  return 0;
}
// ── CỬA DUYỆT CÂY DUY NHẤT (taskbar file/folder provider + Explorer search dùng chung)
// test(f, dir) → truthy = nhận; trả [{...f, __dir}] theo thứ tự duyệt; skip virtual/sys.
function searchFsWalk(roots, test, { maxDepth = 6, limit = 200 } = {}) {
  const s = store.get();
  const acc = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth || acc.length >= limit) return;
    for (const f of fsList(s.fs, dir)) {
      if (acc.length >= limit) return;
      if (f.virtual || f.sys) continue;
      if (test(f, dir)) acc.push({ ...f, __dir: dir });
      if (f.type === 'folder') walk(dir + '/' + f.name, depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return acc;
}
// ── settings provider (Settings "Find a setting" dùng CÙNG hàm — một bộ luật match)
function searchSettingsPages(q) {
  q = (q || '').toLowerCase().trim();
  if (!q) return [];
  return SETTINGS_PAGES
    .map(sp => ({ sp, sc: Math.max(searchScore(q, sp.label), searchScore(q, sp.sub) * 0.5,
      ...(sp.keywords || []).map(k => searchScore(q, k) * 0.6)) }))
    .filter(x => x.sc > 0)
    .sort((a, b) => b.sc - a.sc)
    .map(x => x.sp);
}
// ═══ ADR-56: CONTENT SEARCH — tìm theo NỘI DUNG file, không chỉ tên ═══
// Một cửa khớp DUY NHẤT cho mọi surface (taskbar Search · Explorer folder-search).
// Chỉ đọc file văn bản; bỏ qua ảnh/nhị phân (dataURL) để không quét chuỗi base64 vô nghĩa.
const CONTENT_MAX_BYTES = 200000;      // không quét file khổng lồ
function contentIsTextFile(f) {
  if (!f || f.type === 'folder' || f.virtual || f.sys) return false;
  const c = f.content;
  if (typeof c !== 'string' || !c) return false;
  if (/^data:/.test(c)) return false;                       // ảnh/PNG dataURL — nhị phân
  if (Array.isArray(f.zip)) return false;                   // archive (ADR-35)
  return c.length <= CONTENT_MAX_BYTES;
}
// trả {line, col, text} của lần khớp ĐẦU TIÊN, hoặc null
function contentFind(f, needle) {
  if (!contentIsTextFile(f) || !needle) return null;
  const hay = f.content.toLowerCase(), q = needle.toLowerCase();
  const at = hay.indexOf(q);
  if (at < 0) return null;
  const before = f.content.slice(0, at);
  const line = before.split('\n').length;
  const lineStart = before.lastIndexOf('\n') + 1;
  const raw = f.content.slice(lineStart, f.content.indexOf('\n', at) < 0 ? undefined : f.content.indexOf('\n', at));
  return { line, col: at - lineStart + 1, text: raw.trim().slice(0, 90) };
}
// đếm tổng số lần khớp (Explorer hiển thị, và để xếp hạng)
function contentCount(f, needle) {
  if (!contentIsTextFile(f) || !needle) return 0;
  const hay = f.content.toLowerCase(), q = needle.toLowerCase();
  let n = 0, i = 0;
  while ((i = hay.indexOf(q, i)) >= 0) { n++; i += q.length; }
  return n;
}
// ── query parser: tiền tố Win11 "apps: / settings: / documents: / files: / folders: / web:"
const SEARCH_PREFIXES = { 'apps': 'app', 'app': 'app', 'settings': 'settings',
  'documents': 'file', 'files': 'file', 'folders': 'folder', 'web': 'web',
  'content': 'content', 'text': 'content' };   // ADR-56
function searchParseQ(raw) {
  const m = /^([a-z]+):\s*(.*)$/i.exec(raw.trim());
  if (m && SEARCH_PREFIXES[m[1].toLowerCase()])
    return { kind: SEARCH_PREFIXES[m[1].toLowerCase()], q: m[2].toLowerCase().trim() };
  return { kind: null, q: raw.toLowerCase().trim() };
}
// ── provider registry: mỗi provider ĐỌC nguồn của nó, trả [{score, item}] — không copy dữ liệu
const SEARCH_CAPS = { app: 5, settings: 4, file: 6, folder: 4, content: 5 };   // ADR-56
const SEARCH_PROVIDERS = {
  app: q => Object.entries(APPS).filter(([id]) => appInstalled(id))
    .map(([id, a]) => ({ sc: Math.max(searchScore(q, a.name), searchScore(q, a.assocName || ''),
      ...(a.keywords || []).map(k => searchScore(q, k) * 0.6)),
      item: { kind: 'app', label: a.name, sub: 'App', appId: id, ico: appIcon(id, 20) } }))
    .filter(x => x.sc > 0),
  settings: q => searchSettingsPages(q)
    .map(sp => ({ sc: Math.max(searchScore(q, sp.label), searchScore(q, sp.sub) * 0.5,
      ...(sp.keywords || []).map(k => searchScore(q, k) * 0.6)),
      item: { kind: 'settings', label: sp.label, sub: 'Settings', page: sp.id, ico: appIcon('settings', 20) } })),
  file: q => searchFsWalk(Object.keys(store.get().fs).filter(r => r !== 'Trash'),
      f => f.type !== 'folder' && (searchScore(q, f.name) > 0 || (q.length >= 3 && (f.content || '').toLowerCase().includes(q))), { limit: 60 })
    .map(f => ({ sc: searchScore(q, f.name) || 25,
      item: { kind: 'file', label: f.name, sub: f.__dir + ' — document', dir: f.__dir, name: f.name, ico: ffile(f.name, 18) } })),
  // ADR-56: tìm theo NỘI DUNG — xếp sau file-by-name, kèm trích đoạn dòng khớp
  content: q => {
    if (!q || q.length < 2) return [];
    const roots = Object.keys(store.get().fs).filter(r => r !== 'Trash');
    const hits = searchFsWalk(roots, f => contentIsTextFile(f) && contentCount(f, q) > 0, { limit: 60 });
    return hits.map(f => {
      const m = contentFind(f, q);
      const n = contentCount(f, q);
      return {
        sc: 55 + Math.min(20, n * 2),          // dưới exact-name (100) nhưng trên substring (40)
        item: { kind: 'file', label: f.name, dir: f.__dir, name: f.name, ico: ffile(f.name, 18),
          sub: `${f.__dir} — line ${m ? m.line : '?'}: ${m ? m.text : ''}`.slice(0, 90) },
      };
    });
  },
  folder: q => {
    const roots = Object.keys(store.get().fs).filter(r => r !== 'Trash');
    const out = roots.filter(r => searchScore(q, r) > 0)
      .map(r => ({ sc: searchScore(q, r),
        item: { kind: 'folder', label: r === 'D:' ? 'Data (D:)' : r, sub: 'This PC — folder', path: r, ico: fc('folder', 20) } }));
    return out.concat(searchFsWalk(roots, f => f.type === 'folder' && searchScore(q, f.name) > 0, { limit: 40 })
      .map(f => ({ sc: searchScore(q, f.name),
        item: { kind: 'folder', label: f.name, sub: f.__dir + ' — folder', path: f.__dir + '/' + f.name, ico: fc('folder', 20) } })));
  },
};
// ── searchQuery: parse → providers → rank → cap per-kind → best-match-first + sections
function searchQuery(raw) {
  const { kind, q } = searchParseQ(raw);
  if (!q && kind !== 'web') return [];
  const scored = [];
  for (const [k, p] of Object.entries(SEARCH_PROVIDERS)) {
    if (kind && k !== kind) continue;
    const rs = p(q).sort((a, b) => b.sc - a.sc).slice(0, SEARCH_CAPS[k]);
    scored.push(...rs);
  }
  scored.sort((a, b) => b.sc - a.sc);
  // ADR-56: file khớp CẢ tên lẫn nội dung ⇒ chỉ giữ bản điểm cao hơn (tên thắng), không nhân đôi
  const seenFile = new Set();
  const deduped = [];
  for (const x of scored) {
    if (x.item.kind === 'file') {
      const key = (x.item.dir || '') + '/' + (x.item.name || x.item.label);
      if (seenFile.has(key)) continue;
      seenFile.add(key);
    }
    deduped.push(x);
  }
  scored.length = 0; scored.push(...deduped);
  const results = [];
  if (scored.length) {
    const best = scored.shift();
    results.push(best.item);   // top-1 = Best match (một mình — Win11)
    const KIND_ORDER = ['app', 'settings', 'file', 'folder'];
    for (const k of KIND_ORDER) results.push(...scored.filter(x => x.item.kind === k).map(x => x.item));
  }
  if (!kind || kind === 'web')
    results.push({ kind: 'web', label: searchQ, sub: 'Search the web', ico: `<span style="color:#36c5f0">${fi('globe', 17)}</span>` });
  return results;
}
// ── collectSearchResults GIỮ TÊN (call-site renderSearch) — ruột qua service
function collectSearchResults(q) {
  if (!q) {
    const out = [];
    for (const rs of uiGet('recentSearches', []).slice(0, 4))
      out.push({ kind: 'recentsearch', label: rs, sub: 'Recent search', ico: `<span style="color:#8fa0b3">${fi('clock', 15)}</span>` });
    // ADR-22: recent files VALIDATE tồn tại (stale = ẩn, cùng luật Home view Explorer)
    for (const r of uiGet('recentFiles', []).filter(r0 => fsList(store.get().fs, r0.dir).some(x => x.name === r0.name)).slice(0, 4))
      out.push({ kind: 'file', label: r.name, sub: r.dir + ' — recent', dir: r.dir, name: r.name, ico: ffile(r.name, 18) });
    return out;
  }
  return searchQuery(searchQ);   // raw (giữ case cho parser; q đã lowercase chỉ để check rỗng)
}
function execSearchResult(r) {
  const saveRecent = () => {
    if (!searchQ.trim()) return;
    const rs = uiGet('recentSearches', []).filter(x => x !== searchQ.trim());
    rs.unshift(searchQ.trim());
    uiSet('recentSearches', rs.slice(0, 8));
  };
  if (r.kind === 'recentsearch') { searchQ = r.label; searchSelIdx = 0; renderSearch(); return; }
  saveRecent();
  searchOpen = false;
  if (r.kind === 'app') launch(r.appId);
  else if (r.kind === 'settings') settingsGoto(r.page);
  else if (r.kind === 'folder') { navTo(r.path); launch('files'); }
  else if (r.kind === 'file') {
    const f = fsList(store.get().fs, r.dir).find(x => x.name === r.name);
    if (f) openEntry(f, r.dir);
    else renderShell();
  } else if (r.kind === 'web') {
    edgeOpenPage('google.com/search?q=' + encodeURIComponent(searchQ));
  }
}
function renderSearch() {
  const q = searchQ.toLowerCase().trim();
  const results = collectSearchResults(q);
  if (searchSelIdx >= results.length) searchSelIdx = Math.max(0, results.length - 1);
  const KIND_LABEL = { app: 'Apps', settings: 'Settings', file: 'Documents', folder: 'Folders', web: 'Web', recentsearch: 'Recent' };
  // nhóm theo kind (giữ thứ tự xuất hiện) — như Search Win11 phân section
  let lastKind = null;
  let html = '';
  results.forEach((r, i) => {
    // ADR-22: top-1 là "Best match" MỘT MÌNH — item 1 luôn mở section mới kể cả cùng kind
    if (r.kind !== lastKind || (i === 1 && q)) {
      html += `<div class="sm-label" style="margin:10px 2px 4px">${i === 0 && q ? 'Best match' : KIND_LABEL[r.kind]}</div>`;
      lastKind = r.kind;
    }
    html += `<button class="sm-recitem srch-item ${i === searchSelIdx ? 'srch-sel' : ''}" style="width:100%" data-ri="${i}">
      ${r.ico}<span>${esc(r.label)}<small>${esc(r.sub)}</small></span></button>`;
  });
  const existingInput = startMenu.querySelector('#realSearch');
  if (!existingInput) startMenu.innerHTML = `
    <div class="sm-search-field">
      ${fi('search', 15)}
      <input id="realSearch" aria-label="Search apps, settings, and files" placeholder="Type here to search">
    </div>
    <div style="max-height:320px;overflow:auto" id="srchList"></div>`;
  startMenu.querySelector('#srchList').innerHTML = html || (q
    ? `<p class="sm-empty">No results found for '${esc(searchQ.trim())}'</p>`
    : '<p class="sm-empty">Search apps, settings, and files.</p>');
  const inp = startMenu.querySelector('#realSearch');
  if (inp.value !== searchQ) inp.value = searchQ;
  if (!existingInput || !startMenu.contains(document.activeElement)) inp.focus({ preventScroll: true });
  inp.onkeydown = e => {
    e.stopPropagation();
    if (e.isComposing) return;
    // ↑↓ NAVIGATION + Enter mở + Esc đóng (P1)
    if (e.key === 'ArrowDown') { e.preventDefault(); searchSelIdx = Math.max(0, Math.min(results.length - 1, searchSelIdx + 1)); paintSel(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); searchSelIdx = Math.max(0, searchSelIdx - 1); paintSel(); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (results[searchSelIdx]) execSearchResult(results[searchSelIdx]); if (results[searchSelIdx]?.kind !== 'recentsearch') renderShell(); return; }
    if (e.key === 'Escape') { e.preventDefault(); dismissStartSurface(); document.getElementById('tbSearch').focus(); return; }
  };
  const paintSel = () => {
    startMenu.querySelectorAll('.srch-item').forEach((x, i) => x.classList.toggle('srch-sel', i === searchSelIdx));
    startMenu.querySelector('.srch-sel')?.scrollIntoView({ block: 'nearest' });
  };
  const updateSearch = () => { searchQ = inp.value; searchSelIdx = 0; renderSearch(); };
  inp.oninput = e => { if (!e.isComposing) updateSearch(); };
  inp.oncompositionend = updateSearch;
  startMenu.querySelectorAll('.srch-item').forEach(b => b.onclick = () => {
    const r = results[+b.dataset.ri];
    execSearchResult(r);
    if (r.kind !== 'recentsearch') renderShell();
  });
}

let startAllApps = false;   // PASS3 P7: chế độ All apps
let startRecExpanded = false;   // ADR-10: Recommended "More" state — reset mỗi lần mở


﻿// ============================================================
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
  const veil = document.createElement('button');
  veil.type = 'button';
  veil.className = 'sleep-veil';
  veil.textContent = 'Wake PC';
  document.getElementById('screenEl').appendChild(veil);
  requestAnimationFrame(() => veil.classList.add('on'));
  sleepVeilEl = veil;
  veil.onclick = powerWake;
  veil.focus({ preventScroll: true });
  return true;
}
function powerWake() {
  if (!store.get().pc.sleeping) return false;
  powerSet({ sleeping: false });
  if (sleepVeilEl) {
    const veil = sleepVeilEl;
    sleepVeilEl = null;
    veil.inert = true;
    veil.classList.remove('on');
    setTimeout(() => veil.remove(), 400);
  }
  if (visible) {
    document.getElementById('tbStart')?.focus({ preventScroll: true });
    focusTopWindow();
  }
  return true;
}
function powerShutdown() {                          // MỘT timeline
  powerSet({ sleeping: false, power: 'SHUTTING_DOWN' });
  setTimeout(() => { if (store.get().pc.power === 'SHUTTING_DOWN') powerSet({ power: 'OFF' }); }, 1500);
}
function powerRestart() {
  powerSet({ sleeping: false, power: 'SHUTTING_DOWN' });
  setTimeout(() => {
    if (store.get().pc.power !== 'SHUTTING_DOWN') return;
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


﻿// ============================================================
// PERSONALIZATION + THEME SERVICE (ADR-23/24) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-23: DESKTOP PERSONALIZATION SERVICE ═══════════════
// persState = SOURCE OF TRUTH duy nhất (persist 'personalization2', migration từ
// 'wallpaper'/'accent' cũ). persSet = CỬA GHI DUY NHẤT · persApply = EFFECT PROVIDER DUY NHẤT.
const PERS_DEFAULTS = {
  bgMode: 'picture',                                    // 'picture' | 'solid' | 'slideshow'
  picture: { kind: 'preset', id: 'blue' },              // | {kind:'file', dir, name}
  fit: 'fill',                                          // 'fill'|'fit'|'stretch'|'center'|'tile'
  solid: '#0078d4',
  slideshow: { dir: 'Pictures', intervalMin: 10 },
  accent: '#0067c0',
};
const PERS_SOLIDS = ['#0078d4', '#c30052', '#7719aa', '#0f7b0f', '#c74634', '#2b2f36', '#000000'];
const PERS_THEMES = [
  { id: 'win11', label: 'Windows (light)', wp: 'blue', accent: '#0067c0' },
  { id: 'dark', label: 'Windows (dark)', wp: 'dark', accent: '#7719aa' },
  { id: 'sunrise', label: 'Sunrise', wp: 'sunrise', accent: '#c74634' },
  { id: 'forest', label: 'Forest', wp: 'forest', accent: '#0f7b0f' },
  { id: 'slate', label: 'Slate', wp: 'slate', accent: '#5c6bc0' },
];
let persState = null;
function persHydrate() {
  if (persState) return;
  const saved = uiGet('personalization2', null);
  if (saved) { persState = { ...structuredClone(PERS_DEFAULTS), ...saved }; return; }
  // migration MỘT CHIỀU từ key cũ (giữ key cũ — rollback an toàn)
  persState = structuredClone(PERS_DEFAULTS);
  const oldWp = uiGet('wallpaper', null), oldAc = uiGet('accent', null);
  if (oldWp && WALLPAPERS[oldWp]) persState.picture = { kind: 'preset', id: oldWp };
  if (oldAc) persState.accent = oldAc;
  uiSet('personalization2', persState);
}
function persGet() { persHydrate(); return persState; }
function persSet(patch) {
  persHydrate();
  persState = { ...persState, ...patch };
  uiSet('personalization2', persState);
  persApply();
}
// seam "Set as desktop background" (Explorer ctx — ADR-23 call-site 2)
// Danh sách fit của Windows — dùng chung cho Settings, Explorer, Photos (một nguồn)
const PERS_FITS = [['fill', 'Fill'], ['fit', 'Fit'], ['stretch', 'Stretch'], ['center', 'Center'], ['tile', 'Tile']];
function persSetPicture(dir, name, fit) {
  persSet({ bgMode: 'picture', picture: { kind: 'file', dir: fsCanon(dir), name }, ...(fit ? { fit } : {}) });
  persPushRecent({ kind: 'file', dir: fsCanon(dir), name });
  showToast({ icon: '🖼️', title: 'Desktop background', body: `${name} — ${(fit || persGet().fit)}` });
}
// "Recent images" của Windows = 6 hình nền ĐÃ DÙNG gần nhất (preset lẫn ảnh riêng)
function persRecent() {
  return uiGet('wpRecent', []).filter(r =>
    r.kind === 'preset' ? !!WALLPAPERS[r.id]
      : !!fsList(store.get().fs, r.dir || 'Pictures').find(x => x.name === r.name));
}
function persPushRecent(pic) {
  const key = p2 => p2.kind === 'preset' ? 'p:' + p2.id : 'f:' + p2.dir + '/' + p2.name;
  const cur = uiGet('wpRecent', []).filter(r => key(r) !== key(pic));
  uiSet('wpRecent', [pic, ...cur].slice(0, 6));
}
// slideshow engine — tick chỉ khi visible + DESKTOP; Next = nút thật của Win11
let persSlideTimer = null, persSlideIdx = 0;
function persSlideNext() {
  const p = persGet();
  const imgs = phListIn(p.slideshow.dir || 'Pictures');
  if (!imgs.length) return false;
  persSlideIdx = (persSlideIdx + 1) % imgs.length;
  persApply();
  return true;
}
function persSlideSchedule() {
  clearInterval(persSlideTimer); persSlideTimer = null;
  const p = persGet();
  if (p.bgMode !== 'slideshow') return;
  persSlideTimer = setInterval(() => {
    if (!visible || store.derived().screen !== 'DESKTOP') return;
    persSlideNext();
  }, Math.max(1, p.slideshow.intervalMin || 10) * 60000);
}
const PERS_FIT_CSS = {
  fill: { size: 'cover', repeat: 'no-repeat', position: 'center' },
  fit: { size: 'contain', repeat: 'no-repeat', position: 'center' },
  stretch: { size: '100% 100%', repeat: 'no-repeat', position: 'center' },
  center: { size: 'auto', repeat: 'no-repeat', position: 'center' },
  tile: { size: 'auto', repeat: 'repeat', position: 'top left' },
};
function persApply() {
  const p = persGet();
  const wpEl = document.getElementById('wallpaper');
  if (wpEl) {
    wpEl.style.backgroundColor = ''; wpEl.style.backgroundImage = '';
    wpEl.style.backgroundSize = ''; wpEl.style.backgroundRepeat = ''; wpEl.style.backgroundPosition = '';
    if (p.bgMode === 'solid') {
      wpEl.style.background = p.solid;
    } else if (p.bgMode === 'slideshow') {
      const imgs = phListIn(p.slideshow.dir || 'Pictures');
      if (imgs.length) {
        const f = imgs[persSlideIdx % imgs.length];
        const bm = phBitmap(f.name, f.content);
        const fit = PERS_FIT_CSS[p.fit] || PERS_FIT_CSS.fill;
        wpEl.style.background = `#0a1828 url("${bm.url}")`;
        wpEl.style.backgroundSize = fit.size; wpEl.style.backgroundRepeat = fit.repeat; wpEl.style.backgroundPosition = fit.position;
      } else wpEl.style.background = WALLPAPERS.blue;   // slideshow rỗng → fallback
    } else if (p.picture.kind === 'file') {
      const f = fsList(store.get().fs, p.picture.dir || 'Pictures').find(x => x.name === p.picture.name);
      if (f) {
        const bm = phBitmap(f.name, f.content);   // decoder chung ADR-16 — không decoder thứ hai
        const fit = PERS_FIT_CSS[p.fit] || PERS_FIT_CSS.fill;
        wpEl.style.background = `#0a1828 url("${bm.url}")`;
        wpEl.style.backgroundSize = fit.size; wpEl.style.backgroundRepeat = fit.repeat; wpEl.style.backgroundPosition = fit.position;
      } else wpEl.style.background = WALLPAPERS.blue;   // file mất → fallback an toàn (invariant 4)
    } else {
      wpEl.style.background = WALLPAPERS[p.picture.id] || WALLPAPERS.blue;
      wpEl.style.backgroundSize = 'cover';           // lớp SVG cánh hoa phủ kín màn hình
      wpEl.style.backgroundPosition = 'center';
      wpEl.style.backgroundRepeat = 'no-repeat';
    }
  }
  document.getElementById('screenEl').style.setProperty('--accent', p.accent);
  persSlideSchedule();
}
// GIỮ TÊN cũ — call-site frozen open() gọi applyPersonalization()
function applyPersonalization() { persApply(); themeApply(); }

// ═══════════════ ADR-24: WINDOWS THEME SERVICE (Light/Dark/Custom) ═══════════════
// themeState = SOURCE OF TRUTH duy nhất (persist 'themeState').
// mode: 'light' (Windows+app light) · 'dark' (Windows+app dark) · 'custom' (Windows dark +
// app light = trạng thái lịch sử của shell — default, zero-regression by construction).
// themeSet = CỬA GHI DUY NHẤT · themeApply = EFFECT PROVIDER DUY NHẤT (2 scope class trên
// #screenEl: th-win-light / th-app-dark). Terminal/VS Code dark riêng (.dark thắng scope).
const THEME_MODES = ['light', 'dark', 'custom'];
let themeState = null;
const themeSubs = new Set();
function themeHydrate() {
  if (themeState) return;
  const saved = uiGet('themeState', null);
  themeState = saved && THEME_MODES.includes(saved.mode) ? { ...saved } : { mode: 'custom' };
}
function themeGet() { themeHydrate(); return themeState; }
function themeSet(mode) {
  if (!THEME_MODES.includes(mode)) return false;
  themeHydrate();
  themeState = { ...themeState, mode };
  uiSet('themeState', themeState);
  themeApply();
  themeSubs.forEach(fn => { try { fn(themeState); } catch {} });
  return true;
}
function themeSubscribe(fn) { themeSubs.add(fn); return () => themeSubs.delete(fn); }
function themeApply() {
  const { mode } = themeGet();
  const scr = document.getElementById('screenEl');
  if (!scr) return;
  // scope kép: #screenEl (mọi surface trong màn hình) + body (ctx menu position:fixed
  // append vào body — Menu Engine frozen, không đổi chỗ append). VẪN một effect provider.
  for (const el of [scr, document.body]) {
    el.classList.toggle('th-win-light', mode === 'light');
    el.classList.toggle('th-app-dark', mode === 'dark');
  }
}
// P7: toggle có TÁC ĐỘNG THẬT lên shell (không phải toggle trưng bày)
function applySettingsToggles(tg) {
  // AUDIT-FIX: uiGet trả về giá trị ĐÃ LƯU kể cả khi nó là null (default chỉ dùng
  // khi key undefined) → `tg` null làm tg.transparency ném, open() chết, desktop
  // KHÔNG BAO GIỜ mở lại được (đo được: brick vĩnh viễn qua mọi lần reload).
  tg = tg || uiGet('settingsToggles', null) || { transparency: true, animations: true };
  if (typeof tg !== 'object') tg = { transparency: true, animations: true };
  const scr = document.getElementById('screenEl');
  scr.classList.toggle('no-transparency', tg.transparency === false);
  scr.classList.toggle('no-animations', tg.animations === false);
  scr.classList.toggle('night-light', tg.nightlight === true);   // ADR-12: hết toggle giả
}

// ═══════════════ TASK MANAGER (ADR-11 REBUILD) ═══════════════


﻿// ============================================================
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


﻿// ============================================================
// PRINT SERVICE (ADR-36/37) — extracted from desktop.js
// ============================================================
// ═══════════════════ ADR-36: PRINT SERVICE ═══════════════════
// Windows 11 luôn có printer ảo "Microsoft Print to PDF" (không cần phần cứng).
// Service này là CỬA DUY NHẤT để mọi app in: prtPrint(job) → file .pdf THẬT trong fs.
//
// MÔ HÌNH (ADDITIVE): registry printer riêng + page setup persist; KHÔNG đụng APPS (ADR-9),
// không đụng ADR-14 (Notepad chỉ BẬT hai item menu vốn đã có sẵn chỗ).
// Ghi file đi qua đúng store.set + withDir như ADR-35 (một đường ghi fs duy nhất).
const PRINTERS = [
  { id: 'pdf', name: 'Microsoft Print to PDF', kind: 'pdf', desc: 'Ready' },
  { id: 'xps', name: 'Microsoft XPS Document Writer', kind: 'xps', desc: 'Ready' },
];
const PAGE_SIZES = { A4: { w: 96, h: 54 }, Letter: { w: 94, h: 51 }, Legal: { w: 94, h: 66 } };
const PRT_DEFAULT = { printer: 'pdf', size: 'A4', orientation: 'portrait', copies: 1,
  margin: 'normal', header: true };
function prtGet() {
  const v = uiGet('printSetup', null);
  const base = { ...PRT_DEFAULT };
  if (v && typeof v === 'object') {                     // fault-tolerant như tbPinned/vdeskNames
    if (PRINTERS.some(p => p.id === v.printer)) base.printer = v.printer;
    if (PAGE_SIZES[v.size]) base.size = v.size;
    if (v.orientation === 'portrait' || v.orientation === 'landscape') base.orientation = v.orientation;
    if (Number.isFinite(+v.copies)) base.copies = Math.min(99, Math.max(1, Math.round(+v.copies)));
    if (['none', 'narrow', 'normal', 'wide'].includes(v.margin)) base.margin = v.margin;
    if (typeof v.header === 'boolean') base.header = v.header;
  }
  return base;
}
function prtSet(patch) { const next = { ...prtGet(), ...patch }; uiSet('printSetup', next); return next; }
// ── PHÂN TRANG THẬT: wrap theo chiều rộng cột rồi cắt theo chiều cao trang ──
function prtPaginate(text, setup) {
  const dim = PAGE_SIZES[setup.size] || PAGE_SIZES.A4;
  const land = setup.orientation === 'landscape';
  const mCols = { none: 0, narrow: 4, normal: 8, wide: 14 }[setup.margin] ?? 8;
  const cols = Math.max(20, (land ? dim.h : dim.w) - mCols);
  const rowsPerPage = Math.max(10, (land ? dim.w : dim.h) - (setup.header ? 6 : 2));
  const lines = [];
  for (const raw of String(text ?? '').split('\n')) {
    if (raw.length <= cols) { lines.push(raw); continue; }
    let rest = raw;                                     // word-wrap, không cắt giữa từ nếu tránh được
    while (rest.length > cols) {
      let cut = rest.lastIndexOf(' ', cols);
      if (cut <= 0) cut = cols;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut).replace(/^ /, '');
    }
    lines.push(rest);
  }
  const pages = [];
  for (let i = 0; i < lines.length; i += rowsPerPage) pages.push(lines.slice(i, i + rowsPerPage));
  return pages.length ? pages : [['']];
}
// ── RENDER: nội dung file đầu ra (text đã phân trang — KHÔNG giả nhị phân PDF) ──
function prtRender(job, setup, pages) {
  const stamp = clockFormat(null, 'date') + ' ' + clockFormat(null, 'time');
  const head = [
    `%PDF-1.7-sim  (${PRINTERS.find(p => p.id === setup.printer)?.name})`,
    `Document: ${job.title}`,
    `Printed:  ${stamp}`,
    `Paper:    ${setup.size} ${setup.orientation} · margins ${setup.margin} · ${pages.length} page(s)`,
    '─'.repeat(60), '',
  ].join('\n');
  const body = pages.map((pg, i) =>
    (setup.header ? `${job.title}${' '.repeat(Math.max(1, 46 - job.title.length))}Page ${i + 1} of ${pages.length}\n\n` : '')
    + pg.join('\n')).join('\n\n' + '─'.repeat(60) + '\n\n');
  return head + body + '\n';
}
// ── SPOOL: hàng đợi in (Windows có print queue) — nguồn sự thật của trạng thái job ──
let prtQueue = [];
let prtSeq = 1;
function prtQueueGet() { return prtQueue.map(j => ({ ...j })); }
// ADR-37: huỷ job trong hàng đợi (Windows: Cancel trong cửa sổ queue).
// Chỉ đổi TRẠNG THÁI job — KHÔNG xoá file đã sinh (Windows cũng không thu hồi trang đã in).
function prtCancel(id) {
  const j = prtQueue.find(x => x.id === +id);
  if (!j || j.status === 'canceled') return false;
  j.status = 'canceled';
  return true;
}
function prtClearQueue() { const n = prtQueue.length; prtQueue = []; return n; }
// ADR-37: printer mặc định = chính field `printer` của printSetup (ADR-36) — KHÔNG state mới,
// nên Print dialog và Settings luôn nhìn cùng một sự thật.
function prtDefault() { return prtGet().printer; }
function prtSetDefault(id) {
  if (!PRINTERS.some(x => x.id === id)) return false;
  prtSet({ printer: id });
  return true;
}
// ── CỬA IN DUY NHẤT: mọi app gọi hàm này ──
// job = { title, text, dir } → trả tên file đã tạo (hoặc null nếu printer không sinh file)
function prtPrint(job, setupIn) {
  const setup = setupIn || prtGet();
  const printer = PRINTERS.find(p => p.id === setup.printer) || PRINTERS[0];
  const pages = prtPaginate(job.text, setup);
  const entry = { id: prtSeq++, title: job.title, printer: printer.name,
    pages: pages.length, copies: setup.copies, t: clockNow(), status: 'printing' };
  prtQueue.unshift(entry);
  if (prtQueue.length > 20) prtQueue.pop();
  const ext = printer.kind === 'xps' ? '.xps' : '.pdf';
  const dir = job.dir && fsWritable(job.dir) ? job.dir : 'Documents';
  const base = String(job.title || 'Document').replace(/\.[^.]+$/, '') || 'Document';
  const content = prtRender(job, setup, pages);
  const made = zipUniqueName(fsList(store.get().fs, dir), base, ext);
  const result = saveNewEntries(dir, [{ name: made, type: 'file', content, mtime: clockNow() }]);
  if (!result.saved) {
    entry.status = 'failed';
    reportFileWriteFailure(result, 'The print file could not be saved. The original document is still open.');
    return null;
  }
  entry.status = 'done'; entry.file = made; entry.dir = dir;
  if (made) {
    pushUndo({ type: 'new', dir, name: made });     // ADR-32: bản in là file mới ⇒ undo được
    // ADR-18: báo qua store.notifications (producer duy nhất của NC) — không chèn thẳng vào ncHistory
    store.set(s => {
      s.notifications.unshift({ icon: '🖨', title: 'Print',
        body: `${made} — ${pages.length} page(s) on ${printer.name}`, t: clockNow() });
      if (s.notifications.length > 6) s.notifications.pop();
    });
    refreshFilesWin();
  }
  return made;
}
// ── UI: Print dialog (Win11: printer, copies, orientation, paper, range) ──
async function prtPrintDialog(job) {
  const s0 = prtGet();
  const opt = (v, cur, label) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(label || v)}</option>`;
  const res = await w11Dialog({
    title: 'Print', icon: 'file',
    body: `
      <div class="prt-grid">
        <label>Printer</label>
        <select id="prtPrinter">${PRINTERS.map(p => opt(p.id, s0.printer, p.name)).join('')}</select>
        <label>Copies</label>
        <input id="prtCopies" type="number" min="1" max="99" value="${s0.copies}">
        <label>Orientation</label>
        <select id="prtOrient">${opt('portrait', s0.orientation, 'Portrait')}${opt('landscape', s0.orientation, 'Landscape')}</select>
        <label>Paper size</label>
        <select id="prtSize">${Object.keys(PAGE_SIZES).map(k => opt(k, s0.size)).join('')}</select>
      </div>
      <p class="prt-note" id="prtNote"></p>`,
    buttons: [{ label: 'Print', primary: true, value: 'print' }, { label: 'Cancel', value: null }],
  }, dlg => {
    // live page count như preview của Windows
    const upd = () => {
      const setup = { ...s0,
        printer: dlg.querySelector('#prtPrinter').value,
        size: dlg.querySelector('#prtSize').value,
        orientation: dlg.querySelector('#prtOrient').value };
      const n = prtPaginate(job.text, setup).length;
      dlg.querySelector('#prtNote').textContent = `${n} page(s) will be produced.`;
    };
    dlg.querySelectorAll('select,input').forEach(x => x.onchange = upd);
    upd();
  });
  if (!res || res.value !== 'print') return null;
  const dlg = res.el;
  const setup = prtSet({
    printer: dlg?.querySelector('#prtPrinter')?.value ?? s0.printer,
    size: dlg?.querySelector('#prtSize')?.value ?? s0.size,
    orientation: dlg?.querySelector('#prtOrient')?.value ?? s0.orientation,
    copies: +(dlg?.querySelector('#prtCopies')?.value ?? s0.copies),
  });
  return prtPrint(job, setup);
}
// ── UI: Page setup (Win11 Notepad có dialog riêng) ──
async function prtPageSetupDialog() {
  const s0 = prtGet();
  const opt = (v, cur, label) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(label || v)}</option>`;
  const res = await w11Dialog({
    title: 'Page setup', icon: 'file',
    body: `
      <div class="prt-grid">
        <label>Paper size</label>
        <select id="psSize">${Object.keys(PAGE_SIZES).map(k => opt(k, s0.size)).join('')}</select>
        <label>Orientation</label>
        <select id="psOrient">${opt('portrait', s0.orientation, 'Portrait')}${opt('landscape', s0.orientation, 'Landscape')}</select>
        <label>Margins</label>
        <select id="psMargin">${['none', 'narrow', 'normal', 'wide'].map(k =>
          opt(k, s0.margin, k[0].toUpperCase() + k.slice(1))).join('')}</select>
        <label>Header</label>
        <select id="psHeader">${opt('on', s0.header ? 'on' : 'off', 'Show title and page number')}${opt('off', s0.header ? 'on' : 'off', 'None')}</select>
      </div>`,
    buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: null }],
  }, () => {});     // onMount rỗng: chỉ để w11Dialog trả kèm `el` cho việc đọc select
  if (!res || res.value !== 'ok') return false;
  const dlg = res.el;
  prtSet({
    size: dlg?.querySelector('#psSize')?.value ?? s0.size,
    orientation: dlg?.querySelector('#psOrient')?.value ?? s0.orientation,
    margin: dlg?.querySelector('#psMargin')?.value ?? s0.margin,
    header: (dlg?.querySelector('#psHeader')?.value ?? (s0.header ? 'on' : 'off')) === 'on',
  });
  return true;
}



﻿// ============================================================
// ARCHIVE (ZIP) SERVICE (ADR-35) — extracted from desktop.js
// ============================================================
// ═══════════════════ ADR-35: ARCHIVE (ZIP) SERVICE ═══════════════════
// Windows 11: Compress to ZIP file / Extract All… / Extract Here.
//
// MÔ HÌNH (ADDITIVE — không đổi schema fs, không đụng ADR-2/6/7 frozen):
//   File .zip là entry fs THẬT: { name, type:'file', zip:[{path,type,content}], mtime }
//   `zip` là field THÊM trên entry — `fsMigrate`/`fsResolve` vốn null-safe nên entry cũ
//   không có field này vẫn hợp lệ (đúng pattern migration của ADR-26).
//
// KHÔNG FAKE: nội dung file được COPY THẬT vào archive (store-only, không thuật toán nén),
// size hiển thị tính từ nội dung thật. Extract dựng lại đúng cây thư mục đã lưu.
// Mọi thao tác đi qua store.set + withDir (một đường ghi fs duy nhất) và có Undo (ADR-32).
const ZIP_RE = /\.zip$/i;
// size THẬT của một entry: .zip tính từ nội dung đã lưu trong archive, file thường từ content.
// Dùng chung cho Explorer list/tiles/Properties — không nơi nào tự bịa số.
function entrySizeOf(f) {
  if (!f || f.type === 'folder') return 0;
  if (ZIP_RE.test(f.name) && Array.isArray(f.zip)) return zipSizeOf(f.zip);
  // file tải về mang size THẬT của lần tải; content chỉ là phần mô tả đọc được
  if (typeof f.size === 'number' && f.size > (f.content || '').length) return f.size;
  return (f.content || '').length;
}
// Cột Size của Explorer: Windows dùng KB cho file nhỏ, lên MB/GB khi file lớn —
// KHÔNG quy hết về KB (file 3,5 MB từng hiện "3418 KB", lệch với Downloads panel).
function expSizeTxt(bytes) {
  return bytes >= 1048576 ? fmtBytes(bytes) : Math.max(1, Math.ceil(bytes / 1024)) + ' KB';
}
// Làm phẳng một entry (file hoặc folder) thành danh sách path tương đối — cây con đi theo
function zipFlatten(entry, prefix = '') {
  const out = [];
  const walk = (f, base) => {
    const path = base ? base + '/' + f.name : f.name;
    if (f.type === 'folder') {
      out.push({ path, type: 'folder' });
      for (const c of (f.children || [])) walk(c, path);
    } else {
      out.push({ path, type: 'file', content: String(f.content ?? '') });
    }
  };
  walk(entry, prefix);
  return out;
}
function zipSizeOf(entries) {
  return (entries || []).reduce((n, e) => n + (e.type === 'file' ? (e.content || '').length : 0), 0);
}
// tên duy nhất trong thư mục (Windows: "name (2).zip")
function zipUniqueName(children, base, ext) {
  let n = base + ext, i = 2;
  while (children.some(x => x.name === n)) n = `${base} (${i++})${ext}`;
  return n;
}
// ── COMPRESS: nén danh sách entry (đã nằm trong dir) thành 1 file .zip cùng thư mục ──
function zipCompress(dir, names) {
  const s = store.get();
  const list = fsList(s.fs, dir).filter(f => names.includes(f.name) && !f.virtual && !f.sys);
  if (!list.length) return null;
  const entries = [];
  for (const f of list) entries.push(...zipFlatten(f));
  // Windows: 1 mục → tên mục đó; nhiều mục → tên mục ĐẦU trong selection
  const baseSrc = list[0].name;
  const base = list[0].type === 'folder' ? baseSrc : baseSrc.replace(/\.[^.]+$/, '');
  let made = '';
  store.set(st => withDir(st, dir, ch => {
    made = zipUniqueName(ch, base, '.zip');
    ch.push({ name: made, type: 'file', content: '', zip: entries, mtime: clockNow() });
  }));
  if (made) {
    pushUndo({ type: 'new', dir, name: made });     // ADR-32: Undo phủ Compress
    refreshFilesWin();
  }
  return made;
}
// ── EXTRACT: dựng lại cây từ zip vào thư mục đích ──
function zipExtractInto(entries, destDir) {
  const conflicts = [];
  store.set(st => {
    for (const e of (entries || [])) {
      const parts = e.path.split('/');
      const fname = parts.pop();
      // tạo (hoặc đi vào) từng cấp thư mục trung gian
      let cur = destDir;
      for (const seg of parts) {
        withDir(st, cur, ch => {
          if (!ch.some(x => x.name === seg && x.type === 'folder'))
            ch.push({ name: seg, type: 'folder', children: [], mtime: clockNow() });
        });
        cur = cur + '/' + seg;
      }
      withDir(st, cur, ch => {
        const hit = ch.find(x => x.name === fname);
        if (e.type === 'folder') {
          if (!hit) ch.push({ name: fname, type: 'folder', children: [], mtime: clockNow() });
        } else if (hit) {
          conflicts.push(e.path);                       // đã tồn tại → ghi đè (Windows hỏi, xem dialog)
          fsWriteContent(hit, e.content, clockNow());
        } else {
          ch.push({ name: fname, type: 'file', content: e.content, mtime: clockNow() });
        }
      });
    }
  });
  refreshFilesWin();
  return conflicts;
}
// ── BROWSE: mở .zip = xem nội dung (Windows: "Compressed Folder", chỉ đọc) ──
// Không dựng file explorer thứ hai: dùng chính w11Dialog + danh sách thật từ f.zip.
function zipBrowse(f, dir) {
  const list = (f.zip || []).slice().sort((a, b) =>
    (a.type === b.type ? 0 : a.type === 'folder' ? -1 : 1) || a.path.localeCompare(b.path));
  const rows = list.length ? list.map(e => `
    <div class="zipb-row">
      <span class="zipb-nm">${e.type === 'folder' ? fc('folder', 15) : ffile(e.path, 15)}
        <span>${esc(e.path)}</span></span>
      <span class="zipb-sz">${e.type === 'folder' ? '' : Math.max(1, Math.ceil((e.content || '').length / 1024)) + ' KB'}</span>
    </div>`).join('') : '<div class="zipb-empty">This archive is empty.</div>';
  w11Dialog({
    title: f.name, icon: 'zip',
    body: `<div class="zipb-head"><span>Name</span><span>Size</span></div>
           <div class="zipb-list">${rows}</div>
           <p style="font-size:11.5px;color:#7c8794;margin:8px 0 0">${list.length} item${list.length === 1 ? '' : 's'} — read-only. Use Extract All to edit.</p>`,
    buttons: [{ label: 'Extract All\u2026', primary: true, value: 'extract' }, { label: 'Close', value: null }],
  }).then(res => { if (res && res.value === 'extract') zipExtractAllDialog(f, dir); });
}
// ── UI: Extract All… (Windows có dialog chọn đích + checkbox "Show extracted files") ──
async function zipExtractAllDialog(f, dir) {
  const suggested = fsDisplayPath(dir) + '\\' + f.name.replace(ZIP_RE, '');
  const res = await w11Dialog({
    title: 'Extract Compressed (Zipped) Folders', icon: 'zip',
    body: '<p style="font-size:12px;margin:0 0 8px">Files will be extracted to this folder:</p>',
    input: { value: suggested },
    buttons: [{ label: 'Extract', primary: true, value: 'ok' }, { label: 'Cancel', value: null }],
  });
  if (!res || res.value !== 'ok') return;
  // đích: đường dẫn người dùng gõ (dạng Windows) → canon nội bộ
  const target = fsCanon(String(res.input || suggested).replace(/\\/g, '/'));
  const parent = target.includes('/') ? target.slice(0, target.lastIndexOf('/')) : null;
  const leaf = target.includes('/') ? target.slice(target.lastIndexOf('/') + 1) : target;
  if (!parent || !fsResolve(store.get().fs, parent)) {
    await w11Dialog({ title: 'Extract Compressed (Zipped) Folders', icon: 'warning',
      body: `The path <b>${esc(String(res.input))}</b> is not valid.`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  if (!fsWritable(parent)) {
    await w11Dialog({ title: 'Extract Compressed (Zipped) Folders', icon: 'warning',
      body: 'Destination folder is read-only.', buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  store.set(st => withDir(st, parent, ch => {
    if (!ch.some(x => x.name === leaf && x.type === 'folder'))
      ch.push({ name: leaf, type: 'folder', children: [], mtime: clockNow() });
  }));
  zipExtractInto(f.zip, parent + '/' + leaf);
  pushUndo({ type: 'new', dir: parent, name: leaf });   // ADR-32: Undo gỡ thư mục vừa giải nén
  navTo(parent + '/' + leaf); launch('files'); refreshFilesWin();
}

// ADR-7: Shortcut wizard trong Explorer (KHÔNG đụng Desktop Shell frozen — helper riêng,
// cùng format entry {shortcut:true,target} với ADR-1v2)
async function createShortcutInto(dir) {
  const res = await w11Dialog({ title: 'Create Shortcut', icon: 'link',
    body: 'Type the location of the item:',
    input: { value: 'C:\\Users\\user\\Documents\\notes.txt' },
    buttons: [{ label: 'Create', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
  if (res.value !== 'ok') return;
  const canon = fsCanon(res.input);
  const parent = canon.includes('/') ? canon.slice(0, canon.lastIndexOf('/')) : null;
  const fname = canon.includes('/') ? canon.slice(canon.lastIndexOf('/') + 1) : canon;
  const exists = parent ? fsList(store.get().fs, parent).some(x => x.name === fname)
    : !!fsResolve(store.get().fs, canon);
  if (!exists) {
    await w11Dialog({ title: 'Create Shortcut', icon: 'link',
      body: `The file <b>${esc(res.input)}</b> cannot be found.`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  store.set(st => withDir(st, dir, ch => {
    let n = fname.replace(/\.[^.]+$/, '') + ' - Shortcut', i = 2;
    while (ch.some(x => x.name === n)) n = fname.replace(/\.[^.]+$/, '') + ' - Shortcut (' + (i++) + ')';
    ch.push({ name: n, type: 'file', shortcut: true, target: canon, content: '', mtime: Date.now() });
  }));
  refreshFilesWin();
}
// tạo file/folder mới → vào thẳng inline rename (Explorer behavior)
function newEntry(dir, type) {
  audio.click();
  let made = '';
  store.set(st => withDir(st, dir, ch => {
    const base = type === 'folder' ? 'New folder' : 'New Text Document';
    const ext = type === 'folder' ? '' : '.txt';
    let n = base + ext, i = 2;
    while (ch.some(x => x.name === n)) n = `${base} (${i++})${ext}`;
    ch.push(type === 'folder'
      ? { name: n, type: 'folder', children: [], mtime: Date.now() }
      : { name: n, type: 'file', content: '', mtime: Date.now() });
    renaming = n; made = n;
  }));
  if (made) pushUndo({ type: 'new', dir, name: made });   // ADR-7: Undo phủ New
  refreshFilesWin();
}
async function pasteClipboard(dir) {
  const current = clipboard;
  if (!current?.files.length || !fsWritable(dir)) return;
  if (current.cut && current.fromDir === 'Trash') {
    if (await rbRestore(current.files.map(f => f.rbId).filter(Boolean), dir) && clipboard === current) {
      clipboard = null;
      refreshFilesWin();
    }
    return;
  }
  const entries = current.files.map((file, i) => ({
    f: current.cut ? current.sources[i] : file,
    dir: file.__dir || current.fromDir,
  })).filter(({ f, dir }) => f && (!current.cut || fsList(store.get().fs, dir).includes(f)));
  if (!entries.length) {
    showToast({ title: 'File Explorer', body: 'The original items are no longer available.' });
    return;
  }
  const records = await transferEntries(entries, dir, !current.cut);
  if (current.cut && clipboard === current && records.length) {
    const moved = new Set(records.map(record => record.file));
    const remaining = current.files.map((file, i) => ({ file, source: current.sources[i] }))
      .filter(({ source }) => !moved.has(source));
    clipboard = remaining.length ? { ...current, files: remaining.map(x => x.file), sources: remaining.map(x => x.source) } : null;
    refreshFilesWin(); renderShell();
  }
}
function refreshFilesWin() {
  const w = windows.get(winOfApp('files'));
  if (w && !w.minimized) renderAppBody('files', w.el.querySelector('.app-body'));
}
async function transferEntries(entries, toDir, copy) {
  toDir = fsCanon(toDir);
  if (!fsWritable(toDir)) return [];
  if (entries.some(({ f, dir }) => {
    const path = fsCanon(dir) + '/' + f.name;
    return f.type === 'folder' && (toDir === path || toDir.startsWith(path + '/'));
  })) {
    showToast({ title: 'File Explorer', body: 'Choose a destination outside the folder being transferred.' });
    return [];
  }
  entries = entries.filter(({ dir }) => copy || fsCanon(dir) !== toDir);
  if (!entries.length) return [];
  const dstList = fsList(store.get().fs, toDir);
  const conflicts = new Map();
  let foldersCollide = false;
  for (const { f, dir } of entries) {
    if (copy && fsCanon(dir) === toDir) continue;
    const existing = dstList.find(item => item.name === f.name);
    if (existing) {
      conflicts.set(f.name, { file: existing, mtime: existing.mtime });
      foldersCollide ||= f.type === 'folder' || existing.type === 'folder';
    }
  }
  const collisions = [...conflicts.keys()];
  let mode = 'keepboth';
  if (collisions.length) {
    mode = await w11Dialog({
      title: `${collisions.length === 1 ? '1 item' : collisions.length + ' items'} with the same name`,
      icon: 'copy',
      body: `The destination already has ${collisions.length === 1
          ? `an item named "<b>${esc(collisions[0])}</b>"` : `<b>${collisions.length}</b> items with the same names`}.
        ${foldersCollide ? '' : `<button class="conflict-opt" data-pick="replace">${fi('refresh', 15)} <b>Replace the file${collisions.length > 1 ? 's' : ''} in the destination</b></button>`}
        <button class="conflict-opt" data-pick="skip">${fi('close', 15)} <b>Skip matching items</b></button>
        <button class="conflict-opt" data-pick="keepboth">${fi('copy', 15)} <b>Let me keep both</b></button>`,
      buttons: [{ label: 'Cancel', value: 'cancel' }],
    });
    if (!mode || mode === 'cancel') return [];
  }
  const result = saveTransfer(entries, toDir, { copy, mode, conflicts });
  if (!result.saved) {
    reportFileWriteFailure(result, 'The transfer was not saved. Your files are still in their original locations.');
    return [];
  }
  const { records } = result;
  if (!records.length) return records;
  audio.click();
  pushUndo({ type: 'transfer', label: copy ? 'Copy' : 'Move', records });
  if (filesDir === toDir) {
    filesSelSet = new Set(records.map(record => record.name));
    filesSel = records.at(-1).name;
  }
  refreshFilesWin(); renderShell();
  return records;
}

function fsDropMove(entries, toDir, copy) {
  if (entries[0]?.dir === 'Trash') {
    if (toDir !== 'Trash') return rbRestore(entries.map(({ f }) => f.rbId), toDir);
    return;
  }
  if (fsCanon(toDir) === 'Trash') return rbDelete(entries.map(({ f, dir }) => ({ name: f.name, dir })));
  return transferEntries(entries, toDir, copy);
}

function fileMTime(f) { return f.mtime || CLOCK_EPOCH_FALLBACK; }   // ADR-30
function fmtMTime(f) { return clockFormat(fileMTime(f), 'datetime'); }   // ADR-30
function sortedItems(items) {
  const dirMul = filesSort.asc ? 1 : -1;
  const key = filesSort.by;
  return [...items].sort((a, b) => {
    // Explorer: folder LUÔN trên file (bất kể chiều sort)
    if ((a.type === 'folder') !== (b.type === 'folder')) return a.type === 'folder' ? -1 : 1;
    let r = 0;
    if (key === 'name') r = a.name.localeCompare(b.name, undefined, { numeric: true });
    else if (key === 'size') r = ((a.content || '').length) - ((b.content || '').length);
    else if (key === 'date') r = fileMTime(a) - fileMTime(b);
    else if (key === 'origin') r = (a.origin || '').localeCompare(b.origin || '');   // ADR-20
    else if (key === 'deleted') r = (a.delTime || 0) - (b.delTime || 0);             // ADR-20
    else if (key === 'type') r = (a.name.split('.').pop() || '').localeCompare(b.name.split('.').pop() || '');
    return r * dirMul;
  });
}
function entryTypeName(f) {
  if (f.type === 'folder') return 'File folder';
  if (f.system) return 'System folder';   // This PC / Recycle Bin
  if (f.shortcut) return 'Shortcut';
  return fileAssoc(f.name).typeName;   // ADR-7: registry duy nhất
}
// ═══ ICON CỦA MỘT ENTRY — dùng CHUNG cho màn hình nền và Explorer ═══
// Shortcut hiện icon của ĐÍCH (app → icon app, thư mục → icon thư mục), đúng Windows.
function deskIconArt(f, size) {
  if (f.shortcut && typeof f.target === 'string') {
    if (f.target.startsWith('app:')) {
      const aid = f.target.slice(4);
      if (APPS[aid]) return appIcon(aid, size, 'big');
    } else {
      const t = fsCanon(f.target);
      if (t === 'This PC') return fc('thispc', size, 'big');
      if (t === 'Trash') return fc(fsList(store.get().fs, 'Trash').length ? 'recycleFull' : 'recycleEmpty', size, 'big');
      const node = fsResolve(store.get().fs, t);
      if (node && (node.type === 'folder' || node.children)) return fc('folder', size, 'big');
    }
    return fc('fileTxt', size, 'big');
  }
  return f.type === 'folder' ? fc('folder', size, 'big') : ffile(f.name, size);
}
const deskIconLabel = (f) => f.name.replace(/\.lnk$/i, '');
// This PC / Recycle Bin (system:true) không xoá / đổi tên được — đúng Windows.
function deskIsSystem(name) {
  const f = fsList(store.get().fs, 'Desktop').find(x => x.name === name);
  return !!(f && f.system);
}
function deskDeletable(iconId) {
  return iconId.startsWith('file:') && !deskIsSystem(iconId.slice(5));
}
// Overlay mũi tên nằm TRONG khung icon (góc dưới-trái) — .ico-wrap co đúng bằng icon
// nên overlay không bao giờ đè lên chữ. Desktop và Explorer dùng chung một hàm.
function shortcutIcoHtml(f, base) {
  // Windows KHÔNG vẽ mũi tên trên This PC / Recycle Bin (chúng là system folder, không phải .lnk)
  return (f.shortcut && !f.system)
    ? `<span class="ico-wrap">${base}<span class="sc-overlay" title="Shortcut">${fi('scArrow', 11)}</span></span>`
    : `<span class="ico-wrap">${base}</span>`;
}
// ═══ PASS3 P1: GROUP BY — bucket như Explorer thật ═══
function groupKeyOf(f, mode) {
  if (mode === 'date') {
    const t = fileMTime(f);
    const now = new Date();
    const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const today = startOfDay(now);
    const dow = (now.getDay() + 6) % 7;                 // Mon=0
    const weekStart = today - dow * 86400000;
    if (t >= today) return 'Today';
    if (t >= today - 86400000) return 'Yesterday';
    if (t >= weekStart) return 'Earlier this week';
    if (t >= weekStart - 7 * 86400000) return 'Last week';
    return 'A long time ago';
  }
  if (mode === 'name') {
    const c = (f.name[0] || '#').toUpperCase();
    return /[A-Z]/.test(c) ? c : /[0-9]/.test(c) ? '0-9' : '#';
  }
  if (mode === 'type') return entryTypeName(f);
  if (mode === 'size') {
    if (f.type === 'folder') return 'Folders';
    const kb = (f.content || '').length / 1024;
    if (kb < 16) return 'Small (0 - 16 KB)';
    if (kb < 1024) return 'Medium (16 KB - 1 MB)';
    return 'Large (1 - 128 MB)';
  }
  return '';
}
// thứ tự bucket cố định (Explorer): date mới→cũ, size lớn nhóm sau
const GROUP_ORDER = {
  date: ['Today', 'Yesterday', 'Earlier this week', 'Last week', 'A long time ago'],
  size: ['Folders', 'Small (0 - 16 KB)', 'Medium (16 KB - 1 MB)', 'Large (1 - 128 MB)'],
};
function groupedItems(items, mode) {
  // trả [ [groupLabel, items[]] ] — items đã sort sẵn
  const map = new Map();
  for (const f of items) {
    const k = groupKeyOf(f, mode);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(f);
  }
  const keys = [...map.keys()];
  const order = GROUP_ORDER[mode];
  keys.sort((a, b) => order ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b));
  return keys.map(k => [k, map.get(k)]);
}


﻿// ============================================================
// SNIPPING TOOL / SCREEN CAPTURE SERVICE (ADR-51) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-51: SNIPPING TOOL / SCREEN CAPTURE SERVICE ═══════════════
// Windows: Win+Shift+S mở overlay chọn vùng; PrtScn chụp TOÀN màn hình.
// Ảnh chụp đi vào Clipboard (ADR-19) + lưu file PNG THẬT vào Pictures/Screenshots
// + báo qua store.notifications (producer duy nhất của ADR-18).
//
const SNIP_DIR = 'Pictures/Screenshots';   // Windows lưu ảnh chụp màn hình vào đây
let snipOverlayEl = null;
let snipCapturing = false;
let snipDelayTimer;
function snipIsOpen() { return !!snipOverlayEl; }
// Keep a layout preview available if DOM rasterization fails.
function snipLayoutPreview(sx, sy, sw, sh) {
  const scr = document.getElementById('screenEl');
  const sb = scr.getBoundingClientRect();
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(sw));
  cv.height = Math.max(1, Math.round(sh));
  const c = cv.getContext('2d');
  // nền: màu accent/wallpaper hiện hành (đọc từ computed style — không hardcode)
  const bg = getComputedStyle(scr).backgroundColor || '#12233f';
  c.fillStyle = /rgba?\(0, 0, 0, 0\)/.test(bg) ? '#12233f' : bg;
  c.fillRect(0, 0, cv.width, cv.height);
  // desktop icons + windows: vẽ theo hình học THẬT đang có trên màn hình
  const put = (r, fill, stroke, label) => {
    const x = r.left - sb.left - sx, y = r.top - sb.top - sy;
    if (x + r.width < 0 || y + r.height < 0 || x > cv.width || y > cv.height) return;
    c.fillStyle = fill; c.strokeStyle = stroke; c.lineWidth = 1;
    c.fillRect(x, y, r.width, r.height);
    c.strokeRect(x + .5, y + .5, r.width - 1, r.height - 1);
    if (label) {
      c.fillStyle = '#1a1f26'; c.font = '12px Segoe UI, system-ui, sans-serif';
      c.fillText(label, x + 10, y + 20);
    }
  };
  document.querySelectorAll('#deskIcons .dicon').forEach(d =>
    put(d.getBoundingClientRect(), 'rgba(255,255,255,.10)', 'rgba(255,255,255,.18)', ''));
  [...document.querySelectorAll('#winArea > .app-window')]
    .filter(w => w.style.display !== 'none')
    .sort((a, b) => (+a.style.zIndex || 0) - (+b.style.zIndex || 0))
    .forEach(w => put(w.getBoundingClientRect(), '#f3f6fa', '#9aa7b5',
      w.querySelector('.app-title span')?.textContent?.trim() || ''));
  const tb = document.getElementById('taskbar');
  if (tb) put(tb.getBoundingClientRect(), 'rgba(243,246,250,.94)', 'rgba(0,0,0,.10)', '');
  return cv;
}
async function snipCapture(how, rect) {
  if (snipCapturing || !visible) return;
  snipCapturing = true;
  const screen = document.getElementById('screenEl');
  const bounds = screen.getBoundingClientRect();
  const target = rect || bounds;
  const left = Math.round(Math.max(0, target.left - bounds.left));
  const top = Math.round(Math.max(0, target.top - bounds.top));
  const width = Math.round(Math.min(bounds.right, target.right) - bounds.left) - left;
  const height = Math.round(Math.min(bounds.bottom, target.bottom) - bounds.top) - top;
  try {
    if (width < 4 || height < 4) return;
    const snipWindow = windows.get(winOfApp('snip'))?.el;
    const { toCanvas } = await import('https://cdn.jsdelivr.net/npm/html-to-image@1.11.13/+esm');
    const source = await toCanvas(screen, {
      pixelRatio: 1,
      skipFonts: true,
      filter: node => node !== snipWindow && !node.matches?.('iframe, .snip-overlay, .w11toast'),
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(source, left, top, width, height, 0, 0, width, height);
    if (visible && !snipCommit(canvas, how)) throw new Error('Snip image could not be encoded');
  } catch {
    if (visible) snipCommit(snipLayoutPreview(left, top, width, height), how + ' · Layout preview');
  } finally {
    snipCapturing = false;
  }
}
// cửa GHI DUY NHẤT của snip: clipboard + file + notification
function snipCommit(cv, how) {
  let png = '';
  try { png = cv.toDataURL('image/png'); } catch { png = ''; }
  if (!png) return null;
  // ADR-19 (frozen) chỉ lưu STRING cho kind 'text'; kind khác bị coi là mảng file
  // (clipPersist gọi x.data.map) ⇒ dùng đúng kind 'text' cho dataURL, không sửa ADR-19.
  clipPush('text', `Screenshot ${cv.width}\u00d7${cv.height}`, png);   // ADR-19
  let made = '';
  store.set(st => withDir(st, SNIP_DIR, ch => {
    let n = 1, name = 'Screenshot.png';
    while (ch.some(x => x.name === name)) name = `Screenshot (${++n}).png`;
    ch.push({ name, type: 'file', content: png, mtime: clockNow() });
    made = name;
  }));
  if (made) pushUndo({ type: 'new', dir: SNIP_DIR, name: made });        // ADR-32
  // giữ ảnh vừa cắt cho cửa sổ Snipping Tool + vẽ lại nếu app đang mở
  snipLast = { png, w: cv.width, h: cv.height, how, t: clockNow() };
  const snw = windows.get(winOfApp('snip'));
  if (snw && !snw.minimized) renderAppBody('snip', snw.el.querySelector('.app-body'));
  store.set(st => {
    st.notifications.unshift({ icon: '\u2702', title: 'Snipping Tool',
      body: `${made} \u2014 ${how}, copied to clipboard`, t: clockNow() });
    if (st.notifications.length > 6) st.notifications.pop();
  });
  refreshFilesWin();
  return made;
}
function snipClose() {
  if (!snipOverlayEl) return;
  const el = snipOverlayEl; snipOverlayEl = null;
  el.__snipWindow?.classList.remove('snip-picking');
  el.__rawKey?.();
  el.remove();
  inputSetFocus('desktop', null);
  focusTopWindow();
}
// PrtScn: chụp toàn màn hình ngay, không overlay
function snipFullScreen() {
  return snipCapture('full screen');
}
// ═══ CỬA SỔ SNIPPING TOOL (app thật trong registry ADR-9) ═══
// Ảnh cắt gần nhất được giữ ở đây để cửa sổ hiển thị + lưu/copy lại.
let snipLast = null;             // { png, w, h, how, t }
let snipDelay = 0;               // giây trễ trước khi mở overlay (Windows có 0/3/5/10s)
let snipMode = 'region';
function renderSnip(el) {
  const has = !!snipLast;
  el.innerHTML = `
    <div class="snipapp">
      <div class="snipapp-bar">
        <button class="snipapp-new" id="snNew">${fi('cut', 14)} New</button>
        <select id="snMode" title="Snipping mode">
          <option value="region" ${snipMode === 'region' ? 'selected' : ''}>Rectangle</option>
          <option value="window" ${snipMode === 'window' ? 'selected' : ''}>Window</option>
          <option value="full" ${snipMode === 'full' ? 'selected' : ''}>Full screen</option>
        </select>
        <select id="snDelay" title="Delay">
          ${[0, 3, 5, 10].map(d => `<option value="${d}" ${d === snipDelay ? 'selected' : ''}>${d ? d + 's delay' : 'No delay'}</option>`).join('')}
        </select>
        <span style="flex:1"></span>
        <button class="snipapp-act" id="snCopy" ${has ? '' : 'disabled'} title="Copy (Ctrl+C)">${fi('copy', 14)}</button>
        <button class="snipapp-act" id="snSave" ${has ? '' : 'disabled'} title="Save as (Ctrl+S)">${fi('download', 14)}</button>
        <button class="snipapp-act" id="snEdit" ${has ? '' : 'disabled'} title="Edit in Paint">${fi('personalize', 14)}</button>
      </div>
      <div class="snipapp-stage">
        ${has
          ? `<img src="${escT(snipLast.png)}" alt="">`
          : `<div class="snipapp-empty">${fc('snip', 56)}
              <p>Select <b>New</b> or press <b>Win+Shift+S</b> to capture the screen.</p>
              <p class="sub">Snips are saved to <b>Pictures</b> and copied to the clipboard.</p></div>`}
      </div>
      ${(() => {
        // "Recent captures" của Snipping Tool: đọc THẲNG các ảnh snip đã lưu trong Pictures
        const recents = ['Pictures/Screenshots', 'Pictures']
          .flatMap(d0 => (fsList(store.get().fs, d0) || [])
            .filter(f => f.type !== 'folder' && PH_IMG_RE.test(f.name) && (d0 === SNIP_DIR || /^snip/i.test(f.name)))
            .map(f => ({ f, dir: d0 })))
          .sort((a, b) => fileMTime(b.f) - fileMTime(a.f)).slice(0, 8);
        if (!recents.length) return '';
        return `<div class="snip-recent">
          <div class="snip-recent-h">Recent captures</div>
          <div class="snip-recent-row">${recents.map(({ f, dir: d0 }) => `
            <button class="snip-rec" data-snipopen="${escT(f.name)}" data-snipdir="${escT(d0)}" title="${escT(f.name)}">
              <span class="snip-rec-img" style="background-image:url('${phBitmap(f.name, f.content).url}')"></span>
              <span class="snip-rec-nm">${esc(f.name.replace(/^Snip /i, ''))}</span></button>`).join('')}</div></div>`;
      })()}
      <div class="snipapp-status">${has
        ? `${snipLast.w} × ${snipLast.h}px · ${esc(snipLast.how)} · ${esc(clockFormat(snipLast.t, 'time'))}`
        : 'No snip yet'}</div>
    </div>`;
  const modeSel = el.querySelector('#snMode');
  modeSel.onchange = e => { snipMode = e.target.value; };
  el.querySelector('#snDelay').onchange = e => { snipDelay = +e.target.value; };
  el.querySelector('#snNew').onclick = () => {
    audio.click();
    const mode = modeSel.value;
    const go = () => {
      if (!visible || !el.isConnected) return;
      if (mode === 'full') snipFullScreen();
      else snipOpen(mode);
    };
    clearTimeout(snipDelayTimer);
    if (snipDelay > 0) snipDelayTimer = setTimeout(go, snipDelay * 1000);
    else go();
  };
  // bấm một ảnh trong "Recent captures" → mở bằng Photos (đúng Snipping Tool)
  el.querySelectorAll('[data-snipopen]').forEach(btn => btn.onclick = () => {
    audio.click();
    const f = fsList(store.get().fs, btn.dataset.snipdir).find(x => x.name === btn.dataset.snipopen);
    if (f) openEntry(f, btn.dataset.snipdir);
  });
  const capture = snipLast;
  if (capture) {
    el.querySelector('#snCopy').onclick = () => {
      audio.click();
      clipPush('text', `Screenshot ${capture.w}\u00d7${capture.h}`, capture.png);
      if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        const png = fetch(capture.png).then(response => response.blob());
        navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).catch(() => {});
      }
    };
    el.querySelector('#snSave').onclick = async () => {
      audio.click();
      const res = await w11Dialog({ title: 'Save As', icon: 'download', body: 'File name:',
        input: { value: `Snip ${new Date(capture.t).toISOString().slice(11, 19).replace(/:/g, '-')}.png`, select: 'stem' },
        buttons: [{ label: 'Save', primary: true, value: 'ok' }, { label: 'Cancel', value: null }] });
      if (!res || res.value !== 'ok') return;
      const nm0 = (res.input || '').trim();
      const error = validateRename(nm0);
      if (error) {
        await w11Dialog({ title: 'Save As', body: esc(error), buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
        return;
      }
      const nm = /\.png$/i.test(nm0) ? nm0 : nm0 + '.png';
      const existing = fsResolve(store.get().fs, 'Pictures/' + nm);
      const revision = fsRevision(existing);
      if (existing) {
        if (existing.type === 'folder') return;
        const replace = await w11Dialog({ title: 'Confirm Save As', body: `<b>${esc(nm)}</b> already exists. Replace it?`,
          buttons: [{ label: 'Replace', primary: true, value: true }, { label: 'Cancel', value: false }] });
        if (!replace) return;
      }
      if ((fsResolve(store.get().fs, 'Pictures/' + nm) || null) !== existing || fsRevision(existing) !== revision) {
        showToast({ title: 'Snipping Tool', body: 'The destination changed. Your capture is still open.' });
        return;
      }
      if (!commitDocument('Pictures', nm, capture.png)) return;
      phBitmapCache.clear(); refreshFilesWin();
    };
    el.querySelector('#snEdit').onclick = () => {
      audio.click();
      const nm = `Snip ${capture.t}.png`;
      store.set(st => withDir(st, 'Pictures', ch => {
        if (!ch.some(f => f.name === nm)) ch.push({ name: nm, type: 'file', content: capture.png, mtime: clockNow() });
      }));
      phBitmapCache.clear();
      ptOpenExternal('Pictures', nm);
    };
  }
}
function snipOpen(initialMode = 'region') {
  if (snipOverlayEl || snipCapturing) return false;
  closeCtxMenu(); hideSnapFlyout();
  const scr = document.getElementById('screenEl');
  const sb = scr.getBoundingClientRect();
  const ov = document.createElement('div');
  ov.className = 'snip-overlay';
  ov.innerHTML = `<div class="snip-hint">Drag to snip \u00b7 <b>W</b> window \u00b7 <b>F</b> full screen \u00b7 Esc to cancel</div>
    <div class="snip-modes">
      <button data-snipmode="region" class="on">${fi('cut', 13)} Rectangle</button>
      <button data-snipmode="window">${fi('maximize', 13)} Window</button>
      <button data-snipmode="full">${fi('view', 13)} Full screen</button>
    </div>
    <div class="snip-sel" hidden></div>`;
  scr.appendChild(ov);
  snipOverlayEl = ov;
  ov.__snipWindow = windows.get(winOfApp('snip'))?.el;
  ov.__snipWindow?.classList.add('snip-picking');
  const selEl = ov.querySelector('.snip-sel');
  const hint = ov.querySelector('.snip-hint');
  let mode;
  const setMode = next => {
    if (next === 'full') { snipClose(); snipFullScreen(); return; }
    mode = next;
    selEl.hidden = true;
    hint.textContent = mode === 'window' ? 'Select a window · Esc to cancel' : 'Drag to snip · W window · F full screen · Esc to cancel';
    ov.querySelectorAll('[data-snipmode]').forEach(button => {
      button.classList.toggle('on', button.dataset.snipmode === mode);
    });
  };
  const windowAt = e => document.elementsFromPoint(e.clientX, e.clientY)
    .map(el => el.closest('.app-window')).find(win => win && win !== ov.__snipWindow);
  setMode(initialMode === 'window' ? 'window' : 'region');
  let dragging = false, x0 = 0, y0 = 0;
  const local = e => [e.clientX - sb.left, e.clientY - sb.top];
  ov.onpointerdown = e => {
    if (e.button !== 0 || e.target.closest('.snip-modes')) return;
    e.stopPropagation(); e.preventDefault();
    if (mode === 'window') {
      const target = windowAt(e);
      if (!target) return;
      snipClose();
      snipCapture('window', target.getBoundingClientRect());
      return;
    }
    dragging = true; [x0, y0] = local(e);
    ov.setPointerCapture(e.pointerId);
    selEl.hidden = false;
    selEl.style.cssText = `left:${x0}px;top:${y0}px;width:0;height:0`;
  };
  ov.onpointermove = e => {
    if (mode === 'window') {
      const target = e.target.closest('.snip-modes') ? null : windowAt(e);
      selEl.hidden = !target;
      if (!target) return;
      const r = target.getBoundingClientRect();
      selEl.style.cssText = `left:${r.left - sb.left}px;top:${r.top - sb.top}px;width:${r.width}px;height:${r.height}px`;
      return;
    }
    if (!dragging) return;
    const [x, y] = local(e);
    selEl.style.left = Math.min(x0, x) + 'px'; selEl.style.top = Math.min(y0, y) + 'px';
    selEl.style.width = Math.abs(x - x0) + 'px'; selEl.style.height = Math.abs(y - y0) + 'px';
  };
  ov.onpointerup = e => {
    if (!dragging) return;
    dragging = false;
    const [x, y] = local(e);
    const sx = Math.min(x0, x), sy = Math.min(y0, y);
    const sw = Math.abs(x - x0), sh = Math.abs(y - y0);
    snipClose();
    if (sw < 4 || sh < 4) return;              // click nhầm ⇒ huỷ, không tạo file rác
    snipCapture('region', new DOMRect(sb.left + sx, sb.top + sy, sw, sh));
  };
  ov.onpointercancel = () => { dragging = false; selEl.hidden = true; };
  ov.querySelectorAll('[data-snipmode]').forEach(btn => btn.onclick = () => setMode(btn.dataset.snipmode));
  // ADR-31: overlay sở hữu bàn phím ở scope popup; Esc huỷ
  inputSetFocus('popup', null, ov);
  ov.__rawKey = inputRawKey('popup', e => {
    if (e.key === 'Escape') { e.preventDefault(); snipClose(); }
    else if (e.key.toLowerCase() === 'w') { e.preventDefault(); setMode('window'); }
    else if (e.key.toLowerCase() === 'f') { e.preventDefault(); setMode('full'); }
  });
  return true;
}




﻿// ============================================================
// EDGE BROWSER CORE (ADR-17A) — extracted from desktop.js
// ============================================================
// ═══════════════ EDGE BROWSER CORE (ADR-17A) ═══════════════
// Navigation model 1 source of truth: edgeNav {stack, idx, loading}.
// currentPage = stack[idx] ?? 'ntp'; URL hiển thị được suy từ trang hiện tại.
// ═══ ADR-17B: SESSION MODEL — tabs[] là source of truth; mỗi tab SỞ HỮU nav 17A riêng ═══
let edgeSession = null;   // {tabs:[{id,nav:{stack,idx,loading},pinned,title}], active, closed:[]}
let edgeTabSeq = 1;
// ═══ ADR-57 Phase 7g (Edge): phiên tab thuộc về CỬA SỔ ═══
// PER-INSTANCE : `session` (tabs + active + closed) — mỗi cửa sổ Edge có bộ tab riêng.
// PER-APP      : `edgeHist`, `edgeFavs`,
//                `edgeSettings`, `edgeDls`, `edgeInPrivate`, khoá persist `edgeState2`.
//
// DẠNG CONTAINER Ở PHA NÀY = **PROXY**, không phải bản sao. Lý do đo được: `edgeSession` bị
// đọc/ghi bởi các hàm MỨC MODULE không có ngữ cảnh cửa sổ (`edgeSessionGet`, `edgeActiveTab`,
// `wireStartPower`…). Instance PRIMARY proxy thẳng vào biến module ⇒ hành vi một-cửa-sổ giống
// hệt hôm nay THEO CÁCH XÂY DỰNG; instance thứ hai (chỉ có từ Phase 10) mới có ô nhớ riêng.
const edgeProxy0 = {
  get session() { return edgeSession; },
  set session(v) { edgeSession = v; },
  find: { open: false, q: '', mcase: false, idx: 0, n: 0 },   // ADR-63: find-in-page per-window
};
function edgeStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return edgeProxy0;
  if (!st.edge) st.edge = wsIsPrimary(winId) ? edgeProxy0
    : { session: null, find: { open: false, q: '', mcase: false, idx: 0, n: 0 } };
  return st.edge;
}
function edgeNewTabObj(stack, idx, pinned, title) {
  return { id: 'et' + (edgeTabSeq++), pinned: !!pinned, title: title || 'New tab',
    nav: { stack: stack || ['ntp'], idx: idx ?? 0, loading: false } };
}
function edgeSessionGet() {
  if (edgeSession) return edgeSession;
  const st2 = uiGet('edgeState2', null);
  if (st2 && Array.isArray(st2.tabs) && st2.tabs.length) {
    edgeSession = {
      tabs: st2.tabs.map(t => edgeNewTabObj(t.stack, t.idx, t.pinned, t.title)),
      active: Math.min(st2.active || 0, st2.tabs.length - 1),
      closed: [],   // session-only (Edge)
    };
  } else {
    // MIGRATION từ 'edgeState' 17A (1 stack) → 1 tab
    const st = uiGet('edgeState', null);
    edgeSession = st && Array.isArray(st.stack) && st.stack.length
      ? { tabs: [edgeNewTabObj(st.stack, Math.min(st.idx, st.stack.length - 1))], active: 0, closed: [] }
      : { tabs: [edgeNewTabObj()], active: 0, closed: [] };
  }
  return edgeSession;
}
function edgeActiveTab() { const ss = edgeSessionGet(); return ss.tabs[ss.active]; }
// ═══ ADR-17C: HISTORY + FAVORITES MODELS ═══
// history = nhật ký COMMIT toàn browser (khác nav stack per-tab); ghi DUY NHẤT khi
// navigation commit (goNav push / seam push) — back/forward/refresh KHÔNG ghi.
let edgeHist = null;    // [{page,title,t}] newest-first cap 200
let edgeFavs = null;    // [{page,title}] — reference tới page, KHÔNG copy state
function edgeHistGet() { if (!edgeHist) edgeHist = uiGet('edgeHistory', null) || []; return edgeHist; }
function edgeFavsGet() { if (!edgeFavs) edgeFavs = uiGet('edgeFavs', null) || []; return edgeFavs; }
// ═══ ADR-48: INPRIVATE — phiên duyệt riêng tư (Edge thật) ═══
// State phiên, KHÔNG persist (đúng bản chất: đóng trình duyệt là mất).
let edgeInPrivate = false;
function edgeInPrivateGet() { return edgeInPrivate === true; }
function edgeInPrivateSet(on) { edgeInPrivate = !!on; }
function edgeHistAdd(page) {
  if (edgeInPrivate) return;                                  // ADR-48: InPrivate KHÔNG ghi history
  if (page === 'ntp' || page.startsWith('edge://')) return;   // như Edge: NTP/internal không vào history
  const h = edgeHistGet();
  h.unshift({ page, title: page, t: Date.now() });
  if (h.length > 200) h.pop();
  uiSet('edgeHistory', h);
}
function edgeFavOf(page) { return edgeFavsGet().find(f => f.page === page) || null; }
// ═══ ADR-17E: BROWSER SETTINGS MODEL — edgeSettings source of truth duy nhất ═══
const EDGE_SET_DEFAULTS = { startup: 'continue', showFavBar: true, showHome: false,
  zoom: 100, dlFolder: 'Downloads', dlAsk: false, engine: 'google' };
let edgeSettings = null;
function edgeSettingsGet() {
  if (!edgeSettings) edgeSettings = { ...EDGE_SET_DEFAULTS, ...(uiGet('edgeSettings', null) || {}) };
  return edgeSettings;
}
function edgeSetSet(key, val) {
  edgeSettingsGet()[key] = val;
  uiSet('edgeSettings', edgeSettings);
}
function edgeSetReset() {
  edgeSettings = { ...EDGE_SET_DEFAULTS };
  uiSet('edgeSettings', edgeSettings);
}
// ═══ ADR-17D: DOWNLOAD MODEL — downloads[] source of truth, lifecycle máy trạng thái ═══
// queued → downloading → completed | cancelled | failed. Transition qua dlTransition DUY NHẤT.
// File ghi vào fs CHỈ tại commit completed. Progress do model tick — UI chỉ đọc.
let edgeDls = null;             // [{id,name,url,size,received,state,t}] newest-first
let edgeDlSeq = 1;
const edgeDlTimers = new Map(); // id -> interval (không persist)
function edgeDlsGet() {
  if (!edgeDls) {
    edgeDls = uiGet('edgeDownloads', null) || [];
    // đang 'downloading'/'queued' mà reload → interrupted = failed (Edge)
    let dirty = false;
    for (const d of edgeDls) if (d.state === 'downloading' || d.state === 'queued') { d.state = 'failed'; dirty = true; }
    if (dirty) uiSet('edgeDownloads', edgeDls);
  }
  return edgeDls;
}
function edgeDlPersist() { uiSet('edgeDownloads', edgeDlsGet()); }
const DL_EDGES = { queued: ['downloading', 'cancelled'], downloading: ['completed', 'cancelled', 'failed'],
  completed: [], cancelled: [], failed: [] };
function dlTransition(dl, next) {
  if (!DL_EDGES[dl.state]?.includes(next)) return false;   // cạnh không hợp lệ = từ chối
  dl.state = next;
  if (next !== 'downloading') {   // terminal → dọn timer
    clearInterval(edgeDlTimers.get(dl.id));
    edgeDlTimers.delete(dl.id);
  }
  if (next === 'completed') {
    dl.received = dl.size;
    // ═══ COMMIT: điểm DUY NHẤT ghi file vào Filesystem (folder theo edgeSettings 17E) ═══
    dl.savedDir = dl.savedDir || edgeSettingsGet().dlFolder || 'Downloads';
    if (!fsResolve(store.get().fs, dl.savedDir) || !fsWritable(dl.savedDir)) dl.savedDir = 'Downloads';
    const name = availableFileName(fsList(store.get().fs, dl.savedDir), dl.name);
    const result = saveNewEntries(dl.savedDir, [
      { name, type: 'file', content: edgeDlContent(dl), size: dl.size, mtime: Date.now() },
    ]);
    if (result.saved) dl.savedAs = name;
    else {
      dl.state = 'failed';
      reportFileWriteFailure(result, `${dl.name} could not be saved. Retry the download after freeing space.`);
    }
  }
  edgeDlPersist();
  return true;
}
// nội dung file sinh deterministic theo (name,url) — pattern decoder ADR-16
function edgeDlContent(dl) {
  return `[Downloaded from https://${dl.url}]\nFile: ${dl.name}\nSize: ${dl.size} bytes\n` +
    `Saved: ${new Date().toISOString()}\n\n` + `${dl.name}\n`.repeat(Math.min(40, Math.max(3, Math.floor(dl.size / 4096))));
}
function edgeDlStart(name, url, size) {
  const dl = { id: 'dl' + Date.now() + '_' + (edgeDlSeq++), name, url, size, received: 0, state: 'queued', t: Date.now() };
  edgeDlsGet().unshift(dl);
  edgeDlPersist();
  // queued → downloading ngay (không có hàng đợi băng thông trong mô phỏng)
  dlTransition(dl, 'downloading');
  const speed = 90000 + (phHash(dl.id) % 120000);   // bytes / tick — cố định theo id
  edgeDlTimers.set(dl.id, setInterval(() => {
    if (dl.state !== 'downloading') { clearInterval(edgeDlTimers.get(dl.id)); edgeDlTimers.delete(dl.id); return; }
    if (!netInternet()) { dlTransition(dl, 'failed'); edgeDlNotifyUI(); return; }   // ADR-27: qua service
    dl.received = Math.min(dl.size, dl.received + speed);
    if (dl.received >= dl.size) dlTransition(dl, 'completed');
    edgeDlNotifyUI();
  }, 150));
  edgeDlNotifyUI();
  return dl;
}
// ADR-17E: entry point download có hỏi nơi lưu (dlAsk) — 17D edgeDlStart nguyên trạng
async function edgeDlRequest(name, url, size) {
  const st0 = edgeSettingsGet();
  if (!st0.dlAsk) return edgeDlStart(name, url, size);
  const res = await w11Dialog({ title: 'Save As', icon: 'download',
    body: `<div style="margin-bottom:6px;color:var(--app-muted)">Save in: <b>${esc(fsDisplayPath(st0.dlFolder))}</b></div>File name:`,
    input: { value: name, select: 'stem' },
    buttons: [{ label: 'Save', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
  if (res.value !== 'ok' || !res.input.trim() || INVALID_FN.test(res.input.trim())) return null;
  return edgeDlStart(res.input.trim(), url, size);
}
function edgeDlRetry(old) {
  // PHIÊN MỚI — entry cũ giữ nguyên trong lịch sử (không mutate)
  return edgeDlStart(old.name, old.url, old.size);
}
// ═══════════ DOWNLOAD LUÔN NẰM TRONG MÁY ẢO ═══════════
// Bắt buộc: Edge trong OS ảo KHÔNG BAO GIỜ ghi file xuống máy THẬT.
// Có đúng hai đường một file có thể rơi xuống host, chặn cả hai:
//   1. Người dùng gõ / bấm một URL trỏ thẳng tới file  → chặn tại goNav bằng vfsDownloadURL.
//   2. Trang thật trong iframe tự bung download        → chặn bằng thuộc tính `sandbox`
//      KHÔNG có `allow-downloads` (đo được: click <a download> trong iframe không sinh
//      bất kỳ sự kiện download nào ở host).
// Cả hai đều đổ về edgeDlRequest ⇒ file CHỈ tồn tại trong fs ảo; shelf + Explorer thấy ngay.
const DL_URL_RE = /\.(zip|rar|7z|tar|gz|tgz|bz2|pdf|docx?|xlsx?|pptx?|csv|exe|msi|iso|img|apk|dmg|deb|rpm|mp3|wav|flac|mp4|mkv|avi|mov)$/i;
// chỉ xét PHẦN ĐƯỜNG DẪN — tránh nhận nhầm google.com/search?q=abc.zip là file
function dlURLIsFile(page) {
  const raw = String(page || '').trim();
  if (!raw || raw.startsWith('edge://') || !raw.includes('.')) return false;
  let path;
  try { path = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw).pathname; }
  catch { path = raw.split('?')[0]; }
  return DL_URL_RE.test(path);
}
function dlNameFromURL(url) {
  const raw = String(url || '').split('#')[0];
  let name = '';
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    name = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
  } catch { name = raw.split('?')[0].split('/').pop() || ''; }
  name = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return name || 'download.bin';
}
// Edge THẬT: gõ URL trỏ tới file ⇒ KHÔNG rời trang hiện tại, chỉ bắt đầu tải.
// Bản mô phỏng làm y hệt — nhưng đích đến là fs ảo, không phải ổ đĩa thật.
function vfsDownloadURL(url) {
  const name = dlNameFromURL(url);
  let host = 'local';
  try { host = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).hostname || 'local'; } catch { /* giữ 'local' */ }
  const size = 24000 + (phHash(name + '@' + host) % 8000000);   // ổn định theo (tên, host)
  edgeDlRequest(name, host, size).then(dl => {
    if (!dl) return;
    // shelf bung ra ngay như Edge thật, không phải chờ tải xong
    windows.get(winOfApp('edge'))?.el.querySelector('.app-body')?.__openShelf?.();
  });
}
// UI refresh hook — shelf/page đăng ký; model gọi (UI là reader)
let edgeDlUIHook = null;
function edgeDlNotifyUI() {
  if (edgeDlUIHook) edgeDlUIHook();
  renderShell();          // nút Edge trên taskbar cập nhật vòng tiến trình + huy hiệu
}
// recentPages = DERIVED từ history (unique) — không storage riêng
function edgeRecentPages(n = 8) {
  const seen = new Set(), out = [];
  for (const h of edgeHistGet()) {
    if (seen.has(h.page)) continue;
    seen.add(h.page); out.push(h);
    if (out.length >= n) break;
  }
  return out;
}
// ═══ HỢP ĐỒNG 17A GIỮ NGUYÊN: edgeNavGet() = nav của ACTIVE TAB (pattern sess ADR-13) ═══
function edgeNavGet() { return edgeActiveTab().nav; }
function edgeCurrent() { const n = edgeNavGet(); return n.stack[n.idx] ?? 'ntp'; }
// FAVICON của tab: trang nội bộ dùng icon riêng, còn lại là ô chữ cái tô màu theo tên miền
// (đúng cách Edge dựng favicon dự phòng khi site chưa có icon).
function edgeFavicon(page, size = 13) {
  const pg = String(page || '');
  if (!pg || pg === 'ntp') return fi('globe', size);
  if (pg.startsWith('edge://')) {
    const k = pg.slice(7);
    return fi(k === 'downloads' ? 'download' : k === 'history' ? 'clock' : k === 'favorites' ? 'star' : 'settings', size);
  }
  if (pg.startsWith('pdf:')) return fc('filePdf', size);
  // trang nội bộ của phòng có icon riêng, không dùng ô chữ cái
  if (pg === 'weather.local') return `<span class="et-fav" style="background:#e8a33d">${fi('cloud', size - 3)}</span>`;
  const host = pg.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const ch = (host[0] || '?').toUpperCase();
  const hue = phHash(host) % 360;
  return `<span class="et-fav" style="background:hsl(${hue},58%,46%)">${esc(ch)}</span>`;
}
function edgeURLOf(page) {
  if (page === 'ntp') return '';
  if (page.startsWith('edge://')) return page;   // ADR-17C: internal pages hiển thị nguyên văn
  // file cục bộ trong máy ảo: Edge thật hiện đường dẫn file:///C:/... chứ không phải https://
  if (page.startsWith('pdf:')) {
    const full = page.slice(4), cut = full.lastIndexOf('/');
    return 'file:///' + (fsDisplayPath(full.slice(0, cut)) + '\\' + full.slice(cut + 1)).replace(/\\/g, '/');
  }
  return 'https://' + page;
}
function edgePersist() {
  const ss = edgeSessionGet();
  uiSet('edgeState2', {
    tabs: ss.tabs.map(t => ({ stack: t.nav.stack.slice(-30), idx: Math.min(t.nav.idx, 29), pinned: t.pinned, title: t.title })),
    active: ss.active,
  });
}
function edgeOpenPage(page) {
  const existing = windows.get(winOfApp('edge'));
  edgeIntent = page;
  try {
    launch('edge');
    if (existing && !existing._closing) renderAppBody('edge', existing.el.querySelector('.app-body'));
  } finally {
    edgeIntent = null;
  }
}
function renderEdge(el) {
  // ADR-57 Phase 7g: phiên tab của CHÍNH cửa sổ này (proxy ⇒ một cửa sổ = y hệt trước)
  const P = edgeStateOf(winIdOfEl(el));
  // ═══ ADR-17E: STARTUP MODE — cửa sổ Edge MỚI + startup='ntp' → reset về 1 tab NTP
  // (history/favs/downloads GIỮ NGUYÊN — đúng "Open the new tab page" của Edge) ═══
  if (!el.__edgeInit) {
    el.__edgeInit = true;
    if (edgeSettingsGet().startup === 'ntp') {
      edgeSessionGet();   // hydrate trước
      P.session = { tabs: [edgeNewTabObj()], active: 0, closed: [] };
      uiSet('edgeState2', null);
    }
  }
  const sess = edgeSessionGet();
  const nav = edgeNavGet();
  if (edgeIntent && edgeIntent !== edgeCurrent()) {
    nav.stack = nav.stack.slice(0, nav.idx + 1);
    nav.stack.push(edgeIntent);
    nav.idx = nav.stack.length - 1;
    edgeHistAdd(edgeIntent);
    edgePersist();
  }
  let edgePage = edgeCurrent();
  const edgeURL = edgeURLOf(edgePage);
  // ADR-17B: strip = pinned group trước, unpinned sau (Edge)
  const stripTabs = [...sess.tabs.filter(t => t.pinned), ...sess.tabs.filter(t => !t.pinned)];
  el.innerHTML = `
    ${edgeInPrivateGet() ? '<div class="edge-inprivate" id="edgeInPriv">' + fi('eye', 13) + '<span>InPrivate</span><button class="edge-inpriv-x" title="Turn off InPrivate">' + fi('close', 10) + '</button></div>' : ''}
    <div class="edge-tabs">
      ${stripTabs.map(t => {
        const act = t === sess.tabs[sess.active];
        const busy = act && nav.loading;
        return `<div class="edge-tab ${act ? 'act' : ''} ${t.pinned ? 'pinned' : ''}" data-etab="${t.id}" draggable="true" title="${escT(t.title)}">
          ${busy ? '<span class="et-spin"></span>' : edgeFavicon(act ? edgePage : t.nav.stack[t.nav.idx], 13)} ${t.pinned ? '' : `<span class="et-title" ${act ? 'id="tabTitle"' : ''}>${esc(act ? t.title : t.title)}</span>
          <span class="et-x" data-etx="${t.id}" title="Close tab (Ctrl+W)">${fi('close', 12)}</span>`}
          ${t.pinned && act ? '<span id="tabTitle" style="display:none"></span>' : ''}</div>`;
      }).join('')}
      <button class="edge-newtab" id="eNewTab" title="New tab (Ctrl+T)">${fi('plus', 14)}</button>
    </div>
    <div class="edge-bar">
      ${edgeSettingsGet().showHome ? `<button class="edge-nav" id="eHome" title="Home">${fi('home', 14)}</button>` : ''}
      <button class="edge-nav" id="eBack" title="Back (Alt+Left)" ${nav.idx > 0 ? '' : 'disabled'}>${fi('arrowL', 15)}</button>
      <button class="edge-nav" id="eFwd" title="Forward (Alt+Right)" ${nav.idx < nav.stack.length - 1 ? '' : 'disabled'}>${fi('arrowR', 15)}</button>
      <button class="edge-nav" id="eReload" title="${nav.loading ? 'Stop (Esc)' : 'Refresh (F5)'}">${nav.loading ? fi('close', 14) : fi('refresh', 14)}</button>
      <div class="edge-url">${fi('lock', 12)}<input id="eUrl" placeholder="Search or enter web address" value="${escT(edgeURL)}">
        <button class="edge-zoomlbl" id="eZoomLbl" title="Reset zoom (Ctrl+0)"
          style="display:${(edgeSettingsGet().zoom || 100) === 100 ? 'none' : ''}">${edgeSettingsGet().zoom || 100}%</button>
        <button class="edge-star ${edgeFavOf(edgeCurrent()) ? 'on' : ''}" id="eStar" title="${edgeFavOf(edgeCurrent()) ? 'Edit favorite (Ctrl+D)' : 'Add this page to favorites (Ctrl+D)'}">${fi('star', 13)}</button></div>
      <button class="edge-nav" id="eDl" title="Downloads (Ctrl+J)">${fi('download', 15)}</button>
      <button class="edge-nav" id="eMore" title="Settings and more">${fi('more', 15)}</button>
      <div class="edge-progress" id="eProg" style="display:${nav.loading ? '' : 'none'}"><i></i></div>
    </div>
    ${edgeSettingsGet().showFavBar && edgeFavsGet().length ? `<div class="edge-favbar" id="eFavBar">
      ${edgeFavsGet().map((f, i) => `<button class="edge-favitem" data-fav="${i}" title="${escT(edgeURLOf(f.page))}">${edgeFavicon(f.page, 12)} ${esc(f.title)}</button>`).join('')}
    </div>` : ''}
    <div class="edge-findbar" id="eFindBar" style="display:${P.find.open ? '' : 'none'}">
      <span>${fi('search', 12)}</span>
      <input id="eFq" placeholder="Find on page" value="${escT(P.find.q)}">
      <span class="efind-count" id="eFCount"></span>
      <button id="eFPrev" title="Previous (Shift+Enter)">${fi('chevU', 12)}</button>
      <button id="eFNext" title="Next (Enter)">${fi('chevD', 12)}</button>
      <button id="eFCase" class="${P.find.mcase ? 'on' : ''}" title="Match case">Aa</button>
      <button id="eFClose" title="Close (Esc)">${fi('close', 12)}</button>
    </div>
    <div class="edge-body" id="eBody"></div>
    <div class="edge-dlshelf hidden" id="eDlShelf"></div>`;
  const bodyEl = el.querySelector('#eBody');
  bodyEl.style.zoom = edgeSettingsGet().zoom / 100;   // ADR-17E: default zoom (100 = no-op)
  const urlEl = el.querySelector('#eUrl');
  const tabTitle = el.querySelector('#tabTitle');
  const setLoading = on => {
    nav.loading = on;
    if (el.isConnected) setTimeout(() => { try { refreshTabFav(); } catch { /* tab đã đóng */ } }, 0);
    const btn = el.querySelector('#eReload');
    if (btn) { btn.innerHTML = on ? fi('close', 14) : fi('refresh', 14); btn.title = on ? 'Stop (Esc)' : 'Refresh (F5)'; }
    const pg = el.querySelector('#eProg');
    if (pg) pg.style.display = on ? '' : 'none';
  };
  // ═══ NAVIGATION — đường DUY NHẤT (goNav) ═══
  const goNav = (page, { push = true } = {}) => {
    // URL trỏ thẳng tới file ⇒ TẢI, không điều hướng (Edge thật cũng vậy).
    // Đây là chốt chặn duy nhất: mọi lối vào (address bar, tile, favorite, link nội bộ,
    // back/forward) đều đi qua goNav ⇒ không có đường nào lọt xuống máy thật.
    if (push && dlURLIsFile(page)) {
      urlEl.value = edgeURLOf(edgeCurrent());   // address bar bật lại trang đang xem
      vfsDownloadURL(page);
      return;
    }
    if (push && page !== edgeCurrent()) {
      nav.stack = nav.stack.slice(0, nav.idx + 1);   // cắt forward branch (browser thật)
      nav.stack.push(page);
      nav.idx = nav.stack.length - 1;
      edgeHistAdd(page);   // ADR-17C: history CHỈ ghi tại commit (back/forward push=false không ghi)
    }
    edgePage = edgeCurrent();
    urlEl.value = edgeURLOf(edgePage);
    edgePersist();
    refreshNavBtns();
    refreshTabFav();
    show();
  };
  // goNav chỉ vẽ lại phần thân — favicon nằm trên thanh tab nên phải cập nhật riêng,
  // nếu không tab luôn kẹt ở icon quả cầu của lần dựng đầu.
  function refreshTabFav() {
    const tabEl0 = el.querySelector('.edge-tab.act');
    if (!tabEl0) return;
    const cur = tabEl0.firstElementChild;
    if (cur && (cur.classList.contains('et-fav') || cur.classList.contains('et-spin') || cur.tagName === 'svg'))
      cur.outerHTML = nav.loading ? '<span class="et-spin"></span>' : edgeFavicon(edgePage, 13);
  }
  const refreshNavBtns = () => {
    el.querySelector('#eBack').disabled = !(nav.idx > 0);
    el.querySelector('#eFwd').disabled = !(nav.idx < nav.stack.length - 1);
  };
  // ---- embeddable-URL resolver (GIỮ NGUYÊN chiến lược reader-mode) ----
  function resolveFrame(input) {
    const raw = input.trim().replace(/^https?:\/\//, '');
    const h = raw.toLowerCase().replace(/^www\./, '');
    if (!h.includes('.') || h.includes(' ')) {
      // ADR-17E: search fallback theo engine trong edgeSettings
      const eng = edgeSettingsGet().engine;
      if (eng === 'ddg') return { url: 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(raw), direct: true };
      if (eng === 'bing') return { url: 'https://www.bing.com/search?q=' + encodeURIComponent(raw) + '&format=rss', direct: true, host: 'bing.com', orig: 'bing.com/search?q=' + encodeURIComponent(raw) };
      return { url: 'https://www.google.com/search?igu=1&q=' + encodeURIComponent(raw), direct: true };
    }
    if (h.startsWith('bing.com/search'))
      return { url: 'https://www.' + raw, direct: true, host: 'bing.com', orig: raw };
    if (h.startsWith('duckduckgo.com/?q=') || h.startsWith('lite.duckduckgo.com'))
      return { url: 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent((raw.split('q=')[1] || '').split('&')[0]), direct: true };
    if (h === 'google.com' || h === 'google.com.vn' || h === 'google')
      return { url: 'https://www.google.com/webhp?igu=1', direct: true };
    if (h.startsWith('google.com/search'))
      return { url: 'https://www.google.com/search?igu=1&' + (raw.split('?')[1] || ''), direct: true };
    const watch = raw.match(/youtube\.com\/watch\?v=([\w-]+)/i) || raw.match(/youtu\.be\/([\w-]+)/i);
    if (watch) return { url: 'https://www.youtube-nocookie.com/embed/' + watch[1], direct: true };
    if (h === 'youtube.com' || h === 'youtube')
      return { url: null, youtube: true };
    if (h === 'wikipedia.org') return { url: 'https://vi.m.wikipedia.org', direct: true };
    if (h.endsWith('.wikipedia.org')) return { url: 'https://' + h.replace('.wikipedia.org', '.m.wikipedia.org'), direct: true };
    if (h === 'duckduckgo.com' || h === 'bing.com')
      return { url: 'https://lite.duckduckgo.com/lite/', direct: true };
    if (h === 'openstreetmap.org')
      return { url: 'https://www.openstreetmap.org/export/embed.html?bbox=105.78,20.98,105.90,21.06', direct: true };
    // MẶC ĐỊNH: nhúng TRANG GỐC (HTML/CSS/JS thật) — không ép qua Reader nữa.
    // Reader (r.jina.ai) chỉ còn là PHƯƠNG ÁN DỰ PHÒNG khi site gửi X-Frame-Options/CSP chặn
    // nhúng; showFrame tự phát hiện và chuyển. Trang nào từng bị chặn được nhớ lại để lần sau
    // vào thẳng Reader, khỏi phải chờ timeout hai lần.
    if (edgeBlockedHosts().includes(h)) return { url: 'https://r.jina.ai/https://' + raw, direct: false, orig: raw };
    return { url: 'https://' + raw, direct: true, host: h, orig: raw };
  }
  // danh sách host đã xác nhận CHẶN nhúng (đo được lúc chạy, persist để không thử lại vô ích)
  function edgeBlockedHosts() { return uiGet('edgeNoFrame', []); }
  function edgeMarkBlocked(h) {
    if (!h) return;
    const cur = edgeBlockedHosts();
    if (!cur.includes(h)) uiSet('edgeNoFrame', [...cur, h].slice(-60));
  }
  function showFrame(host) {
    const r = resolveFrame(host);
    tabTitle.textContent = host;
    if (r.youtube) { showYouTube(); return; }
    bodyEl.innerHTML = `
      <div style="position:relative;width:100%;height:100%;overflow:hidden;background:#fff">
        <div style="position:absolute;inset:0 0 26px 0;overflow:hidden">
          <iframe id="eFrame" src="${r.url}"
            style="width:125%;height:125%;transform:scale(.8);transform-origin:0 0;border:0"
            sandbox="allow-scripts allow-same-origin allow-forms"
            referrerpolicy="no-referrer"></iframe>
        </div>
        <div id="eFrameBar" style="position:absolute;left:0;right:0;bottom:0;height:26px;background:var(--app-surface);
          border-top:1px solid #e0e5eb;padding:4px 12px;font-size:11px;color:var(--app-muted);display:flex;gap:12px;align-items:center">
          ${r.direct
            ? `<span>${fi('globe', 12)} Original page — real HTML/CSS/JS</span>
               <a id="eReader" style="cursor:pointer;color:var(--app-link)">${fi('book', 12)} Not showing? Switch to Reader mode</a>`
            : `<span>${fi('book', 12)} Reader mode — this site blocks embedding (X-Frame-Options)</span>
               <a id="eDirect" style="cursor:pointer;color:var(--app-link)">${fi('globe', 12)} Try the original</a>`}
        </div>
      </div>`;
    const fr = bodyEl.querySelector('#eFrame');
    // ═══ ADR-17A: LOADING STATE THẬT — từ gắn src đến event load của iframe ═══
    setLoading(true);
    let done = false, loadedOnce = false;
    // `force` = người dùng bấm nút ⇒ luôn chuyển, kể cả khi iframe đã load xong.
    const toReader = (reason, force) => {
      if ((done && !force) || !el.isConnected) return;
      done = true;
      edgeMarkBlocked(r.host || host.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]);
      setLoading(true);
      fr.src = 'https://r.jina.ai/https://' + (r.orig || host);
      const bar = bodyEl.querySelector('#eFrameBar');
      if (bar) bar.innerHTML = `<span>${fi('book', 12)} Reader mode — ${esc(reason)}</span>
        <a id="eDirect" style="cursor:pointer;color:var(--app-link)">${fi('globe', 12)} Try the original</a>`;
      const dr2 = bodyEl.querySelector('#eDirect');
      if (dr2) dr2.onclick = () => { audio.click(); setLoading(true); fr.src = 'https://' + (r.orig || host); };
    };
    // ĐO ĐƯỢC (probe riêng): trình duyệt KHÔNG cho phân biệt "bị chặn" với "hiển thị được" từ
    // phía nhúng — cả hai đều bắn `load`, `contentDocument` đều `null` (cross-origin).
    // Vì vậy KHÔNG đoán bằng DOM. Thay vào đó hỏi thẳng mạng: fetch no-cors + kiểm tra header
    // qua một HEAD request; nếu không đọc được thì để nguyên bản gốc (trang thật vẫn chạy),
    // người dùng có nút chuyển Reader thủ công.
    fr.addEventListener('load', () => {
      if (!el.isConnected) return;
      loadedOnce = true; done = true;
      setLoading(false);
    });
    fr.addEventListener('error', () => toReader('the original page failed to load'));
    // Không load nổi trong 8s (mạng chặn hoặc site từ chối hẳn) ⇒ sang Reader.
    setTimeout(() => { if (!loadedOnce && !done && r.direct) toReader('the original page did not respond'); }, 8000);
    // GIỚI HẠN NỀN TẢNG (đã đo, không đoán): từ phía trang nhúng KHÔNG có cách nào biết site
    // có chặn hay không — cả trang cho phép lẫn trang chặn đều bắn `load`, `contentDocument`
    // đều null (cross-origin), và header `x-frame-options` KHÔNG đọc được qua CORS vì nó không
    // nằm trong safelist. Vì vậy: luôn thử BẢN GỐC trước (đúng yêu cầu "web thật"), và đưa nút
    // chuyển Reader ngay trên thanh trạng thái; lựa chọn của người dùng được NHỚ theo host nên
    // lần sau vào thẳng chế độ đã chọn.
    const rd = bodyEl.querySelector('#eReader');
    if (rd) rd.onclick = () => { audio.click(); toReader('you switched to Reader mode', true); };
    const dr = bodyEl.querySelector('#eDirect');
    if (dr) dr.onclick = () => {
      audio.click(); setLoading(true); done = true;
      uiSet('edgeNoFrame', edgeBlockedHosts().filter(x => x !== (r.host || host)));
      fr.src = 'https://' + (r.orig || host);
    };
  }
  function showYouTube() {
    tabTitle.textContent = 'YouTube';
    const vids = [
      ['jNQXAC9IVRw', 'Me at the zoo — video đầu tiên của YouTube'],
      ['dQw4w9WgXcQ', 'Rick Astley — Never Gonna Give You Up'],
      ['9bZkp7q19f0', 'PSY — Gangnam Style'],
      ['kJQP7kiw5Fk', 'Luis Fonsi — Despacito'],
    ];
    bodyEl.innerHTML = `
      <div style="height:100%;overflow:auto;background:#0f0f0f;color:#f1f1f1;padding:14px 18px">
        <h3 style="margin-bottom:4px"><span style="color:#f00">${fi('play', 16)}</span> YouTube</h3>
        <p style="font-size:11px;color:#aaa;margin-bottom:12px">
          Trang chủ youtube.com chặn iframe — đây là player nhúng chính thức (xem được thật).
          Dán link <code>youtube.com/watch?v=…</code> vào address bar để mở video bất kỳ.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px">
          ${vids.map(([id, t]) => `
            <div>
              <div style="aspect-ratio:16/9;background:#000;border-radius:8px;overflow:hidden">
                <iframe src="https://www.youtube-nocookie.com/embed/${id}" style="width:100%;height:100%;border:0"
                  allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
              </div>
              <p style="font-size:12px;margin-top:6px">${t}</p>
            </div>`).join('')}
        </div>
      </div>`;
  }
  function show() {
    setLoading(false);   // internal render tức thì; showFrame tự bật lại
    applyEdgeZoom();     // ADR-17E `zoom` trước đây chỉ là số trong settings, không surface nào áp
    const page = edgeCurrent();
    const dd = store.derived(), ss = store.get();
    if (page !== 'ntp' && !page.startsWith('edge://') && !page.startsWith('pdf:') && !dd.pcOnline) {
      const reason = netReason();   // ADR-27: một bản logic dùng chung
      tabTitle.textContent = 'No internet';
      bodyEl.innerHTML = `<div class="edge-offline"><div class="big"><span style="opacity:.25">${fi('nonet', 44)}</span> 🦖</div>
        <h3>Hmmm… can't reach this page</h3>
        <p>${reason}</p><p style="margin:10px 0 4px">Try:</p>
        <p>• Kiểm tra router trên bàn<br>• Kiểm tra dây mạng sau thùng PC</p>
        <p style="margin-top:14px"><code>ERR_INTERNET_DISCONNECTED</code></p></div>`;
      return;
    }
    const pages = {
      ntp: () => {
        tabTitle.textContent = 'New tab';
        bodyEl.innerHTML = `<div class="edge-ntp">
          <div class="logo">${appIcon('edge', 40)}</div>
          <div class="edge-search">${fi('search', 14)}
            <input id="ntpSearch" placeholder="Search the web" style="flex:1;border:0;outline:0;background:transparent;font-size:13px"></div>
          <div class="edge-tiles">
            <button class="edge-tile" data-go="google.com"><div class="t" style="color:#4285f4;font-weight:700;font-size:19px">G</div>Google</button>
            <button class="edge-tile" data-go="youtube.com"><div class="t" style="color:#f00">${fi('play', 18)}</div>YouTube</button>
            <button class="edge-tile" data-go="wikipedia.org"><div class="t" style="font-weight:700;font-family:Georgia;font-size:17px">W</div>Wikipedia</button>
            <button class="edge-tile" data-go="studyroom.net"><div class="t" style="color:#8a6d3b">${fi('book', 18)}</div>StudyRoom</button>
            <button class="edge-tile" data-go="weather.local"><div class="t" style="color:#f0ad4e">${fi('cloud', 18)}</div>Weather</button>
          </div>
          ${(() => {
            // Most visited — tính THẬT từ history đã ghi (ADR-17C), không phải danh sách cứng.
            const counts = new Map();
            for (const h of edgeHistGet()) counts.set(h.page, (counts.get(h.page) || 0) + 1);
            const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
            if (!top.length) return '';
            return `<div class="edge-ntp-recent">
              <div class="edge-ntp-h">Most visited</div>
              <div class="edge-mv">${top.map(([pg, n]) => `
                <button class="edge-mv-item" data-go="${escT(pg)}" title="${escT(pg)} — ${n} visit${n === 1 ? '' : 's'}">
                  <span class="edge-mv-fav">${edgeFavicon(pg, 13)}</span>
                  <span class="edge-mv-nm">${esc(pg)}</span>
                  <span class="edge-mv-n">${n}</span></button>`).join('')}</div></div>`;
          })()}
          ${(() => {
            // Favorites + Downloads gần đây — luôn có nội dung để trang New tab không trống một nửa
            const favs = edgeFavsGet().slice(0, 6);
            const dls = edgeDlsGet().slice(0, 3);
            const blocks = [];
            if (favs.length) blocks.push(`<div class="edge-ntp-h">Favorites</div>
              <div class="edge-mv">${favs.map(f => `
                <button class="edge-mv-item" data-go="${escT(f.page)}" title="${escT(edgeURLOf(f.page))}">
                  <span class="edge-mv-fav">${edgeFavicon(f.page, 13)}</span>
                  <span class="edge-mv-nm">${esc(f.title)}</span></button>`).join('')}</div>`);
            if (dls.length) blocks.push(`<div class="edge-ntp-h" style="margin-top:14px">Recent downloads</div>
              <div class="edge-mv">${dls.map(d => `
                <button class="edge-mv-item" data-dlopen="${escT(d.name)}" title="${escT(d.name)}">
                  <span class="edge-mv-fav">${fi('download', 13)}</span>
                  <span class="edge-mv-nm">${esc(d.name)}</span></button>`).join('')}</div>`);
            if (!blocks.length) return `<div class="edge-ntp-recent">
              <div class="edge-ntp-tip">${fi('star', 13)} Select the star in the address bar to pin a page here.</div></div>`;
            return `<div class="edge-ntp-recent">${blocks.join('')}</div>`;
          })()}
          </div>`;
      },
      'studyroom.net': () => {
        tabTitle.textContent = 'StudyRoom.net';
        bodyEl.innerHTML = `<div class="web"><h2>${fi('book', 18)} StudyRoom.net</h2>
          <p class="muted">được phục vụ qua Router → Ethernet → PC</p>
          <p style="margin-top:10px">Bạn xem được trang này vì <b>chuỗi phụ thuộc</b> đang hoạt động:</p>
          <p style="margin-top:6px">Ổ điện ON → PC ON → Router ON → Ethernet cắm ✓</p>
          <p style="margin-top:10px">Thử rút dây Ethernet sau PC rồi bấm reload 😉</p>
          <h3 style="margin-top:18px;font-size:14px">${fi('download', 14)} Tài liệu</h3>
          <p style="margin-top:6px;display:flex;gap:14px;flex-wrap:wrap">
            <button type="button" class="edge-dllink" data-dl="phong-hoc-guide.pdf" data-dlsz="2400000">${fi('file', 12)} phong-hoc-guide.pdf (2.4 MB)</button>
            <button type="button" class="edge-dllink" data-dl="lich-hoc.txt" data-dlsz="8500">${fi('file', 12)} lich-hoc.txt (8.5 KB)</button>
            <button type="button" class="edge-dllink" data-dl="tai-lieu-on-tap.zip" data-dlsz="18000000">${fi('zip', 12)} tai-lieu-on-tap.zip (18 MB)</button>
          </p></div>`;
        bodyEl.querySelectorAll('[data-dl]').forEach(a => a.onclick = () => {
          audio.click();
          edgeDlRequest(a.dataset.dl, 'studyroom.net', +a.dataset.dlsz)
            .then(dl => { if (dl) el.__openShelf?.(); });   // shelf khi thật sự bắt đầu
        });
      },
      'edge://history': () => {
        tabTitle.textContent = 'History';
        const hs = edgeHistGet();
        const relT = t => clockRelative(t, 'ago-long');   // ADR-30
        bodyEl.innerHTML = `<div class="ehub">
          <div class="ehub-head"><h2>${fi('clock', 17)} History</h2>
            <button class="tm-btn" id="ehClear" ${hs.length ? '' : 'disabled'}>${fi('delete', 13)} Clear browsing data</button></div>
          ${hs.length ? hs.map((h, i) => `
            <div class="ehub-row" data-hgo="${escT(h.page)}">
              ${edgeFavicon(h.page, 14)}<span class="ehub-t">${esc(h.title)}</span>
              <span class="ehub-u">${esc(edgeURLOf(h.page))}</span>
              <span class="ehub-time">${relT(h.t)}</span>
              <button class="ehub-x" data-hdel="${i}" title="Delete">${fi('close', 12)}</button></div>`).join('')
          : '<p class="ehub-empty">No browsing history.</p>'}</div>`;
        bodyEl.querySelectorAll('[data-hgo]').forEach(x => x.onclick = e => {
          if (e.target.closest('.ehub-x')) return;
          audio.click(); goNav(x.dataset.hgo);
        });
        bodyEl.querySelectorAll('[data-hdel]').forEach(x => x.onclick = e => {
          e.stopPropagation(); audio.click();
          edgeHistGet().splice(+x.dataset.hdel, 1);
          uiSet('edgeHistory', edgeHist);
          show();
        });
        const hc = bodyEl.querySelector('#ehClear');
        if (hc) hc.onclick = async () => {
          audio.click();
          const v = await w11Dialog({ title: 'Clear browsing data', icon: 'delete',
            body: `This will clear <b>${hs.length}</b> history item${hs.length === 1 ? '' : 's'} from this device.`,
            buttons: [{ label: 'Clear now', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
          if (v !== 'ok') return;
          edgeHist = []; uiSet('edgeHistory', []);
          show();
        };
      },
      'edge://settings': () => {
        tabTitle.textContent = 'Settings';
        const st0 = edgeSettingsGet();
        const q0 = (el.__esetQ || '').toLowerCase();
        // rows: [section, label, html, keywords]
        const radio = (name, key, val, label) => `<label class="eset-radio"><input type="radio" name="${name}" ${st0[key] === val ? 'checked' : ''} data-esr="${key}:${val}"> ${label}</label>`;
        const toggle = (key, label, sub) => `<div class="eset-row"><div style="flex:1"><b>${label}</b>${sub ? `<div class="eset-sub">${sub}</div>` : ''}</div>
          <button class="w11-switch ${st0[key] ? 'on' : ''}" data-est="${key}"><span class="knob"></span></button></div>`;
        const ROWS = [
          ['On startup', 'Open the new tab page', radio('startup', 'startup', 'ntp', 'Open the new tab page'), 'startup new tab'],
          ['On startup', 'Continue where you left off', radio('startup', 'startup', 'continue', 'Continue where you left off'), 'startup continue session'],
          ['Appearance', 'Show favorites bar', toggle('showFavBar', 'Show favorites bar', 'Show the favorites bar below the address bar'), 'favorites bar appearance'],
          ['Appearance', 'Show home button', toggle('showHome', 'Show home button', 'Show the home button on the toolbar'), 'home button appearance'],
          ['Appearance', 'Page zoom', `<div class="eset-row"><div style="flex:1"><b>Page zoom</b></div>
            <select data-esz>${[75, 90, 100, 110, 125, 150].map(z => `<option value="${z}" ${st0.zoom === z ? 'selected' : ''}>${z}%</option>`).join('')}</select></div>`, 'zoom appearance page'],
          ['Downloads', 'Location', `<div class="eset-row"><div style="flex:1"><b>Location</b><div class="eset-sub">${esc(fsDisplayPath(st0.dlFolder))}</div></div>
            <select data-esf>${['Downloads', 'Documents', 'Desktop', 'D:'].map(f0 => `<option value="${f0}" ${st0.dlFolder === f0 ? 'selected' : ''}>${esc(fsDisplayPath(f0))}</option>`).join('')}</select></div>`, 'download location folder'],
          ['Downloads', 'Ask where to save', toggle('dlAsk', 'Ask me what to do with each download', 'Always ask where to save files'), 'download ask save'],
          ['Privacy', 'Clear browsing data', `<div class="eset-row"><div style="flex:1"><b>Clear browsing data</b><div class="eset-sub">History: ${edgeHistGet().length} items · Downloads list: ${edgeDlsGet().length} items</div></div>
            <button class="tm-btn" data-esc-clear>Choose what to clear</button></div>`, 'privacy clear history data'],
          ['Search engine', 'Search engine', `<div class="eset-row"><div style="flex:1"><b>Search engine used in the address bar</b></div>
            <select data-ese>${[['google', 'Google'], ['bing', 'Bing'], ['ddg', 'DuckDuckGo']].map(([v, l]) => `<option value="${v}" ${st0.engine === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`, 'search engine google bing duckduckgo'],
          ['Default browser', 'Default browser', `<div class="eset-row"><div style="flex:1"><b>Default browser</b>
            <div class="eset-sub">Microsoft Edge is your default browser on this device.</div></div></div>`, 'default browser'],
          ['Reset settings', 'Reset', `<div class="eset-row"><div style="flex:1"><b>Restore settings to their default values</b></div>
            <button class="tm-btn" data-esc-reset>Reset</button></div>`, 'reset restore defaults'],
        ];
        const hit = r => !q0 || r[1].toLowerCase().includes(q0) || r[3].includes(q0) || r[0].toLowerCase().includes(q0);
        const visible = ROWS.filter(hit);
        const sections = [...new Set(visible.map(r => r[0]))];
        bodyEl.innerHTML = `<div class="eset">
          <div class="eset-nav">
            <div class="eset-find">${fi('search', 12)}<input id="esetFind" placeholder="Search settings" value="${escT(el.__esetQ || '')}"></div>
            ${[...new Set(ROWS.map(r => r[0]))].map(s0 => `<div class="eset-navitem ${sections.includes(s0) ? '' : 'dim'}">${esc(s0)}</div>`).join('')}
          </div>
          <div class="eset-main">
            ${visible.length ? sections.map(s0 => `<h3 class="eset-h">${esc(s0)}</h3>
              ${visible.filter(r => r[0] === s0).map(r => r[2]).join('')}`).join('')
            : '<p class="ehub-empty">No results found.</p>'}
          </div></div>`;
        const fIn = bodyEl.querySelector('#esetFind');
        fIn.onkeydown = e => e.stopPropagation();
        let ft = null;
        fIn.oninput = () => { clearTimeout(ft); ft = setTimeout(() => { el.__esetQ = fIn.value; show();
          const f2 = bodyEl.querySelector('#esetFind'); if (f2) { f2.focus(); f2.setSelectionRange(f2.value.length, f2.value.length); } }, 200); };
        bodyEl.querySelectorAll('[data-esr]').forEach(r0 => r0.onchange = () => {
          const [k, v] = r0.dataset.esr.split(':');
          audio.click(); edgeSetSet(k, v);
        });
        bodyEl.querySelectorAll('[data-est]').forEach(t0 => t0.onclick = () => {
          audio.click(); edgeSetSet(t0.dataset.est, !edgeSettingsGet()[t0.dataset.est]);
          rerenderEdge2();   // favbar/home bind ngay
        });
        const zSel = bodyEl.querySelector('[data-esz]');
        if (zSel) zSel.onchange = () => { audio.click(); edgeSetSet('zoom', +zSel.value); rerenderEdge2(); };
        const fSel = bodyEl.querySelector('[data-esf]');
        if (fSel) fSel.onchange = () => { audio.click(); edgeSetSet('dlFolder', fSel.value); show(); };
        const eSel = bodyEl.querySelector('[data-ese]');
        if (eSel) eSel.onchange = () => { audio.click(); edgeSetSet('engine', eSel.value); };
        const cbtn = bodyEl.querySelector('[data-esc-clear]');
        if (cbtn) cbtn.onclick = async () => {
          audio.click();
          const res = await w11Dialog({ title: 'Clear browsing data', icon: 'delete',
            body: `<label style="display:block;margin:4px 0"><input type="checkbox" id="cbH" checked> Browsing history (${edgeHistGet().length})</label>
              <label style="display:block;margin:4px 0"><input type="checkbox" id="cbD"> Download list (${edgeDlsGet().length}) — files are kept</label>`,
            buttons: [{ label: 'Clear now', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
          if (res !== 'ok' && res?.value !== 'ok') return;
          // w11Dialog giữ wrap trong DOM 140ms sau resolve → đọc ngay sau await là an toàn
          const wrap = document.querySelector('.w11dlg-wrap');
          const cH = wrap ? !!wrap.querySelector('#cbH')?.checked : true;
          const cD = wrap ? !!wrap.querySelector('#cbD')?.checked : false;
          if (cH !== false) { edgeHist = []; uiSet('edgeHistory', []); }
          if (cD) { edgeDls = []; uiSet('edgeDownloads', []); }
          show();
        };
        const rbtn = bodyEl.querySelector('[data-esc-reset]');
        if (rbtn) rbtn.onclick = async () => {
          audio.click();
          const v = await w11Dialog({ title: 'Reset settings', icon: 'refresh',
            body: 'This will restore startup, appearance, downloads and search engine settings to their defaults. Favorites, history and downloads will not be cleared.',
            buttons: [{ label: 'Reset', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
          if (v !== 'ok') return;
          edgeSetReset();
          rerenderEdge2();
        };
      },
      'edge://downloads': () => {
        tabTitle.textContent = 'Downloads';
        const ds = edgeDlsGet();
        const fmtSz = fmtBytes;
        bodyEl.innerHTML = `<div class="ehub">
          <div class="ehub-head"><h2>${fi('download', 17)} Downloads</h2>
            <button class="tm-btn" id="edClearDone" ${ds.some(d => d.state === 'completed') ? '' : 'disabled'}>${fi('delete', 13)} Clear completed</button></div>
          ${ds.length ? ds.map((d, i) => `
            <div class="ehub-row edl-row" data-edl="${d.id}">
              ${fi('file', 14)}<span class="ehub-t">${esc(d.savedAs || d.name)}</span>
              <span class="ehub-u">https://${esc(d.url)} · ${fmtSz(d.size)}</span>
              ${d.state === 'downloading'
                ? `<span class="edl-prog"><i style="width:${Math.round(d.received / d.size * 100)}%"></i></span>
                   <span class="ehub-time">${Math.round(d.received / d.size * 100)}%</span>
                   <button class="tm-btn edl-act" data-edlact="cancel:${d.id}">Cancel</button>`
                : d.state === 'completed'
                ? `<span class="ehub-time edl-ok">Completed</span>
                   <button class="tm-btn edl-act" data-edlact="open:${d.id}">Open</button>
                   <button class="tm-btn edl-act" data-edlact="folder:${d.id}" title="Show in folder">${fi('folder', 12)}</button>`
                : `<span class="ehub-time edl-bad">${d.state === 'failed' ? 'Failed — network error' : 'Cancelled'}</span>
                   <button class="tm-btn edl-act" data-edlact="retry:${d.id}">Retry</button>`}
              <button class="ehub-x" data-edlact="remove:${d.id}" title="Remove from list">${fi('close', 12)}</button></div>`).join('')
          : '<p class="ehub-empty">Files you download will appear here.</p>'}</div>`;
        bodyEl.querySelectorAll('[data-edlact]').forEach(b => b.onclick = e => {
          e.stopPropagation(); audio.click();
          const [act, id] = b.dataset.edlact.split(':');
          const dl = edgeDlsGet().find(x => x.id === id);
          if (!dl) return;
          if (act === 'cancel') dlTransition(dl, 'cancelled');
          else if (act === 'retry') edgeDlRetry(dl);
          else if (act === 'open') {
            const dir0 = dl.savedDir || 'Downloads';
            const f = fsList(store.get().fs, dir0).find(x => x.name === (dl.savedAs || dl.name));
            if (f) openEntry(f, dir0);
            return;
          } else if (act === 'folder') { navTo(dl.savedDir || 'Downloads'); launch('files'); return; }
          else if (act === 'remove') { edgeDls = edgeDlsGet().filter(x => x.id !== id); edgeDlPersist(); }
          show();
        });
        const cd = bodyEl.querySelector('#edClearDone');
        if (cd) cd.onclick = () => {
          audio.click();
          edgeDls = edgeDlsGet().filter(d => d.state !== 'completed');
          edgeDlPersist(); show();
        };
      },
      'edge://favorites': () => {
        tabTitle.textContent = 'Favorites';
        const fs0 = edgeFavsGet();
        bodyEl.innerHTML = `<div class="ehub">
          <div class="ehub-head"><h2>${fi('star', 17)} Favorites</h2></div>
          ${fs0.length ? fs0.map((f, i) => `
            <div class="ehub-row" data-hgo="${escT(f.page)}">
              ${edgeFavicon(f.page, 14)}<span class="ehub-t">${esc(f.title)}</span>
              <span class="ehub-u">${esc(edgeURLOf(f.page))}</span>
              <button class="ehub-x" data-fdel="${i}" title="Remove">${fi('close', 12)}</button></div>`).join('')
          : '<p class="ehub-empty">No favorites yet. Press Ctrl+D on any page to add one.</p>'}</div>`;
        bodyEl.querySelectorAll('[data-hgo]').forEach(x => x.onclick = e => {
          if (e.target.closest('.ehub-x')) return;
          audio.click(); goNav(x.dataset.hgo);
        });
        bodyEl.querySelectorAll('[data-fdel]').forEach(x => x.onclick = e => {
          e.stopPropagation(); audio.click();
          edgeFavsGet().splice(+x.dataset.fdel, 1);
          uiSet('edgeFavs', edgeFavs);
          rerenderEdge2();
        });
      },
      'weather.local': () => {
        tabTitle.textContent = 'Weather';
        bodyEl.innerHTML = `<div class="web"><h2>${fi('cloud', 18)} Thời tiết Hà Nội</h2>
          <p style="font-size:36px;margin:8px 0">${store.get().time === 'day' ? '31°C ☀️' : '26°C 🌙'}</p>
          <p class="muted">${store.get().time === 'day' ? 'Trời nắng, có mây rải rác.' : 'Đêm quang mây, gió nhẹ.'}</p></div>`;
      },
    };
    // ═══ PDF VIEWER — Edge là trình đọc PDF mặc định của Windows ═══
    // page dạng 'pdf:<dir>/<name>' do APPS.edge.openFile phát ra; nội dung lấy từ fs ảo.
    if (page.startsWith('pdf:')) {
      const full = page.slice(4);
      const cut = full.lastIndexOf('/');
      const pdir = cut > 0 ? full.slice(0, cut) : 'Documents', pname = full.slice(cut + 1);
      const pf = fsList(store.get().fs, pdir).find(x => x.name === pname);
      tabTitle.textContent = pname;
      bodyEl.innerHTML = pf ? `
        <div class="pdfv">
          <div class="pdfv-bar">
            <span class="pdfv-nm">${fi('file', 14)} ${esc(pname)}</span>
            <span class="pdfv-sp" id="pdfCopyStatus" role="status"></span>
            <button class="pdfv-btn" id="pdfSave" title="Save a copy to Downloads">${fi('download', 14)} Save a copy</button>
            <button class="pdfv-btn" id="pdfPrint" title="Print">${fi('file', 14)} Print</button>
          </div>
          <div class="pdfv-stage">
            <div class="pdfv-page">
              <div class="pdfv-h">${esc(pname.replace(/\.pdf$/i, ''))}</div>
              <pre class="pdfv-body">${esc(String(pf.content || '').slice(0, 4000) || '(empty document)')}</pre>
              <div class="pdfv-foot">Page 1 of 1 · ${esc(fmtBytes(entrySizeOf(pf)))}</div>
            </div>
          </div>
        </div>`
        : `<div class="edge-offline"><h3>Can't open this PDF</h3><p>${esc(pname)} was moved or deleted.</p></div>`;
      const sv = bodyEl.querySelector('#pdfSave');
      if (sv) sv.onclick = () => {
        audio.click();
        const saved = fsCopyInto(pdir, pname, 'Downloads');
        bodyEl.querySelector('#pdfCopyStatus').textContent = saved ? 'Saved to Downloads' : 'Save failed';
      };
      const pr = bodyEl.querySelector('#pdfPrint');
      if (pr) pr.onclick = () => { audio.click(); prtPrintDialog({ title: pname, text: String(pf.content || ''), dir: pdir }); };
      return;
    }
    (pages[page] || (() => showFrame(page)))();
    bodyEl.querySelectorAll('[data-go]').forEach(x => x.onclick = () => { audio.click(); goNav(x.dataset.go); });
    const ntpS = bodyEl.querySelector('#ntpSearch');
    if (ntpS) ntpS.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter' && ntpS.value.trim()) {
        audio.click();
        const q = encodeURIComponent(ntpS.value.trim());
        const eng = edgeSettingsGet().engine;   // ADR-17E: theo engine
        goNav(eng === 'ddg' ? 'duckduckgo.com/?q=' + q : eng === 'bing' ? 'bing.com/search?q=' + q : 'google.com/search?q=' + q);
      }
    };
  }
  // ═══ ADDRESS BAR (Edge behavior: focus=select-all, Esc=restore, Enter=parse) ═══
  urlEl.onfocus = () => setTimeout(() => urlEl.select(), 10);
  urlEl.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') { urlEl.value = edgeURLOf(edgeCurrent()); urlEl.blur(); return; }
    if (e.key !== 'Enter') return;
    const v = urlEl.value.trim().replace(/^https?:\/\//, '');
    audio.click();
    goNav(v || 'ntp');
  };
  // ═══ BACK / FORWARD / REFRESH-STOP / MORE — handler THẬT ═══
  const eHome = el.querySelector('#eHome');
  if (eHome) eHome.onclick = () => { audio.click(); goNav('ntp'); };
  el.querySelector('#eBack').onclick = () => {
    if (nav.idx > 0) { audio.click(); nav.idx--; goNav(edgeCurrent(), { push: false }); }
  };
  el.querySelector('#eFwd').onclick = () => {
    if (nav.idx < nav.stack.length - 1) { audio.click(); nav.idx++; goNav(edgeCurrent(), { push: false }); }
  };
  el.querySelector('#eReload').onclick = () => {
    audio.click();
    if (nav.loading) {
      // STOP: hủy tải iframe thật (về blank) — không fake
      const fr = bodyEl.querySelector('#eFrame');
      if (fr) fr.src = 'about:blank';
      setLoading(false);
    } else show();
  };
  // ═══ ADR-17B: TAB OPS — mọi thao tác qua P.session (source of truth duy nhất) ═══
  const rerenderEdge = () => renderEdge(el);
  const rerenderEdge2 = rerenderEdge;   // ADR-17C alias (dùng trong internal pages)
  // ═══ ADR-17C: FAVORITE DIALOG (Ctrl+D / star) — Edge flyout semantics ═══
  const favDialog = async () => {
    const page = edgeCurrent();
    if (page === 'ntp' || page.startsWith('edge://')) return;
    const ex = edgeFavOf(page);
    const curTitle = el.querySelector('#tabTitle')?.textContent || page;
    const res = await w11Dialog({ title: ex ? 'Edit favorite' : 'Favorite added', icon: 'star',
      body: 'Name:', input: { value: ex ? ex.title : curTitle },
      buttons: [{ label: 'Done', primary: true, value: 'done' },
        ...(ex ? [{ label: 'Remove', value: 'remove' }] : []),
        { label: 'Cancel', value: 'cancel' }] });
    if (res.value === 'remove' && ex) {
      edgeFavs = edgeFavsGet().filter(f => f.page !== page);
      uiSet('edgeFavs', edgeFavs);
    } else if (res.value === 'done') {
      const nm = (res.input || '').trim() || page;
      if (ex) ex.title = nm;
      else edgeFavsGet().push({ page, title: nm });   // reference tới page — không copy state
      uiSet('edgeFavs', edgeFavs);
    } else return;
    rerenderEdge();
  };
  el.querySelector('#eStar').onclick = e => { e.stopPropagation(); audio.click(); favDialog(); };
  // ═══ ADR-17D: DOWNLOAD SHELF — UI là READER của model ═══
  const shelfEl = el.querySelector('#eDlShelf');
  const renderShelf = () => {
    if (shelfEl.classList.contains('hidden')) return;
    const ds = edgeDlsGet().slice(0, 5);
    const fmtSz = fmtBytes;
    shelfEl.innerHTML = `<div class="edl-shead"><b>Downloads</b>
      <a id="edlSeeAll" style="margin-left:auto;cursor:pointer;color:var(--app-link);font-size:11.5px">See more</a>
      <button class="ehub-x" id="edlShelfX" style="opacity:1">${fi('close', 12)}</button></div>
      ${ds.length ? ds.map(d => `
        <div class="edl-item">
          ${ffile(d.savedAs || d.name, 22)}
          <div class="edl-mid"><div class="edl-nm">${esc(d.savedAs || d.name)}</div>
            ${d.state === 'downloading'
              ? `<span class="edl-prog"><i style="width:${Math.round(d.received / d.size * 100)}%"></i></span>
                 <small>${fmtSz(d.received)} / ${fmtSz(d.size)}</small>`
              : `<small class="${d.state === 'completed' ? 'edl-ok' : 'edl-bad'}">${d.state === 'completed' ? fmtSz(d.size) + ' — Done' : d.state === 'failed' ? 'Failed' : 'Cancelled'}</small>`}
          </div>
          ${d.state === 'downloading' ? `<button class="tm-btn edl-act" data-sdl="cancel:${d.id}">Cancel</button>`
            : d.state === 'completed' ? `<button class="tm-btn edl-act" data-sdl="open:${d.id}">Open file</button>
              <button class="tm-btn edl-act" data-sdl="folder:${d.id}" title="Open containing folder">${fi('folder', 12)}</button>`
            : `<button class="tm-btn edl-act" data-sdl="retry:${d.id}">Retry</button>`}
          <button class="ehub-x edl-x" data-sdl="remove:${d.id}" title="Remove from list">${fi('close', 11)}</button>
        </div>`).join('') : '<div class="ehub-empty" style="padding:8px 4px">No recent downloads.</div>'}`;
    shelfEl.querySelector('#edlShelfX').onclick = () => shelfEl.classList.add('hidden');
    shelfEl.querySelector('#edlSeeAll').onclick = () => { shelfEl.classList.add('hidden'); goNav('edge://downloads'); rerenderEdge(); };
    shelfEl.querySelectorAll('[data-sdl]').forEach(b => b.onclick = e => {
      e.stopPropagation(); audio.click();
      const [act, id] = b.dataset.sdl.split(':');
      const dl = edgeDlsGet().find(x => x.id === id);
      if (!dl) return;
      if (act === 'cancel') dlTransition(dl, 'cancelled');
      else if (act === 'retry') edgeDlRetry(dl);
      else if (act === 'open') {
        const dir0 = dl.savedDir || 'Downloads';
        const f = fsList(store.get().fs, dir0).find(x => x.name === (dl.savedAs || dl.name));
        if (f) openEntry(f, dir0);
        return;
      } else if (act === 'folder') { navTo(dl.savedDir || 'Downloads'); launch('files'); return; }
      else if (act === 'remove') { edgeDls = edgeDlsGet().filter(x => x.id !== id); edgeDlPersist(); }
      renderShelf();
    });
  };
  const openShelf = () => { shelfEl.classList.remove('hidden'); renderShelf(); };
  el.__openShelf = openShelf;
  el.querySelector('#eDl').onclick = e => {
    e.stopPropagation(); audio.click();
    shelfEl.classList.contains('hidden') ? openShelf() : shelfEl.classList.add('hidden');
  };
  // model → UI hook: refresh shelf + downloads page nếu đang mở (model-driven, UI reader)
  edgeDlUIHook = () => {
    if (!el.isConnected) { edgeDlUIHook = null; return; }
    renderShelf();
    if (edgeCurrent() === 'edge://downloads' && !document.querySelector('.w11ctx')) show();
  };
  // favorites bar: click mở, ctx Open/Remove
  el.querySelectorAll('[data-fav]').forEach(b => {
    const f = edgeFavsGet()[+b.dataset.fav];
    b.onclick = () => { audio.click(); goNav(f.page); rerenderEdge(); };
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'open', label: 'Open', action: () => { goNav(f.page); rerenderEdge(); } },
        { sep: true },
        { icon: 'delete', label: 'Remove', action: () => {
            edgeFavs = edgeFavsGet().filter(x => x !== f);
            uiSet('edgeFavs', edgeFavs);
            rerenderEdge();
          } },
      ]);
    };
  });
  const tabNew = (afterTab, page) => {
    const t = edgeNewTabObj(page ? ['ntp', page] : ['ntp'], page ? 1 : 0);
    const at = afterTab ? sess.tabs.indexOf(afterTab) : -1;
    if (at >= 0) sess.tabs.splice(at + 1, 0, t); else sess.tabs.push(t);
    sess.active = sess.tabs.indexOf(t);
    edgePersist(); rerenderEdge();
  };
  const tabClose = t => {
    const i = sess.tabs.indexOf(t);
    if (i < 0) return;
    sess.closed.push({ stack: t.nav.stack, idx: t.nav.idx, pinned: t.pinned, title: t.title, pos: i });
    if (sess.closed.length > 10) sess.closed.shift();
    sess.tabs.splice(i, 1);
    if (!sess.tabs.length) {   // đóng tab cuối = đóng cửa sổ (Edge) — qua caption chuẩn
      P.session = null;
      uiSet('edgeState2', null);
      windows.get(winOfApp('edge'))?.el.querySelector('[data-c="x"]').click();
      return;
    }
    // active → neighbor PHẢI rồi TRÁI (Edge)
    if (i === sess.active) sess.active = Math.min(i, sess.tabs.length - 1);
    else if (i < sess.active) sess.active--;
    edgePersist(); rerenderEdge();
  };
  const tabDuplicate = t => {
    const d = edgeNewTabObj([...t.nav.stack], t.nav.idx, false, t.title);
    sess.tabs.splice(sess.tabs.indexOf(t) + 1, 0, d);
    sess.active = sess.tabs.indexOf(d);
    edgePersist(); rerenderEdge();
  };
  const tabPin = t => { t.pinned = !t.pinned; edgePersist(); rerenderEdge(); };
  const tabRestore = () => {
    const c = sess.closed.pop();
    if (!c) return;
    const t = edgeNewTabObj(c.stack, c.idx, c.pinned, c.title);
    sess.tabs.splice(Math.min(c.pos, sess.tabs.length), 0, t);
    sess.active = sess.tabs.indexOf(t);
    edgePersist(); rerenderEdge();
  };
  const tabCycle = dirn => {
    if (sess.tabs.length < 2) return;
    const order = [...sess.tabs.filter(t => t.pinned), ...sess.tabs.filter(t => !t.pinned)];
    const cur = order.indexOf(sess.tabs[sess.active]);
    const nxt = order[(cur + dirn + order.length) % order.length];
    sess.active = sess.tabs.indexOf(nxt);
    edgePersist(); rerenderEdge();
  };
  // wire strip: activate / close / ctx / drag-reorder
  el.querySelectorAll('[data-etab]').forEach(tabEl => {
    const t = sess.tabs.find(x => x.id === tabEl.dataset.etab);
    tabEl.onclick = e => {
      if (e.target.closest('.et-x')) return;
      if (t !== sess.tabs[sess.active]) { audio.click(); sess.active = sess.tabs.indexOf(t); edgePersist(); rerenderEdge(); }
    };
    tabEl.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'plus', label: 'New tab to the right', action: () => tabNew(t) },
        { icon: 'copy', label: 'Duplicate tab', action: () => tabDuplicate(t) },
        { icon: 'pin', label: t.pinned ? 'Unpin tab' : 'Pin tab', action: () => tabPin(t) },
        { sep: true },
        { icon: 'close', label: 'Close tab', shortcut: 'Ctrl+W', action: () => tabClose(t) },
        { icon: 'close', label: 'Close other tabs', disabled: sess.tabs.length < 2, action: () => {
            for (const o of sess.tabs.filter(x => x !== t)) {
              sess.closed.push({ stack: o.nav.stack, idx: o.nav.idx, pinned: o.pinned, title: o.title, pos: sess.tabs.indexOf(o) });
            }
            sess.closed = sess.closed.slice(-10);
            sess.tabs = [t]; sess.active = 0;
            edgePersist(); rerenderEdge();
          } },
        { sep: true },
        { icon: 'restore', label: 'Reopen closed tab', shortcut: 'Ctrl+Shift+T', disabled: !sess.closed.length, action: tabRestore },
      ]);
    };
    // drag reorder trong CÙNG group pinned/unpinned (Edge)
    tabEl.ondragstart = e => e.dataTransfer.setData('text/x-etab', t.id);
    tabEl.ondragover = e => {
      if (e.dataTransfer.types.includes('text/x-etab')) { e.preventDefault(); tabEl.classList.add('drag-over'); }
    };
    tabEl.ondragleave = () => tabEl.classList.remove('drag-over');
    tabEl.ondrop = e => {
      e.preventDefault(); tabEl.classList.remove('drag-over');
      const src = sess.tabs.find(x => x.id === e.dataTransfer.getData('text/x-etab'));
      if (!src || src === t || src.pinned !== t.pinned) return;   // cùng group mới reorder
      const activeTab = sess.tabs[sess.active];
      sess.tabs.splice(sess.tabs.indexOf(src), 1);
      sess.tabs.splice(sess.tabs.indexOf(t), 0, src);
      sess.active = sess.tabs.indexOf(activeTab);
      edgePersist(); rerenderEdge();
    };
  });
  el.querySelectorAll('[data-etx]').forEach(x => x.onclick = e => {
    e.stopPropagation(); audio.click();
    tabClose(sess.tabs.find(tt => tt.id === x.dataset.etx));
  });
  el.querySelector('#eNewTab').onclick = () => { audio.click(); tabNew(); };
  // title per-tab: core renderers set #tabTitle textContent — observer copy vào model
  const ttEl = el.querySelector('#tabTitle');
  if (ttEl) {
    new MutationObserver(() => {
      const at = sess.tabs[sess.active];
      if (at && ttEl.textContent && at.title !== ttEl.textContent) { at.title = ttEl.textContent; edgePersist(); }
      // ADR-17C: title thật vào history entry mới nhất của page hiện tại
      const h0 = edgeHistGet()[0];
      if (h0 && h0.page === edgeCurrent() && ttEl.textContent && h0.title !== ttEl.textContent) {
        h0.title = ttEl.textContent;
        uiSet('edgeHistory', edgeHist);
      }
    }).observe(ttEl, { childList: true, characterData: true, subtree: true });
  }
  el.querySelector('#eMore').onclick = e => {
    e.stopPropagation();
    const r0 = e.currentTarget.getBoundingClientRect();
    showCtxMenu(r0.right - 180, r0.bottom + 4, [
      { icon: 'plus', label: 'New tab', shortcut: 'Ctrl+T', action: () => tabNew() },
      // ADR-48: bật/tắt InPrivate (Edge: "New InPrivate window" — máy này single-window nên là mode)
      { icon: 'eye', label: edgeInPrivateGet() ? 'Turn off InPrivate' : 'New InPrivate window',
        shortcut: 'Ctrl+Shift+N',
        action: () => { edgeInPrivateSet(!edgeInPrivateGet()); if (edgeInPrivateGet()) tabNew(); rerenderEdge(); } },
      { icon: 'refresh', label: 'Refresh', shortcut: 'F5', action: () => show() },
      { sep: true },
      { icon: 'star', label: 'Favorites', shortcut: 'Ctrl+Shift+O', action: () => { goNav('edge://favorites'); rerenderEdge(); } },
      { icon: 'search', label: 'Find on page', shortcut: 'Ctrl+F', action: () => fipOpen() },   // ADR-63
      { icon: 'file', label: 'Print', shortcut: 'Ctrl+P', action: () => edgePrint() },
      { icon: 'view', label: `Zoom — ${edgeSettingsGet().zoom || 100}%`, submenu: [
        { icon: 'plus', label: 'Zoom in', shortcut: 'Ctrl++', action: () => edgeZoomStep(1) },
        { icon: 'minimize', label: 'Zoom out', shortcut: 'Ctrl+-', action: () => edgeZoomStep(-1) },
        { icon: 'restore', label: 'Reset to 100%', shortcut: 'Ctrl+0', action: () => edgeZoomSet(100) },
      ] },
      { icon: 'clock', label: 'History', shortcut: 'Ctrl+H', action: () => { goNav('edge://history'); rerenderEdge(); } },
      { icon: 'download', label: 'Downloads', shortcut: 'Ctrl+J', action: () => { goNav('edge://downloads'); rerenderEdge(); } },
      { icon: 'gear', label: 'Settings', action: () => { goNav('edge://settings'); rerenderEdge(); } },
      { sep: true },
      { icon: 'copypath', label: 'Copy link', disabled: edgeCurrent() === 'ntp',
        action: () => { navigator.clipboard?.writeText(edgeURLOf(edgeCurrent())).catch(() => {}); clipPush('text', edgeURLOf(edgeCurrent()), edgeURLOf(edgeCurrent())); } },
    ]);
  };
  const zoomLblEl = el.querySelector('#eZoomLbl');
  if (zoomLblEl) zoomLblEl.onclick = e => { e.stopPropagation(); audio.click(); edgeZoomSet(100); };
  // In trang đang xem qua Print Service (ADR-36): nội dung lấy từ DOM thật của vùng nội dung.
  function edgePrint() {
    const bd = el.querySelector('#eBody');
    const page = edgeCurrent();
    prtPrintDialog({
      title: (el.querySelector('#tabTitle')?.textContent || page || 'Web page').trim(),
      text: (bd?.innerText || '').trim() || page,
      dir: 'Documents',
    });
  }
  // Zoom trang: nhân cỡ chữ vùng nội dung (không dùng CSS `zoom` — nó bóp méo layout khung).
  function applyEdgeZoom() {
    const z = Math.max(25, Math.min(500, edgeSettingsGet().zoom || 100));
    const bd = el.querySelector('#eBody');
    if (bd) bd.style.fontSize = (z / 100) + 'em';
    const lbl = el.querySelector('#eZoomLbl');
    if (lbl) { lbl.textContent = z + '%'; lbl.style.display = z === 100 ? 'none' : ''; }
  }
  function edgeZoomSet(z) {
    edgeSetSet('zoom', Math.max(25, Math.min(500, Math.round(z))));
    applyEdgeZoom();
  }
  const EDGE_ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
  function edgeZoomStep(dir) {
    const cur = edgeSettingsGet().zoom || 100;
    const i = EDGE_ZOOM_STEPS.findIndex(v => v >= cur);
    const at = i < 0 ? EDGE_ZOOM_STEPS.length - 1 : i;
    const next = dir > 0 ? Math.min(EDGE_ZOOM_STEPS.length - 1, at + 1) : Math.max(0, at - 1);
    edgeZoomSet(EDGE_ZOOM_STEPS[next]);
  }
  // ═══ ADR-63: find-in-page — dùng service chung, không tự viết thuật toán tìm ═══
  const eBodyEl = el.querySelector('#eBody');
  const fipRefresh = () => {
    const cnt = el.querySelector('#eFCount');
    P.find.n = fipHighlight(eBodyEl, P.find.q, { mcase: P.find.mcase });
    if (P.find.n) { P.find.idx = fipFocusHit(eBodyEl, P.find.idx); }
    if (cnt) cnt.textContent = P.find.q ? (P.find.n ? `${P.find.idx + 1}/${P.find.n}` : '0/0') : '';
  };
  const fipStep = (d) => {
    if (!P.find.n) return;
    P.find.idx = fipFocusHit(eBodyEl, P.find.idx + d);
    const cnt = el.querySelector('#eFCount');
    if (cnt) cnt.textContent = `${P.find.idx + 1}/${P.find.n}`;
  };
  const fipOpen = () => {
    P.find.open = true;
    rerenderEdge();
    setTimeout(() => {
      const inp = el.querySelector('#eFq');
      if (inp) { inp.focus(); inp.select(); }
      fipRefresh();
    }, 30);
  };
  const fipClose = () => {
    P.find.open = false; P.find.idx = 0; P.find.n = 0;
    fipClear(eBodyEl);
    rerenderEdge();
  };
  // Esc của cửa sổ Edge: đóng find bar khi đang mở (đăng ký qua cửa duy nhất của Input Service).
  winOnEscape(el, () => { if (P.find.open) { fipClose(); return true; } return false; });
  if (P.find.open) {
    const fq = el.querySelector('#eFq');
    fipRefresh();
    fq.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); fipStep(ev.shiftKey ? -1 : 1); }
      else if (ev.key === 'Escape') { ev.preventDefault(); fipClose(); }
    };
    let ft = null;
    fq.oninput = () => {
      clearTimeout(ft);
      ft = setTimeout(() => { P.find.q = fq.value; P.find.idx = 0; fipRefresh(); }, 120);
    };
    el.querySelector('#eFNext').onclick = () => fipStep(1);
    el.querySelector('#eFPrev').onclick = () => fipStep(-1);
    el.querySelector('#eFCase').onclick = () => { P.find.mcase = !P.find.mcase; P.find.idx = 0; rerenderEdge(); };
    el.querySelector('#eFClose').onclick = () => fipClose();
  }
  // keyboard shortcuts trong body app
  const inPrivX = el.querySelector('.edge-inpriv-x');
  if (inPrivX) inPrivX.onclick = e => { e.stopPropagation(); audio.click(); edgeInPrivateSet(false); rerenderEdge(); };
  el.onkeydown = e => {
    if (e.key === 'Escape' && P.find.open) { e.preventDefault(); e.stopPropagation(); fipClose(); return; }
    if (e.target instanceof HTMLInputElement) return;
    // ADR-48: Ctrl+Shift+N bật/tắt InPrivate (Edge)
    if (e.ctrlKey && e.shiftKey && (e.key === 'N' || e.key === 'n')) {
      e.preventDefault(); e.stopPropagation();
      edgeInPrivateSet(!edgeInPrivateGet()); if (edgeInPrivateGet()) tabNew(); rerenderEdge(); return;
    }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); el.querySelector('#eBack').click(); }
    else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); el.querySelector('#eFwd').click(); }
    else if (e.key === 'F5') { e.preventDefault(); e.stopPropagation(); show(); }
    else if (e.key === 'Escape' && nav.loading) { e.preventDefault(); e.stopPropagation(); el.querySelector('#eReload').click(); }
    else if (e.ctrlKey && e.key === 'l') { e.preventDefault(); e.stopPropagation(); urlEl.focus(); }
    else if (e.ctrlKey && !e.shiftKey && e.key === 't') { e.preventDefault(); e.stopPropagation(); tabNew(); }
    else if (e.ctrlKey && e.key === 'w') { e.preventDefault(); e.stopPropagation(); tabClose(sess.tabs[sess.active]); }
    else if (e.ctrlKey && e.shiftKey && (e.key === 'T' || e.key === 't')) { e.preventDefault(); e.stopPropagation(); tabRestore(); }
    else if (e.ctrlKey && e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); tabCycle(e.shiftKey ? -1 : 1); }
    else if (e.ctrlKey && e.key === 'd') { e.preventDefault(); e.stopPropagation(); favDialog(); }
    else if (e.ctrlKey && e.key === 'h') { e.preventDefault(); e.stopPropagation(); goNav('edge://history'); rerenderEdge(); }
    else if (e.ctrlKey && e.shiftKey && (e.key === 'O' || e.key === 'o')) { e.preventDefault(); e.stopPropagation(); goNav('edge://favorites'); rerenderEdge(); }
    else if (e.ctrlKey && e.key === 'j') { e.preventDefault(); e.stopPropagation(); goNav('edge://downloads'); rerenderEdge(); }
    else if (e.ctrlKey && (e.key === '=' || e.key === '+')) { e.preventDefault(); e.stopPropagation(); edgeZoomStep(1); }
    else if (e.ctrlKey && e.key === '-') { e.preventDefault(); e.stopPropagation(); edgeZoomStep(-1); }
    else if (e.ctrlKey && e.key === '0') { e.preventDefault(); e.stopPropagation(); edgeZoomSet(100); }
    else if (e.ctrlKey && e.key === 'p') { e.preventDefault(); e.stopPropagation(); edgePrint(); }
    else if (e.ctrlKey && e.key === 'f') { e.preventDefault(); e.stopPropagation(); fipOpen(); }   // ADR-63
    else if (e.key === 'F3') { e.preventDefault(); e.stopPropagation(); P.find.open ? fipStep(e.shiftKey ? -1 : 1) : fipOpen(); }
    else if (e.key === 'Escape' && P.find.open) { e.preventDefault(); e.stopPropagation(); fipClose(); }
  };
  show();
  refreshNavBtns();
}

// ═══════════════ ADR-63: FIND-IN-PAGE SERVICE ═══════════════
// Dịch vụ DÙNG CHUNG: tô sáng mọi khớp trong một vùng DOM, đi tới khớp kế/trước, đếm số khớp.
// Consumer đầu tiên là Edge; bất kỳ surface nào có vùng nội dung tĩnh đều dùng lại được.
// Nguyên tắc: KHÔNG đụng DOM gốc vĩnh viễn — bọc `<mark>` khi tìm, gỡ sạch khi đóng.
const FIP_MARK = 'fip-hit';
function fipClear(root) {
  if (!root) return;
  root.querySelectorAll('mark.' + FIP_MARK).forEach(m => {
    const t = document.createTextNode(m.textContent);
    m.replaceWith(t);
  });
  root.normalize();   // gộp lại text node bị tách để lần tìm sau không lệch offset
}
// tô sáng toàn bộ khớp; trả về SỐ khớp. Chỉ đi qua text node ⇒ không phá cấu trúc/handler.
function fipHighlight(root, q, { mcase = false } = {}) {
  fipClear(root);
  const needle = mcase ? q : q.toLowerCase();
  if (!root || !needle) return 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const pt = n.parentElement;
      if (!pt || pt.closest('script,style,input,textarea')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const targets = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) targets.push(n);
  let count = 0;
  for (const node of targets) {
    const hay = mcase ? node.nodeValue : node.nodeValue.toLowerCase();
    let idx = hay.indexOf(needle);
    if (idx < 0) continue;
    const frag = document.createDocumentFragment();
    let rest = node.nodeValue, off = 0, h = hay;
    while (idx >= 0) {
      if (idx > 0) frag.appendChild(document.createTextNode(rest.slice(0, idx)));
      const mk = document.createElement('mark');
      mk.className = FIP_MARK;
      mk.textContent = rest.slice(idx, idx + needle.length);
      frag.appendChild(mk);
      count++;
      rest = rest.slice(idx + needle.length);
      h = mcase ? rest : rest.toLowerCase();
      idx = h.indexOf(needle);
      off++;
      if (off > 500) break;                       // chặn pathological input
    }
    if (rest) frag.appendChild(document.createTextNode(rest));
    node.replaceWith(frag);
  }
  return count;
}
// chọn khớp thứ i (0-based), cuộn tới nơi và đánh dấu 'cur'
function fipFocusHit(root, i) {
  if (!root) return 0;
  const hits = [...root.querySelectorAll('mark.' + FIP_MARK)];
  if (!hits.length) return 0;
  const n = ((i % hits.length) + hits.length) % hits.length;
  hits.forEach((m, k) => m.classList.toggle('cur', k === n));
  hits[n].scrollIntoView({ block: 'center', inline: 'nearest' });
  return n;
}

// ---------------- Windows Terminal ----------------
// ═══ ADR-8: PowerShell interpreter dùng chung (Terminal app + VS Code terminal panel) ═══


﻿// ============================================================
// TERMINAL (ADR-13 REBUILD) — extracted from desktop.js
// ============================================================
// ═══════════════ TERMINAL (ADR-13 REBUILD) ═══════════════
// Session model {cwd} + parser quote-aware + FS adapter qua fsCanon/fsList/store.set.
// psExec(cmd, io, sess?) — sess optional: VS Code panel (frozen) gọi 2 tham số → dùng
// psSharedSess, tự được interpreter mới mà KHÔNG đổi call-site.
const psSharedSess = { cwd: 'C:/Users/user' };
// ADR-13b: danh sách command THẬT (khớp switch psExec) — dùng cho completion, không fake
const PS_COMMANDS = ['cd', 'chdir', 'cls', 'clear', 'echo', 'date', 'ver', 'whoami', 'hostname',
  'set', 'title', 'help', 'pwd', 'dir', 'ls', 'mkdir', 'md', 'touch', 'ni', 'type', 'cat',
  'del', 'rm', 'erase', 'rmdir', 'rd', 'copy', 'cp', 'move', 'mv', 'ren', 'rename',
  'tasklist', 'taskkill', 'tree', 'find', 'systeminfo', 'ipconfig', 'ping', 'shutdown', 'restart'];
const PS_ENV = [
  ['COMPUTERNAME', () => uiGet('deviceName', 'STUDYROOM-PC')],
  ['USERNAME', () => uiGet('userName', 'user')],
  ['USERPROFILE', () => 'C:\\Users\\user'],
  ['OS', () => 'Windows_NT'],
  ['PROCESSOR_IDENTIFIER', () => 'Intel64 Family 6 — Core i9-14900KS'],
  ['NUMBER_OF_PROCESSORS', () => '32'],
  ['SystemRoot', () => 'C:\\Windows'],
  ['TEMP', () => 'C:\\Users\\user\\AppData\\Local\\Temp'],
];
// tokenize quote-aware: type "a b.txt" → ['type','a b.txt']
function psTokens(cmd) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(cmd))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}
// resolve path argument tương đối với session cwd → canonical (hoặc null)
function psResolvePath(sess, arg) {
  if (!arg) return sess.cwd;
  let p = String(arg).replace(/\//g, '\\');
  if (p === '~') return 'C:/Users/user';
  if (/^[a-zA-Z]:/.test(p) || /^(this ?pc|home|network|recycle ?bin)$/i.test(p)) return fsCanon(p);
  // relative: gộp với cwd rồi xử lý ..
  const base = fsDisplayPath(sess.cwd).split('\\');
  for (const seg of p.split('\\')) {
    if (seg === '' || seg === '.') continue;
    else if (seg === '..') { if (base.length > 1) base.pop(); }
    else base.push(seg);
  }
  return fsCanon(base.join('\\'));
}
// parent dir + tên file từ canonical path
function psSplit(canon) {
  if (!canon || !canon.includes('/')) return { parent: canon === 'This PC' ? null : fsParent(canon), name: canon };
  return { parent: canon.slice(0, canon.lastIndexOf('/')), name: canon.slice(canon.lastIndexOf('/') + 1) };
}
function psFindFile(canon) {
  const { parent, name } = psSplit(canon);
  if (!parent) return null;
  return fsList(store.get().fs, parent).find(x => x.type !== 'folder' && x.name === name) || null;
}
// ═══════════════ ADR-54: SHELL PIPELINE (| > >> && ||) ═══════════════
// Bọc NGOÀI psExec — không sửa một lệnh nào. psExec vốn nhận `io` sink nên chỉ cần
// đổi sink là có pipe/redirect; toán tử chuỗi dựa trên "có lỗi hay không" của từng đoạn.
// Tách theo toán tử ở NGOÀI dấu nháy (không cắt nhầm chuỗi có chứa | hoặc >).
function psSplitTop(str, seps) {
  const out = []; let cur = '', q = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    const hit = seps.find(sp => str.startsWith(sp, i));
    if (hit) { out.push({ text: cur, op: hit }); cur = ''; i += hit.length - 1; continue; }
    cur += ch;
  }
  out.push({ text: cur, op: null });
  return out;
}
// một đoạn bị coi là LỖI nếu in ra dòng có dấu hiệu lỗi của các lệnh sẵn có
const PS_ERR_RE = /(is denied|Cannot find|not recognized|already exists|Missing argument|syntax is incorrect|Illegal characters|not found)/i;
function psRunPipeline(line, io, sess = psSharedSess) {
  const chain = psSplitTop(String(line), ['&&', '||']);
  let prevFailed = false;
  for (let ci = 0; ci < chain.length; ci++) {
    const seg = chain[ci];
    const prevOp = ci > 0 ? chain[ci - 1].op : null;
    if (prevOp === '&&' && prevFailed) continue;          // lệnh trước lỗi ⇒ bỏ qua
    if (prevOp === '||' && !prevFailed) continue;         // lệnh trước OK ⇒ bỏ qua
    prevFailed = psRunRedirect(seg.text, io, sess);
  }
  return prevFailed;
}
// xử lý redirect (> >>) rồi tới pipe (|). Trả về true nếu đoạn này LỖI.
function psRunRedirect(seg, io, sess) {
  const parts = psSplitTop(seg, ['>>', '>']);
  const body = parts[0].text.trim();
  const redirOp = parts[0].op;
  const target = redirOp ? (parts[1]?.text || '').trim() : null;
  const buf = [];
  const sink = redirOp ? { push: (...l) => buf.push(...l), clear: () => { buf.length = 0; } } : io;
  const failed = psRunPipe(body, sink, sess);
  if (!redirOp) return failed;
  if (!target) { io.push('The syntax of the command is incorrect.'); return true; }
  // ghi ra file qua đúng cửa ghi fs của cả hệ
  const canon = psResolvePath(sess, target);
  const { parent, name } = psSplit(canon);
  if (!parent || !fsWritable(parent)) { io.push(`Access to the path '${target}' is denied.`); return true; }
  if (!fsResolve(store.get().fs, parent)) { io.push(`Cannot find path '${parent}'.`); return true; }
  const text = buf.join('\n');
  store.set(st => withDir(st, parent, ch => {
    const hit = ch.find(x => x.name === name);
    if (hit) fsWriteContent(hit, redirOp === '>>' ? ((hit.content || '') + (hit.content ? '\n' : '') + text) : text, clockNow());
    else ch.push({ name, type: 'file', content: text, mtime: clockNow() });
  }));
  refreshFilesWin();
  return failed;
}
// pipe: stdout của đoạn trước thành đầu vào của đoạn sau (findstr/sort/more nhận stdin)
function psRunPipe(body, io, sess) {
  const stages = psSplitTop(body, ['|']).map(x => x.text.trim()).filter(x => x !== '');
  if (stages.length <= 1) {
    const one = { push: (...l) => io.push(...l), clear: () => io.clear?.() };
    return psExecCollect(stages[0] || body, one, sess);
  }
  let stream = null;                                     // null = chưa có stdin
  let failed = false;
  for (let i = 0; i < stages.length; i++) {
    const outBuf = [];
    const sink = { push: (...l) => outBuf.push(...l), clear: () => { outBuf.length = 0; } };
    const st = stages[i];
    const consumed = psStdinFilter(st, stream, sink);
    if (!consumed) failed = psExecCollect(st, sink, sess) || failed;
    stream = outBuf;
  }
  (stream || []).forEach(l => io.push(l));
  return failed;
}
// lệnh CHỈ xử lý stdin (không tồn tại trong psExec) — thêm ở tầng pipeline
function psStdinFilter(stage, stream, sink) {
  if (stream === null) return false;                     // không có stdin ⇒ để psExec chạy
  const toks = psTokens(stage);
  const c = (toks[0] || '').toLowerCase();
  const args = toks.slice(1);
  if (c === 'findstr' || c === 'find' || c === 'select-string') {
    const needle = (args.find(a => !a.startsWith('/')) || '').replace(/^["']|["']$/g, '');
    const ci = args.some(a => /^\/i$/i.test(a)) || c === 'select-string';
    stream.filter(l => ci ? String(l).toLowerCase().includes(needle.toLowerCase()) : String(l).includes(needle))
      .forEach(l => sink.push(l));
    return true;
  }
  if (c === 'sort') {
    const desc = args.some(a => /^\/r$/i.test(a));
    const sorted = [...stream].sort((a, b) => String(a).localeCompare(String(b)));
    (desc ? sorted.reverse() : sorted).forEach(l => sink.push(l));
    return true;
  }
  if (c === 'measure-object' || c === 'count') {
    sink.push(String(stream.length));
    return true;
  }
  if (c === 'more' || c === 'out-host') { stream.forEach(l => sink.push(l)); return true; }
  return false;
}
// chạy một lệnh đơn qua psExec và cho biết nó có in ra lỗi hay không
function psExecCollect(cmd, sink, sess) {
  const seen = [];
  psExec(cmd, { push: (...l) => { seen.push(...l); sink.push(...l); }, clear: () => sink.clear?.() }, sess);
  return seen.some(l => PS_ERR_RE.test(String(l)));
}
function psExec(cmd, io, sess = psSharedSess) {
  const dd = store.derived(), ss = store.get();
  const toks = psTokens(cmd);
  const c = (toks[0] || '').toLowerCase();
  const args = toks.slice(1);
  const err = m => io.push(m);
  const dispCwd = () => fsDisplayPath(sess.cwd);
  switch (c) {
    case 'help':
      io.push('Commands: cd, dir/ls, pwd, mkdir, touch, type/cat, del, rmdir, copy, move, ren,',
        '  cls, echo, date, ver, whoami, hostname, set, title, help, tree, find,',
        '  systeminfo, tasklist, taskkill, ipconfig, ping, shutdown, restart, <app name>',
        'Pipeline: cmd | findstr <text> | sort | count   ·   cmd > file   ·   cmd >> file',
        '          cmd1 && cmd2 (chạy nếu OK)   ·   cmd1 || cmd2 (chạy nếu lỗi)');
      break;
    case 'cls': case 'clear': io.clear(); break;
    case 'echo': io.push(args.join(' ')); break;
    case 'date': io.push(new Date().toString()); break;
    case 'ver': io.push('', 'Microsoft Windows [Version 10.0.26100.2033]'); break;
    case 'whoami': io.push((uiGet('deviceName', 'STUDYROOM-PC') + '\\' + uiGet('userName', 'user')).toLowerCase()); break;
    case 'hostname': io.push(uiGet('deviceName', 'STUDYROOM-PC')); break;
    case 'set':
      if (args.length) {
        const hit = PS_ENV.filter(([k]) => k.toLowerCase().startsWith(args[0].toLowerCase()));
        if (hit.length) hit.forEach(([k, v]) => io.push(`${k}=${v()}`));
        else err(`Environment variable ${args[0]} not defined`);
      } else PS_ENV.forEach(([k, v]) => io.push(`${k}=${v()}`));
      break;
    case 'title':
      if (sess.setTitle) { sess.setTitle(args.join(' ') || 'Windows PowerShell'); }
      break;
    // ───── FILESYSTEM (adapter: fsCanon/fsList đọc, store.set + fsWritable ghi) ─────
    case 'cd': case 'chdir': {
      if (!args[0]) { io.push(dispCwd()); break; }
      const t = psResolvePath(sess, args[0]);
      const node = t && fsResolve(ss.fs, t);
      if (node && node.type === 'folder') sess.cwd = t;
      else err(`cd : Cannot find path '${args[0]}' because it does not exist.`);
      break;
    }
    case 'pwd': io.push('', 'Path', '----', dispCwd(), ''); break;
    case 'dir': case 'ls': {
      const t = psResolvePath(sess, args[0]);
      const node = t && fsResolve(ss.fs, t);
      if (!node || node.type !== 'folder') { err(`dir : Cannot find path '${args[0] || t}'.`); break; }
      const items = fsList(ss.fs, t);
      io.push('', '    Directory: ' + fsDisplayPath(t), '',
        'Mode                 LastWriteTime         Length Name',
        '----                 -------------         ------ ----');
      if (!items.length) io.push('');
      for (const f of items) {
        const d0 = new Date(f.mtime || CLOCK_EPOCH_FALLBACK);
        const dt = `${d0.toLocaleDateString()}  ${d0.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
        io.push(`${(f.type === 'folder' ? 'd-----' : '-a----').padEnd(13)}${dt.padStart(23)}${(f.type === 'folder' ? '' : String((f.content || '').length)).padStart(15)} ${f.name}`);
      }
      io.push('');
      break;
    }
    case 'mkdir': case 'md': {
      if (!args[0]) { err('mkdir : Missing argument.'); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err(`mkdir : Access to the path '${args[0]}' is denied.`); break; }
      if (!fsResolve(ss.fs, parent)) { err(`mkdir : Cannot find path '${parent}'.`); break; }
      if (fsList(ss.fs, parent).some(x => x.name === name)) { err(`mkdir : An item with the specified name already exists.`); break; }
      if (INVALID_FN.test(name)) { err('mkdir : The filename, directory name, or volume label syntax is incorrect.'); break; }
      store.set(st => withDir(st, parent, ch => ch.push({ name, type: 'folder', children: [], mtime: Date.now() })));
      break;
    }
    case 'touch': case 'ni': {
      if (!args[0]) { err(`${c} : Missing argument.`); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err(`${c} : Access to the path is denied.`); break; }
      if (!fsResolve(ss.fs, parent)) { err(`${c} : Cannot find path '${parent}'.`); break; }
      if (fsList(ss.fs, parent).some(x => x.name === name)) { err(`${c} : The file '${name}' already exists.`); break; }
      if (INVALID_FN.test(name)) { err(`${c} : Illegal characters in path.`); break; }
      store.set(st => withDir(st, parent, ch => ch.push({ name, type: 'file', content: '', mtime: Date.now() })));
      break;
    }
    case 'type': case 'cat': {
      if (!args[0]) { err(`${c} : Missing argument.`); break; }
      const f = psFindFile(psResolvePath(sess, args[0]));
      if (!f) { err(`${c} : Cannot find path '${args[0]}' because it does not exist.`); break; }
      io.push(...(f.content || '').split('\n'));
      break;
    }
    case 'del': case 'rm': case 'erase': {
      if (!args[0]) { err(`${c} : Missing argument.`); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err(`${c} : Access to the path is denied.`); break; }
      const f = psFindFile(t);
      if (!f) { err(`${c} : Cannot find path '${args[0]}'.`); break; }
      store.set(st => withDir(st, parent, ch => { const i = ch.findIndex(x => x.name === name); if (i >= 0) ch.splice(i, 1); }));
      break;
    }
    case 'rmdir': case 'rd': {
      if (!args[0]) { err('rmdir : Missing argument.'); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err('rmdir : Access to the path is denied.'); break; }
      const node = fsResolve(ss.fs, t);
      if (!node || node.type !== 'folder') { err(`rmdir : Cannot find path '${args[0]}'.`); break; }
      store.set(st => withDir(st, parent, ch => { const i = ch.findIndex(x => x.name === name && x.type === 'folder'); if (i >= 0) ch.splice(i, 1); }));
      break;
    }
    case 'copy': case 'cp': case 'move': case 'mv': {
      const isMove = c === 'move' || c === 'mv';
      if (args.length < 2) { err(`${c} : Missing argument.`); break; }
      const srcT = psResolvePath(sess, args[0]);
      const src = psFindFile(srcT);
      if (!src) { err(`${c} : Cannot find path '${args[0]}'.`); break; }
      const { parent: srcParent, name: srcName } = psSplit(srcT);
      let dstT = psResolvePath(sess, args[1]);
      let dstParent, dstName;
      const dstNode = fsResolve(ss.fs, dstT);
      if (dstNode && dstNode.type === 'folder') { dstParent = dstT; dstName = srcName; }
      else ({ parent: dstParent, name: dstName } = psSplit(dstT));
      if (!dstParent || !fsWritable(dstParent) || !fsResolve(ss.fs, dstParent)) { err(`${c} : Access to the path is denied or not found.`); break; }
      if (fsList(ss.fs, dstParent).some(x => x.name === dstName)) { err(`${c} : The file '${dstName}' already exists.`); break; }
      store.set(st => {
        withDir(st, dstParent, ch => ch.push({ ...fsCloneEntry(src), name: dstName, mtime: Date.now() }));
        if (isMove) withDir(st, srcParent, ch => { const i = ch.findIndex(x => x.name === srcName); if (i >= 0) ch.splice(i, 1); });
      });
      if (c === 'copy') io.push('        1 file(s) copied.');
      if (c === 'move') io.push('        1 file(s) moved.');
      break;
    }
    case 'ren': case 'rename': {
      if (args.length < 2) { err('ren : Missing argument.'); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err('ren : Access to the path is denied.'); break; }
      if (INVALID_FN.test(args[1])) { err('ren : The filename, directory name, or volume label syntax is incorrect.'); break; }
      if (fsList(ss.fs, parent).some(x => x.name === args[1])) { err('ren : A duplicate file name exists.'); break; }
      let done = false;
      store.set(st => withDir(st, parent, ch => { const f = ch.find(x => x.name === name); if (f) { f.name = args[1]; f.mtime = Date.now(); done = true; } }));
      if (!done) err(`ren : Cannot find path '${args[0]}'.`);
      break;
    }
    // ───── SYSTEM ─────
    case 'tasklist': {
      // ADR-13b: ĐỌC tmProcessList() — Terminal là READER của process provider (ADR-11).
      // PID/Mem khớp Task Manager Details (một source of truth).
      const SYS_EXE = { 'sys:system': 'System', 'sys:explorer': 'explorer.exe', 'sys:dwm': 'dwm.exe',
        'sys:defender': 'MsMpEng.exe', 'sys:svchost': 'svchost.exe' };
      io.push('Image Name                 PID   Mem Usage', '========================= ===== =========');
      for (const pr of tmProcessList(false)) {
        const img = pr.kind === 'app' ? pr.key + '.exe' : (SYS_EXE[pr.key] || pr.name);
        io.push(img.padEnd(26) + String(pr.pid).padStart(5) + '  ' + Math.round(pr.mem).toLocaleString().padStart(7) + ' K');
      }
      break;
    }
    // taskkill /PID <n> | <name> — kết thúc tiến trình THẬT qua lifecycle WM duy nhất
    case 'taskkill': {
      const wantPid = (() => {
        const i = args.findIndex(a => /^\/pid$/i.test(a));
        if (i >= 0 && args[i + 1]) return parseInt(args[i + 1], 10);
        const inline = args.find(a => /^\/pid:/i.test(a));
        return inline ? parseInt(inline.split(':')[1], 10) : NaN;
      })();
      const wantName = (() => {
        const i = args.findIndex(a => /^\/im$/i.test(a));
        return i >= 0 && args[i + 1] ? args[i + 1].replace(/\.exe$/i, '').toLowerCase() : null;
      })();
      if (!wantPid && !wantName) {
        err('ERROR: Invalid syntax. Usage: taskkill /PID <pid> | /IM <name.exe>');
        break;
      }
      const list = tmProcessList(false);
      const hit = list.find(pr => (wantPid && pr.pid === wantPid) ||
        (wantName && (pr.key === wantName || String(pr.name).toLowerCase() === wantName)));
      if (!hit) { err(`ERROR: The process "${wantName || wantPid}" not found.`); break; }
      if (hit.kind !== 'app' || !windows.has(hit.key)) {
        err(`ERROR: The process with PID ${hit.pid} could not be terminated.`,
            'Reason: This is a critical system process.');
        break;
      }
      closeWin(hit.key);
      io.push(`SUCCESS: Sent termination signal to the process "${hit.key}.exe" with PID ${hit.pid}.`);
      break;
    }
    // tree — cây thư mục THẬT từ fs
    case 'tree': {
      const start = args[0] ? psResolvePath(sess, args[0]) : sess.cwd;
      if (!fsResolve(ss.fs, start)) { err(`Invalid path - ${args[0] || start}`); break; }
      io.push(fsDisplayPath(start));
      const walk = (dir, prefix, depth) => {
        if (depth > 6) return;
        const kids = fsList(store.get().fs, dir);
        kids.forEach((f, i) => {
          const last = i === kids.length - 1;
          io.push(prefix + (last ? '└── ' : '├── ') + f.name);
          if (f.type === 'folder') walk(dir + '/' + f.name, prefix + (last ? '    ' : '│   '), depth + 1);
        });
      };
      walk(start, '', 0);
      break;
    }
    // find "text" <file> — đếm/hiện dòng khớp (find của Windows, không phải findstr pipeline)
    case 'find': {
      const needle = (args[0] || '').replace(/^["']|["']$/g, '');
      const target = args[1];
      if (!needle || !target) { err('FIND: Parameter format not correct'); break; }
      const path = psResolvePath(sess, target);
      const dir = path.slice(0, path.lastIndexOf('/')) || sess.cwd;
      const nm = path.slice(path.lastIndexOf('/') + 1);
      const f = fsList(ss.fs, dir).find(x => x.type !== 'folder' && x.name === nm);
      if (!f) { err(`File not found - ${target}`); break; }
      io.push(`---------- ${nm.toUpperCase()}`);
      const hits = String(f.content || '').split('\n').filter(l => l.includes(needle));
      hits.forEach(l => io.push(l));
      if (!hits.length) io.push('');
      break;
    }
    case 'systeminfo':
      io.push('OS Name:      Microsoft Windows 11 Pro',
        'OS Version:   10.0.26100 Build 26100',
        'Host Name:    ' + uiGet('deviceName', 'STUDYROOM-PC'),
        'CPU:          Intel Core i9-14900KS (24C/32T, up to 6.2 GHz)',
        'GPU:          NVIDIA GeForce RTX 5070 Ti (16 GB GDDR7)',
        'RAM:          65,536 MB');
      break;
    case 'ipconfig': {
      io.push('Windows IP Configuration', '', 'Ethernet adapter Ethernet0:', '');
      const net27 = netGet();
      if (dd.pcOnline && ss.ethernet.plugged)
        io.push('   IPv4 Address. . . . . . . . . . . : 192.168.1.10',
                '   Default Gateway . . . . . . . . . : 192.168.1.1');
      else if (!ss.ethernet.plugged)
        io.push('   Media State . . . . . . . . . . . : Media disconnected  (cable unplugged)');
      else
        io.push('   Autoconfiguration IPv4 Address. . : 169.254.7.33  (router off?)');
      if (net27.wifiOn) {
        io.push('', 'Wireless LAN adapter Wi-Fi:', '');
        if (net27.wifiLinked)
          io.push('   IPv4 Address. . . . . . . . . . . : 192.168.1.11',
                  '   Default Gateway . . . . . . . . . : 192.168.1.1',
                  '   SSID  . . . . . . . . . . . . . . : ' + net27.ssid);
        else io.push('   Media State . . . . . . . . . . . : Media disconnected');
      }
    }
      break;
    case 'ping': {
      const host = args[0] || '192.168.1.1';
      if (dd.pcOnline)
        io.push(`Pinging ${host} with 32 bytes of data:`,
          `Reply from ${host}: bytes=32 time=1ms TTL=64`,
          `Reply from ${host}: bytes=32 time<1ms TTL=64`, '',
          `Packets: Sent = 2, Received = 2, Lost = 0 (0% loss)`);
      else io.push(`Ping request could not find host ${host}. Network is unreachable.`);
      break;
    }
    case 'shutdown':
      io.push('Shutting down...');
      powerShutdown();   // ADR-29: qua service (trước tự chế timeline)
      break;
    case 'restart':
      io.push('Restarting...');
      powerRestart();    // ADR-29
      break;
    case '': break;
    default: {
      // app launch qua APPS REGISTRY (id / exe / name) — ADR-9 read-only
      const q = c.replace(/\.exe$/, '');
      const appId = Object.keys(APPS).find(k => k === q || APPS[k].exe.toLowerCase() === q || APPS[k].name.toLowerCase() === cmd.trim().toLowerCase());
      if (appId) { launch(appId); io.push(`Opening ${APPS[appId].name}...`); }
      else err(`${toks[0]} : The term '${toks[0]}' is not recognized as the name of a cmdlet, function, or operable program. Type 'help'.`);
    }
  }
}

// ═══ TAB MODEL (ADR-13): termTabs [{name, log, cwd}] + termActive; termHist CHUNG ═══
// ═══ ADR-57 Phase 7e: TERMINAL — tập tab thuộc về CỬA SỔ ═══
// PER-INSTANCE : `tabs` + `active` (mỗi cửa sổ Terminal có bộ tab riêng — đúng Windows Terminal)
// PER-APP      : `termHist` (lịch sử lệnh dùng chung — code cũ đã ghi rõ "termHist CHUNG"),
//                `termLog` (khoá persist tương thích ngược ADR-13).
const termState0 = { tabs: null, active: 0 };
function terminalStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return termState0;                    // gọi ngoài cửa sổ
  // cùng quy tắc TẤT ĐỊNH như Phase 7d: instance PRIMARY dùng chung state hiện có ⇒ hành vi
  // một-cửa-sổ y hệt hôm nay kể cả sau close→reopen; instance thứ hai (Phase 10) nhận bộ tab sạch.
  if (!st.terminal) st.terminal = wsIsPrimary(winId) ? termState0 : { tabs: null, active: 0 };
  return st.terminal;
}
function termS() { return terminalStateOf(winOfApp('terminal')); }
function termInitTabs(P = termS(), winId) {
  if (P.tabs) return;
  // ADR-61: cửa sổ Terminal thứ hai KHÔNG nhân bản tab của cửa sổ thứ nhất.
  const saved = sessionRestoreAllowed(winId) ? uiGet('termTabs2', null) : null;
  if (saved && saved.tabs?.length) {
    P.tabs = saved.tabs.map(t => ({ name: t.name || 'Windows PowerShell', log: t.log || [], cwd: t.cwd || 'C:/Users/user' }));
    P.active = Math.min(saved.active || 0, P.tabs.length - 1);
  } else if (sessionRestoreAllowed(winId)) {
    // migration: termLog cũ → tab 0 (chỉ áp cho instance primary)
    P.tabs = [{ name: 'Windows PowerShell', log: termLog.slice(), cwd: 'C:/Users/user' }];
    P.active = 0;
  } else {
    // ADR-61: cửa sổ thứ hai = phiên PowerShell MỚI hoàn toàn. Không dùng `termLog` vì
    // `persistTermTabs` liên tục ghi log của tab active vào biến đó ⇒ vẫn sẽ rò sang.
    P.tabs = [{ name: 'Windows PowerShell', log: TERM_BANNER.slice(), cwd: 'C:/Users/user' }];
    P.active = 0;
  }
}
// Mở Terminal tại MỘT thư mục cụ thể (Explorer/Desktop "Open in Terminal" của Windows).
// Dùng đúng model tab của ADR-13: đổi cwd của tab đang hoạt động rồi in lại prompt.
function termOpenAt(dir) {
  const path = fsCanon(dir) || 'C:/Users/user';
  launch('terminal');
  const wid = winOfApp('terminal');
  const w = windows.get(wid);
  if (!w) return;
  const P = terminalStateOf(wid);
  termInitTabs(P, wid);
  const tab = P.tabs[P.active];
  tab.cwd = path;
  tab.log.push(`PS ${fsDisplayPath(path)}> `);
  persistTermTabs(P, wid);
  renderAppBody(wid, w.el.querySelector('.app-body'));
}
function persistTermTabs(P = termS(), winId) {
  if (winId !== undefined && !sessionRestoreAllowed(winId)) return;   // ADR-61: xem npPersistSession
  uiSet('termTabs2', { tabs: P.tabs.map(t => ({ name: t.name, log: t.log.slice(-120), cwd: t.cwd })), active: P.active });
  // backward-compat: termLog cũ = log tab active (persistTerm giữ nguyên hợp đồng)
  termLog = P.tabs[P.active].log;
  persistTerm();
}
function renderTerminal(el) {
  // ADR-57 Phase 7e: bộ tab của CHÍNH cửa sổ này
  const P = terminalStateOf(winIdOfEl(el));
  termInitTabs(P, winIdOfEl(el));
  const tab = P.tabs[P.active];
  const sess = tab;   // {cwd} nằm ngay trong tab = session model
  el.innerHTML = `
    <div class="wt-tabs">
      ${P.tabs.map((t, i) => `<div class="wt-tab ${i === P.active ? 'act' : ''}" data-ti="${i}">
        ${fi('terminal', 12)} <span class="wt-tab-nm">${esc(t.name)}</span>
        <span class="wt-x" data-tx="${i}" title="Close tab">${fi('close', 11)}</span></div>`).join('')}
      <button class="wt-new" id="wtNew" title="New tab (Ctrl+Shift+T)">${fi('plus', 13)}</button>
    </div>
    <div class="wt-body" id="wtLog"></div>
    <div class="wt-in"><span id="wtPrompt">PS ${escT(fsDisplayPath(sess.cwd))}&gt; </span><input id="wtIn" autocomplete="off" spellcheck="false"></div>
    <div class="wt-fill"></div>`;
  const log = el.querySelector('#wtLog'), input = el.querySelector('#wtIn');
  appKeyBridge(el, () => el.querySelector('#wtIn'));   // ADR-44: gõ được khi focus ở .app-body
  const promptEl = el.querySelector('#wtPrompt');
  const promptStr = () => `PS ${fsDisplayPath(sess.cwd)}> `;
  const draw = () => {
    if (tab.log.length > 300) tab.log.splice(0, tab.log.length - 300);
    log.textContent = tab.log.join('\n'); log.scrollTop = log.scrollHeight;
    promptEl.textContent = promptStr();
  };
  draw();
  el.onclick = e => { if (!getSelection().toString()) input.focus(); };   // giữ selection để copy
  // tab bar handlers — ✕ THẬT
  el.querySelectorAll('[data-ti]').forEach(x => x.onclick = e => {
    if (e.target.closest('.wt-x')) return;
    P.active = +x.dataset.ti; persistTermTabs(P, winIdOfEl(el)); renderTerminal(el);
  });
  // Chuột phải lên tab: đổi tên / nhân đôi / đóng (Windows Terminal)
  el.querySelectorAll('[data-ti]').forEach(x => x.oncontextmenu = e => {
    e.preventDefault(); e.stopPropagation();
    const i = +x.dataset.ti;
    showCtxMenu(e.clientX, e.clientY, [
      { icon: 'rename', label: 'Rename tab', action: async () => {
        const res = await w11Dialog({ title: 'Rename tab', icon: 'rename', body: 'Tab name:',
          input: { value: P.tabs[i].name },
          buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: null }] });
        if (!res || res.value !== 'ok') return;
        const nv = (res.input || '').trim();
        if (!nv) return;
        P.tabs[i].name = nv;
        persistTermTabs(P, winIdOfEl(el));
        renderTerminal(el);
      } },
      { icon: 'copy', label: 'Duplicate tab', action: () => {
        const src = P.tabs[i];
        P.tabs.splice(i + 1, 0, { name: src.name, log: src.log.slice(), cwd: src.cwd });
        P.active = i + 1;
        persistTermTabs(P, winIdOfEl(el));
        renderTerminal(el);
      } },
      { sep: true },
      { icon: 'close', label: 'Close tab', action: () => el.querySelector(`[data-tx="${i}"]`)?.click() },
    ]);
  });
  el.querySelectorAll('[data-tx]').forEach(x => x.onclick = e => {
    e.stopPropagation();
    const i = +x.dataset.tx;
    P.tabs.splice(i, 1);
    if (!P.tabs.length) {   // đóng tab cuối = đóng cửa sổ (Windows Terminal)
      P.tabs = null;
      uiSet('termTabs2', null);
      windows.get(winOfApp('terminal'))?.el.querySelector('[data-c="x"]').click();
      return;
    }
    if (P.active >= P.tabs.length) P.active = P.tabs.length - 1;
    persistTermTabs(P, winIdOfEl(el)); renderTerminal(el);
  });
  el.querySelector('#wtNew').onclick = () => {
    P.tabs.push({ name: 'Windows PowerShell', log: ['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', ''], cwd: 'C:/Users/user' });
    P.active = P.tabs.length - 1;
    persistTermTabs(P, winIdOfEl(el)); renderTerminal(el);
  };
  // session hook cho lệnh `title`
  sess.setTitle = t => { tab.name = t; persistTermTabs(P, winIdOfEl(el)); renderTerminal(el); };
  // ═══ ADR-13b COMPLETION ENGINE: token đầu = command/app; token sau = path ĐA CẤP ═══
  let tabCands = null, tabIdx = 0, tabPrefixLen = 0, tabLastVal = null;
  input.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); input.value = ''; tabCands = null; return; }   // PSReadLine
    if (e.key === 'Tab') {
      e.preventDefault();
      // ADR-13b: input bị sửa từ lần completion trước (kể cả paste) → recompute
      if (tabLastVal !== null && input.value !== tabLastVal) tabCands = null;
      if (!tabCands) {
        const val = input.value;
        const sp = val.lastIndexOf(' ');
        const token = val.slice(sp + 1);
        if (!token) return;
        const isFirstToken = sp < 0;
        if (isFirstToken) {
          // command names (bảng thật) + app id/exe từ registry
          const q = token.toLowerCase();
          const apps = Object.entries(APPS).flatMap(([id, a]) => [id, a.exe.toLowerCase()]);
          tabCands = [...new Set([...PS_COMMANDS, ...apps])].filter(x => x.startsWith(q)).sort();
          tabPrefixLen = 0;
        } else {
          // path completion đa cấp: tách dirname/basename theo \ hoặc /
          const norm = token.replace(/\//g, '\\');
          const cut = norm.lastIndexOf('\\');
          const dirPart = cut >= 0 ? norm.slice(0, cut) : '';
          const basePart = norm.slice(cut + 1).toLowerCase();
          const parentCanon = dirPart ? psResolvePath(sess, dirPart) : sess.cwd;
          const listing = parentCanon ? fsList(store.get().fs, parentCanon) : [];
          tabCands = listing
            .filter(f => f.name.toLowerCase().startsWith(basePart))
            .map(f => {
              const full = (dirPart ? dirPart + '\\' : '') + f.name;
              return full.includes(' ') ? `"${full}"` : full;
            });
          tabPrefixLen = sp + 1;
        }
        tabIdx = 0;
      } else tabIdx = (tabIdx + 1) % Math.max(1, tabCands.length);
      if (tabCands.length) { input.value = input.value.slice(0, tabPrefixLen) + tabCands[tabIdx]; tabLastVal = input.value; }
      return;
    }
    tabCands = null; tabLastVal = null;
    // Ctrl+L = clear (WT); Ctrl+C = copy nếu có selection, không thì ^C
    if (e.ctrlKey && e.key === 'l') { e.preventDefault(); tab.log = []; draw(); persistTermTabs(P, winIdOfEl(el)); return; }
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
      const selTxt = getSelection().toString();
      if (selTxt) { navigator.clipboard?.writeText(selTxt).catch(() => {}); return; }
      e.preventDefault();
      tab.log.push(promptStr() + input.value + '^C');
      input.value = ''; draw(); persistTermTabs(P, winIdOfEl(el));
      return;
    }
    if (e.ctrlKey && e.shiftKey && (e.key === 't' || e.key === 'T')) { e.preventDefault(); el.querySelector('#wtNew').click(); return; }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (termHist.length) {
        termHistIdx = termHistIdx < 0 ? termHist.length - 1 : Math.max(0, termHistIdx - 1);
        input.value = termHist[termHistIdx];
        setTimeout(() => input.setSelectionRange(input.value.length, input.value.length), 0);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (termHistIdx >= 0) {
        termHistIdx++;
        if (termHistIdx >= termHist.length) { termHistIdx = -1; input.value = ''; }
        else input.value = termHist[termHistIdx];
      }
      return;
    }
    if (e.key !== 'Enter') { if (e.key.length === 1) audio.keyTap(); return; }
    const cmd = input.value.trim(); input.value = '';
    tab.log.push(promptStr() + cmd);
    if (cmd) {
      psRunPipeline(cmd, { push: (...l) => tab.log.push(...l), clear: () => { tab.log = []; } }, sess);   // ADR-54
      if (termHist[termHist.length - 1] !== cmd) termHist.push(cmd);
    }
    termHistIdx = -1;
    tab.log.push('');
    draw();
    persistTermTabs(P, winIdOfEl(el));
  };
}

// ---------------- File Explorer ----------------
// ---------------- WIN11 CONTEXT MENU + CLIPBOARD (state-driven) ----------------
let clipboard = null;            // { files:[], cut: bool, fromDir }
let renaming = null;             // tên file đang rename inline

// ═══ ADR-19: CLIPBOARD SERVICE — clipHistory là source of truth duy nhất ═══
// [{id, kind:'text'|'files', label, data, t, pinned}] cap 25; dedupe CONSECUTIVE-only;
// eviction bỏ qua pinned; persist 'clipHistory2' (files = metadata, không dead-item);
// clipPush giữ SIGNATURE — mọi call-site (Notepad/Explorer/Edge/Calculator) không đổi.
let clipHistory = [];
let clipSeq = 1;
let _clipHydrated = false;
const CLIP_CAP = 25;
function clipHydrate() {
  if (_clipHydrated) return; _clipHydrated = true;
  const v2 = uiGet('clipHistory2', null);
  if (v2) { clipHistory = v2; return; }
  // migration từ format cũ 'clipHistory' [{kind,label,data,t}] → thêm id/pinned
  const old = uiGet('clipHistory', null) || [];
  clipHistory = old.filter(x => x.kind === 'text' || x.label).map(x => ({
    id: 'cl' + (clipSeq++), kind: x.kind, label: x.label,
    data: x.kind === 'text' ? x.data : null, t: x.t || Date.now(), pinned: false }));
  if (clipHistory.length) clipPersist();
}
function clipPersist() {
  uiSet('clipHistory2', clipHistory.map(x => ({
    ...x,
    // files: chỉ metadata {name,type} — nội dung lấy lại từ fs khi paste
    data: x.kind === 'text' ? x.data : (x.data ? x.data.map(f => ({ name: f.name, type: f.type, dir: f.__dir || f.dir })) : null),
  })));
}
// ═══ cửa DUY NHẤT ghi vào history ═══
function clipPush(kind, label, data) {
  clipHydrate();
  if (kind === 'text' && clipboard) {
    clipboard = null;
    refreshFilesWin();
  }
  const head = clipHistory[0];
  const sameData = kind === 'text' ? head?.data === data
    : head?.kind === 'files' && head.data?.length === data?.length &&
      data.every((file, i) => file.name === head.data[i].name && file.__dir === (head.data[i].__dir || head.data[i].dir));
  if (head && head.kind === kind && head.label === label && sameData) {
    head.data = data;
    head.t = Date.now();
    clipPersist();
    if (clipHistEl) renderClipFlyout();
    return;
  }
  clipHistory.unshift({ id: 'cl' + Date.now() + '_' + (clipSeq++), kind, label, data, t: Date.now(), pinned: false });
  // eviction: bỏ item UNPINNED cuối cùng (pinned không bị đẩy — Windows)
  while (clipHistory.length > CLIP_CAP) {
    const idx = clipHistory.map(x => x.pinned).lastIndexOf(false);
    if (idx < 0) { clipHistory.pop(); break; }   // toàn pinned (không thể xảy ra với cap 25 hợp lý)
    clipHistory.splice(idx, 1);
  }
  clipPersist();
  if (clipHistEl) renderClipFlyout();
}
function setClipboard(files, cut, fromDir) {
  const snapshots = files.map(f => ({ ...structuredClone(f), __dir: fsCanon(f.__dir || fromDir) }));
  const sources = cut ? snapshots.map(f => fsList(store.get().fs, f.__dir)
    .find(item => f.rbId ? item.rbId === f.rbId : item.name === f.name)) : [];
  clipboard = { files: snapshots, cut, fromDir: fsCanon(fromDir), sources };
  if (!cut) clipPush('files', snapshots.map(f => f.name).join(', '), snapshots);
}
function clipboardHistoryFile(file) {
  const dir = file.__dir || file.dir;
  if (file.content !== undefined || file.children !== undefined) return structuredClone(file);
  const fs = store.get().fs;
  if (dir) {
    const live = fsList(fs, dir).find(item => item.name === file.name && item.type === file.type);
    return live ? { ...structuredClone(live), __dir: dir } : null;
  }
  // Older history entries have only a name. Restore them only when that name is unambiguous.
  const matches = [];
  const visit = (path, children) => {
    for (const item of children) {
      if (item.name === file.name && item.type === file.type) matches.push({ item, dir: path });
      if (item.children && matches.length < 2) visit(path + '/' + item.name, item.children);
      if (matches.length > 1) return;
    }
  };
  for (const root of Object.keys(fs)) {
    if (root !== 'Trash') visit(root, fsList(fs, root));
    if (matches.length > 1) return null;
  }
  return matches.length ? { ...structuredClone(matches[0].item), __dir: matches[0].dir } : null;
}
let clipHistEl = null;
let clipFocusTarget = null;      // textarea/input đang focus khi mở Win+V (paste thẳng)
function closeClipHistory(restoreFocus = false) {
  if (!clipHistEl) return;
  const flyout = clipHistEl;
  const target = clipFocusTarget;
  clipHistEl = clipFocusTarget = null;
  flyout.inert = true;
  flyout.classList.remove('open');
  if (restoreFocus && target?.isConnected) target.focus({ preventScroll: true });
  setTimeout(() => flyout.remove(), 140);
}
function renderClipFlyout() {
  if (!clipHistEl) return;
  clipHydrate();
  // pinned trước, giữ thứ tự thời gian trong mỗi nhóm (Windows)
  const items = [...clipHistory.filter(x => x.pinned), ...clipHistory.filter(x => !x.pinned)];
  const relT = t => clockRelative(t, 'clip');   // ADR-30
  clipHistEl.innerHTML = `
    <div class="clip-head"><span>Clipboard</span>
      ${clipHistory.some(x => !x.pinned) ? '<button class="clip-clear" id="clipClearAll">Clear all</button>' : ''}</div>
    ${items.length ? items.map(x => `
      <div class="clip-item ${x.pinned ? 'pinned' : ''}" data-ci="${x.id}">
        <div class="clip-main" role="button" tabindex="0">
          <span class="clip-txt">${esc(x.label).slice(0, 160)}</span>
          <span class="clip-time">${x.kind === 'files' ? fi('copy', 10) + ' ' : ''}${relT(x.t)}${x.kind === 'files' && x.data?.length === 1 && (x.data[0].__dir || x.data[0].dir) ? ' · ' + esc(x.data[0].__dir || x.data[0].dir) : ''}</span>
        </div>
        <div class="clip-btns">
          <button class="clip-b" data-cpin="${x.id}" title="${x.pinned ? 'Unpin' : 'Pin'}">${fi('pin', 12)}</button>
          <button class="clip-b" data-cdel="${x.id}" title="Delete">${fi('delete', 12)}</button>
        </div>
      </div>`).join('')
    : '<div class="clip-empty">Nothing here yet. Copy something to see it in your clipboard history.</div>'}`;
  // ═══ PASTE ROUTING: click item → clipboard + recency + paste thẳng vào caret nếu có target ═══
  clipHistEl.querySelectorAll('.clip-item').forEach(it => it.onclick = e => {
    if (e.target.closest('.clip-b')) return;
    const h = clipHistory.find(x => x.id === it.dataset.ci);
    if (!h) return;
    audio.click();
    // recency: item được paste đưa lên ĐẦU (Windows)
    clipHistory = [h, ...clipHistory.filter(x => x.id !== h.id)];
    h.t = Date.now();
    clipPersist();
    if (h.kind === 'files') {
      const files = (h.data || []).map(clipboardHistoryFile).filter(Boolean);
      if (files.length) {
        clipboard = { files, cut: false, fromDir: files[0].__dir, sources: [] };
        refreshFilesWin(); renderShell();
      } else showToast({ title: 'Clipboard', body: 'The original items are no longer available.' });
    } else {
      clipboard = null;
      navigator.clipboard?.writeText(h.data).catch(() => {});
      // Win+V paste thẳng vào ô đang focus (Windows behavior)
      const ta = clipFocusTarget;
      const editor = ta?.isConnected && ta.closest('.cm-editor') && CM?.EditorView.findFromDOM(ta);
      if (editor) {
        editor.dispatch(editor.state.replaceSelection(h.data));
        editor.focus();
      } else if (ta?.isConnected && (ta instanceof HTMLTextAreaElement || ta instanceof HTMLInputElement) &&
          ta.selectionStart !== null && !ta.readOnly && !ta.disabled) {
        ta.focus();
        ta.setRangeText(h.data, ta.selectionStart ?? ta.value.length, ta.selectionEnd ?? ta.value.length, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    closeClipHistory(true);
  });
  clipHistEl.querySelectorAll('.clip-main').forEach(item => item.onkeydown = e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.click(); }
  });
  clipHistEl.querySelectorAll('[data-cpin]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    const h = clipHistory.find(x => x.id === b.dataset.cpin);
    if (h) { h.pinned = !h.pinned; clipPersist(); renderClipFlyout(); }
  });
  clipHistEl.querySelectorAll('[data-cdel]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    clipHistory = clipHistory.filter(x => x.id !== b.dataset.cdel);
    clipPersist(); renderClipFlyout();
  });
  const ca = clipHistEl.querySelector('#clipClearAll');
  if (ca) ca.onclick = e => {
    e.stopPropagation(); audio.click();
    clipHistory = clipHistory.filter(x => x.pinned);   // Clear all GIỮ pinned (Windows)
    clipPersist(); renderClipFlyout();
  };
}
function toggleClipHistory() {
  if (clipHistEl) { closeClipHistory(true); return; }
  closeCtxMenu();
  clipHydrate();
  clipFocusTarget = document.activeElement;   // nhớ ô đang focus để paste thẳng
  const fly = document.createElement('div');
  fly.className = 'clip-flyout';
  document.getElementById('screenEl').appendChild(fly);
  fly.style.right = '12px'; fly.style.bottom = '56px';
  clipHistEl = fly;
  renderClipFlyout();
  fly.querySelector('.clip-main')?.focus({ preventScroll: true });
  requestAnimationFrame(() => fly.classList.add('open'));
}


﻿// ============================================================
// MENU ENGINE + CONTEXT MENU (ADR-33) — part of explorer section
// ============================================================
// ═══════════════ ADR-33: MENU ENGINE — ACCELERATOR KEYS (DEP-3) ═══════════════
// Windows: gõ một chữ cái trong menu đang mở sẽ nhảy tới item bắt đầu bằng chữ đó.
// Một item duy nhất khớp ⇒ KÍCH HOẠT luôn; nhiều item khớp ⇒ chỉ chuyển focus và
// xoay vòng giữa các item đó (đúng hành vi USER32 của Windows).
// buildMenu là engine dùng chung MỌI surface (desktop/explorer/taskbar/notepad/
// jump list/Start) nên accelerator gắn ở ĐÂY = mọi menu có ngay, không fork.
//
// Label có thể chứa HTML (vd. '<b …>Recent</b>') ⇒ lấy chữ cái qua textContent,
// không regex trên chuỗi thô.



// ═══ ADR-7: FILE ASSOCIATION REGISTRY — CỬA DUY NHẤT ext → {typeName, opensWith, appId} ═══
// type names theo ext (thuộc filesystem/shell semantics, không phải app metadata)
   // ADR-36
// ADR-9: association resolve qua REGISTRY (exts) — không hardcode app/tên app ở đây

// mở file bằng app — LAUNCHER duy nhất là registry openFile (ADR-9)



﻿// ============================================================
// SHELL DRAG & DROP SERVICE (ADR-55) — part of explorer section
// ============================================================
// ═══════════════ ADR-55: SHELL DRAG & DROP SERVICE ═══════════════
// Trước ADR-55: payload 'application/x-fs-drag' CHỈ Explorer/Desktop hiểu ⇒ kéo file thả
// vào cửa sổ app hay nút taskbar KHÔNG làm gì. Đây là hạ tầng dùng chung: một service
// đăng ký drop-target, mọi surface (WM window · taskbar · app body) chỉ khai báo là nhận.
//
// Đọc payload qua MỘT cửa (ddPayload) và mở file qua ĐÚNG registry ADR-9/ADR-21 —
// không app nào tự phân giải "mở bằng gì".

// ═══ KÉO FILE THẬT TỪ MÁY HOST VÀO MÁY ẢO ═══
// Đọc bằng FileReader NGAY TRONG TRÌNH DUYỆT — không upload đi đâu, không đụng file gốc.
// Ảnh giữ nguyên data-URI (Photos/hình nền hiển thị được), còn lại đọc thành text.
// Nội dung nhị phân không đọc được thành text thì lưu mô tả + size thật để Explorer hiện đúng.



// Nhập danh sách File của host vào MỘT thư mục ảo. Trả về tên đã lưu (đã chống trùng).



// {names,fromDir} → [{f, dir}] các entry còn tồn tại thật trong fs

// mở danh sách entry bằng app chỉ định (hoặc app mặc định theo ADR-21 nếu appId rỗng)

// đăng ký MỘT drop-target. accept(e)->bool quyết định có nhận không; onDrop(entries,e).



// Gỡ cài đặt ứng dụng: đóng cửa sổ đang chạy, bỏ ghim Start/taskbar, ẩn khỏi mọi surface.
// Nguồn duy nhất 'appsUninstalled' (persist) — appInstalled() là cửa đọc của mọi surface.






// Folder Options (Explorer > … > Options) — mọi tuỳ chọn đều GHI vào state thật đang dùng.

// Favorites cho FILE (Windows 11 Explorer Home > Favorites). Nguồn duy nhất 'fileFavs', persist.




// ADR-7: pin/unpin Quick access (nguồn duy nhất qaPins, persist)




﻿// ============================================================
// RECYCLE BIN SERVICE (ADR-20) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-20: RECYCLE BIN — SOURCE OF TRUTH ═══════════════
// Entry model: { ...item, rbId, origin, delTime }. MỌI đường vào/ra fs.Trash.children
// đi qua rbDelete / rbRestore / rbPurge / rbEmpty (invariant 1 của ADR-20).
const RB_DEFAULTS = { maxMB: 8192, dontMove: false, confirmDelete: false };
let rbSeq = 0;
function rbSettingsGet() { return { ...RB_DEFAULTS, ...(uiGet('rbSettings', null) || {}) }; }
function rbSettingsSet(p) { uiSet('rbSettings', { ...rbSettingsGet(), ...p }); }
function rbGenId() { return 'rb' + Date.now().toString(36) + '_' + (rbSeq++) + Math.random().toString(36).slice(2, 6); }
function rbSize(f) {
  if (f.type === 'folder') return (f.children || []).reduce((n, c) => n + rbSize(c), 0);
  return (f.content || '').length;
}
// migration P3: entry format cũ ({...item, origin}) thiếu rbId/delTime → stamp một lần
let _rbHydrated = false;
function rbHydrate() {
  if (_rbHydrated) return; _rbHydrated = true;
  rbStampMissing();
}
function rbStampMissing() {
  if (!dirList('Trash').some(x => !x.rbId || !x.delTime || !x.origin)) return;
  store.set(st => {
    for (const e of st.fs.Trash.children) {
      if (!e.rbId) e.rbId = rbGenId();
      if (!e.delTime) e.delTime = fileMTime(e);
      if (!e.origin) e.origin = 'Documents';
    }
  });
}
// ── rbDelete(ents, {permanent, silent}) — CỬA DUY NHẤT đưa item vào bin/xóa vĩnh viễn.
// ents=[{name,dir}]. permanent: Shift+Del. silent: app-internal (Photos/VS Code) — không dialog.
// Windows: plain delete KHÔNG confirm (trừ khi bật confirmDelete); permanent LUÔN confirm;
// dontMove → mọi delete thành permanent; item > capacity → "too big to recycle".
async function rbDelete(ents, { permanent = false, silent = false } = {}) {
  const s0 = store.get().fs;
  const found = [];
  for (const en of ents) {
    const f = fsList(s0, en.dir).find(x => x.name === en.name);
    if (f) found.push({ en, f });
  }
  if (!found.length) return false;
  const set = rbSettingsGet();
  const capB = set.maxMB * 1048576;
  let perm = permanent || set.dontMove;
  const one = found.length === 1;
  const oneTitle = one
    ? (found[0].f.shortcut ? 'Delete Shortcut' : found[0].f.type === 'folder' ? 'Delete Folder' : 'Delete File')
    : 'Delete Multiple Items';
  if (!perm && found.some(x => rbSize(x.f) > capB)) {
    const ok = await w11Dialog({ title: oneTitle, icon: 'delete',
      body: `${one ? `"<b>${esc(found[0].f.name)}</b>" is` : 'One or more of these items are'} too big to recycle.<br>Do you want to permanently delete ${one ? 'it' : 'them'}?`,
      buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
    if (ok !== 'yes') return false;
    perm = true;
  } else if (perm && !silent) {
    const ok = await w11Dialog({ title: oneTitle, icon: 'delete',
      body: `Are you sure you want to permanently delete ${one ? `"<b>${esc(found[0].f.name)}</b>"` : 'these ' + found.length + ' items'}?`,
      buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
    if (ok !== 'yes') return false;
  } else if (!perm && !silent && set.confirmDelete) {
    const ok = await w11Dialog({ title: oneTitle, icon: 'delete',
      body: `Are you sure you want to move ${one ? `"<b>${esc(found[0].f.name)}</b>"` : 'these ' + found.length + ' items'} to the Recycle Bin?`,
      buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
    if (ok !== 'yes') return false;
  }
  audio.click();
  const rbIds = [], items = [];
  store.set(st => {
    for (const { en, f } of found) withDir(st, en.dir, ch => {
      const i = ch.indexOf(f);
      if (i < 0) return;
      const [item] = ch.splice(i, 1);
      if (!perm) {
        const id = rbGenId();
        item.rbId = id;
        item.origin = fsCanon(en.dir);
        item.delTime = Date.now();
        st.fs.Trash.children.push(item);
        rbIds.push(id); items.push({ name: item.name, dir: fsCanon(en.dir) });
      }
    });
    // capacity: purge OLDEST theo delTime tới khi tổng <= cap (Windows FIFO)
    const tc = st.fs.Trash.children;
    let total = tc.reduce((n, f) => n + rbSize(f), 0);
    while (total > capB && tc.length) {
      let oi = 0;
      for (let k = 1; k < tc.length; k++) if ((tc[k].delTime || 0) < (tc[oi].delTime || 0)) oi = k;
      total -= rbSize(tc[oi]); tc.splice(oi, 1);
    }
  });
  if (rbIds.length) pushUndo({ type: 'delete', rbIds, items });
  return true;
}
// ── rbRestore(rbIds, destOverride?) — origin mất → dialog recreate (mkdir -p);
// collision ở đích → Replace/Skip/KeepBoth ("name (2).ext"); strip metadata khi rời bin.
// destOverride = drag/cut khỏi bin (Windows: kéo ra folder = restore tới đó).
async function rbRestore(rbIds, destOverride = null) {
  rbIds = (rbIds || []).filter(Boolean);
  if (!rbIds.length) return false;
  const tc0 = dirList('Trash');
  const jobs = rbIds.map(id => tc0.find(x => x.rbId === id)).filter(Boolean)
    .map(e => ({ e, dest: fsCanon(destOverride || e.origin || 'Documents') || 'Documents' }));
  if (!jobs.length) return false;
  const missing = [...new Set(jobs.filter(j => !fsResolve(store.get().fs, j.dest)).map(j => j.dest))];
  const recreate = new Set();
  for (const d of missing) {
    const ok = await w11Dialog({ title: 'Restore', icon: 'restore',
      body: `The folder "<b>${esc(fsDisplayPath(d))}</b>" does not exist anymore.<br>Do you want to create it? If you choose Yes, the item will be restored to the new folder.`,
      buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
    if (ok === 'yes') recreate.add(d);
  }
  const live = jobs.filter(j => recreate.has(j.dest) || fsResolve(store.get().fs, j.dest));
  if (!live.length) return false;
  const collisions = live.filter(j => fsList(store.get().fs, j.dest).some(x => x.name === j.e.name));
  let mode = 'keepboth';
  if (collisions.length) {
    mode = await w11Dialog({
      title: `${collisions.length === 1 ? '1 item' : collisions.length + ' items'} with the same name`,
      icon: 'restore',
      body: `The destination already has ${collisions.length === 1
          ? `a file named "<b>${esc(collisions[0].e.name)}</b>"` : `<b>${collisions.length}</b> files with the same names`}.
        <div class="conflict-opt" data-pick="replace">${fi('refresh', 15)} <b>Replace the file${collisions.length > 1 ? 's' : ''} in the destination</b></div>
        <div class="conflict-opt" data-pick="skip">${fi('close', 15)} <b>Skip ${collisions.length > 1 ? 'these files' : 'this file'}</b></div>
        <div class="conflict-opt" data-pick="keepboth">${fi('copy', 15)} <b>Let me keep both</b></div>`,
      buttons: [{ label: 'Cancel', value: 'cancel' }],
    });
    if (mode === undefined || mode === 'cancel') return false;
  }
  audio.click();
  store.set(st => {
    for (const d of recreate) rbMkdirs(st, d);
    const tc = st.fs.Trash.children;
    for (const j of live) {
      const i = tc.findIndex(x => x.rbId === j.e.rbId);
      if (i < 0) continue;
      const dn = fsResolve(st.fs, j.dest);
      if (!dn) continue;
      const clash = dn.children.some(x => x.name === tc[i].name);
      if (clash && mode === 'skip') continue;
      const [item] = tc.splice(i, 1);
      delete item.rbId; delete item.origin; delete item.delTime;
      if (clash && mode === 'replace') {
        const k = dn.children.findIndex(x => x.name === item.name);
        dn.children.splice(k, 1);
      } else if (clash) item.name = rbUniqueName(dn.children, item.name);
      dn.children.push(item);
    }
  });
  return true;
}
function rbMkdirs(st, path) {
  const parts = fsCanon(path).split('/');
  let acc = parts[0];
  if (!fsResolve(st.fs, acc)) return;   // root biến mất (không xảy ra với root chuẩn) → thôi
  for (const p of parts.slice(1)) {
    const node = fsResolve(st.fs, acc);
    if (!node.children.some(x => x.name === p && x.type === 'folder'))
      node.children.push({ name: p, type: 'folder', children: [], mtime: Date.now() });
    acc += '/' + p;
  }
}
function rbUniqueName(ch, name) {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  let i = 2, cand = `${stem} (2)${ext}`;
  while (ch.some(x => x.name === cand)) cand = `${stem} (${++i})${ext}`;
  return cand;
}
function rbRestoreAll() { return rbRestore(dirList('Trash').map(x => x.rbId)); }
// ── rbPurge — Delete TRONG bin = xóa vĩnh viễn, LUÔN confirm (Windows)
async function rbPurge(rbIds, { confirm = true } = {}) {
  rbIds = (rbIds || []).filter(Boolean);
  const list = dirList('Trash').filter(x => rbIds.includes(x.rbId));
  if (!list.length) return false;
  if (confirm) {
    const one = list.length === 1;
    const ok = await w11Dialog({ title: one ? (list[0].type === 'folder' ? 'Delete Folder' : 'Delete File') : 'Delete Multiple Items', icon: 'delete',
      body: `Are you sure you want to permanently delete ${one ? `"<b>${esc(list[0].name)}</b>"` : 'these ' + list.length + ' items'}?`,
      buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
    if (ok !== 'yes') return false;
  }
  audio.click();
  store.set(st => { st.fs.Trash.children = st.fs.Trash.children.filter(x => !rbIds.includes(x.rbId)); });
  return true;
}
async function rbEmpty() {
  const n = dirList('Trash').length;
  if (!n) return false;
  const ok = await w11Dialog({ title: n === 1 ? 'Delete File' : 'Delete Multiple Items', icon: 'delete',
    body: `Are you sure you want to permanently delete ${n === 1 ? 'this 1 item' : 'these ' + n + ' items'}?`,
    buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
  if (ok !== 'yes') return false;
  audio.click();
  store.set(st => { st.fs.Trash.children = []; });
  return true;
}
// ── Recycle Bin Properties (dialog settings thật của Windows, không phải folder-props)
function rbShowProperties() {
  document.querySelector('.props-dlg')?.remove();
  const set = rbSettingsGet();
  const n = dirList('Trash').length;
  const dC = driveInfo(store.get().fs, 'C');
  const fmtGB = fmtBytes;
  const dlg = document.createElement('div');
  dlg.className = 'props-dlg';
  dlg.innerHTML = `
    <div class="props-title"><span>Recycle Bin Properties</span>
      <button class="cap close" title="Close">${fi('close', 14)}</button></div>
    <div class="props-tabs"><span class="sel">General</span></div>
    <div class="props-body">
      <div class="props-row props-head">${fc(n ? 'recycleFull' : 'recycleEmpty', 30)}
        <input class="props-name" value="Recycle Bin" readonly></div>
      <div class="props-sep"></div>
      <div class="props-row"><span>Recycle Bin Location:</span><b>Local Disk (C:)</b></div>
      <div class="props-row"><span>Space Available:</span><b>${fmtGB(dC.free)}</b></div>
      <div class="props-sep"></div>
      <div class="rb-set">
        <b>Settings for selected location</b>
        <label class="rb-opt"><input type="radio" name="rbMode" value="custom" ${set.dontMove ? '' : 'checked'}>
          <span>Custom size:</span></label>
        <label class="rb-sub">Maximum size (MB): <input id="rbMax" type="text" value="${set.maxMB}" ${set.dontMove ? 'disabled' : ''}></label>
        <label class="rb-opt"><input type="radio" name="rbMode" value="dontmove" ${set.dontMove ? 'checked' : ''}>
          <span>Don't move files to the Recycle Bin. Remove files immediately when deleted.</span></label>
        <label class="rb-opt rb-conf"><input id="rbConf" type="checkbox" ${set.confirmDelete ? 'checked' : ''}>
          <span>Display delete confirmation dialog</span></label>
      </div>
    </div>
    <div class="props-foot">
      <button class="props-btn primary" data-a="ok">OK</button>
      <button class="props-btn" data-a="cancel">Cancel</button>
      <button class="props-btn" data-a="apply" disabled>Apply</button>
    </div>`;
  document.getElementById('screenEl').appendChild(dlg);
  requestAnimationFrame(() => dlg.classList.add('open'));
  const closeDlg = () => { dlg.classList.remove('open'); setTimeout(() => dlg.remove(), 140); };
  const applyBtn = dlg.querySelector('[data-a="apply"]');
  const maxIn = dlg.querySelector('#rbMax');
  const dirty = () => { applyBtn.disabled = false; };
  dlg.querySelectorAll('input[name="rbMode"]').forEach(r => r.onchange = () => {
    maxIn.disabled = dlg.querySelector('input[name="rbMode"]:checked').value === 'dontmove';
    dirty();
  });
  maxIn.oninput = dirty;
  maxIn.onkeydown = e => e.stopPropagation();
  dlg.querySelector('#rbConf').onchange = dirty;
  const commit = () => {
    const mv = parseInt(maxIn.value, 10);
    rbSettingsSet({
      dontMove: dlg.querySelector('input[name="rbMode"]:checked').value === 'dontmove',
      maxMB: Number.isFinite(mv) && mv > 0 ? mv : rbSettingsGet().maxMB,
      confirmDelete: dlg.querySelector('#rbConf').checked,
    });
    applyBtn.disabled = true;
  };
  dlg.querySelector('.cap.close').onclick = closeDlg;
  dlg.querySelector('[data-a="ok"]').onclick = () => { commit(); closeDlg(); };
  dlg.querySelector('[data-a="cancel"]').onclick = closeDlg;
  applyBtn.onclick = commit;
}
// ── Properties của ITEM trong bin (Windows: General có Origin + Deleted + nút Restore)
function rbItemProps(f) {
  document.querySelector('.props-dlg')?.remove();
  const isFolder = f.type === 'folder';
  const bytes = rbSize(f);
  const sizeStr = isFolder ? (f.children || []).length + ' item(s)'
    : (bytes >= 1048576 ? fmtBytes(bytes) : Math.max(1, Math.ceil(bytes / 1024)) + ' KB')
      + ' (' + bytes.toLocaleString() + ' bytes)';
  const fmtDT = t => { const d = new Date(t || Date.now());
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
  const dlg = document.createElement('div');
  dlg.className = 'props-dlg';
  dlg.innerHTML = `
    <div class="props-title"><span>${esc(f.name)} Properties</span>
      <button class="cap close" title="Close">${fi('close', 14)}</button></div>
    <div class="props-tabs"><span class="sel">General</span><span class="dis">Security</span><span class="dis">Details</span></div>
    <div class="props-body">
      <div class="props-row props-head">${isFolder ? fc('folder', 30) : ffile(f.name, 30)}
        <input class="props-name" value="${esc(f.name)}" readonly></div>
      <div class="props-sep"></div>
      <div class="props-row"><span>Type of file:</span><b>${isFolder ? 'File folder' : fileAssoc(f.name).typeName}</b></div>
      <div class="props-sep"></div>
      <div class="props-row"><span>Origin:</span><b>${esc(fsDisplayPath(f.origin || 'Documents'))}</b></div>
      <div class="props-row"><span>Size:</span><b>${sizeStr}</b></div>
      <div class="props-sep"></div>
      <div class="props-row"><span>Deleted:</span><b>${fmtDT(f.delTime)}</b></div>
      <div class="props-row"><span>Modified:</span><b>${fmtDT(fileMTime(f))}</b></div>
    </div>
    <div class="props-foot">
      <button class="props-btn" data-a="restore">Restore</button>
      <button class="props-btn primary" data-a="ok">OK</button>
      <button class="props-btn" data-a="cancel">Cancel</button>
    </div>`;
  document.getElementById('screenEl').appendChild(dlg);
  requestAnimationFrame(() => dlg.classList.add('open'));
  const closeDlg = () => { dlg.classList.remove('open'); setTimeout(() => dlg.remove(), 140); };
  dlg.querySelector('.cap.close').onclick = closeDlg;
  dlg.querySelector('[data-a="ok"]').onclick = closeDlg;
  dlg.querySelector('[data-a="cancel"]').onclick = closeDlg;
  dlg.querySelector('[data-a="restore"]').onclick = () => { closeDlg(); rbRestore([f.rbId]); };
}
function expEntryKey(f) {
  if (f.rbId) return f.rbId;
  return f.__dir ? f.__dir + '/' + f.name : f.name;
}
function fileCtxItems(f, dir) {
  const isTrash = dir === 'Trash';
  const isFolder = f.type === 'folder';
  const doCut = () => { setClipboard([structuredClone(f)], true, dir); refreshFilesWin(); };
  const doCopy = () => { setClipboard([f], false, dir); refreshFilesWin(); };
  const doRename = () => { renaming = expEntryKey(f); refreshFilesWin(); };
  // ADR-20: mọi delete qua rb pipeline (trong bin = purge có confirm, ngoài = recycle)
  const doDelete = () => { isTrash ? rbPurge([f.rbId]) : rbDelete([{ name: f.name, dir }]); };
  const doOpen = () => openEntry(f, dir);
  if (isTrash) return [
    { icon: 'restore', label: 'Restore', action: () => rbRestore([f.rbId]) },
    { sep: true },
    { icon: 'cut', label: 'Cut', shortcut: 'Ctrl+X', action: doCut },
    { icon: 'delete', label: 'Delete', shortcut: 'Del', action: doDelete },
    { sep: true },
    { icon: 'info', label: 'Properties', shortcut: 'Alt+Enter', action: () => rbItemProps(f) },
  ];
  // This PC / Recycle Bin: shortcut hệ thống — Windows không cho cắt/đổi tên/xoá
  const sysLock = !!f.system;
  return [
    { iconrow: [
        { icon: 'cut', tip: 'Cut (Ctrl+X)', disabled: sysLock, action: doCut },
        { icon: 'copy', tip: 'Copy (Ctrl+C)', action: doCopy },
        { icon: 'rename', tip: 'Rename (F2)', disabled: sysLock, action: doRename },
        { icon: 'share', tip: 'Share', action: () => {
            // Share = đưa nội dung (file text) hoặc đường dẫn vào Clipboard Service (ADR-19),
            // đúng kết quả người dùng mong đợi: dán được ngay vào Notepad/Terminal.
            const full = fsDisplayPath(f.__dir || dir) + '\\' + f.name;
            const isText = f.type !== 'folder' && /\.(txt|md|log|json|js|css|html|ini|csv)$/i.test(f.name);
            const payload = isText ? String(f.content || '') : full;
            clipPush('text', isText ? `${f.name} — shared text` : full, payload);
            navigator.clipboard?.writeText(payload).catch(() => {});
            store.set(st => {
              st.notifications.unshift({ icon: '🔗', title: 'Share',
                body: `${f.name} copied to clipboard.`, t: Date.now() });
              if (st.notifications.length > 6) st.notifications.pop();
            });
          } },
        { icon: 'delete', tip: 'Delete (Del)', disabled: sysLock, action: doDelete },
      ] },
    { sep: true },
    { icon: 'open', label: 'Open', shortcut: 'Enter', action: doOpen },
    ...(isFolder ? [] : [
    { icon: 'openwith', label: 'Open with', submenu: [
        // ADR-9/21: danh sách từ appsForFile (default đứng đầu), label = name
        ...appsForFile(f.name).map(id => ({ icon: 'openwith', label: APPS[id].name,
          action: () => openWithApp(id, f, dir) })),
        { sep: true },
        // ADR-21: Win11 "Choose another app" → chooser Always/Just once
        { icon: 'openwith', label: 'Choose another app', action: () => {
            chooseAppDialog(f.name, { mode: 'open' }).then(res => {
              if (!res) return;
              if (res.always) setDefaultApp(extOf21(f.name), res.app);
              openWithApp(res.app, f, dir);
            });
          } },
      ] }]),
    { sep: true },
    ...(isFolder && fsWritable(dir) ? [{ icon: 'pin', label: qaPins.includes(fsCanon(dir + '/' + f.name)) ? 'Unpin from Quick access' : 'Pin to Quick access',
      action: () => qaTogglePin(dir + '/' + f.name) }] : []),
    // In file văn bản/ảnh thẳng từ Explorer qua Print Service (ADR-36)
    ...(!isFolder && /\.(txt|md|log|json|js|css|html|ini|csv)$/i.test(f.name) ? [{
      icon: 'file', label: 'Print', action: () => prtPrintDialog({
        title: f.name, text: String(f.content || ''), dir: f.__dir || dir }) }] : []),
    // ADR-23: ảnh → Set as desktop background (Win11) — seam persSetPicture
    ...(PH_IMG_RE.test(f.name) ? [{ icon: 'personalize', label: 'Set as desktop background',
      submenu: PERS_FITS.map(ft => ({ label: ft[1], check: persGet().fit === ft[0],
        action: () => persSetPicture(f.__dir || dir, f.name, ft[0]) })) }] : []),
    // ADR-40: Windows cho mở folder sang tab mới
    ...(isFolder ? [{ icon: 'folder', label: 'Open in new tab',
      action: () => expTabNew(f.real ? f.real : (fsCanon(dir) + '/' + f.name)) }] : []),
    ...(isFolder ? [] : [{ icon: 'star',
      label: favHas(f.__dir || dir, f.name) ? 'Remove from Favorites' : 'Add to Favorites',
      action: () => favToggle(f.__dir || dir, f.name) }]),
    // ADR-35: Archive Service — .zip có Extract; mục thường có Compress
    ...(ZIP_RE.test(f.name) && Array.isArray(f.zip) ? [
      { icon: 'zip', label: 'Extract All\u2026', disabled: !fsWritable(dir),
        action: () => zipExtractAllDialog(f, dir) },
      { icon: 'zip', label: 'Extract Here', disabled: !fsWritable(dir),
        action: () => { zipExtractInto(f.zip, dir); } },
    ] : [
      { icon: 'zip', label: 'Compress to ZIP file', disabled: !fsWritable(dir) || f.virtual || f.sys,
        action: () => {
          // nén đúng SELECTION hiện tại nếu đang chọn nhiều (Windows), nếu không thì mục này
          const sel = [...filesSelSet];
          const names = sel.length > 1 && sel.includes(f.name) ? sel : [f.name];
          zipCompress(dir, names);
        } },
    ]),
    { icon: 'copypath', label: 'Copy as path', shortcut: 'Ctrl+Shift+C',
      action: () => { navigator.clipboard?.writeText(`"${fsDisplayPath(dir)}\\${f.name}"`).catch(() => {}); } },
    { sep: true },
    { icon: 'info', label: 'Properties', shortcut: 'Alt+Enter', action: () => showProperties(f, dir) },
    { sep: true },
    { icon: 'more', label: 'Show more options', shortcut: 'Shift+F10', submenu: [
      { icon: 'open', label: 'Open with\u2026', disabled: f.type === 'folder',
        action: () => chooseAppDialog(f.name, { mode: 'open' }).then(res => {
          if (!res) return;
          if (res.always) setDefaultApp(extOf21(f.name), res.app);
          openWithApp(res.app, f, f.__dir || dir);
        }) },
      { icon: 'copypath', label: 'Copy full path (no quotes)',
        action: () => navigator.clipboard?.writeText(`${fsDisplayPath(f.__dir || dir)}\\${f.name}`).catch(() => {}) },
      { icon: 'terminal', label: 'Open in Terminal here',
        action: () => termOpenAt(f.type === 'folder' ? (fsCanon(dir) + '/' + f.name) : dir) },
      { sep: true },
      { icon: 'copy', label: 'Duplicate', disabled: !fsWritable(dir) || f.type === 'folder',
        action: () => fsDuplicate(dir, f.name) },
      { icon: 'file', label: 'Create shortcut', disabled: !fsWritable(dir),
        action: () => fsMakeShortcut(dir, f) },
      { icon: 'link', label: 'Send to', submenu: [
        { icon: 'display', label: 'Desktop (create shortcut)',
          action: () => fsMakeShortcut(dir, f, 'Desktop') },
        { icon: 'folder', label: 'Documents', disabled: fsCanon(dir) === 'Documents',
          action: () => fsCopyInto(dir, f.name, 'Documents') },
        { icon: 'download', label: 'Downloads', disabled: fsCanon(dir) === 'Downloads',
          action: () => fsCopyInto(dir, f.name, 'Downloads') },
      ] },
    ] },
  ];
}
// Chép một mục sang thư mục khác (Send to). Giữ nguyên bản gốc.
function fsCopyInto(srcDir, name, destDir) {
  const src = fsList(store.get().fs, srcDir).find(x => x.name === name);
  if (!src || !fsWritable(destDir)) return;
  const nm = availableFileName(fsList(store.get().fs, destDir), name);
  const result = saveNewEntries(destDir, [{ ...fsCloneEntry(src), name: nm, mtime: clockNow() }]);
  if (!result.saved) {
    reportFileWriteFailure(result, `The copy of ${name} could not be saved. The original is still available.`);
    return false;
  }
  refreshFilesWin();
  renderShell();
  return true;
}
function availableFileName(children, name) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name, n = 2;
  while (children.some(file => file.name === candidate)) candidate = `${base} (${n++})${ext}`;
  return candidate;
}
// Nhân bản file trong CÙNG thư mục (Windows: "name - Copy.ext")
function fsDuplicate(dir, name) {
  const src = fsList(store.get().fs, dir).find(x => x.name === name);
  if (!src || src.type === 'folder') return;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  store.set(st => withDir(st, dir, ch => {
    let n = 0, nm = `${base} - Copy${ext}`;
    while (ch.some(x => x.name === nm)) nm = `${base} - Copy (${++n + 1})${ext}`;
    ch.push({ name: nm, type: 'file', content: src.content || '', mtime: clockNow() });
  }));
  refreshFilesWin();
}
// Tạo shortcut TRỎ THẬT tới mục nguồn (openEntry đã resolve f.shortcut/f.target)
function fsMakeShortcut(dir, f, destDir) {
  const target = fsCanon(dir) + '/' + f.name;
  const dest = destDir || dir;
  store.set(st => withDir(st, dest, ch => {
    let n = 0, nm = `${f.name} - Shortcut`;
    while (ch.some(x => x.name === nm)) nm = `${f.name} - Shortcut (${++n + 1})`;
    ch.push({ name: nm, type: 'file', content: '', shortcut: true, target, mtime: clockNow() });
  }));
  refreshFilesWin();
  renderShell();          // shortcut đặt trên Desktop hiện icon ngay
}
// mở entry: folder → điều hướng; ảnh → Photos; khác → Notepad
function openEntry(f, dir) {
  // ADR-1v2: shortcut → resolve target thật (folder → navigate, file → mở app đúng loại)
  if (f.shortcut && f.target) {
    // shortcut trỏ tới ỨNG DỤNG: 'app:<id>' → mở app, không đụng filesystem
    if (typeof f.target === 'string' && f.target.startsWith('app:')) {
      const aid = f.target.slice(4);
      if (APPS[aid]) { launch(aid); return; }
      w11Dialog({ title: 'Problem with Shortcut', icon: 'link',
        body: `The item '<b>${esc(aid)}</b>' that this shortcut refers to has been changed or moved.`,
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
      return;
    }
    const canon = fsCanon(f.target);
    const node = fsResolve(store.get().fs, canon);
    if (node) { navTo(canon); launch('files'); return; }
    const parent = canon.includes('/') ? canon.slice(0, canon.lastIndexOf('/')) : null;
    const fname = canon.includes('/') ? canon.slice(canon.lastIndexOf('/') + 1) : canon;
    const tf = parent ? fsList(store.get().fs, parent).find(x => x.name === fname) : null;
    if (tf) { openEntry(tf, parent); return; }
    w11Dialog({ title: 'Problem with Shortcut', icon: 'link',
      body: `The item '<b>${esc(fname)}</b>' that this shortcut refers to has been changed or moved.`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  if (f.type === 'folder') {
    // ADR-2: folder ảo trỏ về root thật (C:/Users/user/Documents → Documents)
    const target = f.real ? f.real : (fsCanon(dir) + '/' + f.name);
    // Folder Options: "Open folders in a new tab" — mở tab mới thay vì điều hướng tại chỗ
    if (uiGet('expOpenNewTab', false) && windows.has(winOfApp('files'))) { expTabNew(target); return; }
    navTo(target);
    refreshFilesWin(); return;
  }
  if (f.sys) return;   // file hệ thống ảo (msedge.exe…) không mở được bằng Notepad
  // ADR-35: Windows mở .zip NHƯ MỘT THƯ MỤC (compressed folder) — không mở bằng Notepad.
  // Dựng thư mục ảo tạm để duyệt nội dung, đúng ngữ nghĩa "Compressed Folder" của Explorer.
  // Windows mở MỌI .zip như một compressed folder — kể cả file kéo từ máy thật vào
  // (chưa có danh sách entry ⇒ hiện hộp thoại giải thích, không im lặng không làm gì).
  if (ZIP_RE.test(f.name)) {
    if (Array.isArray(f.zip)) { zipBrowse(f, dir); return; }
    w11Dialog({ title: 'Compressed (zipped) Folder', icon: 'zip',
      body: `<b>${esc(f.name)}</b> was imported from your computer, so its contents were not indexed.<br><br>`
        + `Size: ${esc(fmtBytes(entrySizeOf(f)))}<br>Location: ${esc(fsDisplayPath(dir))}`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  // P7: track recent files (Start > Recommended)
  const rec = uiGet('recentFiles', []).filter(r => !(r.name === f.name && r.dir === dir));
  rec.unshift({ name: f.name, dir, t: Date.now() });
  uiSet('recentFiles', rec.slice(0, 10));
  const assoc = fileAssoc(f.name);
  if (assoc.app) { openWithApp(assoc.app, f, dir); return; }
  // ADR-21: ext không đăng ký → chooser "Always / Just once" (Win11); Always = setDefaultApp
  chooseAppDialog(f.name, { mode: 'open' }).then(res => {
    if (!res) return;
    if (res.always) setDefaultApp(extOf21(f.name), res.app);
    openWithApp(res.app, f, dir);
  });
}
// ═══ PASS3 P1: WIN11 DIALOG chung (confirm/conflict) — không bao giờ dùng alert/confirm ═══
// opts: { title, icon, body(html), input?: {value, select}, buttons: [{label, primary, value}] } → Promise<{value, input}>
// ADR-36: thêm tham số TUỲ CHỌN `onMount(dlgEl)` để dialog có control động (select/number)
// và trả kèm `el` trong kết quả. Hoàn toàn additive — mọi call-site cũ giữ nguyên chữ ký.
function w11Dialog(opts, onMount) {
  return new Promise(resolve => {
    [...dialogCancels].forEach(cancel => cancel());
    const trigger = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'w11dlg-wrap';
    wrap.innerHTML = `
      <div class="w11dlg" role="dialog" aria-modal="true" aria-label="${escT(opts.title)}">
        <div class="w11dlg-title">${opts.icon ? fi(opts.icon, 16) : ''}<span>${esc(opts.title)}</span></div>
        <div class="w11dlg-body">${opts.body}
          ${opts.input ? `<input class="w11dlg-in" value="${esc(opts.input.value || '')}">` : ''}</div>
        <div class="w11dlg-foot">
          ${opts.buttons.map((b, i) => `<button class="props-btn ${b.primary ? 'primary' : ''}" data-v="${i}">${esc(b.label)}</button>`).join('')}
        </div>
      </div>`;
    document.getElementById('screenEl').appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    const inEl = wrap.querySelector('.w11dlg-in');
    const body = wrap.querySelector('.w11dlg-body');
    if (onMount) { try { onMount(body); } catch (e) { console.error('[print] dialog mount failed:', e); } }
    let offEsc = null;                       // ADR-31: gỡ raw handler ở MỌI đường thoát
    const done = v => {
      if (wrap.inert) return;
      wrap.inert = true;
      offEsc?.(); offEsc = null;
      dialogCancels.delete(cancel);          // AUDIT-FIX (bug B)
      wrap.classList.remove('open'); setTimeout(() => wrap.remove(), 140);
      inputSetFocus('desktop', null);
      focusTopWindow();                      // trả quyền cho cửa sổ đang mở (nếu có)
      if (overlay.contains(trigger) && !trigger.closest('[inert],.hidden')) trigger.focus({ preventScroll: true });
      // ADR-36: dialog có onMount cần đọc control động ⇒ trả {value, el}. Không có onMount
      // thì giữ NGUYÊN kiểu trả cũ (string | {value,input}) để không phá call-site đã frozen.
      resolve(opts.input ? { value: v, input: inEl?.value ?? '', el: body }
              : (onMount ? { value: v, el: body } : v));
    };
    // AUDIT-FIX (bug B): power-off phải RESOLVE promise (giá trị an toàn = nút
    // không-primary, tức "No"/"Cancel") — xoá DOM trần sẽ treo promise vĩnh viễn
    // và bỏ sót offEsc.
    const cancel = () => done(opts.buttons.find(b => !b.primary)?.value ?? null);
    dialogCancels.add(cancel);
    wrap.querySelectorAll('[data-v]').forEach(b => b.onclick = () => done(opts.buttons[+b.dataset.v].value));
    wrap.querySelectorAll('[data-pick]').forEach(o => o.onclick = () => done(o.dataset.pick));
    wrap.onclick = e => { if (e.target === wrap) done(opts.buttons.find(b => !b.primary)?.value); };
    // ADR-31 bug 11: trước đây listener chỉ gỡ trong nhánh Escape → đóng bằng NÚT
    // để lại keydown toàn cục vĩnh viễn (đo được: 4 dialog = +4 listener).
    // Giờ dialog là scope 'modal' của input service, gỡ ở MỌI đường thoát.
    offEsc = inputRawKey('modal', e => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;   // ADR-31: Ctrl+Esc ≠ Escape
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      if (e.key === 'Enter' && !e.isComposing && (e.target === inEl || e.target.matches?.('.w11dlg'))) {
        e.preventDefault(); done(opts.buttons.find(b => b.primary)?.value);
      }
    });
    inputSetFocus('modal', null, wrap.querySelector('.w11dlg'));
    const focusables = () => [...wrap.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')]
      .filter(el => el.getClientRects().length);
    wrap.onkeydown = e => {
      if (e.key !== 'Tab') return;
      const controls = focusables();
      const current = controls.indexOf(document.activeElement);
      if (current === -1 || (e.shiftKey ? current === 0 : current === controls.length - 1)) {
        e.preventDefault();
        controls[e.shiftKey ? controls.length - 1 : 0]?.focus();
      }
    };
    const cancelIndex = opts.buttons.findIndex(button => !button.primary);
    (inEl || wrap.querySelector(`[data-v="${cancelIndex}"]`) || focusables()[0])?.focus({ preventScroll: true });
    if (inEl) {
      const dot = inEl.value.lastIndexOf('.');
      if (opts.input.select === 'stem' && dot > 0) inEl.setSelectionRange(0, dot);
      else inEl.select();
    }
  });
}
// tên file hợp lệ theo Windows: cấm \ / : * ? " < > | và tên rỗng
const INVALID_FN = /[\\/:*?"<>|]/;
function validateRename(name) {
  if (!name.trim()) return 'You must type a file name.';
  if (INVALID_FN.test(name)) return 'A file name can\u2019t contain any of the following characters:  \\ / : * ? " < > |';
  return null;
}

// ═══ PROPERTIES DIALOG kiểu Windows (P3) — thay alert() ═══
function showProperties(f, dir) {
  document.querySelector('.props-dlg')?.remove();
  const isFolder = f.type === 'folder';
  const isImg = !isFolder && /\.(png|jpg)$/.test(f.name);
  // ADR-35: .zip lấy size từ nội dung archive thật (entrySizeOf), không phải content rỗng
  const _sz = entrySizeOf(f);
  // Folder: tính TỔNG dung lượng + đếm file/thư mục con đệ quy (đúng hộp Properties của Windows)
  const folderStats = (node) => {
    let bytes = 0, files = 0, folders = 0;
    const walk = (n2) => {
      for (const c of (n2.children || [])) {
        if (c.type === 'folder' || c.children) { folders++; walk(c); }
        else { files++; bytes += entrySizeOf(c); }
      }
    };
    walk(node);
    return { bytes, files, folders };
  };
  const fst = isFolder ? folderStats(f) : null;
  // Windows: "3.34 MB (3.502.231 bytes)" — đơn vị theo cỡ file, không ép về KB
  const propSize = n => (n >= 1048576 ? fmtBytes(n) : Math.max(1, Math.ceil(n / 1024)) + ' KB')
    + ' (' + n.toLocaleString() + ' bytes)';
  const sizeKB = isFolder ? propSize(fst.bytes) : propSize(_sz);
  const mtime = new Date(f.mtime || CLOCK_EPOCH_FALLBACK);
  const dlg = document.createElement('div');
  dlg.className = 'props-dlg';
  dlg.innerHTML = `
    <div class="props-title">
      <span>${esc(f.name)} Properties</span>
      <button class="cap close" title="Close">${fi('close', 14)}</button>
    </div>
    <div class="props-tabs"><span class="sel">General</span><span class="dis">Security</span><span class="dis">Details</span></div>
    <div class="props-body">
      <div class="props-row props-head">${isFolder ? fc('folder', 30) : ffile(f.name, 30)}
        <input class="props-name" value="${esc(f.name)}" readonly></div>
      <div class="props-sep"></div>
      <div class="props-row"><span>Type of file:</span><b>${isFolder ? 'File folder' : fileAssoc(f.name).typeName + ' (' + (f.name.includes('.') ? f.name.slice(f.name.lastIndexOf('.')) : '') + ')'}</b></div>
      ${isFolder ? '' : `<div class="props-row"><span>Opens with:</span><b>${fileAssoc(f.name).opensWith || 'Unknown application'}</b>
        ${f.shortcut || f.sys ? '' : `<button class="tm-btn props-ow" data-owchange>Change</button>`}</div>`}
      <div class="props-sep"></div>
      <div class="props-row"><span>Location:</span><b>${esc(fsDisplayPath(dir))}</b></div>
      <div class="props-row"><span>Size:</span><b>${sizeKB}</b></div>
      ${isFolder
        ? `<div class="props-row"><span>Contains:</span><b>${fst.files} File${fst.files === 1 ? '' : 's'}, ${fst.folders} Folder${fst.folders === 1 ? '' : 's'}</b></div>`
        : `<div class="props-row"><span>Size on disk:</span><b>${propSize(Math.max(4096, Math.ceil(_sz / 4096) * 4096))}</b></div>`}
      <div class="props-sep"></div>
      <div class="props-row"><span>Modified:</span><b>${mtime.toLocaleDateString()} ${mtime.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</b></div>
      <div class="props-row"><span>Attributes:</span><label><input type="checkbox" disabled> Read-only</label>
        <label><input type="checkbox" disabled> Hidden</label></div>
    </div>
    <div class="props-foot">
      <button class="props-btn primary" data-ok>OK</button>
      <button class="props-btn" data-ok>Cancel</button>
      <button class="props-btn" disabled>Apply</button>
    </div>`;
  document.getElementById('screenEl').appendChild(dlg);
  requestAnimationFrame(() => dlg.classList.add('open'));
  const closeDlg = () => { dlg.classList.remove('open'); setTimeout(() => dlg.remove(), 140); };
  dlg.querySelector('.cap.close').onclick = closeDlg;
  dlg.querySelectorAll('[data-ok]').forEach(b => b.onclick = closeDlg);
  // ADR-21: Change default handler cho ext này (Properties là surface, service commit)
  const owBtn = dlg.querySelector('[data-owchange]');
  if (owBtn) owBtn.onclick = async () => {
    const picked = await chooseAppDialog(f.name, { mode: 'default' });
    if (picked) { dlg.remove(); showProperties(f, dir); }
  };
  // kéo được theo titlebar như dialog thật
  const tt = dlg.querySelector('.props-title');
  tt.addEventListener('pointerdown', e => {
    if (e.target.closest('.cap')) return;
    const sr = document.getElementById('screenEl').getBoundingClientRect();
    const r = dlg.getBoundingClientRect();
    const ox = e.clientX - r.left, oy = e.clientY - r.top;
    const mv = ev => {
      dlg.style.left = Math.max(0, Math.min(ev.clientX - sr.left - ox, sr.width - r.width)) + 'px';
      dlg.style.top = Math.max(0, Math.min(ev.clientY - sr.top - oy, sr.height - 60)) + 'px';
      dlg.style.transform = 'none';
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
}
// ═══ ADR-7: MENU BUILDERS dùng chung cho toolbar dropdown + background ctx menu ═══
function curSortOf(dir) { return filesSortByDir[dir] || { by: 'name', asc: true }; }
function setSortOf(dir, v) { filesSortByDir[dir] = v; uiSet('filesSortByDir', filesSortByDir); refreshFilesWin(); }
function sortMenuItems(dir) {
  const cur = curSortOf(dir);
  const it = (label, by) => ({ label, check: cur.by === by,
    action: () => setSortOf(dir, cur.by === by ? { by, asc: !cur.asc } : { by, asc: true }) });
  // ADR-20: Recycle Bin có cột riêng (Original Location / Date Deleted)
  if (dir === 'Trash') return [
    it('Name', 'name'), it('Original Location', 'origin'), it('Date Deleted', 'deleted'),
    it('Size', 'size'), it('Item type', 'type'),
    { sep: true },
    { label: 'Ascending', check: cur.asc, action: () => setSortOf(dir, { ...cur, asc: true }) },
    { label: 'Descending', check: !cur.asc, action: () => setSortOf(dir, { ...cur, asc: false }) },
  ];
  return [
    it('Name', 'name'), it('Date modified', 'date'), it('Type', 'type'), it('Size', 'size'),
    { sep: true },
    { label: 'Ascending', check: cur.asc, action: () => setSortOf(dir, { ...cur, asc: true }) },
    { label: 'Descending', check: !cur.asc, action: () => setSortOf(dir, { ...cur, asc: false }) },
    { sep: true },
    { icon: 'view', label: 'Group by', submenu: groupMenuItems(dir) },
  ];
}
function groupMenuItems(dir) {
  const cur = filesGroupByDir[dir] || 'none';
  const gItem = (label, mode) => ({ label, check: cur === mode, action: () => {
    filesGroupByDir[dir] = mode;
    uiSet('filesGroupByDir', filesGroupByDir);
    refreshFilesWin();
  } });
  return [
    gItem('(None)', 'none'), { sep: true },
    gItem('Name', 'name'), gItem('Date modified', 'date'),
    gItem('Type', 'type'), gItem('Size', 'size'),
  ];
}
function viewMenuItems() {
  const vItem = (label, v, ic) => ({ icon: ic, label, check: filesView === v,
    action: () => { filesView = v; uiSet('filesView', filesView); refreshFilesWin(); } });
  const pItem = (label, v) => ({ label, check: expPane === v, action: () => {
    expPane = expPane === v ? 'none' : v; uiSet('expPane', expPane); refreshFilesWin();
  } });
  return [
    vItem('Extra large icons', 'xlarge', 'view'),
    vItem('Large icons', 'large', 'view'),
    vItem('Medium icons', 'medium', 'view'),
    vItem('Small icons', 'small', 'view'),
    vItem('Tiles', 'tiles', 'view'),
    vItem('Details', 'details', 'sort'),
    { sep: true },
    { icon: 'eye', label: 'Show', submenu: [
        pItem('Preview pane', 'preview'),
        pItem('Details pane', 'details'),
        { sep: true },
        // ADR-39: hai toggle cốt lõi của Windows
        { label: 'Hidden items', check: expShowHidden(),
          action: () => { uiSet('expShowHidden', !expShowHidden()); refreshFilesWin(); } },
        { label: 'File name extensions', check: expShowExt(),
          action: () => { uiSet('expShowExt', !expShowExt()); refreshFilesWin(); } },
      ] },
  ];
}
function filterMenuItems() {
  const fItem = (label, v) => ({ label, check: filesFilter === v,
    action: () => { filesFilter = v; refreshFilesWin(); } });
  return [fItem('All items', 'all'), fItem('Folders', 'folders'),
    fItem('Documents', 'documents'), fItem('Images', 'images')];
}
function bgCtxItems(dir) {
  const isTrash = dir === 'Trash';
  return [
    { icon: 'eye', label: 'View', submenu: viewMenuItems() },
    { icon: 'sort', label: 'Sort by', submenu: sortMenuItems(dir) },
    { icon: 'view', label: 'Group by', submenu: groupMenuItems(dir) },
    { icon: 'refresh', label: 'Refresh', shortcut: 'F5', action: () => refreshFilesWin() },
    { sep: true },
    ...(isTrash ? [
      { icon: 'delete', label: 'Empty Recycle Bin', disabled: !dirList('Trash').length, action: () => rbEmpty() },
      { icon: 'restore', label: 'Restore all items', disabled: !dirList('Trash').length, action: () => rbRestoreAll() },
      { sep: true }] : []),
    { icon: 'paste', label: 'Paste', shortcut: 'Ctrl+V', disabled: !clipboard || isTrash || !fsWritable(dir),
      action: () => pasteClipboard(dir) },
    // ADR-32: Undo/Redo cũng có trong menu nền Explorer (Explorer thật có) — cùng
    // hạ tầng chung với Desktop, không fork state.
    { icon: 'undo', label: undoCanUndo() ? 'Undo ' + undoLabelOf(undoPeek()) : 'Undo',
      shortcut: 'Ctrl+Z', disabled: !undoCanUndo(), action: () => doUndo() },
    { icon: 'undo', label: undoCanRedo() ? 'Redo ' + undoLabelOf(redoPeek()) : 'Redo',
      shortcut: 'Ctrl+Y', disabled: !undoCanRedo(), action: () => doRedo() },
    { sep: true },
    { icon: 'plus', label: 'New', submenu: [
        { icon: 'foldernew', label: 'Folder', shortcut: 'Ctrl+Shift+N', action: () => newEntry(dir, 'folder') },
        { icon: 'link', label: 'Shortcut', action: () => createShortcutInto(dir) },
        { sep: true },
        { icon: 'file', label: 'Text Document', action: () => newEntry(dir, 'file') },
      ], disabled: isTrash || !fsWritable(dir) },
    { sep: true },
    { icon: 'terminal', label: 'Open in Terminal', action: () => termOpenAt(dir) },
    { icon: 'info', label: 'Properties', shortcut: 'Alt+Enter', action: () => {
        if (isTrash) return rbShowProperties();   // ADR-20: dialog settings thật
        const node = fsResolve(store.get().fs, dir);
        showProperties({ name: dir.split('/').pop(), type: 'folder', children: node?.children || [] }, fsParent(dir) || 'This PC');
      } },
    { sep: true },
    { icon: 'more', label: 'Show more options', shortcut: 'Shift+F10', submenu: [
      { icon: 'copypath', label: 'Copy folder path',
        action: () => navigator.clipboard?.writeText(fsDisplayPath(dir)).catch(() => {}) },
      { icon: 'folder', label: 'Open in new tab', action: () => expTabNew(dir) },
      { icon: 'zip', label: 'Compress folder to ZIP', disabled: isTrash || !fsWritable(fsParent(dir) || dir),
        action: () => { const parent = fsParent(dir) || dir; zipCompress(parent, [dir.split('/').pop()]); } },
      { sep: true },
      { icon: 'gear', label: 'Folder options', action: () => expFolderOptions() },
    ] },
  ];
}


﻿// ============================================================
// FILE EXPLORER CORE RENDERER (ADR-2/7/40) — part of explorer section
// ============================================================
// ADR-2: navigation wiring dùng chung cho list view + This PC view
function wireExplorerNav(el, s) {
  // ADR-57 Phase 7g: điều hướng của CHÍNH cửa sổ này
  const winId = winIdOfEl(el);
  const P = filesStateOf(winId);
  const rerender = () => renderAppBody(winId, el);
  const addressDone = () => { rerender(); el.focus({ preventScroll: true }); };
  // ═══ FINAL: ADDRESS BAR THẬT — click vùng trống breadcrumb → input path, Enter điều hướng ═══
  el.querySelectorAll('[data-crumbdrop]').forEach(ch => ch.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    const base = ch.dataset.crumbdrop;
    const subs = fsList(store.get().fs, base).filter(f => f.type === 'folder');
    const r0 = ch.getBoundingClientRect();
    showCtxMenu(r0.left, r0.bottom + 2, subs.length
      ? subs.map(f => ({ icon: 'folder', label: esc(f.name), action: () => { navTo(base + '/' + f.name); rerender(); } }))
      : [{ label: '(no subfolders)', disabled: true }]);
  });
  const crumbEl = el.querySelector('#xCrumb');
  crumbEl.onclick = e => {
    if (e.target.closest('.crumb-seg:not(.dis)')) return;   // click segment = điều hướng segment
    if (e.target.closest('.crumb-drop')) return;            // click chevron = mở danh sách thư mục con
    if (crumbEl.querySelector('.addr-in')) return;
    const cur = fsDisplayPath(P.dir);   // ADR-7: CỬA DUY NHẤT display path
    crumbEl.innerHTML = `<input class="addr-in" value="${esc(cur)}" spellcheck="false">`;
    const inp = crumbEl.querySelector('.addr-in');
    inp.focus(); inp.select();
    // ADR-2: parser = fsCanon (một cửa duy nhất) — hiểu cả This PC/C:/D:/path ảo
    const parsePath = raw => fsCanon(raw);
    // ═══ ADR-6: AUTOCOMPLETE — con của path cha đang gõ, khớp prefix segment cuối ═══
    let acEl = null, acIdx = -1, acItems = [];
    const closeAc = () => { acEl?.remove(); acEl = null; acIdx = -1; acItems = []; };
    const buildAc = () => {
      closeAc();
      const raw = inp.value;
      const norm = raw.replace(/\\/g, '/');
      const cut = norm.lastIndexOf('/');
      if (cut < 0) return;
      const parentRaw = norm.slice(0, cut);
      const prefix = norm.slice(cut + 1).toLowerCase();
      const parentCanon = fsCanon(parentRaw);
      if (!parentCanon || !fsResolve(store.get().fs, parentCanon)) return;
      acItems = fsList(store.get().fs, parentCanon)
        .filter(f => f.name.toLowerCase().startsWith(prefix))   // ADR-7: Windows completes cả file
        .slice(0, 8)
        .map(f => ({ name: f.name, full: raw.slice(0, raw.length - (norm.length - cut) + 1) + f.name }));
      if (!acItems.length) return;
      acEl = document.createElement('div');
      acEl.className = 'addr-ac';
      const cr = crumbEl.getBoundingClientRect();
      const sr = document.getElementById('screenEl').getBoundingClientRect();
      acEl.style.left = (cr.left - sr.left) + 'px';
      acEl.style.top = (cr.bottom - sr.top) + 'px';
      acEl.style.width = cr.width + 'px';
      acEl.innerHTML = acItems.map((it, i) => `<div class="addr-ac-item" data-ai="${i}">${fc('folder', 14)} ${esc(it.full)}</div>`).join('');
      document.getElementById('screenEl').appendChild(acEl);
      acEl.querySelectorAll('.addr-ac-item').forEach(x => x.onmousedown = ev2 => {
        ev2.preventDefault();
        inp.value = acItems[+x.dataset.ai].full;
        closeAc(); inp.focus();
      });
    };
    inp.oninput = buildAc;
    inp.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { closeAc(); addressDone(); return; }
      if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && acEl) {
        ev.preventDefault();
        acIdx = (acIdx + (ev.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length;
        acEl.querySelectorAll('.addr-ac-item').forEach((x, i) => x.classList.toggle('sel', i === acIdx));
        return;
      }
      if (ev.key === 'Tab' && acItems.length) {
        ev.preventDefault();
        inp.value = acItems[Math.max(0, acIdx)].full;   // Tab = nhận completion (Windows)
        buildAc();
        return;
      }
      if (ev.key !== 'Enter') return;
      if (acEl && acIdx >= 0) { inp.value = acItems[acIdx].full; closeAc(); }
      const p = parsePath(inp.value);
      const entry = p && fsResolve(store.get().fs, p);
      if (entry) {
        closeAc(); audio.click();
        if (entry.type === 'folder') { navTo(p); addressDone(); }
        else { addressDone(); openEntry(entry, fsParent(p)); }
        return;
      }
      closeAc();
      w11Dialog({ title: APPS.files.name, icon: 'folder',
        body: `Windows can't find '<b>${esc(inp.value.trim())}</b>'. Check the spelling and try again.`,
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] }).then(() => rerender());
    };
    inp.onblur = () => setTimeout(() => { closeAc(); if (inp.isConnected) rerender(); }, 150);
  };
  // NAVIGATION (P3): sidebar + breadcrumb + back/fwd/up
  el.querySelectorAll('[data-nav]').forEach(x => {
    x.onclick = () => { audio.click(); navTo(x.dataset.nav); rerender(); };
    explorerDropTarget(x, x.dataset.nav);
  });
  el.querySelector('#xBack').onclick = () => {
    if (!P.back.length) return;
    P.fwd.push(P.dir);
    P.dir = P.back.pop(); P.selSet = new Set(); P.sel = null;
    uiSet('navState', { back: P.back.slice(-20), fwd: P.fwd.slice(-20) });
    persistShell(); audio.click(); rerender();
  };
  el.querySelector('#xFwd').onclick = () => {
    if (!P.fwd.length) return;
    P.back.push(P.dir);
    P.dir = P.fwd.pop(); P.selSet = new Set(); P.sel = null;
    uiSet('navState', { back: P.back.slice(-20), fwd: P.fwd.slice(-20) });
    persistShell(); audio.click(); rerender();
  };
  el.querySelector('#xUp').onclick = () => {
    const p = fsParent(P.dir);
    if (p) { audio.click(); navTo(p); rerender(); }
  };
}

// icon sidebar/tile theo known folder (ADR-7 — dùng chung sidebar + Home + This PC)
function navIco(name, size = 14) {
  return name === 'Pictures' ? fi('view', size) : name === 'Downloads' ? fi('download', size)
    : name === 'Desktop' ? fi('pc', size) : name === 'Music' ? fi('music', size)
    : name === 'Videos' ? fi('video', size) : name === 'OneDrive' ? fi('cloud', size) : fi('file', size);
}
function renderFiles(el, s) {
  // ADR-57 Phase 7g: state duyệt của CHÍNH cửa sổ này (proxy ⇒ một cửa sổ = y hệt trước)
  const P = filesStateOf(winIdOfEl(el));
  const roots = ['Desktop', 'Documents', 'Downloads', 'Music', 'Pictures', 'Videos'];
  P.dir = fsCanon(P.dir) || 'Documents';                 // ADR-2: mọi path qua canon
  if (!fsResolve(s.fs, P.dir)) { P.dir = 'Documents'; P.back = []; P.fwd = []; }
  filesSort = curSortOf(P.dir);            // ADR-7: sort per-folder (derived mỗi render)
  const isThisPC = P.dir === 'This PC';
  const isVirtual = fsIsVirtual(P.dir);
  const writable = fsWritable(P.dir);                        // ADR-2: writable-gate
  const searching = !!filesQuery;
  let rawItems = fsList(s.fs, P.dir);
  // path ảo C:/Users/user → children reference sang root thật để list đúng số item
  if (P.dir === 'C:/Users/user')
    rawItems = USER_ROOTS_X.map(r => ({ name: r, type: 'folder', virtual: true, real: r,
      children: fsList(s.fs, r) }));
  // ═══ ADR-7: SEARCH ĐỆ QUY subtree (như Explorer thật) — item mang __dir gốc ═══
  if (searching) {
    // ADR-22: duyệt qua searchFsWalk (cửa duy nhất) — test name-substring GIỮ NGUYÊN hành vi Explorer
    const q = filesQuery.toLowerCase();
    // ADR-56: Explorer tìm theo TÊN hoặc NỘI DUNG (cùng cửa khớp với taskbar Search)
    const test = f => f.name.toLowerCase().includes(q) || contentCount(f, q) > 0;
    if (P.dir === 'Home' || isThisPC) rawItems = searchFsWalk([...USER_ROOTS_X, 'D:'], test);
    else if (isVirtual) rawItems = rawItems.filter(test);
    else rawItems = searchFsWalk([P.dir], test);
  }
  // ADR-6: FILTER BY loại
  if (filesFilter === 'folders') rawItems = rawItems.filter(f => f.type === 'folder');
  else if (filesFilter === 'images') rawItems = rawItems.filter(f => /\.(png|jpg|jpeg|gif|bmp|webp)$/i.test(f.name));
  else if (filesFilter === 'documents') rawItems = rawItems.filter(f => f.type !== 'folder' && !/\.(png|jpg|jpeg|gif|bmp|webp)$/i.test(f.name));
  // ADR-39: Hidden items — lọc tại MỘT chỗ trên đường dựng danh sách
  if (!expShowHidden()) rawItems = rawItems.filter(f => !isHiddenEntry(f));
  const items = sortedItems(rawItems);
  const isTrash = P.dir === 'Trash';
  // ADR-20 migration on-render: entry format cũ (thiếu rbId/delTime) stamp trước khi
  // user thao tác — store.set trong stamp trigger đúng MỘT re-render (idempotent guard trong hàm)
  if (isTrash) setTimeout(rbStampMissing, 0);
  // ADR-20: identity trong bin = rbId (tên KHÔNG unique trong Recycle Bin)
  const K = expEntryKey;
  const nSel = P.selSet.size;
  const rootName = P.dir.split('/')[0];
  // Windows status bar: kích thước vùng chọn theo đơn vị hợp lý + thống kê thư mục
  const selBytes = items.filter(f => P.selSet.has(K(f)) && f.type !== 'folder')
    .reduce((n, f) => n + entrySizeOf(f), 0);
  const statFolders = items.filter(f => f.type === 'folder').length;
  const statFiles = items.length - statFolders;
  const statBytes = items.reduce((n, f) => n + entrySizeOf(f), 0);
  const arrow = k => filesSort.by === k
    ? `<span class="exp-sarr">${fi(filesSort.asc ? 'chevU' : 'chevD', 9)}</span>` : '';
  // ═══ ADR-2: BREADCRUMB THẬT — mỗi segment là path canonical điều hướng được ═══
  const crumbSegs = (() => {
    if (isTrash) return [['Recycle Bin', null]];
    if (isThisPC) return [['This PC', 'This PC']];
    if (P.dir === 'Home') return [['Home', 'Home']];
    if (P.dir === 'Network') return [['Network', 'Network']];
    if (P.dir === 'OneDrive' || P.dir.startsWith('OneDrive/')) {
      const parts0 = P.dir.split('/');
      const segs0 = [['OneDrive', 'OneDrive']];
      let a0 = 'OneDrive';
      for (const r of parts0.slice(1)) { a0 += '/' + r; segs0.push([r, a0]); }
      return segs0;
    }
    if (P.dir.startsWith('D:')) {
      const rest = P.dir === 'D:' ? [] : P.dir.slice(3).split('/');
      const segs = [['This PC', 'This PC'], ['Data (D:)', 'D:']];
      let acc = 'D:';
      for (const r of rest) { acc += '/' + r; segs.push([r, acc]); }
      return segs;
    }
    if (P.dir === 'C:') return [['This PC', 'This PC'], ['Local Disk (C:)', 'C:']];
    if (P.dir.startsWith('C:/')) {
      const rest = P.dir.slice(3).split('/');
      const segs = [['This PC', 'This PC'], ['Local Disk (C:)', 'C:']];
      let acc = 'C:';
      for (const r of rest) { acc += '/' + r; segs.push([r, acc]); }
      return segs;
    }
    // known folder: This PC › Documents › … (đúng Win11, không phơi C:/Users/user)
    const segs = [['This PC', 'This PC']];
    const parts = P.dir.split('/');
    let acc = '';
    for (const r0 of parts) { acc = acc ? acc + '/' + r0 : r0; segs.push([r0, acc]); }
    return segs;
  })();
  // ADR-7: status count đúng cho view đặc biệt (This PC = 6 folders + 2 drives; Home = tiles + recent)
  const galleryShots = () => ['Pictures', 'Pictures/Camera Roll', 'Pictures/Saved Pictures', 'Pictures/Screenshots',
    'Desktop', 'Downloads', 'OneDrive/Pictures']
    .flatMap(d0 => (fsList(s.fs, d0) || []).filter(f => f.type !== 'folder' && PH_IMG_RE.test(f.name))
      .map(f => ({ f, dir: d0 })))
    .sort((a, b) => fileMTime(b.f) - fileMTime(a.f));
  const statCount = isThisPC && !searching ? 8
    : P.dir === 'Gallery' && !searching ? galleryShots().length
    : P.dir === 'Home' && !searching
    ? qaPins.filter(r => fsResolve(s.fs, r)).length
      + favList().filter(x => fsList(s.fs, x.dir).some(y => y.name === x.name)).length
      + uiGet('recentFiles', []).filter(r => fsList(s.fs, r.dir).some(x => x.name === r.name)).slice(0, 8).length
    : items.length;
  // Chevron giữa các segment mở danh sách THƯ MỤC CON của segment bên trái (đúng Windows).
  const crumbHtml = crumbSegs.map(([label, target], i) =>
    `<span class="crumb-seg ${target ? '' : 'dis'}" ${target ? `data-nav="${escT(target)}"` : ''}>${esc(label)}</span>`
    + (i < crumbSegs.length - 1
      ? `<span class="crumb-chev ${target ? 'crumb-drop' : ''}" ${target ? `data-crumbdrop="${escT(target)}"` : ''}>${fi('chevR', 9)}</span>`
      : '')).join('');
  expTabsEnsure();
  const tabsHtml = `
    <div class="exp-tabs">
      ${P.tabs.map((t, i) => `<div class="exp-tab ${i === P.tabActive ? 'act' : ''}" data-xtab="${i}" draggable="true" title="${escT(fsDisplayPath(t.dir))}">
          ${fc('folder', 13)}<span>${esc(expTabLabel(t.dir))}</span>
          <button class="exp-tab-x" data-xtabx="${i}" title="Close tab (Ctrl+W)">${fi('close', 10)}</button>
        </div>`).join('')}
      <button class="exp-tab-new" id="xTabNew" title="New tab (Ctrl+T)">${fi('plus', 13)}</button>
    </div>`;
  el.innerHTML = `
    ${tabsHtml}
    <div class="exp-cmd">
      <button id="xNew" ${!writable || isTrash ? 'disabled' : ''}>${fi('plus', 14)} New ${fi('chevD', 9)}</button><div class="sep"></div>
      <button id="xCut" ${nSel && (writable || searching) ? '' : 'disabled'} title="Cut">${fi('cut', 15)}</button>
      <button id="xCopy" ${nSel && !isThisPC && !isTrash ? '' : 'disabled'} title="Copy">${fi('copy', 15)}</button>
      <button id="xPaste" ${clipboard && writable && !isTrash ? '' : 'disabled'} title="Paste">${fi('paste', 15)}</button>
      <button id="xRen" ${nSel === 1 && !isTrash && (writable || searching) ? '' : 'disabled'} title="Rename">${fi('rename', 15)}</button>
      ${isTrash
        ? `<button id="xRestore" ${nSel ? '' : 'disabled'}>${fi('restore', 14)} Restore</button>
           <button id="xEmpty" ${items.length ? '' : 'disabled'}>${fi('delete', 14)} Empty Recycle Bin</button>`
        : `<button id="xDel" ${nSel && (writable || searching) ? '' : 'disabled'} title="Delete">${fi('delete', 15)}</button>`}
      <div class="sep"></div>
      <button id="xSort" ${(isThisPC || P.dir === 'Home' || P.dir === 'Gallery') && !searching ? 'disabled' : ''}>${fi('sort', 14)} Sort ${fi('chevD', 9)}</button>
      <button id="xView">${fi('view', 14)} View ${fi('chevD', 9)}</button>
      ${searching ? `<button id="xFilter">${fi('filter', 14)} Filter ${fi('chevD', 9)}</button>` : ''}
      <div class="sep"></div>
      <button id="xMore" title="See more">${fi('more', 15)}</button>
    </div>
    <div class="exp-crumb">
      <button class="exp-nav-btn" id="xBack" ${P.back.length ? '' : 'disabled'} title="Back (Alt+Left)">${fi('arrowL', 15)}</button>
      <button class="exp-nav-btn" id="xFwd" ${P.fwd.length ? '' : 'disabled'} title="Forward (Alt+Right)">${fi('arrowR', 15)}</button>
      <button class="exp-nav-btn" id="xUp" ${fsParent(P.dir) || (!isTrash && P.dir !== rootName) ? '' : 'disabled'} title="Up (Alt+Up)">${fi('arrowU', 15)}</button>
      <div class="crumb-pill" id="xCrumb" title="Click to edit address">${fc('thispc', 15)} ${crumbHtml}</div>
      <div class="crumb-search"><span>${fi('search', 12)}</span>
        <input id="xSearch" placeholder="Search ${esc(isTrash ? 'Recycle Bin' : P.dir === 'D:' ? 'Data (D:)' : P.dir === 'C:' ? 'Local Disk (C:)' : P.dir === 'This PC' ? 'This PC' : P.dir === 'Home' ? 'Home' : P.dir.split('/').pop())}" value="${esc(filesQuery)}"></div>
    </div>
    <div class="exp-body">
      <div class="exp-nav">
        <div data-nav="Home" class="${P.dir === 'Home' ? 'sel' : ''}">${fi('home', 14)} Home</div>
        <div data-nav="Gallery" class="${P.dir === 'Gallery' ? 'sel' : ''}">${fi('view', 14)} Gallery</div>
        <div data-nav="OneDrive" class="${rootName === 'OneDrive' && !isTrash ? 'sel' : ''}">${fi('cloud', 14)} OneDrive - Personal</div><div class="navsep"></div>
        ${qaPins.filter(dd => fsResolve(s.fs, dd)).map(dd => {
          const nm0 = dd.split('/').pop();
          return `<div data-nav="${escT(dd)}" class="${P.dir === dd && !isTrash ? 'sel' : ''}" title="${escT(fsDisplayPath(dd))}">
          ${navIco(nm0)} ${esc(nm0)} <span class="qa-pin">${fi('pin', 11)}</span></div>`; }).join('')}
        <div class="navsep"></div>
        <div data-nav="Trash" class="${isTrash ? 'sel' : ''}">${fc(dirList('Trash').length ? 'recycleFull' : 'recycleEmpty', 15)} Recycle Bin</div>
        <div data-nav="This PC" class="${isThisPC ? 'sel' : ''}">${fi('pc', 14)} This PC</div>
        ${roots.map(dd => `<div data-nav="${dd}" class="${P.dir === dd && !isTrash ? 'sel' : ''}" style="padding-left:26px">${navIco(dd)} ${dd}</div>`).join('')}
        <div data-nav="C:" class="${rootName === 'C:' ? 'sel' : ''}" style="padding-left:26px">${fc('driveC', 15)} Local Disk (C:)</div>
        <div data-nav="D:" class="${rootName === 'D:' ? 'sel' : ''}" style="padding-left:26px">${fc('driveD', 15)} Data (D:)</div>
        <div class="navsep"></div>
        <div data-nav="Network" class="${P.dir === 'Network' ? 'sel' : ''}">${fi('globe', 14)} Network</div>
      </div>
      <div class="exp-main">
        ${filesView === 'details' && isTrash ? `
        <div class="exp-head" style="grid-template-columns:minmax(140px,1fr) minmax(150px,1fr) 150px 70px 110px">
          <span class="exp-col" data-sort="name">Name${arrow('name')}</span>
          <span class="exp-col" data-sort="origin">Original Location${arrow('origin')}</span>
          <span class="exp-col" data-sort="deleted">Date Deleted${arrow('deleted')}</span>
          <span class="exp-col" data-sort="size">Size${arrow('size')}</span>
          <span class="exp-col" data-sort="type">Item type${arrow('type')}</span>
        </div>` : filesView === 'details' && !((isThisPC || P.dir === 'Home' || P.dir === 'Gallery') && !searching) ? `
        <div class="exp-head" style="grid-template-columns:minmax(150px,1fr) ${colWidths.date}px ${colWidths.type}px ${colWidths.size}px">
          <span class="exp-col" data-sort="name">Name${arrow('name')}<span class="col-rs" data-col="name"></span></span>
          <span class="exp-col" data-sort="date">Date modified${arrow('date')}<span class="col-rs" data-col="date"></span></span>
          <span class="exp-col" data-sort="type">Type${arrow('type')}<span class="col-rs" data-col="type"></span></span>
          <span class="exp-col" data-sort="size">Size${arrow('size')}</span>
        </div>` : ''}
        <div id="xList" class="${filesView !== 'details' ? 'exp-icons exp-icons-' + filesView : ''}"></div>
      </div>
      ${expPane !== 'none' && !isThisPC && P.dir !== 'Home' ? '<div class="exp-pane" id="xPane"></div>' : ''}
    </div>
    <div class="exp-status"><span>${statCount} item${statCount === 1 ? '' : 's'}${
      nSel ? `<span class="exp-st-sep">|</span>${nSel} item${nSel === 1 ? '' : 's'} selected${selBytes ? '&nbsp;&nbsp;' + esc(fmtBytes(selBytes)) : ''}`
        : (statFiles || statFolders) && !isThisPC && P.dir !== 'Home'
        ? `<span class="exp-st-sep">|</span>${statFolders} folder${statFolders === 1 ? '' : 's'}, ${statFiles} file${statFiles === 1 ? '' : 's'}${statBytes ? '&nbsp;&nbsp;' + esc(fmtBytes(statBytes)) : ''}`
        : ''}</span>
      <span class="exp-status-right">
        <button class="st-view ${filesView === 'details' ? 'on' : ''}" data-sv="details" title="Details view">${fi('sort', 13)}</button>
        <button class="st-view ${filesView === 'large' ? 'on' : ''}" data-sv="large" title="Large icons view">${fi('view', 13)}</button>
      </span></div>`;

  const setSel = names => {
    P.selSet = new Set(names);
    P.sel = names.length ? names[names.length - 1] : null;
  };
  const rerender = () => renderAppBody('files', el);
  // Esc thuộc về cửa sổ Explorer: huỷ rename đang mở → xoá ô tìm kiếm → bỏ chọn.
  // Đúng Windows và không phụ thuộc phần tử nào đang giữ focus.
  winOnEscape(el, () => {
    if (renaming) { renaming = null; rerender(); return true; }
    if (filesQuery) { filesQuery = ''; rerender(); return true; }
    if (P.selSet && P.selSet.size) { P.selSet = new Set(); P.sel = null; rerender(); return true; }
    return false;
  });
  wireExplorerNav(el, s);   // ADR-2: nav dùng chung (address bar/sidebar/back-fwd-up/breadcrumb)
  // ═══ ADR-31 bug 5: Home / This PC RETURN SỚM phía dưới, trước dòng gắn
  // el.tabIndex + el.onkeydown → hai view này TRƯỚC ĐÂY không có phím nào chạy
  // và mọi phím rơi xuống desktop. Gắn focusable + handler NAV tối thiểu NGAY
  // ĐÂY cho mọi view; handler đầy đủ (selection/rename/delete) vẫn ghi đè bên
  // dưới cho view có danh sách file. Không đổi UI, chỉ thêm khả năng nhận phím.
  el.tabIndex = 0;
  el.onkeydown = e => {
    e.stopPropagation();
    if (expTabKeys(e)) return;                 // ADR-40: phím tắt tab (dùng chung 2 handler)
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); el.querySelector('#xBack')?.click(); return; }
    if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); el.querySelector('#xFwd')?.click(); return; }
    if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); el.querySelector('#xUp')?.click(); return; }
    if (e.key === 'Backspace' && !isTextEntry(e.target)) { e.preventDefault(); el.querySelector('#xBack')?.click(); return; }
    if (e.key === 'F5') { e.preventDefault(); rerender(); return; }
    if ((e.ctrlKey && e.key === 'l') || (e.altKey && e.key === 'd')) {
      e.preventDefault(); el.querySelector('#xAddr, .crumb-pill')?.click?.(); return;
    }
    if (e.ctrlKey && e.key === 'w') { e.preventDefault(); windows.get(winOfApp('files'))?.el.querySelector('[data-c="x"]')?.click(); }
  };
  el.querySelectorAll('.exp-col').forEach(h => h.onclick = e => {
    if (e.target.closest('.col-rs')) return;   // đang kéo resize thì không sort
    const k = h.dataset.sort;
    const cur = curSortOf(P.dir);           // ADR-7: sort per-folder qua source of truth
    setSortOf(P.dir, cur.by === k ? { by: k, asc: !cur.asc } : { by: k, asc: true });
  });
  // ═══ ADR-7: TOOLBAR DROPDOWNS — Sort/View/Filter/More dùng menu builders chung ═══
  const ddBtn = (id, items) => { const b = el.querySelector(id); if (!b) return;
    b.onclick = () => { const r = b.getBoundingClientRect(); audio.click(); showCtxMenu(r.left, r.bottom + 4, items); }; };
  ddBtn('#xSort', sortMenuItems(P.dir));
  ddBtn('#xView', viewMenuItems());
  ddBtn('#xFilter', filterMenuItems());
  ddBtn('#xMore', [
    ...(isTrash ? [] : [{ icon: 'check', label: 'Select all', shortcut: 'Ctrl+A', action: () => { setSel(items.map(K)); rerender(); } },
    { icon: 'view', label: 'Invert selection', action: () => { setSel(items.filter(x => !P.selSet.has(K(x))).map(K)); rerender(); } },
    { label: 'Select none', action: () => { setSel([]); rerender(); } },
    { sep: true }]),
    ...(isTrash ? [
      { icon: 'delete', label: 'Empty Recycle Bin', disabled: !items.length, action: () => rbEmpty() },
      { icon: 'restore', label: 'Restore all items', disabled: !items.length, action: () => rbRestoreAll() },
      { sep: true }] : []),
    { icon: 'info', label: 'Properties', shortcut: 'Alt+Enter', disabled: nSel !== 1,
      action: () => { const f0 = items.find(x => P.selSet.has(K(x)));
        if (f0) { isTrash ? rbItemProps(f0) : showProperties(f0, f0.__dir || P.dir); } } },
    { icon: 'folder', label: 'Options', action: () => expFolderOptions() },
  ]);
  // ADR-40: tab strip — chọn / đóng / thêm
  el.querySelectorAll('[data-xtab]').forEach(t => {
    explorerDropTarget(t, P.tabs[+t.dataset.xtab].dir);
    t.onclick = e => { if (e.target.closest('[data-xtabx]')) return; audio.click(); expTabSelect(+t.dataset.xtab); };
    // ADR-47: chuột giữa đóng tab (Windows/trình duyệt)
    t.onauxclick = e => { if (e.button !== 1) return; e.preventDefault(); audio.click(); expTabClose(+t.dataset.xtab); };
    // ADR-47: kéo-thả sắp xếp tab
    t.ondragstart = e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-exptab', t.dataset.xtab); };
    t.ondragover = e => { if (e.dataTransfer.types.includes('text/x-exptab')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } };
    t.ondrop = e => {
      if (!e.dataTransfer.types.includes('text/x-exptab')) return;
      const from = +e.dataTransfer.getData('text/x-exptab');
      if (Number.isInteger(from)) { e.preventDefault(); expTabMove(from, +t.dataset.xtab); }
    };
    t.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const i = +t.dataset.xtab;
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'plus', label: 'New tab', shortcut: 'Ctrl+T', action: () => expTabNew('Home') },
        { icon: 'copy', label: 'Duplicate tab', action: () => expTabDuplicate(i) },   // ADR-47
        { sep: true },
        { icon: 'close', label: 'Close tab', shortcut: 'Ctrl+W', action: () => expTabClose(i) },
        { icon: 'close', label: 'Close other tabs', disabled: P.tabs.length < 2,
          action: () => { expTabCommit(); const keep = P.tabs[i]; P.tabs = [keep]; P.tabActive = 0;
            expTabApply(); expTabPersist(); refreshFilesWin(); } },
      ]);
    };
  });
  el.querySelectorAll('[data-xtabx]').forEach(x => x.onclick = e => {
    e.stopPropagation(); audio.click(); expTabClose(+x.dataset.xtabx);
  });
  const tabNewBtn = el.querySelector('#xTabNew');
  if (tabNewBtn) tabNewBtn.onclick = () => { audio.click(); expTabNew('Home'); };
  // status-bar view switch (2 nút góc phải như Win11)
  el.querySelectorAll('.st-view').forEach(b => b.onclick = () => {
    filesView = b.dataset.sv; uiSet('filesView', filesView); audio.click(); rerender();
  });
  // P6: COLUMN RESIZE — kéo mép cột (date/type), Name là cột flex
  el.querySelectorAll('.col-rs').forEach(rs => {
    rs.onpointerdown = e => {
      e.stopPropagation(); e.preventDefault();
      const col = rs.dataset.col;
      if (col === 'name') return;
      const startX = e.clientX, w0 = colWidths[col];
      const move = ev => {
        colWidths[col] = Math.max(60, Math.min(300, w0 + ev.clientX - startX));
        // live update grid (head + rows)
        el.querySelectorAll('.exp-head, .exp-row').forEach(x =>
          x.style.gridTemplateColumns = `minmax(150px,1fr) ${colWidths.date}px ${colWidths.type}px ${colWidths.size}px`);
      };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        uiSet('colWidths', colWidths);
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    };
  });
  // P6: SEARCH box trong folder — lọc thật, debounce nhẹ
  const xs = el.querySelector('#xSearch');
  if (xs) {
    xs.onkeydown = e => e.stopPropagation();
    let st2 = null;
    xs.oninput = () => {
      clearTimeout(st2);
      st2 = setTimeout(() => {
        filesQuery = xs.value;
        rerender();
        const xs2 = el.querySelector('#xSearch');
        if (xs2) { xs2.focus(); xs2.setSelectionRange(xs2.value.length, xs2.value.length); }
      }, 220);
    };
  }
  const list = el.querySelector('#xList');
  // ═══ GALLERY (Win11) — mọi ảnh trong hồ sơ người dùng, mới nhất trước ═══
  if (P.dir === 'Gallery' && !searching) {
    const shots = galleryShots();
    list.innerHTML = shots.length ? `
      <div class="exp-group-head"><b>All photos</b><span class="gcount">${shots.length}</span></div>
      <div class="gal-grid">${shots.map(({ f, dir: d0 }) => `
        <div class="gal-item" data-rdir="${escT(d0)}" data-rname="${escT(f.name)}" title="${escT(f.name)} — ${escT(fsDisplayPath(d0))}">
          <span class="gal-img" style="background-image:url('${phBitmap(f.name, f.content).url}')"></span>
          <span class="gal-nm">${esc(f.name)}</span>
          <span class="gal-meta">${esc(fmtBytes(entrySizeOf(f)))}</span>
        </div>`).join('')}</div>`
      : '<div class="exp-empty">No photos yet. Drag an image onto the desktop to add one.</div>';
    list.querySelectorAll('[data-rname]').forEach(x => x.ondblclick = () => {
      const f = fsList(store.get().fs, x.dataset.rdir).find(y => y.name === x.dataset.rname);
      if (f) openEntry(f, x.dataset.rdir);
    });
    return;
  }
  // ═══ ADR-6: HOME = Quick access (pinned folders) + Recent files (dữ liệu thật) ═══
  if (P.dir === 'Home' && !searching) {
    const recent = uiGet('recentFiles', []).slice(0, 8)
      .filter(r => fsList(s.fs, r.dir).some(x => x.name === r.name));
    const relT = t => clockRelative(t, 'home');   // ADR-30
    const qa = qaPins.filter(r => fsResolve(s.fs, r));   // ADR-7: cùng nguồn với sidebar (persist)
    list.innerHTML = `
      <div class="exp-group-head"><b>Quick access</b></div>
      <div class="pc-grid">${qa.map(r => { const nm0 = r.split('/').pop(); return `
        <div class="pc-folder" data-nav="${escT(r)}">
          ${navIco(nm0, 26)}
          <div><div>${esc(nm0)}</div><small>${fsList(s.fs, r).length} item${fsList(s.fs, r).length === 1 ? '' : 's'}</small></div>
        </div>`; }).join('')}</div>
      ${(() => {
        const favs = favList().filter(x => fsList(s.fs, x.dir).some(y => y.name === x.name));
        if (!favs.length) return '';
        return `<div class="exp-group-head" style="margin-top:8px"><b>Favorites</b></div>
          ${favs.map(r => `
            <div class="exp-row home-recent" data-rdir="${escT(r.dir)}" data-rname="${escT(r.name)}"
              style="grid-template-columns:minmax(150px,1fr) 200px">
              <span class="nm">${fi('star', 14)} ${ffile(r.name, 18)} ${esc(r.name)}</span>
              <span>${esc(fsDisplayPath(r.dir))}</span>
            </div>`).join('')}`;
      })()}
      <div class="exp-group-head" style="margin-top:8px"><b>Recent files</b></div>
      ${recent.length ? recent.map(r => `
        <div class="exp-row home-recent" data-rdir="${escT(r.dir)}" data-rname="${escT(r.name)}"
          style="grid-template-columns:minmax(150px,1fr) 200px">
          <span class="nm">${ffile(r.name, 18)} ${esc(r.name)}</span>
          <span>${relT(r.t)}</span>
        </div>`).join('')
      : '<div class="exp-empty">Files you open recently will show up here.</div>'}`;
    list.querySelectorAll('.pc-folder[data-nav]').forEach(x => {
      x.ondblclick = () => { audio.click(); navTo(x.dataset.nav); renderAppBody('files', el); };
      x.onclick = () => { list.querySelectorAll('.pc-folder').forEach(y => y.classList.remove('sel')); x.classList.add('sel'); };
    });
    list.querySelectorAll('.home-recent').forEach(x => {
      x.ondblclick = () => {
        const f = fsList(store.get().fs, x.dataset.rdir).find(ff => ff.name === x.dataset.rname);
        if (f) openEntry(f, x.dataset.rdir);
      };
      x.onclick = () => { list.querySelectorAll('.home-recent').forEach(y => y.classList.remove('sel')); x.classList.add('sel'); };
    });
    return;
  }
  // ═══ ADR-2: THIS PC = virtual folder view riêng (Folders + Devices and drives) ═══
  if (isThisPC && !searching) {
    const fmtGB = fmtBytes;
    const dC = driveInfo(s.fs, 'C'), dD = driveInfo(s.fs, 'D');
    const driveTile = (letter, d0) => `
      <div class="pc-drive" data-nav="${letter}:">
        ${fc(letter === 'C' ? 'driveC' : 'driveD', 40)}
        <div class="pc-drive-info">
          <div>${d0.label} (${letter}:)</div>
          <div class="pc-bar"><i style="width:${Math.min(100, d0.used / d0.total * 100)}%;${d0.used / d0.total > 0.9 ? 'background:#c42b1c' : ''}"></i></div>
          <small>${fmtGB(d0.free)} free of ${fmtGB(d0.total)}</small>
        </div>
      </div>`;
    const folderTile = r => `
      <div class="pc-folder" data-nav="${r}">
        ${navIco(r, 26)}
        <div><div>${r}</div><small>${fsList(s.fs, r).length} item${fsList(s.fs, r).length === 1 ? '' : 's'}</small></div>
      </div>`;
    list.innerHTML = `
      <div class="exp-group-head"><b>Folders (${roots.length})</b></div>
      <div class="pc-grid">${roots.map(folderTile).join('')}</div>
      <div class="exp-group-head" style="margin-top:8px"><b>Devices and drives (2)</b></div>
      <div class="pc-grid">${driveTile('C', dC)}${driveTile('D', dD)}</div>`;
    list.querySelectorAll('[data-nav]').forEach(x => {
      x.ondblclick = () => { audio.click(); navTo(x.dataset.nav); renderAppBody('files', el); };
      x.onclick = () => {
        list.querySelectorAll('.pc-drive,.pc-folder').forEach(y => y.classList.remove('sel'));
        x.classList.add('sel');
      };
    });
    // nav chung đã wire ở trên — THOÁT, không render list file
    return;
  }
  if (!items.length) list.innerHTML = `<div class="exp-empty">${searching ? 'No items match your search.' : filesFilter !== 'all' ? 'No items match your filter.' : 'This folder is empty.'}</div>`;
  const iconMode = filesView !== 'details';
  const isTiles = filesView === 'tiles';
  const icoSize = filesView === 'xlarge' ? 88 : filesView === 'large' ? 56 : filesView === 'medium' ? 36
    : filesView === 'small' ? 18 : isTiles ? 32 : 20;
  // PASS3 P1: group persist theo folder
  filesGroup = filesGroupByDir[P.dir] || 'none';
  const renderRow = (f, idx) => {
    const fdir = f.__dir || P.dir;          // ADR-7: item từ search mang thư mục gốc
    const row = document.createElement('div');
    row.dataset.idx = idx;
    const isCut = clipboard?.cut && clipboard.files.some(cf =>
      cf.__dir === fdir && (isTrash ? cf.rbId === f.rbId : cf.name === f.name));
    row.className = (iconMode ? 'exp-tile' : 'exp-row') + (P.selSet.has(K(f)) ? ' sel' : '') + (isCut ? ' cutted' : '');
    if (!iconMode) row.style.gridTemplateColumns = isTrash
      ? 'minmax(140px,1fr) minmax(150px,1fr) 150px 70px 110px'
      : `minmax(150px,1fr) ${colWidths.date}px ${colWidths.type}px ${colWidths.size}px`;
    // CÙNG hàm với màn hình nền: shortcut hiện icon đích + overlay mũi tên góc dưới-trái.
    // Windows hiện THUMBNAIL thật cho ảnh ở các view icon lớn — không phải icon file chung.
    const thumb = iconMode && !isTiles && icoSize >= 36 && f.type !== 'folder' && !f.shortcut && PH_IMG_RE.test(f.name)
      ? `<span class="exp-thumb" style="width:${icoSize}px;height:${Math.round(icoSize * 0.78)}px;
           background-image:url('${phBitmap(f.name, f.content).url}')"></span>` : null;
    const icoHtml = thumb || shortcutIcoHtml(f, deskIconArt(f, icoSize));
    if (renaming === K(f)) {
      // ADR-39: khi ẩn đuôi, ô rename hiện TÊN KHÔNG ĐUÔI và đuôi cũ được gắn lại khi commit
      // (đúng Windows) — nếu không người dùng vô tình xoá mất phần mở rộng.
      const renVal = expDisplayName(f);
      row.innerHTML = iconMode
        ? `${icoHtml}<input class="ren-input ren-tile" value="${esc(renVal)}">`
        : `<span class="nm">${icoHtml}
        <input class="ren-input" value="${esc(renVal)}"></span>
        <span>${fmtMTime(f)}</span><span>${entryTypeName(f)}</span><span></span>`;
      const inp = row.querySelector('.ren-input');
      setTimeout(() => { inp.focus(); const d = renVal.lastIndexOf('.'); inp.setSelectionRange(0, f.type === 'folder' ? renVal.length : (d > 0 ? d : renVal.length)); }, 20);
      inp.onkeydown = e => {
        e.stopPropagation();
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { renaming = null; rerender(); }
      };
      inp.onblur = commit;
      function commit() {
        const typed = inp.value.trim();
        // ADR-39: ẩn đuôi ⇒ gắn lại đuôi gốc (trừ khi user tự gõ đuôi đó)
        const hiddenExt = (!expShowExt() && f.type !== 'folder' && f.name.lastIndexOf('.') > 0)
          ? f.name.slice(f.name.lastIndexOf('.')) : '';
        const nv = (typed && hiddenExt && !typed.toLowerCase().endsWith(hiddenExt.toLowerCase()))
          ? typed + hiddenExt : typed;
        renaming = null;
        if (nv && nv !== f.name) {
          // PASS3: RENAME VALIDATION + trùng tên → dialog Win11 (không silent-fail)
          const err = validateRename(nv);
          if (err) {
            w11Dialog({ title: 'Rename', icon: 'rename',
              body: esc(err), buttons: [{ label: 'OK', primary: true, value: 'ok' }] }).then(() => rerender());
            return;
          }
          const exists = fsList(store.get().fs, fdir).some(x => x.name === nv);
          if (exists) {
            w11Dialog({ title: 'Rename File', icon: 'rename',
              body: `The destination already has a file named "<b>${esc(nv)}</b>".<br>Please choose a different name.`,
              buttons: [{ label: 'OK', primary: true, value: 'ok' }] }).then(() => rerender());
            return;
          }
          const prevName = f.name;
          const file = fsList(store.get().fs, fdir).find(x => x.name === prevName);
          const applyRename = () => {
            const files = fsList(store.get().fs, fdir);
            if (!files.includes(file) || file.name !== prevName || files.some(x => x.name === nv)) { rerender(); return; }
            store.set(() => { file.name = nv; file.mtime = clockNow(); });
            pushUndo({ type: 'rename', dir: fdir, from: prevName, to: nv, file });
            rerender();
          };
          // WINDOWS: đổi EXTENSION → cảnh báo "the file might become unusable"
          const extOf = n => { const d0 = n.lastIndexOf('.'); return d0 > 0 ? n.slice(d0).toLowerCase() : ''; };
          if (f.type !== 'folder' && extOf(nv) !== extOf(f.name)) {
            w11Dialog({ title: 'Rename', icon: 'rename',
              body: 'If you change a file name extension, the file might become unusable.<br><br>Are you sure you want to change it?',
              buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] })
              .then(ok => { if (ok === 'yes') applyRename(); else rerender(); });
            return;
          }
          applyRename();
        }
        else rerender();
      }
    } else {
      row.innerHTML = isTiles
        ? `${icoHtml}<span class="tile2"><span class="tile2-nm">${esc(expDisplayName(f))}</span>
            <small>${entryTypeName(f)}${f.type === 'folder' ? '' : ' · ' + expSizeTxt(entrySizeOf(f))}</small></span>`
        : iconMode
        ? `${icoHtml}<span class="tile-nm">${esc(expDisplayName(f))}</span>`
        : isTrash
        ? `<span class="nm">${icoHtml} <span class="nm-t">${esc(expDisplayName(f))}</span></span>
        <span title="${escT(fsDisplayPath(f.origin || 'Documents'))}">${esc(fsDisplayPath(f.origin || 'Documents'))}</span>
        <span>${fmtMTime({ mtime: f.delTime })}</span>
        <span>${f.type === 'folder' ? '' : expSizeTxt(rbSize(f))}</span>
        <span>${entryTypeName(f)}</span>`
        : `<span class="nm">${icoHtml} <span class="nm-t">${esc(expDisplayName(f))}${searching ? `<small class="srch-loc">${esc(fsDisplayPath(fdir))}${
            // ADR-56: khớp NỘI DUNG (không khớp tên) ⇒ chỉ rõ dòng khớp
            (() => { const q = (filesQuery || '').toLowerCase();
              if (!q || f.name.toLowerCase().includes(q)) return '';
              const m = contentFind(f, q);
              return m ? ` · line ${m.line}: ${esc(m.text)}` : ''; })()
          }</small>` : ''}</span></span>
        <span>${fmtMTime(f)}</span><span>${entryTypeName(f)}</span>
        <span>${f.type === 'folder' ? '' : expSizeTxt(entrySizeOf(f))}</span>`;
      row.onclick = e => {
        if (e.ctrlKey) {
          const ns = new Set(P.selSet);
          ns.has(K(f)) ? ns.delete(K(f)) : ns.add(K(f));
          P.selSet = ns; P.sel = K(f);
        } else if (e.shiftKey && P.sel) {
          const ai = items.findIndex(x => K(x) === P.sel);
          const [lo, hi] = ai < idx ? [ai, idx] : [idx, ai];
          P.selSet = new Set(items.slice(lo, hi + 1).map(K));
        } else {
          setSel([K(f)]);
        }
        filesAnchor = P.sel;               // ADR-7: anchor keyboard
        rerender();
      };
      row.ondblclick = () => { isTrash ? rbItemProps(f) : openEntry(f, fdir); };   // ADR-20: bin không mở file
      row.oncontextmenu = e => {
        e.preventDefault(); e.stopPropagation();
        if (!P.selSet.has(K(f))) { setSel([K(f)]); rerender(); }
        showCtxMenu(e.clientX, e.clientY, fileCtxItems(f, fdir));
      };
      // ═══ P2: DRAG/DROP — kéo file/folder vào folder khác (move; Ctrl = copy) ═══
      row.draggable = true;
      row.ondragstart = e => {
        const selected = P.selSet.has(K(f)) ? selFiles() : [f];
        const items = selected.map(file => ({ dir: file.__dir || P.dir, key: isTrash ? file.rbId : file.name }));
        e.dataTransfer.setData(DD_MIME, JSON.stringify({ items }));
        e.dataTransfer.effectAllowed = 'copyMove';
        // drag preview: icon + tên (Win11 hiện ghost của item)
        const ghost = document.createElement('div');
        ghost.className = 'drag-ghost';
        ghost.innerHTML = `${f.type === 'folder' ? fc('folder', 20) : ffile(f.name, 20)} ${esc(items.length > 1 ? items.length + ' items' : f.name)}`;
        document.body.appendChild(ghost);
        e.dataTransfer.setDragImage(ghost, 12, 12);
        setTimeout(() => ghost.remove(), 0);
      };
      if (f.type === 'folder' && !isTrash && fsWritable(fdir + '/' + f.name)) {
        explorerDropTarget(row, fdir + '/' + f.name);
      }
    }
    list.appendChild(row);
  };
  // render: có group → header + items từng bucket; không → phẳng
  if (filesGroup !== 'none' && items.length) {
    for (const [glabel, gitems] of groupedItems(items, filesGroup)) {
      const gh = document.createElement('div');
      gh.className = 'exp-group-head';
      gh.innerHTML = `${fi('chevD', 10)} <b>${esc(glabel)}</b> <span class="gcount">(${gitems.length})</span>`;
      let collapsed = false;
      const bucketRows = [];
      gh.onclick = () => {          // click header = collapse/expand (Explorer)
        collapsed = !collapsed;
        gh.querySelector('svg').style.transform = collapsed ? 'rotate(-90deg)' : '';
        bucketRows.forEach(r2 => r2.style.display = collapsed ? 'none' : '');
      };
      list.appendChild(gh);
      const before = list.children.length;
      gitems.forEach(f => renderRow(f, items.indexOf(f)));
      for (let i = before; i < list.children.length; i++) bucketRows.push(list.children[i]);
    }
  } else {
    items.forEach((f, idx) => renderRow(f, idx));
  }
  const mainEl = el.querySelector('.exp-main');
  explorerDropTarget(mainEl, P.dir);
  // marquee: pointerdown vùng trống → khung chọn; item giao khung = selected
  mainEl.onpointerdown = e => {
    if (e.button !== 0) return;
    if (e.target.closest(ITEM_SEL) || e.target.closest('.exp-head') || e.target.closest('.exp-group-head') || e.target.closest('.ren-input')) return;
    const mr = mainEl.getBoundingClientRect();
    const x0 = e.clientX - mr.left + mainEl.scrollLeft, y0 = e.clientY - mr.top + mainEl.scrollTop;
    let box = null, moved = false;
    const base = e.ctrlKey ? new Set(P.selSet) : new Set();
    const onMove = ev => {
      const x1 = ev.clientX - mr.left + mainEl.scrollLeft, y1 = ev.clientY - mr.top + mainEl.scrollTop;
      if (!moved && Math.abs(x1 - x0) < 4 && Math.abs(y1 - y0) < 4) return;
      moved = true;
      if (!box) { box = document.createElement('div'); box.className = 'exp-marquee'; mainEl.appendChild(box); }
      const L = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
      box.style.left = L + 'px'; box.style.top = T + 'px'; box.style.width = W + 'px'; box.style.height = H + 'px';
      const hit = new Set(base);
      list.querySelectorAll(ITEM_SEL).forEach(r0 => {
        const rr = r0.getBoundingClientRect();
        const rl = rr.left - mr.left + mainEl.scrollLeft, rt = rr.top - mr.top + mainEl.scrollTop;
        const inter = rl < L + W && rl + rr.width > L && rt < T + H && rt + rr.height > T;
        const it0 = items[+r0.dataset.idx];
        const nm0 = it0 ? K(it0) : null;
        if (!nm0) return;
        if (inter) { if (base.has(nm0)) hit.delete(nm0); else hit.add(nm0); }
        r0.classList.toggle('sel', hit.has(nm0));
      });
      P.selSet = hit;
      P.sel = [...hit].pop() || null;
    };
    const onUp = () => {
      removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp);
      if (box) { box.remove(); rerender(); }
    };
    addEventListener('pointermove', onMove); addEventListener('pointerup', onUp);
  };
  mainEl.onclick = e => {
    if (e.target.closest(ITEM_SEL) || e.target.closest('.exp-head') || e.target.closest('.exp-group-head')) return;
    if (P.selSet.size) { setSel([]); rerender(); }
  };
  mainEl.oncontextmenu = e => {
    if (e.target.closest(ITEM_SEL)) return;
    e.preventDefault();
    showCtxMenu(e.clientX, e.clientY, bgCtxItems(P.dir));
  };
  const selFiles = () => items.filter(x => P.selSet.has(K(x)));
  const deleteSel = () => {
    if (!P.selSet.size) return;
    const sel = selFiles();
    // ADR-20: bin = purge (confirm trong rbPurge), ngoài = recycle qua pipeline
    if (isTrash) { rbPurge(sel.map(f => f.rbId)).then(ok => { if (ok) setSel([]); }); return; }
    rbDelete(sel.map(f => ({ name: f.name, dir: f.__dir || P.dir }))).then(ok => { if (ok) setSel([]); });
  };
  el.tabIndex = 0;
  el.onkeydown = e => {
    e.stopPropagation();
    if (expTabKeys(e)) return;                 // ADR-40: handler ĐẦY ĐỦ cũng phải có phím tab
    const sel = selFiles();
    // Alt+←/→/↑ navigation (Explorer shortcuts thật)
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); el.querySelector('#xBack').click(); return; }
    // Windows: Backspace = Back (khi không đang gõ vào input nào)
    if (e.key === 'Backspace' && !(e.target instanceof Element && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA'))) {
      e.preventDefault(); el.querySelector('#xBack').click(); return;
    }
    if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); el.querySelector('#xFwd').click(); return; }
    if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); el.querySelector('#xUp').click(); return; }
    if (e.altKey && (e.key === 'p' || e.key === 'P')) {   // Alt+P preview / Alt+Shift+P details (Win11)
      e.preventDefault();
      const v = e.shiftKey ? 'details' : 'preview';
      expPane = expPane === v ? 'none' : v; uiSet('expPane', expPane); rerender(); return;
    }
    if (e.altKey && e.key === 'Enter' && sel.length === 1) { e.preventDefault(); isTrash ? rbItemProps(sel[0]) : showProperties(sel[0], sel[0].__dir || P.dir); return; }
    if (e.key === 'Enter' && sel.length === 1) { isTrash ? rbItemProps(sel[0]) : openEntry(sel[0], sel[0].__dir || P.dir); return; }
    if (e.key === 'F2' && sel.length === 1 && !isTrash) { renaming = K(sel[0]); rerender(); }
    if (e.key === 'F5') { e.preventDefault(); rerender(); }
    // ═══ ADR-7: ARROW/HOME/END NAVIGATION trong list (Explorer thật) ═══
    if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && !e.altKey && items.length) {
      e.preventDefault();
      // icon views: trái/phải = ±1, lên/xuống = ±cols; details: lên/xuống = ±1
      let cols = 1;
      if (iconMode) {
        const t0 = list.querySelector(ITEM_SEL);
        if (t0) cols = Math.max(1, Math.floor(list.clientWidth / (t0.offsetWidth + 2)));
      }
      const cur = P.sel ? items.findIndex(x => K(x) === P.sel) : -1;
      let nx = cur;
      if (e.key === 'Home') nx = 0;
      else if (e.key === 'End') nx = items.length - 1;
      else if (cur < 0) nx = 0;
      else if (e.key === 'ArrowDown') nx = Math.min(items.length - 1, cur + (iconMode ? cols : 1));
      else if (e.key === 'ArrowUp') nx = Math.max(0, cur - (iconMode ? cols : 1));
      else if (e.key === 'ArrowRight') nx = iconMode ? Math.min(items.length - 1, cur + 1) : cur;
      else if (e.key === 'ArrowLeft') nx = iconMode ? Math.max(0, cur - 1) : cur;
      const tgt = items[nx];
      if (tgt) {
        if (e.shiftKey) {
          if (!filesAnchor) filesAnchor = K(items[Math.max(0, cur)] || tgt);
          const ai = items.findIndex(x => K(x) === filesAnchor);
          const [lo, hi] = ai < nx ? [ai, nx] : [nx, ai];
          P.selSet = new Set(items.slice(lo, hi + 1).map(K));
          P.sel = K(tgt);
        } else { setSel([K(tgt)]); filesAnchor = K(tgt); }
        rerender();
        el.querySelector(`[data-idx="${nx}"]`)?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    // ═══ ADR-7: TYPE-SELECT — gõ chữ nhảy tới item bắt đầu bằng prefix ═══
    if (!e.ctrlKey && !e.altKey && e.key.length === 1 && e.key !== ' ') {
      const now = Date.now();
      typeBuf = (now - typeBufT < 900 ? typeBuf : '') + e.key.toLowerCase();
      typeBufT = now;
      const hit = items.find(x => x.name.toLowerCase().startsWith(typeBuf));
      if (hit) {
        setSel([K(hit)]); filesAnchor = K(hit); rerender();
        const hi = items.indexOf(hit);
        el.querySelector(`[data-idx="${hi}"]`)?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (e.key === 'Delete' && sel.length) {
      // ADR-20: Shift+Del = permanent qua pipeline (confirm trong rbDelete); bin = deleteSel→rbPurge
      if (e.shiftKey && !isTrash)
        rbDelete(sel.map(x => ({ name: x.name, dir: x.__dir || P.dir })), { permanent: true }).then(ok => { if (ok) setSel([]); });
      else deleteSel();
    }
    if (e.ctrlKey && e.key === 'a') { e.preventDefault(); setSel(items.map(K)); rerender(); }
    if (e.ctrlKey && !e.shiftKey && e.key === 'c' && sel.length && !isTrash) {
      e.preventDefault();
      setClipboard(sel, false, sel[0]?.__dir || P.dir);
      rerender();
    }
    if (e.ctrlKey && e.key === 'x' && sel.length && writable) { setClipboard(sel.map(x => structuredClone(x)), true, sel[0]?.__dir || P.dir); rerender(); }
    if (e.ctrlKey && e.key === 'v' && clipboard && !isTrash) { e.preventDefault(); pasteClipboard(P.dir); }
    if (e.ctrlKey && e.shiftKey && (e.key === 'C' || e.key === 'c') && sel.length) {
      e.preventDefault();   // Copy as path (Win11)
      navigator.clipboard?.writeText(sel.map(x => `"${fsDisplayPath(x.__dir || P.dir)}\\${x.name}"`).join('\n')).catch(() => {});
      return;
    }
    if ((e.ctrlKey && e.key === 'l') || (e.altKey && e.key === 'd')) {
      e.preventDefault(); el.querySelector('#xCrumb')?.click(); return;   // Ctrl+L/Alt+D = address bar
    }
    // Ctrl+F / F3 = nhảy vào ô Search của folder (Windows). Trước đây hai phím này không làm gì.
    if ((e.ctrlKey && e.key === 'f') || e.key === 'F3') {
      e.preventDefault();
      const sb = el.querySelector('#xSearch');
      if (sb) { sb.focus(); sb.select(); }
      return;
    }
    if (e.ctrlKey && e.key === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
    // ADR-32: Redo trong Explorer — cùng hạ tầng chung
    if (e.ctrlKey && (e.key === 'y' || e.key === 'Y' || (e.shiftKey && (e.key === 'z' || e.key === 'Z')))) {
      e.preventDefault(); doRedo();
    }
    if (e.ctrlKey && e.key === 'w') { e.preventDefault(); windows.get(winOfApp('files'))?.el.querySelector('[data-c="x"]').click(); }
    if (e.ctrlKey && e.shiftKey && e.key === 'N' && !isTrash && writable) { e.preventDefault(); newEntry(P.dir, 'folder'); }
  };
  el.querySelector('#xNew').onclick = e => {
    const r = e.currentTarget.getBoundingClientRect();
    showCtxMenu(r.left, r.bottom + 4, [
      { icon: 'foldernew', label: 'Folder', shortcut: 'Ctrl+Shift+N', action: () => newEntry(P.dir, 'folder') },
      { icon: 'link', label: 'Shortcut', action: () => createShortcutInto(P.dir) },
      { sep: true },
      { icon: 'file', label: 'Text Document', action: () => newEntry(P.dir, 'file') },
    ]);
  };
  const q = sel => el.querySelector(sel);
  if (q('#xCut')) q('#xCut').onclick = () => {
    const sel = selFiles(); if (!sel.length) return;
    setClipboard(sel.map(x => structuredClone(x)), true, sel[0].__dir || P.dir);
    rerender();
  };
  if (q('#xCopy')) q('#xCopy').onclick = () => {
    const sel = selFiles(); if (!sel.length) return;
    setClipboard(sel, false, sel[0].__dir || P.dir);
    rerender();
  };
  if (q('#xPaste')) q('#xPaste').onclick = () => pasteClipboard(P.dir);
  if (q('#xRen')) q('#xRen').onclick = () => {
    if (P.selSet.size === 1) { renaming = [...P.selSet][0]; rerender(); }
  };
  if (q('#xDel')) q('#xDel').onclick = deleteSel;
  if (q('#xRestore')) q('#xRestore').onclick = async () => {
    if (!P.selSet.size) return;
    // ADR-20: selection trong bin = rbIds; restore qua pipeline (recreate + collision protocol)
    const ok = await rbRestore([...P.selSet]);
    if (ok) setSel([]);
  };
  // ═══ ADR-7: PREVIEW/DETAILS PANE (Alt+P / Alt+Shift+P như Win11) ═══
  const paneEl = el.querySelector('#xPane');
  if (paneEl) {
    const f0 = items.find(x => K(x) === P.sel) || (nSel === 1 ? selFiles()[0] : null);
    if (!f0) {
      paneEl.innerHTML = `<div class="pane-empty">${expPane === 'preview' ? 'Select a file to preview.' : 'Select a single file to get more information.'}</div>`;
    } else if (expPane === 'preview') {
      const isImg0 = /\.(png|jpe?g|gif|bmp|webp)$/i.test(f0.name);
      // Windows: khung xem trước = ảnh/nội dung LỚN + dòng thông tin bên dưới, không chỉ mỗi tên
      const meta0 = f0.type === 'folder'
        ? `${(f0.children || []).length} item${(f0.children || []).length === 1 ? '' : 's'}`
        : `${entryTypeName(f0)} · ${fmtBytes(entrySizeOf(f0))}`;
      const bm0 = isImg0 ? phBitmap(f0.name, f0.content) : null;
      paneEl.innerHTML = f0.type === 'folder'
        ? `<div class="pane-center">${fc('folder', 84)}<div class="pane-nm">${esc(f0.name)}</div>
            <small class="pane-sub">${esc(meta0)}</small></div>`
        : isImg0
        ? `<div class="pane-center"><img class="pane-img" src="${escT(bm0.url)}" alt="">
            <div class="pane-nm">${esc(f0.name)}</div>
            <small class="pane-sub">${bm0.w ? bm0.w + ' × ' + bm0.h + ' px · ' : ''}${esc(fmtBytes(entrySizeOf(f0)))}</small>
            <small class="pane-sub">${esc(fmtMTime(f0))}</small></div>`
        : `<div class="pane-prev">
            <pre class="pane-text">${esc((f0.content || '').slice(0, 4000)) || '(empty file)'}</pre>
            <div class="pane-foot">${ffile(f0.name, 16)} <span>${esc(meta0)}</span></div>
           </div>`;
    } else {
      const a0 = f0.type === 'folder' ? null : fileAssoc(f0.name);
      const kb0 = f0.type === 'folder'
        ? (f0.children || []).length + ' item' + ((f0.children || []).length === 1 ? '' : 's')
        : fmtBytes(entrySizeOf(f0));
      paneEl.innerHTML = `
        <div class="pane-center">${f0.type === 'folder' ? fc('folder', 56) : ffile(f0.name, 56)}
          <div class="pane-nm">${esc(f0.name)}</div>
          <small class="pane-sub">${f0.type === 'folder' ? 'File folder' : a0.typeName}</small></div>
        <div class="pane-rows">
          <div><span>Date modified:</span><b>${fmtMTime(f0)}</b></div>
          <div><span>Size:</span><b>${kb0}</b></div>
          ${f0.type === 'folder' ? '' : `<div><span>Opens with:</span><b>${a0.opensWith || '—'}</b></div>`}
          ${(() => { if (f0.type === 'folder' || !PH_IMG_RE.test(f0.name)) return '';
            const bm = phBitmap(f0.name, f0.content);
            return bm.w ? `<div><span>Dimensions:</span><b>${bm.w} × ${bm.h}</b></div>` : ''; })()}
          <div><span>Location:</span><b>${esc(fsDisplayPath(f0.__dir || P.dir))}</b></div>
          <div><span>Availability:</span><b>Available on this device</b></div>
        </div>`;
    }
  }
  if (q('#xEmpty')) q('#xEmpty').onclick = () => rbEmpty();   // ADR-20
}

// ---------------- Notepad (P4: menu THẬT + shortcuts + dirty state) ----------------


﻿// ============================================================
// NOTEPAD (ADR-14 REBUILD) — extracted from desktop.js
// Part of the Windows 11 desktop shell. Shared context is
// provided via ctx object from desktop.js.
// ============================================================
// ---------------- Notepad (P4: menu THẬT + shortcuts + dirty state) ----------------
// ═══════════════ NOTEPAD (ADR-14 REBUILD) ═══════════════
// Document model: npBuf (working buffer) + notepadFile binding; dirty = DERIVED.
// Render: full chỉ khi mount/đổi file; view changes = partial (buffer+cursor+undo sống).
// Close = HOT-EXIT (Notepad Win11 "continue previous session") — npSession persist.
// ═══ ADR-57 Phase 7d: NOTEPAD — document state thuộc về CỬA SỔ (PHA TRÊN ĐƯỜNG TỚI HẠN) ═══
// Đây là app ĐẦU TIÊN được bật multi-instance ở Phase 8, nên khác 7a-7c: container phải THẬT
// SỰ riêng cho từng cửa sổ, không chia sẻ.
//
// ĐO TRƯỚC KHI SỬA (runtime): gõ text bẩn + mở Find bar → đóng → mở lại ⇒ buffer bẩn và Find
// bar ĐỀU sống. Nguồn của hành vi đó là `npSession` persist (ADR-14 hot-exit) CHỨ KHÔNG PHẢI
// biến module — đo được `npSession = {"file":null,"buf":"DIRTY-WORK-123"}`. Vì vậy tách
// container per-window KHÔNG làm mất hot-exit: instance mới hydrate lại từ npSession y hệt.
// Riêng `npFind.open` sống qua close là do biến module ⇒ để giữ nguyên hành vi đo được với
// MỘT cửa sổ, `npState0` vẫn là seed mặc định của instance đầu tiên.
//
// PER-INSTANCE : buf (working buffer) · file (document binding) · find (thanh Find/Replace)
// PER-APP      : npView (zoom/wrap/font/statusBar) — Windows chia sẻ giữa mọi cửa sổ Notepad.
// ═══ ADR-60: TAB MODEL (Notepad Win11) ═══
// `tabs[]` là SOURCE OF TRUTH mới; `buf`/`file`/`find` trở thành ACCESSOR trỏ vào tab đang mở.
// Nhờ vậy các helper của ADR-14 (npIsDirty/npDiskText/npFindFile/npPersistSession)
// và MỌI call-site `P.buf`/`P.file`/`P.find` chạy nguyên văn — không sửa một dòng nào của chúng.
function npNewTab(file, buf) {
  // KHÔNG dùng `??` cho `file`: `undefined` mang nghĩa "chưa seed từ global notepadFile"
  // (hợp đồng ADR-57 Phase 7d), khác hẳn `null` = tài liệu Untitled.
  return { file: arguments.length ? file : undefined, buf: buf ?? null, revision: file?.revision,
    savedText: file ? undefined : '',
    find: { open: false, replace: false, q: '', r: '', mcase: false } };
}
function npTabHost(o) {
  // gắn accessor tab-active lên một container Notepad (dùng cho cả npState0 lẫn instance mới)
  Object.defineProperties(o, {
    buf:  { configurable: true, get() { return this.tabs[this.active].buf; },
            set(v) { this.tabs[this.active].buf = v; } },
    file: { configurable: true, get() { return this.tabs[this.active].file; },
            set(v) { this.tabs[this.active].file = v; } },
    find: { configurable: true, get() { return this.tabs[this.active].find; },
            set(v) { this.tabs[this.active].find = v; } },
  });
  return o;
}
const npState0 = npTabHost({
  tabs: [npNewTab(undefined, null)],   // file undefined = chưa seed; seed lazy từ `notepadFile`
  active: 0,
});
function notepadStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return npState0;                       // gọi ngoài cửa sổ (registry openFile, guard dialog)
  if (!st.notepad) {
    // Quy tắc TẤT ĐỊNH (không phụ thuộc thứ tự mở/đóng): instance PRIMARY dùng chung `npState0`
    // ⇒ với một cửa sổ, hành vi y hệt hôm nay KỂ CẢ sau close→reopen (Find bar vẫn mở lại —
    // đã đo). Instance THỨ HAI trở đi (chỉ tồn tại từ Phase 8) nhận container SẠCH của riêng nó.
    st.notepad = wsIsPrimary(winId)
      ? npState0
      : npTabHost({ tabs: [npNewTab(null, null)], active: 0 });   // ADR-60: cửa sổ mới = 1 tab sạch
  }
  return st.notepad;
}
// helper ngoài renderer không nhận `el` ⇒ nhắm instance MRU-newest (quy ước ADR-57)
function npS() { return notepadStateOf(winOfApp('notepad')); }
// `notepadFile` (binding tài liệu) vẫn là biến module: nó là nguồn persist 'notepadFile' của
// persistShell/hydrateShellState. Phase 7d bổ sung bản per-instance `P.file`; global giữ vai
// "tài liệu của instance MRU-newest" ⇒ persist không đổi một byte.
function npOpenExternal(dir, name, winId) {
  const id = winId || winOfApp('notepad') || 'notepad';
  launch(id);
  const w = windows.get(id);
  if (!w) return;
  const P = notepadStateOf(id);
  const ref = fsFileRef(dir, name);
  const existing = P.tabs.findIndex(t => t.file && (ref.id ? ref.id === t.file.id : ref.dir === t.file.dir && name === t.file.name));
  if (existing >= 0) P.active = existing;
  else {
    const tab = npNewTab(ref, null);
    if (P.tabs.length === 1 && !P.file && !npIsDirty(P)) P.tabs[0] = tab;
    else { P.tabs.push(tab); P.active = P.tabs.length - 1; }
  }
  if (sessionRestoreAllowed(id)) { notepadFile = P.file; persistShell(); }
  npPersistSession();
  renderAppBody(id, w.el.querySelector('.app-body'));
}
let npView = null;              // {zoom,wrap,statusBar,font,fontSize} — PER-APP (ADR-57 §B.5)
const NP_FONTS = ['Consolas', 'Cascadia Mono', 'Segoe UI', 'Courier New'];
function npViewGet() {
  if (!npView) npView = uiGet('npView', null) || { zoom: 100, wrap: true, statusBar: true, font: 'Consolas', fontSize: 13 };
  return npView;
}
function documentLocation(ref) {
  if (!ref) return null;
  const located = fsLocateFile(store.get().fs, ref);
  if (located) { ref.dir = located.dir; ref.name = located.file.name; }
  return located;
}
async function saveConflict(name, saveCopy) {
  const answer = await w11Dialog({ title: 'File changed on disk', icon: 'copy',
    body: `<b>${esc(name)}</b> was saved elsewhere after you opened it. Save a copy to keep your edits.`,
    buttons: [{ label: 'Save a copy', primary: true, value: 'copy' }, { label: 'Cancel', value: 'cancel' }],
  });
  return answer === 'copy' ? saveCopy() : false;
}
function commitDocument(dir, name, content) {
  const result = saveDocument(dir, name, content);
  if (!result.saved) {
    reportFileWriteFailure(result, `${name} was not saved. Your edits are still open. Free space or copy your edits before closing.`);
  }
  return result.file;
}
function reportFileWriteFailure(result, body) {
  showToast({ title: result.full ? 'Storage full' : 'Save failed', body });
}
addEventListener('draft-backup-failed', () => {
  if (visible) showToast({ title: 'Draft backup failed', body: 'Browser storage is unavailable. Keep this tab open and copy your edits before closing.' });
});
function conflictName(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) + ' (conflict)' + name.slice(dot) : name + ' (conflict)';
}
function secondaryEditorIds(app, closingId) {
  return winsOfApp(app).filter(id => !sessionRestoreAllowed(id) &&
    (closingId ? id === closingId : !windows.get(id)?._closing));
}
function npPendingTabs(closingId) {
  return secondaryEditorIds('notepad', closingId).flatMap(id => notepadStateOf(id).tabs.filter(npTabDirty));
}
function idePendingTabs(closingId) {
  return secondaryEditorIds('code', closingId).flatMap(id => ideStateOf(id).tabs.filter(ideIsDirty));
}
function recoverEditorDrafts(closingId) {
  const notes = npPendingTabs(closingId);
  for (const tab of notes) {
    tab.recovered = true;
    npState0.tabs.push(tab);
  }
  if (notes.length) {
    npPersistSession();
    const primary = windows.get('notepad');
    if (closingId && primary && !primary._closing) renderAppBody('notepad', primary.el.querySelector('.app-body'));
  }
  const pendingCode = idePendingTabs(closingId).filter(tab => !ideState0.tabs.includes(tab));
  const activeCode = ideState0.open;
  ideState0.tabs.push(...new Set(pendingCode));
  ideState0.open ??= ideState0.tabs[0] ?? null;
  if (pendingCode.length && closingId) {
    const primary = windows.get('code');
    const api = primary && !primary._closing && primary.el.querySelector('.app-body').__ideApi;
    if (activeCode) api?.refreshAll();
    else api?.openTab(ideState0.open);
  }
  if (ideState0.tabs.length) persistIde();
  phRecoverDrafts(closingId);
}
function npDiskText(P = npS()) { return documentLocation(P.file)?.file.content ?? null; }
function npIsDirty(P = npS()) { return npTabDirty(P.tabs[P.active]); }
function npAcceptDisk(tab, file) {
  tab.buf = tab.savedText = file.content ?? '';
  tab.revision = fsRevision(file);
}
function npPersistSession() {
  const tabs = [...new Set([...npState0.tabs, ...npPendingTabs()])];
  uiSet('npSession', { active: npState0.active, tabs: tabs.map(t => ({
    file: t.file, buf: npTabDirty(t) ? t.buf : null, revision: t.revision,
    recovered: t.recovered || !npState0.tabs.includes(t),
  })) });
}
// ADR-60: dirty của MỘT tab bất kỳ (nhãn tab phải hiện ● kể cả khi tab đó không active).
// Dùng lại ĐÚNG quy tắc derived của ADR-14 — không thêm cờ dirty rời.
function npTabDirty(t) {
  if (!t || t.buf === null || t.buf === undefined) return false;
  const disk = npDiskText(t);
  return t.buf !== disk && t.buf !== t.savedText;
}
function renderNotepad(el, s) {
  // ADR-57 Phase 7d: document state của CHÍNH cửa sổ này
  const P = notepadStateOf(winIdOfEl(el));
  // seed lazy binding tài liệu từ global (nguồn hydrate ADR-14 'notepadFile' chạy trước mọi render)
  if (P.file === undefined) {
    const session = uiGet('npSession', null);
    if (Array.isArray(session?.tabs) && session.tabs.length) {
      P.tabs = session.tabs.map(t => {
        const tab = npNewTab(t?.file ?? null, typeof t?.buf === 'string' ? t.buf : null);
        tab.recovered = !!t?.recovered;
        if (tab.buf !== null && tab.file) tab.revision = t.revision ?? null;
        return tab;
      });
      P.active = Number.isInteger(session.active) && P.tabs[session.active] ? session.active : 0;
    } else {
      const old = session ? session.file : notepadFile;
      P.file = old && !old.id ? fsFileRef(old.dir, old.name) : old;
      P.buf = typeof session?.buf === 'string' ? session.buf : null;
      if (P.buf !== null && P.file) {
        P.tabs[P.active].revision = null;
        P.tabs[P.active].savedText = undefined;
      }
    }
  }
  const v = npViewGet();
  // hydrate buffer: session hot-exit → disk → ''
  // ADR-61: CHỈ instance primary được khôi phục `npSession`; cửa sổ thứ hai mở phiên mới.
  const target = documentLocation(P.file);
  if (target && (P.buf === null || !npIsDirty(P))) npAcceptDisk(P.tabs[P.active], target.file);
  else if (P.buf === null) P.buf = '';
  const title = () => {
    const dirty = npIsDirty(P);
    const missing = P.file?.id && !documentLocation(P.file);
    return (P.file?.name || 'Untitled') + (missing ? ' (missing)' : '') + (dirty ? ' \u25cf' : '');
  };
  // ADR-60: nhãn của MỘT tab bất kỳ — dirty tính theo chính tab đó, không theo tab đang mở.
  const tabLabel = t => (t.file?.name || 'Untitled') + (t.recovered ? ' (recovered)' : '') + (npTabDirty(t) ? ' \u25cf' : '');
  // ADR-60: thanh tab hiện khi có ≥2 tab (Notepad Win11 ẩn khi chỉ một — cùng quy ước ADR-40).
  const tabsHtml = P.tabs.length > 1 ? `
    <div class="np-tabs">
      ${P.tabs.map((t, i) => `<div class="np-tab ${i === P.active ? 'act' : ''}" data-nptab="${i}" title="${escT(t.file?.name || 'Untitled')}">
          <span class="np-tab-nm">${esc(tabLabel(t))}</span>
          <button class="np-tab-x" data-nptabx="${i}" title="Close tab (Ctrl+W)">${fi('close', 10)}</button>
        </div>`).join('')}
      <button class="np-tab-new" id="npTabNew" title="New tab (Ctrl+T)">${fi('plus', 13)}</button>
    </div>` : '';
  el.innerHTML = `
    ${tabsHtml}
    <div class="np-menu">
      <span data-m="file">File</span><span data-m="edit">Edit</span><span data-m="view">View</span>
      <span class="np-gear" id="npGear" title="Settings">${fi('gear', 13)}</span>
      <span class="np-title" style="margin-left:auto;color:var(--app-muted);font-size:11.5px">${esc(title())}</span>
    </div>
    <div class="np-findbar" id="npFindBar" style="display:${P.find.open ? '' : 'none'}"></div>
    <textarea class="np-area" id="npArea" spellcheck="false"></textarea>
    <div class="np-status" id="npStatus" style="display:${v.statusBar ? '' : 'none'}"></div>`;
  const ta = el.querySelector('#npArea');
  ta.value = P.buf;
  // ─── partial refreshers (KHÔNG re-render → không mất buffer/undo) ───
  const applyView = () => {
    const v2 = npViewGet();
    ta.style.fontSize = (v2.fontSize * v2.zoom / 100) + 'px';
    ta.style.fontFamily = `'${v2.font}', ui-monospace, monospace`;
    ta.style.whiteSpace = v2.wrap ? 'pre-wrap' : 'pre';
    ta.style.overflowX = v2.wrap ? 'hidden' : 'auto';
    ta.setAttribute('wrap', v2.wrap ? 'soft' : 'off');
    el.querySelector('#npStatus').style.display = v2.statusBar ? '' : 'none';
    refreshStatus();
  };
  // ADR-60: nhãn tab phải theo kịp refresh TỪNG PHẦN của ADR-14 (doSave/doSaveAs cố tình KHÔNG
  // re-render toàn bộ để giữ buffer + undo + caret). Cập nhật tại chỗ, không dựng lại DOM.
  const refreshTabs = () => {
    el.querySelectorAll('[data-nptab]').forEach(x => {
      const t = P.tabs[+x.dataset.nptab];
      if (!t) return;
      const nm = x.querySelector('.np-tab-nm');
      if (nm) nm.textContent = tabLabel(t);
      x.title = t.file?.name || 'Untitled';
    });
  };
  const refreshTitle = () => { const t = el.querySelector('.np-title'); if (t) t.textContent = title(); refreshTabs(); };
  el.__refreshFileLabels = () => {
    const before = P.buf;
    let synced = false;
    for (const tab of P.tabs) {
      const target = documentLocation(tab.file);
      if (target && tab.buf !== null && tab.revision !== fsRevision(target.file) && !npTabDirty(tab)) {
        npAcceptDisk(tab, target.file);
        synced = true;
      }
    }
    if (before !== P.buf) { ta.value = P.buf; refreshStatus(); }
    if (synced) npPersistSession();
    refreshTitle();
  };
  const refreshStatus = () => {
    const stEl = el.querySelector('#npStatus');
    if (!stEl) return;
    const upto = ta.value.slice(0, ta.selectionStart);
    const ln = upto.split('\n').length;
    const col = upto.length - upto.lastIndexOf('\n');
    const selLen = ta.selectionEnd - ta.selectionStart;
    const words = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
    const lines = ta.value ? ta.value.split('\n').length : 0;
    stEl.innerHTML = `<span id="npLnCol">Ln ${ln}, Col ${col}${selLen ? ` (${selLen} selected)` : ''}</span>
      <span style="margin-left:auto">${lines} line${lines === 1 ? '' : 's'}</span>
      <span>${words} word${words === 1 ? '' : 's'}</span>
      <span>${ta.value.length} characters</span>
      <span id="npZoomLbl" title="Reset zoom (Ctrl+0)">${npViewGet().zoom}%</span><span>Windows (CRLF)</span><span>UTF-8</span>`;
    const zl = stEl.querySelector('#npZoomLbl');
    if (zl) { zl.style.cursor = 'default'; zl.onclick = () => { audio.click(); setZoom(100); }; }
    const lc = stEl.querySelector('#npLnCol');
    if (lc) { lc.style.cursor = 'default'; lc.onclick = () => { audio.click(); doGoTo(); }; }
  };
  const setZoom = z => { npViewGet().zoom = Math.max(10, Math.min(500, z)); uiSet('npView', npView); applyView(); };
  // ─── document ops ───
  const doSave = async (text = ta.value) => {
    audio.click();
    const target = documentLocation(P.file);
    if (!target || !fsWritable(target.dir)) return doSaveAs(text);
    const tab = P.tabs[P.active];
    if (!npTabDirty(tab)) return true;
    if (tab.revision !== fsRevision(target.file)) {
      return saveConflict(target.file.name, () => doSaveAs(text, conflictName(target.file.name)));
    }
    if (!commitDocument(target.dir, target.file.name, text)) return false;
    npAcceptDisk(tab, target.file);
    npPersistSession(); refreshTitle();
    return true;
  };
  const doSaveAs = async (text = ta.value, suggestedName = P.file?.name || '*.txt') => {
    const res = await w11Dialog({
      title: 'Save As', icon: 'paste',
      body: `${P.file && !documentLocation(P.file) ? '<p>The original file is missing. Save your edits to another file.</p>' : ''}<div style="margin-bottom:6px;color:var(--app-muted)">Save in: <b>C:\\Users\\user\\Documents</b></div>File name:`,
      input: { value: suggestedName, select: 'stem' },
      buttons: [{ label: 'Save', primary: true, value: 'save' }, { label: 'Cancel', value: 'cancel' }],
    });
    if (res.value !== 'save') return false;
    const name = (res.input || '').trim();
    const err = validateRename(name);
    if (err) {
      await w11Dialog({ title: 'Save As', icon: 'rename', body: esc(err),
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
      return false;
    }
    const existing = fsResolve(store.get().fs, 'Documents/' + name);
    if (existing?.type === 'folder') {
      await w11Dialog({ title: 'Save As', body: `A folder named <b>${esc(name)}</b> already exists.`,
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
      return false;
    }
    const existingRevision = fsRevision(existing);
    if (existing && (existing !== documentLocation(P.file)?.file || P.tabs[P.active].revision !== existingRevision)) {
      const ow = await w11Dialog({ title: 'Confirm Save As', icon: 'copy',
        body: `<b>${esc(name)}</b> already exists.<br>Do you want to replace it?`,
        buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
      if (ow !== 'yes') return false;
    }
    if ((fsResolve(store.get().fs, 'Documents/' + name) || null) !== existing || fsRevision(existing) !== existingRevision) {
      showToast({ title: 'Notepad', body: 'The destination changed. Your draft is still open.' });
      return false;
    }
    const saved = commitDocument('Documents', name, text);
    if (!saved) return false;
    P.file = fsFileRef('Documents', name);
    npAcceptDisk(P.tabs[P.active], saved);
    if (sessionRestoreAllowed(winIdOfEl(el))) notepadFile = P.file;
    persistShell(); npPersistSession(); refreshTitle();
    return true;
  };
  // ═══ SAVE-GUARD pipeline (ADR-14): New/Open khi dirty → Save/Don't Save/Cancel ═══
  const npGuardDirty = async (text = ta.value) => {
    P.buf = text;
    if (!npIsDirty(P)) return true;
    const v2 = await w11Dialog({ title: 'Notepad', icon: 'notepad',
      body: `Do you want to save changes to <b>${esc(P.file?.name || 'Untitled')}</b>?`,
      buttons: [{ label: 'Save', primary: true, value: 'save' }, { label: "Don't Save", value: 'nosave' }, { label: 'Cancel', value: 'cancel' }] });
    if (v2 === 'cancel' || v2 === undefined) return false;
    if (v2 === 'save') return doSave(text);
    return true;   // nosave
  };
  const openDoc = (dir, name) => {
    P.file = name ? fsFileRef(dir, name) : null;
    P.tabs[P.active].savedText = name ? undefined : '';
    P.tabs[P.active].revision = P.file?.revision;
    notepadFile = P.file;                 // ADR-14: persistShell/'notepadFile' đọc global
    P.buf = null; P.find = { open: false, replace: false, q: '', r: '', mcase: false };
    persistShell(); npPersistSession();
    renderNotepad(el, store.get());
    // track recent (shared key — Start Recommended/jump list tự thấy)
    if (name) {
      const rec = uiGet('recentFiles', []).filter(r => !(r.name === name && r.dir === dir));
      rec.unshift({ name, dir, t: Date.now() });
      uiSet('recentFiles', rec.slice(0, 10));
    }
  };
  const doNew = async () => { if (await npGuardDirty()) openDoc('Documents', null); };
  // ADR-36: Notepad là consumer ĐẦU TIÊN của Print Service. Không tự render/paginate —
  // chỉ nộp job (title + text hiện trong buffer) cho cửa in duy nhất.
  const npDoPrint = () => prtPrintDialog({
    title: P.file?.name || 'Untitled',
    text: ta.value,
    dir: P.file?.dir || 'Documents',
  });
  const doOpen = async () => {
    if (!await npGuardDirty()) return;
    const docs = fsList(store.get().fs, 'Documents').filter(x => x.type !== 'folder');
    const recent = uiGet('recentFiles', []).filter(r => fsList(store.get().fs, r.dir).some(x => x.type !== 'folder' && x.name === r.name)).slice(0, 5);
    const r0 = el.querySelector('[data-m="file"]').getBoundingClientRect();
    showCtxMenu(r0.left, r0.bottom + 2, [
      ...(recent.length ? [
        { label: '<b style="font-size:11.5px;color:var(--app-muted)">Recent</b>', disabled: true },
        ...recent.map(r => ({ icon: 'file', label: esc(r.name), action: () => openDoc(r.dir, r.name) })),
        { sep: true }] : []),
      { label: '<b style="font-size:11.5px;color:var(--app-muted)">Documents</b>', disabled: true },
      ...(docs.length ? docs.map(d2 => ({ icon: 'file', label: esc(d2.name), action: () => openDoc('Documents', d2.name) }))
        : [{ label: '(empty)', disabled: true }]),
    ]);
  };
  // ═══ FIND / REPLACE BAR (Notepad 11) ═══
  // Esc thuộc về cửa sổ Notepad: đóng find bar (hoạt động cả khi caret đang ở textarea).
  winOnEscape(el, () => { if (P.find.open) { P.find.open = false; renderFindBar(); return true; } return false; });
  const renderFindBar = () => {
    const fb = el.querySelector('#npFindBar');
    fb.style.display = P.find.open ? '' : 'none';
    if (!P.find.open) { ta.focus(); return; }
    fb.innerHTML = `
      <div class="np-find-row">
        <input id="npFq" placeholder="Find" value="${escT(P.find.q)}">
        <button id="npFPrev" title="Previous (Shift+F3)">${fi('chevU', 12)}</button>
        <button id="npFNext" title="Next (F3)">${fi('chevD', 12)}</button>
        <button id="npFCase" class="${P.find.mcase ? 'on' : ''}" title="Match case">Aa</button>
        <span id="npFCount"></span>
        <button id="npFClose" title="Close (Esc)">${fi('close', 12)}</button>
      </div>
      ${P.find.replace ? `<div class="np-find-row">
        <input id="npRq" placeholder="Replace with" value="${escT(P.find.r)}">
        <button id="npROne">Replace</button>
        <button id="npRAll">Replace All</button>
      </div>` : ''}`;
    const fq = fb.querySelector('#npFq');
    const matches = () => {
      const q = P.find.mcase ? P.find.q : P.find.q.toLowerCase();
      const hay = P.find.mcase ? ta.value : ta.value.toLowerCase();
      if (!q) return [];
      const out = []; let i = 0;
      while ((i = hay.indexOf(q, i)) >= 0 && out.length < 999) { out.push(i); i += q.length; }
      return out;
    };
    const updCount = () => {
      const m = matches();
      fb.querySelector('#npFCount').textContent = P.find.q ? (m.length ? `${m.length} matches` : 'No matches') : '';
    };
    const jump = dirn => {
      const m = matches();
      if (!m.length) { updCount(); return; }
      const cur = ta.selectionStart;
      let t;
      if (dirn > 0) t = m.find(x => x > cur - 1 && x >= (ta.selectionEnd === cur ? cur : cur + 1)) ?? m.find(x => x >= ta.selectionEnd) ?? m[0];
      else t = [...m].reverse().find(x => x < cur) ?? m[m.length - 1];
      ta.setSelectionRange(t, t + P.find.q.length);
      ta.blur(); ta.focus();   // scroll selection into view
      fq.focus();
      updCount(); refreshStatus();
    };
    fq.oninput = () => { P.find.q = fq.value; updCount(); };
    fq.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter') jump(1);
      if (e.key === 'Escape') { P.find.open = false; renderFindBar(); }
      if (e.key === 'F3') { e.preventDefault(); jump(e.shiftKey ? -1 : 1); }
    };
    fb.querySelector('#npFNext').onclick = () => jump(1);
    fb.querySelector('#npFPrev').onclick = () => jump(-1);
    fb.querySelector('#npFCase').onclick = () => { P.find.mcase = !P.find.mcase; renderFindBar(); };
    fb.querySelector('#npFClose').onclick = () => { P.find.open = false; renderFindBar(); };
    if (P.find.replace) {
      const rq = fb.querySelector('#npRq');
      rq.oninput = () => { P.find.r = rq.value; };
      rq.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { P.find.open = false; renderFindBar(); } };
      fb.querySelector('#npROne').onclick = () => {
        if (!P.find.q) return;
        const selTxt = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        const eq = P.find.mcase ? selTxt === P.find.q : selTxt.toLowerCase() === P.find.q.toLowerCase();
        if (eq) { ta.setRangeText(P.find.r, ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
        jump(1);
      };
      fb.querySelector('#npRAll').onclick = () => {
        if (!P.find.q) return;
        const m = matches();
        if (!m.length) return;
        // thay từ cuối về đầu để giữ offset — qua setRangeText để textarea giữ undo
        for (let k = m.length - 1; k >= 0; k--) ta.setRangeText(P.find.r, m[k], m[k] + P.find.q.length);
        ta.dispatchEvent(new Event('input'));
        updCount();
      };
    }
    setTimeout(() => { fq.focus(); fq.setSelectionRange(fq.value.length, fq.value.length); }, 20);
  };
  const openFind = withReplace => {
    P.find.open = true; P.find.replace = withReplace;
    const selTxt = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    if (selTxt && !selTxt.includes('\n')) P.find.q = selTxt;
    renderFindBar();
  };
  // ═══ GO TO (Ctrl+G) ═══
  const doGoTo = async () => {
    const res = await w11Dialog({ title: 'Go To Line', icon: 'info',
      body: 'Line number:', input: { value: String(ta.value.slice(0, ta.selectionStart).split('\n').length) },
      buttons: [{ label: 'Go To', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value !== 'ok') return;
    const n = parseInt(res.input, 10);
    const lines = ta.value.split('\n');
    if (!isFinite(n) || n < 1 || n > lines.length) {
      await w11Dialog({ title: 'Notepad - Goto Line', icon: 'info',
        body: 'The line number is beyond the total number of lines',
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
      return;
    }
    const pos = lines.slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0);
    ta.focus(); ta.setSelectionRange(pos, pos);
    refreshStatus();
  };
  // ═══ FONT SETTINGS (gear) ═══
  el.querySelector('#npGear').onclick = e => {
    e.stopPropagation(); audio.click();
    const r0 = e.currentTarget.getBoundingClientRect();
    const v2 = npViewGet();
    showCtxMenu(r0.left, r0.bottom + 2, [
      { label: '<b style="font-size:11.5px;color:var(--app-muted)">Font family</b>', disabled: true },
      ...NP_FONTS.map(fnt => ({ label: fnt, check: v2.font === fnt, action: () => { v2.font = fnt; uiSet('npView', npView); applyView(); } })),
      { sep: true },
      { label: '<b style="font-size:11.5px;color:var(--app-muted)">Font size</b>', disabled: true },
      ...[11, 12, 13, 14, 16, 18].map(sz => ({ label: String(sz), check: v2.fontSize === sz, action: () => { v2.fontSize = sz; uiSet('npView', npView); applyView(); } })),
    ]);
  };
  // ═══ MENUS ═══
  const menus = {
    file: btn => showCtxMenu(btn.getBoundingClientRect().left, btn.getBoundingClientRect().bottom + 2, [
      { label: 'New', shortcut: 'Ctrl+N', action: doNew },
      { label: 'New tab', shortcut: 'Ctrl+T', action: () => npNewTabOp() },   // ADR-60
      { label: 'New window', shortcut: 'Ctrl+Shift+N', action: () => launch('notepad', { newInstance: true }) },
      { label: 'Open\u2026', shortcut: 'Ctrl+O', action: doOpen },
      { label: 'Save', shortcut: 'Ctrl+S', action: doSave },
      { label: 'Save as\u2026', shortcut: 'Ctrl+Shift+S', action: doSaveAs },
      { label: 'Save all', disabled: !P.tabs.some(t => npTabDirty(t)), action: () => npSaveAll() },
      { sep: true },
      { label: 'Page setup\u2026', action: () => prtPageSetupDialog() },   // ADR-36
      { label: 'Print\u2026', shortcut: 'Ctrl+P', action: () => npDoPrint() },
      { sep: true },
      { label: 'Exit', action: () => windows.get(winOfApp('notepad'))?.el.querySelector('[data-c="x"]').click() },
    ]),
    edit: btn => showCtxMenu(btn.getBoundingClientRect().left, btn.getBoundingClientRect().bottom + 2, [
      { label: 'Undo', shortcut: 'Ctrl+Z', action: () => { ta.focus(); document.execCommand('undo'); } },
      { sep: true },
      { label: 'Cut', shortcut: 'Ctrl+X', action: () => {
          const t = ta.value.slice(ta.selectionStart, ta.selectionEnd);
          if (t) clipPush('text', t, t);
          ta.focus(); document.execCommand('cut'); } },
      { label: 'Copy', shortcut: 'Ctrl+C', action: () => {
          const t = ta.value.slice(ta.selectionStart, ta.selectionEnd);
          if (t) clipPush('text', t, t);
          ta.focus(); document.execCommand('copy'); } },
      { label: 'Paste', shortcut: 'Ctrl+V', action: async () => {
          ta.focus();
          try { const t = await navigator.clipboard.readText();
            const st0 = ta.selectionStart, en = ta.selectionEnd;
            ta.setRangeText(t, st0, en, 'end'); ta.dispatchEvent(new Event('input'));
          } catch { document.execCommand('paste'); } } },
      { label: 'Delete', shortcut: 'Del', action: () => { ta.focus(); ta.setRangeText('', ta.selectionStart, ta.selectionEnd, 'start'); ta.dispatchEvent(new Event('input')); } },
      { sep: true },
      { label: 'Find\u2026', shortcut: 'Ctrl+F', action: () => openFind(false) },
      { label: 'Find next', shortcut: 'F3', disabled: !P.find.q, action: () => { if (P.find.open) el.querySelector('#npFNext')?.click(); } },
      { label: 'Replace\u2026', shortcut: 'Ctrl+H', action: () => openFind(true) },
      { label: 'Go to\u2026', shortcut: 'Ctrl+G', action: doGoTo },
      { sep: true },
      { label: 'Select all', shortcut: 'Ctrl+A', action: () => { ta.focus(); ta.select(); } },
      { label: 'Time/Date', shortcut: 'F5', action: () => {
          ta.focus();
          const now = new Date();
          const stamp = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + ' ' + now.toLocaleDateString();
          ta.setRangeText(stamp, ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } },
    ]),
    view: btn => showCtxMenu(btn.getBoundingClientRect().left, btn.getBoundingClientRect().bottom + 2, [
      { label: 'Zoom', submenu: [
          { label: 'Zoom in', shortcut: 'Ctrl+Plus', action: () => setZoom(npViewGet().zoom + 10) },
          { label: 'Zoom out', shortcut: 'Ctrl+Minus', action: () => setZoom(npViewGet().zoom - 10) },
          { label: 'Restore default zoom', shortcut: 'Ctrl+0', action: () => setZoom(100) },
        ] },
      { label: 'Status bar', check: npViewGet().statusBar, action: () => { npViewGet().statusBar = !npViewGet().statusBar; uiSet('npView', npView); applyView(); } },
      { label: 'Word wrap', check: npViewGet().wrap, action: () => { npViewGet().wrap = !npViewGet().wrap; uiSet('npView', npView); applyView(); } },
    ]),
  };
  // ═══ ADR-60: TAB OPS — mọi thao tác qua P.tabs/P.active (source of truth duy nhất) ═══
  const npSwitchTab = (i) => {
    if (i === P.active || i < 0 || i >= P.tabs.length) return;
    P.buf = ta.value;                 // chốt buffer tab đang rời (accessor ⇒ ghi vào đúng tab)
    P.active = i;
    npPersistSession();
    renderNotepad(el, store.get());
  };
  const npNewTabOp = () => {
    P.buf = ta.value;
    P.tabs.push(npNewTab(null, ''));  // tab mới = Untitled rỗng (không hydrate từ npSession)
    P.active = P.tabs.length - 1;
    npPersistSession();
    renderNotepad(el, store.get());
  };
  const npSaveAll = async () => {
    P.buf = ta.value;
    const prev = P.active;
    for (let i = 0; i < P.tabs.length; i++) {
      const t = P.tabs[i];
      if (!npTabDirty(t)) continue;
      P.active = i;
      if (!await doSave(t.buf)) break;
    }
    P.active = prev;
    notepadFile = P.file;
    persistShell();
    npPersistSession();
    refreshFilesWin();
    renderNotepad(el, store.get());
  };
  const npCloseTab = async (i) => {
    if (i < 0 || i >= P.tabs.length) return;
    if (i === P.active) P.buf = ta.value;
    // save-guard ADR-14 áp cho ĐÚNG tab bị đóng (kể cả tab không active)
    if (npTabDirty(P.tabs[i])) {
      const prev = P.active;
      P.active = i;                   // trỏ tạm để dialog/doSave thao tác đúng tài liệu
      const ok = await npGuardDirty(P.buf);
      if (!ok) { P.active = prev; renderNotepad(el, store.get()); return; }
      P.active = prev;
    }
    P.tabs.splice(i, 1);
    if (!P.tabs.length) P.tabs.push(npNewTab(null, ''));       // Notepad luôn còn ≥1 tab
    if (P.active > i) P.active--;
    if (P.active >= P.tabs.length) P.active = P.tabs.length - 1;
    notepadFile = P.file;
    persistShell();
    npPersistSession();
    renderNotepad(el, store.get());
  };
  el.querySelectorAll('[data-nptab]').forEach(x => {
    x.onclick = e => {
      if (e.target.closest('.np-tab-x')) return;
      audio.click(); npSwitchTab(+x.dataset.nptab);
    };
    // chuột giữa đóng tab (Windows/trình duyệt)
    x.onauxclick = e => {
      if (e.button !== 1) return;
      e.preventDefault(); e.stopPropagation(); npCloseTab(+x.dataset.nptab);
    };
    x.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const i = +x.dataset.nptab;
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'close', label: 'Close tab', shortcut: 'Ctrl+W', action: () => npCloseTab(i) },
        { icon: 'close', label: 'Close other tabs', disabled: P.tabs.length < 2, action: async () => {
          for (let k = P.tabs.length - 1; k >= 0; k--) if (k !== i) await npCloseTab(k);
        } },
        { icon: 'close', label: 'Close tabs to the right', disabled: i >= P.tabs.length - 1, action: async () => {
          for (let k = P.tabs.length - 1; k > i; k--) await npCloseTab(k);
        } },
        { sep: true },
        { icon: 'plus', label: 'New tab', shortcut: 'Ctrl+T', action: () => npNewTabOp() },
      ]);
    };
  });
  el.querySelectorAll('[data-nptabx]').forEach(x => x.onclick = e => {
    e.stopPropagation(); audio.click(); npCloseTab(+x.dataset.nptabx);
  });
  const tabNewBtn = el.querySelector('#npTabNew');
  if (tabNewBtn) tabNewBtn.onclick = () => { audio.click(); npNewTabOp(); };
  el.querySelectorAll('.np-menu [data-m]').forEach(mb => mb.onclick = e => {
    e.stopPropagation(); audio.click(); menus[mb.dataset.m](mb);
  });
  // ═══ KEYBOARD (ADR-38) ═══
  // BUG (đo được, probe-appkeys.mjs): toàn bộ phím tắt trước đây gắn ở `ta.onkeydown`.
  // focusWin() (ADR-31) đặt DOM focus vào `.app-body`, nên sau khi đóng dialog/menu hoặc
  // click title bar thì Ctrl+S/O/P/F CHẾT IM LẶNG. Explorer vốn gắn ở `el.onkeydown` — đúng.
  // Fix: LỆNH của app sống ở MỨC CỬA SỔ; textarea chỉ giữ việc thuộc về ô nhập (caret).
  const npCommandKeys = e => {
    if (e.ctrlKey && !e.shiftKey && e.key === 's') { e.preventDefault(); doSave(); return true; }
    if (e.ctrlKey && e.shiftKey && (e.key === 'S' || e.key === 's')) { e.preventDefault(); doSaveAs(); return true; }
    if (e.ctrlKey && e.key === 'o') { e.preventDefault(); doOpen(); return true; }
    // ADR-60: Ctrl+T = TAB mới · Ctrl+W = đóng tab (Notepad Win11)
    if (e.ctrlKey && !e.shiftKey && e.key === 't') { e.preventDefault(); npNewTabOp(); return true; }
    if (e.ctrlKey && !e.shiftKey && e.key === 'w') { e.preventDefault(); npCloseTab(P.active); return true; }
    if (e.ctrlKey && e.key === 'Tab') {   // vòng qua các tab
      e.preventDefault();
      npSwitchTab((P.active + (e.shiftKey ? P.tabs.length - 1 : 1)) % P.tabs.length);
      return true;
    }
    // ADR-57 Phase 8: Ctrl+Shift+N = CỬA SỔ MỚI (Notepad Win11); Ctrl+N = tài liệu mới trong
    // cửa sổ này. Phải đứng TRƯỚC nhánh Ctrl+N vì `e.key` khi giữ Shift là 'N'.
    if (e.ctrlKey && e.shiftKey && (e.key === 'N' || e.key === 'n')) {
      e.preventDefault(); launch('notepad', { newInstance: true }); return true;
    }
    if (e.ctrlKey && e.key === 'n') { e.preventDefault(); doNew(); return true; }
    if (e.ctrlKey && e.key === 'p') { e.preventDefault(); npDoPrint(); return true; }   // ADR-36
    if (e.ctrlKey && e.key === 'f') { e.preventDefault(); openFind(false); return true; }
    if (e.ctrlKey && e.key === 'h') { e.preventDefault(); openFind(true); return true; }
    if (e.ctrlKey && e.key === 'g') { e.preventDefault(); doGoTo(); return true; }
    if (e.key === 'F3') { e.preventDefault(); if (P.find.open) (e.shiftKey ? el.querySelector('#npFPrev') : el.querySelector('#npFNext'))?.click(); return true; }
    if (e.key === 'Escape' && P.find.open) { e.preventDefault(); P.find.open = false; renderFindBar(); return true; }
    if (e.ctrlKey && (e.key === '=' || e.key === '+')) { e.preventDefault(); setZoom(npViewGet().zoom + 10); return true; }
    if (e.ctrlKey && e.key === '-') { e.preventDefault(); setZoom(npViewGet().zoom - 10); return true; }
    if (e.ctrlKey && e.key === '0') { e.preventDefault(); setZoom(100); return true; }
    return false;
  };
  // mức CỬA SỔ — chạy kể cả khi focus đang ở .app-body (đúng pattern Explorer ADR-7)
  el.tabIndex = 0;
  el.onkeydown = e => {
    e.stopPropagation();                       // ADR-31: cửa sổ sở hữu phím, không rơi xuống desktop
    if (isTextEntry(e.target) && e.target !== ta) return;   // ô nhập khác (find bar) tự xử lý
    npCommandKeys(e);
  };
  ta.onkeydown = e => {
    e.stopPropagation();
    // thuộc về CARET/selection nên phải ở textarea, không nâng lên cửa sổ
    if (e.ctrlKey && (e.key === 'c' || e.key === 'x')) {
      const t = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (t) clipPush('text', t, t);
    }
    if (npCommandKeys(e)) return;
    if (e.key === 'F5') { e.preventDefault();
      const now = new Date();
      const stamp = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + ' ' + now.toLocaleDateString();
      ta.setRangeText(stamp, ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); return; }
  };
  ta.addEventListener('keyup', refreshStatus);
  ta.addEventListener('click', refreshStatus);
  // typing: buffer là source of truth + dirty derived + hot-exit persist (debounce qua uiSet)
  ta.oninput = () => {
    audio.keyTap();
    P.buf = ta.value;
    refreshTitle();
    npPersistSession();
    refreshStatus();
  };
  applyView();
  refreshStatus();
  if (P.find.open) renderFindBar();
  else appKeyBridge(el, () => el.querySelector('#npArea'));
}



﻿// ============================================================
// CALCULATOR (ADR-15 COMPLETION) — extracted from desktop.js
// ============================================================
// ═══════════════ CALCULATOR (ADR-15 COMPLETION) ═══════════════
// State machine tuần tự KHÔNG precedence (đúng Windows Standard: 2+3×4=20).
// Thêm: lastOp/lastB (repeated equals), memory register, history, display formatter.
// ADR-57 Phase 7a — phân loại state theo §B.5:
//   PER-INSTANCE: thanh ghi đang tính (`calc`) + trạng thái mở flyout History (`calcHistOpen`)
//   PER-APP:      calcMode / calcHist / calcMem — Windows cũng CHIA SẺ giữa các cửa sổ
// `calc`/`calcHistOpen` giữ tên global làm "instance mặc định" (Phase 1-7: chỉ 1 cửa sổ);
// calcStateOf(winId) trả state của instance, seed LAZY từ global (U1 đã chứng minh an toàn).
const calc = { acc: null, op: null, out: '0', expr: '', fresh: true, done: false, lastOp: null, lastB: null };
let calcMem = null;          // memory register (MC/MR/MS/M+/M−) — persist · PER-APP
let calcHist = null;         // [{expr,result}] cap 20 — persist, lazy hydrate · PER-APP
let calcHistOpen = false;
// cửa đọc state per-instance của Calculator. Không có winId (gọi ngoài cửa sổ) ⇒ dùng global.
function calcStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return { calc, get histOpen() { return calcHistOpen; }, set histOpen(v) { calcHistOpen = v; } };
  if (!st.calc) {                       // seed lazy từ instance mặc định
    st.calc = { ...calc };
    st.histOpen = calcHistOpen;
  }
  return st;
}
function calcApply(a, op, b) {
  switch (op) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    case '÷': return b === 0 ? null : a / b;
    // ADR-52 — Scientific
    case 'xʸ': return Math.pow(a, b);
    case 'mod': return b === 0 ? null : a % b;
    // ADR-52 — Programmer (số nguyên, như Windows)
    case 'AND': return Math.trunc(a) & Math.trunc(b);
    case 'OR':  return Math.trunc(a) | Math.trunc(b);
    case 'XOR': return Math.trunc(a) ^ Math.trunc(b);
    case 'Lsh': return Math.trunc(a) << Math.trunc(b);
    case 'Rsh': return Math.trunc(a) >> Math.trunc(b);
  }
  return b;
}
function fmt(v) {
  if (v === null || !isFinite(v)) return 'Cannot divide by zero';
  return String(+v.toPrecision(12));
}
// ADR-15: DISPLAY FORMATTER — thousands separator CHỈ ở tầng render;
// calc.out giữ raw string (source of truth), phần thập phân đang gõ giữ nguyên văn
function fmtDisp(str) {
  // ADR-52: chỉ nhóm hàng nghìn ở hệ THẬP PHÂN. BIN/OCT/HEX mà chèn dấu phẩy thì
  // "11111111" thành "11,111,111" — sai hoàn toàn (đo được ở verify D8).
  if (calcModeGet() === 'programmer' && calcBase !== 10) return str;
  if (!/^-?\d+(\.\d*)?$/.test(str)) return str;    // error text / '0.' vẫn khớp nhánh dưới
  const neg = str.startsWith('-');
  const s0 = neg ? str.slice(1) : str;
  const dot = s0.indexOf('.');
  const intPart = dot < 0 ? s0 : s0.slice(0, dot);
  const rest = dot < 0 ? '' : s0.slice(dot);       // giữ '.5', '.', '.50' nguyên văn
  return (neg ? '-' : '') + (+intPart).toLocaleString('en-US') + rest;
}
function calcHydrate() {
  if (calcHist !== null) return;
  calcHist = uiGet('calcHist', []);
  calcMem = uiGet('calcMem', null);
}
// ═══ ADR-52: Scientific / Programmer modes (ADR-15 chỉ có Standard) ═══
let calcMode = null;                  // lazy hydrate: 'standard' | 'scientific' | 'programmer'
let calcBase = 10;                    // Programmer: 16 | 10 | 8 | 2
function calcModeGet() {
  if (calcMode === null) calcMode = uiGet('calcMode', 'standard');
  if (!['standard', 'scientific', 'programmer', 'converter'].includes(calcMode)) calcMode = 'standard';
  return calcMode;
}
// ═══ Unit converter (Windows Calculator) — bảng hệ số THẬT, quy đổi qua đơn vị gốc ═══
const CALC_CONV = {
  length: { label: 'Length', base: 'm', units: [
    ['Millimeters', 'mm', 0.001], ['Centimeters', 'cm', 0.01], ['Meters', 'm', 1],
    ['Kilometers', 'km', 1000], ['Inches', 'in', 0.0254], ['Feet', 'ft', 0.3048],
    ['Yards', 'yd', 0.9144], ['Miles', 'mi', 1609.344]] },
  mass: { label: 'Weight and mass', base: 'kg', units: [
    ['Grams', 'g', 0.001], ['Kilograms', 'kg', 1], ['Tonnes', 't', 1000],
    ['Ounces', 'oz', 0.028349523125], ['Pounds', 'lb', 0.45359237], ['Stone', 'st', 6.35029318]] },
  temperature: { label: 'Temperature', base: 'C', units: [
    ['Celsius', '°C', 1], ['Fahrenheit', '°F', 1], ['Kelvin', 'K', 1]] },
  volume: { label: 'Volume', base: 'L', units: [
    ['Milliliters', 'mL', 0.001], ['Liters', 'L', 1], ['Cubic meters', 'm³', 1000],
    ['Cups (US)', 'cup', 0.2365882365], ['Pints (US)', 'pt', 0.473176473],
    ['Gallons (US)', 'gal', 3.785411784]] },
  data: { label: 'Data', base: 'MB', units: [
    ['Bytes', 'B', 1 / 1048576], ['Kilobytes', 'KB', 1 / 1024], ['Megabytes', 'MB', 1],
    ['Gigabytes', 'GB', 1024], ['Terabytes', 'TB', 1048576]] },
  time: { label: 'Time', base: 's', units: [
    ['Milliseconds', 'ms', 0.001], ['Seconds', 's', 1], ['Minutes', 'min', 60],
    ['Hours', 'h', 3600], ['Days', 'd', 86400], ['Weeks', 'wk', 604800]] },
};
let calcConv = null;     // {cat, from, to, val} — persist
function calcConvGet() {
  if (!calcConv) {
    const d = uiGet('calcConv', null);
    calcConv = (d && CALC_CONV[d.cat]) ? d : { cat: 'length', from: 0, to: 2, val: '1' };
  }
  return calcConv;
}
function calcConvSet(patch) {
  calcConv = { ...calcConvGet(), ...patch };
  uiSet('calcConv', calcConv);
}
// Nhiệt độ không tuyến tính theo hệ số ⇒ quy đổi riêng, đúng công thức.
function calcConvert(cat, fromIdx, toIdx, v) {
  const spec = CALC_CONV[cat];
  if (!spec || !isFinite(v)) return NaN;
  const fu = spec.units[fromIdx], tu = spec.units[toIdx];
  if (!fu || !tu) return NaN;
  if (cat === 'temperature') {
    const c = fu[1] === '°C' ? v : fu[1] === '°F' ? (v - 32) * 5 / 9 : v - 273.15;
    return tu[1] === '°C' ? c : tu[1] === '°F' ? c * 9 / 5 + 32 : c + 273.15;
  }
  return v * fu[2] / tu[2];
}
function calcModeSet(m) {
  if (!['standard', 'scientific', 'programmer', 'converter'].includes(m)) return false;
  calcMode = m; uiSet('calcMode', m);
  if (m !== 'programmer') calcBase = 10;
  return true;
}
const CALC_PADS = {
  standard: ['%', 'CE', 'C', '⌫', '1/x', 'x²', '√x', '÷', '7', '8', '9', '×',
             '4', '5', '6', '−', '1', '2', '3', '+', '±', '0', '.', '='],
  scientific: ['x²', 'x³', 'xʸ', 'CE', 'C', '⌫', '√x', 'ln', 'log', '1/x', '±', '%',
               'sin', 'cos', 'tan', '7', '8', '9', '÷', 'n!', 'π', '4', '5', '6', '×',
               'e', 'exp', '1', '2', '3', '−', 'mod', '(', ')', '0', '.', '+', '='],
  programmer: ['A', 'B', 'CE', 'C', '⌫', '÷', 'D', 'E', 'F', '7', '8', '9', '×',
               'AND', 'OR', '4', '5', '6', '−', 'XOR', 'NOT', '1', '2', '3', '+',
               'Lsh', 'Rsh', '±', '0', '='],
};
const CALC_BASES = [['HEX', 16], ['DEC', 10], ['OCT', 8], ['BIN', 2]];
function calcFactorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) return null;
  let r = 1; for (let i = 2; i <= n; i++) r *= i; return r;
}
// Programmer: hiển thị theo base hiện hành, luôn làm việc trên số nguyên (như Windows)
function calcToBase(n, base) {
  const i = Math.trunc(n);
  if (!isFinite(i)) return '0';
  return (i < 0 ? '-' : '') + Math.abs(i).toString(base).toUpperCase();
}
function calcFromBase(str, base) {
  const neg = String(str).startsWith('-');
  const v = parseInt(String(str).replace('-', ''), base);
  return isNaN(v) ? 0 : (neg ? -v : v);
}
function calcPushHist(expr, result) {
  calcHist.unshift({ expr, result });
  if (calcHist.length > 20) calcHist.pop();
  uiSet('calcHist', calcHist);
}
// Unit converter — bàn phím số THẬT, kết quả tính tức thì, persist lựa chọn.
function renderCalcConverter(el) {
  const cv = calcConvGet();
  const spec = CALC_CONV[cv.cat];
  const raw = String(cv.val ?? '0');
  const v = parseFloat(raw.replace(/,/g, ''));
  const out = calcConvert(cv.cat, cv.from, cv.to, v);
  const fmtOut = (n) => !isFinite(n) ? '—'
    : Math.abs(n) >= 1e12 || (Math.abs(n) < 1e-6 && n !== 0) ? n.toExponential(6)
    : String(parseFloat(n.toPrecision(12)));
  const PAD = ['CE', 'C', '⌫', '7', '8', '9', '4', '5', '6', '1', '2', '3', '±', '0', '.'];
  el.innerHTML = `
    <div class="calc calc-conv" tabindex="0" id="calcRoot">
      <div class="calc-top">
        <select class="calc-mode-sel" id="calcModeSel" title="Calculator mode">
          ${[['standard', 'Standard'], ['scientific', 'Scientific'], ['programmer', 'Programmer'], ['converter', 'Unit converter']]
            .map(([m, l]) => `<option value="${m}" ${m === 'converter' ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <select class="calc-mode-sel" id="convCat" title="Category">
          ${Object.entries(CALC_CONV).map(([k, sp]) =>
            `<option value="${k}" ${k === cv.cat ? 'selected' : ''}>${esc(sp.label)}</option>`).join('')}
        </select></div>
      <div class="conv-row">
        <div class="conv-val" id="convFromVal">${esc(raw)}</div>
        <select class="conv-unit" id="convFrom">
          ${spec.units.map((u, i) => `<option value="${i}" ${i === cv.from ? 'selected' : ''}>${esc(u[0])} (${esc(u[1])})</option>`).join('')}
        </select></div>
      <div class="conv-row conv-to">
        <div class="conv-val" id="convToVal">${esc(fmtOut(out))}</div>
        <select class="conv-unit" id="convTo">
          ${spec.units.map((u, i) => `<option value="${i}" ${i === cv.to ? 'selected' : ''}>${esc(u[0])} (${esc(u[1])})</option>`).join('')}
        </select></div>
      <button class="conv-swap" id="convSwap" title="Swap units">⇅ Swap</button>
      <div class="calc-grid calc-grid-conv">
        ${PAD.map(k => `<button class="calc-k ${'0123456789.'.includes(k) ? 'num' : ''}" data-ck="${k}" tabindex="-1">${k}</button>`).join('')}
      </div>
    </div>`;
  const rerender = () => renderCalcConverter(el);
  el.querySelector('#calcModeSel').onchange = e => {
    calcMode = e.target.value; uiSet('calcMode', calcMode); audio.click(); renderCalc(el);
  };
  el.querySelector('#convCat').onchange = e => {
    calcConvSet({ cat: e.target.value, from: 0, to: Math.min(1, CALC_CONV[e.target.value].units.length - 1) });
    audio.click(); rerender();
  };
  el.querySelector('#convFrom').onchange = e => { calcConvSet({ from: +e.target.value }); rerender(); };
  el.querySelector('#convTo').onchange = e => { calcConvSet({ to: +e.target.value }); rerender(); };
  el.querySelector('#convSwap').onclick = () => {
    const c = calcConvGet(); calcConvSet({ from: c.to, to: c.from }); audio.click(); rerender();
  };
  const typeKey = (k) => {
    const c = calcConvGet();
    let t = String(c.val ?? '0');
    if (k === 'C' || k === 'CE') t = '0';
    else if (k === '⌫') t = t.length > 1 ? t.slice(0, -1) : '0';
    else if (k === '±') t = t.startsWith('-') ? t.slice(1) : (t === '0' ? t : '-' + t);
    else if (k === '.') { if (!t.includes('.')) t += '.'; }
    else t = (t === '0' ? '' : t) + k;
    calcConvSet({ val: t });
    rerender();
  };
  el.querySelectorAll('[data-ck]').forEach(b => b.onclick = () => { audio.click(); typeKey(b.dataset.ck); });
  const root = el.querySelector('#calcRoot');
  const converterKeys = e => {
    e.stopPropagation();
    if (e.target instanceof HTMLSelectElement) return;
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); typeKey(e.key); }
    else if (e.key === '.' || e.key === ',') { e.preventDefault(); typeKey('.'); }
    else if (e.key === 'Backspace') { e.preventDefault(); typeKey('⌫'); }
    else if (e.key === 'Delete') { e.preventDefault(); typeKey('C'); }
  };
  root.onkeydown = converterKeys;
  el.onkeydown = converterKeys;
  winOnEscape(el, () => { typeKey('C'); return true; });
  appKeyBridge(el, () => root);
}
function renderCalc(el) {
  calcHydrate();
  // ADR-57 Phase 7a: thanh ghi tính toán thuộc về CỬA SỔ này (Phase 1-7 chỉ có 1 ⇒ y hệt trước)
  const cst = calcStateOf(winIdOfEl(el));
  const calc = cst.calc;                       // shadow global: renderer chỉ dùng state instance
  const calcHistOpen = cst.histOpen;
  const memOn = calcMem !== null;
  const mode = calcModeGet();                       // ADR-52
  const pad = CALC_PADS[mode] || CALC_PADS.standard;
  const isProg = mode === 'programmer';
  if (mode === 'converter') { renderCalcConverter(el); return; }
  el.innerHTML = `
    <div class="calc" tabindex="0" id="calcRoot">
      <div class="calc-top">
        <select class="calc-mode-sel" id="calcModeSel" title="Calculator mode">
          ${[['standard', 'Standard'], ['scientific', 'Scientific'], ['programmer', 'Programmer'], ['converter', 'Unit converter']]
            .map(([v, l]) => `<option value="${v}" ${mode === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <button class="calc-histbtn" id="calcHistBtn" title="History">${fi('clock', 15)}</button></div>
      <div class="calc-out"><div class="calc-expr">${esc(calc.expr) || '&nbsp;'}</div><div class="calc-val">${esc(fmtDisp(calc.out))}</div></div>
      <div class="calc-memrow">
        ${['MC', 'MR', 'M+', 'M−', 'MS'].map(k =>
          `<button class="calc-mk" data-k="${k}" ${(k === 'MC' || k === 'MR') && !memOn ? 'disabled' : ''} tabindex="-1">${k}</button>`).join('')}
        <span class="calc-mind">${memOn ? 'M' : ''}</span>
      </div>
      ${isProg ? `<div class="calc-baserow">
        ${CALC_BASES.map(([lbl, bv]) => `<button class="calc-base ${calcBase === bv ? 'sel' : ''}" data-base="${bv}" tabindex="-1">
          <b>${lbl}</b><span>${esc(calcToBase(calcFromBase(calc.out, calcBase), bv))}</span></button>`).join('')}
      </div>` : ''}
      <div class="calc-grid calc-grid-${mode}">
        ${pad.map(k => {
          const digit = '0123456789.'.includes(k) || (isProg && 'ABCDEF'.includes(k) && k.length === 1);
          const dis = isProg && (
            ('ABCDEF'.includes(k) && k.length === 1 && calcBase !== 16) ||
            (/^[0-9]$/.test(k) && +k >= calcBase));
          return `<button class="calc-k ${digit ? 'num' : ''} ${k === '=' ? 'eq' : ''}" data-k="${k}" ${dis ? 'disabled' : ''} tabindex="-1">${k}</button>`;
        }).join('')}
      </div>
      <div class="calc-histfly" id="calcHistFly" style="display:${calcHistOpen ? '' : 'none'}">
        <div class="calc-hist-h">History</div>
        <div class="calc-hist-list">
          ${calcHist.length ? calcHist.map((h, i) => `
            <div class="calc-hist-it" data-hi="${i}"><small>${esc(h.expr)}</small><b>${esc(fmtDisp(h.result))}</b></div>`).join('')
          : '<div class="calc-hist-empty">There\u2019s no history yet.</div>'}
        </div>
        ${calcHist.length ? `<button class="calc-hist-clear" id="calcHistClear" title="Clear all history">${fi('delete', 14)}</button>` : ''}
      </div>
    </div>`;
  const root = el.querySelector('#calcRoot');
  const press = k => { const b = el.querySelector(`[data-k="${k}"]`); if (b && !b.disabled) b.click(); };
  // ADR-52: đổi mode + đổi base (Programmer). Đổi base = ĐỔI CÁCH HIỂN THỊ cùng một giá trị.
  const modeSel = el.querySelector('#calcModeSel');
  if (modeSel) modeSel.onchange = () => {
    audio.click();
    const prev = calcFromBase(calc.out, calcBase);
    calcModeSet(modeSel.value);
    if (calcModeGet() !== 'programmer') calc.out = fmt(prev);
    renderCalc(el);
  };
  el.querySelectorAll('[data-base]').forEach(bt => bt.onclick = () => {
    audio.click();
    const val = calcFromBase(calc.out, calcBase);       // đọc theo base CŨ
    calcBase = +bt.dataset.base;
    calc.out = calcToBase(val, calcBase);               // ghi theo base MỚI
    calc.fresh = true;
    renderCalc(el);
  });
  // ADR-43 (cùng lớp lỗi với ADR-38): phím trước đây chỉ gắn ở #calcRoot và trông chờ
  // root.focus() sau 30ms. focusWin() (ADR-31) đặt focus vào .app-body SAU đó ⇒ gõ số
  // không ăn (đo được: 7*8= không đổi gì; ép root.focus() thì 5+5=10 chạy).
  // Tách thành hàm dùng chung, gắn thêm ở MỨC CỬA SỔ.
  const calcKeys = e => {
    if (e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' '))) return false;
    // ADR-15: clipboard (Windows Calculator Ctrl+C/V)
    if (e.ctrlKey && e.key === 'c') {
      e.preventDefault();
      navigator.clipboard?.writeText(calc.out).catch(() => {});
      clipPush('text', calc.out, calc.out);
      return true;
    }
    if (e.ctrlKey && e.key === 'v') {
      e.preventDefault();
      navigator.clipboard?.readText().then(t => {
        const n = parseFloat((t || '').replace(/,/g, ''));
        if (isFinite(n)) { calc.out = fmt(n); calc.fresh = false; calc.done = false; renderCalc(el); }
      }).catch(() => {});
      return true;
    }
    const map = {
      '/': '÷', '*': '×', '-': '−', '+': '+', '%': '%',
      'Enter': '=', '=': '=', 'Backspace': '⌫', 'Delete': 'CE', 'Escape': 'C',
      '.': '.', ',': '.',
      'r': '1/x', 'q': 'x²', '@': '√x', 'F9': '±',
    };
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); return true; }
    if (map[e.key] !== undefined) { e.preventDefault(); press(map[e.key]); return true; }
    return false;
  };
  root.onkeydown = e => { e.stopPropagation(); calcKeys(e); };
  // mức CỬA SỔ: chạy kể cả khi .app-body đang giữ focus (đúng pattern Explorer/Notepad)
  el.tabIndex = 0;
  el.onkeydown = e => {
    e.stopPropagation();
    if (isTextEntry(e.target)) return;      // ô nhập lồng trong app tự xử lý
    calcKeys(e);
  };
  winOnEscape(el, () => {
    if (cst.histOpen) { cst.histOpen = false; renderCalc(el); }
    else press('C');
    return true;
  });
  appKeyBridge(el, () => root);
  // history flyout
  el.querySelector('#calcHistBtn').onclick = e => {
    e.stopPropagation(); audio.click();
    cst.histOpen = !cst.histOpen; renderCalc(el);      // ADR-57 Phase 7a: per-instance
  };
  el.querySelectorAll('.calc-hist-it').forEach(x => x.onclick = () => {
    const h = calcHist[+x.dataset.hi];
    if (!h) return;
    calc.out = h.result; calc.expr = h.expr; calc.fresh = true; calc.done = true;
    calc.acc = null; calc.op = null;
    cst.histOpen = false;                              // ADR-57 Phase 7a: per-instance
    audio.click(); renderCalc(el);
  });
  const hc = el.querySelector('#calcHistClear');
  if (hc) hc.onclick = () => { audio.click(); calcHist = []; uiSet('calcHist', calcHist); renderCalc(el); };
  // memory row
  el.querySelectorAll('.calc-mk').forEach(b => b.onclick = () => {
    audio.keyTap();
    const cur = parseFloat(calc.out) || 0;
    switch (b.dataset.k) {
      case 'MC': calcMem = null; break;
      case 'MR': if (calcMem !== null) { calc.out = fmt(calcMem); calc.fresh = true; calc.done = false; } break;
      case 'MS': calcMem = cur; calc.fresh = true; break;
      case 'M+': calcMem = (calcMem ?? 0) + cur; calc.fresh = true; break;   // Windows: memory rỗng = 0
      case 'M−': calcMem = (calcMem ?? 0) - cur; calc.fresh = true; break;
    }
    uiSet('calcMem', calcMem);
    renderCalc(el);
  });
  el.querySelectorAll('.calc-k').forEach(b => b.onclick = () => {
    audio.keyTap();
    const k = b.dataset.k;
    const cur = () => parseFloat(calc.out) || 0;

    if (k === 'C') { calc.acc = null; calc.op = null; calc.out = '0'; calc.expr = ''; calc.fresh = true; calc.done = false; calc.lastOp = null; calc.lastB = null; }
    else if (k === 'CE') { calc.out = '0'; calc.fresh = true; }
    else if (k === '⌫') { if (!calc.fresh) calc.out = calc.out.length > 1 ? calc.out.slice(0, -1) : '0'; }
    else if ('0123456789'.includes(k)) {
      if (calc.fresh || calc.done) { calc.out = k; calc.fresh = false; if (calc.done) { calc.expr = ''; calc.done = false; calc.lastOp = null; calc.lastB = null; } }
      else calc.out = calc.out === '0' ? k : calc.out + k;
    }
    else if (k === '.') {
      if (calc.fresh || calc.done) { calc.out = '0.'; calc.fresh = false; if (calc.done) { calc.expr = ''; calc.done = false; calc.lastOp = null; calc.lastB = null; } }
      else if (!calc.out.includes('.')) calc.out += '.';
    }
    else if (k === '%') {
      // WINDOWS: % của accumulator với +/− ; dạng thập phân với ×/÷ ; không acc → 0
      if (calc.acc !== null && (calc.op === '+' || calc.op === '−')) {
        calc.out = fmt(calc.acc * cur() / 100);
      } else if (calc.acc !== null) {
        calc.out = fmt(cur() / 100);
      } else {
        calc.out = '0'; calc.expr = '0';
      }
      calc.fresh = false;
    }
    else if (['+', '−', '×', '÷'].includes(k)) {
      if (calc.op !== null && !calc.fresh) {          // chain: 2 + 3 + → 5
        const v = calcApply(calc.acc, calc.op, cur());
        calc.out = fmt(v);
        calc.acc = v;
      } else calc.acc = cur();
      calc.op = k;
      calc.expr = fmtDisp(fmt(calc.acc)) + ' ' + k;
      calc.fresh = true; calc.done = false;
    }
    else if (k === '=') {
      if (calc.op !== null) {
        const b2 = cur();
        calc.expr = fmtDisp(fmt(calc.acc)) + ' ' + calc.op + ' ' + fmtDisp(fmt(b2)) + ' =';
        const v = calcApply(calc.acc, calc.op, b2);
        // ADR-15: nhớ phép cuối cho repeated equals (máy Windows thật)
        calc.lastOp = calc.op; calc.lastB = b2;
        if (v !== null && isFinite(v)) calcPushHist(calc.expr, fmt(v));
        calc.out = fmt(v);
        calc.acc = null; calc.op = null;
      } else if (calc.lastOp !== null) {
        // repeated '=': 2+3= (5) = (8) = (11)
        const a = cur();
        calc.expr = fmtDisp(fmt(a)) + ' ' + calc.lastOp + ' ' + fmtDisp(fmt(calc.lastB)) + ' =';
        const v = calcApply(a, calc.lastOp, calc.lastB);
        if (v !== null && isFinite(v)) calcPushHist(calc.expr, fmt(v));
        calc.out = fmt(v);
      } else calc.expr = calc.out + ' =';
      calc.fresh = true; calc.done = true;
    }
    else if (k === '±') { if (calc.out !== '0') calc.out = calc.out.startsWith('-') ? calc.out.slice(1) : '-' + calc.out; }
    else if (k === 'x²') { calc.expr = 'sqr(' + calc.out + ')'; calc.out = fmt(cur() * cur()); calc.fresh = true; }
    else if (k === '√x') { const n = cur(); calc.expr = '√(' + calc.out + ')'; calc.out = n >= 0 ? fmt(Math.sqrt(n)) : 'Invalid input'; calc.fresh = true; }
    else if (k === '1/x') { const n = cur(); calc.expr = '1/(' + calc.out + ')'; calc.out = n !== 0 ? fmt(1 / n) : 'Cannot divide by zero'; calc.fresh = true; }
    // ═══ ADR-52: Scientific ═══
    else if (k === 'x³') { const n = cur(); calc.expr = 'cube(' + calc.out + ')'; calc.out = fmt(n * n * n); calc.fresh = true; }
    else if (k === 'ln') { const n = cur(); calc.expr = 'ln(' + calc.out + ')'; calc.out = n > 0 ? fmt(Math.log(n)) : 'Invalid input'; calc.fresh = true; }
    else if (k === 'log') { const n = cur(); calc.expr = 'log(' + calc.out + ')'; calc.out = n > 0 ? fmt(Math.log10(n)) : 'Invalid input'; calc.fresh = true; }
    else if (k === 'sin' || k === 'cos' || k === 'tan') {
      const n = cur(); const f = { sin: Math.sin, cos: Math.cos, tan: Math.tan }[k];
      calc.expr = k + '(' + calc.out + ')'; calc.out = fmt(f(n)); calc.fresh = true;
    }
    else if (k === 'n!') {
      const n = cur(); const r = calcFactorial(n);
      calc.expr = 'fact(' + calc.out + ')'; calc.out = r === null ? 'Invalid input' : fmt(r); calc.fresh = true;
    }
    else if (k === 'π') { calc.out = fmt(Math.PI); calc.fresh = true; calc.done = false; }
    else if (k === 'e') { calc.out = fmt(Math.E); calc.fresh = true; calc.done = false; }
    else if (k === 'exp') { const n = cur(); calc.expr = 'exp(' + calc.out + ')'; calc.out = fmt(Math.exp(n)); calc.fresh = true; }
    else if (k === 'xʸ' || k === 'mod') {
      // toán tử hai ngôi: dùng chung máy trạng thái acc/op sẵn có
      calc.acc = cur(); calc.op = k; calc.expr = fmtDisp(calc.out) + ' ' + k; calc.fresh = true; calc.done = false;
    }
    // ═══ ADR-52: Programmer ═══
    else if (k === 'AND' || k === 'OR' || k === 'XOR' || k === 'Lsh' || k === 'Rsh') {
      calc.acc = cur(); calc.op = k; calc.expr = fmtDisp(calc.out) + ' ' + k; calc.fresh = true; calc.done = false;
    }
    else if (k === 'NOT') {
      const n = Math.trunc(cur()); calc.expr = 'NOT(' + calc.out + ')';
      calc.out = calcModeGet() === 'programmer' ? calcToBase(~n, calcBase) : fmt(~n);
      calc.fresh = true;
    }
    else if ('ABCDEF'.includes(k) && k.length === 1) {           // chữ số hex
      calc.out = (calc.fresh || calc.out === '0') ? k : calc.out + k;
      calc.fresh = false; calc.done = false;
    }
    renderCalc(el);
  });
}



﻿// ============================================================
// PHOTOS (ADR-16 REBUILD) — extracted from desktop.js
// ============================================================
// ═══════════════ PHOTOS (ADR-16 REBUILD) ═══════════════
// Image model: content 'data:image/*' → <img> thật; khác → decoder mô phỏng deterministic
// (hash → scenic bitmap, cache). State: phView/phCur/phZoom/phRot/phPan/phSlide — 1 source of truth.
// ═══ ADR-57 Phase 7c: PHOTOS — state của trình xem thuộc về CỬA SỔ ═══
// 9 biến global cũ (phView/phCur/phZoom/phFitZ/phRot/phPan/phSlide/phCropOn/phCropRect) gom vào
// MỘT container; mọi truy cập đi qua `photosStateOf(winId)` — cửa duy nhất, dùng chung cho cả
// renderer lẫn 7 helper ngoài renderer.
//
// ĐO TRƯỚC KHI SỬA (runtime, không đọc tài liệu) — 3 hành vi PHẢI giữ nguyên:
//   1. rotate+zoom → đóng → mở lại  ⇒ transform SỐNG (rotate(90deg) scale(.746) y hệt)
//   2. bật crop    → đóng → mở lại  ⇒ crop layer VẪN bật
//   3. slideshow đang chạy → đóng → mở lại ⇒ interval SỐNG và lái luôn cửa sổ mới
// Cả 3 là hệ quả của việc state nằm ở module scope. ADR-57 cấm đổi hành vi trước pha
// feature-enable ⇒ Phase 7c KHÔNG tách container: mọi instance CHIA SẺ `phState0`.
// Đây là điểm coexistence có chủ đích; Phase 10 (bật multi-instance cho các app còn lại) là pha
// cấp container riêng cho từng cửa sổ — chỉ sửa đúng một dòng trong `photosStateOf`.
const phState0 = {
  view: 'gallery',              // 'gallery' | 'viewer'
  cur: null,                    // {dir, name}
  zoom: null,                   // null = fit
  fitZ: 1,
  rot: 0,                       // 0/90/180/270 (view-state, không ghi file)
  pan: { x: 0, y: 0 },
  slide: null,                  // interval id
  cropOn: false,                // ADR-53: đang ở chế độ chọn vùng crop
  cropRect: null,               // ADR-53: {x,y,w,h} theo toạ độ ẢNH GỐC
};
const phRecovered = [];
function phDirty(P) { return P?.view === 'viewer' && (P.rot % 360 !== 0 || !!P.cropRect); }
function phSession(P) {
  const dirty = phDirty(P);
  return {
    cur: P.view === 'viewer' ? P.cur : null,
    rot: dirty ? P.rot : 0,
    cropRect: dirty ? P.cropRect : null,
    source: dirty && P.loaded?.ref === P.cur ? P.loaded.file : null,
  };
}
function phRestoreSession(P, session) {
  if (!session?.cur) return;
  P.cur = session.cur;
  P.view = 'viewer';
  P.rot = session.rot || 0;
  P.cropRect = session.cropRect || null;
  P.cropOn = !!P.cropRect;
  if (session.source) P.loaded = { ref: P.cur, file: session.source };
}
function phSecondaryDrafts(closingId) {
  return secondaryEditorIds('photos', closingId).map(id => windows.get(id)?.state.photos).filter(phDirty);
}
function phPersistSessions(includeOpen = true) {
  uiSet('phState', phSession(phState0));
  uiSet('phDrafts', includeOpen ? [...phRecovered, ...phSecondaryDrafts().map(phSession)] : phRecovered.slice());
}
function phRecoverDrafts(closingId) {
  if (!_phHydrated) return;
  const drafts = phSecondaryDrafts(closingId);
  if (drafts.length) {
    phRecovered.push(...drafts.map(phSession));
    phPersistSessions(!!closingId);
  }
}
function photosStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return phState0;                 // gọi ngoài cửa sổ (registry openFile, timer) — không ném
  // ADR-57 Phase 10: ĐÂY LÀ "một dòng" mà Phase 7c đã hẹn trước. Instance PRIMARY vẫn dùng
  // `phState0` (giữ nguyên 3 hành vi sống-qua-close đã đo ở 7c); instance thứ hai trở đi nhận
  // container RIÊNG và mở ở gallery.
  if (!st.photos) {
    st.photos = wsIsPrimary(winId) ? phState0
      : { view: 'gallery', cur: null, zoom: null, fitZ: 1, rot: 0, pan: { x: 0, y: 0 },
          slide: null, cropOn: false, cropRect: null };
    if (!wsIsPrimary(winId) && phRecovered.length) phRestoreSession(st.photos, phRecovered.shift());
  }
  return st.photos;
}
// helper ngoài renderer không nhận `el` ⇒ nhắm instance MRU-newest của Photos (quy ước ADR-57)
function phS() { return photosStateOf(winOfApp('photos')); }
let _phHydrated = false;
const phBitmapCache = new Map();
function phHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
// decoder mô phỏng: deterministic theo (name, content) — cùng file = cùng ảnh
function phBitmap(name, content) {
  const key = name + '\u0000' + (content || '');
  if (phBitmapCache.has(key)) return phBitmapCache.get(key);
  if (/^data:image\//.test(content || '')) {
    const out = { url: content, w: 0, h: 0, native: true };
    phBitmapCache.set(key, out);
    return out;
  }
  const h = phHash(content || name);
  const W = 640 + (h % 5) * 160, H = 400 + ((h >> 3) % 4) * 120;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const hue = h % 360, hue2 = (hue + 120 + (h >> 8) % 90) % 360;
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, `hsl(${hue},62%,72%)`);
  sky.addColorStop(1, `hsl(${hue},48%,88%)`);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H * 0.62);
  ctx.fillStyle = `hsla(${(hue + 40) % 360},85%,88%,.9)`;
  ctx.beginPath(); ctx.arc(W * (0.18 + ((h >> 5) % 60) / 100), H * 0.2, 26 + (h >> 7) % 22, 0, 7); ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = `hsl(${hue2},${30 + i * 9}%,${58 - i * 12}%)`;
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 24) {
      const y = H * (0.52 + i * 0.13) + Math.sin((x + i * 313 + (h % 97)) / (60 + i * 25)) * (16 + i * 12);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  }
  const out = { url: cv.toDataURL('image/png'), w: W, h: H, native: false };
  phBitmapCache.set(key, out);
  return out;
}
const PH_IMG_RE = /\.(png|jpe?g|gif|bmp|webp)$/i;
function phListIn(dir) { return fsList(store.get().fs, dir).filter(f => f.type !== 'folder' && PH_IMG_RE.test(f.name)); }
// Bộ sưu tập của Photos = Pictures VÀ các thư mục con (Screenshots, Camera Roll…),
// đúng như MS Photos — ảnh chụp màn hình phải xuất hiện mà không cần mở từng thư mục.
function phCollection() {
  const seen = new Set(), out = [];
  const walk = (dir, depth) => {
    for (const f of fsList(store.get().fs, dir) || []) {
      if (f.type === 'folder') { if (depth < 2) walk(dir + '/' + f.name, depth + 1); continue; }
      if (!PH_IMG_RE.test(f.name) || seen.has(dir + '/' + f.name)) continue;
      seen.add(dir + '/' + f.name);
      out.push({ ...f, __dir: dir });
    }
  };
  walk('Pictures', 0);
  return out.sort((a, b) => fileMTime(b) - fileMTime(a));
}
function phFindCur(P = phS()) {
  if (!P.cur) return null;
  if (!P.cur.id) P.cur = fsFileRef(P.cur.dir, P.cur.name);
  const file = documentLocation(P.cur)?.file;
  const editing = P.rot % 360 !== 0 || P.cropOn;
  if (file && (!editing || P.loaded?.ref !== P.cur)) {
    P.cur.revision = fsRevision(file);
    P.loaded = { ref: P.cur, file: { ...file } };
  }
  if (editing && P.loaded?.ref === P.cur) return { ...P.loaded.file, name: P.cur.name };
  return file || (P.loaded?.ref === P.cur ? P.loaded.file : null);
}
function phStopSlide(P = phS()) { if (P.slide) { clearInterval(P.slide); P.slide = null; } }
function phResetView(P = phS()) { P.zoom = null; P.rot = 0; P.pan = { x: 0, y: 0 }; }
function phCropReset(P = phS()) { P.cropOn = false; P.cropRect = null; }
function phCommitEdit(P, asCopy, suffix, draw) {
  const source = phFindCur(P);
  if (!source) return false;
  const ref = P.cur;
  const content = source.content;
  const revision = ref.revision;
  const bitmap = phBitmap(source.name, content);
  const img = new Image();
  img.onload = () => {
    if (P.cur !== ref || !store.derived().pcOn) return;
    const live = documentLocation(ref);
    if (!asCopy && live && fsWritable(live.dir) && fsRevision(live.file) !== revision) {
      saveConflict(source.name, () => phCommitEdit(P, true, suffix, draw));
      return;
    }
    if (!asCopy && (!live || !fsWritable(live.dir))) {
      showToast({ title: 'Photos', body: 'The original is missing, read-only or has changed. Save a copy to keep your edits.' });
      return;
    }
    const canvas = document.createElement('canvas');
    draw(canvas, img);
    const png = canvas.toDataURL('image/png');
    const dir = live && fsWritable(live.dir) ? live.dir : 'Pictures';
    let name = live?.file.name;
    if (asCopy) {
      const base = source.name.replace(/\.[^.]+$/, '');
      const children = fsList(store.get().fs, dir);
      let n = 1;
      name = base + ' (' + suffix + ').png';
      while (children.some(x => x.name === name)) name = base + ' (' + suffix + ' ' + (++n) + ').png';
    }
    if (!commitDocument(dir, name, png)) return;
    P.cur = fsFileRef(dir, name);
    phBitmapCache.clear();
    phCropReset(P);
    phResetView(P);
    for (const [id, win] of windows) {
      if (win.state.photos === P && !win.minimized && !win._closing) renderAppBody(id, win.el.querySelector('.app-body'));
    }
    phPersistSessions();
  };
  img.onerror = () => showToast({ title: 'Photos', body: 'This image could not be saved.' });
  img.src = bitmap.url;
  return true;
}
function phCommitCrop(asCopy, P = phS()) {
  const r = P.cropRect;
  if (!r || r.w < 2 || r.h < 2) return false;
  return phCommitEdit(P, asCopy, 'cropped', (canvas, img) => {
    canvas.width = Math.max(1, Math.round(r.w));
    canvas.height = Math.max(1, Math.round(r.h));
    canvas.getContext('2d').drawImage(img, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
  });
}
function phCommitFlip(axis, P = phS()) {
  return phCommitEdit(P, false, 'flipped', (canvas, img) => {
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.translate(axis === 'h' ? canvas.width : 0, axis === 'v' ? canvas.height : 0);
    ctx.scale(axis === 'h' ? -1 : 1, axis === 'v' ? -1 : 1);
    ctx.drawImage(img, 0, 0);
  });
}
function phCommitRotation(asCopy, P = phS()) {
  const rot = ((P.rot % 360) + 360) % 360;
  if (!rot) return false;
  return phCommitEdit(P, asCopy, 'rotated', (canvas, img) => {
    const swap = rot === 90 || rot === 270;
    canvas.width = swap ? img.height : img.width;
    canvas.height = swap ? img.width : img.height;
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(rot * Math.PI / 180);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
  });
}
// ═══ seam DUY NHẤT cho registry openFile (mirror ADR-8/14) ═══
function phOpenExternal(dir, name, winId) {
  const id = winId || winOfApp('photos') || 'photos';
  launch(id);
  const w = windows.get(id);
  if (!w) return;
  const P = photosStateOf(id);
  const ref = fsFileRef(dir, name);
  if (ref.id && P.cur?.id === ref.id && P.view === 'viewer') return;
  P.cur = ref;
  P.view = 'viewer';
  phResetView(P); phCropReset(P); phStopSlide(P);
  phPersistSessions();
  renderAppBody(id, w.el.querySelector('.app-body'));
}
function renderPhotos(el, s) {
  // ADR-57 Phase 7c: state của CHÍNH cửa sổ này (Phase 7c vẫn chia sẻ container ⇒ hành vi y hệt)
  if (!_phHydrated) {
    _phHydrated = true;
    phRestoreSession(phState0, uiGet('phState', null));
    const drafts = uiGet('phDrafts', []);
    if (Array.isArray(drafts)) phRecovered.push(...drafts);
  }
  const P = photosStateOf(winIdOfEl(el));
  if (P.view === 'viewer' && !phFindCur(P)) { P.view = 'gallery'; P.cur = null; phStopSlide(P); }
  // ─────────── GALLERY (collection = Pictures, như MS Photos) ───────────
  if (P.view === 'gallery') {
    phStopSlide(P);
    const pics = phCollection();
    el.innerHTML = `<div class="photos">
      <div class="ph-head"><b>All photos</b><span style="color:var(--app-muted);font-size:11.5px;margin-left:8px">Pictures · ${pics.length} item${pics.length === 1 ? '' : 's'}</span></div>
      <div class="ph-grid">
        ${pics.length ? pics.map(p => {
          const bm = phBitmap(p.name, p.content);
          return `<div class="ph-item" data-ph="${escT(p.name)}" data-phdir="${escT(p.__dir || 'Pictures')}"
              title="${escT(p.name)} — ${escT(fsDisplayPath(p.__dir || 'Pictures'))}">
            <img class="ph-thumb-img" src="${bm.url}" draggable="false">
            <span>${esc(p.name)}</span></div>`;
        }).join('') : '<p style="color:var(--app-muted);padding:8px">No photos yet — drag an image onto the desktop or capture one with the Snipping Tool.</p>'}
      </div></div>`;
    el.querySelectorAll('[data-ph]').forEach(x => {
      x.onclick = () => {
        audio.click();
        P.cur = fsFileRef(x.dataset.phdir || 'Pictures', x.dataset.ph);
        P.view = 'viewer'; phResetView(P); phCropReset(P);
        phPersistSessions();
        renderPhotos(el, store.get());
      };
    });
    return;
  }
  // ─────────── VIEWER ───────────
  const f = phFindCur(P);
  const siblings = phListIn(P.cur.dir);
  const idx = siblings.indexOf(documentLocation(P.cur)?.file);
  const bm = phBitmap(f.name, f.content);
  el.innerHTML = `<div class="photos ph-viewer-root">
    <div class="ph-tool">
      <button data-phc="back" title="All photos">${fi('arrowL', 15)}</button>
      <span class="ph-fname">${esc(f.name)}</span>
      <span class="ph-idx">${idx < 0 ? 'Missing file' : (idx + 1) + '/' + siblings.length}</span>
      <span style="flex:1"></span>
      <button data-phc="zo" title="Zoom out (−)">−</button>
      <span class="ph-zoomlbl" id="phZoomLbl"></span>
      <button data-phc="zi" title="Zoom in (+)">+</button>
      <button data-phc="fit" title="Fit (Ctrl+0)">${fi('restoreDown', 13)}</button>
      <button data-phc="one" title="Actual size (Ctrl+1)">1:1</button>
      <div class="sep"></div>
      <button data-phc="rotl" title="Rotate left (Shift+R)">⟲</button>
      <button data-phc="rotr" title="Rotate right (R)">⟳</button>
      <button data-phc="fliph" title="Flip horizontal (H)">⇄</button>
      <button data-phc="flipv" title="Flip vertical (V)">⇅</button>
      <button data-phc="save" title="Save rotation (Ctrl+S)" ${P.rot % 360 === 0 ? 'disabled' : ''}>${fi('check', 14)}</button>
      <button data-phc="savecopy" title="Save a copy" ${P.rot % 360 === 0 ? 'disabled' : ''}>${fi('copy', 14)}</button>
      <button data-phc="crop" title="Crop" class="${P.cropOn ? 'on' : ''}">${fi('cut', 14)}</button>
      ${P.cropOn ? `<button data-phc="cropapply" title="Apply crop" ${P.cropRect ? '' : 'disabled'}>${fi('check', 14)}</button>
      <button data-phc="cropcopy" title="Crop to a copy" ${P.cropRect ? '' : 'disabled'}>${fi('copy', 14)}</button>
      <button data-phc="cropcancel" title="Cancel crop">${fi('close', 13)}</button>` : ''}
      <div class="sep"></div>
      <button data-phc="slide" title="Slideshow (F5)" class="${P.slide ? 'on' : ''}">${fi('play', 13)}</button>
      <button data-phc="print" title="Print (Ctrl+P)">${fi('file', 14)}</button>
      <button data-phc="setbg" title="Set as desktop background">${fi('personalize', 14)}</button>
      <button data-phc="ren" title="Rename (F2)">${fi('rename', 14)}</button>
      <button data-phc="folder" title="Open containing folder">${fi('folder', 14)}</button>
      <button data-phc="del" title="Delete (Del)">${fi('delete', 14)}</button>
    </div>
    <div class="ph-stage" id="phStage" tabindex="0">
      <button class="ph-navbtn ph-prev" data-phc="prev" title="Previous (←)" ${siblings.length > 1 ? '' : 'disabled'}>${fi('chevL', 18)}</button>
      <img id="phImg" src="${bm.url}" draggable="false">
      ${P.cropOn ? '<div class="ph-croplayer" id="phCropLayer"><div class="ph-croprect" hidden></div></div>' : ''}
      <button class="ph-navbtn ph-next" data-phc="next" title="Next (→)" ${siblings.length > 1 ? '' : 'disabled'}>${fi('chevR', 18)}</button>
    </div>
    ${siblings.length > 1 ? `<div class="ph-film" id="phFilm">
      ${siblings.map(sf => `<button class="ph-film-i ${sf.name === f.name ? 'act' : ''}" data-phfilm="${escT(sf.name)}"
          title="${escT(sf.name)}" style="background-image:url('${phBitmap(sf.name, sf.content).url}')"></button>`).join('')}
    </div>` : ''}
    <div class="ph-status"><span>${esc(f.name)}</span>
      <span class="ph-status-m">${esc(entryTypeName(f))} · ${esc(fmtBytes(entrySizeOf(f)))} · ${esc(fmtMTime(f))}</span>
      <span style="margin-left:auto" id="phResLbl"></span></div>
  </div>`;
  const stage = el.querySelector('#phStage');
  appKeyBridge(el, () => el.querySelector('#phStage'));   // ADR-44
  // filmstrip: bấm một ô = nhảy thẳng tới ảnh đó (đúng Photos của Windows)
  el.querySelectorAll('[data-phfilm]').forEach(btn => btn.onclick = () => {
    audio.click();
    P.cur = fsFileRef(P.cur.dir, btn.dataset.phfilm);
    phResetView(P); phCropReset(P);
    phPersistSessions();
    renderAppBody('photos', el);
  });
  const filmEl = el.querySelector('#phFilm');
  if (filmEl) filmEl.querySelector('.ph-film-i.act')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const img = el.querySelector('#phImg');
  const showCropBounds = () => {
    const layer = el.querySelector('#phCropLayer');
    if (!layer || !img.naturalWidth || !img.naturalHeight) return;
    const rect = layer.querySelector('.ph-croprect');
    const r = P.cropRect;
    rect.hidden = !r;
    if (!r) return;
    const imageBox = img.getBoundingClientRect();
    const layerBox = layer.getBoundingClientRect();
    const sx = imageBox.width / img.naturalWidth, sy = imageBox.height / img.naturalHeight;
    rect.style.cssText = `left:${imageBox.left - layerBox.left + r.x * sx}px;top:${imageBox.top - layerBox.top + r.y * sy}px;
      width:${r.w * sx}px;height:${r.h * sy}px`;
  };
  const applyT = () => {
    const z = P.zoom ?? P.fitZ;
    img.style.transform = `translate(${P.pan.x}px,${P.pan.y}px) rotate(${P.rot}deg) scale(${z})`;
    const zl = el.querySelector('#phZoomLbl');
    if (zl) zl.textContent = Math.round(z * 100) + '%';
    showCropBounds();
  };
  // ADR-50: nút Save/Save-a-copy chỉ bật khi ảnh ĐANG xoay — rot* không re-render toàn app
  // nên phải đồng bộ trạng thái disabled tại chỗ.
  // ═══ ADR-53: kéo chọn vùng crop — quy đổi toạ độ MÀN HÌNH → PIXEL ẢNH GỐC ═══
  const wireCrop = () => {
    const layer = el.querySelector('#phCropLayer');
    if (!layer) return;
    const rectEl = layer.querySelector('.ph-croprect');
    const imgEl = el.querySelector('#phImg');
    let dragging = false, x0 = 0, y0 = 0;
    const localOf = e => {
      const lr = layer.getBoundingClientRect();
      return [e.clientX - lr.left, e.clientY - lr.top];
    };
    layer.onpointerdown = e => {
      e.stopPropagation(); e.preventDefault();
      dragging = true; [x0, y0] = localOf(e);
      layer.setPointerCapture(e.pointerId);
      rectEl.hidden = false;
      rectEl.style.cssText = `left:${x0}px;top:${y0}px;width:0;height:0`;
    };
    layer.onpointermove = e => {
      if (!dragging) return;
      const [x, y] = localOf(e);
      rectEl.style.left = Math.min(x0, x) + 'px'; rectEl.style.top = Math.min(y0, y) + 'px';
      rectEl.style.width = Math.abs(x - x0) + 'px'; rectEl.style.height = Math.abs(y - y0) + 'px';
    };
    layer.onpointerup = e => {
      if (!dragging) return;
      dragging = false;
      const [x, y] = localOf(e);
      const ir = imgEl.getBoundingClientRect(), lr = layer.getBoundingClientRect();
      // vùng chọn trong hệ toạ độ của LAYER → trừ offset ảnh → nhân tỉ lệ về pixel gốc
      const selL = Math.min(x0, x), selT = Math.min(y0, y);
      const selW = Math.abs(x - x0), selH = Math.abs(y - y0);
      const offX = ir.left - lr.left, offY = ir.top - lr.top;
      const sx = (selL - offX) * (imgEl.naturalWidth / ir.width);
      const sy = (selT - offY) * (imgEl.naturalHeight / ir.height);
      const sw = selW * (imgEl.naturalWidth / ir.width);
      const sh = selH * (imgEl.naturalHeight / ir.height);
      // kẹp trong biên ảnh (kéo tràn ra ngoài vẫn hợp lệ, chỉ lấy phần giao)
      const cx = Math.max(0, Math.min(sx, imgEl.naturalWidth));
      const cy = Math.max(0, Math.min(sy, imgEl.naturalHeight));
      const cw = Math.max(0, Math.min(sx + sw, imgEl.naturalWidth) - cx);
      const chh = Math.max(0, Math.min(sy + sh, imgEl.naturalHeight) - cy);
      P.cropRect = (cw >= 2 && chh >= 2) ? { x: cx, y: cy, w: cw, h: chh } : null;
      showCropBounds();
      phPersistSessions();
      // bật/tắt nút Apply tại chỗ (không re-render để giữ khung chọn đang hiện)
      ['cropapply', 'cropcopy'].forEach(k => {
        const bEl = el.querySelector(`[data-phc="${k}"]`);
        if (bEl) bEl.disabled = !P.cropRect;
      });
    };
  };
  const syncSaveBtns = () => {
    const on = (P.rot % 360) !== 0;
    ['save', 'savecopy'].forEach(k => {
      const bEl = el.querySelector(`[data-phc="${k}"]`);
      if (bEl) bEl.disabled = !on;
    });
  };
  const computeFit = () => {
    const iw = img.naturalWidth || bm.w || 800, ih = img.naturalHeight || bm.h || 500;
    const rot = P.rot % 180 !== 0;
    const cw = stage.clientWidth - 90, chh = stage.clientHeight - 20;
    const w0 = rot ? ih : iw, h0 = rot ? iw : ih;
    P.fitZ = Math.min(cw / w0, chh / h0, 1);
    const rl = el.querySelector('#phResLbl');
    if (rl) rl.textContent = `${iw} × ${ih}`;
    applyT();
  };
  img.onload = computeFit;
  if (img.complete) computeFit();
  const rerender = () => renderPhotos(el, store.get());
  const nav = dirn => {
    if (siblings.length < 2) return;
    phStopSlide(P);
    const ni = (idx + dirn + siblings.length) % siblings.length;
    P.cur = fsFileRef(P.cur.dir, siblings[ni].name);
    phResetView(P); phCropReset(P);
    phPersistSessions();
    rerender();
  };
  const setZoom = (z, cx, cy) => {
    const prev = P.zoom ?? P.fitZ;
    const next = Math.max(0.05, Math.min(8, z));
    if (cx !== undefined) {   // zoom quanh con trỏ: scale pan theo tỉ lệ
      const r0 = stage.getBoundingClientRect();
      const ox = cx - r0.left - r0.width / 2 - P.pan.x;
      const oy = cy - r0.top - r0.height / 2 - P.pan.y;
      P.pan.x -= ox * (next / prev - 1);
      P.pan.y -= oy * (next / prev - 1);
    }
    P.zoom = next;
    applyT();
  };
  const cmds = {
    back: () => { P.view = 'gallery'; phStopSlide(P); phPersistSessions(); rerender(); },
    prev: () => nav(-1), next: () => nav(1),
    zi: () => setZoom((P.zoom ?? P.fitZ) * 1.25), zo: () => setZoom((P.zoom ?? P.fitZ) / 1.25),
    fit: () => { P.zoom = null; P.pan = { x: 0, y: 0 }; computeFit(); },
    one: () => { P.zoom = 1; P.pan = { x: 0, y: 0 }; applyT(); },
    // ADR-50: nướng góc xoay vào ẢNH THẬT rồi ghi xuống fs (trước đây xoay chỉ là view-state,
    // đóng ảnh là mất). Dùng chính bitmap đang hiển thị nên WYSIWYG.
    // ADR-53: crop
    crop: () => { P.cropOn = !P.cropOn; P.cropRect = null; phPersistSessions(); rerender(); },
    cropapply: () => phCommitCrop(false, P),
    cropcopy: () => phCommitCrop(true, P),
    cropcancel: () => { phCropReset(P); phPersistSessions(); rerender(); },
    save: () => phCommitRotation(false, P),
    savecopy: () => phCommitRotation(true, P),
    fliph: () => phCommitFlip('h', P),
    flipv: () => phCommitFlip('v', P),
    rotl: () => { P.rot = (P.rot + 270) % 360; P.zoom = null; P.pan = { x: 0, y: 0 }; computeFit(); syncSaveBtns(); phPersistSessions(); },
    rotr: () => { P.rot = (P.rot + 90) % 360; P.zoom = null; P.pan = { x: 0, y: 0 }; computeFit(); syncSaveBtns(); phPersistSessions(); },
    slide: () => {
      if (P.slide) { phStopSlide(P); rerender(); return; }
      if (siblings.length < 2) return;
      P.slide = setInterval(() => {
        const w = windows.get(winOfApp('photos'));
        if (!w || w.minimized || !visible) { phStopSlide(P); return; }
        const sibs = phListIn(P.cur.dir);
        if (sibs.length < 2) { phStopSlide(P); return; }
        const i2 = sibs.findIndex(x => x.name === P.cur.name);
        P.cur = fsFileRef(P.cur.dir, sibs[(i2 + 1) % sibs.length].name);
        phResetView(P); phCropReset(P);
        phPersistSessions();
        renderPhotos(w.el.querySelector('.app-body'), store.get());
      }, 3000);
      rerender();
    },
    ren: async () => {
      const ref = P.cur;
      if (!documentLocation(ref)) return;
      const res = await w11Dialog({ title: 'Rename', icon: 'rename',
        body: 'New name:', input: { value: f.name, select: 'stem' },
        buttons: [{ label: 'Rename', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
      if (res.value !== 'ok') return;
      const target = P.cur === ref && documentLocation(ref);
      if (!target) return;
      const nv = (res.input || '').trim();
      const err = validateRename(nv);
      if (err) { await w11Dialog({ title: 'Rename', icon: 'rename', body: esc(err), buttons: [{ label: 'OK', primary: true, value: 'ok' }] }); return; }
      if (nv === target.file.name) return;
      if (fsList(store.get().fs, target.dir).some(x => x.name === nv)) {
        await w11Dialog({ title: 'Rename', icon: 'rename', body: `A file named "<b>${esc(nv)}</b>" already exists.`, buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
        return;
      }
      store.set(() => { target.file.name = nv; target.file.mtime = Date.now(); });
      phPersistSessions();
    },
    print: () => prtPrintDialog({ title: P.cur.name, text: `[Image] ${P.cur.name}`, dir: P.cur.dir }),
    setbg: () => { persSetPicture(P.cur.dir, P.cur.name); audio.click(); },
    folder: () => { navTo(P.cur.dir); launch('files'); },
    del: () => {
      if (!documentLocation(P.cur)) return;
      const dir0 = P.cur.dir, nm = f.name;
      // ADR-16: chọn ảnh kế + set P.cur TRƯỚC store.set (tránh race với live-refresh subscribe)
      const restAfter = siblings.filter(x => x.name !== nm);
      if (restAfter.length) { P.cur = fsFileRef(dir0, restAfter[Math.min(idx, restAfter.length - 1)].name); }
      else { P.view = 'gallery'; P.cur = null; }
      phResetView(P);
      phPersistSessions();
      rbDelete([{ name: nm, dir: dir0 }], { silent: true });   // ADR-20: qua pipeline, không dialog (app-internal)
      rerender();
    },
  };
  el.querySelectorAll('[data-phc]').forEach(b => b.onclick = e => { e.stopPropagation(); audio.click(); cmds[b.dataset.phc]?.(); });
  wireCrop();                                     // ADR-53
  // wheel zoom quanh con trỏ
  stage.onwheel = e => {
    e.preventDefault();
    setZoom((P.zoom ?? P.fitZ) * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
  };
  // pan drag
  stage.onpointerdown = e => {
    if (e.target.closest('.ph-navbtn')) return;
    if (P.slide) { phStopSlide(P); rerender(); return; }   // click dừng slideshow
    const sx = e.clientX - P.pan.x, sy = e.clientY - P.pan.y;
    const move = ev => { P.pan = { x: ev.clientX - sx, y: ev.clientY - sy }; applyT(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  // keyboard
  stage.onkeydown = e => {
    e.stopPropagation();
    // ADR-50: Ctrl+S lưu góc xoay thành ảnh thật
    if (e.ctrlKey && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); cmds.print(); return; }
    if (e.ctrlKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); cmds.save(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); nav(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); nav(1); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); cmds.zi(); }
    else if (e.key === '-') { e.preventDefault(); cmds.zo(); }
    else if (e.ctrlKey && e.key === '0') { e.preventDefault(); cmds.fit(); }
    else if (e.ctrlKey && e.key === '1') { e.preventDefault(); cmds.one(); }
    else if (e.key === 'h' || e.key === 'H') { e.preventDefault(); cmds.fliph(); }
    else if (e.key === 'v' || e.key === 'V') { e.preventDefault(); cmds.flipv(); }
    else if (e.key === 'r') { e.preventDefault(); cmds.rotr(); }
    else if (e.key === 'R') { e.preventDefault(); cmds.rotl(); }
    else if (e.key === 'Delete') { e.preventDefault(); cmds.del(); }
    else if (e.key === 'F2') { e.preventDefault(); cmds.ren(); }
    else if (e.key === 'F5') { e.preventDefault(); cmds.slide(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (P.slide) { phStopSlide(P); rerender(); } else cmds.back(); }
  };
  // Esc thuộc về cửa sổ Photos: ưu tiên thoát crop → dừng slideshow → quay lại gallery.
  // Trước đây chỉ chạy khi focus nằm đúng trên #phStage; click lên toolbar là Esc mất tác dụng.
  winOnEscape(el, () => {
    if (P.cropOn) { phCropReset(P); rerender(); return true; }
    if (P.slide) { phStopSlide(P); rerender(); return true; }
    if (P.view === 'viewer') { cmds.back(); return true; }
    return false;
  });
  setTimeout(() => stage.focus(), 30);
}
// ---------------- Settings ----------------
// ═══ ADR-57 Phase 7b: SETTINGS — trang đang xem thuộc về CỬA SỔ, không phải app ═══
// Phân loại theo ADR-57 §B.5:
//   PER-INSTANCE : trang điều hướng (`page`) — cùng lớp với `filesDir`/`expTabs`.
//   PER-APP      : `settingsToggles`, `userName`, `deviceName`, personalization… (giữ global, Windows
//                  cũng chia sẻ giữa mọi cửa sổ) ⇒ KHÔNG đụng tới.
// Biến global `settingsPage` KHÔNG bị xoá: nó đổi vai thành (a) trang mặc định cho instance MỚI và
// (b) khoá persist của ADR-12/ADR-37 ('settingsPage' qua persistShell) ⇒ hydrate/persist y hệt.
function settingsStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  // element rời khỏi registry (render trên DOM đã tháo): rơi về global — không ném, không mất trang
  if (!st) return { get page() { return settingsPage; }, set page(v) { settingsPage = v; } };
  if (st.settings === undefined) st.settings = { page: settingsPage };   // seed lazy (U1: renderer không ghi global)
  return st.settings;
}
// Deep-link từ NGOÀI cửa sổ (notification action, ctx menu desktop/taskbar, search result).
// Đây là điểm coexistence ADR-57: nguồn phát không biết winId nào sẽ nhận. Quy ước: instance
// MRU-newest nhận deep-link (giống Windows: Settings đưa cửa sổ đang có lên và đổi trang).
// Hành vi đo được trước Phase 7b được giữ NGUYÊN: khi cửa sổ đang mở, `launch` đi nhánh
// restoreWin (KHÔNG renderAppBody) ⇒ trang chỉ đổi ở lần re-render kế tiếp.
function settingsGoto(page) {
  settingsPage = page;                       // mặc định cho instance mới + nguồn persist
  persistShell();
  const wid = winOfApp('settings');
  const st = wid ? stateOf(wid) : null;
  if (st && st.settings) st.settings.page = page;   // instance đang mở nhận trang mới
  launch('settings');
}
function renderSettings(el, s, d) {
  // ADR-57 Phase 7b: trang của CHÍNH cửa sổ này (Phase 1-7 chỉ có 1 ⇒ giá trị y hệt trước)
  const sst = settingsStateOf(winIdOfEl(el));
  // ADR-12: toggles persist (source of truth 'settingsToggles'; effect qua applySettingsToggles)
  const tg = uiGet('settingsToggles', { notifications: true, nightlight: false, transparency: true, animations: true });
  const toggle = (key, label, sub) => `
    <div class="set-card set-toggle">
      <div style="flex:1"><b>${label}</b>${sub ? `<div style="font-size:11px;color:var(--app-muted)">${sub}</div>` : ''}</div>
      <button class="w11-switch ${tg[key] ? 'on' : ''}" data-tg="${key}"><span class="knob"></span></button>
    </div>`;
  const userName = uiGet('userName', 'user');
  const deviceName = uiGet('deviceName', 'STUDYROOM-PC');
  const au28 = audio.audioGet();   // ADR-28
  const vol = Math.round(au28.master * 100);
  const setQ = (el.__setQ || '');
  const pages = {
    system: () => {
      const dC = driveInfo(s.fs, 'C');
      const usedPct = Math.max(1, Math.round((dC.used / dC.total) * 100));
      const gb = fmtBytes;
      return `<h3>System</h3>
      <div class="set-hero">
        <div class="set-hero-ico">${fc('thispc', 46)}</div>
        <div><b>${esc(deviceName)}</b>
          <div class="set-hero-sub">Intel Core i9-14900KS · 64 GB RAM · RTX 5070 Ti</div>
          <div class="set-hero-sub">Windows 11 Pro · Version 24H2 (Build 26100)</div></div>
      </div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Local Disk (C:)</b>
        <div style="font-size:11px;color:var(--app-muted)">${gb(dC.free)} free of ${gb(dC.total)}</div>
        <div class="tm-bar" style="margin-top:6px"><i style="width:${usedPct}%"></i></div></div>
        <button class="tm-btn" data-sysgo="storage">Storage settings</button></div>
      <div class="set-card"><b>Device name</b> ${esc(deviceName)}</div>
      <div class="set-card"><b>Windows 11 Pro</b> Version 24H2 (Build 26100)</div>
      ${toggle('notifications', 'Notifications', 'Get notifications from apps and other senders')}
      ${toggle('nightlight', 'Night light', 'Use warmer colors to help block blue light')}
      <div class="set-card set-toggle"><div style="flex:1"><b>24-hour time</b>
        <div style="font-size:11px;color:var(--app-muted)">Taskbar clock and timestamps use 24-hour format</div></div>
        <button class="w11-switch ${clockGet().format24 === true ? 'on' : ''}" id="setClk24"><span class="knob"></span></button></div>`;
    },
    sound: () => `<h3>Sound</h3>
      <div class="set-card set-toggle"><span style="color:${au28.muted ? 'var(--app-muted)' : 'var(--app-link)'}">${fi('volume', 18)}</span>
        <div style="flex:1"><b>Output device</b>
          <div style="font-size:11px;color:var(--app-muted)">${esc(au28.device)} — Default device</div></div>
        <button class="w11-switch ${au28.muted ? '' : 'on'}" id="setMute" title="${au28.muted ? 'Unmute' : 'Mute'}"><span class="knob"></span></button></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Volume</b>
        <div style="font-size:11px;color:var(--app-muted)">Master volume — same control as Quick Settings</div></div>
        <input type="range" id="setVol" min="0" max="100" value="${vol}" style="width:160px">
        <span id="setVolVal" style="width:34px;text-align:right;font-size:12px">${vol}%</span></div>
      <div class="set-card" style="display:block"><b>Output levels</b>
        <div style="font-size:11px;color:var(--app-muted);margin:4px 0 8px">Per-app volume mixer</div>
        ${(() => {
          const mix = [...windows.keys()].map(w => appOfWin(w)).filter((v, i, a) => v && a.indexOf(v) === i);
          const rows = mix.length ? mix : ['system'];
          return rows.map(id => {
            const nm = id === 'system' ? 'System sounds' : APPS[id].name;
            const lv = id === 'system' ? 100 : 60 + (phHash(id) % 40);
            const eff = au28.muted ? 0 : Math.round(lv * au28.master);
            return `<div class="snd-mix"><span class="snd-mix-nm">${id === 'system' ? fi('volume', 13) : appIcon(id, 15)} ${esc(nm)}</span>
              <span class="snd-mix-bar"><i style="width:${eff}%"></i></span>
              <span class="snd-mix-v">${eff}%</span></div>`;
          }).join('');
        })()}</div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Input device</b>
        <div style="font-size:11px;color:var(--app-muted)">Microphone Array (Realtek Audio) — Default</div></div>
        <span style="font-size:11.5px;color:var(--app-good)">Ready</span></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Mono audio</b>
        <div style="font-size:11px;color:var(--app-muted)">Combine left and right channels into one</div></div>
        <button class="w11-switch ${uiGet('sndMono', false) ? 'on' : ''}" id="setMono"><span class="knob"></span></button></div>
      <div class="set-card"><b>More sound settings</b>
        <span style="color:var(--app-muted);font-size:11.5px">2 output devices · 1 input device · 48 000 Hz, 24-bit</span></div>`,
    network: () => { const net = netGet(); return `<h3>Network & internet</h3>
      <div class="set-card"><span style="color:${s.ethernet.plugged && d.pcOnline ? 'var(--app-good)' : 'var(--app-bad)'}">${fi('ethernet', 16)}</span>
        <b>Ethernet</b> ${s.ethernet.plugged ? (s.router.on ? 'Connected — 1 Gbps' : 'No internet (router off?)') : 'Cable unplugged'}</div>
      <div class="set-card set-toggle"><span style="color:${net.wifiLinked ? 'var(--app-good)' : 'var(--app-muted)'}">${fi('wifi', 16)}</span>
        <div style="flex:1"><b>Wi-Fi</b> ${net.wifiOn ? (net.wifiLinked ? esc(net.ssid) + ' — connected, secured' : 'On — not connected') : 'Off'}</div>
        <button class="w11-switch ${net.wifiOn ? 'on' : ''}" id="setWifiSw"><span class="knob"></span></button></div>
      <div class="set-card"><span style="color:${s.router.on ? 'var(--app-good)' : 'var(--app-muted)'}">${fi('wifi', 16)}</span>
        <b>Router "StudyRoom"</b> ${s.router.on ? 'Broadcasting Wi-Fi · 2.4 GHz + 5 GHz' : 'Off — switch the router on at the desk'}</div>
      <div class="set-card" style="display:block"><b>Properties</b>
        <div class="net-props">
          ${[['Connectivity', d.pcOnline ? 'Connected to the Internet' : 'No Internet access'],
             ['Link speed (Receive/Transmit)', s.ethernet.plugged ? '1000/1000 (Mbps)' : '—'],
             ['IPv4 address', d.pcOnline ? '192.168.1.10' : '—'],
             ['IPv4 DNS servers', d.pcOnline ? '192.168.1.1 (Unencrypted)' : '—'],
             ['Default gateway', d.pcOnline ? '192.168.1.1' : '—'],
             ['Physical address (MAC)', 'A4-7B-2E-91-C0-5D'],
             ['Manufacturer', 'Realtek Semiconductor Corp.'],
             ['Description', 'Realtek Gaming 2.5GbE Family Controller'],
             ['Driver version', '11.19.0710.2024']].map(([k, v]) =>
            `<div class="net-prop"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}
        </div></div>
      <div class="set-card" style="display:block"><b>Data usage</b>
        <div style="font-size:11px;color:var(--app-muted);margin:4px 0 8px">Last 30 days</div>
        ${(() => {
          const rows = [['Microsoft Edge', 4.82], ['System', 1.14], ['Windows Update', 0.73], ['Store', 0.21]];
          const max = rows[0][1];
          return rows.map(([nm, gb]) => `<div class="snd-mix"><span class="snd-mix-nm">${esc(nm)}</span>
            <span class="snd-mix-bar"><i style="width:${Math.round(gb / max * 100)}%"></i></span>
            <span class="snd-mix-v">${gb.toFixed(2)} GB</span></div>`).join('');
        })()}</div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Metered connection</b>
        <div style="font-size:11px;color:var(--app-muted)">Limit background data on this network</div></div>
        <button class="w11-switch ${uiGet('netMetered', false) ? 'on' : ''}" id="setMetered"><span class="knob"></span></button></div>`; },
    personal: () => {
      // ADR-23: ĐỌC persGet, GHI persSet — Settings không giữ state riêng
      const p = persGet();
      const WPS = [['blue', 'Windows (default)'], ['dark', 'Dark'], ['sunrise', 'Sunrise'], ['forest', 'Forest'], ['slate', 'Slate']];
      const ACCENTS = ['#0067c0', '#7719aa', '#c30052', '#c74634', '#0f7b0f', '#5c6bc0', '#00707a'];
      const picLabel = p.picture.kind === 'file' ? p.picture.name : (WPS.find(w => w[0] === p.picture.id)?.[1] || 'Windows');
      // ẢNH THẬT trong máy ảo — chọn trực tiếp làm hình nền, đúng nút "Browse photos" của Windows
      const myPics = ['Pictures', 'Desktop', 'Downloads']
        .flatMap(d0 => phListIn(d0).map(f => ({ dir: d0, f })))
        .slice(0, 12);
      const thMode = themeGet().mode;
      return `<h3>Personalization</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Choose your mode</b>
        <div style="font-size:11px;color:var(--app-muted)">Change the colors that appear in Windows and your apps</div></div>
        <select id="persThMode" class="pers-mode-sel">
          <option value="light" ${thMode === 'light' ? 'selected' : ''}>Light</option>
          <option value="dark" ${thMode === 'dark' ? 'selected' : ''}>Dark</option>
          <option value="custom" ${thMode === 'custom' ? 'selected' : ''}>Custom</option>
        </select></div>
      <div class="set-card" style="display:block"><b>Select a theme to apply</b>
        <div class="th-grid">${PERS_THEMES.map(t => `
          <div class="th-item ${p.bgMode === 'picture' && p.picture.kind === 'preset' && p.picture.id === t.wp && p.accent === t.accent ? 'sel' : ''}" data-th="${t.id}" title="${escT(t.label)}">
            <div class="wp-thumb wp-${t.wp}"><span class="th-dot" style="background:${t.accent}"></span></div><span>${esc(t.label)}</span></div>`).join('')}</div></div>
      <div class="set-card" style="display:block"><b>Personalize your background</b>
        <div class="pers-mode-row"><span style="color:var(--app-muted);font-size:12px">Background</span>
          <select id="persBgMode">
            <option value="picture" ${p.bgMode === 'picture' ? 'selected' : ''}>Picture</option>
            <option value="solid" ${p.bgMode === 'solid' ? 'selected' : ''}>Solid color</option>
            <option value="slideshow" ${p.bgMode === 'slideshow' ? 'selected' : ''}>Slideshow</option>
          </select></div>
        ${p.bgMode === 'picture' ? `
          ${(() => {
            const rec = persRecent();
            if (!rec.length) return '';
            const cell = r => r.kind === 'preset'
              ? `<div class="wp-item" data-wp="${escT(r.id)}" title="${escT((WPS.find(w => w[0] === r.id) || [, r.id])[1])}">
                   <div class="wp-thumb wp-${escT(r.id)}"></div><span>${esc((WPS.find(w => w[0] === r.id) || [, r.id])[1])}</span></div>`
              : (() => {
                  const f = fsList(store.get().fs, r.dir).find(x => x.name === r.name);
                  return `<div class="wp-item" data-wpfile="${escT(r.name)}" data-wpdir="${escT(r.dir)}" title="${escT(r.name)}">
                    <div class="wp-thumb" style="background:#0a1828 center/cover no-repeat url('${phBitmap(f.name, f.content).url}')"></div>
                    <span>${esc(r.name)}</span></div>`; })();
            return `<div style="font-size:11.5px;color:var(--app-muted);margin:8px 0 4px">Recent images</div>
              <div class="wp-grid">${rec.map(cell).join('')}</div>`;
          })()}
          <div style="font-size:11.5px;color:var(--app-muted);margin:10px 0 4px">Windows backgrounds — current: <b>${esc(picLabel)}</b></div>
          <div class="wp-grid">${WPS.map(([id, label]) => `
            <div class="wp-item ${p.picture.kind === 'preset' && p.picture.id === id ? 'sel' : ''}" data-wp="${id}" title="${label}">
              <div class="wp-thumb wp-${id}"></div><span>${label}</span></div>`).join('')}</div>
          <div style="font-size:11.5px;color:var(--app-muted);margin:10px 0 4px">Your photos</div>
          ${myPics.length ? `<div class="wp-grid">${myPics.map(({ dir: d0, f }) => `
            <div class="wp-item ${p.picture.kind === 'file' && p.picture.name === f.name && p.picture.dir === d0 ? 'sel' : ''}"
                 data-wpfile="${escT(f.name)}" data-wpdir="${escT(d0)}" title="${escT(fsDisplayPath(d0) + '\\' + f.name)}">
              <div class="wp-thumb" style="background:#0a1828 center/cover no-repeat url('${phBitmap(f.name, f.content).url}')"></div>
              <span>${esc(f.name)}</span></div>`).join('')}</div>`
            : `<div style="font-size:11.5px;color:var(--app-muted);padding:6px 0">No pictures yet — drag an image onto the desktop, or save one from Paint.</div>`}
          <div class="pers-mode-row" style="margin-top:8px"><span style="color:var(--app-muted);font-size:12px">Choose a fit for your desktop image</span>
            <select id="persFit">${['fill', 'fit', 'stretch', 'center', 'tile'].map(ft => `
              <option value="${ft}" ${p.fit === ft ? 'selected' : ''}>${ft[0].toUpperCase() + ft.slice(1)}</option>`).join('')}</select></div>`
        : p.bgMode === 'solid' ? `
          <div style="font-size:11.5px;color:var(--app-muted);margin:8px 0 4px">Choose your background color</div>
          <div class="ac-row">${PERS_SOLIDS.map(c => `
            <button class="ac-sw ${p.solid === c ? 'sel' : ''}" data-solid="${c}" style="background:${c}"></button>`).join('')}</div>`
        : `
          <div class="pers-mode-row" style="margin-top:8px"><span style="color:var(--app-muted);font-size:12px">Change picture every</span>
            <select id="persSlideInt">${[[1, '1 minute'], [10, '10 minutes'], [30, '30 minutes'], [60, '1 hour']].map(([v, l]) => `
              <option value="${v}" ${p.slideshow.intervalMin === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div style="font-size:11.5px;color:var(--app-muted);margin-top:6px">Album: <b>Pictures</b> (${phListIn(p.slideshow.dir || 'Pictures').length} images)</div>`}
      </div>
      <div class="set-card" style="display:block"><b>Accent color</b>
        <div class="ac-row">${ACCENTS.map(c => `
          <button class="ac-sw ${p.accent === c ? 'sel' : ''}" data-ac="${c}" style="background:${c}"></button>`).join('')}</div></div>
      ${toggle('transparency', 'Transparency effects', 'Windows and surfaces appear translucent')}
      ${toggle('animations', 'Animation effects', 'Windows and controls animate')}`;
    },
    apps: () => {
      // ADR-21: Default apps INTERACTIVE — ĐỌC qua resolveFileApp, GHI qua chooseAppDialog→setDefaultApp
      assocHydrate();
      const extQ = (el.__extQ || '').toLowerCase().replace(/^\./, '');
      const allExts = [...new Set(Object.values(APPS).flatMap(a => a.exts || []))].sort();
      const shown = extQ ? allExts.filter(x => x.includes(extQ)) : allExts;
      const nOv = Object.keys(assocOverrides).length;
      return `<h3>Apps</h3>
      <div class="set-sub">Installed apps (${Object.keys(APPS).filter(appInstalled).length})</div>
      ${Object.entries(APPS).filter(([id]) => appInstalled(id)).map(([id, a]) => `
        <div class="set-card set-appline"><span class="nm">${appIcon(id, 18)} <b>${esc(a.name)}</b></span>
          <span style="color:var(--app-muted);font-size:11.5px">${esc(a.exe)}.exe · Microsoft Corporation</span>
          <button class="tm-btn" data-uninst="${id}" style="margin-left:auto">Uninstall</button></div>`).join('')}
      ${uninstalledList().length ? `<div class="set-sub" style="margin-top:14px">Uninstalled</div>
        ${uninstalledList().map(id => `
          <div class="set-card set-appline"><span class="nm">${appIcon(id, 18)} <b>${esc(APPS[id].name)}</b></span>
            <span style="color:var(--app-muted);font-size:11.5px">Removed from this PC</span>
            <button class="tm-btn" data-reinst="${id}" style="margin-left:auto">Reinstall</button></div>`).join('')}` : ''}
      <div class="set-sub" style="margin-top:14px">Default apps (by file type)</div>
      <div class="set-card set-extfind"><span>${fi('search', 13)}</span>
        <input id="setExtQ" placeholder="Search file types (e.g. .txt)" value="${escT(el.__extQ || '')}"></div>
      ${shown.length ? shown.map(x => {
        const did = resolveFileApp('f.' + x);
        const isOv = x in assocOverrides && assocOverrides[x] !== appForExt(x);
        return `
        <div class="set-card set-appline set-extrow" data-ext="${x}" title="Choose a default app for .${x}">
          <span class="nm" style="min-width:70px"><b>.${x}</b></span>
          <span class="ext-def">${did ? `${appIcon(did, 16)} ${esc(appAssocName(did))}` : '<i>None</i>'}
            ${isOv ? `<button class="tm-btn ext-reset" data-extreset="${x}" title="Reset to default">${fi('undo', 12)}</button>` : ''}
            ${fi('chevR', 11)}</span></div>`; }).join('')
      : '<div class="set-card" style="color:var(--app-muted)">No file types match your search.</div>'}
      <div class="set-card set-toggle" style="margin-top:8px"><div style="flex:1"><b>Reset all default apps</b>
        <div style="font-size:11px;color:var(--app-muted)">${nOv ? nOv + ' file type' + (nOv === 1 ? '' : 's') + ' customized' : 'All file types use recommended defaults'}</div></div>
        <button class="tm-btn" id="setAssocReset" ${nOv ? '' : 'disabled'}>Reset</button></div>`;
    },
    accounts: () => `<h3>Accounts</h3>
      <div class="set-card set-toggle"><div class="set-avatar">${esc(userName[0].toUpperCase())}</div>
        <div style="flex:1"><b>${esc(userName)}</b><div style="font-size:11px;color:var(--app-muted)">Local account · Administrator</div></div>
        <button class="tm-btn" id="setRenameUser">Change name</button></div>
      <div class="set-card" style="display:block"><b>Sign-in options</b>
        <div style="font-size:11px;color:var(--app-muted);margin:4px 0 8px">Ways to sign in to this device</div>
        <div class="net-props">
          ${[['Windows Hello Face', 'Not available — no compatible camera', false],
             ['Windows Hello Fingerprint', 'Not available — no fingerprint reader', false],
             ['PIN (Windows Hello)', 'Not set up', false],
             ['Password', 'Not set — this account signs in automatically', false],
             ['Picture password', 'Not set up', false]].map(([k, v]) =>
            `<div class="net-prop"><span>${k}</span><b style="color:var(--app-muted);font-weight:400">${esc(v)}</b></div>`).join('')}
        </div></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Dynamic lock</b>
        <div style="font-size:11px;color:var(--app-muted)">Lock the device when you step away</div></div>
        <button class="w11-switch ${uiGet('accDynLock', false) ? 'on' : ''}" id="setDynLock"><span class="knob"></span></button></div>
      <div class="set-card" style="display:block"><b>Storage used by this account</b>
        <div style="font-size:11px;color:var(--app-muted);margin:4px 0 8px">Files in your user profile</div>
        ${(() => {
          const dirs = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'Music'];
          const sizeOf = d0 => (fsList(store.get().fs, d0) || []).reduce((n, f) => n + entrySizeOf(f), 0);
          const rows = dirs.map(d0 => [d0, sizeOf(d0)]).sort((a, b) => b[1] - a[1]);
          const max = Math.max(1, rows[0][1]);
          return rows.map(([nm, bts]) => `<div class="snd-mix"><span class="snd-mix-nm">${navIco(nm, 14)} ${esc(nm)}</span>
            <span class="snd-mix-bar"><i style="width:${Math.max(2, Math.round(bts / max * 100))}%"></i></span>
            <span class="snd-mix-v">${esc(fmtBytes(bts))}</span></div>`).join('');
        })()}</div>
      <div class="set-card"><b>Email & accounts</b>
        <span style="color:var(--app-muted);font-size:11.5px">No Microsoft account linked — this PC uses a local account</span></div>`,
    // ADR-37: đọc printer từ service ADR-36 (PRINTERS/prtDefault/prtQueueGet) — không state riêng
    printers: () => {
      const def = prtDefault();
      const q = prtQueueGet();
      const jobRow = j => `
        <div class="prt-job">
          <span class="prt-job-nm">${fi('file', 13)} ${esc(j.title)}</span>
          <span class="prt-job-meta">${esc(j.printer)} · ${j.pages} page${j.pages === 1 ? '' : 's'}</span>
          <span class="prt-job-st ${j.status}">${esc(j.status)}</span>
          ${j.status === 'canceled' ? '' : `<button class="tm-btn" data-prtcancel="${j.id}">Cancel</button>`}
        </div>`;
      return `<h3>Printers &amp; scanners</h3>
      ${PRINTERS.map(pr => `
        <div class="set-card set-toggle" data-prtcard="${pr.id}">
          <span style="color:var(--app-muted)">${fi('file', 16)}</span>
          <div style="flex:1"><b>${esc(pr.name)}</b>
            <div style="font-size:11px;color:var(--app-muted)">${esc(pr.desc)}${pr.id === def ? ' · Default' : ''}</div></div>
          ${pr.id === def
            ? '<span class="prt-badge">Default</span>'
            : `<button class="tm-btn" data-prtdef="${pr.id}">Set as default</button>`}
        </div>`).join('')}
      <div class="set-card set-toggle"><div style="flex:1"><b>Let Windows manage my default printer</b>
        <div style="font-size:11px;color:var(--app-muted)">Off — the printer chosen above stays default</div></div>
        <button class="w11-switch" id="prtAutoDef" disabled><span class="knob"></span></button></div>
      <h3 style="margin-top:14px">Print queue</h3>
      <div class="set-card prt-qcard">
        ${q.length ? `<div class="prt-qlist">${q.map(jobRow).join('')}</div>
          <button class="tm-btn" id="prtClearQ" style="margin-top:8px">Clear queue</button>`
        : '<span style="font-size:11.5px;color:var(--app-muted)">The print queue is empty. Printed documents appear here.</span>'}
      </div>`;
    },
    // ═══ ADR-59: Accessibility ═══
    access: () => {
      const a = a11yGet();
      return `<h3>Accessibility</h3>
      <h3 style="margin-top:4px">Vision</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Text size</b>
        <div style="font-size:11px;color:var(--app-muted)">Make text bigger across the shell and apps</div></div>
        <input type="range" id="setTxtScale" min="100" max="200" step="25" value="${a.textScale}" style="width:160px">
        <span id="setTxtScaleVal" style="width:44px;text-align:right;font-size:12px">${a.textScale}%</span></div>
      <div class="set-card"><b>Sample text</b>
        <div class="set-card" style="margin-top:6px" id="setTxtSample">The quick brown fox jumps over the lazy dog</div></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>High contrast</b>
        <div style="font-size:11px;color:var(--app-muted)">Black background with yellow text and strong borders</div></div>
        <button class="w11-switch ${a.highContrast ? 'on' : ''}" id="setHC"><span class="knob"></span></button></div>
      <h3 style="margin-top:14px">Interaction</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Large mouse pointer</b>
        <div style="font-size:11px;color:var(--app-muted)">Use an oversized pointer that is easier to track</div></div>
        <button class="w11-switch ${a.bigCursor ? 'on' : ''}" id="setCur"><span class="knob"></span></button></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Make focus easier to see</b>
        <div style="font-size:11px;color:var(--app-muted)">Thick outline on the keyboard-focused control</div></div>
        <button class="w11-switch ${a.focusRing ? 'on' : ''}" id="setFocusRing"><span class="knob"></span></button></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Reduce motion</b>
        <div style="font-size:11px;color:var(--app-muted)">Turn off window and control animations</div></div>
        <button class="w11-switch ${a.reduceMotion ? 'on' : ''}" id="setReduceMotion"><span class="knob"></span></button></div>`;
    },
    // ═══ ADR-58: Time & language — mặt điều khiển của ADR-30 ═══
    time: () => {
      const ck = clockGet();
      const tzId = ck.timezone || 'local';
      const is24 = ck.format24 === true;
      const auto = ck.format24 === null;
      return `<h3>Time &amp; language</h3>
      <div class="set-card"><b>Current date and time</b>
        <div style="font-size:11px;color:var(--app-muted)" id="setClkNow">${esc(clockFormat(null, 'weekday-full'))} &middot; ${esc(clockFormat(null, 'time'))}</div></div>
      <h3 style="margin-top:14px">Date &amp; time</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Time zone</b>
        <div style="font-size:11px;color:var(--app-muted)">Affects every clock surface (tray, calendar, file times)</div></div>
        <select id="setTz" style="max-width:260px">${TZ_LIST.map(t =>
          `<option value="${escT(t.id)}" ${t.id === tzId ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Use 24-hour clock</b>
        <div style="font-size:11px;color:var(--app-muted)">${auto ? 'Following the region format' : (is24 ? '13:45' : '1:45 PM')}</div></div>
        <button class="w11-switch ${is24 ? 'on' : ''}" id="setClk24"><span class="knob"></span></button></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Set clock format automatically</b>
        <div style="font-size:11px;color:var(--app-muted)">Let the region format decide 12- or 24-hour</div></div>
        <button class="w11-switch ${auto ? 'on' : ''}" id="setClkAuto"><span class="knob"></span></button></div>
      <h3 style="margin-top:14px">Language &amp; region</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Regional format</b>
        <div style="font-size:11px;color:var(--app-muted)">Dates and times use this format</div></div>
        <select id="setLocale" style="max-width:260px">${LOCALE_LIST.map(l =>
          `<option value="${escT(l.id)}" ${(ck.locale || '') === l.id ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select></div>
      <div class="set-card"><b>Format preview</b>
        <div style="font-size:11px;color:var(--app-muted)" id="setClkPrev">Short date: ${esc(clockFormat(null, 'date'))}
          &middot; Long date: ${esc(clockFormat(null, 'weekday-full'))}
          &middot; Time: ${esc(clockFormat(null, 'time'))}</div></div>`;
    },
    // Storage — dung lượng TÍNH THẬT từ cây fs (không phải số cứng)
    storage: () => {
      const bytesOf = (node) => {
        if (!node) return 0;
        if (node.type === 'folder' || node.children) {
          return (node.children || []).reduce((n, c) => n + bytesOf(c), 0);
        }
        return (node.content || '').length;
      };
      const dirBytes = (path) => {
        const n = fsResolve(store.get().fs, path);
        return n ? bytesOf(n) : 0;
      };
      const fmt = fmtBytes;
      const rows = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'OneDrive', 'Trash']
        .map(d => ({ d, b: dirBytes(d) }))
        .sort((a, b) => b.b - a.b);
      // Dung lượng ổ THẬT lấy từ driveInfo (cùng nguồn với This PC / Properties / Task Manager)
      const dC = driveInfo(store.get().fs, 'C'), dD = driveInfo(store.get().fs, 'D');
      const pctOf = (d) => Math.max(1, Math.min(100, (d.used / d.total) * 100));
      const trash = dirBytes('Trash');
      const maxB = Math.max(1, rows[0]?.b || 1);
      return `<h3>Storage</h3>
      <div class="set-card"><b>Local Disk (C:)</b>
        <div style="font-size:11px;color:var(--app-muted);margin:4px 0 6px">${fmtBytes(dC.free)} free of ${fmtBytes(dC.total)}</div>
        <div class="tm-bar"><i style="width:${pctOf(dC).toFixed(2)}%"></i></div></div>
      <div class="set-card"><b>Data (D:)</b>
        <div style="font-size:11px;color:var(--app-muted);margin:4px 0 6px">${fmtBytes(dD.free)} free of ${fmtBytes(dD.total)}</div>
        <div class="tm-bar"><i style="width:${pctOf(dD).toFixed(2)}%"></i></div></div>
      <h3 style="margin-top:14px">Storage used by folder</h3>
      ${rows.map(r => `
        <div class="set-card set-toggle" data-stgo="${escT(r.d)}" style="cursor:default">
          <div style="flex:1"><b>${esc(r.d === 'Trash' ? 'Recycle Bin' : r.d)}</b>
            <div class="tm-bar" style="margin-top:5px"><i style="width:${((r.b / maxB) * 100).toFixed(1)}%"></i></div></div>
          <span style="font-size:12px;color:var(--app-muted);min-width:74px;text-align:right">${fmt(r.b)}</span>
        </div>`).join('')}
      <h3 style="margin-top:14px">Cleanup recommendations</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Recycle Bin</b>
        <div style="font-size:11px;color:var(--app-muted)">${dirList('Trash').length} item(s) · ${fmt(trash)}</div></div>
        <button class="tm-btn" id="stgEmptyBin" ${dirList('Trash').length ? '' : 'disabled'}>Empty now</button></div>`;
    },
    about: () => `<h3>About</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>${esc(deviceName)}</b>
        <div style="font-size:11px;color:var(--app-muted)">Device name</div></div>
        <button class="tm-btn" id="setRenamePc">Rename this PC</button></div>
      <div class="set-card"><b>Processor</b> Intel Core i9-14900KS (24C/32T, up to 6.2 GHz)</div>
      <div class="set-card"><b>Installed RAM</b> 64.0 GB (DDR5-6400)</div>
      <div class="set-card"><b>GPU</b> NVIDIA GeForce RTX 5070 Ti 16 GB</div>
      <div class="set-card"><b>Storage</b> NVMe SSD 4 TB — C: ${DISK_C_GB} GB · D: ${(DISK_D_GB / 1024).toFixed(1)} TB</div>
      <div class="set-card"><b>Edition</b> Windows 11 Pro · Version 24H2 · Build 26100.2033</div>`,
  };
  // self-heal khoá persist cũ không còn tồn tại. Chữa CẢ instance lẫn global để giữ
  // đúng hành vi trước Phase 7b (global hỏng từng được persistShell() ghi đè lại thành 'system').
  if (!pages[sst.page]) { sst.page = 'system'; if (!pages[settingsPage]) settingsPage = 'system'; }
  // "Find a setting" — filter registry (label/sub/keywords)
  const hits = setQ ? searchSettingsPages(setQ) : null;   // ADR-22: cùng provider + ranking với taskbar search
  el.innerHTML = `<div class="set">
    <div class="set-nav">
      <div class="set-user-mini"><div class="set-avatar sm">${esc(userName[0].toUpperCase())}</div>
        <div><b>${esc(userName)}</b><div style="font-size:10.5px;color:var(--app-muted)">Local account</div></div></div>
      <div class="set-find"><span>${fi('search', 12)}</span>
        <input id="setFind" placeholder="Find a setting" value="${escT(setQ)}"></div>
      ${hits ? `<div class="set-find-out">${hits.length
        ? hits.map(p0 => `<div class="set-nav-item" data-sp="${p0.id}">${fi(p0.icon, 15)} ${p0.label}
            <small style="color:var(--app-muted);margin-left:auto">${esc(p0.sub.split(',')[0])}</small></div>`).join('')
        : '<div style="padding:8px 12px;font-size:11.5px;color:var(--app-muted)">No results found</div>'}</div>`
      : SETTINGS_PAGES.map(p0 =>
        `<div class="set-nav-item ${sst.page === p0.id ? 'sel' : ''}" data-sp="${p0.id}" tabindex="0">${fi(p0.icon, 15)} ${p0.label}</div>`).join('')}
    </div>
    <div class="set-main">${pages[sst.page]()}</div></div>`;
  el.querySelectorAll('[data-sp]').forEach(x => x.onclick = () => {
    sst.page = x.dataset.sp;              // ADR-57 Phase 7b: trang của cửa sổ này
    settingsPage = x.dataset.sp;          // ADR-12: nguồn persist 'settingsPage' giữ nguyên
    el.__setQ = ''; audio.click(); persistShell(); renderAppBody('settings', el);
  });
  // ADR-12: keyboard navigation sidebar (Arrow/Enter)
  const navEl = el.querySelector('.set-nav');
  navEl.onkeydown = e => {
    if (e.target instanceof HTMLInputElement) return;
    const items = [...el.querySelectorAll('.set-nav-item')];
    const cur = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      items[Math.max(0, Math.min(items.length - 1, (cur < 0 ? 0 : cur + (e.key === 'ArrowDown' ? 1 : -1))))]?.focus();
    } else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); e.stopPropagation(); items[cur].click(); }
  };
  // Find a setting
  const findIn = el.querySelector('#setFind');
  findIn.onkeydown = e => e.stopPropagation();
  let ft = null;
  findIn.oninput = () => {
    clearTimeout(ft);
    ft = setTimeout(() => {
      el.__setQ = findIn.value;
      renderAppBody('settings', el);
      const f2 = el.querySelector('#setFind');
      if (f2) { f2.focus(); f2.setSelectionRange(f2.value.length, f2.value.length); }
    }, 200);
  };
  // ADR-37: Printers page — set default / cancel job / clear queue (đều gọi service ADR-36)
  el.querySelectorAll('[data-prtdef]').forEach(btn => btn.onclick = () => {
    audio.click(); prtSetDefault(btn.dataset.prtdef); renderAppBody('settings', el);
  });
  el.querySelectorAll('[data-prtcancel]').forEach(btn => btn.onclick = () => {
    audio.click(); prtCancel(btn.dataset.prtcancel); renderAppBody('settings', el);
  });
  const clrQ = el.querySelector('#prtClearQ');
  if (clrQ) clrQ.onclick = () => { audio.click(); prtClearQueue(); renderAppBody('settings', el); };
  // toggles — persist + effect provider (transparency/animations/nightlight đều THẬT)
  el.querySelectorAll('[data-tg]').forEach(sw => sw.onclick = () => {
    audio.click();
    tg[sw.dataset.tg] = !tg[sw.dataset.tg];
    uiSet('settingsToggles', tg);
    applySettingsToggles(tg);
    renderAppBody('settings', el);
  });
  // Sound: volume slider + mute — CÙNG state 'volume' với Quick Settings (không duplicate)
  const sv = el.querySelector('#setVol');
  if (sv) {
    sv.oninput = () => {
      audio.audioVolume(sv.value / 100);   // ADR-28: cửa ghi duy nhất
      el.querySelector('#setVolVal').textContent = sv.value;
      const hudRng = document.getElementById('rngVol');
      if (hudRng) hudRng.value = audio.audioGet().effective;
    };
    sv.onchange = () => { audio.click(); renderAppBody('settings', el); };
    el.querySelector('#setMute').onclick = () => {
      audio.click();
      audio.audioMute();                   // ADR-28: mute = cờ, slider giữ vị trí
      renderAppBody('settings', el);
    };
  }
  // công tắc lưu trạng thái thật (Sound / Network / Accounts)
  for (const [id, key] of [['setMono', 'sndMono'], ['setMetered', 'netMetered'], ['setDynLock', 'accDynLock']]) {
    const sw = el.querySelector('#' + id);
    if (sw) sw.onclick = () => { audio.click(); uiSet(key, !uiGet(key, false)); renderAppBody('settings', el); };
  }
  el.querySelectorAll('[data-sysgo]').forEach(btn => btn.onclick = () => {
    audio.click(); sst.page = btn.dataset.sysgo; settingsPage = btn.dataset.sysgo;
    persistShell(); renderAppBody('settings', el);
  });
  // Apps: Uninstall / Reinstall — dùng chung service với menu Start
  el.querySelectorAll('[data-uninst]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click(); appUninstall(b.dataset.uninst);
  });
  el.querySelectorAll('[data-reinst]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click(); appReinstall(b.dataset.reinst);
  });
  // Storage: mở nhanh thư mục trong Explorer + dọn Recycle Bin qua service ADR-20
  el.querySelectorAll('[data-stgo]').forEach(card => card.onclick = () => {
    audio.click();
    const d = card.dataset.stgo;
    navTo(d); launch('files');
  });
  const stgBin = el.querySelector('#stgEmptyBin');
  if (stgBin) stgBin.onclick = async () => {
    audio.click();
    await rbEmpty();
    renderAppBody('settings', el);
  };
  // ═══ ADR-59: Accessibility — CHỈ gọi a11ySet(); hiệu ứng do a11yApply + CSS lo ═══
  const txtScale = el.querySelector('#setTxtScale');
  if (txtScale) {
    // kéo = xem trước tức thì (không re-render để không mất con trỏ chuột trên slider)
    txtScale.oninput = () => {
      a11ySet({ textScale: +txtScale.value });
      const lab = el.querySelector('#setTxtScaleVal');
      if (lab) lab.textContent = txtScale.value + '%';
    };
    txtScale.onchange = () => { audio.click(); renderAppBody('settings', el); };
    el.querySelector('#setHC').onclick = () => { audio.click(); a11ySet({ highContrast: !a11yGet().highContrast }); renderAppBody('settings', el); };
    el.querySelector('#setCur').onclick = () => { audio.click(); a11ySet({ bigCursor: !a11yGet().bigCursor }); renderAppBody('settings', el); };
    el.querySelector('#setFocusRing').onclick = () => { audio.click(); a11ySet({ focusRing: !a11yGet().focusRing }); renderAppBody('settings', el); };
    el.querySelector('#setReduceMotion').onclick = () => { audio.click(); a11ySet({ reduceMotion: !a11yGet().reduceMotion }); renderAppBody('settings', el); };
  }
  // ═══ ADR-58: Time & language — CHỈ gọi clockSet() của ADR-30, không giữ state riêng ═══
  const tzSel = el.querySelector('#setTz');
  if (tzSel) {
    tzSel.onchange = () => { audio.click(); clockSet({ timezone: tzSel.value }); renderAppBody('settings', el); };
    // 24h ON  ⇒ format24 = true;  OFF ⇒ false (tường minh 12h, KHÔNG rơi về auto)
    el.querySelector('#setClk24').onclick = () => {
      audio.click();
      clockSet({ format24: !(clockGet().format24 === true) });
      renderAppBody('settings', el);
    };
    // "tự động" ON ⇒ format24 = null (theo locale — mặc định ADR-30);
    // tắt ⇒ chốt lại giá trị đang HIỂN THỊ để người dùng không thấy giờ nhảy.
    el.querySelector('#setClkAuto').onclick = () => {
      audio.click();
      const cur = clockGet();
      if (cur.format24 === null) {
        const shown = clockFormat(null, 'time');
        clockSet({ format24: !/[AP]M/i.test(shown) });
      } else {
        clockSet({ format24: null });
      }
      renderAppBody('settings', el);
    };
    const locSel = el.querySelector('#setLocale');
    locSel.onchange = () => { audio.click(); clockSet({ locale: locSel.value || null }); renderAppBody('settings', el); };
  }
  // ═══ ADR-21: Default apps wiring — Settings CHỈ GỌI service, không tự lưu ═══
  const extQIn = el.querySelector('#setExtQ');
  if (extQIn) {
    extQIn.onkeydown = e => e.stopPropagation();
    let eqT = null;
    extQIn.oninput = () => {
      clearTimeout(eqT);
      eqT = setTimeout(() => {
        el.__extQ = extQIn.value;
        renderAppBody('settings', el);
        const q2 = el.querySelector('#setExtQ');
        if (q2) { q2.focus(); q2.setSelectionRange(q2.value.length, q2.value.length); }
      }, 200);
    };
  }
  el.querySelectorAll('.set-extrow').forEach(rw => rw.onclick = async e => {
    if (e.target.closest('.ext-reset')) return;
    audio.click();
    const picked = await chooseAppDialog('f.' + rw.dataset.ext, { mode: 'default' });
    if (picked) renderAppBody('settings', el);
  });
  el.querySelectorAll('[data-extreset]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    clearDefaultApp(b.dataset.extreset);
    renderAppBody('settings', el);
  });
  const arBtn = el.querySelector('#setAssocReset');
  if (arBtn) arBtn.onclick = async () => {
    audio.click();
    const ok = await w11Dialog({ title: 'Reset default apps', icon: 'refresh',
      body: 'This will reset all file types to the Microsoft recommended defaults.<br>Do you want to continue?',
      buttons: [{ label: 'Reset', primary: true, value: 'yes' }, { label: 'Cancel', value: 'no' }] });
    if (ok === 'yes') { resetAllDefaults(); renderAppBody('settings', el); }
  };
  // ADR-58: handler `#setClk24` CŨ của ADR-30 đã bị gỡ khỏi đây.
  // Nó là DEAD CODE có sẵn: không trang Settings nào render id `#setClk24` (đo được — trước
  // ADR-58 grep `setClk24` chỉ ra ĐÚNG một chỗ là handler này), nên nó chưa từng chạy. Khi
  // ADR-58 tạo ra công tắc mang đúng id đó, handler cũ bắt đầu nổ SAU handler mới và ghi đè
  // `false` thành `null` (đo được: bật→true, tắt→null thay vì false). Logic 24h nay nằm CHUNG
  // một chỗ trong khối ADR-58 phía trên.
  // ADR-27: Wi-Fi switch — ghi qua service duy nhất
  const wsw = el.querySelector('#setWifiSw');
  if (wsw) wsw.onclick = () => { audio.click(); netSet({ on: !netGet().wifiOn }); renderAppBody('settings', el); };
  // Accounts: change name (uiSet 'userName')
  const ru = el.querySelector('#setRenameUser');
  if (ru) ru.onclick = async () => {
    const res = await w11Dialog({ title: 'Change your name', icon: 'user',
      body: 'Type a new name for your account:', input: { value: userName },
      buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value === 'ok' && res.input.trim()) { uiSet('userName', res.input.trim()); renderAppBody('settings', el); }
  };
  // About: rename PC (uiSet 'deviceName', validate như Windows computer name)
  const rp = el.querySelector('#setRenamePc');
  if (rp) rp.onclick = async () => {
    const res = await w11Dialog({ title: 'Rename your PC', icon: 'pc',
      body: 'Enter a new name (letters, numbers, hyphens):', input: { value: deviceName },
      buttons: [{ label: 'Next', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value !== 'ok') return;
    const nv = res.input.trim().toUpperCase();
    if (!nv || !/^[A-Z0-9-]{1,15}$/.test(nv)) {
      await w11Dialog({ title: 'Rename your PC', icon: 'info',
        body: 'PC names must be 1-15 characters: letters, numbers, and hyphens only.',
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
      return;
    }
    uiSet('deviceName', nv);
    renderAppBody('settings', el);
  };
  // ═══ ADR-23: mọi ghi qua persSet (cửa duy nhất) ═══
  const persRerender = () => renderAppBody('settings', el);
  // ADR-24: theme mode — GHI duy nhất qua themeSet
  const thSel = el.querySelector('#persThMode');
  if (thSel) thSel.onchange = () => { audio.click(); themeSet(thSel.value); persRerender(); };
  const bgSel = el.querySelector('#persBgMode');
  if (bgSel) bgSel.onchange = () => { audio.click(); persSet({ bgMode: bgSel.value }); persRerender(); };
  const fitSel = el.querySelector('#persFit');
  if (fitSel) fitSel.onchange = () => { audio.click(); persSet({ fit: fitSel.value }); };
  const slInt = el.querySelector('#persSlideInt');
  if (slInt) slInt.onchange = () => { audio.click(); persSet({ slideshow: { ...persGet().slideshow, intervalMin: +slInt.value } }); };
  el.querySelectorAll('[data-solid]').forEach(x => x.onclick = () => {
    audio.click(); persSet({ solid: x.dataset.solid }); persRerender();
  });
  // ảnh thật của người dùng → hình nền (cùng seam persSetPicture với Explorer/Photos)
  el.querySelectorAll('[data-wpfile]').forEach(x => x.onclick = () => {
    audio.click(); persSetPicture(x.dataset.wpdir, x.dataset.wpfile); persRerender();
  });
  el.querySelectorAll('[data-th]').forEach(x => x.onclick = () => {
    audio.click();
    const t = PERS_THEMES.find(t0 => t0.id === x.dataset.th);
    if (t) persSet({ bgMode: 'picture', picture: { kind: 'preset', id: t.wp }, accent: t.accent });
    persRerender();
  });
  el.querySelectorAll('[data-wp]').forEach(x => x.onclick = () => {
    audio.click();
    persSet({ bgMode: 'picture', picture: { kind: 'preset', id: x.dataset.wp } });
    persPushRecent({ kind: 'preset', id: x.dataset.wp });
    renderAppBody('settings', el);
  });
  el.querySelectorAll('[data-ac]').forEach(x => x.onclick = () => {
    audio.click();
    persSet({ accent: x.dataset.ac });
    renderAppBody('settings', el);
  });
}
// wallpaper CSS presets + accent qua CSS variable
// Hình nền mặc định = XANH CƠ BẢN của Windows (không còn lớp SVG cánh hoa giả).
// Người dùng đặt ảnh THẬT của mình qua persSetPicture (Explorer / Photos / kéo-thả / chuột phải).
const WALLPAPERS = {
  blue:   'radial-gradient(ellipse 80% 70% at 50% 42%, #1b62b5 0%, #124a92 42%, #0a2c5e 100%)',
  dark:   'radial-gradient(ellipse 80% 70% at 50% 42%, #2a2f3a 0%, #1b1f27 45%, #0d0f14 100%)',
  sunrise:'linear-gradient(180deg,#23335c 0%,#7d4f74 58%,#d98a5a 100%)',
  forest: 'linear-gradient(160deg,#0d2818 0%,#1d5433 52%,#081a10 100%)',
  slate:  'linear-gradient(155deg,#23262c 0%,#3a4048 50%,#1b1e23 100%)',
};


﻿// ============================================================
// TASK MANAGER (ADR-11/25 REBUILD) — extracted from desktop.js
// ============================================================
// ═══════════════ TASK MANAGER (ADR-11 REBUILD) ═══════════════
// PROCESS PROVIDER duy nhất: apps từ windows Map (WM source of truth) + bg tĩnh.
// Metrics = random-walk có quán tính per-process trong tmMetrics, tick 1s khi TM mở.
let tmTab = 'processes';
let tmSel = null;
let tmSort = { by: 'name', asc: true };
let tmTimer = null;
let tmTick = 0;                       // giây từ khi TM mở (uptime phiên)
let tmHydrated = false;
const tmMetrics = new Map();          // procKey -> {cpu,mem,disk,net, cpuTime, netTotal}
const tmCpuHist = [];                 // 60 mẫu tổng CPU (sparkline Performance)
// Task Manager thật vẽ đồ thị 60 giây cho MỌI tài nguyên, không chỉ CPU
const tmMemHist = [], tmGpuHist = [], tmDiskHist = [], tmNetHist = [];
// ═══════════════ ADR-25: PROCESS & APPLICATION LIFECYCLE SERVICE ═══════════════
// procTable = SOURCE OF TRUTH duy nhất về process identity (PID) + lifetime.
// procSpawn (tại launch) / procExit (tại closeWin + destroyAllWindows) = 2 cửa duy nhất.
// Event-driven — thay lazy cleanup cũ (bug: PID tái sử dụng khi không reader nào chạy
// giữa close→reopen; metrics carry-over giữa 2 instance).
const procTable = new Map();          // key -> { pid, startT }
let procNextPid = 4720;
// background processes — khai báo MỘT lần (name, icon, baseCpu, baseMem)
const TM_BG = [
  ['sys:system', 'System', () => fi('gear', 15), 0.1, 120],
  ['sys:explorer', 'Windows Explorer', () => fc('folder', 15), 0.3, 96],
  ['sys:dwm', 'Desktop Window Manager', () => fi('restoreDown', 15), 0.8, 68],
  ['sys:defender', 'Antimalware Service Executable', () => fi('lock', 15), 0.2, 210],
  ['sys:svchost', 'Service Host: Network Service', () => fi('ethernet', 15), 0.1, 45],
];
function procSpawn(key) {
  // PID MỚI mỗi spawn (invariant 2) + metrics MỚI (invariant 4 — xóa carry-over)
  procTable.set(key, { pid: procNextPid += 4 + Math.floor(Math.random() * 9), startT: Date.now() });
  tmMetrics.delete(key);
  return procTable.get(key).pid;
}
function procExit(key) {
  procTable.delete(key);
  tmMetrics.delete(key);
}
// bg procs: spawn một lần mỗi "phiên máy bật" — PID ổn định suốt phiên (invariant 6)
function procBgEnsure() {
  for (const [key] of TM_BG) if (!procTable.has(key)) procSpawn(key);
}
function procReset() {   // power-cycle = máy mới bật: mọi PID cấp lại từ đầu
  procTable.clear(); tmMetrics.clear();
}
function tmPid(key) {
  // READER — không mutate identity (invariant 1); key lạ (chưa spawn) = 0, không cấp ngầm
  procBgEnsure();
  return procTable.get(key)?.pid || 0;
}
// khởi tạo / random-walk metrics 1 bước (quán tính: giá trị mới gần giá trị cũ)
function tmStep(key, baseCpu, baseMem) {
  let m = tmMetrics.get(key);
  if (!m) {
    m = { cpu: baseCpu + Math.random() * 2, mem: baseMem + Math.random() * 40,
          disk: 0, net: 0, cpuTime: 0, netTotal: 0 };
    tmMetrics.set(key, m);
  }
  m.cpu = Math.max(0, Math.min(35, m.cpu + (Math.random() - 0.5) * 1.6 + (baseCpu - m.cpu) * 0.05));
  m.mem = Math.max(20, m.mem + (Math.random() - 0.5) * 3);
  m.disk = Math.max(0, m.disk * 0.6 + (Math.random() < 0.12 ? Math.random() * 2 : 0));
  const online = store.derived().pcOnline;
  m.net = online ? Math.max(0, m.net * 0.5 + (Math.random() < 0.3 ? Math.random() * 0.4 : 0)) : 0;
  m.cpuTime += m.cpu / 100;           // giây CPU tích lũy THẬT từ simulation
  m.netTotal += m.net / 8;            // KB tích lũy
  return m;
}
// ═══ PROVIDER: danh sách process hiện tại — apps đọc từ windows Map, KHÔNG lưu riêng ═══
function tmProcessList(step) {
  const procs = [];
  // ADR-57 Phase 3: khoá process là winId. Metadata app phải tra qua appOfWin() —
  // APPS[winId] sẽ undefined khi winId != appId (Phase 8) và ném TypeError giết cả shell
  // (đúng lớp lỗi đã từng xảy ra với tbPinned — xem AUDIT-FIX fault injection).
  for (const winId of windows.keys()) {
    const appId = appOfWin(winId);
    const app = APPS[appId];
    if (!app) continue;                     // phòng thủ: id lạ không được làm chết TM
    const m = step ? tmStep(winId, 3, 150) : (tmMetrics.get(winId) || tmStep(winId, 3, 150));
    procs.push({ key: winId, name: app.name, ico: appIcon(appId, 15), kind: 'app',
      pid: tmPid(winId), ...snapM(m) });
  }
  for (const [key, name, ico, bc, bm] of TM_BG) {
    const m = step ? tmStep(key, bc, bm) : (tmMetrics.get(key) || tmStep(key, bc, bm));
    procs.push({ key, name, ico: ico(), kind: 'bg', pid: tmPid(key), ...snapM(m) });
  }
  // ADR-25: KHÔNG lazy cleanup — procExit (event) là nơi dọn duy nhất
  return procs;
  function snapM(m) {
    return { cpu: m.cpu, mem: m.mem, disk: m.disk, net: m.net, cpuTime: m.cpuTime, netTotal: m.netTotal };
  }
}
function tmSorted(procs) {
  const mul = tmSort.asc ? 1 : -1;
  const k = tmSort.by;
  return [...procs].sort((a, b) => {
    let r = 0;
    if (k === 'name') r = a.name.localeCompare(b.name);
    else if (k === 'cpu') r = a.cpu - b.cpu;
    else if (k === 'mem') r = a.mem - b.mem;
    else if (k === 'disk') r = a.disk - b.disk;
    else if (k === 'net') r = a.net - b.net;
    else if (k === 'pid') r = a.pid - b.pid;
    return r * mul;
  });
}
function renderTaskmgr(el, s, d) {
  if (!tmHydrated) {
    tmHydrated = true; tmTab = uiGet('tmTab', 'processes'); tmSort = uiGet('tmSort', tmSort);
    // Task Manager thật mở ra đã có 60 giây lịch sử. Dựng đường nền deterministic
    // (không random mỗi frame) để đồ thị có hình dạng ngay, rồi tick thật ghi đè dần.
    const seed = (buf, base, amp, k) => {
      for (let i = 0; i < 60; i++)
        buf.push(Math.max(0, Math.min(100, Math.round(
          base + Math.sin(i / 5.5 + k) * amp + Math.sin(i / 2.1 + k * 2) * (amp * 0.45)))));
    };
    seed(tmCpuHist, 12, 7, 0); seed(tmMemHist, 13, 3, 1.3);
    seed(tmGpuHist, 6, 4, 2.1); seed(tmDiskHist, 5, 4, 3.4); seed(tmNetHist, 8, 6, 4.2);
  }
  // ═══ UPDATE LOOP 1s (Win11 Normal) — CHỈ khi TM mở, tự tắt khi đóng/minimize ═══
  if (!tmTimer) {
    tmTimer = setInterval(() => {
      const w = windows.get(winOfApp('taskmgr'));
      if (!w) { clearInterval(tmTimer); tmTimer = null; return; }
      if (!visible || w.minimized || store.get().pc.sleeping) return;   // ADR-29: máy ngủ = TM im
      tmTick++;
      tmProcessList(true);                              // step metrics
      const total = Math.min(100, [...tmMetrics.values()].reduce((n, m) => n + m.cpu, 0));
      tmCpuHist.push(total);
      const memG = 8.2 + [...tmMetrics.values()].reduce((n, m) => n + m.mem, 0) / 4096;
      tmMemHist.push(Math.round(memG / 64 * 100));
      tmGpuHist.push(Math.round(3 + total / 4));
      tmDiskHist.push(Math.min(99, Math.round(total / 3)));
      tmNetHist.push(Math.min(100, Math.round([...tmMetrics.values()].reduce((n, m) => n + m.net, 0) * 30)));
      for (const h of [tmCpuHist, tmMemHist, tmGpuHist, tmDiskHist, tmNetHist])
        if (h.length > 60) h.shift();
      const body = w.el.querySelector('.app-body');
      const scroller = body.querySelector('.tm-main');
      const scrollTop = scroller?.scrollTop || 0;
      const scrollLeft = scroller?.scrollLeft || 0;
      renderAppBody('taskmgr', body);
      body.querySelector('.tm-main')?.scrollTo(scrollLeft, scrollTop);
    }, 1000);
  }
  const procs = tmSorted(tmProcessList(false));
  const apps = procs.filter(p => p.kind === 'app');
  const bgs = procs.filter(p => p.kind === 'bg');
  const totalCpu = Math.min(100, procs.reduce((n, p) => n + p.cpu, 0));
  const totalMemGB = 8.2 + procs.reduce((n, p) => n + p.mem, 0) / 4096;
  const memPct = Math.round(totalMemGB / 64 * 100);
  const gpu = d.pcOn ? Math.round(3 + (tmCpuHist[tmCpuHist.length - 1] || 8) / 4) : 0;
  const fmtT = sec => {
    const h = Math.floor(sec / 3600), m2 = Math.floor(sec % 3600 / 60), s2 = Math.floor(sec % 60);
    return `${h}:${String(m2).padStart(2, '0')}:${String(s2).padStart(2, '0')}`;
  };
  const rail = [
    ['processes', 'sort', 'Processes'],
    ['performance', 'chart', 'Performance'],
    ['apphistory', 'clock', 'App history'],
    ['startup', 'play', 'Startup apps'],
    ['details', 'info', 'Details'],
    ['users', 'user', 'Users'],
    ['services', 'gear', 'Services'],
  ];
  const arrow = k => tmSort.by === k ? `<span class="exp-sarr">${fi(tmSort.asc ? 'chevU' : 'chevD', 9)}</span>` : '';
  const pRow = p => `
    <div class="tmp-row ${p.kind === 'app' ? 'app' : ''} ${tmSel === p.key ? 'sel' : ''}" data-proc="${p.key}">
      <span class="nm">${p.ico} ${esc(p.name)}</span>
      <span>${p.cpu.toFixed(1)}%</span><span>${p.mem.toFixed(1)} MB</span>
      <span>${p.disk < 0.05 ? '0' : p.disk.toFixed(1)} MB/s</span><span>${p.net < 0.05 ? '0' : p.net.toFixed(1)} Mbps</span></div>`;
  // sparkline SVG từ history thật
  // Đồ thị 60s kiểu Task Manager: lưới + vùng tô + đường viền, mỗi tài nguyên một màu.
  const spark = (hist, max, tone = 'cpu') => {
    const h2 = hist.length ? hist : [0];
    const n = h2.length;
    const xy = (v, i) => `${(n === 1 ? 100 : i / (n - 1) * 100).toFixed(1)},${(34 - Math.min(v, max) / max * 32).toFixed(1)}`;
    const line = h2.map(xy).join(' ');
    const area = `0,34 ${line} 100,34`;
    return `<svg viewBox="0 0 100 36" preserveAspectRatio="none" class="tm-spark tm-spark-${tone}">
      <g class="tm-grid">${[9, 18, 27].map(y => `<line x1="0" y1="${y}" x2="100" y2="${y}"/>`).join('')}
        ${[25, 50, 75].map(x => `<line x1="${x}" y1="0" x2="${x}" y2="36"/>`).join('')}</g>
      <polygon class="tm-fill" points="${area}"/><polyline class="tm-line" points="${line}"/></svg>`;
  };
  const tabs = {
    processes: () => `
      <div class="tm-toolbar"><h3 style="font-size:16px;margin:0">Processes</h3>
        <span style="margin-left:auto"></span>
        <button class="tm-btn" id="tmRun">${fi('play', 12)} Run new task</button>
        <button class="tm-btn tm-end" id="tmEnd" ${tmSel && windows.has(tmSel) ? '' : 'disabled'}>${fi('close', 12)} End task</button></div>
      <div class="tmp-head tmp-head5">
        <span data-tms="name">Name${arrow('name')}</span><span data-tms="cpu">${totalCpu.toFixed(0)}%<br>CPU${arrow('cpu')}</span>
        <span data-tms="mem">${memPct}%<br>Memory${arrow('mem')}</span><span data-tms="disk">Disk${arrow('disk')}</span><span data-tms="net">Network${arrow('net')}</span></div>
      ${tmSort.by === 'name'
        ? `${apps.length ? '<div class="tmp-group">Apps (' + apps.length + ')</div>' : ''}
           ${apps.map(pRow).join('')}
           <div class="tmp-group">Background processes (${bgs.length})</div>
           ${bgs.map(pRow).join('')}`
        : procs.map(pRow).join('')}`,
    performance: () => `
      <h3 style="font-size:16px">Performance</h3>
      <div class="tm-cards">
        <div class="tm-card"><b>CPU</b><span class="tm-sub">Intel Core i9-14900KS</span>
          <div class="tm-val">${totalCpu.toFixed(0)}%</div>
          ${spark(tmCpuHist, 100, 'cpu')}
          <div class="tm-legend"><span>${(4.2 + totalCpu / 50).toFixed(2)} GHz</span><span>${procs.length} processes</span>
            <span>Up time ${fmtT(tmTick)}</span></div></div>
        <div class="tm-card"><b>Memory</b><span class="tm-sub">64.0 GB DDR5-6400</span>
          <div class="tm-val">${totalMemGB.toFixed(1)}/64 GB <small>(${memPct}%)</small></div>
          ${spark(tmMemHist, 100, 'mem')}
          <div class="tm-legend"><span>In use ${totalMemGB.toFixed(1)} GB</span><span>Available ${(64 - totalMemGB).toFixed(1)} GB</span>
            <span>Slots 2 of 4</span></div></div>
        <div class="tm-card"><b>GPU 0</b><span class="tm-sub">NVIDIA GeForce RTX 5070 Ti</span>
          <div class="tm-val">${gpu}%</div>
          ${spark(tmGpuHist, 100, 'gpu')}
          <div class="tm-legend"><span>16 GB GDDR7</span><span>${41 + Math.round(gpu / 4)}°C</span>
            <span>Driver 566.36</span></div></div>
        <div class="tm-card"><b>Disk 0 (C:)</b><span class="tm-sub">NVMe SSD 4 TB</span>
          <div class="tm-val">${Math.min(99, Math.round(totalCpu / 3))}%</div>
          ${spark(tmDiskHist, 100, 'disk')}
          <div class="tm-legend">${(() => { const d0 = driveInfo(store.get().fs, 'C');
            return `<span>Used ${fmtBytes(d0.used)}</span><span>Free ${fmtBytes(d0.free)}</span><span>Avg 0.4 ms</span>`; })()}</div></div>
        <div class="tm-card"><b>Ethernet</b><span class="tm-sub">Realtek Gaming 2.5GbE</span>
          <div class="tm-val ${d.pcOnline ? 'tm-ok' : 'tm-bad'}" style="font-size:19px">${d.pcOnline ? 'Connected' : 'Disconnected'}</div>
          ${spark(tmNetHist, 100, 'net')}
          <div class="tm-legend">${d.pcOnline
            ? `<span>S: ${(procs.reduce((n, p) => n + p.net, 0) * 120).toFixed(0)} Kbps</span>
               <span>R: ${(procs.reduce((n, p) => n + p.net, 0) * 800).toFixed(0)} Kbps</span><span>IPv4 192.168.1.10</span>`
            : `<span>${s.ethernet.plugged ? 'Cable connected — no gateway' : 'Cable unplugged'}</span>`}</div></div>
        <div class="tm-card"><b>Power</b><span class="tm-sub">Room power strip</span>
          <div class="tm-val ${s.strip.on ? 'tm-ok' : 'tm-bad'}" style="font-size:19px">${s.strip.on ? 'On' : 'Off'}</div>
          <div class="tm-legend" style="margin-top:12px"><span>Wall → Strip → PC</span>
            <span>Router ${s.router.on ? 'on' : 'off'}</span><span>Phone Wi-Fi ${d.phoneOnline ? 'up' : 'down'}</span></div></div>
      </div>`,
    apphistory: () => `
      <h3 style="font-size:16px">App history</h3>
      <p style="font-size:11.5px;color:var(--app-muted);margin:6px 0 12px">Resource usage for apps in this session (accumulated live)</p>
      <div class="tmp-head"><span>Name</span><span>CPU time</span><span>Network</span></div>
      ${apps.length ? apps.map(p => `
        <div class="tmp-row"><span class="nm">${p.ico} ${esc(p.name)}</span>
        <span>${fmtT(p.cpuTime)}</span><span>${p.netTotal < 1024 ? p.netTotal.toFixed(1) + ' KB' : (p.netTotal / 1024).toFixed(1) + ' MB'}</span></div>`).join('')
      : '<div style="padding:10px 4px;color:var(--app-muted);font-size:12px">No apps have run in this session yet.</div>'}`,
    startup: () => {
      const dis = uiGet('startupDisabled', ['OneDrive', 'Cortana']);
      const rows = [[APPS.edge.name, appIcon('edge', 15), 'High'],
        ['Windows Security', fi('lock', 15), 'Low'],
        ['OneDrive', fi('cloud', 15), 'Medium'],
        ['Cortana', fi('volume', 15), 'Low']];
      return `
      <h3 style="font-size:16px">Startup apps</h3>
      <p style="font-size:11.5px;color:var(--app-muted);margin:6px 0 12px">Last BIOS time: 2.3 seconds \u00b7 click a row to toggle</p>
      <div class="tmp-head"><span>Name</span><span>Status</span><span>Impact</span></div>
      ${rows.map(([n, ico, im]) => {
        const on = !dis.includes(n);
        return `<div class="tmp-row" data-startup="${escT(n)}" style="cursor:default">
          <span class="nm">${ico} ${n}</span>
          <span style="color:${on ? 'var(--app-good)' : 'var(--app-muted)'}">${on ? 'Enabled' : 'Disabled'}</span>
          <span>${on ? im : 'None'}</span></div>`;
      }).join('')}`;
    },
    details: () => `
      <div class="tm-toolbar"><h3 style="font-size:16px;margin:0">Details</h3>
        <span style="margin-left:auto"></span>
        <button class="tm-btn tm-end" id="tmEnd" ${tmSel && windows.has(tmSel) ? '' : 'disabled'}>${fi('close', 12)} End task</button></div>
      <div class="tmp-head tmp-head6">
        <span data-tms="name">Name${arrow('name')}</span><span data-tms="pid">PID${arrow('pid')}</span>
        <span>Status</span><span>User name</span><span data-tms="cpu">CPU${arrow('cpu')}</span>
        <span data-tms="mem">Memory${arrow('mem')}</span></div>
      ${procs.map(p => `
        <div class="tmp-row tmp-head6 ${tmSel === p.key ? 'sel' : ''}" data-proc="${p.key}">
          <span class="nm">${p.ico} ${esc(p.kind === 'app' ? p.key + '.exe' : p.name)}</span>
          <span>${p.pid}</span><span>Running</span>
          <span>${esc(p.kind === 'app' ? uiGet('userName', 'user') : 'SYSTEM')}</span>
          <span>${p.cpu.toFixed(1)}%</span><span>${Math.round(p.mem * 1024).toLocaleString("en-US")} K</span></div>`).join('')}`,
    users: () => {
      const uname = uiGet('userName', 'user');
      const totCpu = procs.reduce((n, p) => n + p.cpu, 0);
      const totMem = procs.reduce((n, p) => n + p.mem, 0);
      const totNet = procs.reduce((n, p) => n + p.net, 0);
      const signedIn = clockFormat(sessionStartedAt, 'datetime');
      return `
      <div class="tm-toolbar"><h3 style="font-size:16px;margin:0">Users</h3>
        <span style="margin-left:auto"></span>
        <button class="tm-btn" id="tmSignOut">${fi('power', 12)} Sign out</button></div>
      <div class="tmp-head tmp-head5">
        <span>User</span><span>Status</span><span>CPU</span><span>Memory</span><span>Network</span></div>
      <div class="tmp-row sel">
        <span class="nm">${fi('user', 15)} ${esc(uname)}</span>
        <span>Active</span><span>${totCpu.toFixed(1)}%</span>
        <span>${totMem.toFixed(1)} MB</span><span>${totNet.toFixed(1)} Mbps</span></div>
      ${apps.length ? apps.map(p => `
        <div class="tmp-row" style="padding-left:22px">
          <span class="nm">${p.ico} ${esc(p.name)}</span>
          <span>Running</span><span>${(p.cpu ?? 0).toFixed(1)}%</span>
          <span>${(p.mem ?? 0).toFixed(1)} MB</span><span>${(p.net ?? 0).toFixed(1)} Mbps</span></div>`).join('')
        : '<div style="padding:10px 4px;color:var(--app-muted);font-size:12px">No apps running for this user.</div>'}
      <div class="tm-card" style="margin-top:12px"><b>Session</b>Signed in
        <div class="tm-val">${esc(signedIn)}</div>Console session · ID 1</div>`;
    },
    services: () => `
      <h3 style="font-size:16px">Services</h3>
      <div class="tmp-head"><span>Name</span><span>PID</span><span>Status</span></div>
      ${[['Dhcp', 1024, d.pcOnline], ['Dnscache', 1180, d.pcOnline], ['LanmanServer', 1340, true],
         ['Audiosrv', 1422, true], ['Spooler', 1538, true], ['W32Time', 1660, true]]
        .map(([n, pid, run]) => `
        <div class="tmp-row"><span class="nm">${fi('gear', 14)} ${n}</span>
        <span>${pid}</span><span style="color:${run ? 'var(--app-good)' : 'var(--app-bad)'}">${run ? 'Running' : 'Stopped'}</span></div>`).join('')}`,
  };
  el.innerHTML = `<div class="tm">
    <div class="tm-rail">
      ${rail.map(([id, ic, label]) =>
        `<div class="${tmTab === id ? 'sel' : ''}" data-tm="${id}" title="${label}">${fi(ic, 16)}</div>`).join('')}
    </div>
    <div class="tm-main">${tabs[tmTab]()}</div></div>`;
  el.querySelectorAll('[data-tm]').forEach(x => x.onclick = () => {
    tmTab = x.dataset.tm; tmSel = null; audio.click(); uiSet('tmTab', tmTab);
    renderAppBody('taskmgr', el);
  });
  // sort columns (Processes + Details dùng chung tmSort — persist)
  el.querySelectorAll('[data-tms]').forEach(h => h.onclick = () => {
    const k = h.dataset.tms;
    // Win11: cột numeric click đầu = DESC (nặng nhất trước); Name = ASC
    tmSort = tmSort.by === k ? { by: k, asc: !tmSort.asc } : { by: k, asc: k === 'name' };
    uiSet('tmSort', tmSort); audio.click();
    renderAppBody('taskmgr', el);
  });
  el.querySelectorAll('.tmp-row[data-proc]').forEach(x => x.onclick = () => {
    tmSel = tmSel === x.dataset.proc ? null : x.dataset.proc;
    renderAppBody('taskmgr', el);
  });
  el.querySelectorAll('[data-startup]').forEach(r => r.onclick = () => {
    const nm = r.dataset.startup;
    const dis = uiGet('startupDisabled', ['OneDrive', 'Cortana']);
    const next = dis.includes(nm) ? dis.filter(x => x !== nm) : [...dis, nm];
    uiSet('startupDisabled', next);
    audio.click();
    renderAppBody('taskmgr', el);
  });
  const signOutBtn = el.querySelector('#tmSignOut');
  if (signOutBtn) signOutBtn.onclick = async () => {
    audio.click();
    const ok = await w11Dialog({ title: 'Sign out', icon: 'power',
      body: 'Signing out closes all your apps. Do you want to continue?',
      buttons: [{ label: 'Sign out', primary: true, value: 'yes' }, { label: 'Cancel', value: 'no' }] });
    if (ok !== 'yes') return;
    [...windows.keys()].forEach(k => closeWin(k));   // đóng qua lifecycle WM duy nhất
    setTimeout(() => powerLock(), 260);              // ADR-29: về màn hình khoá
  };
  const endBtn = el.querySelector('#tmEnd');
  if (endBtn) endBtn.onclick = () => {
    // End task — qua lifecycle WM duy nhất (closeWin); bg process không kill được (zero-fake).
    // closeWin xóa Map SAU closing-animation (160ms) → re-render khi WM đã hoàn tất,
    // không đọc trạng thái trung gian (TM chỉ là READER của provider).
    if (windows.get(tmSel)) { audio.click(); closeWin(tmSel); }
    tmSel = null;
    setTimeout(() => {
      const w0 = windows.get(winOfApp('taskmgr'));
      if (w0 && !w0.minimized) renderAppBody('taskmgr', w0.el.querySelector('.app-body'));
    }, 220);
  };
  const runBtn = el.querySelector('#tmRun');
  if (runBtn) runBtn.onclick = async () => {
    audio.click();
    const res = await w11Dialog({ title: 'Create new task', icon: 'play',
      body: 'Type the name of a program and Windows will create the process for you.',
      input: { value: '' },
      buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value !== 'ok' || !res.input.trim()) return;
    const q = res.input.trim().toLowerCase().replace(/\.exe$/, '');
    // resolve qua APPS registry: id / exe / name (chỉ ĐỌC registry — ADR-9)
    const id = Object.keys(APPS).find(k => k === q || APPS[k].exe.toLowerCase() === q || APPS[k].name.toLowerCase() === q);
    if (id) { launch(id); renderAppBody('taskmgr', el); }
    else await w11Dialog({ title: 'Create new task', icon: 'info',
      body: `Windows cannot find '<b>${esc(res.input.trim())}</b>'. Make sure you typed the name correctly.`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
  };
}

// ---------------- Paint (MS Paint style, persistent canvas) ----------------


﻿// ============================================================
// PAINT — extracted from desktop.js
// ============================================================
const paintDoc = document.createElement('canvas');
paintDoc.width = 900; paintDoc.height = 560;
paintDoc.getContext('2d').fillStyle = '#ffffff';
paintDoc.getContext('2d').fillRect(0, 0, 900, 560);
const PT_UNDO_CAP = 20;
let ptUndo = [], ptRedo = [];
let ptColor = '#e33c2b', ptSize = 4, ptTool = 'brush';
let ptFont = 18;                       // ADR-62: cỡ chữ của Text tool
let ptDocFile = null;                  // ADR-62: {dir,name} ảnh đang mở (null = bản vẽ mới)
let ptLoadId = 0;
let ptDirty = false;
let ptHydrated = false;
// ═══ ADR-62: mở ảnh có sẵn vào khung vẽ ═══
// Dùng lại decoder DUY NHẤT của ADR-16 (`phBitmap`) — không viết bộ giải mã thứ hai.
function ptLoadInto(dir, name, done) {
  const loadId = ++ptLoadId;
  const f = fsList(store.get().fs, dir).find(x => x.type !== 'folder' && x.name === name);
  if (!f) { done && done(false); return; }
  const ref = fsFileRef(dir, name);
  const bm = phBitmap(f.name, f.content);
  ptRestoring = true;
  const img = new Image();
  img.onload = () => {
    if (loadId !== ptLoadId || !store.derived().pcOn) return;
    ptPushUndo();
    // Paint thật: khung vẽ nhận ĐÚNG kích thước ảnh mở ra (không ép về 900×560, không thu nhỏ).
    paintDoc.width = Math.max(1, Math.min(4000, img.width));
    paintDoc.height = Math.max(1, Math.min(4000, img.height));
    const d = paintDoc.getContext('2d');
    d.fillStyle = '#ffffff'; d.fillRect(0, 0, paintDoc.width, paintDoc.height);
    d.drawImage(img, 0, 0);
    ptDocFile = ref;
    ptDirty = false;
    ptRestoring = false;
    ptPersistSession();
    done && done(true);
  };
  img.onerror = () => { if (loadId === ptLoadId) { ptRestoring = false; done?.(false); } };
  img.src = bm.url;
}
// seam DUY NHẤT cho registry openFile (mirror ADR-8/14/16)
function ptOpenExternal(dir, name) {
  launch('paint');
  const ref = fsFileRef(dir, name);
  if (ref.id && ptDocFile?.id === ref.id) return;
  ptLoadInto(dir, name, ok => {
    if (!ok) { showToast({ title: 'Paint', body: `Couldn't open ${name}.` }); return; }
    const w = windows.get(winOfApp('paint'));
    if (w) renderAppBody('paint', w.el.querySelector('.app-body'));
  });
}
// ═══ ADR-49: Paint completion — undo/redo + shape tools + lưu PNG THẬT ═══
function ptSnapshot() {                       // ảnh trạng thái canvas trước khi vẽ
  try { return { png: paintDoc.toDataURL('image/png'), file: ptDocFile, dirty: ptDirty }; } catch { return null; }
}
function ptPersistSession() {
  uiSet('ptSession', ptDirty ? ptSnapshot() : { file: ptDocFile, dirty: false });
}
function ptCommitStroke() {
  ptDirty = true;
  ptPersistSession();
}
function ptPushUndo() {
  const snap = ptSnapshot();
  if (!snap) return;
  ptUndo.push(snap);
  if (ptUndo.length > PT_UNDO_CAP) ptUndo.shift();
  ptRedo = [];                                // hành động mới xoá nhánh redo (như ADR-32)
}
let ptRestoring = false;
function ptRestore(snapshot, done) {
  const loadId = ++ptLoadId;
  ptRestoring = true;
  const img = new Image();
  img.onload = () => {
    if (loadId !== ptLoadId || !store.derived().pcOn) return;
    paintDoc.width = img.naturalWidth;
    paintDoc.height = img.naturalHeight;
    paintDoc.getContext('2d').drawImage(img, 0, 0);
    ptDocFile = snapshot.file;
    ptDirty = !!snapshot.dirty;
    ptRestoring = false;
    ptPersistSession();
    done?.();
  };
  img.onerror = () => { if (loadId === ptLoadId) ptRestoring = false; };
  img.src = snapshot.png;
}
function ptCanUndo() { return ptUndo.length > 0; }
function ptCanRedo() { return ptRedo.length > 0; }
function ptDoUndo(done) {
  if (!ptUndo.length || ptRestoring) return false;
  const cur = ptSnapshot();
  const prev = ptUndo.pop();
  if (cur) ptRedo.push(cur);
  ptRestore(prev, done);
  return true;
}
function ptDoRedo(done) {
  if (!ptRedo.length || ptRestoring) return false;
  const cur = ptSnapshot();
  const next = ptRedo.pop();
  if (cur) ptUndo.push(cur);
  ptRestore(next, done);
  return true;
}
const PT_COLORS = ['#000000', '#7f7f7f', '#e33c2b', '#f0a04a', '#f2d43c', '#3e9e4f',
                   '#2b7de3', '#7a4a9c', '#e07ab8', '#8a5a3a', '#ffffff'];
function renderPaint(el) {
  if (!ptHydrated) {
    ptHydrated = true;
    const session = uiGet('ptSession', null);
    if (session) {
      ptDocFile = session.file;
      const target = documentLocation(ptDocFile);
      if (session.dirty && session.png) ptRestore(session, () => renderPaint(el));
      else if (target) ptLoadInto(target.dir, target.file.name, () => renderPaint(el));
    }
  }
  el.innerHTML = `
    <div class="pt-app">
      <div class="pt-ribbon">
        <div class="pt-group">
          <button class="pt-tool" id="ptOpen" title="Open image">${fi('folderOpen', 15)}</button>
          <button class="pt-tool" id="ptClearAll" title="Clear">${fi('delete', 15)}</button>
          <button class="pt-tool" id="ptSave" title="${ptDocFile ? 'Save (Ctrl+S)' : 'Save to Pictures'}">${fi('download', 16)}</button>
          ${ptDocFile ? `<button class="pt-tool" id="ptSaveAs" title="Save a copy">${fi('copy', 15)}</button>` : ''}
        </div>
        <div class="pt-sep"></div>
        <div class="pt-group">
          <button class="pt-tool ${ptTool === 'brush' ? 'sel' : ''}" data-t="brush" title="Brush (B)">${fi('ptBrush', 16)}</button>
          <button class="pt-tool ${ptTool === 'eraser' ? 'sel' : ''}" data-t="eraser" title="Eraser (E)">${fi('ptEraser', 16)}</button>
          <button class="pt-tool ${ptTool === 'fill' ? 'sel' : ''}" data-t="fill" title="Fill (F)">${fi('ptFill', 16)}</button>
          <button class="pt-tool ${ptTool === 'line' ? 'sel' : ''}" data-t="line" title="Line (L)">${fi('ptLine', 16)}</button>
          <button class="pt-tool ${ptTool === 'rect' ? 'sel' : ''}" data-t="rect" title="Rectangle (R)">${fi('ptRect', 16)}</button>
          <button class="pt-tool ${ptTool === 'ellipse' ? 'sel' : ''}" data-t="ellipse" title="Ellipse (O)">${fi('ptEllipse', 16)}</button>
          <button class="pt-tool ${ptTool === 'text' ? 'sel' : ''}" data-t="text" title="Text (T)">${fi('ptText', 16)}</button>
        </div>
        <div class="pt-sep"></div>
        <div class="pt-group">
          <button class="pt-tool" id="ptUndo" title="Undo (Ctrl+Z)" ${ptCanUndo() ? '' : 'disabled'}>${fi('undo', 15)}</button>
          <button class="pt-tool" id="ptRedo" title="Redo (Ctrl+Y)" ${ptCanRedo() ? '' : 'disabled'}>${fi('restore', 15)}</button>
        </div>
        <div class="pt-group">
          <label style="font-size:11px;color:var(--app-muted)">Size</label>
          <input type="range" id="ptSize" min="1" max="30" value="${ptSize}" style="width:62px">
        </div>
        ${ptTool === 'text' ? `<div class="pt-group">
          <label style="font-size:11px;color:var(--app-muted)">Font</label>
          <input type="range" id="ptFont" min="8" max="72" value="${ptFont}" style="width:80px">
          <span style="font-size:11px;color:var(--app-muted)" id="ptFontVal">${ptFont}px</span>
        </div>` : ''}
        <div class="pt-sep"></div>
        <div class="pt-group pt-swatches">
          ${PT_COLORS.map(c => `<button class="pt-sw ${c === ptColor ? 'sel' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}
          <input type="color" id="ptPick" value="${ptColor}" title="Custom color">
        </div>
      </div>
      <div class="pt-canvas-wrap"><canvas id="ptCv" width="${paintDoc.width}" height="${paintDoc.height}"></canvas></div>
      <div class="pt-status"><span class="pt-filename"></span>
        <span style="margin-left:auto">${paintDoc.width} × ${paintDoc.height}px</span>
        <span style="margin-left:14px">${ptTool}${ptTool === 'text' ? ' · ' + ptFont + 'px' : ' · ' + ptSize + 'px'}</span>
        <span class="pt-save-target" style="margin-left:14px"></span></div>
    </div>`;
  el.__refreshFileLabels = () => {
    const current = documentLocation(ptDocFile);
    el.querySelector('.pt-filename').textContent = ptDocFile
      ? ptDocFile.dir + '/' + ptDocFile.name + (current ? '' : ' (missing)') + (ptDirty ? ' ●' : '')
      : 'Untitled' + (ptDirty ? ' ●' : '');
    el.querySelector('.pt-save-target').textContent = current ? 'Save → Current file' : 'Save → Pictures';
  };
  el.__refreshFileLabels();
  const cv = el.querySelector('#ptCv');
  const ctx = cv.getContext('2d');
  ctx.drawImage(paintDoc, 0, 0);
  const dctx = paintDoc.getContext('2d');

  el.querySelectorAll('.pt-tool[data-t]').forEach(b => b.onclick = () => { ptTool = b.dataset.t; audio.click(); renderPaint(el); });
  el.querySelectorAll('.pt-sw').forEach(b => b.onclick = () => { ptColor = b.dataset.c; ptTool = ptTool === 'eraser' ? 'brush' : ptTool; renderPaint(el); });
  el.querySelector('#ptPick').oninput = e => { ptColor = e.target.value; };
  el.querySelector('#ptSize').oninput = e => { ptSize = +e.target.value; };
  const fontRng = el.querySelector('#ptFont');
  if (fontRng) fontRng.oninput = e => {
    ptFont = +e.target.value;
    const lab = el.querySelector('#ptFontVal'); if (lab) lab.textContent = ptFont + 'px';
  };
  // ═══ ADR-62: Open image — chọn ảnh trong Pictures rồi nạp vào khung vẽ ═══
  el.querySelector('#ptOpen').onclick = () => {
    audio.click();
    const pics = fsList(store.get().fs, 'Pictures')
      .filter(x => x.type !== 'folder' && /\.(png|jpe?g|gif|bmp|webp)$/i.test(x.name));
    const r0 = el.querySelector('#ptOpen').getBoundingClientRect();
    showCtxMenu(r0.left, r0.bottom + 2, [
      { label: '<b style="font-size:11.5px;color:var(--app-muted)">Pictures</b>', disabled: true },
      ...(pics.length
        ? pics.map(f => ({ icon: 'file', label: esc(f.name), action: () => ptOpenExternal('Pictures', f.name) }))
        : [{ label: '(no images)', disabled: true }]),
    ]);
  };
  el.querySelector('#ptClearAll').onclick = () => {
    ptLoadId++;
    ptPushUndo();                                   // ADR-49: Clear cũng undo được
    // bản vẽ mới = khung mặc định của Paint (ảnh vừa mở có thể đã đổi kích thước khung)
    paintDoc.width = 900; paintDoc.height = 560;
    const d2 = paintDoc.getContext('2d');
    d2.fillStyle = '#fff'; d2.fillRect(0, 0, paintDoc.width, paintDoc.height);
    ptDocFile = null;                               // Save sẽ tạo file mới, không ghi đè ảnh cũ
    ptCommitStroke();
    audio.click(); renderPaint(el);
  };
  el.querySelector('#ptUndo').onclick = () => { audio.click(); ptDoUndo(() => renderPaint(el)); };
  el.querySelector('#ptRedo').onclick = () => { audio.click(); ptDoRedo(() => renderPaint(el)); };
  // ADR-49: lưu PNG THẬT (dataURL) — trước đây ghi chuỗi placeholder nên Photos mở ra không có ảnh
  // ADR-62: có file đang mở ⇒ GHI ĐÈ chính nó (Paint thật); không thì tạo mới trong Pictures.
  const ptSaveNow = async (asCopy, suggestedName) => {
    if (ptRestoring) return;
    let png = '';
    try { png = paintDoc.toDataURL('image/png'); } catch { png = ''; }
    if (!png) return;
    const target = documentLocation(ptDocFile);
    if (target && !asCopy) {
      const { dir, file } = target;
      if (!fsWritable(dir)) {
        w11Dialog({ title: 'Paint', icon: 'warning', body: 'This location is read-only.',
          buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
        return;
      }
      if (ptDocFile.revision !== fsRevision(file)) {
        if (!ptDirty) { ptLoadInto(dir, file.name, () => renderPaint(el)); return; }
        return saveConflict(file.name, () => ptSaveNow(true, conflictName(file.name)));
      }
      if (!ptDirty) return;
      if (!commitDocument(dir, file.name, png)) return;
      ptDocFile = fsFileRef(dir, file.name);
      ptDirty = false;
      ptPersistSession();
      phBitmapCache.clear();        // ADR-16 dùng chung cache decoder — ảnh đổi thì phải bỏ
      refreshFilesWin();
      renderPaint(el);
      return;
    }
    const base = ptDocFile ? ptDocFile.name.replace(/\.[^.]+$/, '') : 'drawing';
    let name = `${base}.png`;
    let n = 1;
    const exists = candidate => fsList(store.get().fs, 'Pictures').some(x => x.name === candidate);
    while (exists(name)) name = `${base} (${++n}).png`;
    if (suggestedName || (ptDocFile && !asCopy && !target)) {
      const result = await w11Dialog({ title: 'Save As', icon: 'file',
        body: suggestedName ? 'Save your edits as a new image in Pictures.' : 'The original file is missing. Save your edits as a new image in Pictures.',
        input: { value: suggestedName || `${base} (recovered).png`, select: 'stem' },
        buttons: [{ label: 'Save', primary: true, value: 'save' }, { label: 'Cancel', value: 'cancel' }],
      });
      if (result.value !== 'save') return;
      name = (result.input || '').trim();
      const error = validateRename(name) || (exists(name) ? 'A file with this name already exists.' : '');
      if (error) { showToast({ title: 'Paint', body: error }); return; }
    }
    if (!commitDocument('Pictures', name, png)) return;
    ptDocFile = fsFileRef('Pictures', name);
    ptDirty = false;
    ptPersistSession();
    phBitmapCache.clear();
    refreshFilesWin();
    renderPaint(el);
  };
  el.querySelector('#ptSave').onclick = () => { audio.click(); ptSaveNow(false); };
  const saveAsBtn = el.querySelector('#ptSaveAs');
  if (saveAsBtn) saveAsBtn.onclick = () => { audio.click(); ptSaveNow(true); };

  let drawing = false, lx = 0, ly = 0;
  const xy = e => {
    const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height];
  };
  const stroke = (x0, y0, x1, y1) => {
    for (const c of [ctx, dctx]) {
      c.strokeStyle = ptTool === 'eraser' ? '#ffffff' : ptColor;
      c.lineWidth = ptTool === 'eraser' ? ptSize * 3 : ptSize;
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    }
  };
  // ADR-49: vẽ hình — preview trên canvas HIỂN THỊ, chốt vào paintDoc khi thả chuột
  const SHAPES = ['line', 'rect', 'ellipse'];
  const drawShape = (c, x0, y0, x1, y1) => {
    c.strokeStyle = ptColor; c.lineWidth = ptSize; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    if (ptTool === 'line') { c.moveTo(x0, y0); c.lineTo(x1, y1); }
    else if (ptTool === 'rect') c.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    else c.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
    c.stroke();
  };
  cv.onpointerdown = e => {
    e.stopPropagation();
    if (e.button !== 0 || ptRestoring) return;
    el.focus({ preventScroll: true });
    // ═══ ADR-62: Text — bấm lên khung, nhập chuỗi, vẽ vào ĐÚNG toạ độ ảnh ═══
    if (ptTool === 'text') {
      const [tx, ty] = xy(e);
      w11Dialog({ title: 'Text', icon: 'rename', body: 'Type the text to place:',
        input: { value: '' },
        buttons: [{ label: 'Insert', primary: true, value: 'ok' }, { label: 'Cancel', value: null }] })
        .then(res => {
          if (!res || res.value !== 'ok') return;
          const txt = (res.input || '').trim();
          if (!txt) return;
          ptPushUndo();
          for (const c of [ctx, dctx]) {
            c.fillStyle = ptColor;
            c.font = `${ptFont}px 'Segoe UI', system-ui, sans-serif`;
            c.textBaseline = 'top';
            c.fillText(txt, tx, ty);
          }
          ptCommitStroke();
          renderPaint(el);
        });
      return;
    }
    if (ptTool === 'fill') {
      ptPushUndo();
      for (const c of [ctx, dctx]) { c.fillStyle = ptColor; c.fillRect(0, 0, paintDoc.width, paintDoc.height); }
      ptCommitStroke();
      renderPaint(el);
      return;
    }
    ptPushUndo();                                   // chốt trạng thái TRƯỚC nét vẽ
    drawing = true; [lx, ly] = xy(e);
    cv.setPointerCapture(e.pointerId);
    if (!SHAPES.includes(ptTool)) stroke(lx, ly, lx + 0.01, ly + 0.01);
  };
  cv.onpointermove = e => {
    if (!drawing) return;
    const [x, y] = xy(e);
    if (SHAPES.includes(ptTool)) {
      ctx.clearRect(0, 0, paintDoc.width, paintDoc.height); ctx.drawImage(paintDoc, 0, 0);   // preview: vẽ lại nền + hình
      drawShape(ctx, lx, ly, x, y);
      return;
    }
    stroke(lx, ly, x, y); lx = x; ly = y;
  };
  cv.onpointerup = e => {
    if (drawing && SHAPES.includes(ptTool)) {
      const [x, y] = xy(e);
      drawShape(dctx, lx, ly, x, y);                // chốt vào tài liệu
      ctx.clearRect(0, 0, paintDoc.width, paintDoc.height); ctx.drawImage(paintDoc, 0, 0);
    }
    if (drawing) { drawing = false; ptCommitStroke(); renderPaint(el); }
  };
  cv.onpointercancel = () => {
    if (!drawing) return;
    drawing = false;
    if (!SHAPES.includes(ptTool)) ptCommitStroke();
    renderPaint(el);
  };
  // ADR-49 + ADR-44: phím tắt ở MỨC CỬA SỔ (focusWin để focus ở .app-body)
  el.tabIndex = 0;
  el.onkeydown = ev => {
    ev.stopPropagation();
    const kk = ev.key.toLowerCase();
    if (!ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      // Phím chọn công cụ như Paint thật (không tổ hợp)
      const TOOLKEY = { b: 'brush', e: 'eraser', f: 'fill', l: 'line', r: 'rect', o: 'ellipse', t: 'text' };
      if (TOOLKEY[kk]) { ev.preventDefault(); ptTool = TOOLKEY[kk]; audio.click(); renderPaint(el); return; }
      if (ev.key === '[') { ev.preventDefault(); ptSize = Math.max(1, ptSize - 1); renderPaint(el); return; }
      if (ev.key === ']') { ev.preventDefault(); ptSize = Math.min(30, ptSize + 1); renderPaint(el); return; }
      return;
    }
    if (!ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const k = kk;
    if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); ptDoUndo(() => renderPaint(el)); return; }
    if (k === 'y' || (k === 'z' && ev.shiftKey)) { ev.preventDefault(); ptDoRedo(() => renderPaint(el)); return; }
    if (k === 's') { ev.preventDefault(); el.querySelector(ev.shiftKey ? '#ptSaveAs' : '#ptSave')?.click(); return; }
    if (k === 'o') { ev.preventDefault(); el.querySelector('#ptOpen')?.click(); return; }
    if (k === 'n') { ev.preventDefault(); el.querySelector('#ptClearAll')?.click(); return; }
  };
}

// ---------------- VS Code — CodeMirror 6 (real editor, đa ngôn ngữ) ----------------
// Không tự viết highlighter nữa. CodeMirror 6 qua esm.sh: highlight chuẩn,
// bracket matching, folding, search (Ctrl+F), multi-cursor, undo/redo…
// Fallback: nếu CDN chưa tải xong → textarea tạm, tự nâng cấp khi sẵn sàng.
let CM = null;                        // module bundle khi đã load
let cmLoading = false;
let codeLanguages = [];
let codeLanguageRequest;
function codeLanguage(path) {
  return CM?.LanguageDescription.matchFilename(codeLanguages, idePathName(path));
}
async function codeLanguageSupport(path) {
  codeLanguageRequest ??= import('https://esm.sh/@codemirror/language-data@6')
    .then(module => { codeLanguages = module.languages; })
    .catch(() => {});
  await codeLanguageRequest;
  return codeLanguage(path)?.load().catch(() => null);
}
async function loadCM() {
  if (CM || cmLoading) return;
  cmLoading = true;
  try {
    const [state, view, cmds, lang, search, auto] = await Promise.all([
      import('https://esm.sh/@codemirror/state@6'),
      import('https://esm.sh/@codemirror/view@6'),
      import('https://esm.sh/@codemirror/commands@6'),
      import('https://esm.sh/@codemirror/language@6'),
      import('https://esm.sh/@codemirror/search@6'),
      import('https://esm.sh/@codemirror/autocomplete@6'),
    ]);
    // P6: THEME DARK MODERN (VS Code mặc định) — KHÔNG dùng oneDark (palette Atom).
    // Màu lấy từ dark_modern.json chính chủ: bg #1f1f1f, keyword #569cd6,
    // string #ce9178, comment #6a9955, function #dcdcaa, type #4ec9b0, number #b5cea8.
    const { tags } = await import('https://esm.sh/@lezer/highlight@1');
    const darkModernHighlight = lang.HighlightStyle.define([
      { tag: [tags.keyword, tags.operatorKeyword, tags.modifier, tags.self], color: '#569cd6' },
      { tag: [tags.controlKeyword, tags.moduleKeyword], color: '#c586c0' },
      { tag: [tags.string, tags.special(tags.string)], color: '#ce9178' },
      { tag: [tags.comment, tags.blockComment, tags.lineComment], color: '#6a9955' },
      { tag: [tags.number, tags.integer, tags.float], color: '#b5cea8' },
      { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#dcdcaa' },
      { tag: [tags.typeName, tags.className, tags.namespace], color: '#4ec9b0' },
      { tag: [tags.propertyName, tags.attributeName], color: '#9cdcfe' },
      { tag: [tags.variableName, tags.definition(tags.variableName)], color: '#9cdcfe' },
      { tag: [tags.bool, tags.null, tags.atom], color: '#569cd6' },
      { tag: [tags.regexp], color: '#d16969' },
      { tag: [tags.tagName], color: '#569cd6' },
      { tag: [tags.angleBracket, tags.punctuation], color: '#a8b2bf' },
      { tag: [tags.heading], color: '#569cd6', fontWeight: 'bold' },
      { tag: [tags.link, tags.url], color: '#9cdcfe', textDecoration: 'underline' },
      { tag: [tags.invalid], color: '#f44747' },
    ]);
    const darkModernTheme = view.EditorView.theme({
      '&': { backgroundColor: '#1f1f1f', color: '#cccccc' },
      '.cm-content': { caretColor: '#aeafad' },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#aeafad' },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
        { backgroundColor: '#264f78 !important' },
      '.cm-activeLine': { backgroundColor: 'rgba(255,255,255,.04)' },
      '.cm-gutters': { backgroundColor: '#1f1f1f', color: '#a4aebb', border: 'none' },
      '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#cccccc' },
      '.cm-lineNumbers .cm-gutterElement': { minWidth: '38px' },
      '.cm-matchingBracket': { backgroundColor: 'rgba(0,100,180,.28)', outline: '1px solid #888' },
      '.cm-searchMatch': { backgroundColor: 'rgba(234,146,44,.33)' },
      '.cm-tooltip': { backgroundColor: '#252526', border: '1px solid #454545', color: '#ccc' },
      '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#04395e' },
    }, { dark: true });
    const darkModern = [darkModernTheme, lang.syntaxHighlighting(darkModernHighlight)];
    CM = { ...state, ...view, ...cmds, ...lang, ...search, ...auto, darkModern };
    cmWrapComp = new CM.Compartment();     // ADR-8: word-wrap / language qua reconfigure
    cmLangComp = new CM.Compartment();     // (không rebuild state → không mất undo)
  } catch (e) { console.warn('CodeMirror CDN chưa tải được — dùng fallback textarea', e); }
  cmLoading = false;
  for (const id of winsOfApp('code')) {
    const w = windows.get(id);
    if (w && !w.minimized) {
      const body = w.el.querySelector('.app-body');
      if (CM) renderAppBody(id, body);
      else body.querySelector('.ide-load-status')?.replaceChildren('Plain text editor');
    }
  }
}


﻿// ============================================================
// VS CODE IDE (ADR-8 REBUILD) — extracted from desktop.js
// ============================================================
// ═══════════════════════ VS CODE (ADR-8 REBUILD) ═══════════════════════
// Buffer model theo PATH canonical; dirty = DERIVED (buffer !== disk);
// workspace = folder Documents thật; editor create-once + EditorState cache;
// panel Problems/Output/Terminal (psExec dùng chung); persistence 'ideState'.
// ═══ ADR-57 Phase 7f: VS CODE — tập tab + tài liệu đang mở thuộc về CỬA SỔ ═══
// PER-INSTANCE : `tabs` (danh sách tab) + `open` (tab active) — đúng VS Code thật:
//                mỗi window có tab bar riêng.
// PER-WINDOW   : `cmStates`/`cmView` lưu editor và lịch sử Undo của cửa sổ.
// PER-APP      : `ideBuffers` (nội dung file dùng chung), `ideExpanded`,
//                `ideWrap`, `ideSidebarOn`, `idePanel`, `ideActivity`, `ideUntitledN`,
//                `ideOutLog`, khoá persist `ideState`.
const ideState0 = { tabs: [], open: null };
function ideStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return ideState0;                      // gọi ngoài cửa sổ (ideOpenExternal, hydrate)
  // quy tắc seed TẤT ĐỊNH như Phase 7d/7e
  if (!st.ide) st.ide = wsIsPrimary(winId) ? ideState0 : { tabs: [], open: null };
  return st.ide;
}
function ideS() { return ideStateOf(winOfApp('code')); }
let ideBuffers = {};            // path -> working copy text (chỉ khi tab mở) — PER-APP
const ideRefs = new Map();
const ideSavedText = new Map();
let ideActivity = 'explorer';
let ideWrap = false;            // Alt+Z word wrap
let idePanel = null;            // null | 'problems' | 'output' | 'terminal'
let ideSidebarOn = true;        // Ctrl+B
let ideExpanded = { Documents: true };   // tree expand state
let ideOutLog = [];             // OUTPUT channel — chỉ sự kiện THẬT của IDE
let ideUntitledN = 1;
let ideTermLog = ['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', ''];
let ideTermHist = []; let ideTermHistIdx = -1;
let ideFindQ = '', ideReplQ = '', ideFindIdx = -1;   // trạng thái Find/Replace của editor
// Nhãn workspace trên sidebar — VS Code hiện TÊN THƯ MỤC đang mở (viết hoa), không phải chữ cố định
const IDE_WS_LABEL = 'DOCUMENTS';
// ═══ Linter THẬT cho panel PROBLEMS — kiểm tra cân bằng dấu ngoặc/nháy + tab lẫn space ═══
// Chỉ báo lỗi CHẮC CHẮN (không đoán ngữ nghĩa) nên không sinh cảnh báo giả.
function ideLint(path, text) {
  const out = [];
  if (!path || text == null) return out;
  const ext = (idePathName(path).match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
  if (!['js', 'mjs', 'json', 'ts', 'css', 'html'].includes(ext)) return out;
  const lines = String(text).split('\n');
  const stack = [];
  const PAIR = { ')': '(', ']': '[', '}': '{' };
  let inStr = null, inBlock = false;
  lines.forEach((ln, li) => {
    let inLine = false;
    for (let i = 0; i < ln.length; i++) {
      const ch = ln[i], nx = ln[i + 1];
      if (inBlock) { if (ch === '*' && nx === '/') { inBlock = false; i++; } continue; }
      if (inLine) break;
      if (inStr) {
        if (ch === '\\') { i++; continue; }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '/' && nx === '/') { inLine = true; break; }
      if (ch === '/' && nx === '*') { inBlock = true; i++; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
      if ('([{'.includes(ch)) stack.push({ ch, li, col: i });
      else if (')]}'.includes(ch)) {
        const top = stack.pop();
        if (!top || top.ch !== PAIR[ch]) {
          out.push({ sev: 'error', line: li + 1, col: i + 1, msg: `Unmatched closing "${ch}"` });
        }
      }
    }
    if (inStr && ext !== 'html') {
      out.push({ sev: 'error', line: li + 1, col: ln.length, msg: 'Unterminated string literal' });
      inStr = null;
    }
    if (/\t/.test(ln) && / {2}/.test(ln)) {
      out.push({ sev: 'warn', line: li + 1, col: 1, msg: 'Mixed tabs and spaces in indentation' });
    }
    if (/[ \t]+$/.test(ln)) {
      out.push({ sev: 'warn', line: li + 1, col: ln.length, msg: 'Trailing whitespace' });
    }
  });
  for (const openTok of stack) {
    out.push({ sev: 'error', line: openTok.li + 1, col: openTok.col + 1, msg: `Unclosed "${openTok.ch}"` });
  }
  if (ext === 'json' && String(text).trim()) {
    try { JSON.parse(text); }
    catch (e) { out.push({ sev: 'error', line: 1, col: 1, msg: 'Invalid JSON: ' + String(e.message).slice(0, 80) }); }
  }
  return out.slice(0, 200);
}
let cmWrapComp = null, cmLangComp = null;   // Compartments (tạo khi CM load)
let ideTreeEdit = null;         // {mode:'newfile'|'newfolder'|'rename', dir, path?} inline input
let ideSearchQ = '', ideSearchR = '';   // ADR-8: search view state (persist qua rebuild, như VS Code)
let _ideHydrated2 = false;

function ideOut(line) {
  ideOutLog.push(`[${new Date().toLocaleTimeString()}] ${line}`);
  if (ideOutLog.length > 200) ideOutLog.shift();
}
const ideIsUntitled = p => typeof p === 'string' && p.startsWith('untitled:');
function idePathName(p) {
  if (ideIsUntitled(p)) return p.slice(9);
  const ref = ideRefs.get(p);
  if (ref) documentLocation(ref);
  return ref?.name ?? p.split('/').pop();
}
function idePathDir(p) {
  const ref = ideRefs.get(p);
  if (ref) { documentLocation(ref); return ref.dir; }
  return p.includes('/') && !ideIsUntitled(p) ? p.slice(0, p.lastIndexOf('/')) : null;
}
function ideKey(path, bind = false) {
  if (ideIsUntitled(path) || ideRefs.has(path)) return path;
  const id = fsResolve(store.get().fs, path)?.documentId;
  if (id && ideRefs.has('file:' + id)) return 'file:' + id;
  if (!bind) return path;
  const ref = fsFileRef(idePathDir(path), idePathName(path));
  if (!ref.id) return path;
  const key = 'file:' + ref.id;
  ideRefs.set(key, ref);
  return key;
}
function ideFile(path) {
  const ref = ideRefs.get(path);
  if (ref) return documentLocation(ref);
  const dir = idePathDir(path);
  return dir ? fsLocateFile(store.get().fs, { dir, name: idePathName(path) }) : null;
}
function ideDiskText(path) {
  const target = ideFile(path);
  return target ? (target.file.content || '') : null;
}
// ADR-8: dirty DERIVED — không flag rời, không lệch pha
function ideIsDirty(path) {
  const buf = ideBuffers[path];
  if (buf === undefined || buf === ideSavedText.get(path)) return false;
  const disk = ideDiskText(path);
  return buf !== disk;
}
function ideBufferText(path) { return ideBuffers[ideKey(path)] ?? ideDiskText(path) ?? ''; }
function ideAcceptDisk(path, file) {
  const text = file.content ?? '';
  const ref = ideRefs.get(path);
  if (ref) ref.revision = fsRevision(file);
  ideSavedText.set(path, text);
  return text;
}
function ideRefreshFromDisk() {
  for (const [path, ref] of ideRefs) {
    if (ideBuffers[path] === undefined) continue;
    const target = documentLocation(ref);
    if (target && ref.revision !== fsRevision(target.file) && !ideIsDirty(path)) {
      const text = ideAcceptDisk(path, target.file);
      if (text === ideBuffers[path]) persistIde();
      else ideWriteBuffer(path, text);
    }
  }
}
function ideWriteBuffer(path, text, source, changes) {
  if (ideBuffers[path] === text) return;
  ideBuffers[path] = text;
  persistIde();
  for (const id of winsOfApp('code')) {
    const body = windows.get(id)?.el.querySelector('.app-body');
    if (body && body !== source) body.__ideApi?.syncBuffer(path, text, changes);
  }
}

function ideHydrate(P = ideState0) {
  if (_ideHydrated2) return; _ideHydrated2 = true;
  const st = uiGet('ideState', null);
  if (st) {
    // AUDIT-FIX: tab persist có thể chứa null/number (state hỏng) → ideIsUntitled
    // gọi p.startsWith trên null và ném ngay trong hydrate, kéo sập cả shell.
    for (const [key, ref] of Object.entries(st.refs ?? {})) {
      if (typeof ref?.name === 'string' && typeof ref.dir === 'string' && key === 'file:' + ref.id) ideRefs.set(key, ref);
    }
    const tabs = (Array.isArray(st.tabs) ? st.tabs : []).filter(t => typeof t === 'string');
    P.tabs = tabs.map(t => ideKey(t, true));
    P.open = typeof st.open === 'string' ? ideKey(st.open, true) : null;
    ideActivity = st.activity || 'explorer'; ideWrap = !!st.wrap;
    idePanel = st.panel ?? null; ideSidebarOn = st.sidebarOn !== false;
    ideExpanded = st.expanded || { Documents: true }; ideUntitledN = st.untitledN || 1;
    // hot-exit: buffer dirty đã lưu; tab sạch đọc lại từ disk khi mở
    tabs.forEach((old, i) => {
      const key = P.tabs[i];
      const target = ideFile(key);
      if (typeof st.buffers?.[old] === 'string') {
        ideBuffers[key] = st.buffers[old];
        const ref = ideRefs.get(key);
        if (ref && st.refs?.[old]?.revision === undefined) ref.revision = null;
      } else {
        ideBuffers[key] = target ? ideAcceptDisk(key, target.file) : '';
        if (!target) ideSavedText.set(key, '');
      }
    });
    if (!P.tabs.includes(P.open)) P.open = P.tabs[0] ?? null;
    return;
  }
  // migration một lần từ format cũ (ideFiles/P.tabs/P.open key theo tên trần)
  const oldFiles = uiGet('ideFiles', null), oldTabs = uiGet('P.tabs', null), oldOpen = uiGet('P.open', null);
  if (oldFiles && oldTabs) {
    for (const t of oldTabs) {
      const path = 'Documents/' + t;
      const disk = ideDiskText(path);
      if (disk !== null) {
        const key = ideKey(path, true);
        P.tabs.push(key);
        ideBuffers[key] = (oldFiles[t] !== undefined && oldFiles[t] !== disk) ? oldFiles[t] : disk;
        if (ideBuffers[key] === disk) ideSavedText.set(key, disk);
        else if (ideRefs.has(key)) ideRefs.get(key).revision = null;
      }
    }
    const active = oldOpen && ideKey('Documents/' + oldOpen);
    P.open = P.tabs.includes(active) ? active : (P.tabs[0] ?? null);
    persistIde();
  }
}
function persistIde() {
  const dirtyBuf = {};
  const refs = {};
  const tabs = [...new Set([...ideState0.tabs, ...idePendingTabs()])];
  for (const t of tabs) {
    if (ideIsDirty(t)) dirtyBuf[t] = ideBuffers[t];
    if (ideRefs.has(t)) refs[t] = ideRefs.get(t);
  }
  uiSet('ideState', { tabs, open: ideState0.open, activity: ideActivity, wrap: ideWrap,
    panel: idePanel, sidebarOn: ideSidebarOn, expanded: ideExpanded, untitledN: ideUntitledN, buffers: dirtyBuf, refs });
}
// ═══ API DUY NHẤT cho subsystem khác (Explorer "Open with", jump list) ═══
function ideOpenExternal(path, winId) {
  const id = winId || winOfApp('code') || 'code';
  launch(id);
  windows.get(id)?.el.querySelector('.app-body').__ideApi?.openTab(ideRefs.has(path) ? path : fsCanon(path));
}
// duyệt file workspace (folder Documents thật) — dùng cho Quick Open + Search
function ideWorkspaceFiles() {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    for (const f of fsList(store.get().fs, dir)) {
      if (f.type === 'folder') walk(dir + '/' + f.name, depth + 1);
      else out.push(dir + '/' + f.name);
    }
  };
  walk('Documents', 0);
  return out;
}

// ═══ COMMAND PALETTE (Ctrl+Shift+P) / QUICK OPEN (Ctrl+P) / GO TO LINE (Ctrl+G ':') ═══
function openVsPalette(el, prefix) {
  const P = ideStateOf(winIdOfEl(el));
  document.querySelector('.vs-palette')?.remove();
  const ideRoot = el.querySelector('.ide');
  if (!ideRoot) return;
  const pal = document.createElement('div');
  pal.className = 'vs-palette';
  pal.innerHTML = `<input class="vs-pal-in" value="${prefix}"><div class="vs-pal-list"></div>`;
  ideRoot.appendChild(pal);
  const inp = pal.querySelector('.vs-pal-in');
  const listEl = pal.querySelector('.vs-pal-list');
  const api = el.__ideApi;
  const commands = [
    { label: 'File: New Untitled Text File', kb: 'Ctrl+N', run: () => api.newUntitled() },
    { label: 'File: Save', kb: 'Ctrl+S', run: () => api.save() },
    { label: 'File: Save As...', kb: 'Ctrl+Shift+S', run: () => api.saveAs(P.open) },
    { label: 'View: Toggle Word Wrap', kb: 'Alt+Z', run: () => api.toggleWrap() },
    { label: 'View: Toggle Primary Side Bar Visibility', kb: 'Ctrl+B', run: () => api.toggleSidebar() },
    { label: 'View: Toggle Terminal', kb: 'Ctrl+`', run: () => api.togglePanel('terminal') },
    { label: 'View: Toggle Problems', kb: 'Ctrl+Shift+M', run: () => api.togglePanel('problems') },
    { label: 'View: Toggle Output', run: () => api.togglePanel('output') },
    { label: 'View: Show Explorer', kb: 'Ctrl+Shift+E', run: () => api.setActivity('explorer') },
    { label: 'View: Show Search', kb: 'Ctrl+Shift+F', run: () => api.setActivity('search') },
    { label: 'View: Show Source Control', kb: 'Ctrl+Shift+G', run: () => api.setActivity('scm') },
    { label: 'View: Show Run and Debug', kb: 'Ctrl+Shift+D', run: () => api.setActivity('run') },
    { label: 'View: Show Extensions', kb: 'Ctrl+Shift+X', run: () => api.setActivity('ext') },
    { label: 'View: Close Editor', kb: 'Ctrl+W', run: () => api.closeTab(P.open) },
    { label: 'Go to Line/Column...', kb: 'Ctrl+G', run: () => setTimeout(() => openVsPalette(el, ':'), 0) },
    { label: 'Terminal: Clear', run: () => { ideTermLog = []; api.refreshPanel(); } },
    { label: 'Output: Clear Output', run: () => { ideOutLog = []; api.refreshPanel(); } },
  ];
  const render = () => {
    const q = inp.value;
    let items;
    if (q.startsWith('>')) {
      const needle = q.slice(1).trim().toLowerCase();
      items = commands.filter(c => c.label.toLowerCase().includes(needle));
    } else if (q.startsWith(':')) {
      const n = parseInt(q.slice(1), 10);
      items = [{ label: isFinite(n) && n > 0 ? `Go to line ${n}.` : 'Type a line number to navigate to.', goline: isFinite(n) && n > 0 ? n : null }];
    } else {
      const needle = q.trim().toLowerCase();
      const openSet = new Set(P.tabs);
      const all = [...P.tabs, ...ideWorkspaceFiles().filter(f => !openSet.has(ideKey(f)))];
      items = all.filter(f => idePathName(f).toLowerCase().includes(needle) || (idePathDir(f) || '').toLowerCase().includes(needle))
        .slice(0, 20).map(f => ({ label: idePathName(f), detail: ideIsUntitled(f) ? '' : idePathDir(f), file: f }));
    }
    listEl.innerHTML = items.length
      ? items.map((it, i) => `<div class="vs-pal-item ${i === 0 ? 'sel' : ''}" data-i="${i}">
          ${it.file ? ffile(it.label, 14) : ''}<span>${esc(it.label)}</span>
          ${it.detail ? `<span class="vs-pal-detail">${esc(it.detail)}</span>` : ''}
          ${it.kb ? `<span class="vs-pal-kb">${it.kb}</span>` : ''}</div>`).join('')
      : '<div class="vs-pal-item" style="color:#8a97a8">No matching results</div>';
    listEl.querySelectorAll('.vs-pal-item[data-i]').forEach(x => x.onclick = () => pick(items[+x.dataset.i]));
    pal.__items = items;
  };
  const pick = it => {
    pal.remove();
    if (!it) return;
    if (it.file) api.openTab(it.file);
    else if (it.goline) api.gotoLine(it.goline);
    else it.run && it.run();
  };
  let selIdx = 0;
  inp.onkeydown = e => {
    e.stopPropagation();
    const items = pal.__items || [];
    if (e.key === 'Escape') { pal.remove(); return; }
    if (e.key === 'Enter') { pick(items[selIdx]); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      selIdx = (selIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(1, items.length);
      listEl.querySelectorAll('.vs-pal-item').forEach((x, i) => x.classList.toggle('sel', i === selIdx));
      return;
    }
    setTimeout(() => { selIdx = 0; render(); }, 0);
  };
  inp.onblur = () => setTimeout(() => pal.remove(), 150);
  render();
  setTimeout(() => { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }, 20);
}

function renderCode(el, s) {
  const P = ideStateOf(winIdOfEl(el));
  loadCM();
  const mode = CM ? 'cm' : 'fallback';
  // ADR-8: create-once — nếu đã mount cùng mode thì CHỈ light-refresh (file watcher path)
  if (el.__ideMode === mode && el.querySelector('.ide')) { el.__ideApi?.refreshAll(); return; }
  el.__ideMode = mode;
  const cmStates = {};
  let cmView = null;

  const act = (id, ic, label) => `<div class="ide-act ${ideActivity === id ? 'sel' : ''}" data-act="${id}" title="${label}">${fi(ic, 21)}</div>`;
  el.innerHTML = `
    <div class="ide">
      <div class="ide-menubar">
        ${['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Help']
          .map(m => `<span data-idem="${m.toLowerCase()}">${m}</span>`).join('')}
      </div>
      <div class="ide-body">
      <div class="ide-actbar">
        ${act('explorer', 'copy', 'Explorer (Ctrl+Shift+E)')}
        ${act('search', 'search', 'Search (Ctrl+Shift+F)')}
        ${act('scm', 'branch', 'Source Control (Ctrl+Shift+G)')}
        ${act('run', 'bug', 'Run and Debug (Ctrl+Shift+D)')}
        ${act('ext', 'extensions', 'Extensions (Ctrl+Shift+X)')}
        <div class="ide-act ide-act-bottom" id="ideGear" title="Manage">${fi('gear', 20)}</div>
      </div>
      <div class="ide-side" id="ideSide" style="${ideSidebarOn ? '' : 'display:none'}"></div>
      <div class="ide-main">
        <div class="ide-tabs" id="ideTabsBar"></div>
        <div class="ide-editor-host" id="cmHost"></div>
        <div class="ide-panel" id="idePanelEl" style="${idePanel ? '' : 'display:none'}"></div>
        <div class="ide-status" id="ideStatus"></div>
      </div>
      </div>
    </div>`;
  const ideRoot = el.querySelector('.ide');
  const host = el.querySelector('#cmHost');

  // ─────────── partial refreshers ───────────
  const refreshTabs = () => {
    const bar = el.querySelector('#ideTabsBar');
    if (!bar) return;
    bar.innerHTML = P.tabs.map(f => {
      const dirty = ideIsDirty(f);
      return `<div class="ide-tab ${f === P.open ? 'act' : ''} ${dirty ? 'dirty' : ''}" data-tab="${escT(f)}" title="${escT(ideIsUntitled(f) ? idePathName(f) : fsDisplayPath(idePathDir(f)) + '\\\\' + idePathName(f))}">
        ${ffile(idePathName(f), 13)} <span>${esc(idePathName(f))}${ideRefs.has(f) && !ideFile(f) ? ' (missing)' : ''}</span>
        <span class="tab-x" data-x="${escT(f)}"><i class="tx">${fi('close', 11)}</i><i class="td"></i></span></div>`;
    }).join('');
    bar.querySelectorAll('[data-tab]').forEach(x => x.onclick = e => {
      if (e.target.closest('.tab-x')) return;
      openTab(x.dataset.tab);
    });
    bar.querySelectorAll('.tab-x').forEach(x => x.onclick = e => { e.stopPropagation(); closeTab(x.dataset.x); });
  };

  const treeRows = (dir, depth) => {
    const items = [...fsList(store.get().fs, dir)]
      .sort((a, b) => (a.type === 'folder') !== (b.type === 'folder') ? (a.type === 'folder' ? -1 : 1) : a.name.localeCompare(b.name));
    let h = '';
    if (ideTreeEdit && ideTreeEdit.dir === dir && ideTreeEdit.mode !== 'rename')
      h += `<div class="ide-file" style="padding-left:${14 + depth * 12}px">${ideTreeEdit.mode === 'newfolder' ? fc('folder', 15) : fc('fileTxt', 15)}<input class="ide-tree-in" data-edit="1"></div>`;
    for (const f of items) {
      const path = dir + '/' + f.name;
      const pad = 14 + depth * 12;
      if (ideTreeEdit && ideTreeEdit.mode === 'rename' && ideTreeEdit.path === path) {
        h += `<div class="ide-file" style="padding-left:${pad}px">${f.type === 'folder' ? fc('folder', 15) : ffile(f.name, 15)}<input class="ide-tree-in" data-edit="1" value="${escT(f.name)}"></div>`;
        continue;
      }
      if (f.type === 'folder') {
        const ex = !!ideExpanded[path];
        h += `<div class="ide-file ide-dir" data-dir="${escT(path)}" style="padding-left:${pad - 12}px">
          <i class="tree-chev">${fi(ex ? 'chevD' : 'chevR', 10)}</i>${fc('folder', 15)} ${esc(f.name)}</div>`;
        if (ex) h += treeRows(path, depth + 1);
      } else {
        const key = ideKey(path);
        const dirty = P.tabs.includes(key) && ideIsDirty(key);
        h += `<div class="ide-file ${key === P.open ? 'sel' : ''}" data-file="${escT(path)}" style="padding-left:${pad}px">
          ${ffile(f.name, 15)} ${esc(f.name)}${dirty ? ' \u25cf' : ''}</div>`;
      }
    }
    return h;
  };
  const refreshSidebar = () => {
    const side = el.querySelector('#ideSide');
    if (!side) return;
    side.style.display = ideSidebarOn ? '' : 'none';
    if (ideTreeEdit && side.querySelector('.ide-tree-in') === document.activeElement) return;   // đang gõ inline (commit xong thì rebuild)
    if (ideActivity === 'explorer') {
      side.innerHTML = `
        <div class="ide-side-h">EXPLORER</div>
        <div class="ide-side-h2">OPEN EDITORS</div>
        ${P.tabs.map(f => `<div class="ide-file ${f === P.open ? 'sel' : ''}" data-file="${escT(f)}" data-oe="1" style="padding-left:24px">
            ${ffile(idePathName(f), 15)} ${esc(idePathName(f))}${ideIsDirty(f) ? ' \u25cf' : ''}</div>`).join('') ||
          '<div class="ide-side-empty">No open editors</div>'}
        <div class="ide-side-h2 ide-ws-h">${esc(IDE_WS_LABEL)}
          <span class="ide-ws-acts">
            <i data-wsact="newfile" title="New File...">${fi('file', 13)}</i>
            <i data-wsact="newfolder" title="New Folder...">${fi('foldernew', 13)}</i>
            <i data-wsact="collapse" title="Collapse Folders">${fi('minimize', 13)}</i>
          </span></div>
        <div class="ide-tree">${treeRows('Documents', 0)}</div>`;
      side.querySelectorAll('[data-file]').forEach(x => x.onclick = () => openTab(x.dataset.file));
      side.querySelectorAll('[data-dir]').forEach(x => {
        x.onclick = () => { ideExpanded[x.dataset.dir] = !ideExpanded[x.dataset.dir]; persistIde(); refreshSidebar(); };
        x.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); treeCtx(x.dataset.dir, true, e); };
      });
      side.querySelectorAll('[data-file]:not([data-oe])').forEach(x => {
        x.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); treeCtx(x.dataset.file, false, e); };
      });
      side.querySelectorAll('[data-wsact]').forEach(x => x.onclick = e => {
        e.stopPropagation();
        if (x.dataset.wsact === 'collapse') { ideExpanded = { Documents: true }; persistIde(); refreshSidebar(); return; }
        ideTreeEdit = { mode: x.dataset.wsact, dir: 'Documents' };
        refreshSidebar();
      });
      wireTreeInput(side);
    } else if (ideActivity === 'search') {
      side.innerHTML = `
        <div class="ide-side-h">SEARCH</div>
        <input class="ide-search-in" id="ideSearchIn" placeholder="Search" value="${escT(ideSearchQ)}">
        <input class="ide-search-in" id="ideReplaceIn" placeholder="Replace" value="${escT(ideSearchR)}">
        <div class="ide-search-act"><button id="ideReplaceAll" disabled>Replace All</button></div>
        <div id="ideSearchOut" class="ide-search-out"></div>`;
      wireSearch(side);
    } else if (ideActivity === 'scm') {
      side.innerHTML = `<div class="ide-side-h">SOURCE CONTROL</div>
        <div class="ide-side-empty" style="padding:8px 14px">The folder currently open doesn't have a git repository.</div>`;
    } else if (ideActivity === 'run') {
      side.innerHTML = `<div class="ide-side-h">RUN AND DEBUG</div>
        <div class="ide-side-empty" style="padding:8px 14px">To customize Run and Debug create a launch.json file.</div>`;
    } else {
      side.innerHTML = `<div class="ide-side-h">EXTENSIONS</div>
        <input class="ide-search-in" placeholder="Search Extensions in Marketplace" disabled>
        <div class="ide-side-empty" style="padding:8px 14px">No extensions installed.</div>`;
    }
  };
  const refreshStatus = () => {
    const st = el.querySelector('#ideStatus');
    if (!st) return;
    const lnCol = st.querySelector('#ideLnCol')?.textContent || 'Ln 1, Col 1';
    const probs0 = P.open ? ideLint(P.open, ideBufferText(P.open)) : [];
    const nErr = probs0.filter(x => x.sev === 'error').length;
    const nWarn = probs0.length - nErr;
    st.innerHTML = `
      <span class="st-it">${fi('branch', 12)} main</span>
      <span class="st-it" id="ideProbBtn" title="${nErr + nWarn ? `${nErr} error(s), ${nWarn} warning(s)` : 'No Problems'}">${fi('close', 11)} ${nErr} ${fi('info', 11)} ${nWarn}</span>
      <span class="st-it" id="ideLnCol" style="margin-left:auto" title="Go to Line/Column">${P.open ? lnCol : ''}</span>
      ${P.open ? `<span class="st-it">Spaces: 2</span><span class="st-it">UTF-8</span><span class="st-it">CRLF</span>
      <span class="st-it" id="ideLanguage">${esc(codeLanguage(P.open)?.name || 'Plain Text')}</span>` : ''}
      <span class="st-it" id="ideBell" title="Notifications">${fi('info', 12)}</span>`;
    st.querySelector('#ideLnCol').onclick = () => { if (P.open) openVsPalette(el, ':'); };
    st.querySelector('#ideProbBtn').onclick = () => togglePanel('problems');
    st.querySelector('#ideBell').onclick = e => {
      e.stopPropagation();
      document.querySelector('.vs-notif')?.remove();
      const n = document.createElement('div');
      n.className = 'vs-notif';
      n.innerHTML = '<b>NO NEW NOTIFICATIONS</b>';
      ideRoot.appendChild(n);
      setTimeout(() => n.remove(), 2200);
    };
  };
  const refreshPanel = () => {
    const pe = el.querySelector('#idePanelEl');
    if (!pe) return;
    pe.style.display = idePanel ? '' : 'none';
    if (!idePanel) return;
    const tab = (id, label) => `<span class="ide-ptab ${idePanel === id ? 'sel' : ''}" data-ptab="${id}">${label}</span>`;
    const head = `<div class="ide-phead">${tab('problems', 'PROBLEMS')}${tab('output', 'OUTPUT')}${tab('terminal', 'TERMINAL')}
      <span class="ide-pclose" id="idePClose">${fi('close', 12)}</span></div>`;
    if (idePanel === 'problems') {
      const probs = P.open ? ideLint(P.open, ideBufferText(P.open)) : [];
      pe.innerHTML = head + `<div class="ide-pbody">${probs.length
        ? `<div class="ide-probs">${probs.map((pr, i) => `
            <div class="ide-prob" data-probi="${i}">
              <span class="ide-prob-sev ${pr.sev}">${fi(pr.sev === 'error' ? 'close' : 'warning', 11)}</span>
              <span class="ide-prob-msg">${esc(pr.msg)}</span>
              <span class="ide-prob-loc">${esc(idePathName(P.open))} [${pr.line}, ${pr.col}]</span>
            </div>`).join('')}</div>`
        : '<div class="ide-side-empty" style="padding:10px 14px">No problems have been detected in the workspace.</div>'}</div>`;
      pe.querySelectorAll('[data-probi]').forEach(row => row.onclick = () => {
        const pr = probs[+row.dataset.probi];
        if (!pr || !cmView) return;
        try {
          const line = cmView.state.doc.line(Math.min(pr.line, cmView.state.doc.lines));
          const pos = Math.min(line.from + Math.max(0, pr.col - 1), line.to);
          cmView.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
          cmView.focus();
        } catch { /* file đã đổi */ }
      });
    } else if (idePanel === 'output') {
      pe.innerHTML = head + `<div class="ide-pbody"><pre class="ide-plog">${esc(ideOutLog.join('\n') || '(no output)')}</pre></div>`;
      const pl = pe.querySelector('.ide-plog'); pl.scrollTop = pl.scrollHeight;
    } else {
      pe.innerHTML = head + `<div class="ide-pbody ide-term">
        <pre class="ide-plog" id="ideTermOut">${esc(ideTermLog.join('\n'))}</pre>
        <div class="ide-term-in"><span>PS C:\\Users\\user&gt; </span><input id="ideTermIn" autocomplete="off" spellcheck="false"></div></div>`;
      const out = pe.querySelector('#ideTermOut'), tin = pe.querySelector('#ideTermIn');
      out.scrollTop = out.scrollHeight;
      setTimeout(() => tin.focus(), 30);
      tin.onkeydown = e => {
        e.stopPropagation();
        if (e.key === 'ArrowUp') { e.preventDefault();
          if (ideTermHist.length) { ideTermHistIdx = ideTermHistIdx < 0 ? ideTermHist.length - 1 : Math.max(0, ideTermHistIdx - 1); tin.value = ideTermHist[ideTermHistIdx]; }
          return; }
        if (e.key === 'ArrowDown') { e.preventDefault();
          if (ideTermHistIdx >= 0) { ideTermHistIdx++; if (ideTermHistIdx >= ideTermHist.length) { ideTermHistIdx = -1; tin.value = ''; } else tin.value = ideTermHist[ideTermHistIdx]; }
          return; }
        if (e.key !== 'Enter') return;
        const cmd = tin.value.trim(); tin.value = '';
        ideTermLog.push('PS C:\\Users\\user> ' + cmd);
        if (cmd) {
          psExec(cmd, { push: (...l) => ideTermLog.push(...l), clear: () => { ideTermLog = []; } });
          if (ideTermHist[ideTermHist.length - 1] !== cmd) ideTermHist.push(cmd);
        }
        ideTermHistIdx = -1;
        ideTermLog.push('');
        if (ideTermLog.length > 300) ideTermLog.splice(0, ideTermLog.length - 300);
        refreshPanel();
      };
    }
    pe.querySelectorAll('[data-ptab]').forEach(x => x.onclick = () => { idePanel = x.dataset.ptab; persistIde(); refreshPanel(); });
    const pc = pe.querySelector('#idePClose');
    if (pc) pc.onclick = () => togglePanel(idePanel);
  };
  const refreshActbar = () => {
    el.querySelectorAll('.ide-act[data-act]').forEach(x => x.classList.toggle('sel', x.dataset.act === ideActivity));
  };
  const refreshAll = () => { refreshTabs(); refreshSidebar(); refreshStatus(); refreshPanel(); refreshActbar(); };

  // ─────────── tree inline edit + context menu ───────────
  function wireTreeInput(side) {
    const inp = side.querySelector('.ide-tree-in');
    if (!inp) return;
    setTimeout(() => { inp.focus(); const d = inp.value.lastIndexOf('.'); inp.setSelectionRange(0, d > 0 ? d : inp.value.length); }, 20);
    const commit = () => {
      const ed = ideTreeEdit; ideTreeEdit = null;
      const nv = inp.value.trim();
      if (!ed || !nv || INVALID_FN.test(nv)) { refreshSidebar(); return; }
      if (ed.mode === 'rename') {
        const dir = idePathDir(ed.path), oldName = idePathName(ed.path);
        if (nv !== oldName && !fsList(store.get().fs, dir).some(x => x.name === nv)) {
          store.set(st => withDir(st, dir, ch => { const f = ch.find(x => x.name === oldName); if (f) { f.name = nv; f.mtime = Date.now(); } }));
          ideOut(`Renamed ${oldName} \u2192 ${nv}`);
          persistIde();
        }
      } else {
        if (!fsList(store.get().fs, ed.dir).some(x => x.name === nv)) {
          store.set(st => withDir(st, ed.dir, ch => ch.push(
            ed.mode === 'newfolder' ? { name: nv, type: 'folder', children: [], mtime: Date.now() }
              : { name: nv, type: 'file', content: '', mtime: Date.now() })));
          ideOut(`Created ${ed.dir}/${nv}`);
          if (ed.mode === 'newfile') { openTab(ed.dir + '/' + nv); return; }
        }
      }
      refreshAll();
    };
    inp.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') { ideTreeEdit = null; refreshSidebar(); }
    };
    inp.onblur = commit;
  }
  function treeCtx(path, isDir, e) {
    const items = isDir ? [
      { icon: 'file', label: 'New File...', action: () => { ideExpanded[path] = true; ideTreeEdit = { mode: 'newfile', dir: path }; refreshSidebar(); } },
      { icon: 'foldernew', label: 'New Folder...', action: () => { ideExpanded[path] = true; ideTreeEdit = { mode: 'newfolder', dir: path }; refreshSidebar(); } },
      { sep: true },
      { icon: 'rename', label: 'Rename...', shortcut: 'F2', action: () => { ideTreeEdit = { mode: 'rename', path }; refreshSidebar(); } },
      { icon: 'delete', label: 'Delete', action: () => treeDelete(path) },
    ] : [
      { icon: 'open', label: 'Open', action: () => openTab(path) },
      { sep: true },
      { icon: 'rename', label: 'Rename...', shortcut: 'F2', action: () => { ideTreeEdit = { mode: 'rename', path }; refreshSidebar(); } },
      { icon: 'delete', label: 'Delete', action: () => treeDelete(path) },
    ];
    showCtxMenu(e.clientX, e.clientY, items);
  }
  function treeDelete(path) {
    const dir = idePathDir(path), name = idePathName(path);
    rbDelete([{ name, dir }], { silent: true });   // ADR-20: qua pipeline
    ideOut(`Deleted ${path} (moved to Recycle Bin)`);
    persistIde(); refreshAll();
  }

  // ─────────── search panel (workspace-wide + replace) ───────────
  let searchHits = [];
  function wireSearch(side) {
    const sIn = side.querySelector('#ideSearchIn'), rIn = side.querySelector('#ideReplaceIn');
    const out = side.querySelector('#ideSearchOut'), rBtn = side.querySelector('#ideReplaceAll');
    const doSearch = () => {
      const q = sIn.value;
      ideSearchQ = q; ideSearchR = rIn.value;
      searchHits = [];
      if (!q) { out.innerHTML = ''; rBtn.disabled = true; return; }
      const ql = q.toLowerCase();
      for (const path of ideWorkspaceFiles()) {
        const text = ideBufferText(path);
        text.split('\n').forEach((line, i) => {
          let idx = line.toLowerCase().indexOf(ql);
          if (idx >= 0 && searchHits.length < 100) searchHits.push({ path, line: i + 1, ch: idx, len: q.length, preview: line.trim().slice(0, 60) });
        });
      }
      const nFiles = new Set(searchHits.map(h => h.path)).size;
      out.innerHTML = (searchHits.length
        ? `<div class="ide-search-sum">${searchHits.length} result${searchHits.length === 1 ? '' : 's'} in ${nFiles} file${nFiles === 1 ? '' : 's'}</div>` +
          searchHits.map((h, i) => `<div class="ide-hit" data-hit="${i}"><b>${esc(idePathName(h.path))}</b>:${h.line} \u2014 ${esc(h.preview)}</div>`).join('')
        : '<div class="ide-search-sum">No results found.</div>');
      rBtn.disabled = !searchHits.length;
      out.querySelectorAll('.ide-hit').forEach(hh => hh.onclick = () => {
        const h = searchHits[+hh.dataset.hit];
        openTab(h.path, { line: h.line, ch: h.ch, len: h.len });
      });
    };
    let t0 = null;
    sIn.oninput = () => { clearTimeout(t0); t0 = setTimeout(doSearch, 200); };
    rIn.oninput = () => { ideSearchR = rIn.value; };
    [sIn, rIn].forEach(x => x.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && x === sIn) doSearch(); });
    if (ideSearchQ) doSearch();   // restore kết quả sau rebuild (VS Code behavior)
    rBtn.onclick = () => {
      const q = sIn.value, rep = rIn.value;
      if (!q || !searchHits.length) return;
      const paths = [...new Set(searchHits.map(h => h.path))];
      let total = 0;
      for (const path of paths) {
        const text = ideBufferText(path);
        const n = text.split(q).length - 1;
        if (!n) continue;
        total += n;
        const newText = text.split(q).join(rep);
        const key = ideKey(path);
        if (ideBuffers[key] !== undefined) {
          if (P.open === key && cmView) cmView.dispatch({ changes: { from: 0, to: cmView.state.doc.length, insert: newText } });
          else ideWriteBuffer(key, newText);
        } else {
          // file chưa mở → ghi disk trực tiếp (VS Code behavior với Replace All ngoài editor)
          store.set(st => withDir(st, idePathDir(path), ch => {
            const f = ch.find(x => x.type !== 'folder' && x.name === idePathName(path));
            if (f) fsWriteContent(f, newText);
          }));
        }
      }
      ideOut(`Replaced ${total} occurrence${total === 1 ? '' : 's'} of "${q}" in ${paths.length} file${paths.length === 1 ? '' : 's'}`);
      doSearch(); refreshTabs();   // KHÔNG rebuild sidebar — giữ query/results (VS Code)
    };
    if (!ideSearchQ) setTimeout(() => { if (focusedWinId === winIdOfEl(el)) sIn.focus(); }, 30);
  }

  // ─────────── editor (create-once + EditorState cache) ───────────
  function cmBaseExts() {
    return [
      CM.lineNumbers(), CM.highlightActiveLine(), CM.highlightActiveLineGutter(),
      CM.history(), CM.bracketMatching(), CM.closeBrackets(),
      CM.foldGutter(), CM.indentOnInput(),
      CM.drawSelection(), CM.rectangularSelection(),
      CM.highlightSelectionMatches(),
      CM.autocompletion(),
      CM.keymap.of([...CM.defaultKeymap, ...CM.historyKeymap, ...CM.searchKeymap,
        ...CM.foldKeymap, ...CM.closeBracketsKeymap, CM.indentWithTab]),
      CM.darkModern,
      cmLangComp.of([]),
      cmWrapComp.of(ideWrap ? CM.EditorView.lineWrapping : []),
      CM.EditorView.updateListener.of(u => {
        if (u.docChanged && P.open) {
          const wasDirty = ideIsDirty(P.open);
          ideWriteBuffer(P.open, u.state.doc.toString(), el, u.changes);
          if (ideIsDirty(P.open) !== wasDirty) { refreshTabs(); refreshSidebar(); }   // dirty dot LIVE
        }
        if (u.selectionSet || u.docChanged) {
          const lc = el.querySelector('#ideLnCol');
          if (lc) {
            const pos = u.state.selection.main.head;
            const line = u.state.doc.lineAt(pos);
            lc.textContent = `Ln ${line.number}, Col ${pos - line.from + 1}`;
          }
        }
      }),
    ];
  }
  function stateFor(path) {
    if (cmStates[path]) return cmStates[path];
    cmStates[path] = CM.EditorState.create({ doc: ideBufferText(path), extensions: cmBaseExts() });
    return cmStates[path];
  }
  function applyLang(path) {
    const view = cmView;
    codeLanguageSupport(path).then(ext => {
      if (P.open !== path || cmView !== view || !view?.dom.isConnected) return;
      view.dispatch({ effects: cmLangComp.reconfigure(ext || []) });
      const status = el.querySelector('#ideLanguage');
      if (status) status.textContent = codeLanguage(path)?.name || 'Plain Text';
    });
  }
  // mount/refresh editor cho P.open hiện tại (watermark khi 0 tab)
  function mountEditorState(sel) {
    if (!CM) return mountFallback();
    if (!P.open) {
      cmView = null;
      host.innerHTML = `<div class="ide-watermark">
        <div><span>Show All Commands</span><b>Ctrl+Shift+P</b></div>
        <div><span>Go to File</span><b>Ctrl+P</b></div>
        <div><span>Toggle Terminal</span><b>Ctrl+\`</b></div>
        <div><span>New Untitled File</span><b>Ctrl+N</b></div></div>`;
      return;
    }
    if (!cmView || !host.querySelector('.cm-editor')) {
      host.innerHTML = '';
      cmView = new CM.EditorView({ state: stateFor(P.open), parent: host });
    } else {
      cmView.setState(stateFor(P.open));
    }
    applyLang(P.open);
    if (sel) {
      // chọn match từ search: line/ch/len
      try {
        const line = cmView.state.doc.line(sel.line);
        const from = line.from + sel.ch, to = Math.min(from + sel.len, line.to);
        cmView.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
      } catch { /* line out of range sau khi file đổi */ }
    }
    setTimeout(() => { if (focusedWinId === winIdOfEl(el)) cmView?.focus(); }, 30);
  }
  // ═══ Editor Find / Replace THẬT trên CodeMirror (Ctrl+F / Ctrl+H) ═══
  function ideFindOpen(withReplace) {
    if (!P.open) return;
    let bar = el.querySelector('#ideFindBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'ideFindBar';
      bar.className = 'ide-findbar';
      // chèn NGAY TRÊN vùng soạn thảo (dưới thanh tab) — đúng chỗ VS Code đặt widget find
      host.parentElement.insertBefore(bar, host);
    }
    bar.innerHTML = `
      <input id="ideFq" placeholder="Find" value="${escT(ideFindQ)}">
      <span class="ide-find-n" id="ideFn"></span>
      <button id="ideFprev" title="Previous">${fi('chevU', 12)}</button>
      <button id="ideFnext" title="Next">${fi('chevD', 12)}</button>
      ${withReplace ? `<input id="ideRq" placeholder="Replace" value="${escT(ideReplQ)}">
        <button id="ideRone" title="Replace">${fi('check', 12)}</button>
        <button id="ideRall" title="Replace all">${fi('copy', 12)}</button>` : ''}
      <button id="ideFclose" title="Close (Esc)">${fi('close', 12)}</button>`;
    const fq = bar.querySelector('#ideFq');
    const findAll = () => {
      const q = fq.value;
      ideFindQ = q;
      if (!q || !cmView) return [];
      const text = cmView.state.doc.toString();
      const out = []; let i = text.indexOf(q);
      while (i >= 0 && out.length < 2000) { out.push(i); i = text.indexOf(q, i + Math.max(1, q.length)); }
      return out;
    };
    const step = (d) => {
      const all = findAll();
      const nEl = bar.querySelector('#ideFn');
      if (!all.length) { if (nEl) nEl.textContent = fq.value ? 'No results' : ''; return; }
      ideFindIdx = ((ideFindIdx + d) % all.length + all.length) % all.length;
      const from = all[ideFindIdx];
      cmView.dispatch({ selection: { anchor: from, head: from + fq.value.length }, scrollIntoView: true });
      if (nEl) nEl.textContent = `${ideFindIdx + 1} of ${all.length}`;
    };
    fq.oninput = () => { ideFindIdx = -1; step(1); };
    fq.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); step(ev.shiftKey ? -1 : 1); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ideFindClose(); }
    };
    bar.querySelector('#ideFnext').onclick = () => step(1);
    bar.querySelector('#ideFprev').onclick = () => step(-1);
    bar.querySelector('#ideFclose').onclick = () => ideFindClose();
    const rq = bar.querySelector('#ideRq');
    if (rq) {
      rq.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Escape') { ev.preventDefault(); ideFindClose(); } };
      bar.querySelector('#ideRone').onclick = () => {
        ideReplQ = rq.value;
        const sel0 = cmView.state.selection.main;
        if (sel0.from !== sel0.to) {
          cmView.dispatch({ changes: { from: sel0.from, to: sel0.to, insert: rq.value } });
          ideFindIdx = -1;
        }
        step(1);
      };
      bar.querySelector('#ideRall').onclick = () => {
        ideReplQ = rq.value;
        const q = fq.value;
        if (!q) return;
        const text = cmView.state.doc.toString();
        const next = text.split(q).join(rq.value);
        cmView.dispatch({ changes: { from: 0, to: cmView.state.doc.length, insert: next } });
        const nEl = bar.querySelector('#ideFn');
        if (nEl) nEl.textContent = 'Replaced';
      };
    }
    setTimeout(() => { fq.focus(); fq.select(); step(1); }, 20);
  }
  function ideFindClose() {
    const bar = el.querySelector('#ideFindBar');
    if (bar) bar.remove();
    ideFindIdx = -1;
    if (cmView) cmView.focus();
  }
  winOnEscape(el, () => {
    if (el.querySelector('#ideFindBar')) { ideFindClose(); return true; }
    return false;
  });
  function mountFallback() {
    if (!P.open) { host.innerHTML = `<div class="ide-watermark"><div><span class="ide-load-status">${cmLoading ? 'Loading editor…' : 'Plain text editor'}</span></div></div>`; return; }
    host.innerHTML = `<textarea class="ide-fallback" spellcheck="false">${escT(ideBufferText(P.open))}</textarea>
      <div class="ide-load-status" style="position:absolute;right:10px;top:6px;font-size:10px;color:var(--app-muted)">${cmLoading ? 'Loading editor…' : 'Plain text editor'}</div>`;
    const ta = host.querySelector('textarea');
    ta.oninput = () => { ideWriteBuffer(P.open, ta.value, el); refreshTabs(); refreshSidebar(); };
  }

  // ─────────── tab ops (source of truth: P.tabs/P.open/ideBuffers) ───────────
  function syncBuffer(path, text, changes) {
    if (!P.tabs.includes(path)) return;
    const current = path === P.open ? cmView : null;
    const state = current?.state ?? cmStates[path];
    if (state && state.doc.toString() !== text) {
      const update = {
        changes: changes?.length === state.doc.length ? changes : { from: 0, to: state.doc.length, insert: text },
        annotations: CM.Transaction.addToHistory.of(false),
      };
      if (current) current.dispatch(update);
      else cmStates[path] = state.update(update).state;
    }
    if (path === P.open) {
      const field = host.querySelector('.ide-fallback');
      if (field && field.value !== text) field.value = text;
    }
    refreshTabs();
  }
  const ideOpenElsewhere = path => winsOfApp('code').some(id => {
    const other = ideStateOf(id);
    return other !== P && other.tabs.includes(path);
  });
  function snapshotCurrent() { if (cmView && P.open) cmStates[P.open] = cmView.state; }
  function openTab(path, sel) {
    snapshotCurrent();
    path = ideKey(path, true);
    if (ideBuffers[path] === undefined) {
      const target = ideFile(path);
      ideBuffers[path] = target ? ideAcceptDisk(path, target.file) : '';
      if (!target) ideSavedText.set(path, '');
    }
    if (!P.tabs.includes(path)) { P.tabs.push(path); ideOut('Opened ' + path); }
    P.open = path;
    if (ideActivity !== 'explorer' && ideActivity !== 'search') ideActivity = 'explorer';
    audio.click(); persistIde();
    mountEditorState(sel); refreshAll();
  }
  async function closeTab(path) {
    if (!path) return;
    if (ideIsDirty(path) && !ideOpenElsewhere(path)) {
      const v = await w11Dialog({ title: appAssocName('code'), icon: 'info',
        body: `Do you want to save the changes you made to <b>${esc(idePathName(path))}</b>?<br><br><small>Your changes will be lost if you don't save them.</small>`,
        buttons: [{ label: 'Save', primary: true, value: 'save' }, { label: "Don't Save", value: 'nosave' }, { label: 'Cancel', value: 'cancel' }] });
      if (v === 'cancel' || v === undefined) return;
      if (v === 'save') {
        const saved = await save(path);
        if (!saved) return;
        path = saved;
      }
    }
    snapshotCurrent();
    if (!ideOpenElsewhere(path)) { delete ideBuffers[path]; ideSavedText.delete(path); }
    delete cmStates[path];
    P.tabs = P.tabs.filter(t => t !== path);
    if (P.open === path) P.open = P.tabs[P.tabs.length - 1] ?? null;
    audio.click(); persistIde();
    mountEditorState(); refreshAll();
  }
  function newUntitled() {
    snapshotCurrent();
    const path = 'untitled:Untitled-' + (ideUntitledN++);
    ideBuffers[path] = '';
    ideSavedText.set(path, '');
    P.tabs.push(path); P.open = path;
    persistIde(); mountEditorState(); refreshAll();
  }

  // ─────────── save (path thật; readonly/untitled → Save As) ───────────
  async function save(path = P.open) {
    if (!path) return;
    snapshotCurrent();
    const target = ideFile(path);
    if (!target || !fsWritable(target.dir)) return saveAs(path);
    if (!ideIsDirty(path)) return path;
    const ref = ideRefs.get(path);
    if (ref && ref.revision !== fsRevision(target.file)) {
      return saveConflict(target.file.name, () => saveAs(path, conflictName(target.file.name)));
    }
    const text = ideBufferText(path);
    if (!commitDocument(target.dir, target.file.name, text)) return;
    ideAcceptDisk(path, target.file);
    ideOut('Saved ' + target.dir + '/' + target.file.name);
    audio.click(); persistIde();
    refreshTabs(); refreshSidebar(); refreshStatus();
    return path;
  }
  async function saveAs(path = P.open, suggestedName) {
    if (!path) return;
    snapshotCurrent();
    const defName = ideIsUntitled(path) ? idePathName(path).replace(/^Untitled-(\d+)$/, 'untitled-$1.txt') : idePathName(path);
    const res = await w11Dialog({ title: 'Save As', icon: 'file',
      body: `${ideRefs.has(path) && !ideFile(path) ? '<p>The original file is missing. Save your edits to another file.</p>' : ''}<div style="margin-bottom:6px;color:var(--app-muted)">Save in: <b>C:\\Users\\user\\Documents</b></div>File name:`,
      input: { value: suggestedName || defName, select: 'stem' },
      buttons: [{ label: 'Save', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value !== 'ok') return;
    const name = res.input.trim();
    const newPath = 'Documents/' + name;
    const error = validateRename(name);
    if (error) {
      await w11Dialog({ title: 'Save As', body: esc(error),
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
      return;
    }
    const existing = fsResolve(store.get().fs, newPath);
    const existingRevision = fsRevision(existing);
    if (existing && (existing !== ideFile(path)?.file || ideRefs.get(path)?.revision !== existingRevision)) {
      if (existing.type === 'folder') {
        await w11Dialog({ title: 'Save As', body: `A folder named <b>${esc(name)}</b> already exists.`,
          buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
        return;
      }
      const overwrite = await w11Dialog({ title: 'Confirm Save As',
        body: `<b>${esc(name)}</b> already exists. Replace it?`,
        buttons: [{ label: 'Replace', primary: true, value: true }, { label: 'Cancel', value: false }] });
      if (!overwrite) return;
    }
    if ((fsResolve(store.get().fs, newPath) || null) !== existing || fsRevision(existing) !== existingRevision) {
      showToast({ title: 'VS Code', body: 'The destination changed. Your draft is still open.' });
      return;
    }
    const destination = ideKey(newPath);
    if (destination !== path && ideIsDirty(destination)) {
      showToast({ title: 'VS Code', body: 'The destination has unsaved edits. Choose another file name.' });
      return;
    }
    const text = ideBufferText(path);
    const saved = commitDocument('Documents', name, text);
    if (!saved) return;
    const key = ideKey(newPath, true);
    ideAcceptDisk(key, saved);
    if (key !== path) {
      ideWriteBuffer(key, text, el);
      if (!ideOpenElsewhere(path)) { delete ideBuffers[path]; ideSavedText.delete(path); }
      if (cmStates[path]) { cmStates[key] = cmStates[path]; delete cmStates[path]; }
      P.tabs = [...new Set(P.tabs.map(t => t === path ? key : t))];
      if (P.open === path) { P.open = key; applyLang(key); }
    }
    ideOut('Saved ' + newPath);
    audio.click(); persistIde();
    refreshAll();
    return key;
  }

  // ─────────── view toggles ───────────
  function togglePanel(id) {
    idePanel = idePanel === id ? null : id;
    persistIde(); refreshPanel();
    if (!idePanel && cmView) cmView.focus();
  }
  function toggleSidebar() { ideSidebarOn = !ideSidebarOn; persistIde(); refreshSidebar(); }
  function toggleWrap() {
    ideWrap = !ideWrap;
    if (cmView && CM) cmView.dispatch({ effects: cmWrapComp.reconfigure(ideWrap ? CM.EditorView.lineWrapping : []) });
    // states cache khác giữ config cũ → rebuild lazily: xóa cache trừ tab đang mở
    for (const k of Object.keys(cmStates)) if (k !== P.open) delete cmStates[k];
    if (cmView && P.open) cmStates[P.open] = cmView.state;
    persistIde();
    ideOut('Word wrap: ' + (ideWrap ? 'on' : 'off'));
  }
  function setActivity(id) {
    if (ideActivity === id && ideSidebarOn) { ideSidebarOn = false; }   // VS Code: click lại = toggle
    else { ideActivity = id; ideSidebarOn = true; }
    persistIde(); refreshSidebar(); refreshActbar();
  }
  function gotoLine(n) {
    if (!cmView) return;
    try {
      const line = cmView.state.doc.line(Math.min(n, cmView.state.doc.lines));
      cmView.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
      cmView.focus();
    } catch { /* out of range */ }
  }

  // API cho palette + external refresh (ADR-8: một object, không handler rải rác)
  el.__ideApi = { refreshAll, refreshPanel, syncBuffer, openTab, closeTab, newUntitled, save, saveAs,
    togglePanel, toggleSidebar, toggleWrap, setActivity, gotoLine };

  // ─────────── command routing tại .ide ROOT (không phụ thuộc focus editor) ───────────
  ideRoot.tabIndex = -1;
  appKeyBridge(el, () => el.querySelector('.ide'));   // ADR-44
  ideRoot.onkeydown = e => {
    const k = e.key.toLowerCase();
    const hit = (cond, fn) => { if (cond) { e.preventDefault(); e.stopPropagation(); fn(); return true; } return false; };
    if (e.ctrlKey && e.shiftKey) {
      if (hit(k === 'p', () => openVsPalette(el, '>'))) return;
      if (hit(k === 's', () => saveAs())) return;
      if (hit(k === 'm', () => togglePanel('problems'))) return;
      if (hit(k === 'e', () => setActivity('explorer'))) return;
      if (hit(k === 'f', () => setActivity('search'))) return;
      if (hit(k === 'g', () => setActivity('scm'))) return;
      if (hit(k === 'd', () => setActivity('run'))) return;
      if (hit(k === 'x', () => setActivity('ext'))) return;
    } else if (e.ctrlKey) {
      if (hit(k === 's', () => save())) return;
      if (hit(k === 'p', () => openVsPalette(el, ''))) return;
      if (hit(k === 'g', () => openVsPalette(el, ':'))) return;
      if (hit(k === 'n', () => newUntitled())) return;
      if (hit(k === 'b', () => toggleSidebar())) return;
      if (hit(k === 'w', () => closeTab(P.open))) return;
      if (hit(k === 'f', () => ideFindOpen(false))) return;
      if (hit(k === 'h', () => ideFindOpen(true))) return;
      if (hit(k === '`', () => togglePanel('terminal'))) return;
      if (hit(k === 'tab', () => { if (P.tabs.length > 1) openTab(P.tabs[(P.tabs.indexOf(P.open) + 1) % P.tabs.length]); })) return;
    } else if (e.altKey) {
      if (hit(k === 'z', () => toggleWrap())) return;
    }
    e.stopPropagation();   // không lọt shell shortcuts
  };
  // ═══ MENU BAR THẬT (File / Edit / Selection / View / Go / Run / Help) ═══
  // Mọi mục đều gọi đúng hàm đang chạy của IDE — không có mục chết.
  el.querySelectorAll('[data-idem]').forEach(mb => mb.onclick = e => {
    e.stopPropagation(); audio.click();
    const r = mb.getBoundingClientRect();
    const open = P.open;
    const M = {
      file: [
        { icon: 'file', label: 'New Text File', shortcut: 'Ctrl+N', action: () => newUntitled() },
        { icon: 'folderOpen', label: 'Open File\u2026', shortcut: 'Ctrl+P', action: () => openVsPalette(el, '') },
        { sep: true },
        { icon: 'check', label: 'Save', shortcut: 'Ctrl+S', disabled: !open, action: () => save() },
        { icon: 'copy', label: 'Save As\u2026', shortcut: 'Ctrl+Shift+S', disabled: !open, action: () => saveAs() },
        { sep: true },
        { icon: 'close', label: 'Close Editor', shortcut: 'Ctrl+W', disabled: !open, action: () => closeTab(open) },
      ],
      edit: [
        { icon: 'undo', label: 'Undo', shortcut: 'Ctrl+Z', disabled: !open,
          action: () => { cmView && CM && CM.undo(cmView); cmView && cmView.focus(); } },
        { icon: 'restore', label: 'Redo', shortcut: 'Ctrl+Y', disabled: !open,
          action: () => { cmView && CM && CM.redo(cmView); cmView && cmView.focus(); } },
        { sep: true },
        { icon: 'search', label: 'Find', shortcut: 'Ctrl+F', disabled: !open, action: () => ideFindOpen(false) },
        { icon: 'rename', label: 'Replace', shortcut: 'Ctrl+H', disabled: !open, action: () => ideFindOpen(true) },
      ],
      selection: [
        { icon: 'check', label: 'Select All', shortcut: 'Ctrl+A', disabled: !open, action: () => {
            if (!cmView) return;
            cmView.dispatch({ selection: { anchor: 0, head: cmView.state.doc.length } });
            cmView.focus();
          } },
        { icon: 'copy', label: 'Copy Line Down', disabled: !open, action: () => {
            if (!cmView) return;
            const st0 = cmView.state, line = st0.doc.lineAt(st0.selection.main.head);
            cmView.dispatch({ changes: { from: line.to, insert: '\n' + line.text } });
            cmView.focus();
          } },
      ],
      view: [
        { icon: 'search', label: 'Command Palette\u2026', shortcut: 'Ctrl+Shift+P', action: () => openVsPalette(el, '>') },
        { sep: true },
        { icon: 'copy', label: 'Explorer', shortcut: 'Ctrl+Shift+E', action: () => setActivity('explorer') },
        { icon: 'search', label: 'Search', shortcut: 'Ctrl+Shift+F', action: () => setActivity('search') },
        { icon: 'branch', label: 'Source Control', shortcut: 'Ctrl+Shift+G', action: () => setActivity('scm') },
        { sep: true },
        { icon: 'view', label: 'Toggle Sidebar', shortcut: 'Ctrl+B', check: ideSidebarOn, action: () => toggleSidebar() },
        { icon: 'terminal', label: 'Toggle Terminal', shortcut: 'Ctrl+`', check: idePanel === 'terminal', action: () => togglePanel('terminal') },
        { icon: 'close', label: 'Problems', shortcut: 'Ctrl+Shift+M', check: idePanel === 'problems', action: () => togglePanel('problems') },
        { sep: true },
        { icon: 'view', label: 'Word Wrap', shortcut: 'Alt+Z', check: ideWrap, action: () => toggleWrap() },
      ],
      go: [
        { icon: 'file', label: 'Go to File\u2026', shortcut: 'Ctrl+P', action: () => openVsPalette(el, '') },
        { icon: 'info', label: 'Go to Line/Column\u2026', shortcut: 'Ctrl+G', action: () => openVsPalette(el, ':') },
        { sep: true },
        ...(P.tabs.length > 1 ? [{ icon: 'chevR', label: 'Next Editor', shortcut: 'Ctrl+Tab',
          action: () => openTab(P.tabs[(P.tabs.indexOf(P.open) + 1) % P.tabs.length]) }] : []),
      ],
      run: [
        { icon: 'bug', label: 'Start Debugging', shortcut: 'F5', action: () => { setActivity('run'); togglePanel('output'); } },
        { icon: 'play', label: 'Run Without Debugging', disabled: !open, action: () => {
            togglePanel('terminal');
            ideOut(`Running ${idePathName(open)}\u2026`);
          } },
      ],
      help: [
        { icon: 'info', label: 'Welcome', action: () => newUntitled() },
        { icon: 'book', label: 'Keyboard Shortcuts Reference', action: () => openVsPalette(el, '>') },
        { sep: true },
        { label: 'Version 1.94.0 (simulated)', disabled: true },
      ],
    };
    showCtxMenu(r.left, r.bottom + 2, M[mb.dataset.idem] || []);
  });
  el.querySelector('#ideGear').onclick = e => {
    const r = e.currentTarget.getBoundingClientRect();
    showCtxMenu(r.right + 4, r.top - 8, [
      { icon: 'search', label: 'Command Palette...', shortcut: 'Ctrl+Shift+P', action: () => openVsPalette(el, '>') },
      { sep: true },
      { label: 'Color Theme: Dark Modern (current)', check: true, action: () => {} },
    ]);
  };
  el.querySelectorAll('[data-act]').forEach(x => x.onclick = () => { audio.click(); setActivity(x.dataset.act); });

  // ─────────── initial mount ───────────
  if (P.open && ideBuffers[P.open] === undefined) ideBuffers[P.open] = ideDiskText(P.open) ?? '';
  mountEditorState();
  refreshAll();
}
// Route window focus to the control that handles keyboard input.
function appKeyBridge(body, getTarget) {
  body.onfocus = () => getTarget()?.focus({ preventScroll: true });
  if (document.activeElement === body ||
      (document.activeElement === document.body && focusedWinId === winIdOfEl(body))) body.onfocus();
}


﻿// ============================================================
// SETTINGS APP (ADR-12) + Clock/Time + Accessibility — extracted from taskbar section
// ============================================================
// ═══ ADR-12: SETTINGS REGISTRY — source of truth duy nhất cho sidebar +
// "Find a setting" + shell Search (shell Search đã đọc mảng này — chỉ thêm data) ═══
const SETTINGS_PAGES = [
  { id: 'system', icon: 'display', label: 'System', sub: 'Display, notifications, night light', keywords: ['night light', 'notifications', 'display', 'device'] },
  { id: 'sound', icon: 'volume', label: 'Sound', sub: 'Volume, output device', keywords: ['volume', 'audio', 'speaker', 'mute'] },
  { id: 'network', icon: 'wifi', label: 'Network & internet', sub: 'Ethernet, Wi-Fi status', keywords: ['wifi', 'ethernet', 'ip', 'internet'] },
  { id: 'personal', icon: 'personalize', label: 'Personalization', sub: 'Background, colors, themes', keywords: ['wallpaper', 'accent', 'background', 'transparency', 'color'] },
  { id: 'apps', icon: 'view', label: 'Apps', sub: 'Installed apps, default apps', keywords: ['installed', 'default apps', 'uninstall'] },
  { id: 'accounts', icon: 'user', label: 'Accounts', sub: 'Your info, sign-in', keywords: ['user', 'account', 'name'] },
  { id: 'storage', icon: 'drive', label: 'Storage', sub: 'Disk usage by folder, temporary files',
    keywords: ['storage', 'disk', 'space', 'free space', 'drive', 'cleanup', 'temporary', 'size'] },
  { id: 'about', icon: 'info', label: 'About', sub: 'Device name, Windows specs', keywords: ['version', 'rename pc', 'specs', 'build'] },
  // ADR-37: thêm DATA vào registry (ADR-12 thiết kế để đọc) — Search/sidebar tự có, không sửa logic
  { id: 'printers', icon: 'file', label: 'Printers & scanners', sub: 'Printers, print queue, defaults',
    keywords: ['printer', 'print', 'scanner', 'queue', 'spooler', 'pdf', 'default printer'] },
  // ADR-58: mặt điều khiển cho ADR-30 (Clock & Time Service) — service đã có sẵn, trước đây
  // KHÔNG có UI nào đổi được format24/locale/timezone (đo được: 'clockState' chưa từng ghi).
  // ADR-59: Accessibility — mục thứ 10 của Settings (Win11 có "Accessibility")
  { id: 'access', icon: 'user', label: 'Accessibility', sub: 'Text size, contrast, pointer, motion',
    keywords: ['accessibility', 'ease of access', 'text size', 'larger text', 'contrast',
      'high contrast', 'pointer', 'cursor', 'mouse pointer', 'focus', 'motion', 'animation'] },
  { id: 'time', icon: 'clock', label: 'Time & language', sub: 'Date, time, time zone, region format',
    keywords: ['time', 'date', 'clock', 'timezone', 'time zone', '24-hour', '24 hour', 'region',
      'locale', 'language', 'format', 'calendar', 'am pm'] },
];
// ═══════════════ ADR-58: TIME & LANGUAGE (mặt UI của ADR-30) ═══════════════
// ADR-30 là SOURCE OF TRUTH duy nhất; trang này CHỈ đọc clockGet() và ghi clockSet().
// Không có state riêng, không có formatter thứ hai — mọi surface thời gian tự cập nhật
// qua clockNotify() sẵn có.
const TZ_LIST = [
  { id: 'local', label: 'Local system time', off: null },
  { id: 'UTC-08:00', label: '(UTC-08:00) Pacific Time (US & Canada)', off: -480 },
  { id: 'UTC-05:00', label: '(UTC-05:00) Eastern Time (US & Canada)', off: -300 },
  { id: 'UTC+00:00', label: '(UTC+00:00) Coordinated Universal Time', off: 0 },
  { id: 'UTC+01:00', label: '(UTC+01:00) Amsterdam, Berlin, Paris', off: 60 },
  { id: 'UTC+07:00', label: '(UTC+07:00) Bangkok, Hanoi, Jakarta', off: 420 },
  { id: 'UTC+09:00', label: '(UTC+09:00) Osaka, Sapporo, Tokyo', off: 540 },
];
const LOCALE_LIST = [
  { id: '', label: 'System default' },
  { id: 'en-US', label: 'English (United States)' },
  { id: 'en-GB', label: 'English (United Kingdom)' },
  { id: 'vi-VN', label: 'Tiếng Việt (Việt Nam)' },
  { id: 'de-DE', label: 'Deutsch (Deutschland)' },
  { id: 'ja-JP', label: '日本語 (日本)' },
];
function tzOffsetOf(id) {
  const e = TZ_LIST.find(x => x.id === id);
  return e && e.off !== null ? e.off : null;
}
// ═══════════════ ADR-59: ACCESSIBILITY SERVICE ═══════════════
// Cùng khuôn với ADR-12 `applySettingsToggles`: state persist MỘT khoá + MỘT effect provider
// bật/tắt class trên #screenEl. Không app nào tự vẽ lại — CSS lo phần hiển thị.
// textScale dùng cơ chế ĐO ĐƯỢC ở pre-check (biến CSS `--tscale`), KHÔNG dùng `zoom`
// (phá hình học màn hình) và KHÔNG dựa vào font-size gốc (238 chỗ px tuyệt đối bỏ qua nó).





// Độ sáng màn hình — lọc CSS trên #screenEl (không đụng canvas 3D bên ngoài khung máy).


// ═══════════════ ADR-22: SEARCH SERVICE ═══════════════
// Provider registry + ranking engine — SOURCE OF TRUTH duy nhất cho mọi search surface
// (taskbar/Start→search qua searchQuery; Settings Find qua searchSettingsPages;
// Explorer folder-search qua searchFsWalk). Provider chỉ ĐỌC registry nguồn.
// ── ranking engine duy nhất: exact 100 · prefix 80 · word-start 60 · substring 40 (q≥2)

// ── CỬA DUYỆT CÂY DUY NHẤT (taskbar file/folder provider + Explorer search dùng chung)
// test(f, dir) → truthy = nhận; trả [{...f, __dir}] theo thứ tự duyệt; skip virtual/sys.

// ── settings provider (Settings "Find a setting" dùng CÙNG hàm — một bộ luật match)

// ═══ ADR-56: CONTENT SEARCH — tìm theo NỘI DUNG file, không chỉ tên ═══
// Một cửa khớp DUY NHẤT cho mọi surface (taskbar Search · Explorer folder-search).
// Chỉ đọc file văn bản; bỏ qua ảnh/nhị phân (dataURL) để không quét chuỗi base64 vô nghĩa.
      // không quét file khổng lồ

// trả {line, col, text} của lần khớp ĐẦU TIÊN, hoặc null

// đếm tổng số lần khớp (Explorer hiển thị, và để xếp hạng)

// ── query parser: tiền tố Win11 "apps: / settings: / documents: / files: / folders: / web:"
   // ADR-56

// ── provider registry: mỗi provider ĐỌC nguồn của nó, trả [{score, item}] — không copy dữ liệu
   // ADR-56

// ── searchQuery: parse → providers → rank → cap per-kind → best-match-first + sections

// ── collectSearchResults GIỮ TÊN (call-site renderSearch) — ruột qua service




   // PASS3 P7: chế độ All apps
   // ADR-10: Recommended "More" state — reset mỗi lần mở
// ADR-10: ĐƯỜNG MỞ/ĐÓNG DUY NHẤT của Start — view reset về Pinned khi mở (Win11)
function toggleStartMenu() {
  if (!startOpen) { startAllApps = false; startRecExpanded = false; }
  startOpen = !startOpen; searchOpen = false;
  renderShell();
  if (startOpen) startMenu.querySelector('#smSearch')?.focus({ preventScroll: true });
  else document.getElementById('tbStart').focus({ preventScroll: true });
}
// Ctrl+Esc = mở Start (Windows legacy shortcut).
// ADR-31: qua registry, scope 'shell'. Trước đây đăng ký CAPTURE nên chạy trước
// context menu/modal → mở Start sau lưng menu đang mở (bug 3). Giờ scope thấp hơn
// menu/modal/lock nên bị chặn đúng như Windows; system:true để vẫn chạy trong textbox.
shortcutRegister({
  id: 'shell.startCtrlEsc', scope: 'shell', key: 'Ctrl+Escape', system: true,
  run: () => toggleStartMenu(),
});
// ADR-10: chuyển Start → Search mode (dùng cơ chế sẵn có của shell, như tbSearch onclick)
function startToSearch(q) {
  startOpen = false; searchOpen = true; searchQ = q || ''; searchSelIdx = 0;
  renderShell();
}
function renderStartMenu() {
  // P7: pinned order PERSIST + kéo sắp xếp lại được
  const pinnedOrder = uiGet('startPinned', START_PIN_DEFAULT).filter(id => APPS[id] && appInstalled(id));
  // ADR-10: label = TÊN ĐẦY ĐỦ từ registry (Win11) — CSS ellipsis lo phần tràn
  const pin = (id) => `<button class="sm-app" data-l="${id}" draggable="true" title="${escT(APPS[id].name)}">
    <span class="i">${appIcon(id, 30)}</span><span class="sm-app-nm">${esc(APPS[id].name)}</span></button>`;
  // ═══ ALL APPS — danh sách A-Z có section chữ cái (Win11) ═══
  if (startAllApps) {
    const sorted = Object.entries(APPS).filter(([id]) => appInstalled(id)).sort((a, b) => a[1].name.localeCompare(b[1].name));
    const sections = new Map();
    for (const [id, a] of sorted) {
      const L = a.name[0].toUpperCase();
      if (!sections.has(L)) sections.set(L, []);
      sections.get(L).push([id, a]);
    }
    startMenu.innerHTML = `
      <div style="display:flex;align-items:center;margin-bottom:10px">
        <b style="font-size:13px">All apps</b>
        <button class="sm-back" id="smBack">${fi('chevL', 11)} Back</button>
      </div>
      <div class="sm-alllist">
        ${[...sections.entries()].map(([L, apps]) => `
          <div class="sm-letter">${L}</div>
          ${apps.map(([id, a]) => `
            <button class="sm-allitem" data-l="${id}">${appIcon(id, 22)}<span>${a.name}</span></button>`).join('')}`).join('')}
      </div>
      <div class="sm-footer">
        <div class="sm-user"><div class="av">U</div> user</div>
        <button id="smPower" title="Power">${fi('power', 16)}</button>
      </div>`;
    startMenu.querySelector('#smBack').onclick = () => { startAllApps = false; renderStartMenu(); };
    startMenu.querySelectorAll('[data-l]').forEach(b => {
      b.onclick = () => { startAllApps = false; launch(b.dataset.l); };
      // right-click app trong All apps: Pin/Unpin
      b.oncontextmenu = e => {
        e.preventDefault(); e.stopPropagation();
        const id = b.dataset.l;
        const pinned = pinnedOrder.includes(id);
        showCtxMenu(e.clientX, e.clientY, [
          { icon: 'link', label: pinned ? 'Unpin from Start' : 'Pin to Start', action: () => {
              const next = pinned ? pinnedOrder.filter(x => x !== id) : [...pinnedOrder, id];
              uiSet('startPinned', next); renderStartMenu();
            } },
          { icon: 'link', label: 'Pin to taskbar', action: () => {
              const tp = uiGet('tbPinned', TB_PIN_DEFAULT);
              if (!tp.includes(id)) uiSet('tbPinned', [...tp, id]);
              renderShell();
            } },
          { sep: true },
          { icon: 'delete', label: 'Uninstall', action: () => { startOpen = false; renderShell(); appUninstall(id); } },
        ]);
      };
    });
    wireStartPower();
    wireStartKeyboard();
    return;
  }
  // P7: Recommended = RECENT FILES THẬT (track qua uiState 'recentFiles').
  // Máy mới chưa mở file nào: Windows vẫn liệt kê tài liệu sẵn có trong hồ sơ thay vì
  // để trống một dòng chữ xám — lấy thẳng từ fs, mới nhất trước.
  let recentAll = uiGet('recentFiles', []).filter(r =>
    fsList(store.get().fs, r.dir).some(x => x.type !== 'folder' && x.name === r.name));
  if (!recentAll.length) {
    recentAll = ['Documents', 'Pictures', 'Downloads', 'Desktop']
      .flatMap(d0 => (fsList(store.get().fs, d0) || [])
        .filter(f => f.type !== 'folder' && !f.shortcut)
        .map(f => ({ name: f.name, dir: d0, t: fileMTime(f) })))
      .sort((a, b) => b.t - a.t)
      .slice(0, 10);
  }
  const recent = recentAll.slice(0, startRecExpanded ? 10 : 4);
  const relTime = t => clockRelative(t, 'ago-short');   // ADR-30
  startMenu.innerHTML = `
    <input id="smSearch" aria-label="Search for apps, settings, and documents" placeholder="Search for apps, settings, and documents">
    <div class="sm-label" style="display:flex;align-items:center">Pinned
      <button class="sm-back" id="smAllApps" style="margin-left:auto">All apps ${fi('chevR', 10)}</button></div>
    <div class="sm-grid">${pinnedOrder.filter(id => APPS[id]).map(pin).join('')}</div>
    <div class="sm-label" style="display:flex;align-items:center">Recommended
      ${recentAll.length > 4 ? `<button class="sm-back" id="smRecMore" style="margin-left:auto">${startRecExpanded ? 'Less ' + fi('chevU', 10) : 'More ' + fi('chevR', 10)}</button>` : ''}</div>
    <div class="sm-rec">
      ${recent.length ? recent.map(r => `
        <button class="sm-recitem" data-np="${escT(r.name)}" data-npdir="${escT(r.dir)}">${ffile(r.name, 20)}
          <span>${esc(r.name)}<small>${relTime(r.t)}</small></span></button>`).join('')
      : '<p class="sm-empty">Recently opened files will show up here.</p>'}
    </div>
    <div class="sm-footer">
      <button class="sm-user" id="smUser"><div class="av">U</div> user</button>
      <button id="smPower" title="Power">${fi('power', 16)}</button>
    </div>`;
  // ADR-10: SEARCH ENTRY — click/gõ vào box → chuyển Search mode (cơ chế shell sẵn có)
  const smS = startMenu.querySelector('#smSearch');
  smS.onclick = () => startToSearch('');
  smS.oninput = e => { if (!e.isComposing) startToSearch(smS.value); };
  smS.oncompositionend = () => startToSearch(smS.value);
  smS.onkeydown = e => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); dismissStartSurface(); document.getElementById('tbStart').focus(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); startMenu.querySelector('.sm-app')?.focus(); return; }
  };
  // ADR-10: Recommended More/Less
  const recMore = startMenu.querySelector('#smRecMore');
  if (recMore) recMore.onclick = () => { startRecExpanded = !startRecExpanded; renderStartMenu(); };
  // ADR-10: ACCOUNT MENU (.sm-user hết dead) — chỉ mục THẬT, còn lại disabled có chủ đích
  startMenu.querySelector('#smUser').onclick = e => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    showCtxMenu(r.left, r.top - 8, [
      { icon: 'gear', label: 'Change account settings', action: () => { startOpen = false; launch('settings'); } },
      { icon: 'lock', label: 'Lock', shortcut: 'Win+L', action: () => { startOpen = false; renderShell(); powerLock(); } },   // ADR-29
      { icon: 'user', label: 'Sign out', action: async () => {
          startOpen = false; renderShell();
          const ok = await w11Dialog({ title: 'Sign out', icon: 'power',
            body: 'Signing out closes all your apps. Do you want to continue?',
            buttons: [{ label: 'Sign out', primary: true, value: 'yes' }, { label: 'Cancel', value: 'no' }] });
          if (ok !== 'yes') return;
          [...windows.keys()].forEach(k => closeWin(k));
          setTimeout(() => powerLock(), 260);
        } },
    ]);
  };
  startMenu.querySelector('#smAllApps').onclick = () => { startAllApps = true; renderStartMenu(); };
  startMenu.querySelectorAll('[data-l]').forEach(b => {
    b.onclick = () => launch(b.dataset.l);
    // right-click pinned: Unpin from Start / App settings (Win11)
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const id = b.dataset.l;
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'link', label: 'Unpin from Start', action: () => {
            uiSet('startPinned', pinnedOrder.filter(x => x !== id)); renderStartMenu();
          } },
        { icon: 'gear', label: 'App settings', action: () => { startOpen = false; settingsGoto('apps'); } },
        { sep: true },
        { icon: 'delete', label: 'Uninstall', action: () => appUninstall(id) },
      ]);
    };
    // drag reorder pinned (Win11)
    b.ondragstart = e => e.dataTransfer.setData('text/x-pin', b.dataset.l);
    b.ondragover = e => { if (e.dataTransfer.types.includes('text/x-pin')) { e.preventDefault(); b.classList.add('pin-over'); } };
    b.ondragleave = () => b.classList.remove('pin-over');
    b.ondrop = e => {
      e.preventDefault(); b.classList.remove('pin-over');
      const src = e.dataTransfer.getData('text/x-pin');
      if (!src || src === b.dataset.l) return;
      const order = pinnedOrder.filter(x => x !== src);
      order.splice(order.indexOf(b.dataset.l), 0, src);
      uiSet('startPinned', order);
      renderStartMenu();
    };
  });
  // ADR-9: Recommended đi qua openEntry → ĐÚNG association (ảnh mở Photos, không ép Notepad)
  startMenu.querySelectorAll('[data-np]').forEach(b => {
    const dir = b.dataset.npdir || 'Documents';
    const openIt = () => {
      const f = fsList(store.get().fs, dir).find(x => x.type !== 'folder' && x.name === b.dataset.np);
      if (f) { startOpen = false; renderShell(); openEntry(f, dir); }
    };
    b.onclick = openIt;
    // ADR-10: Recommended CTX MENU (Win11: Open / Open file location / Remove from list)
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'open', label: 'Open', action: openIt },
        { icon: 'folder', label: 'Open file location', action: () => {
            startOpen = false; renderShell(); navTo(dir); launch('files');
          } },
        { sep: true },
        { icon: 'close', label: 'Remove from list', action: () => {
            uiSet('recentFiles', uiGet('recentFiles', []).filter(r => !(r.name === b.dataset.np && r.dir === dir)));
            renderStartMenu();
          } },
      ]);
    };
  });
  wireStartPower();
  wireStartKeyboard();
}
// ═══ ADR-10: KEYBOARD MODEL — roving focus arrows + type-to-search (element-level) ═══
function wireStartKeyboard() {
  startMenu.onkeydown = e => {
    const t = e.target;
    if (t instanceof HTMLInputElement) return;   // search box tự xử lý
    // type-to-search: printable char → Search mode với query = char (Win11)
    if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault(); e.stopPropagation();
      startToSearch(e.key);
      return;
    }
    if (!e.key.startsWith('Arrow')) return;
    // roving focus: gom các phần tử focusable theo thứ tự DOM
    const items = [...startMenu.querySelectorAll('.sm-app, .sm-allitem, .sm-recitem, .sm-back, #smUser, #smPower, #smSearch, #smBack')]
      .filter(x => x.offsetParent);
    if (!items.length) return;
    e.preventDefault(); e.stopPropagation();
    const cur = items.indexOf(document.activeElement);
    let nx = cur;
    const isPin = document.activeElement?.classList?.contains('sm-app');
    const grid = startMenu.querySelector('.sm-grid');
    const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1;
    if (e.key === 'ArrowRight') nx = cur < 0 ? 0 : Math.min(items.length - 1, cur + 1);
    else if (e.key === 'ArrowLeft') nx = cur < 0 ? 0 : Math.max(0, cur - 1);
    else if (e.key === 'ArrowDown') nx = cur < 0 ? 0 : Math.min(items.length - 1, cur + (isPin ? cols : 1));
    else if (e.key === 'ArrowUp') nx = cur < 0 ? 0 : Math.max(0, cur - (isPin ? cols : 1));
    items[nx]?.focus();
  };
}


// ═══ PUBLIC API ═══
export { isOpen, open, close, escapeOwned };
