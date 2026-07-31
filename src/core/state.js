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
    { name: 'Internet Explorer', type: 'folder', virtual: true, children: [SYS_FILE('iexplore.exe')] },
    { name: 'Microsoft', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/Windows': { type: 'folder', virtual: true, children: [
    { name: 'Boot', type: 'folder', virtual: true, children: [] },
    { name: 'Fonts', type: 'folder', virtual: true, children: [] },
    { name: 'INF', type: 'folder', virtual: true, children: [] },
    { name: 'Logs', type: 'folder', virtual: true, children: [
      { name: 'CBS', type: 'folder', virtual: true, children: [] },
      { name: 'DISM', type: 'folder', virtual: true, children: [] },
    ] },
    { name: 'System32', type: 'folder', virtual: true, children: [
      { name: 'drivers', type: 'folder', virtual: true, children: [] },
      SYS_FILE('cmd.exe'), SYS_FILE('notepad.exe'), SYS_FILE('taskmgr.exe'),
      SYS_FILE('mspaint.exe'), SYS_FILE('calc.exe'), SYS_FILE('kernel32.dll'),
    ] },
    { name: 'SysWOW64', type: 'folder', virtual: true, children: [SYS_FILE('cmd.exe')] },
    { name: 'Temp', type: 'folder', virtual: true, children: [] },
    { name: 'Web', type: 'folder', virtual: true, children: [
      { name: 'Wallpaper', type: 'folder', virtual: true, children: [] },
    ] },
    SYS_FILE('explorer.exe'), SYS_FILE('regedit.exe'), SYS_FILE('win.ini'),
  ] },
  'C:/Recovery': { type: 'folder', virtual: true, children: [
    { name: 'WindowsRE', type: 'folder', virtual: true, children: [SYS_FILE('Winre.wim'), SYS_FILE('ReAgent.xml')] },
  ] },
  'C:/System Volume Information': { type: 'folder', virtual: true, children: [
    SYS_FILE('tracking.log'), SYS_FILE('WPSettings.dat'),
  ] },
  'C:/$Recycle.Bin': { type: 'folder', virtual: true, children: [
    { name: 'S-1-5-21-1004336348-1177238915-682003330-1001', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/ProgramData': { type: 'folder', virtual: true, children: [
    { name: 'Microsoft', type: 'folder', virtual: true, children: [] },
    { name: 'Packages', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/Users/Public': { type: 'folder', virtual: true, children: [
    { name: 'Documents', type: 'folder', virtual: true, children: [] },
    { name: 'Downloads', type: 'folder', virtual: true, children: [] },
    { name: 'Music', type: 'folder', virtual: true, children: [] },
    { name: 'Pictures', type: 'folder', virtual: true, children: [] },
    { name: 'Videos', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/Users/user/AppData': { type: 'folder', virtual: true, children: [
    { name: 'Local', type: 'folder', virtual: true, children: [
      { name: 'Microsoft', type: 'folder', virtual: true, children: [] },
      { name: 'Temp', type: 'folder', virtual: true, children: [] },
    ] },
    { name: 'LocalLow', type: 'folder', virtual: true, children: [] },
    { name: 'Roaming', type: 'folder', virtual: true, children: [
      { name: 'Microsoft', type: 'folder', virtual: true, children: [] },
    ] },
  ] },
};
// prefix của mọi nhánh C: ảo — dùng cho fsIsVirtual + fsResolve (một danh sách duy nhất)
const VIRT_C_PREFIXES = Object.keys(VIRT_C);
export function fsIsVirtual(path) {
  const p = fsCanon(path);
  if (!p) return false;
  if (p === 'This PC' || p === 'Home' || p === 'Gallery' || p === 'Network') return true;
  if (p === 'C:' || p === 'C:/Users' || p === 'C:/Users/user') return true;
  if (VIRT_C[p]) return true;
  return VIRT_C_PREFIXES.some(k => p.startsWith(k + '/'));
}
export function fsWritable(path) {
  const p = fsCanon(path);
  if (!p || p === 'This PC' || p === 'Home' || p === 'Gallery' || p === 'Network' || p.startsWith('C:')) return false;
  return true;
}
export function fsResolve(fs, path) {
  const p = fsCanon(path);
  if (!p) return null;
  // ---- path ảo ----
  if (p === 'This PC') return { type: 'folder', virtual: true, children: [] };  // render riêng
  if (p === 'Home') return { type: 'folder', virtual: true, children: [] };     // render riêng (Quick access + Recent)
  if (p === 'Gallery') return { type: 'folder', virtual: true, children: [] };  // render riêng (mọi ảnh)
  if (p === 'Network') return { type: 'folder', virtual: true, children: [] };  // ADR-7: Network rỗng (discovery off)
  if (p === 'C:') return { type: 'folder', virtual: true, children: [
    { name: 'PerfLogs', type: 'folder', virtual: true },
    { name: 'Program Files', type: 'folder', virtual: true },
    { name: 'Program Files (x86)', type: 'folder', virtual: true },
    { name: 'ProgramData', type: 'folder', virtual: true },
    { name: 'Recovery', type: 'folder', virtual: true },
    { name: 'System Volume Information', type: 'folder', virtual: true },
    { name: 'Users', type: 'folder', virtual: true },
    { name: 'Windows', type: 'folder', virtual: true },
    { name: '$Recycle.Bin', type: 'folder', virtual: true },
  ] };
  if (p === 'C:/PerfLogs') return { type: 'folder', virtual: true, children: [] };
  if (p === 'C:/Users') return { type: 'folder', virtual: true, children: [
    { name: 'Public', type: 'folder', virtual: true },
    { name: 'user', type: 'folder', virtual: true },
  ] };
  if (p === 'C:/Users/user') return { type: 'folder', virtual: true,
    children: [
      { name: 'AppData', type: 'folder', virtual: true },
      ...USER_ROOTS.map(r => ({ name: r, type: 'folder', virtual: true, real: r })),
    ] };
  if (VIRT_C[p]) return VIRT_C[p];
  if (p === 'C:/PerfLogs') return { type: 'folder', virtual: true, children: [] };
  const vroot = VIRT_C_PREFIXES.find(k => p.startsWith(k + '/'));
  if (vroot) {
    const rootKey = vroot;
    const rest = p.slice(rootKey.length + 1).split('/');
    let node = VIRT_C[rootKey];
    for (const seg of rest) {
      node = (node.children || []).find(c => c.type === 'folder' && c.name === seg);
      if (!node) return null;
    }
    return node;
  }
  // ---- path thật ----
  const parts = p.split('/').filter(Boolean);
  let node = fs[parts[0]];
  if (!node || node.type !== 'folder') return null;
  for (let i = 1; i < parts.length; i++) {
    node = (node.children || []).find(c => c.type === 'folder' && c.name === parts[i]);
    if (!node) return null;
  }
  return node;
}
export function fsList(fs, path) {
  const n = fsResolve(fs, path);
  return n ? (n.children || []) : [];
}
export function fsParent(path) {
  const p = fsCanon(path);
  if (!p || p === 'This PC' || p === 'Home' || p === 'Network') return null;
  // chuỗi Up ảo đúng Windows: root user → C:/Users/user → C:/Users → C: → This PC
  // ADR-7: known folder → Up về This PC (đúng breadcrumb Win11 'This PC › Documents')
  if (USER_ROOTS.includes(p)) return 'This PC';
  if (p === 'C:/Users/user') return 'C:/Users';
  if (p === 'C:/Users') return 'C:';
  if (p === 'C:' || p === 'D:' || p === 'Trash') return 'This PC';
  const parts = p.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join('/') : null;
}
// ═══ ADR-7: DISPLAY PATH — CỬA DUY NHẤT path hiển thị kiểu Windows ═══
// canonical → 'C:\\Users\\user\\Documents\\Sub' / 'D:\\x' / 'This PC' / 'Recycle Bin'…
// Mọi chỗ hiển thị path (address bar, Copy as path, Properties Location) PHẢI qua đây.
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
// ADR-2: dung lượng ổ đĩa SUY TỪ DỮ LIỆU THẬT (không phải hằng số bịa):
// used = baseline OS cố định + bytes JSON của cây fs × hệ số vật lý hóa.
// SSD 4TB chia: C: 800GB · D: 2.8TB (phần còn lại = EFI/recovery/overprovision).
export const DISK_C_GB = 800;
export const DISK_D_GB = 2867;                               // 2.8 TB tính theo GiB
// Định dạng dung lượng KIỂU WINDOWS: dưới 1024 GB hiện GB, từ 1 TB trở lên hiện TB.
// Dùng chung cho Explorer, This PC, Properties, Settings, Task Manager — không nơi nào tự tính.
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
    const used = 38.6 * GB + userBytes * 4096;               // OS baseline + user data (cluster hóa)
    return { total, used, free: total - used, label: 'Local Disk' };
  }
  const dBytes = JSON.stringify(fs['D:'] || {}).length;
  const total = DISK_D_GB * GB;
  const used = 1.2 * GB + dBytes * 4096;
  return { total, used, free: total - used, label: 'Data' };
}
// migrate format phẳng cũ {Documents:[…]} → cây {Documents:{type,children}}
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
  if (!out['D:']) { out['D:'] = { type: 'folder', children: [] }; changed = true; }  // ADR-2 migration
  if (!out.OneDrive) { out.OneDrive = { type: 'folder', children: [] }; changed = true; }  // ADR-6 migration
  if (!out.Music) { out.Music = { type: 'folder', children: [] }; changed = true; }    // ADR-7 migration
  if (!out.Videos) { out.Videos = { type: 'folder', children: [] }; changed = true; }  // ADR-7 migration
  // This PC / Recycle Bin sống TRONG Desktop folder. State cũ chỉ có hai shortcut người dùng
  // ⇒ desktop hiện 4 icon còn Explorer\Desktop chỉ 2. Bơm lại đúng thứ tự Windows.
  const dch = out.Desktop.children;
  for (const [i, sys] of [['This PC', 'This PC'], ['Recycle Bin', 'Trash']].entries()) {
    if (!dch.some(f => f.name === sys[0])) {
      dch.splice(i, 0, { name: sys[0], type: 'file', shortcut: true, system: true, target: sys[1], content: '' });
      changed = true;
    }
  }
  return { fs: out, changed };
}

