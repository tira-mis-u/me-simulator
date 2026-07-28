# DESKTOP SHELL — HUMAN AUDIT (2026-07-27)

Phạm vi: CHỈ Desktop Shell. Không sửa code. Không tin verify cũ — mọi kịch bản tự thao tác lại
bằng runtime (suite `audit-deskshell-human.mjs` + 3 repro chuyên biệt). 0 pageerror trong toàn bộ audit.

## KẾT QUẢ TỔNG: 40 kịch bản quan sát — 33 khớp Windows 11, **7 khác biệt** (0 Critical, 2 High, 3 Medium, 2 Low)

---

## CÁC KHÁC BIỆT PHÁT HIỆN (đã repro từng cái, không suy diễn)

### ISSUE-1 · Kéo 1 icon trong multi-selection chỉ kéo MỘT icon — **High**
- **Repro:** Ctrl+A chọn 9 icon → pointerdown trên alpha.txt → kéo tới (900,500) → thả.
- **Windows 11:** kéo một icon thuộc selection kéo **cả selection** (9 icon di chuyển giữ nguyên hình dạng tương đối, ghost đếm số item).
- **Actual (đo):** `movedCount: 1` — chỉ alpha.txt di chuyển, 8 icon còn lại đứng yên; selection không bị phá nhưng bị bỏ rơi.
- **Root cause nghi:** handler drag per-icon trong renderShell chỉ mutate `posMap[b.dataset.iconId]` của chính icon nhận pointerdown; không kiểm tra `deskSelection.has(id)` để mở rộng phạm vi kéo.
- **Subsystem:** Desktop Shell — drag system.

### ISSUE-2 · Nhấn Space làm hỏng incremental search kế tiếp — **Medium** (đã repro chính xác)
- **Repro:** click chọn 1 icon → nhấn `Space` (plain) → trong vòng 1s gõ `g` (mong nhảy tới gamma.png).
- **Windows 11:** Space không phải ký tự type-select (nó là select/toggle); gõ `g` sau đó nhảy đúng tới gamma.
- **Actual (đo `repro-typesel2`):** selection vẫn ở "Recycle Bin" — vì `deskTypeHandler` nhận `e.key === ' '` (length 1) nạp vào buffer → buffer `' g'` không prefix-match tên nào.
- **Root cause:** `deskTypeHandler` không loại trừ `' '`; đồng thời `deskKeyHandler` xử lý Space nhưng không chặn nó lan sang type-select buffer (hai handler cùng ăn một phím).
- **Subsystem:** Desktop Shell — keyboard.
- Ghi chú: false-negative `k_typeSelect.first` trong suite chính là hệ quả của đúng bug này (chuỗi phím trước đó có Space); gõ sạch thì type-select đúng (`repro-typesel`: 'c' → Calculator ✔).

### ISSUE-3 · Không có Redo (Ctrl+Y) — **Medium**
- **Repro:** Delete zzz-new.txt → Ctrl+Z (quay lại ✔) → Ctrl+Y.
- **Windows 11:** Ctrl+Y redo lại thao tác Delete.
- **Actual (đo):** `redoWorked: false` — file vẫn còn; Ctrl+Y không bound.
- **Root cause:** `undoStack` một chiều, `doUndo()` pop mà không đẩy vào redo stack; không có listener Ctrl+Y.
- **Subsystem:** Desktop Shell (dùng chung undo stack với Explorer — sửa sẽ chạm cả hai; ghi nhận để làm trong pass được phép).

### ISSUE-4 · PageUp/PageDown không di chuyển focus — **Low**
- **Repro:** chọn icon đầu → PageDown.
- **Windows 11:** focus nhảy về icon cuối cột/trang hiện tại.
- **Actual (đo):** `reacts: false` — focus đứng yên (phím không được xử lý, không crash).
- **Root cause:** `deskKeyHandler` chỉ bắt Arrow/Home/End, thiếu nhánh PageUp/PageDown.
- **Subsystem:** Desktop Shell — keyboard.

### ISSUE-5 · Menu không có accelerator key (gõ chữ cái không kích hoạt item) — **Medium**
- **Repro:** mở desktop context menu → gõ `r` (Refresh).
- **Windows 11:** mỗi item có access key; gõ ký tự khớp item duy nhất → thực thi ngay.
- **Actual (đo):** menu vẫn mở (`acceleratorR: false`), phím chữ bị bỏ qua (chỉ ↑↓→←/Enter/Esc/Home/End hoạt động).
- **Root cause:** keydown handler của `buildMenu` không có nhánh ký tự → match label.
- **Subsystem:** Context menu engine (dùng chung toàn shell — thay đổi sẽ vượt phạm vi Desktop Shell; ghi nhận).

