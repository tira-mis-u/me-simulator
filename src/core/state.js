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
      'Desktop': { type: 'folder', children: [] },
      'Documents': { type: 'folder', children: [
        { name: 'notes.txt', type: 'file', content: 'Ghi chú:\n- Bật ổ điện trước khi bật PC.\n- Router tắt thì cả phòng mất mạng.\n- Rút dây Ethernet: chỉ PC mất mạng, điện thoại vẫn có Wi-Fi.' },
        { name: 'project.txt', type: 'file', content: 'PROJECT: Interactive 3D Room\n\nMục tiêu: căn phòng là một hệ thống có trạng thái,\nkhông phải một cảnh 3D tĩnh.\n\nTODO:\n[x] Power dependency\n[x] Network dependency\n[ ] Thêm máy in (ngoài scope MVP)' },
      ] },
      'Downloads': { type: 'folder', children: [] },
      'Music': { type: 'folder', children: [] },
      'Videos': { type: 'folder', children: [] },
      'Pictures': { type: 'folder', children: [
        { name: 'window-view.png', type: 'file', content: '(ảnh chụp khung cảnh ngoài cửa sổ)' },
      ] },
      'OneDrive': { type: 'folder', children: [] },  // ADR-6: OneDrive = folder thật trong profile
      'Trash': { type: 'folder', children: [] },
      'D:': { type: 'folder', children: [] },   // ADR-2: ổ D thật, ghi được, persist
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
  if (/^recycle ?bin$/i.test(p)) return 'Trash';         // ADR-7: alias hiển thị Windows
  if (/^network$/i.test(p)) return 'Network';            // ADR-7: Network (virtual, rỗng)
  if (/^[Cc]:$/.test(p)) return 'C:';
  if (/^[Cc]:\/[Uu]sers$/.test(p)) return 'C:/Users';
  if (/^[Cc]:\/[Uu]sers\/user$/.test(p)) return 'C:/Users/user';
  if (/^[Cc]:\/[Pp]rogram Files$/.test(p)) return 'C:/Program Files';
  if (/^[Cc]:\/[Ww]indows$/.test(p)) return 'C:/Windows';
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
    { name: 'Windows NT', type: 'folder', virtual: true, children: [] },
  ] },
  'C:/Windows': { type: 'folder', virtual: true, children: [
    { name: 'System32', type: 'folder', virtual: true, children: [SYS_FILE('cmd.exe'), SYS_FILE('notepad.exe')] },
    { name: 'Fonts', type: 'folder', virtual: true, children: [] },
    SYS_FILE('explorer.exe'),
  ] },
};
export function fsIsVirtual(path) {
  const p = fsCanon(path);
  return p === 'This PC' || p === 'Home' || p === 'Network' || p === 'C:' || p === 'C:/Users' || p === 'C:/Users/user' ||
    p === 'C:/Program Files' || p === 'C:/Windows' || (p && p.startsWith('C:/Program Files/')) || (p && p.startsWith('C:/Windows/'));
}
export function fsWritable(path) {
  const p = fsCanon(path);
  if (!p || p === 'This PC' || p === 'Home' || p === 'Network' || p.startsWith('C:')) return false;
  return true;
}
export function fsResolve(fs, path) {
  const p = fsCanon(path);
  if (!p) return null;
  // ---- path ảo ----
  if (p === 'This PC') return { type: 'folder', virtual: true, children: [] };  // render riêng
  if (p === 'Home') return { type: 'folder', virtual: true, children: [] };     // render riêng (Quick access + Recent)
  if (p === 'Network') return { type: 'folder', virtual: true, children: [] };  // ADR-7: Network rỗng (discovery off)
  if (p === 'C:') return { type: 'folder', virtual: true, children: [
    { name: 'Program Files', type: 'folder', virtual: true },
    { name: 'Users', type: 'folder', virtual: true },
    { name: 'Windows', type: 'folder', virtual: true },
  ] };
  if (p === 'C:/Users') return { type: 'folder', virtual: true, children: [
    { name: 'user', type: 'folder', virtual: true },
    { name: 'Public', type: 'folder', virtual: true, children: [] },
  ] };
  if (p === 'C:/Users/user') return { type: 'folder', virtual: true,
    children: USER_ROOTS.map(r => ({ name: r, type: 'folder', virtual: true, real: r })) };
  if (VIRT_C[p]) return VIRT_C[p];
  if (p.startsWith('C:/Program Files/') || p.startsWith('C:/Windows/')) {
    const rootKey = p.startsWith('C:/Program Files/') ? 'C:/Program Files' : 'C:/Windows';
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
// SSD 1TB chia: C: 300GB · D: 631GB (phần còn lại = EFI/recovery/overprovision).
export function driveInfo(fs, letter) {
  const MB = 1048576, GB = 1024 * MB;
  if (letter === 'C') {
    const userBytes = JSON.stringify({ D: fs.Desktop, o: fs.Documents, w: fs.Downloads, p: fs.Pictures }).length;
    const total = 300 * GB;
    const used = 38.6 * GB + userBytes * 4096;               // OS baseline + user data (cluster hóa)
    return { total, used, free: total - used, label: 'Local Disk' };
  }
  const dBytes = JSON.stringify(fs['D:'] || {}).length;
  const total = 631 * GB;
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
export function uiGet(key, def) { return uiState[key] !== undefined ? uiState[key] : def; }
export function uiSet(key, val) {
  uiState[key] = val;
  clearTimeout(uiSaveTimer);
  uiSaveTimer = setTimeout(() => idbSet('ui', JSON.parse(JSON.stringify(uiState))), 400);
}

// nạp lại fs + ui đã lưu (gọi sớm từ app; merge async)
export async function loadPersisted() {
  const [fs, u] = await Promise.all([idbGet('fs'), idbGet('ui')]);
  if (u && typeof u === 'object') uiState = u;
  if (fs && fs.Documents) {
    state.fs = fsMigrate(fs).fs;    // tự nâng cấp format phẳng cũ → cây
    derivedCache = null;
  }
  subs.forEach(f => f());
}

export const store = {
  get:     () => state,
  derived: () => (derivedCache ??= derive(state)),
  set(mutator) {
    mutator(state);
    applyRules(state);
    derivedCache = null;
    schedulePersist();          // fs tự lưu IndexedDB (debounce 400ms)
    subs.forEach(f => f());
  },
  subscribe(f) { subs.add(f); return () => subs.delete(f); },
  reset() {
    state = initialState();
    prev = derive(state);
    derivedCache = null;
    subs.forEach(f => f());
  },
};
