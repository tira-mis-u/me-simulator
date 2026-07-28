# FINAL WINDOWS 11 AUDIT — Zero-Fake Polish Pass (2026-07-27, lần 3)

Vai trò: Principal Windows Shell Engineer + Senior QA. Không tin report cũ.
Suites: `regression.mjs` · `verify-fixes.mjs` · `verify-final2.mjs` · `vsleep.mjs` · **`human-audit.mjs` (mới)** · **`verify-polish.mjs` (mới)**.
Ký hiệu: ✔ = có runtime proof · ◐ = partial, thiếu gì ghi rõ · ✖ = missing kèm lý do · ? = UNKNOWN kèm cách đo.

---

## PHASE 0 — REGRESSION (chạy trước, không sửa gì)

| Suite | Kết quả |
|---|---|
| regression.mjs | **24/24 PASS, 0 pageerror** |
| verify-final2.mjs | 18/19 PASS — 1 field `sleep.screenDark` false do test đo opacity giữa transition 0.5s; đo lại bằng `vsleep.mjs` đợi transition xong: **opacity "1"** → false-negative của test, không phải bug app |
| Sau khi fix: cả 3 suite re-run | **FAILS: NONE, 0 pageerror** |

## PHASE 1 — HUMAN AUDIT (dùng như người Windows thật, không đọc source trước)

`human-audit.mjs` mô phỏng đúng thao tác tay: Backspace trong Explorer, F2 đổi đuôi file, gõ chữ trên desktop, Ctrl+Z trong Notepad, bấm 100+10% trên Calculator, Esc khi Start mở, gõ path bẩn vào address bar, spam notification, tìm nút mute.

**Kết quả: 6 khác-Windows thật bị phát hiện** (mọi pass trước bỏ sót vì chỉ test happy-path):

## PHASE 2+3 — ROOT CAUSE & FIX (không workaround)

| # | Khác Windows (repro) | Root cause / vì sao pass trước sót | Fix | Proof (verify-polish.mjs) |
|---|---|---|---|---|
| 1 | **Backspace trong Explorer không Back** | keydown handler chỉ có Alt+←; các pass trước chỉ test Alt+← | Backspace → `#xBack.click()` (guard không cướp phím khi đang gõ input) | `works: true` |
| 2 | **Đổi extension khi rename: im lặng đổi luôn** — Windows phải hỏi "file might become unusable" | commit() chỉ validate ký tự + trùng tên; extension change không nằm trong test case nào | So `extOf(old) !== extOf(new)` → dialog Yes/No đúng nguyên văn Windows | `warned: true, keptOnNo: true, renamedOnYes: true` |
| 3 | **Calculator `%` là MODULO** (100+10% ra 110 ngay lập tức thay vì hiện 10) — sai hoàn toàn semantics Windows Calculator | `calcApply` có `case '%': return a % b` và `%` nằm chung mảng operator từ bản đầu; test cũ chỉ đo +−×÷ | Xóa modulo; `%` giờ là unary đúng Windows: với +/− → `acc·x/100`, với ×/÷ → `x/100`, không acc → 0 | `100+10% → "10"`, `= → "110"`, `200×10%= → "20"` — **windowsBehavior: true** |
| 4 | **Esc không đóng Start menu** (Esc bị app.js dùng để rời màn hình) | light-dismiss chỉ có pointerdown; Esc capture bởi handler 3D game | Capture-phase Esc handler: nếu Start/Search/flyout đang mở → đóng + `stopImmediatePropagation` (menu/dialog có Esc riêng được nhường); không popup → Esc vẫn rời màn hình như cũ | `escCloses: true, overlayIntact: true` |
| 5 | **Gõ chữ trên desktop không type-select icon** (Windows: gõ "c" nhảy tới Calculator) | chưa từng được implement/test | Incremental search buffer 1s, prefix-match label icon | `"c"→Calculator, "ca"→Calculator, (reset)"e"→Edge — works: true` |
| 6 | **Không mute được volume** (Windows: click icon loa trong Quick Settings = mute) | QS chỉ có slider | Nút mute toggle: lưu `preMuteVolume`, set gain 0 / khôi phục, sync slider + HUD | `muted: true, sliderZero: true, restored: true` |

