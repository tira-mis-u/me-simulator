// ============================================================
// DESKTOP UI — Windows 11 shell with a real window manager:
// multiple concurrent windows, drag, z-order, minimize/maximize.
// Apps: Edge (real web via iframe), Explorer, Terminal, Notepad,
// Calculator, Photos, Settings, Task Manager.
// ============================================================
import { store, uiGet, uiSet, fsResolve, fsList, fsParent, fsCanon, fsIsVirtual, fsWritable, fsDisplayPath, driveInfo } from '../core/state.js';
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
let _selPersistT = null;
function persistDeskSel() {
  clearTimeout(_selPersistT);
  _selPersistT = setTimeout(() => uiSet('deskSelection', [...deskSelection]), 300);
}
let deskKeyHandler = null;   // gán trong renderShell, listener đăng ký 1 lần bên dưới
let deskTypeHandler = null;  // incremental type-select
let _typeSelBuf = '', _typeSelLast = 0;
addEventListener('keydown', e => {
  if (!visible) return;
  if (deskKeyHandler) deskKeyHandler(e);
  if (deskTypeHandler) deskTypeHandler(e);
});
let startOpen = false;
let searchOpen = false;
let searchQ = '';
let zTop = 10;

// ---- window manager state: id → { el, minimized, maximized } ----
const windows = new Map();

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
             exe: 'msedge', keywords: ['browser', 'web', 'internet'] },
  files:   { name: 'File Explorer', deskLabel: 'Explorer', icon: 'folderOpen', geo: { w: 860, h: 560 },
             exe: 'explorer', keywords: ['folder', 'files'],
             jumpList: () => uiGet('recentDirs', []).slice(0, 5).map(d2 => ({
               icon: 'folder', label: d2.split('/').pop() || d2, action: () => { navTo(d2); launch('files'); } })) },
  terminal:{ name: 'Terminal', icon: 'terminal', dark: true, geo: { w: 740, h: 420 },
             exe: 'WindowsTerminal', keywords: ['powershell', 'cmd', 'console', 'shell'],
             jumpList: () => termHist.slice(-5).reverse().map(c => ({
               icon: 'terminal', label: esc(c), action: () => {
                 launch('terminal');
                 setTimeout(() => { const inp = document.querySelector('#wtIn'); if (inp) { inp.value = c; inp.focus(); } }, 300);
               } })) },
  notepad: { name: 'Notepad', icon: 'notepad', geo: { w: 620, h: 460 },
             exe: 'notepad', keywords: ['text', 'editor'],
             exts: ['txt', 'log', 'ini'],
             openWithTest: () => true,
             openFile: (f, dir) => npOpenExternal(dir, f.name),   // ADR-14 seam (mirror ADR-8)
             jumpList: () => uiGet('recentFiles', []).slice(0, 5).map(r => ({
               icon: 'file', label: esc(r.name), action: () => {
                 const ff = fsList(store.get().fs, r.dir).find(x => x.type !== 'folder' && x.name === r.name);
                 if (ff) openEntry(ff, r.dir);
               } })) },
  paint:   { name: 'Paint', icon: 'paint', geo: { w: 820, h: 580 },
             exe: 'mspaint', keywords: ['draw', 'image'] },
  code:    { name: 'VS Code', assocName: 'Visual Studio Code', icon: 'code', dark: true, geo: { w: 900, h: 600 },
             exe: 'Code', keywords: ['editor', 'ide', 'develop', 'visual studio'],
             exts: ['js', 'ts', 'jsx', 'tsx', 'json', 'html', 'css', 'py', 'md', 'c', 'cpp', 'h',
                    'java', 'rs', 'go', 'sh', 'xml', 'yml', 'yaml', 'sql'],
             openWithTest: () => true,
             openFile: (f, dir) => ideOpenExternal(dir + '/' + f.name),
             jumpList: () => ideTabs.filter(f => !f.startsWith('untitled:')).slice(0, 5).map(f => ({
               icon: 'file', label: esc(idePathName(f)), action: () => ideOpenExternal(f) })) },
  calc:    { name: 'Calculator', icon: 'calc', geo: { w: 330, h: 510 },
             exe: 'CalculatorApp', keywords: ['math'] },
  photos:  { name: 'Photos', icon: 'photos', geo: { w: 780, h: 540 },
             exe: 'Photos', keywords: ['image', 'picture', 'gallery'],
             exts: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'],
             openWithTest: name => /\.(png|jpe?g|gif|bmp|webp)$/i.test(name),
             openFile: (f, dir) => phOpenExternal(dir, f.name) },   // ADR-16 seam (mirror ADR-8/14)
  settings:{ name: 'Settings', icon: 'settings', geo: { w: 860, h: 560 },
             exe: 'SystemSettings', keywords: ['control panel', 'preferences'] },
  taskmgr: { name: 'Task Manager', icon: 'taskmgr', geo: { w: 780, h: 540 },
             exe: 'Taskmgr', keywords: ['process', 'performance', 'cpu'] },
};
// defaults pins — cạnh registry, KHÔNG lặp inline ở call-site (ADR-9)
const TB_PIN_DEFAULT = ['edge', 'files', 'terminal', 'paint', 'code', 'calc', 'taskmgr'];
const START_PIN_DEFAULT = ['edge', 'files', 'terminal', 'notepad', 'paint', 'code', 'calc', 'photos', 'settings', 'taskmgr'];
const appIcon = (id, size, variant) => fc(APPS[id].icon, size, variant);
const appAssocName = id => APPS[id].assocName || APPS[id].name;
// registry: ext → app id là default handler
function appForExt(ext) {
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
    const done = v => { wrap.classList.remove('open'); setTimeout(() => wrap.remove(), 140); resolve(v); };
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
    addEventListener('keydown', function esc0(e) {
      if (e.key === 'Escape') { removeEventListener('keydown', esc0); done(null); }
    });
  });
}

// per-app UI state — PERSISTED qua IndexedDB (P10): reload trang giữ nguyên
let filesDir = 'Home', filesSel = null;   // ADR-6: Explorer mặc định mở Home (Win11)
let filesSelSet = new Set();      // MULTI-SELECT (Ctrl/Shift như Explorer thật)
let filesSort = { by: 'name', asc: true };
let filesView = 'details';        // 'details' | 'medium' | 'large' | 'tiles'
let filesFilter = 'all';          // ADR-6: 'all' | 'folders' | 'documents' | 'images' (không persist — như Windows)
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
let undoStack = [];               // P6: Undo Ctrl+Z — [{type:'delete'|'rename'|'paste-cut', ...}]
function pushUndo(op) { undoStack.push(op); if (undoStack.length > 30) undoStack.shift(); }
function doUndo() {
  const op = undoStack.pop();
  if (!op) return;
  audio.click();
  store.set(st => {
    if (op.type === 'delete') {
      // ADR-20: định danh theo rbId; origin mất/trùng tên ở đích → item GIỮ trong bin (không push mù)
      const tc = st.fs.Trash.children;
      const entries = op.rbIds ? op.rbIds.map((id, k) => ({ id, ...op.items[k] }))
        : (op.items || op.names.map(nm => ({ name: nm, dir: op.dir })));
      for (const en of entries) {
        const i = en.id ? tc.findIndex(x => x.rbId === en.id) : tc.findIndex(x => x.name === en.name);
        if (i < 0) continue;
        const destNode = fsResolve(st.fs, en.dir);
        if (!destNode || destNode.children.some(x => x.name === tc[i].name)) continue;
        const [raw] = tc.splice(i, 1);
        const item = { ...raw }; delete item.rbId; delete item.origin; delete item.delTime;
        destNode.children.push(item);
      }
    } else if (op.type === 'paste' || op.type === 'new') {
      // ADR-7: Undo Copy/New = xóa hẳn item vừa tạo (Windows không đưa vào Recycle Bin)
      withDir(st, op.dir, ch => {
        for (const nm of (op.names || [op.name])) {
          const i = ch.findIndex(x => x.name === nm);
          if (i >= 0) ch.splice(i, 1);
        }
      });
    } else if (op.type === 'rename') {
      withDir(st, op.dir, ch => { const f = ch.find(x => x.name === op.to); if (f && !ch.some(x => x.name === op.from)) f.name = op.from; });
    } else if (op.type === 'deskmove') {
      // ISSUE-1: undo MỘT op nhóm — trả mọi icon về vị trí cũ (positions map)
      const pm = uiGet('deskIconPos', {});
      for (const [id, pos] of Object.entries(op.positions)) {
        if (pos) pm[id] = pos; else delete pm[id];
      }
      uiSet('deskIconPos', pm);
    } else if (op.type === 'move') {
      // đảo move drag-drop
      const dst = fsResolve(st.fs, op.toDir);
      for (const nm of op.names) {
        const i = dst.children.findIndex(x => x.name === nm);
        if (i >= 0) { const [item] = dst.children.splice(i, 1); withDir(st, op.fromDir, ch => ch.push(item)); }
      }
    }
  });
  refreshFilesWin(); renderShell();
}
// P3: NAVIGATION HISTORY thật (Back/Forward/Up như Explorer)
let navBack = [], navFwd = [];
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
  persistShell();
}
let notepadFile = null;
let edgeURL = '', edgePage = 'ntp';
let termLog = ['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', ''];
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
  applySettingsToggles();       // P7: transparency/animations theo settings đã lưu
  applyPersonalization();       // PASS3 P8: wallpaper + accent đã lưu
  subscribeToasts();            // FINAL: toast notifications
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
  hideSnapFlyout(); hideTbPreview(); closeCtxMenu(); closeCalFlyout(); closeQuickSettings(); closeClipHistory();
  overlay.classList.add('hidden');   // windows GIỮ NGUYÊN trong Map + DOM (ẩn theo overlay)
}
// nơi DUY NHẤT được hủy hàng loạt — chỉ khi máy thật sự tắt
function destroyAllWindows() {
  windows.forEach(w => w.el.remove());
  windows.clear();
  procReset();             // ADR-25: power-off/crash = mọi process chết, PID cấp lại khi boot
  focusedWinId = null;
}
document.getElementById('deskClose').onclick = close;

// PC tắt/mất điện (screen rời DESKTOP) → app chết THẬT (destroy) — khác với close() = rời màn hình.
// Listener này chạy cả khi overlay đang đóng (visible=false) vì OS vẫn "chạy ngầm" trong game.
store.subscribe(() => {
  const d0 = store.derived();
  // ADR-29: sleep = màn tối nhưng session SỐNG trong RAM (Windows) — không destroy
  if (store.get().pc.sleeping) return;
  if (d0.screen !== 'DESKTOP' && windows.size) { destroyAllWindows(); if (visible) close(); }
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
  if (tc) tc.innerHTML = clockTime() + '<br>' + clockDateStr();
  refreshFilesWin();   // ADR-30: format đổi → Explorer Modified re-render (surface thời gian sống)
  clockSubs.forEach(f => { try { f(clockNow()); } catch {} });
}
function clockSubscribe(fn) { clockSubs.add(fn); return () => clockSubs.delete(fn); }
// formatter DUY NHẤT — tôn trọng format24 (null = theo locale, như Windows default)
function clockFormat(t, kind = 'time') {
  clockHydrate();
  const d = new Date(t ?? clockNow());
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
function openAltTab() {
  altTabList = [...windows.entries()].filter(([, w]) => true).map(([id]) => id);
  if (altTabList.length < 1) return;
  const wrap = document.createElement('div');
  wrap.className = 'alttab-wrap';
  wrap.innerHTML = `<div class="alttab">${altTabList.map((id, i) => {
    const rec = windows.get(id);
    const wr = rec.el.getBoundingClientRect();
    return `<div class="alttab-card ${i === altTabIdx ? 'sel' : ''}" data-ati="${i}">
      <div class="alttab-thumb" data-thumb="${id}"></div>
      <div class="alttab-label">${appIcon(id, 14)} ${APPS[id].name}</div>
    </div>`;
  }).join('')}</div>`;
  document.getElementById('screenEl').appendChild(wrap);
  // thumbnail = DOM clone thật (như taskbar preview)
  wrap.querySelectorAll('[data-thumb]').forEach(t => {
    const rec = windows.get(t.dataset.thumb);
    const wr = rec.el.getBoundingClientRect();
    if (!rec.minimized && wr.width > 0) {
      const clone = rec.el.cloneNode(true);
      clone.classList.remove('inactive');
      clone.style.cssText = `position:absolute;left:0;top:0;width:${wr.width}px;height:${wr.height}px;`
        + `transform:scale(${Math.min(168 / wr.width, 94 / wr.height)});transform-origin:0 0;pointer-events:none;box-shadow:none;`;
      t.appendChild(clone);
    } else {
      t.innerHTML = `<div class="tbp-min">${appIcon(t.dataset.thumb, 28)}</div>`;
    }
  });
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
addEventListener('keydown', e => {
  if (!visible) return;
  if (e.altKey && e.key === 'Tab') {
    e.preventDefault();
    if (!altTabEl) { altTabIdx = windows.size > 1 ? 1 : 0; openAltTab(); }
    else altTabStep(e.shiftKey ? -1 : 1);
  }
  // Alt+F4: đóng cửa sổ focus (browser có thể nuốt — chấp nhận, thêm Ctrl+Alt+F4 fallback không cần vì F4 hiếm bị chặn trong page)
  if (e.altKey && e.key === 'F4') {
    e.preventDefault();
    if (focusedWinId) { audio.click(); closeWin(focusedWinId); }
  }
});
addEventListener('keyup', e => {
  if (e.key === 'Alt' && altTabEl) { e.preventDefault(); commitAltTab(); }
});

// ═══ PASS3 P3: SNAP ASSIST — sau khi snap 1 nửa, nửa còn lại hiện chooser ═══
let snapAssistEl = null;
function hideSnapAssist() {
  if (snapAssistEl) { snapAssistEl.remove(); snapAssistEl = null; }
}
function showSnapAssist(snappedId, zone) {
  hideSnapAssist();
  // chỉ trigger cho snap nửa trái/phải; cần ≥1 cửa sổ khác đang mở
  const others = [...windows.entries()].filter(([id, w]) => id !== snappedId && !w.minimized).map(([id]) => id);
  if (!others.length || zone.w !== .5 || zone.h !== 1) return;
  const wa = workArea();
  const otherX = zone.x === 0 ? wa.w / 2 : 0;
  const wrap = document.createElement('div');
  wrap.className = 'snap-assist';
  wrap.style.cssText = `left:${otherX}px;top:0;width:${wa.w / 2}px;height:${wa.h}px`;
  wrap.innerHTML = `<div class="sa-grid">${others.map(id => {
    const rec = windows.get(id);
    return `<div class="sa-card" data-said="${id}">
      <div class="sa-thumb" data-sathumb="${id}"></div>
      <div class="alttab-label">${appIcon(id, 14)} ${APPS[id].name}</div></div>`;
  }).join('')}</div>`;
  document.getElementById('screenEl').appendChild(wrap);
  wrap.querySelectorAll('[data-sathumb]').forEach(t => {
    const rec = windows.get(t.dataset.sathumb);
    const wr = rec.el.getBoundingClientRect();
    if (wr.width > 0) {
      const clone = rec.el.cloneNode(true);
      clone.classList.remove('inactive');
      clone.style.cssText = `position:absolute;left:0;top:0;width:${wr.width}px;height:${wr.height}px;`
        + `transform:scale(${Math.min(180 / wr.width, 104 / wr.height)});transform-origin:0 0;pointer-events:none;box-shadow:none;`;
      t.appendChild(clone);
    }
  });
  requestAnimationFrame(() => wrap.classList.add('open'));
  wrap.querySelectorAll('.sa-card').forEach(c => c.onclick = () => {
    const id = c.dataset.said;
    hideSnapAssist();
    snapWindowTo(windows.get(id), { x: otherX === 0 ? 0 : .5, y: 0, w: .5, h: 1 }, { assist: false });
    focusWin(id);
  });
  // click ngoài / Esc → bỏ qua (Windows behavior); guard target không phải Element
  const dismiss = e => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || !t.closest('.snap-assist')) { hideSnapAssist(); removeEventListener('pointerdown', dismiss, true); }
  };
  addEventListener('pointerdown', dismiss, true);
  snapAssistEl = wrap;
}

// ═══ P4: Win+Arrow (Meta+Arrow; OS thường nuốt phím Win nên hỗ trợ thêm
// Ctrl+Alt+Arrow làm fallback trong browser) — tác động cửa sổ đang focus ═══
let focusedWinId = null;
addEventListener('keydown', e => {
  if (!visible) return;
  const winKey = (e.metaKey || (e.ctrlKey && e.altKey));
  if (!winKey || !e.key.startsWith('Arrow')) return;
  const rec = focusedWinId && windows.get(focusedWinId);
  if (!rec || rec.minimized) return;
  e.preventDefault();
  const setMaxCls = on => {
    rec.maximized = on;
    rec.el.classList.toggle('max', on);
    const mb = rec.el.querySelector('[data-c="max"]');
    if (mb) { mb.innerHTML = on ? fi('restoreDown', 13) : fi('maximize', 13); }
  };
  if (e.key === 'ArrowUp') { setMaxCls(true); wsSave(focusedWinId); return; }   // ADR-26: keyboard persist như mouse
  if (e.key === 'ArrowDown') {
    if (rec.maximized) { setMaxCls(false); wsSave(focusedWinId); return; }
    minimizeWin(focusedWinId);          // ADR-3: lifecycle chung
    return;
  }
  setMaxCls(false);
  snapWindowTo(rec, e.key === 'ArrowLeft' ? { x: 0, y: 0, w: .5, h: 1 } : { x: .5, y: 0, w: .5, h: 1 });
  wsSave(focusedWinId);                 // ADR-26
});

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
function showTbPreview(anchor, id) {
  hideTbPreview();
  const w = windows.get(id);
  if (!w) return;
  const holder = document.createElement('div');
  holder.className = 'tb-preview';
  holder.innerHTML = `
    <div class="tbp-head">${appIcon(id, 14)}<span>${APPS[id].name}</span>
      <button class="tbp-x" title="Close">${fi('close', 11)}</button></div>
    <div class="tbp-thumb"></div>`;
  document.getElementById('screenEl').appendChild(holder);
  // thumbnail: clone DOM cửa sổ, scale vào khung 178×100
  const thumb = holder.querySelector('.tbp-thumb');
  const wr = w.el.getBoundingClientRect();
  if (!w.minimized && wr.width > 0) {
    const clone = w.el.cloneNode(true);
    clone.classList.remove('inactive');
    clone.style.cssText = `position:absolute;left:0;top:0;width:${wr.width}px;height:${wr.height}px;`
      + `transform:scale(${Math.min(178 / wr.width, 100 / wr.height)});transform-origin:0 0;`
      + 'pointer-events:none;margin:0;box-shadow:none;';
    thumb.appendChild(clone);
  } else {
    thumb.innerHTML = `<div class="tbp-min">${appIcon(id, 30)}</div>`;
  }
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
  holder.querySelector('.tbp-thumb').onclick = () => { restoreWin(id); hideTbPreview(); };
  holder.querySelector('.tbp-x').onclick = e => { e.stopPropagation(); closeWin(id); hideTbPreview(); };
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

// ============================================================
// NOTIFICATION CENTER (FINAL) — toast khi có notification mới (nếu Settings
// bật Notifications) + lịch sử trong panel gộp với Calendar (Win11 gộp 2 cái).
// Nguồn dữ liệu: store.notifications (causal system phòng đã ghi sẵn).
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
  'Wi-Fi': [{ label: 'Network settings', run: () => { settingsPage = 'network'; persistShell(); launch('settings'); } }],
  'PC': [{ label: 'Network settings', run: () => { settingsPage = 'network'; persistShell(); launch('settings'); } }],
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
];
function workArea() {
  const sb = document.getElementById('screenEl').getBoundingClientRect();
  return { w: sb.width, h: sb.height - 48 };   // trừ taskbar
}
function snapWindowTo(rec, zone, { assist = true } = {}) {
  const wa = workArea();
  const el = rec.el;
  rec.maximized = false;
  el.classList.remove('max');
  el.style.left = (zone.x * wa.w) + 'px';
  el.style.top = (zone.y * wa.h) + 'px';
  el.style.width = (zone.w * wa.w) + 'px';
  el.style.height = (zone.h * wa.h) + 'px';
  el.style.right = 'auto'; el.style.bottom = 'auto';
  el.classList.add('snapping');
  setTimeout(() => el.classList.remove('snapping'), 220);
  // PASS3: SNAP ASSIST — sau snap nửa màn, nửa kia hiện chooser
  if (assist) {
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
  fly.querySelectorAll('.snap-zone').forEach(zEl => {
    zEl.onclick = e => {
      e.stopPropagation();
      const zone = SNAP_LAYOUTS[+zEl.dataset.li][+zEl.dataset.zi];
      hideSnapFlyout();
      setMax(false);
      snapWindowTo(rec, zone);
      focusWin(id);
      wsSave(id);   // ADR-26: cửa ghi duy nhất
    };
  });
  snapFlyoutEl = fly;
}

// ═══════════════ ADR-26: WINDOW SESSION & RESTORE SERVICE ═══════════════
// winSession per-app {left,top,width,height,maximized} — persist 'winpos:'+id (key cũ GIỮ,
// field maximized additive; format cũ đọc null-safe). wsSave = CỬA GHI DUY NHẤT (5 input
// path cũ + keyboard snap bị sót + closeWin đều gọi đây). wsApply = hydrate khi tạo cửa sổ.
function wsSave(id) {
  const rec = windows.get(id);
  if (!rec) return;
  const el = rec.el;
  uiSet('winpos:' + id, {
    left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height,
    maximized: !!rec.maximized,
  });
}
function wsGet(id) { return uiGet('winpos:' + id, null); }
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
function launch(id) {
  audio.click();
  startOpen = false;
  // ADR-14: Notepad mặc định = Untitled (Notepad Win11 thật) — session hot-exit tự resume file cũ
  persistShell();          // P10: notepadFile/filesDir/settingsPage sống qua reload
  let w = windows.get(id);
  if (w) { restoreWin(id); return; }   // P0: một đường lifecycle duy nhất
  const el = document.createElement('div');
  el.className = 'app-window' + (APPS[id].dark ? ' dark' : '');
  // P10: khôi phục vị trí cửa sổ đã lưu; nếu chưa có thì cascade như Windows
  const savedPos = wsGet(id);   // ADR-26: đọc qua service
  const scr = document.getElementById('screenEl').getBoundingClientRect();
  if (savedPos) {
    wsApply(id, el, null);      // geometry; maximized áp sau khi setMax sẵn sàng (dưới)
  } else {
    // DEFAULT GEOMETRY riêng từng app (P2) — như Windows thật, cascade nhẹ
    const g = APPS[id].geo || { w: 800, h: 540 };
    const n = windows.size;
    const W = Math.min(g.w, scr.width - 40), H = Math.min(g.h, scr.height - 88);
    el.style.width = W + 'px'; el.style.height = H + 'px';
    el.style.left = Math.max(8, (scr.width - W) / 2 + n * 26) + 'px';
    el.style.top = Math.max(4, (scr.height - 48 - H) / 2 + n * 22) + 'px';
    el.style.right = 'auto'; el.style.bottom = 'auto';
  }
  el.innerHTML = `
    <div class="app-title">
      ${appIcon(id, 16)}<span>${APPS[id].name}</span>
      <div class="cap-btns">
        <button class="cap" data-c="min" title="Minimize">${fi('minimize', 15)}</button>
        <button class="cap" data-c="max" title="Maximize">${fi('maximize', 13)}</button>
        <button class="cap close" data-c="x" title="Close">${fi('close', 15)}</button>
      </div>
    </div>
    <div class="app-body"></div>`;
  el.classList.add('opening');
  setTimeout(() => el.classList.remove('opening'), 240);
  const rec = { el, minimized: false, maximized: false };
  windows.set(id, rec);
  procSpawn(id);           // ADR-25: process sinh tại cửa launch duy nhất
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
    el.classList.toggle('max', on);
    maxBtn.innerHTML = on ? fi('restoreDown', 13) : fi('maximize', 13);
    maxBtn.title = on ? 'Restore Down' : 'Maximize';
  };
  maxBtn.onclick = e => { e.stopPropagation(); audio.click(); hideSnapFlyout(); setMax(!rec.maximized); wsSave(id); };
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
  el.addEventListener('pointerdown', () => focusWin(id));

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
        wsSave(id);   // ADR-26
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
  });

  focusWin(id);
  renderAppBody(id, el.querySelector('.app-body'));
  renderShell();
}
// ═══ ADR-3: LIFECYCLE — minimize/restore/focus là các đường DUY NHẤT,
// mọi caller (cap button, taskbar, Win+↓, preview, jump list) dùng chung ═══
function minimizeWin(id) {
  const rec = windows.get(id);
  if (!rec || rec.minimized) return;
  rec.el.classList.add('minimizing');
  setTimeout(() => {
    rec.minimized = true;
    rec.el.style.display = 'none';
    rec.el.classList.remove('minimizing');
    if (focusedWinId === id) focusTopWindow();   // Windows: minimize → focus cửa sổ dưới
    renderShell();
  }, 180);
}
function restoreWin(id) {
  const rec = windows.get(id);
  if (!rec) return;
  if (rec.minimized) {
    rec.minimized = false;
    rec.el.style.display = 'flex';
    rec.el.classList.add('opening');
    setTimeout(() => rec.el.classList.remove('opening'), 240);
  }
  focusWin(id);
  renderShell();
}
function closeWin(id) {
  const rec = windows.get(id);
  if (!rec) return;
  wsSave(id);              // ADR-26: state cuối (kể cả maximized) sống qua close
  rec.el.classList.add('closing');
  setTimeout(() => {
    rec.el.remove(); windows.delete(id);
    procExit(id);          // ADR-25: process chết tại cửa close duy nhất
    if (focusedWinId === id) { focusedWinId = null; focusTopWindow(); }
    renderShell();
  }, 160);
}
// P2: click desktop → MỌI cửa sổ mất focus, desktop active (Windows shell focus rule)
function blurAllWindows() {
  focusedWinId = null;
  windows.forEach(rec => rec.el.classList.add('inactive'));
}
// focus cửa sổ visible có z cao nhất (sau minimize/close — Windows behavior)
function focusTopWindow() {
  let top = null, topZ = -1;
  windows.forEach((rec, id) => {
    if (rec.minimized) return;
    const z = +rec.el.style.zIndex || 0;
    if (z > topZ) { topZ = z; top = id; }
  });
  if (top) focusWin(top);
  else focusedWinId = null;
}
function focusWin(id) {
  const w = windows.get(id);
  if (!w) return;
  focusedWinId = id;           // P4: Win+Arrow biết cửa sổ nào đang focus
  w.el.style.zIndex = ++zTop;
  // P2: active/inactive — cửa sổ mất focus mờ titlebar + shadow nhỏ (Win11)
  windows.forEach((rec, k) => rec.el.classList.toggle('inactive', k !== id));
}
function renderAppBody(id, body) {
  const s = store.get(), d = store.derived();
  ({ edge: renderEdge, terminal: renderTerminal, files: renderFiles, notepad: renderNotepad,
     paint: renderPaint, code: renderCode,
     calc: renderCalc, photos: renderPhotos, settings: renderSettings, taskmgr: renderTaskmgr })[id](body, s, d);
}

