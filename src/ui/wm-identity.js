// ============================================================
// ADR-57 WINDOW IDENTITY (winId) — extracted from wm.js
// ============================================================
// ═══════════ ADR-57 PHASE 1: WINDOW IDENTITY (winId) ═══════════
// Tách identity: appId (ứng dụng) ≠ winId (cửa sổ). Ở PHASE 1 ta chỉ dựng KHÁI NIỆM —
// bất biến của pha này: **winId === appId** ⇒ hành vi KHÔNG đổi một chút nào.
// `winsByApp` là INDEX DẪN XUẤT (không phải nguồn sự thật thứ hai): chỉ được mutate tại
// đúng 1 cửa tạo (launch) và 2 cửa huỷ (closeWin timer, destroyAllWindows) — cùng các cửa
// mà ADR-3/ADR-25 đã quy định.
// Cửa sổ sở hữu Esc, nhưng app BÊN TRONG cửa sổ phải được quyền dùng nó trước (đóng find bar,
// huỷ inline rename, thoát chế độ crop…). `winEscHandlers` là cửa đăng ký duy nhất: renderer gọi
// `winOnEscape(el, fn)`, fn trả true nghĩa là đã tiêu thụ Esc.
// Mốc bắt đầu phiên đăng nhập — Task Manager > Users hiển thị, đo bằng đồng hồ hệ thống.
const sessionStartedAt = Date.now();
const winEscHandlers = new Map();          // winId -> fn(): boolean
function winOnEscape(el, fn) {
  const wid = winIdOfEl(el);
  if (!wid) return;
  if (fn) winEscHandlers.set(wid, fn);
  else winEscHandlers.delete(wid);
}
const winsByApp = new Map();          // appId -> Set<winId>
let winSeq = 0;                       // dùng từ Phase 8; Phase 1 chưa sinh id mới
// appId của một winId. rec.appId là nguồn chính; prefix-strip là fallback an toàn.
function appOfWin(winId) {
  if (winId == null) return null;
  const rec = windows.get(winId);
  if (rec && rec.appId) return rec.appId;
  const i = String(winId).indexOf('#');
  return i < 0 ? String(winId) : String(winId).slice(0, i);
}
// winId "đang hoạt động" của một app: ưu tiên MRU mới nhất (Phase 1: luôn có tối đa 1).
function winOfApp(appId) {
  const set = winsByApp.get(appId);
  if (!set || !set.size) return null;
  for (const w of mruOrder) if (set.has(w)) return w;
  return [...set][0];
}
function winsOfApp(appId) {           // tất cả instance (Phase 1: 0 hoặc 1)
  const set = winsByApp.get(appId);
  return set ? [...set] : [];
}
// index maintenance — CHỈ gọi từ các cửa tạo/huỷ sẵn có
function winIndexAdd(appId, winId) {
  if (!winsByApp.has(appId)) winsByApp.set(appId, new Set());
  winsByApp.get(appId).add(winId);
}
function winIndexRemove(appId, winId) {
  const set = winsByApp.get(appId);
  if (!set) return;
  set.delete(winId);
  if (!set.size) winsByApp.delete(appId);
}

// ═══════════════ ADR-34: VIRTUAL DESKTOP SERVICE ═══════════════
