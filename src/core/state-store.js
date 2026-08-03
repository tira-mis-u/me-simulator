// ============================================================
// STATE STORE — Reactive Store, Causal Rules & Persistence
// ============================================================
import { initialState } from './state-default.js';
import { fsCanon } from './state-fs.js';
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