// ============================================================
// SHELL (icons, taskbar, start menu)
// ============================================================
function renderShell() {
  const s = store.get(), d = store.derived();

  // ═══ DESKTOP = FILESYSTEM SURFACE THẬT (P3): app cố định + file từ fs.Desktop ═══
  const trashCount = dirList('Trash').length;
  const deskFiles = dirList('Desktop');
  // ═══ DESKTOP ICON GRID (P1 pass2): vị trí grid persist + kéo được ═══
  const iconDefs = [
    { id: 'app:trash', label: 'Recycle Bin', ico: fc(trashCount ? 'recycleFull' : 'recycleEmpty', 34, 'big'), l: 'files', dir: 'Trash' },
    // ADR-9: metadata từ registry — deskLabel/icon không khai báo lại
    ...['edge', 'files', 'terminal', 'calc'].map(id => ({
      id: 'app:' + id, label: APPS[id].deskLabel || APPS[id].name, ico: appIcon(id, 34, 'big'), l: id })),
    ...deskFiles.map(f => ({ id: 'file:' + f.name, label: f.name,
      ico: (f.type === 'folder' ? fc('folder', 34, 'big') : ffile(f.name, 34)) +
        (f.shortcut ? '<span class="sc-overlay">' + fi('openwith', 10) + '</span>' : ''),
      file: f.name })),
  ];
  // ═══ ADR-1v2: render qua LAYOUT ENGINE duy nhất (makeDeskGrid) ═══
  const deskView = uiGet('deskView', 'medium');           // small|medium|large — persist
  const M = DESK_SIZES[deskView] || DESK_SIZES.medium;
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
    return `<button class="dicon dicon-${deskView}${selCls}${focCls}" data-icon-id="${escT(d0.id)}" ${d0.l ? `data-l="${d0.l}"` : ''} ${d0.dir ? `data-dir="${d0.dir}"` : ''} ${d0.file ? `data-file="${escT(d0.file)}"` : ''}
      style="left:${P.x}px;top:${P.y}px;width:${M.w}px;height:${M.h - 4}px;font-size:${M.fs}px">${d0.ico}${esc(d0.label)}</button>`;
  }).join('');
  if (posMapDirty) uiSet('deskIconPos', savedPosMap);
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
  deskIcons.querySelectorAll('[data-l]').forEach(b => {
    // WIN11: click chọn · Ctrl toggle · Shift dải · double-click mở; drag không mở
    b.onclick = e => {
      e.stopPropagation(); if (b.__didDrag) return;
      if (e.shiftKey) rangeSelect(b); else selectIcon(b, e.ctrlKey);
    };
    b.ondblclick = () => { if (b.__didDrag) return; if (b.dataset.dir) { navTo(b.dataset.dir); } launch(b.dataset.l); };
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation(); selectIcon(b);
      if (b.dataset.dir === 'Trash') {
        const n = dirList('Trash').length;
        showCtxMenu(e.clientX, e.clientY, [
          { icon: 'open', label: 'Open', action: () => { navTo('Trash'); launch('files'); } },
          { icon: 'delete', label: 'Empty Recycle Bin', disabled: !n, action: () => rbEmpty() },
          { icon: 'restore', label: 'Restore all items', disabled: !n, action: () => rbRestoreAll() },
          { sep: true },
          { icon: 'info', label: 'Properties', action: () => rbShowProperties() },
        ]);
      } else {
        (() => {
          const appId = b.dataset.l;
          const pinned0 = uiGet('tbPinned', TB_PIN_DEFAULT);
          const isPinned = pinned0.includes(appId);
          showCtxMenu(e.clientX, e.clientY, [
            { icon: 'open', label: 'Open', action: () => launch(appId) },
            { icon: 'link', label: isPinned ? 'Unpin from taskbar' : 'Pin to taskbar', action: () => {
                uiSet('tbPinned', isPinned ? pinned0.filter(x => x !== appId) : [...pinned0, appId]);
                renderShell();
              } },
            { sep: true },
            { icon: 'info', label: 'Properties', action: () =>
                showProperties({ name: APPS[appId].name, type: 'file', content: '', mtime: Date.now() }, 'C:/Program Files') },
          ]);
        })();
      }
    };
  });
  // icon FILE thật trên desktop (fs.Desktop)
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
        store.set(st => withDir(st, 'Desktop', ch => {
          const ff = ch.find(x => x.name === f.name);
          if (ff) { ff.name = nv; ff.mtime = Date.now(); }
        }));
        pushUndo({ type: 'rename', dir: 'Desktop', from: f.name, to: nv });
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
         e.target.closest('#startMenu') || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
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
    if (e.ctrlKey && e.key === 'z') { e.preventDefault(); doUndo(); return; }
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
    if (e.key === 'F2' && files.length === 1) {
      e.preventDefault();
      deskInlineRename(selBtns[0], files[0]);
    } else if (e.key === 'Delete' && files.length) {
      e.preventDefault();
      // ADR-20: cả hai nhánh qua rb pipeline (Shift = permanent, confirm trong rbDelete)
      rbDelete(files.map(f => ({ name: f.name, dir: 'Desktop' })), { permanent: e.shiftKey })
        .then(ok => { if (ok) { deskSelection.clear(); persistDeskSel(); renderShell(); } });
    } else if (e.key === 'Enter' && files.length >= 1) {
      e.preventDefault();
      openEntry(files[0], 'Desktop');
    } else if (e.key === 'Enter' && deskSelection.size === 1) {
      // icon app được chọn → Enter mở app (Windows)
      const b2 = allIcons.find(x => deskSelection.has(x.dataset.iconId) && x.dataset.l);
      if (b2) { if (b2.dataset.dir) navTo(b2.dataset.dir); launch(b2.dataset.l); }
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
    // app icons giữ thứ tự chuẩn trước, files theo sort sau — TẤT CẢ qua engine claim()
    for (const d0 of iconDefs.filter(x => x.l)) posMap[d0.id] = g2.claim(null);
    for (const f of sorted) posMap['file:' + f.name] = g2.claim(null);
    uiSet('deskIconPos', posMap);
    uiSet('deskSortMode', key);         // persist sort mode
    renderShell();
  };
  const viewSize = (label, v) => ({ label, check: uiGet('deskView', 'medium') === v,
    action: () => { uiSet('deskView', v); renderShell(); } });
  wp.oncontextmenu = e => {
    e.preventDefault();
    // Undo label tính LÚC MỞ MENU (không phải lúc render shell) — "Undo Rename/Delete/Move"
    const undoTop = undoStack[undoStack.length - 1];
    const undoLabel = undoTop ? 'Undo ' + (undoTop.type === 'rename' ? 'Rename' : undoTop.type === 'move' ? 'Move' : 'Delete') : 'Undo';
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
      { icon: 'undo', label: undoLabel, shortcut: 'Ctrl+Z', disabled: !undoStack.length,
        action: () => doUndo() },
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
      { icon: 'terminal', label: 'Open in Terminal', action: () => launch('terminal') },
      { icon: 'display', label: 'Display settings', action: () => { settingsPage = 'personal'; launch('settings'); } },
      { icon: 'personalize', label: 'Personalize', action: () => { settingsPage = 'personal'; launch('settings'); } },
      { sep: true },
      { icon: 'more', label: 'Show more options', shortcut: 'Shift+F10', disabled: true },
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
    // Windows: file mới trên desktop vào THẲNG chế độ rename
    setTimeout(() => {
      const btn = deskIcons.querySelector(`[data-file="${CSS.escape(made)}"]`);
      const f = dirList('Desktop').find(x => x.name === made);
      if (btn && f) { deskSelection = new Set(['file:' + made]); deskInlineRename(btn, f); }
    }, 60);
  }
  // ═══ ADR-3: taskbar = pinned ∪ running (BẤT BIẾN: app đang chạy LUÔN có icon).
  // Sửa tận gốc bug "VS Code/Notepad biến mất sau minimize" — trước đây danh sách CỨNG.
  const tbPinnedList = uiGet('tbPinned', TB_PIN_DEFAULT);
  const tbAppIds = [...tbPinnedList, ...[...windows.keys()].filter(id => !tbPinnedList.includes(id))];
  const tbBtn = id => {
    const w = windows.get(id);
    const cls = w ? (w.minimized ? 'running' : (focusedWinId === id ? 'running active-app' : 'running')) : '';
    return `<button class="tb-ico ${cls}" data-l="${id}" title="${APPS[id].name}">${appIcon(id, 22)}</button>`;
  };
  // P7: taskbar layout Win11 — Start · Search · Task View · Widgets · pinned
  tbCenter.innerHTML = `
    <button class="tb-ico" id="tbStart" title="Start">
      <svg width="20" height="20" viewBox="0 0 20 20"><g fill="#4cc2ff">
        <rect x="1" y="1" width="8.4" height="8.4" rx="1"/><rect x="10.6" y="1" width="8.4" height="8.4" rx="1"/>
        <rect x="1" y="10.6" width="8.4" height="8.4" rx="1"/><rect x="10.6" y="10.6" width="8.4" height="8.4" rx="1"/>
      </g></svg></button>
    <button class="tb-ico" id="tbSearch" title="Search">${fi('search', 19)}</button>
    <button class="tb-ico" id="tbTaskview" title="Task View">${fi('taskview', 19)}</button>
    <button class="tb-ico" id="tbWidgets" title="Widgets">${fc('widgets', 19)}</button>
    ${tbAppIds.map(tbBtn).join('')}`;
  // Task View: overview đơn giản — hiện danh sách cửa sổ (không fake ảnh chụp)
  tbCenter.querySelector('#tbTaskview').onclick = e => {
    e.stopPropagation(); audio.click();
    // P0: Task View liệt kê TẤT CẢ cửa sổ (kể cả minimized — Windows), chọn = restoreWin
    const open = [...windows.keys()];
    showCtxMenu(e.clientX - 80, e.clientY - 60, open.length
      ? open.map(wid => ({ icon: 'maximize', label: APPS[wid].name, action: () => restoreWin(wid) }))
      : [{ label: 'No open windows', disabled: true }]);
  };
  tbCenter.querySelector('#tbWidgets').onclick = e => {
    e.stopPropagation(); audio.click();
    const t = store.get().time;
    showCtxMenu(e.clientX - 120, e.clientY - 140, [
      { icon: 'clock', label: `<b>${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</b>`, action: () => {} },
      { sep: true },
      { icon: 'moon', label: t === 'day' ? 'Hà Nội — 31°C, trời nắng' : 'Hà Nội — 26°C, đêm quang mây', action: () => {} },
      { icon: 'chart', label: 'PC uptime: session này', disabled: true },
    ]);
  };
  document.getElementById('taskbar').oncontextmenu = e => {
    if (e.target.closest('.tb-ico')) return;
    e.preventDefault();
    // menu mọc LÊN TRÊN từ taskbar (bounds-clamp tự kéo lên vì đụng mép dưới)
    showCtxMenu(e.clientX, e.clientY, [
      { icon: 'chart', label: APPS.taskmgr.name, shortcut: 'Ctrl+Shift+Esc', action: () => launch('taskmgr') },
      { sep: true },
      { icon: 'gear', label: 'Taskbar settings', action: () => { settingsPage = 'personal'; launch('settings'); } },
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
      const id = b.dataset.l, w = windows.get(id);
      audio.click();
      // ADR-3 máy trạng thái Windows: not-running→launch · minimized→restore+focus
      // · running-not-focused→bring-to-front · focused→minimize
      if (!w) launch(id);
      else if (w.minimized) restoreWin(id);
      else if (focusedWinId !== id) restoreWin(id);            // bring-to-front (fix bug minimize nhầm)
      else minimizeWin(id);
    };
    // ═══ P3: HOVER PREVIEW — delay 400ms như Win11, thumbnail + title, click focus ═══
    b.addEventListener('mouseenter', () => {
      clearTimeout(tbPrevTimer);
      const id = b.dataset.l;
      if (!windows.get(id)) { hideTbPreview(); return; }   // app không chạy → không preview
      tbPrevTimer = setTimeout(() => showTbPreview(b, id), 400);
    });
    b.addEventListener('mouseleave', () => {
      clearTimeout(tbPrevTimer);
      tbPrevHide = setTimeout(hideTbPreview, 300);
    });
    // WIN11: right-click icon taskbar = JUMP LIST per-app (PASS3 P4):
    // Explorer → recent folders; Terminal → recent commands; VS Code → recent files
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const id = b.dataset.l, w = windows.get(id);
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
        ...(w ? [{ icon: 'close', label: 'Close window', action: () => closeWin(id) }] : []),
      ]);
    };
  });

  tbTray.innerHTML = `
    <button class="tb-ico" id="tbChevron" title="Show hidden icons" style="width:26px;font-size:11px">${fi('chevU', 12)}</button>
    <div class="tray-block" title="${d.pcOnline ? 'Internet access' : 'No internet access'}">
      <span class="${d.pcOnline ? '' : 'net-bad'}">${fi(d.pcOnline ? 'ethernet' : 'nonet', 15)}</span>
      ${fi('volume', 15)}
      ${fi('battery', 15)}</div>
    <div id="trayClock">${clockTime()}<br>${clockDateStr()}</div>`;
  // Quick Settings flyout (click cụm mạng/loa) + Calendar flyout (click đồng hồ)
  // P3: chevron ^ = hidden icons flyout (tray overflow như Win11)
  tbTray.querySelector('#tbChevron').onclick = e => {
    e.stopPropagation(); audio.click();
    const ss = store.get(), dd = store.derived();
    const sb = screenBounds();
    showCtxMenu(e.clientX - 90, sb.bottom - 220, [
      { icon: 'volume', label: 'Realtek HD Audio Manager', disabled: true },
      { icon: 'lock', label: 'Windows Security \u2014 No action needed', disabled: true },
      { icon: 'cloud', label: 'OneDrive \u2014 Not signed in', disabled: true },
      { icon: dd.pcOnline ? 'ethernet' : 'nonet', label: dd.pcOnline ? 'Ethernet \u2014 Connected' : 'Ethernet \u2014 Disconnected', disabled: true },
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

  {
    const want = startOpen || searchOpen;
    if (want) { startMenu.classList.remove('hidden'); requestAnimationFrame(() => startMenu.classList.add('sm-open')); }
    else if (!startMenu.classList.contains('hidden')) {
      startMenu.classList.remove('sm-open');
      setTimeout(() => { if (!startOpen && !searchOpen) startMenu.classList.add('hidden'); }, 180);
    }
  }
  if (startOpen) renderStartMenu();
  else if (searchOpen) renderSearch();
  else powerFly.classList.add('hidden');
}

// ---------------- Search (actually searches apps + files + web) ----------------
// ═══ P1 REBUILD: SEARCH SUBSYSTEM — Apps · Files · Folders · Recent · Settings ═══
// Live update, ↑↓ navigation, Enter mở, Esc đóng (light-dismiss đã có sẵn).
let searchSelIdx = 0;
// ═══ ADR-12: SETTINGS REGISTRY — source of truth duy nhất cho sidebar +
// "Find a setting" + shell Search (shell Search đã đọc mảng này — chỉ thêm data) ═══
const SETTINGS_PAGES = [
  { id: 'system', icon: 'display', label: 'System', sub: 'Display, notifications, night light', keywords: ['night light', 'notifications', 'display', 'device'] },
  { id: 'sound', icon: 'volume', label: 'Sound', sub: 'Volume, output device', keywords: ['volume', 'audio', 'speaker', 'mute'] },
  { id: 'network', icon: 'wifi', label: 'Network & internet', sub: 'Ethernet, Wi-Fi status', keywords: ['wifi', 'ethernet', 'ip', 'internet'] },
  { id: 'personal', icon: 'personalize', label: 'Personalization', sub: 'Background, colors, themes', keywords: ['wallpaper', 'accent', 'background', 'transparency', 'color'] },
  { id: 'apps', icon: 'view', label: 'Apps', sub: 'Installed apps, default apps', keywords: ['installed', 'default apps', 'uninstall'] },
  { id: 'accounts', icon: 'user', label: 'Accounts', sub: 'Your info, sign-in', keywords: ['user', 'account', 'name'] },
  { id: 'about', icon: 'info', label: 'About', sub: 'Device name, Windows specs', keywords: ['version', 'rename pc', 'specs', 'build'] },
];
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
// ── query parser: tiền tố Win11 "apps: / settings: / documents: / files: / folders: / web:"
const SEARCH_PREFIXES = { 'apps': 'app', 'app': 'app', 'settings': 'settings',
  'documents': 'file', 'files': 'file', 'folders': 'folder', 'web': 'web' };
function searchParseQ(raw) {
  const m = /^([a-z]+):\s*(.*)$/i.exec(raw.trim());
  if (m && SEARCH_PREFIXES[m[1].toLowerCase()])
    return { kind: SEARCH_PREFIXES[m[1].toLowerCase()], q: m[2].toLowerCase().trim() };
  return { kind: null, q: raw.toLowerCase().trim() };
}
// ── provider registry: mỗi provider ĐỌC nguồn của nó, trả [{score, item}] — không copy dữ liệu
const SEARCH_CAPS = { app: 5, settings: 4, file: 6, folder: 4 };
const SEARCH_PROVIDERS = {
  app: q => Object.entries(APPS)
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
  else if (r.kind === 'settings') { settingsPage = r.page; persistShell(); launch('settings'); }
  else if (r.kind === 'folder') { navTo(r.path); launch('files'); }
  else if (r.kind === 'file') {
    const f = fsList(store.get().fs, r.dir).find(x => x.name === r.name);
    if (f) openEntry(f, r.dir);
    else renderShell();
  } else if (r.kind === 'web') {
    edgePage = 'google.com/search?q=' + encodeURIComponent(searchQ);
    edgeURL = 'https://www.google.com/search?q=' + encodeURIComponent(searchQ);
    launch('edge');
    const w = windows.get('edge');
    if (w) renderAppBody('edge', w.el.querySelector('.app-body'));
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
  startMenu.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;background:#1e2126;border:1px solid #4cc2ff;
      border-radius:18px;padding:8px 16px">
      <span style="color:#8fa0b3">${fi('search', 15)}</span>
      <input id="realSearch" placeholder="Type here to search" value="${esc(searchQ)}"
        style="flex:1;background:transparent;border:0;outline:0;color:#eef2f7;font-size:13px">
    </div>
    <div style="max-height:320px;overflow:auto" id="srchList">
      ${html || (q ? `<p style="color:#98a3b3;font-size:12px;padding:12px 8px">No results found for '${esc(searchQ.trim())}'</p>`
        : '<p style="color:#98a3b3;font-size:12px;padding:12px 8px">Gõ để tìm apps, files, folders, settings…</p>')}
    </div>`;
  const inp = startMenu.querySelector('#realSearch');
  setTimeout(() => { inp.focus(); inp.setSelectionRange(searchQ.length, searchQ.length); }, 20);
  inp.onkeydown = e => {
    e.stopPropagation();
    // ↑↓ NAVIGATION + Enter mở + Esc đóng (P1)
    if (e.key === 'ArrowDown') { e.preventDefault(); searchSelIdx = Math.min(results.length - 1, searchSelIdx + 1); paintSel(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); searchSelIdx = Math.max(0, searchSelIdx - 1); paintSel(); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (results[searchSelIdx]) execSearchResult(results[searchSelIdx]); if (results[searchSelIdx]?.kind !== 'recentsearch') renderShell(); return; }
    if (e.key === 'Escape') { e.preventDefault(); searchOpen = false; renderShell(); return; }
  };
  const paintSel = () => {
    startMenu.querySelectorAll('.srch-item').forEach((x, i) => x.classList.toggle('srch-sel', i === searchSelIdx));
    startMenu.querySelector('.srch-sel')?.scrollIntoView({ block: 'nearest' });
  };
  inp.oninput = () => { searchQ = inp.value; searchSelIdx = 0; renderSearch(); };
  startMenu.querySelectorAll('.srch-item').forEach(b => b.onclick = () => {
    const r = results[+b.dataset.ri];
    execSearchResult(r);
    if (r.kind !== 'recentsearch') renderShell();
  });
}

let startAllApps = false;   // PASS3 P7: chế độ All apps
let startRecExpanded = false;   // ADR-10: Recommended "More" state — reset mỗi lần mở
// ADR-10: ĐƯỜNG MỞ/ĐÓNG DUY NHẤT của Start — view reset về Pinned khi mở (Win11)
function toggleStartMenu() {
  if (!startOpen) { startAllApps = false; startRecExpanded = false; }
  startOpen = !startOpen; searchOpen = false;
  renderShell();
}
// Ctrl+Esc = mở Start (Windows legacy shortcut) — element-level không được vì tổ hợp
// global; dùng chung capture listener Esc sẵn có KHÔNG đổi: thêm listener riêng chỉ bắt Ctrl+Esc
addEventListener('keydown', e => {
  if (!visible || !e.ctrlKey || e.key !== 'Escape') return;
  // stopImmediatePropagation: handler Esc light-dismiss sẵn có cùng target (window)
  // đăng ký SAU handler này — stopPropagation thường không chặn nó
  e.preventDefault(); e.stopImmediatePropagation();
  toggleStartMenu();
}, true);
// ADR-10: chuyển Start → Search mode (dùng cơ chế sẵn có của shell, như tbSearch onclick)
function startToSearch(q) {
  startOpen = false; searchOpen = true; searchQ = q || ''; searchSelIdx = 0;
  renderShell();
}
function renderStartMenu() {
  // P7: pinned order PERSIST + kéo sắp xếp lại được
  const pinnedOrder = uiGet('startPinned', START_PIN_DEFAULT);
  // ADR-10: label = TÊN ĐẦY ĐỦ từ registry (Win11) — CSS ellipsis lo phần tràn
  const pin = (id) => `<button class="sm-app" data-l="${id}" draggable="true" title="${escT(APPS[id].name)}">
    <span class="i">${appIcon(id, 30)}</span><span class="sm-app-nm">${esc(APPS[id].name)}</span></button>`;
  // ═══ ALL APPS — danh sách A-Z có section chữ cái (Win11) ═══
  if (startAllApps) {
    const sorted = Object.entries(APPS).sort((a, b) => a[1].name.localeCompare(b[1].name));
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
          { sep: true },
          { icon: 'delete', label: 'Uninstall', disabled: true },
        ]);
      };
    });
    wireStartPower();
    wireStartKeyboard();
    return;
  }
  // P7: Recommended = RECENT FILES THẬT (track qua uiState 'recentFiles')
  const recentAll = uiGet('recentFiles', []).filter(r =>
    fsList(store.get().fs, r.dir).some(x => x.type !== 'folder' && x.name === r.name));
  const recent = recentAll.slice(0, startRecExpanded ? 10 : 4);
  const relTime = t => clockRelative(t, 'ago-short');   // ADR-30
  startMenu.innerHTML = `
    <input id="smSearch" placeholder="Search for apps, settings, and documents">
    <div class="sm-label" style="display:flex;align-items:center">Pinned
      <button class="sm-back" id="smAllApps" style="margin-left:auto">All apps ${fi('chevR', 10)}</button></div>
    <div class="sm-grid">${pinnedOrder.filter(id => APPS[id]).map(pin).join('')}</div>
    <div class="sm-label" style="display:flex;align-items:center">Recommended
      ${recentAll.length > 4 ? `<button class="sm-back" id="smRecMore" style="margin-left:auto">${startRecExpanded ? 'Less ' + fi('chevU', 10) : 'More ' + fi('chevR', 10)}</button>` : ''}</div>
    <div class="sm-rec">
      ${recent.length ? recent.map(r => `
        <button class="sm-recitem" data-np="${escT(r.name)}" data-npdir="${escT(r.dir)}">${ffile(r.name, 20)}
          <span>${esc(r.name)}<small>${relTime(r.t)}</small></span></button>`).join('')
      : '<p style="color:#98a3b3;font-size:11.5px;padding:4px 8px">Recently opened files will show up here.</p>'}
    </div>
    <div class="sm-footer">
      <button class="sm-user" id="smUser"><div class="av">U</div> user</button>
      <button id="smPower" title="Power">${fi('power', 16)}</button>
    </div>`;
  // ADR-10: SEARCH ENTRY — click/gõ vào box → chuyển Search mode (cơ chế shell sẵn có)
  const smS = startMenu.querySelector('#smSearch');
  smS.onclick = () => startToSearch('');
  smS.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') { startOpen = false; renderShell(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); startMenu.querySelector('.sm-app')?.focus(); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); startToSearch(e.key); }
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
      { icon: 'user', label: 'Sign out', disabled: true },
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
        { sep: true },
        { icon: 'delete', label: 'Uninstall', disabled: true },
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
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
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
    const COLS = 6;   // .sm-grid 6 cột
    if (e.key === 'ArrowRight') nx = cur < 0 ? 0 : Math.min(items.length - 1, cur + 1);
    else if (e.key === 'ArrowLeft') nx = cur < 0 ? 0 : Math.max(0, cur - 1);
    else if (e.key === 'ArrowDown') nx = cur < 0 ? 0 : Math.min(items.length - 1, cur + (isPin ? COLS : 1));
    else if (e.key === 'ArrowUp') nx = cur < 0 ? 0 : Math.max(0, cur - (isPin ? COLS : 1));
    items[nx]?.focus();
  };
}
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
  const keyH = e => { if (lockEl && !el.classList.contains('login')) { e.stopPropagation(); showLogin(); } };
  addEventListener('keydown', keyH, true);
  el.__keyH = keyH;
  return true;
}
function powerUnlock() {
  if (!powerGet().locked) return false;
  powerSet({ locked: false });
  if (lockEl) {
    const el = lockEl; lockEl = null;
    removeEventListener('keydown', el.__keyH, true);
    el.classList.remove('on');
    setTimeout(() => el.remove(), 350);
  }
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
// ═══════════════ EDGE BROWSER CORE (ADR-17A) ═══════════════
// Navigation model 1 source of truth: edgeNav {stack, idx, loading}.
// currentPage = stack[idx] ?? 'ntp'; URL hiển thị = derived. edgePage/edgeURL giữ làm
// external-intent seam (Search frozen set chúng). Persistence 'edgeState'.
// ═══ ADR-17B: SESSION MODEL — tabs[] là source of truth; mỗi tab SỞ HỮU nav 17A riêng ═══
let edgeSession = null;   // {tabs:[{id,nav:{stack,idx,loading},pinned,title}], active, closed:[]}
let edgeTabSeq = 1;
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
function edgeHistAdd(page) {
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
    store.set(st => withDir(st, dl.savedDir, ch => {
      let name = dl.name, i = 2;
      const dot = name.lastIndexOf('.');
      while (ch.some(x => x.name === name))
        name = dot > 0 ? `${dl.name.slice(0, dot)} (${i})${dl.name.slice(dot)}` : `${dl.name} (${i++})`, i++;
      dl.savedAs = name;
      ch.push({ name, type: 'file', content: edgeDlContent(dl), mtime: Date.now() });
    }));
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
    body: `<div style="margin-bottom:6px;color:#5f6b78">Save in: <b>${esc(fsDisplayPath(st0.dlFolder))}</b></div>File name:`,
    input: { value: name, select: 'stem' },
    buttons: [{ label: 'Save', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
  if (res.value !== 'ok' || !res.input.trim() || INVALID_FN.test(res.input.trim())) return null;
  return edgeDlStart(res.input.trim(), url, size);
}
function edgeDlRetry(old) {
  // PHIÊN MỚI — entry cũ giữ nguyên trong lịch sử (không mutate)
  return edgeDlStart(old.name, old.url, old.size);
}
// UI refresh hook — shelf/page đăng ký; model gọi (UI là reader)
let edgeDlUIHook = null;
function edgeDlNotifyUI() { if (edgeDlUIHook) edgeDlUIHook(); }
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
function edgeURLOf(page) {
  if (page === 'ntp') return '';
  if (page.startsWith('edge://')) return page;   // ADR-17C: internal pages hiển thị nguyên văn
  return 'https://' + page;
}
function edgePersist() {
  const ss = edgeSessionGet();
  uiSet('edgeState2', {
    tabs: ss.tabs.map(t => ({ stack: t.nav.stack.slice(-30), idx: Math.min(t.nav.idx, 29), pinned: t.pinned, title: t.title })),
    active: ss.active,
  });
}
function renderEdge(el) {
  // ═══ ADR-17E: STARTUP MODE — cửa sổ Edge MỚI + startup='ntp' → reset về 1 tab NTP
  // (history/favs/downloads GIỮ NGUYÊN — đúng "Open the new tab page" của Edge) ═══
  if (!el.__edgeInit) {
    el.__edgeInit = true;
    if (edgeSettingsGet().startup === 'ntp') {
      edgeSessionGet();   // hydrate trước
      edgeSession = { tabs: [edgeNewTabObj()], active: 0, closed: [] };
      uiSet('edgeState2', null);
      edgePage = '';   // seam guard: xóa intent cũ còn sót từ phiên cửa sổ trước (stale var)
    }
  }
  const sess = edgeSessionGet();
  const nav = edgeNavGet();
  // external-intent seam: Search (frozen) set edgePage trước khi renderAppBody.
  // Internal rerender (tab switch/close/new) set edgePage='' trước để không push nhầm.
  if (edgePage && edgePage !== 'ntp' && edgePage !== edgeCurrent()) {
    nav.stack = nav.stack.slice(0, nav.idx + 1);
    nav.stack.push(edgePage);
    nav.idx = nav.stack.length - 1;
    edgeHistAdd(edgePage);   // ADR-17C: seam push = commit
    edgePersist();
  }
  edgePage = edgeCurrent();   // sync seam vars (derived)
  edgeURL = edgeURLOf(edgePage);
  // ADR-17B: strip = pinned group trước, unpinned sau (Edge)
  const stripTabs = [...sess.tabs.filter(t => t.pinned), ...sess.tabs.filter(t => !t.pinned)];
  el.innerHTML = `
    <div class="edge-tabs">
      ${stripTabs.map(t => {
        const act = t === sess.tabs[sess.active];
        return `<div class="edge-tab ${act ? 'act' : ''} ${t.pinned ? 'pinned' : ''}" data-etab="${t.id}" draggable="true" title="${escT(t.title)}">
          ${fi('globe', 13)} ${t.pinned ? '' : `<span class="et-title" ${act ? 'id="tabTitle"' : ''}>${esc(act ? t.title : t.title)}</span>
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
        <button class="edge-star ${edgeFavOf(edgeCurrent()) ? 'on' : ''}" id="eStar" title="${edgeFavOf(edgeCurrent()) ? 'Edit favorite (Ctrl+D)' : 'Add this page to favorites (Ctrl+D)'}">${fi('star', 13)}</button></div>
      <button class="edge-nav" id="eDl" title="Downloads (Ctrl+J)">${fi('download', 15)}</button>
      <button class="edge-nav" id="eMore" title="Settings and more">${fi('more', 15)}</button>
      <div class="edge-progress" id="eProg" style="display:${nav.loading ? '' : 'none'}"><i></i></div>
    </div>
    ${edgeSettingsGet().showFavBar && edgeFavsGet().length ? `<div class="edge-favbar" id="eFavBar">
      ${edgeFavsGet().map((f, i) => `<button class="edge-favitem" data-fav="${i}" title="${escT(edgeURLOf(f.page))}">${fi('star', 11)} ${esc(f.title)}</button>`).join('')}
    </div>` : ''}
    <div class="edge-body" id="eBody"></div>
    <div class="edge-dlshelf hidden" id="eDlShelf"></div>`;
  const bodyEl = el.querySelector('#eBody');
  bodyEl.style.zoom = edgeSettingsGet().zoom / 100;   // ADR-17E: default zoom (100 = no-op)
  const urlEl = el.querySelector('#eUrl');
  const tabTitle = el.querySelector('#tabTitle');
  const setLoading = on => {
    nav.loading = on;
    const btn = el.querySelector('#eReload');
    if (btn) { btn.innerHTML = on ? fi('close', 14) : fi('refresh', 14); btn.title = on ? 'Stop (Esc)' : 'Refresh (F5)'; }
    const pg = el.querySelector('#eProg');
    if (pg) pg.style.display = on ? '' : 'none';
  };
  // ═══ NAVIGATION — đường DUY NHẤT (goNav) ═══
  const goNav = (page, { push = true } = {}) => {
    if (push && page !== edgeCurrent()) {
      nav.stack = nav.stack.slice(0, nav.idx + 1);   // cắt forward branch (browser thật)
      nav.stack.push(page);
      nav.idx = nav.stack.length - 1;
      edgeHistAdd(page);   // ADR-17C: history CHỈ ghi tại commit (back/forward push=false không ghi)
    }
    edgePage = edgeCurrent(); edgeURL = edgeURLOf(edgePage);
    urlEl.value = edgeURL;
    edgePersist();
    refreshNavBtns();
    show();
  };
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
      if (eng === 'bing') return { url: 'https://r.jina.ai/https://www.bing.com/search?q=' + encodeURIComponent(raw), direct: false, orig: 'bing.com/search?q=' + encodeURIComponent(raw) };
      return { url: 'https://www.google.com/search?igu=1&q=' + encodeURIComponent(raw), direct: true };
    }
    if (h.startsWith('bing.com/search'))
      return { url: 'https://r.jina.ai/https://www.' + raw, direct: false, orig: raw };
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
    return { url: 'https://r.jina.ai/https://' + raw, direct: false, orig: raw };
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
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            referrerpolicy="no-referrer"></iframe>
        </div>
        <div style="position:absolute;left:0;right:0;bottom:0;height:26px;background:rgba(247,249,251,.97);
          border-top:1px solid #e0e5eb;padding:4px 12px;font-size:11px;color:#7c8794;display:flex;gap:12px;align-items:center">
          ${r.direct
            ? `<span>${fi('globe', 12)} Trang thật (bản cho phép nhúng)</span>
               <a id="eReader" style="cursor:pointer;color:#2565b0">${fi('book', 12)} Bị chặn? Bật Reader mode</a>`
            : `<span>${fi('book', 12)} Reader mode (r.jina.ai) — mọi trang đều đọc được, không bị chặn</span>
               <a id="eDirect" style="cursor:pointer;color:#2565b0">${fi('globe', 12)} Thử bản gốc</a>`}
        </div>
      </div>`;
    const fr = bodyEl.querySelector('#eFrame');
    // ═══ ADR-17A: LOADING STATE THẬT — từ gắn src đến event load của iframe ═══
    setLoading(true);
    fr.addEventListener('load', () => { if (el.isConnected) setLoading(false); });
    const rd = bodyEl.querySelector('#eReader');
    if (rd) rd.onclick = () => {
      audio.click(); setLoading(true);
      fr.src = 'https://r.jina.ai/' + (r.url.startsWith('http') ? r.url : 'https://' + host);
    };
    const dr = bodyEl.querySelector('#eDirect');
    if (dr) dr.onclick = () => { audio.click(); setLoading(true); fr.src = 'https://' + r.orig; };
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
    const page = edgeCurrent();
    const dd = store.derived(), ss = store.get();
    if (page !== 'ntp' && !page.startsWith('edge://') && !dd.pcOnline) {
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
          </div></div>`;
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
            <a class="edge-dllink" data-dl="phong-hoc-guide.pdf" data-dlsz="2400000" style="cursor:pointer;color:#2565b0">${fi('file', 12)} phong-hoc-guide.pdf (2.4 MB)</a>
            <a class="edge-dllink" data-dl="lich-hoc.txt" data-dlsz="8500" style="cursor:pointer;color:#2565b0">${fi('file', 12)} lich-hoc.txt (8.5 KB)</a>
            <a class="edge-dllink" data-dl="tai-lieu-on-tap.zip" data-dlsz="18000000" style="cursor:pointer;color:#2565b0">${fi('zip', 12)} tai-lieu-on-tap.zip (18 MB)</a>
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
              ${fi('globe', 14)}<span class="ehub-t">${esc(h.title)}</span>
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
        const fmtSz = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? (b / 1024).toFixed(1) + ' KB' : b + ' B';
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
              ${fi('star', 14)}<span class="ehub-t">${esc(f.title)}</span>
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
  // ═══ ADR-17B: TAB OPS — mọi thao tác qua edgeSession (source of truth duy nhất) ═══
  const rerenderEdge = () => { edgePage = ''; renderEdge(el); };   // seam guard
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
    const fmtSz = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? (b / 1024).toFixed(1) + ' KB' : b + ' B';
    shelfEl.innerHTML = `<div class="edl-shead"><b>Downloads</b>
      <a id="edlSeeAll" style="margin-left:auto;cursor:pointer;color:#2565b0;font-size:11.5px">See more</a>
      <button class="ehub-x" id="edlShelfX" style="opacity:1">${fi('close', 12)}</button></div>
      ${ds.length ? ds.map(d => `
        <div class="edl-item">
          ${fi('file', 15)}
          <div class="edl-mid"><div class="edl-nm">${esc(d.savedAs || d.name)}</div>
            ${d.state === 'downloading'
              ? `<span class="edl-prog"><i style="width:${Math.round(d.received / d.size * 100)}%"></i></span>
                 <small>${fmtSz(d.received)} / ${fmtSz(d.size)}</small>`
              : `<small class="${d.state === 'completed' ? 'edl-ok' : 'edl-bad'}">${d.state === 'completed' ? fmtSz(d.size) + ' — Done' : d.state === 'failed' ? 'Failed' : 'Cancelled'}</small>`}
          </div>
          ${d.state === 'downloading' ? `<button class="tm-btn edl-act" data-sdl="cancel:${d.id}">Cancel</button>`
            : d.state === 'completed' ? `<button class="tm-btn edl-act" data-sdl="open:${d.id}">Open</button>
              <button class="tm-btn edl-act" data-sdl="folder:${d.id}" title="Show in folder">${fi('folder', 12)}</button>`
            : `<button class="tm-btn edl-act" data-sdl="retry:${d.id}">Retry</button>`}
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
      edgeSession = null;
      uiSet('edgeState2', null);
      windows.get('edge')?.el.querySelector('[data-c="x"]').click();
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
      { icon: 'refresh', label: 'Refresh', shortcut: 'F5', action: () => show() },
      { sep: true },
      { icon: 'star', label: 'Favorites', shortcut: 'Ctrl+Shift+O', action: () => { goNav('edge://favorites'); rerenderEdge(); } },
      { icon: 'clock', label: 'History', shortcut: 'Ctrl+H', action: () => { goNav('edge://history'); rerenderEdge(); } },
      { icon: 'download', label: 'Downloads', shortcut: 'Ctrl+J', action: () => { goNav('edge://downloads'); rerenderEdge(); } },
      { icon: 'gear', label: 'Settings', action: () => { goNav('edge://settings'); rerenderEdge(); } },
      { sep: true },
      { icon: 'copypath', label: 'Copy link', disabled: edgeCurrent() === 'ntp',
        action: () => { navigator.clipboard?.writeText(edgeURLOf(edgeCurrent())).catch(() => {}); clipPush('text', edgeURLOf(edgeCurrent()), edgeURLOf(edgeCurrent())); } },
    ]);
  };
  // keyboard shortcuts trong body app
  el.onkeydown = e => {
    if (e.target instanceof HTMLInputElement) return;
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
  };
  show();
  refreshNavBtns();
}

// ---------------- Windows Terminal ----------------
// ═══ ADR-8: PowerShell interpreter dùng chung (Terminal app + VS Code terminal panel) ═══
// ═══════════════ TERMINAL (ADR-13 REBUILD) ═══════════════
// Session model {cwd} + parser quote-aware + FS adapter qua fsCanon/fsList/store.set.
// psExec(cmd, io, sess?) — sess optional: VS Code panel (frozen) gọi 2 tham số → dùng
// psSharedSess, tự được interpreter mới mà KHÔNG đổi call-site.
const psSharedSess = { cwd: 'C:/Users/user' };
// ADR-13b: danh sách command THẬT (khớp switch psExec) — dùng cho completion, không fake
const PS_COMMANDS = ['cd', 'chdir', 'cls', 'clear', 'echo', 'date', 'ver', 'whoami', 'hostname',
  'set', 'title', 'help', 'pwd', 'dir', 'ls', 'mkdir', 'md', 'touch', 'ni', 'type', 'cat',
  'del', 'rm', 'erase', 'rmdir', 'rd', 'copy', 'cp', 'move', 'mv', 'ren', 'rename',
  'tasklist', 'systeminfo', 'ipconfig', 'ping', 'shutdown', 'restart'];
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
        '  cls, echo, date, ver, whoami, hostname, set, title, help,',
        '  systeminfo, tasklist, ipconfig, ping, shutdown, restart, <app name>');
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
        withDir(st, dstParent, ch => ch.push({ ...structuredClone(src), name: dstName, mtime: Date.now() }));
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
let termTabs = null;   // lazy init/migrate trong renderTerminal
let termActive = 0;
function termInitTabs() {
  if (termTabs) return;
  const saved = uiGet('termTabs2', null);
  if (saved && saved.tabs?.length) {
    termTabs = saved.tabs.map(t => ({ name: t.name || 'Windows PowerShell', log: t.log || [], cwd: t.cwd || 'C:/Users/user' }));
    termActive = Math.min(saved.active || 0, termTabs.length - 1);
  } else {
    // migration: termLog cũ → tab 0
    termTabs = [{ name: 'Windows PowerShell', log: termLog.slice(), cwd: 'C:/Users/user' }];
    termActive = 0;
  }
}
function persistTermTabs() {
  uiSet('termTabs2', { tabs: termTabs.map(t => ({ name: t.name, log: t.log.slice(-120), cwd: t.cwd })), active: termActive });
  // backward-compat: termLog cũ = log tab active (persistTerm giữ nguyên hợp đồng)
  termLog = termTabs[termActive].log;
  persistTerm();
}
function renderTerminal(el) {
  termInitTabs();
  const tab = termTabs[termActive];
  const sess = tab;   // {cwd} nằm ngay trong tab = session model
  el.innerHTML = `
    <div class="wt-tabs">
      ${termTabs.map((t, i) => `<div class="wt-tab ${i === termActive ? 'act' : ''}" data-ti="${i}">
        ${fi('terminal', 12)} <span class="wt-tab-nm">${esc(t.name)}</span>
        <span class="wt-x" data-tx="${i}" title="Close tab">${fi('close', 11)}</span></div>`).join('')}
      <button class="wt-new" id="wtNew" title="New tab (Ctrl+Shift+T)">${fi('plus', 13)}</button>
    </div>
    <div class="wt-body" id="wtLog"></div>
    <div class="wt-in"><span id="wtPrompt">PS ${escT(fsDisplayPath(sess.cwd))}&gt; </span><input id="wtIn" autocomplete="off" spellcheck="false"></div>`;
  const log = el.querySelector('#wtLog'), input = el.querySelector('#wtIn');
  const promptEl = el.querySelector('#wtPrompt');
  const promptStr = () => `PS ${fsDisplayPath(sess.cwd)}> `;
  const draw = () => {
    if (tab.log.length > 300) tab.log.splice(0, tab.log.length - 300);
    log.textContent = tab.log.join('\n'); log.scrollTop = log.scrollHeight;
    promptEl.textContent = promptStr();
  };
  draw(); setTimeout(() => input.focus(), 30);
  el.onclick = e => { if (!getSelection().toString()) input.focus(); };   // giữ selection để copy
  // tab bar handlers — ✕ THẬT
  el.querySelectorAll('[data-ti]').forEach(x => x.onclick = e => {
    if (e.target.closest('.wt-x')) return;
    termActive = +x.dataset.ti; persistTermTabs(); renderTerminal(el);
  });
  el.querySelectorAll('[data-tx]').forEach(x => x.onclick = e => {
    e.stopPropagation();
    const i = +x.dataset.tx;
    termTabs.splice(i, 1);
    if (!termTabs.length) {   // đóng tab cuối = đóng cửa sổ (Windows Terminal)
      termTabs = null;
      uiSet('termTabs2', null);
      windows.get('terminal')?.el.querySelector('[data-c="x"]').click();
      return;
    }
    if (termActive >= termTabs.length) termActive = termTabs.length - 1;
    persistTermTabs(); renderTerminal(el);
  });
  el.querySelector('#wtNew').onclick = () => {
    termTabs.push({ name: 'Windows PowerShell', log: ['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', ''], cwd: 'C:/Users/user' });
    termActive = termTabs.length - 1;
    persistTermTabs(); renderTerminal(el);
  };
  // session hook cho lệnh `title`
  sess.setTitle = t => { tab.name = t; persistTermTabs(); renderTerminal(el); };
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
    if (e.ctrlKey && e.key === 'l') { e.preventDefault(); tab.log = []; draw(); persistTermTabs(); return; }
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
      const selTxt = getSelection().toString();
      if (selTxt) { navigator.clipboard?.writeText(selTxt).catch(() => {}); return; }
      e.preventDefault();
      tab.log.push(promptStr() + input.value + '^C');
      input.value = ''; draw(); persistTermTabs();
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
      psExec(cmd, { push: (...l) => tab.log.push(...l), clear: () => { tab.log = []; } }, sess);
      if (termHist[termHist.length - 1] !== cmd) termHist.push(cmd);
    }
    termHistIdx = -1;
    tab.log.push('');
    draw();
    persistTermTabs();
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
    data: x.kind === 'text' ? x.data : (x.data ? x.data.map(f => ({ name: f.name, type: f.type })) : null),
  })));
}
// ═══ cửa DUY NHẤT ghi vào history ═══
function clipPush(kind, label, data) {
  clipHydrate();
  const head = clipHistory[0];
  if (head && head.kind === kind && head.label === label) {   // dedupe LIÊN TIẾP (Windows)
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
  clipboard = { files, cut, fromDir };
  if (!cut) clipPush('files', files.map(f => f.name).join(', '), files.map(f => structuredClone(f)));
}
let clipHistEl = null;
let clipFocusTarget = null;      // textarea/input đang focus khi mở Win+V (paste thẳng)
function closeClipHistory() {
  if (clipHistEl) { clipHistEl.classList.remove('open'); const x = clipHistEl; clipHistEl = null; setTimeout(() => x.remove(), 140); }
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
        <div class="clip-main">
          <span class="clip-txt">${esc(x.label).slice(0, 160)}</span>
          <span class="clip-time">${x.kind === 'files' ? fi('copy', 10) + ' ' : ''}${relT(x.t)}</span>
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
      // re-materialize từ fs nếu data chỉ là metadata (sau reload)
      const files = (h.data || []).map(f0 => {
        if (f0.content !== undefined || f0.children !== undefined) return structuredClone(f0);
        for (const root of ['Documents', 'Downloads', 'Desktop', 'Pictures', 'Music', 'Videos', 'OneDrive', 'D:']) {
          const hit = fsList(store.get().fs, root).find(x => x.name === f0.name);
          if (hit) return structuredClone(hit);
        }
        return null;
      }).filter(Boolean);
      if (files.length) { clipboard = { files, cut: false, fromDir: 'Documents' }; refreshFilesWin(); }
    } else {
      navigator.clipboard?.writeText(h.data).catch(() => {});
      // Win+V paste thẳng vào ô đang focus (Windows behavior)
      const ta = clipFocusTarget;
      if (ta && ta.isConnected && (ta instanceof HTMLTextAreaElement || ta instanceof HTMLInputElement) && !ta.readOnly && !ta.disabled) {
        ta.focus();
        ta.setRangeText(h.data, ta.selectionStart ?? ta.value.length, ta.selectionEnd ?? ta.value.length, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    closeClipHistory();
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
  if (clipHistEl) { closeClipHistory(); return; }
  closeCtxMenu();
  clipHydrate();
  clipFocusTarget = document.activeElement;   // nhớ ô đang focus để paste thẳng
  const fly = document.createElement('div');
  fly.className = 'clip-flyout';
  document.getElementById('screenEl').appendChild(fly);
  fly.style.right = '12px'; fly.style.bottom = '56px';
  clipHistEl = fly;
  renderClipFlyout();
  requestAnimationFrame(() => fly.classList.add('open'));
}
// ADR-29: Win+L (Meta+L / Ctrl+Alt+L fallback) = Lock — pattern Win+V
addEventListener('keydown', e => {
  if (!visible) return;
  if ((e.metaKey && e.key.toLowerCase() === 'l') || (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'l')) {
    e.preventDefault(); powerLock();
  }
});
// Win+V (Meta+V) + fallback Ctrl+Alt+V (browser thường nuốt phím Win)
addEventListener('keydown', e => {
  if (!visible) return;
  if ((e.metaKey && e.key === 'v') || (e.ctrlKey && e.altKey && e.key === 'v')) {
    e.preventDefault(); toggleClipHistory();
  }
});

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
// LƯU Ý thứ tự: app.js cũng nghe Esc để rời màn hình — handler này chạy capture
// và stopPropagation KHI có popup mở, để Esc chỉ đóng popup (đúng Windows).
addEventListener('keydown', e => {
  if (!visible || e.key !== 'Escape') return;
  // menu/dialog tự xử lý Esc riêng — không đụng
  if (document.querySelector('.w11ctx') || document.querySelector('.w11dlg-wrap') ||
      document.querySelector('.props-dlg') || document.querySelector('.alttab-wrap')) return;
  let closed = false;
  if (startOpen || searchOpen) { startOpen = false; searchOpen = false; renderShell(); closed = true; }
  if (calFlyoutEl) { closeCalFlyout(); closed = true; }
  if (qsEl) { closeQuickSettings(); closed = true; }
  if (clipHistEl) { closeClipHistory(); closed = true; }
  if (!powerFly.classList.contains('hidden')) { powerFly.classList.add('hidden'); closed = true; }
  if (closed) { e.stopImmediatePropagation(); e.preventDefault(); }
}, true);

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
  document.body.appendChild(m);
  // ═══ MONITOR BOUNDS — menu không bao giờ rời màn hình ảo ═══
  const sb = screenBounds();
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
  });
  if (focusFirst) { m.focus(); setFocus(0); }
  else m.focus();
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
  xml: 'XML File', yml: 'YAML File', yaml: 'YAML File', sql: 'SQL File' };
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
function openWithApp(app, f, dir) { APPS[app]?.openFile?.(f, dir); }
// ADR-7: pin/unpin Quick access (nguồn duy nhất qaPins, persist)
function qaTogglePin(path) {
  const c = fsCanon(path);
  if (qaPins.includes(c)) qaPins = qaPins.filter(x => x !== c);
  else qaPins.push(c);
  uiSet('qaPins', qaPins);
  refreshFilesWin();
}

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
  const oneTitle = one ? (found[0].f.type === 'folder' ? 'Delete Folder' : 'Delete File') : 'Delete Multiple Items';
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
    for (const { en } of found) withDir(st, en.dir, ch => {
      const i = ch.findIndex(x => x.name === en.name);
      if (i < 0) return;
      const [item] = ch.splice(i, 1);
      if (!perm) {
        const id = rbGenId();
        st.fs.Trash.children.push({ ...item, rbId: id, origin: fsCanon(en.dir), delTime: Date.now() });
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
      const [raw] = tc.splice(i, 1);
      const item = { ...raw }; delete item.rbId; delete item.origin; delete item.delTime;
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
  const fmtGB = b => (b / 1073741824).toFixed(1) + ' GB';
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
    : Math.max(1, Math.ceil(bytes / 1024)) + ' KB (' + bytes + ' bytes)';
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
// ── sidebar "Recycle Bin" = drop target: kéo item vào bin = delete (Windows)
function rbWireBinDrop(el) {
  const t = el.querySelector('[data-nav="Trash"]');
  if (!t) return;
  t.ondragover = e => {
    if (![...e.dataTransfer.types].includes('application/x-fs-drag')) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'; t.classList.add('drop-target');
  };
  t.ondragleave = () => t.classList.remove('drop-target');
  t.ondrop = e => {
    e.preventDefault(); t.classList.remove('drop-target');
    const data = JSON.parse(e.dataTransfer.getData('application/x-fs-drag') || 'null');
    if (!data || data.fromDir === 'Trash') return;
    rbDelete(data.names.map(nm => ({ name: nm, dir: data.fromDir })));
  };
}
function fileCtxItems(f, dir) {
  const isTrash = dir === 'Trash';
  const isFolder = f.type === 'folder';
  const doCut = () => { setClipboard([structuredClone(f)], true, dir); refreshFilesWin(); };
  const doCopy = () => { setClipboard([structuredClone(f)], false, dir); };
  const doRename = () => { renaming = f.name; refreshFilesWin(); };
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
  return [
    { iconrow: [
        { icon: 'cut', tip: 'Cut (Ctrl+X)', action: doCut },
        { icon: 'copy', tip: 'Copy (Ctrl+C)', action: doCopy },
        { icon: 'rename', tip: 'Rename (F2)', action: doRename },
        { icon: 'share', tip: 'Share', disabled: true },
        { icon: 'delete', tip: 'Delete (Del)', action: doDelete },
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
    // ADR-23: ảnh → Set as desktop background (Win11) — seam persSetPicture
    ...(PH_IMG_RE.test(f.name) ? [{ icon: 'personalize', label: 'Set as desktop background',
      action: () => persSetPicture(f.__dir || dir, f.name) }] : []),
    { icon: 'star', label: 'Add to Favorites', disabled: true },
    { icon: 'zip', label: 'Compress to ZIP file', disabled: true },
    { icon: 'copypath', label: 'Copy as path', shortcut: 'Ctrl+Shift+C',
      action: () => { navigator.clipboard?.writeText(`"${fsDisplayPath(dir)}\\${f.name}"`).catch(() => {}); } },
    { sep: true },
    { icon: 'info', label: 'Properties', shortcut: 'Alt+Enter', action: () => showProperties(f, dir) },
    { sep: true },
    { icon: 'more', label: 'Show more options', shortcut: 'Shift+F10', disabled: true },
  ];
}
// mở entry: folder → điều hướng; ảnh → Photos; khác → Notepad
function openEntry(f, dir) {
  // ADR-1v2: shortcut → resolve target thật (folder → navigate, file → mở app đúng loại)
  if (f.shortcut && f.target) {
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
    navTo(f.real ? f.real : (fsCanon(dir) + '/' + f.name));
    refreshFilesWin(); return;
  }
  if (f.sys) return;   // file hệ thống ảo (msedge.exe…) không mở được bằng Notepad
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
function w11Dialog(opts) {
  return new Promise(resolve => {
    document.querySelector('.w11dlg-wrap')?.remove();
    const wrap = document.createElement('div');
    wrap.className = 'w11dlg-wrap';
    wrap.innerHTML = `
      <div class="w11dlg">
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
    const done = v => {
      wrap.classList.remove('open'); setTimeout(() => wrap.remove(), 140);
      resolve(opts.input ? { value: v, input: inEl?.value ?? '' } : v);
    };
    wrap.querySelectorAll('[data-v]').forEach(b => b.onclick = () => done(opts.buttons[+b.dataset.v].value));
    wrap.querySelectorAll('[data-pick]').forEach(o => o.onclick = () => done(o.dataset.pick));
    wrap.onclick = e => { if (e.target === wrap) done(opts.buttons.find(b => !b.primary)?.value); };
    if (inEl) {
      setTimeout(() => {
        inEl.focus();
        const d = (opts.input.value || '').lastIndexOf('.');
        if (opts.input.select === 'stem' && d > 0) inEl.setSelectionRange(0, d);
        else inEl.select();
      }, 30);
      inEl.onkeydown = e => {
        e.stopPropagation();
        if (e.key === 'Enter') done(opts.buttons.find(b => b.primary)?.value);
        if (e.key === 'Escape') done(opts.buttons.find(b => !b.primary)?.value);
      };
    }
    addEventListener('keydown', function esc0(e) {
      if (e.key === 'Escape') { removeEventListener('keydown', esc0); done(opts.buttons.find(b => !b.primary)?.value); }
    });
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
  const sizeKB = isFolder
    ? (f.children || []).length + ' item(s)'
    : Math.max(1, Math.ceil((f.content || '').length / 1024)) + ' KB (' + (f.content || '').length + ' bytes)';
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
      ${isFolder ? '' : `<div class="props-row"><span>Size on disk:</span><b>${Math.max(4, Math.ceil((f.content || '').length / 4096) * 4)} KB (${Math.max(4096, Math.ceil((f.content || '').length / 4096) * 4096)} bytes)</b></div>`}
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
    vItem('Large icons', 'large', 'view'),
    vItem('Medium icons', 'medium', 'view'),
    vItem('Tiles', 'tiles', 'view'),
    vItem('Details', 'details', 'sort'),
    { sep: true },
    { icon: 'eye', label: 'Show', submenu: [
        pItem('Preview pane', 'preview'),
        pItem('Details pane', 'details'),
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
    { sep: true },
    { icon: 'plus', label: 'New', submenu: [
        { icon: 'foldernew', label: 'Folder', shortcut: 'Ctrl+Shift+N', action: () => newEntry(dir, 'folder') },
        { icon: 'link', label: 'Shortcut', action: () => createShortcutInto(dir) },
        { sep: true },
        { icon: 'file', label: 'Text Document', action: () => newEntry(dir, 'file') },
      ], disabled: isTrash || !fsWritable(dir) },
    { sep: true },
    { icon: 'terminal', label: 'Open in Terminal', action: () => launch('terminal') },
    { icon: 'info', label: 'Properties', shortcut: 'Alt+Enter', action: () => {
        if (isTrash) return rbShowProperties();   // ADR-20: dialog settings thật
        const node = fsResolve(store.get().fs, dir);
        showProperties({ name: dir.split('/').pop(), type: 'folder', children: node?.children || [] }, fsParent(dir) || 'This PC');
      } },
    { sep: true },
    { icon: 'more', label: 'Show more options', shortcut: 'Shift+F10', disabled: true },
  ];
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
function pasteClipboard(dir) {
  if (!clipboard || !clipboard.files?.length) return;
  if (!fsWritable(dir)) return;                    // ADR-2 writable-gate
  // ADR-20: Cut từ Recycle Bin + Paste = restore tới đích (Windows cut-restore)
  if (clipboard.cut && clipboard.fromDir === 'Trash') {
    const ids = clipboard.files.map(f => f.rbId).filter(Boolean);
    clipboard = null;
    rbRestore(ids, dir);
    return;
  }
  audio.click();
  const pasted = [];                               // ADR-7: tên thật đã paste (cho Undo)
  const wasCut = clipboard.cut, fromDir0 = clipboard.fromDir,
    srcNames = clipboard.files.map(f => f.name);
  store.set(st => {
    for (const file of clipboard.files) {
      withDir(st, dir, ch => {
        let name = file.name;
        if (ch.some(x => x.name === name) && !clipboard.cut) {
          const dot = name.lastIndexOf('.');
          let cand = dot > 0 ? name.slice(0, dot) + ' - Copy' + name.slice(dot) : name + ' - Copy';
          let i = 2;
          while (ch.some(x => x.name === cand)) {
            cand = dot > 0 ? `${name.slice(0, dot)} - Copy (${i})${name.slice(dot)}` : `${name} - Copy (${i})`;
            i++;
          }
          name = cand;
        }
        const cp = { ...structuredClone(file), name, mtime: Date.now() };
        delete cp.__dir;                       // ADR-7: metadata search không vào cây fs
        ch.push(cp);
        pasted.push(name);
      });
      if (clipboard.cut)
        withDir(st, file.__dir || clipboard.fromDir, ch => {
          const i = ch.findIndex(x => x.name === file.name);
          if (i >= 0) ch.splice(i, 1);
        });
    }
  });
  if (wasCut) { pushUndo({ type: 'move', names: srcNames, fromDir: fromDir0, toDir: dir }); clipboard = null; }  // cut = một lần (Windows)
  else pushUndo({ type: 'paste', dir, names: pasted });   // ADR-7: Undo Copy
}
function refreshFilesWin() {
  const w = windows.get('files');
  if (w && !w.minimized) renderAppBody('files', w.el.querySelector('.app-body'));
}
// ═══ P2: move/copy qua drag-drop — mutate cây fs thật, chống thả vào chính mình ═══
// PASS3: COLLISION → dialog "Replace or keep both" như Windows thật (async)
async function fsDropMove({ names, fromDir }, toDir, copy) {
  if (fromDir === toDir) return;
  // ADR-20: kéo từ bin ra = restore tới đích (names = rbIds); kéo vào bin = recycle
  if (fromDir === 'Trash') { rbRestore(names, toDir); return; }
  if (fsCanon(toDir) === 'Trash') { rbDelete(names.map(n => ({ name: n, dir: fromDir }))); return; }
  for (const n of names) if ((toDir + '/').startsWith(fromDir + '/' + n + '/')) return;
  // kiểm tra trùng tên TRƯỚC — nếu có → hỏi 1 lần cho cả batch (Windows behavior)
  const dstList = fsList(store.get().fs, toDir);
  const collisions = names.filter(n => dstList.some(x => x.name === n));
  let mode = 'keepboth';
  if (collisions.length) {
    mode = await w11Dialog({
      title: `${collisions.length === 1 ? '1 item' : collisions.length + ' items'} with the same name`,
      icon: 'copy',
      body: `The destination already has ${collisions.length === 1
          ? `a file named "<b>${esc(collisions[0])}</b>"` : `<b>${collisions.length}</b> files with the same names`}.
        <div class="conflict-opt" data-pick="replace">${fi('refresh', 15)} <b>Replace the file${collisions.length > 1 ? 's' : ''} in the destination</b></div>
        <div class="conflict-opt" data-pick="skip">${fi('close', 15)} <b>Skip ${collisions.length > 1 ? 'these files' : 'this file'}</b></div>
        <div class="conflict-opt" data-pick="keepboth">${fi('copy', 15)} <b>Let me keep both</b></div>`,
      buttons: [{ label: 'Cancel', value: 'cancel' }],
    });
    if (mode === undefined || mode === 'cancel') return;
  }
  audio.click();
  store.set(st => {
    const src = fsResolve(st.fs, fromDir), dst = fsResolve(st.fs, toDir);
    if (!src || !dst) return;
    for (const n of names) {
      const i = src.children.findIndex(x => x.name === n);
      if (i < 0) continue;
      const collides = dst.children.some(x => x.name === n);
      if (collides && mode === 'skip') continue;
      const item = copy ? structuredClone(src.children[i]) : src.children.splice(i, 1)[0];
      let name = item.name;
      if (collides && mode === 'replace') {
        const j = dst.children.findIndex(x => x.name === n);
        dst.children.splice(j, 1);          // ghi đè: xóa bản đích
      } else if (collides) {                 // keepboth → " - Copy (n)"
        const dot = name.lastIndexOf('.');
        let cand = dot > 0 ? name.slice(0, dot) + ' - Copy' + name.slice(dot) : name + ' - Copy';
        let k = 2;
        while (dst.children.some(x => x.name === cand))
          cand = dot > 0 ? `${name.slice(0, dot)} - Copy (${k})${name.slice(dot)}` : `${name} - Copy (${k})`, k++;
        name = cand;
      }
      dst.children.push({ ...item, name, mtime: Date.now() });
    }
  });
  if (!copy) pushUndo({ type: 'move', names, fromDir, toDir });
  filesSelSet = new Set(); filesSel = null;
  refreshFilesWin(); renderShell();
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
  if (f.shortcut) return 'Shortcut';
  return fileAssoc(f.name).typeName;   // ADR-7: registry duy nhất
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
// ADR-2: navigation wiring dùng chung cho list view + This PC view
function wireExplorerNav(el, s) {
  const rerender = () => renderAppBody('files', el);
  // ═══ FINAL: ADDRESS BAR THẬT — click vùng trống breadcrumb → input path, Enter điều hướng ═══
  const crumbEl = el.querySelector('#xCrumb');
  crumbEl.onclick = e => {
    if (e.target.closest('.crumb-seg:not(.dis)')) return;   // click segment = điều hướng segment
    if (crumbEl.querySelector('.addr-in')) return;
    const cur = fsDisplayPath(filesDir);   // ADR-7: CỬA DUY NHẤT display path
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
      if (ev.key === 'Escape') { closeAc(); rerender(); return; }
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
      if (p && fsResolve(store.get().fs, p)) { closeAc(); audio.click(); navTo(p); rerender(); return; }
      // ADR-7: path là FILE → mở bằng app associate (Windows mở file từ address bar)
      if (p && p.includes('/')) {
        const par = p.slice(0, p.lastIndexOf('/')), fn = p.slice(p.lastIndexOf('/') + 1);
        const tf = fsList(store.get().fs, par).find(x => x.name === fn);
        if (tf) { closeAc(); audio.click(); rerender(); openEntry(tf, par); return; }
      }
      closeAc();
      w11Dialog({ title: APPS.files.name, icon: 'folder',
        body: `Windows can't find '<b>${esc(inp.value.trim())}</b>'. Check the spelling and try again.`,
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] }).then(() => rerender());
    };
    inp.onblur = () => setTimeout(() => { closeAc(); if (crumbEl.querySelector('.addr-in')) rerender(); }, 150);
  };
  // NAVIGATION (P3): sidebar + breadcrumb + back/fwd/up
  el.querySelectorAll('[data-nav]').forEach(x => {
    x.onclick = () => { audio.click(); navTo(x.dataset.nav); rerender(); };
    // P2: sidebar folder = drop target — ADR-7: CHỈ đích writable (không This PC/C:/Network/Trash)
    if (fsWritable(x.dataset.nav) && x.dataset.nav !== 'Trash') {
      x.ondragover = e => {
        if (![...e.dataTransfer.types].includes('application/x-fs-drag')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
        x.classList.add('drop-target');
      };
      x.ondragleave = () => x.classList.remove('drop-target');
      x.ondrop = e => {
        e.preventDefault(); x.classList.remove('drop-target');
        const data = JSON.parse(e.dataTransfer.getData('application/x-fs-drag') || 'null');
        if (data) fsDropMove(data, x.dataset.nav, e.ctrlKey);
      };
    }
  });
  el.querySelector('#xBack').onclick = () => {
    if (!navBack.length) return;
    navFwd.push(filesDir);
    filesDir = navBack.pop(); filesSelSet = new Set(); filesSel = null;
    uiSet('navState', { back: navBack.slice(-20), fwd: navFwd.slice(-20) });
    persistShell(); audio.click(); rerender();
  };
  el.querySelector('#xFwd').onclick = () => {
    if (!navFwd.length) return;
    navBack.push(filesDir);
    filesDir = navFwd.pop(); filesSelSet = new Set(); filesSel = null;
    uiSet('navState', { back: navBack.slice(-20), fwd: navFwd.slice(-20) });
    persistShell(); audio.click(); rerender();
  };
  el.querySelector('#xUp').onclick = () => {
    const p = fsParent(filesDir);
    if (p) { audio.click(); navTo(p); rerender(); }
  };
  rbWireBinDrop(el);   // ADR-20: kéo item vào "Recycle Bin" sidebar = delete
}

// icon sidebar/tile theo known folder (ADR-7 — dùng chung sidebar + Home + This PC)
function navIco(name, size = 14) {
  return name === 'Pictures' ? fi('view', size) : name === 'Downloads' ? fi('download', size)
    : name === 'Desktop' ? fi('pc', size) : name === 'Music' ? fi('music', size)
    : name === 'Videos' ? fi('video', size) : name === 'OneDrive' ? fi('cloud', size) : fi('file', size);
}
function renderFiles(el, s) {
  const roots = ['Desktop', 'Documents', 'Downloads', 'Music', 'Pictures', 'Videos'];
  filesDir = fsCanon(filesDir) || 'Documents';                 // ADR-2: mọi path qua canon
  if (!fsResolve(s.fs, filesDir)) { filesDir = 'Documents'; navBack = []; navFwd = []; }
  filesSort = curSortOf(filesDir);            // ADR-7: sort per-folder (derived mỗi render)
  const isThisPC = filesDir === 'This PC';
  const isVirtual = fsIsVirtual(filesDir);
  const writable = fsWritable(filesDir);                        // ADR-2: writable-gate
  const searching = !!filesQuery;
  let rawItems = fsList(s.fs, filesDir);
  // path ảo C:/Users/user → children reference sang root thật để list đúng số item
  if (filesDir === 'C:/Users/user')
    rawItems = USER_ROOTS_X.map(r => ({ name: r, type: 'folder', virtual: true, real: r,
      children: fsList(s.fs, r) }));
  // ═══ ADR-7: SEARCH ĐỆ QUY subtree (như Explorer thật) — item mang __dir gốc ═══
  if (searching) {
    // ADR-22: duyệt qua searchFsWalk (cửa duy nhất) — test name-substring GIỮ NGUYÊN hành vi Explorer
    const q = filesQuery.toLowerCase();
    const test = f => f.name.toLowerCase().includes(q);
    if (filesDir === 'Home' || isThisPC) rawItems = searchFsWalk([...USER_ROOTS_X, 'D:'], test);
    else if (isVirtual) rawItems = rawItems.filter(test);
    else rawItems = searchFsWalk([filesDir], test);
  }
  // ADR-6: FILTER BY loại
  if (filesFilter === 'folders') rawItems = rawItems.filter(f => f.type === 'folder');
  else if (filesFilter === 'images') rawItems = rawItems.filter(f => /\.(png|jpg|jpeg|gif|bmp|webp)$/i.test(f.name));
  else if (filesFilter === 'documents') rawItems = rawItems.filter(f => f.type !== 'folder' && !/\.(png|jpg|jpeg|gif|bmp|webp)$/i.test(f.name));
  const items = sortedItems(rawItems);
  const isTrash = filesDir === 'Trash';
  // ADR-20 migration on-render: entry format cũ (thiếu rbId/delTime) stamp trước khi
  // user thao tác — store.set trong stamp trigger đúng MỘT re-render (idempotent guard trong hàm)
  if (isTrash) setTimeout(rbStampMissing, 0);
  // ADR-20: identity trong bin = rbId (tên KHÔNG unique trong Recycle Bin)
  const K = f => (isTrash && f.rbId) ? f.rbId : f.name;
  const nSel = filesSelSet.size;
  const rootName = filesDir.split('/')[0];
  const selBytes = items.filter(f => filesSelSet.has(K(f)) && f.type !== 'folder')
    .reduce((n, f) => n + Math.max(1, Math.ceil((f.content || '').length / 1024)), 0);
  const arrow = k => filesSort.by === k
    ? `<span class="exp-sarr">${fi(filesSort.asc ? 'chevU' : 'chevD', 9)}</span>` : '';
  // ═══ ADR-2: BREADCRUMB THẬT — mỗi segment là path canonical điều hướng được ═══
  const crumbSegs = (() => {
    if (isTrash) return [['Recycle Bin', null]];
    if (isThisPC) return [['This PC', 'This PC']];
    if (filesDir === 'Home') return [['Home', 'Home']];
    if (filesDir === 'Network') return [['Network', 'Network']];
    if (filesDir === 'OneDrive' || filesDir.startsWith('OneDrive/')) {
      const parts0 = filesDir.split('/');
      const segs0 = [['OneDrive', 'OneDrive']];
      let a0 = 'OneDrive';
      for (const r of parts0.slice(1)) { a0 += '/' + r; segs0.push([r, a0]); }
      return segs0;
    }
    if (filesDir.startsWith('D:')) {
      const rest = filesDir === 'D:' ? [] : filesDir.slice(3).split('/');
      const segs = [['This PC', 'This PC'], ['Data (D:)', 'D:']];
      let acc = 'D:';
      for (const r of rest) { acc += '/' + r; segs.push([r, acc]); }
      return segs;
    }
    if (filesDir === 'C:') return [['This PC', 'This PC'], ['Local Disk (C:)', 'C:']];
    if (filesDir.startsWith('C:/')) {
      const rest = filesDir.slice(3).split('/');
      const segs = [['This PC', 'This PC'], ['Local Disk (C:)', 'C:']];
      let acc = 'C:';
      for (const r of rest) { acc += '/' + r; segs.push([r, acc]); }
      return segs;
    }
    // known folder: This PC › Documents › … (đúng Win11, không phơi C:/Users/user)
    const segs = [['This PC', 'This PC']];
    const parts = filesDir.split('/');
    let acc = '';
    for (const r0 of parts) { acc = acc ? acc + '/' + r0 : r0; segs.push([r0, acc]); }
    return segs;
  })();
  // ADR-7: status count đúng cho view đặc biệt (This PC = 6 folders + 2 drives; Home = tiles + recent)
  const statCount = isThisPC && !searching ? 8
    : filesDir === 'Home' && !searching
    ? qaPins.filter(r => fsResolve(s.fs, r)).length
      + uiGet('recentFiles', []).filter(r => fsList(s.fs, r.dir).some(x => x.name === r.name)).slice(0, 8).length
    : items.length;
  const crumbHtml = crumbSegs.map(([label, target]) =>
    `<span class="crumb-seg ${target ? '' : 'dis'}" ${target ? `data-nav="${escT(target)}"` : ''}>${esc(label)}</span>`)
    .join('<span class="crumb-chev">' + fi('chevR', 9) + '</span>');
  el.innerHTML = `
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
      <button id="xSort" ${(isThisPC || filesDir === 'Home') && !searching ? 'disabled' : ''}>${fi('sort', 14)} Sort ${fi('chevD', 9)}</button>
      <button id="xView">${fi('view', 14)} View ${fi('chevD', 9)}</button>
      ${searching ? `<button id="xFilter">${fi('filter', 14)} Filter ${fi('chevD', 9)}</button>` : ''}
      <div class="sep"></div>
      <button id="xMore" title="See more">${fi('more', 15)}</button>
    </div>
    <div class="exp-crumb">
      <button class="exp-nav-btn" id="xBack" ${navBack.length ? '' : 'disabled'} title="Back (Alt+Left)">${fi('arrowL', 15)}</button>
      <button class="exp-nav-btn" id="xFwd" ${navFwd.length ? '' : 'disabled'} title="Forward (Alt+Right)">${fi('arrowR', 15)}</button>
      <button class="exp-nav-btn" id="xUp" ${fsParent(filesDir) || (!isTrash && filesDir !== rootName) ? '' : 'disabled'} title="Up (Alt+Up)">${fi('arrowU', 15)}</button>
      <div class="crumb-pill" id="xCrumb" title="Click to edit address">${fc('thispc', 15)} ${crumbHtml}</div>
      <div class="crumb-search"><span>${fi('search', 12)}</span>
        <input id="xSearch" placeholder="Search ${esc(isTrash ? 'Recycle Bin' : filesDir === 'D:' ? 'Data (D:)' : filesDir === 'C:' ? 'Local Disk (C:)' : filesDir === 'This PC' ? 'This PC' : filesDir === 'Home' ? 'Home' : filesDir.split('/').pop())}" value="${esc(filesQuery)}"></div>
    </div>
    <div class="exp-body">
      <div class="exp-nav">
        <div data-nav="Home" class="${filesDir === 'Home' ? 'sel' : ''}">${fi('home', 14)} Home</div>
        <div data-nav="OneDrive" class="${rootName === 'OneDrive' && !isTrash ? 'sel' : ''}">${fi('cloud', 14)} OneDrive - Personal</div><div class="navsep"></div>
        ${qaPins.filter(dd => fsResolve(s.fs, dd)).map(dd => {
          const nm0 = dd.split('/').pop();
          return `<div data-nav="${escT(dd)}" class="${filesDir === dd && !isTrash ? 'sel' : ''}" title="${escT(fsDisplayPath(dd))}">
          ${navIco(nm0)} ${esc(nm0)} <span class="qa-pin">${fi('pin', 11)}</span></div>`; }).join('')}
        <div class="navsep"></div>
        <div data-nav="Trash" class="${isTrash ? 'sel' : ''}">${fc(dirList('Trash').length ? 'recycleFull' : 'recycleEmpty', 15)} Recycle Bin</div>
        <div data-nav="This PC" class="${isThisPC ? 'sel' : ''}">${fi('pc', 14)} This PC</div>
        ${roots.map(dd => `<div data-nav="${dd}" class="${filesDir === dd && !isTrash ? 'sel' : ''}" style="padding-left:26px">${navIco(dd)} ${dd}</div>`).join('')}
        <div data-nav="C:" class="${rootName === 'C:' ? 'sel' : ''}" style="padding-left:26px">${fc('driveC', 15)} Local Disk (C:)</div>
        <div data-nav="D:" class="${rootName === 'D:' ? 'sel' : ''}" style="padding-left:26px">${fc('driveD', 15)} Data (D:)</div>
        <div class="navsep"></div>
        <div data-nav="Network" class="${filesDir === 'Network' ? 'sel' : ''}">${fi('globe', 14)} Network</div>
      </div>
      <div class="exp-main">
        ${filesView === 'details' && isTrash ? `
        <div class="exp-head" style="grid-template-columns:minmax(140px,1fr) minmax(150px,1fr) 150px 70px 110px">
          <span class="exp-col" data-sort="name">Name${arrow('name')}</span>
          <span class="exp-col" data-sort="origin">Original Location${arrow('origin')}</span>
          <span class="exp-col" data-sort="deleted">Date Deleted${arrow('deleted')}</span>
          <span class="exp-col" data-sort="size">Size${arrow('size')}</span>
          <span class="exp-col" data-sort="type">Item type${arrow('type')}</span>
        </div>` : filesView === 'details' && !((isThisPC || filesDir === 'Home') && !searching) ? `
        <div class="exp-head" style="grid-template-columns:minmax(150px,1fr) ${colWidths.date}px ${colWidths.type}px ${colWidths.size}px">
          <span class="exp-col" data-sort="name">Name${arrow('name')}<span class="col-rs" data-col="name"></span></span>
          <span class="exp-col" data-sort="date">Date modified${arrow('date')}<span class="col-rs" data-col="date"></span></span>
          <span class="exp-col" data-sort="type">Type${arrow('type')}<span class="col-rs" data-col="type"></span></span>
          <span class="exp-col" data-sort="size">Size${arrow('size')}</span>
        </div>` : ''}
        <div id="xList" class="${filesView !== 'details' ? 'exp-icons exp-icons-' + filesView : ''}"></div>
      </div>
      ${expPane !== 'none' && !isThisPC && filesDir !== 'Home' ? '<div class="exp-pane" id="xPane"></div>' : ''}
    </div>
    <div class="exp-status"><span>${statCount} item${statCount === 1 ? '' : 's'}${
      nSel ? `&nbsp; | &nbsp;${nSel} item${nSel === 1 ? '' : 's'} selected ${selBytes ? selBytes + ' KB' : ''}` : ''}</span>
      <span class="exp-status-right">
        <button class="st-view ${filesView === 'details' ? 'on' : ''}" data-sv="details" title="Details view">${fi('sort', 13)}</button>
        <button class="st-view ${filesView === 'large' ? 'on' : ''}" data-sv="large" title="Large thumbnails view">${fi('view', 13)}</button>
      </span></div>`;

  const setSel = names => {
    filesSelSet = new Set(names);
    filesSel = names.length ? names[names.length - 1] : null;
  };
  const rerender = () => renderAppBody('files', el);
  wireExplorerNav(el, s);   // ADR-2: nav dùng chung (address bar/sidebar/back-fwd-up/breadcrumb)
  el.querySelectorAll('.exp-col').forEach(h => h.onclick = e => {
    if (e.target.closest('.col-rs')) return;   // đang kéo resize thì không sort
    const k = h.dataset.sort;
    const cur = curSortOf(filesDir);           // ADR-7: sort per-folder qua source of truth
    setSortOf(filesDir, cur.by === k ? { by: k, asc: !cur.asc } : { by: k, asc: true });
  });
  // ═══ ADR-7: TOOLBAR DROPDOWNS — Sort/View/Filter/More dùng menu builders chung ═══
  const ddBtn = (id, items) => { const b = el.querySelector(id); if (!b) return;
    b.onclick = () => { const r = b.getBoundingClientRect(); audio.click(); showCtxMenu(r.left, r.bottom + 4, items); }; };
  ddBtn('#xSort', sortMenuItems(filesDir));
  ddBtn('#xView', viewMenuItems());
  ddBtn('#xFilter', filterMenuItems());
  ddBtn('#xMore', [
    ...(isTrash ? [] : [{ icon: 'check', label: 'Select all', shortcut: 'Ctrl+A', action: () => { setSel(items.map(x => x.name)); rerender(); } },
    { icon: 'view', label: 'Invert selection', action: () => { setSel(items.filter(x => !filesSelSet.has(x.name)).map(x => x.name)); rerender(); } },
    { label: 'Select none', action: () => { setSel([]); rerender(); } },
    { sep: true }]),
    ...(isTrash ? [
      { icon: 'delete', label: 'Empty Recycle Bin', disabled: !items.length, action: () => rbEmpty() },
      { icon: 'restore', label: 'Restore all items', disabled: !items.length, action: () => rbRestoreAll() },
      { sep: true }] : []),
    { icon: 'info', label: 'Properties', shortcut: 'Alt+Enter', disabled: nSel !== 1,
      action: () => { const f0 = items.find(x => filesSelSet.has(isTrash && x.rbId ? x.rbId : x.name));
        if (f0) { isTrash ? rbItemProps(f0) : showProperties(f0, f0.__dir || filesDir); } } },
    { icon: 'folder', label: 'Options', disabled: true },
  ]);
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
  // ═══ ADR-6: HOME = Quick access (pinned folders) + Recent files (dữ liệu thật) ═══
  if (filesDir === 'Home' && !searching) {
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
    const fmtGB = b => (b / (1024 ** 3)).toFixed(1) + ' GB';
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
  const icoSize = filesView === 'large' ? 48 : filesView === 'medium' ? 34 : isTiles ? 32 : 18;
  // PASS3 P1: group persist theo folder
  filesGroup = filesGroupByDir[filesDir] || 'none';
  const renderRow = (f, idx) => {
    const fdir = f.__dir || filesDir;          // ADR-7: item từ search mang thư mục gốc
    const row = document.createElement('div');
    row.dataset.idx = idx;
    const isCut = clipboard?.cut && clipboard.fromDir === fdir &&
      clipboard.files?.some(cf => (isTrash ? cf.rbId === f.rbId : cf.name === f.name));   // ADR-20
    row.className = (iconMode ? 'exp-tile' : 'exp-row') + (filesSelSet.has(K(f)) ? ' sel' : '') + (isCut ? ' cutted' : '');
    if (!iconMode) row.style.gridTemplateColumns = isTrash
      ? 'minmax(140px,1fr) minmax(150px,1fr) 150px 70px 110px'
      : `minmax(150px,1fr) ${colWidths.date}px ${colWidths.type}px ${colWidths.size}px`;
    const icoHtml = f.type === 'folder' ? fc('folder', icoSize) : ffile(f.name, icoSize);
    if (renaming === f.name) {
      row.innerHTML = iconMode
        ? `${icoHtml}<input class="ren-input ren-tile" value="${esc(f.name)}">`
        : `<span class="nm">${icoHtml}
        <input class="ren-input" value="${esc(f.name)}"></span>
        <span>${fmtMTime(f)}</span><span>${entryTypeName(f)}</span><span></span>`;
      const inp = row.querySelector('.ren-input');
      setTimeout(() => { inp.focus(); const d = f.name.lastIndexOf('.'); inp.setSelectionRange(0, f.type === 'folder' ? f.name.length : (d > 0 ? d : f.name.length)); }, 20);
      inp.onkeydown = e => {
        e.stopPropagation();
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { renaming = null; rerender(); }
      };
      inp.onblur = commit;
      function commit() {
        const nv = inp.value.trim();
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
          const applyRename = () => {
            store.set(st => withDir(st, fdir, ch => {
              const ff = ch.find(x => x.name === f.name);
              if (ff) { ff.name = nv; ff.mtime = Date.now(); }
            }));
            pushUndo({ type: 'rename', dir: fdir, from: f.name, to: nv });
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
        ? `${icoHtml}<span class="tile2"><span class="tile2-nm">${esc(f.name)}</span>
            <small>${entryTypeName(f)}${f.type === 'folder' ? '' : ' · ' + Math.max(1, Math.ceil((f.content || '').length / 1024)) + ' KB'}</small></span>`
        : iconMode
        ? `${icoHtml}<span class="tile-nm">${esc(f.name)}</span>`
        : isTrash
        ? `<span class="nm">${icoHtml} <span class="nm-t">${esc(f.name)}</span></span>
        <span title="${escT(fsDisplayPath(f.origin || 'Documents'))}">${esc(fsDisplayPath(f.origin || 'Documents'))}</span>
        <span>${fmtMTime({ mtime: f.delTime })}</span>
        <span>${f.type === 'folder' ? '' : Math.max(1, Math.ceil(rbSize(f) / 1024)) + ' KB'}</span>
        <span>${entryTypeName(f)}</span>`
        : `<span class="nm">${icoHtml} <span class="nm-t">${esc(f.name)}${searching ? `<small class="srch-loc">${esc(fsDisplayPath(fdir))}</small>` : ''}</span></span>
        <span>${fmtMTime(f)}</span><span>${entryTypeName(f)}</span>
        <span>${f.type === 'folder' ? '' : Math.max(1, Math.ceil((f.content || '').length / 1024)) + ' KB'}</span>`;
      row.onclick = e => {
        if (e.ctrlKey) {
          const ns = new Set(filesSelSet);
          ns.has(K(f)) ? ns.delete(K(f)) : ns.add(K(f));
          filesSelSet = ns; filesSel = K(f);
        } else if (e.shiftKey && filesSel) {
          const ai = items.findIndex(x => K(x) === filesSel);
          const [lo, hi] = ai < idx ? [ai, idx] : [idx, ai];
          filesSelSet = new Set(items.slice(lo, hi + 1).map(K));
        } else {
          setSel([K(f)]);
        }
        filesAnchor = filesSel;               // ADR-7: anchor keyboard
        rerender();
      };
      row.ondblclick = () => { isTrash ? rbItemProps(f) : openEntry(f, fdir); };   // ADR-20: bin không mở file
      row.oncontextmenu = e => {
        e.preventDefault(); e.stopPropagation();
        if (!filesSelSet.has(K(f))) { setSel([K(f)]); rerender(); }
        showCtxMenu(e.clientX, e.clientY, fileCtxItems(f, fdir));
      };
      // ═══ P2: DRAG/DROP — kéo file/folder vào folder khác (move; Ctrl = copy) ═══
      row.draggable = true;
      row.ondragstart = e => {
        // kéo cả selection nếu row nằm trong selection (search: chỉ row này — mỗi item 1 dir)
        const names = !searching && filesSelSet.has(K(f)) ? [...filesSelSet] : [K(f)];
        e.dataTransfer.setData('application/x-fs-drag', JSON.stringify({ names, fromDir: fdir }));
        e.dataTransfer.effectAllowed = 'copyMove';
        // drag preview: icon + tên (Win11 hiện ghost của item)
        const ghost = document.createElement('div');
        ghost.className = 'drag-ghost';
        ghost.innerHTML = `${f.type === 'folder' ? fc('folder', 20) : ffile(f.name, 20)} ${esc(names.length > 1 ? names.length + ' items' : f.name)}`;
        document.body.appendChild(ghost);
        e.dataTransfer.setDragImage(ghost, 12, 12);
        setTimeout(() => ghost.remove(), 0);
      };
      if (f.type === 'folder' && !isTrash && fsWritable(fdir + '/' + f.name)) {
        row.ondragover = e => {
          if (![...e.dataTransfer.types].includes('application/x-fs-drag')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
          row.classList.add('drop-target');
        };
        row.ondragleave = () => row.classList.remove('drop-target');
        row.ondrop = e => {
          e.preventDefault(); row.classList.remove('drop-target');
          const data = JSON.parse(e.dataTransfer.getData('application/x-fs-drag') || 'null');
          if (data) fsDropMove(data, fdir + '/' + f.name, e.ctrlKey);
        };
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
  // marquee: pointerdown vùng trống → khung chọn; item giao khung = selected
  mainEl.onpointerdown = e => {
    if (e.button !== 0) return;
    if (e.target.closest(ITEM_SEL) || e.target.closest('.exp-head') || e.target.closest('.exp-group-head') || e.target.closest('.ren-input')) return;
    const mr = mainEl.getBoundingClientRect();
    const x0 = e.clientX - mr.left + mainEl.scrollLeft, y0 = e.clientY - mr.top + mainEl.scrollTop;
    let box = null, moved = false;
    const base = e.ctrlKey ? new Set(filesSelSet) : new Set();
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
      filesSelSet = hit;
      filesSel = [...hit].pop() || null;
    };
    const onUp = () => {
      removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp);
      if (box) { box.remove(); rerender(); }
    };
    addEventListener('pointermove', onMove); addEventListener('pointerup', onUp);
  };
  mainEl.onclick = e => {
    if (e.target.closest(ITEM_SEL) || e.target.closest('.exp-head') || e.target.closest('.exp-group-head')) return;
    if (filesSelSet.size) { setSel([]); rerender(); }
  };
  mainEl.oncontextmenu = e => {
    if (e.target.closest(ITEM_SEL)) return;
    e.preventDefault();
    showCtxMenu(e.clientX, e.clientY, bgCtxItems(filesDir));
  };
  const selFiles = () => items.filter(x => filesSelSet.has(K(x)));
  const deleteSel = () => {
    if (!filesSelSet.size) return;
    const sel = selFiles();
    // ADR-20: bin = purge (confirm trong rbPurge), ngoài = recycle qua pipeline
    if (isTrash) { rbPurge(sel.map(f => f.rbId)).then(ok => { if (ok) setSel([]); }); return; }
    rbDelete(sel.map(f => ({ name: f.name, dir: f.__dir || filesDir }))).then(ok => { if (ok) setSel([]); });
  };
  el.tabIndex = 0;
  el.onkeydown = e => {
    e.stopPropagation();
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
    if (e.altKey && e.key === 'Enter' && sel.length === 1) { e.preventDefault(); isTrash ? rbItemProps(sel[0]) : showProperties(sel[0], sel[0].__dir || filesDir); return; }
    if (e.key === 'Enter' && sel.length === 1) { isTrash ? rbItemProps(sel[0]) : openEntry(sel[0], sel[0].__dir || filesDir); return; }
    if (e.key === 'F2' && sel.length === 1 && !isTrash) { renaming = sel[0].name; rerender(); }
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
      const cur = filesSel ? items.findIndex(x => K(x) === filesSel) : -1;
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
          filesSelSet = new Set(items.slice(lo, hi + 1).map(K));
          filesSel = K(tgt);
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
        rbDelete(sel.map(x => ({ name: x.name, dir: x.__dir || filesDir })), { permanent: true }).then(ok => { if (ok) setSel([]); });
      else deleteSel();
    }
    if (e.ctrlKey && e.key === 'a') { e.preventDefault(); setSel(items.map(K)); rerender(); }
    if (e.ctrlKey && e.key === 'c' && sel.length && !isTrash) setClipboard(sel.map(x => structuredClone(x)), false, sel[0]?.__dir || filesDir);
    if (e.ctrlKey && e.key === 'x' && sel.length && writable) { setClipboard(sel.map(x => structuredClone(x)), true, sel[0]?.__dir || filesDir); rerender(); }
    if (e.ctrlKey && e.key === 'v' && clipboard && !isTrash) pasteClipboard(filesDir);
    if (e.ctrlKey && e.shiftKey && (e.key === 'C' || e.key === 'c') && sel.length) {
      e.preventDefault();   // Copy as path (Win11)
      navigator.clipboard?.writeText(sel.map(x => `"${fsDisplayPath(x.__dir || filesDir)}\\${x.name}"`).join('\n')).catch(() => {});
      return;
    }
    if ((e.ctrlKey && e.key === 'l') || (e.altKey && e.key === 'd')) {
      e.preventDefault(); el.querySelector('#xCrumb')?.click(); return;   // Ctrl+L/Alt+D = address bar
    }
    if (e.ctrlKey && e.key === 'z') { e.preventDefault(); doUndo(); }
    if (e.ctrlKey && e.key === 'w') { e.preventDefault(); windows.get('files')?.el.querySelector('[data-c="x"]').click(); }
    if (e.ctrlKey && e.shiftKey && e.key === 'N' && !isTrash && writable) { e.preventDefault(); newEntry(filesDir, 'folder'); }
  };
  el.querySelector('#xNew').onclick = e => {
    const r = e.currentTarget.getBoundingClientRect();
    showCtxMenu(r.left, r.bottom + 4, [
      { icon: 'foldernew', label: 'Folder', shortcut: 'Ctrl+Shift+N', action: () => newEntry(filesDir, 'folder') },
      { icon: 'link', label: 'Shortcut', action: () => createShortcutInto(filesDir) },
      { sep: true },
      { icon: 'file', label: 'Text Document', action: () => newEntry(filesDir, 'file') },
    ]);
  };
  const q = sel => el.querySelector(sel);
  if (q('#xCut')) q('#xCut').onclick = () => {
    const sel = selFiles(); if (!sel.length) return;
    setClipboard(sel.map(x => structuredClone(x)), true, sel[0].__dir || filesDir);
    rerender();
  };
  if (q('#xCopy')) q('#xCopy').onclick = () => {
    const sel = selFiles(); if (!sel.length) return;
    setClipboard(sel.map(x => structuredClone(x)), false, sel[0].__dir || filesDir);
    rerender();
  };
  if (q('#xPaste')) q('#xPaste').onclick = () => pasteClipboard(filesDir);
  if (q('#xRen')) q('#xRen').onclick = () => {
    if (filesSelSet.size === 1) { renaming = [...filesSelSet][0]; rerender(); }
  };
  if (q('#xDel')) q('#xDel').onclick = deleteSel;
  if (q('#xRestore')) q('#xRestore').onclick = async () => {
    if (!filesSelSet.size) return;
    // ADR-20: selection trong bin = rbIds; restore qua pipeline (recreate + collision protocol)
    const ok = await rbRestore([...filesSelSet]);
    if (ok) setSel([]);
  };
  // ═══ ADR-7: PREVIEW/DETAILS PANE (Alt+P / Alt+Shift+P như Win11) ═══
  const paneEl = el.querySelector('#xPane');
  if (paneEl) {
    const f0 = items.find(x => K(x) === filesSel) || (nSel === 1 ? selFiles()[0] : null);
    if (!f0) {
      paneEl.innerHTML = `<div class="pane-empty">${expPane === 'preview' ? 'Select a file to preview.' : 'Select a single file to get more information.'}</div>`;
    } else if (expPane === 'preview') {
      const isImg0 = /\.(png|jpe?g|gif|bmp|webp)$/i.test(f0.name);
      paneEl.innerHTML = f0.type === 'folder'
        ? `<div class="pane-center">${fc('folder', 72)}<div class="pane-nm">${esc(f0.name)}</div></div>`
        : isImg0
        ? `<div class="pane-center">${ffile(f0.name, 72)}<div class="pane-nm">${esc(f0.name)}</div><small class="pane-sub">No preview available.</small></div>`
        : `<pre class="pane-text">${esc((f0.content || '').slice(0, 4000)) || '<i>(empty file)</i>'}</pre>`;
    } else {
      const a0 = f0.type === 'folder' ? null : fileAssoc(f0.name);
      const kb0 = f0.type === 'folder' ? (f0.children || []).length + ' items' : Math.max(1, Math.ceil((f0.content || '').length / 1024)) + ' KB';
      paneEl.innerHTML = `
        <div class="pane-center">${f0.type === 'folder' ? fc('folder', 56) : ffile(f0.name, 56)}
          <div class="pane-nm">${esc(f0.name)}</div>
          <small class="pane-sub">${f0.type === 'folder' ? 'File folder' : a0.typeName}</small></div>
        <div class="pane-rows">
          <div><span>Date modified:</span><b>${fmtMTime(f0)}</b></div>
          <div><span>Size:</span><b>${kb0}</b></div>
          ${f0.type === 'folder' ? '' : `<div><span>Opens with:</span><b>${a0.opensWith || '—'}</b></div>`}
          <div><span>Location:</span><b>${esc(fsDisplayPath(f0.__dir || filesDir))}</b></div>
          <div><span>Availability:</span><b>Available on this device</b></div>
        </div>`;
    }
  }
  if (q('#xEmpty')) q('#xEmpty').onclick = () => rbEmpty();   // ADR-20
}

// ---------------- Notepad (P4: menu THẬT + shortcuts + dirty state) ----------------
// ═══════════════ NOTEPAD (ADR-14 REBUILD) ═══════════════
// Document model: npBuf (working buffer) + notepadFile binding; dirty = DERIVED.
// Render: full chỉ khi mount/đổi file; view changes = partial (buffer+cursor+undo sống).
// Close = HOT-EXIT (Notepad Win11 "continue previous session") — npSession persist.
let npBuf = null;               // null = chưa hydrate cho file hiện tại
// ADR-14: API cho Registry openFile (mirror ideOpenExternal) — mở file khi cửa sổ ĐANG mở
// cũng phải đổi document (launch() chỉ restoreWin, không re-render body)
function npOpenExternal(dir, name) {
  notepadFile = { dir, name };
  npBuf = null;                  // buffer hydrate lại từ file mới
  npFind = { open: false, replace: false, q: '', r: '', mcase: false };
  persistShell();
  uiSet('npSession', { file: notepadFile, buf: null });
  launch('notepad');
  const w = windows.get('notepad');
  if (w) renderAppBody('notepad', w.el.querySelector('.app-body'));
}
let npView = null;              // {zoom,wrap,statusBar,font,fontSize} — lazy hydrate
let npFind = { open: false, replace: false, q: '', r: '', mcase: false };
const NP_FONTS = ['Consolas', 'Cascadia Mono', 'Segoe UI', 'Courier New'];
function npViewGet() {
  if (!npView) npView = uiGet('npView', null) || { zoom: 100, wrap: true, statusBar: true, font: 'Consolas', fontSize: 13 };
  return npView;
}
function npFindFile(st) {
  if (!notepadFile || !notepadFile.name) return null;
  return fsList(st.fs, notepadFile.dir).find(x => x.type !== 'folder' && x.name === notepadFile.name) || null;
}
function npDiskText() { const f = npFindFile(store.get()); return f ? (f.content || '') : null; }
// dirty DERIVED — không flag rời (ADR-14)
function npIsDirty() {
  if (npBuf === null) return false;
  const disk = npDiskText();
  return disk === null ? npBuf !== '' : npBuf !== disk;
}
function npPersistSession() {
  uiSet('npSession', { file: notepadFile, buf: npIsDirty() ? npBuf : null });
}
function renderNotepad(el, s) {
  const v = npViewGet();
  // hydrate buffer: session hot-exit → disk → ''
  if (npBuf === null) {
    const sess = uiGet('npSession', null);
    if (sess && JSON.stringify(sess.file) === JSON.stringify(notepadFile) && sess.buf !== null && sess.buf !== undefined) npBuf = sess.buf;
    else npBuf = npDiskText() ?? '';
  }
  const title = () => (notepadFile?.name || 'Untitled') + (npIsDirty() ? ' \u25cf' : '');
  el.innerHTML = `
    <div class="np-menu">
      <span data-m="file">File</span><span data-m="edit">Edit</span><span data-m="view">View</span>
      <span class="np-gear" id="npGear" title="Settings">${fi('gear', 13)}</span>
      <span class="np-title" style="margin-left:auto;color:#8a95a3;font-size:11.5px">${esc(title())}</span>
    </div>
    <div class="np-findbar" id="npFindBar" style="display:${npFind.open ? '' : 'none'}"></div>
    <textarea class="np-area" id="npArea" spellcheck="false"></textarea>
    <div class="np-status" id="npStatus" style="display:${v.statusBar ? '' : 'none'}"></div>`;
  const ta = el.querySelector('#npArea');
  ta.value = npBuf;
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
  const refreshTitle = () => { const t = el.querySelector('.np-title'); if (t) t.textContent = title(); };
  const refreshStatus = () => {
    const stEl = el.querySelector('#npStatus');
    if (!stEl) return;
    const upto = ta.value.slice(0, ta.selectionStart);
    const ln = upto.split('\n').length;
    const col = upto.length - upto.lastIndexOf('\n');
    stEl.innerHTML = `<span id="npLnCol">Ln ${ln}, Col ${col}</span>
      <span style="margin-left:auto">${ta.value.length} characters</span>
      <span>${npViewGet().zoom}%</span><span>Windows (CRLF)</span><span>UTF-8</span>`;
  };
  const setZoom = z => { npViewGet().zoom = Math.max(10, Math.min(500, z)); uiSet('npView', npView); applyView(); };
  // ─── document ops ───
  const doSave = async () => {
    audio.click();
    if (!notepadFile || !notepadFile.name) { await doSaveAs(); return; }
    if (!fsWritable(notepadFile.dir)) { await doSaveAs(); return; }   // ADR-5 guard giữ
    store.set(st => {
      const ff = npFindFile(st);
      if (ff) { ff.content = ta.value; ff.mtime = Date.now(); }
      else withDir(st, notepadFile.dir, ch => ch.push({ name: notepadFile.name, type: 'file', content: ta.value, mtime: Date.now() }));
    });
    npBuf = ta.value;
    npPersistSession(); refreshTitle();
  };
  const doSaveAs = async () => {
    const res = await w11Dialog({
      title: 'Save As', icon: 'paste',
      body: `<div style="margin-bottom:6px;color:#5f6b78">Save in: <b>C:\\Users\\user\\Documents</b></div>File name:`,
      input: { value: notepadFile?.name || '*.txt', select: 'stem' },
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
    const exists = fsList(store.get().fs, 'Documents').some(x => x.name === name);
    if (exists && name !== notepadFile?.name) {
      const ow = await w11Dialog({ title: 'Confirm Save As', icon: 'copy',
        body: `<b>${esc(name)}</b> already exists.<br>Do you want to replace it?`,
        buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
      if (ow !== 'yes') return false;
    }
    notepadFile = { dir: 'Documents', name };
    store.set(st => withDir(st, 'Documents', ch => {
      const ex = ch.find(x => x.name === name);
      if (ex) { ex.content = ta.value; ex.mtime = Date.now(); }
      else ch.push({ name, type: 'file', content: ta.value, mtime: Date.now() });
    }));
    npBuf = ta.value;
    persistShell(); npPersistSession(); refreshTitle();
    return true;
  };
  // ═══ SAVE-GUARD pipeline (ADR-14): New/Open khi dirty → Save/Don't Save/Cancel ═══
  const npGuardDirty = async () => {
    npBuf = ta.value;
    if (!npIsDirty()) return true;
    const v2 = await w11Dialog({ title: 'Notepad', icon: 'notepad',
      body: `Do you want to save changes to <b>${esc(notepadFile?.name || 'Untitled')}</b>?`,
      buttons: [{ label: 'Save', primary: true, value: 'save' }, { label: "Don't Save", value: 'nosave' }, { label: 'Cancel', value: 'cancel' }] });
    if (v2 === 'cancel' || v2 === undefined) return false;
    if (v2 === 'save') {
      if (notepadFile?.name && fsWritable(notepadFile.dir)) { await doSave(); return true; }
      return await doSaveAs();
    }
    return true;   // nosave
  };
  const openDoc = (dir, name) => {
    notepadFile = name ? { dir, name } : null;
    npBuf = null; npFind = { open: false, replace: false, q: '', r: '', mcase: false };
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
  const doOpen = async () => {
    if (!await npGuardDirty()) return;
    const docs = fsList(store.get().fs, 'Documents').filter(x => x.type !== 'folder');
    const recent = uiGet('recentFiles', []).filter(r => fsList(store.get().fs, r.dir).some(x => x.type !== 'folder' && x.name === r.name)).slice(0, 5);
    const r0 = el.querySelector('[data-m="file"]').getBoundingClientRect();
    showCtxMenu(r0.left, r0.bottom + 2, [
      ...(recent.length ? [
        { label: '<b style="font-size:11.5px;color:#5f6b78">Recent</b>', disabled: true },
        ...recent.map(r => ({ icon: 'file', label: esc(r.name), action: () => openDoc(r.dir, r.name) })),
        { sep: true }] : []),
      { label: '<b style="font-size:11.5px;color:#5f6b78">Documents</b>', disabled: true },
      ...(docs.length ? docs.map(d2 => ({ icon: 'file', label: esc(d2.name), action: () => openDoc('Documents', d2.name) }))
        : [{ label: '(empty)', disabled: true }]),
    ]);
  };
  // ═══ FIND / REPLACE BAR (Notepad 11) ═══
  const renderFindBar = () => {
    const fb = el.querySelector('#npFindBar');
    fb.style.display = npFind.open ? '' : 'none';
    if (!npFind.open) { ta.focus(); return; }
    fb.innerHTML = `
      <div class="np-find-row">
        <input id="npFq" placeholder="Find" value="${escT(npFind.q)}">
        <button id="npFPrev" title="Previous (Shift+F3)">${fi('chevU', 12)}</button>
        <button id="npFNext" title="Next (F3)">${fi('chevD', 12)}</button>
        <button id="npFCase" class="${npFind.mcase ? 'on' : ''}" title="Match case">Aa</button>
        <span id="npFCount"></span>
        <button id="npFClose" title="Close (Esc)">${fi('close', 12)}</button>
      </div>
      ${npFind.replace ? `<div class="np-find-row">
        <input id="npRq" placeholder="Replace with" value="${escT(npFind.r)}">
        <button id="npROne">Replace</button>
        <button id="npRAll">Replace All</button>
      </div>` : ''}`;
    const fq = fb.querySelector('#npFq');
    const matches = () => {
      const q = npFind.mcase ? npFind.q : npFind.q.toLowerCase();
      const hay = npFind.mcase ? ta.value : ta.value.toLowerCase();
      if (!q) return [];
      const out = []; let i = 0;
      while ((i = hay.indexOf(q, i)) >= 0 && out.length < 999) { out.push(i); i += q.length; }
      return out;
    };
    const updCount = () => {
      const m = matches();
      fb.querySelector('#npFCount').textContent = npFind.q ? (m.length ? `${m.length} matches` : 'No matches') : '';
    };
    const jump = dirn => {
      const m = matches();
      if (!m.length) { updCount(); return; }
      const cur = ta.selectionStart;
      let t;
      if (dirn > 0) t = m.find(x => x > cur - 1 && x >= (ta.selectionEnd === cur ? cur : cur + 1)) ?? m.find(x => x >= ta.selectionEnd) ?? m[0];
      else t = [...m].reverse().find(x => x < cur) ?? m[m.length - 1];
      ta.setSelectionRange(t, t + npFind.q.length);
      ta.blur(); ta.focus();   // scroll selection into view
      fq.focus();
      updCount(); refreshStatus();
    };
    fq.oninput = () => { npFind.q = fq.value; updCount(); };
    fq.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter') jump(1);
      if (e.key === 'Escape') { npFind.open = false; renderFindBar(); }
      if (e.key === 'F3') { e.preventDefault(); jump(e.shiftKey ? -1 : 1); }
    };
    fb.querySelector('#npFNext').onclick = () => jump(1);
    fb.querySelector('#npFPrev').onclick = () => jump(-1);
    fb.querySelector('#npFCase').onclick = () => { npFind.mcase = !npFind.mcase; renderFindBar(); };
    fb.querySelector('#npFClose').onclick = () => { npFind.open = false; renderFindBar(); };
    if (npFind.replace) {
      const rq = fb.querySelector('#npRq');
      rq.oninput = () => { npFind.r = rq.value; };
      rq.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') { npFind.open = false; renderFindBar(); } };
      fb.querySelector('#npROne').onclick = () => {
        if (!npFind.q) return;
        const selTxt = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        const eq = npFind.mcase ? selTxt === npFind.q : selTxt.toLowerCase() === npFind.q.toLowerCase();
        if (eq) { ta.setRangeText(npFind.r, ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
        jump(1);
      };
      fb.querySelector('#npRAll').onclick = () => {
        if (!npFind.q) return;
        const m = matches();
        if (!m.length) return;
        // thay từ cuối về đầu để giữ offset — qua setRangeText để textarea giữ undo
        for (let k = m.length - 1; k >= 0; k--) ta.setRangeText(npFind.r, m[k], m[k] + npFind.q.length);
        ta.dispatchEvent(new Event('input'));
        updCount();
      };
    }
    setTimeout(() => { fq.focus(); fq.setSelectionRange(fq.value.length, fq.value.length); }, 20);
  };
  const openFind = withReplace => {
    npFind.open = true; npFind.replace = withReplace;
    const selTxt = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    if (selTxt && !selTxt.includes('\n')) npFind.q = selTxt;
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
      { label: '<b style="font-size:11.5px;color:#5f6b78">Font family</b>', disabled: true },
      ...NP_FONTS.map(fnt => ({ label: fnt, check: v2.font === fnt, action: () => { v2.font = fnt; uiSet('npView', npView); applyView(); } })),
      { sep: true },
      { label: '<b style="font-size:11.5px;color:#5f6b78">Font size</b>', disabled: true },
      ...[11, 12, 13, 14, 16, 18].map(sz => ({ label: String(sz), check: v2.fontSize === sz, action: () => { v2.fontSize = sz; uiSet('npView', npView); applyView(); } })),
    ]);
  };
  // ═══ MENUS ═══
  const menus = {
    file: btn => showCtxMenu(btn.getBoundingClientRect().left, btn.getBoundingClientRect().bottom + 2, [
      { label: 'New', shortcut: 'Ctrl+N', action: doNew },
      { label: 'New window', shortcut: 'Ctrl+Shift+N', disabled: true },
      { label: 'Open\u2026', shortcut: 'Ctrl+O', action: doOpen },
      { label: 'Save', shortcut: 'Ctrl+S', action: doSave },
      { label: 'Save as\u2026', shortcut: 'Ctrl+Shift+S', action: doSaveAs },
      { sep: true },
      { label: 'Page setup\u2026', disabled: true },
      { label: 'Print\u2026', shortcut: 'Ctrl+P', disabled: true },
      { sep: true },
      { label: 'Exit', action: () => windows.get('notepad')?.el.querySelector('[data-c="x"]').click() },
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
      { label: 'Find next', shortcut: 'F3', disabled: !npFind.q, action: () => { if (npFind.open) el.querySelector('#npFNext')?.click(); } },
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
  el.querySelectorAll('.np-menu [data-m]').forEach(mb => mb.onclick = e => {
    e.stopPropagation(); audio.click(); menus[mb.dataset.m](mb);
  });
  // ═══ KEYBOARD ═══
  ta.onkeydown = e => {
    e.stopPropagation();
    if (e.ctrlKey && (e.key === 'c' || e.key === 'x')) {
      const t = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (t) clipPush('text', t, t);
    }
    if (e.ctrlKey && !e.shiftKey && e.key === 's') { e.preventDefault(); doSave(); return; }
    if (e.ctrlKey && e.shiftKey && e.key === 'S') { e.preventDefault(); doSaveAs(); return; }
    if (e.ctrlKey && e.key === 'o') { e.preventDefault(); doOpen(); return; }
    if (e.ctrlKey && e.key === 'n') { e.preventDefault(); doNew(); return; }
    if (e.ctrlKey && e.key === 'f') { e.preventDefault(); openFind(false); return; }
    if (e.ctrlKey && e.key === 'h') { e.preventDefault(); openFind(true); return; }
    if (e.ctrlKey && e.key === 'g') { e.preventDefault(); doGoTo(); return; }
    if (e.key === 'F3') { e.preventDefault(); if (npFind.open) (e.shiftKey ? el.querySelector('#npFPrev') : el.querySelector('#npFNext'))?.click(); return; }
    if (e.key === 'Escape' && npFind.open) { e.preventDefault(); npFind.open = false; renderFindBar(); return; }
    if (e.ctrlKey && (e.key === '=' || e.key === '+')) { e.preventDefault(); setZoom(npViewGet().zoom + 10); return; }
    if (e.ctrlKey && e.key === '-') { e.preventDefault(); setZoom(npViewGet().zoom - 10); return; }
    if (e.ctrlKey && e.key === '0') { e.preventDefault(); setZoom(100); return; }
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
    npBuf = ta.value;
    refreshTitle();
    npPersistSession();
    refreshStatus();
  };
  applyView();
  refreshStatus();
  if (npFind.open) renderFindBar();
}

// ═══════════════ CALCULATOR (ADR-15 COMPLETION) ═══════════════
// State machine tuần tự KHÔNG precedence (đúng Windows Standard: 2+3×4=20).
// Thêm: lastOp/lastB (repeated equals), memory register, history, display formatter.
const calc = { acc: null, op: null, out: '0', expr: '', fresh: true, done: false, lastOp: null, lastB: null };
let calcMem = null;          // memory register (MC/MR/MS/M+/M−) — persist
let calcHist = null;         // [{expr,result}] cap 20 — persist, lazy hydrate
let calcHistOpen = false;
function calcApply(a, op, b) {
  switch (op) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    case '÷': return b === 0 ? null : a / b;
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
function calcPushHist(expr, result) {
  calcHist.unshift({ expr, result });
  if (calcHist.length > 20) calcHist.pop();
  uiSet('calcHist', calcHist);
}
function renderCalc(el) {
  calcHydrate();
  const memOn = calcMem !== null;
  el.innerHTML = `
    <div class="calc" tabindex="0" id="calcRoot">
      <div class="calc-top"><span class="calc-mode">Standard</span>
        <button class="calc-histbtn" id="calcHistBtn" title="History">${fi('clock', 15)}</button></div>
      <div class="calc-out"><div class="calc-expr">${esc(calc.expr) || '&nbsp;'}</div><div class="calc-val">${esc(fmtDisp(calc.out))}</div></div>
      <div class="calc-memrow">
        ${['MC', 'MR', 'M+', 'M−', 'MS'].map(k =>
          `<button class="calc-mk" data-k="${k}" ${(k === 'MC' || k === 'MR') && !memOn ? 'disabled' : ''} tabindex="-1">${k}</button>`).join('')}
        <span class="calc-mind">${memOn ? 'M' : ''}</span>
      </div>
      <div class="calc-grid">
        ${['%', 'CE', 'C', '⌫', '1/x', 'x²', '√x', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '±', '0', '.', '=']
          .map(k => `<button class="calc-k ${'0123456789.'.includes(k) ? 'num' : ''} ${k === '=' ? 'eq' : ''}" data-k="${k}" tabindex="-1">${k}</button>`).join('')}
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
  root.onkeydown = e => {
    e.stopPropagation();
    // ADR-15: clipboard (Windows Calculator Ctrl+C/V)
    if (e.ctrlKey && e.key === 'c') {
      e.preventDefault();
      navigator.clipboard?.writeText(calc.out).catch(() => {});
      clipPush('text', calc.out, calc.out);
      return;
    }
    if (e.ctrlKey && e.key === 'v') {
      e.preventDefault();
      navigator.clipboard?.readText().then(t => {
        const n = parseFloat((t || '').replace(/,/g, ''));
        if (isFinite(n)) { calc.out = fmt(n); calc.fresh = false; calc.done = false; renderCalc(el); }
      }).catch(() => {});
      return;
    }
    const map = {
      '/': '÷', '*': '×', '-': '−', '+': '+', '%': '%',
      'Enter': '=', '=': '=', 'Backspace': '⌫', 'Delete': 'CE', 'Escape': 'C',
      '.': '.', ',': '.',
      'r': '1/x', 'q': 'x²', '@': '√x', 'F9': '±',
    };
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); return; }
    if (map[e.key] !== undefined) { e.preventDefault(); press(map[e.key]); return; }
  };
  setTimeout(() => root.focus(), 30);
  el.onclick = () => root.focus();
  // history flyout
  el.querySelector('#calcHistBtn').onclick = e => {
    e.stopPropagation(); audio.click();
    calcHistOpen = !calcHistOpen; renderCalc(el);
  };
  el.querySelectorAll('.calc-hist-it').forEach(x => x.onclick = () => {
    const h = calcHist[+x.dataset.hi];
    if (!h) return;
    calc.out = h.result; calc.expr = h.expr; calc.fresh = true; calc.done = true;
    calc.acc = null; calc.op = null;
    calcHistOpen = false;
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
    renderCalc(el);
  });
}

// ═══════════════ PHOTOS (ADR-16 REBUILD) ═══════════════
// Image model: content 'data:image/*' → <img> thật; khác → decoder mô phỏng deterministic
// (hash → scenic bitmap, cache). State: phView/phCur/phZoom/phRot/phPan/phSlide — 1 source of truth.
let phView = 'gallery';          // 'gallery' | 'viewer'
let phCur = null;                // {dir, name}
let phZoom = null;               // null = fit
let phFitZ = 1;
let phRot = 0;                   // 0/90/180/270 (view-state, không ghi file)
let phPan = { x: 0, y: 0 };
let phSlide = null;              // interval id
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
  const h = phHash(key);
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
function phFindCur() {
  if (!phCur) return null;
  return phListIn(phCur.dir).find(f => f.name === phCur.name) || null;
}
function phStopSlide() { if (phSlide) { clearInterval(phSlide); phSlide = null; } }
function phResetView() { phZoom = null; phRot = 0; phPan = { x: 0, y: 0 }; }
// ═══ seam DUY NHẤT cho registry openFile (mirror ADR-8/14) ═══
function phOpenExternal(dir, name) {
  phCur = { dir, name };
  phView = 'viewer';
  phResetView(); phStopSlide();
  uiSet('phState', { cur: phCur });
  launch('photos');
  const w = windows.get('photos');
  if (w) renderAppBody('photos', w.el.querySelector('.app-body'));
}
function renderPhotos(el, s) {
  if (!_phHydrated) {
    _phHydrated = true;
    const st = uiGet('phState', null);
    if (st && st.cur) { phCur = st.cur; phView = 'viewer'; }
  }
  if (phView === 'viewer' && !phFindCur()) { phView = 'gallery'; phCur = null; phStopSlide(); }
  // ─────────── GALLERY (collection = Pictures, như MS Photos) ───────────
  if (phView === 'gallery') {
    phStopSlide();
    const pics = phListIn('Pictures');
    el.innerHTML = `<div class="photos">
      <div class="ph-head"><b>All photos</b><span style="color:#8a95a3;font-size:11.5px;margin-left:8px">Pictures · ${pics.length} item${pics.length === 1 ? '' : 's'}</span></div>
      <div class="ph-grid">
        ${pics.length ? pics.map(p => {
          const bm = phBitmap(p.name, p.content);
          return `<div class="ph-item" data-ph="${escT(p.name)}" title="${escT(p.name)}">
            <img class="ph-thumb-img" src="${bm.url}" draggable="false">
            <span>${esc(p.name)}</span></div>`;
        }).join('') : '<p style="color:#8a95a3;padding:8px">Thư mục Pictures trống — thử tạo file .png trong Explorer.</p>'}
      </div></div>`;
    el.querySelectorAll('[data-ph]').forEach(x => {
      x.onclick = () => {
        audio.click();
        phCur = { dir: 'Pictures', name: x.dataset.ph };
        phView = 'viewer'; phResetView();
        uiSet('phState', { cur: phCur });
        renderPhotos(el, store.get());
      };
    });
    return;
  }
  // ─────────── VIEWER ───────────
  const f = phFindCur();
  const siblings = phListIn(phCur.dir);
  const idx = siblings.findIndex(x => x.name === phCur.name);
  const bm = phBitmap(f.name, f.content);
  el.innerHTML = `<div class="photos ph-viewer-root">
    <div class="ph-tool">
      <button data-phc="back" title="All photos">${fi('arrowL', 15)}</button>
      <span class="ph-fname">${esc(f.name)}</span>
      <span class="ph-idx">${idx + 1}/${siblings.length}</span>
      <span style="flex:1"></span>
      <button data-phc="zo" title="Zoom out (−)">−</button>
      <span class="ph-zoomlbl" id="phZoomLbl"></span>
      <button data-phc="zi" title="Zoom in (+)">+</button>
      <button data-phc="fit" title="Fit (Ctrl+0)">${fi('restoreDown', 13)}</button>
      <button data-phc="one" title="Actual size (Ctrl+1)">1:1</button>
      <div class="sep"></div>
      <button data-phc="rotl" title="Rotate left (Shift+R)">⟲</button>
      <button data-phc="rotr" title="Rotate right (R)">⟳</button>
      <div class="sep"></div>
      <button data-phc="slide" title="Slideshow (F5)" class="${phSlide ? 'on' : ''}">${fi('play', 13)}</button>
      <button data-phc="ren" title="Rename (F2)">${fi('rename', 14)}</button>
      <button data-phc="folder" title="Open containing folder">${fi('folder', 14)}</button>
      <button data-phc="del" title="Delete (Del)">${fi('delete', 14)}</button>
    </div>
    <div class="ph-stage" id="phStage" tabindex="0">
      <button class="ph-navbtn ph-prev" data-phc="prev" title="Previous (←)" ${siblings.length > 1 ? '' : 'disabled'}>${fi('chevL', 18)}</button>
      <img id="phImg" src="${bm.url}" draggable="false">
      <button class="ph-navbtn ph-next" data-phc="next" title="Next (→)" ${siblings.length > 1 ? '' : 'disabled'}>${fi('chevR', 18)}</button>
    </div>
    <div class="ph-status"><span>${esc(f.name)}</span><span style="margin-left:auto" id="phResLbl"></span></div>
  </div>`;
  const stage = el.querySelector('#phStage');
  const img = el.querySelector('#phImg');
  const applyT = () => {
    const z = phZoom ?? phFitZ;
    img.style.transform = `translate(${phPan.x}px,${phPan.y}px) rotate(${phRot}deg) scale(${z})`;
    const zl = el.querySelector('#phZoomLbl');
    if (zl) zl.textContent = Math.round(z * 100) + '%';
  };
  const computeFit = () => {
    const iw = img.naturalWidth || bm.w || 800, ih = img.naturalHeight || bm.h || 500;
    const rot = phRot % 180 !== 0;
    const cw = stage.clientWidth - 90, chh = stage.clientHeight - 20;
    const w0 = rot ? ih : iw, h0 = rot ? iw : ih;
    phFitZ = Math.min(cw / w0, chh / h0, 1);
    const rl = el.querySelector('#phResLbl');
    if (rl) rl.textContent = `${iw} × ${ih}`;
    applyT();
  };
  img.onload = computeFit;
  if (img.complete) computeFit();
  const rerender = () => renderPhotos(el, store.get());
  const nav = dirn => {
    if (siblings.length < 2) return;
    phStopSlide();
    const ni = (idx + dirn + siblings.length) % siblings.length;
    phCur = { dir: phCur.dir, name: siblings[ni].name };
    phResetView();
    uiSet('phState', { cur: phCur });
    rerender();
  };
  const setZoom = (z, cx, cy) => {
    const prev = phZoom ?? phFitZ;
    const next = Math.max(0.05, Math.min(8, z));
    if (cx !== undefined) {   // zoom quanh con trỏ: scale pan theo tỉ lệ
      const r0 = stage.getBoundingClientRect();
      const ox = cx - r0.left - r0.width / 2 - phPan.x;
      const oy = cy - r0.top - r0.height / 2 - phPan.y;
      phPan.x -= ox * (next / prev - 1);
      phPan.y -= oy * (next / prev - 1);
    }
    phZoom = next;
    applyT();
  };
  const cmds = {
    back: () => { phView = 'gallery'; phStopSlide(); uiSet('phState', { cur: null }); rerender(); },
    prev: () => nav(-1), next: () => nav(1),
    zi: () => setZoom((phZoom ?? phFitZ) * 1.25), zo: () => setZoom((phZoom ?? phFitZ) / 1.25),
    fit: () => { phZoom = null; phPan = { x: 0, y: 0 }; computeFit(); },
    one: () => { phZoom = 1; phPan = { x: 0, y: 0 }; applyT(); },
    rotl: () => { phRot = (phRot + 270) % 360; phZoom = null; phPan = { x: 0, y: 0 }; computeFit(); },
    rotr: () => { phRot = (phRot + 90) % 360; phZoom = null; phPan = { x: 0, y: 0 }; computeFit(); },
    slide: () => {
      if (phSlide) { phStopSlide(); rerender(); return; }
      if (siblings.length < 2) return;
      phSlide = setInterval(() => {
        const w = windows.get('photos');
        if (!w || w.minimized || !visible) { phStopSlide(); return; }
        const sibs = phListIn(phCur.dir);
        if (sibs.length < 2) { phStopSlide(); return; }
        const i2 = sibs.findIndex(x => x.name === phCur.name);
        phCur = { dir: phCur.dir, name: sibs[(i2 + 1) % sibs.length].name };
        phResetView();
        uiSet('phState', { cur: phCur });
        renderPhotos(w.el.querySelector('.app-body'), store.get());
      }, 3000);
      rerender();
    },
    ren: async () => {
      const res = await w11Dialog({ title: 'Rename', icon: 'rename',
        body: 'New name:', input: { value: f.name, select: 'stem' },
        buttons: [{ label: 'Rename', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
      if (res.value !== 'ok') return;
      const nv = (res.input || '').trim();
      const err = validateRename(nv);
      if (err) { await w11Dialog({ title: 'Rename', icon: 'rename', body: esc(err), buttons: [{ label: 'OK', primary: true, value: 'ok' }] }); return; }
      if (nv !== f.name && fsList(store.get().fs, phCur.dir).some(x => x.name === nv)) {
        await w11Dialog({ title: 'Rename', icon: 'rename', body: `A file named "<b>${esc(nv)}</b>" already exists.`, buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
        return;
      }
      // ADR-16: set phCur TRƯỚC store.set — subscribe live-refresh chạy renderPhotos ngay
      // trong store.set; nếu phCur còn tên cũ thì guard sẽ null nó (crash đã đo được)
      const rdir = phCur.dir;
      phCur = { dir: rdir, name: nv };
      uiSet('phState', { cur: phCur });
      store.set(st => withDir(st, rdir, ch => { const x = ch.find(y => y.name === f.name); if (x) { x.name = nv; x.mtime = Date.now(); } }));
      rerender();
    },
    folder: () => { navTo(phCur.dir); launch('files'); },
    del: () => {
      const dir0 = phCur.dir, nm = f.name;
      // ADR-16: chọn ảnh kế + set phCur TRƯỚC store.set (tránh race với live-refresh subscribe)
      const restAfter = siblings.filter(x => x.name !== nm);
      if (restAfter.length) { phCur = { dir: dir0, name: restAfter[Math.min(idx, restAfter.length - 1)].name }; }
      else { phView = 'gallery'; phCur = null; }
      phResetView();
      uiSet('phState', { cur: phView === 'viewer' ? phCur : null });
      rbDelete([{ name: nm, dir: dir0 }], { silent: true });   // ADR-20: qua pipeline, không dialog (app-internal)
      rerender();
    },
  };
  el.querySelectorAll('[data-phc]').forEach(b => b.onclick = e => { e.stopPropagation(); audio.click(); cmds[b.dataset.phc]?.(); });
  // wheel zoom quanh con trỏ
  stage.onwheel = e => {
    e.preventDefault();
    setZoom((phZoom ?? phFitZ) * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
  };
  // pan drag
  stage.onpointerdown = e => {
    if (e.target.closest('.ph-navbtn')) return;
    if (phSlide) { phStopSlide(); rerender(); return; }   // click dừng slideshow
    const sx = e.clientX - phPan.x, sy = e.clientY - phPan.y;
    const move = ev => { phPan = { x: ev.clientX - sx, y: ev.clientY - sy }; applyT(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  // keyboard
  stage.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'ArrowLeft') { e.preventDefault(); nav(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); nav(1); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); cmds.zi(); }
    else if (e.key === '-') { e.preventDefault(); cmds.zo(); }
    else if (e.ctrlKey && e.key === '0') { e.preventDefault(); cmds.fit(); }
    else if (e.ctrlKey && e.key === '1') { e.preventDefault(); cmds.one(); }
    else if (e.key === 'r') { e.preventDefault(); cmds.rotr(); }
    else if (e.key === 'R') { e.preventDefault(); cmds.rotl(); }
    else if (e.key === 'Delete') { e.preventDefault(); cmds.del(); }
    else if (e.key === 'F2') { e.preventDefault(); cmds.ren(); }
    else if (e.key === 'F5') { e.preventDefault(); cmds.slide(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (phSlide) { phStopSlide(); rerender(); } else cmds.back(); }
  };
  setTimeout(() => stage.focus(), 30);
}
// ---------------- Settings ----------------
function renderSettings(el, s, d) {
  // ADR-12: toggles persist (source of truth 'settingsToggles'; effect qua applySettingsToggles)
  const tg = uiGet('settingsToggles', { notifications: true, nightlight: false, transparency: true, animations: true });
  const toggle = (key, label, sub) => `
    <div class="set-card set-toggle">
      <div style="flex:1"><b>${label}</b>${sub ? `<div style="font-size:11px;color:#7c8794">${sub}</div>` : ''}</div>
      <button class="w11-switch ${tg[key] ? 'on' : ''}" data-tg="${key}"><span class="knob"></span></button>
    </div>`;
  const userName = uiGet('userName', 'user');
  const deviceName = uiGet('deviceName', 'STUDYROOM-PC');
  const au28 = audio.audioGet();   // ADR-28
  const vol = Math.round(au28.master * 100);
  const setQ = (el.__setQ || '');
  const pages = {
    system: () => `<h3>System</h3>
      <div class="set-card"><b>Device name</b> ${esc(deviceName)}</div>
      <div class="set-card"><b>Windows 11 Pro</b> Version 24H2 (Build 26100)</div>
      ${toggle('notifications', 'Notifications', 'Get notifications from apps and other senders')}
      ${toggle('nightlight', 'Night light', 'Use warmer colors to help block blue light')}
      <div class="set-card set-toggle"><div style="flex:1"><b>24-hour time</b>
        <div style="font-size:11px;color:#7c8794">Taskbar clock and timestamps use 24-hour format</div></div>
        <button class="w11-switch ${clockGet().format24 === true ? 'on' : ''}" id="setClk24"><span class="knob"></span></button></div>`,
    sound: () => `<h3>Sound</h3>
      <div class="set-card"><b>Output device</b> ${esc(au28.device)}</div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Volume</b>
        <div style="font-size:11px;color:#7c8794">Master volume — same control as Quick Settings</div></div>
        <input type="range" id="setVol" min="0" max="100" value="${vol}" style="width:160px">
        <span id="setVolVal" style="width:30px;text-align:right;font-size:12px">${vol}</span></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Mute</b></div>
        <button class="w11-switch ${au28.muted ? 'on' : ''}" id="setMute"><span class="knob"></span></button></div>`,
    network: () => { const net = netGet(); return `<h3>Network & internet</h3>
      <div class="set-card"><span style="color:${s.ethernet.plugged && d.pcOnline ? '#107c41' : '#c42b1c'}">${fi('ethernet', 16)}</span>
        <b>Ethernet</b> ${s.ethernet.plugged ? (s.router.on ? 'Connected — 1 Gbps' : 'No internet (router off?)') : 'Cable unplugged'}</div>
      <div class="set-card set-toggle"><span style="color:${net.wifiLinked ? '#107c41' : '#8a95a3'}">${fi('wifi', 16)}</span>
        <div style="flex:1"><b>Wi-Fi</b> ${net.wifiOn ? (net.wifiLinked ? esc(net.ssid) + ' — connected, secured' : 'On — not connected') : 'Off'}</div>
        <button class="w11-switch ${net.wifiOn ? 'on' : ''}" id="setWifiSw"><span class="knob"></span></button></div>
      <div class="set-card"><span style="color:${s.router.on ? '#107c41' : '#8a95a3'}">${fi('wifi', 16)}</span>
        <b>Router "StudyRoom"</b> ${s.router.on ? 'Broadcasting Wi-Fi' : 'OFF — bật router trên bàn'}</div>
      <div class="set-card"><b>IP address</b> ${d.pcOnline ? '192.168.1.10' : '—'}</div>`; },
    personal: () => {
      // ADR-23: ĐỌC persGet, GHI persSet — Settings không giữ state riêng
      const p = persGet();
      const WPS = [['bloom', 'Bloom (default)'], ['bloomDark', 'Bloom Dark'], ['sunrise', 'Sunrise'], ['forest', 'Forest'], ['slate', 'Slate']];
      const ACCENTS = ['#0067c0', '#7719aa', '#c30052', '#c74634', '#0f7b0f', '#5c6bc0', '#00707a'];
      const picLabel = p.picture.kind === 'file' ? p.picture.name : (WPS.find(w => w[0] === p.picture.id)?.[1] || 'Bloom');
      const thMode = themeGet().mode;
      return `<h3>Personalization</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Choose your mode</b>
        <div style="font-size:11px;color:#7c8794">Change the colors that appear in Windows and your apps</div></div>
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
        <div class="pers-mode-row"><span style="color:#7c8794;font-size:12px">Background</span>
          <select id="persBgMode">
            <option value="picture" ${p.bgMode === 'picture' ? 'selected' : ''}>Picture</option>
            <option value="solid" ${p.bgMode === 'solid' ? 'selected' : ''}>Solid color</option>
            <option value="slideshow" ${p.bgMode === 'slideshow' ? 'selected' : ''}>Slideshow</option>
          </select></div>
        ${p.bgMode === 'picture' ? `
          <div style="font-size:11.5px;color:#7c8794;margin:8px 0 4px">Recent images — current: <b>${esc(picLabel)}</b></div>
          <div class="wp-grid">${WPS.map(([id, label]) => `
            <div class="wp-item ${p.picture.kind === 'preset' && p.picture.id === id ? 'sel' : ''}" data-wp="${id}" title="${label}">
              <div class="wp-thumb wp-${id}"></div><span>${label}</span></div>`).join('')}</div>
          <div class="pers-mode-row" style="margin-top:8px"><span style="color:#7c8794;font-size:12px">Choose a fit for your desktop image</span>
            <select id="persFit">${['fill', 'fit', 'stretch', 'center', 'tile'].map(ft => `
              <option value="${ft}" ${p.fit === ft ? 'selected' : ''}>${ft[0].toUpperCase() + ft.slice(1)}</option>`).join('')}</select></div>`
        : p.bgMode === 'solid' ? `
          <div style="font-size:11.5px;color:#7c8794;margin:8px 0 4px">Choose your background color</div>
          <div class="ac-row">${PERS_SOLIDS.map(c => `
            <button class="ac-sw ${p.solid === c ? 'sel' : ''}" data-solid="${c}" style="background:${c}"></button>`).join('')}</div>`
        : `
          <div class="pers-mode-row" style="margin-top:8px"><span style="color:#7c8794;font-size:12px">Change picture every</span>
            <select id="persSlideInt">${[[1, '1 minute'], [10, '10 minutes'], [30, '30 minutes'], [60, '1 hour']].map(([v, l]) => `
              <option value="${v}" ${p.slideshow.intervalMin === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div style="font-size:11.5px;color:#7c8794;margin-top:6px">Album: <b>Pictures</b> (${phListIn(p.slideshow.dir || 'Pictures').length} images)</div>`}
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
      <div class="set-sub">Installed apps (${Object.keys(APPS).length})</div>
      ${Object.entries(APPS).map(([id, a]) => `
        <div class="set-card set-appline"><span class="nm">${appIcon(id, 18)} <b>${esc(a.name)}</b></span>
          <span style="color:#7c8794;font-size:11.5px">${esc(a.exe)}.exe · Microsoft Corporation</span></div>`).join('')}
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
      : '<div class="set-card" style="color:#7c8794">No file types match your search.</div>'}
      <div class="set-card set-toggle" style="margin-top:8px"><div style="flex:1"><b>Reset all default apps</b>
        <div style="font-size:11px;color:#7c8794">${nOv ? nOv + ' file type' + (nOv === 1 ? '' : 's') + ' customized' : 'All file types use recommended defaults'}</div></div>
        <button class="tm-btn" id="setAssocReset" ${nOv ? '' : 'disabled'}>Reset</button></div>`;
    },
    accounts: () => `<h3>Accounts</h3>
      <div class="set-card set-toggle"><div class="set-avatar">${esc(userName[0].toUpperCase())}</div>
        <div style="flex:1"><b>${esc(userName)}</b><div style="font-size:11px;color:#7c8794">Local account · Administrator</div></div>
        <button class="tm-btn" id="setRenameUser">Change name</button></div>
      <div class="set-card"><b>Sign-in options</b> <span style="color:#7c8794;font-size:11.5px">Password, PIN — not configured on this device</span></div>`,
    about: () => `<h3>About</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>${esc(deviceName)}</b>
        <div style="font-size:11px;color:#7c8794">Device name</div></div>
        <button class="tm-btn" id="setRenamePc">Rename this PC</button></div>
      <div class="set-card"><b>Processor</b> Intel Core i9-14900KS (24C/32T, up to 6.2 GHz)</div>
      <div class="set-card"><b>Installed RAM</b> 64.0 GB (DDR5-6400)</div>
      <div class="set-card"><b>GPU</b> NVIDIA GeForce RTX 5070 Ti 16 GB</div>
      <div class="set-card"><b>Storage</b> C: 300 GB · D: 631 GB</div>
      <div class="set-card"><b>Edition</b> Windows 11 Pro · Version 24H2 · Build 26100.2033</div>`,
  };
  if (!pages[settingsPage]) settingsPage = 'system';
  // "Find a setting" — filter registry (label/sub/keywords)
  const hits = setQ ? searchSettingsPages(setQ) : null;   // ADR-22: cùng provider + ranking với taskbar search
  el.innerHTML = `<div class="set">
    <div class="set-nav">
      <div class="set-user-mini"><div class="set-avatar sm">${esc(userName[0].toUpperCase())}</div>
        <div><b>${esc(userName)}</b><div style="font-size:10.5px;color:#7c8794">Local account</div></div></div>
      <div class="set-find"><span>${fi('search', 12)}</span>
        <input id="setFind" placeholder="Find a setting" value="${escT(setQ)}"></div>
      ${hits ? `<div class="set-find-out">${hits.length
        ? hits.map(p0 => `<div class="set-nav-item" data-sp="${p0.id}">${fi(p0.icon, 15)} ${p0.label}
            <small style="color:#7c8794;margin-left:auto">${esc(p0.sub.split(',')[0])}</small></div>`).join('')
        : '<div style="padding:8px 12px;font-size:11.5px;color:#7c8794">No results found</div>'}</div>`
      : SETTINGS_PAGES.map(p0 =>
        `<div class="set-nav-item ${settingsPage === p0.id ? 'sel' : ''}" data-sp="${p0.id}" tabindex="0">${fi(p0.icon, 15)} ${p0.label}</div>`).join('')}
    </div>
    <div class="set-main">${pages[settingsPage]()}</div></div>`;
  el.querySelectorAll('[data-sp]').forEach(x => x.onclick = () => {
    settingsPage = x.dataset.sp; el.__setQ = ''; audio.click(); persistShell(); renderAppBody('settings', el);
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
  // ADR-30: 24h toggle — clockSet duy nhất (tray re-render qua clockNotify)
  const clk24 = el.querySelector('#setClk24');
  if (clk24) clk24.onclick = () => {
    audio.click();
    clockSet({ format24: clockGet().format24 === true ? null : true });
    renderAppBody('settings', el);
  };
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
  el.querySelectorAll('[data-th]').forEach(x => x.onclick = () => {
    audio.click();
    const t = PERS_THEMES.find(t0 => t0.id === x.dataset.th);
    if (t) persSet({ bgMode: 'picture', picture: { kind: 'preset', id: t.wp }, accent: t.accent });
    persRerender();
  });
  el.querySelectorAll('[data-wp]').forEach(x => x.onclick = () => {
    audio.click();
    persSet({ bgMode: 'picture', picture: { kind: 'preset', id: x.dataset.wp } });
    renderAppBody('settings', el);
  });
  el.querySelectorAll('[data-ac]').forEach(x => x.onclick = () => {
    audio.click();
    persSet({ accent: x.dataset.ac });
    renderAppBody('settings', el);
  });
}
// wallpaper CSS presets + accent qua CSS variable
const WALLPAPERS = {
  bloom: `radial-gradient(ellipse 46% 60% at 62% 38%, rgba(120,190,255,.55), transparent 65%),
    radial-gradient(ellipse 70% 90% at 30% 55%, rgba(38,110,201,.75), transparent 70%),
    radial-gradient(ellipse 60% 70% at 75% 75%, rgba(18,60,140,.8), transparent 72%),
    linear-gradient(155deg,#0b2f6b 0%,#114488 45%,#0a2454 100%)`,
  bloomDark: `radial-gradient(ellipse 50% 65% at 60% 40%, rgba(90,60,160,.5), transparent 65%),
    radial-gradient(ellipse 70% 90% at 30% 60%, rgba(40,25,90,.8), transparent 72%),
    linear-gradient(155deg,#141126 0%,#221a3f 50%,#0d0a1c 100%)`,
  sunrise: `radial-gradient(ellipse 60% 50% at 50% 80%, rgba(255,170,80,.6), transparent 70%),
    radial-gradient(ellipse 80% 60% at 50% 100%, rgba(230,80,60,.5), transparent 75%),
    linear-gradient(180deg,#2a3f6b 0%,#8a5a7a 60%,#d98a5a 100%)`,
  forest: `radial-gradient(ellipse 55% 60% at 65% 35%, rgba(120,200,140,.4), transparent 68%),
    linear-gradient(160deg,#12321f 0%,#1d4d30 50%,#0c2416 100%)`,
  slate: `linear-gradient(155deg,#2b2f36 0%,#3a4048 50%,#23262c 100%)`,
};
// ═══════════════ ADR-23: DESKTOP PERSONALIZATION SERVICE ═══════════════
// persState = SOURCE OF TRUTH duy nhất (persist 'personalization2', migration từ
// 'wallpaper'/'accent' cũ). persSet = CỬA GHI DUY NHẤT · persApply = EFFECT PROVIDER DUY NHẤT.
const PERS_DEFAULTS = {
  bgMode: 'picture',                                    // 'picture' | 'solid' | 'slideshow'
  picture: { kind: 'preset', id: 'bloom' },             // | {kind:'file', dir, name}
  fit: 'fill',                                          // 'fill'|'fit'|'stretch'|'center'|'tile'
  solid: '#0078d4',
  slideshow: { dir: 'Pictures', intervalMin: 10 },
  accent: '#0067c0',
};
const PERS_SOLIDS = ['#0078d4', '#c30052', '#7719aa', '#0f7b0f', '#c74634', '#2b2f36', '#000000'];
const PERS_THEMES = [
  { id: 'win11', label: 'Windows (light)', wp: 'bloom', accent: '#0067c0' },
  { id: 'dark', label: 'Windows (dark)', wp: 'bloomDark', accent: '#7719aa' },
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
function persSetPicture(dir, name) { persSet({ bgMode: 'picture', picture: { kind: 'file', dir: fsCanon(dir), name } }); }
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
      } else wpEl.style.background = WALLPAPERS.bloom;   // slideshow rỗng → fallback
    } else if (p.picture.kind === 'file') {
      const f = fsList(store.get().fs, p.picture.dir || 'Pictures').find(x => x.name === p.picture.name);
      if (f) {
        const bm = phBitmap(f.name, f.content);   // decoder chung ADR-16 — không decoder thứ hai
        const fit = PERS_FIT_CSS[p.fit] || PERS_FIT_CSS.fill;
        wpEl.style.background = `#0a1828 url("${bm.url}")`;
        wpEl.style.backgroundSize = fit.size; wpEl.style.backgroundRepeat = fit.repeat; wpEl.style.backgroundPosition = fit.position;
      } else wpEl.style.background = WALLPAPERS.bloom;   // file mất → fallback an toàn (invariant 4)
    } else {
      wpEl.style.background = WALLPAPERS[p.picture.id] || WALLPAPERS.bloom;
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
  tg = tg || uiGet('settingsToggles', { transparency: true, animations: true });
  const scr = document.getElementById('screenEl');
  scr.classList.toggle('no-transparency', tg.transparency === false);
  scr.classList.toggle('no-animations', tg.animations === false);
  scr.classList.toggle('night-light', tg.nightlight === true);   // ADR-12: hết toggle giả
}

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
  for (const id of windows.keys()) {
    const m = step ? tmStep(id, 3, 150) : (tmMetrics.get(id) || tmStep(id, 3, 150));
    procs.push({ key: id, name: APPS[id].name, ico: appIcon(id, 15), kind: 'app',
      pid: tmPid(id), ...snapM(m) });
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
  if (!tmHydrated) { tmHydrated = true; tmTab = uiGet('tmTab', 'processes'); tmSort = uiGet('tmSort', tmSort); }
  // ═══ UPDATE LOOP 1s (Win11 Normal) — CHỈ khi TM mở, tự tắt khi đóng/minimize ═══
  if (!tmTimer) {
    tmTimer = setInterval(() => {
      const w = windows.get('taskmgr');
      if (!w) { clearInterval(tmTimer); tmTimer = null; return; }
      if (!visible || w.minimized || store.get().pc.sleeping) return;   // ADR-29: máy ngủ = TM im
      tmTick++;
      tmProcessList(true);                              // step metrics
      const total = Math.min(100, [...tmMetrics.values()].reduce((n, m) => n + m.cpu, 0));
      tmCpuHist.push(total);
      if (tmCpuHist.length > 60) tmCpuHist.shift();
      const body = w.el.querySelector('.app-body');
      const scroller = body.querySelector('.tm-main');
      const st0 = scroller ? scroller.scrollTop : 0;    // giữ scroll qua re-render
      renderAppBody('taskmgr', body);
      const scroller2 = body.querySelector('.tm-main');
      if (scroller2) scroller2.scrollTop = st0;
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
    ['services', 'gear', 'Services'],
  ];
  const arrow = k => tmSort.by === k ? `<span class="exp-sarr">${fi(tmSort.asc ? 'chevU' : 'chevD', 9)}</span>` : '';
  const pRow = p => `
    <div class="tmp-row ${p.kind === 'app' ? 'app' : ''} ${tmSel === p.key ? 'sel' : ''}" data-proc="${p.key}">
      <span class="nm">${p.ico} ${esc(p.name)}</span>
      <span>${p.cpu.toFixed(1)}%</span><span>${p.mem.toFixed(1)} MB</span>
      <span>${p.disk < 0.05 ? '0' : p.disk.toFixed(1)} MB/s</span><span>${p.net < 0.05 ? '0' : p.net.toFixed(1)} Mbps</span></div>`;
  // sparkline SVG từ history thật
  const spark = (hist, max) => {
    if (hist.length < 2) return '';
    const pts = hist.map((v, i) => `${(i / 59 * 100).toFixed(1)},${(34 - Math.min(v, max) / max * 32).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 100 36" preserveAspectRatio="none" class="tm-spark"><polyline points="${pts}"/></svg>`;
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
        <div class="tm-card"><b>CPU</b>Intel Core i9-14900KS<div class="tm-val">${totalCpu.toFixed(0)}%</div>
          ${(4.2 + totalCpu / 50).toFixed(2)} GHz · Up time ${fmtT(tmTick)}
          ${spark(tmCpuHist, 100)}<div class="tm-bar"><i style="width:${totalCpu}%"></i></div></div>
        <div class="tm-card"><b>Memory</b>DDR5-6400<div class="tm-val">${totalMemGB.toFixed(1)}/64 GB</div>${memPct}%
          <div class="tm-bar"><i style="width:${memPct}%"></i></div></div>
        <div class="tm-card"><b>GPU 0</b>NVIDIA GeForce RTX 5070 Ti<div class="tm-val">${gpu}%</div>16 GB GDDR7 · ${41 + Math.round(gpu / 4)}°C
          <div class="tm-bar"><i style="width:${gpu}%"></i></div></div>
        <div class="tm-card"><b>Ethernet</b>Realtek 2.5GbE<div class="tm-val ${d.pcOnline ? 'tm-ok' : 'tm-bad'}">${d.pcOnline ? 'Connected' : 'Disconnected'}</div>
          ${d.pcOnline ? `S: ${(procs.reduce((n, p) => n + p.net, 0) * 120).toFixed(0)} Kbps · R: ${(procs.reduce((n, p) => n + p.net, 0) * 800).toFixed(0)} Kbps` : (s.ethernet.plugged ? 'Cable OK — no gateway' : 'Cable unplugged')}
          <div class="tm-bar"><i style="width:${d.pcOnline ? Math.min(60, procs.reduce((n, p) => n + p.net, 0) * 30) : 0}%"></i></div></div>
        <div class="tm-card"><b>Điện phòng</b>Power strip<div class="tm-val ${s.strip.on ? 'tm-ok' : 'tm-bad'}">${s.strip.on ? 'ON' : 'OFF'}</div>
          Wall → Strip → PC/Monitor/Lamp</div>
        <div class="tm-card"><b>Router</b>Wi-Fi + LAN<div class="tm-val ${s.router.on ? 'tm-ok' : 'tm-bad'}">${s.router.on ? 'ON' : 'OFF'}</div>
          Phone Wi-Fi: ${d.phoneOnline ? 'connected' : 'down'}</div>
      </div>`,
    apphistory: () => `
      <h3 style="font-size:16px">App history</h3>
      <p style="font-size:11.5px;color:#7c8794;margin:6px 0 12px">Resource usage for apps in this session (accumulated live)</p>
      <div class="tmp-head"><span>Name</span><span>CPU time</span><span>Network</span></div>
      ${apps.length ? apps.map(p => `
        <div class="tmp-row"><span class="nm">${p.ico} ${esc(p.name)}</span>
        <span>${fmtT(p.cpuTime)}</span><span>${p.netTotal < 1024 ? p.netTotal.toFixed(1) + ' KB' : (p.netTotal / 1024).toFixed(1) + ' MB'}</span></div>`).join('')
      : '<div style="padding:10px 4px;color:#7c8794;font-size:12px">No apps have run in this session yet.</div>'}`,
    startup: () => `
      <h3 style="font-size:16px">Startup apps</h3>
      <p style="font-size:11.5px;color:#7c8794;margin:6px 0 12px">Last BIOS time: 2.3 seconds</p>
      <div class="tmp-head"><span>Name</span><span>Status</span><span>Impact</span></div>
      ${[[APPS.edge.name, appIcon('edge', 15), 'Enabled', 'High'],
         ['Windows Security', fi('lock', 15), 'Enabled', 'Low'],
         ['OneDrive', fi('cloud', 15), 'Disabled', 'None'],
         ['Cortana', fi('volume', 15), 'Disabled', 'None']]
        .map(([n, ico, st, im]) => `
        <div class="tmp-row"><span class="nm">${ico} ${n}</span>
        <span style="color:${st === 'Enabled' ? '#107c41' : '#8a95a3'}">${st}</span><span>${im}</span></div>`).join('')}`,
    details: () => `
      <div class="tm-toolbar"><h3 style="font-size:16px;margin:0">Details</h3>
        <span style="margin-left:auto"></span>
        <button class="tm-btn tm-end" id="tmEnd" ${tmSel && windows.has(tmSel) ? '' : 'disabled'}>${fi('close', 12)} End task</button></div>
      <div class="tmp-head tmp-head5">
        <span data-tms="name">Name${arrow('name')}</span><span data-tms="pid">PID${arrow('pid')}</span>
        <span>Status</span><span data-tms="cpu">CPU${arrow('cpu')}</span><span data-tms="mem">Memory${arrow('mem')}</span></div>
      ${procs.map(p => `
        <div class="tmp-row ${tmSel === p.key ? 'sel' : ''}" data-proc="${p.key}">
          <span class="nm">${p.ico} ${esc(p.kind === 'app' ? p.key + '.exe' : p.name)}</span>
          <span>${p.pid}</span><span>Running</span><span>${p.cpu.toFixed(1)}%</span><span>${(p.mem * 1024).toFixed(0)} K</span></div>`).join('')}`,
    services: () => `
      <h3 style="font-size:16px">Services</h3>
      <div class="tmp-head"><span>Name</span><span>PID</span><span>Status</span></div>
      ${[['Dhcp', 1024, d.pcOnline], ['Dnscache', 1180, d.pcOnline], ['LanmanServer', 1340, true],
         ['Audiosrv', 1422, true], ['Spooler', 1538, true], ['W32Time', 1660, true]]
        .map(([n, pid, run]) => `
        <div class="tmp-row"><span class="nm">${fi('gear', 14)} ${n}</span>
        <span>${pid}</span><span style="color:${run ? '#107c41' : '#c42b1c'}">${run ? 'Running' : 'Stopped'}</span></div>`).join('')}`,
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
  const endBtn = el.querySelector('#tmEnd');
  if (endBtn) endBtn.onclick = () => {
    // End task — qua lifecycle WM duy nhất (closeWin); bg process không kill được (zero-fake).
    // closeWin xóa Map SAU closing-animation (160ms) → re-render khi WM đã hoàn tất,
    // không đọc trạng thái trung gian (TM chỉ là READER của provider).
    if (windows.get(tmSel)) { audio.click(); closeWin(tmSel); }
    tmSel = null;
    setTimeout(() => {
      const w0 = windows.get('taskmgr');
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
const paintDoc = document.createElement('canvas');
paintDoc.width = 900; paintDoc.height = 560;
paintDoc.getContext('2d').fillStyle = '#ffffff';
paintDoc.getContext('2d').fillRect(0, 0, 900, 560);
let ptColor = '#e33c2b', ptSize = 4, ptTool = 'brush';
const PT_COLORS = ['#000000', '#7f7f7f', '#e33c2b', '#f0a04a', '#f2d43c', '#3e9e4f',
                   '#2b7de3', '#7a4a9c', '#e07ab8', '#8a5a3a', '#ffffff'];
function renderPaint(el) {
  el.innerHTML = `
    <div class="pt-app">
      <div class="pt-ribbon">
        <div class="pt-group">
          <button class="pt-tool ${ptTool === 'brush' ? 'sel' : ''}" data-t="brush" title="Brush">${fi('personalize', 15)}</button>
          <button class="pt-tool ${ptTool === 'eraser' ? 'sel' : ''}" data-t="eraser" title="Eraser">${fi('delete', 15)}</button>
          <button class="pt-tool ${ptTool === 'fill' ? 'sel' : ''}" data-t="fill" title="Fill">${fi('paste', 15)}</button>
        </div>
        <div class="pt-group">
          <label style="font-size:11px;color:#5a6673">Size</label>
          <input type="range" id="ptSize" min="1" max="30" value="${ptSize}" style="width:80px">
        </div>
        <div class="pt-group pt-swatches">
          ${PT_COLORS.map(c => `<button class="pt-sw ${c === ptColor ? 'sel' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}
          <input type="color" id="ptPick" value="${ptColor}" title="Custom color">
        </div>
        <div class="pt-group">
          <button class="pt-tool" id="ptClearAll" title="Clear">${fi('delete', 15)}</button>
          <button class="pt-tool" id="ptSave" title="Save to Pictures">${fi('paste', 15)}</button>
        </div>
      </div>
      <div class="pt-canvas-wrap"><canvas id="ptCv" width="900" height="560"></canvas></div>
      <div class="pt-status">Paint — vẽ tự do · lưu vào Pictures bằng nút Save</div>
    </div>`;
  const cv = el.querySelector('#ptCv');
  const ctx = cv.getContext('2d');
  ctx.drawImage(paintDoc, 0, 0);
  const dctx = paintDoc.getContext('2d');

  el.querySelectorAll('.pt-tool[data-t]').forEach(b => b.onclick = () => { ptTool = b.dataset.t; audio.click(); renderPaint(el); });
  el.querySelectorAll('.pt-sw').forEach(b => b.onclick = () => { ptColor = b.dataset.c; ptTool = ptTool === 'eraser' ? 'brush' : ptTool; renderPaint(el); });
  el.querySelector('#ptPick').oninput = e => { ptColor = e.target.value; };
  el.querySelector('#ptSize').oninput = e => { ptSize = +e.target.value; };
  el.querySelector('#ptClearAll').onclick = () => {
    dctx.fillStyle = '#fff'; dctx.fillRect(0, 0, 900, 560);
    ctx.drawImage(paintDoc, 0, 0); audio.click();
  };
  el.querySelector('#ptSave').onclick = () => {
    audio.click();
    store.set(st => withDir(st, 'Pictures', ch =>
      ch.push({ name: 'drawing-' + (ch.length + 1) + '.png', type: 'file', content: '(tranh vẽ bằng Paint)', mtime: Date.now() })));
  };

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
  cv.onpointerdown = e => {
    e.stopPropagation();
    if (ptTool === 'fill') {
      for (const c of [ctx, dctx]) { c.fillStyle = ptColor; c.fillRect(0, 0, 900, 560); }
      return;
    }
    drawing = true; [lx, ly] = xy(e);
    cv.setPointerCapture(e.pointerId);
    stroke(lx, ly, lx + 0.01, ly + 0.01);
  };
  cv.onpointermove = e => {
    if (!drawing) return;
    const [x, y] = xy(e);
    stroke(lx, ly, x, y); lx = x; ly = y;
  };
  cv.onpointerup = () => { drawing = false; };
}

// ---------------- VS Code — CodeMirror 6 (real editor, đa ngôn ngữ) ----------------
// Không tự viết highlighter nữa. CodeMirror 6 qua esm.sh: highlight chuẩn,
// bracket matching, folding, search (Ctrl+F), multi-cursor, undo/redo…
// Fallback: nếu CDN chưa tải xong → textarea tạm, tự nâng cấp khi sẵn sàng.
let CM = null;                        // module bundle khi đã load
let cmLoading = false;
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
      { tag: [tags.angleBracket, tags.punctuation], color: '#808080' },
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
      '.cm-gutters': { backgroundColor: '#1f1f1f', color: '#6e7681', border: 'none' },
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
    // refresh IDE window nếu đang mở
    const w = windows.get('code');
    if (w && !w.minimized) renderAppBody('code', w.el.querySelector('.app-body'));
  } catch (e) { console.warn('CodeMirror CDN chưa tải được — dùng fallback textarea', e); }
  cmLoading = false;
}
const LANG_LOADERS = {
  js:   () => import('https://esm.sh/@codemirror/lang-javascript@6').then(m => m.javascript()),
  ts:   () => import('https://esm.sh/@codemirror/lang-javascript@6').then(m => m.javascript({ typescript: true })),
  jsx:  () => import('https://esm.sh/@codemirror/lang-javascript@6').then(m => m.javascript({ jsx: true })),
  py:   () => import('https://esm.sh/@codemirror/lang-python@6').then(m => m.python()),
  html: () => import('https://esm.sh/@codemirror/lang-html@6').then(m => m.html()),
  css:  () => import('https://esm.sh/@codemirror/lang-css@6').then(m => m.css()),
  json: () => import('https://esm.sh/@codemirror/lang-json@6').then(m => m.json()),
  md:   () => import('https://esm.sh/@codemirror/lang-markdown@6').then(m => m.markdown()),
  cpp:  () => import('https://esm.sh/@codemirror/lang-cpp@6').then(m => m.cpp()),
  c:    () => import('https://esm.sh/@codemirror/lang-cpp@6').then(m => m.cpp()),
  java: () => import('https://esm.sh/@codemirror/lang-java@6').then(m => m.java()),
  rs:   () => import('https://esm.sh/@codemirror/lang-rust@6').then(m => m.rust()),
  go:   () => import('https://esm.sh/@codemirror/lang-go@6').then(m => m.go()),
  php:  () => import('https://esm.sh/@codemirror/lang-php@6').then(m => m.php()),
  sql:  () => import('https://esm.sh/@codemirror/lang-sql@6').then(m => m.sql()),
  xml:  () => import('https://esm.sh/@codemirror/lang-xml@6').then(m => m.xml()),
  yaml: () => import('https://esm.sh/@codemirror/lang-yaml@6').then(m => m.yaml()),
  // các đuôi khác (kt, dart, lua, sh, dockerfile, cmake, cs...) → legacy modes
};
const EXT_ALIAS = { mjs:'js', cjs:'js', tsx:'jsx', htm:'html', markdown:'md', h:'c', hpp:'cpp', cc:'cpp', kt:'java', cs:'java', pyw:'py', yml:'yaml' };
// tên ngôn ngữ hiển thị ở status bar (như VS Code thật)
const LANG_NAMES = { js:'JavaScript', ts:'TypeScript', jsx:'JavaScript JSX', py:'Python', html:'HTML',
  css:'CSS', json:'JSON', md:'Markdown', cpp:'C++', c:'C', java:'Java', rs:'Rust', go:'Go',
  php:'PHP', sql:'SQL', xml:'XML', yaml:'YAML', txt:'Plain Text' };
function langDisplayName(name) { return LANG_NAMES[langKeyOf(name)] || 'Plain Text'; }
const langCache = {};
function langKeyOf(name) {
  let ext = (name.split('.').pop() || '').toLowerCase();
  return EXT_ALIAS[ext] || ext;
}
async function loadLangByKey(ext) {
  if (langCache[ext] !== undefined) return langCache[ext];
  const loader = LANG_LOADERS[ext];
  langCache[ext] = loader ? await loader().catch(() => null) : null;
  return langCache[ext];
}

// ═══════════════════════ VS CODE (ADR-8 REBUILD) ═══════════════════════
// Buffer model theo PATH canonical; dirty = DERIVED (buffer !== disk);
// workspace = folder Documents thật; editor create-once + EditorState cache;
// panel Problems/Output/Terminal (psExec dùng chung); persistence 'ideState'.
let ideBuffers = {};            // path -> working copy text (chỉ khi tab mở)
let ideTabs = [];               // [path | 'untitled:Untitled-N']
let ideOpen = null;             // path active (null = không tab nào)
let ideActivity = 'explorer';
let ideWrap = false;            // Alt+Z word wrap
let idePanel = null;            // null | 'problems' | 'output' | 'terminal'
let ideSidebarOn = true;        // Ctrl+B
let ideExpanded = { Documents: true };   // tree expand state
let ideOutLog = [];             // OUTPUT channel — chỉ sự kiện THẬT của IDE
let ideUntitledN = 1;
let ideTermLog = ['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', ''];
let ideTermHist = []; let ideTermHistIdx = -1;
let cmStates = {};              // path -> EditorState (undo history + cursor sống)
let cmView = null;              // EditorView DUY NHẤT per mount
let cmWrapComp = null, cmLangComp = null;   // Compartments (tạo khi CM load)
let ideTreeEdit = null;         // {mode:'newfile'|'newfolder'|'rename', dir, path?} inline input
let ideSearchQ = '', ideSearchR = '';   // ADR-8: search view state (persist qua rebuild, như VS Code)
let _ideHydrated2 = false;

function ideOut(line) {
  ideOutLog.push(`[${new Date().toLocaleTimeString()}] ${line}`);
  if (ideOutLog.length > 200) ideOutLog.shift();
}
const ideIsUntitled = p => p.startsWith('untitled:');
function idePathName(p) { return ideIsUntitled(p) ? p.slice(9) : p.split('/').pop(); }
function idePathDir(p) { return ideIsUntitled(p) ? null : (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : null); }
function ideDiskText(path) {
  if (ideIsUntitled(path)) return null;
  const dir = idePathDir(path);
  if (!dir) return null;
  const f = fsList(store.get().fs, dir).find(x => x.type !== 'folder' && x.name === idePathName(path));
  return f ? (f.content || '') : null;
}
// ADR-8: dirty DERIVED — không flag rời, không lệch pha
function ideIsDirty(path) {
  const buf = ideBuffers[path];
  if (buf === undefined) return false;
  const disk = ideDiskText(path);
  if (disk === null) return buf !== '';        // untitled / file mất trên disk
  return buf !== disk;
}
function ideBufferText(path) { return ideBuffers[path] ?? ideDiskText(path) ?? ''; }

function ideHydrate() {
  if (_ideHydrated2) return; _ideHydrated2 = true;
  const st = uiGet('ideState', null);
  if (st) {
    ideTabs = st.tabs || []; ideOpen = st.open ?? null;
    ideActivity = st.activity || 'explorer'; ideWrap = !!st.wrap;
    idePanel = st.panel ?? null; ideSidebarOn = st.sidebarOn !== false;
    ideExpanded = st.expanded || { Documents: true }; ideUntitledN = st.untitledN || 1;
    // hot-exit: buffer dirty đã lưu; tab sạch đọc lại từ disk khi mở
    for (const t of ideTabs) ideBuffers[t] = (st.buffers && st.buffers[t] !== undefined) ? st.buffers[t] : (ideDiskText(t) ?? '');
    if (ideOpen && !ideTabs.includes(ideOpen)) ideOpen = ideTabs[0] ?? null;
    return;
  }
  // migration một lần từ format cũ (ideFiles/ideTabs/ideOpen key theo tên trần)
  const oldFiles = uiGet('ideFiles', null), oldTabs = uiGet('ideTabs', null), oldOpen = uiGet('ideOpen', null);
  if (oldFiles && oldTabs) {
    for (const t of oldTabs) {
      const path = 'Documents/' + t;
      const disk = ideDiskText(path);
      if (disk !== null) {
        ideTabs.push(path);
        ideBuffers[path] = (oldFiles[t] !== undefined && oldFiles[t] !== disk) ? oldFiles[t] : disk;
      }
    }
    ideOpen = (oldOpen && ideTabs.includes('Documents/' + oldOpen)) ? 'Documents/' + oldOpen : (ideTabs[0] ?? null);
    persistIde();
  }
}
function persistIde() {
  const dirtyBuf = {};
  for (const t of ideTabs) if (ideIsDirty(t)) dirtyBuf[t] = ideBuffers[t];
  uiSet('ideState', { tabs: ideTabs, open: ideOpen, activity: ideActivity, wrap: ideWrap,
    panel: idePanel, sidebarOn: ideSidebarOn, expanded: ideExpanded, untitledN: ideUntitledN, buffers: dirtyBuf });
}
// ═══ API DUY NHẤT cho subsystem khác (Explorer "Open with", jump list) ═══
function ideOpenExternal(path) {
  const canon = fsCanon(path);
  if (ideBuffers[canon] === undefined) ideBuffers[canon] = ideDiskText(canon) ?? '';
  if (!ideTabs.includes(canon)) ideTabs.push(canon);
  ideOpen = canon;
  ideOut('Opened ' + canon);
  persistIde();
  launch('code');
  const w = windows.get('code');
  if (w) renderAppBody('code', w.el.querySelector('.app-body'));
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
    { label: 'File: Save As...', kb: 'Ctrl+Shift+S', run: () => api.saveAs(ideOpen) },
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
    { label: 'View: Close Editor', kb: 'Ctrl+W', run: () => api.closeTab(ideOpen) },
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
      const openSet = new Set(ideTabs);
      const all = [...ideTabs, ...ideWorkspaceFiles().filter(f => !openSet.has(f))];
      items = all.filter(f => idePathName(f).toLowerCase().includes(needle) || f.toLowerCase().includes(needle))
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
  loadCM();
  const mode = CM ? 'cm' : 'fallback';
  // ADR-8: create-once — nếu đã mount cùng mode thì CHỈ light-refresh (file watcher path)
  if (el.__ideMode === mode && el.querySelector('.ide')) { el.__ideApi?.refreshAll(); return; }
  el.__ideMode = mode;

  const act = (id, ic, label) => `<div class="ide-act ${ideActivity === id ? 'sel' : ''}" data-act="${id}" title="${label}">${fi(ic, 21)}</div>`;
  el.innerHTML = `
    <div class="ide">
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
    </div>`;
  const ideRoot = el.querySelector('.ide');
  const host = el.querySelector('#cmHost');

  // ─────────── partial refreshers ───────────
  const refreshTabs = () => {
    const bar = el.querySelector('#ideTabsBar');
    if (!bar) return;
    bar.innerHTML = ideTabs.map(f => {
      const dirty = ideIsDirty(f);
      return `<div class="ide-tab ${f === ideOpen ? 'act' : ''} ${dirty ? 'dirty' : ''}" data-tab="${escT(f)}" title="${escT(ideIsUntitled(f) ? idePathName(f) : fsDisplayPath(idePathDir(f)) + '\\\\' + idePathName(f))}">
        ${ffile(idePathName(f), 13)} <span>${esc(idePathName(f))}</span>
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
        const dirty = ideTabs.includes(path) && ideIsDirty(path);
        h += `<div class="ide-file ${path === ideOpen ? 'sel' : ''}" data-file="${escT(path)}" style="padding-left:${pad}px">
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
        ${ideTabs.map(f => `<div class="ide-file ${f === ideOpen ? 'sel' : ''}" data-file="${escT(f)}" data-oe="1" style="padding-left:24px">
            ${ffile(idePathName(f), 15)} ${esc(idePathName(f))}${ideIsDirty(f) ? ' \u25cf' : ''}</div>`).join('') ||
          '<div class="ide-side-empty">No open editors</div>'}
        <div class="ide-side-h2 ide-ws-h">DOCUMENTS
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
    st.innerHTML = `
      <span class="st-it">${fi('branch', 12)} main</span>
      <span class="st-it" id="ideProbBtn" title="No Problems">${fi('close', 11)} 0 ${fi('info', 11)} 0</span>
      <span class="st-it" id="ideLnCol" style="margin-left:auto" title="Go to Line/Column">${ideOpen ? lnCol : ''}</span>
      ${ideOpen ? `<span class="st-it">Spaces: 2</span><span class="st-it">UTF-8</span><span class="st-it">CRLF</span>
      <span class="st-it">${langDisplayName(idePathName(ideOpen))}</span>` : ''}
      <span class="st-it" id="ideBell" title="Notifications">${fi('info', 12)}</span>`;
    st.querySelector('#ideLnCol').onclick = () => { if (ideOpen) openVsPalette(el, ':'); };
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
      pe.innerHTML = head + '<div class="ide-pbody"><div class="ide-side-empty" style="padding:10px 14px">No problems have been detected in the workspace.</div></div>';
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
          const np = dir + '/' + nv;
          if (ideBuffers[ed.path] !== undefined) { ideBuffers[np] = ideBuffers[ed.path]; delete ideBuffers[ed.path]; }
          if (cmStates[ed.path]) { cmStates[np] = cmStates[ed.path]; delete cmStates[ed.path]; }
          ideTabs = ideTabs.map(t => t === ed.path ? np : t);
          if (ideOpen === ed.path) ideOpen = np;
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
    if (ideTabs.includes(path)) { delete ideBuffers[path]; delete cmStates[path];
      ideTabs = ideTabs.filter(t => t !== path);
      if (ideOpen === path) { ideOpen = ideTabs[ideTabs.length - 1] ?? null; mountEditorState(); } }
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
        if (ideTabs.includes(path)) {
          // buffer đang mở → sửa buffer (dirty derived), giữ undo qua transaction
          ideBuffers[path] = newText;
          if (cmStates[path]) {
            const st0 = cmStates[path];
            cmStates[path] = st0.update({ changes: { from: 0, to: st0.doc.length, insert: newText } }).state;
          }
          if (ideOpen === path && cmView) cmView.dispatch({ changes: { from: 0, to: cmView.state.doc.length, insert: newText } });
        } else {
          // file chưa mở → ghi disk trực tiếp (VS Code behavior với Replace All ngoài editor)
          store.set(st => withDir(st, idePathDir(path), ch => {
            const f = ch.find(x => x.type !== 'folder' && x.name === idePathName(path));
            if (f) { f.content = newText; f.mtime = Date.now(); }
          }));
        }
      }
      ideOut(`Replaced ${total} occurrence${total === 1 ? '' : 's'} of "${q}" in ${paths.length} file${paths.length === 1 ? '' : 's'}`);
      doSearch(); refreshTabs();   // KHÔNG rebuild sidebar — giữ query/results (VS Code)
    };
    if (!ideSearchQ) setTimeout(() => sIn.focus(), 30);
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
        if (u.docChanged && ideOpen) {
          const wasDirty = ideIsDirty(ideOpen);
          ideBuffers[ideOpen] = u.state.doc.toString();
          if (ideIsDirty(ideOpen) !== wasDirty) { refreshTabs(); refreshSidebar(); }   // dirty dot LIVE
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
    loadLangByKey(langKeyOf(idePathName(path))).then(ext => {
      if (ideOpen === path && cmView) cmView.dispatch({ effects: cmLangComp.reconfigure(ext || []) });
    });
  }
  // mount/refresh editor cho ideOpen hiện tại (watermark khi 0 tab)
  function mountEditorState(sel) {
    if (!CM) return mountFallback();
    if (!ideOpen) {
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
      cmView = new CM.EditorView({ state: stateFor(ideOpen), parent: host });
    } else {
      cmView.setState(stateFor(ideOpen));
    }
    applyLang(ideOpen);
    if (sel) {
      // chọn match từ search: line/ch/len
      try {
        const line = cmView.state.doc.line(sel.line);
        const from = line.from + sel.ch, to = Math.min(from + sel.len, line.to);
        cmView.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
      } catch { /* line out of range sau khi file đổi */ }
    }
    setTimeout(() => cmView && cmView.focus(), 30);
  }
  function mountFallback() {
    if (!ideOpen) { host.innerHTML = '<div class="ide-watermark"><div><span>Loading editor\u2026</span></div></div>'; return; }
    host.innerHTML = `<textarea class="ide-fallback" spellcheck="false">${escT(ideBufferText(ideOpen))}</textarea>
      <div style="position:absolute;right:10px;top:6px;font-size:10px;color:#8a97a8">\u0111ang t\u1ea3i CodeMirror\u2026</div>`;
    const ta = host.querySelector('textarea');
    ta.onkeydown = e => e.stopPropagation();
    ta.oninput = () => { ideBuffers[ideOpen] = ta.value; refreshTabs(); refreshSidebar(); };
  }

  // ─────────── tab ops (source of truth: ideTabs/ideOpen/ideBuffers) ───────────
  function snapshotCurrent() { if (cmView && ideOpen) cmStates[ideOpen] = cmView.state; }
  function openTab(path, sel) {
    snapshotCurrent();
    if (ideBuffers[path] === undefined) ideBuffers[path] = ideDiskText(path) ?? '';
    if (!ideTabs.includes(path)) { ideTabs.push(path); ideOut('Opened ' + path); }
    ideOpen = path;
    if (ideActivity !== 'explorer' && ideActivity !== 'search') ideActivity = 'explorer';
    audio.click(); persistIde();
    mountEditorState(sel); refreshAll();
  }
  async function closeTab(path) {
    if (!path) return;
    if (ideIsDirty(path)) {
      const v = await w11Dialog({ title: appAssocName('code'), icon: 'info',
        body: `Do you want to save the changes you made to <b>${esc(idePathName(path))}</b>?<br><br><small>Your changes will be lost if you don't save them.</small>`,
        buttons: [{ label: 'Save', primary: true, value: 'save' }, { label: "Don't Save", value: 'nosave' }, { label: 'Cancel', value: 'cancel' }] });
      if (v === 'cancel' || v === undefined) return;
      if (v === 'save') { await save(path); if (ideIsDirty(path)) return; }   // Save As bị hủy → giữ tab
    }
    snapshotCurrent();
    delete ideBuffers[path]; delete cmStates[path];
    ideTabs = ideTabs.filter(t => t !== path);
    if (ideOpen === path) ideOpen = ideTabs[ideTabs.length - 1] ?? null;
    audio.click(); persistIde();
    mountEditorState(); refreshAll();
  }
  function newUntitled() {
    const path = 'untitled:Untitled-' + (ideUntitledN++);
    ideBuffers[path] = '';
    ideTabs.push(path); ideOpen = path;
    persistIde(); mountEditorState(); refreshAll();
  }

  // ─────────── save (path thật; readonly/untitled → Save As) ───────────
  async function save(path = ideOpen) {
    if (!path) return;
    snapshotCurrent();
    const dir = idePathDir(path);
    if (ideIsUntitled(path) || ideDiskText(path) === null || !fsWritable(dir)) return saveAs(path);
    store.set(st => withDir(st, dir, ch => {
      const f = ch.find(x => x.type !== 'folder' && x.name === idePathName(path));
      if (f) { f.content = ideBuffers[path] ?? ''; f.mtime = Date.now(); }
    }));
    ideOut('Saved ' + path);
    audio.click(); persistIde();
    refreshTabs(); refreshSidebar(); refreshStatus();
  }
  async function saveAs(path = ideOpen) {
    if (!path) return;
    snapshotCurrent();
    const defName = ideIsUntitled(path) ? idePathName(path).replace(/^Untitled-(\d+)$/, 'untitled-$1.txt') : idePathName(path);
    const res = await w11Dialog({ title: 'Save As', icon: 'file',
      body: '<div style="margin-bottom:6px;color:#5f6b78">Save in: <b>C:\\Users\\user\\Documents</b></div>File name:',
      input: { value: defName, select: 'stem' },
      buttons: [{ label: 'Save', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value !== 'ok' || !res.input.trim() || INVALID_FN.test(res.input.trim())) return;
    const name = res.input.trim();
    const newPath = 'Documents/' + name;
    store.set(st => withDir(st, 'Documents', ch => {
      const ex = ch.find(x => x.type !== 'folder' && x.name === name);
      if (ex) { ex.content = ideBuffers[path] ?? ''; ex.mtime = Date.now(); }
      else ch.push({ name, type: 'file', content: ideBuffers[path] ?? '', mtime: Date.now() });
    }));
    if (newPath !== path) {
      ideBuffers[newPath] = ideBuffers[path] ?? '';
      delete ideBuffers[path];
      if (cmStates[path]) { cmStates[newPath] = cmStates[path]; delete cmStates[path]; }
      ideTabs = ideTabs.map(t => t === path ? newPath : t);
      if (ideOpen === path) { ideOpen = newPath; applyLang(newPath); }
    }
    ideOut('Saved ' + newPath);
    audio.click(); persistIde();
    refreshAll();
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
    for (const k of Object.keys(cmStates)) if (k !== ideOpen) delete cmStates[k];
    if (cmView && ideOpen) cmStates[ideOpen] = cmView.state;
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
  el.__ideApi = { refreshAll, refreshPanel, openTab, closeTab, newUntitled, save, saveAs,
    togglePanel, toggleSidebar, toggleWrap, setActivity, gotoLine };

  // ─────────── command routing tại .ide ROOT (không phụ thuộc focus editor) ───────────
  ideRoot.tabIndex = -1;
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
      if (hit(k === 'w', () => closeTab(ideOpen))) return;
      if (hit(k === '`', () => togglePanel('terminal'))) return;
      if (hit(k === 'tab', () => { if (ideTabs.length > 1) openTab(ideTabs[(ideTabs.indexOf(ideOpen) + 1) % ideTabs.length]); })) return;
    } else if (e.altKey) {
      if (hit(k === 'z', () => toggleWrap())) return;
    }
    e.stopPropagation();   // không lọt shell shortcuts
  };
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
  if (ideOpen && ideBuffers[ideOpen] === undefined) ideBuffers[ideOpen] = ideDiskText(ideOpen) ?? '';
  mountEditorState();
  refreshAll();
}
function escT(t) { return (t || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

function esc(t) { return (t || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }
