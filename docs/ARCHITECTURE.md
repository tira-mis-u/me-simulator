# ARCHITECTURE DECISION RECORDS — Subsystem Rebuild (2026-07-27)

Thứ tự bắt buộc: Desktop Shell → Explorer+FS → Window Manager → Windows Shell → Applications.
Mỗi subsystem: audit → redesign → implement → verify → FREEZE. Không nhảy chéo.

## ADR-1 — Desktop Shell: Grid Occupancy Engine
**Hiện trạng (audit):** icon có {c,r} persist nhưng KHÔNG có occupancy model — drag snap
`round()` thẳng vào ô đích, hai icon có thể chồng nhau; Sort by trên desktop là action rỗng;
không có Auto arrange / Align to grid.
**Quyết định:** một engine đặt chỗ duy nhất chạy lúc render:
- Grid cols×rows tính từ kích thước màn ảo; ô = đơn vị duy nhất của layout.
- Bất biến: **mỗi ô tối đa 1 icon**. Mọi đường vào (saved pos, drag, auto-assign, sort)
  đều đi qua resolver "ô trống gần nhất theo thứ tự column-major" (đúng flow điền của Windows).
- `Auto arrange` ON → engine bỏ qua saved pos, nén column-major (drag bị engine đặt lại — Windows
  cho reorder khi kéo, ta ghi PARTIAL).
- `Align to grid` OFF → cho phép vị trí pixel tự do `{px,py}` persist (đúng Windows).
- `Sort by` = one-shot arrange: sort danh sách → gán ô tuần tự → persist.
**Persist:** `deskIconPos`, `deskAutoArrange`, `deskAlignGrid`.

## ADR-2 — Explorer: This PC + Drives qua Virtual Path Layer
**Hiện trạng:** fs roots phẳng (Desktop/Documents/Downloads/Pictures/Trash); "This PC" trong
sidebar là item chết; breadcrumb `This PC › C: › Users › user` là chữ trang trí; Desktop ĐÃ được
back bằng fs.Desktop (không phải special-case data, chỉ special-case render — giữ).
**Quyết định:** KHÔNG migrate storage (rủi ro phá persistence người chơi). Thêm **virtual path
layer** trong state.js:
- `fsCanon(path)`: chuẩn hóa `C:/Users/user/X → X`, `\→/`, gộp slash. Mọi navigation đi qua canon
  → một tài nguyên chỉ có MỘT đường dẫn chuẩn ⇒ không có hai bản state.
- `fsResolve` hiểu path ảo: `C:` → cây hệ thống (Program Files/Users/Windows — node readonly
  module-level), `C:/Users/user` → listing 4 root thật (reference cùng mảng children).
- `D:` = **root THẬT mới** trong fs (ghi/xóa được, persist).
- `This PC` = virtual folder render riêng: Folders (4) + Devices and drives (C:, D:) với
  **capacity suy từ dữ liệu thật** (bytes JSON của cây × hệ số + baseline OS — công thức ghi rõ,
  không phải số bịa cố định: xóa/thêm file làm used đổi).
- `fsWritable(path)`: This PC/C:* = false → toolbar/menu/drop/save tự disable (Windows chặn bằng
  ACL; ta chặn bằng writable-gate — khác biệt ghi nhận, không fake UAC).
- `fsParent` ảo-aware: Documents→C:/Users/user→C:/Users→C:→This PC (đúng chuỗi Up của Windows).

## ADR-6 — Explorer Subsystem Completion (pass này)
**Audit hiện trạng:** fs model (canon/virtual/drives/writable-gate) + navigation (breadcrumb/
history/address bar/search) + Details/Medium/Large + group-by Details + file ops đầy đủ + UX
(dnd/inline-rename/multi-sel/properties/dialogs/clipboard) ĐÃ có từ ADR-2. Thiếu so spec Win11:
Home (sidebar item chết), OneDrive (item chết), Tiles view, Filtering, group-by trong icon views,
address-bar autocomplete.
**Quyết định:**
- `Home` = virtual folder (fsCanon/fsResolve/fsParent=null) — render riêng: Quick access
  (5 folder pin) + Recent files (từ uiState recentFiles — dữ liệu thật). Explorer Win11 mặc định.
- `OneDrive` = root THẬT ghi được (như Win11: OneDrive là folder thật trong profile), thêm vào
  USER_ROOTS + migration. KHÔNG fake sync/cloud UI.
- `Tiles` view: icon 32 + 2 dòng (tên/loại-size) — view thứ 4.
- `Filtering`: menu "Filter by" (All/Folders/Documents/Images) — state per-session, không persist
  (Windows cũng không persist filter).
- Group-by hoạt động trong CẢ icon/tiles views (section wrap).
- Address bar autocomplete: dropdown folder khớp prefix khi gõ, ↑↓/Enter/Tab.
- Libraries: BỎ QUA có chủ đích — Win11 ẩn Libraries mặc định từ 2015; thêm là dựng UI chết.

## ADR-7 — Explorer Fidelity Pass 2 (phiên này)
**Vấn đề (đo runtime, không tin report cũ):** (1) icon/tiles view click item bị mainEl xóa
selection ngay (hit-test chỉ biết .exp-row); (2) 3 chỗ tự nối 'C:\\Users\\user\\'+dir →
address bar/Copy as path/Properties sai cho D:/This PC/Trash; (3) address bar không mở FILE;
(4) Undo không phủ Paste/New; (5) không keyboard-nav trong list; (6) command bar thiếu
Sort⌄/View⌄/…; (7) không Preview/Details pane; (8) search không đệ quy; (9) file association
hardcode 2 nhánh; (10) sort không per-folder (group by thì có → bất đối xứng).
**Nguyên nhân kiến trúc:** thiếu 3 nguồn chân lý: (a) canonical→display path,
(b) registry ext→{type,opensWith,app}, (c) khái niệm "item element" thống nhất cho hit-test;
menu Sort/View bị chôn trong bgCtxItems nên không tái dùng cho toolbar.
**Phương án chọn:**
- `fsDisplayPath(path)` trong state.js (cạnh fsCanon — cùng subsystem Explorer+FS, ADR-2)
  = CỬA DUY NHẤT path hiển thị. Mọi chỗ hiển thị path Windows-style phải đi qua đây.
- `fileAssoc(name)` registry trong vùng Explorer của desktop.js = CỬA DUY NHẤT type-name/
  opens-with/app. entryTypeName/openEntry/Properties dùng chung.
- Hit-test item qua selector chung `ITEM_SEL = '.exp-row,.exp-tile'` — một hằng, mọi handler dùng.
- `sortMenuItems()/viewMenuItems()` = builder chung cho bg ctx menu + toolbar dropdown
  (không duplicate menu spec).
- Sort per-folder: `filesSortByDir` (persist) đối xứng với `filesGroupByDir` sẵn có;
  `filesSort` chỉ còn là biến derived trong 1 lần render.
- Undo: thêm op `paste`{dir,names} và `new`{dir,name} vào doUndo (nơi đảo op DUY NHẤT).
- Search: khi filesQuery ≠ '' → duyệt subtree (depth ≤ 6, bỏ virtual), item mang `__dir`;
  MỌI thao tác trên kết quả search (open/ctx/delete) dùng `__dir` của item, không dùng filesDir.
- Preview/Details pane: `expPane` ('none'|'preview'|'details', persist) — render trong
  exp-body, dữ liệu lấy từ selection hiện có, không thêm state mới ngoài expPane.
- Quick access pins: `qaPins` (persist, default đúng thứ tự Win11 Desktop/Downloads/
  Documents/Pictures/OneDrive) — sidebar + Home cùng đọc 1 nguồn; ctx folder Pin/Unpin.
**Vì sao không chọn phương án khác:** không đưa fileAssoc vào state.js (association là
chuyện shell/app, không phải filesystem); không làm marquee bằng document-level listener
(pane/scroll của exp-main cần tọa độ cục bộ); không sửa Desktop Shell để dùng chung shortcut
wizard (subsystem đã FROZEN — Explorer có helper riêng `createShortcutInto(dir)`, ghi chú
để Desktop Shell adopt ở pass sau nếu mở băng).
**Invariants giữ nguyên:** mọi navigation qua fsCanon/navTo; mutation fs qua store.set +
withDir; windows lifecycle không đụng; persistence format cũ đọc được (chỉ THÊM key
filesSortByDir/expPane/qaPins); writable-gate ADR-2 giữ; zero-fake (không dead entry mới —
"Filter by" rời bg menu vì Win11 thật không có ở đó, Filter⌄ hiện trên toolbar khi search).

## ADR-8 — VS Code Subsystem Rebuild (phiên này)
**Problem (đo runtime):** undo chết sau save (editor tái tạo mỗi render); đóng tab dirty mất
dữ liệu không hỏi; file mở từ D: save nhầm vào Documents; dirty dot không live; Ctrl+P chỉ
hoạt động khi focus trong editor; không panel/terminal; không workspace tree.
**Root cause kiến trúc:** (a) document model key theo TÊN TRẦN (`ideFiles[name]`) — bản sao
thứ hai của nội dung file, không path ⇒ xung đột source of truth với fs; (b) view model:
`renderCode` full re-render cho MỌI tương tác ⇒ CodeMirror view + history bị hủy liên tục;
(c) command routing gắn vào `#cmHost` thay vì window root; (d) không có panel model.
**Decision:**
- **Buffer model theo PATH canonical**: `ideBuffers[path] = {text}`; **dirty = DERIVED**
  (`buffer.text !== fs content`) — không flag rời. fs vẫn là source of truth của file đã lưu;
  buffer là working copy (đúng mô hình VS Code buffer↔disk).
- **Workspace = folder Documents** (như "Open Folder"); sidebar = OPEN EDITORS + tree đệ quy
  từ fs (expand/collapse, inline new-file/new-folder/rename, delete → Recycle Bin qua
  store.set — chỉ GỌI API fs, không sửa Filesystem).
- **Editor create-once**: 1 EditorView/window-mount; đổi tab = `setState`;
  `cmStates[path]` cache EditorState ⇒ undo history + cursor sống qua tab switch & save.
  Language + word-wrap qua `Compartment.reconfigure` (không rebuild).
- **Partial refreshers** (`refreshTabs/refreshSidebar/refreshStatus/refreshPanel`) — full
  renderCode chỉ khi mount/CM-ready/external-open.
