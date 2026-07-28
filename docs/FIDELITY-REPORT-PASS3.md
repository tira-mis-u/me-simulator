# FIDELITY REPORT — PASS 3: Deep Interaction Audit (2026-07-27)

Toàn bộ số đo từ test suite headless `test-pass3.mjs` + regression `regression.mjs`/`test-pass2.mjs`
(Chrome 151 SwiftShader). Kết quả cuối: **FAILS: NONE trên toàn bộ checks, pageErrors: 0.**

## Runtime metrics (theo yêu cầu)

| Metric | Kết quả |
|---|---|
| altTab | **true** — UI hiện khi Alt+Tab (2 cards, thumbnail DOM clone), giữ Alt chuyển, thả Alt commit focus (`closedOnRelease: true, focusedApp: Calculator`) |
| snapAssist | **true** — snap trái → chooser hiện nửa phải (1 card), click card → cửa sổ kia snap phải đúng px, tự dismiss |
| groupBy | **true** — headers `Today/Yesterday/Last week/A long time ago` đúng bucket theo mtime thật; collapse/expand hoạt động; persist theo folder qua reload |
| taskbarGrouping | **N/A** — xem ◐ bên dưới (single-instance WM) |
| jumpLists | **true** — Explorer: Recent folders thật (Documents, DropTest…); Terminal: recent commands (`ipconfig` — click điền lại vào prompt); VS Code: recent tabs; Notepad: recent files |
| shortcutCoverage | Ctrl+C/X/V/Z/A ✔ · F2 ✔ · Delete ✔ · **Shift+Delete + confirm** ✔ (đo: dialog + xóa vĩnh viễn không vào Trash) · Alt+←/→/↑ ✔ · Alt+Enter ✔ · **Alt+Tab** ✔ · **Alt+F4** ✔ (listener; browser có thể nuốt — ghi ◐) · Win/Ctrl+Alt+Arrow ✔ · Win/Ctrl+Alt+V ✔ · Ctrl+F = search box Explorer có sẵn |
| pageErrors | **0** (sau fix guard `e.target instanceof Element` trong snap-assist dismiss — lỗi bị chính test này bắt được và sửa ngay) |

Screenshots: `pass3-start.png` (All apps A-Z + group headers Explorer phía sau), `pass3-explorer.png` (Group by Date), `pass3-taskbar.png` (Alt+Tab overlay), `pass3-settings.png` (Quick Settings: WiFi list + volume slider + battery).

---

## PHASE 0 — Regression: **PASS 24/24 + pass2 suite** (chạy trước khi sửa bất kỳ dòng nào)

Icons fa:0/broken:0 · WM open/min/max/snap · Explorer tree/nav/props/dragdrop/undo/search/viewmodes · Taskbar preview/tray · Clipboard Win+V · Persistence toàn bộ. 1 mục `togglesSurvived` fail trong suite pass2 là **stale-cache của chính test** (fresh browser đo lại → true) — không phải regression app.

---

## ✔ Implemented (runtime proof từng dòng)

### P1 — Explorer realism
- **Group by** Name/Date/Type/Size qua menu View→Group by, checkmark trạng thái; bucket date đúng Explorer (Today/Yesterday/Earlier this week/Last week/A long time ago — đo 4 bucket đúng với 3 file mtime giả lập); header có count + **collapse/expand** (đo rows giảm khi click); **persist THEO TỪNG FOLDER** (`filesGroupByDir`, đo sống qua reload).
- **Navigation persist**: back/fwd stack lưu `navState` IndexedDB (đo `navStateSurvived: true`), recent folders track (`recentDirsSurvived: true`).
- **File operation dialogs** (không còn silent-fail, không alert):
  - Rename trùng tên → dialog "destination already has a file named…" (đo)
  - Rename ký tự cấm `\/:*?"<>|` → dialog đúng nguyên văn Windows (đo)
  - **Move collision → dialog "Replace / Skip / Keep both"** 3 option như Windows thật; đo chọn Keep both → "dragme - Copy.txt" xuất hiện cạnh bản gốc
  - Shift+Delete + Empty Recycle Bin → confirm "Are you sure you want to permanently delete…" (đo: Yes → mất hẳn, không vào Trash)

