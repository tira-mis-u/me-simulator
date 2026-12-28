// ============================================================
// STATE — single source of truth + causal rules
// Objects never talk to each other directly; they read derived
// state from here. This is the causal graph of the room.
// ============================================================

export function initialState() {
  return {
    time: 'day',                    // 'day' | 'night'
    strip:    { on: false },        // power strip feeds PC, Monitor, Lamp
    lamp:     { on: false },        // lamp's own switch
    monitorSwitch: true,            // monitor's own power button
    pc:       { power: 'OFF', sleeping: false },   // ADR-29: sleeping = cờ cạnh power enum (enum nguyên — app.js hint map giữ)
    router:   { on: false },
    ethernet: { plugged: true },
    wifi:     { on: false, ssid: null },   // ADR-27: WLAN adapter của PC (default OFF — causal cũ giữ nguyên)
    window:   { open: false },
    roomDoor: { open: false },
    bathroomDoor: { open: false },
    sittingDoor: { open: false },
    sittingLight: { on: false },
    sittingFan: { on: false },
    sittingCurtains: { closed: false },
    bathPaper: { carried: false, x: null, z: null, spots: [] },
    balconyDoor: { open: false },
    laundryDoor: { open: false },
    ac:       { on: false },        // Mitsubishi AC (own wall circuit)
    fan:      { on: false },        // green ceiling fan
    ledbar:   { on: false },        // LED bar above the bed (ambient)
    ledbar2:  { on: false },        // LED bar above the desk (task light)
    wardrobe: { open: false },
    toybox:   { open: false },
    phone:    { screenOn: false },
    notifications: [],
    // FILESYSTEM CÂY THẬT (P3): entry = {name, type:'file'|'folder', content?, children?, mtime}
    // Path chuẩn: 'Desktop', 'Documents/Sub'… Desktop là folder THẬT (icon desktop đọc từ đây).
    fs: {
      // Desktop mặc định của Windows: chỉ shortcut hệ thống + shortcut người dùng hợp lý.
      // 'shortcut:true' + 'target' → openEntry resolve tới đích thật (không nhân bản dữ liệu).
      // Desktop = NGUỒN DUY NHẤT cho cả icon desktop lẫn Explorer\Desktop.
      // This PC + Recycle Bin là shortcut hệ thống (system:true → không xoá/đổi tên được),
      // nằm THẬT trong fs nên hai bên không thể lệch nhau.
      'Desktop': { type: 'folder', children: [
        { name: 'This PC', type: 'file', shortcut: true, system: true, target: 'This PC', content: '' },
        { name: 'Recycle Bin', type: 'file', shortcut: true, system: true, target: 'Trash', content: '' },
        { name: 'Microsoft Edge', type: 'file', shortcut: true, target: 'app:edge', content: '' },
        { name: 'Documents', type: 'file', shortcut: true, target: 'Documents', content: '' },
      ] },
      'Documents': { type: 'folder', children: [
        { name: 'Custom Office Templates', type: 'folder', children: [] },
        { name: 'notes.txt', type: 'file', content: 'Ghi chú:\n- Bật ổ điện trước khi bật PC.\n- Router tắt thì cả phòng mất mạng.\n- Rút dây Ethernet: chỉ PC mất mạng, điện thoại vẫn có Wi-Fi.' },
        { name: 'Room Setup Guide.pdf', type: 'file', size: 486000, content:
          'Interactive Room — Setup Guide\n\n1. Power\n   The wall socket feeds the power strip. Everything in the room hangs off it:\n   PC, monitor and desk lamp all lose power when the strip is switched off.\n\n2. Network\n   Router -> Ethernet cable -> PC. Unplug the cable and only the PC drops offline;\n   the phone stays connected over Wi-Fi.\n\n3. Waking the machine\n   Press the power button on the tower, then click the monitor to zoom in.\n\n4. Troubleshooting\n   No picture ......... check the monitor power LED\n   No internet ........ check the router and the Ethernet cable\n   Nothing responds ... check the power strip switch first\n' },
        { name: 'project.txt', type: 'file', content: 'PROJECT: Interactive 3D Room\n\nMục tiêu: căn phòng là một hệ thống có trạng thái,\nkhông phải một cảnh 3D tĩnh.\n\nTODO:\n[x] Power dependency\n[x] Network dependency\n[ ] Thêm máy in (ngoài scope MVP)' },
      ] },
      'Downloads': { type: 'folder', children: [] },
      'Music': { type: 'folder', children: [] },
      'Videos': { type: 'folder', children: [
        { name: 'Captures', type: 'folder', children: [] },
      ] },
      'Pictures': { type: 'folder', children: [
        { name: 'Camera Roll', type: 'folder', children: [] },
        { name: 'Saved Pictures', type: 'folder', children: [] },
        { name: 'Screenshots', type: 'folder', children: [] },
        { name: 'window-view.png', type: 'file', size: 2646000, content: '(ảnh chụp khung cảnh ngoài cửa sổ)' },
        { name: 'sunset-beach.jpg', type: 'file', size: 1842000, content: '(hoàng hôn trên biển)' },
        { name: 'mountain-lake.jpg', type: 'file', size: 3145000, content: '(hồ trên núi mùa thu)' },
        { name: 'city-night.png', type: 'file', size: 4508000, content: '(thành phố về đêm)' },
        { name: 'forest-path.jpg', type: 'file', size: 2271000, content: '(lối mòn trong rừng thông)' },
        { name: 'desert-dunes.png', type: 'file', size: 3670000, content: '(đồi cát sa mạc lúc bình minh)' },
      ] },
      'OneDrive': { type: 'folder', children: [
        { name: 'Documents', type: 'folder', children: [] },
        { name: 'Pictures', type: 'folder', children: [] },
      ] },
      'Trash': { type: 'folder', children: [] },
      'D:': { type: 'folder', children: [
        { name: 'Backups', type: 'folder', children: [] },
        { name: 'Media', type: 'folder', children: [] },
        { name: 'Projects', type: 'folder', children: [] },
      ] },
    },
  };
}

