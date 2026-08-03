// ============================================================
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
let edgeURL = '', edgePage = 'ntp';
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

export function isOpen() { return visible; }
// ADR-31 bug 12: app.js hỏi trước khi coi Esc là "rời màn hình".
// true = Windows đang sở hữu Esc (popup/menu/modal/lock/cửa sổ đang focus).
export function escapeOwned() {
  if (!visible) return false;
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

export function open() {
  const d = store.derived();
  if (d.screen !== 'DESKTOP') return false;
  hydrateShellState();          // P10: khôi phục trạng thái shell đã lưu
  visible = true;
  overlay.classList.remove('hidden');
  document.body.classList.add('in-windows');   // ẩn chrome phòng 3D (hints/HUD tiếng Việt)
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
  renderShell();
  powerLockRestore();           // ADR-29: boot vào lock screen nếu phiên trước đang khóa
  return true;
}
// ═══ WM LIFECYCLE BUG FIX: close() = LEAVE SESSION (rời màn hình trong game 3D,
// tương đương bước khỏi máy/khóa màn hình Windows) — app PHẢI TIẾP TỤC CHẠY.
// Trước đây close() windows.clear() → VS Code biến mất khỏi Taskbar + Task Manager
// sau khi rời màn hình. Destroy giờ CHỈ ở 2 nơi hợp lệ: closeWin(id) (user đóng
// từng app) và destroyAllWindows() (PC power-off / reset phòng).
export function close() {
  visible = false; startOpen = false; searchOpen = false;
  inputReleaseAll('session-leave');       // ADR-31: không mang phím/capture ra ngoài
  hideSnapFlyout(); hideTbPreview(); closeCtxMenu(); closeCalFlyout(); closeQuickSettings(); closeClipHistory();
  overlay.classList.add('hidden');   // windows GIỮ NGUYÊN trong Map + DOM (ẩn theo overlay)
  document.body.classList.remove('in-windows');   // trả lại chrome của căn phòng
}
// nơi DUY NHẤT được hủy hàng loạt — chỉ khi máy thật sự tắt
function destroyAllWindows() {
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
  if (d0.screen !== 'DESKTOP' && (windows.size || dialogCancels.size || document.querySelector('.w11dlg-wrap, .props-dlg, .w11ctx, .clip-flyout, .qs-flyout, .cal-flyout, .alttab-wrap, .taskview'))) {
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
  renderShell();
  // live-refresh open reactive apps
  ['files', 'taskmgr', 'settings', 'photos', 'code'].forEach(id => {
    const w = windows.get(id);
    if (w && !w.minimized) renderAppBody(id, w.el.querySelector('.app-body'));
  });
});

// ═══════════════ ADR-30: CLOCK & TIME SERVICE ═══════════════
