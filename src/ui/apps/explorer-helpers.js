// ============================================================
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
  store.set(st => withDir(st, destDir, ch => {
    let n = 0, nm = name;
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    while (ch.some(x => x.name === nm)) nm = `${base} (${++n + 1})${ext}`;
    ch.push(JSON.parse(JSON.stringify({ ...src, name: nm, mtime: clockNow() })));
  }));
  refreshFilesWin();
  renderShell();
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
    const body = wrap.querySelector('.w11dlg-body');
    if (onMount) { try { onMount(body); } catch (e) { console.error('[print] dialog mount failed:', e); } }
    let offEsc = null;                       // ADR-31: gỡ raw handler ở MỌI đường thoát
    const done = v => {
      offEsc?.(); offEsc = null;
      dialogCancels.delete(cancel);          // AUDIT-FIX (bug B)
      wrap.classList.remove('open'); setTimeout(() => wrap.remove(), 140);
      inputSetFocus('desktop', null);
      focusTopWindow();                      // trả quyền cho cửa sổ đang mở (nếu có)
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
    if (inEl) {
      setTimeout(() => {
        inEl.focus();
        const d = (opts.input.value || '').lastIndexOf('.');
        if (opts.input.select === 'stem' && d > 0) inEl.setSelectionRange(0, d);
        else inEl.select();
      }, 30);
      inEl.onkeydown = e => {
        e.stopPropagation();
        if (e.ctrlKey || e.altKey || e.metaKey) return;   // ADR-31
        if (e.key === 'Enter') done(opts.buttons.find(b => b.primary)?.value);
        if (e.key === 'Escape') done(opts.buttons.find(b => !b.primary)?.value);
      };
    }
    // ADR-31 bug 11: trước đây listener chỉ gỡ trong nhánh Escape → đóng bằng NÚT
    // để lại keydown toàn cục vĩnh viễn (đo được: 4 dialog = +4 listener).
    // Giờ dialog là scope 'modal' của input service, gỡ ở MỌI đường thoát.
    offEsc = inputRawKey('modal', e => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;   // ADR-31: Ctrl+Esc ≠ Escape
      if (e.key === 'Escape') { e.preventDefault(); done(opts.buttons.find(b => !b.primary)?.value); }
      if (e.key === 'Enter' && !isTextEntry(e.target)) { e.preventDefault(); done(opts.buttons.find(b => b.primary)?.value); }
    });
    inputSetFocus('modal', null, wrap.querySelector('.w11dlg'));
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
