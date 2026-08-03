// ============================================================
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
             openFile: (f, dir) => { edgePage = 'pdf:' + fsCanon(dir) + '/' + f.name; launch('edge'); } },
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
             openFile: (f, dir) => npOpenExternal(dir, f.name),   // ADR-14 seam (mirror ADR-8)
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
             openWithTest: () => true,
             openFile: (f, dir) => ptOpenExternal(dir, f.name) },
  code:    { name: 'VS Code', assocName: 'Visual Studio Code', icon: 'code', dark: true, geo: { w: 900, h: 600 },
             multiInstance: true,   // ADR-57 Phase 10 (sau 7f)
             exe: 'Code', keywords: ['editor', 'ide', 'develop', 'visual studio'],
             exts: ['js', 'ts', 'jsx', 'tsx', 'json', 'html', 'css', 'py', 'md', 'c', 'cpp', 'h',
                    'java', 'rs', 'go', 'sh', 'xml', 'yml', 'yaml', 'sql'],
             openWithTest: () => true,
             openFile: (f, dir) => ideOpenExternal(dir + '/' + f.name),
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
             openFile: (f, dir) => phOpenExternal(dir, f.name) },   // ADR-16 seam (mirror ADR-8/14)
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
