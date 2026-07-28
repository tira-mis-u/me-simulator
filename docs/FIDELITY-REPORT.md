# WINDOWS 11 FIDELITY REPORT — Follow-up Pass (2026-07-27)

Quy ước: ✔ = runtime chứng minh · ◐ = một phần · ✖ = thiếu.
**KHÔNG có mục nào PASS chỉ bằng source-read.** Toàn bộ số đo lấy từ 3 test suite headless
(`test-p0-p8.mjs`, `test-fix2.mjs`, `test-shots3.mjs` — Chrome 151 SwiftShader) + 3 screenshot.

## Số đo tổng (Final verification theo yêu cầu)

| Metric | Kết quả |
|---|---|
| pageErrors | **0** (cả 3 suite) |
| oldIconSystemCount (FA trong DOM shell) | **0** |
| fluentIconCount (SVG .fic trong DOM lúc đo) | **19** (desktop idle; tăng theo UI mở) |
| fluentIconCoverage | **100%** DOM shell — không còn `<i class="fa-*">` nào render trong #screenEl |
| snapLayoutWorking | **true** (zone 2/3+1/3 phải: got=expected=1044,0,522,807 px) |
| explorerNavigationWorking | **true** (7/7: folderCreated, navigatedIn, emptyShown, up, back, fwd, breadcrumbClick) |
| propertiesDialogWorking | **true** (dialog surface, General tab, Type/Location/Size/Modified — không alert) |
| keyboardShortcutCoverage | Notepad Ctrl+S/O/N/±zoom/F5 ✔ đo Ctrl+S · Calc full keyboard ✔ đo 7*8=56, ⌫ 123→12 · Explorer Ctrl+A/X/C/V, F2, Del, F5, Alt+←→↑, Alt+Enter, Ctrl+Shift+N, Ctrl+W ✔ đo Ctrl+A |
| measureStyleDifference (active/inactive) | **true** — shadow 0.5/50px→0.28/20px, title #1a1f26→45% alpha, cap opacity 1→0.5 |

Screenshot: `audit-desktop.png`, `audit-start.png`, `audit-explorer.png`, `audit-snap.png`.

---

## P0 — Icon system ✔ (evidence: audit-start.png, audit-explorer.png, đếm DOM)

- `fluent.js` mới: **74 mono icon** (stroke 1.7, round cap — dáng Segoe Fluent) + **19 color icon** (folder gradient vàng, Recycle Bin có trạng thái đầy/rỗng, Edge wave xanh, Terminal tile tối, VS Code mark, Calculator, Photos 4 cánh màu, taskmgr, file txt/img/code, This PC, Widgets 4 ô màu).
- Đã thay ở: desktop icons, taskbar, Start pinned/recommended/power, search panel, context menu (icon + check + chevron), Explorer toolbar/sidebar/breadcrumb/hàng file, caption buttons (min/max/restore/close vẽ stroke 1.4 như Segoe MDL2), tray (ethernet/nonet/volume/battery), Edge chrome, Terminal tab, Notepad, Photos, Settings, Task Manager (rail/process/startup/services), VS Code (activity bar/tabs/files), Paint toolbar, snap flyout, calendar.
- Đo: `oldIconSystemCount: 0`, `fluentIconCount: 19` idle.
- ◐ Ghi chú trung thực: đây là bộ SVG tự vẽ THEO PHONG CÁCH Fluent (không phải asset chính chủ Microsoft — không thể bundle hợp pháp). Dáng stroke/tỷ lệ/màu bám Fluent; một số icon màu (Paint palette, Notepad) là interpretation.

## P1 — Snap Layouts ✔ (evidence: audit-snap.png + số đo px)

- Hover nút maximize **600ms** → flyout 4 layout (½+½, ⅔+⅓, 3 cột, ½+¼+¼) = **10 zone** (đo: layouts:4, zones:10).
- Zone hover xanh accent #0067c0; click → cửa sổ snap đúng fraction của work area (màn trừ taskbar 48px) với animation 180ms cubic-bezier(.1,.9,.2,1).
- **Đo pixel:** click zone phải layout ⅔+⅓ → `got {l:1044,t:0,w:522,h:807}` = `expected` (sai số 0px). `snapLayoutWorking: true`.
- Flyout kẹp bounds màn ảo, tự đóng khi rời chuột 350ms / click ngoài / bấm max.
- Vị trí sau snap được persist (winpos IndexedDB).
- ✖ còn thiếu so Win11 thật: drag-to-edge snap, Win+mũi tên, "snap assist" gợi ý cửa sổ lấp zone còn lại (Medium).

## P2 — Window Manager ✔

- **Active/inactive** (đo sau khi transition xong): `measureStyleDifference: true` — inactive: title 45% alpha, caption 50% opacity, icon 55%, shadow 0.28/20px vs active 0.5/50px.
- **Default geometry riêng từng app** (đo runtime): Calculator **330×510** (Win11 thật ~330×540), Explorer **860×560**, Terminal 740×420, Notepad 620×460, VS Code/Edge 900×600 — mở giữa màn + cascade 26px. Không còn "một size cho tất cả".
- Giữ từ pass trước (đã có runtime proof): resize 8 cạnh/góc, max⇄restore icon, double-click titlebar, winpos persist.

## P3 — Explorer ✔ (7/7 navigation checks + persistence)

