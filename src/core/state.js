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

// fsWrite: ghi nội dung, tạo file nếu chưa có
export function fsWrite(fsObj, path, content) {
  const cp = fsCanon(path);
  if (!cp) return false;
  const parts = cp.split('/');
  if (parts.length === 1) {
    // root entry
    if (!fsObj[cp]) fsObj[cp] = { type: 'file', content: '' };
    fsObj[cp].content = content;
    fsObj[cp].mtime = Date.now();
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
  file.content = content;
  file.mtime = Date.now();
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

// fsCopyInto: copy node vào thư mục đích
export function fsCopyInto(srcNode, destDirNode) {
  if (!srcNode || !destDirNode || !destDirNode.children) return false;
  const copy = JSON.parse(JSON.stringify(srcNode));
  destDirNode.children.push(copy);
  return true;
}

// ---------- REACTIVE STORE ----------
let _listeners = new Set();
let _state = initialState();
let _derivedCache = null;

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
      // Screen state: DARK (no power) | NOSIGNAL (power but PC off) | BOOTING | SLEEPING | ON
      const screen = !powered.monitor ? 'DARK'
        : s.pc.power === 'OFF'      ? 'NOSIGNAL'
        : s.pc.power;
      const lampLit   = powered.lamp && s.lamp.on;
      const pcOnline  = pcOn && s.router.on && (s.ethernet.plugged || s.wifi.on);
      const phoneOnline = s.phone.screenOn && s.router.on;
      _derivedCache = {
        powered,
        pcActive,
        pcOn,
        screen,
        lampLit,
        pcOnline,
        phoneOnline,
        monitorLive: powered.monitor && s.pc.power !== 'OFF',
      };
    }
    return _derivedCache;
  },
  set: fn => {
    fn(_state);
    _derivedCache = null;
    _listeners.forEach(cb => cb(_state));
  },
  subscribe: fn => {
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  },
  reset: () => {
    _state = initialState();
    _derivedCache = null;
    _listeners.forEach(cb => cb(_state));
  },
};

// ---------- PERSISTENCE ----------
const SAVE_KEY = 'me-sim-state-v1';

export function loadPersisted() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    // Merge saved into fresh state to avoid stale shape
    const fresh = initialState();
    const mergeable = ['strip','lamp','monitorSwitch','pc','router','ethernet','wifi',
      'window','ac','fan','ledbar','ledbar2','wardrobe','toybox','phone','time'];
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
    _state = fresh;
    _derivedCache = null;
  } catch (e) {
    console.warn('[state] loadPersisted failed:', e);
  }
}

export function persistState() {
  try {
    // Chỉ lưu những gì cần thiết (bỏ virtual fs)
    const toSave = { ..._state };
    localStorage.setItem(SAVE_KEY, JSON.stringify(toSave));
  } catch (e) {
    console.warn('[state] persistState failed:', e);
  }
}