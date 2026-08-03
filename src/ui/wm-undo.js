// ============================================================
// ADR-32 UNDO / REDO SERVICE — extracted from wm.js
// ============================================================
// ═══════════════ ADR-32: UNDO / REDO SERVICE ═══════════════
// DEP-2 (deferred từ Desktop Shell Finalization) — hạ tầng undo dùng chung
// Desktop + Explorer trước đây MỘT CHIỀU: doUndo() pop op rồi VỨT ĐI, không có
// redo stack ⇒ Ctrl+Y chết, không có mục "Redo" trong context menu (đo runtime).
// Thiết kế: giữ nguyên undoStack + 10 call-site pushUndo (frozen), CHỈ THÊM
// redoStack đối xứng. doUndo ghi lại thông tin đủ để tái lập (op._redo) rồi đẩy
// op sang redoStack; doRedo áp dụng lại chiều thuận rồi đẩy về undoStack.
// Bất biến: một hành động MỚI (pushUndo) xoá redoStack — chuẩn Windows/mọi editor.
let undoStack = [];               // P6: Undo Ctrl+Z — [{type:'delete'|'rename'|'paste-cut', ...}]
let redoStack = [];               // ADR-32: đối xứng, chỉ nạp từ doUndo
const UNDO_CAP = 30;
// nhãn hành động dùng chung cho cả Undo lẫn Redo (trước đây chỉ map 3 type,
// 'new'/'paste'/'deskmove' đều hiện sai là "Delete")
function undoLabelOf(op) {
  if (!op) return '';
  return { rename: 'Rename', move: 'Move', delete: 'Delete',
           paste: 'Copy', new: 'New', deskmove: 'Move' }[op.type] || '';
}
function undoCanUndo() { return undoStack.length > 0; }
function undoCanRedo() { return redoStack.length > 0; }
function undoPeek() { return undoStack[undoStack.length - 1] || null; }
function redoPeek() { return redoStack[redoStack.length - 1] || null; }
function pushUndo(op) {
  undoStack.push(op);
  if (undoStack.length > UNDO_CAP) undoStack.shift();
  redoStack = [];                 // hành động mới ⇒ nhánh redo cũ không còn hợp lệ
}
function doUndo() {
  const op = undoStack.pop();
  if (!op) return;
  audio.click();
  store.set(st => {
    if (op.type === 'delete') {
      // ADR-20: định danh theo rbId; origin mất/trùng tên ở đích → item GIỮ trong bin (không push mù)
      const tc = st.fs.Trash.children;
      const entries = op.rbIds ? op.rbIds.map((id, k) => ({ id, ...op.items[k] }))
        : (op.items || op.names.map(nm => ({ name: nm, dir: op.dir })));
      const restored = [];        // ADR-32: đủ để redo re-delete đúng item đã phục hồi
      for (const en of entries) {
        const i = en.id ? tc.findIndex(x => x.rbId === en.id) : tc.findIndex(x => x.name === en.name);
        if (i < 0) continue;
        const destNode = fsResolve(st.fs, en.dir);
        if (!destNode || destNode.children.some(x => x.name === tc[i].name)) continue;
        const [raw] = tc.splice(i, 1);
        const item = { ...raw }; delete item.rbId; delete item.origin; delete item.delTime;
        destNode.children.push(item);
        restored.push({ name: item.name, dir: en.dir });
      }
      op._redo = { restored };
    } else if (op.type === 'paste' || op.type === 'new') {
      // ADR-7: Undo Copy/New = xóa hẳn item vừa tạo (Windows không đưa vào Recycle Bin)
      const removed = [];         // ADR-32: giữ nguyên nội dung để redo dựng lại y hệt
      withDir(st, op.dir, ch => {
        for (const nm of (op.names || [op.name])) {
          const i = ch.findIndex(x => x.name === nm);
          if (i >= 0) removed.push(structuredClone(ch[i])), ch.splice(i, 1);
        }
      });
      op._redo = { removed };
    } else if (op.type === 'rename') {
      withDir(st, op.dir, ch => { const f = ch.find(x => x.name === op.to); if (f && !ch.some(x => x.name === op.from)) f.name = op.from; });
    } else if (op.type === 'deskmove') {
      // ISSUE-1: undo MỘT op nhóm — trả mọi icon về vị trí cũ (positions map)
      const pm = uiGet('deskIconPos', {});
      // ADR-32: chụp vị trí HIỆN TẠI (sau op) trước khi ghi đè → redo dựng lại được
      const after = {};
      for (const id of Object.keys(op.positions)) after[id] = pm[id] ? { ...pm[id] } : null;
      op._redoPositions = after;
      for (const [id, pos] of Object.entries(op.positions)) {
        if (pos) pm[id] = pos; else delete pm[id];
      }
      uiSet('deskIconPos', pm);
    } else if (op.type === 'move') {
      // đảo move drag-drop
      const dst = fsResolve(st.fs, op.toDir);
      const movedBack = [];       // ADR-32
      for (const nm of op.names) {
        const i = dst.children.findIndex(x => x.name === nm);
        if (i >= 0) { const [item] = dst.children.splice(i, 1); withDir(st, op.fromDir, ch => ch.push(item)); movedBack.push(nm); }
      }
      op._redo = { movedBack };
    }
  });
  redoStack.push(op);             // ADR-32: op đã đảo → sẵn sàng làm lại
  if (redoStack.length > UNDO_CAP) redoStack.shift();
  refreshFilesWin(); renderShell();
}
// ═══ ADR-32: REDO — áp dụng lại CHIỀU THUẬN của op vừa undo ═══
// Không gọi lại rbDelete/pasteClipboard (chúng có dialog + side-effect như
// clipboard/notification); redo tái lập trực tiếp trên fs qua cùng store.set,
// giữ đúng ngữ nghĩa Windows: Redo Delete = đưa lại vào Recycle Bin.
function doRedo() {
  const op = redoStack.pop();
  if (!op) return;
  audio.click();
  store.set(st => {
    if (op.type === 'delete') {
      // đưa lại vào bin qua đúng shape của ADR-20 (rbId/origin/delTime)
      const tc = st.fs.Trash.children;
      const list = (op._redo?.restored) || (op.items || []);
      const ids = op.rbIds || [];
      list.forEach((en, k) => {
        const src = fsResolve(st.fs, en.dir);
        if (!src) return;
        const i = src.children.findIndex(x => x.name === en.name);
        if (i < 0) return;
        const [item] = src.children.splice(i, 1);
        item.rbId = ids[k] || ('rb' + clockNow() + '_' + k);
        item.origin = en.dir;
        item.delTime = clockNow();
        tc.push(item);
      });
    } else if (op.type === 'paste' || op.type === 'new') {
      const items = op._redo?.removed || [];
      withDir(st, op.dir, ch => {
        for (const it of items) if (!ch.some(x => x.name === it.name)) ch.push(structuredClone(it));
      });
    } else if (op.type === 'rename') {
      withDir(st, op.dir, ch => { const f = ch.find(x => x.name === op.from); if (f && !ch.some(x => x.name === op.to)) f.name = op.to; });
    } else if (op.type === 'deskmove') {
      // undo đã ghi vị trí CŨ; redo cần vị trí SAU op — chụp lại lúc undo chạy
      const pm = uiGet('deskIconPos', {});
      const after = op._redoPositions || {};
      for (const [id, pos] of Object.entries(after)) { if (pos) pm[id] = pos; else delete pm[id]; }
      uiSet('deskIconPos', pm);
    } else if (op.type === 'move') {
      const names = op._redo?.movedBack || op.names;
      for (const nm of names) {
        const srcNode = fsResolve(st.fs, op.fromDir);
        if (!srcNode) continue;
        const i = srcNode.children.findIndex(x => x.name === nm);
        if (i < 0) continue;
        const [item] = srcNode.children.splice(i, 1);
        withDir(st, op.toDir, ch => ch.push(item));
      }
    }
  });
  undoStack.push(op);             // đối xứng: redo xong lại undo được
  if (undoStack.length > UNDO_CAP) undoStack.shift();
  refreshFilesWin(); renderShell();
}
// P3: NAVIGATION HISTORY thật (Back/Forward/Up như Explorer)
let navBack = [], navFwd = [];

// ═══════════════ ADR-40: EXPLORER TABS (Win11 22H2) ═══════════════
