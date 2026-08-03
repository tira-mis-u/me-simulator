// ============================================================
// ARCHIVE (ZIP) SERVICE (ADR-35) — extracted from desktop.js
// ============================================================
// ═══════════════════ ADR-35: ARCHIVE (ZIP) SERVICE ═══════════════════
// Windows 11: Compress to ZIP file / Extract All… / Extract Here.
//
// MÔ HÌNH (ADDITIVE — không đổi schema fs, không đụng ADR-2/6/7 frozen):
//   File .zip là entry fs THẬT: { name, type:'file', zip:[{path,type,content}], mtime }
//   `zip` là field THÊM trên entry — `fsMigrate`/`fsResolve` vốn null-safe nên entry cũ
//   không có field này vẫn hợp lệ (đúng pattern migration của ADR-26).
//
// KHÔNG FAKE: nội dung file được COPY THẬT vào archive (store-only, không thuật toán nén),
// size hiển thị tính từ nội dung thật. Extract dựng lại đúng cây thư mục đã lưu.
// Mọi thao tác đi qua store.set + withDir (một đường ghi fs duy nhất) và có Undo (ADR-32).
const ZIP_RE = /\.zip$/i;
// size THẬT của một entry: .zip tính từ nội dung đã lưu trong archive, file thường từ content.
// Dùng chung cho Explorer list/tiles/Properties — không nơi nào tự bịa số.
function entrySizeOf(f) {
  if (!f || f.type === 'folder') return 0;
  if (ZIP_RE.test(f.name) && Array.isArray(f.zip)) return zipSizeOf(f.zip);
  // file tải về mang size THẬT của lần tải; content chỉ là phần mô tả đọc được
  if (typeof f.size === 'number' && f.size > (f.content || '').length) return f.size;
  return (f.content || '').length;
}
// Cột Size của Explorer: Windows dùng KB cho file nhỏ, lên MB/GB khi file lớn —
// KHÔNG quy hết về KB (file 3,5 MB từng hiện "3418 KB", lệch với Downloads panel).
function expSizeTxt(bytes) {
  return bytes >= 1048576 ? fmtBytes(bytes) : Math.max(1, Math.ceil(bytes / 1024)) + ' KB';
}
// Làm phẳng một entry (file hoặc folder) thành danh sách path tương đối — cây con đi theo
function zipFlatten(entry, prefix = '') {
  const out = [];
  const walk = (f, base) => {
    const path = base ? base + '/' + f.name : f.name;
    if (f.type === 'folder') {
      out.push({ path, type: 'folder' });
      for (const c of (f.children || [])) walk(c, path);
    } else {
      out.push({ path, type: 'file', content: String(f.content ?? '') });
    }
  };
  walk(entry, prefix);
  return out;
}
function zipSizeOf(entries) {
  return (entries || []).reduce((n, e) => n + (e.type === 'file' ? (e.content || '').length : 0), 0);
}
// tên duy nhất trong thư mục (Windows: "name (2).zip")
function zipUniqueName(children, base, ext) {
  let n = base + ext, i = 2;
  while (children.some(x => x.name === n)) n = `${base} (${i++})${ext}`;
  return n;
}
// ── COMPRESS: nén danh sách entry (đã nằm trong dir) thành 1 file .zip cùng thư mục ──
function zipCompress(dir, names) {
  const s = store.get();
  const list = fsList(s.fs, dir).filter(f => names.includes(f.name) && !f.virtual && !f.sys);
  if (!list.length) return null;
  const entries = [];
  for (const f of list) entries.push(...zipFlatten(f));
  // Windows: 1 mục → tên mục đó; nhiều mục → tên mục ĐẦU trong selection
  const baseSrc = list[0].name;
  const base = list[0].type === 'folder' ? baseSrc : baseSrc.replace(/\.[^.]+$/, '');
  let made = '';
  store.set(st => withDir(st, dir, ch => {
    made = zipUniqueName(ch, base, '.zip');
    ch.push({ name: made, type: 'file', content: '', zip: entries, mtime: clockNow() });
  }));
  if (made) {
    pushUndo({ type: 'new', dir, name: made });     // ADR-32: Undo phủ Compress
    refreshFilesWin();
  }
  return made;
}
// ── EXTRACT: dựng lại cây từ zip vào thư mục đích ──
function zipExtractInto(entries, destDir) {
  const conflicts = [];
  store.set(st => {
    for (const e of (entries || [])) {
      const parts = e.path.split('/');
      const fname = parts.pop();
      // tạo (hoặc đi vào) từng cấp thư mục trung gian
      let cur = destDir;
      for (const seg of parts) {
        withDir(st, cur, ch => {
          if (!ch.some(x => x.name === seg && x.type === 'folder'))
            ch.push({ name: seg, type: 'folder', children: [], mtime: clockNow() });
        });
        cur = cur + '/' + seg;
      }
      withDir(st, cur, ch => {
        const hit = ch.find(x => x.name === fname);
        if (e.type === 'folder') {
          if (!hit) ch.push({ name: fname, type: 'folder', children: [], mtime: clockNow() });
        } else if (hit) {
          conflicts.push(e.path);                       // đã tồn tại → ghi đè (Windows hỏi, xem dialog)
          hit.content = e.content; hit.mtime = clockNow();
        } else {
          ch.push({ name: fname, type: 'file', content: e.content, mtime: clockNow() });
        }
      });
    }
  });
  refreshFilesWin();
  return conflicts;
}
// ── BROWSE: mở .zip = xem nội dung (Windows: "Compressed Folder", chỉ đọc) ──
// Không dựng file explorer thứ hai: dùng chính w11Dialog + danh sách thật từ f.zip.
function zipBrowse(f, dir) {
  const list = (f.zip || []).slice().sort((a, b) =>
    (a.type === b.type ? 0 : a.type === 'folder' ? -1 : 1) || a.path.localeCompare(b.path));
  const rows = list.length ? list.map(e => `
    <div class="zipb-row">
      <span class="zipb-nm">${e.type === 'folder' ? fc('folder', 15) : ffile(e.path, 15)}
        <span>${esc(e.path)}</span></span>
      <span class="zipb-sz">${e.type === 'folder' ? '' : Math.max(1, Math.ceil((e.content || '').length / 1024)) + ' KB'}</span>
    </div>`).join('') : '<div class="zipb-empty">This archive is empty.</div>';
  w11Dialog({
    title: f.name, icon: 'zip',
    body: `<div class="zipb-head"><span>Name</span><span>Size</span></div>
           <div class="zipb-list">${rows}</div>
           <p style="font-size:11.5px;color:#7c8794;margin:8px 0 0">${list.length} item${list.length === 1 ? '' : 's'} — read-only. Use Extract All to edit.</p>`,
    buttons: [{ label: 'Extract All\u2026', primary: true, value: 'extract' }, { label: 'Close', value: null }],
  }).then(res => { if (res && res.value === 'extract') zipExtractAllDialog(f, dir); });
}
// ── UI: Extract All… (Windows có dialog chọn đích + checkbox "Show extracted files") ──
async function zipExtractAllDialog(f, dir) {
  const suggested = fsDisplayPath(dir) + '\\' + f.name.replace(ZIP_RE, '');
  const res = await w11Dialog({
    title: 'Extract Compressed (Zipped) Folders', icon: 'zip',
    body: '<p style="font-size:12px;margin:0 0 8px">Files will be extracted to this folder:</p>',
    input: { value: suggested },
    buttons: [{ label: 'Extract', primary: true, value: 'ok' }, { label: 'Cancel', value: null }],
  });
  if (!res || res.value !== 'ok') return;
  // đích: đường dẫn người dùng gõ (dạng Windows) → canon nội bộ
  const target = fsCanon(String(res.input || suggested).replace(/\\/g, '/'));
  const parent = target.includes('/') ? target.slice(0, target.lastIndexOf('/')) : null;
  const leaf = target.includes('/') ? target.slice(target.lastIndexOf('/') + 1) : target;
  if (!parent || !fsResolve(store.get().fs, parent)) {
    await w11Dialog({ title: 'Extract Compressed (Zipped) Folders', icon: 'warning',
      body: `The path <b>${esc(String(res.input))}</b> is not valid.`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  if (!fsWritable(parent)) {
    await w11Dialog({ title: 'Extract Compressed (Zipped) Folders', icon: 'warning',
      body: 'Destination folder is read-only.', buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  store.set(st => withDir(st, parent, ch => {
    if (!ch.some(x => x.name === leaf && x.type === 'folder'))
      ch.push({ name: leaf, type: 'folder', children: [], mtime: clockNow() });
  }));
  zipExtractInto(f.zip, parent + '/' + leaf);
  pushUndo({ type: 'new', dir: parent, name: leaf });   // ADR-32: Undo gỡ thư mục vừa giải nén
  navTo(parent + '/' + leaf); launch('files'); refreshFilesWin();
}

// ADR-7: Shortcut wizard trong Explorer (KHÔNG đụng Desktop Shell frozen — helper riêng,
// cùng format entry {shortcut:true,target} với ADR-1v2)
async function createShortcutInto(dir) {
  const res = await w11Dialog({ title: 'Create Shortcut', icon: 'link',
    body: 'Type the location of the item:',
    input: { value: 'C:\\Users\\user\\Documents\\notes.txt' },
    buttons: [{ label: 'Create', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
  if (res.value !== 'ok') return;
  const canon = fsCanon(res.input);
  const parent = canon.includes('/') ? canon.slice(0, canon.lastIndexOf('/')) : null;
  const fname = canon.includes('/') ? canon.slice(canon.lastIndexOf('/') + 1) : canon;
  const exists = parent ? fsList(store.get().fs, parent).some(x => x.name === fname)
    : !!fsResolve(store.get().fs, canon);
  if (!exists) {
    await w11Dialog({ title: 'Create Shortcut', icon: 'link',
      body: `The file <b>${esc(res.input)}</b> cannot be found.`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
    return;
  }
  store.set(st => withDir(st, dir, ch => {
    let n = fname.replace(/\.[^.]+$/, '') + ' - Shortcut', i = 2;
    while (ch.some(x => x.name === n)) n = fname.replace(/\.[^.]+$/, '') + ' - Shortcut (' + (i++) + ')';
    ch.push({ name: n, type: 'file', shortcut: true, target: canon, content: '', mtime: Date.now() });
  }));
  refreshFilesWin();
}
// tạo file/folder mới → vào thẳng inline rename (Explorer behavior)
function newEntry(dir, type) {
  audio.click();
  let made = '';
  store.set(st => withDir(st, dir, ch => {
    const base = type === 'folder' ? 'New folder' : 'New Text Document';
    const ext = type === 'folder' ? '' : '.txt';
    let n = base + ext, i = 2;
    while (ch.some(x => x.name === n)) n = `${base} (${i++})${ext}`;
    ch.push(type === 'folder'
      ? { name: n, type: 'folder', children: [], mtime: Date.now() }
      : { name: n, type: 'file', content: '', mtime: Date.now() });
    renaming = n; made = n;
  }));
  if (made) pushUndo({ type: 'new', dir, name: made });   // ADR-7: Undo phủ New
  refreshFilesWin();
}
function pasteClipboard(dir) {
  if (!clipboard || !clipboard.files?.length) return;
  if (!fsWritable(dir)) return;                    // ADR-2 writable-gate
  // ADR-20: Cut từ Recycle Bin + Paste = restore tới đích (Windows cut-restore)
  if (clipboard.cut && clipboard.fromDir === 'Trash') {
    const ids = clipboard.files.map(f => f.rbId).filter(Boolean);
    clipboard = null;
    rbRestore(ids, dir);
    return;
  }
  audio.click();
  const pasted = [];                               // ADR-7: tên thật đã paste (cho Undo)
  const wasCut = clipboard.cut, fromDir0 = clipboard.fromDir,
    srcNames = clipboard.files.map(f => f.name);
  store.set(st => {
    for (const file of clipboard.files) {
      withDir(st, dir, ch => {
        let name = file.name;
        if (ch.some(x => x.name === name) && !clipboard.cut) {
          const dot = name.lastIndexOf('.');
          let cand = dot > 0 ? name.slice(0, dot) + ' - Copy' + name.slice(dot) : name + ' - Copy';
          let i = 2;
          while (ch.some(x => x.name === cand)) {
            cand = dot > 0 ? `${name.slice(0, dot)} - Copy (${i})${name.slice(dot)}` : `${name} - Copy (${i})`;
            i++;
          }
          name = cand;
        }
        const cp = { ...structuredClone(file), name, mtime: Date.now() };
        delete cp.__dir;                       // ADR-7: metadata search không vào cây fs
        ch.push(cp);
        pasted.push(name);
      });
      if (clipboard.cut)
        withDir(st, file.__dir || clipboard.fromDir, ch => {
          const i = ch.findIndex(x => x.name === file.name);
          if (i >= 0) ch.splice(i, 1);
        });
    }
  });
  if (wasCut) { pushUndo({ type: 'move', names: srcNames, fromDir: fromDir0, toDir: dir }); clipboard = null; }  // cut = một lần (Windows)
  else pushUndo({ type: 'paste', dir, names: pasted });   // ADR-7: Undo Copy
}
function refreshFilesWin() {
  const w = windows.get(winOfApp('files'));
  if (w && !w.minimized) renderAppBody('files', w.el.querySelector('.app-body'));
}
// ═══ P2: move/copy qua drag-drop — mutate cây fs thật, chống thả vào chính mình ═══
// PASS3: COLLISION → dialog "Replace or keep both" như Windows thật (async)
async function fsDropMove({ names, fromDir }, toDir, copy) {
  if (fromDir === toDir) return;
  // ADR-20: kéo từ bin ra = restore tới đích (names = rbIds); kéo vào bin = recycle
  if (fromDir === 'Trash') { rbRestore(names, toDir); return; }
  if (fsCanon(toDir) === 'Trash') { rbDelete(names.map(n => ({ name: n, dir: fromDir }))); return; }
  for (const n of names) if ((toDir + '/').startsWith(fromDir + '/' + n + '/')) return;
  // kiểm tra trùng tên TRƯỚC — nếu có → hỏi 1 lần cho cả batch (Windows behavior)
  const dstList = fsList(store.get().fs, toDir);
  const collisions = names.filter(n => dstList.some(x => x.name === n));
  let mode = 'keepboth';
  if (collisions.length) {
    mode = await w11Dialog({
      title: `${collisions.length === 1 ? '1 item' : collisions.length + ' items'} with the same name`,
      icon: 'copy',
      body: `The destination already has ${collisions.length === 1
          ? `a file named "<b>${esc(collisions[0])}</b>"` : `<b>${collisions.length}</b> files with the same names`}.
        <div class="conflict-opt" data-pick="replace">${fi('refresh', 15)} <b>Replace the file${collisions.length > 1 ? 's' : ''} in the destination</b></div>
        <div class="conflict-opt" data-pick="skip">${fi('close', 15)} <b>Skip ${collisions.length > 1 ? 'these files' : 'this file'}</b></div>
        <div class="conflict-opt" data-pick="keepboth">${fi('copy', 15)} <b>Let me keep both</b></div>`,
      buttons: [{ label: 'Cancel', value: 'cancel' }],
    });
    if (mode === undefined || mode === 'cancel') return;
  }
  audio.click();
  store.set(st => {
    const src = fsResolve(st.fs, fromDir), dst = fsResolve(st.fs, toDir);
    if (!src || !dst) return;
    for (const n of names) {
      const i = src.children.findIndex(x => x.name === n);
      if (i < 0) continue;
      const collides = dst.children.some(x => x.name === n);
      if (collides && mode === 'skip') continue;
      const item = copy ? structuredClone(src.children[i]) : src.children.splice(i, 1)[0];
      let name = item.name;
      if (collides && mode === 'replace') {
        const j = dst.children.findIndex(x => x.name === n);
        dst.children.splice(j, 1);          // ghi đè: xóa bản đích
      } else if (collides) {                 // keepboth → " - Copy (n)"
        const dot = name.lastIndexOf('.');
        let cand = dot > 0 ? name.slice(0, dot) + ' - Copy' + name.slice(dot) : name + ' - Copy';
        let k = 2;
        while (dst.children.some(x => x.name === cand))
          cand = dot > 0 ? `${name.slice(0, dot)} - Copy (${k})${name.slice(dot)}` : `${name} - Copy (${k})`, k++;
        name = cand;
      }
      dst.children.push({ ...item, name, mtime: Date.now() });
    }
  });
  if (!copy) pushUndo({ type: 'move', names, fromDir, toDir });
  filesSelSet = new Set(); filesSel = null;
  refreshFilesWin(); renderShell();
}

function fileMTime(f) { return f.mtime || CLOCK_EPOCH_FALLBACK; }   // ADR-30
function fmtMTime(f) { return clockFormat(fileMTime(f), 'datetime'); }   // ADR-30
function sortedItems(items) {
  const dirMul = filesSort.asc ? 1 : -1;
  const key = filesSort.by;
  return [...items].sort((a, b) => {
    // Explorer: folder LUÔN trên file (bất kể chiều sort)
    if ((a.type === 'folder') !== (b.type === 'folder')) return a.type === 'folder' ? -1 : 1;
    let r = 0;
    if (key === 'name') r = a.name.localeCompare(b.name, undefined, { numeric: true });
    else if (key === 'size') r = ((a.content || '').length) - ((b.content || '').length);
    else if (key === 'date') r = fileMTime(a) - fileMTime(b);
    else if (key === 'origin') r = (a.origin || '').localeCompare(b.origin || '');   // ADR-20
    else if (key === 'deleted') r = (a.delTime || 0) - (b.delTime || 0);             // ADR-20
    else if (key === 'type') r = (a.name.split('.').pop() || '').localeCompare(b.name.split('.').pop() || '');
    return r * dirMul;
  });
}
function entryTypeName(f) {
  if (f.type === 'folder') return 'File folder';
  if (f.system) return 'System folder';   // This PC / Recycle Bin
  if (f.shortcut) return 'Shortcut';
  return fileAssoc(f.name).typeName;   // ADR-7: registry duy nhất
}
// ═══ ICON CỦA MỘT ENTRY — dùng CHUNG cho màn hình nền và Explorer ═══
// Shortcut hiện icon của ĐÍCH (app → icon app, thư mục → icon thư mục), đúng Windows.
function deskIconArt(f, size) {
  if (f.shortcut && typeof f.target === 'string') {
    if (f.target.startsWith('app:')) {
      const aid = f.target.slice(4);
      if (APPS[aid]) return appIcon(aid, size, 'big');
    } else {
      const t = fsCanon(f.target);
      if (t === 'This PC') return fc('thispc', size, 'big');
      if (t === 'Trash') return fc(fsList(store.get().fs, 'Trash').length ? 'recycleFull' : 'recycleEmpty', size, 'big');
      const node = fsResolve(store.get().fs, t);
      if (node && (node.type === 'folder' || node.children)) return fc('folder', size, 'big');
    }
    return fc('fileTxt', size, 'big');
  }
  return f.type === 'folder' ? fc('folder', size, 'big') : ffile(f.name, size);
}
const deskIconLabel = (f) => f.name.replace(/\.lnk$/i, '');
// This PC / Recycle Bin (system:true) không xoá / đổi tên được — đúng Windows.
function deskIsSystem(name) {
  const f = fsList(store.get().fs, 'Desktop').find(x => x.name === name);
  return !!(f && f.system);
}
function deskDeletable(iconId) {
  return iconId.startsWith('file:') && !deskIsSystem(iconId.slice(5));
}
// Overlay mũi tên nằm TRONG khung icon (góc dưới-trái) — .ico-wrap co đúng bằng icon
// nên overlay không bao giờ đè lên chữ. Desktop và Explorer dùng chung một hàm.
function shortcutIcoHtml(f, base) {
  // Windows KHÔNG vẽ mũi tên trên This PC / Recycle Bin (chúng là system folder, không phải .lnk)
  return (f.shortcut && !f.system)
    ? `<span class="ico-wrap">${base}<span class="sc-overlay" title="Shortcut">${fi('scArrow', 11)}</span></span>`
    : `<span class="ico-wrap">${base}</span>`;
}
// ═══ PASS3 P1: GROUP BY — bucket như Explorer thật ═══
function groupKeyOf(f, mode) {
  if (mode === 'date') {
    const t = fileMTime(f);
    const now = new Date();
    const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const today = startOfDay(now);
    const dow = (now.getDay() + 6) % 7;                 // Mon=0
    const weekStart = today - dow * 86400000;
    if (t >= today) return 'Today';
    if (t >= today - 86400000) return 'Yesterday';
    if (t >= weekStart) return 'Earlier this week';
    if (t >= weekStart - 7 * 86400000) return 'Last week';
    return 'A long time ago';
  }
  if (mode === 'name') {
    const c = (f.name[0] || '#').toUpperCase();
    return /[A-Z]/.test(c) ? c : /[0-9]/.test(c) ? '0-9' : '#';
  }
  if (mode === 'type') return entryTypeName(f);
  if (mode === 'size') {
    if (f.type === 'folder') return 'Folders';
    const kb = (f.content || '').length / 1024;
    if (kb < 16) return 'Small (0 - 16 KB)';
    if (kb < 1024) return 'Medium (16 KB - 1 MB)';
    return 'Large (1 - 128 MB)';
  }
  return '';
}
// thứ tự bucket cố định (Explorer): date mới→cũ, size lớn nhóm sau
const GROUP_ORDER = {
  date: ['Today', 'Yesterday', 'Earlier this week', 'Last week', 'A long time ago'],
  size: ['Folders', 'Small (0 - 16 KB)', 'Medium (16 KB - 1 MB)', 'Large (1 - 128 MB)'],
};
function groupedItems(items, mode) {
  // trả [ [groupLabel, items[]] ] — items đã sort sẵn
  const map = new Map();
  for (const f of items) {
    const k = groupKeyOf(f, mode);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(f);
  }
  const keys = [...map.keys()];
  const order = GROUP_ORDER[mode];
  keys.sort((a, b) => order ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b));
  return keys.map(k => [k, map.get(k)]);
}