// ---------- derived state (computed every read, never stored) ----------
export function derive(s) {
  const powered = {
    pc:      s.strip.on,
    monitor: s.strip.on,
    lamp:    s.strip.on,
  };
  const lampLit    = powered.lamp && s.lamp.on;
  const pcOn       = s.pc.power === 'ON';
  const pcActive   = s.pc.power === 'ON' || s.pc.power === 'BOOTING' || s.pc.power === 'SHUTTING_DOWN';
  // monitor shows something only if it has power, its switch is on, and PC emits signal
  const monitorLive = powered.monitor && s.monitorSwitch;
  const screen =
    !monitorLive            ? 'DARK'      :
    s.pc.power === 'OFF'    ? 'NOSIGNAL'  :
    s.pc.power === 'BOOTING'? 'BOOTING'   :
    s.pc.power === 'SHUTTING_DOWN' ? 'SHUTDOWN' :
    s.pc.sleeping           ? 'DARK'      : 'DESKTOP';   // ADR-29: sleep = màn tối (3D room tự đồng bộ)
  // ADR-27: internet qua Ethernet HOẶC Wi-Fi đã connect (wifi mặc định off → hành vi cũ nguyên)
  const wifiLinked  = !!(s.wifi && s.wifi.on && s.wifi.ssid);
  const pcOnline    = s.router.on && pcOn && (s.ethernet.plugged || wifiLinked);
  const phoneOnline = s.router.on; // phone on battery, Wi-Fi only needs router
  return { powered, lampLit, pcOn, pcActive, monitorLive, screen, pcOnline, phoneOnline };
}

