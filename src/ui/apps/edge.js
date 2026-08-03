// ============================================================
// EDGE BROWSER CORE (ADR-17A) — extracted from desktop.js
// ============================================================
// ═══════════════ EDGE BROWSER CORE (ADR-17A) ═══════════════
// Navigation model 1 source of truth: edgeNav {stack, idx, loading}.
// currentPage = stack[idx] ?? 'ntp'; URL hiển thị = derived. edgePage/edgeURL giữ làm
// external-intent seam (Search frozen set chúng). Persistence 'edgeState'.
// ═══ ADR-17B: SESSION MODEL — tabs[] là source of truth; mỗi tab SỞ HỮU nav 17A riêng ═══
let edgeSession = null;   // {tabs:[{id,nav:{stack,idx,loading},pinned,title}], active, closed:[]}
let edgeTabSeq = 1;
// ═══ ADR-57 Phase 7g (Edge): phiên tab thuộc về CỬA SỔ ═══
// PER-INSTANCE : `session` (tabs + active + closed) — mỗi cửa sổ Edge có bộ tab riêng.
// PER-APP      : `edgePage`/`edgeURL` (chính comment ADR-17A gọi là *external-intent seam* —
//                Search frozen ghi vào đây trước khi render), `edgeHist`, `edgeFavs`,
//                `edgeSettings`, `edgeDls`, `edgeInPrivate`, khoá persist `edgeState2`.
//
// DẠNG CONTAINER Ở PHA NÀY = **PROXY**, không phải bản sao. Lý do đo được: `edgeSession` bị
// đọc/ghi bởi các hàm MỨC MODULE không có ngữ cảnh cửa sổ (`edgeSessionGet`, `edgeActiveTab`,
// `wireStartPower`…). Instance PRIMARY proxy thẳng vào biến module ⇒ hành vi một-cửa-sổ giống
// hệt hôm nay THEO CÁCH XÂY DỰNG; instance thứ hai (chỉ có từ Phase 10) mới có ô nhớ riêng.
const edgeProxy0 = {
  get session() { return edgeSession; },
  set session(v) { edgeSession = v; },
  find: { open: false, q: '', mcase: false, idx: 0, n: 0 },   // ADR-63: find-in-page per-window
};
function edgeStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return edgeProxy0;
  if (!st.edge) st.edge = wsIsPrimary(winId) ? edgeProxy0
    : { session: null, find: { open: false, q: '', mcase: false, idx: 0, n: 0 } };
  return st.edge;
}
function edgeNewTabObj(stack, idx, pinned, title) {
  return { id: 'et' + (edgeTabSeq++), pinned: !!pinned, title: title || 'New tab',
    nav: { stack: stack || ['ntp'], idx: idx ?? 0, loading: false } };
}
function edgeSessionGet() {
  if (edgeSession) return edgeSession;
  const st2 = uiGet('edgeState2', null);
  if (st2 && Array.isArray(st2.tabs) && st2.tabs.length) {
    edgeSession = {
      tabs: st2.tabs.map(t => edgeNewTabObj(t.stack, t.idx, t.pinned, t.title)),
      active: Math.min(st2.active || 0, st2.tabs.length - 1),
      closed: [],   // session-only (Edge)
    };
  } else {
    // MIGRATION từ 'edgeState' 17A (1 stack) → 1 tab
    const st = uiGet('edgeState', null);
    edgeSession = st && Array.isArray(st.stack) && st.stack.length
      ? { tabs: [edgeNewTabObj(st.stack, Math.min(st.idx, st.stack.length - 1))], active: 0, closed: [] }
      : { tabs: [edgeNewTabObj()], active: 0, closed: [] };
  }
  return edgeSession;
}
function edgeActiveTab() { const ss = edgeSessionGet(); return ss.tabs[ss.active]; }
// ═══ ADR-17C: HISTORY + FAVORITES MODELS ═══
// history = nhật ký COMMIT toàn browser (khác nav stack per-tab); ghi DUY NHẤT khi
// navigation commit (goNav push / seam push) — back/forward/refresh KHÔNG ghi.
let edgeHist = null;    // [{page,title,t}] newest-first cap 200
let edgeFavs = null;    // [{page,title}] — reference tới page, KHÔNG copy state
function edgeHistGet() { if (!edgeHist) edgeHist = uiGet('edgeHistory', null) || []; return edgeHist; }
function edgeFavsGet() { if (!edgeFavs) edgeFavs = uiGet('edgeFavs', null) || []; return edgeFavs; }
// ═══ ADR-48: INPRIVATE — phiên duyệt riêng tư (Edge thật) ═══
// State phiên, KHÔNG persist (đúng bản chất: đóng trình duyệt là mất).
let edgeInPrivate = false;
function edgeInPrivateGet() { return edgeInPrivate === true; }
function edgeInPrivateSet(on) { edgeInPrivate = !!on; }
function edgeHistAdd(page) {
  if (edgeInPrivate) return;                                  // ADR-48: InPrivate KHÔNG ghi history
  if (page === 'ntp' || page.startsWith('edge://')) return;   // như Edge: NTP/internal không vào history
  const h = edgeHistGet();
  h.unshift({ page, title: page, t: Date.now() });
  if (h.length > 200) h.pop();
  uiSet('edgeHistory', h);
}
function edgeFavOf(page) { return edgeFavsGet().find(f => f.page === page) || null; }
// ═══ ADR-17E: BROWSER SETTINGS MODEL — edgeSettings source of truth duy nhất ═══
const EDGE_SET_DEFAULTS = { startup: 'continue', showFavBar: true, showHome: false,
  zoom: 100, dlFolder: 'Downloads', dlAsk: false, engine: 'google' };
let edgeSettings = null;
function edgeSettingsGet() {
  if (!edgeSettings) edgeSettings = { ...EDGE_SET_DEFAULTS, ...(uiGet('edgeSettings', null) || {}) };
  return edgeSettings;
}
function edgeSetSet(key, val) {
  edgeSettingsGet()[key] = val;
  uiSet('edgeSettings', edgeSettings);
}
function edgeSetReset() {
  edgeSettings = { ...EDGE_SET_DEFAULTS };
  uiSet('edgeSettings', edgeSettings);
}
// ═══ ADR-17D: DOWNLOAD MODEL — downloads[] source of truth, lifecycle máy trạng thái ═══
// queued → downloading → completed | cancelled | failed. Transition qua dlTransition DUY NHẤT.
// File ghi vào fs CHỈ tại commit completed. Progress do model tick — UI chỉ đọc.
let edgeDls = null;             // [{id,name,url,size,received,state,t}] newest-first
let edgeDlSeq = 1;
const edgeDlTimers = new Map(); // id -> interval (không persist)
function edgeDlsGet() {
  if (!edgeDls) {
    edgeDls = uiGet('edgeDownloads', null) || [];
    // đang 'downloading'/'queued' mà reload → interrupted = failed (Edge)
    let dirty = false;
    for (const d of edgeDls) if (d.state === 'downloading' || d.state === 'queued') { d.state = 'failed'; dirty = true; }
    if (dirty) uiSet('edgeDownloads', edgeDls);
  }
  return edgeDls;
}
function edgeDlPersist() { uiSet('edgeDownloads', edgeDlsGet()); }
const DL_EDGES = { queued: ['downloading', 'cancelled'], downloading: ['completed', 'cancelled', 'failed'],
  completed: [], cancelled: [], failed: [] };
