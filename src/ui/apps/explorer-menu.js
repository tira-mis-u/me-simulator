// ============================================================
// MENU ENGINE + CONTEXT MENU (ADR-33) — part of explorer section
// ============================================================
// ═══════════════ ADR-33: MENU ENGINE — ACCELERATOR KEYS (DEP-3) ═══════════════
// Windows: gõ một chữ cái trong menu đang mở sẽ nhảy tới item bắt đầu bằng chữ đó.
// Một item duy nhất khớp ⇒ KÍCH HOẠT luôn; nhiều item khớp ⇒ chỉ chuyển focus và
// xoay vòng giữa các item đó (đúng hành vi USER32 của Windows).
// buildMenu là engine dùng chung MỌI surface (desktop/explorer/taskbar/notepad/
// jump list/Start) nên accelerator gắn ở ĐÂY = mọi menu có ngay, không fork.
//
// Label có thể chứa HTML (vd. '<b …>Recent</b>') ⇒ lấy chữ cái qua textContent,
// không regex trên chuỗi thô.
function menuAccelOf(label) {
  const d = document.createElement('div');
  d.innerHTML = String(label ?? '');
  const txt = (d.textContent || '').trim();
  const ch = txt.charAt(0);
  return /[a-z0-9]/i.test(ch) ? ch.toLowerCase() : null;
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
    // ADR-31: Ctrl+Esc là shortcut SHELL — menu sở hữu bàn phím nên nuốt nó,
    // KHÔNG được hiểu nhầm thành Escape (trước đây menu tự đóng).
    if (e.key === 'Escape' && (e.ctrlKey || e.altKey || e.metaKey)) return;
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
    // ═══ ADR-33: ACCELERATOR — chữ cái/số đơn (không kèm Ctrl/Alt/Meta) ═══
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      // chỉ xét item KHẢ DỤNG (bỏ disabled/separator/iconrow — như Windows)
      const cands = rows
        .map((r2, i) => ({ r2, i }))
        .filter(({ r2 }) => !r2.classList.contains('dis'))
        .filter(({ i }) => menuAccelOf(items[+rows[i].dataset.i]?.label) === k);
      if (cands.length === 1) {
        setFocus(cands[0].i);
        cands[0].r2.click();               // khớp DUY NHẤT ⇒ kích hoạt (Windows)
      } else if (cands.length > 1) {
        // nhiều item cùng chữ ⇒ xoay vòng focus, không kích hoạt
        const after = cands.find(c => c.i > focus) || cands[0];
        setFocus(after.i);
      }
    }
  });
  if (focusFirst) { m.focus(); setFocus(0); }
  else m.focus();
  // ADR-31 bug 3: menu SỞ HỮU bàn phím (scope 'menu' > shell) — Ctrl+Esc/Win+E
  // không còn chạy sau lưng menu đang mở.
  if (depth === 0) inputSetFocus('menu', null, m);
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
  xml: 'XML File', yml: 'YAML File', yaml: 'YAML File', sql: 'SQL File',
  zip: 'Compressed (zipped) Folder',   // ADR-35
  pdf: 'PDF Document', xps: 'XPS Document' };   // ADR-36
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
