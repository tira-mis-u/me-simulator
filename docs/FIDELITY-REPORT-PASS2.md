# FIDELITY REPORT — PASS 2 (2026-07-27)

Toàn bộ số đo từ 4 test suite headless (`regression.mjs`, `test-pass2.mjs`, `test-pass2b.mjs`, `test-rsfix2.mjs` — Chrome 151 SwiftShader). **Không mục nào PASS chỉ bằng code.**

## Metrics (theo yêu cầu)

| Metric | Giá trị |
|---|---|
| pageErrors | **0** (cả 4 suite) |
| iconFA | **0** (`fa: 0, fluent: 19, brokenSvg: 0`) |
| snapWorking | **true** (regression: flyout + zone ½ đúng px; pass2: edge-snap + Win+Arrow) |
| desktopSelection | **true** (rubber-band: live 3 icon, giữ sau thả, click nền bỏ chọn) |
| dragDrop | **true** (dragme.txt → DropTest, cây fs mutate thật, sống qua reload) |
| taskbarPreview | **true** (delay 400ms, title đúng, thumbnail = DOM clone thật, click focus) |
| clipboardWorking | **true** (Ctrl+C file → Win+V flyout hiện → click → paste ra "notes - Copy.txt") |

Screenshot: `regression-test.png`, `desktop-selection.png`, `explorer-dragdrop.png`, `taskbar-preview.png`.

---

## PHASE 1 — Regression audit: **KHÔNG regression**, 23/23 checks pass

icons (fa:0/broken:0) · wm (openAnim/min/restore/max/unmax/snapFlyout/snapWorking) · explorer (fsTree/breadcrumb 5 seg/navBtns/propsDialog) · notepad Ctrl+S ghi fs · vscode (activityBar/darkModern rgb(31,31,31)) · taskbar (widgets/taskview) · calendar (realTime=tháng hiện tại/navWorked) · persist qua reload (tree/notepadSave). Không phải sửa gì trước Phase 2.

---

## ✔ Implemented (runtime proof)

### P1a — Rubber-band selection
Kéo trên nền → rectangle `#rubberBand` (viền + nền accent như Win11); icon giao vùng highlight **live** khi kéo (đo: `liveCount: 3` giữa chừng); thả giữ selection (`keptAfterRelease: 3`); click nền bỏ chọn (`clearedOnBgClick: true`); drag không mở icon (threshold 4px). Ảnh `desktop-selection.png`.

### P1b — Desktop icon positioning
Icon giờ đặt theo **grid tuyệt đối 76×90** (không còn flex dọc). Kéo icon → ghost mờ → thả snap về ô grid gần nhất → lưu `deskIconPos` IndexedDB. Đo: kéo Calculator → cell `{c:3,r:6}`, style snap `242px/550px` (=14+3·76, 10+6·90 — đúng công thức grid), **sống qua reload** (`iconPosSurvived: true`). Guard `__didDrag` chặn click/dblclick sau drag. Ảnh 2 xác nhận Calculator ở vị trí mới.

### P2 — Explorer drag/drop
HTML5 DnD với MIME riêng `application/x-fs-drag`: kéo file/folder (kéo cả multi-selection), **move mặc định, Ctrl = copy**, drop target highlight (đo: `hadDropTarget: true`), drag preview = ghost icon+tên. Drop vào folder row + sidebar (Desktop/Documents/Downloads/Pictures). Chặn move folder vào con của chính nó; trùng tên → "- Copy (n)". Đo: dragme.txt Documents→DropTest `moved: true`, **reload sống** (`dragDropSurvived: true`). Ảnh `explorer-dragdrop.png` (breadcrumb …› Documents › DropTest, dragme.txt bên trong).

### P3 — Taskbar hover preview + tray overflow
Hover icon app đang chạy **400ms** → card preview: header icon+title+nút ✕ (close thật), **thumbnail = clone DOM cửa sổ thật scale vào 182×102** (nội dung thật, không ảnh fake; app minimized → icon lớn). Đo: `hasTitle/thumbIsClone: true`; click thumbnail → focus + restore (`focusedOnClick: true`); ✕ đóng cửa sổ. Ảnh `taskbar-preview.png`. Chevron ^ → hidden icons flyout (4 tray items).

