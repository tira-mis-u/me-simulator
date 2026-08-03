// ============================================================
// WINDOW LIFECYCLE (ADR-3: minimize/restore/focus) — extracted from taskbar section
// ============================================================
// ═══ ADR-3: LIFECYCLE — minimize/restore/focus là các đường DUY NHẤT,
// mọi caller (cap button, taskbar, Win+↓, preview, jump list) dùng chung ═══
function minimizeWin(id) {
  const rec = windows.get(id);
  if (!rec || rec.minimized || rec._closing) return;   // AUDIT-FIX (bug C)
  // AUDIT-FIX (bug A): timer 180ms trước đây KHÔNG huỷ được. User bấm minimize
  // rồi bấm taskbar để mở lại trong <180ms → restoreWin chạy TRƯỚC, sau đó timer
  // cũ vẫn nổ và set display:none → cửa sổ BIẾN MẤT dù taskbar báo "running",
  // và mỗi lần click taskbar sau đó lại đảo ngược trạng thái (đo được: flex/none/
  // flex/none). Giữ handle để huỷ tại restoreWin/closeWin.
  rec.el.classList.add('minimizing');
  clearTimeout(rec._minT);
  rec._minT = setTimeout(() => {
    rec._minT = null;
    rec.minimized = true;
    vdeskSyncWin(id);                  // ADR-34: cửa ghi display duy nhất
    rec.el.classList.remove('minimizing');
    if (focusedWinId === id) focusTopWindow();   // Windows: minimize → focus cửa sổ dưới
    renderShell();
  }, 180);
}
function restoreWin(id) {
  const rec = windows.get(id);
  if (!rec || rec._closing) return;        // AUDIT-FIX (bug C)
  // AUDIT-FIX (bug A): huỷ minimize ĐANG BAY trước khi khôi phục — nếu không,
  // timer cũ nổ sau đó và ẩn lại cửa sổ vừa mở.
  const wasPending = !!rec._minT;
  if (wasPending) { clearTimeout(rec._minT); rec._minT = null; rec.el.classList.remove('minimizing'); }
  // ADR-34: Windows — mở lại app đang nằm ở desktop khác thì CHUYỂN sang desktop đó
  if (windows.has(id) && !vdeskOnCur(id)) vdeskSwitch(vdeskOf(id));
  if (rec.minimized || wasPending) {
    rec.minimized = false;
    vdeskSyncWin(id);                  // ADR-34: cửa ghi display duy nhất
    rec.el.classList.add('opening');
    clearTimeout(rec._openT);
    rec._openT = setTimeout(() => { rec._openT = null; rec.el.classList.remove('opening'); }, 240);
  }
  focusWin(id);
  renderShell();
}
function closeWin(id) {
  const rec = windows.get(id);
  if (!rec || rec._closing) return;
  wsSave(id);              // ADR-26: state cuối (kể cả maximized) sống qua close
  // AUDIT-FIX (bug C): cửa sổ vẫn nằm trong `windows` suốt 160ms animation, nên
  // launch() trong khoảng đó đi nhánh "đã mở" → restoreWin trên một cửa sổ SẮP BỊ
  // XOÁ → click mở lại của user bị NUỐT (đo được: wins=[] sau khi bấm mở).
  // Đánh dấu _closing để launch() biết phải dựng cửa sổ mới.
  rec._closing = true;
  clearTimeout(rec._minT); rec._minT = null;
  rec.el.classList.add('closing');
  rec._closeT = setTimeout(() => {
    rec._closeT = null;
    rec.el.remove();
    // chỉ dọn registry/process nếu slot vẫn thuộc về instance NÀY (launch() có thể
    // đã tiếp quản và tự dọn)
    if (windows.get(id) === rec) {
      windows.delete(id);
      winIndexRemove(rec.appId || id, id);   // ADR-57 Phase 1
      winDesk.delete(id);  // ADR-34: quan hệ chết cùng cửa sổ (không rò bảng phụ)
      winEscHandlers.delete(id);   // handler Esc của app chết cùng cửa sổ (không rò)
      procExit(id);        // ADR-25: process chết tại cửa close duy nhất
      if (focusedWinId === id) { focusedWinId = null; focusTopWindow(); }
    }
    renderShell();
  }, 160);
}
// P2: click desktop → MỌI cửa sổ mất focus, desktop active (Windows shell focus rule)
function blurAllWindows() {
  focusedWinId = null;
  windows.forEach(rec => rec.el.classList.add('inactive'));
  inputSetFocus('desktop', null);          // ADR-31: desktop lấy lại quyền bàn phím
  if (document.activeElement && document.activeElement !== document.body &&
      document.activeElement.closest?.('.app-window')) document.activeElement.blur();
}
// focus cửa sổ visible có z cao nhất (sau minimize/close — Windows behavior)
function focusTopWindow() {
  let top = null, topZ = -1;
  windows.forEach((rec, id) => {
    if (rec.minimized || rec._closing) return;   // AUDIT-FIX (bug C)
    if (!vdeskOnCur(id)) return;                 // ADR-34: chỉ cửa sổ của desktop hiện hành
    const z = +rec.el.style.zIndex || 0;
    if (z > topZ) { topZ = z; top = id; }
  });
  if (top) focusWin(top);
  else { focusedWinId = null; inputSetFocus('desktop', null); }   // ADR-31
}
function focusWin(id) {
  const w = windows.get(id);
  if (!w || w._closing) return;            // AUDIT-FIX (bug C)
  focusedWinId = id;           // P4: Win+Arrow biết cửa sổ nào đang focus
  w.el.style.zIndex = ++zTop;
  // P2: active/inactive — cửa sổ mất focus mờ titlebar + shadow nhỏ (Win11)
  windows.forEach((rec, k) => rec.el.classList.toggle('inactive', k !== id));
  // ADR-31 bug 4/18: HỢP NHẤT hai sự thật focus — WM focus ⇔ DOM focus.
  // Trước đây click cửa sổ chỉ đổi z-index, activeElement vẫn là BODY nên
  // guard `e.target.closest('.app-window')` của desktop trượt → Ctrl+A/Delete/
  // F2/type-select của DESKTOP chạy trên cửa sổ đang focus.
  const body = w.el.querySelector('.app-body');
  inputSetFocus('window', id, body || w.el);
  mruTouch(id);                // ADR-31 bug 9: MRU cho Alt+Tab
}
// ADR-57 Phase 6: state per-instance sống ở rec.state. `stateOf(winId)` là cửa đọc DUY NHẤT;
// Phase 7x sẽ seed nó từ biến global hiện có (lazy) khi chuyển từng app.
// ADR-57 Phase 7: renderer nhận `el` (app-body), không nhận winId ⇒ cần cửa quy đổi
// element → winId. Dùng chung cho MỌI app trong các pha 7x.
// ADR-57 Phase 8 (cổng R1): nhãn của MỘT CỬA SỔ. Trước đây các surface liệt kê cửa sổ
// (Alt+Tab, Task View, snap assist, taskbar preview) index thẳng `APPS[<winId>]` — với
// winId 'notepad#2' sẽ là `undefined.name` ⇒ TypeError giữa render (đúng lớp lỗi đã từng
// làm trắng taskbar ở fault-injection desktop.js:2994). Đi qua appOfWin ⇒ luôn an toàn.
function winTitleOf(winId) {
  const app = appOfWin(winId);
  return (APPS[app] && APPS[app].name) || String(winId);
}
// ═══════════════ ADR-61: SESSION RESTORE OWNERSHIP ═══════════════
// Hot-exit của từng app (ADR-14 `npSession`, ADR-13 `termTabs2`, ADR-8 `ideState`, ADR-16
// `phState`, ADR-17B `edgeState2`) là **session của APP**, chỉ có MỘT bản. Trước ADR-57 mỗi app
// chỉ có một cửa sổ nên "khôi phục session" ≡ "khôi phục cửa sổ đó". Từ ADR-57 Phase 8/10, cửa sổ
// THỨ HAI cũng chạy đúng đoạn hydrate ấy và **nhân đôi** tài liệu của cửa sổ thứ nhất.
//
// ĐO ĐƯỢC (probe, 4 app đã bật multi-instance):
//   Notepad  buffers  = ["NP-DIRTY","NP-DIRTY"]   ⇒ SAI (nhân đôi)
//   Terminal has mark = [true,true]               ⇒ SAI (nhân đôi)
//   VS Code  tabs     = [1,0]                     ⇒ ĐÚNG (đã sạch từ 7f)
//   Photos   viewer   = [true,false]              ⇒ ĐÚNG (đã sạch từ Phase 10)
//
// QUY TẮC DUY NHẤT: **chỉ instance PRIMARY được khôi phục session đã lưu**; instance thứ hai trở
// đi mở phiên MỚI — đúng Windows (mở cửa sổ Notepad thứ hai không nhân bản tài liệu đang sửa).
// Dùng lại `wsIsPrimary` của ADR-57 Phase 5 ⇒ không sinh khái niệm identity thứ hai.
function sessionRestoreAllowed(winId) {
  return winId == null ? true : wsIsPrimary(winId);
}
function winIdOfEl(el) {
  const host = el && el.closest ? el.closest('.app-window') : null;
  if (!host) return null;
  for (const [wid, rec] of windows) if (rec.el === host) return wid;
  return null;
}
function stateOf(winId) {
  const rec = windows.get(winId);
  if (!rec) return null;
  if (!rec.state) rec.state = {};
  return rec.state;
}
// ADR-57 Phase 6: nhận CẢ winId lẫn appId (shim tương thích) ⇒ 38 call-site giữ nguyên.
// Dispatch renderer luôn theo appId — `RENDERERS[winId]` sẽ undefined ở Phase 8 (lớp lỗi R1).
const RENDERERS = { edge: renderEdge, terminal: renderTerminal, files: renderFiles,
  notepad: renderNotepad, paint: renderPaint, code: renderCode, calc: renderCalc,
  photos: renderPhotos, settings: renderSettings, taskmgr: renderTaskmgr, snip: renderSnip };
function renderAppBody(idOrWin, body) {
  const s = store.get(), d = store.derived();
  const winId = windows.has(idOrWin) ? idOrWin : (winOfApp(idOrWin) ?? idOrWin);
  const appId = appOfWin(winId) ?? idOrWin;
  // ADR-31: re-render thay innerHTML → DOM focus rơi về BODY, phím của app chết
  // (Explorer sau navigate: Alt+←/Ctrl+A không còn tác dụng). Khôi phục focus cho
  // cửa sổ đang là focusOwner, TRỪ khi người dùng đang gõ trong một ô nhập.
  const wasOwner = inputState.focusOwner.kind === 'window' && inputState.focusOwner.id === winId;
  const typing = isTextEntry(document.activeElement);
  const fn = RENDERERS[appId];
  if (!fn) return;                       // phòng thủ: id lạ không được ném giữa render
  fn(body, s, d);
  if (wasOwner && !typing && !isTextEntry(document.activeElement) &&
      !document.querySelector('.w11ctx, .w11dlg-wrap, .props-dlg, .lock-screen')) {
    if (!body.hasAttribute('tabindex')) body.setAttribute('tabindex', '-1');
    if (!body.contains(document.activeElement)) body.focus({ preventScroll: true });
  }
}

// ============================================================
