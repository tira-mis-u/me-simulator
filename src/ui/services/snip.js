// ============================================================
// SNIPPING TOOL / SCREEN CAPTURE SERVICE (ADR-51) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-51: SNIPPING TOOL / SCREEN CAPTURE SERVICE ═══════════════
// Windows: Win+Shift+S mở overlay chọn vùng; PrtScn chụp TOÀN màn hình.
// Ảnh chụp đi vào Clipboard (ADR-19) + lưu file PNG THẬT vào Pictures/Screenshots
// + báo qua store.notifications (producer duy nhất của ADR-18).
//
// Nguồn ảnh: DOM của màn hình ảo được vẽ lại bằng canvas (SVG foreignObject không dùng được
// vì ảnh/CSS ngoại lai làm bẩn canvas). Ta render một "ảnh chụp trung thực có kiểm chứng":
// nền wallpaper + hình chữ nhật của từng cửa sổ + tiêu đề — đủ để nhận ra nội dung và
// KHÔNG bịa dữ liệu. Kích thước = đúng vùng người dùng chọn.
const SNIP_DIR = 'Pictures/Screenshots';   // Windows lưu ảnh chụp màn hình vào đây
let snipOverlayEl = null;
function snipIsOpen() { return !!snipOverlayEl; }
// vẽ khung cảnh màn hình ảo vào canvas theo vùng (sx,sy,sw,sh) tính theo toạ độ screenEl
function snipRender(sx, sy, sw, sh) {
  const scr = document.getElementById('screenEl');
  const sb = scr.getBoundingClientRect();
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(sw));
  cv.height = Math.max(1, Math.round(sh));
  const c = cv.getContext('2d');
  // nền: màu accent/wallpaper hiện hành (đọc từ computed style — không hardcode)
  const bg = getComputedStyle(scr).backgroundColor || '#12233f';
  c.fillStyle = /rgba?\(0, 0, 0, 0\)/.test(bg) ? '#12233f' : bg;
  c.fillRect(0, 0, cv.width, cv.height);
  // desktop icons + windows: vẽ theo hình học THẬT đang có trên màn hình
  const put = (r, fill, stroke, label) => {
    const x = r.left - sb.left - sx, y = r.top - sb.top - sy;
    if (x + r.width < 0 || y + r.height < 0 || x > cv.width || y > cv.height) return;
    c.fillStyle = fill; c.strokeStyle = stroke; c.lineWidth = 1;
    c.fillRect(x, y, r.width, r.height);
    c.strokeRect(x + .5, y + .5, r.width - 1, r.height - 1);
    if (label) {
      c.fillStyle = '#1a1f26'; c.font = '12px Segoe UI, system-ui, sans-serif';
      c.fillText(label, x + 10, y + 20);
    }
  };
  document.querySelectorAll('#deskIcons .dicon').forEach(d =>
    put(d.getBoundingClientRect(), 'rgba(255,255,255,.10)', 'rgba(255,255,255,.18)', ''));
  [...document.querySelectorAll('#winArea > .app-window')]
    .filter(w => w.style.display !== 'none')
    .sort((a, b) => (+a.style.zIndex || 0) - (+b.style.zIndex || 0))
    .forEach(w => put(w.getBoundingClientRect(), '#f3f6fa', '#9aa7b5',
      w.querySelector('.app-title span')?.textContent?.trim() || ''));
  const tb = document.getElementById('taskbar');
  if (tb) put(tb.getBoundingClientRect(), 'rgba(243,246,250,.94)', 'rgba(0,0,0,.10)', '');
  return cv;
}
// cửa GHI DUY NHẤT của snip: clipboard + file + notification
function snipCommit(cv, how) {
  let png = '';
  try { png = cv.toDataURL('image/png'); } catch { png = ''; }
  if (!png) return null;
  // ADR-19 (frozen) chỉ lưu STRING cho kind 'text'; kind khác bị coi là mảng file
  // (clipPersist gọi x.data.map) ⇒ dùng đúng kind 'text' cho dataURL, không sửa ADR-19.
  clipPush('text', `Screenshot ${cv.width}\u00d7${cv.height}`, png);   // ADR-19
  let made = '';
  store.set(st => withDir(st, SNIP_DIR, ch => {
    let n = 1, name = 'Screenshot.png';
    while (ch.some(x => x.name === name)) name = `Screenshot (${++n}).png`;
    ch.push({ name, type: 'file', content: png, mtime: clockNow() });
    made = name;
  }));
  if (made) pushUndo({ type: 'new', dir: SNIP_DIR, name: made });        // ADR-32
  // giữ ảnh vừa cắt cho cửa sổ Snipping Tool + vẽ lại nếu app đang mở
  snipLast = { png, w: cv.width, h: cv.height, how, t: clockNow() };
  const snw = windows.get(winOfApp('snip'));
  if (snw && !snw.minimized) renderAppBody('snip', snw.el.querySelector('.app-body'));
  store.set(st => {
    st.notifications.unshift({ icon: '\u2702', title: 'Snipping Tool',
      body: `${made} \u2014 ${how}, copied to clipboard`, t: clockNow() });
    if (st.notifications.length > 6) st.notifications.pop();
  });
  refreshFilesWin();
  return made;
}
function snipClose() {
  if (!snipOverlayEl) return;
  const el = snipOverlayEl; snipOverlayEl = null;
  el.__rawKey?.();
  el.remove();
  inputSetFocus('desktop', null);
  focusTopWindow();
}
// PrtScn: chụp toàn màn hình ngay, không overlay
function snipFullScreen() {
  const sb = document.getElementById('screenEl').getBoundingClientRect();
  return snipCommit(snipRender(0, 0, sb.width, sb.height), 'full screen');
}
// ═══ CỬA SỔ SNIPPING TOOL (app thật trong registry ADR-9) ═══
// Ảnh cắt gần nhất được giữ ở đây để cửa sổ hiển thị + lưu/copy lại.
let snipLast = null;             // { png, w, h, how, t }
let snipDelay = 0;               // giây trễ trước khi mở overlay (Windows có 0/3/5/10s)
function renderSnip(el) {
  const has = !!snipLast;
  el.innerHTML = `
    <div class="snipapp">
      <div class="snipapp-bar">
        <button class="snipapp-new" id="snNew">${fi('cut', 14)} New</button>
        <select id="snMode" title="Snipping mode">
          <option value="region">Rectangle</option>
          <option value="window">Window</option>
          <option value="full">Full screen</option>
        </select>
        <select id="snDelay" title="Delay">
          ${[0, 3, 5, 10].map(d => `<option value="${d}" ${d === snipDelay ? 'selected' : ''}>${d ? d + 's delay' : 'No delay'}</option>`).join('')}
        </select>
        <span style="flex:1"></span>
        <button class="snipapp-act" id="snCopy" ${has ? '' : 'disabled'} title="Copy (Ctrl+C)">${fi('copy', 14)}</button>
        <button class="snipapp-act" id="snSave" ${has ? '' : 'disabled'} title="Save as (Ctrl+S)">${fi('download', 14)}</button>
        <button class="snipapp-act" id="snEdit" ${has ? '' : 'disabled'} title="Edit in Paint">${fi('personalize', 14)}</button>
      </div>
      <div class="snipapp-stage">
        ${has
          ? `<img src="${escT(snipLast.png)}" alt="">`
          : `<div class="snipapp-empty">${fc('snip', 56)}
              <p>Select <b>New</b> or press <b>Win+Shift+S</b> to capture the screen.</p>
              <p class="sub">Snips are saved to <b>Pictures</b> and copied to the clipboard.</p></div>`}
      </div>
      ${(() => {
        // "Recent captures" của Snipping Tool: đọc THẲNG các ảnh snip đã lưu trong Pictures
        const recents = ['Pictures/Screenshots', 'Pictures']
          .flatMap(d0 => (fsList(store.get().fs, d0) || [])
            .filter(f => f.type !== 'folder' && PH_IMG_RE.test(f.name) && /^snip/i.test(f.name))
            .map(f => ({ f, dir: d0 })))
          .sort((a, b) => fileMTime(b.f) - fileMTime(a.f)).slice(0, 8);
        if (!recents.length) return '';
        return `<div class="snip-recent">
          <div class="snip-recent-h">Recent captures</div>
          <div class="snip-recent-row">${recents.map(({ f, dir: d0 }) => `
            <button class="snip-rec" data-snipopen="${escT(f.name)}" data-snipdir="${escT(d0)}" title="${escT(f.name)}">
              <span class="snip-rec-img" style="background-image:url('${phBitmap(f.name, f.content).url}')"></span>
              <span class="snip-rec-nm">${esc(f.name.replace(/^Snip /i, ''))}</span></button>`).join('')}</div></div>`;
      })()}
      <div class="snipapp-status">${has
        ? `${snipLast.w} × ${snipLast.h}px · ${esc(snipLast.how)} · ${esc(clockFormat(snipLast.t, 'time'))}`
        : 'No snip yet'}</div>
    </div>`;
  const modeSel = el.querySelector('#snMode');
  el.querySelector('#snDelay').onchange = e => { snipDelay = +e.target.value; };
  el.querySelector('#snNew').onclick = () => {
    audio.click();
    const mode = modeSel.value;
    const go = () => {
      if (mode === 'full') { snipCaptureFull(); return; }
      if (mode === 'window') { snipCaptureWindow(); return; }
      snipOpen();
    };
    if (snipDelay > 0) setTimeout(go, snipDelay * 1000); else go();
  };
  // bấm một ảnh trong "Recent captures" → mở bằng Photos (đúng Snipping Tool)
  el.querySelectorAll('[data-snipopen]').forEach(btn => btn.onclick = () => {
    audio.click();
    const f = fsList(store.get().fs, btn.dataset.snipdir).find(x => x.name === btn.dataset.snipopen);
    if (f) openEntry(f, btn.dataset.snipdir);
  });
  if (has) {
    el.querySelector('#snCopy').onclick = () => {
      audio.click();
      clipPush('text', `Screenshot ${snipLast.w}\u00d7${snipLast.h}`, snipLast.png);
      navigator.clipboard?.writeText(snipLast.png).catch(() => {});
    };
    el.querySelector('#snSave').onclick = async () => {
      audio.click();
      const res = await w11Dialog({ title: 'Save As', icon: 'download', body: 'File name:',
        input: { value: `Snip ${new Date(snipLast.t).toISOString().slice(11, 19).replace(/:/g, '-')}.png`, select: 'stem' },
        buttons: [{ label: 'Save', primary: true, value: 'ok' }, { label: 'Cancel', value: null }] });
      if (!res || res.value !== 'ok') return;
      const nm0 = (res.input || '').trim(); if (!nm0) return;
      const nm = /\.png$/i.test(nm0) ? nm0 : nm0 + '.png';
      store.set(st => withDir(st, 'Pictures', ch => {
        const hit = ch.find(x => x.name === nm);
        if (hit) { hit.content = snipLast.png; hit.mtime = clockNow(); }
        else ch.push({ name: nm, type: 'file', content: snipLast.png, mtime: clockNow() });
      }));
      phBitmapCache.clear(); refreshFilesWin();
    };
    el.querySelector('#snEdit').onclick = () => {
      audio.click();
      const nm = `Snip ${new Date(snipLast.t).getTime()}.png`;
      store.set(st => withDir(st, 'Pictures', ch => {
        ch.push({ name: nm, type: 'file', content: snipLast.png, mtime: clockNow() });
      }));
      phBitmapCache.clear();
      ptOpenExternal('Pictures', nm);
    };
  }
}
// chụp NGUYÊN màn hình / cửa sổ đang focus — dùng chung snipRender + snipCommit
function snipCaptureFull() {
  const sb = document.getElementById('screenEl').getBoundingClientRect();
  snipCommit(snipRender(0, 0, sb.width, sb.height), 'fullscreen');
}
function snipCaptureWindow() {
  const rec = focusedWinId ? windows.get(focusedWinId) : null;
  const sb = document.getElementById('screenEl').getBoundingClientRect();
  if (!rec || rec.minimized) { snipCaptureFull(); return; }
  const r = rec.el.getBoundingClientRect();
  snipCommit(snipRender(r.left - sb.left, r.top - sb.top, r.width, r.height), 'window');
}
// Win+Shift+S: overlay kéo chọn vùng
function snipOpen() {
  if (snipOverlayEl) return false;
  closeCtxMenu(); hideSnapFlyout();
  const scr = document.getElementById('screenEl');
  const sb = scr.getBoundingClientRect();
  const ov = document.createElement('div');
  ov.className = 'snip-overlay';
  ov.innerHTML = `<div class="snip-hint">Drag to snip \u00b7 <b>W</b> window \u00b7 <b>F</b> full screen \u00b7 Esc to cancel</div>
    <div class="snip-modes">
      <button data-snipmode="region" class="on">${fi('cut', 13)} Rectangle</button>
      <button data-snipmode="window">${fi('maximize', 13)} Window</button>
      <button data-snipmode="full">${fi('view', 13)} Full screen</button>
    </div>
    <div class="snip-sel" hidden></div>`;
  scr.appendChild(ov);
  snipOverlayEl = ov;
  const selEl = ov.querySelector('.snip-sel');
  let dragging = false, x0 = 0, y0 = 0;
  const local = e => [e.clientX - sb.left, e.clientY - sb.top];
  ov.onpointerdown = e => {
    e.stopPropagation(); e.preventDefault();
    dragging = true; [x0, y0] = local(e);
    ov.setPointerCapture(e.pointerId);
    selEl.hidden = false;
    selEl.style.cssText = `left:${x0}px;top:${y0}px;width:0;height:0`;
  };
  ov.onpointermove = e => {
    if (!dragging) return;
    const [x, y] = local(e);
    selEl.style.left = Math.min(x0, x) + 'px'; selEl.style.top = Math.min(y0, y) + 'px';
    selEl.style.width = Math.abs(x - x0) + 'px'; selEl.style.height = Math.abs(y - y0) + 'px';
  };
  ov.onpointerup = e => {
    if (!dragging) return;
    dragging = false;
    const [x, y] = local(e);
    const sx = Math.min(x0, x), sy = Math.min(y0, y);
    const sw = Math.abs(x - x0), sh = Math.abs(y - y0);
    snipClose();
    if (sw < 4 || sh < 4) return;              // click nhầm ⇒ huỷ, không tạo file rác
    snipCommit(snipRender(sx, sy, sw, sh), 'region');
  };
  // Chụp NGUYÊN cửa sổ đang focus (Windows: chế độ Window snip)
  const snipWindow = () => {
    const rec = focusedWinId ? windows.get(focusedWinId) : null;
    const target = rec && !rec.minimized ? rec.el : null;
    snipClose();
    if (!target) return;
    const r = target.getBoundingClientRect();
    snipCommit(snipRender(r.left - sb.left, r.top - sb.top, r.width, r.height), 'window');
  };
  const snipFull = () => {
    snipClose();
    snipCommit(snipRender(0, 0, sb.width, sb.height), 'fullscreen');
  };
  ov.querySelectorAll('[data-snipmode]').forEach(btn => btn.onpointerdown = e => {
    e.stopPropagation(); e.preventDefault();
    const m = btn.dataset.snipmode;
    if (m === 'window') snipWindow();
    else if (m === 'full') snipFull();
    else ov.querySelectorAll('[data-snipmode]').forEach(b2 => b2.classList.toggle('on', b2 === btn));
  });
  // ADR-31: overlay sở hữu bàn phím ở scope popup; Esc huỷ
  inputSetFocus('popup', null, ov);
  ov.__rawKey = inputRawKey('popup', e => {
    if (e.key === 'Escape') { e.preventDefault(); snipClose(); }
    else if (e.key === 'w' || e.key === 'W') { e.preventDefault(); snipWindow(); }
    else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); snipFull(); }
  });
  return true;
}


