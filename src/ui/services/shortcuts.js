// ============================================================
// SHORTCUT TABLE + MENU ENGINE (ADR-31/33) — extracted from desktop.js
// ============================================================
// ADR-29 + ADR-31: Win+L / Win+V qua registry (fallback Ctrl+Alt tự động, đã
// loại AltGr). system:true → chạy cả trong textbox (bug 8), không xuyên lock.
shortcutRegister({ id: 'power.lock', scope: 'shell', key: 'Win+l', system: true, run: () => powerLock() });
shortcutRegister({ id: 'clipboard.history', scope: 'shell', key: 'Win+v', system: true, run: () => toggleClipHistory() });

// ═══ UNIVERSAL LIGHT-DISMISS (Win11): click ngoài → mọi popup tự đóng ═══
addEventListener('pointerdown', e => {
  // guard: target có thể là document/window (không phải Element) → không có .closest
  const t = e.target instanceof Element ? e.target : null;
  const hit = sel => t ? t.closest(sel) : null;
  if (!hit('.w11ctx')) closeCtxMenu();
  if (!hit('.cal-flyout') && !hit('#trayClock')) closeCalFlyout();
  if (!hit('.clip-flyout')) closeClipHistory();
  if (!hit('.qs-flyout') && !hit('.tray-block')) closeQuickSettings();
  if (!hit('.snap-flyout') && !hit('[data-c="max"]')) hideSnapFlyout();
  // Start / Search: click ngoài menu VÀ ngoài nút mở → đóng
  if ((startOpen || searchOpen) &&
      !hit('#startMenu') && !hit('#tbStart') && !hit('#tbSearch')) {
    startOpen = false; searchOpen = false; renderShell();
  }
  if (!hit('#powerFlyout') && !hit('#smPower'))
    powerFly.classList.add('hidden');
}, true);
// WINDOWS: Esc đóng Start/Search/flyout (bổ sung cho light-dismiss pointerdown).
// ADR-31: qua registry scope 'popup'. Menu/dialog tự xử lý Esc riêng (scope cao hơn
// nên đã chặn trước khi tới đây). Bug 12: Esc khi có CỬA SỔ đang focus phải thuộc về
// cửa sổ, không được rơi xuống app.js để "rời màn hình" — xem shell.escGuard bên dưới.
shortcutRegister({
  id: 'popup.escClose', scope: 'popup', key: 'Escape',
  when: () => startOpen || searchOpen || calFlyoutEl || qsEl || clipHistEl || taskViewEl ||
               !powerFly.classList.contains('hidden'),
  run: () => {
    if (taskViewEl) closeTaskView();          // ADR-34
    if (startOpen || searchOpen) { startOpen = false; searchOpen = false; renderShell(); }
    if (calFlyoutEl) closeCalFlyout();
    if (qsEl) closeQuickSettings();
    if (clipHistEl) closeClipHistory();
    if (!powerFly.classList.contains('hidden')) powerFly.classList.add('hidden');
  },
});
// ADR-31 bug 12: Esc KHÔNG được đăng xuất phiên khi một cửa sổ app đang focus.
// Windows: Esc thuộc về cửa sổ đang focus (Notepad/Explorer/Calc), chỉ khi
// desktop trống mới là "rời màn hình" (hành vi game — GIỮ NGUYÊN).
shortcutRegister({
  id: 'window.escOwned', scope: 'window', key: 'Escape',
  when: () => !!(focusedWinId && windows.get(focusedWinId)),
  run: () => {
    const fn = winEscHandlers.get(focusedWinId);
    if (fn) { try { fn(); } catch (err) { console.error('[input] esc handler', err); } }
  },
});

// items: [{icon, label, shortcut, action, disabled, sep, submenu, check}]
// hoặc {iconrow: [{icon, tip, action, disabled}]} — hàng nút Cut/Copy/… trên
// cùng như menu file của Win11.
//
// WIN11 BEHAVIOR (đối chiếu Windows 11 thật):
// • hover 300ms mở submenu (SPI_MENUSHOWDELAY mặc định ~400ms nhưng menu
//   hiện đại của Explorer nhanh hơn); menu cha KHÔNG biến mất
// • SAFE TRIANGLE: rê chéo từ item cha sang submenu KHÔNG đóng submenu —
//   kiểm tra vector di chuyển hướng về phía submenu ⇒ hoãn đóng
// • Esc đóng ĐÚNG MỘT cấp (submenu hiện tại), root mới đóng cả menu
// • ←  đóng submenu và trả focus về row cha; → mở và focus item đầu
// • không bao giờ tràn ra ngoài MÀN HÌNH ẢO (#screenEl), lật trái/kéo lên
let ctxRoot = null;
// AUDIT-FIX (bug B): mọi dialog đang mở đăng ký hàm huỷ ở đây; power-off gọi hết
// để promise được resolve và raw-key handler được gỡ (không có modal mồ côi).
const dialogCancels = new Set();
function screenBounds() {
  const el = document.getElementById('screenEl');
  return el ? el.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
}
function closeCtxMenu() {
  if (!ctxRoot) return;
  document.querySelectorAll('.w11ctx').forEach(m => {
    m.classList.remove('open');
    m.style.pointerEvents = 'none';
    setTimeout(() => m.remove(), 130);
  });
  ctxRoot = null;
  // ADR-31: trả quyền bàn phím về cửa sổ đang focus / desktop
  inputSetFocus('desktop', null);
  focusTopWindow();
}
// safe-triangle state: vị trí chuột 2 mẫu gần nhất (toàn cục cho mọi menu)
let _mx = 0, _my = 0, _pmx = 0, _pmy = 0;
addEventListener('pointermove', e => { _pmx = _mx; _pmy = _my; _mx = e.clientX; _my = e.clientY; }, true);
function movingToward(rect) {
  // chuột có đang di chuyển VỀ PHÍA hình chữ nhật submenu không?
  const dx = _mx - _pmx, dy = _my - _pmy;
  if (dx === 0 && dy === 0) return false;
  const tx = _mx < rect.left ? rect.left : rect.right;   // cạnh gần nhất theo hướng đi
  const toward = (_mx < rect.left && dx > 0) || (_mx > rect.right && dx < 0);
  if (!toward) return false;
  // chiếu quỹ đạo tới cạnh submenu, kiểm tra y có rơi vào khoảng mở rộng
  const t = (tx - _mx) / dx;
  if (t < 0) return false;
  const yAt = _my + dy * t;
  return yAt > rect.top - 30 && yAt < rect.bottom + 30;
}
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