- **fs = CÂY THẬT** (`state.js`): node `{name,type:'file'|'folder',content|children,mtime}`, path `Documents/Sub/...`; helpers `fsResolve/fsList/fsParent`; **fsMigrate** tự nâng dữ liệu phẳng cũ trong IndexedDB của người chơi hiện hữu.
- **Navigation:** Back/Forward = history stack thật; Up = fsParent; breadcrumb từng segment click được (đo: click "Documents" thoát khỏi subfolder). Nút disabled đúng trạng thái stack.
- **Folder:** New > Folder (menu nền + toolbar + Ctrl+Shift+N) → inline rename; double-click vào trong; folder luôn sort trên file (Explorer behavior); Type = "File folder", Size trống.
- **Desktop = filesystem surface thật:** `fs.Desktop` folder riêng; New trên desktop → icon hiện NGAY trên desktop; file desktop có đủ context menu/open/rename/delete; paste vào Desktop.
- **Properties = dialog Windows** (đo 6/6): titlebar kéo được, tab General (Security/Details disabled — không fake), icon + name, Type of file, Opens with, Location, Size KB+bytes, Modified, Attributes, OK/Cancel/Apply. `alert()` đã bị xóa khỏi mọi đường Properties.
- **Persistence (đo qua reload):** `fsIsTree: true`, `folderSurvived: true`, `notepadEditSurvived: true`.
- Recycle Bin: item nhớ `origin` — Restore trả về ĐÚNG folder gốc (kể cả Desktop), origin mất thì về Documents.
- ✖ còn thiếu: rubber-band selection, drag-drop file, view Icons/List, column resize, Undo, search trong folder (Medium — đợt sau).

## P4 — Notepad ✔ (đo: fileMenuOpens, ctrlSSaved, hasStatusBar đều true)

- Menu bar THẬT: **File** (New/Open…/Save/Save as…/Exit — Open liệt kê Documents), **Edit** (Undo/Cut/Copy/Paste/Delete/Select all/Time-Date F5), **View** (Zoom in/out/reset, Status bar toggle, Word wrap).
- Shortcuts đo/triển khai: Ctrl+S (đo: content ghi vào fs), Ctrl+Shift+S, Ctrl+O, Ctrl+N, Ctrl+±/0 zoom, F5 timestamp. Ctrl+Z/X/C/V/A là hành vi textarea native (đúng bản chất).
- **Đổi hành vi cho ĐÚNG Notepad 11:** gõ = dirty ● (không autosave nữa — pass trước autosave là SAI spec Notepad); status bar Ln/Col + zoom% + CRLF + UTF-8.
- ✖ Save as dùng `prompt()` (chưa có file-picker dialog — Low); ✖ không hỏi "Save changes?" khi đóng khi dirty (Medium).

## P5 — Calculator ✔ (đo: 7*8 Enter = "56", 123⌫ = "12")

- Keyboard đầy đủ: số 0-9, `+ - * /`, Enter/= , Backspace, Delete=CE, Esc=C, `%`, `.`/`,`, r=1/x, q=x², @=√, F9=± (đúng map Calculator Windows).
- Default size 330×510 (đo) — không còn mở to như Explorer.
- ✖ còn thiếu: menu Standard/Scientific, Memory M+/MR, History panel (Medium).

## P6 — VS Code ✔ (đo: activityBar true, 6 icon, bg rgb(31,31,31), searchPanel true)

- **Activity Bar** 44px trái: Explorer/Search/Source Control/Run/Extensions + gear dưới cùng; indicator 2px trái + trắng khi active — đúng anatomy VS Code.
- Search panel TÌM THẬT trong workspace (query → file:line, click nhảy tới file). SCM/Run/Extensions hiện placeholder ĐÚNG NGUYÊN VĂN VS Code khi trống ("doesn't have a git repository", "create a launch.json file") — không fake data.
- **Theme Dark Modern** thay oneDark: bg #1f1f1f (đo), keyword #569cd6, control #c586c0, string #ce9178, comment #6a9955, function #dcdcaa, type #4ec9b0, variable/property #9cdcfe, number #b5cea8, selection #264f78, status bar #0078d4 — palette từ dark_modern.json.
- ✖ còn thiếu: minimap, Command Palette, Ctrl+P quick open, breadcrumb (Medium).

## P7 — Taskbar ✔ (đo: hasWidgets true, hasTaskView true)

- Layout đúng thứ tự Win11 (đo DOM): **Start · Search · Task View · Widgets · pinned apps** · tray.
- Task View click → danh sách cửa sổ đang mở (focus khi chọn) — KHÔNG fake thumbnail. Widgets click → panel ngày + thời tiết theo state phòng.
- ◐ Task View/Widgets là bản tối giản: không có grid thumbnail/feed tin thật (đúng tinh thần "không fake cái không làm được").

## P8 — Calendar flyout ✔ (đo 6/6: surface riêng, header, nav, today, July→August)

- `.cal-flyout` surface riêng (KHÔNG phải context menu — đo `isDedicatedSurface: true`): header thứ-ngày-tháng đầy đủ, month title + nút ‹ › điều hướng (đo: July 2026 → August 2026), grid Mo-Su, ngày tháng trước/sau mờ, today tròn accent, hover tròn, light-dismiss, animation slide-up 160ms.
- Mở lại luôn về tháng hiện tại (đúng Win11).
- ✖ không có notification center phía trên flyout (Medium — Win11 gộp).

---

## Còn lại sau pass này (trung thực, xếp hạng)

**High:** rubber-band selection + drag-drop trong Explorer/desktop; taskbar hover preview; Start gõ-là-search; drag-to-edge snap.
**Medium:** Quick Settings panel thật; minimize-về-icon animation; VS Code Ctrl+P/palette; Explorer view modes/Undo; Recycle Bin confirm dialog; Notepad save-prompt khi đóng; Calc Memory/History; notification center.
**Low:** Alt+F4, Aero shake, jump list per-app thật, font Segoe UI Variable bundle.
