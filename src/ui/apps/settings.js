// ============================================================
// SETTINGS APP (ADR-12) + Clock/Time + Accessibility — extracted from taskbar section
// ============================================================
// ═══ ADR-12: SETTINGS REGISTRY — source of truth duy nhất cho sidebar +
// "Find a setting" + shell Search (shell Search đã đọc mảng này — chỉ thêm data) ═══
const SETTINGS_PAGES = [
  { id: 'system', icon: 'display', label: 'System', sub: 'Display, notifications, night light', keywords: ['night light', 'notifications', 'display', 'device'] },
  { id: 'sound', icon: 'volume', label: 'Sound', sub: 'Volume, output device', keywords: ['volume', 'audio', 'speaker', 'mute'] },
  { id: 'network', icon: 'wifi', label: 'Network & internet', sub: 'Ethernet, Wi-Fi status', keywords: ['wifi', 'ethernet', 'ip', 'internet'] },
  { id: 'personal', icon: 'personalize', label: 'Personalization', sub: 'Background, colors, themes', keywords: ['wallpaper', 'accent', 'background', 'transparency', 'color'] },
  { id: 'apps', icon: 'view', label: 'Apps', sub: 'Installed apps, default apps', keywords: ['installed', 'default apps', 'uninstall'] },
  { id: 'accounts', icon: 'user', label: 'Accounts', sub: 'Your info, sign-in', keywords: ['user', 'account', 'name'] },
  { id: 'storage', icon: 'drive', label: 'Storage', sub: 'Disk usage by folder, temporary files',
    keywords: ['storage', 'disk', 'space', 'free space', 'drive', 'cleanup', 'temporary', 'size'] },
  { id: 'about', icon: 'info', label: 'About', sub: 'Device name, Windows specs', keywords: ['version', 'rename pc', 'specs', 'build'] },
  // ADR-37: thêm DATA vào registry (ADR-12 thiết kế để đọc) — Search/sidebar tự có, không sửa logic
  { id: 'printers', icon: 'file', label: 'Printers & scanners', sub: 'Printers, print queue, defaults',
    keywords: ['printer', 'print', 'scanner', 'queue', 'spooler', 'pdf', 'default printer'] },
  // ADR-58: mặt điều khiển cho ADR-30 (Clock & Time Service) — service đã có sẵn, trước đây
  // KHÔNG có UI nào đổi được format24/locale/timezone (đo được: 'clockState' chưa từng ghi).
  // ADR-59: Accessibility — mục thứ 10 của Settings (Win11 có "Accessibility")
  { id: 'access', icon: 'user', label: 'Accessibility', sub: 'Text size, contrast, pointer, motion',
    keywords: ['accessibility', 'ease of access', 'text size', 'larger text', 'contrast',
      'high contrast', 'pointer', 'cursor', 'mouse pointer', 'focus', 'motion', 'animation'] },
  { id: 'time', icon: 'clock', label: 'Time & language', sub: 'Date, time, time zone, region format',
    keywords: ['time', 'date', 'clock', 'timezone', 'time zone', '24-hour', '24 hour', 'region',
      'locale', 'language', 'format', 'calendar', 'am pm'] },
];
// ═══════════════ ADR-58: TIME & LANGUAGE (mặt UI của ADR-30) ═══════════════
// ADR-30 là SOURCE OF TRUTH duy nhất; trang này CHỈ đọc clockGet() và ghi clockSet().
// Không có state riêng, không có formatter thứ hai — mọi surface thời gian tự cập nhật
// qua clockNotify() sẵn có.
const TZ_LIST = [
  { id: 'local', label: 'Local system time', off: null },
  { id: 'UTC-08:00', label: '(UTC-08:00) Pacific Time (US & Canada)', off: -480 },
  { id: 'UTC-05:00', label: '(UTC-05:00) Eastern Time (US & Canada)', off: -300 },
  { id: 'UTC+00:00', label: '(UTC+00:00) Coordinated Universal Time', off: 0 },
  { id: 'UTC+01:00', label: '(UTC+01:00) Amsterdam, Berlin, Paris', off: 60 },
  { id: 'UTC+07:00', label: '(UTC+07:00) Bangkok, Hanoi, Jakarta', off: 420 },
  { id: 'UTC+09:00', label: '(UTC+09:00) Osaka, Sapporo, Tokyo', off: 540 },
];
const LOCALE_LIST = [
  { id: '', label: 'System default' },
  { id: 'en-US', label: 'English (United States)' },
  { id: 'en-GB', label: 'English (United Kingdom)' },
  { id: 'vi-VN', label: 'Tiếng Việt (Việt Nam)' },
  { id: 'de-DE', label: 'Deutsch (Deutschland)' },
  { id: 'ja-JP', label: '日本語 (日本)' },
];
function tzOffsetOf(id) {
  const e = TZ_LIST.find(x => x.id === id);
  return e && e.off !== null ? e.off : null;
}
// ═══════════════ ADR-59: ACCESSIBILITY SERVICE ═══════════════
// Cùng khuôn với ADR-12 `applySettingsToggles`: state persist MỘT khoá + MỘT effect provider
// bật/tắt class trên #screenEl. Không app nào tự vẽ lại — CSS lo phần hiển thị.
// textScale dùng cơ chế ĐO ĐƯỢC ở pre-check (biến CSS `--tscale`), KHÔNG dùng `zoom`
// (phá hình học màn hình) và KHÔNG dựa vào font-size gốc (238 chỗ px tuyệt đối bỏ qua nó).
const A11Y_DEFAULTS = { textScale: 100, highContrast: false, bigCursor: false, focusRing: false, reduceMotion: false };
let a11yState = null;
function a11yHydrate() {
  if (a11yState) return;
  const raw = uiGet('a11yState', null);
  a11yState = { ...A11Y_DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
}
function a11yGet() { a11yHydrate(); return { ...a11yState }; }
function a11ySet(patch) {
  a11yHydrate();
  a11yState = { ...a11yState, ...patch };
  uiSet('a11yState', a11yState);
  a11yApply();
}
// Độ sáng màn hình — lọc CSS trên #screenEl (không đụng canvas 3D bên ngoài khung máy).
function applyScreenBrightness() {
  const scr = document.getElementById('screenEl');
  if (!scr) return;
  const b = Math.max(30, Math.min(100, uiGet('screenBrightness', 100)));
  scr.style.setProperty('--scr-bright', String(b / 100));
  scr.classList.toggle('dimmed', b < 100);
}
function a11yApply() {
  a11yHydrate();
  const scr = document.getElementById('screenEl');
  if (!scr) return;
  const sc = Math.max(100, Math.min(200, a11yState.textScale || 100)) / 100;
  scr.style.setProperty('--tscale', String(sc));
  scr.classList.toggle('a11y-text', sc !== 1);
  scr.classList.toggle('a11y-hc', a11yState.highContrast === true);
  scr.classList.toggle('a11y-cursor', a11yState.bigCursor === true);
  scr.classList.toggle('a11y-focus', a11yState.focusRing === true);
  // reduce motion tái dùng ĐÚNG class sẵn có của ADR-12 (không thêm cơ chế thứ hai)
  if (a11yState.reduceMotion === true) scr.classList.add('no-animations');
  else {
    const tg = uiGet('settingsToggles', null);
    if (!tg || tg.animations !== false) scr.classList.remove('no-animations');
  }
}
// ═══════════════ ADR-22: SEARCH SERVICE ═══════════════
// Provider registry + ranking engine — SOURCE OF TRUTH duy nhất cho mọi search surface
// (taskbar/Start→search qua searchQuery; Settings Find qua searchSettingsPages;
// Explorer folder-search qua searchFsWalk). Provider chỉ ĐỌC registry nguồn.
// ── ranking engine duy nhất: exact 100 · prefix 80 · word-start 60 · substring 40 (q≥2)
function searchScore(q, text) {
  if (!text) return 0;
  const t = String(text).toLowerCase();
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.split(/[\s._\-()]+/).some((w, i) => i > 0 && w.startsWith(q))) return 60;
  if (q.length >= 2 && t.includes(q)) return 40;
  return 0;
}
// ── CỬA DUYỆT CÂY DUY NHẤT (taskbar file/folder provider + Explorer search dùng chung)
// test(f, dir) → truthy = nhận; trả [{...f, __dir}] theo thứ tự duyệt; skip virtual/sys.
function searchFsWalk(roots, test, { maxDepth = 6, limit = 200 } = {}) {
  const s = store.get();
  const acc = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth || acc.length >= limit) return;
    for (const f of fsList(s.fs, dir)) {
      if (acc.length >= limit) return;
      if (f.virtual || f.sys) continue;
      if (test(f, dir)) acc.push({ ...f, __dir: dir });
      if (f.type === 'folder') walk(dir + '/' + f.name, depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return acc;
}
// ── settings provider (Settings "Find a setting" dùng CÙNG hàm — một bộ luật match)
function searchSettingsPages(q) {
  q = (q || '').toLowerCase().trim();
  if (!q) return [];
  return SETTINGS_PAGES
    .map(sp => ({ sp, sc: Math.max(searchScore(q, sp.label), searchScore(q, sp.sub) * 0.5,
      ...(sp.keywords || []).map(k => searchScore(q, k) * 0.6)) }))
    .filter(x => x.sc > 0)
    .sort((a, b) => b.sc - a.sc)
    .map(x => x.sp);
}
// ═══ ADR-56: CONTENT SEARCH — tìm theo NỘI DUNG file, không chỉ tên ═══
// Một cửa khớp DUY NHẤT cho mọi surface (taskbar Search · Explorer folder-search).
// Chỉ đọc file văn bản; bỏ qua ảnh/nhị phân (dataURL) để không quét chuỗi base64 vô nghĩa.
const CONTENT_MAX_BYTES = 200000;      // không quét file khổng lồ
function contentIsTextFile(f) {
  if (!f || f.type === 'folder' || f.virtual || f.sys) return false;
  const c = f.content;
  if (typeof c !== 'string' || !c) return false;
  if (/^data:/.test(c)) return false;                       // ảnh/PNG dataURL — nhị phân
  if (Array.isArray(f.zip)) return false;                   // archive (ADR-35)
  return c.length <= CONTENT_MAX_BYTES;
}
// trả {line, col, text} của lần khớp ĐẦU TIÊN, hoặc null
function contentFind(f, needle) {
  if (!contentIsTextFile(f) || !needle) return null;
  const hay = f.content.toLowerCase(), q = needle.toLowerCase();
  const at = hay.indexOf(q);
  if (at < 0) return null;
  const before = f.content.slice(0, at);
  const line = before.split('\n').length;
  const lineStart = before.lastIndexOf('\n') + 1;
  const raw = f.content.slice(lineStart, f.content.indexOf('\n', at) < 0 ? undefined : f.content.indexOf('\n', at));
  return { line, col: at - lineStart + 1, text: raw.trim().slice(0, 90) };
}
// đếm tổng số lần khớp (Explorer hiển thị, và để xếp hạng)
function contentCount(f, needle) {
  if (!contentIsTextFile(f) || !needle) return 0;
  const hay = f.content.toLowerCase(), q = needle.toLowerCase();
  let n = 0, i = 0;
  while ((i = hay.indexOf(q, i)) >= 0) { n++; i += q.length; }
  return n;
}
// ── query parser: tiền tố Win11 "apps: / settings: / documents: / files: / folders: / web:"
const SEARCH_PREFIXES = { 'apps': 'app', 'app': 'app', 'settings': 'settings',
  'documents': 'file', 'files': 'file', 'folders': 'folder', 'web': 'web',
  'content': 'content', 'text': 'content' };   // ADR-56
function searchParseQ(raw) {
  const m = /^([a-z]+):\s*(.*)$/i.exec(raw.trim());
  if (m && SEARCH_PREFIXES[m[1].toLowerCase()])
    return { kind: SEARCH_PREFIXES[m[1].toLowerCase()], q: m[2].toLowerCase().trim() };
  return { kind: null, q: raw.toLowerCase().trim() };
}
// ── provider registry: mỗi provider ĐỌC nguồn của nó, trả [{score, item}] — không copy dữ liệu
const SEARCH_CAPS = { app: 5, settings: 4, file: 6, folder: 4, content: 5 };   // ADR-56
const SEARCH_PROVIDERS = {
  app: q => Object.entries(APPS).filter(([id]) => appInstalled(id))
    .map(([id, a]) => ({ sc: Math.max(searchScore(q, a.name), searchScore(q, a.assocName || ''),
      ...(a.keywords || []).map(k => searchScore(q, k) * 0.6)),
      item: { kind: 'app', label: a.name, sub: 'App', appId: id, ico: appIcon(id, 20) } }))
    .filter(x => x.sc > 0),
  settings: q => searchSettingsPages(q)
    .map(sp => ({ sc: Math.max(searchScore(q, sp.label), searchScore(q, sp.sub) * 0.5,
      ...(sp.keywords || []).map(k => searchScore(q, k) * 0.6)),
      item: { kind: 'settings', label: sp.label, sub: 'Settings', page: sp.id, ico: appIcon('settings', 20) } })),
  file: q => searchFsWalk(Object.keys(store.get().fs).filter(r => r !== 'Trash'),
      f => f.type !== 'folder' && (searchScore(q, f.name) > 0 || (q.length >= 3 && (f.content || '').toLowerCase().includes(q))), { limit: 60 })
    .map(f => ({ sc: searchScore(q, f.name) || 25,
      item: { kind: 'file', label: f.name, sub: f.__dir + ' — document', dir: f.__dir, name: f.name, ico: ffile(f.name, 18) } })),
  // ADR-56: tìm theo NỘI DUNG — xếp sau file-by-name, kèm trích đoạn dòng khớp
  content: q => {
    if (!q || q.length < 2) return [];
    const roots = Object.keys(store.get().fs).filter(r => r !== 'Trash');
    const hits = searchFsWalk(roots, f => contentIsTextFile(f) && contentCount(f, q) > 0, { limit: 60 });
    return hits.map(f => {
      const m = contentFind(f, q);
      const n = contentCount(f, q);
      return {
        sc: 55 + Math.min(20, n * 2),          // dưới exact-name (100) nhưng trên substring (40)
        item: { kind: 'file', label: f.name, dir: f.__dir, name: f.name, ico: ffile(f.name, 18),
          sub: `${f.__dir} — line ${m ? m.line : '?'}: ${m ? m.text : ''}`.slice(0, 90) },
      };
    });
  },
  folder: q => {
    const roots = Object.keys(store.get().fs).filter(r => r !== 'Trash');
    const out = roots.filter(r => searchScore(q, r) > 0)
      .map(r => ({ sc: searchScore(q, r),
        item: { kind: 'folder', label: r === 'D:' ? 'Data (D:)' : r, sub: 'This PC — folder', path: r, ico: fc('folder', 20) } }));
    return out.concat(searchFsWalk(roots, f => f.type === 'folder' && searchScore(q, f.name) > 0, { limit: 40 })
      .map(f => ({ sc: searchScore(q, f.name),
        item: { kind: 'folder', label: f.name, sub: f.__dir + ' — folder', path: f.__dir + '/' + f.name, ico: fc('folder', 20) } })));
  },
};
// ── searchQuery: parse → providers → rank → cap per-kind → best-match-first + sections
function searchQuery(raw) {
  const { kind, q } = searchParseQ(raw);
  if (!q && kind !== 'web') return [];
  const scored = [];
  for (const [k, p] of Object.entries(SEARCH_PROVIDERS)) {
    if (kind && k !== kind) continue;
    const rs = p(q).sort((a, b) => b.sc - a.sc).slice(0, SEARCH_CAPS[k]);
    scored.push(...rs);
  }
  scored.sort((a, b) => b.sc - a.sc);
  // ADR-56: file khớp CẢ tên lẫn nội dung ⇒ chỉ giữ bản điểm cao hơn (tên thắng), không nhân đôi
  const seenFile = new Set();
  const deduped = [];
  for (const x of scored) {
    if (x.item.kind === 'file') {
      const key = (x.item.dir || '') + '/' + (x.item.name || x.item.label);
      if (seenFile.has(key)) continue;
      seenFile.add(key);
    }
    deduped.push(x);
  }
  scored.length = 0; scored.push(...deduped);
  const results = [];
  if (scored.length) {
    const best = scored.shift();
    results.push(best.item);   // top-1 = Best match (một mình — Win11)
    const KIND_ORDER = ['app', 'settings', 'file', 'folder'];
    for (const k of KIND_ORDER) results.push(...scored.filter(x => x.item.kind === k).map(x => x.item));
  }
  if (!kind || kind === 'web')
    results.push({ kind: 'web', label: searchQ, sub: 'Search the web', ico: `<span style="color:#36c5f0">${fi('globe', 17)}</span>` });
  return results;
}
// ── collectSearchResults GIỮ TÊN (call-site renderSearch) — ruột qua service
function collectSearchResults(q) {
  if (!q) {
    const out = [];
    for (const rs of uiGet('recentSearches', []).slice(0, 4))
      out.push({ kind: 'recentsearch', label: rs, sub: 'Recent search', ico: `<span style="color:#8fa0b3">${fi('clock', 15)}</span>` });
    // ADR-22: recent files VALIDATE tồn tại (stale = ẩn, cùng luật Home view Explorer)
    for (const r of uiGet('recentFiles', []).filter(r0 => fsList(store.get().fs, r0.dir).some(x => x.name === r0.name)).slice(0, 4))
      out.push({ kind: 'file', label: r.name, sub: r.dir + ' — recent', dir: r.dir, name: r.name, ico: ffile(r.name, 18) });
    return out;
  }
  return searchQuery(searchQ);   // raw (giữ case cho parser; q đã lowercase chỉ để check rỗng)
}
function execSearchResult(r) {
  const saveRecent = () => {
    if (!searchQ.trim()) return;
    const rs = uiGet('recentSearches', []).filter(x => x !== searchQ.trim());
    rs.unshift(searchQ.trim());
    uiSet('recentSearches', rs.slice(0, 8));
  };
  if (r.kind === 'recentsearch') { searchQ = r.label; searchSelIdx = 0; renderSearch(); return; }
  saveRecent();
  searchOpen = false;
  if (r.kind === 'app') launch(r.appId);
  else if (r.kind === 'settings') settingsGoto(r.page);
  else if (r.kind === 'folder') { navTo(r.path); launch('files'); }
  else if (r.kind === 'file') {
    const f = fsList(store.get().fs, r.dir).find(x => x.name === r.name);
    if (f) openEntry(f, r.dir);
    else renderShell();
  } else if (r.kind === 'web') {
    edgePage = 'google.com/search?q=' + encodeURIComponent(searchQ);
    edgeURL = 'https://www.google.com/search?q=' + encodeURIComponent(searchQ);
    launch('edge');
    const w = windows.get(winOfApp('edge'));
    if (w) renderAppBody('edge', w.el.querySelector('.app-body'));
  }
}
function renderSearch() {
  const q = searchQ.toLowerCase().trim();
  const results = collectSearchResults(q);
  if (searchSelIdx >= results.length) searchSelIdx = Math.max(0, results.length - 1);
  const KIND_LABEL = { app: 'Apps', settings: 'Settings', file: 'Documents', folder: 'Folders', web: 'Web', recentsearch: 'Recent' };
  // nhóm theo kind (giữ thứ tự xuất hiện) — như Search Win11 phân section
  let lastKind = null;
  let html = '';
  results.forEach((r, i) => {
    // ADR-22: top-1 là "Best match" MỘT MÌNH — item 1 luôn mở section mới kể cả cùng kind
    if (r.kind !== lastKind || (i === 1 && q)) {
      html += `<div class="sm-label" style="margin:10px 2px 4px">${i === 0 && q ? 'Best match' : KIND_LABEL[r.kind]}</div>`;
      lastKind = r.kind;
    }
    html += `<button class="sm-recitem srch-item ${i === searchSelIdx ? 'srch-sel' : ''}" style="width:100%" data-ri="${i}">
      ${r.ico}<span>${esc(r.label)}<small>${esc(r.sub)}</small></span></button>`;
  });
  startMenu.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;background:#1e2126;border:1px solid #4cc2ff;
      border-radius:18px;padding:8px 16px">
      <span style="color:#8fa0b3">${fi('search', 15)}</span>
      <input id="realSearch" placeholder="Type here to search" value="${esc(searchQ)}"
        style="flex:1;background:transparent;border:0;outline:0;color:#eef2f7;font-size:13px">
    </div>
    <div style="max-height:320px;overflow:auto" id="srchList">
      ${html || (q ? `<p style="color:#98a3b3;font-size:12px;padding:12px 8px">No results found for '${esc(searchQ.trim())}'</p>`
        : '<p style="color:#98a3b3;font-size:12px;padding:12px 8px">Gõ để tìm apps, files, folders, settings…</p>')}
    </div>`;
  const inp = startMenu.querySelector('#realSearch');
  // ADR-31: focus ĐỒNG BỘ — setTimeout 20ms đua với re-render mỗi lần gõ khiến
  // ký tự bị rơi (đo được: gõ "note" chỉ nhận "n").
  inp.focus(); inp.setSelectionRange(searchQ.length, searchQ.length);
  inp.onkeydown = e => {
    e.stopPropagation();
    // ↑↓ NAVIGATION + Enter mở + Esc đóng (P1)
    if (e.key === 'ArrowDown') { e.preventDefault(); searchSelIdx = Math.min(results.length - 1, searchSelIdx + 1); paintSel(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); searchSelIdx = Math.max(0, searchSelIdx - 1); paintSel(); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (results[searchSelIdx]) execSearchResult(results[searchSelIdx]); if (results[searchSelIdx]?.kind !== 'recentsearch') renderShell(); return; }
    if (e.key === 'Escape') { e.preventDefault(); searchOpen = false; renderShell(); return; }
  };
  const paintSel = () => {
    startMenu.querySelectorAll('.srch-item').forEach((x, i) => x.classList.toggle('srch-sel', i === searchSelIdx));
    startMenu.querySelector('.srch-sel')?.scrollIntoView({ block: 'nearest' });
  };
  inp.oninput = () => { searchQ = inp.value; searchSelIdx = 0; renderSearch(); };
  startMenu.querySelectorAll('.srch-item').forEach(b => b.onclick = () => {
    const r = results[+b.dataset.ri];
    execSearchResult(r);
    if (r.kind !== 'recentsearch') renderShell();
  });
}

let startAllApps = false;   // PASS3 P7: chế độ All apps
let startRecExpanded = false;   // ADR-10: Recommended "More" state — reset mỗi lần mở
// ADR-10: ĐƯỜNG MỞ/ĐÓNG DUY NHẤT của Start — view reset về Pinned khi mở (Win11)
function toggleStartMenu() {
  if (!startOpen) { startAllApps = false; startRecExpanded = false; }
  startOpen = !startOpen; searchOpen = false;
  renderShell();
}
// Ctrl+Esc = mở Start (Windows legacy shortcut).
// ADR-31: qua registry, scope 'shell'. Trước đây đăng ký CAPTURE nên chạy trước
// context menu/modal → mở Start sau lưng menu đang mở (bug 3). Giờ scope thấp hơn
// menu/modal/lock nên bị chặn đúng như Windows; system:true để vẫn chạy trong textbox.
shortcutRegister({
  id: 'shell.startCtrlEsc', scope: 'shell', key: 'Ctrl+Escape', system: true,
  run: () => toggleStartMenu(),
});
// ADR-10: chuyển Start → Search mode (dùng cơ chế sẵn có của shell, như tbSearch onclick)
function startToSearch(q) {
  startOpen = false; searchOpen = true; searchQ = q || ''; searchSelIdx = 0;
  renderShell();
}
function renderStartMenu() {
  // P7: pinned order PERSIST + kéo sắp xếp lại được
  const pinnedOrder = uiGet('startPinned', START_PIN_DEFAULT).filter(id => APPS[id] && appInstalled(id));
  // ADR-10: label = TÊN ĐẦY ĐỦ từ registry (Win11) — CSS ellipsis lo phần tràn
  const pin = (id) => `<button class="sm-app" data-l="${id}" draggable="true" title="${escT(APPS[id].name)}">
    <span class="i">${appIcon(id, 30)}</span><span class="sm-app-nm">${esc(APPS[id].name)}</span></button>`;
  // ═══ ALL APPS — danh sách A-Z có section chữ cái (Win11) ═══
  if (startAllApps) {
    const sorted = Object.entries(APPS).filter(([id]) => appInstalled(id)).sort((a, b) => a[1].name.localeCompare(b[1].name));
    const sections = new Map();
    for (const [id, a] of sorted) {
      const L = a.name[0].toUpperCase();
      if (!sections.has(L)) sections.set(L, []);
      sections.get(L).push([id, a]);
    }
    startMenu.innerHTML = `
      <div style="display:flex;align-items:center;margin-bottom:10px">
        <b style="font-size:13px">All apps</b>
        <button class="sm-back" id="smBack">${fi('chevL', 11)} Back</button>
      </div>
      <div class="sm-alllist">
        ${[...sections.entries()].map(([L, apps]) => `
          <div class="sm-letter">${L}</div>
          ${apps.map(([id, a]) => `
            <button class="sm-allitem" data-l="${id}">${appIcon(id, 22)}<span>${a.name}</span></button>`).join('')}`).join('')}
      </div>
      <div class="sm-footer">
        <div class="sm-user"><div class="av">U</div> user</div>
        <button id="smPower" title="Power">${fi('power', 16)}</button>
      </div>`;
    startMenu.querySelector('#smBack').onclick = () => { startAllApps = false; renderStartMenu(); };
    startMenu.querySelectorAll('[data-l]').forEach(b => {
      b.onclick = () => { startAllApps = false; launch(b.dataset.l); };
      // right-click app trong All apps: Pin/Unpin
      b.oncontextmenu = e => {
        e.preventDefault(); e.stopPropagation();
        const id = b.dataset.l;
        const pinned = pinnedOrder.includes(id);
        showCtxMenu(e.clientX, e.clientY, [
          { icon: 'link', label: pinned ? 'Unpin from Start' : 'Pin to Start', action: () => {
              const next = pinned ? pinnedOrder.filter(x => x !== id) : [...pinnedOrder, id];
              uiSet('startPinned', next); renderStartMenu();
            } },
          { icon: 'link', label: 'Pin to taskbar', action: () => {
              const tp = uiGet('tbPinned', TB_PIN_DEFAULT);
              if (!tp.includes(id)) uiSet('tbPinned', [...tp, id]);
              renderShell();
            } },
          { sep: true },
          { icon: 'delete', label: 'Uninstall', action: () => { startOpen = false; renderShell(); appUninstall(id); } },
        ]);
      };
    });
    wireStartPower();
    wireStartKeyboard();
    return;
  }
  // P7: Recommended = RECENT FILES THẬT (track qua uiState 'recentFiles').
  // Máy mới chưa mở file nào: Windows vẫn liệt kê tài liệu sẵn có trong hồ sơ thay vì
  // để trống một dòng chữ xám — lấy thẳng từ fs, mới nhất trước.
  let recentAll = uiGet('recentFiles', []).filter(r =>
    fsList(store.get().fs, r.dir).some(x => x.type !== 'folder' && x.name === r.name));
  if (!recentAll.length) {
    recentAll = ['Documents', 'Pictures', 'Downloads', 'Desktop']
      .flatMap(d0 => (fsList(store.get().fs, d0) || [])
        .filter(f => f.type !== 'folder' && !f.shortcut)
        .map(f => ({ name: f.name, dir: d0, t: fileMTime(f) })))
      .sort((a, b) => b.t - a.t)
      .slice(0, 10);
  }
  const recent = recentAll.slice(0, startRecExpanded ? 10 : 4);
  const relTime = t => clockRelative(t, 'ago-short');   // ADR-30
  startMenu.innerHTML = `
    <input id="smSearch" placeholder="Search for apps, settings, and documents">
    <div class="sm-label" style="display:flex;align-items:center">Pinned
      <button class="sm-back" id="smAllApps" style="margin-left:auto">All apps ${fi('chevR', 10)}</button></div>
    <div class="sm-grid">${pinnedOrder.filter(id => APPS[id]).map(pin).join('')}</div>
    <div class="sm-label" style="display:flex;align-items:center">Recommended
      ${recentAll.length > 4 ? `<button class="sm-back" id="smRecMore" style="margin-left:auto">${startRecExpanded ? 'Less ' + fi('chevU', 10) : 'More ' + fi('chevR', 10)}</button>` : ''}</div>
    <div class="sm-rec">
      ${recent.length ? recent.map(r => `
        <button class="sm-recitem" data-np="${escT(r.name)}" data-npdir="${escT(r.dir)}">${ffile(r.name, 20)}
          <span>${esc(r.name)}<small>${relTime(r.t)}</small></span></button>`).join('')
      : '<p style="color:#98a3b3;font-size:11.5px;padding:4px 8px">Recently opened files will show up here.</p>'}
    </div>
    <div class="sm-footer">
      <button class="sm-user" id="smUser"><div class="av">U</div> user</button>
      <button id="smPower" title="Power">${fi('power', 16)}</button>
    </div>`;
  // ADR-10: SEARCH ENTRY — click/gõ vào box → chuyển Search mode (cơ chế shell sẵn có)
  const smS = startMenu.querySelector('#smSearch');
  smS.onclick = () => startToSearch('');
  smS.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') { startOpen = false; renderShell(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); startMenu.querySelector('.sm-app')?.focus(); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); startToSearch(e.key); }
  };
  // ADR-10: Recommended More/Less
  const recMore = startMenu.querySelector('#smRecMore');
  if (recMore) recMore.onclick = () => { startRecExpanded = !startRecExpanded; renderStartMenu(); };
  // ADR-10: ACCOUNT MENU (.sm-user hết dead) — chỉ mục THẬT, còn lại disabled có chủ đích
  startMenu.querySelector('#smUser').onclick = e => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    showCtxMenu(r.left, r.top - 8, [
      { icon: 'gear', label: 'Change account settings', action: () => { startOpen = false; launch('settings'); } },
      { icon: 'lock', label: 'Lock', shortcut: 'Win+L', action: () => { startOpen = false; renderShell(); powerLock(); } },   // ADR-29
      { icon: 'user', label: 'Sign out', action: async () => {
          startOpen = false; renderShell();
          const ok = await w11Dialog({ title: 'Sign out', icon: 'power',
            body: 'Signing out closes all your apps. Do you want to continue?',
            buttons: [{ label: 'Sign out', primary: true, value: 'yes' }, { label: 'Cancel', value: 'no' }] });
          if (ok !== 'yes') return;
          [...windows.keys()].forEach(k => closeWin(k));
          setTimeout(() => powerLock(), 260);
        } },
    ]);
  };
  startMenu.querySelector('#smAllApps').onclick = () => { startAllApps = true; renderStartMenu(); };
  startMenu.querySelectorAll('[data-l]').forEach(b => {
    b.onclick = () => launch(b.dataset.l);
    // right-click pinned: Unpin from Start / App settings (Win11)
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const id = b.dataset.l;
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'link', label: 'Unpin from Start', action: () => {
            uiSet('startPinned', pinnedOrder.filter(x => x !== id)); renderStartMenu();
          } },
        { icon: 'gear', label: 'App settings', action: () => { startOpen = false; settingsGoto('apps'); } },
        { sep: true },
        { icon: 'delete', label: 'Uninstall', action: () => appUninstall(id) },
      ]);
    };
    // drag reorder pinned (Win11)
    b.ondragstart = e => e.dataTransfer.setData('text/x-pin', b.dataset.l);
    b.ondragover = e => { if (e.dataTransfer.types.includes('text/x-pin')) { e.preventDefault(); b.classList.add('pin-over'); } };
    b.ondragleave = () => b.classList.remove('pin-over');
    b.ondrop = e => {
      e.preventDefault(); b.classList.remove('pin-over');
      const src = e.dataTransfer.getData('text/x-pin');
      if (!src || src === b.dataset.l) return;
      const order = pinnedOrder.filter(x => x !== src);
      order.splice(order.indexOf(b.dataset.l), 0, src);
      uiSet('startPinned', order);
      renderStartMenu();
    };
  });
  // ADR-9: Recommended đi qua openEntry → ĐÚNG association (ảnh mở Photos, không ép Notepad)
  startMenu.querySelectorAll('[data-np]').forEach(b => {
    const dir = b.dataset.npdir || 'Documents';
    const openIt = () => {
      const f = fsList(store.get().fs, dir).find(x => x.type !== 'folder' && x.name === b.dataset.np);
      if (f) { startOpen = false; renderShell(); openEntry(f, dir); }
    };
    b.onclick = openIt;
    // ADR-10: Recommended CTX MENU (Win11: Open / Open file location / Remove from list)
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'open', label: 'Open', action: openIt },
        { icon: 'folder', label: 'Open file location', action: () => {
            startOpen = false; renderShell(); navTo(dir); launch('files');
          } },
        { sep: true },
        { icon: 'close', label: 'Remove from list', action: () => {
            uiSet('recentFiles', uiGet('recentFiles', []).filter(r => !(r.name === b.dataset.np && r.dir === dir)));
            renderStartMenu();
          } },
      ]);
    };
  });
  wireStartPower();
  wireStartKeyboard();
}
// ═══ ADR-10: KEYBOARD MODEL — roving focus arrows + type-to-search (element-level) ═══
function wireStartKeyboard() {
  startMenu.onkeydown = e => {
    const t = e.target;
    if (t instanceof HTMLInputElement) return;   // search box tự xử lý
    // type-to-search: printable char → Search mode với query = char (Win11)
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault(); e.stopPropagation();
      startToSearch(e.key);
      return;
    }
    if (!e.key.startsWith('Arrow')) return;
    // roving focus: gom các phần tử focusable theo thứ tự DOM
    const items = [...startMenu.querySelectorAll('.sm-app, .sm-allitem, .sm-recitem, .sm-back, #smUser, #smPower, #smSearch, #smBack')]
      .filter(x => x.offsetParent);
    if (!items.length) return;
    e.preventDefault(); e.stopPropagation();
    const cur = items.indexOf(document.activeElement);
    let nx = cur;
    const isPin = document.activeElement?.classList?.contains('sm-app');
    const COLS = 6;   // .sm-grid 6 cột
    if (e.key === 'ArrowRight') nx = cur < 0 ? 0 : Math.min(items.length - 1, cur + 1);
    else if (e.key === 'ArrowLeft') nx = cur < 0 ? 0 : Math.max(0, cur - 1);
    else if (e.key === 'ArrowDown') nx = cur < 0 ? 0 : Math.min(items.length - 1, cur + (isPin ? COLS : 1));
    else if (e.key === 'ArrowUp') nx = cur < 0 ? 0 : Math.max(0, cur - (isPin ? COLS : 1));
    items[nx]?.focus();
  };
}
