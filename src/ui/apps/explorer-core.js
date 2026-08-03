// ============================================================
// FILE EXPLORER CORE RENDERER (ADR-2/7/40) — part of explorer section
// ============================================================
// ADR-2: navigation wiring dùng chung cho list view + This PC view
function wireExplorerNav(el, s) {
  // ADR-57 Phase 7g: điều hướng của CHÍNH cửa sổ này
  const P = filesStateOf(winIdOfEl(el));
  const rerender = () => renderAppBody('files', el);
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
  rbWireBinDrop(el);   // ADR-20: kéo item vào "Recycle Bin" sidebar = delete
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
  const K = f => (isTrash && f.rbId) ? f.rbId : f.name;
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
  // ADR-40: thanh tab chỉ hiện khi >= 2 tab (đúng Win11)
  const tabsHtml = P.tabs.length > 1 ? `
    <div class="exp-tabs">
      ${P.tabs.map((t, i) => `<div class="exp-tab ${i === P.tabActive ? 'act' : ''}" data-xtab="${i}" draggable="true" title="${escT(fsDisplayPath(t.dir))}">
          ${fc('folder', 13)}<span>${esc(expTabLabel(t.dir))}</span>
          <button class="exp-tab-x" data-xtabx="${i}" title="Close tab (Ctrl+W)">${fi('close', 10)}</button>
        </div>`).join('')}
      <button class="exp-tab-new" id="xTabNew" title="New tab (Ctrl+T)">${fi('plus', 13)}</button>
    </div>` : '';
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
    ...(isTrash ? [] : [{ icon: 'check', label: 'Select all', shortcut: 'Ctrl+A', action: () => { setSel(items.map(x => x.name)); rerender(); } },
    { icon: 'view', label: 'Invert selection', action: () => { setSel(items.filter(x => !P.selSet.has(x.name)).map(x => x.name)); rerender(); } },
    { label: 'Select none', action: () => { setSel([]); rerender(); } },
    { sep: true }]),
    ...(isTrash ? [
      { icon: 'delete', label: 'Empty Recycle Bin', disabled: !items.length, action: () => rbEmpty() },
      { icon: 'restore', label: 'Restore all items', disabled: !items.length, action: () => rbRestoreAll() },
      { sep: true }] : []),
    { icon: 'info', label: 'Properties', shortcut: 'Alt+Enter', disabled: nSel !== 1,
      action: () => { const f0 = items.find(x => P.selSet.has(isTrash && x.rbId ? x.rbId : x.name));
        if (f0) { isTrash ? rbItemProps(f0) : showProperties(f0, f0.__dir || P.dir); } } },
    { icon: 'folder', label: 'Options', action: () => expFolderOptions() },
  ]);
  // ADR-40: tab strip — chọn / đóng / thêm
  el.querySelectorAll('[data-xtab]').forEach(t => {
    t.onclick = e => { if (e.target.closest('[data-xtabx]')) return; audio.click(); expTabSelect(+t.dataset.xtab); };
    // ADR-47: chuột giữa đóng tab (Windows/trình duyệt)
    t.onauxclick = e => { if (e.button !== 1) return; e.preventDefault(); audio.click(); expTabClose(+t.dataset.xtab); };
    // ADR-47: kéo-thả sắp xếp tab
    t.ondragstart = e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-exptab', t.dataset.xtab); };
    t.ondragover = e => { if (e.dataTransfer.types.includes('text/x-exptab')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } };
    t.ondrop = e => {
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
    const isCut = clipboard?.cut && clipboard.fromDir === fdir &&
      clipboard.files?.some(cf => (isTrash ? cf.rbId === f.rbId : cf.name === f.name));   // ADR-20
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
    if (renaming === f.name) {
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
          const applyRename = () => {
            // ADR-32 fix: `f` là object LIVE trong store — sau store.set thì f.name đã
            // thành tên MỚI, nên pushUndo({from: f.name}) ghi from===to ⇒ Undo Rename
            // là no-op (đo được: {from:"r6-new.txt", to:"r6-new.txt"}). Chốt tên CŨ trước.
            const prevName = f.name;
            store.set(st => withDir(st, fdir, ch => {
              const ff = ch.find(x => x.name === prevName);
              if (ff) { ff.name = nv; ff.mtime = clockNow(); }
            }));
            pushUndo({ type: 'rename', dir: fdir, from: prevName, to: nv });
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
        // kéo cả selection nếu row nằm trong selection (search: chỉ row này — mỗi item 1 dir)
        const names = !searching && P.selSet.has(K(f)) ? [...P.selSet] : [K(f)];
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
    if (e.ctrlKey && e.key === 'c' && sel.length && !isTrash) setClipboard(sel.map(x => structuredClone(x)), false, sel[0]?.__dir || P.dir);
    if (e.ctrlKey && e.key === 'x' && sel.length && writable) { setClipboard(sel.map(x => structuredClone(x)), true, sel[0]?.__dir || P.dir); rerender(); }
    if (e.ctrlKey && e.key === 'v' && clipboard && !isTrash) pasteClipboard(P.dir);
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
    setClipboard(sel.map(x => structuredClone(x)), false, sel[0].__dir || P.dir);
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