// ---------- FS HELPERS (cây thư mục, path 'Documents/Sub/…') ----------
// ═══ ADR-2: VIRTUAL PATH LAYER ═══
// Path chuẩn (canonical): root thật ('Desktop','Documents','Downloads','Pictures','Trash','D:')
// hoặc path ảo ('This PC','C:','C:/Users','C:/Users/user','C:/Program Files','C:/Windows').
// fsCanon là CỬA DUY NHẤT: mọi navigation đi qua đây → 1 tài nguyên = 1 path chuẩn.
const USER_ROOTS = ['Desktop', 'Documents', 'Downloads', 'Music', 'Pictures', 'Videos', 'OneDrive'];
export function fsCanon(path) {
  if (!path) return null;
  let p = String(path).replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
  // 'C:/Users/user/Documents/Sub' → 'Documents/Sub' (path ảo trỏ về root thật)
  const m = p.match(/^[Cc]:\/[Uu]sers\/user\/?(.*)$/);
  if (m) p = m[1] || 'C:/Users/user';
  if (/^this ?pc$/i.test(p)) return 'This PC';
  if (/^home$/i.test(p)) return 'Home';
  if (/^gallery$/i.test(p)) return 'Gallery';
  if (/^recycle ?bin$/i.test(p)) return 'Trash';         // ADR-7: alias hiển thị Windows
  if (/^network$/i.test(p)) return 'Network';            // ADR-7: Network (virtual, rỗng)
  if (/^[Cc]:$/.test(p)) return 'C:';
  if (/^[Cc]:\/[Uu]sers$/.test(p)) return 'C:/Users';
  if (/^[Cc]:\/[Uu]sers\/user$/.test(p)) return 'C:/Users/user';
  if (/^[Cc]:\/[Pp]rogram Files$/.test(p)) return 'C:/Program Files';
  if (/^[Cc]:\/[Pp]rogram Files \(x86\)$/.test(p)) return 'C:/Program Files (x86)';
  if (/^[Cc]:\/[Ww]indows$/.test(p)) return 'C:/Windows';
  if (/^[Cc]:\/[Pp]rogram[Dd]ata$/.test(p)) return 'C:/ProgramData';
  if (/^[Cc]:\/[Uu]sers\/[Pp]ublic$/.test(p)) return 'C:/Users/Public';
  if (/^[Cc]:\/[Rr]ecovery$/.test(p)) return 'C:/Recovery';
  if (/^[Cc]:\/[Ss]ystem [Vv]olume [Ii]nformation$/.test(p)) return 'C:/System Volume Information';
  if (/^[Cc]:\/\$[Rr]ecycle\.[Bb]in$/.test(p)) return 'C:/$Recycle.Bin';
  if (/^[Dd]:$/.test(p)) return 'D:';
  if (/^[Dd]:\//.test(p)) return 'D:' + p.slice(2);   // 'D:/x' → 'D:/x' (root thật 'D:')
  return p;
}

// cây ảo C: — READONLY, không persist (mô phỏng thư mục hệ thống)
const SYS_FILE = (name) => ({ name, type: 'file', content: '', sys: true });
const VIRT_C = {
  'C:/Program Files': { type: 'folder', virtual: true, children: [
    { name: 'Common Files', type: 'folder', virtual: true, children: [] },
    { name: 'Microsoft Edge', type: 'folder', virtual: true, children: [SYS_FILE('msedge.exe')] },
    { name: 'Microsoft Office', type: 'folder', virtual: true, children: [] },
    { name: 'Windows Defender', type: 'folder', virtual: true, children: [SYS_FILE('MpCmdRun.exe')] },
    { name: 'Windows NT', type: 'folder', virtual: true, children: [] },
    { name: 'WindowsApps', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/Program Files (x86)': { type: 'folder', virtual: true, children: [
    { name: 'Common Files', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/Windows': { type: 'folder', virtual: true, children: [
    { name: 'System32', type: 'folder', virtual: true, children: [SYS_FILE('cmd.exe'), SYS_FILE('notepad.exe'), SYS_FILE('explorer.exe')] },
    { name: 'SysWOW64', type: 'folder', virtual: true, children: [] },
    { name: 'Fonts', type: 'folder', virtual: true, children: [] },
    { name: 'Temp', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/Users': { type: 'folder', virtual: true, children: [
    { name: 'user', type: 'folder', virtual: true, children: [] },
    { name: 'Public', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/Users/user': { type: 'folder', virtual: true, children: [
    { name: 'Desktop', type: 'folder', virtual: true, children: [] },
    { name: 'Documents', type: 'folder', virtual: true, children: [] },
    { name: 'Downloads', type: 'folder', virtual: true, children: [] },
    { name: 'Music', type: 'folder', virtual: true, children: [] },
    { name: 'Pictures', type: 'folder', virtual: true, children: [] },
    { name: 'Videos', type: 'folder', virtual: true, children: [] },
    { name: 'OneDrive', type: 'folder', virtual: true, children: [] },
    { name: 'AppData', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/ProgramData': { type: 'folder', virtual: true, children: [] },
  'C:/Users/Public': { type: 'folder', virtual: true, children: [] },
  'C:/Recovery': { type: 'folder', virtual: true, children: [] },
  'C:/$Recycle.Bin': { type: 'folder', virtual: true, children: [] },
  'C:/System Volume Information': { type: 'folder', virtual: true, children: [] },
  'C:': { type: 'folder', virtual: true, children: [
    { name: 'Program Files', type: 'folder', virtual: true, children: [] },
    { name: 'Program Files (x86)', type: 'folder', virtual: true, children: [] },
    { name: 'Windows', type: 'folder', virtual: true, children: [] },
    { name: 'Users', type: 'folder', virtual: true, children: [] },
    { name: 'ProgramData', type: 'folder', virtual: true, children: [] },
    { name: 'Recovery', type: 'folder', virtual: true, children: [] },
    { name: '$Recycle.Bin', type: 'folder', virtual: true, children: [] },
  ] },
  'Network': { type: 'folder', virtual: true, children: [] },
  'This PC': { type: 'folder', virtual: true, children: [
    { name: 'Desktop', type: 'folder', virtual: true, shortcut: true, target: 'Desktop', children: [] },
    { name: 'Documents', type: 'folder', virtual: true, shortcut: true, target: 'Documents', children: [] },
    { name: 'Downloads', type: 'folder', virtual: true, shortcut: true, target: 'Downloads', children: [] },
    { name: 'Music', type: 'folder', virtual: true, shortcut: true, target: 'Music', children: [] },
    { name: 'Pictures', type: 'folder', virtual: true, shortcut: true, target: 'Pictures', children: [] },
    { name: 'Videos', type: 'folder', virtual: true, shortcut: true, target: 'Videos', children: [] },
    { name: 'Local Disk (C:)', type: 'folder', virtual: true, shortcut: true, target: 'C:', children: [] },
    { name: 'Data (D:)', type: 'folder', virtual: true, shortcut: true, target: 'D:', children: [] },
  ] },
};

// fsResolve: lấy node từ state.fs hoặc VIRT_C theo path chuẩn
export function fsResolve(fsObj, path) {
  const cp = fsCanon(path);
  if (!cp) return null;
  // Thử lookup trực tiếp (root)
  if (fsObj[cp]) return fsObj[cp];
  if (VIRT_C[cp]) return VIRT_C[cp];
  // Traverse path: 'Documents/Sub/file'
  const parts = cp.split('/');
  let node = fsObj[parts[0]] || VIRT_C[parts[0]] || VIRT_C['C:'];
  for (let i = 1; i < parts.length; i++) {
    if (!node || !node.children) return null;
    const found = node.children.find(c => c.name === parts[i]);
    if (!found) return null;
    node = found;
  }
  return node || null;
}

// fsRead: đọc nội dung file
export function fsRead(fsObj, path) {
  const node = fsResolve(fsObj, path);
  if (!node || node.type !== 'file') return null;
  return node.content ?? '';
}

export function fsRevision(file) {
  return file?.revision ?? 0;
}

export function fsWriteContent(file, content, mtime = Date.now()) {
  if (file.content === content) return;
  file.content = content;
  file.mtime = mtime;
  file.revision = fsRevision(file) + 1;
}

// fsWrite: ghi nội dung, tạo file nếu chưa có
export function fsWrite(fsObj, path, content) {
  const cp = fsCanon(path);
  if (!cp) return false;
  const parts = cp.split('/');
  if (parts.length === 1) {
    // root entry
    if (!fsObj[cp]) fsObj[cp] = { type: 'file', content: '' };
    fsWriteContent(fsObj[cp], content);
    return true;
  }
  const dirPath = parts.slice(0, -1).join('/');
  const fileName = parts[parts.length - 1];
  const dir = fsResolve(fsObj, dirPath);
  if (!dir || !dir.children) return false;
  let file = dir.children.find(c => c.name === fileName);
  if (!file) {
    file = { name: fileName, type: 'file', content: '' };
    dir.children.push(file);
  }
  fsWriteContent(file, content);
  return true;
}

// fsMkdir: tạo folder
export function fsMkdir(fsObj, path) {
  const cp = fsCanon(path);
  if (!cp) return false;
  const parts = cp.split('/');
  const dirPath = parts.slice(0, -1).join('/');
  const name = parts[parts.length - 1];
  const parent = fsResolve(fsObj, dirPath || parts[0]);
  if (!parent || !parent.children) return false;
  if (parent.children.some(c => c.name === name)) return false;
  parent.children.push({ name, type: 'folder', children: [] });
  return true;
}

// fsDelete: xoá file hoặc folder
export function fsDelete(fsObj, path) {
  const cp = fsCanon(path);
  if (!cp) return false;
  const parts = cp.split('/');
  const dirPath = parts.slice(0, -1).join('/');
  const name = parts[parts.length - 1];
  const dir = fsResolve(fsObj, dirPath || parts[0]);
  if (!dir || !dir.children) return false;
  const idx = dir.children.findIndex(c => c.name === name);
  if (idx === -1) return false;
  dir.children.splice(idx, 1);
  return true;
}

// fsMove: di chuyển file/folder
export function fsMove(fsObj, srcPath, destDirPath, newName) {
  const src = fsCanon(srcPath);
  const destDir = fsCanon(destDirPath);
  if (!src || !destDir) return false;
  const srcParts = src.split('/');
  const srcName = srcParts[srcParts.length - 1];
  const srcDirPath = srcParts.slice(0, -1).join('/');
  const srcDirNode = fsResolve(fsObj, srcDirPath);
  if (!srcDirNode || !srcDirNode.children) return false;
  const srcIdx = srcDirNode.children.findIndex(c => c.name === srcName);
  if (srcIdx === -1) return false;
  const [node] = srcDirNode.children.splice(srcIdx, 1);
  const destDirNode = fsResolve(fsObj, destDir);
  if (!destDirNode || !destDirNode.children) { srcDirNode.children.splice(srcIdx, 0, node); return false; }
  if (newName) node.name = newName;
  destDirNode.children.push(node);
  return true;
}

export function fsCloneEntry(entry) {
  const copy = structuredClone(entry);
  const clearId = item => {
    delete item.documentId;
    delete item.revision;
    item.children?.forEach(clearId);
  };
  clearId(copy);
  return copy;
}

// fsCopyInto: copy node vào thư mục đích
export function fsCopyInto(srcNode, destDirNode) {
  if (!srcNode || !destDirNode || !destDirNode.children) return false;
  destDirNode.children.push(fsCloneEntry(srcNode));
  return true;
}

function transferCopyName(children, name) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let n = 1, candidate = base + ' - Copy' + ext;
  while (children.some(file => file.name === candidate)) candidate = `${base} - Copy (${++n})${ext}`;
  return candidate;
}

// Keep object identities so undo can distinguish a transferred file from a later file with the same name.
export function fsTransfer(fs, entries, toDir, { copy, mode = 'keepboth', conflicts = new Map() }) {
  toDir = fsCanon(toDir);
  const destination = fsResolve(fs, toDir);
  if (!destination?.children || !fsWritable(toDir) || toDir === 'Trash') return [];
  const applied = [];
  for (const { f, dir } of entries) {
    const fromDir = fsCanon(dir);
    const source = fsResolve(fs, fromDir);
    if (!f || f.system || f.virtual || fromDir === 'Trash') continue;
    if (!copy && (!fsWritable(fromDir) || source === destination || !source?.children?.includes(f))) continue;
    const fromPath = fromDir + '/' + f.name;
    if (f.type === 'folder' && (toDir === fromPath || toDir.startsWith(fromPath + '/'))) continue;

    const oldName = f.name;
    const existing = destination.children.find(file => file.name === oldName);
    const confirmed = conflicts.get(oldName);
    const sameConflict = !!existing && confirmed?.file === existing && confirmed.mtime === existing.mtime;
    if (sameConflict && mode === 'skip') continue;
    const replaced = sameConflict && mode === 'replace' && !existing.system && existing.type === 'file' && f.type === 'file'
      ? existing : null;
    const name = existing && !replaced ? transferCopyName(destination.children, oldName) : oldName;
    const file = copy ? fsCloneEntry(f) : source.children.splice(source.children.indexOf(f), 1)[0];
    if (replaced) destination.children.splice(destination.children.indexOf(replaced), 1);
    file.name = name;
    delete file.__dir;
    destination.children.push(file);
    applied.push({ copy, fromDir, toDir, oldName, name, file, replaced, replacedMtime: replaced?.mtime });
  }
  return applied;
}

export function fsReplayTransfer(fs, records, undo) {
  const applied = [];
  for (const entry of undo ? [...records].reverse() : records) {
    const { copy, fromDir, toDir, oldName, name, file, replaced, replacedMtime } = entry;
    const source = fsResolve(fs, fromDir)?.children;
    const destination = fsResolve(fs, toDir)?.children;
    if (!destination || (!copy && !source)) continue;
    if (undo) {
      if (file.name !== name || !destination.includes(file) ||
          (replaced && destination.some(item => item !== file && item.name === replaced.name)) ||
          (!copy && source.some(item => item.name === oldName))) continue;
      destination.splice(destination.indexOf(file), 1);
      if (replaced) destination.push(replaced);
      if (!copy) { file.name = oldName; source.push(file); }
    } else {
      const collision = destination.find(item => item.name === name) || null;
      if (collision !== replaced || destination.includes(file) ||
          (replaced && replaced.mtime !== replacedMtime) ||
          (!copy && (file.name !== oldName || !source.includes(file)))) continue;
      if (!copy) source.splice(source.indexOf(file), 1);
      if (replaced) destination.splice(destination.indexOf(replaced), 1);
      file.name = name;
      destination.push(file);
    }
    applied.push(entry);
  }
  return undo ? applied.reverse() : applied;
}

// fsList: liệt kê children của path
export function fsList(fsObj, path) {
  const n = fsResolve(fsObj, path);
  return n ? (n.children || []) : [];
}

export function fsLocateFile(fs, { dir, name, id }) {
  const here = dir === 'Trash' ? null : fsResolve(fs, dir + '/' + name);
  if (here?.type === 'file' && (!id || here.documentId === id)) return { dir, file: here };
  if (!id) return null;
  const find = (items, folder) => {
    for (const file of items) {
      if (file.type === 'file' && file.documentId === id) return { dir: folder, file };
      if (file.type === 'folder' && file.children?.length) {
        const found = find(file.children, folder + '/' + file.name);
        if (found) return found;
      }
    }
    return null;
  };
  for (const [root, entry] of Object.entries(fs)) {
    if (root === 'Trash' || !entry.children) continue;
    const found = find(entry.children, root);
    if (found) return found;
  }
  return null;
}

// fsParent: path cha (chuỗi Up đúng Windows)
export function fsParent(path) {
  const p = fsCanon(path);
  if (!p || p === 'This PC' || p === 'Home' || p === 'Network') return null;
  if (USER_ROOTS.includes(p)) return 'This PC';
  if (p === 'C:/Users/user') return 'C:/Users';
  if (p === 'C:/Users') return 'C:';
  if (p === 'C:' || p === 'D:' || p === 'Trash') return 'This PC';
  const parts = p.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join('/') : null;
}

// ═══ ADR-7: DISPLAY PATH — CỬA DUY NHẤT path hiển thị kiểu Windows ═══
export function fsDisplayPath(path) {
  const p = fsCanon(path);
  if (!p) return '';
  if (p === 'This PC') return 'This PC';
  if (p === 'Home') return 'Home';
  if (p === 'Gallery') return 'Gallery';
  if (p === 'Network') return 'Network';
  if (p === 'Trash') return 'Recycle Bin';
  if (p === 'C:') return 'C:\\';
  if (p === 'D:') return 'D:\\';
  if (p.startsWith('C:/') || p.startsWith('D:/')) return p.replace(/\//g, '\\');
  // root user (Desktop/Documents/…/OneDrive) → profile path thật
  return 'C:\\Users\\user\\' + p.replace(/\//g, '\\');
}

// fsIsVirtual: path ảo (C:, This PC, Home, Gallery, Network)
const VIRT_C_PREFIXES = Object.keys(VIRT_C);
export function fsIsVirtual(path) {
  const p = fsCanon(path);
  if (!p) return false;
  if (p === 'This PC' || p === 'Home' || p === 'Gallery' || p === 'Network') return true;
  if (p === 'C:' || p === 'C:/Users' || p === 'C:/Users/user') return true;
  if (VIRT_C[p]) return true;
  return VIRT_C_PREFIXES.some(k => p.startsWith(k + '/'));
}

// fsWritable: path cho phép ghi (không phải virtual)
export function fsWritable(path) {
  const p = fsCanon(path);
  if (!p || p === 'This PC' || p === 'Home' || p === 'Gallery' || p === 'Network' || p.startsWith('C:')) return false;
  return true;
}

// ---------- DISK INFO & FORMATTING (ADR-2) ----------
export const DISK_C_GB = 800;
export const DISK_D_GB = 2867;

export function fmtBytes(b) {
  const KB = 1024, MB = KB * 1024, GB = MB * 1024, TB = GB * 1024;
  if (b >= TB) return (b / TB).toFixed(2).replace(/\.?0+$/, '') + ' TB';
  if (b >= GB) return (b / GB).toFixed(b / GB >= 100 ? 0 : 1).replace(/\.0$/, '') + ' GB';
  if (b >= MB) return (b / MB).toFixed(1).replace(/\.0$/, '') + ' MB';
  if (b >= KB) return (b / KB).toFixed(0) + ' KB';
  return b + ' bytes';
}

export function driveInfo(fs, letter) {
  const MB = 1048576, GB = 1024 * MB;
  if (letter === 'C') {
    const userBytes = JSON.stringify({ D: fs.Desktop, o: fs.Documents, w: fs.Downloads, p: fs.Pictures }).length;
    const total = DISK_C_GB * GB;
    const used = 38.6 * GB + userBytes * 4096;
    return { total, used, free: total - used, label: 'Local Disk' };
  }
  const dBytes = JSON.stringify(fs['D:'] || {}).length;
  const total = DISK_D_GB * GB;
  const used = 1.2 * GB + dBytes * 4096;
  return { total, used, free: total - used, label: 'Data' };
}

// fsMigrate: migrate format phẳng cũ → cây
export function fsMigrate(fs) {
  const out = {};
  let changed = false;
  for (const k of Object.keys(fs)) {
    if (Array.isArray(fs[k])) {
      out[k] = { type: 'folder', children: fs[k].map(f => ({ type: 'file', ...f })) };
      changed = true;
    } else out[k] = fs[k];
  }
  if (!out.Desktop) { out.Desktop = { type: 'folder', children: [] }; changed = true; }
  if (!out['D:']) { out['D:'] = { type: 'folder', children: [] }; changed = true; }
  if (!out.OneDrive) { out.OneDrive = { type: 'folder', children: [] }; changed = true; }
  if (!out.Music) { out.Music = { type: 'folder', children: [] }; changed = true; }
  if (!out.Videos) { out.Videos = { type: 'folder', children: [] }; changed = true; }
  const dch = out.Desktop.children;
  for (const [i, sys] of [['This PC', 'This PC'], ['Recycle Bin', 'Trash']].entries()) {
    if (!dch.some(f => f.name === sys[0])) {
      dch.splice(i, 0, { name: sys[0], type: 'file', shortcut: true, system: true, target: sys[1], content: '' });
      changed = true;
    }
  }
  return { fs: out, changed };
}

// ---------- UI STATE PERSISTENCE (key-value, riêng biệt với main state) ----------
let _uiState = {};
let _uiSaveTimer = null;
let _uiLoaded = false;
let _uiDirtyBeforeLoad = false;
const _uiPreLoadWrites = new Set();
const DRAFT_KEYS = ['npSession', 'ideState', 'ptSession', 'phState', 'phDrafts'];
let draftDB;
let draftStamp = 0;
let recoveredDrafts;

// LocalStorage and IndexedDB have separate storage limits.
export async function restoreDraftBackup() {
  try {
    draftDB = await new Promise((resolve, reject) => {
      const request = indexedDB.open('me-sim-drafts', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('recovery');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Draft storage is blocked'));
    });
    recoveredDrafts = await new Promise((resolve, reject) => {
      const request = draftDB.transaction('recovery').objectStore('recovery').get('editors');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch (error) {
    console.warn('[state] draft recovery unavailable:', error);
  }
}

function backupDrafts() {
  const failed = () => globalThis.dispatchEvent?.(new Event('draft-backup-failed'));
  try {
    const editors = Object.fromEntries(DRAFT_KEYS.filter(key => Object.hasOwn(_uiState, key)).map(key => [key, _uiState[key]]));
    if (!Object.keys(editors).length) return;
    const tx = draftDB.transaction('recovery', 'readwrite');
    tx.onabort = failed;
    tx.objectStore('recovery').put({ stamp: draftStamp, editors }, 'editors');
  } catch { failed(); }
}

export function uiGet(key, def) {
  const v = _uiState[key];
  return (v === undefined || v === null) ? def : v;
}

export function uiSet(key, val) {
  _uiState[key] = val;
  if (!_uiLoaded) _uiPreLoadWrites.add(key);
  clearTimeout(_uiSaveTimer);
  _uiSaveTimer = setTimeout(_uiFlush, 400);
}

function _uiFlush() {
  clearTimeout(_uiSaveTimer);
  _uiSaveTimer = null;
  if (!_uiLoaded) { _uiDirtyBeforeLoad = true; return; }
  draftStamp = Math.max(Date.now(), draftStamp + 1);
  try {
    localStorage.setItem(UI_SAVE_KEY, JSON.stringify({ ..._uiState, draftStamp }));
  } catch { backupDrafts(); }
}

// ---------- REACTIVE STORE ----------
let _listeners = new Set();
let _state = initialState();
let _derivedCache = null;
let _persistTimer = null;

function queuePersist() {
  clearTimeout(_persistTimer);
  _persistTimer = setTimeout(persistState, 400);
}

export function fsFileRef(dir, name) {
  dir = fsCanon(dir);
  const located = fsLocateFile(_state.fs, { dir, name });
  if (!located) return { dir, name };
  const { file } = located;
  if (!file.documentId) {
    file.documentId = crypto.getRandomValues(new Uint32Array(4)).join('-');
    queuePersist();
  }
  return { dir, name, id: file.documentId, revision: fsRevision(file) };
}

// Commit before marking an editor clean or notifying other windows.
export function saveDocument(dir, name, content, mtime = Date.now()) {
  const entries = fsResolve(_state.fs, dir)?.children;
  if (!entries || !fsWritable(dir) || dir === 'Trash') return { saved: false };
  const existing = entries.find(entry => entry.name === name);
  if (existing && existing.type !== 'file') return { saved: false };
  const file = existing || { name, type: 'file' };
  const before = { ...file };
  if (!existing) entries.push(file);
  fsWriteContent(file, content, mtime);
  if (!file.documentId) file.documentId = crypto.getRandomValues(new Uint32Array(4)).join('-');
  const result = commitFileChange(() => {
    if (existing) {
      for (const key of ['content', 'mtime', 'revision', 'documentId']) {
        if (Object.hasOwn(before, key)) file[key] = before[key];
        else delete file[key];
      }
    } else entries.pop();
  });
  return result.saved ? { saved: true, file } : result;
}

export function saveNewEntries(dir, entries) {
  const children = fsResolve(_state.fs, dir)?.children;
  if (!children || !fsWritable(dir) || dir === 'Trash' || !entries.length) return { saved: false };
  const used = new Set(children.map(file => file.name));
  for (const entry of entries) {
    if (used.has(entry.name)) return { saved: false };
    used.add(entry.name);
  }
  const start = children.length;
  children.push(...entries);
  return commitFileChange(() => { children.length = start; });
}

export function saveTransfer(entries, dir, options) {
  const records = fsTransfer(_state.fs, entries, dir, options);
  if (!records.length) return { saved: true, records };
  const result = commitFileChange(() => fsReplayTransfer(_state.fs, records, true));
  return result.saved ? { ...result, records } : result;
}

function commitFileChange(rollback) {
  try {
    writeMainState();
  } catch (error) {
    rollback();
    _uiFlush();
    return { saved: false, full: error.name === 'QuotaExceededError' };
  }
  store.set(() => {});
  return { saved: true };
}

function syncPower(state) {
  if (!state.strip.on) state.pc.power = 'OFF';
  if (state.pc.power !== 'ON') state.pc.sleeping = false;
}

export const store = {
  get: () => _state,
  derived: () => {
    if (!_derivedCache) {
      const s = _state;
      const powered = {
        strip:   s.strip.on,
        pc:      s.strip.on,
        monitor: s.strip.on && s.monitorSwitch,
        lamp:    s.strip.on,
      };
      const pcActive = powered.pc && s.pc.power !== 'OFF';
      const pcOn     = powered.pc && s.pc.power === 'ON';
      const monitorLive = powered.monitor;
      // Screen state: DARK | NOSIGNAL | BOOTING | SHUTDOWN | DESKTOP (không trả raw 'ON'/'SHUTTING_DOWN')
      const screen = !monitorLive        ? 'DARK'
        : s.pc.power === 'OFF'           ? 'NOSIGNAL'
        : s.pc.power === 'BOOTING'       ? 'BOOTING'
        : s.pc.power === 'SHUTTING_DOWN' ? 'SHUTDOWN'
        : s.pc.sleeping                  ? 'DARK'
        : 'DESKTOP';
      const lampLit   = powered.lamp && s.lamp.on;
      const wifiLinked = !!(s.wifi && s.wifi.on && s.wifi.ssid);
      const pcOnline  = pcOn && s.router.on && (s.ethernet.plugged || wifiLinked);
      const phoneOnline = s.phone.screenOn && s.router.on;
      _derivedCache = {
        powered,
        pcActive,
        pcOn,
        screen,
        lampLit,
        pcOnline,
        phoneOnline,
        monitorLive: monitorLive && s.pc.power !== 'OFF',
      };
    }
    return _derivedCache;
  },
  set: fn => {
    const stripWasOn = _state.strip.on, pcWasActive = _state.pc.power !== 'OFF', routerWasOn = _state.router.on;
    fn(_state);
    syncPower(_state);
    if (stripWasOn && !_state.strip.on && pcWasActive) {
      _state.notifications.unshift({ icon: '⚡', title: 'Mất điện', body: 'PC bị ngắt nguồn đột ngột.', t: Date.now() });
    }
    if (routerWasOn !== _state.router.on) {
      _state.notifications.unshift({ icon: '📶', title: 'Wi-Fi', t: Date.now(),
        body: _state.router.on ? 'Đã kết nối StudyRoom-5G.' : 'Mất kết nối Wi-Fi.' });
    }
    if (_state.notifications.length > 6) _state.notifications.length = 6;
    _derivedCache = null;
    // Auto-persist trên mỗi mutation (debounce 400ms)
    queuePersist();
    // Isolated subscriber notification — một subscriber lỗi không kéo sập cái khác
    for (const cb of [..._listeners]) {
      try { cb(_state); } catch (e) { console.error('[store] subscriber failed (isolated):', e); }
    }
    if (stripWasOn && !_state.strip.on && pcWasActive) persistState();
  },
  subscribe: fn => {
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  },
  reset: () => {
    _state = { ...initialState(), fs: _state.fs };
    _derivedCache = null;
    clearTimeout(_persistTimer);
    persistState();
    _listeners.forEach(cb => cb(_state));
  },
};

// ---------- PERSISTENCE ----------
const SAVE_KEY = 'me-sim-state-v1';
const UI_SAVE_KEY = 'me-sim-ui-v1';

export function loadPersisted() {
  try {
    // --- Main state ---
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      // Merge saved into fresh state to avoid stale shape
      const fresh = initialState();
      const mergeable = ['strip','lamp','monitorSwitch','pc','router','ethernet','wifi',
        'window','roomDoor','bathroomDoor','sittingDoor','sittingLight','sittingFan','sittingCurtains',
        'bathPaper','balconyDoor','laundryDoor',
        'ac','fan','ledbar','ledbar2','wardrobe','toybox','phone','time'];
      for (const k of mergeable) {
        if (saved[k] !== undefined) {
          if (typeof saved[k] === 'object' && saved[k] !== null && !Array.isArray(saved[k])) {
            Object.assign(fresh[k], saved[k]);
          } else {
            fresh[k] = saved[k];
          }
        }
      }
      // Restore fs if present (merge top-level keys only)
      if (saved.fs && typeof saved.fs === 'object') {
        for (const key of Object.keys(saved.fs)) {
          if (!VIRT_C[key]) fresh.fs[key] = saved.fs[key];
        }
      }
      if (Array.isArray(saved.notifications)) fresh.notifications = saved.notifications;
      if (fresh.pc.power === 'BOOTING') fresh.pc.power = 'ON';
      if (fresh.pc.power === 'SHUTTING_DOWN') fresh.pc.power = 'OFF';
      syncPower(fresh);
      _state = fresh;
      _derivedCache = null;
    }
  } catch (e) {
    console.warn('[state] loadPersisted failed:', e);
  }
  // --- UI state ---
  try {
    const uiRaw = localStorage.getItem(UI_SAVE_KEY);
    if (uiRaw) {
      const uiSaved = JSON.parse(uiRaw);
      if (uiSaved && typeof uiSaved === 'object') {
        draftStamp = Number.isFinite(uiSaved.draftStamp) ? uiSaved.draftStamp : 0;
        // Merge: dữ liệu đã ghi trước khi load (pending) thắng
        const pending = {};
        for (const k of _uiPreLoadWrites) pending[k] = _uiState[k];
        _uiState = { ...uiSaved, ...pending };
      }
    }
  } catch (e) {
    console.warn('[state] loadPersisted ui failed:', e);
  }
  if (recoveredDrafts?.stamp > draftStamp && recoveredDrafts.editors) {
    for (const key of DRAFT_KEYS) {
      if (Object.hasOwn(recoveredDrafts.editors, key) && !_uiPreLoadWrites.has(key)) {
        _uiState[key] = recoveredDrafts.editors[key];
      }
    }
    draftStamp = recoveredDrafts.stamp;
    recoveredDrafts = null;
  }
  _uiPreLoadWrites.clear();
  _uiLoaded = true;
  if (_uiDirtyBeforeLoad) { _uiDirtyBeforeLoad = false; _uiFlush(); }
  _listeners.forEach(cb => { try { cb(_state); } catch (e) { console.error('[store] subscriber failed (isolated):', e); } });
}

function writeMainState() {
  localStorage.setItem(SAVE_KEY, JSON.stringify(_state));
}

export function persistState() {
  clearTimeout(_persistTimer);
  _persistTimer = null;
  try {
    // Chỉ lưu những gì cần thiết (bỏ virtual fs)
    writeMainState();
  } catch (e) {
    console.warn('[state] persistState failed:', e);
  }
  // Persist UI state
  _uiFlush();
}

function checkpointPendingState() {
  if (_persistTimer !== null) persistState();
  else if (_uiSaveTimer !== null) _uiFlush();
}

globalThis.addEventListener?.('pagehide', checkpointPendingState);
globalThis.document?.addEventListener('visibilitychange', () => {
  if (document.hidden) checkpointPendingState();
});