// ---------- store ----------
let state = initialState();
const subs = new Set();
let prev = derive(state);

// AUDIT-FIX (fault injection): subs.forEach(f => f()) KHÔNG có guard — một
// subscriber ném lỗi sẽ (a) hủy toàn bộ subscriber SAU nó và (b) làm chính
// store.set() ném ra ngoài, nên MỌI thay đổi state của cả hệ thống chết theo.
// Đo được: renderShell ném (do state persist hỏng) → 3D room syncVisuals/phone/
// network subscriber KHÔNG chạy nữa, mọi store.set về sau đều throw.
// Cách ly lỗi: mỗi subscriber chạy trong try/catch riêng — đúng nguyên tắc một
// subsystem hỏng không kéo sập subsystem khác.
function notifySubs() {
  for (const f of [...subs]) {
    try { f(); } catch (e) { console.error('[store] subscriber failed (isolated):', e); }
  }
}

function notify(s, icon, title, body) {
  s.notifications.unshift({ icon, title, body, t: Date.now() });
  if (s.notifications.length > 6) s.notifications.pop();
}

// Coherence rules — run after EVERY mutation.
function applyRules(s) {
  const d = derive(s);
  // no electricity → PC cannot be in any powered state (hard cut)
  if (!d.powered.pc && s.pc.power !== 'OFF') {
    s.pc.power = 'OFF';
    notify(s, '⚡', 'Mất điện', 'PC bị ngắt nguồn đột ngột.');
  }
  if (s.pc.power !== 'ON' && s.pc.sleeping) s.pc.sleeping = false;   // ADR-29: sleep chỉ tồn tại khi ON
  // phone reflects network changes with a notification
  const now = derive(s);
  if (prev.phoneOnline !== now.phoneOnline) {
    notify(s, '📶', 'Wi-Fi',
      now.phoneOnline ? 'Đã kết nối "StudyRoom-5G".' : 'Mất kết nối Wi-Fi.');
  }
  if (prev.pcOnline !== now.pcOnline && now.pcOn) {
    notify(s, '🖥', 'PC',
      now.pcOnline ? `PC đã có Internet (${s.ethernet.plugged ? 'Ethernet' : 'Wi-Fi'}).` : 'PC mất Internet.');
  }
  prev = now;
}