- **Keyboard routing ở `.ide` root** (bubble, bỏ qua event CM đã preventDefault):
  Ctrl+S/P/Shift+P/B/W/Tab/`/Shift+E-F-G-D-X, Alt+Z, Ctrl+G.
- **Panel model**: PROBLEMS (empty-state thật) / OUTPUT (log sự kiện thật của IDE) /
  TERMINAL (PowerShell dùng CHUNG interpreter với Terminal app).
- **Dirty close** → dialog "Do you want to save the changes…" Save/Don't Save/Cancel.
- **Đóng hết tab hợp lệ** → watermark shortcut như VS Code trống.
- **Save theo path thật**; parent readonly (C:/…) hoặc untitled → Save As (writable-gate ADR-2).
- **Persistence 1 key `ideState`** {tabs, open, buffers CHỈ dirty (hot-exit), activity, wrap,
  expanded, sidebarOn} + migration một lần từ ideFiles/ideTabs/ideOpen cũ.
- **API cho subsystem khác: `ideOpenExternal(path)`** — Explorer "Open with VS Code" và
  taskbar jump list chỉ gọi hàm này (2 integration seam được cập nhật, không đổi behavior shell).
**Alternatives bị loại:** giữ ideFiles+đắp dialog (không sửa được C2/C4 tận gốc); iframe
VS Code web thật (vi phạm no-fake-integration, mất causal fs); textarea tự viết (đã bỏ từ P6).
**Trade-offs:** psRun extraction chạm file vùng Terminal app (Applications frozen) — chấp nhận
vì verify yêu cầu terminal thật trong VS Code + cấm duplicate logic; extraction
behavior-preserving, có verify riêng cho Terminal app.
**Invariants:** fs mutation chỉ qua store.set+withDir; WM lifecycle không đụng (launch/
closeWin/minimize/restore nguyên trạng); persistence key cũ vẫn đọc được (migrate);
zero-fake: mọi menu/command trong palette đều chạy thật, panel không fake data.

## ADR-9 — Application Registry (phiên này)
**Problem (audit Phase 0/1 — dependency map):** metadata app rải rác, duplicate:
1. `APPS` (id/name/icon/geo/dark) — đã là trung tâm NHƯNG thiếu field, nên các nơi khác tự chế:
2. Desktop iconDefs: label riêng ('Edge'≠'Microsoft Edge', 'Explorer'≠'File Explorer') + icon
   gọi `fc()` trực tiếp — 4 app khai báo lần 2.
3. Explorer "Open with" submenu: label 'Notepad'/'VS Code'/'Photos' + icon + điều kiện ảnh
   hardcode lần 3.
4. openEntry "How do you want to open" dialog: label 'Notepad'/'Visual Studio Code'/'Photos'
   hardcode lần 4.
5. `fileAssoc`: opensWith display-name hardcode lần 5 ('Visual Studio Code', 'Notepad', 'Photos').
6. `openWithApp(app,f,dir)`: launcher switch riêng; jump-list Notepad + Start Recommended
   `data-np` DUPLICATE launcher `notepadFile={...};launch('notepad')` — Recommended còn BYPASS
   association (file ảnh trong Recommended cũng mở Notepad — bug do duplicate).
7. Default pins `['edge','files','terminal','paint','code','calc','taskmgr']` lặp 3 chỗ,
   startPinned default lặp 1 chỗ khác.
8. Jump list = 4 if-branch trong taskbar oncontextmenu — provider không thuộc về app.
**Root cause:** APPS chỉ là "window metadata table", không phải Application Registry — thiếu
assocName/deskLabel/exe/keywords/exts/openFile/jumpList nên mỗi call-site tự khai báo lại.
**Decision:** mở rộng `APPS` thành Registry DUY NHẤT (vẫn 1 khai báo/app):
`{ name, assocName?, deskLabel?, icon, geo, dark?, exe, keywords[], exts?[], openWithTest?,
openFile?(f,dir), jumpList?() }` + `TB_PIN_DEFAULT`/`START_PIN_DEFAULT` cạnh registry +
helpers `appIcon(id,size,variant?)`, `appsForFile(name)`. Mọi call-site chỉ ĐỌC registry:
desktop icons, Open with, open-dialog, fileAssoc (resolve app qua exts, opensWith =
assocName), openWithApp = `APPS[app].openFile`, jump list = `APPS[id].jumpList?.()`,
search thêm keywords, Recommended → `openEntry` (đi qua association).
**Alternatives bị loại:** file registry.js riêng (handlers cần closure tới notepadFile/
ideOpenExternal/navTo/termHist trong desktop.js — tách file phải export nửa module, rủi ro
hơn lợi); giữ duplicate + comment đồng bộ (không phải fix).
**Trade-offs/behavior notes:** (a) Recommended click file ảnh giờ mở Photos thay vì Notepad —
hệ quả TRỰC TIẾP của việc xóa duplicate launcher bypass association (mục tiêu verify "file
associations đúng"); (b) search thêm keywords (browser→Edge…) — field registry yêu cầu.
Ngoài 2 điểm đó: zero behavior change, zero UI change.
**Invariants:** một app = MỘT khai báo; subsystem khác chỉ đọc APPS qua id; launch() lifecycle
không đổi; persistence keys (tbPinned/startPinned/recentFiles/recentDirs) format không đổi;
Terminal `tasklist` output giữ nguyên (không đổi hành vi app frozen).

## ADR-10 — Start Menu Pass (phiên này)
**Problem (audit runtime):** (1) smSearch input readonly = DEAD element; (2) không
type-to-search; (3) startAllApps không reset khi mở lại → kẹt ở All apps (Win11 luôn về
Pinned); (4) không keyboard navigation/focus model; (5) .sm-user dead; (6) Recommended không
có ctx menu; (7) thiếu Ctrl+Esc; (8) Recommended không có More/Less khi >4 mục.
**Root cause:** Start chỉ có mouse-path; state model thiếu quy tắc "view reset on open";
không có focus model; 2 element render ra mà không wire handler (vi phạm zero-fake).
**Decision:**
- View-reset tại ĐƯỜNG MỞ duy nhất (tbStart toggle + Ctrl+Esc mới): `startAllApps=false`,
  `startRecExpanded=false` khi startOpen false→true. Không rải reset ở các đường đóng.
- Search entry: smSearch bỏ readonly; click/gõ → chuyển search mode qua CƠ CHẾ SẴN CÓ
  (startOpen=false; searchOpen=true; searchQ=…; renderShell) — không đụng code Search
  subsystem, chỉ set flags như tbSearch onclick đang làm.
- Type-to-search: keydown handler element-level trên #startMenu (không global mới) —
  printable char khi focus ngoài input → chuyển search với searchQ=char.
- Focus model: roving focus bằng arrows trên .sm-app grid (6 cột)/.sm-allitem/footer;
  ArrowDown từ search box → pin đầu; Enter = click (browser default trên button focused);
  Esc giữ nguyên handler capture sẵn có.
- .sm-user → menu account: Change account settings (mở Settings — thật), Lock/Sign out
  disabled có chủ đích (không có lock screen/multi-user — ghi known limit, không fake).
- Recommended ctx: Open (openEntry), Open file location (navTo+launch('files') — API sẵn),
  Remove from list (xóa khỏi uiState recentFiles — thật).
- Recommended More/Less (>4 recent): expand tối đa 10 (state startRecExpanded, reset on open).
- All apps ctx thêm Uninstall disabled (parity ctx pinned).
**Alternatives bị loại:** closeStart() gom mọi đường đóng (đụng nhiều call-site shell frozen
hơn cần thiết — reset-on-open đạt cùng behavior với 1 điểm sửa); focus-trap đầy đủ ARIA
(ngoài scope fidelity hiện tại, ghi nhận accessibility UNKNOWN như cũ).
**Invariants:** startPinned/recentFiles format không đổi; launch() nguyên trạng; light-dismiss
+ Esc capture handler sẵn có KHÔNG sửa; power flow (Sleep veil/Shutdown/Restart qua store)
nguyên trạng; zero-fake: mọi element render đều có handler thật hoặc disabled có chủ đích.

## ADR-11 — Task Manager Rebuild (phiên này)
**Problem (đo runtime):** CPU/Memory = Math.random() inline mỗi render → snap1==snap2 khi
không render (không update loop), đổi TOÀN BỘ khi có re-render bất kỳ (store change);
không sort; không Details; App history = số bịa từ index; thiếu Run new task; tmTab không persist.
**Root cause:** không có PROCESS PROVIDER — metrics sinh inline trong view, không có state
per-process, không có vòng cập nhật; process list đọc đúng windows Map (WM) nhưng số đo là bịa mới mỗi lần.
**Decision:**
- **Process provider duy nhất `tmProcessList()`**: apps = `windows` Map (WM = source of truth,
  KHÔNG tự lưu process riêng) + bảng bg-process tĩnh khai báo 1 lần. Metrics per-process trong
  `tmMetrics` (Map id→{cpu,mem,disk,net}) — random-walk có quán tính, khởi tạo khi process
  xuất hiện, XÓA khi cửa sổ đóng. PID ổn định per-id (bảng cấp phát tuần tự).
- **Update tick 1s** (Win11 update speed Normal) — chỉ chạy khi TM đang mở + không minimized +
  shell visible; interval tự clearInterval khi cửa sổ TM biến mất; re-render giữ scrollTop + tmSel.
- **Dữ liệu tích lũy THẬT từ tick**: App history CPU time/Network = cộng dồn cpu·s và net·KB
  của chính simulation (không còn index-based); Performance = aggregate provider + history
  60 tick (sparkline SVG) + uptime phiên thật.
- **Sort model** tmSort{by,asc} persist; group Apps/Background CHỈ khi sort Name (Win11: sort
  cột khác = flat list); Details page = cùng provider (Name/PID/Status/CPU/Memory), sort chung.
- **Run new task** = dialog thật → resolve qua APPS registry (id/exe/name, read-only ADR-9) →
  launch(); không tìm thấy → dialog lỗi như Windows.
- **End task** → closeWin (lifecycle WM, giữ nguyên); bg-process không end được (không fake
  kill process trang trí); nút chuyển lên toolbar như Win11.
- tmTab/tmSort persist ('tmTab','tmSort') — hydrate lazy TRONG renderTaskmgr (không đụng
  hydrateShellState của shell).
**Alternatives bị loại:** Web Worker đo CPU thật của tab (đo được JS main thread nhưng không
map được per-app-cửa-sổ → vẫn phải phân bổ giả, thêm phức tạp không thêm fidelity);
giữ random inline + smoothing tại view (vẫn không có nguồn số liệu — chỉ giấu triệu chứng).
**Invariants:** TM chỉ ĐỌC windows Map + APPS registry; mọi launch/close qua launch()/closeWin();
không state process ngoài provider; interval không chạy nền khi TM đóng; persistence key mới
không phá format cũ; zero-fake: mọi nút đều hoạt động thật hoặc không render.

## ADR-12 — Settings Rebuild (phiên này)
**Problem (đo runtime):** (1) Night light toggle = TOGGLE GIẢ — persist nhưng zero tác động
thị giác (đo computed filter = none — vi phạm zero-fake nghiêm trọng nhất của app này);
(2) không "Find a setting" search; (3) chỉ 3 trang (thiếu Sound dù volume state ĐÃ tồn tại,
thiếu Apps dù APPS registry ĐÃ tồn tại, thiếu Accounts/About); (4) không keyboard navigation;
(5) System page trộn info + toggles không theo cấu trúc Win11.
**Root cause:** không có SETTINGS REGISTRY làm source of truth — SETTINGS_PAGES (3 mục, chỉ
phục vụ shell Search) và sidebar render là 2 danh sách rời; toggle không có "effect provider"
bắt buộc (ai thêm toggle chỉ cần persist là xong → toggle giả lọt).
**Decision:**
- **SETTINGS_PAGES mở rộng thành registry duy nhất**: {id, icon, label, sub, keywords[]}
  cho 7 trang (system/sound/network/personal/apps/accounts/about). Sidebar + "Find a setting"
  + shell Search đều ĐỌC registry này (shell Search đã đọc SETTINGS_PAGES — chỉ thêm data,
  không sửa logic Search subsystem, đúng pattern ADR-9).
- **Night light provider THẬT**: applySettingsToggles thêm class 'night-light' trên screenEl
  + CSS sepia/hue filter — toggle giờ có tác động đo được.
- **Sound page**: bind state 'volume'/'preMuteVolume' SẴN CÓ (audio.setVolume + uiSet — cùng
  API Quick Settings dùng, không duplicate state mới); output device tĩnh (đúng phần cứng mô phỏng).
- **Apps page**: Installed apps từ APPS registry (read-only) + Default apps từ exts registry.
- **Accounts**: user card + Change name thật (uiSet 'userName' — hiển thị ở Start footer là
  của Start Menu frozen → CHỈ đọc tại Settings, ghi OUT-OF-SCOPE việc sync Start); sign-in
  options disabled có chủ đích.
- **About**: device info + Rename this PC THẬT (uiSet 'deviceName', w11Dialog validate).
- **Find a setting**: filter registry theo label/sub/keywords, click → navigate trang.
- **Keyboard**: sidebar tabindex + ArrowUp/Down/Enter (element-level trên .set-nav).
**Alternatives bị loại:** routing 2 cấp category→subpage như Win11 thật (7 trang phẳng đã
phủ nội dung hiện có; 2 cấp thêm state không thêm fidelity với số lượng setting này —
ghi known limit); đưa volume logic thành module chung QS+Settings (QS thuộc shell frozen —
dùng chung API audio.setVolume/uiSet là đủ, không refactor chéo).
**Invariants:** settingsToggles/wallpaper/accent/volume format KHÔNG đổi; applyPersonalization/
applySettingsToggles vẫn là effect provider duy nhất; shell Search không sửa logic; mọi toggle
mới PHẢI có tác động đo được hoặc không render; zero-fake.
**OUT-OF-SCOPE ghi nhận:** Quick Settings tile "Night light" thực chất toggle s.time (room
day/night) — semantics nhầm lẫn với night light màn hình, thuộc Windows Shell (frozen).

## ADR-13b — Terminal Completion + Process Provider (addendum, phiên này)
**Problem (re-audit theo checklist, suite cũ 46/46 vẫn PASS nhưng có 4 gap):**
(1) không command-name completion; (2) path completion chỉ match trong cwd — không đa cấp;
(3) Escape không clear line (PSReadLine); (4) tasklist tự tính PID/Mem theo index —
DUPLICATE với tmProcessList() provider (TM frozen) ⇒ PID tasklist ≠ PID Task Manager Details.
**Root cause:** completion engine viết tối giản chỉ token cuối trong cwd; tasklist viết
trước khi provider ADR-11 ra đời, chưa được nối lại.
**Decision:**
- Completion engine 2 chế độ: token ĐẦU → command names (bảng PS_COMMANDS khai báo cạnh
  psExec) + app id/exe từ APPS registry; token sau → path completion resolve prefix đa cấp
  (tách dirname/basename, dirname qua psResolvePath → fsList, giữ nguyên phần đã gõ).
- Escape = clear input line.
- tasklist ĐỌC tmProcessList(false) — Terminal là READER của process provider (đúng nguyên
  tắc TM ADR-11 "mọi process từ source of truth"); format Image Name = key.exe cho apps
  (khớp TM Details), PID = tmPid ổn định, Mem từ provider. System/explorer.exe/dwm giữ qua
  TM_BG mapping sys:* → tên exe.
**Invariants:** không sửa code Task Manager (chỉ GỌI provider read-only — cùng file, không
đổi hành vi TM); suite verify-term cũ phải tiếp tục PASS nguyên vẹn; PS_COMMANDS chỉ chứa
command có thật trong psExec (không fake suggestion).

## ADR-13 — Terminal Rebuild (phiên này)
**Problem (đo runtime):** cd/pwd/mkdir/type/whoami/ver đều "not recognized"; dir bỏ qua
argument và liệt kê D: như thư mục con của C:\Users\user (đọc Object.keys(fs) thô — sai
virtual path model ADR-2); không tab completion; không Ctrl+L; tab ✕ trên tab bar = DEAD
element (zero-fake violation); 1 tab cứng.
**Root cause:** psExec là switch KHÔNG session model (không cwd/env), không có filesystem
adapter (đọc fs thô thay vì qua fsCanon/fsList), không có tab model.
**Decision:**
- **Session model**: `{cwd}` canonical path. psExec(cmd, io, sess) — tham số sess OPTIONAL,
  default = `psSharedSess` module-level ⇒ call-site VS Code panel (frozen) KHÔNG đổi chữ ký,
  tự được nâng cấp interpreter (đúng hợp đồng ADR-8 "dùng chung interpreter").
- **Parser**: tokenize có quote ("path with space"); mọi path arg qua resolve tương đối
  (cwd + arg | absolute | ..) → fsCanon. FS đọc qua fsResolve/fsList, ghi qua store.set +
  withDir + fsWritable gate (Access denied cho C:\*) — fs là source of truth duy nhất.
- **P1 FS commands**: cd/chdir (validate + prompt đổi theo fsDisplayPath), dir/ls (arg,
  format PowerShell Mode/LastWriteTime/Length/Name, virtual C:/Users/user listing đúng
  USER_ROOTS — hết bug D:), pwd, mkdir/md, touch/ni, type/cat, del/rm/erase (file, xóa hẳn
  như del thật — không vào Recycle Bin), rmdir (folder), copy/cp, move/mv, ren.
- **P3**: whoami (deviceName\userName từ Settings keys — read-only), ver, hostname, set
  (env tĩnh thật của máy mô phỏng), title <t> (đổi tên tab thật); app launch qua APPS
  registry resolve id/exe/name (thay case 'calc' hardcode — notepad/mspaint/taskmgr… đều chạy).
- **P2 Tab model**: termTabs [{name, log, cwd}] + termActive; new tab (+), close (✕ THẬT,
  đóng tab cuối = đóng cửa sổ như WT), switch; mỗi tab session riêng; termHist CHUNG
  (PSReadLine semantics) — GIỮ TÊN BIẾN termHist (jump list registry ADR-9 đọc nó, frozen).
- **UX**: Tab completion từ fs (prefix cwd-relative, cycle khi Tab lặp, quote nếu có space);
  Ctrl+L = cls; Ctrl+C = copy selection nếu có, không thì ^C cancel dòng (WT behavior);
  scrollback cap 300 giữ nguyên.
- **Persistence**: 'termTabs2' {tabs(log -120), active} + termHist key cũ; migration từ
  termLog cũ → tab 0. persistTerm giữ termLog để backward-compat đọc.
**Alternatives bị loại:** xterm.js (canvas terminal thật nhưng bring dependency nặng + phải
viết PTY giả — không thêm fidelity khi interpreter là mô phỏng); profiles CMD/PowerShell
(chỉ đổi prompt string, không thêm behavior thật — ghi known limit).
**Invariants:** fs mutation CHỈ qua store.set+withDir+fsWritable; app launch qua launch()/
registry; psExec call-site VS Code không đổi; termHist tên + format giữ (jump list);
power commands giữ nguyên; zero-fake (tab ✕ thật, mọi command có parser/exec/output/error).
**OUT-OF-SCOPE ghi nhận:** VS Code terminal panel prompt "PS C:\Users\user>" hardcode trong
vùng VS Code (frozen) — cd trong panel đó hoạt động nhưng prompt không cập nhật cwd; ảnh
hưởng thẩm mỹ nhỏ; không sửa phiên này.

## ADR-14 — Notepad Rebuild (phiên này)
**Problem (đo runtime):** (1) CRITICAL: buffer chưa save MẤT khi bất kỳ re-render nào
(Ctrl+= zoom → bufferAfterZoom=false — gõ 1 giờ, chỉnh zoom, mất sạch); (2) CRITICAL:
File>New khi dirty → xóa không hỏi; (3) không Find/Replace (Ctrl+F chết); (4) không font
settings; (5) không Go To; (6) zoom/wrap/statusBar không persist; (7) Open chỉ liệt kê
Documents, không recent.
**Root cause kiến trúc:** KHÔNG có document model — text buffer sống trong DOM textarea
(re-render = mất), dirty là flag rời (không derived), view options là biến module không persist,
không có save-guard pipeline cho New/Open.
**Decision:**
- **Document model**: `npBuf` (working buffer, source of truth khi app mở) + `notepadFile`
  {dir,name} | null (untitled — canonical binding giữ nguyên format persist cũ);
  **dirty = DERIVED** `npBuf !== diskContent` (untitled: `npBuf !== ''`) — same pattern ADR-8.
- **Render model**: full render CHỈ khi mount/đổi file; zoom/wrap/statusbar/font = partial
  update (style trực tiếp + refresh status) ⇒ buffer + cursor + native undo stack của
  textarea SỐNG qua mọi view change.
- **Save-guard pipeline** `npGuardDirty(then)`: New/Open khi dirty → dialog
  "Do you want to save changes to X?" Save/Don't Save/Cancel (w11Dialog).
- **Close window = HOT-EXIT như Notepad Win11 thật** ("Continue previous session" mặc định):
  KHÔNG dialog khi đóng — session {file, dirty buf} persist, mở lại khôi phục nguyên trạng.
  ⇒ không cần đụng caption button của WM (frozen) — đúng behavior Windows 11 hơn dialog.
- **Find/Replace bar** (Notepad 11): Ctrl+F mở, Ctrl+H thêm replace row, Enter/F3 next,
  Shift+F3 prev, match-case toggle, Replace/Replace All thật trên npBuf, Esc đóng;
  highlight qua setSelectionRange + scroll.
- **Go To** Ctrl+G (dialog line number → cursor); **Font settings** (gear): family 4 font
  monospace/UI thật + size, áp textarea + persist.
- **Persistence 'npView'** {zoom,wrap,statusBar,font,fontSize} + **'npSession'** {file, buf
  nếu dirty} (hot-exit); notepadFile key cũ giữ (Start Recommended/jump list đọc format đó).
- **Open menu**: Recent (uiGet recentFiles, read-only shared key) + Browse Documents;
  mở qua File>Open cũng ghi recentFiles (cùng format — Start/jump list tự thấy).
**Alternatives bị loại:** dialog khi đóng cửa sổ (đòi intercept nút X của WM frozen — hot-exit
là behavior Win11 default nên vừa đúng spec vừa sạch kiến trúc); tabs như Notepad 11 mới
(feature lớn, WM single-instance DEP-1 — ghi known limit); CodeMirror cho Notepad (Notepad
thật là plain textarea — native undo đủ đúng).
**Invariants:** fs mutation qua store.set+withDir+fsWritable (Save As guard readonly giữ);
recentFiles/notepadFile format KHÔNG đổi; registry openFile seam giữ nguyên; không sửa WM;
zero-fake (mọi menu item chạy thật hoặc disabled có chủ đích như cũ Print/Page setup).

## ADR-15 — Calculator Completion (phiên này)
**Problem (đo runtime):** (1) repeated equals không lặp op (Win11: 2+3=→5, =→8, =→11; hiện
5/5/5); (2) không memory register MC/MR/MS/M+/M− (Win11 Standard có hàng memory);
(3) không history; (4) không thousands separator (1000 phải hiện 1,000); (5) không Ctrl+C/V.
Đúng sẵn: operator chain, op swap (2+×3=6), % semantics Windows, CE/C/⌫, sqrt/sqr/1/x.
**Root cause:** state machine {acc,op,out,fresh,done} đúng nhưng THIẾU: last-operation
register (lastOp/lastB) cho repeated equals; memory register model; history model;
display formatter tách khỏi giá trị nội bộ.
**Decision:**
- Mở rộng state: {…, lastOp, lastB} — '=' với op=null && lastOp≠null → apply(out, lastOp,
  lastB) (đúng máy Windows). Digit sau done reset lastOp.
- **Display formatter** `fmtDisp(str)`: thousands separator qua toLocaleString phần nguyên,
  GIỮ phần thập phân đang gõ nguyên văn (kể cả '0.', '1.50') — separator CHỈ ở tầng render,
  calc.out giữ raw string làm source of truth.
- **Memory register** `calcMem` (number|null) + hàng nút MC/MR/M+/M−/MS trên grid (layout
  Standard Win11); M+/M− trên memory rỗng coi như 0 (Windows); MC/MR disabled khi null;
  persist 'calcMem'.
- **History model** `calcHist` [{expr,result}] cap 20, ghi khi '=' (không ghi unary đơn lẻ —
  Windows chỉ ghi phép tính hoàn chỉnh); panel flyout qua nút history (cửa sổ hẹp = flyout,
  đúng Win11 330px); click mục → recall result; Clear history thật; persist 'calcHist'.
- **Clipboard**: Ctrl+C copy display (navigator.clipboard + clipPush shared history);
  Ctrl+V paste nếu parse được number (Windows behavior).
- Persistence lazy-hydrate trong renderCalc ('calcMem','calcHist') — không đụng
  hydrateShellState của shell.
**Alternatives bị loại:** Scientific/Programmer/Date modes (prompt "nếu có" — Standard-only
là known limit ghi rõ; thêm mode cần expression engine precedence khác hẳn state machine
Standard — không đáng cho fidelity hiện tại); expression engine chuỗi infix parse lại
(Windows Standard là máy trạng thái tuần tự KHÔNG precedence: 2+3×4=20, không phải 14 —
giữ state machine là ĐÚNG spec).
**Invariants:** calc.out là source of truth giá trị hiển thị (formatter chỉ ở render);
mọi key qua CÙNG một handler press() (keyboard = click = một đường); registry/WM không đụng;
% semantics + op-swap + chain giữ nguyên (đã đúng Windows).

## ADR-16 — Photos Rebuild (phiên này)
**Problem (đo runtime):** Photos = stub — grid tên file với icon tĩnh, KHÔNG viewer
(showsViewer=false), không zoom/rotate/nav, registry openFile chỉ launch() không mang
file → mở ảnh từ Explorer không hiện đúng ảnh.
**Root cause:** không có image model / viewer model; seam openFile thiếu tham số (bug cùng
loại đã fix cho Notepad ADR-14).
**Decision:**
- **Image model — "decoder mô phỏng"**: file ảnh trong fs mô phỏng không có pixel bytes;
  content 'data:image/*' → render THẬT qua <img>; content khác → decoder deterministic
  `phBitmapURL(name, content)`: hash(name+content) → canvas vẽ scenic (sky/sun/hills palette
  theo hash) + resolution derive từ hash → toDataURL, cache Map. Cùng file = cùng ảnh, đổi
  content = đổi ảnh (nhất quán như decoder thật; ghi rõ là mô phỏng — không giả metadata EXIF).
- **State model một source of truth**: phView 'gallery'|'viewer', phCur {dir,name},
  phZoom/phFitZ/phRot/phPan, phSlide (timer id). Gallery = ảnh trong Pictures (như MS Photos
  collection); viewer context next/prev = ảnh CÙNG FOLDER của phCur (đúng Windows viewer).
- **Seam `phOpenExternal(dir, name)`** (mirror ADR-8/14): registry openFile gọi qua đây —
  đổi ảnh cả khi cửa sổ đang mở.
- **Viewer**: img transform CSS translate/scale/rotate; Fit (tính theo container)/1:1/±25%/
  wheel-zoom quanh con trỏ, pan drag khi zoom>fit; rotate L/R 90° (view-state, KHÔNG ghi file —
  MS Photos cũng không tự ghi, known limit: không "Save a copy"); toolbar + filename +
  resolution + index N/M.
- **Commands**: Delete → Recycle Bin (store.set+withDir, origin đúng dir) → sang ảnh kế/
  gallery khi hết; Rename → w11Dialog validate (INVALID_FN + trùng tên); Open containing
  folder → navTo(dir)+launch('files') (API frozen, chỉ gọi); Slideshow F5 timer 3s thật —
  click/Esc/điều hướng dừng.
- **Keyboard**: ←/→ nav, +/− zoom, Ctrl+0 fit, Ctrl+1 actual, R/Shift+R rotate, Del, F2,
  F5 slideshow, Esc = dừng slideshow/về gallery.
- **Persistence 'phState'** {cur} — reload mở lại đúng ảnh; zoom/rot là session-state
  (Windows không persist).
**Alternatives bị loại:** báo lỗi "unsupported format" cho content text (đúng Windows từng-byte
nhưng phá UX game: window-view.png là đồ vật thế giới 3D — decoder mô phỏng nhất quán được
chọn, ghi rõ trong ADR); fullscreen riêng (maximize của WM đã có — không thêm mode trùng).
**Invariants:** fs đọc qua fsList/ghi qua store.set+withDir; mở file qua registry seam;
launch()/closeWin() nguyên trạng; timer slideshow tự dọn khi đóng cửa sổ/đổi view;
zero-fake: mọi nút toolbar chạy thật.

## ADR-17A — Edge Browser Core (phiên này)
**Problem (đo runtime):** Back/Forward/More(…) = DEAD buttons (onclick=false — zero-fake
violation); không navigation stack (afterBackClick vẫn StudyRoom); không loading state/
indicator; không Stop; không persistence qua page-reload (edgeURL/edgePage là module var
không hydrate); address bar không select-all/Escape-restore.
**Root cause:** không có browser model — chỉ 2 biến edgePage/edgeURL + show() switch;
không page lifecycle, không navigation state, không renderer state tách biệt.
**Decision (scope 17A: core only — KHÔNG tabs/favorites/history/downloads/settings):**
- **Navigation model một source of truth**: `edgeNav = {stack[], idx, loading}` —
  currentPage = stack[idx] ?? 'ntp'; mọi điều hướng qua `goNav(page,{push})`;
  Back/Forward = idx±1 (disabled đúng biên); Refresh = re-render current; Stop = hủy
  iframe đang tải (about:blank) + loading=false — hành vi dừng tải thật, không fake.
- **Loading state THẬT**: internal pages (ntp/studyroom.net/weather.local) render tức thì —
  KHÔNG fake spinner; iframe pages: loading=true từ khi gắn src đến sự kiện `load` thật
  của iframe (+ progress bar dưới address bar); nút refresh ↔ ✕(stop) đổi theo loading
  (đúng Edge).
- **Address bar**: Enter parse (giữ resolveFrame: URL → trang, không phải URL → search
  fallback); focus = select-all (Edge); Escape = restore currentURL; URL hiển thị derived
  từ currentPage (một chiều — không hai nguồn).
- **edgePage/edgeURL GIỮ làm external-intent seam**: execSearchResult (Search frozen) set
  chúng rồi renderAppBody — renderEdge phát hiện edgePage ≠ currentPage → push nav. Không
  sửa Search.
- **Persistence 'edgeState'** {stack(cap 30), idx} — reload khôi phục cả stack (Edge
  "continue session" + Back vẫn hoạt động sau reload).
- **Error pages**: offline ERR_INTERNET_DISCONNECTED (đã có, nay là page trong stack —
  Back thoát được); More(…) menu tối thiểu THẬT: New tab→ntp, Refresh, Copy link — không
  dead entry.
**Alternatives bị loại:** iframe onerror để phát hiện X-Frame-Options (cross-origin không
expose — reader-mode strategy sẵn có đã xử lý, giữ); tabs model (scope 17B).
**Invariants:** resolveFrame/showYouTube/internal pages GIỮ NGUYÊN (renderer, ngoài scope
core); causal offline check giữ; registry/WM không đụng; zero-fake: mọi nút có handler thật.

## ADR-17B — Edge Tabs (phiên này)
**Problem (đo runtime):** tab strip = 1 tab cứng; nút + chỉ goNav('ntp') (compromise 17A —
back sau + vẫn enabled = navigate, không phải tab mới); tab ✕ DEAD; không ctx menu;
không Ctrl+T/W/Shift+T/Tab; không duplicate/pin/reorder/restore.
**Root cause:** không có tab model — edgeNav 17A là MỘT {stack,idx,loading} toàn cục;
tab strip là HTML tĩnh.
**Decision:**
- **Session model 1 source of truth**: `edgeSession = {tabs[], active, closed[]}`;
  tab = {id, nav {stack,idx,loading}, pinned, title} — MỖI TAB SỞ HỮU nav stack 17A riêng.
- **Hợp đồng 17A GIỮ NGUYÊN KHÔNG SỬA THÂN**: `edgeNavGet()` đổi ruột thành "nav của active
  tab" — toàn bộ core (goNav/back/forward/loading/persist-per-stack/address bar) chạy
  nguyên văn trên tab đang active (pattern psExec sess ADR-13).
- Tab ops: new (Ctrl+T, nút +, More menu — TẠO TAB THẬT), close (✕/Ctrl+W; đóng active →
  neighbor phải rồi trái như Edge; **đóng tab cuối = đóng cửa sổ**), duplicate (clone nav,
  chèn cạnh, activate), pin/unpin (pinned group đầu strip, compact icon-only, không ✕),
  reorder drag trong cùng group pinned/unpinned, restore closed (Ctrl+Shift+T, closed[]
  cap 10 giữ nav+vị trí), Ctrl+Tab cycle theo thứ tự strip.
- Tab ctx menu: New tab to the right / Duplicate / Pin-Unpin / Close (Ctrl+W) /
  Close other tabs / Reopen closed (disabled khi rỗng) — tất cả thật.
- Title per-tab: active tab giữ #tabTitle (core renderers set textContent nguyên trạng);
  MutationObserver copy vào tab.title (không sửa renderer); inactive/persisted dùng tab.title.
- **Seam guard**: internal rerender (switch/close/new) set edgePage='' trước — tránh seam
  external-intent push nhầm page tab cũ vào stack tab mới.
- **Persistence 'edgeState2'** {tabs[{id,stack,idx,pinned,title}], active} + MIGRATION đọc
  'edgeState' 17A cũ → 1 tab. closed[] là session-only (Edge cũng vậy).
**Alternatives bị loại:** tab model tách khỏi nav (2 nguồn active-page → lệch pha);
history/favorites/downloads (scope 17C+).
**Invariants:** verify-edge.mjs (core 17A) phải tiếp tục PASS nguyên vẹn; goNav vẫn là
đường điều hướng duy nhất per-tab; zero-fake (mọi nút/menu tab chạy thật); registry/WM
không đụng; đóng tab cuối đi qua closeWin chuẩn (click nút X caption — không gọi thẳng).

## ADR-17C — Edge History & Favorites (phiên này)
**Problem (đo runtime):** không history model (Ctrl+H chết), không favorites (star không
tồn tại, Ctrl+D chết, "Add to Favorites" trong Explorer ctx là disabled từ trước), không
favorites bar, More menu thiếu History/Favorites.
**Root cause:** 17A/17B chỉ có navigation stack per-tab — không có history model (khác
nhau: stack = phiên điều hướng của tab; history = nhật ký commit toàn browser) và không
có favorites model.
**Decision:**
- **history[] source of truth**: `edgeHist` [{page,title,t}] cap 200 newest-first, persist
  'edgeHistory'. **Ghi DUY NHẤT tại navigation commit**: goNav push=true (back/forward
  push=false KHÔNG ghi — yêu cầu Phase 4) + seam external push. KHÔNG ghi 'ntp'/'edge://*'.
  Title cập nhật qua MutationObserver #tabTitle sẵn có (extend additive — copy title vào
  entry đầu nếu page khớp).
- **favorites[] source of truth**: `edgeFavs` [{page,title}] persist 'edgeFavs' —
  REFERENCE tới page string, không copy page state (yêu cầu Phase 4).
- **recentPages = DERIVED** `edgeRecentPages(n)` từ history (unique) — không storage thứ 3.
- **Internal pages** 'edge://history' (list + relative time + xóa entry ✕ + Clear browsing
  data) và 'edge://favorites' — thêm vào pages{} (additive); xem được OFFLINE (local pages —
  offline check thêm điều kiện !edge:// ; edgeURLOf thêm branch edge:// hiển thị nguyên văn).
- **Star button** trong address bar (on/off theo current ∈ favs); Ctrl+D / click star →
  w11Dialog "Favorite added"/"Edit favorite" (Name input + Done/Remove — Edge flyout);
  **favorites bar** dưới edge-bar khi có favs (click mở, ctx Open/Remove).
- Keyboard: Ctrl+D, Ctrl+H (goNav edge://history), Ctrl+Shift+O (edge://favorites);
  More menu thêm History/Favorites (trước Copy link).
- **Hooks additive vào vùng frozen 17A/17B (ghi rõ, behavior cũ không đổi — regression
  suites 17A+17B PASS là invariant)**: 2 dòng trong goNav (histAdd + updateStar), 1 dòng
  seam push, 1 điều kiện offline check, 1 branch edgeURLOf, 2 entries pages{}, extend
  MutationObserver. Không sửa dòng nào khác của core/tabs.
- Migration: keys mới độc lập — edgeState2 (17B) đọc nguyên trạng, history/favs khởi đầu rỗng.
**Alternatives bị loại:** ghi history trong show() (refresh/back sẽ ghi duplicate — sai
yêu cầu); favorites copy title+stack (copy state — cấm); hub sidebar UI như Edge thật
(internal page đủ chức năng, ít xâm lấn layout frozen hơn).
**Invariants:** verify-edge (17A) + verify-tabs (17B) tiếp tục PASS nguyên vẹn; goNav vẫn
là đường điều hướng duy nhất; zero-fake; không đụng subsystem ngoài Edge.

## ADR-17D — Edge Downloads (phiên này)
**Problem (audit):** không tồn tại download model — không download nào có thể xảy ra trong
browser (link download, Ctrl+J, shelf, downloads page đều không có).
**Root cause:** chưa từng được xây; và fs mô phỏng cần nguồn download hợp lý (không có
mạng thật để tải file thật — nội dung sinh mô phỏng như decoder Photos ADR-16).
**Decision:**
- **downloads[] source of truth** `edgeDls` [{id, name, url, size, received, state, t}]
  persist 'edgeDownloads' (received chỉ persist khi terminal-state; đang tải mà reload =
  'failed' — Edge cũng interrupt).
- **Lifecycle máy trạng thái RÕ**: queued → downloading → completed | cancelled | failed.
  Transition qua MỘT hàm `dlTransition(dl, next)` — validate cạnh hợp lệ, cấm mutate khác.
- **Progress do MODEL điều khiển**: timer per-download trong model tick 150ms cộng
  received theo speed giả lập cố định seed theo id (KHÔNG render tự sinh số — UI chỉ đọc
  received/size); timer dọn khi terminal-state/close.
- **File ghi vào Filesystem CHỈ khi commit completed**: store.set + withDir('Downloads')
  đúng 1 chỗ trong dlTransition(completed); tên đụng → suffix " (n)" như Edge;
  cancel/failed KHÔNG ghi gì. Explorer là READER thuần.
- **Retry = PHIÊN MỚI**: entry mới unshift với id mới, entry cũ giữ nguyên state
  cancelled/failed trong lịch sử (không mutate).
- **Nguồn download THẬT trong thế giới mô phỏng**: trang studyroom.net thêm section
  "Tài liệu" 3 link download (.pdf/.txt/.zip — size cố định); content sinh deterministic
  (pattern ADR-16); ngoài ra `edge://downloads` + shelf.