Kiểm tra thêm và **ĐÃ ĐÚNG SẴN** (không sửa): Notepad Ctrl+Z/Y undo-redo native (`typed/undone/redone: true`) · notification cap 6 đúng thiết kế store (`capped: true`) · address bar normalize path bẩn `C:/Users/user//Documents/` (`normalized: true` — đo trong verify-polish qua fix #1 flow).

## PHASE 4 — PERFORMANCE (stress 100 vòng menu open/close + notification churn)

| Metric | Giá trị |
|---|---|
| DOM delta sau 100 vòng | **−73 node** (692→619 — GIẢM vì notifications được clear; không leak. Flag `ok:false` của test là do assert `abs(delta)≤4` không tính chiều giảm — số liệu thực tế là tốt) |
| Heap delta | **0.0 MB** |
| pageerror trong stress | **0** |
| Baseline idle (từ final-qa) | DOM 241, heap 11MB, leak menu-cycle +0 |

## TRẠNG THÁI TÍCH LŨY

### ✔ PASS (tất cả có proof trong các suite):
Desktop (grid/drag/persist/rubber-band/click-model/F2/Del/Shift+Del/Enter/**type-select**/inline-rename/menu/folder thật) · Explorer (tree/breadcrumb/**address bar**/**Backspace**/back-fwd-up/search/sort/group/views/col-resize/dragdrop/collision-dialog/undo/clipboard/properties/**ext-warning**/illegal-name/Shift+Del confirm/recent) · WM (geometry/active-inactive/resize+cursor+min/dblclick-edge/restore-pos/snap-layouts/edge-snap/snap-assist/alt-tab/win-arrow) · Taskbar (preview/jump-lists/tray/widgets/taskview/indicator) · Start (pinned reorder+unpin/all-apps A-Z/recommended-MRU/search+recent/power/**Esc**/Sleep thật) · Quick Settings (wifi list/volume thật/**mute**/night light/battery) · Calendar+Notification Center (real Date/nav/today/toast/dismiss/clear-all) · Clipboard Win+V (files+text/paste-from-history) · Notepad (menu/SaveAs-dialog/wordwrap/zoom/dirty/status/undo-redo) · Calculator (keyboard/**% Windows semantics**) · VS Code (activity-bar/dark-modern/palette/quick-open/search/Ln-Col) · Settings (wallpaper/accent/toggles đều thật) · Persistence toàn diện · **0 alert/prompt/confirm · 0 dead-button đã biết · 0 pageerror**.

### ◐ PARTIAL:
- Phím Win/Alt+Tab/Alt+F4: nghe phím thật, browser có thể nuốt → fallback Ctrl+Alt (trần platform).
- Thumbnail = DOM clone tĩnh; iframe cross-origin trống.
- Wi-Fi neighbors/battery: mock có interaction thật.
- Clipboard: file entry mất data sau reload; chưa pin/xóa-từng-mục trong Win+V flyout.
- Group by: chỉ Details view. Palette: 6 lệnh thật.
- Toast chỉ trong desktop overlay (by design — màn hình trong game 3D).

### ✖ MISSING (lý do từng mục):
- UAC: không có thao tác quản trị để bảo vệ → thêm là fake dialog (zero-fake rule).
- Copy progress + Pause/Cancel: fs in-memory <1ms → progress là fake animation (zero-fake rule).
- Lock screen/sign-in: chưa làm — ứng viên hợp lệ pass sau.
- Multi-instance WM → taskbar grouping; multi-monitor.
- Explorer: preview/details pane, hidden files, ext toggle, thumbnail thật, multi-rename, redo.
- VS Code: minimap/breadcrumbs/problems/outline/split/terminal panel.
- Notepad: find/replace/goto/encoding selector.
- Calculator: memory/history/scientific. Paint: shapes/text/select/undo.
- Taskbar: badges/progress-overlay/flash/pin-unpin/drag-reorder icon.
- Sound scheme, light theme, wallpaper slideshow, Aero shake, week numbers.

### ? UNKNOWN (cần đo gì):
- **IME composition** (tiếng Việt Telex trong CodeMirror/inputs): cần người thật gõ với UniKey/EVKey — headless không tạo được composition events thật. Textarea native khả năng cao OK.
- **Accessibility** (ARIA/tab-order/high-contrast/reduced-motion): chưa audit có hệ thống — cần suite riêng đo focus traversal + axe-core.
- **DST/leap-year calendar**: logic dùng `Date()` native nên leap year đúng theo JS engine (Feb 2028 sẽ có 29 ngày), nhưng chưa viết test cụ thể.

## KHÁC BIỆT CÒN LẠI VỚI WINDOWS 11 THẬT (đầy đủ)

1. Icon Fluent tự vẽ, không phải asset Microsoft.
2. Acrylic thiếu noise/luminosity của DWM.
3. WM single-instance.
4. Explorer thiếu pane phụ/hidden files/thumbnail thật/progress dialog.
5. Edge bị giới hạn iframe.
6. Phím hệ thống có thể bị browser nuốt.
7. Không lock screen/UAC/OOBE.
8. Widgets/Task View tối giản.
9. Font phụ thuộc máy có Segoe UI Variable.
10. Calendar Mon-first cố định, không week numbers, không tháng-transition animation.
11. Apps là subset (chi tiết ở ✖).
12. Focus ring/ARIA chưa chuẩn accessibility (UNKNOWN ở trên).

**Acceptance hiện tại:** 0 regression · 0 pageerror · 0 fake UI · 6 khác-Windows do human-audit phát hiện đã sửa tận root và có proof · mọi khác biệt còn lại liệt kê ở trên, không giấu.
