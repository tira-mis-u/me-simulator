// ============================================================
// SEARCH SERVICE (ADR-22) — extracted from desktop.js
// ============================================================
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