function dlTransition(dl, next) {
  if (!DL_EDGES[dl.state]?.includes(next)) return false;   // cạnh không hợp lệ = từ chối
  dl.state = next;
  if (next !== 'downloading') {   // terminal → dọn timer
    clearInterval(edgeDlTimers.get(dl.id));
    edgeDlTimers.delete(dl.id);
  }
  if (next === 'completed') {
    dl.received = dl.size;
    // ═══ COMMIT: điểm DUY NHẤT ghi file vào Filesystem (folder theo edgeSettings 17E) ═══
    dl.savedDir = dl.savedDir || edgeSettingsGet().dlFolder || 'Downloads';
    if (!fsResolve(store.get().fs, dl.savedDir) || !fsWritable(dl.savedDir)) dl.savedDir = 'Downloads';
    store.set(st => withDir(st, dl.savedDir, ch => {
      let name = dl.name, i = 2;
      const dot = name.lastIndexOf('.');
      while (ch.some(x => x.name === name))
        name = dot > 0 ? `${dl.name.slice(0, dot)} (${i})${dl.name.slice(dot)}` : `${dl.name} (${i++})`, i++;
      dl.savedAs = name;
      // `size` = số byte ĐÃ TẢI THẬT theo model. Không có nó, Explorer đo bằng độ dài
      // content placeholder ⇒ file 3.5 MB hiện "1 KB" (lệch hẳn với Downloads panel).
      ch.push({ name, type: 'file', content: edgeDlContent(dl), size: dl.size, mtime: Date.now() });
    }));
  }
  edgeDlPersist();
  return true;
}
// nội dung file sinh deterministic theo (name,url) — pattern decoder ADR-16
function edgeDlContent(dl) {
  return `[Downloaded from https://${dl.url}]\nFile: ${dl.name}\nSize: ${dl.size} bytes\n` +
    `Saved: ${new Date().toISOString()}\n\n` + `${dl.name}\n`.repeat(Math.min(40, Math.max(3, Math.floor(dl.size / 4096))));
}
function edgeDlStart(name, url, size) {
  const dl = { id: 'dl' + Date.now() + '_' + (edgeDlSeq++), name, url, size, received: 0, state: 'queued', t: Date.now() };
  edgeDlsGet().unshift(dl);
  edgeDlPersist();
  // queued → downloading ngay (không có hàng đợi băng thông trong mô phỏng)
  dlTransition(dl, 'downloading');
  const speed = 90000 + (phHash(dl.id) % 120000);   // bytes / tick — cố định theo id
  edgeDlTimers.set(dl.id, setInterval(() => {
    if (dl.state !== 'downloading') { clearInterval(edgeDlTimers.get(dl.id)); edgeDlTimers.delete(dl.id); return; }
    if (!netInternet()) { dlTransition(dl, 'failed'); edgeDlNotifyUI(); return; }   // ADR-27: qua service
    dl.received = Math.min(dl.size, dl.received + speed);
    if (dl.received >= dl.size) dlTransition(dl, 'completed');
    edgeDlNotifyUI();
  }, 150));
  edgeDlNotifyUI();
  return dl;
}
// ADR-17E: entry point download có hỏi nơi lưu (dlAsk) — 17D edgeDlStart nguyên trạng
async function edgeDlRequest(name, url, size) {
  const st0 = edgeSettingsGet();
  if (!st0.dlAsk) return edgeDlStart(name, url, size);
  const res = await w11Dialog({ title: 'Save As', icon: 'download',
    body: `<div style="margin-bottom:6px;color:#5f6b78">Save in: <b>${esc(fsDisplayPath(st0.dlFolder))}</b></div>File name:`,
    input: { value: name, select: 'stem' },
    buttons: [{ label: 'Save', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
  if (res.value !== 'ok' || !res.input.trim() || INVALID_FN.test(res.input.trim())) return null;
  return edgeDlStart(res.input.trim(), url, size);
}
function edgeDlRetry(old) {
  // PHIÊN MỚI — entry cũ giữ nguyên trong lịch sử (không mutate)
  return edgeDlStart(old.name, old.url, old.size);
}
// ═══════════ DOWNLOAD LUÔN NẰM TRONG MÁY ẢO ═══════════
// Bắt buộc: Edge trong OS ảo KHÔNG BAO GIỜ ghi file xuống máy THẬT.
// Có đúng hai đường một file có thể rơi xuống host, chặn cả hai:
//   1. Người dùng gõ / bấm một URL trỏ thẳng tới file  → chặn tại goNav bằng vfsDownloadURL.
//   2. Trang thật trong iframe tự bung download        → chặn bằng thuộc tính `sandbox`
//      KHÔNG có `allow-downloads` (đo được: click <a download> trong iframe không sinh
//      bất kỳ sự kiện download nào ở host).
// Cả hai đều đổ về edgeDlRequest ⇒ file CHỈ tồn tại trong fs ảo; shelf + Explorer thấy ngay.
const DL_URL_RE = /\.(zip|rar|7z|tar|gz|tgz|bz2|pdf|docx?|xlsx?|pptx?|csv|exe|msi|iso|img|apk|dmg|deb|rpm|mp3|wav|flac|mp4|mkv|avi|mov)$/i;
// chỉ xét PHẦN ĐƯỜNG DẪN — tránh nhận nhầm google.com/search?q=abc.zip là file
function dlURLIsFile(page) {
  const raw = String(page || '').trim();
  if (!raw || raw.startsWith('edge://') || !raw.includes('.')) return false;
  let path;
  try { path = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw).pathname; }
  catch { path = raw.split('?')[0]; }
  return DL_URL_RE.test(path);
}
function dlNameFromURL(url) {
  const raw = String(url || '').split('#')[0];
  let name = '';
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    name = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
  } catch { name = raw.split('?')[0].split('/').pop() || ''; }
  name = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return name || 'download.bin';
}
// Edge THẬT: gõ URL trỏ tới file ⇒ KHÔNG rời trang hiện tại, chỉ bắt đầu tải.
// Bản mô phỏng làm y hệt — nhưng đích đến là fs ảo, không phải ổ đĩa thật.
function vfsDownloadURL(url) {
  const name = dlNameFromURL(url);
  let host = 'local';
  try { host = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).hostname || 'local'; } catch { /* giữ 'local' */ }
  const size = 24000 + (phHash(name + '@' + host) % 8000000);   // ổn định theo (tên, host)
  edgeDlRequest(name, host, size).then(dl => {
    if (!dl) return;
    // shelf bung ra ngay như Edge thật, không phải chờ tải xong
    windows.get(winOfApp('edge'))?.el.querySelector('.app-body')?.__openShelf?.();
  });
}
// UI refresh hook — shelf/page đăng ký; model gọi (UI là reader)
let edgeDlUIHook = null;
function edgeDlNotifyUI() {
  if (edgeDlUIHook) edgeDlUIHook();
  renderShell();          // nút Edge trên taskbar cập nhật vòng tiến trình + huy hiệu
}
// recentPages = DERIVED từ history (unique) — không storage riêng
function edgeRecentPages(n = 8) {
  const seen = new Set(), out = [];
  for (const h of edgeHistGet()) {
    if (seen.has(h.page)) continue;
    seen.add(h.page); out.push(h);
    if (out.length >= n) break;
  }
  return out;
}
// ═══ HỢP ĐỒNG 17A GIỮ NGUYÊN: edgeNavGet() = nav của ACTIVE TAB (pattern sess ADR-13) ═══
function edgeNavGet() { return edgeActiveTab().nav; }
function edgeCurrent() { const n = edgeNavGet(); return n.stack[n.idx] ?? 'ntp'; }
// FAVICON của tab: trang nội bộ dùng icon riêng, còn lại là ô chữ cái tô màu theo tên miền
// (đúng cách Edge dựng favicon dự phòng khi site chưa có icon).
function edgeFavicon(page, size = 13) {
  const pg = String(page || '');
  if (!pg || pg === 'ntp') return fi('globe', size);
  if (pg.startsWith('edge://')) {
    const k = pg.slice(7);
    return fi(k === 'downloads' ? 'download' : k === 'history' ? 'clock' : k === 'favorites' ? 'star' : 'settings', size);
  }
  if (pg.startsWith('pdf:')) return fc('filePdf', size);
  // trang nội bộ của phòng có icon riêng, không dùng ô chữ cái
  if (pg === 'weather.local') return `<span class="et-fav" style="background:#e8a33d">${fi('cloud', size - 3)}</span>`;
  const host = pg.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const ch = (host[0] || '?').toUpperCase();
  const hue = phHash(host) % 360;
  return `<span class="et-fav" style="background:hsl(${hue},58%,46%)">${esc(ch)}</span>`;
}
function edgeURLOf(page) {
  if (page === 'ntp') return '';
  if (page.startsWith('edge://')) return page;   // ADR-17C: internal pages hiển thị nguyên văn
  // file cục bộ trong máy ảo: Edge thật hiện đường dẫn file:///C:/... chứ không phải https://
  if (page.startsWith('pdf:')) {
    const full = page.slice(4), cut = full.lastIndexOf('/');
    return 'file:///' + (fsDisplayPath(full.slice(0, cut)) + '\\' + full.slice(cut + 1)).replace(/\\/g, '/');
  }
  return 'https://' + page;
}
function edgePersist() {
  const ss = edgeSessionGet();
  uiSet('edgeState2', {
    tabs: ss.tabs.map(t => ({ stack: t.nav.stack.slice(-30), idx: Math.min(t.nav.idx, 29), pinned: t.pinned, title: t.title })),
    active: ss.active,
  });
}
function renderEdge(el) {
  // ADR-57 Phase 7g: phiên tab của CHÍNH cửa sổ này (proxy ⇒ một cửa sổ = y hệt trước)
  const P = edgeStateOf(winIdOfEl(el));
  // ═══ ADR-17E: STARTUP MODE — cửa sổ Edge MỚI + startup='ntp' → reset về 1 tab NTP
  // (history/favs/downloads GIỮ NGUYÊN — đúng "Open the new tab page" của Edge) ═══
  if (!el.__edgeInit) {
    el.__edgeInit = true;
    if (edgeSettingsGet().startup === 'ntp') {
      edgeSessionGet();   // hydrate trước
      P.session = { tabs: [edgeNewTabObj()], active: 0, closed: [] };
      uiSet('edgeState2', null);
      edgePage = '';   // seam guard: xóa intent cũ còn sót từ phiên cửa sổ trước (stale var)
    }
  }
  const sess = edgeSessionGet();
  const nav = edgeNavGet();
  // external-intent seam: Search (frozen) set edgePage trước khi renderAppBody.
  // Internal rerender (tab switch/close/new) set edgePage='' trước để không push nhầm.
  if (edgePage && edgePage !== 'ntp' && edgePage !== edgeCurrent()) {
    nav.stack = nav.stack.slice(0, nav.idx + 1);
    nav.stack.push(edgePage);
    nav.idx = nav.stack.length - 1;
    edgeHistAdd(edgePage);   // ADR-17C: seam push = commit
    edgePersist();
  }
  edgePage = edgeCurrent();   // sync seam vars (derived)
  edgeURL = edgeURLOf(edgePage);
  // ADR-17B: strip = pinned group trước, unpinned sau (Edge)
  const stripTabs = [...sess.tabs.filter(t => t.pinned), ...sess.tabs.filter(t => !t.pinned)];
  el.innerHTML = `
    ${edgeInPrivateGet() ? '<div class="edge-inprivate" id="edgeInPriv">' + fi('eye', 13) + '<span>InPrivate</span><button class="edge-inpriv-x" title="Turn off InPrivate">' + fi('close', 10) + '</button></div>' : ''}
    <div class="edge-tabs">
      ${stripTabs.map(t => {
        const act = t === sess.tabs[sess.active];
        const busy = act && nav.loading;
        return `<div class="edge-tab ${act ? 'act' : ''} ${t.pinned ? 'pinned' : ''}" data-etab="${t.id}" draggable="true" title="${escT(t.title)}">
          ${busy ? '<span class="et-spin"></span>' : edgeFavicon(act ? edgePage : t.nav.stack[t.nav.idx], 13)} ${t.pinned ? '' : `<span class="et-title" ${act ? 'id="tabTitle"' : ''}>${esc(act ? t.title : t.title)}</span>
          <span class="et-x" data-etx="${t.id}" title="Close tab (Ctrl+W)">${fi('close', 12)}</span>`}
          ${t.pinned && act ? '<span id="tabTitle" style="display:none"></span>' : ''}</div>`;
      }).join('')}
      <button class="edge-newtab" id="eNewTab" title="New tab (Ctrl+T)">${fi('plus', 14)}</button>
    </div>
    <div class="edge-bar">
      ${edgeSettingsGet().showHome ? `<button class="edge-nav" id="eHome" title="Home">${fi('home', 14)}</button>` : ''}
      <button class="edge-nav" id="eBack" title="Back (Alt+Left)" ${nav.idx > 0 ? '' : 'disabled'}>${fi('arrowL', 15)}</button>
      <button class="edge-nav" id="eFwd" title="Forward (Alt+Right)" ${nav.idx < nav.stack.length - 1 ? '' : 'disabled'}>${fi('arrowR', 15)}</button>
      <button class="edge-nav" id="eReload" title="${nav.loading ? 'Stop (Esc)' : 'Refresh (F5)'}">${nav.loading ? fi('close', 14) : fi('refresh', 14)}</button>
      <div class="edge-url">${fi('lock', 12)}<input id="eUrl" placeholder="Search or enter web address" value="${escT(edgeURL)}">
        <button class="edge-zoomlbl" id="eZoomLbl" title="Reset zoom (Ctrl+0)"
          style="display:${(edgeSettingsGet().zoom || 100) === 100 ? 'none' : ''}">${edgeSettingsGet().zoom || 100}%</button>
        <button class="edge-star ${edgeFavOf(edgeCurrent()) ? 'on' : ''}" id="eStar" title="${edgeFavOf(edgeCurrent()) ? 'Edit favorite (Ctrl+D)' : 'Add this page to favorites (Ctrl+D)'}">${fi('star', 13)}</button></div>
      <button class="edge-nav" id="eDl" title="Downloads (Ctrl+J)">${fi('download', 15)}</button>
      <button class="edge-nav" id="eMore" title="Settings and more">${fi('more', 15)}</button>
      <div class="edge-progress" id="eProg" style="display:${nav.loading ? '' : 'none'}"><i></i></div>
    </div>
    ${edgeSettingsGet().showFavBar && edgeFavsGet().length ? `<div class="edge-favbar" id="eFavBar">
      ${edgeFavsGet().map((f, i) => `<button class="edge-favitem" data-fav="${i}" title="${escT(edgeURLOf(f.page))}">${edgeFavicon(f.page, 12)} ${esc(f.title)}</button>`).join('')}
    </div>` : ''}
    <div class="edge-findbar" id="eFindBar" style="display:${P.find.open ? '' : 'none'}">
      <span>${fi('search', 12)}</span>
      <input id="eFq" placeholder="Find on page" value="${escT(P.find.q)}">
      <span class="efind-count" id="eFCount"></span>
      <button id="eFPrev" title="Previous (Shift+Enter)">${fi('chevU', 12)}</button>
      <button id="eFNext" title="Next (Enter)">${fi('chevD', 12)}</button>
      <button id="eFCase" class="${P.find.mcase ? 'on' : ''}" title="Match case">Aa</button>
      <button id="eFClose" title="Close (Esc)">${fi('close', 12)}</button>
    </div>
    <div class="edge-body" id="eBody"></div>
    <div class="edge-dlshelf hidden" id="eDlShelf"></div>`;
  const bodyEl = el.querySelector('#eBody');
  bodyEl.style.zoom = edgeSettingsGet().zoom / 100;   // ADR-17E: default zoom (100 = no-op)
  const urlEl = el.querySelector('#eUrl');
  const tabTitle = el.querySelector('#tabTitle');
  const setLoading = on => {
    nav.loading = on;
    if (el.isConnected) setTimeout(() => { try { refreshTabFav(); } catch { /* tab đã đóng */ } }, 0);
    const btn = el.querySelector('#eReload');
    if (btn) { btn.innerHTML = on ? fi('close', 14) : fi('refresh', 14); btn.title = on ? 'Stop (Esc)' : 'Refresh (F5)'; }
    const pg = el.querySelector('#eProg');
    if (pg) pg.style.display = on ? '' : 'none';
  };
  // ═══ NAVIGATION — đường DUY NHẤT (goNav) ═══
  const goNav = (page, { push = true } = {}) => {
    // URL trỏ thẳng tới file ⇒ TẢI, không điều hướng (Edge thật cũng vậy).
    // Đây là chốt chặn duy nhất: mọi lối vào (address bar, tile, favorite, link nội bộ,
    // back/forward) đều đi qua goNav ⇒ không có đường nào lọt xuống máy thật.
    if (push && dlURLIsFile(page)) {
      urlEl.value = edgeURLOf(edgeCurrent());   // address bar bật lại trang đang xem
      vfsDownloadURL(page);
      return;
    }
    if (push && page !== edgeCurrent()) {
      nav.stack = nav.stack.slice(0, nav.idx + 1);   // cắt forward branch (browser thật)
      nav.stack.push(page);
      nav.idx = nav.stack.length - 1;
      edgeHistAdd(page);   // ADR-17C: history CHỈ ghi tại commit (back/forward push=false không ghi)
    }
    edgePage = edgeCurrent(); edgeURL = edgeURLOf(edgePage);
    urlEl.value = edgeURL;
    edgePersist();
    refreshNavBtns();
    refreshTabFav();
    show();
  };
  // goNav chỉ vẽ lại phần thân — favicon nằm trên thanh tab nên phải cập nhật riêng,
  // nếu không tab luôn kẹt ở icon quả cầu của lần dựng đầu.
  function refreshTabFav() {
    const tabEl0 = el.querySelector('.edge-tab.act');
    if (!tabEl0) return;
    const cur = tabEl0.firstElementChild;
    if (cur && (cur.classList.contains('et-fav') || cur.classList.contains('et-spin') || cur.tagName === 'svg'))
      cur.outerHTML = nav.loading ? '<span class="et-spin"></span>' : edgeFavicon(edgePage, 13);
  }
  const refreshNavBtns = () => {
    el.querySelector('#eBack').disabled = !(nav.idx > 0);
    el.querySelector('#eFwd').disabled = !(nav.idx < nav.stack.length - 1);
  };
  // ---- embeddable-URL resolver (GIỮ NGUYÊN chiến lược reader-mode) ----
  function resolveFrame(input) {
    const raw = input.trim().replace(/^https?:\/\//, '');
    const h = raw.toLowerCase().replace(/^www\./, '');
    if (!h.includes('.') || h.includes(' ')) {
      // ADR-17E: search fallback theo engine trong edgeSettings
      const eng = edgeSettingsGet().engine;
      if (eng === 'ddg') return { url: 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(raw), direct: true };
      if (eng === 'bing') return { url: 'https://www.bing.com/search?q=' + encodeURIComponent(raw) + '&format=rss', direct: true, host: 'bing.com', orig: 'bing.com/search?q=' + encodeURIComponent(raw) };
      return { url: 'https://www.google.com/search?igu=1&q=' + encodeURIComponent(raw), direct: true };
    }
    if (h.startsWith('bing.com/search'))
      return { url: 'https://www.' + raw, direct: true, host: 'bing.com', orig: raw };
    if (h.startsWith('duckduckgo.com/?q=') || h.startsWith('lite.duckduckgo.com'))
      return { url: 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent((raw.split('q=')[1] || '').split('&')[0]), direct: true };
    if (h === 'google.com' || h === 'google.com.vn' || h === 'google')
      return { url: 'https://www.google.com/webhp?igu=1', direct: true };
    if (h.startsWith('google.com/search'))
      return { url: 'https://www.google.com/search?igu=1&' + (raw.split('?')[1] || ''), direct: true };
    const watch = raw.match(/youtube\.com\/watch\?v=([\w-]+)/i) || raw.match(/youtu\.be\/([\w-]+)/i);
    if (watch) return { url: 'https://www.youtube-nocookie.com/embed/' + watch[1], direct: true };
    if (h === 'youtube.com' || h === 'youtube')
      return { url: null, youtube: true };
    if (h === 'wikipedia.org') return { url: 'https://vi.m.wikipedia.org', direct: true };
    if (h.endsWith('.wikipedia.org')) return { url: 'https://' + h.replace('.wikipedia.org', '.m.wikipedia.org'), direct: true };
    if (h === 'duckduckgo.com' || h === 'bing.com')
      return { url: 'https://lite.duckduckgo.com/lite/', direct: true };
    if (h === 'openstreetmap.org')
      return { url: 'https://www.openstreetmap.org/export/embed.html?bbox=105.78,20.98,105.90,21.06', direct: true };
    // MẶC ĐỊNH: nhúng TRANG GỐC (HTML/CSS/JS thật) — không ép qua Reader nữa.
    // Reader (r.jina.ai) chỉ còn là PHƯƠNG ÁN DỰ PHÒNG khi site gửi X-Frame-Options/CSP chặn
    // nhúng; showFrame tự phát hiện và chuyển. Trang nào từng bị chặn được nhớ lại để lần sau
    // vào thẳng Reader, khỏi phải chờ timeout hai lần.
    if (edgeBlockedHosts().includes(h)) return { url: 'https://r.jina.ai/https://' + raw, direct: false, orig: raw };
    return { url: 'https://' + raw, direct: true, host: h, orig: raw };
  }
  // danh sách host đã xác nhận CHẶN nhúng (đo được lúc chạy, persist để không thử lại vô ích)
  function edgeBlockedHosts() { return uiGet('edgeNoFrame', []); }
  function edgeMarkBlocked(h) {
    if (!h) return;
    const cur = edgeBlockedHosts();
    if (!cur.includes(h)) uiSet('edgeNoFrame', [...cur, h].slice(-60));
  }
  function showFrame(host) {
    const r = resolveFrame(host);
    tabTitle.textContent = host;
    if (r.youtube) { showYouTube(); return; }
    bodyEl.innerHTML = `
      <div style="position:relative;width:100%;height:100%;overflow:hidden;background:#fff">
        <div style="position:absolute;inset:0 0 26px 0;overflow:hidden">
          <iframe id="eFrame" src="${r.url}"
            style="width:125%;height:125%;transform:scale(.8);transform-origin:0 0;border:0"
            sandbox="allow-scripts allow-same-origin allow-forms"
            referrerpolicy="no-referrer"></iframe>
        </div>
        <div id="eFrameBar" style="position:absolute;left:0;right:0;bottom:0;height:26px;background:rgba(247,249,251,.97);
          border-top:1px solid #e0e5eb;padding:4px 12px;font-size:11px;color:#7c8794;display:flex;gap:12px;align-items:center">
          ${r.direct
            ? `<span>${fi('globe', 12)} Original page — real HTML/CSS/JS</span>
               <a id="eReader" style="cursor:pointer;color:#2565b0">${fi('book', 12)} Not showing? Switch to Reader mode</a>`
            : `<span>${fi('book', 12)} Reader mode — this site blocks embedding (X-Frame-Options)</span>
               <a id="eDirect" style="cursor:pointer;color:#2565b0">${fi('globe', 12)} Try the original</a>`}
        </div>
      </div>`;
    const fr = bodyEl.querySelector('#eFrame');
    // ═══ ADR-17A: LOADING STATE THẬT — từ gắn src đến event load của iframe ═══
    setLoading(true);
    let done = false, loadedOnce = false;
    // `force` = người dùng bấm nút ⇒ luôn chuyển, kể cả khi iframe đã load xong.
    const toReader = (reason, force) => {
      if ((done && !force) || !el.isConnected) return;
      done = true;
      edgeMarkBlocked(r.host || host.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]);
      setLoading(true);
      fr.src = 'https://r.jina.ai/https://' + (r.orig || host);
      const bar = bodyEl.querySelector('#eFrameBar');
      if (bar) bar.innerHTML = `<span>${fi('book', 12)} Reader mode — ${esc(reason)}</span>
        <a id="eDirect" style="cursor:pointer;color:#2565b0">${fi('globe', 12)} Try the original</a>`;
      const dr2 = bodyEl.querySelector('#eDirect');
      if (dr2) dr2.onclick = () => { audio.click(); setLoading(true); fr.src = 'https://' + (r.orig || host); };
    };
    // ĐO ĐƯỢC (probe riêng): trình duyệt KHÔNG cho phân biệt "bị chặn" với "hiển thị được" từ
    // phía nhúng — cả hai đều bắn `load`, `contentDocument` đều `null` (cross-origin).
    // Vì vậy KHÔNG đoán bằng DOM. Thay vào đó hỏi thẳng mạng: fetch no-cors + kiểm tra header
    // qua một HEAD request; nếu không đọc được thì để nguyên bản gốc (trang thật vẫn chạy),
    // người dùng có nút chuyển Reader thủ công.
    fr.addEventListener('load', () => {
      if (!el.isConnected) return;
      loadedOnce = true; done = true;
      setLoading(false);
    });
    fr.addEventListener('error', () => toReader('the original page failed to load'));
    // Không load nổi trong 8s (mạng chặn hoặc site từ chối hẳn) ⇒ sang Reader.
    setTimeout(() => { if (!loadedOnce && !done && r.direct) toReader('the original page did not respond'); }, 8000);
    // GIỚI HẠN NỀN TẢNG (đã đo, không đoán): từ phía trang nhúng KHÔNG có cách nào biết site
    // có chặn hay không — cả trang cho phép lẫn trang chặn đều bắn `load`, `contentDocument`
    // đều null (cross-origin), và header `x-frame-options` KHÔNG đọc được qua CORS vì nó không
    // nằm trong safelist. Vì vậy: luôn thử BẢN GỐC trước (đúng yêu cầu "web thật"), và đưa nút
    // chuyển Reader ngay trên thanh trạng thái; lựa chọn của người dùng được NHỚ theo host nên
    // lần sau vào thẳng chế độ đã chọn.
    const rd = bodyEl.querySelector('#eReader');
    if (rd) rd.onclick = () => { audio.click(); toReader('you switched to Reader mode', true); };
    const dr = bodyEl.querySelector('#eDirect');
    if (dr) dr.onclick = () => {
      audio.click(); setLoading(true); done = true;
      uiSet('edgeNoFrame', edgeBlockedHosts().filter(x => x !== (r.host || host)));
      fr.src = 'https://' + (r.orig || host);
    };
  }
  function showYouTube() {
    tabTitle.textContent = 'YouTube';
    const vids = [
      ['jNQXAC9IVRw', 'Me at the zoo — video đầu tiên của YouTube'],
      ['dQw4w9WgXcQ', 'Rick Astley — Never Gonna Give You Up'],
      ['9bZkp7q19f0', 'PSY — Gangnam Style'],
      ['kJQP7kiw5Fk', 'Luis Fonsi — Despacito'],
    ];
    bodyEl.innerHTML = `
      <div style="height:100%;overflow:auto;background:#0f0f0f;color:#f1f1f1;padding:14px 18px">
        <h3 style="margin-bottom:4px"><span style="color:#f00">${fi('play', 16)}</span> YouTube</h3>
        <p style="font-size:11px;color:#aaa;margin-bottom:12px">
          Trang chủ youtube.com chặn iframe — đây là player nhúng chính thức (xem được thật).
          Dán link <code>youtube.com/watch?v=…</code> vào address bar để mở video bất kỳ.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px">
          ${vids.map(([id, t]) => `
            <div>
              <div style="aspect-ratio:16/9;background:#000;border-radius:8px;overflow:hidden">
                <iframe src="https://www.youtube-nocookie.com/embed/${id}" style="width:100%;height:100%;border:0"
                  allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
              </div>
              <p style="font-size:12px;margin-top:6px">${t}</p>
            </div>`).join('')}
        </div>
      </div>`;
  }
  function show() {
    setLoading(false);   // internal render tức thì; showFrame tự bật lại
    applyEdgeZoom();     // ADR-17E `zoom` trước đây chỉ là số trong settings, không surface nào áp
    const page = edgeCurrent();
    const dd = store.derived(), ss = store.get();
    if (page !== 'ntp' && !page.startsWith('edge://') && !dd.pcOnline) {
      const reason = netReason();   // ADR-27: một bản logic dùng chung
      tabTitle.textContent = 'No internet';
      bodyEl.innerHTML = `<div class="edge-offline"><div class="big"><span style="opacity:.25">${fi('nonet', 44)}</span> 🦖</div>
        <h3>Hmmm… can't reach this page</h3>
        <p>${reason}</p><p style="margin:10px 0 4px">Try:</p>
        <p>• Kiểm tra router trên bàn<br>• Kiểm tra dây mạng sau thùng PC</p>
        <p style="margin-top:14px"><code>ERR_INTERNET_DISCONNECTED</code></p></div>`;
      return;
    }
    const pages = {
      ntp: () => {
        tabTitle.textContent = 'New tab';
        bodyEl.innerHTML = `<div class="edge-ntp">
          <div class="logo">${appIcon('edge', 40)}</div>
          <div class="edge-search">${fi('search', 14)}
            <input id="ntpSearch" placeholder="Search the web" style="flex:1;border:0;outline:0;background:transparent;font-size:13px"></div>
          <div class="edge-tiles">
            <button class="edge-tile" data-go="google.com"><div class="t" style="color:#4285f4;font-weight:700;font-size:19px">G</div>Google</button>
            <button class="edge-tile" data-go="youtube.com"><div class="t" style="color:#f00">${fi('play', 18)}</div>YouTube</button>
            <button class="edge-tile" data-go="wikipedia.org"><div class="t" style="font-weight:700;font-family:Georgia;font-size:17px">W</div>Wikipedia</button>
            <button class="edge-tile" data-go="studyroom.net"><div class="t" style="color:#8a6d3b">${fi('book', 18)}</div>StudyRoom</button>
            <button class="edge-tile" data-go="weather.local"><div class="t" style="color:#f0ad4e">${fi('cloud', 18)}</div>Weather</button>
          </div>
          ${(() => {
            // Most visited — tính THẬT từ history đã ghi (ADR-17C), không phải danh sách cứng.
            const counts = new Map();
            for (const h of edgeHistGet()) counts.set(h.page, (counts.get(h.page) || 0) + 1);
            const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
            if (!top.length) return '';
            return `<div class="edge-ntp-recent">
              <div class="edge-ntp-h">Most visited</div>
              <div class="edge-mv">${top.map(([pg, n]) => `
                <button class="edge-mv-item" data-go="${escT(pg)}" title="${escT(pg)} — ${n} visit${n === 1 ? '' : 's'}">
                  <span class="edge-mv-fav">${edgeFavicon(pg, 13)}</span>
                  <span class="edge-mv-nm">${esc(pg)}</span>
                  <span class="edge-mv-n">${n}</span></button>`).join('')}</div></div>`;
          })()}
          ${(() => {
            // Favorites + Downloads gần đây — luôn có nội dung để trang New tab không trống một nửa
            const favs = edgeFavsGet().slice(0, 6);
            const dls = edgeDlsGet().slice(0, 3);
            const blocks = [];
            if (favs.length) blocks.push(`<div class="edge-ntp-h">Favorites</div>
              <div class="edge-mv">${favs.map(f => `
                <button class="edge-mv-item" data-go="${escT(f.page)}" title="${escT(edgeURLOf(f.page))}">
                  <span class="edge-mv-fav">${edgeFavicon(f.page, 13)}</span>
                  <span class="edge-mv-nm">${esc(f.title)}</span></button>`).join('')}</div>`);
            if (dls.length) blocks.push(`<div class="edge-ntp-h" style="margin-top:14px">Recent downloads</div>
              <div class="edge-mv">${dls.map(d => `
                <button class="edge-mv-item" data-dlopen="${escT(d.name)}" title="${escT(d.name)}">
                  <span class="edge-mv-fav">${fi('download', 13)}</span>
                  <span class="edge-mv-nm">${esc(d.name)}</span></button>`).join('')}</div>`);
            if (!blocks.length) return `<div class="edge-ntp-recent">
              <div class="edge-ntp-tip">${fi('star', 13)} Select the star in the address bar to pin a page here.</div></div>`;
            return `<div class="edge-ntp-recent">${blocks.join('')}</div>`;
          })()}
          </div>`;
      },
      'studyroom.net': () => {
        tabTitle.textContent = 'StudyRoom.net';
        bodyEl.innerHTML = `<div class="web"><h2>${fi('book', 18)} StudyRoom.net</h2>
          <p class="muted">được phục vụ qua Router → Ethernet → PC</p>
          <p style="margin-top:10px">Bạn xem được trang này vì <b>chuỗi phụ thuộc</b> đang hoạt động:</p>
          <p style="margin-top:6px">Ổ điện ON → PC ON → Router ON → Ethernet cắm ✓</p>
          <p style="margin-top:10px">Thử rút dây Ethernet sau PC rồi bấm reload 😉</p>
          <h3 style="margin-top:18px;font-size:14px">${fi('download', 14)} Tài liệu</h3>
          <p style="margin-top:6px;display:flex;gap:14px;flex-wrap:wrap">
            <a class="edge-dllink" data-dl="phong-hoc-guide.pdf" data-dlsz="2400000" style="cursor:pointer;color:#2565b0">${fi('file', 12)} phong-hoc-guide.pdf (2.4 MB)</a>
            <a class="edge-dllink" data-dl="lich-hoc.txt" data-dlsz="8500" style="cursor:pointer;color:#2565b0">${fi('file', 12)} lich-hoc.txt (8.5 KB)</a>
            <a class="edge-dllink" data-dl="tai-lieu-on-tap.zip" data-dlsz="18000000" style="cursor:pointer;color:#2565b0">${fi('zip', 12)} tai-lieu-on-tap.zip (18 MB)</a>
          </p></div>`;
        bodyEl.querySelectorAll('[data-dl]').forEach(a => a.onclick = () => {
          audio.click();
          edgeDlRequest(a.dataset.dl, 'studyroom.net', +a.dataset.dlsz)
            .then(dl => { if (dl) el.__openShelf?.(); });   // shelf khi thật sự bắt đầu
        });
      },
      'edge://history': () => {
        tabTitle.textContent = 'History';
        const hs = edgeHistGet();
        const relT = t => clockRelative(t, 'ago-long');   // ADR-30
        bodyEl.innerHTML = `<div class="ehub">
          <div class="ehub-head"><h2>${fi('clock', 17)} History</h2>
            <button class="tm-btn" id="ehClear" ${hs.length ? '' : 'disabled'}>${fi('delete', 13)} Clear browsing data</button></div>
          ${hs.length ? hs.map((h, i) => `
            <div class="ehub-row" data-hgo="${escT(h.page)}">
              ${edgeFavicon(h.page, 14)}<span class="ehub-t">${esc(h.title)}</span>
              <span class="ehub-u">${esc(edgeURLOf(h.page))}</span>
              <span class="ehub-time">${relT(h.t)}</span>
              <button class="ehub-x" data-hdel="${i}" title="Delete">${fi('close', 12)}</button></div>`).join('')
          : '<p class="ehub-empty">No browsing history.</p>'}</div>`;
        bodyEl.querySelectorAll('[data-hgo]').forEach(x => x.onclick = e => {
          if (e.target.closest('.ehub-x')) return;
          audio.click(); goNav(x.dataset.hgo);
        });
        bodyEl.querySelectorAll('[data-hdel]').forEach(x => x.onclick = e => {
          e.stopPropagation(); audio.click();
          edgeHistGet().splice(+x.dataset.hdel, 1);
          uiSet('edgeHistory', edgeHist);
          show();
        });
        const hc = bodyEl.querySelector('#ehClear');
        if (hc) hc.onclick = async () => {
          audio.click();
          const v = await w11Dialog({ title: 'Clear browsing data', icon: 'delete',
            body: `This will clear <b>${hs.length}</b> history item${hs.length === 1 ? '' : 's'} from this device.`,
            buttons: [{ label: 'Clear now', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
          if (v !== 'ok') return;
          edgeHist = []; uiSet('edgeHistory', []);
          show();
        };
      },
      'edge://settings': () => {
        tabTitle.textContent = 'Settings';
        const st0 = edgeSettingsGet();
        const q0 = (el.__esetQ || '').toLowerCase();
        // rows: [section, label, html, keywords]
        const radio = (name, key, val, label) => `<label class="eset-radio"><input type="radio" name="${name}" ${st0[key] === val ? 'checked' : ''} data-esr="${key}:${val}"> ${label}</label>`;
        const toggle = (key, label, sub) => `<div class="eset-row"><div style="flex:1"><b>${label}</b>${sub ? `<div class="eset-sub">${sub}</div>` : ''}</div>
          <button class="w11-switch ${st0[key] ? 'on' : ''}" data-est="${key}"><span class="knob"></span></button></div>`;
        const ROWS = [
          ['On startup', 'Open the new tab page', radio('startup', 'startup', 'ntp', 'Open the new tab page'), 'startup new tab'],
          ['On startup', 'Continue where you left off', radio('startup', 'startup', 'continue', 'Continue where you left off'), 'startup continue session'],
          ['Appearance', 'Show favorites bar', toggle('showFavBar', 'Show favorites bar', 'Show the favorites bar below the address bar'), 'favorites bar appearance'],
          ['Appearance', 'Show home button', toggle('showHome', 'Show home button', 'Show the home button on the toolbar'), 'home button appearance'],
          ['Appearance', 'Page zoom', `<div class="eset-row"><div style="flex:1"><b>Page zoom</b></div>
            <select data-esz>${[75, 90, 100, 110, 125, 150].map(z => `<option value="${z}" ${st0.zoom === z ? 'selected' : ''}>${z}%</option>`).join('')}</select></div>`, 'zoom appearance page'],
          ['Downloads', 'Location', `<div class="eset-row"><div style="flex:1"><b>Location</b><div class="eset-sub">${esc(fsDisplayPath(st0.dlFolder))}</div></div>
            <select data-esf>${['Downloads', 'Documents', 'Desktop', 'D:'].map(f0 => `<option value="${f0}" ${st0.dlFolder === f0 ? 'selected' : ''}>${esc(fsDisplayPath(f0))}</option>`).join('')}</select></div>`, 'download location folder'],
          ['Downloads', 'Ask where to save', toggle('dlAsk', 'Ask me what to do with each download', 'Always ask where to save files'), 'download ask save'],
          ['Privacy', 'Clear browsing data', `<div class="eset-row"><div style="flex:1"><b>Clear browsing data</b><div class="eset-sub">History: ${edgeHistGet().length} items · Downloads list: ${edgeDlsGet().length} items</div></div>
            <button class="tm-btn" data-esc-clear>Choose what to clear</button></div>`, 'privacy clear history data'],
          ['Search engine', 'Search engine', `<div class="eset-row"><div style="flex:1"><b>Search engine used in the address bar</b></div>
            <select data-ese>${[['google', 'Google'], ['bing', 'Bing'], ['ddg', 'DuckDuckGo']].map(([v, l]) => `<option value="${v}" ${st0.engine === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`, 'search engine google bing duckduckgo'],
          ['Default browser', 'Default browser', `<div class="eset-row"><div style="flex:1"><b>Default browser</b>
            <div class="eset-sub">Microsoft Edge is your default browser on this device.</div></div></div>`, 'default browser'],
          ['Reset settings', 'Reset', `<div class="eset-row"><div style="flex:1"><b>Restore settings to their default values</b></div>
            <button class="tm-btn" data-esc-reset>Reset</button></div>`, 'reset restore defaults'],
        ];
        const hit = r => !q0 || r[1].toLowerCase().includes(q0) || r[3].includes(q0) || r[0].toLowerCase().includes(q0);
        const visible = ROWS.filter(hit);
        const sections = [...new Set(visible.map(r => r[0]))];
        bodyEl.innerHTML = `<div class="eset">
          <div class="eset-nav">
            <div class="eset-find">${fi('search', 12)}<input id="esetFind" placeholder="Search settings" value="${escT(el.__esetQ || '')}"></div>
            ${[...new Set(ROWS.map(r => r[0]))].map(s0 => `<div class="eset-navitem ${sections.includes(s0) ? '' : 'dim'}">${esc(s0)}</div>`).join('')}
          </div>
          <div class="eset-main">
            ${visible.length ? sections.map(s0 => `<h3 class="eset-h">${esc(s0)}</h3>
              ${visible.filter(r => r[0] === s0).map(r => r[2]).join('')}`).join('')
            : '<p class="ehub-empty">No results found.</p>'}
          </div></div>`;
        const fIn = bodyEl.querySelector('#esetFind');
        fIn.onkeydown = e => e.stopPropagation();
        let ft = null;
        fIn.oninput = () => { clearTimeout(ft); ft = setTimeout(() => { el.__esetQ = fIn.value; show();
          const f2 = bodyEl.querySelector('#esetFind'); if (f2) { f2.focus(); f2.setSelectionRange(f2.value.length, f2.value.length); } }, 200); };
        bodyEl.querySelectorAll('[data-esr]').forEach(r0 => r0.onchange = () => {
          const [k, v] = r0.dataset.esr.split(':');
          audio.click(); edgeSetSet(k, v);
        });
        bodyEl.querySelectorAll('[data-est]').forEach(t0 => t0.onclick = () => {
          audio.click(); edgeSetSet(t0.dataset.est, !edgeSettingsGet()[t0.dataset.est]);
          rerenderEdge2();   // favbar/home bind ngay
        });
        const zSel = bodyEl.querySelector('[data-esz]');
        if (zSel) zSel.onchange = () => { audio.click(); edgeSetSet('zoom', +zSel.value); rerenderEdge2(); };
        const fSel = bodyEl.querySelector('[data-esf]');
        if (fSel) fSel.onchange = () => { audio.click(); edgeSetSet('dlFolder', fSel.value); show(); };
        const eSel = bodyEl.querySelector('[data-ese]');
        if (eSel) eSel.onchange = () => { audio.click(); edgeSetSet('engine', eSel.value); };
        const cbtn = bodyEl.querySelector('[data-esc-clear]');
        if (cbtn) cbtn.onclick = async () => {
          audio.click();
          const res = await w11Dialog({ title: 'Clear browsing data', icon: 'delete',
            body: `<label style="display:block;margin:4px 0"><input type="checkbox" id="cbH" checked> Browsing history (${edgeHistGet().length})</label>
              <label style="display:block;margin:4px 0"><input type="checkbox" id="cbD"> Download list (${edgeDlsGet().length}) — files are kept</label>`,
            buttons: [{ label: 'Clear now', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
          if (res !== 'ok' && res?.value !== 'ok') return;
          // w11Dialog giữ wrap trong DOM 140ms sau resolve → đọc ngay sau await là an toàn
          const wrap = document.querySelector('.w11dlg-wrap');
          const cH = wrap ? !!wrap.querySelector('#cbH')?.checked : true;
          const cD = wrap ? !!wrap.querySelector('#cbD')?.checked : false;
          if (cH !== false) { edgeHist = []; uiSet('edgeHistory', []); }
          if (cD) { edgeDls = []; uiSet('edgeDownloads', []); }
          show();
        };
        const rbtn = bodyEl.querySelector('[data-esc-reset]');
        if (rbtn) rbtn.onclick = async () => {
          audio.click();
          const v = await w11Dialog({ title: 'Reset settings', icon: 'refresh',
            body: 'This will restore startup, appearance, downloads and search engine settings to their defaults. Favorites, history and downloads will not be cleared.',
            buttons: [{ label: 'Reset', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
          if (v !== 'ok') return;
          edgeSetReset();
          rerenderEdge2();
        };
      },
      'edge://downloads': () => {
        tabTitle.textContent = 'Downloads';
        const ds = edgeDlsGet();
        const fmtSz = fmtBytes;
        bodyEl.innerHTML = `<div class="ehub">
          <div class="ehub-head"><h2>${fi('download', 17)} Downloads</h2>
            <button class="tm-btn" id="edClearDone" ${ds.some(d => d.state === 'completed') ? '' : 'disabled'}>${fi('delete', 13)} Clear completed</button></div>
          ${ds.length ? ds.map((d, i) => `
            <div class="ehub-row edl-row" data-edl="${d.id}">
              ${fi('file', 14)}<span class="ehub-t">${esc(d.savedAs || d.name)}</span>
              <span class="ehub-u">https://${esc(d.url)} · ${fmtSz(d.size)}</span>
              ${d.state === 'downloading'
                ? `<span class="edl-prog"><i style="width:${Math.round(d.received / d.size * 100)}%"></i></span>
                   <span class="ehub-time">${Math.round(d.received / d.size * 100)}%</span>
                   <button class="tm-btn edl-act" data-edlact="cancel:${d.id}">Cancel</button>`
                : d.state === 'completed'
                ? `<span class="ehub-time edl-ok">Completed</span>
                   <button class="tm-btn edl-act" data-edlact="open:${d.id}">Open</button>
                   <button class="tm-btn edl-act" data-edlact="folder:${d.id}" title="Show in folder">${fi('folder', 12)}</button>`
                : `<span class="ehub-time edl-bad">${d.state === 'failed' ? 'Failed — network error' : 'Cancelled'}</span>
                   <button class="tm-btn edl-act" data-edlact="retry:${d.id}">Retry</button>`}
              <button class="ehub-x" data-edlact="remove:${d.id}" title="Remove from list">${fi('close', 12)}</button></div>`).join('')
          : '<p class="ehub-empty">Files you download will appear here.</p>'}</div>`;
        bodyEl.querySelectorAll('[data-edlact]').forEach(b => b.onclick = e => {
          e.stopPropagation(); audio.click();
          const [act, id] = b.dataset.edlact.split(':');
          const dl = edgeDlsGet().find(x => x.id === id);
          if (!dl) return;
          if (act === 'cancel') dlTransition(dl, 'cancelled');
          else if (act === 'retry') edgeDlRetry(dl);
          else if (act === 'open') {
            const dir0 = dl.savedDir || 'Downloads';
            const f = fsList(store.get().fs, dir0).find(x => x.name === (dl.savedAs || dl.name));
            if (f) openEntry(f, dir0);
            return;
          } else if (act === 'folder') { navTo(dl.savedDir || 'Downloads'); launch('files'); return; }
          else if (act === 'remove') { edgeDls = edgeDlsGet().filter(x => x.id !== id); edgeDlPersist(); }
          show();
        });
        const cd = bodyEl.querySelector('#edClearDone');
        if (cd) cd.onclick = () => {
          audio.click();
          edgeDls = edgeDlsGet().filter(d => d.state !== 'completed');
          edgeDlPersist(); show();
        };
      },
      'edge://favorites': () => {
        tabTitle.textContent = 'Favorites';
        const fs0 = edgeFavsGet();
        bodyEl.innerHTML = `<div class="ehub">
          <div class="ehub-head"><h2>${fi('star', 17)} Favorites</h2></div>
          ${fs0.length ? fs0.map((f, i) => `
            <div class="ehub-row" data-hgo="${escT(f.page)}">
              ${edgeFavicon(f.page, 14)}<span class="ehub-t">${esc(f.title)}</span>
              <span class="ehub-u">${esc(edgeURLOf(f.page))}</span>
              <button class="ehub-x" data-fdel="${i}" title="Remove">${fi('close', 12)}</button></div>`).join('')
          : '<p class="ehub-empty">No favorites yet. Press Ctrl+D on any page to add one.</p>'}</div>`;
        bodyEl.querySelectorAll('[data-hgo]').forEach(x => x.onclick = e => {
          if (e.target.closest('.ehub-x')) return;
          audio.click(); goNav(x.dataset.hgo);
        });
        bodyEl.querySelectorAll('[data-fdel]').forEach(x => x.onclick = e => {
          e.stopPropagation(); audio.click();
          edgeFavsGet().splice(+x.dataset.fdel, 1);
          uiSet('edgeFavs', edgeFavs);
          rerenderEdge2();
        });
      },
      'weather.local': () => {
        tabTitle.textContent = 'Weather';
        bodyEl.innerHTML = `<div class="web"><h2>${fi('cloud', 18)} Thời tiết Hà Nội</h2>
          <p style="font-size:36px;margin:8px 0">${store.get().time === 'day' ? '31°C ☀️' : '26°C 🌙'}</p>
          <p class="muted">${store.get().time === 'day' ? 'Trời nắng, có mây rải rác.' : 'Đêm quang mây, gió nhẹ.'}</p></div>`;
      },
    };
    // ═══ PDF VIEWER — Edge là trình đọc PDF mặc định của Windows ═══
    // page dạng 'pdf:<dir>/<name>' do APPS.edge.openFile phát ra; nội dung lấy từ fs ảo.
    if (page.startsWith('pdf:')) {
      const full = page.slice(4);
      const cut = full.lastIndexOf('/');
      const pdir = cut > 0 ? full.slice(0, cut) : 'Documents', pname = full.slice(cut + 1);
      const pf = fsList(store.get().fs, pdir).find(x => x.name === pname);
      tabTitle.textContent = pname;
      bodyEl.innerHTML = pf ? `
        <div class="pdfv">
          <div class="pdfv-bar">
            <span class="pdfv-nm">${fi('file', 14)} ${esc(pname)}</span>
            <span class="pdfv-sp"></span>
            <button class="pdfv-btn" id="pdfSave" title="Save to Downloads">${fi('download', 14)} Save as</button>
            <button class="pdfv-btn" id="pdfPrint" title="Print">${fi('file', 14)} Print</button>
          </div>
          <div class="pdfv-stage">
            <div class="pdfv-page">
              <div class="pdfv-h">${esc(pname.replace(/\.pdf$/i, ''))}</div>
              <pre class="pdfv-body">${esc(String(pf.content || '').slice(0, 4000) || '(empty document)')}</pre>
              <div class="pdfv-foot">Page 1 of 1 · ${esc(fmtBytes(entrySizeOf(pf)))}</div>
            </div>
          </div>
        </div>`
        : `<div class="edge-offline"><h3>Can't open this PDF</h3><p>${esc(pname)} was moved or deleted.</p></div>`;
      const sv = bodyEl.querySelector('#pdfSave');
      if (sv) sv.onclick = () => { audio.click(); edgeDlRequest(pname, 'local-file', entrySizeOf(pf) || 24000).then(dl => { if (dl) el.__openShelf?.(); }); };
      const pr = bodyEl.querySelector('#pdfPrint');
      if (pr) pr.onclick = () => { audio.click(); prtPrintDialog({ title: pname, text: String(pf.content || ''), dir: pdir }); };
      return;
    }
    (pages[page] || (() => showFrame(page)))();
    bodyEl.querySelectorAll('[data-go]').forEach(x => x.onclick = () => { audio.click(); goNav(x.dataset.go); });
    const ntpS = bodyEl.querySelector('#ntpSearch');
    if (ntpS) ntpS.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter' && ntpS.value.trim()) {
        audio.click();
        const q = encodeURIComponent(ntpS.value.trim());
        const eng = edgeSettingsGet().engine;   // ADR-17E: theo engine
        goNav(eng === 'ddg' ? 'duckduckgo.com/?q=' + q : eng === 'bing' ? 'bing.com/search?q=' + q : 'google.com/search?q=' + q);
      }
    };
  }
  // ═══ ADDRESS BAR (Edge behavior: focus=select-all, Esc=restore, Enter=parse) ═══
  urlEl.onfocus = () => setTimeout(() => urlEl.select(), 10);
  urlEl.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') { urlEl.value = edgeURLOf(edgeCurrent()); urlEl.blur(); return; }
    if (e.key !== 'Enter') return;
    const v = urlEl.value.trim().replace(/^https?:\/\//, '');
    audio.click();
    goNav(v || 'ntp');
  };
  // ═══ BACK / FORWARD / REFRESH-STOP / MORE — handler THẬT ═══
  const eHome = el.querySelector('#eHome');
  if (eHome) eHome.onclick = () => { audio.click(); goNav('ntp'); };
  el.querySelector('#eBack').onclick = () => {
    if (nav.idx > 0) { audio.click(); nav.idx--; goNav(edgeCurrent(), { push: false }); }
  };
  el.querySelector('#eFwd').onclick = () => {
    if (nav.idx < nav.stack.length - 1) { audio.click(); nav.idx++; goNav(edgeCurrent(), { push: false }); }
  };
  el.querySelector('#eReload').onclick = () => {
    audio.click();
    if (nav.loading) {
      // STOP: hủy tải iframe thật (về blank) — không fake
      const fr = bodyEl.querySelector('#eFrame');
      if (fr) fr.src = 'about:blank';
      setLoading(false);
    } else show();
  };
  // ═══ ADR-17B: TAB OPS — mọi thao tác qua P.session (source of truth duy nhất) ═══
  const rerenderEdge = () => { edgePage = ''; renderEdge(el); };   // seam guard
  const rerenderEdge2 = rerenderEdge;   // ADR-17C alias (dùng trong internal pages)
  // ═══ ADR-17C: FAVORITE DIALOG (Ctrl+D / star) — Edge flyout semantics ═══
  const favDialog = async () => {
    const page = edgeCurrent();
    if (page === 'ntp' || page.startsWith('edge://')) return;
    const ex = edgeFavOf(page);
    const curTitle = el.querySelector('#tabTitle')?.textContent || page;
    const res = await w11Dialog({ title: ex ? 'Edit favorite' : 'Favorite added', icon: 'star',
      body: 'Name:', input: { value: ex ? ex.title : curTitle },
      buttons: [{ label: 'Done', primary: true, value: 'done' },
        ...(ex ? [{ label: 'Remove', value: 'remove' }] : []),
        { label: 'Cancel', value: 'cancel' }] });
    if (res.value === 'remove' && ex) {
      edgeFavs = edgeFavsGet().filter(f => f.page !== page);
      uiSet('edgeFavs', edgeFavs);
    } else if (res.value === 'done') {
      const nm = (res.input || '').trim() || page;
      if (ex) ex.title = nm;
      else edgeFavsGet().push({ page, title: nm });   // reference tới page — không copy state
      uiSet('edgeFavs', edgeFavs);
    } else return;
    rerenderEdge();
  };
  el.querySelector('#eStar').onclick = e => { e.stopPropagation(); audio.click(); favDialog(); };
  // ═══ ADR-17D: DOWNLOAD SHELF — UI là READER của model ═══
  const shelfEl = el.querySelector('#eDlShelf');
  const renderShelf = () => {
    if (shelfEl.classList.contains('hidden')) return;
    const ds = edgeDlsGet().slice(0, 5);
    const fmtSz = fmtBytes;
    shelfEl.innerHTML = `<div class="edl-shead"><b>Downloads</b>
      <a id="edlSeeAll" style="margin-left:auto;cursor:pointer;color:#2565b0;font-size:11.5px">See more</a>
      <button class="ehub-x" id="edlShelfX" style="opacity:1">${fi('close', 12)}</button></div>
      ${ds.length ? ds.map(d => `
        <div class="edl-item">
          ${ffile(d.savedAs || d.name, 22)}
          <div class="edl-mid"><div class="edl-nm">${esc(d.savedAs || d.name)}</div>
            ${d.state === 'downloading'
              ? `<span class="edl-prog"><i style="width:${Math.round(d.received / d.size * 100)}%"></i></span>
                 <small>${fmtSz(d.received)} / ${fmtSz(d.size)}</small>`
              : `<small class="${d.state === 'completed' ? 'edl-ok' : 'edl-bad'}">${d.state === 'completed' ? fmtSz(d.size) + ' — Done' : d.state === 'failed' ? 'Failed' : 'Cancelled'}</small>`}
          </div>
          ${d.state === 'downloading' ? `<button class="tm-btn edl-act" data-sdl="cancel:${d.id}">Cancel</button>`
            : d.state === 'completed' ? `<button class="tm-btn edl-act" data-sdl="open:${d.id}">Open file</button>
              <button class="tm-btn edl-act" data-sdl="folder:${d.id}" title="Open containing folder">${fi('folder', 12)}</button>`
            : `<button class="tm-btn edl-act" data-sdl="retry:${d.id}">Retry</button>`}
          <button class="ehub-x edl-x" data-sdl="remove:${d.id}" title="Remove from list">${fi('close', 11)}</button>
        </div>`).join('') : '<div class="ehub-empty" style="padding:8px 4px">No recent downloads.</div>'}`;
    shelfEl.querySelector('#edlShelfX').onclick = () => shelfEl.classList.add('hidden');
    shelfEl.querySelector('#edlSeeAll').onclick = () => { shelfEl.classList.add('hidden'); goNav('edge://downloads'); rerenderEdge(); };
    shelfEl.querySelectorAll('[data-sdl]').forEach(b => b.onclick = e => {
      e.stopPropagation(); audio.click();
      const [act, id] = b.dataset.sdl.split(':');
      const dl = edgeDlsGet().find(x => x.id === id);
      if (!dl) return;
      if (act === 'cancel') dlTransition(dl, 'cancelled');
      else if (act === 'retry') edgeDlRetry(dl);
      else if (act === 'open') {
        const dir0 = dl.savedDir || 'Downloads';
        const f = fsList(store.get().fs, dir0).find(x => x.name === (dl.savedAs || dl.name));
        if (f) openEntry(f, dir0);
        return;
      } else if (act === 'folder') { navTo(dl.savedDir || 'Downloads'); launch('files'); return; }
      else if (act === 'remove') { edgeDls = edgeDlsGet().filter(x => x.id !== id); edgeDlPersist(); }
      renderShelf();
    });
  };
  const openShelf = () => { shelfEl.classList.remove('hidden'); renderShelf(); };
  el.__openShelf = openShelf;
  el.querySelector('#eDl').onclick = e => {
    e.stopPropagation(); audio.click();
    shelfEl.classList.contains('hidden') ? openShelf() : shelfEl.classList.add('hidden');
  };
  // model → UI hook: refresh shelf + downloads page nếu đang mở (model-driven, UI reader)
  edgeDlUIHook = () => {
    if (!el.isConnected) { edgeDlUIHook = null; return; }
    renderShelf();
    if (edgeCurrent() === 'edge://downloads' && !document.querySelector('.w11ctx')) show();
  };
  // favorites bar: click mở, ctx Open/Remove
  el.querySelectorAll('[data-fav]').forEach(b => {
    const f = edgeFavsGet()[+b.dataset.fav];
    b.onclick = () => { audio.click(); goNav(f.page); rerenderEdge(); };
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'open', label: 'Open', action: () => { goNav(f.page); rerenderEdge(); } },
        { sep: true },
        { icon: 'delete', label: 'Remove', action: () => {
            edgeFavs = edgeFavsGet().filter(x => x !== f);
            uiSet('edgeFavs', edgeFavs);
            rerenderEdge();
          } },
      ]);
    };
  });
  const tabNew = (afterTab, page) => {
    const t = edgeNewTabObj(page ? ['ntp', page] : ['ntp'], page ? 1 : 0);
    const at = afterTab ? sess.tabs.indexOf(afterTab) : -1;
    if (at >= 0) sess.tabs.splice(at + 1, 0, t); else sess.tabs.push(t);
    sess.active = sess.tabs.indexOf(t);
    edgePersist(); rerenderEdge();
  };
  const tabClose = t => {
    const i = sess.tabs.indexOf(t);
    if (i < 0) return;
    sess.closed.push({ stack: t.nav.stack, idx: t.nav.idx, pinned: t.pinned, title: t.title, pos: i });
    if (sess.closed.length > 10) sess.closed.shift();
    sess.tabs.splice(i, 1);
    if (!sess.tabs.length) {   // đóng tab cuối = đóng cửa sổ (Edge) — qua caption chuẩn
      P.session = null;
      uiSet('edgeState2', null);
      windows.get(winOfApp('edge'))?.el.querySelector('[data-c="x"]').click();
      return;
    }
    // active → neighbor PHẢI rồi TRÁI (Edge)
    if (i === sess.active) sess.active = Math.min(i, sess.tabs.length - 1);
    else if (i < sess.active) sess.active--;
    edgePersist(); rerenderEdge();
  };
  const tabDuplicate = t => {
    const d = edgeNewTabObj([...t.nav.stack], t.nav.idx, false, t.title);
    sess.tabs.splice(sess.tabs.indexOf(t) + 1, 0, d);
    sess.active = sess.tabs.indexOf(d);
    edgePersist(); rerenderEdge();
  };
  const tabPin = t => { t.pinned = !t.pinned; edgePersist(); rerenderEdge(); };
  const tabRestore = () => {
    const c = sess.closed.pop();
    if (!c) return;
    const t = edgeNewTabObj(c.stack, c.idx, c.pinned, c.title);
    sess.tabs.splice(Math.min(c.pos, sess.tabs.length), 0, t);
    sess.active = sess.tabs.indexOf(t);
    edgePersist(); rerenderEdge();
  };
  const tabCycle = dirn => {
    if (sess.tabs.length < 2) return;
    const order = [...sess.tabs.filter(t => t.pinned), ...sess.tabs.filter(t => !t.pinned)];
    const cur = order.indexOf(sess.tabs[sess.active]);
    const nxt = order[(cur + dirn + order.length) % order.length];
    sess.active = sess.tabs.indexOf(nxt);
    edgePersist(); rerenderEdge();
  };
  // wire strip: activate / close / ctx / drag-reorder
  el.querySelectorAll('[data-etab]').forEach(tabEl => {
    const t = sess.tabs.find(x => x.id === tabEl.dataset.etab);
    tabEl.onclick = e => {
      if (e.target.closest('.et-x')) return;
      if (t !== sess.tabs[sess.active]) { audio.click(); sess.active = sess.tabs.indexOf(t); edgePersist(); rerenderEdge(); }
    };
    tabEl.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'plus', label: 'New tab to the right', action: () => tabNew(t) },
        { icon: 'copy', label: 'Duplicate tab', action: () => tabDuplicate(t) },
        { icon: 'pin', label: t.pinned ? 'Unpin tab' : 'Pin tab', action: () => tabPin(t) },
        { sep: true },
        { icon: 'close', label: 'Close tab', shortcut: 'Ctrl+W', action: () => tabClose(t) },
        { icon: 'close', label: 'Close other tabs', disabled: sess.tabs.length < 2, action: () => {
            for (const o of sess.tabs.filter(x => x !== t)) {
              sess.closed.push({ stack: o.nav.stack, idx: o.nav.idx, pinned: o.pinned, title: o.title, pos: sess.tabs.indexOf(o) });
            }
            sess.closed = sess.closed.slice(-10);
            sess.tabs = [t]; sess.active = 0;
            edgePersist(); rerenderEdge();
          } },
        { sep: true },
        { icon: 'restore', label: 'Reopen closed tab', shortcut: 'Ctrl+Shift+T', disabled: !sess.closed.length, action: tabRestore },
      ]);
    };
    // drag reorder trong CÙNG group pinned/unpinned (Edge)
    tabEl.ondragstart = e => e.dataTransfer.setData('text/x-etab', t.id);
    tabEl.ondragover = e => {
      if (e.dataTransfer.types.includes('text/x-etab')) { e.preventDefault(); tabEl.classList.add('drag-over'); }
    };
    tabEl.ondragleave = () => tabEl.classList.remove('drag-over');
    tabEl.ondrop = e => {
      e.preventDefault(); tabEl.classList.remove('drag-over');
      const src = sess.tabs.find(x => x.id === e.dataTransfer.getData('text/x-etab'));
      if (!src || src === t || src.pinned !== t.pinned) return;   // cùng group mới reorder
      const activeTab = sess.tabs[sess.active];
      sess.tabs.splice(sess.tabs.indexOf(src), 1);
      sess.tabs.splice(sess.tabs.indexOf(t), 0, src);
      sess.active = sess.tabs.indexOf(activeTab);
      edgePersist(); rerenderEdge();
    };
  });
  el.querySelectorAll('[data-etx]').forEach(x => x.onclick = e => {
    e.stopPropagation(); audio.click();
    tabClose(sess.tabs.find(tt => tt.id === x.dataset.etx));
  });
  el.querySelector('#eNewTab').onclick = () => { audio.click(); tabNew(); };
  // title per-tab: core renderers set #tabTitle textContent — observer copy vào model
  const ttEl = el.querySelector('#tabTitle');
  if (ttEl) {
    new MutationObserver(() => {
      const at = sess.tabs[sess.active];
      if (at && ttEl.textContent && at.title !== ttEl.textContent) { at.title = ttEl.textContent; edgePersist(); }
      // ADR-17C: title thật vào history entry mới nhất của page hiện tại
      const h0 = edgeHistGet()[0];
      if (h0 && h0.page === edgeCurrent() && ttEl.textContent && h0.title !== ttEl.textContent) {
        h0.title = ttEl.textContent;
        uiSet('edgeHistory', edgeHist);
      }
    }).observe(ttEl, { childList: true, characterData: true, subtree: true });
  }
  el.querySelector('#eMore').onclick = e => {
    e.stopPropagation();
    const r0 = e.currentTarget.getBoundingClientRect();
    showCtxMenu(r0.right - 180, r0.bottom + 4, [
      { icon: 'plus', label: 'New tab', shortcut: 'Ctrl+T', action: () => tabNew() },
      // ADR-48: bật/tắt InPrivate (Edge: "New InPrivate window" — máy này single-window nên là mode)
      { icon: 'eye', label: edgeInPrivateGet() ? 'Turn off InPrivate' : 'New InPrivate window',
        shortcut: 'Ctrl+Shift+N',
        action: () => { edgeInPrivateSet(!edgeInPrivateGet()); if (edgeInPrivateGet()) tabNew(); rerenderEdge(); } },
      { icon: 'refresh', label: 'Refresh', shortcut: 'F5', action: () => show() },
      { sep: true },
      { icon: 'star', label: 'Favorites', shortcut: 'Ctrl+Shift+O', action: () => { goNav('edge://favorites'); rerenderEdge(); } },
      { icon: 'search', label: 'Find on page', shortcut: 'Ctrl+F', action: () => fipOpen() },   // ADR-63
      { icon: 'file', label: 'Print', shortcut: 'Ctrl+P', action: () => edgePrint() },
      { icon: 'view', label: `Zoom — ${edgeSettingsGet().zoom || 100}%`, submenu: [
        { icon: 'plus', label: 'Zoom in', shortcut: 'Ctrl++', action: () => edgeZoomStep(1) },
        { icon: 'minimize', label: 'Zoom out', shortcut: 'Ctrl+-', action: () => edgeZoomStep(-1) },
        { icon: 'restore', label: 'Reset to 100%', shortcut: 'Ctrl+0', action: () => edgeZoomSet(100) },
      ] },
      { icon: 'clock', label: 'History', shortcut: 'Ctrl+H', action: () => { goNav('edge://history'); rerenderEdge(); } },
      { icon: 'download', label: 'Downloads', shortcut: 'Ctrl+J', action: () => { goNav('edge://downloads'); rerenderEdge(); } },
      { icon: 'gear', label: 'Settings', action: () => { goNav('edge://settings'); rerenderEdge(); } },
      { sep: true },
      { icon: 'copypath', label: 'Copy link', disabled: edgeCurrent() === 'ntp',
        action: () => { navigator.clipboard?.writeText(edgeURLOf(edgeCurrent())).catch(() => {}); clipPush('text', edgeURLOf(edgeCurrent()), edgeURLOf(edgeCurrent())); } },
    ]);
  };
  const zoomLblEl = el.querySelector('#eZoomLbl');
  if (zoomLblEl) zoomLblEl.onclick = e => { e.stopPropagation(); audio.click(); edgeZoomSet(100); };
  // In trang đang xem qua Print Service (ADR-36): nội dung lấy từ DOM thật của vùng nội dung.
  function edgePrint() {
    const bd = el.querySelector('#eBody');
    const page = edgeCurrent();
    prtPrintDialog({
      title: (el.querySelector('#tabTitle')?.textContent || page || 'Web page').trim(),
      text: (bd?.innerText || '').trim() || page,
      dir: 'Documents',
    });
  }
  // Zoom trang: nhân cỡ chữ vùng nội dung (không dùng CSS `zoom` — nó bóp méo layout khung).
  function applyEdgeZoom() {
    const z = Math.max(25, Math.min(500, edgeSettingsGet().zoom || 100));
    const bd = el.querySelector('#eBody');
    if (bd) bd.style.fontSize = (z / 100) + 'em';
    const lbl = el.querySelector('#eZoomLbl');
    if (lbl) { lbl.textContent = z + '%'; lbl.style.display = z === 100 ? 'none' : ''; }
  }
  function edgeZoomSet(z) {
    edgeSetSet('zoom', Math.max(25, Math.min(500, Math.round(z))));
    applyEdgeZoom();
  }
  const EDGE_ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
  function edgeZoomStep(dir) {
    const cur = edgeSettingsGet().zoom || 100;
    const i = EDGE_ZOOM_STEPS.findIndex(v => v >= cur);
    const at = i < 0 ? EDGE_ZOOM_STEPS.length - 1 : i;
    const next = dir > 0 ? Math.min(EDGE_ZOOM_STEPS.length - 1, at + 1) : Math.max(0, at - 1);
    edgeZoomSet(EDGE_ZOOM_STEPS[next]);
  }
  // ═══ ADR-63: find-in-page — dùng service chung, không tự viết thuật toán tìm ═══
  const eBodyEl = el.querySelector('#eBody');
  const fipRefresh = () => {
    const cnt = el.querySelector('#eFCount');
    P.find.n = fipHighlight(eBodyEl, P.find.q, { mcase: P.find.mcase });
    if (P.find.n) { P.find.idx = fipFocusHit(eBodyEl, P.find.idx); }
    if (cnt) cnt.textContent = P.find.q ? (P.find.n ? `${P.find.idx + 1}/${P.find.n}` : '0/0') : '';
  };
  const fipStep = (d) => {
    if (!P.find.n) return;
    P.find.idx = fipFocusHit(eBodyEl, P.find.idx + d);
    const cnt = el.querySelector('#eFCount');
    if (cnt) cnt.textContent = `${P.find.idx + 1}/${P.find.n}`;
  };
  const fipOpen = () => {
    P.find.open = true;
    rerenderEdge();
    setTimeout(() => {
      const inp = el.querySelector('#eFq');
      if (inp) { inp.focus(); inp.select(); }
      fipRefresh();
    }, 30);
  };
  const fipClose = () => {
    P.find.open = false; P.find.idx = 0; P.find.n = 0;
    fipClear(eBodyEl);
    rerenderEdge();
  };
  // Esc của cửa sổ Edge: đóng find bar khi đang mở (đăng ký qua cửa duy nhất của Input Service).
  winOnEscape(el, () => { if (P.find.open) { fipClose(); return true; } return false; });
  if (P.find.open) {
    const fq = el.querySelector('#eFq');
    fipRefresh();
    fq.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); fipStep(ev.shiftKey ? -1 : 1); }
      else if (ev.key === 'Escape') { ev.preventDefault(); fipClose(); }
    };
    let ft = null;
    fq.oninput = () => {
      clearTimeout(ft);
      ft = setTimeout(() => { P.find.q = fq.value; P.find.idx = 0; fipRefresh(); }, 120);
    };
    el.querySelector('#eFNext').onclick = () => fipStep(1);
    el.querySelector('#eFPrev').onclick = () => fipStep(-1);
    el.querySelector('#eFCase').onclick = () => { P.find.mcase = !P.find.mcase; P.find.idx = 0; rerenderEdge(); };
    el.querySelector('#eFClose').onclick = () => fipClose();
  }
  // keyboard shortcuts trong body app
  const inPrivX = el.querySelector('.edge-inpriv-x');
  if (inPrivX) inPrivX.onclick = e => { e.stopPropagation(); audio.click(); edgeInPrivateSet(false); rerenderEdge(); };
  el.onkeydown = e => {
    if (e.key === 'Escape' && P.find.open) { e.preventDefault(); e.stopPropagation(); fipClose(); return; }
    if (e.target instanceof HTMLInputElement) return;
    // ADR-48: Ctrl+Shift+N bật/tắt InPrivate (Edge)
    if (e.ctrlKey && e.shiftKey && (e.key === 'N' || e.key === 'n')) {
      e.preventDefault(); e.stopPropagation();
      edgeInPrivateSet(!edgeInPrivateGet()); if (edgeInPrivateGet()) tabNew(); rerenderEdge(); return;
    }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); el.querySelector('#eBack').click(); }
    else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); el.querySelector('#eFwd').click(); }
    else if (e.key === 'F5') { e.preventDefault(); e.stopPropagation(); show(); }
    else if (e.key === 'Escape' && nav.loading) { e.preventDefault(); e.stopPropagation(); el.querySelector('#eReload').click(); }
    else if (e.ctrlKey && e.key === 'l') { e.preventDefault(); e.stopPropagation(); urlEl.focus(); }
    else if (e.ctrlKey && !e.shiftKey && e.key === 't') { e.preventDefault(); e.stopPropagation(); tabNew(); }
    else if (e.ctrlKey && e.key === 'w') { e.preventDefault(); e.stopPropagation(); tabClose(sess.tabs[sess.active]); }
    else if (e.ctrlKey && e.shiftKey && (e.key === 'T' || e.key === 't')) { e.preventDefault(); e.stopPropagation(); tabRestore(); }
    else if (e.ctrlKey && e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); tabCycle(e.shiftKey ? -1 : 1); }
    else if (e.ctrlKey && e.key === 'd') { e.preventDefault(); e.stopPropagation(); favDialog(); }
    else if (e.ctrlKey && e.key === 'h') { e.preventDefault(); e.stopPropagation(); goNav('edge://history'); rerenderEdge(); }
    else if (e.ctrlKey && e.shiftKey && (e.key === 'O' || e.key === 'o')) { e.preventDefault(); e.stopPropagation(); goNav('edge://favorites'); rerenderEdge(); }
    else if (e.ctrlKey && e.key === 'j') { e.preventDefault(); e.stopPropagation(); goNav('edge://downloads'); rerenderEdge(); }
    else if (e.ctrlKey && (e.key === '=' || e.key === '+')) { e.preventDefault(); e.stopPropagation(); edgeZoomStep(1); }
    else if (e.ctrlKey && e.key === '-') { e.preventDefault(); e.stopPropagation(); edgeZoomStep(-1); }
    else if (e.ctrlKey && e.key === '0') { e.preventDefault(); e.stopPropagation(); edgeZoomSet(100); }
    else if (e.ctrlKey && e.key === 'p') { e.preventDefault(); e.stopPropagation(); edgePrint(); }
    else if (e.ctrlKey && e.key === 'f') { e.preventDefault(); e.stopPropagation(); fipOpen(); }   // ADR-63
    else if (e.key === 'F3') { e.preventDefault(); e.stopPropagation(); P.find.open ? fipStep(e.shiftKey ? -1 : 1) : fipOpen(); }
    else if (e.key === 'Escape' && P.find.open) { e.preventDefault(); e.stopPropagation(); fipClose(); }
  };
  show();
  refreshNavBtns();
}