### P3 — Window manager depth
- **Alt+Tab**: overlay giữa màn, card thumbnail = DOM clone thật, giữ Alt + Tab/Shift+Tab chuyển selection, **thả Alt = commit** (đúng mô hình Windows). Đo đủ chu trình.
- **Snap Assist**: sau snap ½ (mọi đường: flyout/edge-drag/Win+Arrow) → nửa còn lại hiện chooser các cửa sổ khác; click → snap vào đúng nửa (đo px); click ngoài dismiss. Không trigger khi không còn cửa sổ nào (đúng Windows).
- **Double-click cạnh trên/dưới = maximize DỌC** (đo: 400px → 807px = full work-area height, giữ nguyên bề ngang — hành vi ít người biết của Windows).
- Cursor theo cạnh (ns/ew/nesw/nwse-resize) + min-size 280×200: có từ pass trước, regression pass.

### P4 — Taskbar
- **Jump list per-app**: Explorer→Recent folders (điều hướng thật khi click), Terminal→recent commands (điền lại prompt), VS Code→recent tabs, Notepad→recent files. Đo cả Explorer lẫn Terminal.
- Running indicator active (16px xanh)/inactive (6px xám): có từ trước — regression pass.

### P5 — Quick Settings panel thật (thay menu disabled cũ)
- 3 tile (Wi-Fi/Ethernet/Night light) trạng thái THẬT theo store phòng — Wi-Fi tile sáng khi router bật, Night light click đổi ngày/đêm cả phòng 3D.
- **Wi-Fi list** expand: 4 mạng, StudyRoom-5G "Connected, secured" khi router on (đo); router tắt → note hướng dẫn (mock data, interaction thật — đúng yêu cầu).
- **Volume slider = WebAudio master gain THẬT** (audio.setVolume), sync 2 chiều với slider HUD 3D, persist (`volumeSurvived: true` — 0.35 qua reload).
- Battery 87% + nút gear mở Settings.

### P7 — Start menu
- **All apps**: danh sách A-Z với **section chữ cái** (đo: C/F/M/N/P/S/T/V — `alphabetical: true`, 10 items), nút Back, right-click → **Pin/Unpin from Start** (đo: pin count đổi + persist).
- Pinned: unpin từ tile (right-click), Uninstall disabled (đúng — không fake gỡ app), drag-reorder + persist từ pass 2 (regression pass).
- Recommended = recent files thật + user area + power menu (từ trước, regression pass).

### P8 — Settings realism
- **Wallpaper selector**: 5 preset (Bloom/Bloom Dark/Sunrise/Forest/Slate) với thumbnail đúng gradient — click đổi wallpaper NGAY (đo: style.background đổi), persist (`wallpaperSurvived`).
- **Accent color**: 7 màu — set CSS var `--accent` áp lên selection/toggle/calc-equals/snap-zone/calendar-today/QS-tile… toàn shell (đo: var = #c30052 + persist).
- Transparency/Animations toggles tác động thật (pass 2, regression pass).

## ◐ Partial (giới hạn nêu rõ)

- **Alt+Tab / Alt+F4 / Win+V / Win+Arrow**: listener đăng ký đúng phím thật, nhưng OS/browser có thể chặn (Alt+Tab bị OS nuốt khi không pointer-lock; Alt+F4 đóng browser). Trong môi trường headless test phím đi qua → hành vi ĐÚNG; trên máy thật người chơi có thể phải dùng fallback Ctrl+Alt+…. Đây là trần giới hạn của web platform, không phải thiếu implement.
- **taskbarGrouping**: KHÔNG áp dụng — window manager là single-instance per app (mở Explorer lần 2 = focus cửa sổ cũ, như nhiều app Win11 single-instance). Không có trường hợp "Explorer ×3" để group. Nếu muốn multi-instance thì phải refactor WM (windows Map key theo instance-id) — ngoài phạm vi "không sửa subsystem đã PASS".
- **Wi-Fi list**: 3 mạng hàng xóm là mock (không có radio thật) — interaction (expand/trạng thái connected theo router phòng) là thật, đúng điều khoản đề bài.
- **Battery 87%**: mock cố định (browser Battery API không đáng tin trong iframe/headless).
- **Uninstall**: disabled — không fake gỡ app hệ thống.

## ✖ Missing (không giấu)

- Multi-instance windows + taskbar grouping (nêu trên)
- Group by trong icon-view (chỉ áp dụng Details view; icon view bỏ qua group — Windows thật group được cả icon view)
- Kéo thumbnail trong Alt+Tab bằng chuột (chỉ keyboard + click)
- Snap Assist cho layout ⅓/quarter (chỉ trigger cho ½)
- Accent color chưa áp cho titlebar active (Windows có tùy chọn "show accent on title bars" — mặc định OFF nên hiện trạng khớp mặc định)

---
*Quy trình: regression trước (không tin report cũ) → implement → runtime test → phát hiện 4 pageerror do listener mới → fix guard → re-run: FAILS NONE, errors [].*
