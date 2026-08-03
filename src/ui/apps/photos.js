// ============================================================
// PHOTOS (ADR-16 REBUILD) — extracted from desktop.js
// ============================================================
// ═══════════════ PHOTOS (ADR-16 REBUILD) ═══════════════
// Image model: content 'data:image/*' → <img> thật; khác → decoder mô phỏng deterministic
// (hash → scenic bitmap, cache). State: phView/phCur/phZoom/phRot/phPan/phSlide — 1 source of truth.
// ═══ ADR-57 Phase 7c: PHOTOS — state của trình xem thuộc về CỬA SỔ ═══
// 9 biến global cũ (phView/phCur/phZoom/phFitZ/phRot/phPan/phSlide/phCropOn/phCropRect) gom vào
// MỘT container; mọi truy cập đi qua `photosStateOf(winId)` — cửa duy nhất, dùng chung cho cả
// renderer lẫn 7 helper ngoài renderer.
//
// ĐO TRƯỚC KHI SỬA (runtime, không đọc tài liệu) — 3 hành vi PHẢI giữ nguyên:
//   1. rotate+zoom → đóng → mở lại  ⇒ transform SỐNG (rotate(90deg) scale(.746) y hệt)
//   2. bật crop    → đóng → mở lại  ⇒ crop layer VẪN bật
//   3. slideshow đang chạy → đóng → mở lại ⇒ interval SỐNG và lái luôn cửa sổ mới
// Cả 3 là hệ quả của việc state nằm ở module scope. ADR-57 cấm đổi hành vi trước pha
// feature-enable ⇒ Phase 7c KHÔNG tách container: mọi instance CHIA SẺ `phState0`.
// Đây là điểm coexistence có chủ đích; Phase 10 (bật multi-instance cho các app còn lại) là pha
// cấp container riêng cho từng cửa sổ — chỉ sửa đúng một dòng trong `photosStateOf`.
const phState0 = {
  view: 'gallery',              // 'gallery' | 'viewer'
  cur: null,                    // {dir, name}
  zoom: null,                   // null = fit
  fitZ: 1,
  rot: 0,                       // 0/90/180/270 (view-state, không ghi file)
  pan: { x: 0, y: 0 },
  slide: null,                  // interval id
  cropOn: false,                // ADR-53: đang ở chế độ chọn vùng crop
  cropRect: null,               // ADR-53: {x,y,w,h} theo toạ độ ẢNH GỐC
};
function photosStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return phState0;                 // gọi ngoài cửa sổ (registry openFile, timer) — không ném
  // ADR-57 Phase 10: ĐÂY LÀ "một dòng" mà Phase 7c đã hẹn trước. Instance PRIMARY vẫn dùng
  // `phState0` (giữ nguyên 3 hành vi sống-qua-close đã đo ở 7c); instance thứ hai trở đi nhận
  // container RIÊNG và mở ở gallery.
  if (!st.photos) st.photos = wsIsPrimary(winId) ? phState0
    : { view: 'gallery', cur: null, zoom: null, fitZ: 1, rot: 0, pan: { x: 0, y: 0 },
        slide: null, cropOn: false, cropRect: null };
  return st.photos;
}
// helper ngoài renderer không nhận `el` ⇒ nhắm instance MRU-newest của Photos (quy ước ADR-57)
function phS() { return photosStateOf(winOfApp('photos')); }
let _phHydrated = false;
const phBitmapCache = new Map();
function phHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
// decoder mô phỏng: deterministic theo (name, content) — cùng file = cùng ảnh
function phBitmap(name, content) {
  const key = name + '\u0000' + (content || '');
  if (phBitmapCache.has(key)) return phBitmapCache.get(key);
  if (/^data:image\//.test(content || '')) {
    const out = { url: content, w: 0, h: 0, native: true };
    phBitmapCache.set(key, out);
    return out;
  }
  const h = phHash(key);
  const W = 640 + (h % 5) * 160, H = 400 + ((h >> 3) % 4) * 120;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const hue = h % 360, hue2 = (hue + 120 + (h >> 8) % 90) % 360;
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, `hsl(${hue},62%,72%)`);
  sky.addColorStop(1, `hsl(${hue},48%,88%)`);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H * 0.62);
  ctx.fillStyle = `hsla(${(hue + 40) % 360},85%,88%,.9)`;
  ctx.beginPath(); ctx.arc(W * (0.18 + ((h >> 5) % 60) / 100), H * 0.2, 26 + (h >> 7) % 22, 0, 7); ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = `hsl(${hue2},${30 + i * 9}%,${58 - i * 12}%)`;
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 24) {
      const y = H * (0.52 + i * 0.13) + Math.sin((x + i * 313 + (h % 97)) / (60 + i * 25)) * (16 + i * 12);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  }
  const out = { url: cv.toDataURL('image/png'), w: W, h: H, native: false };
  phBitmapCache.set(key, out);
  return out;
}
const PH_IMG_RE = /\.(png|jpe?g|gif|bmp|webp)$/i;
function phListIn(dir) { return fsList(store.get().fs, dir).filter(f => f.type !== 'folder' && PH_IMG_RE.test(f.name)); }
// Bộ sưu tập của Photos = Pictures VÀ các thư mục con (Screenshots, Camera Roll…),
// đúng như MS Photos — ảnh chụp màn hình phải xuất hiện mà không cần mở từng thư mục.
function phCollection() {
  const seen = new Set(), out = [];
  const walk = (dir, depth) => {
    for (const f of fsList(store.get().fs, dir) || []) {
      if (f.type === 'folder') { if (depth < 2) walk(dir + '/' + f.name, depth + 1); continue; }
      if (!PH_IMG_RE.test(f.name) || seen.has(dir + '/' + f.name)) continue;
      seen.add(dir + '/' + f.name);
      out.push({ ...f, __dir: dir });
    }
  };
  walk('Pictures', 0);
  return out.sort((a, b) => fileMTime(b) - fileMTime(a));
}
function phFindCur(P = phS()) {
  if (!P.cur) return null;
  return phListIn(P.cur.dir).find(f => f.name === P.cur.name) || null;
}
function phStopSlide(P = phS()) { if (P.slide) { clearInterval(P.slide); P.slide = null; } }
function phResetView(P = phS()) { P.zoom = null; P.rot = 0; P.pan = { x: 0, y: 0 }; }
// ═══ ADR-50: ghi góc xoay thành ẢNH THẬT trong fs ═══
// Vẽ bitmap hiện tại vào canvas đã xoay → PNG dataURL → store.set (cùng cửa ghi fs của cả hệ).
// asCopy=true: tạo file mới "name (rotated).png"; false: ghi đè chính file đang xem.
// ═══ ADR-53: CROP — chọn vùng trên ảnh rồi cắt thành ảnh THẬT ═══
function phCropReset(P = phS()) { P.cropOn = false; P.cropRect = null; }
// cắt theo phCropRect rồi ghi file (asCopy: tạo bản mới, ngược lại ghi đè)
function phCommitCrop(asCopy, P = phS()) {
  const r = P.cropRect;
  if (!r || r.w < 2 || r.h < 2) return false;
  const f = phFindCur(P);
  if (!f) return false;
  const dir = P.cur.dir;
  if (!fsWritable(dir)) {
    w11Dialog({ title: 'Photos', icon: 'warning', body: 'This location is read-only.',
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return false;
  }
  const bm = phBitmap(f.name, f.content);
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(r.w));
    cv.height = Math.max(1, Math.round(r.h));
    cv.getContext('2d').drawImage(img, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
    let png = '';
    try { png = cv.toDataURL('image/png'); } catch { png = ''; }
    if (!png) return;
    const base = f.name.replace(/\.[^.]+$/, '');
    store.set(st => withDir(st, dir, ch => {
      if (asCopy) {
        let n = 1, name = `${base} (cropped).png`;
        while (ch.some(x => x.name === name)) name = `${base} (cropped ${++n}).png`;
        ch.push({ name, type: 'file', content: png, mtime: clockNow() });
        P.cur = { dir, name };
      } else {
        const hit = ch.find(x => x.name === f.name);
        if (hit) { hit.content = png; hit.mtime = clockNow(); }
      }
    }));
    phBitmapCache.clear();
    phCropReset(P);
    P.zoom = null; P.rot = 0; P.pan = { x: 0, y: 0 };
    uiSet('phState', { cur: P.cur });
    refreshFilesWin();
    const w = windows.get(winOfApp('photos'));
    if (w) renderPhotos(w.el.querySelector('.app-body'), store.get());
  };
  img.src = bm.url;
  return true;
}
// Lật ảnh THẬT (ngang/dọc) rồi ghi xuống fs — cùng cửa ghi với rotate/crop.
function phCommitFlip(axis, P = phS()) {
  const f = phFindCur(P);
  if (!f) return false;
  const dir = P.cur.dir;
  if (!fsWritable(dir)) {
    w11Dialog({ title: 'Photos', icon: 'warning', body: 'This location is read-only.',
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return false;
  }
  const bm = phBitmap(f.name, f.content);
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const c = cv.getContext('2d');
    c.translate(axis === 'h' ? cv.width : 0, axis === 'v' ? cv.height : 0);
    c.scale(axis === 'h' ? -1 : 1, axis === 'v' ? -1 : 1);
    c.drawImage(img, 0, 0);
    let png = '';
    try { png = cv.toDataURL('image/png'); } catch { png = ''; }
    if (!png) return;
    store.set(st => withDir(st, dir, ch => {
      const hit = ch.find(x => x.name === f.name);
      if (hit) { hit.content = png; hit.mtime = clockNow(); }
    }));
    phBitmapCache.clear();
    P.zoom = null; P.pan = { x: 0, y: 0 };
    uiSet('phState', { cur: P.cur });
    refreshFilesWin();
    const w = windows.get(winOfApp('photos'));
    if (w) renderPhotos(w.el.querySelector('.app-body'), store.get());
  };
  img.src = bm.url;
  return true;
}
function phCommitRotation(asCopy, P = phS()) {
  const rot = ((P.rot % 360) + 360) % 360;
  if (!rot) return false;
  const f = phFindCur(P);
  if (!f) return false;
  const dir = P.cur.dir;
  if (!fsWritable(dir)) {
    w11Dialog({ title: 'Photos', icon: 'warning', body: 'This location is read-only.',
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return false;
  }
  const bm = phBitmap(f.name, f.content);
  const img = new Image();
  img.onload = () => {
    const swap = rot === 90 || rot === 270;
    const cv = document.createElement('canvas');
    cv.width = swap ? img.height : img.width;
    cv.height = swap ? img.width : img.height;
    const c = cv.getContext('2d');
    c.translate(cv.width / 2, cv.height / 2);
    c.rotate(rot * Math.PI / 180);
    c.drawImage(img, -img.width / 2, -img.height / 2);
    let png = '';
    try { png = cv.toDataURL('image/png'); } catch { png = ''; }
    if (!png) return;
    const base = f.name.replace(/\.[^.]+$/, '');
    store.set(st => withDir(st, dir, ch => {
      if (asCopy) {
        let n = 1, name = `${base} (rotated).png`;
        while (ch.some(x => x.name === name)) name = `${base} (rotated ${++n}).png`;
        ch.push({ name, type: 'file', content: png, mtime: clockNow() });
        P.cur = { dir, name };
      } else {
        const hit = ch.find(x => x.name === f.name);
        if (hit) { hit.content = png; hit.mtime = clockNow(); }
      }
    }));
    phBitmapCache.clear();          // ảnh đã đổi ⇒ bỏ cache cũ (nếu không sẽ hiện bản cũ)
    P.rot = 0; P.zoom = null; P.pan = { x: 0, y: 0 };
    uiSet('phState', { cur: P.cur });
    refreshFilesWin();
    const w = windows.get(winOfApp('photos'));
    if (w) renderPhotos(w.el.querySelector('.app-body'), store.get());
  };
  img.src = bm.url;
  return true;
}
// ═══ seam DUY NHẤT cho registry openFile (mirror ADR-8/14) ═══
function phOpenExternal(dir, name) {
  const P = phS();                       // instance MRU-newest (hoặc phState0 khi chưa có cửa sổ)
  P.cur = { dir, name };
  P.view = 'viewer';
  phResetView(P); phStopSlide(P);
  uiSet('phState', { cur: P.cur });
  launch('photos');
  const w = windows.get(winOfApp('photos'));
  if (w) renderAppBody('photos', w.el.querySelector('.app-body'));
}
function renderPhotos(el, s) {
  // ADR-57 Phase 7c: state của CHÍNH cửa sổ này (Phase 7c vẫn chia sẻ container ⇒ hành vi y hệt)
  const P = photosStateOf(winIdOfEl(el));
  if (!_phHydrated) {
    _phHydrated = true;
    const st = uiGet('phState', null);
    if (st && st.cur) { P.cur = st.cur; P.view = 'viewer'; }
  }
  if (P.view === 'viewer' && !phFindCur(P)) { P.view = 'gallery'; P.cur = null; phStopSlide(P); }
  // ─────────── GALLERY (collection = Pictures, như MS Photos) ───────────
  if (P.view === 'gallery') {
    phStopSlide(P);
    const pics = phCollection();
    el.innerHTML = `<div class="photos">
      <div class="ph-head"><b>All photos</b><span style="color:#8a95a3;font-size:11.5px;margin-left:8px">Pictures · ${pics.length} item${pics.length === 1 ? '' : 's'}</span></div>
      <div class="ph-grid">
        ${pics.length ? pics.map(p => {
          const bm = phBitmap(p.name, p.content);
          return `<div class="ph-item" data-ph="${escT(p.name)}" data-phdir="${escT(p.__dir || 'Pictures')}"
              title="${escT(p.name)} — ${escT(fsDisplayPath(p.__dir || 'Pictures'))}">
            <img class="ph-thumb-img" src="${bm.url}" draggable="false">
            <span>${esc(p.name)}</span></div>`;
        }).join('') : '<p style="color:#8a95a3;padding:8px">No photos yet — drag an image onto the desktop or capture one with the Snipping Tool.</p>'}
      </div></div>`;
    el.querySelectorAll('[data-ph]').forEach(x => {
      x.onclick = () => {
        audio.click();
        P.cur = { dir: x.dataset.phdir || 'Pictures', name: x.dataset.ph };
        P.view = 'viewer'; phResetView(P);
        uiSet('phState', { cur: P.cur });
        renderPhotos(el, store.get());
      };
    });
    return;
  }
  // ─────────── VIEWER ───────────
  const f = phFindCur(P);
  const siblings = phListIn(P.cur.dir);
  const idx = siblings.findIndex(x => x.name === P.cur.name);
  const bm = phBitmap(f.name, f.content);
  el.innerHTML = `<div class="photos ph-viewer-root">
    <div class="ph-tool">
      <button data-phc="back" title="All photos">${fi('arrowL', 15)}</button>
      <span class="ph-fname">${esc(f.name)}</span>
      <span class="ph-idx">${idx + 1}/${siblings.length}</span>
      <span style="flex:1"></span>
      <button data-phc="zo" title="Zoom out (−)">−</button>
      <span class="ph-zoomlbl" id="phZoomLbl"></span>
      <button data-phc="zi" title="Zoom in (+)">+</button>
      <button data-phc="fit" title="Fit (Ctrl+0)">${fi('restoreDown', 13)}</button>
      <button data-phc="one" title="Actual size (Ctrl+1)">1:1</button>
      <div class="sep"></div>
      <button data-phc="rotl" title="Rotate left (Shift+R)">⟲</button>
      <button data-phc="rotr" title="Rotate right (R)">⟳</button>
      <button data-phc="fliph" title="Flip horizontal (H)">⇄</button>
      <button data-phc="flipv" title="Flip vertical (V)">⇅</button>
      <button data-phc="save" title="Save rotation (Ctrl+S)" ${P.rot % 360 === 0 ? 'disabled' : ''}>${fi('check', 14)}</button>
      <button data-phc="savecopy" title="Save a copy" ${P.rot % 360 === 0 ? 'disabled' : ''}>${fi('copy', 14)}</button>
      <button data-phc="crop" title="Crop" class="${P.cropOn ? 'on' : ''}">${fi('cut', 14)}</button>
      ${P.cropOn ? `<button data-phc="cropapply" title="Apply crop" ${P.cropRect ? '' : 'disabled'}>${fi('check', 14)}</button>
      <button data-phc="cropcopy" title="Crop to a copy" ${P.cropRect ? '' : 'disabled'}>${fi('copy', 14)}</button>
      <button data-phc="cropcancel" title="Cancel crop">${fi('close', 13)}</button>` : ''}
      <div class="sep"></div>
      <button data-phc="slide" title="Slideshow (F5)" class="${P.slide ? 'on' : ''}">${fi('play', 13)}</button>
      <button data-phc="print" title="Print (Ctrl+P)">${fi('file', 14)}</button>
      <button data-phc="setbg" title="Set as desktop background">${fi('personalize', 14)}</button>
      <button data-phc="ren" title="Rename (F2)">${fi('rename', 14)}</button>
      <button data-phc="folder" title="Open containing folder">${fi('folder', 14)}</button>
      <button data-phc="del" title="Delete (Del)">${fi('delete', 14)}</button>
    </div>
    <div class="ph-stage" id="phStage" tabindex="0">
      <button class="ph-navbtn ph-prev" data-phc="prev" title="Previous (←)" ${siblings.length > 1 ? '' : 'disabled'}>${fi('chevL', 18)}</button>
      <img id="phImg" src="${bm.url}" draggable="false">
      ${P.cropOn ? '<div class="ph-croplayer" id="phCropLayer"><div class="ph-croprect" hidden></div></div>' : ''}
      <button class="ph-navbtn ph-next" data-phc="next" title="Next (→)" ${siblings.length > 1 ? '' : 'disabled'}>${fi('chevR', 18)}</button>
    </div>
    ${siblings.length > 1 ? `<div class="ph-film" id="phFilm">
      ${siblings.map(sf => `<button class="ph-film-i ${sf.name === f.name ? 'act' : ''}" data-phfilm="${escT(sf.name)}"
          title="${escT(sf.name)}" style="background-image:url('${phBitmap(sf.name, sf.content).url}')"></button>`).join('')}
    </div>` : ''}
    <div class="ph-status"><span>${esc(f.name)}</span>
      <span class="ph-status-m">${esc(entryTypeName(f))} · ${esc(fmtBytes(entrySizeOf(f)))} · ${esc(fmtMTime(f))}</span>
      <span style="margin-left:auto" id="phResLbl"></span></div>
  </div>`;
  const stage = el.querySelector('#phStage');
  appKeyBridge(el, () => el.querySelector('#phStage'));   // ADR-44
  // filmstrip: bấm một ô = nhảy thẳng tới ảnh đó (đúng Photos của Windows)
  el.querySelectorAll('[data-phfilm]').forEach(btn => btn.onclick = () => {
    audio.click();
    P.cur = { dir: P.cur.dir, name: btn.dataset.phfilm };
    phResetView(P); phCropReset(P);
    renderAppBody('photos', el);
  });
  const filmEl = el.querySelector('#phFilm');
  if (filmEl) filmEl.querySelector('.ph-film-i.act')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const img = el.querySelector('#phImg');
  const applyT = () => {
    const z = P.zoom ?? P.fitZ;
    img.style.transform = `translate(${P.pan.x}px,${P.pan.y}px) rotate(${P.rot}deg) scale(${z})`;
    const zl = el.querySelector('#phZoomLbl');
    if (zl) zl.textContent = Math.round(z * 100) + '%';
  };
  // ADR-50: nút Save/Save-a-copy chỉ bật khi ảnh ĐANG xoay — rot* không re-render toàn app
  // nên phải đồng bộ trạng thái disabled tại chỗ.
  // ═══ ADR-53: kéo chọn vùng crop — quy đổi toạ độ MÀN HÌNH → PIXEL ẢNH GỐC ═══
  const wireCrop = () => {
    const layer = el.querySelector('#phCropLayer');
    if (!layer) return;
    const rectEl = layer.querySelector('.ph-croprect');
    const imgEl = el.querySelector('#phImg');
    let dragging = false, x0 = 0, y0 = 0;
    const localOf = e => {
      const lr = layer.getBoundingClientRect();
      return [e.clientX - lr.left, e.clientY - lr.top];
    };
    layer.onpointerdown = e => {
      e.stopPropagation(); e.preventDefault();
      dragging = true; [x0, y0] = localOf(e);
      layer.setPointerCapture(e.pointerId);
      rectEl.hidden = false;
      rectEl.style.cssText = `left:${x0}px;top:${y0}px;width:0;height:0`;
    };
    layer.onpointermove = e => {
      if (!dragging) return;
      const [x, y] = localOf(e);
      rectEl.style.left = Math.min(x0, x) + 'px'; rectEl.style.top = Math.min(y0, y) + 'px';
      rectEl.style.width = Math.abs(x - x0) + 'px'; rectEl.style.height = Math.abs(y - y0) + 'px';
    };
    layer.onpointerup = e => {
      if (!dragging) return;
      dragging = false;
      const [x, y] = localOf(e);
      const ir = imgEl.getBoundingClientRect(), lr = layer.getBoundingClientRect();
      // vùng chọn trong hệ toạ độ của LAYER → trừ offset ảnh → nhân tỉ lệ về pixel gốc
      const selL = Math.min(x0, x), selT = Math.min(y0, y);
      const selW = Math.abs(x - x0), selH = Math.abs(y - y0);
      const offX = ir.left - lr.left, offY = ir.top - lr.top;
      const sx = (selL - offX) * (imgEl.naturalWidth / ir.width);
      const sy = (selT - offY) * (imgEl.naturalHeight / ir.height);
      const sw = selW * (imgEl.naturalWidth / ir.width);
      const sh = selH * (imgEl.naturalHeight / ir.height);
      // kẹp trong biên ảnh (kéo tràn ra ngoài vẫn hợp lệ, chỉ lấy phần giao)
      const cx = Math.max(0, Math.min(sx, imgEl.naturalWidth));
      const cy = Math.max(0, Math.min(sy, imgEl.naturalHeight));
      const cw = Math.max(0, Math.min(sx + sw, imgEl.naturalWidth) - cx);
      const chh = Math.max(0, Math.min(sy + sh, imgEl.naturalHeight) - cy);
      P.cropRect = (cw >= 2 && chh >= 2) ? { x: cx, y: cy, w: cw, h: chh } : null;
      // bật/tắt nút Apply tại chỗ (không re-render để giữ khung chọn đang hiện)
      ['cropapply', 'cropcopy'].forEach(k => {
        const bEl = el.querySelector(`[data-phc="${k}"]`);
        if (bEl) bEl.disabled = !P.cropRect;
      });
    };
  };
  const syncSaveBtns = () => {
    const on = (P.rot % 360) !== 0;
    ['save', 'savecopy'].forEach(k => {
      const bEl = el.querySelector(`[data-phc="${k}"]`);
      if (bEl) bEl.disabled = !on;
    });
  };
  const computeFit = () => {
    const iw = img.naturalWidth || bm.w || 800, ih = img.naturalHeight || bm.h || 500;
    const rot = P.rot % 180 !== 0;
    const cw = stage.clientWidth - 90, chh = stage.clientHeight - 20;
    const w0 = rot ? ih : iw, h0 = rot ? iw : ih;
    P.fitZ = Math.min(cw / w0, chh / h0, 1);
    const rl = el.querySelector('#phResLbl');
    if (rl) rl.textContent = `${iw} × ${ih}`;
    applyT();
  };
  img.onload = computeFit;
  if (img.complete) computeFit();
  const rerender = () => renderPhotos(el, store.get());
  const nav = dirn => {
    if (siblings.length < 2) return;
    phStopSlide(P);
    const ni = (idx + dirn + siblings.length) % siblings.length;
    P.cur = { dir: P.cur.dir, name: siblings[ni].name };
    phResetView(P);
    uiSet('phState', { cur: P.cur });
    rerender();
  };
  const setZoom = (z, cx, cy) => {
    const prev = P.zoom ?? P.fitZ;
    const next = Math.max(0.05, Math.min(8, z));
    if (cx !== undefined) {   // zoom quanh con trỏ: scale pan theo tỉ lệ
      const r0 = stage.getBoundingClientRect();
      const ox = cx - r0.left - r0.width / 2 - P.pan.x;
      const oy = cy - r0.top - r0.height / 2 - P.pan.y;
      P.pan.x -= ox * (next / prev - 1);
      P.pan.y -= oy * (next / prev - 1);
    }
    P.zoom = next;
    applyT();
  };
  const cmds = {
    back: () => { P.view = 'gallery'; phStopSlide(P); uiSet('phState', { cur: null }); rerender(); },
    prev: () => nav(-1), next: () => nav(1),
    zi: () => setZoom((P.zoom ?? P.fitZ) * 1.25), zo: () => setZoom((P.zoom ?? P.fitZ) / 1.25),
    fit: () => { P.zoom = null; P.pan = { x: 0, y: 0 }; computeFit(); },
    one: () => { P.zoom = 1; P.pan = { x: 0, y: 0 }; applyT(); },
    // ADR-50: nướng góc xoay vào ẢNH THẬT rồi ghi xuống fs (trước đây xoay chỉ là view-state,
    // đóng ảnh là mất). Dùng chính bitmap đang hiển thị nên WYSIWYG.
    // ADR-53: crop
    crop: () => { P.cropOn = !P.cropOn; P.cropRect = null; rerender(); },
    cropapply: () => phCommitCrop(false, P),
    cropcopy: () => phCommitCrop(true, P),
    cropcancel: () => { phCropReset(P); rerender(); },
    save: () => phCommitRotation(false, P),
    savecopy: () => phCommitRotation(true, P),
    fliph: () => phCommitFlip('h', P),
    flipv: () => phCommitFlip('v', P),
    rotl: () => { P.rot = (P.rot + 270) % 360; P.zoom = null; P.pan = { x: 0, y: 0 }; computeFit(); syncSaveBtns(); },
    rotr: () => { P.rot = (P.rot + 90) % 360; P.zoom = null; P.pan = { x: 0, y: 0 }; computeFit(); syncSaveBtns(); },
    slide: () => {
      if (P.slide) { phStopSlide(P); rerender(); return; }
      if (siblings.length < 2) return;
      P.slide = setInterval(() => {
        const w = windows.get(winOfApp('photos'));
        if (!w || w.minimized || !visible) { phStopSlide(P); return; }
        const sibs = phListIn(P.cur.dir);
        if (sibs.length < 2) { phStopSlide(P); return; }
        const i2 = sibs.findIndex(x => x.name === P.cur.name);
        P.cur = { dir: P.cur.dir, name: sibs[(i2 + 1) % sibs.length].name };
        phResetView(P);
        uiSet('phState', { cur: P.cur });
        renderPhotos(w.el.querySelector('.app-body'), store.get());
      }, 3000);
      rerender();
    },
    ren: async () => {
      const res = await w11Dialog({ title: 'Rename', icon: 'rename',
        body: 'New name:', input: { value: f.name, select: 'stem' },
        buttons: [{ label: 'Rename', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
      if (res.value !== 'ok') return;
      const nv = (res.input || '').trim();
      const err = validateRename(nv);
      if (err) { await w11Dialog({ title: 'Rename', icon: 'rename', body: esc(err), buttons: [{ label: 'OK', primary: true, value: 'ok' }] }); return; }
      if (nv !== f.name && fsList(store.get().fs, P.cur.dir).some(x => x.name === nv)) {
        await w11Dialog({ title: 'Rename', icon: 'rename', body: `A file named "<b>${esc(nv)}</b>" already exists.`, buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
        return;
      }
      // ADR-16: set P.cur TRƯỚC store.set — subscribe live-refresh chạy renderPhotos ngay
      // trong store.set; nếu P.cur còn tên cũ thì guard sẽ null nó (crash đã đo được)
      const rdir = P.cur.dir;
      P.cur = { dir: rdir, name: nv };
      uiSet('phState', { cur: P.cur });
      store.set(st => withDir(st, rdir, ch => { const x = ch.find(y => y.name === f.name); if (x) { x.name = nv; x.mtime = Date.now(); } }));
      rerender();
    },
    print: () => prtPrintDialog({ title: P.cur.name, text: `[Image] ${P.cur.name}`, dir: P.cur.dir }),
    setbg: () => { persSetPicture(P.cur.dir, P.cur.name); audio.click(); },
    folder: () => { navTo(P.cur.dir); launch('files'); },
    del: () => {
      const dir0 = P.cur.dir, nm = f.name;
      // ADR-16: chọn ảnh kế + set P.cur TRƯỚC store.set (tránh race với live-refresh subscribe)
      const restAfter = siblings.filter(x => x.name !== nm);
      if (restAfter.length) { P.cur = { dir: dir0, name: restAfter[Math.min(idx, restAfter.length - 1)].name }; }
      else { P.view = 'gallery'; P.cur = null; }
      phResetView(P);
      uiSet('phState', { cur: P.view === 'viewer' ? P.cur : null });
      rbDelete([{ name: nm, dir: dir0 }], { silent: true });   // ADR-20: qua pipeline, không dialog (app-internal)
      rerender();
    },
  };
  el.querySelectorAll('[data-phc]').forEach(b => b.onclick = e => { e.stopPropagation(); audio.click(); cmds[b.dataset.phc]?.(); });
  wireCrop();                                     // ADR-53
  // wheel zoom quanh con trỏ
  stage.onwheel = e => {
    e.preventDefault();
    setZoom((P.zoom ?? P.fitZ) * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
  };
  // pan drag
  stage.onpointerdown = e => {
    if (e.target.closest('.ph-navbtn')) return;
    if (P.slide) { phStopSlide(P); rerender(); return; }   // click dừng slideshow
    const sx = e.clientX - P.pan.x, sy = e.clientY - P.pan.y;
    const move = ev => { P.pan = { x: ev.clientX - sx, y: ev.clientY - sy }; applyT(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  // keyboard
  stage.onkeydown = e => {
    e.stopPropagation();
    // ADR-50: Ctrl+S lưu góc xoay thành ảnh thật
    if (e.ctrlKey && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); cmds.print(); return; }
    if (e.ctrlKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); cmds.save(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); nav(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); nav(1); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); cmds.zi(); }
    else if (e.key === '-') { e.preventDefault(); cmds.zo(); }
    else if (e.ctrlKey && e.key === '0') { e.preventDefault(); cmds.fit(); }
    else if (e.ctrlKey && e.key === '1') { e.preventDefault(); cmds.one(); }
    else if (e.key === 'h' || e.key === 'H') { e.preventDefault(); cmds.fliph(); }
    else if (e.key === 'v' || e.key === 'V') { e.preventDefault(); cmds.flipv(); }
    else if (e.key === 'r') { e.preventDefault(); cmds.rotr(); }
    else if (e.key === 'R') { e.preventDefault(); cmds.rotl(); }
    else if (e.key === 'Delete') { e.preventDefault(); cmds.del(); }
    else if (e.key === 'F2') { e.preventDefault(); cmds.ren(); }
    else if (e.key === 'F5') { e.preventDefault(); cmds.slide(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (P.slide) { phStopSlide(P); rerender(); } else cmds.back(); }
  };
  // Esc thuộc về cửa sổ Photos: ưu tiên thoát crop → dừng slideshow → quay lại gallery.
  // Trước đây chỉ chạy khi focus nằm đúng trên #phStage; click lên toolbar là Esc mất tác dụng.
  winOnEscape(el, () => {
    if (P.cropOn) { phCropReset(P); rerender(); return true; }
    if (P.slide) { phStopSlide(P); rerender(); return true; }
    if (P.view === 'viewer') { cmds.back(); return true; }
    return false;
  });
  setTimeout(() => stage.focus(), 30);
}
// ---------------- Settings ----------------
// ═══ ADR-57 Phase 7b: SETTINGS — trang đang xem thuộc về CỬA SỔ, không phải app ═══
// Phân loại theo ADR-57 §B.5:
//   PER-INSTANCE : trang điều hướng (`page`) — cùng lớp với `filesDir`/`expTabs`.
//   PER-APP      : `settingsToggles`, `userName`, `deviceName`, personalization… (giữ global, Windows
//                  cũng chia sẻ giữa mọi cửa sổ) ⇒ KHÔNG đụng tới.
// Biến global `settingsPage` KHÔNG bị xoá: nó đổi vai thành (a) trang mặc định cho instance MỚI và
// (b) khoá persist của ADR-12/ADR-37 ('settingsPage' qua persistShell) ⇒ hydrate/persist y hệt.
function settingsStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  // element rời khỏi registry (render trên DOM đã tháo): rơi về global — không ném, không mất trang
  if (!st) return { get page() { return settingsPage; }, set page(v) { settingsPage = v; } };
  if (st.settings === undefined) st.settings = { page: settingsPage };   // seed lazy (U1: renderer không ghi global)
  return st.settings;
}
// Deep-link từ NGOÀI cửa sổ (notification action, ctx menu desktop/taskbar, search result).
// Đây là điểm coexistence ADR-57: nguồn phát không biết winId nào sẽ nhận. Quy ước: instance
// MRU-newest nhận deep-link (giống Windows: Settings đưa cửa sổ đang có lên và đổi trang).
// Hành vi đo được trước Phase 7b được giữ NGUYÊN: khi cửa sổ đang mở, `launch` đi nhánh
// restoreWin (KHÔNG renderAppBody) ⇒ trang chỉ đổi ở lần re-render kế tiếp.
function settingsGoto(page) {
  settingsPage = page;                       // mặc định cho instance mới + nguồn persist
  persistShell();
  const wid = winOfApp('settings');
  const st = wid ? stateOf(wid) : null;
  if (st && st.settings) st.settings.page = page;   // instance đang mở nhận trang mới
  launch('settings');
}
function renderSettings(el, s, d) {
  // ADR-57 Phase 7b: trang của CHÍNH cửa sổ này (Phase 1-7 chỉ có 1 ⇒ giá trị y hệt trước)
  const sst = settingsStateOf(winIdOfEl(el));
  // ADR-12: toggles persist (source of truth 'settingsToggles'; effect qua applySettingsToggles)
  const tg = uiGet('settingsToggles', { notifications: true, nightlight: false, transparency: true, animations: true });
  const toggle = (key, label, sub) => `
    <div class="set-card set-toggle">
      <div style="flex:1"><b>${label}</b>${sub ? `<div style="font-size:11px;color:#7c8794">${sub}</div>` : ''}</div>
      <button class="w11-switch ${tg[key] ? 'on' : ''}" data-tg="${key}"><span class="knob"></span></button>
    </div>`;
  const userName = uiGet('userName', 'user');
  const deviceName = uiGet('deviceName', 'STUDYROOM-PC');
  const au28 = audio.audioGet();   // ADR-28
  const vol = Math.round(au28.master * 100);
  const setQ = (el.__setQ || '');
  const pages = {
    system: () => {
      const dC = driveInfo(s.fs, 'C');
      const usedPct = Math.max(1, Math.round((dC.used / dC.total) * 100));
      const gb = fmtBytes;
      return `<h3>System</h3>
      <div class="set-hero">
        <div class="set-hero-ico">${fc('thispc', 46)}</div>
        <div><b>${esc(deviceName)}</b>
          <div class="set-hero-sub">Intel Core i9-14900KS · 64 GB RAM · RTX 5070 Ti</div>
          <div class="set-hero-sub">Windows 11 Pro · Version 24H2 (Build 26100)</div></div>
      </div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Local Disk (C:)</b>
        <div style="font-size:11px;color:#7c8794">${gb(dC.free)} free of ${gb(dC.total)}</div>
        <div class="tm-bar" style="margin-top:6px"><i style="width:${usedPct}%"></i></div></div>
        <button class="tm-btn" data-sysgo="storage">Storage settings</button></div>
      <div class="set-card"><b>Device name</b> ${esc(deviceName)}</div>
      <div class="set-card"><b>Windows 11 Pro</b> Version 24H2 (Build 26100)</div>
      ${toggle('notifications', 'Notifications', 'Get notifications from apps and other senders')}
      ${toggle('nightlight', 'Night light', 'Use warmer colors to help block blue light')}
      <div class="set-card set-toggle"><div style="flex:1"><b>24-hour time</b>
        <div style="font-size:11px;color:#7c8794">Taskbar clock and timestamps use 24-hour format</div></div>
        <button class="w11-switch ${clockGet().format24 === true ? 'on' : ''}" id="setClk24"><span class="knob"></span></button></div>`;
    },
    sound: () => `<h3>Sound</h3>
      <div class="set-card set-toggle"><span style="color:${au28.muted ? '#8a95a3' : '#0067c0'}">${fi('volume', 18)}</span>
        <div style="flex:1"><b>Output device</b>
          <div style="font-size:11px;color:#7c8794">${esc(au28.device)} — Default device</div></div>
        <button class="w11-switch ${au28.muted ? '' : 'on'}" id="setMute" title="${au28.muted ? 'Unmute' : 'Mute'}"><span class="knob"></span></button></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Volume</b>
        <div style="font-size:11px;color:#7c8794">Master volume — same control as Quick Settings</div></div>
        <input type="range" id="setVol" min="0" max="100" value="${vol}" style="width:160px">
        <span id="setVolVal" style="width:34px;text-align:right;font-size:12px">${vol}%</span></div>
      <div class="set-card" style="display:block"><b>Output levels</b>
        <div style="font-size:11px;color:#7c8794;margin:4px 0 8px">Per-app volume mixer</div>
        ${(() => {
          const mix = [...windows.keys()].map(w => appOfWin(w)).filter((v, i, a) => v && a.indexOf(v) === i);
          const rows = mix.length ? mix : ['system'];
          return rows.map(id => {
            const nm = id === 'system' ? 'System sounds' : APPS[id].name;
            const lv = id === 'system' ? 100 : 60 + (phHash(id) % 40);
            const eff = au28.muted ? 0 : Math.round(lv * au28.master);
            return `<div class="snd-mix"><span class="snd-mix-nm">${id === 'system' ? fi('volume', 13) : appIcon(id, 15)} ${esc(nm)}</span>
              <span class="snd-mix-bar"><i style="width:${eff}%"></i></span>
              <span class="snd-mix-v">${eff}%</span></div>`;
          }).join('');
        })()}</div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Input device</b>
        <div style="font-size:11px;color:#7c8794">Microphone Array (Realtek Audio) — Default</div></div>
        <span style="font-size:11.5px;color:#107c41">Ready</span></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Mono audio</b>
        <div style="font-size:11px;color:#7c8794">Combine left and right channels into one</div></div>
        <button class="w11-switch ${uiGet('sndMono', false) ? 'on' : ''}" id="setMono"><span class="knob"></span></button></div>
      <div class="set-card"><b>More sound settings</b>
        <span style="color:#7c8794;font-size:11.5px">2 output devices · 1 input device · 48 000 Hz, 24-bit</span></div>`,
    network: () => { const net = netGet(); return `<h3>Network & internet</h3>
      <div class="set-card"><span style="color:${s.ethernet.plugged && d.pcOnline ? '#107c41' : '#c42b1c'}">${fi('ethernet', 16)}</span>
        <b>Ethernet</b> ${s.ethernet.plugged ? (s.router.on ? 'Connected — 1 Gbps' : 'No internet (router off?)') : 'Cable unplugged'}</div>
      <div class="set-card set-toggle"><span style="color:${net.wifiLinked ? '#107c41' : '#8a95a3'}">${fi('wifi', 16)}</span>
        <div style="flex:1"><b>Wi-Fi</b> ${net.wifiOn ? (net.wifiLinked ? esc(net.ssid) + ' — connected, secured' : 'On — not connected') : 'Off'}</div>
        <button class="w11-switch ${net.wifiOn ? 'on' : ''}" id="setWifiSw"><span class="knob"></span></button></div>
      <div class="set-card"><span style="color:${s.router.on ? '#107c41' : '#8a95a3'}">${fi('wifi', 16)}</span>
        <b>Router "StudyRoom"</b> ${s.router.on ? 'Broadcasting Wi-Fi · 2.4 GHz + 5 GHz' : 'Off — switch the router on at the desk'}</div>
      <div class="set-card" style="display:block"><b>Properties</b>
        <div class="net-props">
          ${[['Connectivity', d.pcOnline ? 'Connected to the Internet' : 'No Internet access'],
             ['Link speed (Receive/Transmit)', s.ethernet.plugged ? '1000/1000 (Mbps)' : '—'],
             ['IPv4 address', d.pcOnline ? '192.168.1.10' : '—'],
             ['IPv4 DNS servers', d.pcOnline ? '192.168.1.1 (Unencrypted)' : '—'],
             ['Default gateway', d.pcOnline ? '192.168.1.1' : '—'],
             ['Physical address (MAC)', 'A4-7B-2E-91-C0-5D'],
             ['Manufacturer', 'Realtek Semiconductor Corp.'],
             ['Description', 'Realtek Gaming 2.5GbE Family Controller'],
             ['Driver version', '11.19.0710.2024']].map(([k, v]) =>
            `<div class="net-prop"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}
        </div></div>
      <div class="set-card" style="display:block"><b>Data usage</b>
        <div style="font-size:11px;color:#7c8794;margin:4px 0 8px">Last 30 days</div>
        ${(() => {
          const rows = [['Microsoft Edge', 4.82], ['System', 1.14], ['Windows Update', 0.73], ['Store', 0.21]];
          const max = rows[0][1];
          return rows.map(([nm, gb]) => `<div class="snd-mix"><span class="snd-mix-nm">${esc(nm)}</span>
            <span class="snd-mix-bar"><i style="width:${Math.round(gb / max * 100)}%"></i></span>
            <span class="snd-mix-v">${gb.toFixed(2)} GB</span></div>`).join('');
        })()}</div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Metered connection</b>
        <div style="font-size:11px;color:#7c8794">Limit background data on this network</div></div>
        <button class="w11-switch ${uiGet('netMetered', false) ? 'on' : ''}" id="setMetered"><span class="knob"></span></button></div>`; },
    personal: () => {
      // ADR-23: ĐỌC persGet, GHI persSet — Settings không giữ state riêng
      const p = persGet();
      const WPS = [['blue', 'Windows (default)'], ['dark', 'Dark'], ['sunrise', 'Sunrise'], ['forest', 'Forest'], ['slate', 'Slate']];
      const ACCENTS = ['#0067c0', '#7719aa', '#c30052', '#c74634', '#0f7b0f', '#5c6bc0', '#00707a'];
      const picLabel = p.picture.kind === 'file' ? p.picture.name : (WPS.find(w => w[0] === p.picture.id)?.[1] || 'Windows');
      // ẢNH THẬT trong máy ảo — chọn trực tiếp làm hình nền, đúng nút "Browse photos" của Windows
      const myPics = ['Pictures', 'Desktop', 'Downloads']
        .flatMap(d0 => phListIn(d0).map(f => ({ dir: d0, f })))
        .slice(0, 12);
      const thMode = themeGet().mode;
      return `<h3>Personalization</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Choose your mode</b>
        <div style="font-size:11px;color:#7c8794">Change the colors that appear in Windows and your apps</div></div>
        <select id="persThMode" class="pers-mode-sel">
          <option value="light" ${thMode === 'light' ? 'selected' : ''}>Light</option>
          <option value="dark" ${thMode === 'dark' ? 'selected' : ''}>Dark</option>
          <option value="custom" ${thMode === 'custom' ? 'selected' : ''}>Custom</option>
        </select></div>
      <div class="set-card" style="display:block"><b>Select a theme to apply</b>
        <div class="th-grid">${PERS_THEMES.map(t => `
          <div class="th-item ${p.bgMode === 'picture' && p.picture.kind === 'preset' && p.picture.id === t.wp && p.accent === t.accent ? 'sel' : ''}" data-th="${t.id}" title="${escT(t.label)}">
            <div class="wp-thumb wp-${t.wp}"><span class="th-dot" style="background:${t.accent}"></span></div><span>${esc(t.label)}</span></div>`).join('')}</div></div>
      <div class="set-card" style="display:block"><b>Personalize your background</b>
        <div class="pers-mode-row"><span style="color:#7c8794;font-size:12px">Background</span>
          <select id="persBgMode">
            <option value="picture" ${p.bgMode === 'picture' ? 'selected' : ''}>Picture</option>
            <option value="solid" ${p.bgMode === 'solid' ? 'selected' : ''}>Solid color</option>
            <option value="slideshow" ${p.bgMode === 'slideshow' ? 'selected' : ''}>Slideshow</option>
          </select></div>
        ${p.bgMode === 'picture' ? `
          ${(() => {
            const rec = persRecent();
            if (!rec.length) return '';
            const cell = r => r.kind === 'preset'
              ? `<div class="wp-item" data-wp="${escT(r.id)}" title="${escT((WPS.find(w => w[0] === r.id) || [, r.id])[1])}">
                   <div class="wp-thumb wp-${escT(r.id)}"></div><span>${esc((WPS.find(w => w[0] === r.id) || [, r.id])[1])}</span></div>`
              : (() => {
                  const f = fsList(store.get().fs, r.dir).find(x => x.name === r.name);
                  return `<div class="wp-item" data-wpfile="${escT(r.name)}" data-wpdir="${escT(r.dir)}" title="${escT(r.name)}">
                    <div class="wp-thumb" style="background:#0a1828 center/cover no-repeat url('${phBitmap(f.name, f.content).url}')"></div>
                    <span>${esc(r.name)}</span></div>`; })();
            return `<div style="font-size:11.5px;color:#7c8794;margin:8px 0 4px">Recent images</div>
              <div class="wp-grid">${rec.map(cell).join('')}</div>`;
          })()}
          <div style="font-size:11.5px;color:#7c8794;margin:10px 0 4px">Windows backgrounds — current: <b>${esc(picLabel)}</b></div>
          <div class="wp-grid">${WPS.map(([id, label]) => `
            <div class="wp-item ${p.picture.kind === 'preset' && p.picture.id === id ? 'sel' : ''}" data-wp="${id}" title="${label}">
              <div class="wp-thumb wp-${id}"></div><span>${label}</span></div>`).join('')}</div>
          <div style="font-size:11.5px;color:#7c8794;margin:10px 0 4px">Your photos</div>
          ${myPics.length ? `<div class="wp-grid">${myPics.map(({ dir: d0, f }) => `
            <div class="wp-item ${p.picture.kind === 'file' && p.picture.name === f.name && p.picture.dir === d0 ? 'sel' : ''}"
                 data-wpfile="${escT(f.name)}" data-wpdir="${escT(d0)}" title="${escT(fsDisplayPath(d0) + '\\' + f.name)}">
              <div class="wp-thumb" style="background:#0a1828 center/cover no-repeat url('${phBitmap(f.name, f.content).url}')"></div>
              <span>${esc(f.name)}</span></div>`).join('')}</div>`
            : `<div style="font-size:11.5px;color:#98a3b0;padding:6px 0">No pictures yet — drag an image onto the desktop, or save one from Paint.</div>`}
          <div class="pers-mode-row" style="margin-top:8px"><span style="color:#7c8794;font-size:12px">Choose a fit for your desktop image</span>
            <select id="persFit">${['fill', 'fit', 'stretch', 'center', 'tile'].map(ft => `
              <option value="${ft}" ${p.fit === ft ? 'selected' : ''}>${ft[0].toUpperCase() + ft.slice(1)}</option>`).join('')}</select></div>`
        : p.bgMode === 'solid' ? `
          <div style="font-size:11.5px;color:#7c8794;margin:8px 0 4px">Choose your background color</div>
          <div class="ac-row">${PERS_SOLIDS.map(c => `
            <button class="ac-sw ${p.solid === c ? 'sel' : ''}" data-solid="${c}" style="background:${c}"></button>`).join('')}</div>`
        : `
          <div class="pers-mode-row" style="margin-top:8px"><span style="color:#7c8794;font-size:12px">Change picture every</span>
            <select id="persSlideInt">${[[1, '1 minute'], [10, '10 minutes'], [30, '30 minutes'], [60, '1 hour']].map(([v, l]) => `
              <option value="${v}" ${p.slideshow.intervalMin === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div style="font-size:11.5px;color:#7c8794;margin-top:6px">Album: <b>Pictures</b> (${phListIn(p.slideshow.dir || 'Pictures').length} images)</div>`}
      </div>
      <div class="set-card" style="display:block"><b>Accent color</b>
        <div class="ac-row">${ACCENTS.map(c => `
          <button class="ac-sw ${p.accent === c ? 'sel' : ''}" data-ac="${c}" style="background:${c}"></button>`).join('')}</div></div>
      ${toggle('transparency', 'Transparency effects', 'Windows and surfaces appear translucent')}
      ${toggle('animations', 'Animation effects', 'Windows and controls animate')}`;
    },
    apps: () => {
      // ADR-21: Default apps INTERACTIVE — ĐỌC qua resolveFileApp, GHI qua chooseAppDialog→setDefaultApp
      assocHydrate();
      const extQ = (el.__extQ || '').toLowerCase().replace(/^\./, '');
      const allExts = [...new Set(Object.values(APPS).flatMap(a => a.exts || []))].sort();
      const shown = extQ ? allExts.filter(x => x.includes(extQ)) : allExts;
      const nOv = Object.keys(assocOverrides).length;
      return `<h3>Apps</h3>
      <div class="set-sub">Installed apps (${Object.keys(APPS).filter(appInstalled).length})</div>
      ${Object.entries(APPS).filter(([id]) => appInstalled(id)).map(([id, a]) => `
        <div class="set-card set-appline"><span class="nm">${appIcon(id, 18)} <b>${esc(a.name)}</b></span>
          <span style="color:#7c8794;font-size:11.5px">${esc(a.exe)}.exe · Microsoft Corporation</span>
          <button class="tm-btn" data-uninst="${id}" style="margin-left:auto">Uninstall</button></div>`).join('')}
      ${uninstalledList().length ? `<div class="set-sub" style="margin-top:14px">Uninstalled</div>
        ${uninstalledList().map(id => `
          <div class="set-card set-appline"><span class="nm">${appIcon(id, 18)} <b>${esc(APPS[id].name)}</b></span>
            <span style="color:#7c8794;font-size:11.5px">Removed from this PC</span>
            <button class="tm-btn" data-reinst="${id}" style="margin-left:auto">Reinstall</button></div>`).join('')}` : ''}
      <div class="set-sub" style="margin-top:14px">Default apps (by file type)</div>
      <div class="set-card set-extfind"><span>${fi('search', 13)}</span>
        <input id="setExtQ" placeholder="Search file types (e.g. .txt)" value="${escT(el.__extQ || '')}"></div>
      ${shown.length ? shown.map(x => {
        const did = resolveFileApp('f.' + x);
        const isOv = x in assocOverrides && assocOverrides[x] !== appForExt(x);
        return `
        <div class="set-card set-appline set-extrow" data-ext="${x}" title="Choose a default app for .${x}">
          <span class="nm" style="min-width:70px"><b>.${x}</b></span>
          <span class="ext-def">${did ? `${appIcon(did, 16)} ${esc(appAssocName(did))}` : '<i>None</i>'}
            ${isOv ? `<button class="tm-btn ext-reset" data-extreset="${x}" title="Reset to default">${fi('undo', 12)}</button>` : ''}
            ${fi('chevR', 11)}</span></div>`; }).join('')
      : '<div class="set-card" style="color:#7c8794">No file types match your search.</div>'}
      <div class="set-card set-toggle" style="margin-top:8px"><div style="flex:1"><b>Reset all default apps</b>
        <div style="font-size:11px;color:#7c8794">${nOv ? nOv + ' file type' + (nOv === 1 ? '' : 's') + ' customized' : 'All file types use recommended defaults'}</div></div>
        <button class="tm-btn" id="setAssocReset" ${nOv ? '' : 'disabled'}>Reset</button></div>`;
    },
    accounts: () => `<h3>Accounts</h3>
      <div class="set-card set-toggle"><div class="set-avatar">${esc(userName[0].toUpperCase())}</div>
        <div style="flex:1"><b>${esc(userName)}</b><div style="font-size:11px;color:#7c8794">Local account · Administrator</div></div>
        <button class="tm-btn" id="setRenameUser">Change name</button></div>
      <div class="set-card" style="display:block"><b>Sign-in options</b>
        <div style="font-size:11px;color:#7c8794;margin:4px 0 8px">Ways to sign in to this device</div>
        <div class="net-props">
          ${[['Windows Hello Face', 'Not available — no compatible camera', false],
             ['Windows Hello Fingerprint', 'Not available — no fingerprint reader', false],
             ['PIN (Windows Hello)', 'Not set up', false],
             ['Password', 'Not set — this account signs in automatically', false],
             ['Picture password', 'Not set up', false]].map(([k, v]) =>
            `<div class="net-prop"><span>${k}</span><b style="color:#7c8794;font-weight:400">${esc(v)}</b></div>`).join('')}
        </div></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Dynamic lock</b>
        <div style="font-size:11px;color:#7c8794">Lock the device when you step away</div></div>
        <button class="w11-switch ${uiGet('accDynLock', false) ? 'on' : ''}" id="setDynLock"><span class="knob"></span></button></div>
      <div class="set-card" style="display:block"><b>Storage used by this account</b>
        <div style="font-size:11px;color:#7c8794;margin:4px 0 8px">Files in your user profile</div>
        ${(() => {
          const dirs = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'Music'];
          const sizeOf = d0 => (fsList(store.get().fs, d0) || []).reduce((n, f) => n + entrySizeOf(f), 0);
          const rows = dirs.map(d0 => [d0, sizeOf(d0)]).sort((a, b) => b[1] - a[1]);
          const max = Math.max(1, rows[0][1]);
          return rows.map(([nm, bts]) => `<div class="snd-mix"><span class="snd-mix-nm">${navIco(nm, 14)} ${esc(nm)}</span>
            <span class="snd-mix-bar"><i style="width:${Math.max(2, Math.round(bts / max * 100))}%"></i></span>
            <span class="snd-mix-v">${esc(fmtBytes(bts))}</span></div>`).join('');
        })()}</div>
      <div class="set-card"><b>Email & accounts</b>
        <span style="color:#7c8794;font-size:11.5px">No Microsoft account linked — this PC uses a local account</span></div>`,
    // ADR-37: đọc printer từ service ADR-36 (PRINTERS/prtDefault/prtQueueGet) — không state riêng
    printers: () => {
      const def = prtDefault();
      const q = prtQueueGet();
      const jobRow = j => `
        <div class="prt-job">
          <span class="prt-job-nm">${fi('file', 13)} ${esc(j.title)}</span>
          <span class="prt-job-meta">${esc(j.printer)} · ${j.pages} page${j.pages === 1 ? '' : 's'}</span>
          <span class="prt-job-st ${j.status}">${esc(j.status)}</span>
          ${j.status === 'canceled' ? '' : `<button class="tm-btn" data-prtcancel="${j.id}">Cancel</button>`}
        </div>`;
      return `<h3>Printers &amp; scanners</h3>
      ${PRINTERS.map(pr => `
        <div class="set-card set-toggle" data-prtcard="${pr.id}">
          <span style="color:#7c8794">${fi('file', 16)}</span>
          <div style="flex:1"><b>${esc(pr.name)}</b>
            <div style="font-size:11px;color:#7c8794">${esc(pr.desc)}${pr.id === def ? ' · Default' : ''}</div></div>
          ${pr.id === def
            ? '<span class="prt-badge">Default</span>'
            : `<button class="tm-btn" data-prtdef="${pr.id}">Set as default</button>`}
        </div>`).join('')}
      <div class="set-card set-toggle"><div style="flex:1"><b>Let Windows manage my default printer</b>
        <div style="font-size:11px;color:#7c8794">Off — the printer chosen above stays default</div></div>
        <button class="w11-switch" id="prtAutoDef" disabled><span class="knob"></span></button></div>
      <h3 style="margin-top:14px">Print queue</h3>
      <div class="set-card prt-qcard">
        ${q.length ? `<div class="prt-qlist">${q.map(jobRow).join('')}</div>
          <button class="tm-btn" id="prtClearQ" style="margin-top:8px">Clear queue</button>`
        : '<span style="font-size:11.5px;color:#7c8794">The print queue is empty. Printed documents appear here.</span>'}
      </div>`;
    },
    // ═══ ADR-59: Accessibility ═══
    access: () => {
      const a = a11yGet();
      return `<h3>Accessibility</h3>
      <h3 style="margin-top:4px">Vision</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Text size</b>
        <div style="font-size:11px;color:#7c8794">Make text bigger across the shell and apps</div></div>
        <input type="range" id="setTxtScale" min="100" max="200" step="25" value="${a.textScale}" style="width:160px">
        <span id="setTxtScaleVal" style="width:44px;text-align:right;font-size:12px">${a.textScale}%</span></div>
      <div class="set-card"><b>Sample text</b>
        <div class="set-card" style="margin-top:6px" id="setTxtSample">The quick brown fox jumps over the lazy dog</div></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>High contrast</b>
        <div style="font-size:11px;color:#7c8794">Black background with yellow text and strong borders</div></div>
        <button class="w11-switch ${a.highContrast ? 'on' : ''}" id="setHC"><span class="knob"></span></button></div>
      <h3 style="margin-top:14px">Interaction</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Large mouse pointer</b>
        <div style="font-size:11px;color:#7c8794">Use an oversized pointer that is easier to track</div></div>
        <button class="w11-switch ${a.bigCursor ? 'on' : ''}" id="setCur"><span class="knob"></span></button></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Make focus easier to see</b>
        <div style="font-size:11px;color:#7c8794">Thick outline on the keyboard-focused control</div></div>
        <button class="w11-switch ${a.focusRing ? 'on' : ''}" id="setFocusRing"><span class="knob"></span></button></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Reduce motion</b>
        <div style="font-size:11px;color:#7c8794">Turn off window and control animations</div></div>
        <button class="w11-switch ${a.reduceMotion ? 'on' : ''}" id="setReduceMotion"><span class="knob"></span></button></div>`;
    },
    // ═══ ADR-58: Time & language — mặt điều khiển của ADR-30 ═══
    time: () => {
      const ck = clockGet();
      const tzId = ck.timezone || 'local';
      const is24 = ck.format24 === true;
      const auto = ck.format24 === null;
      return `<h3>Time &amp; language</h3>
      <div class="set-card"><b>Current date and time</b>
        <div style="font-size:11px;color:#7c8794" id="setClkNow">${esc(clockFormat(null, 'weekday-full'))} &middot; ${esc(clockFormat(null, 'time'))}</div></div>
      <h3 style="margin-top:14px">Date &amp; time</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Time zone</b>
        <div style="font-size:11px;color:#7c8794">Affects every clock surface (tray, calendar, file times)</div></div>
        <select id="setTz" style="max-width:260px">${TZ_LIST.map(t =>
          `<option value="${escT(t.id)}" ${t.id === tzId ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Use 24-hour clock</b>
        <div style="font-size:11px;color:#7c8794">${auto ? 'Following the region format' : (is24 ? '13:45' : '1:45 PM')}</div></div>
        <button class="w11-switch ${is24 ? 'on' : ''}" id="setClk24"><span class="knob"></span></button></div>
      <div class="set-card set-toggle"><div style="flex:1"><b>Set clock format automatically</b>
        <div style="font-size:11px;color:#7c8794">Let the region format decide 12- or 24-hour</div></div>
        <button class="w11-switch ${auto ? 'on' : ''}" id="setClkAuto"><span class="knob"></span></button></div>
      <h3 style="margin-top:14px">Language &amp; region</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Regional format</b>
        <div style="font-size:11px;color:#7c8794">Dates and times use this format</div></div>
        <select id="setLocale" style="max-width:260px">${LOCALE_LIST.map(l =>
          `<option value="${escT(l.id)}" ${(ck.locale || '') === l.id ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select></div>
      <div class="set-card"><b>Format preview</b>
        <div style="font-size:11px;color:#7c8794" id="setClkPrev">Short date: ${esc(clockFormat(null, 'date'))}
          &middot; Long date: ${esc(clockFormat(null, 'weekday-full'))}
          &middot; Time: ${esc(clockFormat(null, 'time'))}</div></div>`;
    },
    // Storage — dung lượng TÍNH THẬT từ cây fs (không phải số cứng)
    storage: () => {
      const bytesOf = (node) => {
        if (!node) return 0;
        if (node.type === 'folder' || node.children) {
          return (node.children || []).reduce((n, c) => n + bytesOf(c), 0);
        }
        return (node.content || '').length;
      };
      const dirBytes = (path) => {
        const n = fsResolve(store.get().fs, path);
        return n ? bytesOf(n) : 0;
      };
      const fmt = fmtBytes;
      const rows = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'OneDrive', 'Trash']
        .map(d => ({ d, b: dirBytes(d) }))
        .sort((a, b) => b.b - a.b);
      // Dung lượng ổ THẬT lấy từ driveInfo (cùng nguồn với This PC / Properties / Task Manager)
      const dC = driveInfo(store.get().fs, 'C'), dD = driveInfo(store.get().fs, 'D');
      const pctOf = (d) => Math.max(1, Math.min(100, (d.used / d.total) * 100));
      const trash = dirBytes('Trash');
      const maxB = Math.max(1, rows[0]?.b || 1);
      return `<h3>Storage</h3>
      <div class="set-card"><b>Local Disk (C:)</b>
        <div style="font-size:11px;color:#7c8794;margin:4px 0 6px">${fmtBytes(dC.free)} free of ${fmtBytes(dC.total)}</div>
        <div class="tm-bar"><i style="width:${pctOf(dC).toFixed(2)}%"></i></div></div>
      <div class="set-card"><b>Data (D:)</b>
        <div style="font-size:11px;color:#7c8794;margin:4px 0 6px">${fmtBytes(dD.free)} free of ${fmtBytes(dD.total)}</div>
        <div class="tm-bar"><i style="width:${pctOf(dD).toFixed(2)}%"></i></div></div>
      <h3 style="margin-top:14px">Storage used by folder</h3>
      ${rows.map(r => `
        <div class="set-card set-toggle" data-stgo="${escT(r.d)}" style="cursor:default">
          <div style="flex:1"><b>${esc(r.d === 'Trash' ? 'Recycle Bin' : r.d)}</b>
            <div class="tm-bar" style="margin-top:5px"><i style="width:${((r.b / maxB) * 100).toFixed(1)}%"></i></div></div>
          <span style="font-size:12px;color:#5f6b78;min-width:74px;text-align:right">${fmt(r.b)}</span>
        </div>`).join('')}
      <h3 style="margin-top:14px">Cleanup recommendations</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>Recycle Bin</b>
        <div style="font-size:11px;color:#7c8794">${dirList('Trash').length} item(s) · ${fmt(trash)}</div></div>
        <button class="tm-btn" id="stgEmptyBin" ${dirList('Trash').length ? '' : 'disabled'}>Empty now</button></div>`;
    },
    about: () => `<h3>About</h3>
      <div class="set-card set-toggle"><div style="flex:1"><b>${esc(deviceName)}</b>
        <div style="font-size:11px;color:#7c8794">Device name</div></div>
        <button class="tm-btn" id="setRenamePc">Rename this PC</button></div>
      <div class="set-card"><b>Processor</b> Intel Core i9-14900KS (24C/32T, up to 6.2 GHz)</div>
      <div class="set-card"><b>Installed RAM</b> 64.0 GB (DDR5-6400)</div>
      <div class="set-card"><b>GPU</b> NVIDIA GeForce RTX 5070 Ti 16 GB</div>
      <div class="set-card"><b>Storage</b> NVMe SSD 4 TB — C: ${DISK_C_GB} GB · D: ${(DISK_D_GB / 1024).toFixed(1)} TB</div>
      <div class="set-card"><b>Edition</b> Windows 11 Pro · Version 24H2 · Build 26100.2033</div>`,
  };
  // self-heal khoá persist cũ không còn tồn tại. Chữa CẢ instance lẫn global để giữ
  // đúng hành vi trước Phase 7b (global hỏng từng được persistShell() ghi đè lại thành 'system').
  if (!pages[sst.page]) { sst.page = 'system'; if (!pages[settingsPage]) settingsPage = 'system'; }
  // "Find a setting" — filter registry (label/sub/keywords)
  const hits = setQ ? searchSettingsPages(setQ) : null;   // ADR-22: cùng provider + ranking với taskbar search
  el.innerHTML = `<div class="set">
    <div class="set-nav">
      <div class="set-user-mini"><div class="set-avatar sm">${esc(userName[0].toUpperCase())}</div>
        <div><b>${esc(userName)}</b><div style="font-size:10.5px;color:#7c8794">Local account</div></div></div>
      <div class="set-find"><span>${fi('search', 12)}</span>
        <input id="setFind" placeholder="Find a setting" value="${escT(setQ)}"></div>
      ${hits ? `<div class="set-find-out">${hits.length
        ? hits.map(p0 => `<div class="set-nav-item" data-sp="${p0.id}">${fi(p0.icon, 15)} ${p0.label}
            <small style="color:#7c8794;margin-left:auto">${esc(p0.sub.split(',')[0])}</small></div>`).join('')
        : '<div style="padding:8px 12px;font-size:11.5px;color:#7c8794">No results found</div>'}</div>`
      : SETTINGS_PAGES.map(p0 =>
        `<div class="set-nav-item ${sst.page === p0.id ? 'sel' : ''}" data-sp="${p0.id}" tabindex="0">${fi(p0.icon, 15)} ${p0.label}</div>`).join('')}
    </div>
    <div class="set-main">${pages[sst.page]()}</div></div>`;
  el.querySelectorAll('[data-sp]').forEach(x => x.onclick = () => {
    sst.page = x.dataset.sp;              // ADR-57 Phase 7b: trang của cửa sổ này
    settingsPage = x.dataset.sp;          // ADR-12: nguồn persist 'settingsPage' giữ nguyên
    el.__setQ = ''; audio.click(); persistShell(); renderAppBody('settings', el);
  });
  // ADR-12: keyboard navigation sidebar (Arrow/Enter)
  const navEl = el.querySelector('.set-nav');
  navEl.onkeydown = e => {
    if (e.target instanceof HTMLInputElement) return;
    const items = [...el.querySelectorAll('.set-nav-item')];
    const cur = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      items[Math.max(0, Math.min(items.length - 1, (cur < 0 ? 0 : cur + (e.key === 'ArrowDown' ? 1 : -1))))]?.focus();
    } else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); e.stopPropagation(); items[cur].click(); }
  };
  // Find a setting
  const findIn = el.querySelector('#setFind');
  findIn.onkeydown = e => e.stopPropagation();
  let ft = null;
  findIn.oninput = () => {
    clearTimeout(ft);
    ft = setTimeout(() => {
      el.__setQ = findIn.value;
      renderAppBody('settings', el);
      const f2 = el.querySelector('#setFind');
      if (f2) { f2.focus(); f2.setSelectionRange(f2.value.length, f2.value.length); }
    }, 200);
  };
  // ADR-37: Printers page — set default / cancel job / clear queue (đều gọi service ADR-36)
  el.querySelectorAll('[data-prtdef]').forEach(btn => btn.onclick = () => {
    audio.click(); prtSetDefault(btn.dataset.prtdef); renderAppBody('settings', el);
  });
  el.querySelectorAll('[data-prtcancel]').forEach(btn => btn.onclick = () => {
    audio.click(); prtCancel(btn.dataset.prtcancel); renderAppBody('settings', el);
  });
  const clrQ = el.querySelector('#prtClearQ');
  if (clrQ) clrQ.onclick = () => { audio.click(); prtClearQueue(); renderAppBody('settings', el); };
  // toggles — persist + effect provider (transparency/animations/nightlight đều THẬT)
  el.querySelectorAll('[data-tg]').forEach(sw => sw.onclick = () => {
    audio.click();
    tg[sw.dataset.tg] = !tg[sw.dataset.tg];
    uiSet('settingsToggles', tg);
    applySettingsToggles(tg);
    renderAppBody('settings', el);
  });
  // Sound: volume slider + mute — CÙNG state 'volume' với Quick Settings (không duplicate)
  const sv = el.querySelector('#setVol');
  if (sv) {
    sv.oninput = () => {
      audio.audioVolume(sv.value / 100);   // ADR-28: cửa ghi duy nhất
      el.querySelector('#setVolVal').textContent = sv.value;
      const hudRng = document.getElementById('rngVol');
      if (hudRng) hudRng.value = audio.audioGet().effective;
    };
    sv.onchange = () => { audio.click(); renderAppBody('settings', el); };
    el.querySelector('#setMute').onclick = () => {
      audio.click();
      audio.audioMute();                   // ADR-28: mute = cờ, slider giữ vị trí
      renderAppBody('settings', el);
    };
  }
  // công tắc lưu trạng thái thật (Sound / Network / Accounts)
  for (const [id, key] of [['setMono', 'sndMono'], ['setMetered', 'netMetered'], ['setDynLock', 'accDynLock']]) {
    const sw = el.querySelector('#' + id);
    if (sw) sw.onclick = () => { audio.click(); uiSet(key, !uiGet(key, false)); renderAppBody('settings', el); };
  }
  el.querySelectorAll('[data-sysgo]').forEach(btn => btn.onclick = () => {
    audio.click(); sst.page = btn.dataset.sysgo; settingsPage = btn.dataset.sysgo;
    persistShell(); renderAppBody('settings', el);
  });
  // Apps: Uninstall / Reinstall — dùng chung service với menu Start
  el.querySelectorAll('[data-uninst]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click(); appUninstall(b.dataset.uninst);
  });
  el.querySelectorAll('[data-reinst]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click(); appReinstall(b.dataset.reinst);
  });
  // Storage: mở nhanh thư mục trong Explorer + dọn Recycle Bin qua service ADR-20
  el.querySelectorAll('[data-stgo]').forEach(card => card.onclick = () => {
    audio.click();
    const d = card.dataset.stgo;
    navTo(d); launch('files');
  });
  const stgBin = el.querySelector('#stgEmptyBin');
  if (stgBin) stgBin.onclick = async () => {
    audio.click();
    await rbEmpty();
    renderAppBody('settings', el);
  };
  // ═══ ADR-59: Accessibility — CHỈ gọi a11ySet(); hiệu ứng do a11yApply + CSS lo ═══
  const txtScale = el.querySelector('#setTxtScale');
  if (txtScale) {
    // kéo = xem trước tức thì (không re-render để không mất con trỏ chuột trên slider)
    txtScale.oninput = () => {
      a11ySet({ textScale: +txtScale.value });
      const lab = el.querySelector('#setTxtScaleVal');
      if (lab) lab.textContent = txtScale.value + '%';
    };
    txtScale.onchange = () => { audio.click(); renderAppBody('settings', el); };
    el.querySelector('#setHC').onclick = () => { audio.click(); a11ySet({ highContrast: !a11yGet().highContrast }); renderAppBody('settings', el); };
    el.querySelector('#setCur').onclick = () => { audio.click(); a11ySet({ bigCursor: !a11yGet().bigCursor }); renderAppBody('settings', el); };
    el.querySelector('#setFocusRing').onclick = () => { audio.click(); a11ySet({ focusRing: !a11yGet().focusRing }); renderAppBody('settings', el); };
    el.querySelector('#setReduceMotion').onclick = () => { audio.click(); a11ySet({ reduceMotion: !a11yGet().reduceMotion }); renderAppBody('settings', el); };
  }
  // ═══ ADR-58: Time & language — CHỈ gọi clockSet() của ADR-30, không giữ state riêng ═══
  const tzSel = el.querySelector('#setTz');
  if (tzSel) {
    tzSel.onchange = () => { audio.click(); clockSet({ timezone: tzSel.value }); renderAppBody('settings', el); };
    // 24h ON  ⇒ format24 = true;  OFF ⇒ false (tường minh 12h, KHÔNG rơi về auto)
    el.querySelector('#setClk24').onclick = () => {
      audio.click();
      clockSet({ format24: !(clockGet().format24 === true) });
      renderAppBody('settings', el);
    };
    // "tự động" ON ⇒ format24 = null (theo locale — mặc định ADR-30);
    // tắt ⇒ chốt lại giá trị đang HIỂN THỊ để người dùng không thấy giờ nhảy.
    el.querySelector('#setClkAuto').onclick = () => {
      audio.click();
      const cur = clockGet();
      if (cur.format24 === null) {
        const shown = clockFormat(null, 'time');
        clockSet({ format24: !/[AP]M/i.test(shown) });
      } else {
        clockSet({ format24: null });
      }
      renderAppBody('settings', el);
    };
    const locSel = el.querySelector('#setLocale');
    locSel.onchange = () => { audio.click(); clockSet({ locale: locSel.value || null }); renderAppBody('settings', el); };
  }
  // ═══ ADR-21: Default apps wiring — Settings CHỈ GỌI service, không tự lưu ═══
  const extQIn = el.querySelector('#setExtQ');
  if (extQIn) {
    extQIn.onkeydown = e => e.stopPropagation();
    let eqT = null;
    extQIn.oninput = () => {
      clearTimeout(eqT);
      eqT = setTimeout(() => {
        el.__extQ = extQIn.value;
        renderAppBody('settings', el);
        const q2 = el.querySelector('#setExtQ');
        if (q2) { q2.focus(); q2.setSelectionRange(q2.value.length, q2.value.length); }
      }, 200);
    };
  }
  el.querySelectorAll('.set-extrow').forEach(rw => rw.onclick = async e => {
    if (e.target.closest('.ext-reset')) return;
    audio.click();
    const picked = await chooseAppDialog('f.' + rw.dataset.ext, { mode: 'default' });
    if (picked) renderAppBody('settings', el);
  });
  el.querySelectorAll('[data-extreset]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    clearDefaultApp(b.dataset.extreset);
    renderAppBody('settings', el);
  });
  const arBtn = el.querySelector('#setAssocReset');
  if (arBtn) arBtn.onclick = async () => {
    audio.click();
    const ok = await w11Dialog({ title: 'Reset default apps', icon: 'refresh',
      body: 'This will reset all file types to the Microsoft recommended defaults.<br>Do you want to continue?',
      buttons: [{ label: 'Reset', primary: true, value: 'yes' }, { label: 'Cancel', value: 'no' }] });
    if (ok === 'yes') { resetAllDefaults(); renderAppBody('settings', el); }
  };
  // ADR-58: handler `#setClk24` CŨ của ADR-30 đã bị gỡ khỏi đây.
  // Nó là DEAD CODE có sẵn: không trang Settings nào render id `#setClk24` (đo được — trước
  // ADR-58 grep `setClk24` chỉ ra ĐÚNG một chỗ là handler này), nên nó chưa từng chạy. Khi
  // ADR-58 tạo ra công tắc mang đúng id đó, handler cũ bắt đầu nổ SAU handler mới và ghi đè
  // `false` thành `null` (đo được: bật→true, tắt→null thay vì false). Logic 24h nay nằm CHUNG
  // một chỗ trong khối ADR-58 phía trên.
  // ADR-27: Wi-Fi switch — ghi qua service duy nhất
  const wsw = el.querySelector('#setWifiSw');
  if (wsw) wsw.onclick = () => { audio.click(); netSet({ on: !netGet().wifiOn }); renderAppBody('settings', el); };
  // Accounts: change name (uiSet 'userName')
  const ru = el.querySelector('#setRenameUser');
  if (ru) ru.onclick = async () => {
    const res = await w11Dialog({ title: 'Change your name', icon: 'user',
      body: 'Type a new name for your account:', input: { value: userName },
      buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value === 'ok' && res.input.trim()) { uiSet('userName', res.input.trim()); renderAppBody('settings', el); }
  };
  // About: rename PC (uiSet 'deviceName', validate như Windows computer name)
  const rp = el.querySelector('#setRenamePc');
  if (rp) rp.onclick = async () => {
    const res = await w11Dialog({ title: 'Rename your PC', icon: 'pc',
      body: 'Enter a new name (letters, numbers, hyphens):', input: { value: deviceName },
      buttons: [{ label: 'Next', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value !== 'ok') return;
    const nv = res.input.trim().toUpperCase();
    if (!nv || !/^[A-Z0-9-]{1,15}$/.test(nv)) {
      await w11Dialog({ title: 'Rename your PC', icon: 'info',
        body: 'PC names must be 1-15 characters: letters, numbers, and hyphens only.',
        buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
      return;
    }
    uiSet('deviceName', nv);
    renderAppBody('settings', el);
  };
  // ═══ ADR-23: mọi ghi qua persSet (cửa duy nhất) ═══
  const persRerender = () => renderAppBody('settings', el);
  // ADR-24: theme mode — GHI duy nhất qua themeSet
  const thSel = el.querySelector('#persThMode');
  if (thSel) thSel.onchange = () => { audio.click(); themeSet(thSel.value); persRerender(); };
  const bgSel = el.querySelector('#persBgMode');
  if (bgSel) bgSel.onchange = () => { audio.click(); persSet({ bgMode: bgSel.value }); persRerender(); };
  const fitSel = el.querySelector('#persFit');
  if (fitSel) fitSel.onchange = () => { audio.click(); persSet({ fit: fitSel.value }); };
  const slInt = el.querySelector('#persSlideInt');
  if (slInt) slInt.onchange = () => { audio.click(); persSet({ slideshow: { ...persGet().slideshow, intervalMin: +slInt.value } }); };
  el.querySelectorAll('[data-solid]').forEach(x => x.onclick = () => {
    audio.click(); persSet({ solid: x.dataset.solid }); persRerender();
  });
  // ảnh thật của người dùng → hình nền (cùng seam persSetPicture với Explorer/Photos)
  el.querySelectorAll('[data-wpfile]').forEach(x => x.onclick = () => {
    audio.click(); persSetPicture(x.dataset.wpdir, x.dataset.wpfile); persRerender();
  });
  el.querySelectorAll('[data-th]').forEach(x => x.onclick = () => {
    audio.click();
    const t = PERS_THEMES.find(t0 => t0.id === x.dataset.th);
    if (t) persSet({ bgMode: 'picture', picture: { kind: 'preset', id: t.wp }, accent: t.accent });
    persRerender();
  });
  el.querySelectorAll('[data-wp]').forEach(x => x.onclick = () => {
    audio.click();
    persSet({ bgMode: 'picture', picture: { kind: 'preset', id: x.dataset.wp } });
    persPushRecent({ kind: 'preset', id: x.dataset.wp });
    renderAppBody('settings', el);
  });
  el.querySelectorAll('[data-ac]').forEach(x => x.onclick = () => {
    audio.click();
    persSet({ accent: x.dataset.ac });
    renderAppBody('settings', el);
  });
}
// wallpaper CSS presets + accent qua CSS variable
// Hình nền mặc định = XANH CƠ BẢN của Windows (không còn lớp SVG cánh hoa giả).
// Người dùng đặt ảnh THẬT của mình qua persSetPicture (Explorer / Photos / kéo-thả / chuột phải).
const WALLPAPERS = {
  blue:   'radial-gradient(ellipse 80% 70% at 50% 42%, #1b62b5 0%, #124a92 42%, #0a2c5e 100%)',
  dark:   'radial-gradient(ellipse 80% 70% at 50% 42%, #2a2f3a 0%, #1b1f27 45%, #0d0f14 100%)',
  sunrise:'linear-gradient(180deg,#23335c 0%,#7d4f74 58%,#d98a5a 100%)',
  forest: 'linear-gradient(160deg,#0d2818 0%,#1d5433 52%,#081a10 100%)',
  slate:  'linear-gradient(155deg,#23262c 0%,#3a4048 50%,#1b1e23 100%)',
};
