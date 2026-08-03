// ============================================================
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
// ═══ ADR-62: mở ảnh có sẵn vào khung vẽ ═══
// Dùng lại decoder DUY NHẤT của ADR-16 (`phBitmap`) — không viết bộ giải mã thứ hai.
function ptLoadInto(dir, name, done) {
  const f = fsList(store.get().fs, dir).find(x => x.type !== 'folder' && x.name === name);
  if (!f) { done && done(false); return; }
  const bm = phBitmap(f.name, f.content);
  const img = new Image();
  img.onload = () => {
    // Paint thật: khung vẽ nhận ĐÚNG kích thước ảnh mở ra (không ép về 900×560, không thu nhỏ).
    paintDoc.width = Math.max(1, Math.min(4000, img.width));
    paintDoc.height = Math.max(1, Math.min(4000, img.height));
    const d = paintDoc.getContext('2d');
    d.fillStyle = '#ffffff'; d.fillRect(0, 0, paintDoc.width, paintDoc.height);
    d.drawImage(img, 0, 0);
    ptDocFile = { dir, name };
    ptUndo.length = 0; ptRedo.length = 0;      // undo của khung cũ không còn hợp lệ sau khi đổi cỡ
    done && done(true);
  };
  img.onerror = () => done && done(false);
  img.src = bm.url;
}
// seam DUY NHẤT cho registry openFile (mirror ADR-8/14/16)
function ptOpenExternal(dir, name) {
  launch('paint');
  ptPushUndo();
  ptLoadInto(dir, name, () => {
    const w = windows.get(winOfApp('paint'));
    if (w) renderAppBody('paint', w.el.querySelector('.app-body'));
  });
}
// ═══ ADR-49: Paint completion — undo/redo + shape tools + lưu PNG THẬT ═══
function ptSnapshot() {                       // ảnh trạng thái canvas trước khi vẽ
  try { return paintDoc.toDataURL('image/png'); } catch { return null; }
}
function ptPushUndo() {
  const snap = ptSnapshot();
  if (!snap) return;
  ptUndo.push(snap);
  if (ptUndo.length > PT_UNDO_CAP) ptUndo.shift();
  ptRedo = [];                                // hành động mới xoá nhánh redo (như ADR-32)
}
function ptRestore(dataUrl, done) {
  const img = new Image();
  img.onload = () => {
    const d = paintDoc.getContext('2d');
    d.fillStyle = '#fff'; d.fillRect(0, 0, paintDoc.width, paintDoc.height);
    d.drawImage(img, 0, 0);
    done && done();
  };
  img.src = dataUrl;
}
function ptCanUndo() { return ptUndo.length > 0; }
function ptCanRedo() { return ptRedo.length > 0; }
function ptDoUndo(done) {
  if (!ptUndo.length) return false;
  const cur = ptSnapshot();
  const prev = ptUndo.pop();
  if (cur) ptRedo.push(cur);
  ptRestore(prev, done);
  return true;
}
function ptDoRedo(done) {
  if (!ptRedo.length) return false;
  const cur = ptSnapshot();
  const next = ptRedo.pop();
  if (cur) ptUndo.push(cur);
  ptRestore(next, done);
  return true;
}
const PT_COLORS = ['#000000', '#7f7f7f', '#e33c2b', '#f0a04a', '#f2d43c', '#3e9e4f',
                   '#2b7de3', '#7a4a9c', '#e07ab8', '#8a5a3a', '#ffffff'];