- **UI**: shelf flyout (nút ⬇ address bar + tự hiện khi bắt đầu tải, progress bar, Cancel/
  Retry/Open/Open folder qua navTo+launch — API frozen); edge://downloads page (list đầy
  đủ + Remove from list + Clear completed); Ctrl+J; More menu thêm Downloads.
- Failed simulation: mất mạng GIỮA lúc tải (pcOnline=false tại tick) → failed — causal thật.
- Hooks additive 17A-C (pattern 17C, regression 3 suite = invariant): 1 entry pages{},
  1 nút addressbar, 1 keyboard case, 1 More item, section studyroom.net.
**Alternatives bị loại:** tải thật qua fetch (CORS + không ghi được bytes vào fs mô phỏng
có ý nghĩa); progress render-side (cấm theo yêu cầu — model-driven).
**Invariants:** 17A/17B/17C suites PASS nguyên vẹn; fs ghi qua store.set+withDir đúng 1
điểm commit; timer tự dọn; zero-fake; không đụng Explorer/Registry.

## ADR-17E — Edge Browser Settings (phiên này)
**Problem (audit):** không edge://settings, không settings model; engine hardcode Google
(resolveFrame + ntp search); download folder hardcode 'Downloads' tại commit 17D; favbar
luôn hiện khi có favs (không toggle); không startup mode/zoom/home button/reset/clear-from-settings.
**Root cause:** chưa có browser-settings model — behaviors rải hardcode trong renderer.
**Decision:**
- **edgeSettings source of truth** persist 'edgeSettings': {startup 'ntp'|'continue',
  showFavBar, showHome, zoom, dlFolder, dlAsk, engine 'google'|'bing'|'ddg'} +
  EDGE_SET_DEFAULTS (reset). Mọi page/runtime ĐỌC-GHI qua edgeSettingsGet/edgeSetSet —
  không duplicate với History/Favorites/Downloads models (clear thao tác trên models đó
  qua cùng setters các trang dùng).
- **Bindings (hooks additive vào vùng frozen, regression 4 suite = invariant)**:
  favbar render thêm điều kiện showFavBar (17C); nút Home optional trong edge-bar → goNav
  ntp (17A layout, additive); eBody style zoom = settings.zoom (default 100 = no-op);
  **startup mode**: el.__edgeInit hook đầu renderEdge — cửa sổ Edge MỚI (launch) với
  startup='ntp' → session reset về 1 tab NTP (history/favs/downloads GIỮ — đúng Edge
  "Open the new tab page"); 'continue' = behavior 17B hiện tại. Không đụng WM.
- **Engine binding**: resolveFrame non-URL branch → theo engine (google igu / bing qua
  reader-mode r.jina.ai vì bing chặn iframe / ddg lite ?q=); thêm rule bing.com/search +
  duckduckgo q; ntp search build page theo engine. Search-subsystem seam vẫn set
  google.com/search — OUT-OF-SCOPE (Search frozen), ghi nhận.
- **Downloads binding**: commit 17D ghi vào edgeSettings.dlFolder (1 token hook) +
  dl.savedDir per-entry (Open/folder của entry cũ trỏ đúng nơi đã lưu); `edgeDlRequest`
  wrapper — dlAsk=true → w11Dialog hỏi tên+folder trước khi edgeDlStart (17D nguyên trạng);
  call-site studyroom.net đổi sang wrapper; Retry không hỏi lại (Edge).
- **edge://settings page**: sidebar 7 sections (On startup/Appearance/Downloads/Privacy/
  Search engine/Default browser/Reset) + **settings search** live filter rows; Default
  browser = read-only simulation ("Edge is your default" — không nút giả); Clear browsing
  data (history + download list checkboxes → thao tác models thật); Reset = confirm →
  defaults + rerender.
**Alternatives loại:** per-site zoom (ngoài scope); sửa Search seam theo engine (Search frozen).
**Invariants:** 17A/B/C/D suites PASS nguyên vẹn (defaults giữ behavior cũ y hệt);
zero-fake; mọi setting có tác động đo được; persist thật; không TODO.

## ADR-18 — Notification Center (phiên này)
**Problem (đo runtime):** (1) toast REPLACE thay vì stack — 2 sự kiện đồng thời (router off
→ "Wi-Fi mất" + "PC mất Internet") chỉ hiện 1 toast, thông báo bị nuốt; (2) new-detection
bằng heuristic count + t>now-300ms (mong manh, đã suýt ghost-toast); (3) NC không grouping
theo nguồn; (4) không Do-Not-Disturb; (5) không action buttons; (6) không persistence —
reload mất sạch (history = store.notifications ring-buffer cap 6 của producer).
**Root cause:** store.notifications (state.js) vừa là PRODUCER SIGNAL vừa bị dùng làm
HISTORY — không có Notification Center model riêng; toast lifecycle 1-slot DOM;
không action routing.
**Decision:**
- **KHÔNG sửa state.js** (Filesystem/store frozen): store.notifications giữ nguyên vai trò
  producer ring-buffer của causal room (phone.js/app.js HUD vẫn đọc — không đụng).
- **NC model trong desktop.js — source of truth của subsystem**: `ncHistory` [{id, icon,
  title, body, t, read}] cap 20 persist 'notifHistory'; ingest qua subscribe SẴN CÓ
  (subscribeToasts giữ TÊN — shell open() gọi, đổi ruột thành ncIngest): diff theo
  timestamp t (mọi entry t > ncLastT là mới — bắt ĐỦ N entries cùng batch, hết nuốt).
- **Toast lifecycle stack**: tối đa 3 toast đồng thời (Windows), mỗi toast tự quản
  auto-dismiss 5s, xếp dọc từ dưới lên, toast mới vào là đẩy stack; mọi toast render qua
  MỘT hàm showToast từ ncIngest — app không tự render toast hệ thống (vs-notif của VS Code
  là in-app notification flyout của app đó như VS Code thật — không phải toast hệ thống,
  ghi nhận, không đụng app frozen).
- **Grouping**: NC panel nhóm theo title (= nguồn: Wi-Fi/PC/Mất điện) — header nguồn +
  items, collapse mặc định mở (Win11 group by app).
- **DND model**: `ncDnd` persist 'ncDnd'; bật → toast KHÔNG hiện (vẫn vào history — đúng
  Windows); nút toggle trong nc-head (icon moon + trạng thái); **priority xuyên DND**:
  icon '⚡' (Mất điện — critical của causal room) vẫn toast khi DND bật (Windows priority).
- **Action routing**: bảng NC_ACTIONS theo title nguồn — 'Wi-Fi'/'PC' → [Network settings]
  (settingsPage='network' + launch('settings') — API frozen chỉ GỌI); action buttons trên
  cả toast lẫn NC item; action = {label, run} chạy thật.
- Clear one/all thao tác ncHistory (store.notifications không đụng); Settings toggle
  notifications chặn toast giữ nguyên binding (đọc settingsToggles).
- **Migration**: lần đầu hydrate — seed ncHistory từ store.notifications hiện có.
**Alternatives loại:** sửa notify() trong state.js thêm id/priority (state.js frozen);
action khai báo tại nguồn (cùng lý do — bảng routing phía NC).
**Invariants:** store.notifications producer không đổi format; phone/HUD reader nguyên
trạng; subscribeToasts giữ signature; calendar flyout phần lịch không đụng; zero-fake
(DND/priority/actions đều đo được); không TODO.

## ADR-19 — Clipboard Service (phiên này)
**Problem (đo runtime):** Win+V panel chỉ là list dán lại — không Pin (hasPinBtn=false),
không Delete per-item, không Clear all, không timestamp; click item = paste-to-OS-clipboard
duy nhất (không đưa item lên đầu như Windows); dedupe global thay vì consecutive
(copy A→B→A xóa A cũ — Windows giữ, chỉ dedupe LIÊN TIẾP); file-copy cut không vào history
nhưng copy có (đúng), text data persist nhưng files data=null (mất sau reload — hiển thị
label nhưng click chết = dead item tiềm ẩn).
**Root cause:** không có Clipboard Service model — clipHistory là mảng thô + flyout render
tối giản; không pin model; không action routing per-item; persistence bỏ rơi files data.
**Decision:**
- **Service model**: clipHistory [{id, kind:'text'|'files', label, data, t, pinned}] cap 25
  (Windows), persist 'clipHistory2' (text: full data; files: METADATA {name,type} — đủ
  hiển thị + re-copy; nội dung file lấy lại từ fs khi paste → không dead item);
  **migration từ 'clipHistory' cũ** (thêm id/pinned).
- **clipPush = cửa DUY NHẤT ghi** (giữ tên/signature — mọi call-site frozen: Notepad
  Ctrl+C/X, Explorer setClipboard, Edge copy-link, Calculator Ctrl+C giữ nguyên):
  dedupe CONSECUTIVE-only (so head), item trùng sâu hơn vẫn thêm mới (Windows);
  eviction bỏ item UNPINNED cuối (pinned không bị đẩy — Windows).
- **Paste routing**: click item text → navigator.clipboard.writeText + đưa item lên ĐẦU
  (recency như Windows) + nếu focus đang ở textarea/input của app → paste thẳng vào caret
  (setRangeText + input event — Win+V paste trực tiếp); files → clipboard nội bộ Explorer
  như cũ + lên đầu.
- **Pin model**: pin/unpin per-item persist; pinned hiện trước; Clear all CHỈ xóa unpinned
  (đúng Windows); Delete per-item ✕.
- **Panel**: item = preview 2 dòng + relative time + hàng nút (pin/delete) hover; header
  "Clipboard" + Clear all.
**Alternatives loại:** đọc navigator.clipboard.readText để sync clipboard ngoài (permission
prompt + không có trong khung frozen — service chỉ quản clipboard TRONG shell).
**Invariants:** clipPush/setClipboard signatures giữ nguyên (call-sites frozen không đổi);
clipboard (Explorer files) model không đổi; Win+V/Ctrl+Alt+V binding + light-dismiss +
Esc giữ; zero-fake; không TODO.

## ADR-3 — Window Manager: Taskbar/Window Lifecycle
**Hiện trạng (bug đã xác nhận):** taskbar là danh sách CỨNG 7 app → app ngoài danh sách
(Notepad/Photos/Settings) đang chạy KHÔNG có icon; minimize chúng = cửa sổ mất không lấy lại
được (đúng lớp bug "icon biến mất sau minimize" user báo). Click taskbar khi cửa sổ không focus
lại minimize nó (sai Windows). Sau minimize/close không chuyển focus.
**Quyết định:** taskbar = `tbPinned (persist) ∪ running`; app đang chạy LUÔN có icon (bất biến).
Click theo máy trạng thái Windows: not-running→launch · minimized→restore+focus ·
running-not-focused→bring-to-front · focused→minimize. `minimizeWin()`/`focusTopWindow()` là
đường duy nhất — mọi caller (cap button, taskbar, Win+↓, jump list) dùng chung. Pin/Unpin taskbar
thành hành vi thật (hết disabled).

## ADR-4 — Windows Shell: chỉ nối phần phụ thuộc ADR-3 (Pin to taskbar từ Start/desktop menu),
không đụng phần đã verify.

## ADR-5 — Applications: không đổi kiến trúc; guard Notepad save vào path readonly → ép Save As.

---

# VERIFICATION & FREEZE STATUS (runtime, 2026-07-27)

## Subsystem 1 — Desktop Shell: **FROZEN** ✔ (Finalization Pass, 2026-07-27)

### Finalization (`verify-deskfinal.mjs` — 20/20, 0 pageerror):
**ISSUE-1 RESOLVED — Group drag:**
- pointerdown trên icon thuộc multi-selection → kéo CẢ selection (đo: 3 icon allMoved,
  app icons ngoài selection đứng yên)
- offset tương đối bảo toàn (đo: relDiff trước/sau drag bằng nhau)
- insertion preview cho CẢ nhóm (đo: 3 preview elements khi kéo nhóm 3)
- resolver NGUYÊN TỬ: occupancy = mọi icon ngoài nhóm, member claim tuần tự trong
  cùng một grid instance → drop lên vùng ô bận: noOverlap ✔
- persist mọi icon đã di chuyển ✔ · undo = MỘT op `deskmove` {positions} — 1 lần Ctrl+Z
  trả cả 3 icon về chỗ cũ (đo) ✔
- kéo icon NGOÀI selection → chỉ icon đó di chuyển (đo onlyOne) ✔
**ISSUE-3 RESOLVED — Space vs type-select:**
- type-select bỏ qua Space (không vào buffer, không reset — timeout 1s giữ nguyên);
  repro audit cũ (Space rồi 'g' trong 1s) giờ chọn đúng gamma ✔
- Space plain = chọn icon focus, Ctrl+Space = toggle (Windows) ✔
- chuỗi search lặp sau timeout hoạt động y cũ (alpha → beta) ✔
**ISSUE-2 → DEFERRED to Window Manager** (DEP-1 bên dưới — nguyên nhân là WM
single-instance model, không phải Desktop Shell; không hack tại Desktop).
**Không regression Desktop:** dup-name dialog ✔ Shift+Del confirm+permanent ✔ arrow/Home/End ✔.

### (bản verify ADR-1v2 trước finalization)
## Subsystem 1 — Desktop Shell (ADR-1v2, superseded by Finalization ở trên)
`verify-deskshell.mjs` — 26/26 checks + persist 7/7, 0 pageerror:
- **Layout engine** `makeDeskGrid(M)` module-level, API tái sử dụng (claim/nearestFree/cellAt/px/occupy);
  metrics theo view mode (small 60×72 / medium 76×90 / large 104×118); KHÔNG còn logic đặt icon trùng lặp —
  render, drag, sort đều qua engine (deskSortBy cũng claim() thay tự tính ô).
- **Drag**: insertion preview LIVE (ô resolve hiện dashed-box, né ô bận — đo notOnBusyCell),
  free-drag khi Align OFF, re-compact khi Auto arrange ON, drop resolve noOverlap.
- **Selection**: state module-level (source of truth, DOM là view) — click/Ctrl/Shift-range
  (đo rangeSize 4)/rubber-band/Ctrl+A/deselect; PERSIST qua reload.
- **Keyboard đầy đủ**: F2/Del/Shift+Del/Enter/Ctrl+A/C/X/V/Z/Ctrl+Space/Home/End/**Arrow-nav theo grid**
  (đo focusMoved + selFollows + Home/End đúng icon đầu-cuối) + focus rectangle dotted + type-select.
- **Context menu 0 dead-entry**: View (3 size THẬT đổi metrics engine + Auto arrange + Align + Show
  desktop icons toggle thật), Sort by 4 khóa + checkmark persist, Refresh, Paste, **Paste shortcut THẬT**
  (tạo entry {shortcut,target}), **Undo động** ("Undo Delete/Rename/Move" — label tính lúc mở menu, đo),
  New (Folder/**Shortcut wizard validate target**/3 loại file → inline-rename ngay), Terminal/Display/Personalize.
- **Icons fs-backed**: rename/duplicate(copy-paste)/delete/restore/**shortcut overlay mũi tên trắng**/
  open-shortcut resolve target (folder→navigate, file→app, mất target→dialog "Problem with Shortcut").
- **Persistence 7/7**: pos, selection, view, sortMode, autoArrange, alignGrid, showIcons.
- Giới hạn giữ nguyên từ ADR-1: auto-arrange không reorder-theo-vị-trí-thả (re-compact only).

### (bản verify cũ ADR-1 — đã bị thay bằng v2 ở trên)
## Subsystem 1 (v1) — Desktop Shell: superseded
`verify-desk.mjs` — 13/13:
- Repro bug trước fix: kéo Edge đè Explorer → `overlap: true` (2 icon cùng ô). Sau engine:
- dropOnBusy: noOverlap ✔, edge dời sang ô trống gần nhất ✔ (2 lần liên tiếp)
- Sort by Name: alpha<mid<zebra theo thứ tự ô ✔, noOverlap ✔
- Auto arrange ON: nén column-major (8 icon = ô 0..7) ✔, kéo icon khi ON vẫn nén ✔
- Align to grid OFF: vị trí pixel tự do, không snap ✔
- Persist qua reload ✔ · 0 pageerror

## Subsystem 2 — Explorer + Filesystem: **FROZEN** ✔ (ADR-7 fidelity pass, 2026-07-27)
Verify runtime 4 suite — **27/27 + 24/24 + 16/16 + 13/13 PASS, 0 pageerror** (screenshots
explorer-adr7.png, explorer-thispc-adr7.png, explorer-search-adr7.png):
- **P0**: address bar = fsDisplayPath (D:\, Recycle Bin, This PC — hết bug 'C:\Users\user\D:');
  address bar mở FILE qua association; autocomplete complete cả file; breadcrumb known folder
  = This PC › Documents (đúng Win11, fsParent user-root → This PC); sidebar parity: Home /
  OneDrive - Personal / Quick access (qaPins persist) / Recycle Bin / This PC + 6 known folders
  (thêm Music+Videos vào fs thật + migration) / C: / D: / Network (virtual rỗng, readonly);
  This PC = Folders (6) + 2 drives, status đếm 8 items, không column header; sort per-folder
  (filesSortByDir persist, đối xứng filesGroupByDir — filesSort giờ là derived); search đệ quy
  subtree (≤6 cấp) + Home/This PC quét toàn profile + D:, kết quả mang __dir + location path,
  Filter⌄ trên toolbar khi search (đúng chỗ Win11 — đã bỏ "Filter by" khỏi bg ctx menu).
- **P1**: toolbar Sort⌄/View⌄/…(Select all/Invert/Properties) dùng menu-builder chung với bg
  ctx (không duplicate spec); Preview/Details pane (expPane persist, Alt+P / Alt+Shift+P);
  ITEM_SEL '.exp-row,.exp-tile' fix bug icon-view click bị mainEl xóa selection; marquee
  selection (khung kéo vùng trống, Ctrl=toggle); keyboard: Arrow/Home/End (+Shift range,
  icon-view theo cột), type-select, Backspace=Back, Ctrl+L/Alt+D=address, Ctrl+Shift+C=Copy
  as path (quoted, đa file); Undo phủ thêm paste/new (doUndo vẫn là nơi đảo op DUY NHẤT);
  mọi op trên kết quả search dùng __dir (open/ctx/delete/restore-origin/rename/cut);
  drop-target gate qua fsWritable (hết thả vào This PC/C:/Network).
- **P2**: fileAssoc registry (ext→typeName/opensWith/app) = nguồn duy nhất cho
  entryTypeName/openEntry/Open with/Properties; ext lạ → dialog "How do you want to open
  this file?" (không im lặng mở Notepad); Properties có Size on disk (cluster 4KB) +
  Location qua fsDisplayPath; Pin/Unpin to Quick access (ctx folder, sidebar+Home cùng
  nguồn qaPins, pin chết tự ẩn); New→Shortcut wizard trong Explorer (createShortcutInto,
  cùng format ADR-1v2); status bar 2 nút chuyển view góc phải.
- Persistence verify qua reload thật: qaPins / filesSortByDir / expPane sống; format cũ
  đọc được (fsMigrate thêm Music/Videos).
- Out of scope ghi nhận: taskbar/WM multi-instance (DEP-1), redo (DEP-2), accelerators
  (DEP-3) — không thuộc Explorer; Desktop Shell vẫn dùng wizard shortcut riêng của nó
  (frozen), có thể hợp nhất khi mở băng.

### (bản freeze ADR-6 trước đó — superseded)
## Subsystem 2 — Explorer + Filesystem: **FROZEN** ✔ (ADR-6 completion, 2026-07-27)
`verify-explorer-adr6.mjs` — 26/26 + persist, 0 pageerror; regression drives/nav (p3) NONE:
- **Home** virtual folder: default landing (Win11), Quick access 5 tile + Recent files THẬT
  (từ recentFiles, lọc file còn tồn tại), breadcrumb 'Home', readonly gate, tile navigate.
- **OneDrive** = root thật ghi được (đúng bản chất Win11 folder-trong-profile), sidebar sống,
  This PC listing, tạo file + persist qua reload. KHÔNG fake sync UI.
- **Tiles view** (view thứ 4): icon 32 + 2 dòng tên/loại·size, persist.
- **Filter by** All/Folders/Documents/Images — lọc thật, reset khi đổi folder (như Windows).
- **Group by hoạt động trong icon/tiles views** (header flex-basis 100%).
- **Address bar autocomplete**: dropdown folder khớp prefix, ↑↓ chọn, Tab nhận completion,
  Enter điều hướng (đo đủ chu trình).
- Libraries: bỏ qua CÓ CHỦ ĐÍCH (Win11 ẩn mặc định — thêm là UI chết).

### (bản freeze ADR-2 trước đó)
## Subsystem 2 (ADR-2) — superseded ✔
`verify-explorer2.mjs` — 21/21 (sau fix fsCanon case-insensitive 'this pc'):
- fsCanon: `C:\Users\user\Documents\Sub→Documents/Sub`, double-slash, `d:→D:`, This PC ✔
- This PC view: Folders(4) + Devices and drives(2), capacity bar, New disabled (readonly) ✔
- C: liệt kê Program Files/Users/Windows, breadcrumb "Local Disk (C:)", readonly ✔
- Navigation ảo→thật: C:→Users→user→Documents đáp xuống root thật, writable lại ✔
- Up chain: Documents→user→Users→C:→This PC ✔
- D: ghi được, tạo file, persist qua reload ✔
- Capacity C: TĂNG khi thêm 5KB dữ liệu (+20.7MB cluster-hóa — suy từ dữ liệu, không phải hằng) ✔
- Address bar hiểu 'This PC' ✔ · 0 pageerror

## Subsystem 3 — Window Manager: **FROZEN** ✔
`audit-wm.mjs` repro 3 bug: Notepad chạy KHÔNG icon taskbar (false), mất hẳn sau minimize
(false), click taskbar app không-focus bị minimize nhầm (true=bug).
`verify-wm3.mjs` — 12/12 sau ADR-3:
- App ngoài pinned: icon xuất hiện khi chạy ✔, còn sau minimize ✔, restore bằng click ✔,
  biến mất sau close ✔ (đúng vòng đời Windows)
- VS Code (case user báo): icon còn sau minimize ✔, restore ✔
- Máy trạng thái click: running-not-focused → bring-to-front (z cao nhất, KHÔNG minimize) ✔;
  focused → minimize ✔
- Minimize → focus rơi xuống cửa sổ visible z cao nhất (không còn .inactive) ✔
- Pin/Unpin taskbar thật + persist ✔ · 0 pageerror

## Subsystem 4 — Windows Shell: **FROZEN** ✔
- Desktop icon menu "Pin to taskbar" hoạt động thật (dùng chung tbPinned với ADR-3);
  Properties app icon mở dialog thật thay disabled.
- Không đụng phần đã verify khác.

## Subsystem — Clipboard Service: **FROZEN** ✔ (ADR-19, 2026-07-28)
Verify runtime `verify-clip.mjs` — **25/25 PASS (lần chạy đầu), 0 pageerror** (screenshot
clipboard-adr19.png):
- **Trước (đo)**: Win+V chỉ là list dán lại — không Pin/Delete/Clear all/timestamp;
  dedupe GLOBAL (sai — Windows chỉ dedupe liên tiếp); files data không persist → dead item
  tiềm ẩn sau reload.