### ISSUE-6 · Bản paste không được tự động chọn — **Low**
- **Repro:** chọn alpha.txt → Ctrl+C → Ctrl+V.
- **Windows 11:** sau paste, "alpha - Copy.txt" được **chọn sẵn** (selection chuyển sang item mới).
- **Actual (đo):** `pastedSelected: false` — bản copy xuất hiện đúng ô trống nhưng không được chọn; selection cũ giữ nguyên.
- **Root cause:** `pasteClipboard()` không cập nhật `deskSelection` sau khi push item (nó là hàm chung Explorer/Desktop, không biết surface gọi).
- **Subsystem:** Desktop Shell ↔ clipboard chung.

### ISSUE-7 · Enter với multi-selection chỉ mở file ĐẦU — **High** (một phần là trần kiến trúc)
- **Repro:** chọn e1.txt + e2.txt (Ctrl+click) → Enter.
- **Windows 11:** mở **tất cả** item được chọn (2 cửa sổ Notepad).
- **Actual (đo):** 1 cửa sổ Notepad, chỉ e1.txt (`opensOnlyFirst: true`).
- **Root cause:** `deskKeyHandler` nhánh Enter gọi `openEntry(files[0])`; sâu hơn: WM single-instance không thể mở 2 Notepad — mở tuần tự cũng chỉ còn file cuối. Đây là giới hạn đã ghi trong ARCHITECTURE.md (WM instance model), Desktop Shell chỉ lộ nó ra.
- **Subsystem:** Desktop Shell (trigger) + Window Manager (giới hạn nền).

---

## CÁC KỊCH BẢN KHỚP WINDOWS 11 (đã quan sát, không suy diễn — 33)

**Mouse:** single-click chọn không mở ✔ · slow double-click (800ms) không mở ✔ · double-click mở đúng app ✔ · click nền bỏ chọn ✔ · Ctrl+click cộng dồn + toggle ✔ · kéo ra ngoài mép màn bị kẹp bounds ✔ · drag khi Auto-arrange ON re-compact ✔ · drag khi Align OFF giữ pixel tự do ✔ (verify pass trước, không đổi).

**Keyboard:** Arrow khi chưa có selection → chọn icon đầu + focus rect ✔ · Home/End đúng đầu-cuối grid ✔ · Ctrl+A ✔ · Ctrl+C/V tạo "– Copy" ✔ · Ctrl+X/V ✔ · Ctrl+Z (rename/delete/move) ✔ · Delete → Trash ✔ · Shift+Delete → confirm + xóa vĩnh viễn ✔ · F2 inline rename chọn stem ✔ · Enter mở (single) ✔ · type-select sạch ('c'→Calculator, 'b'→beta sau timeout 1s, đúng cả sau khi sort đổi vị trí) ✔.

**Layout engine:** noOverlap giữ vững qua TOÀN BỘ audit (drag đè ô bận, fast-drag 2-step, thêm icon, xóa, restore, sort, đổi view size, reload — `reloadNoOverlap: true`, resize viewport 1600→1100 — `resizeNoOverlap: true, outOfBounds: 0`) ✔ · icon mới vào ô trống đầu ✔ · restore từ Trash icon quay lại ✔ · vị trí deterministic sau reload ✔.

**Context menu:** mọi entry mutate state thật (View sizes/Auto arrange/Align/Show icons/Sort 4 khóa/Refresh/Paste/Paste shortcut/Undo động/New 5 loại/Terminal/Display/Personalize) ✔ · submenu hover ✔ · keyboard ↑↓ focus ✔ (trừ ISSUE-5).

**Shortcuts:** folder-link mở Explorer đúng path ✔ · file-link mở Notepad đúng file ✔ · broken-link → dialog "changed or moved" ✔ · rename giữ overlay + target ✔ · copy shortcut vẫn là shortcut + giữ target ✔.

**Edge cases:** very fast drag không phá occupancy ✔ · rapid F2-Esc-F2 ✔ · rename trùng tên → dialog, file gốc nguyên vẹn ✔ · illegal name (`< >`) → dialog ✔ · cancel rename (Esc) ✔.

---

## PHÂN LOẠI THEO SEVERITY

| Severity | Issues |
|---|---|
| Critical | — |
| High | ISSUE-1 (multi-drag), ISSUE-7 (Enter multi-open — nền là WM) |
| Medium | ISSUE-2 (Space phá type-select), ISSUE-3 (no redo), ISSUE-5 (menu accelerators — engine chung) |
| Low | ISSUE-4 (PageUp/Dn), ISSUE-6 (selection sau paste) |

**Khuyến nghị trạng thái:** Desktop Shell CHƯA nên freeze cho tới khi xử lý ISSUE-1 và ISSUE-2
(hai cái nằm trọn trong phạm vi subsystem). ISSUE-3/5/7 chạm code dùng chung (undo stack, menu
engine, WM instance model) — cần quyết định phạm vi trước khi sửa. Không sửa gì trong pass này
theo đúng yêu cầu.