### P4 — Window snapping refinement
- **Drag-to-edge**: kéo titlebar chạm mép trái/phải → **snap preview mờ** (đo: `previewShown: true`) → thả = snap ½ (đo: `snappedLeftHalf: true`); chạm mép TRÊN → maximize (Win11 behavior).
- **Win+Arrow**: Meta+Arrow + fallback **Ctrl+Alt+Arrow** (browser nuốt phím Win — ghi rõ, không giấu): ←/→ snap nửa (đo: `snapRight: true`), ↑ maximize (`maximize: true`), ↓ restore/minimize (`restore: true`).

### P5 — Clipboard + Win+V history
Ctrl+C/X/V: Explorer (files, đã có từ trước — regression pass), Notepad + VS Code (native textarea/CodeMirror + menu Edit đẩy vào history). **Clipboard history flyout** (Win+V / Ctrl+Alt+V): tối đa 15 entry (file + text), click entry file → nạp clipboard → paste được (đo: `pasteFromHistory: true` — "notes - Copy.txt" xuất hiện); click entry text → ghi navigator.clipboard. Text-entry persist IndexedDB (`clipHistorySurvived: true`).

### P6 — Explorer fidelity
- **View modes**: Large/Medium icons + Details qua menu View (checkmark trạng thái thật, persist `filesView`). Đo: `largeIcons: true` (tile layout render).
- **Column resize**: kéo mép cột Date/Type (60–300px), live update head+rows, persist `colWidths`.
- **Search trong folder**: box search thật ở crumb bar, lọc theo tên debounce 220ms (đo: `searchFiltered: true`), đổi folder tự xóa query.
- **Undo Ctrl+Z**: stack 30 op — hoàn tác **delete** (kéo từ Trash về đúng dir), **rename** (đảo tên), **move** drag-drop (đảo chiều). Đo: Del dragme.txt → biến mất → Ctrl+Z → quay lại (`undoWorks: true`).

### P7 — Settings / shell polish
- **Settings toggles THẬT**: switch Win11 (knob trượt) cho Notifications/Night light/Transparency/Animations — persist IndexedDB (`toggleFlipped: true`, `togglesSurvived: true`) và **có tác động thật**: Transparency off → tắt toàn bộ backdrop-filter, Animations off → tắt transition/animation (đo: `effectApplied: true`). Trang Settings đang mở persist.
- **Start pinned**: thứ tự persist (`startPinned`, 10 app) + **kéo sắp xếp lại** bằng DnD (đo: kéo Edge lên trước Calc → `reordered: true`, sống qua reload).
- **Start Recommended = recent files THẬT**: mở file qua Explorer → track `recentFiles` → hiện trong Start với thời gian tương đối (đo: `tracked/shownInStart: true`). Hết hard-code notes/project.
- **Recent searches**: chọn kết quả search → lưu; mở lại search (box tự trống — fix trong pass) → recent hiện với icon đồng hồ, click điền lại query (đo 3/3: `emptyBoxOnReopen/recentShown/clickRefills: true`, persist qua reload).

## ◐ Partial (ghi rõ giới hạn)

- **Win+V / Win+Arrow**: phím Win thật bị OS/browser chặn ngoài pointer-lock — Meta được lắng nghe nhưng fallback tin cậy là Ctrl+Alt+V / Ctrl+Alt+Arrow. Hành vi flyout/snap đúng spec; tổ hợp phím khác Windows thật.
- **Taskbar preview thumbnail**: DOM clone scale (nội dung thật, cập nhật lúc mở preview) — không phải live video stream như DWM. Không capture được iframe cross-origin bên trong (Edge app hiện khung trống trong thumb).
- **Clipboard history**: entry file sau reload chỉ còn label (data file không serialize để tránh phình DB — click không paste được nữa, giống Win+V mất pin sau reboot); entry text giữ nguyên đầy đủ.
- **Tray overflow**: flyout 4 icon tĩnh disabled — đúng UI, không có app tray thật đứng sau.
- **Rubber-band**: chỉ trên desktop, chưa có trong Explorer file list.

## ✖ Missing (không giấu)

- Snap Assist (gợi ý cửa sổ lấp zone còn lại sau khi snap)
- Kéo icon desktop vào nhau/vào folder (drop icon lên Recycle Bin = delete)
- Rubber-band trong Explorer
- Group by trong Explorer (P6 mục 3 — chưa làm, chỉ có sort; ghi nhận nợ)
- Notepad Save-prompt khi đóng cửa sổ dirty
- Notification Center gộp với Calendar flyout

Ưu tiên đợt sau: Group by (nợ P6) → rubber-band Explorer → drop-lên-Recycle-Bin → Snap Assist.