- **Service model = source of truth**: clipHistory [{id,kind,label,data,t,pinned}] cap 25,
  persist 'clipHistory2'; **clipPush giữ SIGNATURE = cửa ghi duy nhất** — mọi call-site
  frozen (Notepad Ctrl+C/X #01-02, Explorer setClipboard #16, Edge copy-link, Calculator)
  không đổi một dòng; không app nào tự lưu history.
- **Dedupe CONSECUTIVE-only** (#03-04: copy A→A dedupe, A→B→A thêm entry mới — đúng Windows);
  **eviction bỏ unpinned cuối, pinned không bị đẩy** (#19-20: bơm 30 items, cap 25, pinned sống).
- **Paste routing**: click item → writeText + **recency lên đầu** (#10) + **paste thẳng vào
  textarea/input đang focus** (clipFocusTarget — Win+V behavior thật #09); files item →
  clipboard nội bộ Explorer; **files persist METADATA, re-materialize từ fs khi paste sau
  reload — không dead item** (#17/#24: paste notes.txt vào Downloads sau reload thành công).
- **Pin model**: pin/unpin persist, pinned hiện trước (#12/#23); **Clear all giữ pinned**
  (#13 — đúng Windows); Delete per-item (#15); file CUT không vào history (#18 — Windows).
- Panel: preview 2 dòng + relative time + nút pin/delete hover; Win+V (Meta+V) +
  Ctrl+Alt+V fallback + light-dismiss + Esc giữ nguyên binding cũ.
- Persistence + **migration từ 'clipHistory' cũ** (thêm id/pinned — #25); hydrateShellState
  chuyển sang clipHydrate.
- OUT-OF-SCOPE ghi nhận: đồng bộ clipboard HĐH thật (navigator.clipboard.readText cần
  permission prompt — service chỉ quản clipboard trong shell, ghi rõ không fake).

## Subsystem — Notification Center: **FROZEN** ✔ (ADR-18, 2026-07-28)
Verify runtime `verify-nc.mjs` — **25/25 PASS, 0 pageerror** (screenshots nc-toasts-adr18.png,
nc-panel-adr18.png):
- **Bug Critical cũ (đo)**: toast REPLACE thay vì stack — batch 2 sự kiện (router off →
  Wi-Fi mất + PC mất Internet) nuốt còn 1; new-detection heuristic count+300ms mong manh.
- **NC model = source of truth của subsystem**: ncHistory [{id,icon,title,body,t,read}]
  cap 20 persist 'notifHistory'; **store.notifications (state.js frozen) GIỮ NGUYÊN vai trò
  producer ring-buffer** của causal room (phone/HUD reader không đụng — verify #19: clear
  all không chạm producer); ingest DIFF THEO TIMESTAMP trong subscribeToasts (giữ tên/
  signature — shell open() gọi nguyên trạng) → bắt đủ N entries cùng batch (#01-02).
- **Toast stack lifecycle**: tối đa 3, xếp dọc restack động (#03), mỗi toast tự quản
  auto-dismiss 5s (#06), click → mở NC (#08), đầy → bỏ cũ nhất; MỌI toast qua showToast
  từ ingest — không app nào tự render toast hệ thống (vs-notif của VS Code là in-app
  notification của app đó như VS Code thật — ghi nhận, không phải toast).
- **Grouping** theo nguồn title + count (#09); history sống qua NC close/reopen (#20).
- **DND model** persist 'ncDnd': toast chặn, history VẪN ghi (#12-14 — đúng Windows);
  **priority ⚡ xuyên DND** (#15 — test qua producer format; tắt strip thật = desktop tắt
  → không thể toast, đúng causal); Settings toggle notifications=off vẫn chặn như cũ,
  cũng vẫn ingest history (#21-22).
- **Action routing** bảng NC_ACTIONS theo nguồn: Wi-Fi/PC → [Network settings] mở Settings
  Network page (API frozen chỉ gọi) — trên cả toast (#04-05) lẫn NC item (#17-18).
- Clear one/all thao tác ncHistory; persistence + migration seed từ store.notifications;
  reload giữ history + DND state (#23-25).
- OUT-OF-SCOPE ghi nhận: audio.notifPing trong app.js (3D HUD) tự subscribe producer —
  thuộc thế giới 3D, không phải NC subsystem.

## Subsystem — Edge Browser Settings: **FROZEN (17E)** ✔ (ADR-17E, 2026-07-28)
Verify runtime `verify-17e.mjs` — **32/32 PASS, 0 pageerror shell** (screenshot
edge-settings-adr17e.png) + regression **17A 32/32 + 17B 32/32 + 17C 30/30 + 17D 30/30
vẫn PASS** (invariant ADR: defaults giữ behavior cũ y hệt).
- **Trước (audit)**: không edge://settings; engine hardcode Google (resolveFrame + ntp);
  dl folder hardcode 'Downloads'; favbar không toggle; không startup/zoom/home/reset.
- **edgeSettings source of truth** persist 'edgeSettings' + EDGE_SET_DEFAULTS:
  {startup, showFavBar, showHome, zoom, dlFolder, dlAsk, engine} — mọi page/runtime
  đọc-ghi qua edgeSettingsGet/edgeSetSet; KHÔNG duplicate với History/Favorites/Downloads
  models (Clear thao tác models thật qua cùng setters).
- **Bindings đo được**: favbar toggle ẩn/hiện ngay (#06-07); home button optional → NTP
  (#08-09, biến mất sau reset #28); zoom → eBody style (#10); engine bind resolveFrame +
  ntp search (ddg→lite.duckduckgo #11, bing qua reader-mode vì chặn iframe, google igu);
  **dlFolder bind điểm commit 17D** (file vào Documents #13, KHÔNG rơi vào Downloads) +
  dl.savedDir per-entry (Open/folder entry cũ đúng nơi đã lưu #14); **dlAsk** →
  edgeDlRequest wrapper hỏi Save As TRƯỚC khi start (#15-16, cancel = không tạo session #17,
  Retry không hỏi lại — Edge).
- **Startup mode**: el.__edgeInit hook — cửa sổ Edge MỚI + startup='ntp' → reset 1 tab NTP,
  history/favs/downloads GIỮ (#23-24; bug stale edgePage seam var bắt bằng verify — cửa sổ
  mới push nhầm intent phiên trước, fix edgePage='' trong hook); 'continue' = 17B session
  restore nguyên trạng (#25).
- **edge://settings page**: 7 sections + settings search live filter (label/keywords/section,
  no-results state #04-05); Privacy Clear browsing data (checkboxes History/Download-list,
  counts thật, files giữ #19-21); Default browser = read-only simulation KHÔNG nút giả (#03);
  Reset = confirm → defaults, GIỮ favs/history/downloads (#26-29).
- Persistence + migration: edgeSettings key mới độc lập, 17C/17D keys nguyên trạng (#30-31).
- Ghi nhận OUT-OF-SCOPE: Search subsystem seam vẫn set google.com/search bất kể engine
  (Search frozen — intent routing của shell, không thuộc Edge).
- 17F+ (chưa làm): profiles, sync, extensions, devtools.

## Subsystem — Edge Downloads: **FROZEN (17D)** ✔ (ADR-17D, 2026-07-28)
Verify runtime `verify-17d.mjs` — **30/30 PASS, 0 pageerror shell** (screenshot
edge-downloads-adr17d.png) + regression **17A 32/32 + 17B 32/32 + 17C 30/30 vẫn PASS**.
- **Trước**: không tồn tại download model (không link, shelf, page, Ctrl+J).
- **downloads[] source of truth** 'edgeDownloads' [{id,name,url,size,received,state,t}]:
  **lifecycle máy trạng thái** queued→downloading→completed|cancelled|failed qua
  `dlTransition` DUY NHẤT (validate cạnh DL_EDGES — mutate khác bị từ chối).
- **Progress MODEL-DRIVEN**: timer per-download tick 150ms, speed cố định seed theo id
  (phHash) — UI (shelf + page) là READER thuần qua edgeDlUIHook (verify #05 progress tăng
  từ model, #06 bar đọc received/size).
- **File ghi vào fs CHỈ tại commit completed** — 1 điểm duy nhất trong dlTransition
  (store.set+withDir('Downloads'), suffix " (2)" khi đụng tên #13): #07 downloading chưa
  ghi, #09 cancel không ghi, #15 failed không ghi, #12 completed ghi đúng 1 file.
- **Retry = PHIÊN MỚI** (entry mới, entry cũ giữ nguyên state trong lịch sử #10/#19).
- **Failed CAUSAL**: mất mạng (router off) giữa lúc tải → failed tại tick (#14);
  reload giữa chừng → interrupted = failed khi hydrate (Edge semantics).
- **UI**: shelf flyout (nút ⬇ + tự hiện khi bắt đầu #03, Cancel/Retry/Open/folder);
  edge://downloads page (Ctrl+J #16, list mọi session + states #17-18, Remove-from-list
  không đụng fs #23, Clear completed giữ failed/cancelled + files #24-25); More menu.
- **Explorer/apps = reader**: Open đi qua openEntry → association (pdf không có handler →
  dialog "How do you want to open" — ĐÚNG Windows, #21/#21b); Open folder = navTo+launch
  (API frozen #22).
- Nguồn download: studyroom.net section "Tài liệu" 3 link (content sinh deterministic —
  pattern ADR-16); persistence + 17C keys độc lập (#26-29).
- 17E+ (chưa làm, ghi nhận): browser settings, devtools, profiles, sync.

## Subsystem — Edge History & Favorites: **FROZEN (17C)** ✔ (ADR-17C, 2026-07-28)
Verify runtime `verify-17c.mjs` — **30/30 PASS, 0 pageerror shell** (screenshot
edge-history-adr17c.png) + regression **17A 32/32 + 17B 32/32 vẫn PASS** (invariant ADR).
- **Trước (đo)**: không history model (Ctrl+H chết), không favorites (star không tồn tại,
  Ctrl+D chết), More menu không có History/Favorites.
- **history[] source of truth** 'edgeHistory' [{page,title,t}] cap 200 newest-first:
  ghi DUY NHẤT tại navigation COMMIT (goNav push + seam push) — back/forward/refresh
  KHÔNG ghi duplicate (#05); ntp/edge:// không vào history (#06/#09); title thật qua
  MutationObserver extend (#04).
- **favorites[] source of truth** 'edgeFavs' [{page,title}] — REFERENCE tới page, không
  copy state (#13 đo đúng shape); recentPages = DERIVED từ history (không storage thứ 3).
- **Internal pages** edge://history (list + relative time + xóa entry + Clear browsing
  data dialog #08/#10/#24) và edge://favorites (#21-22) — local, xem được OFFLINE (#26);
  click entry navigate (#11).
- **Star button** address bar on/off theo fav state (#14/#20); **Ctrl+D** = "Favorite
  added"/"Edit favorite" dialog (Name + Done/Remove/Cancel — Edge flyout semantics,
  #12/#17/#18); **favorites bar** hiện khi có favs, click mở + ctx Open/Remove (#15/#16/#19).
- Keyboard: Ctrl+D/Ctrl+H/Ctrl+Shift+O; More menu thêm History + Favorites (#23).
- **Hooks additive vào 17A/17B frozen (ghi trong ADR)**: 2 dòng goNav, 1 dòng seam,
  1 điều kiện offline, 1 branch edgeURLOf, 2 entries pages{}, extend observer — regression
  2 suite xanh chứng minh behavior cũ nguyên vẹn.
- Persistence: history/favs qua reload (#27-29); edgeState2 17B không đụng (#30);
  migration = keys mới độc lập, khởi đầu rỗng.
- 17D+ (chưa làm, ghi nhận): downloads, browser settings, devtools, profiles, sync.

## Subsystem — Edge Tabs: **FROZEN (17B)** ✔ (ADR-17B, 2026-07-28)
Verify runtime `verify-tabs.mjs` — **32/32 PASS, 0 pageerror shell** (screenshot
edge-tabs-adr17b.png) + regression core `verify-edge.mjs` 17A **32/32 vẫn PASS**.
- **Trước (đo)**: 1 tab cứng, nút + = goNav('ntp') (navigate, không phải tab), tab ✕ dead,
  không ctx menu, không Ctrl+T/W/Shift+T/Tab.
- **Session model 1 source of truth**: edgeSession {tabs[], active, closed[]}; tab =
  {id, nav {stack,idx,loading}, pinned, title} — MỖI TAB SỞ HỮU nav 17A riêng (verify
  #07-10: switch giữ stack/URL per-tab; #27: back 17A per-tab nguyên vẹn).
- **Hợp đồng 17A KHÔNG SỬA THÂN**: edgeNavGet() = nav của active tab (pattern sess ADR-13)
  — goNav/back/forward/loading/address-bar chạy nguyên văn.
- Tab ops đầy đủ: new (+ /Ctrl+T/More/ctx "to the right"), close (✕/Ctrl+W, active →
  neighbor phải-rồi-trái #13-14, **tab cuối = đóng cửa sổ qua caption chuẩn** #32),
  duplicate (clone nav + back stack #18-19), pin/unpin (group đầu strip, compact icon-only
  không ✕ #20-23), drag reorder cùng group (#24), restore closed (Ctrl+Shift+T, cap 10,
  giữ nav+vị trí #15-16, sau close-others #26), Ctrl+Tab/Ctrl+Shift+Tab cycle theo thứ tự
  strip (#11-12), Close other tabs (#25).
- Title per-tab: MutationObserver trên #tabTitle copy vào model — KHÔNG sửa renderer 17A.
- **Seam guard**: internal rerender set edgePage='' — external-intent seam (Search frozen)
  không push nhầm page tab cũ vào tab mới.
- **Persistence 'edgeState2'** {tabs, active} + **migration 'edgeState' 17A → 1 tab**
  (#31); reload khôi phục 3 tabs + active + titles + per-tab stack (#28-30); closed[] là
  session-only (Edge).
- 17C+ (chưa làm, ghi nhận): history, favorites, downloads, browser settings.

## Subsystem — Edge Browser Core: **FROZEN (17A)** ✔ (ADR-17A, 2026-07-28)
Verify runtime `verify-edge.mjs` — **32/32 PASS, 0 pageerror của shell** (screenshot
edge-adr17a.png). Scope 17A: browser core — KHÔNG tabs/favorites/history/downloads (17B+).
- **Trước (đo)**: Back/Forward/More = DEAD buttons (onclick=false), không navigation stack,
  không loading state, không persistence.
- **Navigation model 1 source of truth**: edgeNav {stack, idx, loading}; currentPage =
  stack[idx]; stack khởi tạo ['ntp'] (NTP là entry đầu — Back về được, đúng Edge; bug
  idx=-1 root bắt trong verify); mọi điều hướng qua goNav (push cắt forward branch — #14);
  Back/Forward disabled đúng biên (#02/#08/#11) + Alt+←/→ (#13).
- **Loading state THẬT**: internal pages render tức thì KHÔNG fake spinner (#07); iframe
  pages: loading=true từ gắn src → event load thật (#17), progress bar + nút ↻↔✕ đổi theo
  (#18/#20); **Stop = hủy tải thật** (iframe→about:blank #19).
- **Address bar**: Enter parse qua resolveFrame (URL → trang; non-URL → Google search
  fallback #15); focus = select-all; **Escape = restore currentURL** (#21); Ctrl+L (#22);
  URL hiển thị = derived một chiều từ currentPage (#06).
- **Error page** offline ERR_INTERNET_DISCONNECTED causal (router/ethernet — #23/#24),
  giờ là page trong stack (Back thoát được).
- **More(…) menu THẬT**: New tab/Refresh/Copy link (clipboard + clipPush) — hết dead (#25).
- **Search seam GIỮ**: edgePage/edgeURL là external-intent vars — execSearchResult (Search
  frozen) set chúng, renderEdge phát hiện ≠ currentPage → push nav (#27/#28, không sửa Search).
- **Persistence 'edgeState'** {stack cap 30, idx}: reload khôi phục trang + CẢ back stack
  (#29-31 — "continue session" Edge).
- Renderer GIỮ NGUYÊN (ngoài scope core): resolveFrame reader-mode strategy (r.jina.ai),
  YouTube embed page, internal pages, iframe scale 0.8.
- Verify note: pageerror 'solveSimpleChallenge' đến từ IFRAME EXTERNAL (r.jina.ai anti-bot)
  — xác minh bằng run internal-pages-only = 0 error; suite lọc known-external, mọi error
  shell = fail như thường.
- 17B+ (chưa làm, ghi nhận): tabs model, favorites, history, downloads, settings, devtools.

## Subsystem — Photos: **FROZEN** ✔ (ADR-16, 2026-07-27)
Verify runtime `verify-ph.mjs` — **37/37 PASS, 0 pageerror** (screenshots
photos-gallery-adr16.png, photos-viewer-adr16.png):
- **Trước = stub** (đo: showsViewer=false — grid tên file + icon tĩnh, không mở được ảnh).
- **Image model — decoder mô phỏng deterministic**: content 'data:image/*' → <img> thật;
  content khác → hash(name+content) → scenic bitmap canvas (palette/resolution theo hash),
  cache — cùng file = cùng ảnh, kể cả qua reload (verify #35); ghi rõ là mô phỏng.
- **State 1 source of truth**: phView/phCur/phZoom/phFitZ/phRot/phPan/phSlide; gallery =
  Pictures collection (thumbnail ảnh thật #02); viewer context = ảnh cùng folder của phCur.
- **Viewer**: fit/1:1/±25%/wheel-zoom quanh con trỏ/pan drag/rotate L-R 90° (view-state,
  không ghi file — như MS Photos); toolbar + filename + index N/M + resolution; nav ‹ › +
  ←/→; slideshow F5 interval 3s THẬT (đo ảnh đổi sau 3.3s #24, Esc/click dừng, tự dọn khi
  minimize/close); keyboard đủ (+/−/Ctrl+0/Ctrl+1/R/Shift+R/Del/F2/F5/Esc).
- **Commands qua source of truth**: Delete → Recycle Bin với origin (store.set+withDir #30)
  + sang ảnh kế; Rename w11Dialog validate + dup-check (#26-28); Open containing folder =
  navTo+launch('files') (API frozen, chỉ gọi #29).
- **Seam `phOpenExternal(dir,name)`** (mirror ADR-8/14) — registry openFile; mở ảnh từ
  Explorer khi Photos đang mở → đổi ảnh (#32); fix bug seam cũ chỉ launch() không mang file.
- **Race fix trong verify**: rename/delete cập nhật phCur TRƯỚC store.set — subscribe
  live-refresh render ngay trong store.set, phCur stale bị guard null → crash 'reading dir'
  (bắt bằng pageerror listener, đã sửa, suite sạch).
- Persistence 'phState' {cur} — reload mở lại đúng ảnh (#34); zoom/rot là session-state
  (Windows không persist).
- Known limits (ghi nhận): không edit/crop/filter (MS Photos có — cần editor model riêng);
  không fullscreen riêng (maximize WM đảm nhiệm); decoder là mô phỏng (fs không có pixel
  bytes thật — trừ file data-URL).

## Subsystem — Calculator: **FROZEN** ✔ (ADR-15, 2026-07-27)
Verify runtime `verify-calc.mjs` — **42/42 PASS (lần chạy đầu), 0 pageerror** (screenshots
calc-adr15.png, calc-history-adr15.png):
- **Đúng sẵn từ trước (audit xác nhận, GIỮ NGUYÊN)**: state machine tuần tự KHÔNG precedence
  (2+3×4=20 — đúng Windows Standard, verify #09); operator chain hiện running total (#10-11);
  op swap 2+×3=6 (#12); % semantics Windows (100+10%→10, =→110; 200×10%=20 — #18-20);
  CE giữ pending op (#26-27); unary sqr/√/1/x + error text đúng (#21-25); keyboard map đầy đủ.
- **Fix Critical: repeated equals** — lastOp/lastB register: 2+3= (5) = (8) = (11), expr
  hiện '8 + 3 =', digit mới reset (verify #13-17). Máy cũ 5/5/5.
- **Memory register** calcMem + hàng MC/MR/M+/M−/MS trên layout Standard: MS/M+/M− (memory
  rỗng = 0 như Windows), MR recall, MC clear + disable MC/MR, indicator M, persist (#29-33, #40).
- **History model** calcHist cap 20, ghi khi '=' hoàn chỉnh (không ghi unary lẻ), flyout
  (Win11 cửa sổ hẹp), newest-first, click recall, Clear all thật, persist (#36-39, #41).
- **Display formatter** fmtDisp: thousands separator CHỈ tầng render (1234567→1,234,567),
  giữ nguyên văn decimals đang gõ (1,234,567.89 — #07-08); calc.out raw = source of truth;
  expression line cũng qua formatter.
- **Clipboard**: Ctrl+C copy display (+ clipPush shared Win+V history), Ctrl+V paste số
  (strip separator).
- Known limits (ghi nhận, không fake): Standard-only — không Scientific/Programmer/Date
  (cần expression engine precedence khác state machine Standard; menu mode không render
  để không tạo dead entry).

## Subsystem — Notepad: **FROZEN** ✔ (ADR-14, 2026-07-27)
Verify runtime `verify-np.mjs` — **39/39 PASS, 0 pageerror** (screenshot notepad-adr14.png):
- **P0 Document model**: npBuf working buffer + notepadFile binding; **dirty = DERIVED**
  (buf ≠ disk) — 2 bug Critical đo được đã chết: (1) buffer chưa save MẤT khi zoom/wrap
  (verify #05/#07: buffer + native undo SỐNG qua view change — render giờ là partial
  applyView, không full re-render); (2) File>New/Open khi dirty → save-guard dialog
  Save/Don't Save/Cancel (verify #08-10).
- **Close = HOT-EXIT** như Notepad Win11 thật ("continue previous session"): đóng không hỏi,
  npSession {file, dirty buf} persist, mở lại/khôi phục cả sau page-reload (verify #33-37,
  disk không bị pollute #36); không đụng caption WM (frozen).
- **P1 Find/Replace bar** (Notepad 11): Ctrl+F/Ctrl+H, Enter/F3/Shift+F3, match-case toggle,
  match count, Replace/Replace All qua setRangeText (giữ undo), Esc đóng (verify #15-23);
  **Go To** Ctrl+G + out-of-range error đúng Windows (#24-26).
- **P2**: menu Edit thêm Find/Find next/Replace/Go to; status bar thêm character count;
  launch mặc định = Untitled (Win11) thay vì ép notes.txt.
- **P3**: font settings (gear: 4 family + 6 size, áp thật + persist); zoom/wrap/statusBar
  persist 'npView' (trước là biến module mất khi reload).
- **P4**: Open menu = Recent (shared key recentFiles) + Documents; mở qua Notepad cũng
  track recentFiles (Start Recommended/jump list tự thấy — format không đổi).
- **Seam `npOpenExternal(dir,name)`** (mirror ideOpenExternal ADR-8): registry openFile gọi
  qua đây — mở file khi cửa sổ ĐANG mở cũng đổi document (verify #39, bug tiềm ẩn cũ:
  launch() chỉ restoreWin không re-render body).
- Known limits (ghi nhận): không tabs (Notepad 11 có — cần multi-instance DEP-1);
  encoding/CRLF là hiển thị tĩnh (buffer JS không phân biệt); Print/Page setup disabled
  có chủ đích như cũ.

## Subsystem — Terminal: **FROZEN** ✔ (ADR-13 + ADR-13b, 2026-07-27)
Re-audit theo checklist phiên sau: suite gốc 46/46 vẫn PASS; tìm thêm 4 gap → ADR-13b:
- **Completion engine 2 chế độ** (verify-term2 12/12 PASS): token đầu = command names
  (PS_COMMANDS — chỉ lệnh THẬT trong switch) + app id/exe từ registry ('sys'→systeminfo,
  'mspa'→mspaint, cycle nhiều candidates); token sau = path completion ĐA CẤP
  ('Documents\no'→'Documents\notes.txt', absolute path works); recompute khi input đổi.
- **Escape = clear line** (PSReadLine).
- **tasklist ĐỌC tmProcessList() provider (ADR-11)** — hết bảng PID/Mem tự tính theo index:
  PID tasklist == PID Task Manager Details (verify #11, một source of truth); sys procs
  map tên exe thật (MsMpEng.exe, svchost.exe); Image Name apps = key.exe khớp TM.
### (bản freeze ADR-13 gốc)
Verify runtime `verify-term.mjs` — **46/46 PASS, 0 pageerror** (screenshot terminal-adr13.png):
- **P0 core**: session model {cwd} + parser quote-aware (psTokens); prompt = fsDisplayPath(cwd)
  live; error messages PowerShell-style; history ↑/↓ + persist (termHist tên cũ giữ — jump
  list registry đọc, không đổi format).
- **P1 FS commands qua fs SOURCE OF TRUTH**: cd/chdir (relative + .. + ~ + drive + virtual),
  pwd, dir/ls (PS format Mode/LastWriteTime/Length, arg path, virtual C:/Windows lists
  System32 — hết bug đọc Object.keys thô liệt kê D: trong C:\Users\user), mkdir/md,
  touch/ni, type/cat, del/rm/erase, rmdir/rd, copy/cp, move/mv (đổi tên khi đích là file
  path), ren — TẤT CẢ đọc qua fsCanon/fsResolve/fsList, ghi qua store.set+withDir, chặn
  bằng fsWritable (mkdir trong C:\Windows → Access denied, verify #22).
- **P2 UX**: tab model termTabs [{name,log,cwd}] — new (+ / Ctrl+Shift+T), close ✕ THẬT
  (hết dead element), đóng tab cuối = đóng cửa sổ (WT); mỗi tab session/cwd/log riêng,
  switch giữ nguyên (verify #37-38); tab completion từ fs (prefix cwd, cycle, quote space);
  Ctrl+L = clear; Ctrl+C = copy selection / ^C cancel line; click giữ selection để copy.
- **P3**: whoami (deviceName\userName — đọc keys Settings ADR-12), ver, hostname, set
  (env thật của máy mô phỏng + prefix filter), title (đổi tên tab thật), systeminfo thêm
  Host Name; app launch resolve qua APPS registry id/exe/name (notepad/mspaint/… đều chạy,
  hết hardcode case 'calc').
- **P5 persistence** 'termTabs2' {tabs(log cap 120), active} + migration từ termLog cũ;
  reload giữ tab name/cwd/log/history (verify #41-44).
- **Hợp đồng ADR-8 GIỮ NGUYÊN**: psExec(cmd, io, sess?) — sess default psSharedSess ⇒
  VS Code terminal panel (frozen) không đổi call-site, tự nhận interpreter mới
  (verify #46: whoami chạy trong panel VS Code).
- Known limits (ghi nhận): không profiles CMD/bash (chỉ đổi prompt string — không thêm
  behavior thật); không pipeline/redirect (interpreter mô phỏng, ghi rõ trong help);
  scrollback cap 300 dòng. OUT-OF-SCOPE: prompt hardcode trong VS Code panel không update
  theo cwd (vùng VS Code frozen, ghi trong ADR-13).

## Subsystem — Settings: **FROZEN** ✔ (ADR-12, 2026-07-27)
Verify runtime `verify-settings.mjs` — **39/39 PASS, 0 pageerror** (screenshots
settings-adr12.png, settings-nightlight-adr12.png):
- **P0 shell**: SETTINGS_PAGES = registry duy nhất 7 trang {id,icon,label,sub,keywords} —
  sidebar + "Find a setting" (filter label/sub/keywords, click navigate, no-results state) +
  shell Search cùng đọc (thêm data, không sửa logic Search); keyboard sidebar
  (tabindex + Arrow/Enter); user mini card; page routing settingsPage persist như cũ.
- **P1**: **Night light HẾT TOGGLE GIẢ** — bug Critical: persist nhưng computed filter=none;
  giờ class night-light trên screenEl + sepia filter ĐO ĐƯỢC (verify #19; lỗi đầu tiên do
  selector sai chiều cha-con — deskOverlay là CHA screenEl — bắt bằng runtime check, đã sửa);
  Sound page mới: volume slider + mute bind CÙNG state 'volume'/'preMuteVolume' với Quick
  Settings (API audio.setVolume + uiSet, không duplicate state, verify #15-17); Notifications
  toggle chặn/mở toast THẬT (verify #21-22 với notification router thật).
- **P2**: wallpaper/accent/transparency/animations giữ nguyên effect provider
  (applyPersonalization/applySettingsToggles duy nhất).
- **P3 Apps**: Installed apps (10) + Default apps by ext — ĐỌC APPS registry (ADR-9, read-only).
- **P4 Accounts**: Change name thật (uiSet 'userName' + avatar initial); Sign-in options
  ghi rõ not-configured (không fake).
- **About**: Rename this PC thật (uiSet 'deviceName', validate ^[A-Z0-9-]{1,15}$ như Windows,
  sai → dialog lỗi); specs khớp phần cứng mô phỏng (i9-14900KS/64GB/RTX 5070 Ti/C:300+D:631).
- Persistence verify qua reload thật: wallpaper/accent/userName/deviceName/volume/settingsPage.
- Known limits (ghi nhận): routing 1 cấp (Win11 có category→subpage — số lượng setting hiện
  tại chưa cần); Start footer vẫn hiện 'user' cứng (Start Menu frozen — sync userName ghi
  OUT-OF-SCOPE); QS tile "Night light" toggle room-time, semantics khác night light màn hình
  (Windows Shell frozen — OUT-OF-SCOPE, ghi trong ADR-12).

## Subsystem — Task Manager: **FROZEN** ✔ (ADR-11, 2026-07-27)
Verify runtime `verify-tm.mjs` — **34/34 PASS, 0 pageerror** (screenshots taskmgr-adr11.png,
taskmgr-perf-adr11.png):
- **P0 Process provider** `tmProcessList()`: apps đọc TRỰC TIẾP windows Map (WM = source of
  truth, không lưu process riêng — verify #02/#15: End task qua closeWin, app biến mất cả
  taskbar lẫn TM); bg processes khai báo 1 lần (TM_BG); metrics random-walk có quán tính
  trong tmMetrics (verify #07: |Δ|<6%/tick; #08: store re-render KHÔNG randomize — bug cũ
  Math.random() inline mỗi render đã chết); PID ổn định (#27); metrics app đóng tự dọn.
- **Update loop 1s** (Win11 Normal speed): chỉ tick khi TM mở + visible + không minimized
  (#30 minimized → tick ngủ); interval tự clear khi TM đóng (#34); re-render giữ
  scrollTop + selection (#14).
- **P1 Processes**: 5 cột CPU/Memory/Disk/Network + % tổng trên header (Win11); sort mọi cột
  persist, numeric click-đầu = DESC như Windows (#09/#11); group Apps/Background CHỈ khi
  sort Name, cột khác = flat (#10/#12 — đúng Win11); End task toolbar (bg process không end
  được — không fake kill); **Run new task** dialog → resolve id/exe/name qua APPS registry
  (read-only) → launch() (#17-19, sai tên → dialog lỗi Windows).
- **P2 Performance**: CPU% = tổng provider + sparkline SVG từ 60 tick THẬT (#21), uptime
  phiên (#22), Memory GB = 8.2 + Σmem provider, Ethernet Kbps từ Σnet; causal giữ nguyên:
  router off → Disconnected (#24), strip/router cards.
- **P3 Details**: cùng provider + sort chung (key.exe/PID/Status/CPU/Mem K), không bảng riêng.
- **P4 Services**: giữ nguyên (Dhcp/Dnscache causal theo pcOnline #29).
- **App history**: CPU time/Network = TÍCH LŨY THẬT từ simulation tick (cpuTime/netTotal) —
  hết số bịa theo index (#25).
- Persistence: tmTab + tmSort qua uiState (#32/#33), hydrate lazy trong renderTaskmgr.
- End-task race fix: re-render TM sau closing-animation 160ms của closeWin (TM là reader,
  không đọc trạng thái trung gian của WM).
- Known limits (ghi nhận, không fake): App history chỉ phiên hiện tại (không persist qua
  reload — metrics là simulation session); Startup apps tĩnh (không có startup model);
  Services không start/stop được (không có service manager); không per-core CPU graph.

## Subsystem — Start Menu: **FROZEN** ✔ (ADR-10, 2026-07-27)
Verify runtime `verify-start.mjs` — **42/42 PASS, 0 pageerror** (screenshots start-adr10.png,
start-recctx-adr10.png), phủ: open/close/toggle/Esc/click-outside/**Ctrl+Esc** (Win key
fallback, stopImmediatePropagation trước Esc light-dismiss), pinned launch+close, pin/unpin
ctx (pinned: Unpin+Uninstall disabled; All apps: Pin/Unpin+Uninstall disabled), All apps A-Z
sections + sorted, Back, **view reset về Pinned mỗi lần mở** (bug kẹt All apps đã fix),
Recommended (chỉ file còn tồn tại, 4→More/Less→10, ctx Open/Open file location/Remove from
list — đều thật), rec click qua association ADR-9, search entry (click box hoặc **gõ chữ
bất kỳ → Search mode với query**, smSearch hết readonly/dead), keyboard roving focus
(ArrowDown từ search → pin đầu, arrows theo grid 6 cột, Enter kích hoạt), user menu
(Change account settings → Settings thật; Lock/Sign out disabled có chủ đích — không có
lock screen/multi-user), power flyout Sleep (veil + wake)/Restart (SHUTTING_DOWN→BOOTING→ON)/
Shutdown (→OFF + destroyAllWindows), persistence qua reload (startPinned/recentFiles/
Pinned-view). Pinned label = TÊN ĐẦY ĐỦ registry (trước cắt 'Microsoft Edge'→'Edge' —
sai Win11) + ellipsis.
- Source of truth: app metadata = APPS registry (ADR-9); pinned = uiState 'startPinned';
  recent = uiState 'recentFiles' (share với openEntry — không duplicate); view state =
  startAllApps/startRecExpanded module-level, reset tại toggleStartMenu (đường mở duy nhất).
- Không sửa subsystem khác: search chuyển mode qua flags sẵn có (startOpen/searchOpen/
  searchQ như tbSearch onclick); light-dismiss + Esc capture handler shell NGUYÊN TRẠNG;
  Ctrl+Esc là listener MỚI riêng biệt. Known limit ghi nhận: không folder trong pinned grid
  (Win11 có app folders) — cần drag-merge model, defer; accessibility/ARIA vẫn UNKNOWN.
- Flaky note: test 33 (sleep veil) nhạy timing khi suite chạy dài — 3/3 pass khi chạy tách,
  42/42 pass full-suite ở lần chạy cuối.

## Subsystem — Application Registry: **FROZEN** ✔ (ADR-9, 2026-07-27)
Verify runtime `verify-registry.mjs` — **31/31 PASS, 0 pageerror**, phủ đủ 8 surface:
desktop icons (label/launch), taskbar (pins/tooltip/launch/geo), Start (pinned + All apps 10
app + launch), Search (name + keywords 'browser'→Edge, 'process'→Task Manager), file
associations (.js→VS Code, .png→Photos, Type column, Properties "Opens with" = assocName),
Open with submenu sinh từ registry (txt: Notepad+VS Code, png: +Photos), unknown-ext dialog
sinh từ registry, jump lists qua provider (files/terminal/code/notepad), Task Manager,
Terminal `tasklist` không đổi behavior, Start Recommended, desktop shortcut resolve.
- **Registry = APPS mở rộng** (1 khai báo/app): name/assocName/deskLabel/icon/geo/dark/exe/
  keywords/exts/openWithTest/openFile/jumpList + TB_PIN_DEFAULT/START_PIN_DEFAULT +
  helpers appIcon/appAssocName/appForExt/appsForFile.
- **Duplicates đã xóa** (8 nhóm từ audit Phase 1): desktop iconDefs label/icon ×4 app;
  Open with submenu hardcode; open-dialog hardcode; fileAssoc opensWith display-name;
  openWithApp switch (giờ = `APPS[app].openFile`); jump list 4 if-branch (giờ = provider);
  tbPinned default ×3 + startPinned ×1 inline; label 'Task Manager'/'File Explorer'/
  'Visual Studio Code'/'Microsoft Edge' rải rác trong ctx menu/dialog/settings-firewall.
- **Behavior deltas có chủ đích (ghi trong ADR-9)**: (1) Start Recommended đi qua openEntry
  → file ảnh mở Photos thay vì bị ép Notepad (bug do duplicate launcher bypass association —
  verify #29); (2) Search match thêm registry keywords (verify #11/#12). Ngoài ra zero
  behavior change — verify #01-#09, #22-#27 xác nhận không regression.
- **Không phải duplicate (giữ nguyên, có lý do)**: danh sách `['edge','files','terminal','calc']`
  trong iconDefs = quyết định shell "app nào có desktop icon" (metadata vẫn từ registry);
  `notepadFile={...}` trong renderNotepad = logic nội bộ app tự mở file của nó.
- Invariant giữ: launch() lifecycle nguyên trạng; persistence keys không đổi format;
  Terminal tasklist output nguyên trạng; UI không đổi.

## Subsystem — VS Code: **FROZEN** ✔ (ADR-8 rebuild, 2026-07-27)
Verify runtime 4 suite riêng — **20/20 + 25/25 + 12/12 + 23/23 PASS, 0 pageerror** (screenshots
vscode-adr8.png, vscode-palette-adr8.png):
- **P0 Editor/Tabs**: buffer model theo PATH canonical, dirty = DERIVED (buffer≠disk, dot live
  khi gõ); editor create-once + `cmStates` cache → **undo/redo sống qua save + tab switch**
  (bug Critical cũ: full re-render hủy history); tab dirty dot ● ↔ ✕ hover đúng VS Code;
  đóng hết tab → watermark shortcuts (hết ép main.js); Ctrl+Tab cycle.
- **P1 Workspace/Save**: workspace = folder Documents thật — tree đệ quy expand/collapse,
  OPEN EDITORS, inline New File/Folder/Rename (F2), Delete → Recycle Bin; save theo path thật
  (hết bug save nhầm Documents), untitled/readonly → Save As; dirty-close dialog
  Save/Don't Save/Cancel; file watcher qua store.subscribe (light-refresh, không rebuild editor).
- **P2 Palette**: Ctrl+Shift+P (17 lệnh đều chạy thật) / Ctrl+P (quick open toàn workspace,
  kể cả file chưa mở, hiện detail path) / Ctrl+G goto line — routing ở `.ide` root, không phụ
  thuộc focus editor (bug cũ: chỉ chạy trong editor).
- **P3 Search/Replace + Panel**: search toàn workspace (buffer-aware), click hit → mở file +
  select đúng match; Replace All (buffer đang mở qua CM transaction giữ undo, file chưa mở ghi
  disk); panel PROBLEMS (empty-state thật)/OUTPUT (log sự kiện thật)/TERMINAL —
  **psExec extraction**: PowerShell interpreter dùng CHUNG với Terminal app (trade-off ADR-8,
  có regression test riêng cho Terminal app: echo/cls/ipconfig PASS).
- **P4**: Alt+Z wrap (Compartment reconfigure), Ctrl+B sidebar, activity click-lại = toggle,
  status bar interactive (Ln/Col → goto, problems → panel, bell → no-notifications).
- **Persistence** 'ideState' 1 key: tabs/open/activity/wrap/panel/sidebar/expanded + hot-exit
  (CHỈ buffer dirty — như VS Code); migration từ ideFiles/ideTabs/ideOpen cũ verify PASS
  (tab ghost không có trên disk bị drop, dirty buffer giữ).
- **Integration seam duy nhất `ideOpenExternal(path)`** — Explorer "Open with VS Code" +
  taskbar jump list gọi qua đây (verify seam PASS, không sửa logic Explorer/Shell).
- OUT-OF-SCOPE ghi nhận trong phiên: (1) Esc trên document khi không có popup → rời màn hình
  3D — behavior game của app.js (by design, không phải bug WM); (2) multi-instance window
  vẫn DEP-1 của WM. Known limits (ghi nhận, không fake): không minimap, không split editor,
  không extensions thật, Problems không có linter thật (empty-state trung thực).

## Subsystem 5 — Applications: **FROZEN** ✔
- Notepad: save vào path readonly (C:/Windows…) → tự chuyển Save As (writable-gate ADR-2).
- File hệ thống ảo (.exe trong C:) không mở bằng Notepad (`f.sys` guard).

## Global regression sau khi freeze cả 5: CORE 24/24 ✔ · DESK-ENGINE ✔ · EXPLORER-ADR2 ✔ ·
WM-ADR3 ✔ — 0 pageerror toàn bộ.

## DEFERRED CROSS-SUBSYSTEM DEPENDENCIES (từ Desktop Shell Finalization)

### DEP-1 — Enter trên multi-selection (AUDIT ISSUE-7) → deferred to Window Manager
Desktop Shell phía trigger ĐÃ đúng phạm vi của nó: Enter lấy selection và gọi openEntry.
Nguyên nhân chỉ-mở-một-file nằm ở **WM single-instance model** (windows: Map<appId, rec> —
một app một cửa sổ): mở tuần tự N file .txt thì Notepad chỉ còn file cuối. Sửa tại Desktop
(mở tuần tự + delay, hoặc UI tab giả trong Notepad) đều là workaround che kiến trúc → KHÔNG làm.
Điều kiện resolve: WM chuyển sang multi-instance (Map<instanceId>) — thuộc pass Window Manager.

### DEP-2 — Redo Ctrl+Y (AUDIT ISSUE-3) → deferred to shared undo infrastructure
undoStack là hạ tầng dùng chung Desktop+Explorer (một chiều, không redo stack). Thêm redo
chỉ cho Desktop sẽ chẻ đôi hành vi giữa hai surface → làm trong pass infrastructure chung.

### DEP-3 — Menu accelerator keys (AUDIT ISSUE-5) → deferred to Menu Engine
buildMenu là engine chung mọi surface (desktop/explorer/taskbar/notepad/jump list). Thêm
access-key chỉ khi mở từ desktop là fork hành vi menu → làm trong pass Menu Engine.

## Khác biệt kiến trúc còn lại (ghi nhận, không giấu)
- Auto arrange ON: kéo icon KHÔNG reorder theo vị trí thả (Windows cho phép chèn giữa) — engine
  chỉ re-compact. PARTIAL.
- WM vẫn single-instance per app (ADR-3 sửa lifecycle, không đổi mô hình instance) — taskbar
  grouping nhiều cửa sổ cùng app vẫn ngoài phạm vi.
- C:/D: capacity là mô hình suy diễn (baseline + cluster factor), không phải đo đĩa thật —
  bản chất web platform.
- Cây C: hệ thống là readonly tĩnh (Program Files/Windows) — đủ cho navigation, không mô phỏng
  đầy đủ ngàn file hệ thống.

## ADR-20 — Recycle Bin: source-of-truth pipeline (rbDelete/rbRestore/rbPurge/rbEmpty)

**Problem.** Trash chỉ là mảng `fs.Trash.children` bị 6 call-site (Desktop key, Explorer ctx,
Explorer deleteSel, Explorer xRestore, Photos, VS Code) tự splice/push. Hệ quả đo được ở runtime:
entry không có identity (chọn 1 dòng "dup.txt" → chọn cả 2, restore cả 2), restore push mù gây
trùng tên trong folder thường, dblclick trong bin MỞ FILE (Notepad), delete trong bin không confirm,
origin mất → item rơi vào Documents, không có delTime → không có cột Date Deleted, không có
capacity model, Recycle Bin Properties là folder-props generic.

**Root cause.** (1) Metadata model: entry = `{...item, origin}` — thiếu ID + delTime → mọi thao tác
định danh bằng `name` vốn KHÔNG unique trong bin. (2) Delete pipeline: không có cửa duy nhất —
mỗi call-site tự chế, không setting nào (capacity/confirm/dontMove) có chỗ sống. (3) Restore routing:
push mù không collision protocol, không recreate-folder protocol. (4) Trash view dùng nguyên render
đường folder thường của Explorer → thừa hành vi (open/new/rename/paste) sai với shell folder đặc biệt.

**Decision.**
- Entry model: `{ ...item, rbId, origin, delTime }`. `rbId` gán DUY NHẤT tại commit rbDelete.
- Pipeline (cửa duy nhất, mọi call-site đổi RUỘT sang gọi):
  - `rbDelete(ents, {permanent})` — confirm permanent/dontMove/confirmDelete/too-big-to-recycle
    theo `rbSettings`, commit splice+push một store.set, enforce capacity (purge oldest theo delTime),
    pushUndo `{type:'delete', rbIds, items}`.
  - `rbRestore(rbIds, destOverride?)` — origin mất → dialog recreate (Yes = mkdir -p tạo lại path);
    collision ở dest → dialog Replace/Skip/KeepBoth (KeepBoth = "name (2).ext"); strip metadata khi rời bin.
    destOverride = drag-out-of-bin (kéo từ bin ra folder = restore tới đó, Windows behavior).
  - `rbPurge(rbIds)` — confirm rồi xóa vĩnh viễn (Delete trong bin).
  - `rbEmpty()` — confirm ("Delete File" khi 1 item, "Delete Multiple Items" khi nhiều).
- `rbSettings {maxMB, dontMove, confirmDelete}` persist 'rbSettings' (null-safe `uiGet(...,null)||default`),
  UI = Recycle Bin Properties dialog thật (Custom size MB / Don't move files / Display delete confirmation).
- Trash view (nhánh `isTrash` trong renderFiles): cột Name/Original Location/Date Deleted/Size/Item type
  (sort key mới 'origin'/'deleted'), selection identity `K(f) = isTrash ? rbId : name`, dblclick/Enter =
  Properties, toolbar = Empty + Restore all/selected (New/Copy/Rename/Paste disabled — vá hệ quả
  `fsWritable('Trash')=true` tại UI vì Filesystem frozen), Cut ENABLED (Windows cho cut-restore).
- doUndo delete-branch đổi ruột: định danh theo rbIds; origin mất hoặc trùng tên → item GIỮ trong bin
  (không bay hơi, không push mù).
- Migration P3: `rbHydrate()` trong hydrateShellState — entry persist cũ thiếu rbId/delTime → bổ sung một lần.

**Alternatives rejected.** (a) Cấm trùng tên trong bin (rename khi vào) — fake, Windows cho trùng tên.
(b) Selection theo name + "restore bản đầu tiên khớp" — vẫn sai identity, giấu bug. (c) Sửa
fsWritable('Trash') trong state.js — Filesystem FROZEN, gate tại UI bin thay thế (ghi OUT-OF-SCOPE).
(d) Bin per-drive như Windows (C:/D: settings riêng) — bin ảo là MỘT thư mục, mô phỏng per-drive
là fake độ sâu; Properties hiển thị 1 location C:, ghi known limit.

**Invariants.**
1. MỌI đường vào/ra `fs.Trash.children` đi qua rb* (call-site nào push tay là vi phạm ADR).
2. Entry trong bin LUÔN có rbId+origin+delTime; item rời bin LUÔN bị strip cả ba.
3. Không thao tác nào phá unique-name của folder thường (restore/undo có collision protocol).
4. Hành vi Explorer/Desktop cho folder KHÔNG-phải-Trash không đổi — regression suite là điều kiện freeze.
5. Call-site frozen (Desktop/Explorer/Photos/VS Code) chỉ đổi RUỘT thao tác recycle, giữ nguyên luồng còn lại.

**OUT-OF-SCOPE ghi nhận.** Filesystem: `fsWritable('Trash')=true` cho Terminal/Notepad ghi vào bin qua
path — root cause thiếu guard trong state.js (frozen), ảnh hưởng thấp, gate UI đã chặn Explorer.
Desktop Shell: icon bin trên desktop chưa là HTML5 drop-target (wiring thuộc renderShell frozen);
drop vào bin hỗ trợ qua sidebar Explorer (hàm RB riêng, không đụng wireExplorerNav).

## Subsystem 20 — Recycle Bin (ADR-20): **FROZEN** ✔
- Verify suite riêng /tmp/verify-rb.mjs: **42/42 PASS**, 0 pageerror — bao phủ delete /
  restore / restore-original-location / restore-khi-origin-mất (recreate mkdir -p) /
  empty / delete-permanently (Shift+Del + Del-trong-bin có confirm) / duplicate names
  (identity rbId) / metadata (rbId+origin+delTime, strip khi rời bin) / persistence +
  migration format cũ (rbStampMissing on-render, idempotent) / explorer integration
  (cột Original Location + Date Deleted + Item type, sort keys origin/deleted, gates
  New/Copy/Rename/Paste disabled + Cut enabled, dblclick=Properties) / properties
  (rbShowProperties settings dialog + rbItemProps Origin/Deleted/Restore) / capacity
  (too-big-to-recycle + FIFO eviction theo delTime) / undo interaction (rbIds-based,
  collision → item GIỮ trong bin).
- Regression call-site frozen /tmp/regress-rb.mjs: **15/15 PASS** — Explorer
  (copy/paste/rename/sort/delete/undo/Shift+Del-No), Desktop (icon render + Delete key),
  Photos (delete → viewer next), VS Code (treeDelete) — hành vi ngoài bin không đổi.
- Hành vi Windows chốt theo máy thật: plain delete KHÔNG confirm (trừ khi bật
  "Display delete confirmation dialog"); Cut trong bin ENABLED (cut-restore);
  Copy/New/Rename/Paste trong bin disabled; kéo item ra khỏi bin = restore tới đích;
  kéo vào sidebar "Recycle Bin" = delete; dblclick item trong bin = Properties.
- Screenshot proof: recyclebin-adr20.png (bin view 2 draft.txt cùng tên, cột đủ,
  chọn đúng 1) + recyclebin-props-adr20.png (Recycle Bin Properties dialog).
- Known limits (không fake): bin là MỘT location ảo — không per-drive settings như
  Windows đa ổ đĩa (Properties hiển thị Local Disk (C:)); không tính deep-size cho
  Space Available riêng của bin ngoài driveInfo.
- OUT-OF-SCOPE ghi trong ADR-20: fsWritable('Trash')=true (Filesystem frozen —
  Terminal/Notepad có thể ghi vào bin qua path, gate UI đã chặn Explorer);
  desktop bin icon chưa là HTML5 drop-target (wiring renderShell thuộc Desktop Shell frozen).

## ADR-21 — File Associations & Default Apps Service

**Problem.** Association chỉ có MỘT tầng tĩnh (`APPS[id].exts` — ADR-9). Đo runtime: chọn app
trong dialog "How do you want to open" không được ghi nhớ (0 key persistence), không đường nào
đổi default (Settings Apps read-only, Properties không Change), "Open with" thiếu "Choose another
app", dialog unknown-ext thiếu Always/Just once (Win11).

**Root cause.** Thiếu tầng USER CHOICE trên registry: `appForExt` quét thẳng `APPS[].exts`,
không resolver trung gian, không chỗ cho override sống. Settings/Properties/dialog vì thế
không thể có setter — không phải bug UI mà là thiếu service.

**Decision.** associationService = 2 tầng resolve + 4 API duy nhất:
- State: `assocOverrides { ext → appId }` persist 'assocOverrides' (hydrate null-safe
  `uiGet(...,null)||{}` trong hydrateShellState — pattern ADR-15/17C).
- `resolveFileApp(name)` — CỬA RESOLVE DUY NHẤT: ext → override (validate appId còn trong APPS
  + có openFile) → fallback `appForExt` (registry). `fileAssoc` đổi RUỘT gọi qua đây (mọi
  call-site Explorer/Properties/pane/entryTypeName tự đúng, không sửa).
- `setDefaultApp(ext, appId)` / `clearDefaultApp(ext)` / `resetAllDefaults()` — CỬA GHI DUY NHẤT
  (Settings/dialog/Properties chỉ gọi, không tự lưu).
- `appsForFile(name)` giữ TÊN + signature (ADR-9 call-site frozen), đổi ruột: default hiện tại
  lên ĐẦU danh sách (Windows: default đứng đầu trong Open with).
- `chooseAppDialog(f, dir, opts)` — dialog "Select an app to open .ext files" DUY NHẤT dùng chung
  3 ngữ cảnh Win11: (a) openEntry unknown-ext → chọn app + nút **Always** / **Just once**;
  (b) "Open with > Choose another app"; (c) Properties **Change** + Settings row → chế độ
  set-default (OK = setDefaultApp). Radio-select list, nút disabled tới khi chọn.
- Settings Apps > "Default apps (by file type)": section đổi thành INTERACTIVE — search ext,
  mỗi row hiện default hiện tại (qua resolveFileApp) + click đổi (chooseAppDialog), overridden
  row có nút reset riêng + "Reset all default apps" (confirm dialog, chỉ xóa overrides).
- openEntry GIỮ vai trò cửa mở file duy nhất — Search/Recommended/Desktop shortcut/Edge downloads
  đã đi qua openEntry nên tự dùng resolver (verify riêng từng surface).

**Alternatives rejected.** (a) Ghi override THẲNG vào APPS[].exts lúc runtime — phá invariant
ADR-9 registry là khai báo tĩnh, mất phân tầng default-of-record vs user-choice, không reset được.
(b) Persistence per-file (như Windows OpenWithList MRU per-ext per-file) — mô phỏng sâu registry
Windows không tăng fidelity hành vi nhìn thấy. (c) Settings tự lưu key riêng — cấm theo đề bài,
duplicate source of truth.

**Invariants.**
1. APPS registry vẫn là source app metadata duy nhất (service chỉ THAM CHIẾU id).
2. Explorer không tự resolve app — chỉ qua fileAssoc/appsForFile/openEntry (không đổi call-site).
3. Settings không tự lưu association — chỉ gọi setDefaultApp/clearDefaultApp/resetAllDefaults.
4. openEntry là cửa mở file duy nhất; openWithApp là launcher duy nhất (registry openFile).
5. resolveFileApp là cửa resolve duy nhất; setDefaultApp/clearDefaultApp là cửa ghi duy nhất.
6. Override với appId không còn hợp lệ (không trong APPS/mất openFile) bị BỎ QUA khi resolve
   (fallback registry) — không crash, không fake.

## Subsystem 21 — File Associations & Default Apps Service (ADR-21): **FROZEN** ✔
- Verify suite /tmp/verify-assoc.mjs: **32/32 PASS** + reload suite /tmp/verify-assoc-reload.mjs
  **2/2 PASS** (persistence qua reload thật, override sống lại + routing đúng), 0 pageerror.
  Bao phủ: txt→Notepad / js→VS Code / png→Photos / unknown-ext chooser (Always ghi override,
  Just once không ghi, lần sau mở thẳng) / Open with (default đứng đầu + Choose another app) /
  Properties Opens with + Change (mode default, Current default badge, Set default commit qua
  service) / Settings Default apps (search ext live, row đổi default, reset per-ext, Reset all
  + confirm) / Type name KHÔNG đổi theo override (EXT_TYPE_NAMES là shell semantics) /
  Search + Start Recommended + Desktop shortcut đều resolve qua openEntry→resolveFileApp.
- Regression /tmp/regress-assoc.mjs: **9/9 PASS** — Explorer (Type names, copy/paste),
  Application Registry (Open with list nguyên, Start pins), Recycle Bin (delete metadata,
  gates, restore, dblclick-trong-bin = Properties KHÔNG bị chooser chen) — hành vi frozen không đổi.
- Windows-spec chốt: chooser dialog "Select an app to open this .ext file" với radio list +
  Always/Just once (unknown ext + Choose another app); "Select a default app for .ext files" +
  Set default (Properties Change + Settings); double-click app trong chooser = xác nhận nhanh;
  chọn lại registry default = tự xóa override (không lưu override thừa).
- Screenshot proof: assoc-chooser-adr21.png (chooser .xyz, radio Notepad, Always/Just once) +
  assoc-settings-adr21.png (Settings > Apps > Default apps by file type, per-ext rows).
- Test suites lưu workspace: tests-verify-assoc.mjs, tests-verify-assoc-reload.mjs,
  tests-regress-assoc.mjs (viết lại được khi /tmp mất).
- Known limits (không fake): không mô phỏng registry per-file MRU (OpenWithList) của Windows;
  "Look for an app in the Microsoft Store" là hàng disabled trung thực; protocol handlers
  (mailto/http) ngoài phạm vi file-type service — Edge là default browser read-only (ADR-17E).

## ADR-22 — Search Service: provider registry + ranking engine

**Problem (đo runtime).** (1) Gõ "t" → 9 app + TOÀN BỘ 7 trang Settings đổ vào kết quả, tất cả
nằm dưới MỘT section "Best match" (Windows: 1 best match + sections giới hạn). (2) Gõ
"wallpaper" → 0 kết quả Settings dù SETTINGS_PAGES có keywords 'wallpaper' — taskbar search
KHÔNG đọc keywords trong khi Settings "Find a setting" CÓ đọc: hai bộ luật match khác nhau
cho cùng dữ liệu. (3) Recent files (query rỗng) hiện file đã xóa (stale), click im lặng không
làm gì. (4) Không prefix filter "apps:/settings:/documents:" (Win11 có). (5) searchSelIdx
không reset khi mở lại search.

**Root cause.** collectSearchResults là MONOLITH: không provider model, không ranking engine
— thứ tự kết quả = thứ tự push cố định (apps→settings→files), match rule mỗi loại tự chế
(bug `'settings'.includes(q)` → q là chuỗi con của chữ "settings" thì dump cả 7 trang);
section label suy từ đổi-kind nên mọi app dính chùm "Best match". Explorer walk inline,
Settings filter inline, taskbar walk inline — 3 bản logic duyệt/match trùng lặp lệch nhau.

**Decision.**
- **searchScore(q, text)** — ranking engine duy nhất: exact 100 / prefix 80 / word-start 60 /
  substring 40 (substring đòi q.length ≥ 2 — 1 ký tự chỉ prefix/word-start, hết dump).
  Field weights: name ×1, keywords ×0.6, sub ×0.5, content flat 25 (đòi q ≥ 3).
- **SEARCH_PROVIDERS** registry: app (đọc APPS: name/assocName/keywords — ADR-9 nguyên),
  settings (đọc SETTINGS_PAGES: label/sub/keywords), file + folder (đọc fs qua
  **searchFsWalk** — cửa duyệt cây duy nhất, skip Trash/virtual/sys, depth 6), web (luôn có,
  score sàn). searchQuery(q) = parse → providers → score → sort desc → cap per-kind
  (app 5, settings 4, file 6, folder 4).
- **Query parser**: tiền tố Win11 `apps:` `settings:` `documents:`/`files:` `folders:` `web:`
  → restrict kind.
- **Section model đúng Win11**: top-1 = "Best match" (một mình), phần còn lại group theo kind
  thứ tự Apps → Settings → Documents → Folders → Web (trong nhóm giữ thứ tự score).
- **Cùng source of truth 3 surface**: collectSearchResults đổi RUỘT giữ TÊN → searchQuery;
  Settings "Find a setting" hits → searchSettingsPages(q) (cùng provider, cùng luật);
  Explorer search walk inline → searchFsWalk (name-substring, GIỮ NGUYÊN hành vi Explorer
  frozen — chỉ đổi ruột, không đổi kết quả).
- Stale fix: recent files (q rỗng) validate tồn tại qua fsList trước khi hiện (cùng luật Home
  view). Kết quả file/folder luôn fresh vì đọc live tree — không có index để stale.
- searchSelIdx reset = 0 tại searchToggle (đổi ruột entry point của Search, 1 dòng).
- Routing GIỮ: execSearchResult qua launch/navTo/openEntry (ADR-21 resolver tự áp) /
  edgePage seam (ADR-17A); recentSearches persist key cũ.

**Alternatives rejected.** (a) Index/cache kết quả — thêm staleness không cần thiết khi cây fs
in-memory. (b) Sửa luôn match rule trong Explorer filter box thành ranking — Explorer frozen,
hành vi per-folder substring là hành vi Explorer thật. (c) Fuzzy match (fzf-style) — Windows
Search không fuzzy, thêm là fake fidelity.

**Invariants.**
1. MỌI surface search (taskbar, Start→search, Settings Find, Explorer box) resolve qua
   service (searchQuery / searchSettingsPages / searchFsWalk) — không surface nào tự match.
2. Provider chỉ ĐỌC registry nguồn (APPS, SETTINGS_PAGES, fs) — không copy dữ liệu.
3. searchScore là hàm chấm điểm duy nhất; đổi ranking = đổi một chỗ.
4. Hành vi Explorer/Settings/Start frozen không đổi (regression seam là điều kiện freeze).
5. Kết quả file phải LIVE: tạo → thấy ngay, xóa → biến ngay (không index).

**OUT-OF-SCOPE.** Không phát hiện bug mới ngoài Search trong audit này.

## Subsystem 22 — Search Service (ADR-22): **FROZEN** ✔
- Verify suite /tmp/verify-search.mjs: **37/37 PASS**, 0 pageerror. Bao phủ: app/file/folder/
  settings search · ranking (exact>prefix>word-start>substring, 1-ký-tự không dump, prefix
  app > substring file) · keywords settings ("wallpaper"→Personalization — bug cũ 0 kết quả)
  · content search (q≥3) · subfolder + folder kind · query parser (apps:/documents:/settings:)
  · empty state ("No results found") · keyboard ↑↓/Enter · routing (app launch, file→openEntry
  →ADR-21 resolver, folder→navTo, settings→đúng trang) · recentSearches persist + re-run ·
  stale recent file ẨN (validate fsList) · LIVE results (tạo thấy ngay/xóa biến ngay — không
  index) · selIdx reset khi mở lại · seam regression: Settings Find cùng provider, Explorer
  search giữ nguyên hành vi (substring + srch-loc + status count), Start type-to-search ADR-10.
- Kiến trúc: searchScore (ranking duy nhất) + SEARCH_PROVIDERS registry (app/settings/file/
  folder/web — chỉ ĐỌC APPS, SETTINGS_PAGES, fs) + searchFsWalk (cửa duyệt cây duy nhất,
  Explorer dùng chung) + searchParseQ (tiền tố Win11) + searchQuery (cap per-kind: app 5,
  settings 4, file 6, folder 4; Best match top-1 một mình; section order Apps→Settings→
  Documents→Folders→Web). collectSearchResults giữ TÊN đổi RUỘT (call-site renderSearch nguyên).
- Fix runtime đo được: (1) `'settings'.includes(q)` dump 7 trang Settings với q⊂"settings" —
  root cause monolith match rule, đã diệt; (2) mọi app dính chùm một section "Best match";
  (3) settings keywords không đọc ở taskbar (lệch với Settings Find — giờ MỘT provider);
  (4) stale recent file click im lặng; (5) searchSelIdx không reset.
- 4 test-expectation sai đã sửa TEST không sửa behavior: label extraction (icon span),
  stale element ref sau re-render, keyboard handler element-level (ADR-10 by design),
  panel ẩn bằng class hidden (DOM giữ).
- Screenshot proof: search-adr22.png (q="no": Best match Notepad một mình + Settings System
  + Documents notes.txt + Web — đúng layout Win11).
- Suites lưu workspace: tests-verify-search.mjs.
- Known limits (không fake): không web suggestions live (offline seam edgePage giữ ADR-17A);
  không search trong Settings page-content (chỉ page-level như SETTINGS_PAGES registry);
  Explorer search giữ substring-only (hành vi Explorer thật, không ranking).

## ADR-23 — Desktop Personalization Service

**Problem (đo runtime).** Background chỉ 5 preset gradient — thiếu Picture-từ-file, Solid color,
Slideshow, Themes, Fit (Win11 Background = dropdown 3 mode + theme cards). Ảnh trong Explorer
không có "Set as desktop background". State = 2 key rời 'wallpaper'/'accent' → không chỗ cho
background model, mỗi surface muốn đổi nền phải tự chế đường ghi.

**Root cause.** Không có personalization service: applyPersonalization đọc thẳng 2 uiGet key,
Settings ghi thẳng 2 uiSet key — state model phẳng không mô tả được mode (picture/solid/
slideshow), không seam cho surface khác (Explorer/desktop ctx).

**Decision.**
- **Source of truth duy nhất**: `persState { bgMode:'picture'|'solid'|'slideshow',
  picture:{kind:'preset',id}|{kind:'file',dir,name}, fit:'fill'|'fit'|'stretch'|'center'|'tile',
  solid:'#hex', slideshow:{dir:'Pictures', intervalMin:1|10|30|60}, accent:'#hex' }` persist
  **'personalization2'**. Migration một chiều từ 'wallpaper'/'accent' cũ trong persHydrate
  (null-safe; key cũ GIỮ NGUYÊN không xóa — rollback an toàn).
- **API duy nhất**: `persGet()` / `persSet(patch)` (CỬA GHI DUY NHẤT — merge + persist + apply)
  / `persApply()` (EFFECT PROVIDER DUY NHẤT — render #wallpaper + --accent) /
  `persSetPicture(dir,name)` (seam "Set as desktop background") / `persSlideNext()`
  (= "Next desktop background" của Win11) . `applyPersonalization` GIỮ TÊN làm alias persApply
  (call-site frozen open() không đổi).
- Picture-từ-file render qua **phBitmap** (decoder chung ADR-16 — không decoder thứ hai);
  file mất → fallback preset bloom (không màn hình đen, như Win11 giữ ảnh cache).
- Slideshow: timer intervalMin thật (Win11 options), tick chỉ khi visible + screen DESKTOP;
  đổi ảnh tuần tự trong slideshow.dir; **desktop ctx thêm "Next desktop background" CHỈ khi
  bgMode='slideshow'** (Win11 thật — cách verify không fake timer).
- Themes: 5 bundle {wallpaper preset, accent} — persSet một phát (Win11 theme cards).
- **Call-sites ĐƯỢC PHÉP đổi (khai báo trước)**: (1) Settings pages.personal + wiring — ĐỔI RUỘT
  content page, KHÔNG đổi contract SETTINGS_PAGES/navigation/toggle engine (ADR-12 frozen);
  (2) Explorer fileCtxItems — THÊM item "Set as desktop background" cho ảnh, gọi persSetPicture,
  không đổi item nào khác (ADR-7 frozen); (3) Desktop wp.oncontextmenu — THÊM item conditional
  "Next desktop background", không đổi item nào khác (ADR-1v2 frozen); (4) applyPersonalization
  body (đã là vùng personalization).
- KHÔNG đổi: store/state.js, WM, wallpaper element contract (#wallpaper div), Photos.

**Alternatives rejected.** (a) Giữ 2 key + thêm key thứ 3/4/5 (bgMode, solid...) — state rải rác
N key không atomic, đổi theme = N lần ghi lệch pha. (b) CSS class per-mode — picture-từ-file cần
dataURL runtime, không thể class tĩnh. (c) Slideshow test bằng interval giả 1s — fake option
không có trong Win11; dùng Next desktop background (nút thật) thay thế.

**Invariants.**
1. MỌI đường ghi personalization qua persSet (Settings/Explorer/desktop ctx/themes — không uiSet trực tiếp).
2. persApply là effect provider duy nhất cho #wallpaper + --accent.
3. persState round-trip qua reload (persist + hydrate + migration key cũ).
4. Picture file bị xóa → fallback an toàn, không pageerror, không nền đen.
5. Hành vi frozen ngoài 3 call-site khai báo không đổi (regression seam là điều kiện freeze).

## Subsystem 23 — Desktop Personalization (ADR-23): **FROZEN** ✔
- Verify suite /tmp/verify-pers.mjs (lưu tests-verify-pers.mjs): **30/30 PASS lần chạy đầu**,
  0 pageerror (suite fail nếu có pageerror). Bao phủ đủ 10 hạng mục:
  (1) change wallpaper preset — element đổi + state đúng; (2) solid color — bg = rgb đo được;
  (3) slideshow — ảnh từ Pictures render, "Next desktop background" trong desktop ctx CHỈ khi
  slideshow (nút thật Win11 — không fake timer), interval option persist, timer thật chạy
  intervalMin×60000 chỉ khi visible+DESKTOP; (4) accent — CSS var --accent + persist;
  (5) theme cards — wallpaper+accent đổi MỘT persSet nguyên tử; (6) desktop Refresh giữ nền;
  (7) reload persistence — persState round-trip + render lại đúng; (8) Explorer — "Set as
  desktop background" trên ảnh (persSetPicture seam), KHÔNG trên .txt, ctx cũ nguyên;
  (9) Settings — dropdown 3 mode + fit + toggles cũ + Find a setting (ADR-22 seam) nguyên;
  (10) regression frozen — desktop icons/ctx, Explorer ctx, Photos decoder chung, Settings
  Apps ADR-21.
- Fidelity fixes so với audit: Background mode dropdown (trước chỉ 5 preset), Picture từ file
  (phBitmap ADR-16 — MỘT decoder), Solid color, Slideshow + Next, Themes, Fit option,
  "Set as desktop background" trong Explorer.
- Edge cases verify: picture file bị XÓA → fallback gradient bloom (không đen/không crash);
  slideshow album rỗng → fallback; migration key cũ 'wallpaper'/'accent' → persState một chiều,
  key cũ giữ nguyên (rollback).
- Call-sites đổi ĐÚNG khai báo ADR: Settings personal page (ruột content), Explorer fileCtxItems
  (+1 item ảnh), desktop wp ctx (+1 item conditional), applyPersonalization (alias persApply
  giữ tên cho open() frozen). Không đụng store/state.js, WM, #wallpaper contract, Photos.
- Screenshot proof: personalization-adr23.png (theme cards + Background dropdown Picture +
  fit selector + accent row — layout Win11).
- Known limits (không fake): không Browse photos dialog hệ thống (fs ảo không có file picker
  OS — chọn ảnh qua Explorer ctx như Win11 vẫn cho phép); Windows spotlight không có (cần
  mạng); dark mode toàn shell (Colors > Choose your mode) chưa làm — theme chỉ đổi
  wallpaper+accent, ghi nhận là bước sau nếu user giao.

## ADR-24 — Windows Theme Service (Light / Dark mode)

**Problem (đo runtime, không tin ADR cũ).** Không tồn tại theme setting nào (probe:
theme/darkMode keys = null; Settings không có "Choose your mode"). Trạng thái hiện tại là
MỘT tổ hợp cứng: shell DARK hardcoded (taskbar rgba(32,36,42,.78), start rgba(36,40,48,.97),
NC/QS/calendar/power flyout dark) + app LIGHT hardcoded (Explorer/Settings/Calc rgb(247,249,251),
Notepad #fff, ctx menu rgba(249,249,249,.85), dialogs #f7f9fb) + Terminal/VS Code dark riêng
(APPS.dark). Đối chiếu Win11: tổ hợp này CHÍNH LÀ chế độ Custom (Windows mode = Dark +
App mode = Light) — hợp lệ, nhưng thiếu hoàn toàn Light/Dark/Custom switch.

**Root cause.** Toàn bộ màu nằm cứng trong CSS tĩnh — không có theme state, không effect
provider, không scope class. Mỗi surface tự chọn palette lúc viết.

**Decision.**
- **themeState** = `{ mode: 'light'|'dark'|'custom' }` (custom = Windows dark + app light —
  đúng trạng thái hiện hữu). SOURCE OF TRUTH duy nhất, persist **'themeState'** (null-safe
  hydrate; không có key cũ nên migration = default 'custom' — **zero-regression by
  construction**: custom = 0 class = pixel hiện tại giữ nguyên từng subsystem frozen).
- **API duy nhất**: `themeGet()` / `themeSet(mode)` (CỬA GHI DUY NHẤT — validate + persist +
  apply + notify) / `themeApply()` (EFFECT PROVIDER DUY NHẤT — đặt class scope trên #screenEl:
  `th-win-light` khi Windows-mode light, `th-app-dark` khi app-mode dark) /
  `themeSubscribe(fn)` (đăng ký nghe đổi mode — hiện Settings dùng re-render).
- **Mapping mode → scope**: light = {th-win-light}, dark = {th-app-dark}, custom = {} (rỗng).
- **CSS ADDITIVE-ONLY**: 2 block override `#screenEl.th-win-light ...` (taskbar/start/search/
  NC/QS/calendar/power/clip/tb-preview/toast sáng) và `#screenEl.th-app-dark ...` (app-window
  + Explorer + Settings + Notepad + Calculator + Photos + Task Manager + Edge chrome +
  ctx menu + dialogs + props + chooser tối). KHÔNG sửa/xóa rule cũ nào — light-app +
  dark-shell hiện tại là base; frozen CSS không đổi một ký tự.
- **Terminal + VS Code GIỮ dark riêng** (`.app-window.dark` thắng scope) — đúng Windows thật:
  hai app này theme độc lập, không theo system app mode. Edge: chrome (tabs/bar) theo app
  mode, CONTENT trang web giữ trắng (web content không đổi theo OS — đúng thật).
- **Call-sites được phép đổi**: (1) Settings personal page — THÊM card "Choose your mode"
  (dropdown Light/Dark/Custom) + wiring themeSet, không đổi contract ADR-12/23; (2)
  hydrateShellState — thêm themeHydrate; (3) open()/applySettingsToggles KHÔNG đổi —
  themeApply gọi trong applyPersonalization (đã là effect chain của open, ADR-23 vùng mình).
- **Cấm**: app tự lưu darkMode riêng; surface tự áp CSS ngoài 2 scope class; đường ghi thứ hai.

**Alternatives rejected.** (a) Refactor toàn bộ CSS sang biến --c-* — đụng hàng nghìn dòng
frozen CSS, rủi ro pixel-regression 23 subsystem, không thể verify hết. (b) Default mode
'light' như Win11 mới cài — ĐỔI pixel taskbar/start hiện tại → phá visual của mọi screenshot
proof frozen; custom-as-default bảo toàn tuyệt đối. (c) Ctx menu theo Windows-mode — Win11
thật: menu trong app theo app mode; desktop ctx cũng đổi theo app mode (verify trên máy thật).

**Invariants.**
1. themeState là state theme DUY NHẤT; mọi ghi qua themeSet.
2. themeApply là nơi DUY NHẤT đặt/gỡ th-win-light/th-app-dark.
3. mode='custom' ⇒ 0 class ⇒ computed style mọi surface = trước ADR-24 (regression đo bằng số).
4. Terminal/VS Code luôn dark bất kể mode (theme độc lập — như thật).
5. CSS chỉ THÊM block scope, không sửa rule frozen.
6. themeState round-trip reload; đổi mode N lần không leak class.

## Subsystem 24 — Windows Theme Service (ADR-24): **FROZEN** ✔
- Verify suite /tmp/verify-theme.mjs (lưu tests-verify-theme.mjs): **38/38 PASS**, 0 pageerror
  (suite fail nếu pageerror). Bao phủ đủ 17 hạng mục: shell light/dark (taskbar/start/tray đo
  computed rgba), Explorer/Settings/Notepad/Calculator/Photos/Edge-chrome dark (#202020 chuỗi),
  Edge CONTENT giữ trắng (web không theo OS — như thật), Terminal + VS Code dark RIÊNG bất kể
  mode (invariant 4, đúng Windows), ctx menu + dialog theo app mode, NC/calendar flyout theo
  Windows mode, reload persistence (round-trip + apply ngay khi open()), switch 8 lần không
  leak class, regression frozen (RB delete metadata, Search best match, ADR-23 persState,
  Explorer pixel custom-mode = số đo audit Phase 1 từng byte).
- Kiến trúc: themeState {mode: light|dark|custom} persist 'themeState' — themeGet/themeSet/
  themeApply/themeSubscribe. **custom = Windows dark + app light = trạng thái lịch sử của
  shell = DEFAULT** → zero-regression by construction (0 class → computed style = trước
  ADR-24, đo bằng số ở test 3/4/30). CSS ADDITIVE-ONLY: 2 scope block th-win-light /
  th-app-dark, không sửa một rule frozen nào.
- Root-cause fix trong phiên: ctx menu append vào document.body (Menu Engine frozen, không
  đổi chỗ append) → themeApply đặt scope class trên CẢ #screenEl + body — vẫn MỘT effect
  provider (invariant 2 giữ). 1 test-expectation sai đã sửa TEST: Explorer Home view không
  wire bg-ctx (hành vi Explorer frozen by design) — test nav Documents trước.
- Screenshot proof: theme-dark-adr24.png (taskbar brightness đo 42.9 — Settings/Explorer tối,
  taskbar dark) + theme-light-adr24.png (brightness 196.0 — taskbar + Start sáng).
- Known limits (không fake): không auto-switch theo giờ (Win11 cũng không có built-in);
  Photos/TM dark là tông màu chính (không restyle từng sub-control pixel-perfect Fluent dark
  — ghi nhận, bổ sung nếu user soi từng app); Edge web content giữ light đúng hành vi thật.

## ADR-25 — Process & Application Lifecycle Service

**Phase 1 — bảng bug (đo runtime, không tin ADR cũ).**
| # | Bug | Runtime proof | Root cause | Mức |
|---|-----|--------------|-----------|-----|
| 1 | PID BỊ TÁI SỬ DỤNG sau close→reopen nếu không reader nào chạy giữa 2 sự kiện | tasklist: calc.exe 4737 → close → reopen → 4737 (audit-proc2). Khi TM mở (tick 1s chạy reader) thì PID đổi 4778→4783→4788 — hành vi PHỤ THUỘC READER | Không có lifecycle event: tmPids/tmMetrics cleanup LAZY bên trong tmProcessList (reader) — "process chết" chỉ được ghi nhận khi có ai đó đọc | Critical |
| 2 | cpuTime/netTotal/mem carry-over giữa 2 instance cùng app (metrics instance cũ sống lại) | Cùng cơ chế #1 — tmMetrics.get(id) trả object cũ khi reopen nhanh | Cùng root cause #1 | High |
| 3 | destroyAllWindows (power-off/crash) không dọn PID/metrics — mở lại sau boot vẫn PID cũ nếu reader chưa chạy | windows.clear() không đụng tmPids/tmMetrics | Cùng root cause #1 | High |
| 4 | WM single-instance per app | DEP-1 đã ghi từ ADR-3 | Mô hình windows Map<appId> | Medium (deferred — ngoài scope phiên này, đổi mô hình WM frozen) |

Root cause KIẾN TRÚC chung: **không có process lifecycle service** — identity (PID) và
accounting (metrics) là side-effect lazy của reader thay vì sự kiện spawn/exit.
Điểm ĐÚNG đã có (giữ nguyên): một đường launch() duy nhất (35 call-site đều gọi nó),
closeWin/destroyAllWindows là 2 cửa destroy duy nhất, TM/Terminal đã là reader của
tmProcessList, End task đi qua closeWin (zero-fake), background procs khai báo một lần.

**Decision.**
- **procTable** = Map<key, {pid, startT, metrics}> — SOURCE OF TRUTH duy nhất về process
  identity + accounting. **procSpawn(key)** cấp PID MỚI + metrics MỚI (gọi tại launch() ngay
  sau windows.set — cửa tạo duy nhất). **procExit(key)** xóa entry (gọi tại closeWin sau
  windows.delete + destroyAllWindows — 2 cửa destroy duy nhất). Event-driven thay lazy.
- Background processes (TM_BG): spawn MỘT lần khi service khởi tạo phiên — PID ổn định suốt
  phiên, không bao giờ exit (đúng Windows: System/dwm/svchost sống suốt).
- **tmProcessList GIỮ TÊN + signature + shape kết quả** — đổi RUỘT đọc procTable. tmPid/tmStep
  trở thành nội bộ service. Lazy cleanup cũ XÓA (không còn nguồn thứ hai). TM/Terminal/WM/
  taskbar KHÔNG đổi một dòng call-site (chỉ đọc — invariant đề bài).
- Crash/power-off = destroyAllWindows → procExit toàn bộ app procs (bg procs giữ — reboot
  trong cùng session trình duyệt vẫn là "máy mới bật": bg spawn lại với PID mới qua procReset).
- KHÔNG multi-instance trong phiên này (DEP-1 — đổi mô hình WM frozen, ngoài scope).

**Alternatives rejected.** (a) Giữ lazy cleanup + thêm cleanup ở closeWin — HAI đường dọn,
race giữa reader và event. (b) PID random mỗi lần đọc — phá PID stability đang PASS của
ADR-11/13b. (c) Sửa windows Map thành Map<pid> — đổi contract WM frozen, không cần thiết.

**Invariants.**
1. procSpawn/procExit là 2 cửa DUY NHẤT đổi procTable; reader không mutate identity.
2. PID mới cho MỖI lần spawn (close→reopen = PID mới, bất kể reader có chạy hay không).
3. PID ổn định suốt đời process (launch→close không đổi).
4. Metrics khởi tạo mới mỗi spawn (không carry-over giữa instance).
5. tmProcessList shape không đổi — TM/Terminal call-site frozen nguyên vẹn.
6. Background PIDs ổn định suốt phiên desktop; reset khi power-cycle (máy mới bật).

## Subsystem 25 — Process & Application Lifecycle (ADR-25): **FROZEN** ✔
- Verify suite /tmp/verify-proc.mjs (lưu tests-verify-proc.mjs): **28/28 PASS**, 0 pageerror.
  Bao phủ đủ 17 hạng mục: launch / destroy (close→tasklist rời NGAY, event-driven) /
  singleton (launch lần 2 không cửa sổ mới, PID giữ) / PID stability (suốt đời process +
  monotonic khi respawn) / tasklist (5 bg + apps, PID khớp) / Task Manager Details (PID khớp
  tasklist — MỘT source of truth) / restore / foreground (z-order) / background (minimize
  process sống) / Search launch / Explorer launch (openEntry) / Jump List / Notification
  action launch / window close / crash simulation (cắt điện → destroy hết, reboot bg PID
  cấp lại, không zombie) / regression (TM re-open, Search, Theme ADR-24, WM maximize).
- **Bug Critical fix (đo được)**: PID tái sử dụng sau close→reopen khi không reader nào chạy
  giữa 2 sự kiện (proof: calc.exe 4737→close→reopen→4737; có TM mở thì 4778→4783 — hành vi
  phụ thuộc reader). Root cause: identity/metrics cleanup LAZY trong tmProcessList (reader).
  Fix: procTable + procSpawn (tại launch, cửa tạo duy nhất) + procExit (tại closeWin +
  destroyAllWindows, 2 cửa destroy duy nhất) + procReset (power-cycle = bg PID cấp lại).
  Metrics carry-over giữa 2 instance cũng chết theo (procSpawn xóa tmMetrics của key).
- Contract giữ nguyên 100%: tmProcessList giữ tên+signature+shape (TM/Terminal/WM call-site
  frozen không đổi một dòng); tmPid thành READER thuần (key chưa spawn = 0, không cấp ngầm);
  End task vẫn qua closeWin; launch() vẫn là đường tạo duy nhất (35 call-site nguyên).
- 1 test-expectation sửa TEST (không sửa behavior): Search Enter sau input phải re-query
  element (renderSearch re-render thay node — stale-element pattern đã ghi từ ADR-22).
- Screenshot proof: process-adr25.png — Terminal tasklist và TM Details cạnh nhau, PID khớp
  TỪNG DÒNG (calc 4729 · terminal 4735 · System 4746 · explorer 4757 · dwm 4762 · MsMpEng
  4769 · svchost 4776).
- Known limits (không fake): single-instance WM giữ nguyên (DEP-1 — đổi mô hình WM frozen là
  phiên riêng); metrics là random-walk mô phỏng quán tính (ADR-11, không phải đo CPU thật —
  bản chất web); bg process không kill được từ End task (đúng ADR-11 zero-fake, Windows cũng
  chặn kill System).
- OUT-OF-SCOPE: không phát hiện bug mới thuộc subsystem khác trong audit phiên này.

## ADR-26 — Window Session & Restore Service

**Phase 1 — bảng bug (đo runtime).**
| # | Bug | Runtime proof | Root cause | Ảnh hưởng | Mức |
|---|-----|--------------|-----------|-----------|-----|
| 1 | maximized KHÔNG persist: đóng khi max → mở lại thường | probe: maxSet=true → close → reopen → maxAfterReopen=FALSE (Windows thật: Notepad/Explorer mở lại maximized) | persistence chỉ ghi {left,top,width,height} — không có chỗ cho maximized trong model | Mọi app | High |
| 2 | Geometry persist RẢI RÁC 5 call-site inline `uiSet('winpos:'+id, {...})` (drag-up, resize-up, snap flyout, dblclick cạnh, drag-to-edge) — format lặp 5 lần | grep 5 vị trí 1047/1160/1184/1207/1128-up | Không có service — mỗi handler tự chế persist | Drift risk: thêm field = sửa 5 chỗ | High (kiến trúc) |
| 3 | Keyboard snap (Win+←/→) KHÔNG persist vị trí — mouse snap thì có | source 589-612: setMaxCls + snapWindowTo không uiSet | Cùng root cause #2 — call-site thứ 6 bị bỏ sót (hệ quả tất yếu của rải rác) | Snap bằng phím mất vị trí sau reboot | Medium |
| 4 | closeWin không lưu state cuối (chỉ lưu khi thao tác) — maximize rồi đóng ngay = mất | cùng #1 | Không có windowPersist tại destroy | Medium |
| 5 | Session across overlay (rời màn hình 3D) — windows GIỮ (ADR-3 đúng); reload/power-cycle = đóng hết app (ĐÚNG Windows reboot, không phải bug) | probe sessionAcrossOverlay count=1 ✔ | — | — | OK (ghi nhận) |

Root cause KIẾN TRÚC chung: **không có Window Session service** — geometry+state là side-effect
inline của từng input handler; model persist thiếu maximized; không cửa ghi duy nhất.

**Decision.**
- **winSession per-app** = `{left, top, width, height, maximized}` persist key **'winpos:'+id
  GIỮ NGUYÊN** (migration: format cũ thiếu maximized → coi false — đọc null-safe, không đổi key).
- **API service** (mapping với đề bài): `wsSave(id)` = windowPersist — CỬA GHI DUY NHẤT, đọc
  live DOM+rec rồi ghi; `wsGet(id)` = đọc; `wsApply(id, el, setMax)` = windowHydrate — áp
  geometry+maximized khi tạo cửa sổ. windowCreate = launch() (frozen — chỉ đổi ruột hydrate),
  windowDestroy = closeWin() (frozen — thêm wsSave trước destroy), windowRestore = restoreWin()
  (frozen — không đổi).
- 6 call-site persist (5 cũ + keyboard snap bị sót) → gọi wsSave(id). setMax cũng wsSave
  (maximize là state thay đổi). closeWin wsSave TRƯỚC animation (state cuối được giữ).
- Session semantics giữ ĐÚNG hiện trạng (đúng Windows): rời màn hình = windows sống (ADR-3);
  reload/power-cycle = app đóng (reboot thật), geometry+maximized SỐNG QUA reboot (winpos
  persist) — app mở lại đúng chỗ, đúng maximized.
- WM/Taskbar/Explorer/Start CHỈ ĐỌC qua windows Map + wsGet — không app nào tự lưu window state.

**Alternatives rejected.** (a) Restore cửa sổ mở qua reload ("Restart apps" của Win11) —
default Windows là OFF; thêm = đổi behavior, cấm trong đề. (b) Đổi key 'winSession' mới hợp
nhất — phá persist cũ của user, migration phức tạp không tăng fidelity; giữ 'winpos:'+id thêm
field additive. (c) Lưu minimized — Windows KHÔNG mở lại app ở trạng thái minimized, fake.

**Invariants.**
1. wsSave là cửa ghi window-state duy nhất; không handler nào uiSet('winpos:') trực tiếp.
2. Model = {left,top,width,height,maximized}; format cũ đọc được (migration null-safe).
3. Close khi maximized → mở lại maximized; un-max → mở lại đúng geometry thường.
4. Keyboard snap persist như mouse snap (đồng nhất input path).
5. UI/behavior không đổi ngoài fix persist (#1/#3/#4 là bug, không phải feature mới).
6. Regression WM frozen (ADR-3): min/max/snap/focus/z-order/lifecycle nguyên.

## Subsystem 26 — Window Session & Restore (ADR-26): **FROZEN** ✔
- Verify suite /tmp/verify-ws.mjs (lưu tests-verify-ws.mjs): **32/32 PASS lần chạy đầu**,
  0 pageerror. Bao phủ đủ 15 hạng mục: create (default geometry khi chưa session) / move
  (persist khớp DOM) / resize (edge SE) / maximize (persist maximized=true) / restore down
  (geometry thường GIỮ trong session) / minimize (KHÔNG persist minimized — Windows không
  mở lại minimized) / snap keyboard Win+←/↑/↓ (persist — bug fix) / focus + inactive class /
  z-order (mới nhất trên cùng, minimize → focus rơi xuống) / multi-window (3 đồng thời) /
  overlay session (rời màn hình = windows sống, ADR-3 giữ) / power cycle (destroy hết,
  reboot desktop sạch — đúng Windows, geometry SỐNG qua reboot) / reload persistence
  (round-trip IDB + mở đúng chỗ) / migration format cũ (thiếu maximized → mở thường,
  không crash) / regression (WM caption max/restore/close, ADR-25 PID mới sau reopen,
  taskbar running indicator).
- **Bug fixes (đo được trong audit)**: (1) đóng khi maximized → mở lại THƯỜNG (Windows thật:
  mở lại maximized) — model persist thiếu field; (2) keyboard snap Win+←/→/↑ KHÔNG persist
  trong khi mouse snap có — hệ quả tất yếu của persist rải rác; (3) closeWin không lưu state
  cuối. Root cause chung: không có service — geometry là side-effect inline của 5 input
  handler, format object lặp 5 lần.
- Kiến trúc: wsSave (cửa ghi DUY NHẤT — 5 inline call-site + keyboard snap + maxBtn +
  closeWin đều gọi) / wsGet / wsApply (hydrate tại launch: geometry trước, maximized sau khi
  setMax sẵn sàng). Model {left,top,width,height,maximized} — key 'winpos:'+id GIỮ NGUYÊN
  (additive field, format cũ đọc null-safe = migration). `grep uiSet('winpos'` = đúng 1 chỗ
  (trong wsSave) — chứng minh single write-path bằng grep.
- Session semantics giữ đúng Windows: rời màn hình = app sống; reload/power-cycle = app đóng
  (reboot), geometry+maximized sống; KHÔNG auto-restore app sau reboot ("Restart apps"
  Win11 default OFF — thêm là đổi behavior, cấm trong đề).
- Screenshot proof: winsession-adr26.png — Calculator snap nửa trái + Terminal snap nửa phải
  (keyboard Win+←/→, cả hai persist).
- Known limits (không fake): single-instance per app (DEP-1 — session per-app không per-window
  cho tới khi WM đổi mô hình); không "Restart apps" toggle (Win11 default off); z-order/focus
  không persist qua reboot (Windows cũng không).
- OUT-OF-SCOPE: không phát hiện bug mới thuộc subsystem khác.

## ADR-27 — Network Service

**Phase 1 — bảng bug (đo runtime).**
| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| 1 | QS Wi-Fi tile = NÚT CHẾT (vi phạm ZERO-FAKE) — click không làm gì | probe: wifiTileHasHandler=false, click xong routerStill=true, tile vẫn 'on' | Không tồn tại khái niệm Wi-Fi adapter của PC — tile hiển thị ss.router.on (SAI nguồn: đó là trạng thái router vật lý, không phải WLAN adapter) | Critical |
| 2 | QS Wi-Fi network list = 4 DÒNG CHẾT — không click/connect được | probe: netItems[*].hasHandler=false, click không dialog/không đổi state | Cùng #1 — không có netConnect, list là HTML tĩnh | Critical |
| 3 | Wi-Fi list hiện đủ 4 mạng kể cả khi router TẮT, ngay cạnh message "bật router để thấy mạng" | source 688-694: map render vô điều kiện | Không có netScan — list không đọc trạng thái broadcast | High |
| 4 | Offline reason của Edge tự chế inline (router? cable?) — logic trùng với Settings/TM, mỗi nơi một bản | source 2880-2882 vs 6692 vs 7288 | Không có netReason() dùng chung | Medium (kiến trúc) |
| 5 | Notify "PC đã có Internet (Ethernet)." hardcode Ethernet — sẽ SAI khi có Wi-Fi | state.js 247 | Text tĩnh trong applyRules | Low (nổ khi thêm Wi-Fi) |
| ✔ | Causal chain router→ethernet→pcOnline (derive) + Downloads fail + TM column + tasklist + toast flip đều đọc MỘT derived — đúng | audit: trayAfterUnplug='No internet access', edgeOffline đúng reason | — | OK (giữ) |

Root cause KIẾN TRÚC: phần LÕI (derive pcOnline) đã một source of truth, nhưng **tầng Wi-Fi
adapter của PC không tồn tại** → QS render UI Windows thật trên một khái niệm không có model,
thành nút chết + sai nguồn (tile đọc router thay vì WLAN).

**Decision.**
- **networkState** = store (nguồn duy nhất, thêm additive `s.wifi = {on:false, ssid:null}`
  vào initialState — room state không persist nên không cần migration store; default OFF ⇒
  derive pcOnline giữ nguyên giá trị với mọi trạng thái cũ = zero-regression by construction).
- derive: `pcOnline = router.on && pcOn && (ethernet.plugged || (wifi.on && wifi.ssid))` —
  causal note của phòng ("rút Ethernet: chỉ PC mất mạng") VẪN ĐÚNG ở default (Wi-Fi chưa
  từng connect); user chủ động connect Wi-Fi = mở đường dự phòng (đúng Windows).
- **Service API (desktop.js)**: netGet() (view tổng hợp wifi+router+ethernet+online) /
  netSet(patch) (CỬA GHI DUY NHẤT — mutate store.wifi + persist 'netState') / netSubscribe
  (wrap store.subscribe) / netConnect(ssid) / netDisconnect() / netInternet() (=derived
  pcOnline) / netSignal(ssid) (bars tĩnh theo SSID, 0 khi hết broadcast) / netScan()
  (StudyRoom-* chỉ khi router.on; mạng hàng xóm luôn thấy khi adapter bật; adapter tắt = []).
- Persistence 'netState' {wifiEnabled, ssid} — hydrate trong hydrateShellState (null-safe,
  key mới không cần migration); router off không xóa ssid (Windows auto-reconnect khi router
  quay lại — như thật).
- Call-sites đổi RUỘT: QS tile+list (fix nút chết — đọc netGet, ghi netConnect/netDisconnect/
  netSet), Edge offline reason → netReason(), Downloads fail-check → netInternet(), Settings
  Network thêm card Wi-Fi đọc netGet (binding — trong verify list), ipconfig thêm WLAN adapter
  section khi wifi bật, applyRules text notify động (Ethernet/Wi-Fi). TM/tasklist/tray GIỮ
  (đã đọc derived đúng nguồn).

**Alternatives rejected.** (a) Wi-Fi cấp internet vô điều kiện khi router on — phá causal note
notes.txt + phá 27 screenshot proof cũ ở default; opt-in connect giữ cả hai. (b) netState
sống riêng trong desktop.js ngoài store — pcOnline phải đọc được từ derive (app.js/phone.js/
mọi reader cũ), 2 nguồn sự thật. (c) Xóa Wi-Fi tile (PC không có WLAN) — Windows 11 máy có
adapter luôn hiện tile; xóa = giảm fidelity, giữ nút chết = fake. Model hóa là đường duy nhất.

**Invariants.**
1. store.wifi + derive là networkState duy nhất; netSet là cửa ghi duy nhất (không surface nào mutate wifi trực tiếp).
2. Default wifi.on=false ⇒ mọi hành vi/causal cũ giữ nguyên từng bit.
3. QS/Settings/Edge/Downloads/TM/Terminal CHỈ ĐỌC qua netGet/netInternet/netReason/derived.
4. netScan phản ánh broadcast thật: router off → StudyRoom-* biến mất; adapter off → [].
5. Wi-Fi connect khi mất Ethernet → pcOnline flip → notify/toast qua applyRules sẵn có (không đường notify thứ hai).
6. 'netState' round-trip reload; ssid giữ qua router-off (auto-reconnect như Windows).

## Subsystem 27 — Network Service (ADR-27): **FROZEN** ✔
- Verify suite /tmp/verify-net.mjs (lưu tests-verify-net.mjs): **35/35 PASS**, 0 pageerror.
  Bao phủ đủ 17 hạng mục: Wi-Fi connect / disconnect (giữ adapter ON — đúng Windows) /
  offline / online / internet loss (router off khi cả 2 đường sống) / router loss (StudyRoom-*
  biến khỏi scan, ssid GIỮ, router on lại = auto-reconnect online) / toast (applyRules sẵn có
  bắn "PC mất Internet" — không đường notify thứ hai) / downloads fail khi offline (qua
  netInternet) / downloads retry khi online (phiên mới, không kẹt failed) / Edge offline page
  (netReason đổi đúng theo nguyên nhân: rút cable vs router tắt) / Settings binding (card
  Wi-Fi + switch ON/OFF qua service, live-refresh khi connect từ QS) / Quick Settings binding
  (tile = adapter, list = scan, Connect/Disconnect sống) / TM network column (derived) /
  ipconfig WLAN adapter section + SSID / persistence 'netState' round-trip reload + hydrate /
  migration (key null → default OFF null-safe) / regression (causal notes.txt nguyên: wifi-off
  + rút cable = offline; phoneOnline nguyên; QS volume/night; Theme; Search).
- **Bug Critical fix (ZERO-FAKE)**: QS Wi-Fi tile + 4 dòng network list là NÚT CHẾT (probe:
  hasHandler=false, click không đổi gì), tile đọc SAI nguồn (router.on thay vì WLAN adapter),
  list render vô điều kiện kể cả router tắt. Root cause: khái niệm Wi-Fi adapter của PC
  không tồn tại trong model. Fix: `s.wifi {on, ssid}` additive vào store (default OFF =
  zero-regression by construction — mọi causal/screenshot cũ giữ từng bit), derive pcOnline
  mở đường Wi-Fi CHỈ khi user chủ động connect.
- Service: netGet/netSet (cửa ghi duy nhất)/netSubscribe/netConnect/netDisconnect/netInternet/
  netSignal/netScan/netReason — QS/Settings/Edge/Downloads/Terminal đổi RUỘT thành reader;
  TM/tasklist/tray giữ nguyên (đã đọc derived đúng). Edge offline reason 3 bản inline → MỘT
  netReason(). Notify text động Ethernet/Wi-Fi (state.js applyRules — bug text hardcode).
- 2 test-expectation sửa TEST (không sửa behavior): disconnect giữ adapter ON (Windows thật —
  test đầu expect switch Off là sai spec); retry button selector data-sdl (shelf markup thật).
- Screenshot proof: network-adr27.png — QS tile "StudyRoom-5G" connected + list 4 mạng với
  nút Connect sống + Settings Network card "Wi-Fi StudyRoom-5G — connected, secured" switch
  ON, đồng bộ MỘT nguồn state trên 2 surface cùng khung hình.
- Known limits (không fake): mạng hàng xóm (VNPT/Cafe) connect được nhưng KHÔNG cấp internet
  (không phải mạng của phòng — pcOnline vẫn cần router.on của phòng; đúng causal game);
  không password dialog (mạng phòng đã lưu — Windows cũng không hỏi lại mạng saved); latency/
  speed là số mô phỏng (ADR-11 random-walk — bản chất web).
- OUT-OF-SCOPE: không phát hiện bug mới thuộc subsystem khác trong audit phiên này.

## ADR-28 — Audio Service

**Phase 1 — bảng bug (đo runtime).**
| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| 1 | HUD 3D volume slider (rngVol) DESYNC với shell: kéo HUD về 0.2 → uiGet('volume') vẫn 0.7, QS hiện 70 — reload là master nhảy về 0.7 | probe: hudValue=0.2, persistedVolume=0.7, qsSliderShows=70 | HAI đường ghi: app.js rngVol gọi audio.setVolume (không persist), QS/Settings gọi setVolume+uiSet — không có cửa ghi duy nhất | Critical |
| 2 | Mute model = volume 0: mute xong slider về 0, MẤT vị trí (Windows: mute là cờ riêng, slider giữ nguyên) | probe afterMute: volume=0, sliderNow=0, muteFlagExists=null | Không có muted flag trong model — mute mô phỏng bằng ghi đè volume + preMuteVolume workaround | High |
| 3 | Logic mute copy-paste 2 nơi (QS + Settings Sound) lệch nhau được | source 778-791 vs 6937-6939 | Cùng #1 — không service | High (kiến trúc) |
| 4 | notifPing/click/one-shots nối THẲNG master — không category bus (system/notification/media) như model âm lượng Windows | audio.js: mọi one-shot connect(master) | Không có audioState.categories | Medium |
| 5 | Output device là text hardcode trong Settings — không nằm trong model | soundPage.hasDeviceSelect=false | Không có audioState.device | Low |

Root cause KIẾN TRÚC: audio.js là bộ synthesizer thuần (đúng vai) nhưng KHÔNG có state model —
volume là biến module, persist là việc riêng của từng UI surface → 2 đường ghi + mute giả.

**Decision.**
- **audioState** = `{ master: 0..1, muted: bool, device: 'Speakers (Realtek High Definition
  Audio)', categories: { system: 1, notification: 1, media: 1 } }` — SỐNG TRONG audio.js
  (module âm thanh là chủ state âm thanh), persist **'audioState'** qua uiGet/uiSet của
  state.js (audio.js thêm import — không cycle: state.js không import audio.js).
- **Migration** từ key cũ: master = volume>0 ? volume : (preMuteVolume||0.7), muted =
  volume===0. Key cũ 'volume'/'preMuteVolume' TIẾP TỤC được ghi song song (mirror) vì
  app.js HUD + Edge QS đọc 'volume' — rollback an toàn, một chiều đọc.
- **API duy nhất**: audioGet() (kèm effective = muted?0:master) / audioSet(patch) (CỬA GHI
  DUY NHẤT — persist + áp gain + notify subscribers) / audioSubscribe(fn) / audioPlay(name)
  (registry one-shot: click/notifPing/bootBeep/… theo category bus) / audioStop(name)
  (loops: fan/hum/ac/wind) / audioVolume(v) / audioMute(force?).
- **setVolume GIỮ TÊN thành alias audioVolume** → app.js rngVol (frozen, line 1969) tự đi
  qua service KHÔNG sửa app.js — desync #1 chết tại gốc.
- **Audio graph**: one-shots/loops nối qua category gain (system/notification/media) →
  masterGain (= muted ? 0 : master). notifPing đi bus notification.
- Call-sites đổi RUỘT: QS slider/mute (audioVolume/audioMute, slider GIỮ vị trí khi mute —
  fix #2 đúng Windows), Settings Sound (mute switch đọc muted flag, device đọc audioGet),
  hydrateShellState (audioHydrate thay setVolume(uiGet)). UI markup không đổi.

**Alternatives rejected.** (a) State trong desktop.js như các service khác — app.js/phone.js
phát âm KHÔNG import desktop.js; đặt ở audio.js là ranh giới đúng. (b) Bỏ mirror key 'volume'
cũ — app.js HUD slider value + các reader frozen đọc key này lúc hydrate; bỏ = sửa app.js
frozen. (c) Device dropdown nhiều thiết bị — máy ảo chỉ có 1 output thật, thêm là fake.

**Invariants.**
1. audioSet là cửa ghi duy nhất; không surface nào uiSet('volume') hay đụng gain trực tiếp.
2. Mute là CỜ — master giữ nguyên qua mute/unmute (slider không mất vị trí).
3. setVolume/notifPing/click/setFan… GIỮ TÊN (alias vào service) — app.js/phone.js frozen 0 thay đổi.
4. 'audioState' round-trip reload; migration từ 'volume'/'preMuteVolume' một lần, mirror ngược để rollback.
5. effective = muted ? 0 : master — đo được qua audioGet (verify không cần nghe).
6. Category bus additive: default 1 = âm thanh y hệt trước ADR (zero-regression by construction).

## Subsystem 28 — Audio Service (ADR-28): **FROZEN** ✔
- Verify suite /tmp/verify-audio.mjs (lưu tests-verify-audio.mjs): **33/33 PASS**, 0 pageerror.
  Bao phủ đủ 13 hạng mục: master volume (audioVolume + effective) / mute (CỜ riêng — master
  giữ vị trí, slider không về 0) / QS binding (slider hiện master, mute giữ 80, HUD sync
  effective) / Settings Sound binding (mute switch = muted flag, device từ model, cross-surface
  Settings→QS một nguồn) / notification sound (notifPing bus + audioPlay registry, không lỗi
  khi mute) / Edge media (mở bình thường — media bus không phá app) / Photos / Calculator
  (keyTap bus system) / persist ('audioState' round-trip) / migration (từ 'volume'/
  'preMuteVolume' cũ: 0.7→master 0.7; mirror ngược để rollback) / reload (master 0.65 +
  muted true sống lại, QS hiện 65 không phải 0) / regression (room loops setFan/setAC/setWind,
  one-shots giữ tên, setVolume alias — app.js/phone.js frozen 0 thay đổi, Theme/Net/Search seam).
- **Bug fixes (đo được)**: (1) Critical — HUD 3D slider DESYNC (kéo HUD 0.2 → persist vẫn 0.7,
  QS hiện 70; 2 đường ghi): setVolume giữ TÊN thành alias audioVolume → app.js frozen tự đi
  qua cửa ghi duy nhất, KHÔNG sửa app.js; (2) High — mute = ghi đè volume 0 (mất vị trí
  slider): muted là CỜ trong model, master bất biến qua mute/unmute (đúng Windows);
  (3) logic mute copy-paste 2 nơi → MỘT audioMute.
- Kiến trúc: audioState {master, muted, device, categories{system,notification,media}} SỐNG
  TRONG audio.js (module âm thanh là chủ state — app.js/phone.js không import desktop.js),
  persist 'audioState' qua uiGet/uiSet (import state.js — không cycle). API: audioGet/audioSet
  (cửa duy nhất)/audioSubscribe/audioPlay/audioStop/audioVolume/audioMute + audioRehydrate.
  Audio graph: one-shots → category gain → masterGain (= muted?0:master). `grep uiSet('volume'`
  = 1 chỗ duy nhất (mirror trong service).
- Root-cause fix trong vòng verify: app.js chạm audio graph TRƯỚC IndexedDB load → hydrate
  sớm ăn default (bug-pattern #1 của project) → audioRehydrate() gọi trong hydrateShellState
  (sau load) — cùng cơ chế mọi service khác.
- Screenshot proof: audio-adr28.png — Settings Sound (Volume 60 + Mute ON) và QS (slider 60)
  cùng khung hình: mute là cờ, slider GIỮ vị trí, một nguồn state trên 2 surface.
- Known limits (không fake): Edge/Photos không có media stream thật (iframe reader-mode +
  ảnh canvas — media bus sẵn chờ app có media thật); device là 1 output cố định (máy chỉ có
  1 loa — dropdown nhiều device là fake); âm LƯỢNG đo qua audioGet().effective + gain node,
  không đo bằng tai trong headless (bản chất test).
- OUT-OF-SCOPE: không phát hiện bug mới thuộc subsystem khác trong audit phiên này.

## ADR-29 — Power Management Service

**Phase 1 — bảng bug (đo runtime).**
| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| 1 | Sleep là VEIL GIẢ cục bộ: pc.power vẫn ON, derived.screen vẫn DESKTOP — phòng 3D không biết máy ngủ (đèn case xanh, màn 3D vẫn sáng desktop), Terminal/TM vẫn coi máy thức | probe: sleepVeil=true nhưng sleepState={pcPower:'ON', screen:'DESKTOP'} | sleeping KHÔNG tồn tại trong model — sleep chỉ là DOM element trong desktop.js, không phải power state | Critical |
| 2 | Lock + Sign out = disabled (user menu) — không có lock screen | probe userMenu: Lock dis=true, Sign out dis=true | locked không tồn tại trong model (ADR-10 ghi nhận có chủ đích, giờ đến scope) | High |
| 3 | Shutdown/Restart timeline LẶP 3 BẢN (power menu, Terminal shutdown, Terminal restart) — mỗi nơi tự setTimeout 1500/2300 tự guard | source 2557-2568 vs 3713-3722 (app.js case button = tầng vật lý, hợp lệ riêng) | Không có powerShutdown/powerRestart service | High (kiến trúc) |
| 4 | Timer khi "sleep": TM tick vẫn chạy, toast vẫn hiện — máy "ngủ" mà OS vẫn làm việc | hệ quả #1 (screen vẫn DESKTOP, visible=true) | Cùng #1 | Medium |
| ✔ | Shutdown → windows destroy + boot sạch (ADR-25/26 đúng); wake bằng phím/click hoạt động | afterShutdown: windows=0, overlay hidden; wakeWorked=true | — | OK |

**Decision.**
- **powerState** = store: thêm additive `s.pc.sleeping=false` (initialState — room state không
  persist nên fresh mỗi load, không cần migration store) + `locked` persist 'sessionLocked'
  (uiState). powerMode đọc gộp: {power: pc.power, sleeping, locked, screen: derived}.
- derive: `screen = pcOn && sleeping ? 'DARK'` (chèn sau SHUTTING_DOWN) — phòng 3D tự render
  màn đen KHÔNG sửa app.js (app.js chỉ đọc d.screen). applyRules: power≠ON → sleeping=false
  (mất điện/shutdown tự thoát sleep).
- **API duy nhất** (desktop.js): powerGet/powerSet/powerSleep (veil + state, windows GIỮ)/
  powerWake/powerShutdown (SHUTTING_DOWN→1500ms→OFF — MỘT timeline)/powerRestart (→BOOTING
  →2300ms→ON+bootBeep)/powerLock (lock screen thật: time/date → click/key → login pane →
  Sign in)/powerUnlock/powerSubscribe. Win+L (Meta+L / Ctrl+Alt+L fallback — pattern Win+V).
- **Call-sites đổi ruột**: pfSleep/pfShut/pfRestart → service; Terminal shutdown/restart →
  service; user menu Lock → powerLock (hết disabled). app.js case button GIỮ (tầng nút nguồn
  vật lý — cắt cứng qua store là đúng vai, không phải OS soft-path).
- **Semantics chuyển sang service (được phép đổi có khai báo)**: (a) WM destroy-guard —
  sleep GIỮ windows/overlay (chỉ destroy khi thật sự mất DESKTOP không-phải-sleep);
  (b) TM tick + toast thêm guard sleeping (máy ngủ = OS im).
- Locked persist → reload mở lại đúng lock screen (Windows sau boot hiện lock). Sleeping
  KHÔNG persist (reload = power event, hết sleep — Windows thật).
- Network khi sleep: GIỮ online = Modern/Connected Standby của Win11 (không phải bug).

**Alternatives rejected.** (a) Thêm 'SLEEPING' vào pc.power enum — app.js đọc map hint
{OFF,BOOTING,ON,SHUTTING_DOWN} sẽ undefined → sửa app.js frozen; cờ sleeping cạnh power giữ
enum nguyên. (b) Sign out thật — máy single-user (model phòng), sign out = lock với relogin
cùng user, thêm là fake depth; giữ disabled + known limit. (c) Sleep destroy windows như
shutdown — SAI spec Windows (sleep giữ session trong RAM).

**Invariants.**
1. powerSleep/powerWake/powerShutdown/powerRestart/powerLock/powerUnlock là các cửa duy nhất; không call-site nào tự set pc.power soft-path (trừ tầng vật lý app.js).
2. Sleep GIỮ windows + procs; shutdown/restart destroy qua destroyAllWindows (ADR-25 procExit theo).
3. screen='DARK' khi sleeping — phòng 3D đồng bộ qua derive, không đường render thứ hai.
4. Toast + TM tick im khi sleeping.
5. locked round-trip reload; sleeping không persist.
6. Timeline shutdown/restart MỘT bản trong service.

## Subsystem 29 — Power Management (ADR-29): **FROZEN** ✔
- Verify suite /tmp/verify-power.mjs (lưu tests-verify-power.mjs): **35/35 PASS**, 0 pageerror.
  Bao phủ đủ 16 hạng mục: Sleep (sleeping=true, screen=DARK qua derive — 3D room đồng bộ,
  windows GIỮ, pc.power vẫn ON = Modern Standby, toast IM khi ngủ) / Wake (phím/click, PID +
  windows nguyên qua sleep) / Shutdown (SHUTTING_DOWN→1500ms→OFF, windows destroy, NOSIGNAL)
  / Restart (Terminal call-site → BOOTING→ON, timeline MỘT bản) / Lock (lock screen time/date
  → click/key → login pane → Sign in; user menu Lock hết disabled; Win+L = Ctrl+Alt+L
  fallback) / Unlock / Window lifecycle (sleep giữ, shutdown destroy) / Process lifecycle
  (PID sống qua sleep, procReset qua boot — ADR-25) / Session restore (boot sạch không
  auto-restore app; locked persist → RELOAD BOOT VÀO LOCK SCREEN như Windows) / Audio
  (audioState sống qua power-cycle) / Network (online lại sau boot) / Notifications (toast
  im khi sleep, hoạt động khi thức) / Timers (TM tick guard sleeping) / Reload / Migration
  (sessionLocked null → default unlocked) / Regression (WM/session ADR-26, NC, Theme).
- **Bug fixes (đo được)**: (1) Critical — Sleep là VEIL GIẢ (pc.power=ON, screen=DESKTOP,
  phòng 3D không biết máy ngủ, TM/toast vẫn chạy): sleeping thành POWER STATE trong store,
  derive screen='DARK', guards TM/toast; (2) High — Lock/Sign out disabled: lock screen thật
  + persist; (3) High — timeline shutdown/restart lặp 3 bản → MỘT service.
- Kiến trúc: pc.sleeping additive cạnh enum power (enum NGUYÊN — app.js hint map không đổi);
  locked persist 'sessionLocked'; API powerGet/powerSet/powerSleep/powerWake/powerShutdown/
  powerRestart/powerLock/powerUnlock/powerSubscribe + powerLockRestore trong open().
  applyRules: power≠ON → sleeping=false (cắt điện khi ngủ tự thoát — verify 26).
  app.js case button GIỮ nguyên (tầng nút nguồn vật lý, đúng vai).
- **Bug thật tìm ra Ở VERIFY (test 16 fail 3 lần → root cause)**: subscribe cũ close()
  overlay khi screen≠DESKTOP → sleep âm thầm set visible=false → Win+L/toast chết SAU wake.
  Fix trong service scope: 2 subscribe guard sleeping (sleep = user vẫn ở màn hình, session
  sống). Không phải flaky — chạy 3 lần xác nhận deterministic trước khi sửa.
- Screenshot proof: power-lock-adr29.png (lock screen login pane: avatar + user + Sign in
  trên nền Bloom, đồng hồ 11:53 AM) + power-menu-adr29.png (power flyout Sleep/Shut down/
  Restart).
- Known limits (không fake): Sign out vẫn disabled (máy single-user theo model phòng — sign
  out = fake depth); không password khi Sign in (account local không đặt password — đúng
  hành vi Windows không-password); không hibernate (Modern Standby machines cũng thường ẩn);
  Ctrl+Alt+Del không tồn tại (browser không cho bắt tổ hợp này — bản chất web, ghi limit).
- OUT-OF-SCOPE: không phát hiện bug mới thuộc subsystem khác.

## ADR-30 — Clock & Time Service

**Phase 1 — bảng bug (đo runtime + source).**
| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| 1 | Relative-time formatter LẶP 5 BẢN lệch nhau: NC 'now/5m/2h' · Start rec 'Just now/5m ago' · Edge hub 'Just now/5 minutes ago' · Clipboard 'm ago' · Explorer Home 'minutes ago' — cùng khái niệm 5 output khác nhau | source 950/2429/3076/4038/5561 | Không có clockRelative() — mỗi surface tự chế | High (kiến trúc) |
| 2 | Không có time format setting (12h/24h) — Windows Settings > Time & language có; mọi format phụ thuộc locale browser, không đổi được | probe formatKeys đều null, hasTimePage=false | Không có clockState — format là hardcode toLocale* rải 16 chỗ | High |
| 3 | Taskbar clock update mỗi 20s → hiển thị phút SAI tối đa 20s sau đổi phút (Windows: nhảy ĐÚNG đầu phút) | source setInterval 20000 | Không có minute-aligned scheduler | Medium |
| 4 | Fallback mtime hardcode '2026-07-25T10:24:00' lặp 3 chỗ (fileMTime + props + ide) | source 3658/4838/5133 | Magic constant không qua service | Low |
| 5 | 52 call-site Date.now()/new Date() trực tiếp — không mock/tz layer | grep 51+21 | Không có clockNow() | Medium (kiến trúc, chặn testability) |
| ✔ | Clock chạy tiếp khi sleep (đúng — real time); calendar đúng ngày/tháng + today badge; timestamps RB/Downloads/NC dùng epoch ms nhất quán | probe calToday=28 | — | OK |

**Decision.**
- **clockState** = `{ format24: null|true|false (null = theo locale), locale: null (browser),
  timezone: 'local' (browser), autoAdvance: true }` persist **'clockState'** (null-safe).
  KHÔNG fake timezone list — máy web chỉ có tz browser; tz field ghi nhận model, đổi tz
  là known limit (bản chất web, Date không đổi tz process được).
- **API duy nhất** (desktop.js): `clockNow()` (= Date.now() + clockOffset — offset cho
  clockAdvance/test) / `clockGet()/clockSet(patch)` / `clockSubscribe(fn)` (tick đầu-phút
  minute-aligned + notify khi set) / `clockFormat(t, kind)` — MỘT formatter cho
  'time'|'date'|'datetime'|'weekday-full' tôn trọng format24 / `clockRelative(t, style)` —
  MỘT bản thay 5 bản ('short': now/5m/2h/3d · 'long': Just now/5 minutes ago/…) /
  `clockAdvance(ms)` (dịch offset — cho verify deterministic + không đổi UI).
- **Đổi ruột call-site**: clockTime/clockDateStr → clockFormat (GIỮ TÊN — tray + interval
  call-site nguyên); 5 bản relT → clockRelative; fmtMTime/fileMTime fallback →
  CLOCK_EPOCH_FALLBACK const 1 chỗ; taskbar interval 20s → minute-aligned scheduler
  (setTimeout tới giây :00 rồi 60s interval); mtime ghi mới (rename/paste/newEntry/save)
  → clockNow(). KHÔNG đổi UI markup.
- **Settings**: KHÔNG thêm trang mới (SETTINGS_PAGES frozen ADR-12 — thêm page = đổi contract
  registry). Toggle 24h đặt trong System page (additive card, cùng pattern toggles) — Windows
  cũng cho đổi format từ nhiều lối; ghi rõ là đại diện Time & language (known limit).
- Sleep/restart: clock đọc real time — đúng hành vi máy thật (RTC chạy khi ngủ); verify
  khẳng định KHÔNG đứng đồng hồ.

**Alternatives rejected.** (a) Virtual clock tách rời real time — game 3D có s.time day/night
riêng (không phải wall clock), OS clock ảo sẽ lệch calendar thật, phá fidelity. (b) Thêm
SETTINGS_PAGES 'Time & language' — đổi registry frozen ADR-12 (thêm entry là additive về
data nhưng thay đổi search/nav surface đã verify — cần phiên Settings riêng nếu user muốn).
(c) Ép mọi Date.now() (kể cả đo hiệu năng nội bộ như typeBuf timeout, dedupe window) qua
clockNow — các chỗ đo KHOẢNG CÁCH thời gian không cần offset; chỉ đổi chỗ TẠO TIMESTAMP
hiển thị/persist. Ghi rõ ranh giới trong invariant.

**Invariants.**
1. clockFormat/clockRelative là formatter duy nhất cho MỌI hiển thị thời gian shell.
2. Timestamp PERSIST/HIỂN THỊ mới tạo phải qua clockNow(); Date.now() thô chỉ còn cho đo
   khoảng cách nội bộ (double-click window, debounce, metrics) — không hiển thị.
3. format24 đổi → tray + calendar + Explorer + props re-render đúng format, persist round-trip.
4. Taskbar clock nhảy đúng đầu phút (minute-aligned).
5. clockAdvance chỉ dịch OFFSET hiển thị — không đụng setTimeout engine (không phá timers).
6. 5 style relative cũ giữ NGUYÊN từng chữ per-surface qua style param (UI không đổi).

## Subsystem 30 — Clock & Time Service (ADR-30): **FROZEN** ✔
- Verify suite /tmp/verify-clock.mjs (lưu tests-verify-clock.mjs): **26/26 PASS**, 0 pageerror.
  Bao phủ đủ 13 hạng mục: taskbar (giờ+ngày khớp hệ thống, minute-aligned) / calendar (today
  badge + header weekday-full qua clockFormat) / formatting (24h toggle: tray đổi NGAY qua
  clockNotify, Explorer Modified 15:30 ↔ 3:30 PM round-trip) / Explorer (Modified qua
  fmtMTime→clockFormat; file mới mtime=clockNow hôm nay) / Recycle Bin (Date Deleted format
  chung) / Downloads (epoch ms nhất quán) / Notifications (NC style 'now/Xm' giữ chữ cũ) /
  Search recents / relative engine deterministic (recentFiles t-3h → "3h ago" Start
  Recommended) / sleep (clock CHẠY TIẾP khi ngủ — RTC thật) / restart (đúng giờ sau boot) /
  reload persist + migration null-safe / locale-timezone model field / regression (Settings
  toggles cũ, Theme, Power không kẹt, Explorer).
- **Bug fixes (đo được)**: (1) High — relative-time formatter LẶP 5 BẢN lệch nhau (NC/Start/
  Edge hub/Clipboard/Home) → MỘT clockRelative(t, style) giữ NGUYÊN từng chữ per-surface;
  (2) High — không có 12h/24h setting → clockState.format24 + card "24-hour time" trong
  System page (additive — KHÔNG thêm SETTINGS_PAGES entry, registry ADR-12 frozen);
  (3) Medium — tray update 20s trễ → minute-aligned scheduler nhảy đúng đầu phút;
  (4) Low — fallback mtime '2026-07-25' lặp 3 chỗ → CLOCK_EPOCH_FALLBACK 1 chỗ.
- Kiến trúc: clockState {format24, locale, timezone, autoAdvance} persist 'clockState';
  API clockNow/clockGet/clockSet/clockSubscribe/clockFormat/clockRelative/clockAdvance
  (offset — không đụng timer engine). clockTime/clockDateStr GIỮ TÊN (tray call-site nguyên).
  clockNotify → tray + refreshFilesWin (format đổi = surface thời gian re-render).
  Ranh giới invariant 2: Date.now() thô CHỈ còn cho đo khoảng cách nội bộ (debounce/
  dblclick/metrics) — mọi timestamp persist/hiển thị qua service.
- 2 fix trong vòng verify: (a) TDZ — clockTickSchedule chạy trước service declarations
  (module-level) → đo khoảng-cách-đầu-phút bằng Date.now() thô (đúng ranh giới invariant 2);
  (b) format đổi không re-render Explorer → clockNotify gọi refreshFilesWin. 2 test sửa TEST:
  Clipboard không inject được từ ngoài (cửa ghi duy nhất ADR-19 — ĐÚNG kiến trúc, đổi sang
  đo Start Recommended); sau restart windows destroy → mở Settings mới thay ref cũ.
- Screenshot proof: clock-adr30.png — tray "12:19" 24h (không AM/PM), Explorer Modified
  "7/25/2026 10:24" 24h, Settings card "24-hour time" ON, calendar July 2026 today=28,
  NC timestamps 'now' — MỘT service trên 5 surface cùng khung hình.
- Known limits (không fake): timezone = browser local (web không đổi tz process — field model
  ghi nhận, không fake tz picker); locale không có UI picker (đổi qua service — Windows
  Time & language đầy đủ cần phiên Settings mở registry ADR-12); clockAdvance là offset
  hiển thị cho test, không time-travel timers (by design, invariant 5).
- OUT-OF-SCOPE: không phát hiện bug mới thuộc subsystem khác.