function renderPaint(el) {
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
          <label style="font-size:11px;color:#5a6673">Size</label>
          <input type="range" id="ptSize" min="1" max="30" value="${ptSize}" style="width:62px">
        </div>
        ${ptTool === 'text' ? `<div class="pt-group">
          <label style="font-size:11px;color:#5a6673">Font</label>
          <input type="range" id="ptFont" min="8" max="72" value="${ptFont}" style="width:80px">
          <span style="font-size:11px;color:#5a6673" id="ptFontVal">${ptFont}px</span>
        </div>` : ''}
        <div class="pt-sep"></div>
        <div class="pt-group pt-swatches">
          ${PT_COLORS.map(c => `<button class="pt-sw ${c === ptColor ? 'sel' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}
          <input type="color" id="ptPick" value="${ptColor}" title="Custom color">
        </div>
      </div>
      <div class="pt-canvas-wrap"><canvas id="ptCv" width="${paintDoc.width}" height="${paintDoc.height}"></canvas></div>
      <div class="pt-status">${ptDocFile ? esc(ptDocFile.dir + '/' + ptDocFile.name) : 'Untitled'}
        <span style="margin-left:auto">${paintDoc.width} × ${paintDoc.height}px</span>
        <span style="margin-left:14px">${ptTool}${ptTool === 'text' ? ' · ' + ptFont + 'px' : ' · ' + ptSize + 'px'}</span>
        <span style="margin-left:14px">Save ${ptDocFile ? '→ ghi đè' : '→ Pictures'}</span></div>
    </div>`;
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
      { label: '<b style="font-size:11.5px;color:#5f6b78">Pictures</b>', disabled: true },
      ...(pics.length
        ? pics.map(f => ({ icon: 'file', label: esc(f.name), action: () => {
            ptPushUndo();                                  // mở ảnh cũng undo được (ADR-49)
            ptLoadInto('Pictures', f.name, () => renderPaint(el));
          } }))
        : [{ label: '(no images)', disabled: true }]),
    ]);
  };
  el.querySelector('#ptClearAll').onclick = () => {
    ptPushUndo();                                   // ADR-49: Clear cũng undo được
    // bản vẽ mới = khung mặc định của Paint (ảnh vừa mở có thể đã đổi kích thước khung)
    paintDoc.width = 900; paintDoc.height = 560;
    const d2 = paintDoc.getContext('2d');
    d2.fillStyle = '#fff'; d2.fillRect(0, 0, paintDoc.width, paintDoc.height);
    ptDocFile = null;                               // Save sẽ tạo file mới, không ghi đè ảnh cũ
    audio.click(); renderPaint(el);
  };
  el.querySelector('#ptUndo').onclick = () => { audio.click(); ptDoUndo(() => renderPaint(el)); };
  el.querySelector('#ptRedo').onclick = () => { audio.click(); ptDoRedo(() => renderPaint(el)); };
  // ADR-49: lưu PNG THẬT (dataURL) — trước đây ghi chuỗi placeholder nên Photos mở ra không có ảnh
  // ADR-62: có file đang mở ⇒ GHI ĐÈ chính nó (Paint thật); không thì tạo mới trong Pictures.
  const ptSaveNow = (asCopy) => {
    let png = '';
    try { png = paintDoc.toDataURL('image/png'); } catch { png = ''; }
    if (!png) return;
    if (ptDocFile && !asCopy) {
      const { dir, name } = ptDocFile;
      if (!fsWritable(dir)) {
        w11Dialog({ title: 'Paint', icon: 'warning', body: 'This location is read-only.',
          buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
        return;
      }
      store.set(st => withDir(st, dir, ch => {
        const hit = ch.find(x => x.name === name);
        if (hit) { hit.content = png; hit.mtime = clockNow(); }
        else ch.push({ name, type: 'file', content: png, mtime: clockNow() });
      }));
      phBitmapCache.clear();        // ADR-16 dùng chung cache decoder — ảnh đổi thì phải bỏ
      refreshFilesWin();
      renderPaint(el);
      return;
    }
    const base = ptDocFile ? ptDocFile.name.replace(/\.[^.]+$/, '') : 'drawing';
    store.set(st => withDir(st, 'Pictures', ch => {
      let n = 1, name = `${base}.png`;
      while (ch.some(x => x.name === name)) name = `${base} (${++n}).png`;
      ch.push({ name, type: 'file', content: png, mtime: clockNow() });
      ptDocFile = { dir: 'Pictures', name };
    }));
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
          renderPaint(el);
        });
      return;
    }
    if (ptTool === 'fill') {
      ptPushUndo();
      for (const c of [ctx, dctx]) { c.fillStyle = ptColor; c.fillRect(0, 0, paintDoc.width, paintDoc.height); }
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
    if (drawing) { drawing = false; renderPaint(el); }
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
    const w = windows.get(winOfApp('code'));
    if (w && !w.minimized) renderAppBody('code', w.el.querySelector('.app-body'));
  } catch (e) { console.warn('CodeMirror CDN chưa tải được — dùng fallback textarea', e); }
  cmLoading = false;
}
