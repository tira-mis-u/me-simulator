// ============================================================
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
  let made = '';
  store.set(st => withDir(st, dir, ch => {
    made = zipUniqueName(ch, base, ext);            // dùng chung bộ đặt tên "(2)" của ADR-35
    ch.push({ name: made, type: 'file', content, mtime: clockNow() });
  }));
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

