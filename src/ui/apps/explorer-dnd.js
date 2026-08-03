// ============================================================
// SHELL DRAG & DROP SERVICE (ADR-55) — part of explorer section
// ============================================================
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
  const saved = [];
  store.set(st => withDir(st, destDir, ch => {
    for (const en of entries) {
      let nm = en.name, i = 2;
      const dot = nm.lastIndexOf('.');
      const base = dot > 0 ? nm.slice(0, dot) : nm, ext = dot > 0 ? nm.slice(dot) : '';
      while (ch.some(x => x.name === nm)) nm = `${base} (${i++})${ext}`;
      ch.push({ ...en, name: nm });
      saved.push(nm);
    }
  }));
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
// {names,fromDir} → [{f, dir}] các entry còn tồn tại thật trong fs
function ddEntries(data) {
  if (!data || !Array.isArray(data.names)) return [];
  const list = fsList(store.get().fs, data.fromDir) || [];
  return data.names
    .map(nm => list.find(x => x.name === nm))
    .filter(Boolean)
    .map(f => ({ f, dir: data.fromDir }));
}
// mở danh sách entry bằng app chỉ định (hoặc app mặc định theo ADR-21 nếu appId rỗng)
function ddOpenWith(entries, appId) {
  let opened = 0;
  for (const { f, dir } of entries) {
    if (f.type === 'folder') {                       // folder → Explorer điều hướng
      navTo(fsCanon(dir) + '/' + f.name); launch('files'); opened++; continue;
    }
    const target = appId || resolveFileApp(f.name);  // ADR-21 resolver, không tự đoán
    if (target && APPS[target]?.openFile) { openWithApp(target, f, dir); opened++; }
    else { openEntry(f, dir); opened++; }            // fallback: đường mở chuẩn của shell
  }
  return opened;
}
// đăng ký MỘT drop-target. accept(e)->bool quyết định có nhận không; onDrop(entries,e).
function ddRegisterTarget(el, { accept = () => true, effect = 'copy', onDrop, cls = 'dd-over' } = {}) {
  if (!el) return;
  el.addEventListener('dragover', e => {
    if (!ddHasFiles(e) || !accept(e)) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = effect;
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

