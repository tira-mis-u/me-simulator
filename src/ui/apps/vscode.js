// ============================================================
// VS CODE IDE (ADR-8 REBUILD) — extracted from desktop.js
// ============================================================
// ═══════════════════════ VS CODE (ADR-8 REBUILD) ═══════════════════════
// Buffer model theo PATH canonical; dirty = DERIVED (buffer !== disk);
// workspace = folder Documents thật; editor create-once + EditorState cache;
// panel Problems/Output/Terminal (psExec dùng chung); persistence 'ideState'.
// ═══ ADR-57 Phase 7f: VS CODE — tập tab + tài liệu đang mở thuộc về CỬA SỔ ═══
// PER-INSTANCE : `tabs` (danh sách tab) + `open` (tab active) — đúng VS Code thật:
//                mỗi window có tab bar riêng.
// PER-APP      : `ideBuffers` (nội dung file dùng chung — sửa ở window này thì window kia
//                thấy, đúng VS Code), `cmStates`/`cmView` (editor create-once), `ideExpanded`,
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
let ideFindQ = '', ideReplQ = '', ideFindIdx = -1;   // trạng thái Find/Replace của editor
// Nhãn workspace trên sidebar — VS Code hiện TÊN THƯ MỤC đang mở (viết hoa), không phải chữ cố định
const IDE_WS_LABEL = 'DOCUMENTS';
// ═══ Linter THẬT cho panel PROBLEMS — kiểm tra cân bằng dấu ngoặc/nháy + tab lẫn space ═══
// Chỉ báo lỗi CHẮC CHẮN (không đoán ngữ nghĩa) nên không sinh cảnh báo giả.
function ideLint(path, text) {
  const out = [];
  if (!path || text == null) return out;
  const ext = (path.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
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

function ideHydrate(P = ideS()) {
  if (_ideHydrated2) return; _ideHydrated2 = true;
  const st = uiGet('ideState', null);
  if (st) {
    // AUDIT-FIX: tab persist có thể chứa null/number (state hỏng) → ideIsUntitled
    // gọi p.startsWith trên null và ném ngay trong hydrate, kéo sập cả shell.
    P.tabs = (Array.isArray(st.tabs) ? st.tabs : []).filter(t => typeof t === 'string');
    P.open = typeof st.open === 'string' ? st.open : null;
    ideActivity = st.activity || 'explorer'; ideWrap = !!st.wrap;
    idePanel = st.panel ?? null; ideSidebarOn = st.sidebarOn !== false;
    ideExpanded = st.expanded || { Documents: true }; ideUntitledN = st.untitledN || 1;
    // hot-exit: buffer dirty đã lưu; tab sạch đọc lại từ disk khi mở
    for (const t of P.tabs) ideBuffers[t] = (st.buffers && st.buffers[t] !== undefined) ? st.buffers[t] : (ideDiskText(t) ?? '');
    if (P.open && !P.tabs.includes(P.open)) P.open = P.tabs[0] ?? null;
    return;
  }
  // migration một lần từ format cũ (ideFiles/P.tabs/P.open key theo tên trần)
  const oldFiles = uiGet('ideFiles', null), oldTabs = uiGet('P.tabs', null), oldOpen = uiGet('P.open', null);
  if (oldFiles && oldTabs) {
    for (const t of oldTabs) {
      const path = 'Documents/' + t;
      const disk = ideDiskText(path);
      if (disk !== null) {
        P.tabs.push(path);
        ideBuffers[path] = (oldFiles[t] !== undefined && oldFiles[t] !== disk) ? oldFiles[t] : disk;
      }
    }
    P.open = (oldOpen && P.tabs.includes('Documents/' + oldOpen)) ? 'Documents/' + oldOpen : (P.tabs[0] ?? null);
    persistIde();
  }
}
function persistIde(P = ideS()) {
  const dirtyBuf = {};
  for (const t of P.tabs) if (ideIsDirty(t)) dirtyBuf[t] = ideBuffers[t];
  uiSet('ideState', { tabs: P.tabs, open: P.open, activity: ideActivity, wrap: ideWrap,
    panel: idePanel, sidebarOn: ideSidebarOn, expanded: ideExpanded, untitledN: ideUntitledN, buffers: dirtyBuf });
}
// ═══ API DUY NHẤT cho subsystem khác (Explorer "Open with", jump list) ═══
function ideOpenExternal(path) {
  const P = ideS();
  const canon = fsCanon(path);
  if (ideBuffers[canon] === undefined) ideBuffers[canon] = ideDiskText(canon) ?? '';
  if (!P.tabs.includes(canon)) P.tabs.push(canon);
  P.open = canon;
  ideOut('Opened ' + canon);
  persistIde(P);
  launch('code');
  const w = windows.get(winOfApp('code'));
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
      const all = [...P.tabs, ...ideWorkspaceFiles().filter(f => !openSet.has(f))];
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
  const P = ideStateOf(winIdOfEl(el));
  loadCM();
  const mode = CM ? 'cm' : 'fallback';
  // ADR-8: create-once — nếu đã mount cùng mode thì CHỈ light-refresh (file watcher path)
  if (el.__ideMode === mode && el.querySelector('.ide')) { el.__ideApi?.refreshAll(); return; }
  el.__ideMode = mode;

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
        const dirty = P.tabs.includes(path) && ideIsDirty(path);
        h += `<div class="ide-file ${path === P.open ? 'sel' : ''}" data-file="${escT(path)}" style="padding-left:${pad}px">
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
        x.onclick = () => { ideExpanded[x.dataset.dir] = !ideExpanded[x.dataset.dir]; persistIde(P); refreshSidebar(); };
        x.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); treeCtx(x.dataset.dir, true, e); };
      });
      side.querySelectorAll('[data-file]:not([data-oe])').forEach(x => {
        x.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); treeCtx(x.dataset.file, false, e); };
      });
      side.querySelectorAll('[data-wsact]').forEach(x => x.onclick = e => {
        e.stopPropagation();
        if (x.dataset.wsact === 'collapse') { ideExpanded = { Documents: true }; persistIde(P); refreshSidebar(); return; }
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
      <span class="st-it">${langDisplayName(idePathName(P.open))}</span>` : ''}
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
    pe.querySelectorAll('[data-ptab]').forEach(x => x.onclick = () => { idePanel = x.dataset.ptab; persistIde(P); refreshPanel(); });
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
          P.tabs = P.tabs.map(t => t === ed.path ? np : t);
          if (P.open === ed.path) P.open = np;
          ideOut(`Renamed ${oldName} \u2192 ${nv}`);
          persistIde(P);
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
    if (P.tabs.includes(path)) { delete ideBuffers[path]; delete cmStates[path];
      P.tabs = P.tabs.filter(t => t !== path);
      if (P.open === path) { P.open = P.tabs[P.tabs.length - 1] ?? null; mountEditorState(); } }
    persistIde(P); refreshAll();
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
        if (P.tabs.includes(path)) {
          // buffer đang mở → sửa buffer (dirty derived), giữ undo qua transaction
          ideBuffers[path] = newText;
          if (cmStates[path]) {
            const st0 = cmStates[path];
            cmStates[path] = st0.update({ changes: { from: 0, to: st0.doc.length, insert: newText } }).state;
          }
          if (P.open === path && cmView) cmView.dispatch({ changes: { from: 0, to: cmView.state.doc.length, insert: newText } });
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
        if (u.docChanged && P.open) {
          const wasDirty = ideIsDirty(P.open);
          ideBuffers[P.open] = u.state.doc.toString();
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
    loadLangByKey(langKeyOf(idePathName(path))).then(ext => {
      if (P.open === path && cmView) cmView.dispatch({ effects: cmLangComp.reconfigure(ext || []) });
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
    setTimeout(() => cmView && cmView.focus(), 30);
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
    if (!P.open) { host.innerHTML = '<div class="ide-watermark"><div><span>Loading editor\u2026</span></div></div>'; return; }
    host.innerHTML = `<textarea class="ide-fallback" spellcheck="false">${escT(ideBufferText(P.open))}</textarea>
      <div style="position:absolute;right:10px;top:6px;font-size:10px;color:#8a97a8">\u0111ang t\u1ea3i CodeMirror\u2026</div>`;
    const ta = host.querySelector('textarea');
    ta.onkeydown = e => e.stopPropagation();
    ta.oninput = () => { ideBuffers[P.open] = ta.value; refreshTabs(); refreshSidebar(); };
  }

  // ─────────── tab ops (source of truth: P.tabs/P.open/ideBuffers) ───────────
  function snapshotCurrent() { if (cmView && P.open) cmStates[P.open] = cmView.state; }
  function openTab(path, sel) {
    snapshotCurrent();
    if (ideBuffers[path] === undefined) ideBuffers[path] = ideDiskText(path) ?? '';
    if (!P.tabs.includes(path)) { P.tabs.push(path); ideOut('Opened ' + path); }
    P.open = path;
    if (ideActivity !== 'explorer' && ideActivity !== 'search') ideActivity = 'explorer';
    audio.click(); persistIde(P);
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
    P.tabs = P.tabs.filter(t => t !== path);
    if (P.open === path) P.open = P.tabs[P.tabs.length - 1] ?? null;
    audio.click(); persistIde(P);
    mountEditorState(); refreshAll();
  }
  function newUntitled() {
    const path = 'untitled:Untitled-' + (ideUntitledN++);
    ideBuffers[path] = '';
    P.tabs.push(path); P.open = path;
    persistIde(P); mountEditorState(); refreshAll();
  }

  // ─────────── save (path thật; readonly/untitled → Save As) ───────────
  async function save(path = P.open) {
    if (!path) return;
    snapshotCurrent();
    const dir = idePathDir(path);
    if (ideIsUntitled(path) || ideDiskText(path) === null || !fsWritable(dir)) return saveAs(path);
    store.set(st => withDir(st, dir, ch => {
      const f = ch.find(x => x.type !== 'folder' && x.name === idePathName(path));
      if (f) { f.content = ideBuffers[path] ?? ''; f.mtime = Date.now(); }
    }));
    ideOut('Saved ' + path);
    audio.click(); persistIde(P);
    refreshTabs(); refreshSidebar(); refreshStatus();
  }
  async function saveAs(path = P.open) {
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
      P.tabs = P.tabs.map(t => t === path ? newPath : t);
      if (P.open === path) { P.open = newPath; applyLang(newPath); }
    }
    ideOut('Saved ' + newPath);
    audio.click(); persistIde(P);
    refreshAll();
  }

  // ─────────── view toggles ───────────
  function togglePanel(id) {
    idePanel = idePanel === id ? null : id;
    persistIde(P); refreshPanel();
    if (!idePanel && cmView) cmView.focus();
  }
  function toggleSidebar() { ideSidebarOn = !ideSidebarOn; persistIde(P); refreshSidebar(); }
  function toggleWrap() {
    ideWrap = !ideWrap;
    if (cmView && CM) cmView.dispatch({ effects: cmWrapComp.reconfigure(ideWrap ? CM.EditorView.lineWrapping : []) });
    // states cache khác giữ config cũ → rebuild lazily: xóa cache trừ tab đang mở
    for (const k of Object.keys(cmStates)) if (k !== P.open) delete cmStates[k];
    if (cmView && P.open) cmStates[P.open] = cmView.state;
    persistIde(P);
    ideOut('Word wrap: ' + (ideWrap ? 'on' : 'off'));
  }
  function setActivity(id) {
    if (ideActivity === id && ideSidebarOn) { ideSidebarOn = false; }   // VS Code: click lại = toggle
    else { ideActivity = id; ideSidebarOn = true; }
    persistIde(P); refreshSidebar(); refreshActbar();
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
// ═══ ADR-44: CẦU NỐI PHÍM MỨC CỬA SỔ (dùng chung cho mọi app) ═══
// focusWin() (ADR-31) đặt DOM focus vào `.app-body`. App nào gắn phím ở control BÊN TRONG
// thì phím rơi vào `.app-body` và CHẾT IM LẶNG (đã cắn Notepad-ADR38, Calculator-ADR43).
// Cầu nối này chỉ CHUYỂN FOCUS + PHÁT LẠI sự kiện cho control đó — không tự xử lý logic,
// nên không nhân đôi ký tự và không đổi hành vi sẵn có.