// derived state is cached and only recomputed after a mutation —
// tick() reads it every frame; without the cache that was a small
// per-frame GC allocation hotspot.
let derivedCache = null;

// ---------- PERSISTENT STORAGE (IndexedDB) ----------
// Lưu filesystem + desktop state; reload trang giữ nguyên.
const DB_NAME = 'studyroom', DB_STORE = 'kv';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(DB_STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function idbGet(key) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => {
      const t = db.transaction(DB_STORE).objectStore(DB_STORE).get(key);
      t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error);
    });
  } catch { return undefined; }
}
export async function idbSet(key, val) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => {
      const t = db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).put(val, key);
      t.onsuccess = () => res(); t.onerror = () => rej(t.error);
    });
  } catch { /* private mode etc. — bỏ qua */ }
}
let saveTimer = null;
function schedulePersist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => idbSet('fs', JSON.parse(JSON.stringify(state.fs))), 400);
}

// ---------- UI STATE PERSISTENCE (P10: Windows như một OS thật) ----------
// key-value phụ cho shell: vị trí cửa sổ, terminal history, VS Code
// workspace, thư mục Explorer đang mở, settings… Reload trang giữ nguyên.
let uiState = {};
let uiSaveTimer = null;
// AUDIT-FIX (fault injection): uiGet CHỈ rơi về default khi key === undefined, nên
// một giá trị null đã lưu (crash giữa lúc ghi, profile hỏng, downgrade) sẽ đi thẳng
// vào call-site và làm nổ `x.foo`/`x.map`/`x[id]`. Đo được: deskIconPos/settingsToggles
// = null → renderShell + open() ném → desktop KHÔNG mở lại được ở MỌI lần reload
// (brick vĩnh viễn). null không bao giờ là giá trị hợp lệ của ui state ⇒ coi như
// "chưa có" và dùng default. Không đổi ngữ nghĩa của bất kỳ giá trị hợp lệ nào.
export function uiGet(key, def) {
  const v = uiState[key];
  return (v === undefined || v === null) ? def : v;
}
// AUDIT-FIX (chaos): MẤT TOÀN BỘ CÀI ĐẶT NGƯỜI DÙNG do ghi đè trước khi nạp xong.
// loadPersisted() là async và được gọi ở CUỐI app.js, trong khi hydrate cấp module
// (vd. audioHydrateState) chạy NGAY lúc import và gọi uiSet('audioState', …).
// Timer 400ms của uiSet nổ trước khi IndexedDB trả dữ liệu ⇒ ghi đè blob đầy đủ
// bằng uiState CHỈ CÓ 1 KEY. Đo được: 9 key persist bị xoá sạch; user unpin
// Calculator + đổi icon size → sau 2 lần reload bình thường, cài đặt tự quay lại
// mặc định. Sửa: (1) hoãn mọi lần flush cho tới khi load xong; (2) load MERGE
// (giá trị đã ghi trước khi load thắng — chúng mới hơn), không thay nguyên object.
let uiLoaded = false;
let uiDirtyBeforeLoad = false;
const uiPreLoadWrites = new Set();      // key được ghi TRƯỚC khi load xong
function uiFlush() {
  if (!uiLoaded) { uiDirtyBeforeLoad = true; return; }   // chưa nạp xong → chưa ghi
  idbSet('ui', JSON.parse(JSON.stringify(uiState)));
}
export function uiSet(key, val) {
  uiState[key] = val;
  if (!uiLoaded) uiPreLoadWrites.add(key);
  clearTimeout(uiSaveTimer);
  uiSaveTimer = setTimeout(uiFlush, 400);
}

