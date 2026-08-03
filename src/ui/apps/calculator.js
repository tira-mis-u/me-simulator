// ============================================================
// CALCULATOR (ADR-15 COMPLETION) — extracted from desktop.js
// ============================================================
// ═══════════════ CALCULATOR (ADR-15 COMPLETION) ═══════════════
// State machine tuần tự KHÔNG precedence (đúng Windows Standard: 2+3×4=20).
// Thêm: lastOp/lastB (repeated equals), memory register, history, display formatter.
// ADR-57 Phase 7a — phân loại state theo §B.5:
//   PER-INSTANCE: thanh ghi đang tính (`calc`) + trạng thái mở flyout History (`calcHistOpen`)
//   PER-APP:      calcMode / calcHist / calcMem — Windows cũng CHIA SẺ giữa các cửa sổ
// `calc`/`calcHistOpen` giữ tên global làm "instance mặc định" (Phase 1-7: chỉ 1 cửa sổ);
// calcStateOf(winId) trả state của instance, seed LAZY từ global (U1 đã chứng minh an toàn).
const calc = { acc: null, op: null, out: '0', expr: '', fresh: true, done: false, lastOp: null, lastB: null };
let calcMem = null;          // memory register (MC/MR/MS/M+/M−) — persist · PER-APP
let calcHist = null;         // [{expr,result}] cap 20 — persist, lazy hydrate · PER-APP
let calcHistOpen = false;
// cửa đọc state per-instance của Calculator. Không có winId (gọi ngoài cửa sổ) ⇒ dùng global.
function calcStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return { calc, get histOpen() { return calcHistOpen; }, set histOpen(v) { calcHistOpen = v; } };
  if (!st.calc) {                       // seed lazy từ instance mặc định
    st.calc = { ...calc };
    st.histOpen = calcHistOpen;
  }
  return st;
}
function calcApply(a, op, b) {
  switch (op) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    case '÷': return b === 0 ? null : a / b;
    // ADR-52 — Scientific
    case 'xʸ': return Math.pow(a, b);
    case 'mod': return b === 0 ? null : a % b;
    // ADR-52 — Programmer (số nguyên, như Windows)
    case 'AND': return Math.trunc(a) & Math.trunc(b);
    case 'OR':  return Math.trunc(a) | Math.trunc(b);
    case 'XOR': return Math.trunc(a) ^ Math.trunc(b);
    case 'Lsh': return Math.trunc(a) << Math.trunc(b);
    case 'Rsh': return Math.trunc(a) >> Math.trunc(b);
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
  // ADR-52: chỉ nhóm hàng nghìn ở hệ THẬP PHÂN. BIN/OCT/HEX mà chèn dấu phẩy thì
  // "11111111" thành "11,111,111" — sai hoàn toàn (đo được ở verify D8).
  if (calcModeGet() === 'programmer' && calcBase !== 10) return str;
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
// ═══ ADR-52: Scientific / Programmer modes (ADR-15 chỉ có Standard) ═══
let calcMode = null;                  // lazy hydrate: 'standard' | 'scientific' | 'programmer'
let calcBase = 10;                    // Programmer: 16 | 10 | 8 | 2
function calcModeGet() {
  if (calcMode === null) calcMode = uiGet('calcMode', 'standard');
  if (!['standard', 'scientific', 'programmer', 'converter'].includes(calcMode)) calcMode = 'standard';
  return calcMode;
}
// ═══ Unit converter (Windows Calculator) — bảng hệ số THẬT, quy đổi qua đơn vị gốc ═══
const CALC_CONV = {
  length: { label: 'Length', base: 'm', units: [
    ['Millimeters', 'mm', 0.001], ['Centimeters', 'cm', 0.01], ['Meters', 'm', 1],
    ['Kilometers', 'km', 1000], ['Inches', 'in', 0.0254], ['Feet', 'ft', 0.3048],
    ['Yards', 'yd', 0.9144], ['Miles', 'mi', 1609.344]] },
  mass: { label: 'Weight and mass', base: 'kg', units: [
    ['Grams', 'g', 0.001], ['Kilograms', 'kg', 1], ['Tonnes', 't', 1000],
    ['Ounces', 'oz', 0.028349523125], ['Pounds', 'lb', 0.45359237], ['Stone', 'st', 6.35029318]] },
  temperature: { label: 'Temperature', base: 'C', units: [
    ['Celsius', '°C', 1], ['Fahrenheit', '°F', 1], ['Kelvin', 'K', 1]] },
  volume: { label: 'Volume', base: 'L', units: [
    ['Milliliters', 'mL', 0.001], ['Liters', 'L', 1], ['Cubic meters', 'm³', 1000],
    ['Cups (US)', 'cup', 0.2365882365], ['Pints (US)', 'pt', 0.473176473],
    ['Gallons (US)', 'gal', 3.785411784]] },
  data: { label: 'Data', base: 'MB', units: [
    ['Bytes', 'B', 1 / 1048576], ['Kilobytes', 'KB', 1 / 1024], ['Megabytes', 'MB', 1],
    ['Gigabytes', 'GB', 1024], ['Terabytes', 'TB', 1048576]] },
  time: { label: 'Time', base: 's', units: [
    ['Milliseconds', 'ms', 0.001], ['Seconds', 's', 1], ['Minutes', 'min', 60],
    ['Hours', 'h', 3600], ['Days', 'd', 86400], ['Weeks', 'wk', 604800]] },
};
let calcConv = null;     // {cat, from, to, val} — persist
function calcConvGet() {
  if (!calcConv) {
    const d = uiGet('calcConv', null);
    calcConv = (d && CALC_CONV[d.cat]) ? d : { cat: 'length', from: 0, to: 2, val: '1' };
  }
  return calcConv;
}
function calcConvSet(patch) {
  calcConv = { ...calcConvGet(), ...patch };
  uiSet('calcConv', calcConv);
}
// Nhiệt độ không tuyến tính theo hệ số ⇒ quy đổi riêng, đúng công thức.
function calcConvert(cat, fromIdx, toIdx, v) {
  const spec = CALC_CONV[cat];
  if (!spec || !isFinite(v)) return NaN;
  const fu = spec.units[fromIdx], tu = spec.units[toIdx];
  if (!fu || !tu) return NaN;
  if (cat === 'temperature') {
    const c = fu[1] === '°C' ? v : fu[1] === '°F' ? (v - 32) * 5 / 9 : v - 273.15;
    return tu[1] === '°C' ? c : tu[1] === '°F' ? c * 9 / 5 + 32 : c + 273.15;
  }
  return v * fu[2] / tu[2];
}
function calcModeSet(m) {
  if (!['standard', 'scientific', 'programmer', 'converter'].includes(m)) return false;
  calcMode = m; uiSet('calcMode', m);
  if (m !== 'programmer') calcBase = 10;
  return true;
}
const CALC_PADS = {
  standard: ['%', 'CE', 'C', '⌫', '1/x', 'x²', '√x', '÷', '7', '8', '9', '×',
             '4', '5', '6', '−', '1', '2', '3', '+', '±', '0', '.', '='],
  scientific: ['x²', 'x³', 'xʸ', 'CE', 'C', '⌫', '√x', 'ln', 'log', '1/x', '±', '%',
               'sin', 'cos', 'tan', '7', '8', '9', '÷', 'n!', 'π', '4', '5', '6', '×',
               'e', 'exp', '1', '2', '3', '−', 'mod', '(', ')', '0', '.', '+', '='],
  programmer: ['A', 'B', 'CE', 'C', '⌫', '÷', 'D', 'E', 'F', '7', '8', '9', '×',
               'AND', 'OR', '4', '5', '6', '−', 'XOR', 'NOT', '1', '2', '3', '+',
               'Lsh', 'Rsh', '±', '0', '='],
};
const CALC_BASES = [['HEX', 16], ['DEC', 10], ['OCT', 8], ['BIN', 2]];
function calcFactorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) return null;
  let r = 1; for (let i = 2; i <= n; i++) r *= i; return r;
}
// Programmer: hiển thị theo base hiện hành, luôn làm việc trên số nguyên (như Windows)
function calcToBase(n, base) {
  const i = Math.trunc(n);
  if (!isFinite(i)) return '0';
  return (i < 0 ? '-' : '') + Math.abs(i).toString(base).toUpperCase();
}
function calcFromBase(str, base) {
  const neg = String(str).startsWith('-');
  const v = parseInt(String(str).replace('-', ''), base);
  return isNaN(v) ? 0 : (neg ? -v : v);
}
function calcPushHist(expr, result) {
  calcHist.unshift({ expr, result });
  if (calcHist.length > 20) calcHist.pop();
  uiSet('calcHist', calcHist);
}
// Unit converter — bàn phím số THẬT, kết quả tính tức thì, persist lựa chọn.
function renderCalcConverter(el) {
  const cv = calcConvGet();
  const spec = CALC_CONV[cv.cat];
  const raw = String(cv.val ?? '0');
  const v = parseFloat(raw.replace(/,/g, ''));
  const out = calcConvert(cv.cat, cv.from, cv.to, v);
  const fmtOut = (n) => !isFinite(n) ? '—'
    : Math.abs(n) >= 1e12 || (Math.abs(n) < 1e-6 && n !== 0) ? n.toExponential(6)
    : String(parseFloat(n.toPrecision(12)));
  const PAD = ['CE', 'C', '⌫', '7', '8', '9', '4', '5', '6', '1', '2', '3', '±', '0', '.'];
  el.innerHTML = `
    <div class="calc calc-conv" tabindex="0" id="calcRoot">
      <div class="calc-top">
        <select class="calc-mode-sel" id="calcModeSel" title="Calculator mode">
          ${[['standard', 'Standard'], ['scientific', 'Scientific'], ['programmer', 'Programmer'], ['converter', 'Unit converter']]
            .map(([m, l]) => `<option value="${m}" ${m === 'converter' ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <select class="calc-mode-sel" id="convCat" title="Category">
          ${Object.entries(CALC_CONV).map(([k, sp]) =>
            `<option value="${k}" ${k === cv.cat ? 'selected' : ''}>${esc(sp.label)}</option>`).join('')}
        </select></div>
      <div class="conv-row">
        <div class="conv-val" id="convFromVal">${esc(raw)}</div>
        <select class="conv-unit" id="convFrom">
          ${spec.units.map((u, i) => `<option value="${i}" ${i === cv.from ? 'selected' : ''}>${esc(u[0])} (${esc(u[1])})</option>`).join('')}
        </select></div>
      <div class="conv-row conv-to">
        <div class="conv-val" id="convToVal">${esc(fmtOut(out))}</div>
        <select class="conv-unit" id="convTo">
          ${spec.units.map((u, i) => `<option value="${i}" ${i === cv.to ? 'selected' : ''}>${esc(u[0])} (${esc(u[1])})</option>`).join('')}
        </select></div>
      <button class="conv-swap" id="convSwap" title="Swap units">⇅ Swap</button>
      <div class="calc-grid calc-grid-conv">
        ${PAD.map(k => `<button class="calc-k ${'0123456789.'.includes(k) ? 'num' : ''}" data-ck="${k}" tabindex="-1">${k}</button>`).join('')}
      </div>
    </div>`;
  const rerender = () => renderCalcConverter(el);
  el.querySelector('#calcModeSel').onchange = e => {
    calcMode = e.target.value; uiSet('calcMode', calcMode); audio.click(); renderCalc(el);
  };
  el.querySelector('#convCat').onchange = e => {
    calcConvSet({ cat: e.target.value, from: 0, to: Math.min(1, CALC_CONV[e.target.value].units.length - 1) });
    audio.click(); rerender();
  };
  el.querySelector('#convFrom').onchange = e => { calcConvSet({ from: +e.target.value }); rerender(); };
  el.querySelector('#convTo').onchange = e => { calcConvSet({ to: +e.target.value }); rerender(); };
  el.querySelector('#convSwap').onclick = () => {
    const c = calcConvGet(); calcConvSet({ from: c.to, to: c.from }); audio.click(); rerender();
  };
  const typeKey = (k) => {
    const c = calcConvGet();
    let t = String(c.val ?? '0');
    if (k === 'C' || k === 'CE') t = '0';
    else if (k === '⌫') t = t.length > 1 ? t.slice(0, -1) : '0';
    else if (k === '±') t = t.startsWith('-') ? t.slice(1) : (t === '0' ? t : '-' + t);
    else if (k === '.') { if (!t.includes('.')) t += '.'; }
    else t = (t === '0' ? '' : t) + k;
    calcConvSet({ val: t });
    rerender();
  };
  el.querySelectorAll('[data-ck]').forEach(b => b.onclick = () => { audio.click(); typeKey(b.dataset.ck); });
  const root = el.querySelector('#calcRoot');
  root.onkeydown = e => {
    e.stopPropagation();
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); typeKey(e.key); }
    else if (e.key === '.' || e.key === ',') { e.preventDefault(); typeKey('.'); }
    else if (e.key === 'Backspace') { e.preventDefault(); typeKey('⌫'); }
    else if (e.key === 'Escape' || e.key === 'Delete') { e.preventDefault(); typeKey('C'); }
  };
  setTimeout(() => root.focus(), 20);
}
function renderCalc(el) {
  calcHydrate();
  // ADR-57 Phase 7a: thanh ghi tính toán thuộc về CỬA SỔ này (Phase 1-7 chỉ có 1 ⇒ y hệt trước)
  const cst = calcStateOf(winIdOfEl(el));
  const calc = cst.calc;                       // shadow global: renderer chỉ dùng state instance
  const calcHistOpen = cst.histOpen;
  const memOn = calcMem !== null;
  const mode = calcModeGet();                       // ADR-52
  const pad = CALC_PADS[mode] || CALC_PADS.standard;
  const isProg = mode === 'programmer';
  if (mode === 'converter') { renderCalcConverter(el); return; }
  el.innerHTML = `
    <div class="calc" tabindex="0" id="calcRoot">
      <div class="calc-top">
        <select class="calc-mode-sel" id="calcModeSel" title="Calculator mode">
          ${[['standard', 'Standard'], ['scientific', 'Scientific'], ['programmer', 'Programmer'], ['converter', 'Unit converter']]
            .map(([v, l]) => `<option value="${v}" ${mode === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <button class="calc-histbtn" id="calcHistBtn" title="History">${fi('clock', 15)}</button></div>
      <div class="calc-out"><div class="calc-expr">${esc(calc.expr) || '&nbsp;'}</div><div class="calc-val">${esc(fmtDisp(calc.out))}</div></div>
      <div class="calc-memrow">
        ${['MC', 'MR', 'M+', 'M−', 'MS'].map(k =>
          `<button class="calc-mk" data-k="${k}" ${(k === 'MC' || k === 'MR') && !memOn ? 'disabled' : ''} tabindex="-1">${k}</button>`).join('')}
        <span class="calc-mind">${memOn ? 'M' : ''}</span>
      </div>
      ${isProg ? `<div class="calc-baserow">
        ${CALC_BASES.map(([lbl, bv]) => `<button class="calc-base ${calcBase === bv ? 'sel' : ''}" data-base="${bv}" tabindex="-1">
          <b>${lbl}</b><span>${esc(calcToBase(calcFromBase(calc.out, calcBase), bv))}</span></button>`).join('')}
      </div>` : ''}
      <div class="calc-grid calc-grid-${mode}">
        ${pad.map(k => {
          const digit = '0123456789.'.includes(k) || (isProg && 'ABCDEF'.includes(k) && k.length === 1);
          const dis = isProg && (
            ('ABCDEF'.includes(k) && k.length === 1 && calcBase !== 16) ||
            (/^[0-9]$/.test(k) && +k >= calcBase));
          return `<button class="calc-k ${digit ? 'num' : ''} ${k === '=' ? 'eq' : ''}" data-k="${k}" ${dis ? 'disabled' : ''} tabindex="-1">${k}</button>`;
        }).join('')}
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
  // ADR-52: đổi mode + đổi base (Programmer). Đổi base = ĐỔI CÁCH HIỂN THỊ cùng một giá trị.
  const modeSel = el.querySelector('#calcModeSel');
  if (modeSel) modeSel.onchange = () => {
    audio.click();
    const prev = calcFromBase(calc.out, calcBase);
    calcModeSet(modeSel.value);
    if (calcModeGet() !== 'programmer') calc.out = fmt(prev);
    renderCalc(el);
  };
  el.querySelectorAll('[data-base]').forEach(bt => bt.onclick = () => {
    audio.click();
    const val = calcFromBase(calc.out, calcBase);       // đọc theo base CŨ
    calcBase = +bt.dataset.base;
    calc.out = calcToBase(val, calcBase);               // ghi theo base MỚI
    calc.fresh = true;
    renderCalc(el);
  });
  // ADR-43 (cùng lớp lỗi với ADR-38): phím trước đây chỉ gắn ở #calcRoot và trông chờ
  // root.focus() sau 30ms. focusWin() (ADR-31) đặt focus vào .app-body SAU đó ⇒ gõ số
  // không ăn (đo được: 7*8= không đổi gì; ép root.focus() thì 5+5=10 chạy).
  // Tách thành hàm dùng chung, gắn thêm ở MỨC CỬA SỔ.
  const calcKeys = e => {
    // ADR-15: clipboard (Windows Calculator Ctrl+C/V)
    if (e.ctrlKey && e.key === 'c') {
      e.preventDefault();
      navigator.clipboard?.writeText(calc.out).catch(() => {});
      clipPush('text', calc.out, calc.out);
      return true;
    }
    if (e.ctrlKey && e.key === 'v') {
      e.preventDefault();
      navigator.clipboard?.readText().then(t => {
        const n = parseFloat((t || '').replace(/,/g, ''));
        if (isFinite(n)) { calc.out = fmt(n); calc.fresh = false; calc.done = false; renderCalc(el); }
      }).catch(() => {});
      return true;
    }
    const map = {
      '/': '÷', '*': '×', '-': '−', '+': '+', '%': '%',
      'Enter': '=', '=': '=', 'Backspace': '⌫', 'Delete': 'CE', 'Escape': 'C',
      '.': '.', ',': '.',
      'r': '1/x', 'q': 'x²', '@': '√x', 'F9': '±',
    };
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); return true; }
    if (map[e.key] !== undefined) { e.preventDefault(); press(map[e.key]); return true; }
    return false;
  };
  root.onkeydown = e => { e.stopPropagation(); calcKeys(e); };
  // mức CỬA SỔ: chạy kể cả khi .app-body đang giữ focus (đúng pattern Explorer/Notepad)
  el.tabIndex = 0;
  el.onkeydown = e => {
    e.stopPropagation();
    if (isTextEntry(e.target)) return;      // ô nhập lồng trong app tự xử lý
    calcKeys(e);
  };
  setTimeout(() => root.focus(), 30);
  el.onclick = () => root.focus();
  // history flyout
  el.querySelector('#calcHistBtn').onclick = e => {
    e.stopPropagation(); audio.click();
    cst.histOpen = !cst.histOpen; renderCalc(el);      // ADR-57 Phase 7a: per-instance
  };
  el.querySelectorAll('.calc-hist-it').forEach(x => x.onclick = () => {
    const h = calcHist[+x.dataset.hi];
    if (!h) return;
    calc.out = h.result; calc.expr = h.expr; calc.fresh = true; calc.done = true;
    calc.acc = null; calc.op = null;
    cst.histOpen = false;                              // ADR-57 Phase 7a: per-instance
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
    // ═══ ADR-52: Scientific ═══
    else if (k === 'x³') { const n = cur(); calc.expr = 'cube(' + calc.out + ')'; calc.out = fmt(n * n * n); calc.fresh = true; }
    else if (k === 'ln') { const n = cur(); calc.expr = 'ln(' + calc.out + ')'; calc.out = n > 0 ? fmt(Math.log(n)) : 'Invalid input'; calc.fresh = true; }
    else if (k === 'log') { const n = cur(); calc.expr = 'log(' + calc.out + ')'; calc.out = n > 0 ? fmt(Math.log10(n)) : 'Invalid input'; calc.fresh = true; }
    else if (k === 'sin' || k === 'cos' || k === 'tan') {
      const n = cur(); const f = { sin: Math.sin, cos: Math.cos, tan: Math.tan }[k];
      calc.expr = k + '(' + calc.out + ')'; calc.out = fmt(f(n)); calc.fresh = true;
    }
    else if (k === 'n!') {
      const n = cur(); const r = calcFactorial(n);
      calc.expr = 'fact(' + calc.out + ')'; calc.out = r === null ? 'Invalid input' : fmt(r); calc.fresh = true;
    }
    else if (k === 'π') { calc.out = fmt(Math.PI); calc.fresh = true; calc.done = false; }
    else if (k === 'e') { calc.out = fmt(Math.E); calc.fresh = true; calc.done = false; }
    else if (k === 'exp') { const n = cur(); calc.expr = 'exp(' + calc.out + ')'; calc.out = fmt(Math.exp(n)); calc.fresh = true; }
    else if (k === 'xʸ' || k === 'mod') {
      // toán tử hai ngôi: dùng chung máy trạng thái acc/op sẵn có
      calc.acc = cur(); calc.op = k; calc.expr = fmtDisp(calc.out) + ' ' + k; calc.fresh = true; calc.done = false;
    }
    // ═══ ADR-52: Programmer ═══
    else if (k === 'AND' || k === 'OR' || k === 'XOR' || k === 'Lsh' || k === 'Rsh') {
      calc.acc = cur(); calc.op = k; calc.expr = fmtDisp(calc.out) + ' ' + k; calc.fresh = true; calc.done = false;
    }
    else if (k === 'NOT') {
      const n = Math.trunc(cur()); calc.expr = 'NOT(' + calc.out + ')';
      calc.out = calcModeGet() === 'programmer' ? calcToBase(~n, calcBase) : fmt(~n);
      calc.fresh = true;
    }
    else if ('ABCDEF'.includes(k) && k.length === 1) {           // chữ số hex
      calc.out = (calc.fresh || calc.out === '0') ? k : calc.out + k;
      calc.fresh = false; calc.done = false;
    }
    renderCalc(el);
  });
}

