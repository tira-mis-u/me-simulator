// ============================================================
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
// Nhờ vậy 5 helper của ADR-14 (npIsDirty/npDiskText/npFindFile/npPersistSession/npGuardExternal)
// và MỌI call-site `P.buf`/`P.file`/`P.find` chạy nguyên văn — không sửa một dòng nào của chúng.
function npNewTab(file, buf) {
  // KHÔNG dùng `??` cho `file`: `undefined` mang nghĩa "chưa seed từ global notepadFile"
  // (hợp đồng ADR-57 Phase 7d), khác hẳn `null` = tài liệu Untitled.
  return { file: arguments.length ? file : undefined, buf: buf ?? null,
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
// ADR-14: API cho Registry openFile (mirror ideOpenExternal) — mở file khi cửa sổ ĐANG mở
// cũng phải đổi document (launch() chỉ restoreWin, không re-render body)
// AUDIT-FIX (cross-subsystem data loss): npOpenExternal là cửa mở file của MỌI
// subsystem ngoài Notepad (Explorer double-click, Start Recommended, taskbar jump
// list, Search, file association). Trước đây nó ghi đè buffer THẲNG, bỏ qua
// save-guard của ADR-14 → công việc CHƯA LƯU của user bị xoá KHÔNG hỏi
// (đo được: "<<UNSAVED USER WORK>>" biến mất, không có ở npSession lẫn fs).
// File > Open trong app thì hỏi đúng — chỉ đường ngoài thủng. Áp đúng cùng
// save-guard đó tại đây (Save / Don't Save / Cancel), không đổi UI, không đổi
// hành vi khi buffer sạch.
function npOpenExternal(dir, name) {
  if (npIsDirty()) { npGuardExternal(dir, name); return; }
  npOpenExternalNow(dir, name);
}
function npOpenExternalNow(dir, name) {
  const P = npS();
  notepadFile = { dir, name };   // ADR-14: nguồn persist 'notepadFile' giữ nguyên
  P.file = notepadFile;
  P.buf = null;                  // buffer hydrate lại từ file mới
  P.find = { open: false, replace: false, q: '', r: '', mcase: false };
  persistShell();
  uiSet('npSession', { file: notepadFile, buf: null });
  launch('notepad');
  const w = windows.get(winOfApp('notepad'));
  if (w) renderAppBody('notepad', w.el.querySelector('.app-body'));
}
// Cùng contract dialog với npGuardDirty trong renderNotepad (ADR-14) — dùng
// module-level state nên gọi được từ ngoài closure render.
function npGuardExternal(dir, name) {
  const P = npS();
  const cur = P.file || notepadFile;
  const pending = P.buf;
  w11Dialog({ title: 'Notepad', icon: 'notepad',
    body: `Do you want to save changes to <b>${esc(cur?.name || 'Untitled')}</b>?`,
    buttons: [{ label: 'Save', primary: true, value: 'save' },
              { label: "Don't Save", value: 'nosave' },
              { label: 'Cancel', value: 'cancel' }] })
    .then(v => {
      if (v === 'cancel' || v === undefined) return;      // giữ nguyên buffer bẩn
      if (v === 'save') {
        if (cur?.name && fsWritable(cur.dir)) {
          store.set(st => withDir(st, cur.dir, ch => {
            const f = ch.find(x => x.type !== 'folder' && x.name === cur.name);
            if (f) { f.content = pending; f.mtime = clockNow(); }
          }));
        } else {
          // Untitled/readonly: không im lặng mất — giữ buffer, huỷ điều hướng
          return;
        }
      }
      npOpenExternalNow(dir, name);
    });
}
let npView = null;              // {zoom,wrap,statusBar,font,fontSize} — PER-APP (ADR-57 §B.5)
const NP_FONTS = ['Consolas', 'Cascadia Mono', 'Segoe UI', 'Courier New'];
function npViewGet() {
  if (!npView) npView = uiGet('npView', null) || { zoom: 100, wrap: true, statusBar: true, font: 'Consolas', fontSize: 13 };
  return npView;
}
function npFindFile(st, P = npS()) {
  const nf = P.file || notepadFile;
  if (!nf || !nf.name) return null;
  return fsList(st.fs, nf.dir).find(x => x.type !== 'folder' && x.name === nf.name) || null;
}
function npDiskText(P = npS()) { const f = npFindFile(store.get(), P); return f ? (f.content || '') : null; }
// dirty DERIVED — không flag rời (ADR-14)
function npIsDirty(P = npS()) {
  if (P.buf === null) return false;
  const disk = npDiskText(P);
  return disk === null ? P.buf !== '' : P.buf !== disk;
}
function npPersistSession(P = npS(), winId) {
  // ADR-61: hot-exit là session của APP (một bản). Chỉ instance PRIMARY được GHI, nếu không cửa
  // sổ thứ hai sẽ đè mất tài liệu chưa lưu của cửa sổ thứ nhất — đối xứng với luật khôi phục.
  if (winId !== undefined && !sessionRestoreAllowed(winId)) return;
  uiSet('npSession', { file: P.file || notepadFile, buf: npIsDirty(P) ? P.buf : null });
}
// ADR-60: dirty của MỘT tab bất kỳ (nhãn tab phải hiện ● kể cả khi tab đó không active).
// Dùng lại ĐÚNG quy tắc derived của ADR-14 — không thêm cờ dirty rời.
function npTabDirty(t) {
  if (!t || t.buf === null || t.buf === undefined) return false;
  const f = t.file && t.file.name
    ? fsList(store.get().fs, t.file.dir).find(x => x.type !== 'folder' && x.name === t.file.name)
    : null;
  const disk = f ? (f.content || '') : null;
  return disk === null ? t.buf !== '' : t.buf !== disk;
}
function renderNotepad(el, s) {
  // ADR-57 Phase 7d: document state của CHÍNH cửa sổ này
  const P = notepadStateOf(winIdOfEl(el));
  // seed lazy binding tài liệu từ global (nguồn hydrate ADR-14 'notepadFile' chạy trước mọi render)
  if (P.file === undefined) P.file = notepadFile;
  const v = npViewGet();
  // hydrate buffer: session hot-exit → disk → ''
  // ADR-61: CHỈ instance primary được khôi phục `npSession`; cửa sổ thứ hai mở phiên mới.
  if (P.buf === null) {
    const sess = sessionRestoreAllowed(winIdOfEl(el)) ? uiGet('npSession', null) : null;
    if (sess && JSON.stringify(sess.file) === JSON.stringify(P.file) && sess.buf !== null && sess.buf !== undefined) P.buf = sess.buf;
    else P.buf = npDiskText(P) ?? '';
  }
  const title = () => (P.file?.name || 'Untitled') + (npIsDirty(P) ? ' \u25cf' : '');
  // ADR-60: nhãn của MỘT tab bất kỳ — dirty tính theo chính tab đó, không theo tab đang mở.
  const tabLabel = (t) => (t.file?.name || 'Untitled') + (npTabDirty(t) ? ' \u25cf' : '');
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
      <span class="np-title" style="margin-left:auto;color:#8a95a3;font-size:11.5px">${esc(title())}</span>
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
      if (nm) nm.textContent = (t.file?.name || 'Untitled') + (npTabDirty(t) ? ' \u25cf' : '');
      x.title = t.file?.name || 'Untitled';
    });
  };
  const refreshTitle = () => { const t = el.querySelector('.np-title'); if (t) t.textContent = title(); refreshTabs(); };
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
  const doSave = async () => {
    audio.click();
    if (!P.file || !P.file.name) { await doSaveAs(); return; }
    if (!fsWritable(P.file.dir)) { await doSaveAs(); return; }   // ADR-5 guard giữ
    store.set(st => {
      const ff = npFindFile(st, P);
      if (ff) { ff.content = ta.value; ff.mtime = Date.now(); }
      else withDir(st, P.file.dir, ch => ch.push({ name: P.file.name, type: 'file', content: ta.value, mtime: Date.now() }));
    });
    P.buf = ta.value;
    npPersistSession(P, winIdOfEl(el)); refreshTitle();
  };
  const doSaveAs = async () => {
    const res = await w11Dialog({
      title: 'Save As', icon: 'paste',
      body: `<div style="margin-bottom:6px;color:#5f6b78">Save in: <b>C:\\Users\\user\\Documents</b></div>File name:`,
      input: { value: P.file?.name || '*.txt', select: 'stem' },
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
    if (exists && name !== P.file?.name) {
      const ow = await w11Dialog({ title: 'Confirm Save As', icon: 'copy',
        body: `<b>${esc(name)}</b> already exists.<br>Do you want to replace it?`,
        buttons: [{ label: 'Yes', primary: true, value: 'yes' }, { label: 'No', value: 'no' }] });
      if (ow !== 'yes') return false;
    }
    P.file = { dir: 'Documents', name };
    notepadFile = P.file;                 // ADR-14: persistShell/'notepadFile' đọc global
    store.set(st => withDir(st, 'Documents', ch => {
      const ex = ch.find(x => x.name === name);
      if (ex) { ex.content = ta.value; ex.mtime = Date.now(); }
      else ch.push({ name, type: 'file', content: ta.value, mtime: Date.now() });
    }));
    P.buf = ta.value;
    persistShell(); npPersistSession(P, winIdOfEl(el)); refreshTitle();
    return true;
  };
  // ═══ SAVE-GUARD pipeline (ADR-14): New/Open khi dirty → Save/Don't Save/Cancel ═══
  const npGuardDirty = async () => {
    P.buf = ta.value;
    if (!npIsDirty(P)) return true;
    const v2 = await w11Dialog({ title: 'Notepad', icon: 'notepad',
      body: `Do you want to save changes to <b>${esc(P.file?.name || 'Untitled')}</b>?`,
      buttons: [{ label: 'Save', primary: true, value: 'save' }, { label: "Don't Save", value: 'nosave' }, { label: 'Cancel', value: 'cancel' }] });
    if (v2 === 'cancel' || v2 === undefined) return false;
    if (v2 === 'save') {
      if (P.file?.name && fsWritable(P.file.dir)) { await doSave(); return true; }
      return await doSaveAs();
    }
    return true;   // nosave
  };
  const openDoc = (dir, name) => {
    P.file = name ? { dir, name } : null;
    notepadFile = P.file;                 // ADR-14: persistShell/'notepadFile' đọc global
    P.buf = null; P.find = { open: false, replace: false, q: '', r: '', mcase: false };
    persistShell(); npPersistSession(P, winIdOfEl(el));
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
        { label: '<b style="font-size:11.5px;color:#5f6b78">Recent</b>', disabled: true },
        ...recent.map(r => ({ icon: 'file', label: esc(r.name), action: () => openDoc(r.dir, r.name) })),
        { sep: true }] : []),
      { label: '<b style="font-size:11.5px;color:#5f6b78">Documents</b>', disabled: true },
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
    npPersistSession(P, winIdOfEl(el));
    renderNotepad(el, store.get());
  };
  const npNewTabOp = () => {
    P.buf = ta.value;
    P.tabs.push(npNewTab(null, ''));  // tab mới = Untitled rỗng (không hydrate từ npSession)
    P.active = P.tabs.length - 1;
    npPersistSession(P, winIdOfEl(el));
    renderNotepad(el, store.get());
  };
  // Lưu MỌI tab đang bẩn: tab đã có file thì ghi thẳng xuống fs; tab Untitled cần hỏi tên nên
  // chuyển sang tab đó rồi dùng đúng hộp thoại Save As sẵn có (không nhân bản logic lưu).
  const npSaveAll = async () => {
    P.buf = ta.value;
    const prev = P.active;
    for (let i = 0; i < P.tabs.length; i++) {
      const t = P.tabs[i];
      if (!npTabDirty(t)) continue;
      if (t.file?.name && fsWritable(t.file.dir)) {
        const { dir, name } = t.file;
        const text = t.buf ?? '';
        store.set(st => withDir(st, dir, ch => {
          const hit = ch.find(x => x.name === name);
          if (hit) { hit.content = text; hit.mtime = clockNow(); }
          else ch.push({ name, type: 'file', content: text, mtime: clockNow() });
        }));
      } else {
        P.active = i;
        renderNotepad(el, store.get());
        const w = windows.get(winOfApp('notepad'));
        const body = w ? w.el.querySelector('.app-body') : el;
        const ta2 = body.querySelector('#npArea');
        if (ta2) ta2.value = t.buf ?? '';
        await doSaveAs();
        return;                      // dialog đã re-render; dừng vòng lặp để không chạy trên DOM cũ
      }
    }
    P.active = Math.min(prev, P.tabs.length - 1);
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
      const ok = await npGuardDirty();
      if (!ok) { P.active = prev; renderNotepad(el, store.get()); return; }
      P.active = prev;
    }
    P.tabs.splice(i, 1);
    if (!P.tabs.length) P.tabs.push(npNewTab(null, ''));       // Notepad luôn còn ≥1 tab
    if (P.active > i) P.active--;
    if (P.active >= P.tabs.length) P.active = P.tabs.length - 1;
    npPersistSession(P, winIdOfEl(el));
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
    npPersistSession(P, winIdOfEl(el));
    refreshStatus();
  };
  applyView();
  refreshStatus();
  if (P.find.open) renderFindBar();
}