// ═══════════════ ADR-63: FIND-IN-PAGE SERVICE ═══════════════
// Dịch vụ DÙNG CHUNG: tô sáng mọi khớp trong một vùng DOM, đi tới khớp kế/trước, đếm số khớp.
// Consumer đầu tiên là Edge; bất kỳ surface nào có vùng nội dung tĩnh đều dùng lại được.
// Nguyên tắc: KHÔNG đụng DOM gốc vĩnh viễn — bọc `<mark>` khi tìm, gỡ sạch khi đóng.
const FIP_MARK = 'fip-hit';
function fipClear(root) {
  if (!root) return;
  root.querySelectorAll('mark.' + FIP_MARK).forEach(m => {
    const t = document.createTextNode(m.textContent);
    m.replaceWith(t);
  });
  root.normalize();   // gộp lại text node bị tách để lần tìm sau không lệch offset
}
// tô sáng toàn bộ khớp; trả về SỐ khớp. Chỉ đi qua text node ⇒ không phá cấu trúc/handler.
function fipHighlight(root, q, { mcase = false } = {}) {
  fipClear(root);
  const needle = mcase ? q : q.toLowerCase();
  if (!root || !needle) return 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const pt = n.parentElement;
      if (!pt || pt.closest('script,style,input,textarea')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const targets = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) targets.push(n);
  let count = 0;
  for (const node of targets) {
    const hay = mcase ? node.nodeValue : node.nodeValue.toLowerCase();
    let idx = hay.indexOf(needle);
    if (idx < 0) continue;
    const frag = document.createDocumentFragment();
    let rest = node.nodeValue, off = 0, h = hay;
    while (idx >= 0) {
      if (idx > 0) frag.appendChild(document.createTextNode(rest.slice(0, idx)));
      const mk = document.createElement('mark');
      mk.className = FIP_MARK;
      mk.textContent = rest.slice(idx, idx + needle.length);
      frag.appendChild(mk);
      count++;
      rest = rest.slice(idx + needle.length);
      h = mcase ? rest : rest.toLowerCase();
      idx = h.indexOf(needle);
      off++;
      if (off > 500) break;                       // chặn pathological input
    }
    if (rest) frag.appendChild(document.createTextNode(rest));
    node.replaceWith(frag);
  }
  return count;
}
// chọn khớp thứ i (0-based), cuộn tới nơi và đánh dấu 'cur'
function fipFocusHit(root, i) {
  if (!root) return 0;
  const hits = [...root.querySelectorAll('mark.' + FIP_MARK)];
  if (!hits.length) return 0;
  const n = ((i % hits.length) + hits.length) % hits.length;
  hits.forEach((m, k) => m.classList.toggle('cur', k === n));
  hits[n].scrollIntoView({ block: 'center', inline: 'nearest' });
  return n;
}

// ---------------- Windows Terminal ----------------
// ═══ ADR-8: PowerShell interpreter dùng chung (Terminal app + VS Code terminal panel) ═══