// nạp lại fs + ui đã lưu (gọi sớm từ app; merge async)
export async function loadPersisted() {
  const [fs, u] = await Promise.all([idbGet('fs'), idbGet('ui')]);
  if (u && typeof u === 'object') {
    // MERGE: dữ liệu đã lưu làm nền, giá trị ghi trong lúc đang nạp được giữ lại
    const pending = {};
    for (const k of uiPreLoadWrites) pending[k] = uiState[k];
    uiState = { ...u, ...pending };
  }
  uiPreLoadWrites.clear();
  uiLoaded = true;
  if (fs && fs.Documents) {
    state.fs = fsMigrate(fs).fs;    // tự nâng cấp format phẳng cũ → cây
    derivedCache = null;
  }
  if (uiDirtyBeforeLoad) { uiDirtyBeforeLoad = false; uiFlush(); }   // ghi lại phần đã hoãn
  notifySubs();
}

export const store = {
  get:     () => state,
  derived: () => (derivedCache ??= derive(state)),
  set(mutator) {
    mutator(state);
    applyRules(state);
    derivedCache = null;
    schedulePersist();          // fs tự lưu IndexedDB (debounce 400ms)
    notifySubs();
  },
  subscribe(f) { subs.add(f); return () => subs.delete(f); },
  reset() {
    state = initialState();
    prev = derive(state);
    derivedCache = null;
    notifySubs();
  },
};
