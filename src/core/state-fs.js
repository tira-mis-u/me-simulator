// ============================================================
// STATE FS — Virtual Path & Filesystem Layer
// ============================================================
import { initialState } from './state-default.js';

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
