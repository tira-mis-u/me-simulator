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

## ADR-31 — Input Service (phiên này)

**Phase 1 — bảng bug (đo runtime, chi tiết + proof: `docs/INPUT-SERVICE-AUDIT.md`).**
Census listener toàn cục (hook `addEventListener` trước khi module chạy): **22 listener,
12 trong đó là keydown** rải trên 5 file, không bảng shortcut, không priority, không owner —
thắng thua quyết định bởi thứ tự đăng ký module + capture/bubble.

| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| 1 | Shortcut xuyên LOCK SCREEN (Ctrl+Esc mở Start, Win+V mở clipboard, Ctrl+A chọn icon, type-select chạy sau lưng màn khóa) | `LOCK__ctrl_esc_opened_start=true`, `LOCK__ctrl_a_selected_desktop=5` | powerLock chỉ nuốt phím ĐẦU TIÊN để hiện login pane; không có input owner | Critical |
| 2 | Shortcut xuyên MODAL DIALOG (Ctrl+Esc/Ctrl+A/Win+V chạy khi dialog xóa đang mở) | `MODAL__ctrl_esc_opened_start=true`, `MODAL__ctrl_a_selected_desktop=6`, `modal_still_open=true` | w11Dialog không giữ input, chỉ gắn 1 listener Esc rời | Critical |
| 3 | Shortcut xuyên CONTEXT MENU (Ctrl+Esc mở Start khi menu đang mở) | `CTX__ctrl_esc_opened_start=true` + menu vẫn sống | Handler Ctrl+Esc đăng ký **capture** nên chạy TRƯỚC menu → stopPropagation của menu vô nghĩa | High |
| 4 | Ctrl+A/Delete/F2/type-select của DESKTOP chạy khi cửa sổ app đang focus | truth table 6 app: files/notepad/edge/settings leak desktop=5 | Guard bằng `e.target.closest('.app-window')` nhưng cửa sổ KHÔNG nhận focus DOM → target luôn BODY | Critical |
| 5 | Explorer view Home/This PC: không phím nào chạy | Home `{tabIndex:-1,onkeydown:false}` vs Documents `{tabIndex:0,onkeydown:true}` | `renderFiles()` return sớm ở nhánh Home (:5632)/This PC (:5665) trước dòng gắn handler (:5878) | High |
| 6 | Start menu mở, gõ chữ vẫn type-select icon nền | `START__ctrl_a_leaked_to_desktop=6` | deskKeyHandler không biết popup nào đang mở | High |
| 7 | Alt+Tab CHẾT khi con trỏ trong textbox | `ALTTAB_from_textarea=false` | `input.onkeydown` của Terminal `stopPropagation()` vô điều kiện | High |
| 8 | Win+V / Win+L chết trong textbox (Windows: shortcut hệ thống luôn chạy) | `WINV_in_terminal=false`, `WINL_in_terminal=false` | Cùng #7 — app nuốt shortcut cấp hệ thống | High |
| 9 | Alt+Tab sai MRU: đang ở Explorer (vừa dùng Edge) → nhảy Terminal | cards `[Explorer,>Terminal,Edge]`, `landed=[terminal]` | `openAltTab` dùng thứ tự TẠO cửa sổ, không có MRU stack | Medium |
| 10 | Switcher Alt+Tab kẹt khi window blur (keyup Alt không tới) | `BUG__alttab_stuck_after_blur=true` | Không guard blur/visibilitychange (lỗi fpscontroller đã fix cho WASD, shell thì chưa) | Medium |
| 11 | Rò rỉ listener: dialog đóng bằng NÚT để lại keydown vĩnh viễn | 4 dialog: listener 12 → 16 | `esc0` chỉ `removeEventListener` trong nhánh `key==='Escape'` | Medium |
| 12 | Esc khi cửa sổ đang focus ĐĂNG XUẤT cả phiên | `session_after_ESC=false`, cửa sổ vẫn còn | `app.js:1779` nghe Esc toàn cục; shell chỉ chặn khi có popup | High |
| 13 | F3/F4/F5/F10 debug 3D chạy đè lên Windows | `debug_overlay_after_F3="block"` | debug.js/app.js listener không guard `desktop.isOpen()` | Medium |
| 14 | Kéo cửa sổ không nhả khi mất `pointerup` → dính chuột vĩnh viễn | `{mid:{x:113},after:{x:513}}`; `pointercancel=0` trong toàn file | Drag dùng window pointermove/up, không setPointerCapture/pointercancel (9+8 chỗ cùng pattern) | Medium |
| 15 | Phím giữ từ 3D kẹt `true` sau khi vào Windows | `game_key_still_held_after_desktop_opened=["KeyW"]` | `open()` không release pressed keys | Low |
| 16 | KHÔNG có Win shortcut nào tồn tại ngoài Win+L/V/Arrow (Win đơn, Win+E/R/I/S/D/M/N/A/Tab/X, Ctrl+Shift+Esc, Alt+Space, Shift+F10) | toàn bộ `BOUND__*=false` | Không có shortcut registry | High |
| 17 | Ctrl+Alt+X đụng Win+X — AltGr (layout EU) gõ ký tự sẽ KHÓA MÁY | `CTRL+ALT+V_clipboard=true`, `CTRL+ALT+L_lock=true` | `winKey = metaKey \|\| (ctrlKey && altKey)` không loại AltGr, không bảng phát hiện đụng độ | Medium |
| 18 | Click cửa sổ không trao focus bàn phím (`activeElement` vẫn BODY) | `active_after_clicking_window_content="BODY."` | `.app-window` không tabindex; `focusWin()` chỉ đổi z-index | High (nguồn của #4) |
| ✔ | ĐÚNG, không đụng: rubber-band · kéo icon · dblclick vs 2 click · right-click ctx · wheel không zoom 3D · WASD bị chặn khi desktop mở · edge-snap · menu arrow-nav · phím nội bộ Terminal/Calc/Notepad/Edge · 0 pageerror | — | — | OK |

**Root cause chung:** 18 bug quy về MỘT khiếm khuyết: (a) không có owner — lock/modal/menu
chỉ là DOM element; (b) HAI sự thật focus (`focusedWinId` của WM vs `document.activeElement`)
không đồng bộ; (c) routing bằng thứ tự đăng ký; (d) guard bằng `e.target.closest()` — sai
nguyên tắc vì target là nơi CHUỘT chạm, không phải nơi BÀN PHÍM thuộc về; (e) app
`stopPropagation` vô điều kiện nuốt shortcut hệ thống.

**Decision.**
- **inputState = source of truth DUY NHẤT** (module-level desktop.js, không persist — input
  là trạng thái phiên, Windows cũng không lưu phím đang giữ qua reboot):
  `{ focusOwner, captureOwner, keyboardLayout, pressedKeys:Set, modifierState:{ctrl,alt,shift,meta} }`.
  - `focusOwner` = `{kind:'desktop'|'window'|'popup'|'menu'|'modal'|'lock', id}` — MỘT owner tại một thời điểm.
  - `captureOwner` = `{kind:'drag'|'resize'|'marquee'|'menu', id, onMove, onUp, onCancel}` — pointer capture độc quyền.
  - `keyboardLayout` = `{altGr:boolean}` — phát hiện AltGr để tách khỏi Ctrl+Alt (bug 17).
- **API duy nhất**: `inputGet()` · `inputSet(patch)` · `inputSubscribe(fn)` · `inputDispatch(e)` ·
  `inputCapture(owner)` · `inputRelease(token)` · `shortcutRegister(spec)` · `shortcutDispatch(e)`.
  Không subsystem nào tự `addEventListener('keydown')` toàn cục nữa — **1 listener keydown
  toàn cục duy nhất** cho shell (`inputDispatch`), thay 6 listener rời trong desktop.js.
- **Shortcut routing có priority CỨNG, không duplicate**:
  `lock(60) → modal(50) → menu(40) → popup(35) → window(30) → desktop(20) → shell(10)`.
  `inputDispatch` duyệt scope từ cao xuống thấp; scope cao **chặn hẳn** scope thấp trừ khi
  shortcut khai báo `system:true` (Win+L, Win+V, Alt+Tab, Ctrl+Esc… — đúng Windows: shortcut
  hệ thống chạy cả trong textbox, nhưng KHÔNG chạy sau lưng lock screen).
- **Focus hợp nhất**: `focusWin()` gọi `inputSetFocus({kind:'window',id})` **và** `el.focus()`
  (thêm `tabindex="-1"` cho `.app-window`) → `focusedWinId` và `document.activeElement`
  thành MỘT sự thật. Desktop handler chỉ chạy khi `focusOwner.kind==='desktop'`.
- **Textbox rule** (Windows thật): phím ký tự + Ctrl+C/V/X/A/Z thuộc về textbox; shortcut
  `system:true` vẫn xuyên qua. Thay `stopPropagation()` vô điều kiện bằng cửa dispatch chung.
- **pressedKeys/modifierState**: cập nhật ở keydown/keyup + **release toàn bộ** tại blur /
  visibilitychange / lock / power-off (fix bug 10, 15) — đúng pattern fpscontroller đã dùng cho WASD.
- **inputCapture/inputRelease**: pointer capture độc quyền cho drag/resize/marquee; tự
  `onCancel` khi `pointercancel`/blur (fix bug 14). Giữ nguyên hành vi drag hiện có.

**Alternatives rejected.** (a) Tách `input.js` riêng — desktop.js là module đóng, mọi state
(`windows`, `startOpen`, `ctxRoot`, `lockEl`…) là module-scope; tách file phải export
~40 biến nội bộ, phá đóng gói của 30 ADR trước. Service đặt **đầu desktop.js** (trước mọi
consumer, tránh TDZ như bài học ADR-30). (b) Dùng DOM capture-phase làm priority — chính là
kiến trúc hiện tại đang hỏng (bug 3): thứ tự đăng ký ≠ ngữ nghĩa ưu tiên. (c) Ép mọi phím
qua service kể cả phím nội bộ app (Notepad gõ chữ) — không cần và rủi ro; service chỉ sở hữu
**routing shortcut + focus/capture**, phím ký tự vẫn để DOM xử lý tự nhiên. (d) Bỏ fallback
Ctrl+Alt — browser thật nuốt Meta trong nhiều môi trường; giữ fallback nhưng **loại AltGr**
(`e.getModifierState('AltGraph')`) và cấm đăng ký trùng qua registry.

**Invariants.**
1. `inputDispatch` là cửa DUY NHẤT phân phối shortcut; 0 listener keydown toàn cục mới ngoài service.
2. Một thời điểm: đúng MỘT `focusOwner`; scope ưu tiên cao chặn scope thấp, không duplicate routing.
3. `focusedWinId` ⇔ `inputState.focusOwner` ⇔ `document.activeElement` luôn nhất quán khi owner là window.
4. Shortcut `system:true` xuyên textbox/app, nhưng KHÔNG xuyên lock screen.
5. `pressedKeys`/`modifierState` phải rỗng sau blur/visibilitychange/lock/power-off.
6. `inputCapture` độc quyền: capture thứ hai bị từ chối cho tới khi `inputRelease`.
7. UI không đổi: không thêm/bớt/di chuyển DOM, không đổi CSS, không đổi hành vi ngoài bug fix.

## Subsystem 31 — Input Service (ADR-31): **FROZEN** ✔
- Verify suite `tests/tests-verify-input.mjs`: **120/120 PASS, 0 pageerror** (2 lần chạy liên
  tiếp cùng kết quả). Bao phủ đủ 16 hạng mục yêu cầu: Win shortcuts (Win đơn/E/I/R/S/A/N/V/D/M/
  X/Tab/L/Arrow) · Ctrl (Ctrl+Esc, Ctrl+Shift+Esc) · Alt (Tab MRU, F4, Space) · Focus (theo
  launch, theo click titlebar, DOM⇔WM hợp nhất, không rò phím sang desktop) · Modal priority ·
  Context menu priority · Explorer (Home + folder thật) · Edge · Notepad · Calculator ·
  Terminal · Clipboard · Search · Start · Lock screen · Power · Regression.
- Cross-subsystem regression `tests/tests-regress-adr31.mjs`: **40/40 PASS, 0 pageerror** —
  S1 Desktop Shell · S2 Explorer/FS · S3 WM · S9/S10 Registry+Start · S11/S25 Task Manager+
  Process · S12/S24 Settings+Theme · S13 Terminal · S14 Notepad · S15 Calculator · S17 Edge ·
  S18/S30 NC+Clock · S19 Clipboard · S20 Recycle Bin · S22 Search · S23 Personalization ·
  S27 Network causal · S29 Power · phòng 3D (WASD hoạt động lại khi rời màn hình).
- **18 bug fix (đo được trước/sau)**: (1,2,3) Critical/High — shortcut xuyên lock screen /
  modal / context menu → scope chain cứng, scope cao chặn scope thấp; (4,18) Critical —
  desktop nuốt Ctrl+A/Delete/F2/type-select của cửa sổ đang focus vì WM focus và DOM focus là
  hai sự thật → `focusWin` hợp nhất cả hai (`.app-window` + `.app-body` nhận tabindex);
  (5) High — Explorer view Home/This PC return sớm trước dòng gắn handler → gắn focusable +
  handler nav cho MỌI view; (6) High — Start mở vẫn type-select icon nền; (7,8) High — app
  `stopPropagation` nuốt Alt+Tab/Win+V/Win+L trong textbox → cửa dispatch chung, cờ `system`;
  (9) Medium — Alt+Tab theo thứ tự TẠO cửa sổ → MRU stack thật (`mruTouch` tại focusWin);
  (10) Medium — switcher kẹt khi mất focus (keyup Alt thất lạc) → `inputReleaseAll` tại blur/
  visibilitychange; (11) Medium — dialog đóng bằng NÚT rò listener vĩnh viễn (4 dialog = +4)
  → gỡ ở mọi đường thoát, đo lại 6→6; (12) High — Esc khi cửa sổ đang focus ĐĂNG XUẤT cả
  phiên → `escapeOwned()` cho app.js hỏi trước; (13) Medium — F3/F4/F5/F10 debug 3D chạy đè
  lên Windows → guard `isUIOpen`; (14) Medium — kéo cửa sổ dính chuột khi mất `pointerup` →
  `inputCapture/inputRelease` + `onCancel` tại pointercancel/blur; (15) Low — phím 3D kẹt khi
  vào Windows → release tại `open()`/`close()`; (16) High — 13 shortcut Windows KHÔNG tồn tại
  → bảng registry (Win+E/I/R/S/A/N/D/M/X/Tab, Ctrl+Shift+Esc, Alt+Space, Shift+F10);
  (17) Medium — Ctrl+Alt đụng AltGr (gõ ký tự EU sẽ KHÓA MÁY) → loại `getModifierState('AltGraph')`.
- Kiến trúc: `inputState {focusOwner, captureOwner, keyboardLayout, pressedKeys, modifierState}`;
  API `inputGet/inputSet/inputSubscribe/inputDispatch/inputCapture/inputRelease/
  shortcutRegister/shortcutDispatch` (+ `inputRawKey` cho phím ngữ cảnh, `inputSetFocus`,
  `inputReleaseAll`). **MỘT** listener keydown toàn cục của shell thay 6 listener rời trong
  desktop.js. Priority: lock(60) > modal(50) > menu(40) > popup(35) > window(30) > desktop(20)
  > shell(10); `system:true` xuyên window/desktop/popup nhưng KHÔNG xuyên menu/modal/lock.
- 6 fix trong vòng verify (đều đo lại): (a) `normCombo` mất key với combo chỉ-modifier và
  hiểu sai `'Alt+ '` thành Alt trơn → mọi lần bấm Alt bật system menu, nuốt Alt+←/Alt+Tab;
  (b) trần xuyên phá của `system` phải dừng ở `popup` (ban đầu xuyên cả menu/modal);
  (c) focus phải trao cho `.app-body` (nơi app gắn onkeydown) chứ không phải khung cửa sổ —
  sự kiện bubble LÊN; (d) `renderAppBody` thay innerHTML làm rơi DOM focus → khôi phục sau
  re-render (trừ khi đang gõ trong ô nhập); (e) `renderSearch` focus qua `setTimeout(20ms)`
  đua với re-render mỗi ký tự → gõ "note" chỉ nhận "n", đổi sang focus đồng bộ;
  (f) scope đọc biến module trỏ tới node ĐÃ GỠ khỏi DOM → kẹt 'popup', desktop mất bàn phím
  vĩnh viễn → `live(el)` chỉ tin `isConnected`. Ngoài ra Win đơn phải kích hoạt ở **keyup**
  với "tap sạch" (Windows), nếu bắt ở keydown thì Win+E/Win+V vừa chạy lệnh vừa bật Start.
- Screenshot proof: `docs/input-adr31.png` — Notepad giữ focus với text đã gõ, **Clipboard mở
  bằng Win+V TỪ TRONG textbox** (system shortcut xuyên ô nhập), Explorer ở Documents phía sau,
  Start đóng: một service điều phối nhiều surface trong cùng khung hình.
- Known limits (không fake): (1) trình duyệt/OS nuốt một số tổ hợp Win thật (Win+L khóa máy
  thật, Win+D thu nhỏ trình duyệt) — giữ fallback Ctrl+Alt cho mọi shortcut Win, đã loại AltGr;
  (2) Alt+F4 phụ thuộc browser không nuốt F4; (3) Win+Tab dùng flyout Task View sẵn có, không
  phải timeline/virtual desktop đầy đủ (cần subsystem Virtual Desktop riêng); (4) `keyboardLayout`
  chỉ model cờ AltGr — không có bảng layout/IME thật (web không đọc được layout OS); (5) phím
  ký tự trong app vẫn do DOM xử lý tự nhiên (by design — service sở hữu routing shortcut +
  focus/capture, không sở hữu text entry); (6) `inputState` không persist (đúng bản chất input).
- OUT-OF-SCOPE (ghi nhận, KHÔNG sửa phiên này): Explorer view Home/This PC vẫn thiếu selection/
  rename/delete bằng bàn phím (handler đầy đủ chỉ gắn cho view có danh sách file — thuộc
  subsystem Explorer, ADR-7 frozen); Task View chưa có virtual desktop; Notification Center
  chưa tách khỏi calendar flyout (Win+N mở chung flyout — thuộc ADR-18 frozen).

## PRODUCTION AUDIT (2026-07-28, sau ADR-31) — 3 lifecycle race bug

**KHÔNG tạo ADR mới**: cả 3 root cause là lỗi IMPLEMENTATION (timer không huỷ được /
thiếu teardown), sửa được trong kiến trúc hiện tại. Không thêm feature, không refactor.

**Phase 0-1.** verify-input 120/120 · regress-adr31 40/40 · 0 pageerror — vẫn tiếp tục audit
theo pipeline (PASS không đồng nghĩa không còn bug).

**Phase 2 stress** (3 suite mới, lưu trong `tests/`): spam open/close 30× · spam taskbar 40× ·
spam icon dblclick 20× · 10 app đồng thời · Alt+Tab 12 vòng · spam phím 200× · spam drag 15× ·
spam resize 12× · spam context menu 25× · spam Start 30× · reload giữa drag · power cycle ×3 ·
sleep/wake ×3 · lock/unlock ×5 · network/theme toggle flood · clipboard flood 100 · notification
flood 40 · Edge 25 tab · Explorer 60 navigation · focus storm 200× · chaos 60 thao tác đan xen.
Kết quả bộ đếm: **0 listener leak, 0 DOM growth, 0 duplicate identity, 0 pageerror**
(keydown 6→6, pointermove/up 1→1, screenEl children 7→7 sau toàn bộ).

| # | Bug (production) | Runtime proof | Root cause | Severity |
|---|------------------|--------------|-----------|----------|
| A | Bấm minimize rồi bấm taskbar mở lại trong <180ms → **cửa sổ BIẾN MẤT vĩnh viễn**, taskbar vẫn báo "running"; mỗi click sau đó lật ngược trạng thái (flex/none/flex/none) | timeline đo được: `restore-clicked` lúc display=flex → `t+260ms` display=**none**; real-mouse 120ms tái hiện 100% | `minimizeWin` đặt `setTimeout(180ms)` KHÔNG giữ handle → không huỷ được. Thêm nữa taskbar state machine đọc `w.minimized` (vẫn false khi đang animate) và `focusedWinId` (đã null) → rơi vào nhánh `minimizeWin` no-op, nuốt click của user | **High** |
| B | Dialog/menu/flyout **sống sót qua power-off**; modal mồ côi của phiên đã chết chiếm bàn phím ở phiên boot mới → Ctrl+A trên desktop chết, Start không mở được | `dialog_survived_poweroff=1`, `inputScopeIsModal=true`, `desktop_ctrlA=0`, `start=false` sau boot | `destroyAllWindows()` chỉ xoá `.app-window`; và listener power chỉ chạy khi `windows.size` — không có cửa sổ nhưng còn dialog thì **bỏ qua hoàn toàn**. Dialog là scope ưu tiên cao (ADR-31) nên chiếm input | **High** |
| C | Đóng app rồi bấm mở lại ngay (trong 160ms animation) → **click bị nuốt**, không có cửa sổ nào mở | `after_relaunch_during_close: {wins:[], dom:0}` | Cửa sổ vẫn nằm trong `windows` Map suốt animation → `launch()` đi nhánh "đã mở" → `restoreWin` trên instance SẮP BỊ XOÁ | **Medium** |

**Fix tối thiểu (không mở rộng phạm vi).**
- (A) `minimizeWin` giữ `rec._minT`; `restoreWin` huỷ timer đang bay trước khi khôi phục;
  taskbar state machine coi `w._minT` (đang animate minimize) là **đã minimized ⇒ restore**.
- (B) `destroyAllWindows()` gọi `dialogCancels` (registry mới: mỗi dialog đăng ký hàm huỷ →
  **resolve promise** bằng giá trị an toàn = nút không-primary, gỡ raw-key handler) rồi xoá
  mọi surface; điều kiện power-off mở rộng: `windows.size || dialogCancels.size || có surface`.
  Không xoá DOM trần — làm vậy sẽ treo promise `await w11Dialog(...)` vĩnh viễn.
- (C) `closeWin` đánh dấu `rec._closing` + giữ `rec._closeT`; `launch()` gặp cửa sổ đang đóng
  thì **teardown ngay** (remove element + delete registry + procExit) rồi dựng instance mới;
  `restoreWin/minimizeWin/focusWin/focusTopWindow/altTabOrder` bỏ qua cửa sổ `_closing`.

**Phase 4 verify.** `tests-verify-audit-fixes.mjs` **31/31 PASS, 0 pageerror** (restore tại
+30/+60/+120/+170ms đều VISIBLE và khớp taskbar; relaunch tại +40/+80/+150ms đúng 1 cửa sổ;
dialog/menu/clipboard/quick-settings đều chết theo power-off; shell dùng được sau mọi chu kỳ).
Regression: verify-input **120/120**, regress-adr31 **40/40**, stress-lifecycle/race **0 suspect**.

**Đã điều tra và BÁC BỎ (không phải bug — chứng minh bằng đo lại):** toast stack (đúng cap 3),
`store.notifications` (đúng ring-buffer 6), NC history (đúng cap 20), clipboard history (cap ~25),
Edge đóng tab cuối = đóng cửa sổ (đúng Edge thật), drag/resize clamp (đúng 280×200, edge-snap
đúng), window không restore sau reload (**đúng ADR-26**: reload = reboot, chỉ geometry+maximized
persist — đã verify round-trip 230/119/700/480 + maximized=true).

**Bài học đo đạc (ghi vào tests/README.md):** đếm cửa sổ phải dùng `#winArea > .app-window` —
`.app-window` trần khớp cả bản CLONE trong taskbar hover-preview và Alt+Tab switcher (đã làm
suite báo "duplicate window" giả 3 lần); và luôn guard `__DK.isOpen()` trước khi đo hình học
(phiên đóng → `getBoundingClientRect()` = 0 → báo giả "resize dưới min", "window off-screen").

## SYSTEM-LEVEL PRODUCTION AUDIT (2026-07-29) — cross-subsystem

**KHÔNG ADR mới**: root cause là lỗi IMPLEMENTATION tại một seam (call-site bỏ sót
save-guard), sửa trong kiến trúc hiện tại. Không thêm feature/polish/architecture.

**Phạm vi.** Không test module đơn lẻ — ép các subsystem TRANH CHẤP tài nguyên dùng chung:
fs ↔ Explorer/Desktop/Recycle Bin/Search/Start-recent/Notepad/VS Code · clipboard ↔
Explorer/Notepad/Calc/Terminal · process ↔ WM/Task Manager · association ↔ Explorer/openEntry ·
theme ↔ mọi surface đang mở · network causal ↔ Edge/Terminal/tray · persistence layer ↔ tất cả.
4 suite mới: `tests-xaudit-coherence/races/leaks/identity.mjs`.

### Bug tìm được (1, có runtime proof)

| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| X1 | **Mất dữ liệu chưa lưu xuyên subsystem.** Đang sửa file trong Notepad (chưa lưu), mở file khác từ **Explorer / Start Recommended / taskbar jump list / Enter-to-open (file association)** → buffer bị ghi đè, **KHÔNG hỏi**, và không thể khôi phục | `unsaved_work_before="disk-0 <<UNSAVED USER WORK>>"` → sau khi mở từ Explorer: `{prompted:false, buffer:"disk-1"}`; `npSession.buf=null`, `fs.docA="disk-0"` ⇒ mất hẳn. Lặp lại y hệt qua Start Recommended | `npGuardDirty` (ADR-14) là **closure bên trong `renderNotepad`** → chỉ File>Open trong app gọi được. `npOpenExternal` — cửa mà MỌI subsystem khác dùng — ghi thẳng `notepadFile`/`npBuf`, bỏ qua guard | **High (mất dữ liệu)** |

**Fix tối thiểu.** Áp đúng contract dialog của ADR-14 (Save / Don't Save / Cancel) tại
`npOpenExternal`, dùng state **module-level** (`npIsDirty`/`npBuf`/`notepadFile`) nên KHÔNG
đụng closure `renderNotepad` đã freeze. Tách `npOpenExternalNow` = hành vi cũ nguyên vẹn;
buffer sạch → không hỏi (không đổi hành vi). Save ghi qua `store.set` + `clockNow()` đúng
pipeline fs. Untitled/readonly → giữ buffer, huỷ điều hướng (không mất chữ trong mọi nhánh).

**Verify.** `tests-verify-npguard.mjs` **25/25 PASS, 0 pageerror**: buffer sạch không hỏi ·
Cancel giữ nguyên chữ và KHÔNG đổi file · Don't Save chuyển file và không đụng đĩa · Save ghi
đúng nội dung rồi mới chuyển · guard hoạt động ở cả 4 đường ngoài (Explorer dblclick, Enter/
association, Start Recommended, jump list) · File>Open trong app vẫn hỏi (ADR-14 nguyên) ·
**hot-exit không đổi** (đóng cửa sổ KHÔNG hỏi, buffer bẩn phục hồi đúng) · không dialog mồ côi,
input scope sạch. Regression: input 120/120 · regress-adr31 40/40 · audit-fixes 31/31 ·
xaudit coherence/races/leaks/identity + stress lifecycle/race: **0 suspects**, 0 pageerror.

### Đã điều tra và BÁC BỎ (không phải bug — đo lại chứng minh)
fs↔Explorer↔Desktop live-refresh (đúng, kể cả rename) · Recycle Bin delete/restore + Search
loại trừ Trash (đúng) · clipboard chia sẻ: copy file vào history, **cut không vào** (đúng
ADR-19) · Task Manager ↔ WM ↔ proc (spawn/exit/End task đúng; PID không tái sử dụng) ·
association `.md`→VS Code (đúng) · Start Recommended tự loại file đã xoá (đúng) · theme dark
áp **live** lên cửa sổ đang mở + persist qua reload (đúng) · network causal ↔ Terminal ping
(đúng) · Explorer/Notepad singleton từ 4 nguồn điều hướng (đúng) · Recycle Bin restore vào
folder đã xoá → **báo lỗi rõ ràng**, không mất file (đúng) · Notepad hot-exit round-trip chính
xác từng ký tự · VS Code mở file ngoài = thêm TAB nên không mất buffer (đúng — chỉ Notepad
single-buffer mới có rủi ro) · **0 listener leak, 0 timer leak, 0 DOM growth** qua phiên dài 6
vòng (node count phẳng 365/365/365…).

### Persistence layer — ghi nhận, KHÔNG sửa
`uiSet`/`store.set` dùng debounce 400ms với MỘT timer dùng chung; ghi liên tục <400ms/lần sẽ
làm timer không bao giờ nổ (starvation). **Đã đo: không đường người dùng thật nào chạm tới** —
gõ nhanh 35ms/phím, kéo cửa sổ liên tục, Task Manager tick 1s, Edge download tick 150ms đều
flush bình thường (npSession/termHist/fs persist đúng). Chỉ tái hiện được bằng `setInterval`
100ms tổng hợp. Ghi nhận là giới hạn đã biết; sửa = đổi persistence engine dùng chung của mọi
subsystem → vượt phạm vi audit và vi phạm "không refactor khi chưa có lỗi production".

## DESTRUCTIVE / FAULT-INJECTION AUDIT (2026-07-29)

**KHÔNG ADR mới**: cả 2 root cause là lỗi IMPLEMENTATION (thiếu null-guard ở cửa đọc
state + vòng lặp subscriber không cách ly lỗi). Không thêm feature, không đổi kiến trúc.

**Phạm vi.** Giả định mọi subsystem CÓ THỂ hỏng: state persist bị hỏng (35 hình dạng),
storage fail (quota/readonly/private mode/IndexedDB chết hẳn), input dị dạng (tên file rỗng/
300 ký tự/NUL/emoji/`<script>`/path traversal), reentrancy (store.set trong subscriber),
timer race (power-off cắt ngang mọi animation), async interruption (đóng phiên khi promise
dialog đang treo), focus theft, và lan truyền lỗi giữa các subsystem.
Suite: `tests-verify-fault.mjs`, `tests-fault-corrupt-state.mjs`, `tests-fault-injection.mjs`,
`tests-fault-chain.mjs`.

### Bug tìm được (2, có runtime proof)

| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| F1 | **State persist hỏng làm CHẾT VĨNH VIỄN desktop.** Desktop không bao giờ mở lại được, qua MỌI lần reload — người dùng không có đường tự cứu | `boot#1/#2/#3` đều `TypeError` + `desktop_dom_state {icons:0, taskbarButtons:0}`. 4 điểm nổ: `settingsToggles=null` → `applySettingsToggles` (open); `deskIconPos=null` → icon grid (renderShell); `tbPinned=[null]` hoặc **id app đã bị gỡ/đổi tên** → `APPS[id].name` (renderShell); `ideState.tabs=[null]` → `ideIsUntitled(null).startsWith` (hydrate) | `uiGet(key, def)` chỉ trả `def` khi key **undefined** — giá trị `null` ĐÃ LƯU (crash giữa lúc ghi, profile lỗi, downgrade) đi thẳng vào call-site. Không có validate hình dạng ở cửa đọc | **Critical** |
| F2 | **Lỗi một subsystem kéo sập toàn hệ thống.** Một subscriber ném lỗi → mọi subscriber SAU nó bị bỏ qua, và chính `store.set` ném ra ngoài ⇒ 3D room (`syncVisuals`), phone, network ngừng phản ứng với mọi thay đổi state | `subscriber_isolation {before:1, thrower:1, after:0, setThrew:"Error"}`; chuỗi thật: `tbPinned` stale → `renderShell` ném → `setThrew=TypeError`, `roomSubscriberRan=false` | `store.set` chạy `subs.forEach(f => f())` **không guard** — không cách ly lỗi giữa các subsystem | **Critical** |

**Fix tối thiểu.**
- (F1) `uiGet`: coi `null` như "chưa có" → dùng default (null không bao giờ là giá trị ui hợp lệ;
  các call-site cố tình truyền `null` làm default giữ nguyên ngữ nghĩa). Thêm guard tại chỗ:
  `tbPinned` lọc `APPS[id]` tồn tại (+ chỉ nhận Array), `ideTabs` lọc `typeof === 'string'`,
  `ideOpen` phải là string, `applySettingsToggles` fallback 2 lớp, `ideIsUntitled` không ném
  trên input không phải string.
- (F2) `notifySubs()`: mỗi subscriber chạy trong `try/catch` riêng, log lỗi rồi tiếp tục —
  dùng cho cả `store.set` và `store.reset`.

**Verify.** `tests-verify-fault.mjs` **53/53 PASS, 0 pageerror**: 17 hình dạng state hỏng đều
boot + dùng được thật (launch app), 3 lần boot liên tiếp với state hỏng đều mở desktop (hết
brick), subscriber isolation (set + reset), stale pinned id không phá renderShell và state vẫn
lan tới subsystem khác, storage fail vẫn gõ/điều hướng được, tên file dị dạng không XSS và
không pageerror, terminal chịu được lệnh rác. `tests-fault-corrupt-state.mjs` **35/35 boot OK**.
Regression: input 120/120 · regress-adr31 40/40 · audit-fixes 31/31 · npguard 25/25 ·
xaudit coherence/races/identity + stress-race + fault-injection: **0 suspects**, 0 pageerror.

### Đã kiểm và KHÔNG phải bug
Storage write fail (quota) → app vẫn chạy, không pageerror · IndexedDB chết hoàn toàn (private
mode) → vẫn boot + mở desktop · reentrancy `store.set` lồng 4 tầng → không loop vô hạn, không
ném · power-off cắt ngang animation ở +30/90/150/200ms → 0 cửa sổ sót, shell dùng được ·
async interrupt (đóng phiên khi dialog promise treo) → shell sống · focus theft → cửa sổ mới
nhận phím đúng như Windows, không rơi chữ vào cửa sổ mất focus · 20 lần chuyển power/sleep liên
tiếp → shell dùng được, scope sạch · XSS qua tên file: **escape đúng**, không inject được.

### Bẫy đo đạc bổ sung
**Taskbar CÓ THỂ rỗng hợp lệ** khi mọi pin persist đều invalid (không còn gì hợp lệ để ghim) —
đó không phải "shell chết"; phải kiểm tra bằng desktop icon (luôn tồn tại) trước khi kết luận.

## CHAOS ENGINEERING AUDIT (2026-07-29)

**KHÔNG ADR mới**: root cause là lỗi IMPLEMENTATION (thứ tự ghi/nạp persistence), sửa gọn
trong `state.js`. Không thêm feature, không đổi kiến trúc.

**Phương pháp.** Chaos có SEED, replay được: random event interleaving · concurrent user
actions (op thứ hai không chờ op trước lắng) · timer delay/drop · storage latency + failure ·
rapid reload giữa thao tác · focus change · subsystem restart (power/sleep/lock/session).
Chỉ báo lỗi khi **vi phạm invariant** hoặc **mất/hỏng state** — không báo "hành vi lạ".
Invariant kiểm mỗi vòng: identity cửa sổ duy nhất · tối đa 1 cửa sổ focus · z-index không
trùng · taskbar ⇔ WM · filesystem toàn vẹn (children array, tên string, không trùng) ·
không cửa sổ kẹt class animation · không overlay mồ côi · input scope không kẹt · bàn phím
desktop còn sống (đo thật bằng Ctrl+A). Suite: `tests-chaos-interleaving.mjs`,
`tests-chaos-durability.mjs`.

### Bug tìm được (1, production-reachable, có runtime proof)

| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| K1 | **Ghi đè lúc khởi động XOÁ SẠCH cài đặt người dùng.** User unpin Calculator + đổi icon size sang Large → sau **2 lần reload bình thường**, cả hai tự quay về mặc định và Calculator xuất hiện lại trên taskbar | Log idb khi boot: đúng **một** `PUT ui {keys:1}` → blob 10 key còn `["audioState"]`; `KEYS_LOST=[deskIconPos, deskView, notifHistory, personalization2, qaPins, startPinned, tbPinned, userKey1, userKey2]`. Chaos durability: `tbPinned:null` ở 3/5 vòng | `loadPersisted()` là async, gọi ở CUỐI `app.js`; hydrate cấp module (`audioHydrateState`) chạy NGAY lúc import và gọi `uiSet('audioState',…)`. Timer 400ms nổ TRƯỚC khi IndexedDB trả dữ liệu ⇒ ghi `uiState` 1-key đè lên blob đầy đủ. Thêm nữa `loadPersisted` **thay** `uiState` nên còn nuốt cả write xảy ra trong lúc đang nạp | **High (mất dữ liệu người dùng)** |

**Fix tối thiểu (chỉ `state.js`).** (1) Cổng `uiLoaded`: mọi flush bị hoãn cho tới khi
`loadPersisted()` xong, sau đó ghi một lần nếu có thay đổi treo. (2) `loadPersisted` **MERGE**:
blob đã lưu làm nền, các key ghi trong lúc đang nạp được giữ (chúng mới hơn) thay vì thay
nguyên object. Đường storage-unavailable không đổi: không treo, state trong RAM vẫn hoạt động.

**Verify.** `tests-verify-persist-race.mjs` **20/20 PASS**: profile nhiều key sống qua cold
boot (0 key mất, PUT lúc boot không bao giờ thu nhỏ blob) · cài đặt người dùng thật còn nguyên
sau 2 lần reload liên tiếp · storage chậm (delay 1.2s riêng bước đọc `ui`) không mất key ·
write trong lúc đang nạp được giữ đồng thời với giá trị từ đĩa · không có IndexedDB thì shell
vẫn mở/chạy/không treo · filesystem vẫn bền. Regression: input 120/120 · regress-adr31 40/40 ·
audit-fixes 31/31 · npguard 25/25 · fault 53/53 · chaos seed 7/42/1001 **0 violations**,
chaos durability `tbPinned` persist đủ mọi vòng — 0 pageerror.

### Đã điều tra và BÁC BỎ (không phải bug)
`scope=true` khi Start/Search đang mở (đúng ADR-31 — chúng là popup sở hữu input; Escape vẫn
đóng được, bàn phím desktop vẫn sống) · Start còn mở sau sleep/wake (chỉ khác Windows về mặt
thẩm mỹ, hệ thống vẫn dùng được — không phải mất/hỏng state) · file + nội dung + npSession
sống qua mọi chuỗi tra tấn (power cycle/sleep/lock/session bounce/reload) · không trùng lặp
file, không hỏng hình dạng fs.

### Bẫy đo đạc bổ sung (đã trả giá trong phiên này)
- **Trình duyệt MỚI = IndexedDB RỖNG** → test persistence phải reload trong CÙNG context;
  `chromium.launch()` lần hai không thấy dữ liệu vừa ghi ⇒ "mất state" giả (đã làm P3/P4 fail oan).
- **Hook làm chậm IndexedDB phải giữ `req.result`**; ghi đè `onsuccess` sai cách khiến chính
  `idbGet` trả `undefined` ⇒ đổ lỗi nhầm cho sản phẩm.
- **Hook chaos phải đăng ký TRƯỚC script INIT**, nếu không `setTimeout` bị thay lại và chaos
  timer im lặng không chạy (`timersSeen=0` là dấu hiệu harness hỏng, không phải hệ thống ổn).

## ADR-32 — Undo / Redo Service (resolves DEP-2)

**Vì sao subsystem này là tiếp theo.** DEP-2 được ghi trong "DEFERRED CROSS-SUBSYSTEM
DEPENDENCIES" từ Desktop Shell Finalization: *"undoStack là hạ tầng dùng chung Desktop+Explorer
(một chiều, không redo stack). Thêm redo chỉ cho Desktop sẽ chẻ đôi hành vi giữa hai surface →
làm trong pass infrastructure chung."* Đây là mục roadmap tồn đọng duy nhất **thuần additive**:
DEP-1 (multi-instance WM) buộc đổi `windows: Map<appId>` ⇒ mở lại ADR-3/25/26 đã freeze (refactor,
không phải thêm mới); DEP-3 (menu accelerator) giá trị nhỏ hơn và đụng `buildMenu` dùng chung.

**Trạng thái trước (đo runtime).** Undo hoạt động (5 op type, 10 call-site `pushUndo`, Ctrl+Z ở
cả Desktop lẫn Explorer) nhưng: `doUndo()` **pop rồi vứt op đi** ⇒ không có redo. Ctrl+Y không
làm gì (`after_ctrl_y` == `after_ctrl_z`), không có mục "Redo" trong context menu bất kỳ surface nào.

**Decision.**
- **Giữ nguyên** `undoStack` + 10 call-site `pushUndo` (frozen). **Chỉ thêm** `redoStack` đối xứng.
- `doUndo()` ghi thông tin đủ để tái lập vào `op._redo` (delete: danh sách item đã phục hồi;
  paste/new: bản `structuredClone` của item bị gỡ; move: tên đã chuyển ngược; deskmove:
  `op._redoPositions` chụp vị trí SAU op) rồi đẩy op sang `redoStack`.
- `doRedo()` áp lại chiều thuận **trực tiếp trên fs qua cùng `store.set`**, không gọi lại
  `rbDelete`/`pasteClipboard` (chúng có dialog + side-effect clipboard/notification — redo im lặng
  là đúng ngữ nghĩa Windows). Redo Delete đưa item lại vào Recycle Bin đúng shape ADR-20
  (`rbId`/`origin`/`delTime` qua `clockNow()` — ADR-30).
- **Bất biến**: một hành động MỚI (`pushUndo`) xoá `redoStack` (chuẩn Windows/mọi editor).
  Cả hai stack cap `UNDO_CAP = 30`.
- **API**: `doUndo()` / `doRedo()` / `undoCanUndo()` / `undoCanRedo()` / `undoPeek()` /
  `redoPeek()` / `undoLabelOf(op)`.
- **Surface**: Ctrl+Y **và** Ctrl+Shift+Z (Windows chấp nhận cả hai) ở Desktop + Explorer;
  mục "Redo <Action>" trong ctx menu Desktop; **thêm** Undo/Redo vào ctx menu nền Explorer
  (Explorer thật có, trước đây thiếu hẳn).

**Alternatives rejected.** (a) Redo bằng cách gọi lại chính hàm gốc (`rbDelete`, `pasteClipboard`) —
sinh dialog xác nhận lần hai và đẩy thêm entry clipboard/notification, sai ngữ nghĩa redo.
(b) Chỉ thêm redo cho Desktop — đúng điều DEP-2 cấm (chẻ đôi hành vi hai surface).
(c) Persist undo/redo qua reload — Windows Explorer cũng không giữ; state phiên, không lưu.

**Invariants.**
1. `undoStack`/`redoStack` là hạ tầng DÙNG CHUNG — Desktop và Explorer không có stack riêng.
2. `pushUndo` (hành động mới) luôn xoá `redoStack`.
3. undo → redo → undo phải trở về đúng trạng thái ban đầu (đối xứng) với nội dung file nguyên vẹn.
4. Redo Delete đi qua đúng shape Recycle Bin của ADR-20, không bypass model.
5. Không đổi UI/behavior ngoài phần thêm mới; không đụng subsystem đã freeze.

**2 bug PRE-EXISTING phát hiện & sửa trong pass này** (chứng minh có mặt TRƯỚC ADR-32 bằng cách
revert code rồi chạy lại probe):
- **Undo Rename vô tác dụng ở CẢ Explorer lẫn Desktop.** `pushUndo({from: f.name})` chạy SAU
  `store.set` mà `f` là object LIVE trong store ⇒ `f.name` đã là tên MỚI ⇒ op ghi
  `{from:"r6-new.txt", to:"r6-new.txt"}` (đo được) ⇒ undo là no-op. Fix: chốt `prevName` trước khi
  mutate. Cũng đổi `Date.now()` → `clockNow()` cho đúng ADR-30.
- **Nhãn Undo sai**: chỉ map 3 type; `new`/`paste`/`deskmove` đều hiển thị "Undo Delete".
  Fix: `undoLabelOf()` dùng chung cho cả Undo lẫn Redo (đo: nay hiện "Undo New").

## Subsystem 32 — Undo / Redo Service (ADR-32): **FROZEN** ✔
- Verify suite `tests/tests-verify-undoredo.mjs`: **33/33 PASS, 0 pageerror**. Bao phủ đủ 5 op
  type × (undo→redo→undo): delete (Explorer + Desktop) · rename · new · copy/paste · move;
  cả hai phím tắt (Ctrl+Y, Ctrl+Shift+Z); nội dung file nguyên vẹn qua vòng lặp; stack
  invariants (hành động mới xoá redo; undo/redo quá stack là no-op vô hại); menu Desktop +
  Explorer đều có Undo/Redo với nhãn đúng hành động; click "Redo" trong menu chạy thật.
- Regression (chỉ suite bị ảnh hưởng): ADR-31 Input Service **120/120** (routing Ctrl+Z/Y/Shift+Z),
  cross-subsystem regression **40/40**, xaudit coherence **0 suspects** (fs ↔ Explorer ↔ Desktop ↔
  Recycle Bin ↔ Search), audit-fixes **31/31**, npguard **25/25** — tất cả 0 pageerror.
- Known limits (không fake): (1) undo/redo **không persist qua reload** (state phiên — Explorer
  thật cũng vậy); (2) redo áp trực tiếp lên fs, **không phát lại dialog/notification** của hành
  động gốc (đúng ngữ nghĩa redo, ghi rõ để không nhầm là thiếu); (3) undo/redo của Notepad/VS Code
  là undo **văn bản trong app** (execCommand/editor riêng), không nằm trong stack shell này —
  đúng như Windows tách biệt; (4) cap 30 op mỗi chiều.
- OUT-OF-SCOPE (không làm trong pass này): DEP-1 multi-instance WM · DEP-3 menu accelerator keys ·
  undo cho thao tác ngoài filesystem (đổi setting, theme, personalization) — Windows cũng không có.

## ADR-33 — Menu Engine: Accelerator Keys (resolves DEP-3)

**Vì sao subsystem này là tiếp theo.** Sau ADR-32 (DEP-2 resolved), roadmap còn đúng 2 mục
deferred: DEP-1 và DEP-3. DEP-1 (multi-instance WM) buộc đổi mô hình `windows: Map<appId, rec>`
— đo được **61 call-site** `windows.*` và là contract mà ADR-3/25/26 freeze dựa trên ⇒ refactor,
phải mở lại ADR đã đóng băng (ngoài phạm vi pipeline này). DEP-3 gói gọn trong **một hàm dùng
chung** `buildMenu`, thuần additive ⇒ chọn DEP-3.

**Trạng thái trước (đo runtime).** `buildMenu` keydown xử lý Escape/Arrow/Home/End/Enter nhưng
**không có nhánh ký tự**. Đo: mở context menu desktop, gõ "r" (Refresh) → `focusedRow=-1`,
menu đứng im; gõ "n" (New) → không mở submenu. Không có gạch chân accelerator ở bất kỳ menu nào.

**Decision.**
- Accelerator gắn **tại `buildMenu`** — engine dùng chung MỌI surface (desktop / explorer /
  taskbar jump list / Start / Notepad / VS Code) ⇒ một chỗ, mọi menu có ngay, không fork hành vi
  (đúng điều kiện DEP-3 đặt ra).
- **Ngữ nghĩa Windows (USER32)**: gõ một ký tự đơn (không kèm Ctrl/Alt/Meta) →
  (a) khớp **duy nhất một** item enabled ⇒ **kích hoạt** item đó (`.click()`, nên submenu parent
  sẽ MỞ submenu — đúng hành vi); (b) khớp **nhiều** item ⇒ chỉ **chuyển focus**, xoay vòng giữa
  các item khớp, không kích hoạt; (c) chỉ khớp item **disabled** ⇒ không làm gì.
- `menuAccelOf(label)` lấy ký tự đầu qua `textContent` (label có thể chứa HTML như
  `'<b …>Recent</b>'` — 5 chỗ trong codebase) ⇒ không regex trên chuỗi thô.
- Tái dùng `rows`/`setFocus`/`focus` sẵn có của engine; **không** thêm state mới, không đổi
  markup, không đổi CSS, không đụng ADR-31 (menu vẫn sở hữu bàn phím, Ctrl+Esc vẫn bị chặn).

**Alternatives rejected.** (a) Gạch chân chữ cái (`<u>`) như Win32 cổ điển — Win11 context menu
**không** hiển thị gạch chân mặc định; thêm vào là đổi UI, vi phạm "không đổi UI". (b) Khai báo
accelerator thủ công per-item (`accel: 'r'`) — phải sửa hàng trăm item ở mọi surface, và Windows
vốn suy ra từ chữ đầu. (c) Chỉ thêm cho menu desktop — đúng thứ DEP-3 cấm.

**Invariants.**
1. Accelerator sống trong `buildMenu` — mọi surface dùng chung, không surface nào có bản riêng.
2. Ký tự đơn KHÔNG kèm Ctrl/Alt/Meta mới tính là accelerator.
3. Item `disabled` không bao giờ được accelerator chọn hoặc kích hoạt.
4. Khớp duy nhất ⇒ kích hoạt; khớp nhiều ⇒ chỉ focus + xoay vòng.
5. Không đổi mô hình bàn phím sẵn có (Arrow/Home/End/Enter/Escape) và không phá quyền sở hữu
   input của menu theo ADR-31.

## Subsystem 33 — Menu Engine Accelerator Keys (ADR-33): **FROZEN** ✔
- Verify suite `tests/tests-verify-menuaccel.mjs`: **27/27 PASS, 0 pageerror**. Bao phủ:
  khớp duy nhất kích hoạt ("r" → Refresh, menu đóng) · item disabled bị bỏ qua · submenu parent
  MỞ submenu và giữ focus ở parent ("n" → 2 menu, focus "New") · accelerator hoạt động **bên
  trong submenu** (tạo được Text Document) · cùng engine trên Explorer + taskbar jump list +
  menu app (Notepad File) · nhánh ambiguity thật (File menu có 3 item chữ "S" → "s" chỉ FOCUS,
  không kích hoạt) · label HTML không phá suy luận ký tự · Ctrl+R KHÔNG kích hoạt accelerator ·
  Arrow/Enter/Escape/Ctrl+Esc giữ nguyên (ADR-31 intact).
- Regression (chỉ suite bị ảnh hưởng): ADR-31 Input Service **120/120**, ADR-32 Undo/Redo
  **33/33**, cross-subsystem regression **40/40** — tất cả 0 pageerror. Không regression.
- Known limits (không fake): (1) **không hiển thị gạch chân** chữ accelerator — Win11 context
  menu cũng không gạch chân mặc định (Alt-reveal của Win32 cổ điển ngoài phạm vi); (2) accelerator
  suy ra từ **ký tự đầu của label**, không có bảng khai báo per-item như resource file của Win32
  ⇒ với item cùng chữ đầu, thứ tự xoay vòng theo thứ tự trong menu; (3) không hỗ trợ accelerator
  đa ký tự (type-ahead nhiều chữ) — Windows menu cũng chỉ một ký tự.
- OUT-OF-SCOPE: DEP-1 multi-instance WM (còn lại duy nhất trong roadmap; cần mở lại ADR-3/25/26).

## ADR-34 — Virtual Desktop Service (Task View)

**Vì sao subsystem này là tiếp theo.** Roadmap DEP-* đã cạn (DEP-2 xong ở ADR-32, DEP-3 xong ở
ADR-33, DEP-1 vẫn chờ quyết định vì phải mở lại ADR-3/25/26). Quét toàn bộ codebase tìm subsystem
Windows CÒN THIẾU: Virtual Desktop là **subsystem có tên, đứng độc lập, lớn nhất** chưa tồn tại —
và chính ADR-31 (frozen) đã ghi nợ nó trong Known limits: *"Win+Tab dùng flyout Task View sẵn có,
không phải timeline/virtual desktop đầy đủ (**cần subsystem Virtual Desktop riêng**)"*. Tức ADR
frozen **cho phép** làm, không chặn. Các ứng viên còn lại nhỏ hơn hoặc là stub lẻ (Compress to ZIP,
Print, Notification Center tách flyout).

**Trạng thái trước (đo runtime, `probe-vdesk.mjs`).**

| Đo | Kết quả |
|---|---|
| Khái niệm virtual desktop trong DOM/API | **false** (0 phần tử `.vdesk*`) |
| Task View là surface toàn màn hình (Win11) | **false** — chỉ dựng `.w11ctx` (context menu) |
| Task View có thumbnail | **false** |
| Task View có "New desktop" | **false** |
| Win+Ctrl+→ chuyển desktop | **false** (visible 2 → 2) |

**Decision.**
- **Mô hình ADDITIVE — KHÔNG mở lại ADR-3.** `windows: Map<appId, rec>` GIỮ NGUYÊN; quan hệ
  window→desktop nằm ở **bảng phụ** `winDesk: Map<appId, deskIdx>`. Nhờ vậy: ADR-26 không đổi key
  `'winpos:'+id`, ADR-25 không đổi `procTable`, ADR-9 vẫn phân giải theo `appId`. DEP-1
  (multi-instance) **trực giao** — không bị chặn thêm, cũng không được giải quyết ở đây.
- **Source of truth**: `vdesks[]` (danh sách) + `vdeskCur` (chỉ số) + `winDesk` (quan hệ). Mọi
  surface (taskbar · Alt+Tab · snap assist · Win+D · Win+M · Task View) chỉ ĐỌC qua
  `vdeskOf()` / `vdeskOnCur()` — không surface nào giữ bản sao.
- **LUẬT HIỂN THỊ DUY NHẤT**: visible ⇔ `vdeskOnCur(id) && !minimized`. `vdeskSyncWin()` là cửa
  ghi `style.display` DUY NHẤT của service (minimize và virtual-desktop là hai lý do ẩn KHÁC nhau,
  không được đè nhau).
- **Task View = surface thật** (`.taskview`): lưới cửa sổ của desktop hiện hành + dải desktop ảo +
  "New desktop". Thumbnail = **CLONE DOM thật** (đúng pattern taskbar preview / Alt+Tab / snap
  assist — không fake ảnh chụp). Taskbar VẪN hiện (Win11: `inset:0 0 48px 0`).
- **Ngữ nghĩa Windows**: cửa sổ mới thuộc desktop đang xem · đóng desktop **KHÔNG đóng app**
  (cửa sổ dồn sang desktop bên trái) · desktop cuối cùng không đóng được · restore app ở desktop
  khác thì **chuyển sang desktop đó** · tạo desktop xong **chuyển sang ngay**.
- **Persist**: chỉ **tên desktop** (`uiSet('vdeskNames')`). Quan hệ window→desktop chết cùng
  session — đúng ADR-26 (reload = reboot, app không tự mở lại). Boot luôn về desktop đầu.
- ADR-31: `.taskview` khai báo là scope **popup** ⇒ sở hữu bàn phím, Esc đóng đúng một cấp, và
  bị dọn trong `destroyAllWindows()` như mọi overlay khác (đúng fix fault-injection đã frozen).

**Alternatives rejected.** (a) Đổi `windows` thành `Map<deskIdx, Map<appId,…>>` — phá ADR-3 và
61 call-site, không cần thiết vì quan hệ 1-1 biểu diễn được bằng bảng phụ. (b) Mỗi desktop một
`#winArea` riêng — nhân bản DOM, phá `zTop`/focus/`wsSave` dùng chung. (c) Giữ ctx-menu cũ và chỉ
thêm mục "New desktop" — đúng thứ mà "no fake behavior" cấm: Task View thật là surface, không phải
menu.

**Invariants.**
1. `windows` (ADR-3) là identity model DUY NHẤT; `winDesk` chỉ là quan hệ phụ, xoá cùng cửa sổ.
2. `vdeskSyncWin()` là cửa ghi `style.display` duy nhất của service; visible ⇔ cùng desktop && !minimized.
3. Đóng desktop KHÔNG BAO GIỜ đóng app.
4. Luôn tồn tại ≥ 1 desktop.
5. Mọi surface đọc trạng thái desktop qua `vdeskOf()`/`vdeskOnCur()`, không tự suy luận.
6. Chỉ tên desktop được persist; quan hệ window→desktop là state phiên.

**BUG PRE-EXISTING (ADR-31 `matchCombo`) — chứng minh TRƯỚC khi sửa.** `probe-metacombo.mjs` chạy
trên code **chưa** sửa: nhánh `combo.meta` bỏ qua `combo.ctrl`/`combo.alt`, nên mọi tổ hợp
`Win+Ctrl+*` khớp nhầm shortcut `Win+*`:

| Phím | Combo đăng ký | Kỳ vọng | Đo được |
|---|---|---|---|
| `Win+Ctrl+←` | chỉ có `Win+←` | no-op | **snap trái** `300px → 0px, w=626px` |
| `Win+Ctrl+D` | chỉ có `Win+D` | no-op | **show desktop**, visible `1 → 0` |

⇒ Không thể đăng ký bất kỳ shortcut virtual-desktop nào nếu không sửa. Fix: khi dùng phím Win
THẬT thì so khớp cả `ctrl`/`alt`; nhánh fallback `Ctrl+Alt` (thay phím Win, ADR-31) từ chối combo
đòi thêm ctrl/alt vì không biểu diễn được. Fallback riêng cho nhóm này: `Ctrl+Alt+Shift+*`.

## Subsystem 34 — Virtual Desktop Service (ADR-34): **FROZEN** ✔
- Verify suite `tests/tests-verify-vdesk.mjs`: **56/56 PASS, 0 pageerror**. Bao phủ 10 nhóm:
  (A) Task View là surface toàn màn hình thật, không phải ctx-menu, thumbnail là clone DOM, sở hữu
  input scope ADR-31, Win+Tab toggle 2 chiều; (B) tạo/chuyển desktop, cách ly cửa sổ, cửa sổ vẫn
  SỐNG trong DOM khi ẩn, taskbar bám desktop hiện hành, Win+Ctrl+D/←/→, no-op an toàn ở biên;
  (C) Alt+Tab và Win+D chỉ tác động desktop hiện hành (Alt+Tab đếm 2 chứ không phải 3 cửa sổ);
  (D) "Move to" desktop khác qua ctx menu trong Task View; (E) rename inline + đóng desktop;
  (F) đóng desktop KHÔNG giết app (3 cửa sổ còn nguyên), desktop cuối không đóng được (item `dis`);
  (G) regression của bug matchCombo: `Win+Ctrl+←` hết snap, `Win+←` VẪN snap; (H) persist tên qua
  reload (IDB), boot về desktop đầu, không cửa sổ nào sống lại (ADR-26); (I) power cycle: surface
  bị dọn, danh sách desktop còn; (J) `vdeskNames` hỏng kiểu → shell vẫn boot, fallback 1 desktop.
- Regression (chỉ suite bị ảnh hưởng): ADR-31 Input **120/120** · cross-subsystem **40/40** ·
  audit-fixes (lifecycle races) **31/31** · ADR-33 menu accel **27/27** · ADR-32 undo/redo **33/33** ·
  fault tolerance **53/53** · stress lifecycle **0 suspects, delta 0 listener/DOM** — tất cả 0 pageerror.
- **HAI lỗi HARNESS (không phải lỗi sản phẩm) — truy tới tận gốc, không đoán**:
  (1) `verify-input.clean()` viết trước khi Task View tồn tại nên **không dọn `.taskview`**; surface
  toàn màn hình sống sót và nuốt pointer của 4 test sau ⇒ 114/120. Thêm `.taskview` vào teardown →
  **120/120**. (2) Suite ADR-34 ban đầu dùng `.click()` để focus cửa sổ, nhưng `focusWin` gắn ở
  **`pointerdown`** ⇒ `focusedWinId` vẫn ở cửa sổ khác và `Win+←` snap nhầm cửa sổ đó. Đã đổi sang
  `PointerEvent('pointerdown')`. Ngoài ra 2 FAIL của audit-fixes/menuaccel là **flake do chạy song
  song**: chạy lại tuần tự 31/31 và 27/27 (xác nhận 2 lần).
- Screenshot proof: `docs/vdesk-adr34.png` — hai desktop đã đổi tên ("Work", "Research"), Terminal
  hiển thị bằng clone DOM thật, desktop đang chọn viền sáng, taskbar vẫn hiện đúng Win11.
- Known limits (không fake): (1) **quan hệ window→desktop không persist** qua reload — Windows thật
  có "Restart apps" nhưng ADR-26 đã chốt reload = reboot, không tự mở lại app; chỉ TÊN desktop sống.
  (2) Không kéo-thả cửa sổ giữa các desktop bằng chuột trong Task View (Windows có) — dùng ctx menu
  "Move to"; kéo-thả cần drag model riêng, không thuộc phạm vi service này. (3) Không có wallpaper
  riêng từng desktop (Win11 có) — thuộc ADR-23 Personalization đã frozen. (4) Không "Show windows
  from all desktops on the taskbar" toggle — Win11 default là OFF, đã theo default. (5) Không hiệu
  ứng trượt khi chuyển desktop (animation thuần thẩm mỹ, đề cấm thêm polish). (6) Tối đa 12 desktop.
  (7) `Win+Ctrl+*` bị một số trình duyệt/OS nuốt → có fallback `Ctrl+Alt+Shift+*`.
- OUT-OF-SCOPE: DEP-1 multi-instance WM (vẫn cần mở lại ADR-3/25/26 — service này **trực giao**,
  không giải quyết cũng không cản); virtual desktop cho phone.js / 3D room.

## ADR-35 — Archive (ZIP) Service

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Sau khi ADR-34 FROZEN, quét lại toàn
bộ codebase (TODO/FIXME/stub/placeholder/missing Windows behaviors). Kết quả còn lại:

| Ứng viên | Đánh giá | Kết luận |
|---|---|---|
| **Compress to ZIP / Extract All** | `disabled: true` stub, là **capability Explorer trung tâm** của Win11; fs ảo đã có đủ đường ghi (`store.set` + `withDir`), icon `zip` có sẵn, Undo có sẵn | **CHỌN** |
| Print… / Page setup… | Cần model máy in + print preview; `project.txt` ghi rõ *"Thêm máy in (ngoài scope MVP)"* | Bỏ |
| Notification Center tách khỏi calendar flyout | Là **refactor UI** của ADR-18 đã FROZEN, không thêm capability | Bỏ (cần supersede) |
| Sign out / Uninstall | ADR-29 đã chốt: máy single-user, sign-out vô nghĩa trong model phòng | Bỏ |
| Add to Favorites / Show more options | Trùng Quick access (đã có) / menu legacy Win10 | Bỏ |

⇒ ZIP là mục **giá trị cao nhất còn lại** và **thuần additive** (mở rộng kiến trúc hiện có, không
đụng ADR frozen nào) ⇒ theo quy tắc #4, tạo ADR và chạy tiếp Phase 0→5 luôn.

**Trạng thái trước (đo runtime, `probe-zip.mjs`).**

| Đo | Kết quả |
|---|---|
| Explorer ctx menu có "Compress to ZIP file" | true nhưng **`disabled: true`** (stub) |
| Có "Extract All" | **false** (không tồn tại) |
| File `.zip` nào trong fs | **`[]`** (không có) |
| Stub disabled còn lại trong menu file | `Add to Favorites`, `Compress to ZIP file`, `Show more options` |

**Phạm vi dự kiến (Phase 1 sẽ chốt).** Compress to ZIP (file/folder/multi-selection) · Extract All
(có dialog chọn đích như Windows) · Extract Here · mở `.zip` trong Explorer để xem nội dung ·
`.zip` là entry fs thật (`type:'file'`, có `zipEntries`) — không fake, không placeholder ·
tích hợp Undo (ADR-32) · file association + icon (ADR-21/ADR-9) · Properties hiện đúng size.

**Ràng buộc.** Không đụng ADR-2/6/7 (Explorer frozen) ngoài việc **thêm** item menu và handler;
không đổi schema fs (thêm field trên entry là additive, `fsMigrate` đã null-safe); nén là mô hình
**store-only** (không cài thư viện nén thật — sẽ ghi rõ ở Known limits, tính size theo nội dung
thật chứ không bịa số).

**Decision (chốt sau Phase 1).**
- **Archive là entry fs THẬT**, không phải overlay UI: `{ name:'x.zip', type:'file', zip:[{path,type,content}] }`.
  `zip` là field **THÊM** trên entry ⇒ không đổi schema, entry cũ thiếu field vẫn hợp lệ
  (`fsResolve`/`fsMigrate` vốn null-safe — đúng pattern migration ADR-26).
- **Một cửa ghi fs duy nhất**: mọi thao tác đi qua `store.set` + `withDir` (giống `newEntry`),
  nên Explorer/Desktop/Search/Recycle Bin tự đồng bộ, không cần đường refresh riêng.
- `zipFlatten` giữ **nguyên cây** (folder entry + file entry theo path tương đối);
  `zipExtractInto` dựng lại từng cấp. Round-trip nội dung **byte-identical** (đo được).
- **Đúng ngữ nghĩa Windows** (đối chiếu tài liệu Win11): nén một FOLDER thì archive chứa
  **chính folder đó**, và Extract All mặc định đích là thư mục **trùng tên archive** ⇒ kết quả
  thật là `Documents\proj\proj\…`. Đây KHÔNG phải bug — suite ban đầu kỳ vọng sai, đã sửa kỳ vọng.
- Mở `.zip` = **xem nội dung** (Compressed Folder, chỉ đọc), KHÔNG mở bằng Notepad.
- Type name khai báo tại **registry ADR-7 duy nhất** (`EXT_TYPE_NAMES.zip`), icon tại `ffile()`
  duy nhất — không hardcode rải rác. Size lấy qua `entrySizeOf()` dùng chung cho
  list/tiles/Properties (archive rỗng `content` nên nếu không có helper sẽ hiện sai 1 KB).
- Undo (ADR-32): Compress và Extract All đẩy op `new` ⇒ Ctrl+Z gỡ đúng thứ vừa tạo.

**Invariants.**
1. `.zip` là file thật trong fs; không có store phụ cho archive.
2. Mọi ghi archive/extract đi qua `store.set` + `withDir` — không đường tắt.
3. Nội dung nén là COPY THẬT của file nguồn; không sinh dữ liệu giả.
4. `entrySizeOf()` là cửa duy nhất tính size hiển thị cho entry (kể cả .zip).
5. Compress bị chặn ở nơi không ghi được (`fsWritable`) và ở Recycle Bin (menu bin riêng).
6. Mở `.zip` không bao giờ rơi vào Notepad.

## Subsystem 35 — Archive (ZIP) Service (ADR-35): **FROZEN** ✔
- Verify suite `tests/tests-verify-zip.mjs`: **35/35 PASS, 0 pageerror**. Bao phủ 8 nhóm:
  (A) Compress file: menu hết `disabled`, tạo `.zip` cùng thư mục, entry THẬT, nội dung
  **byte-identical**, nguồn nguyên vẹn, type name từ registry, size cột đúng; (B) nén lại không
  đè — đặt tên `(2)`; (C) mở `.zip` = dialog xem nội dung, **không** mở Notepad, có Extract All;
  (D) menu của `.zip` đổi thành Extract All/Extract Here và **không** còn Compress, Extract Here
  khôi phục đúng nội dung; (E) nén FOLDER giữ nguyên cây 4 path kể cả file lồng 2 cấp;
  (F) Extract All dựng lại cây tại đích người dùng chọn (đúng double-nest của Windows);
  (G) Ctrl+Z gỡ archive vừa nén (ADR-32); (H) Recycle Bin không có Compress, 0 pageerror.
- Regression (chỉ suite bị ảnh hưởng): ADR-32 Undo/Redo **33/33** · xaudit coherence
  (fs↔Explorer↔Desktop↔Bin↔Search) **0 suspects** · ADR-34 Virtual Desktop **56/56** ·
  Notepad save-guard cross-subsystem **25/25** — tất cả 0 pageerror. Không regression.
- **3 lỗi HARNESS (không phải lỗi sản phẩm) — truy tới tận gốc**: (1) kỳ vọng F3-F5 sai vì
  tưởng Extract All không lồng thư mục — đối chiếu tài liệu Win11 thì Windows lồng thật;
  (2) H1 đo nhầm menu vì Recycle Bin RỖNG nên `rowNames()` trả row còn sót của thư mục trước;
  (3) Cut/Copy/Rename/Delete nằm ở **icon row** của menu Win11, không phải `.ctx-item` ⇒ quét
  `/^Delete/` trên `.ctx-item` không thấy gì; đổi sang phím Del (cùng pipeline rbDelete ADR-20).
- Screenshot proof: `docs/zip-adr35.png` — `report.zip` trong Explorer (Type "Compressed (zipped)
  Folder", icon zip), dialog xem nội dung liệt kê đúng cây `report/`, `report/data`,
  `report/data/q3.csv`, `report/summary.txt`.
- Known limits (không fake): (1) **store-only, không có thuật toán nén thật** (DEFLATE) — size
  hiển thị là size nội dung thật, KHÔNG bịa tỉ lệ nén; web không có zlib sẵn và thêm thư viện nén
  nằm ngoài phạm vi "không thêm dependency"; (2) không đọc/ghi file .zip nhị phân của thế giới
  thật (fs là ảo); (3) không mật khẩu/mã hoá; (4) không kéo-thả file VÀO archive (Windows có) —
  archive là read-only sau khi tạo, phải Extract rồi nén lại; (5) Extract ghi đè file trùng tên
  mà không hỏi từng file (Windows có dialog "Replace or Skip"); (6) không "Send to > Compressed
  folder" trong menu legacy (`Show more options` vẫn là stub Win10 ngoài phạm vi).
- OUT-OF-SCOPE: Print/Page setup (cần model máy in — `project.txt` ghi rõ ngoài scope MVP);
  Notification Center tách flyout (refactor ADR-18 frozen); DEP-1 multi-instance WM.

## ADR-36 — Print Service (Microsoft Print to PDF)

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét lại sau khi ADR-35 FROZEN:

| Ứng viên còn lại | Đánh giá | Kết luận |
|---|---|---|
| **Print… / Page setup…** | 2 stub `disabled:true` trong Notepad; Win11 **luôn có** virtual printer "Microsoft Print to PDF" ⇒ in ra **file .pdf THẬT trong fs**, có deliverable đo được | **CHỌN** |
| Show more options (3 chỗ) | Menu **legacy Win10** — Win11 chỉ chuyển sang shell cũ, không có nội dung mới | Bỏ |
| Uninstall / Sign out | ADR-29 chốt máy single-user; gỡ app khỏi registry ADR-9 frozen là phá contract | Bỏ (cần supersede) |
| Add to Favorites | Trùng Quick access đã có (`qaPins`) | Bỏ |
| Explorer > Options | Folder Options là control panel legacy; setting đã nằm ở Settings (ADR-12) | Bỏ |
| New window (Notepad) | Chính là **DEP-1 multi-instance** — cần mở lại ADR-3/25/26 | Bỏ (chờ quyết định) |

**Đính chính chủ động.** Ở ADR-35 tôi loại Print với lý do *"cần model máy in, `project.txt` ghi
ngoài scope MVP"*. Đọc lại đúng nguyên văn seed: *"[ ] Thêm máy in (ngoài scope MVP)"* — nói về
**máy in vật lý trong phòng 3D**, không phải print pipeline của Windows. Win11 có sẵn printer ảo
**Microsoft Print to PDF** không cần phần cứng. Vậy đánh giá cũ SAI ở phạm vi; Print hợp lệ và
**không** đụng `project.txt`. Ghi lại để không tự mâu thuẫn giữa hai ADR.

**Trạng thái trước (đo runtime, `probe-print.mjs`).**

| Đo | Kết quả |
|---|---|
| Notepad File menu có "Print…" | true nhưng **`disabled:true`** (stub) |
| "Page setup…" | true nhưng **`disabled:true`** (stub) |
| `Ctrl+P` mở gì đó | **false** (không bind) |
| Khái niệm printer trong state | **`[]`** (không tồn tại) |
| File `.pdf` nào trong fs | **`[]`** |

**Phạm vi dự kiến (Phase 1 sẽ chốt).** Print dialog Win11 (chọn printer, số bản, khổ giấy,
hướng, phạm vi trang) · **Microsoft Print to PDF** ghi ra file `.pdf` THẬT trong fs (nội dung là
text đã phân trang — không bịa binary PDF) · Page setup (khổ/hướng/lề/header-footer) persist ·
print queue + notification khi xong (ADR-18) · `.pdf` mở được (association ADR-21) ·
consumer: Notepad trước, ghi rõ app nào chưa nối.

**Ràng buộc.** Thuần additive: không đụng ADR-14 (Notepad) ngoài việc **bật** 2 item menu sẵn có;
printer registry là bảng mới, không sửa APPS (ADR-9); ghi file qua đúng `store.set` + `withDir`
như ADR-35; không thêm dependency (không sinh PDF nhị phân thật — sẽ ghi rõ ở Known limits).

**Decision (chốt sau Phase 1).**
- **`prtPrint(job)` là CỬA IN DUY NHẤT.** App không tự render/phân trang/ghi file — chỉ nộp
  `{title, text, dir}`. Notepad là consumer đầu tiên; app sau chỉ cần gọi cùng hàm.
- **Printer registry** `PRINTERS` (Microsoft Print to PDF · Microsoft XPS Document Writer) là bảng
  MỚI, không đụng `APPS` (ADR-9 frozen) vì printer không phải application.
- **Deliverable là FILE THẬT** trong fs (`.pdf`/`.xps`), ghi qua `store.set` + `withDir` — cùng một
  đường ghi với ADR-35, nên Explorer/Search/Recycle Bin/Properties tự đồng bộ.
- **Phân trang tính THẬT**: `prtPaginate` word-wrap theo số cột của khổ giấy rồi cắt theo số dòng
  mỗi trang (A4 portrait = 48 dòng). Đo được 40→1, 60→2, 200→5 trang. Không hardcode.
- `prtGet/prtSet` persist `printSetup` (printer/size/orientation/copies/margin/header), validate
  từng field khi đọc — theo đúng pattern fault-tolerant của `tbPinned`/`vdeskNames`.
- **`w11Dialog` mở rộng ADDITIVE**: thêm tham số TUỲ CHỌN thứ hai `onMount(bodyEl)` và trả kèm
  `el` **chỉ khi** có `onMount` ⇒ mọi call-site cũ giữ nguyên kiểu trả về (đã regression 4 suite).
- Notification qua `store.notifications` — đúng producer duy nhất của ADR-18, KHÔNG chèn thẳng
  vào `ncHistory`. Undo qua `pushUndo({type:'new'})` của ADR-32. Type name/icon khai báo mỗi thứ
  một chỗ (`EXT_TYPE_NAMES`, `ffile`).

**Invariants.**
1. Mọi lệnh in đi qua `prtPrint()`; app không tự ghi file in.
2. Bản in là file thật trong fs, đặt tên không đè (dùng chung bộ `(2)` của ADR-35).
3. Số trang do `prtPaginate` tính từ nội dung + khổ giấy, không phải số bịa.
4. `printSetup` hỏng kiểu ⇒ fallback default, không làm chết shell.
5. Print đẩy notification qua `store.notifications` (producer ADR-18 duy nhất).
6. `w11Dialog` không có `onMount` phải trả về ĐÚNG kiểu cũ.

## Subsystem 36 — Print Service (ADR-36): **FROZEN** ✔
- Verify suite `tests/tests-verify-print.mjs`: **32/32 PASS, 0 pageerror**. Bao phủ 7 nhóm:
  (A) hai stub `disabled:true` nay là lệnh thật; (B) Print dialog: 2 printer, copies/orientation/
  paper, live page count, Escape huỷ mà KHÔNG in; (C) in ra **file .pdf thật** đúng tên tài liệu,
  chứa nội dung thật + header "Page 1 of N" + thông số giấy; (D) phân trang đo được 40→1, 60→2,
  200→5 và đơn điệu tăng; (E) Page setup đổi Legal/landscape → persist `uiSet` và **đổi output
  thật**, in lần hai không đè lần một; (F) tích hợp: type "PDF Document" trong Explorer từ registry
  ADR-7, notification ADR-18, **Ctrl+Z gỡ bản in** (ADR-32); (G) `printSetup` hỏng kiểu → shell vẫn
  boot, dialog vẫn chạy, fallback A4 portrait.
- Regression (chỉ suite bị ảnh hưởng bởi `w11Dialog`/Notepad/fs): Notepad save-guard **25/25** ·
  ADR-35 ZIP **35/35** · ADR-31 Input **120/120** · Fault tolerance **53/53** — 0 pageerror.
- **1 defect PRE-EXISTING, chứng minh rồi KHÔNG sửa (ngoài phạm vi subsystem này).** Suite ban đầu
  fail nhóm C vì sau khi một dialog đóng thì `Ctrl+P` "không làm gì". Truy tới gốc:
  phím tắt của Notepad chỉ chạy khi **TEXTAREA** giữ DOM focus; dialog đóng thì focus về
  `.app-body`. Chứng minh là PRE-EXISTING bằng cách **revert toàn bộ ADR-36** rồi đo `Ctrl+O`
  (ADR-14, không liên quan Print): body-focus ⇒ menu KHÔNG mở (false), textarea-focus ⇒ mở (true).
  Cùng một hành vi, cùng nguyên nhân ⇒ thuộc ADR-14/31, **không** phải regression của Print.
  Đã sửa HARNESS (focus textarea trước Ctrl+P), không sửa sản phẩm — đúng luật "không sửa việc
  không liên quan". Ghi nhận vào Known limits để pass Notepad/Input sau xử lý.
- Screenshot proof: `docs/print-adr36.png` — Print dialog trên Notepad 60 dòng, printer
  "Microsoft Print to PDF", live count "2 page(s) will be produced."
- Known limits (không fake): (1) **không sinh PDF nhị phân thật** (không có zlib/PDF writer, và
  đề cấm thêm dependency) — file là text đã phân trang, header ghi rõ `%PDF-1.7-sim`, KHÔNG giả
  vờ là PDF hợp lệ; (2) `copies` được ghi vào job/queue nhưng chỉ sinh MỘT file (máy in ảo thật
  cũng chỉ tạo 1 file bất kể số bản); (3) chưa có print-preview đồ hoạ và chưa chọn range trang
  (dialog có đủ printer/copies/orientation/paper); (4) print queue `prtQueue` có model + trạng thái
  nhưng CHƯA có UI cửa sổ queue (Windows có) — ghi nhận, không fake nút mở; (5) consumer hiện tại
  chỉ **Notepad**; Edge/Photos/VS Code chưa nối (mỗi app cần nguồn text riêng) — không bật menu
  giả ở các app đó; (6) không máy in vật lý/mạng — đúng `project.txt` "thêm máy in ngoài scope".
- OUT-OF-SCOPE: defect focus của Notepad shortcut (PRE-EXISTING, thuộc ADR-14/31);
  DEP-1 multi-instance WM; "Show more options" legacy Win10.

## ADR-37 — Printers & Scanners (Settings page + Print queue UI)

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét lại sau khi ADR-36 FROZEN:

| Ứng viên còn lại | Đánh giá | Kết luận |
|---|---|---|
| **Printers & scanners + print queue UI** | ADR-36 vừa dựng service THẬT (printer registry + `prtQueue` có state) nhưng **không có surface nào để xem/quản lý** — chính 2 Known limits tôi tự ghi. Win11 có `Settings > Bluetooth & devices > Printers & scanners` và cửa sổ hàng đợi khi double-click printer | **CHỌN** |
| Show more options (3 chỗ) | Menu legacy Win10, không có nội dung mới | Bỏ |
| Uninstall / Sign out | ADR-9/29 frozen: gỡ app khỏi registry & single-user model | Bỏ (cần supersede) |
| Add to Favorites | Trùng Quick access (`qaPins`) | Bỏ |
| Explorer > Options | Folder Options legacy; setting đã ở Settings (ADR-12) | Bỏ |
| New window (Notepad) | Chính là DEP-1 multi-instance | Bỏ (chờ quyết định) |
| Notepad shortcut cần textarea focus | Defect PRE-EXISTING đã chứng minh ở ADR-36 | Để pass Notepad/Input xử lý |

⇒ Ưu tiên **hoàn thiện thứ vừa xây** thay vì mở mặt trận mới: service không có surface thì người
dùng không chạm tới được. Thuần additive ⇒ tạo ADR và chạy Phase 0→5 luôn.

**Trạng thái trước (đo runtime, `probe-spooler.mjs`).**

| Đo | Kết quả |
|---|---|
| `SETTINGS_PAGES` hiện có | System · Sound · Network & internet · Personalization · Apps · Accounts · About (**7**) |
| Có trang "Printers & scanners" | **false** |
| Settings "Find a setting" tra "printer" | **NO RESULTS** |
| Có UI hàng đợi in | **false** |
| Start có mục Printers | **false** |

**Phạm vi dự kiến (Phase 1 sẽ chốt).** Thêm MỘT entry vào `SETTINGS_PAGES` (registry ADR-12 vốn
được thiết kế để đọc — thêm data, không sửa logic) + trang render danh sách printer từ `PRINTERS`
(ADR-36), đặt **Set as default**, xem **print queue** thật từ `prtQueue`, huỷ job, "Open print
queue" mở cửa sổ hàng đợi; Settings search tự tìm được nhờ `keywords`.

**Ràng buộc.** Không sửa logic Search/Settings đã frozen — chỉ thêm phần tử registry (đúng cách
ADR-12 mô tả: *"SETTINGS_PAGES = registry duy nhất … shell Search cùng đọc (thêm data, không sửa
logic Search)"*); printer state đọc/ghi qua service ADR-36, không tạo bản sao.

**Decision (chốt sau Phase 1).**
- **Thêm DATA, không sửa logic.** Đúng một entry `{id:'printers', …, keywords:[…]}` vào
  `SETTINGS_PAGES` ⇒ sidebar, keyboard nav, "Find a setting" và shell Search **tự** có, vì ADR-12
  đã thiết kế registry để đọc. Không đụng `searchSettingsPages`/`renderSettings` routing.
- **Trang printers KHÔNG giữ state riêng**: render từ `PRINTERS` + `prtDefault()` + `prtQueueGet()`
  của ADR-36. Một sự thật ⇒ đổi default trong Settings thì **Print dialog mở ra đúng printer đó**
  (đo được ở C4).
- **Default printer = chính `printSetup.printer`** (ADR-36), KHÔNG thêm key persist mới ⇒ không
  thể lệch giữa hai surface.
- `prtCancel(id)` chỉ đổi **trạng thái job**, KHÔNG xoá file đã sinh — đúng Windows (trang đã in
  không thu hồi được). `prtClearQueue()` dọn danh sách.
- Notification "Print" nhận action **"Open print queue"** qua bảng `NC_ACTIONS` phía NC (ADR-18
  cho phép: action routing nằm ở NC, không đụng producer).
- Toggle "Let Windows manage my default printer" hiển thị **disabled + ghi rõ Off** — không fake
  một công tắc không có hành vi.

**Invariants.**
1. `SETTINGS_PAGES` vẫn là registry DUY NHẤT của trang Settings; ADR-37 chỉ thêm phần tử.
2. Trang printers đọc 100% từ service ADR-36; không bản sao state.
3. Default printer chỉ tồn tại ở `printSetup.printer` — Settings và Print dialog cùng đọc.
4. Huỷ job không xoá file đã in.
5. Luôn có đúng một printer mặc định.

## Subsystem 37 — Printers & Scanners (ADR-37): **FROZEN** ✔
- Verify suite `tests/tests-verify-printers.mjs`: **33/33 PASS, 0 pageerror**. Bao phủ 7 nhóm:
  (A) entry vào registry hiện ở sidebar (7→8 trang, 7 trang cũ nguyên vẹn) và **Search tìm được**
  bằng cả từ khoá phụ ("printer", "spooler"); (B) trang liệt kê 2 printer từ service, đúng một
  Default, khớp `printSetup`, có empty-state hàng đợi; (C) Set as default đổi badge, persist, và
  **Print dialog mở đúng printer mới** rồi đổi lại được; (D) hàng đợi hiện job THẬT (tên tài liệu,
  printer, số trang, status done) và cộng dồn job thứ hai; (E) Cancel đổi đúng một job, job kia
  nguyên, mất nút Cancel, **không xoá file đã in**, Clear queue về empty-state; (F) notification
  "Print" có action "Open print queue"; (G) reload: trang + default sống, hàng đợi rỗng lại (state
  phiên như Windows), các trang Settings khác vẫn render.
- Regression (chỉ suite bị ảnh hưởng): ADR-36 Print **32/32** · ADR-31 Input **120/120** (Settings
  keyboard nav + NC flyout) · xaudit identity/registry coherence **0 suspects** — 0 pageerror.
- Screenshot proof: `docs/printers-adr37.png` — trang Printers & scanners với 2 printer, badge
  Default, và Print queue chứa job "Untitled · Microsoft Print to PDF · 1 page · Done".
- Known limits (không fake): (1) không thêm/gỡ printer ("Add device" là phần cứng — không có);
  (2) không scanner thật (tên trang theo Windows nhưng máy quét ngoài phạm vi, không dựng UI giả);
  (3) job không có tiến trình từng-trang (in xong ngay — printer ảo thật cũng gần như tức thời);
  (4) hàng đợi không persist qua reload (Windows spooler có, nhưng ADR-26 chốt reload = reboot);
  (5) chưa có cửa sổ queue riêng dạng app — queue nằm trong Settings (Win11 cũng mở panel này);
  (6) "Let Windows manage my default printer" disabled có chủ đích.
- OUT-OF-SCOPE: defect focus Notepad shortcut (PRE-EXISTING, ADR-14/31); DEP-1 multi-instance WM.

## ADR-38 — Notepad keyboard ownership (window-level shortcuts)

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét lại sau khi ADR-37 FROZEN:

| Ứng viên còn lại | Đánh giá | Kết luận |
|---|---|---|
| **Notepad mất phím tắt khi focus ở `.app-body`** | Defect THẬT, đã đo, phát hiện trong ADR-36 và ghi nợ đúng theo luật "không sửa việc không liên quan". Người dùng gặp mỗi khi đóng một dialog rồi bấm Ctrl+S/Ctrl+P/Ctrl+O | **CHỌN** |
| Show more options / Add to Favorites / Options | Menu legacy Win10 hoặc trùng tính năng đã có | Bỏ |
| Uninstall / Sign out | ADR-9/29 frozen (registry app · single-user) | Bỏ (cần supersede) |
| New window (Notepad) | Chính là DEP-1 multi-instance | Bỏ (chờ quyết định) |

⇒ Ưu tiên **defect đã chứng minh** hơn tính năng mới: đây là lỗi người dùng chạm phải, và là món
nợ kỹ thuật do chính pass trước ghi ra. Sửa được **trong kiến trúc hiện tại** (không mở lại ADR).

**Trạng thái trước (đo runtime, `probe-appkeys.mjs`).**

| App | Phím | Focus ở `.app-body` | Focus ở control trong app |
|---|---|---|---|
| **Notepad** | `Ctrl+O` | **false — chết im lặng** | true |
| Calculator | `7` | true | true |

**Root cause (đo được).** `focusWin()` (ADR-31) đặt DOM focus vào `.app-body` của cửa sổ — đúng
thiết kế. Nhưng Notepad gắn toàn bộ phím tắt vào **`ta.onkeydown`** (textarea) thay vì mức cửa sổ,
trong khi Explorer gắn vào `el.onkeydown` (đúng). Hệ quả: click title bar, đóng dialog/menu, hay
vừa `focusWin` xong ⇒ `Ctrl+S`/`Ctrl+O`/`Ctrl+P`/`Ctrl+F` **không chạy**, không báo lỗi.
Calculator không dính vì gắn ở `root`.

**Phạm vi dự kiến (Phase 1 sẽ chốt).** Nâng phím tắt của Notepad lên **mức cửa sổ** theo đúng
pattern Explorer đã dùng (`el.tabIndex` + `el.onkeydown`), giữ nguyên `ta.onkeydown` cho phần
thuộc về ô nhập (gõ chữ, Tab, clipboard trên selection). Không đổi UI, không thêm tính năng.

**Ràng buộc.** ADR-14 (Notepad) và ADR-31 (Input) đều FROZEN — đây là sửa **implementation**, đúng
tiền lệ "PRODUCTION AUDIT (3 lifecycle race)" đã ghi trong tài liệu này: *"KHÔNG tạo ADR mới nếu
root cause là lỗi implementation"*. Ở đây vẫn mở ADR-38 vì nó thiết lập **contract quyền sở hữu
bàn phím ở mức app** để các app sau tuân theo, nhưng KHÔNG sửa contract của ADR-31.

**Decision (chốt sau Phase 1).**
- **Tách hai lớp phím** trong Notepad: `npCommandKeys(e)` = LỆNH của app (Ctrl+S/Shift+S/O/N/P/F/H/G,
  F3, Esc đóng find, Ctrl+±/0) gắn ở **mức cửa sổ** (`el.tabIndex=0` + `el.onkeydown`, đúng pattern
  Explorer ADR-7 đã dùng); `ta.onkeydown` chỉ giữ việc **thuộc về caret/selection**
  (Ctrl+C/Ctrl+X trên vùng chọn, F5 chèn timestamp) rồi vẫn gọi lại `npCommandKeys` để phím tắt
  hoạt động khi đang gõ.
- `el.onkeydown` bỏ qua khi `isTextEntry(e.target) && target !== ta` ⇒ ô nhập của find-bar tự xử
  lý phím của nó, không bị cửa sổ cướp.
- Giữ nguyên `e.stopPropagation()` ⇒ ADR-31 không đổi: cửa sổ vẫn sở hữu bàn phím, desktop không
  nhận phím rơi, system shortcut (Win+E) vẫn xuyên qua.
- Không đổi UI, không thêm phím mới, không đụng `focusWin()` (ADR-31 frozen) — sửa **phía app**,
  đúng chỗ sai.

**Invariants.**
1. Lệnh của app phải chạy ở **mức cửa sổ**, không phụ thuộc control nào đang focus.
2. Phím thuộc caret/selection ở lại textarea.
3. Ô nhập lồng trong app (find bar) giữ quyền với phím của nó.
4. Không đổi contract ADR-31 (window scope, stopPropagation, system pierce).

## Subsystem 38 — Notepad keyboard ownership (ADR-38): **FROZEN** ✔
- Verify suite `tests/tests-verify-npkeys.mjs`: **23/23 PASS, 0 pageerror**. Bao phủ:
  (A) chính defect: Ctrl+O chạy khi focus ở `.app-body` VÀ ở textarea; buffer sạch thì mở đúng
  file menu (buffer bẩn thì hiện guard "save changes?" — đúng ADR-14); (B) **5 phím tắt × 2 trạng
  thái focus** (Ctrl+F/H/G/P/S) đều chạy; (C) Ctrl+= / Ctrl+- / Ctrl+0 zoom từ body focus;
  (D) không cướp text entry: gõ chữ vẫn vào textarea, chữ thường không bị nuốt thành shortcut,
  F5 vẫn chèn timestamp tại caret, Ctrl+C trên vùng chọn vẫn đẩy vào Clipboard Service (ADR-19);
  (E) ADR-31 nguyên vẹn: Ctrl+A của desktop KHÔNG chạy khi Notepad giữ bàn phím, Win+E vẫn xuyên.
- Regression (chỉ suite bị ảnh hưởng): Notepad save-guard **25/25** · ADR-31 Input **120/120** ·
  ADR-36 Print **32/32** · ADR-32 Undo/Redo **33/33** — tất cả 0 pageerror.
- **Bằng chứng before/after (cùng probe `probe-appkeys.mjs`)**: trước sửa
  `notepad Ctrl+O (body focus) = false`, sau sửa `= true`; Calculator `= true` ở cả hai lần
  (không dính vì vốn gắn ở `root`) ⇒ chứng minh sửa đúng chỗ, không đụng app khác.
- **2 lỗi HARNESS trong chính suite này (tự bắt, sửa suite chứ không sửa sản phẩm)**:
  (1) A1/A2 kỳ vọng `.w11ctx` nhưng buffer đang bẩn nên Notepad ĐÚNG khi hiện dialog guard trước
  — đã nới assertion + thêm A3 chạy trên buffer sạch; (2) D4 đọc sai tên field clipboard
  (`text/preview`) trong khi entry thật là `{label,data}`.
- Known limits (không fake): (1) chỉ sửa **Notepad** — app khác đã đo và KHÔNG dính
  (Calculator gắn ở `root`; Terminal/Edge/VS Code/Task Manager có ô nhập riêng luôn giữ focus);
  (2) chưa có kiểm tra tự động toàn hệ "mọi app phải gắn phím ở mức cửa sổ" — sẽ là audit riêng
  nếu thêm app mới; (3) không thêm phím tắt mới cho Notepad (Ctrl+Shift+N vẫn là DEP-1).
- OUT-OF-SCOPE: DEP-1 multi-instance WM; "Show more options" legacy.

## ADR-39 — Explorer View options: Hidden items & File name extensions

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét lại sau ADR-38: các
`disabled:true` còn lại đều là legacy Win10 ("Show more options", "Options" = Folder Options),
trùng tính năng đã có ("Add to Favorites" ↔ Quick access), hoặc bị ADR frozen chặn
(Uninstall/Sign out — ADR-9/29) hoặc chính là DEP-1 ("New window"). Đổi hướng: quét **hành vi
Windows còn thiếu** thay vì nhãn stub. Kết quả: `View > Show` chỉ có Preview/Details pane —
thiếu **hai toggle cốt lõi mà mọi bản Windows đều có**: `Hidden items` và `File name extensions`.
Đây là capability thật, người dùng dùng thường xuyên, và thuần additive.

**Trạng thái trước (đo runtime, `probe-viewopts.mjs`).**

| Đo | Kết quả |
|---|---|
| `View` menu | Large icons \| Medium icons \| Tiles \| Details \| Show |
| `View > Show` | Preview pane \| Details pane |
| Có "Hidden items" | **false** |
| Có "File name extensions" | **false** |
| Entry gắn cờ `hidden` trong fs | **`[]`** (chưa tồn tại khái niệm) |
| Tên file hiển thị | luôn kèm đuôi (`notes.txt`) — không tắt được |

**Decision.**
- Hai toggle vào đúng `View > Show` (submenu sẵn có), persist qua `uiSet` như `filesView`/`expPane`.
- **`hidden` là thuộc tính THẬT của entry fs** (field additive, entry cũ không có = không ẩn),
  đúng pattern `zip` của ADR-35. Filter áp ở **một chỗ** trong đường dựng danh sách Explorer.
- File `sys` (msedge.exe… — ADR-2) vốn đã bị loại khỏi danh sách; ADR-39 KHÔNG đổi hành vi đó.
- Ẩn đuôi = **chỉ đổi hiển thị**; `f.name` trong store GIỮ NGUYÊN đuôi ⇒ rename/search/association
  (ADR-7/21/22) không bị ảnh hưởng. Rename khi đang ẩn đuôi phải **giữ lại đuôi cũ** (Windows).
- Properties/Recycle Bin/Search hiển thị tên đầy đủ (Windows cũng vậy) — không lan filter ra ngoài.

**Invariants.**
1. `hidden` chỉ ảnh hưởng HIỂN THỊ danh sách Explorer, không ảnh hưởng fs thật.
2. Ẩn đuôi không bao giờ đổi `f.name` trong store.
3. Rename khi ẩn đuôi giữ nguyên đuôi gốc.
4. Hai toggle persist và đọc từ MỘT nguồn (`uiGet`), mọi surface Explorer dùng chung.

## Subsystem 39 — Explorer View options (ADR-39): **FROZEN** ✔
- Verify suite `tests/tests-verify-viewopts.mjs`: **22/22 PASS, 0 pageerror**. Bao phủ 5 nhóm:
  (A) `View > Show` có đủ 2 toggle mới, 2 toggle pane cũ nguyên vẹn; (B) Hidden items: `desktop.ini`
  và dot-file `.env` ẩn mặc định, bật lên hiện đủ, file thường không đổi, menu tick đúng trạng thái;
  (C) File name extensions: tắt thì list hiện `notes` nhưng **store vẫn `notes.txt`** (display-only),
  dot-file không bị cắt sai; (D) **rename khi ẩn đuôi**: ô nhập hiện `notes`, gõ `renamed-notes` →
  store thành `renamed-notes.txt`, KHÔNG sinh file mất đuôi; (E) cả hai setting sống qua reload,
  bật/tắt lại round-trip đúng, Properties vẫn báo tên đầy đủ.
- Regression (chỉ suite bị ảnh hưởng): xaudit coherence (fs↔Explorer↔Desktop↔Bin↔Search)
  **0 suspects** · ADR-32 Undo/Redo **33/33** (đường rename) · ADR-35 ZIP **35/35** (đọc row
  Explorer) · ADR-33 Menu accelerator **27/27** (submenu View đổi) — tất cả 0 pageerror.
- **2 lỗi HARNESS tự bắt (sửa suite, không sửa sản phẩm)**: (1) B7 dò tick bằng `.check`/ký tự `✓`
  trong khi engine render tick bằng **SVG `fi('check')` trong `.ctx-ico`** (desktop.js:5062) — đã
  so khớp đúng path lấy TỪ `fluent.js` thay vì đoán; (2) E1 kỳ vọng thấy `desktop.ini` trong khi
  toggle đuôi đang TẮT nên hiển thị đúng là `desktop` — assertion sai, không phải sản phẩm sai.
- Screenshot proof: `docs/viewopts-adr39.png` — `View > Show` với **Hidden items** và
  **File name extensions** đều tick, `desktop.ini` hiện trong danh sách (3 items).
- Known limits (không fake): (1) `hidden` suy từ **thuộc tính `f.hidden` + quy ước shell**
  (`desktop.ini`/`Thumbs.db`/`ntuser.dat`/tên bắt đầu bằng `.`) — không có bảng attribute NTFS
  thật, và KHÔNG sửa `state.js` (frozen) để seed cờ giả; (2) chưa có "Hidden items" cho **Desktop**
  (Desktop Shell ADR-1 frozen — chỉ Explorer); (3) không có checkbox "Hide protected operating
  system files" (Folder Options legacy); (4) file `sys` (msedge.exe…) vẫn luôn ẩn theo ADR-2, không
  đổi hành vi; (5) ẩn đuôi không áp cho Search results / Properties / Recycle Bin — Windows cũng
  hiện tên đầy đủ ở các surface đó.
- OUT-OF-SCOPE: Folder Options dialog ("Options" vẫn disabled — legacy Win10); DEP-1 multi-instance.

## ADR-40 — Explorer Tabs (Win11 22H2)

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét lại sau ADR-39: stub còn lại đều
legacy/bị ADR frozen chặn. Chuyển sang so sánh **tính năng Windows 11 thật vs hệ hiện có**: Edge,
Terminal, VS Code đều đã có tab; **Explorer thì không** — trong khi tab Explorer là tính năng
*flagship* của Win11 22H2 và là thứ người dùng thấy ngay. Đây là capability lớn nhất còn thiếu.

**Trạng thái trước (đo runtime, `probe-exptabs.mjs`).**

| Đo | Kết quả |
|---|---|
| Explorer có tab strip | **false** |
| `Ctrl+T` tạo tab | **0 tab** |
| Ctx menu folder có "Open in new tab" | **false** |
| Edge/Terminal/VS Code có tab | true (đã có sẵn) |

**Decision.**
- **Tab = danh sách đường dẫn + chỉ số active**, KHÔNG phải nhiều cửa sổ ⇒ **không đụng DEP-1**
  (WM vẫn `Map<appId>`; đây là state trong app, đúng như Edge/Terminal đã làm).
- `expTabs: [{dir, back[], fwd[]}]` — mỗi tab mang **lịch sử điều hướng riêng** (Windows: Back/Fwd
  theo từng tab). `filesDir`/`navBack`/`navFwd` hiện có trở thành **view của tab active** (sync hai
  chiều tại một chỗ) ⇒ mọi code Explorer cũ chạy nguyên, không phải refactor.
- Tab strip chỉ hiện khi **≥2 tab** (đúng Win11: một tab thì ẩn thanh).
- Bàn phím Windows: `Ctrl+T` tab mới · `Ctrl+W` đóng tab (tab cuối → đóng cửa sổ) ·
  `Ctrl+Tab`/`Ctrl+Shift+Tab` xoay vòng · `Ctrl+1..8` nhảy tab.
- Ctx menu folder + sidebar: **"Open in new tab"**.
- Persist qua `uiSet('expTabs')` như mọi state Explorer khác (ADR-26: reload = reboot nên chỉ
  khôi phục khi mở lại app trong cùng phiên — giữ đúng semantics `filesDir` đang có).

**Invariants.**
1. Tabs là state TRONG app Explorer; WM/ADR-3 không đổi (không phải multi-window).
2. `filesDir`/`navBack`/`navFwd` luôn phản chiếu tab active — một cửa đồng bộ duy nhất.
3. Mỗi tab giữ lịch sử Back/Fwd riêng.
4. Đóng tab cuối cùng = đóng cửa sổ Explorer (đúng Windows).
5. Thanh tab ẩn khi chỉ có 1 tab.

## Subsystem 40 — Explorer Tabs (ADR-40): **FROZEN** ✔
- Verify suite `tests/tests-verify-exptabs.mjs`: **30/30 PASS, 0 pageerror**. Bao phủ 7 nhóm:
  (A) một tab ⇒ KHÔNG hiện thanh (đúng Win11), Explorer vẫn đúng 1 cửa sổ; (B) `Ctrl+T` tạo tab,
  tab mới active, **vẫn chỉ MỘT cửa sổ** ⇒ DEP-1 không bị đụng; (C) mỗi tab điều hướng độc lập,
  `Ctrl+1`/`Ctrl+2` đổi tab và breadcrumb đi theo, **back-stack riêng từng tab** (đo trong state
  persist: tab 2 có `back:["Home"]`, tab 1 rỗng); (D) `Ctrl+Tab`/`Ctrl+Shift+Tab` xoay vòng 2 chiều;
  (E) menu chuột phải folder có **"Open in new tab"** và mở thật; (F) `Ctrl+W` đóng tab, thanh ẩn
  lại khi còn 1 tab, **`Ctrl+W` ở tab cuối đóng CỬA SỔ** (đúng Windows); (G) tab + tab active sống
  qua reload, `expTabs` hỏng kiểu ⇒ Explorer vẫn mở, fallback 1 tab.
- Regression (chỉ suite bị ảnh hưởng): xaudit coherence **0 suspects** · ADR-39 View options
  **22/22** · ADR-32 Undo/Redo **33/33** · ADR-35 ZIP **35/35** · ADR-31 Input **120/120** —
  tất cả 0 pageerror.
- **1 bug THẬT tự bắt trong lúc implement (đo, không đoán)**: `Ctrl+1` im lặng không chạy.
  Truy tới gốc: `renderFiles` gắn **`el.onkeydown` HAI lần** — bản rút gọn cho mọi view (dòng
  ~6852) rồi bản đầy đủ cho view có danh sách file (~7247) **ghi đè** lên. Nhánh tab đặt ở bản đầu
  bị mất. Chứng minh bằng trace: sự kiện tới `.app-body` với `defaultPrevented=false`, click tab
  thì đổi được `active` còn phím thì không. Fix: tách `expTabKeys(e)` dùng chung, gọi ở **cả hai**
  handler. (Ghi nhận: đây là bẫy sẵn có của Explorer — mọi phím thêm sau này phải vào cả hai.)
- **1 lỗi HARNESS tự bắt**: F1 đếm phần tử `.exp-tab` trong DOM, nhưng thanh **ẩn khi còn 1 tab**
  nên `2 → 1` hiện ra thành `2 → 0`. Đã đổi sang đo model persist (nguồn sự thật).
- Screenshot proof: `docs/exptabs-adr40.png` — 3 tab (Documents · **Pictures** active · Downloads),
  nút `+`, nút đóng trên tab active, nội dung đúng tab đang chọn.
- Known limits (không fake): (1) **không kéo-thả sắp xếp tab** và không kéo tab ra thành cửa sổ
  riêng (Win11 có — tách cửa sổ chính là DEP-1 multi-instance, ngoài phạm vi); (2) không kéo file
  thả lên tab để move/copy; (3) không "Duplicate tab" (Win11 có; chưa thêm để giữ pass tối thiểu);
  (4) `Ctrl+9` (tab cuối) chưa có — chỉ `Ctrl+1..8`; (5) tab chỉ có ở Explorer, các app khác giữ
  nguyên mô hình tab riêng của chúng (Edge/Terminal/VS Code đã có sẵn).
- OUT-OF-SCOPE: DEP-1 multi-instance WM (tab KHÔNG giải quyết và cũng không cản); Folder Options.

## ADR-41 — Desktop keyboard parity (Alt+Enter, Ctrl+Shift+N)

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét runtime lần này KHÔNG dựa vào
grep nhãn stub nữa mà **đo hành vi thật**. Kết quả loại bỏ được 3 nghi ngờ sai và tìm ra 2 lỗ hổng
thật:

| Nghi ngờ | Đo được | Kết luận |
|---|---|---|
| Kéo cửa sổ sang mép TRÁI không snap | **Snap ĐÚNG** (713px = đúng nửa 1425px) — probe trước sai vì `screenEl` lệch 7px so với trang | Không phải bug (harness) |
| Alt+Enter trong Explorer hỏng | **Chạy đúng** — probe trước bấm Escape làm mất selection | Không phải bug (harness) |
| Desktop F2 rename hỏng | **Chạy đúng** trên FILE — probe trước chọn icon APP (F2 chỉ áp cho file, đúng Windows) | Không phải bug (harness) |
| **Desktop `Alt+Enter`** | **false** — không mở Properties | **GAP THẬT** |
| **Desktop `Ctrl+Shift+N`** | **false** — không tạo folder mới | **GAP THẬT** |

Explorer đã có cả hai (`altKey && Enter` dòng ~7271; `Ctrl+Shift+N` dòng ~7344) nhưng **Desktop
thì không** — cùng một shell, hai hành vi lệch nhau. Đây là lỗi *parity* thật, người dùng chạm
hằng ngày, và sửa được trong kiến trúc hiện tại (thêm nhánh vào `deskKeyHandler` sẵn có).

**Trạng thái trước (đo runtime, `probe-deskkeys.mjs`).**

| Phím trên Desktop | Kết quả |
|---|---|
| `Ctrl+A` chọn tất cả | true |
| `F5` refresh | true |
| `F2` rename (trên file) | true |
| **`Alt+Enter` Properties** | **false** |
| **`Ctrl+Shift+N` New folder** | **false** |

**Decision.**
- Thêm đúng **hai nhánh** vào `deskKeyHandler` (ADR-1 Desktop Shell) — cửa xử lý phím desktop DUY
  NHẤT đã tồn tại, không tạo handler mới, không đụng ADR-31.
- `Alt+Enter` dùng lại `showProperties()` (Explorer/Desktop chung một dialog) — với icon app thì
  dùng đúng nhánh Properties của app như menu chuột phải đã làm, không nhân bản logic.
- `Ctrl+Shift+N` gọi thẳng `newEntry('Desktop', 'folder')` — cùng hàm Explorer dùng ⇒ tự có Undo
  (ADR-32) và inline-rename ngay sau khi tạo (hành vi Windows đã có sẵn trong `newEntry`).

**Invariants.**
1. Không tạo handler phím mới cho desktop — chỉ mở rộng `deskKeyHandler`.
2. Properties/New folder dùng CHUNG hàm với Explorer, không nhân bản.
3. Không đổi contract ADR-31 (popup/menu vẫn sở hữu phím trước desktop).

## Subsystem 41 — Desktop keyboard parity (ADR-41): **FROZEN** ✔
- Verify suite `tests/tests-verify-deskkeys.mjs`: **17/17 PASS, 0 pageerror**. Bao phủ 5 nhóm:
  (A) `Ctrl+Shift+N` tạo folder THẬT trên Desktop, tên "New folder" đúng Windows, vào **thẳng
  inline rename**, và `Ctrl+Z` gỡ được; (B) `Alt+Enter` trên FILE mở Properties đúng file;
  (C) `Alt+Enter` trên icon APP mở Properties của app, riêng Recycle Bin mở dialog settings riêng
  của nó (ADR-20); (D) **parity**: Explorer `Alt+Enter` và `Ctrl+Shift+N` vẫn chạy nguyên;
  (E) ADR-31 nguyên vẹn: Start mở thì phím desktop KHÔNG chạy (popup sở hữu bàn phím), đóng Start
  thì chạy lại.
- Regression (chỉ suite bị ảnh hưởng): ADR-32 Undo/Redo **33/33** · ADR-31 Input **120/120** ·
  xaudit coherence **0 suspects** · ADR-40 Explorer Tabs **30/30** — tất cả 0 pageerror.
- **1 bug THẬT tự bắt khi implement (đo, không đoán)**: lần đầu tôi gọi `newEntry('Desktop',…)` —
  hàm của **Explorer**. Nó set biến `renaming` (chỉ Explorer dùng) rồi `refreshFilesWin()`, nên
  trên Desktop biến `renaming` **kẹt** và làm CHẾT mọi phím desktop sau đó (đo được: `Ctrl+Z` và
  `Alt+Enter` đều ngừng hoạt động, suite tụt còn 7/17). Fix: dùng `newFileOnDesk('folder')` —
  hàm desktop-native mà chính menu chuột phải "New > Folder" đang dùng.
- **1 lỗ hổng PHÁT SINH được vá luôn (thuộc đúng subsystem này)**: `newFileOnDesk` **không hề
  `pushUndo`** ⇒ "New > Folder" từ menu chuột phải desktop trước nay KHÔNG undo được, trong khi
  Explorer thì có. Đã thêm `pushUndo({type:'new', dir:'Desktop'})` tại đúng một điểm tạo.
- Known limits (không fake): (1) chỉ thêm 2 phím còn thiếu — không thêm phím Windows chưa có ở cả
  hai surface; (2) `Alt+Enter` trên **nhiều** selection chỉ mở Properties khi chọn đúng 1 mục
  (Windows mở nhiều dialog — không nhân bản dialog vì gây rác màn hình); (3) Properties của icon
  app vẫn là dialog rút gọn theo ADR-4, không phải tab Shortcut/Compatibility đầy đủ.
- OUT-OF-SCOPE: DEP-1 multi-instance WM; "Show more options" legacy Win10.

## ADR-42 — Lock screen: Enter signs in

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét runtime lần 3 (probe-gaps4 +
probe-lock). Lại loại được 3 nghi ngờ SAI trước khi kết luận:

| Nghi ngờ | Đo được | Kết luận |
|---|---|---|
| Quick Settings không mở | **Mở đúng** (có slider + tile Wi-Fi/Ethernet/Night light) — probe trước dùng sai selector, QS mở bằng `.tray-block` | Không phải bug |
| `Win+L` không khóa | **Khóa đúng** qua fallback `Ctrl+Alt+L` (ADR-31 đã ghi: trình duyệt nuốt Win+L thật) | Không phải bug |
| Lock screen thiếu ô mật khẩu | **Đúng thiết kế** — ADR-12 ghi "Sign-in options: not configured"; Windows máy không đặt mật khẩu cũng chỉ có nút Sign in | Không phải bug |
| **`Enter` trên login pane không đăng nhập** | **false** | **GAP THẬT** |

Trên Windows, ở màn login bấm **Enter** là đăng nhập (kể cả tài khoản không mật khẩu). Ở đây phải
bấm chuột vào nút "Sign in" — bàn phím đi vào ngõ cụt. Đây là lỗ hổng nhỏ nhưng thật, và là mục
giá trị cao nhất còn lại đo được; sửa nằm gọn trong `powerLock()` (ADR-29 Power Management).

**Trạng thái trước (đo runtime, `probe-lock.mjs`).**

| Hành vi | Kết quả |
|---|---|
| Khóa được | true |
| Vào màn hình đồng hồ trước (không phải login) | true |
| Phím bất kỳ mở login pane | true |
| **`Enter` đăng nhập** | **false** |
| `Space` mở login pane | true |
| `Escape` KHÔNG mở khóa (an toàn) | true |
| Nút "Sign in" hoạt động | true |

**Decision.**
- Mở rộng đúng handler raw đã có (`el.__rawKey = inputRawKey('lock', …)`): nếu **đang ở login
  pane** và phím là `Enter` (hoặc `NumpadEnter`) ⇒ gọi `powerUnlock()`; nếu **chưa** ở login pane
  thì giữ nguyên hành vi cũ (phím bất kỳ mở pane).
- KHÔNG thêm ô mật khẩu (ADR-12 đã chốt sign-in chưa cấu hình — thêm là fake bảo mật).
- `Escape` vẫn KHÔNG mở khóa (đúng Windows).
- Không đụng scope 'lock' của ADR-31: màn khóa vẫn sở hữu bàn phím tuyệt đối.

**Invariants.**
1. Màn khóa vẫn là scope ưu tiên cao nhất (ADR-31) — không phím hệ thống nào xuyên qua.
2. `Enter` chỉ đăng nhập KHI đã ở login pane; ở màn đồng hồ nó chỉ mở pane.
3. `Escape` không bao giờ mở khóa.
4. Không thêm cơ chế xác thực giả.

## Subsystem 42 — Lock screen Enter-to-sign-in (ADR-42): **FROZEN** ✔
- Verify suite `tests/tests-verify-lockkeys.mjs`: **22/22 PASS, 0 pageerror**. Bao phủ 5 nhóm:
  (A) Enter **thứ nhất** chỉ mở login pane (không đăng nhập mù), Enter **thứ hai** đăng nhập thật,
  desktop dùng lại được; (B) Space mở pane nhưng KHÔNG đăng nhập, `Escape` **không bao giờ** mở
  khóa, phím chữ không mở khóa, nút "Sign in" vẫn chạy; (C) phím bất kỳ mở pane rồi Enter đăng
  nhập; (D) **ADR-31 nguyên vẹn**: sau màn khóa, `Ctrl+Esc` không mở Start, `Win+E` không mở
  Explorer, `Win+V` không mở clipboard — vẫn khóa; (E) 3 vòng khóa/mở không rò `.lock-screen`,
  shell vẫn phản hồi, Start hoạt động lại sau khi mở khóa.
- Regression (chỉ suite bị ảnh hưởng): ADR-31 Input **121/121** · Fault tolerance **53/53** —
  0 pageerror.
- **1 assertion CŨ phải cập nhật (không phải regression sản phẩm)**: `verify-input` có dòng
  *"LOCK: a key press reveals the login pane"* bấm `Enter` để kiểm tra pane hiện ra. Nhưng ở thời
  điểm đó pane **đã** hiện (do các phím thử phía trên), nên với ADR-42 thì `Enter` **đăng nhập** —
  đúng hành vi mới. Đã tách thành 2 assertion: kiểm tra pane đã hiện, rồi kiểm tra Enter đăng nhập.
  Suite tăng 120 → **121** mục.
- **3 nghi ngờ SAI bị loại trước khi chọn ADR** (ghi lại để không lặp): Quick Settings "không mở"
  (thực ra mở bằng `.tray-block`, probe sai selector); `Win+L` "không khóa" (thực ra khóa qua
  fallback `Ctrl+Alt+L` mà ADR-31 đã ghi); lock screen "thiếu ô mật khẩu" (đúng thiết kế ADR-12:
  sign-in chưa cấu hình — thêm ô mật khẩu giả là fake bảo mật).
- Known limits (không fake): (1) **không có xác thực thật** — không mật khẩu/PIN/Hello, đúng
  ADR-12 "Sign-in options: not configured"; Enter chỉ thay cú click "Sign in"; (2) không có
  nút Power/Ease-of-access ở góc màn khóa (Windows có); (3) không hiện thông báo trên màn khóa
  (Windows cho phép cấu hình — mặc định tắt).
- OUT-OF-SCOPE: DEP-1 multi-instance WM; xác thực/tài khoản nhiều người dùng (ADR-29 chốt máy
  single-user).

## ADR-43 — Calculator keyboard ownership (window-level)

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét runtime #4 trên tầng ứng dụng.
Loại được 5 nghi ngờ đúng-sẵn (dblclick titlebar maximize ✔, jump list ✔ có Pin/Unpin ✔, Task
Manager liệt kê app ✔ và có End task ✔) và tìm ra **1 gap thật**: bấm số trên **Calculator không
ăn** khi cửa sổ vừa được focus.

**Trạng thái trước (đo runtime, `dbg-calc.mjs`).**

| Đo | Kết quả |
|---|---|
| Focus ở `.app-body` (đúng thứ `focusWin` để lại) rồi gõ `7 * 8 Enter` | **không đổi gì** |
| Sau khi ép `#calcRoot.focus()` rồi gõ `5 + 5 Enter` | **`5 + 5 =` → `10`** ✔ |

**Root cause.** Giống hệt lớp lỗi ADR-38 (Notepad): Calculator gắn toàn bộ phím ở
**`root.onkeydown`** (`#calcRoot`) và trông chờ `setTimeout(() => root.focus(), 30)`. Nhưng
`focusWin()` (ADR-31) đặt DOM focus vào `.app-body` **sau** đó (và mỗi lần click title bar /
đóng dialog / Alt+Tab), nên phím rơi vào `.app-body` — không handler nào nhận. `el.onclick =
() => root.focus()` chỉ cứu được trường hợp click vào thân app.

**Decision.**
- Áp **đúng pattern đã freeze ở ADR-38**: tách phần xử lý phím thành `calcKeys(e)` dùng chung, gắn
  ở **mức cửa sổ** (`el.onkeydown`) — chạy bất kể `.app-body` hay `#calcRoot` đang giữ focus.
- GIỮ `root.onkeydown` (gọi cùng `calcKeys`) để không đổi hành vi khi root thật sự có focus, và
  giữ `root.focus()` sẵn có (không đụng ADR-31, không sửa `focusWin`).
- Bỏ qua khi đang gõ trong ô nhập lồng bên trong app (không có ở Calculator hiện tại nhưng giữ
  guard cho đồng nhất với ADR-38).

**Invariants.**
1. Lệnh phím của app chạy ở mức cửa sổ, không phụ thuộc control nào đang focus (chung với ADR-38).
2. Không sửa `focusWin`/ADR-31; sửa phía app.
3. Không thêm phím mới cho Calculator — chỉ làm phím sẵn có hoạt động đúng nơi.

## Subsystem 43 — Calculator keyboard ownership (ADR-43): **FROZEN** ✔
- Verify suite `tests/tests-verify-calckeys.mjs`: **16/16 PASS, 0 pageerror**. Bao phủ 5 nhóm:
  (A) chính defect — focus ở `.app-body` vẫn tính được `7×8=56`, `9−4=5`; (B) focus ở `#calcRoot`
  không regression (`5+5=10`, `6÷3=2`); (C) toàn bộ key map từ window focus: dồn chữ số,
  Backspace, clear, số thập phân `8.5+1.5=10`, `q`=x², `r`=1/x; (D) `Ctrl+C` đẩy kết quả vào
  Clipboard Service (ADR-19); (E) ADR-31 nguyên vẹn: `Ctrl+A` của desktop không chạy, `Win+E` vẫn
  xuyên, và **phím vẫn chạy sau khi một cửa sổ khác đóng** (đúng kịch bản sinh ra bug).
- Regression (chỉ suite bị ảnh hưởng): ADR-31 Input **121/121** · ADR-38 Notepad keys **23/23** ·
  audit-fixes (lifecycle) **31/31** — 0 pageerror.
- **Bằng chứng before/after (cùng probe `dbg-calc.mjs`)**: trước — focus `.app-body` gõ `7*8=`
  màn hình **không đổi**; ép `#calcRoot.focus()` thì `5+5=10` chạy. Sau — `.app-body` focus cho
  `7 × 8 = 56` ngay.
- **1 defect PRE-EXISTING khác được chứng minh rồi KHÔNG sửa (ngoài phạm vi)**: `Escape` (map sang
  nút `C`) không bao giờ tới Calculator vì ADR-31 đăng ký `window.escOwned` **nuốt Escape** ở scope
  `window` để Esc không rơi xuống app.js. Kiểm chứng trên **bản pre-ADR-43**: mapping `'Escape':'C'`
  đã tồn tại và vẫn vô tác dụng kể cả khi `#calcRoot` giữ focus ⇒ thuộc ADR-31/ADR-15, không phải
  regression của pass này. Suite dùng nút `C` (cùng code path) và ghi rõ lý do.
- **1 lỗi HARNESS tự bắt**: `out()` quét "text node số cuối cùng" nên đọc trúng mục **History**
  và báo giá trị cũ (`56`) mãi ⇒ 10 test fail giả. Màn hình sống là `.calc-val` trong `.calc-out`.
- Known limits (không fake): (1) `Escape` vẫn không clear (xem trên — thuộc ADR-31); (2) không
  thêm phím mới cho Calculator (Scientific/Programmer vẫn ngoài phạm vi ADR-15); (3) mới sửa
  Calculator — Photos/VS Code/Terminal/Edge đều có ô nhập riêng luôn giữ focus nên không dính
  (đã đo ở ADR-38), nhưng **chưa có audit tự động** bắt buộc mọi app tương lai gắn phím ở mức cửa sổ.
- OUT-OF-SCOPE: `window.escOwned` (ADR-31 frozen); DEP-1 multi-instance WM.

## ADR-44 — App keyboard ownership: hoàn tất cho MỌI app (Terminal · VS Code · Photos)

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Cùng một lớp lỗi đã cắn **hai lần**
(ADR-38 Notepad, ADR-43 Calculator). Thay vì chờ nó cắn lần thứ ba, quét **toàn bộ app** bằng
kiểm tra HÀNH VI (không phải grep): mở app, đặt focus đúng thứ `focusWin()` để lại (`.app-body`),
rồi bấm phím đặc trưng của app.

**Trạng thái trước (đo runtime, `probe-allkeys2.mjs` — focus CHỈ ở `.app-body`).**

| App | Phím đặc trưng | Kết quả |
|---|---|---|
| **Terminal** | gõ `echo hi` | **false — chữ không vào prompt** |
| **VS Code** | `Ctrl+P` (Quick Open) | **false** |
| **Photos** | `→` (ảnh kế) | **false** |
| Settings | `↓` (sidebar) | true ✔ |
| Edge | — | đã ở window-level ✔ |
| Notepad / Calculator | — | đã sửa ở ADR-38 / ADR-43 ✔ |

**Root cause (chung).** `focusWin()` (ADR-31) đặt DOM focus vào `.app-body`. App nào gắn phím vào
**control bên trong** (`input` của Terminal, `.ide` của VS Code, `stage` của Photos) thì phím rơi
vào `.app-body` — không handler nào nhận, **chết im lặng**, không lỗi.

**Decision.**
- Áp **đúng pattern đã freeze** ở ADR-38/43 cho 3 app còn lại: giữ nguyên handler ở control trong,
  thêm cầu nối ở **mức cửa sổ** (`el.onkeydown`) chuyển tiếp phím cho control đó.
- **Terminal**: `.app-body` nhận phím ⇒ `input.focus()` rồi để DOM tự xử lý (không tự chèn ký tự,
  tránh nhân đôi). Đây là hành vi Windows Terminal: click bất kỳ đâu trong cửa sổ là gõ được.
- **VS Code**: chuyển tiếp sang `.ide` (handler sẵn có) bằng cách focus rồi re-dispatch.
- **Photos**: chuyển tiếp sang `stage`.
- KHÔNG sửa `focusWin`/ADR-31, KHÔNG thêm phím mới, KHÔNG đổi UI.

**Invariants.**
1. Mọi app: phím đặc trưng phải chạy khi cửa sổ được focus, bất kể control nào giữ DOM focus.
2. Không nhân đôi ký tự: cầu nối chỉ **chuyển focus + re-dispatch**, không tự xử lý logic.
3. Không đụng ADR-31 (`stopPropagation`, system pierce, scope) — sửa phía app.

## Subsystem 44 — App keyboard ownership hoàn tất (ADR-44): **FROZEN** ✔
- Verify suite `tests/tests-verify-appkeys.mjs`: **17/17 PASS, 0 pageerror** (chạy 2 lần liên tiếp
  đều 17/17). Bao phủ 6 nhóm: (A) **Terminal** — phím đầu chuyển focus vào prompt, gõ trọn câu
  `echo hello`, Enter chạy lệnh thật; (B) **Photos** — mở ảnh rồi phím mũi tên tới được stage
  (grid view chưa có `#phStage`, đúng thiết kế); (C) **VS Code** — `Ctrl+P` mở Quick Open và focus
  vào ô palette; (D) **không regression** app đã sửa trước: Notepad `Ctrl+P` (ADR-38), Calculator
  `9×9=81` (ADR-43); (E) **không nhân đôi ký tự**: `x`,`y` ra đúng `xy`, gõ tiếp khi prompt đã có
  focus ra `xyz`; (F) ADR-31 nguyên vẹn: `Ctrl+A` desktop không chạy, `Win+E` vẫn xuyên.
- Regression: ADR-31 Input **121/121** · ADR-43 Calculator **16/16** · ADR-38 Notepad **23/23** ·
  stress lifecycle **0 suspects** (không rò listener/DOM dù thêm handler mỗi lần render) —
  0 pageerror.
- Kiến trúc: một helper dùng chung **`appKeyBridge(el, getTarget)`** — chỉ **chuyển focus +
  phát lại** `KeyboardEvent` cho control đích, KHÔNG tự xử lý logic phím ⇒ không nhân đôi ký tự,
  không phải chép lại bảng phím của từng app. Ba call-site: Terminal `#wtIn`, Photos `#phStage`,
  VS Code `.ide`. Edge và Settings vốn đã ở mức cửa sổ (đo được) nên KHÔNG đụng vào.
- **3 lỗi HARNESS tự bắt (sửa suite, không sửa sản phẩm)**: (1) prompt Terminal là `<input>` nên
  chữ nằm ở `.value`, không có trong `textContent` ⇒ assertion đọc nhầm; (2) Photos mở ở **grid
  view**, `#phStage` chỉ tồn tại trong **viewer** ⇒ phải mở ảnh trước; (3) VS Code mount editor
  **bất đồng bộ**, bấm `Ctrl+P` quá sớm thì `.ide` bị re-render và mất focus vừa đặt ⇒ chờ `.ide`
  ổn định (pass standalone nhưng flaky khi chạy nối tiếp — truy tới gốc thay vì gọi là flake).
- Known limits (không fake): (1) cầu nối kích hoạt ở **phím đầu tiên** — đúng như click vào app
  rồi mới gõ trên Windows; (2) Photos ở grid view không có phím mũi tên (Windows Photos có lưới
  điều hướng — thuộc ADR-16, chưa làm); (3) chưa có **audit tự động** bắt buộc app mới phải gắn
  phím ở mức cửa sổ — hiện dựa vào suite này liệt kê từng app.
- OUT-OF-SCOPE: `window.escOwned` nuốt Escape (ADR-31 frozen, đã ghi ở ADR-43); DEP-1.

## ADR-45 — Win+Z: Snap Layouts shortcut

**Vì sao subsystem này là tiếp theo (tự chọn, không hỏi).** Quét runtime #5 và #6 xác nhận phần
filesystem/Explorer/Terminal/Task Manager đều **đã đúng** (5/5 và 6/8 mục pass; 2 mục fail hoá ra
là **lỗi harness**: Task Manager row là `.tmp-row` nên probe không chọn được hàng ⇒ nút End task
vẫn disabled; `mkdir` thất bại vì probe dùng lại tên đã tồn tại và `C:\Users\user` vốn read-only —
cả hai đã ghi vào `tests/README.md`, KHÔNG sửa sản phẩm). Quét tiếp bảng phím Windows: hệ đã có
Win+E/I/S/D/M/A/N/X/L/V/Tab/Ctrl+D/Ctrl+←→/Ctrl+F4 nhưng **thiếu `Win+Z`** — shortcut *flagship*
của Win11 mở **Snap Layouts**, trong khi flyout snap **đã tồn tại** (4 layout, mở bằng hover nút
maximize). Tức chỉ thiếu đúng một seam bàn phím ⇒ giá trị cao, thuần additive.

**Trạng thái trước (đo runtime, `probe-winz.mjs`).**

| Đo | Kết quả |
|---|---|
| Hover nút maximize → snap flyout | true (4 layout) |
| **`Win+Z` mở snap layouts** | **false** |

**Decision.**
- Đăng ký `Win+z` qua registry ADR-31 (`S('wm.snapLayouts', …)`) và gọi **đúng `showSnapFlyout()`
  sẵn có** — không dựng UI mới, không nhân bản danh sách layout.
- Lưu seam `rec._snapBtn` / `rec._setMax` khi tạo cửa sổ (**field phụ trên rec**, không đổi
  identity model ADR-3) để shortcut mở được cùng flyout mà hover đang dùng.
- Guard: chỉ mở khi có cửa sổ **đang focus**, không `_closing`, không minimized, và nút maximize
  còn trong DOM.

**Invariants.**
1. Chỉ MỘT nguồn layout (`SNAP_LAYOUTS`) và MỘT hàm dựng flyout (`showSnapFlyout`).
2. `Win+Z` không tạo UI riêng; hover và phím tắt cho kết quả giống hệt nhau.
3. Không đổi ADR-3 (chỉ thêm field phụ) và không đổi routing ADR-31.

## Subsystem 45 — Win+Z Snap Layouts (ADR-45): **FROZEN** ✔
- Verify suite `tests/tests-verify-winz.mjs`: **16/16 PASS, 0 pageerror**. Bao phủ 5 nhóm:
  (A) `Win+Z` mở flyout với **đúng 4 layout** như hover; (B) click zone **snap thật** — cửa sổ về
  nửa trái (`wFrac≈0.5`, `xFrac≈0`) và flyout tự đóng; (C) guard: không cửa sổ ⇒ không flyout
  (không crash), cửa sổ minimized ⇒ không mở, restore lại thì mở được; (D) **đường hover không
  regression**; (E) ADR-31 nguyên vẹn: system shortcut vẫn xuyên khi flyout mở, `Win+←/→` vẫn snap.
- Regression: ADR-31 Input **121/121** · ADR-34 Virtual Desktop **56/56** · audit-fixes (WM
  lifecycle) **31/31** — 0 pageerror.
- Known limits (không fake): (1) chưa điều hướng **bằng bàn phím bên trong** flyout (Win11 cho
  mũi tên + Enter chọn zone) — hiện phải click; (2) chưa có `Win+,` (peek desktop) và
  `Win+Shift+←/→` (chuyển màn hình — máy này một màn hình); (3) layout vẫn là 4 bộ của
  `SNAP_LAYOUTS`, không tự sinh theo độ rộng màn như Win11.
- OUT-OF-SCOPE: DEP-1 multi-instance WM.

## ADR-46 — Snap Layouts: điều hướng bằng bàn phím

**Vì sao tiếp theo.** Chính Known limit số (1) mà ADR-45 vừa ghi: flyout Snap Layouts mở được
bằng `Win+Z` nhưng **chỉ dùng được bằng chuột**.

**Trạng thái trước (đo runtime).** Flyout mở ✔ nhưng: không zone nào được đánh dấu · mũi tên
không làm gì · `Enter` không áp dụng · **`Escape` không đóng được flyout**.

**Decision.**
- Tách `commitZone(zEl)` làm **cửa commit DUY NHẤT** — click chuột và bàn phím dùng chung, nên
  không thể lệch hành vi giữa hai đường.
- Bàn phím qua `inputRawKey('popup', …)` (registry ADR-31, không tự gắn listener toàn cục):
  `→/↓/Tab` tiến · `←/↑` lùi · xoay vòng · `Enter`/`Space` áp dụng · `Escape` đóng.
- Đăng ký `.snap-flyout` vào `inputActiveScope()` nhánh `popup` — nếu không, raw handler không
  bao giờ chạy (đo được).
- **Không preselect** zone nào khi mở (đúng Win11) và `Enter` khi chưa chọn thì **không đoán bừa**.
- Gỡ raw handler trong `hideSnapFlyout()` ⇒ không rò listener.

**Invariants.**
1. Một cửa commit duy nhất (`commitZone`) cho cả chuột lẫn bàn phím.
2. Không preselect; `Enter` chưa chọn = no-op.
3. Raw key handler luôn được gỡ khi flyout đóng.

## Subsystem 46 — Snap flyout keyboard (ADR-46): **FROZEN** ✔
- Verify suite `tests/tests-verify-snapnav.mjs`: **23/23 PASS, 0 pageerror**. Bao phủ:
  (A) mũi tên chọn zone, đúng 1 zone sáng, tiến/lùi/xoay vòng, không preselect; (B) `Enter` snap
  thật — nửa trái (`xFrac<0.06`) và nửa phải (`xFrac>0.4`), flyout tự đóng; (C) `Escape` đóng,
  `Enter` khi chưa chọn **không** snap bừa và không đổi geometry; (D) **không regression đường
  chuột**: click zone vẫn snap, hover vẫn mở, và bàn phím dùng được trên flyout mở bằng hover;
  (E) system shortcut vẫn xuyên, 5 vòng mở/đóng không sót flyout, phím sau khi đóng không hồi sinh
  gì, shell còn phản hồi.
- Shared infra đã đụng: `inputActiveScope()` (thêm `.snap-flyout` vào nhánh popup) ⇒ ADR-31 Input
  được chạy lại: **121/121 PASS** (chạy trước khi có policy mới).
- Known limits: (1) chưa hiển thị chỉ số/tooltip tên layout khi chọn bằng phím; (2) `Space` cũng
  áp dụng như `Enter` (Windows chỉ Enter) — giữ vì tiện và không xung đột.

## ADR-47 — Explorer Tabs: hoàn tất (Duplicate · Ctrl+9 · middle-click · kéo sắp xếp)

**Vì sao tiếp theo.** Đóng nốt các Known limits mà chính ADR-40 đã ghi: không kéo-thả sắp xếp tab,
không "Duplicate tab", thiếu `Ctrl+9`. Thuần additive trên service tab sẵn có.

**Ghi chú loại trừ (đo trước khi chọn).** Ứng viên "tách Notification Center khỏi calendar flyout"
bị LOẠI: Windows 11 thật cũng gộp **notifications + lịch** vào **cùng một panel**, và `Win+N` mở
đúng panel đó — hệ hiện tại đã khớp. "Known limit" cũ trong ADR-18/31 là mô tả **lỗi thời**, không
phải lỗ hổng ⇒ không làm việc thừa.

**Decision.**
- `expTabDuplicate(i)`: chèn bản sao **ngay sau** tab nguồn, copy cả `back`/`fwd` (Windows nhân
  bản cả lịch sử), rồi active bản sao.
- `expTabMove(from,to)`: kéo-thả sắp xếp; **giữ nguyên tab đang active** bằng cách tìm lại theo
  tham chiếu object sau khi splice (không dựa vào chỉ số cũ).
- `Ctrl+9` = tab **cuối cùng** (đúng Windows/trình duyệt), tách khỏi nhánh `Ctrl+1..8`.
- Chuột giữa (`auxclick` button 1) đóng tab.
- Tất cả đi qua `expTabCommit/expTabApply/expTabPersist` sẵn có ⇒ không thêm nguồn sự thật mới.

**Invariants.**
1. Mọi thao tác tab vẫn qua cùng bộ commit/apply/persist của ADR-40.
2. Sắp xếp lại KHÔNG đổi tab đang active (theo object, không theo chỉ số).
3. Duplicate copy cả lịch sử điều hướng, không chia sẻ mảng (slice).

## Subsystem 47 — Explorer Tabs completion (ADR-47): **FROZEN** ✔
- Verify suite `tests/tests-verify-exptabs2.mjs`: **19/19 PASS, 0 pageerror**. Bao phủ:
  (A) dựng 3 tab; (B) `Ctrl+1` về tab đầu, **`Ctrl+9` nhảy tab cuối**, nội dung đi theo;
  (C) menu tab có **Duplicate tab**, bản sao nằm **ngay sau** nguồn (`Documents,Documents`) và
  trở thành active; (D) **chuột giữa** đóng đúng 1 tab, cửa sổ vẫn mở; (E) **kéo-thả** đổi thứ tự
  thật, không mất/nhân đôi tab, tab bị kéo về đúng vị trí cuối; (F) `Ctrl+T`/`Ctrl+W`/`Ctrl+Tab`
  của ADR-40 không regression.
- Known limits: (1) chưa kéo tab RA thành cửa sổ riêng (chính là DEP-1 multi-instance);
  (2) chưa kéo file thả lên tab để move/copy; (3) chưa có "Close tabs to the right".

## ADR-48 — Edge InPrivate

**Vì sao tiếp theo.** Quét bảng tính năng Edge: `Ctrl+T/W/Shift+T/L/D/H/J`, F5, Ctrl+F, Downloads,
Favorites, History đều đã có; **InPrivate = 0 tham chiếu** — tính năng Edge lớn nhất còn thiếu và
là một subsystem tự chứa.

**Decision.**
- `edgeInPrivate` là **state phiên, KHÔNG persist** — đúng bản chất InPrivate (đóng là mất).
- Chặn tại **cửa ghi history DUY NHẤT** `edgeHistAdd()`: InPrivate ⇒ `return` ngay. Không phải
  lọc lúc hiển thị (sẽ là fake privacy), mà **không ghi thật**.
- Máy này single-window (DEP-1) nên "New InPrivate window" hiện thực là **mode**: menu Edge
  bật/tắt, `Ctrl+Shift+N`, và **badge InPrivate** hiện rõ trên thanh tab kèm nút tắt.

**Invariants.**
1. InPrivate chặn tại cửa ghi, không lọc lúc đọc.
2. Không persist trạng thái InPrivate.
3. Lịch sử đã có trước đó không bị đụng tới; tắt InPrivate là ghi lại bình thường.

## Subsystem 48 — Edge InPrivate (ADR-48): **FROZEN** ✔
- Verify suite `tests/tests-verify-inprivate.mjs`: **16/16 PASS, 0 pageerror**. Bao phủ:
  (A) duyệt thường CÓ ghi history, chưa có badge; (B) menu có "New InPrivate window", bật lên
  hiện badge; (C) **InPrivate không ghi history** — số mục không tăng, site riêng tư vắng mặt,
  lịch sử cũ còn nguyên; (D) tắt đi thì ghi lại bình thường và mục riêng tư **không hồi tố**;
  (E) `Ctrl+Shift+N` bật, nút X trên badge tắt, ghi lại bình thường sau đó.
- Known limits: (1) là **mode** chứ không phải cửa sổ riêng (single-window — DEP-1);
  (2) cookie/cache không mô phỏng nên không có gì để xoá khi thoát; (3) tab thường và tab
  InPrivate dùng chung strip (Edge thật tách hẳn cửa sổ).

## ADR-49 — Paint completion (undo/redo · shapes · lưu PNG thật)

**Vì sao tiếp theo.** Paint là app **kém hoàn thiện nhất**: chỉ 3 công cụ (brush/eraser/fill),
**không undo**, không hình khối, và nghiêm trọng nhất — nút Save ghi **chuỗi placeholder**
`'(tranh vẽ bằng Paint)'` vào fs, nên mở lại bằng Photos **không có tranh**. Đây là vi phạm
zero-fake còn sót lại.

**Decision.**
- **Undo/redo theo snapshot** `toDataURL` (cap 20) — canvas không có mô hình lệnh, snapshot là
  cách trung thực và đơn giản nhất; hành động mới xoá nhánh redo (cùng luật ADR-32).
- Ảnh chụp được lấy **TRƯỚC** mỗi nét/hình/fill/clear ⇒ undo trả về đúng trạng thái trước đó.
- **Shape tools** (line/rect/ellipse): preview vẽ trên canvas **hiển thị**, chỉ **chốt vào
  `paintDoc`** khi thả chuột ⇒ kéo qua kéo lại không để lại vệt.
- **Save ghi PNG THẬT** (`toDataURL('image/png')`). Photos đã hỗ trợ sẵn `data:image/` (kiểm tra
  `phBitmap`) nên ảnh mở ra là **tranh thật**, không còn placeholder. Đặt tên không đè
  (`drawing.png`, `drawing (2).png`).
- Phím tắt gắn ở **mức cửa sổ** theo đúng contract ADR-44: `Ctrl+Z`/`Ctrl+Y`/`Ctrl+S`.

**Invariants.**
1. Mọi thao tác thay đổi canvas đều `ptPushUndo()` trước.
2. Hình khối chỉ chốt vào tài liệu khi thả chuột.
3. Save ghi dataURL PNG thật, không bao giờ ghi chuỗi mô tả.

## Subsystem 49 — Paint completion (ADR-49): **FROZEN** ✔
- Verify suite `tests/tests-verify-paint.mjs`: **20/20 PASS, 0 pageerror**. Bao phủ:
  (A) 3 công cụ hình mới, canvas trắng lúc đầu, rect/ellipse/line **vẽ ra pixel thật** (đếm pixel
  tăng dần); (B) undo/redo bằng nút **và** `Ctrl+Z`/`Ctrl+Y` từ window focus, đếm pixel khớp
  chính xác trạng thái trước/sau; (C) **Clear undo được**, khôi phục đúng số pixel cũ;
  (D) Save tạo `drawing.png` với content **`data:image/png…`** (không phải placeholder), lưu 2 lần
  không đè; (E) brush vẫn vẽ, eraser vẫn xoá.
- Known limits: (1) undo theo snapshot nên cap 20 bước và tốn RAM hơn undo theo lệnh;
  (2) chưa có text tool / chọn vùng / crop / resize canvas; (3) fill là **đổ toàn canvas**
  (chưa flood-fill theo vùng màu); (4) chưa mở file ảnh có sẵn để sửa (chỉ tạo mới).

## ADR-50 — Photos: lưu góc xoay thành ảnh THẬT

**Vì sao tiếp theo.** ADR-16 ghi Known limit "không edit/crop/filter". Đo lại: `phRot` là
**view-state thuần** (`// 0/90/180/270 (view-state, không ghi file)`) — xoay xong đóng ảnh là mất,
không có đường nào ghi kết quả xuống fs. Đây là bước chỉnh sửa ảnh **nhỏ nhất mà có giá trị thật**
và dùng lại toàn bộ hạ tầng sẵn có.

**Decision.**
- `phCommitRotation(asCopy)`: vẽ bitmap ĐANG hiển thị vào canvas đã xoay → `toDataURL('image/png')`
  → ghi qua `store.set` + `withDir` (cùng cửa ghi fs của cả hệ) ⇒ WYSIWYG, không tự dựng lại ảnh.
- Hai đường như Windows Photos: **Save** (ghi đè file hiện tại) và **Save a copy**
  (`name (rotated).png`, không đè, tự tăng số).
- Xoá `phBitmapCache` sau khi ghi — nếu không màn hình vẫn hiện bản cũ (cache theo `name+content`).
- Guard `fsWritable(dir)`: thư mục chỉ đọc ⇒ dialog báo, không ghi lén.
- `Ctrl+S` trong viewer; nút Save chỉ bật khi `phRot !== 0`.

**Invariants.**
1. Ghi ảnh đi qua `store.set`+`withDir`, không có đường ghi fs riêng.
2. "Save a copy" không bao giờ đè file có sẵn.
3. Ghi xong phải xoá bitmap cache và reset `phRot`.

## Subsystem 50 — Photos rotation editing (ADR-50): **FROZEN** ✔
- Verify suite `tests/tests-verify-photoedit.mjs`: **21/21 PASS, 0 pageerror**. Bao phủ:
  (A) nút Save/Save-a-copy có mặt và **disabled khi chưa xoay**, bật lên sau khi xoay;
  (B) Save a copy tạo file MỚI tên `… (rotated).png`, content là **`data:image/png…` thật**,
  file gốc nguyên vẹn, viewer chuyển sang bản copy; (C) Save **ghi đè** đúng file đang xem,
  không sinh file thừa, **độ dài content đổi** (chứng minh re-encode thật); (D) `Ctrl+S` cùng
  hành vi; (E) ảnh đã lưu **sống qua reload** và vẫn là PNG thật.
- **1 bug tự bắt khi implement**: `rotl/rotr` chỉ gọi `computeFit()` chứ **không re-render**, nên
  thuộc tính `disabled` của 2 nút Save mới không bao giờ cập nhật (suite fail 13/21). Fix bằng
  `syncSaveBtns()` cập nhật tại chỗ — rẻ hơn re-render và không đụng hành vi zoom/pan sẵn có.
- Known limits: (1) chỉ **xoay**, chưa crop/filter/adjust (crop cần UI chọn vùng riêng);
  (2) ảnh procedural (seed `window-view.png`) sau khi Save trở thành PNG thật — đúng ý đồ, nhưng
  mất tính "sinh theo hash"; (3) không có Undo trong Photos (Windows Photos có History) — người
  dùng dùng "Save a copy" để an toàn.

## ADR-51 — Snipping Tool / Screen Capture Service

**Vì sao là capability giá trị cao nhất còn lại.** Xếp hạng toàn bộ ứng viên: (1) **Snipping Tool
= 0 tham chiếu trong codebase** — một **capability HĐH hoàn toàn mới**, có system shortcut riêng
(`Win+Shift+S`, `PrtScn`), và là **producer** cho 3 subsystem sẵn có (Clipboard ADR-19 · Filesystem ·
Notification ADR-18); (2) Calculator Scientific/Programmer — chỉ là tính năng app; (3) Photos crop —
tính năng app; (4) DEP-1 multi-instance — **blocked**, cần supersede ADR-3. Theo thang ưu tiên
"capability mới > hoàn thiện app > polish", Snipping Tool thắng tuyệt đối.

**Decision.**
- `snipRender(sx,sy,sw,sh)` dựng ảnh từ **hình học THẬT** của màn hình ảo: nền lấy từ
  `getComputedStyle(screenEl)`, icon desktop + cửa sổ (đúng z-order, chỉ cửa sổ đang hiện) + taskbar,
  kèm tiêu đề cửa sổ thật. **Không bịa nội dung** và không dùng SVG foreignObject (ảnh/CSS ngoại lai
  làm bẩn canvas ⇒ `toDataURL` sẽ ném).
- `snipCommit()` là **cửa ghi DUY NHẤT**: đẩy Clipboard → ghi PNG thật vào `Pictures` (tên không đè)
  → `pushUndo` (ADR-32) → notification qua `store.notifications` (producer duy nhất ADR-18).
- `Win+Shift+S`: overlay kéo chọn vùng, scope **popup** (ADR-31), `Esc` huỷ; kéo < 4px ⇒ **huỷ**,
  không tạo file rác. `PrtScn`: chụp toàn màn hình ngay.
- Điểm vào dễ tìm: menu **Win+X**.

**Invariants.**
1. Mọi ảnh chụp đi qua `snipCommit` — clipboard, file và notification luôn đồng bộ.
2. Ảnh là PNG dataURL thật, kích thước đúng vùng chọn.
3. Overlay luôn được dọn (Esc, thả chuột, power-off) — không kẹt lớp phủ.

## Subsystem 51 — Snipping Tool (ADR-51): **FROZEN** ✔
- Verify suite `tests/tests-verify-snip.mjs`: **22/22 PASS, 0 pageerror**. Bao phủ:
  (A) `Win+Shift+S` mở overlay có hint, `Esc` huỷ và **không tạo file**; (B) kéo vùng tạo
  `Screenshot.png` là **PNG thật**, **kích thước ảnh khớp đúng vùng chọn 400×300** (đo bằng
  `Image.width/height`); (C) vào Clipboard Service với label kèm kích thước; (D) có notification
  "Snipping Tool"; (E) `PrtScn` chụp **toàn màn hình** — kích thước khớp `screenEl` (1426×802),
  tên không đè `Screenshot (2).png`; (F) kéo 2px không sinh file rác, Win+X có mục Snipping Tool;
  (G) Photos liệt kê được ảnh vừa chụp.
- **1 bug tự bắt & sửa trong pass**: `clipPush('image', …, dataURL)` làm `clipPersist` ném
  `x.data.map is not a function` — ADR-19 (frozen) quy ước chỉ kind `'text'` mới lưu **string**,
  kind khác bị coi là **mảng file**. Sửa bằng cách dùng đúng kind `'text'` cho dataURL,
  **không sửa ADR-19**.
- Known limits (không fake): (1) ảnh chụp là **tái dựng hình học** (nền + khung cửa sổ + tiêu đề +
  taskbar), không phải pixel-perfect nội dung app — trình duyệt không cho đọc pixel DOM;
  (2) chưa có 4 chế độ snip của Windows (Rectangular/Window/Fullscreen/Freeform) — hiện có vùng
  chữ nhật + toàn màn hình; (3) chưa có app Snipping Tool riêng (delay, markup/annotate);
  (4) `PrtScn` thật có thể bị OS/trình duyệt nuốt — có fallback `Ctrl+Alt+Shift+S` cho region.

## ADR-52 — Calculator: Scientific & Programmer modes

**Vì sao là capability cao nhất còn lại.** Sau ADR-51, xếp hạng lại: đây là **hoàn thiện subsystem
lớn** (tier 2) — ADR-15 freeze ghi rõ *"Standard-only — không Scientific/Programmer/Date"*. Hai chế
độ này là **~30 phép toán mới + hệ đếm HEX/DEC/OCT/BIN**, lớn hơn hẳn các ứng viên polish còn lại
(tooltip snap layout, Explorer "Close tabs to the right"). DEP-1 vẫn blocked (cần supersede ADR-3).

**Decision.**
- `calcMode` persist (`standard|scientific|programmer`), fault-tolerant khi giá trị lạ.
- **Một bảng phím per-mode** (`CALC_PADS`) — không fork `renderCalc`, không nhân bản state machine.
- Toán tử hai ngôi mới (`xʸ`, `mod`, `AND/OR/XOR/Lsh/Rsh`) đi qua **đúng máy trạng thái acc/op sẵn
  có** và mở rộng `calcApply` ⇒ `=`, repeated-equals, history đều hoạt động miễn phí.
- Programmer làm việc trên **số nguyên** (`Math.trunc`) như Windows; hàng base hiện **cùng một giá
  trị ở 4 hệ**, bấm để đổi hệ hiển thị; **chữ số vượt base bị disable** (BIN chỉ 0/1, HEX mở A-F).
- Scientific: sin/cos/tan/ln/log/n!/x³/exp/π/e — tái dùng `fmt`, `calcPushHist`, error string sẵn có.

**Invariants.**
1. Một `renderCalc`, một máy trạng thái — mode chỉ đổi **bảng phím** và cách hiển thị.
2. Programmer luôn số nguyên; đổi base không đổi giá trị, chỉ đổi biểu diễn.
3. Standard giữ nguyên hợp đồng ADR-15 (tuần tự, không precedence: `2+3×4=20`).

## Subsystem 52 — Calculator modes (ADR-52): **FROZEN** ✔
- Verify suite `tests/tests-verify-calcmodes.mjs`: **36/36 PASS, 0 pageerror**. Bao phủ:
  (A) dropdown 3 mode, mặc định Standard; (B) Scientific — sin, `ln(8)≈2.0794`, `log(100)=2`,
  `5!=120`, `3³=27`, `2^10=1024`, `10 mod 3=1`, π, và `√4=2` (toán tử cũ không hỏng);
  (C) Programmer — `12 AND 10=8`, `12 OR 3=15`, `12 XOR 10=6`, `1 Lsh 4=16`, `255 Rsh 4=15`;
  (D) base — 255 hiện đồng thời `FF/255/377/11111111`, đổi base đổi đúng biểu diễn, phím vượt base
  bị disable, quay lại DEC đúng 255; (E) Standard vẫn `2+3×4=20`, mode **persist qua reload**.
- **1 bug tự bắt & sửa**: `fmtDisp` chèn dấu phẩy hàng nghìn cho MỌI chuỗi số ⇒ BIN `11111111`
  hiển thị `11,111,111`. Sửa: chỉ nhóm hàng nghìn khi ở hệ thập phân.
- Known limits: (1) lượng giác dùng **radian**, chưa có nút DEG/RAD/GRAD; (2) chưa có Date
  calculation và các bộ Converter của Windows; (3) Programmer chưa có QWORD/DWORD word-size và
  chưa có bit-toggle keypad; (4) `(` `)` có trên bàn phím Scientific nhưng chưa có parser ngoặc —
  máy trạng thái tuần tự của ADR-15 không hỗ trợ, ghi rõ thay vì giả vờ.

## ADR-53 — Photos: Crop

**Vì sao tiếp theo.** Hoàn tất Known limit của ADR-16/ADR-50: *"chỉ xoay, chưa crop/filter/adjust
(crop cần UI chọn vùng riêng)"*. Đây là **nửa còn lại của khả năng chỉnh sửa ảnh** — tier 2/4, lớn
hơn mọi ứng viên polish còn lại, và hạ tầng ghi ảnh đã có sẵn từ ADR-50 nên chi phí thấp/giá trị cao.

**Decision.**
- Chế độ crop bật/tắt bằng nút; khi bật, phủ `#phCropLayer` lên stage để kéo chọn vùng.
- **Quy đổi toạ độ đúng**: vùng chọn theo pixel MÀN HÌNH → trừ offset ảnh trong layer → nhân
  `naturalWidth/rect.width` ⇒ ra **pixel ảnh GỐC**. Kéo tràn ra ngoài ảnh thì **kẹp về phần giao**
  (không crop ra vùng trống).
- Hai đường như Photos thật: **Apply crop** (ghi đè) và **Crop to a copy** (`name (cropped).png`).
- Dùng lại nguyên hạ tầng ADR-50: `store.set`+`withDir`, xoá `phBitmapCache`, `refreshFilesWin`,
  guard `fsWritable`.
- Bật/tắt nút Apply **tại chỗ** sau khi kéo (không re-render) để khung chọn không biến mất.

**Invariants.**
1. `phCropRect` luôn ở hệ toạ độ **ảnh gốc**, đã kẹp trong biên ảnh.
2. Crop < 2px bị bỏ qua — không tạo file rác.
3. "Crop to a copy" không bao giờ đè file có sẵn.

## Subsystem 53 — Photos crop (ADR-53): **FROZEN** ✔
- Verify suite `tests/tests-verify-photocrop.mjs`: **22/22 PASS (lần chạy đầu), 0 pageerror**.
  Bao phủ: (A) bật/tắt chế độ crop, Apply disabled khi chưa chọn, Cancel gỡ layer; (B) kéo chọn
  bật Apply; (C) **Crop to a copy** tạo `… (cropped).png` là PNG thật, **kích thước ≈ 1/2 ảnh gốc
  mỗi chiều** (đo bằng `Image.width/height` — chứng minh quy đổi toạ độ đúng), bản gốc nguyên vẹn,
  thoát crop mode, viewer chuyển sang bản mới; (D) **Apply crop** ghi đè đúng file, **ảnh nhỏ đi
  thật**, không sinh file thừa; (E) đường xoay của ADR-50 **không regression**.
- Known limits: (1) chưa có khung crop kéo-chỉnh-lại sau khi thả (phải kéo lại từ đầu);
  (2) chưa có tỉ lệ cố định (1:1, 16:9) như Photos thật; (3) crop khi ảnh **đang xoay** dùng ảnh
  gốc chưa xoay — nên lưu xoay trước rồi crop; (4) vẫn chưa có filter/adjust (brightness…).

## ADR-54 — Terminal: Shell pipeline (`|` `>` `>>` `&&` `||`)

**Vì sao là capability cao nhất còn lại.** Terminal có ~25 lệnh nhưng **không có shell thật**:
không pipe, không redirect, không chuỗi lệnh. Đây là **capability HĐH mới** (tier 1) — biến danh
sách lệnh rời rạc thành một shell tổ hợp được, giá trị lớn hơn hẳn các mục polish còn lại.

**Decision.**
- **Bọc NGOÀI `psExec`, không sửa một lệnh nào.** `psExec(cmd, io, sess)` vốn nhận **io sink** ⇒
  chỉ cần đổi sink là có pipe/redirect. 25 lệnh cũ hưởng lợi miễn phí.
- `psSplitTop` tách toán tử **chỉ ở ngoài dấu nháy** ⇒ `echo "a | b"` không bị cắt nhầm.
- Thứ tự xử lý: `&&`/`||` (ngoài cùng) → `>`/`>>` → `|`.
- **Trạng thái lỗi** suy từ output khớp `PS_ERR_RE` (denied / Cannot find / not recognized / …) —
  các lệnh sẵn có không trả exit code, đây là cách trung thực nhất mà không sửa 25 lệnh.
- Lệnh **chỉ-đọc-stdin** (`findstr`/`find`/`select-string`, `sort`, `count`, `more`) sống ở tầng
  pipeline, chỉ chạy khi CÓ stdin ⇒ không đụng hành vi khi gọi trực tiếp.
- Redirect ghi file qua đúng `store.set`+`withDir`, có guard `fsWritable` và báo lỗi rõ ràng.
- VS Code panel vẫn gọi thẳng `psExec` (giữ nguyên hợp đồng frozen).

**Invariants.**
1. Pipeline chỉ đổi **sink**, không sửa bất kỳ `case` nào trong `psExec`.
2. Toán tử trong dấu nháy không bao giờ bị tách.
3. Redirect đi qua cửa ghi fs duy nhất và tôn trọng `fsWritable`.

## Subsystem 54 — Terminal pipeline (ADR-54): **FROZEN** ✔
- Verify suite `tests/tests-verify-pipeline.mjs`: **22/22 PASS, 0 pageerror**. Bao phủ:
  (A) `dir | findstr notes` lọc đúng, không khớp thì không ra dòng; (B) pipe **nhiều tầng**
  `dir | findstr .txt | count` và `| sort`; (C) `>` tạo file THẬT đúng nội dung, `>>` nối thêm,
  `>` ghi đè, output **không** in ra console khi đã redirect, `dir > listing.txt` hoạt động;
  (D) `&&` chạy tiếp khi OK / **bỏ qua khi lỗi**, `||` ngược lại; (E) pipe+redirect kết hợp,
  thiếu target báo syntax error, redirect vào thư mục read-only bị **denied**, lệnh thường không
  regression, `echo "a | b"` không bị tách, `help` có tài liệu pipeline.
- **1 lỗi HARNESS tự bắt**: terminal echo lại chính dòng lệnh vào log nên chuỗi
  `should-not-run` xuất hiện trong phần echo dù nhánh đã bị bỏ qua đúng — sửa suite bằng cách
  cắt dòng prompt echo trước khi assert (không sửa sản phẩm).
- Known limits: (1) trạng thái lỗi suy từ **text output**, không phải exit code thật (lệnh cũ
  không trả code — sửa hết 25 lệnh nằm ngoài phạm vi); (2) chưa có `<` (stdin từ file), biến
  `$var`, hay script `.bat/.ps1`; (3) `findstr` chỉ substring, chưa regex/`/v`; (4) pipe chạy
  **tuần tự đầy đủ** từng tầng (không streaming) — đúng với khối lượng dữ liệu ở đây.

## ADR-55 — Shell Drag & Drop Service

**Vì sao capability này thắng (Impact Score).** Payload `application/x-fs-drag` đã tồn tại nhưng
CHỈ Explorer/Desktop hiểu ⇒ kéo file thả lên **cửa sổ app** hay **nút taskbar** không làm gì.
Đây là **Tier 1 — hạ tầng dùng chung**: một service drop-target mà Explorer · Desktop · Window
Manager · Taskbar · App Registry (ADR-9) · File Associations (ADR-21) cùng cắm vào, mở khoá **3
workflow mới cùng lúc** (drag-to-open · drag-to-taskbar · drag-into-app). Content-search chỉ 2
subsystem; DEP-1 vẫn blocked (cần supersede ADR-3).

**Decision.**
- `ddRegisterTarget(el, {accept, effect, onDrop, cls})` — surface chỉ **khai báo** là nhận, không
  tự parse payload. `ddPayload`/`ddEntries` là cửa đọc DUY NHẤT, lọc entry đã bị xoá khỏi fs.
- `ddOpenWith(entries, appId)` mở qua **đúng registry ADR-9** (`openFile`) và **resolver ADR-21**
  khi không chỉ định app — không app nào tự đoán "mở bằng gì".
- **Gate theo registry**: chỉ app khai báo `openFile` mới sáng lên khi kéo qua ⇒ Calculator từ
  chối file (đo được), không cần blacklist thủ công.
- Explorer là ngoại lệ có chủ đích: không có `openFile` (nó DUYỆT) nhưng nhận **folder** để điều
  hướng — đúng Windows.

**Invariants.**
1. Mọi drop-target đăng ký qua `ddRegisterTarget`; không surface nào tự đọc `dataTransfer`.
2. Mở file luôn qua registry/resolver, không hardcode app.
3. Drag không phải file (`text/x-exptab`…) không bao giờ kích hoạt target của service này.

## Subsystem 55 — Shell Drag & Drop (ADR-55): **FROZEN** ✔
- Verify suite `tests/tests-verify-dragdrop.mjs`: **15/15 PASS, 0 pageerror**. Bao phủ:
  (A) thả lên **nút taskbar** → app launch và **mở đúng file** (`DROPPED-CONTENT-55`), có phản hồi
  `dd-tb-over`; (B) thả lên **cửa sổ app** → nội dung file vào đúng Notepad, tên file hiện trong UI,
  **không nhân bản file**; (C) **registry-driven**: Calculator (không có `openFile`) **từ chối**,
  thả vào không đổi gì; (D) thả **folder** lên Explorer → điều hướng vào folder đó;
  (E) drag không phải file bị bỏ qua, và **drop di chuyển file ở sidebar Explorer (ADR-7) vẫn nguyên**.
- Regression (shared infra: window creation + taskbar render): WM lifecycle **31/31** ·
  Explorer Tabs **30/30** · ZIP **35/35** — 0 pageerror.
- **1 bug sản phẩm tự bắt & sửa**: `accept` ban đầu chỉ cho app có `openFile` ⇒ Explorer (không
  khai báo `openFile`) **từ chối cả folder**, làm mất workflow "thả folder để điều hướng". Đã thêm
  ngoại lệ Explorer.
- **3 lỗi HARNESS tự bắt (sửa suite)**: Notepad **không được pin** nên `#tbCenter [data-l=notepad]`
  không tồn tại; `uiGet('tbPinned', [])` với default rỗng **ghi đè mất** bộ pin mặc định; xoá
  textarea làm buffer **dirty** nên lần mở sau bị save-guard ADR-14 chặn (đúng hành vi).
- Known limits: (1) chưa kéo file **từ ngoài trình duyệt** vào (cần File System Access API);
  (2) chưa kéo file lên **desktop icon của app** (mới có cửa sổ + taskbar); (3) thả **nhiều file**
  mở tuần tự trong cùng một app — với app single-instance thì file cuối thắng (đúng DEP-1, không
  che giấu); (4) chưa có drop-target cho Start menu.

## ADR-56 — File Content Search

**Vì sao capability này thắng (Impact Score).** `searchFsWalk` chỉ khớp **tên file** — không có
cách nào tìm file theo thứ **bên trong** nó. Đây là Tier-1 **hạ tầng dùng chung**: một cửa khớp nội
dung được **3 surface** tiêu thụ (taskbar Search ADR-22 · Explorer folder-search ADR-7 · Start),
mở khoá đồng thời grep-in-files, trích đoạn dòng khớp và cú pháp `content:`. Các ứng viên còn lại
(tooltip snap, close-tabs-to-the-right) là Tier 4-5; DEP-1 vẫn blocked.

**Decision.**
- `contentIsTextFile` / `contentFind` / `contentCount` là **cửa khớp DUY NHẤT**, mọi surface dùng
  chung ⇒ taskbar và Explorer không thể lệch kết quả.
- **Bỏ qua nhị phân**: `data:` dataURL (ảnh PNG của ADR-49/50/51) và archive `zip` (ADR-35) —
  quét base64 sẽ ra kết quả rác. Giới hạn 200KB/file.
- Provider `content` **thêm vào registry ADR-22** (additive, không sửa `searchQuery`), điểm
  `55 + min(20, hits×2)`: **dưới** exact-name (100), **trên** substring (40) — tên vẫn thắng.
- **Dedupe theo `dir/name`**: file khớp cả tên lẫn nội dung chỉ hiện MỘT lần, giữ bản điểm cao.
- Explorer: `test` đổi thành `name || content`, và row hiện `line N: …` **chỉ khi** khớp nội dung
  (khớp tên không hiện badge) ⇒ người dùng biết *vì sao* file được tìm thấy.

**Invariants.**
1. Một cửa khớp nội dung cho mọi surface; không surface nào tự quét fs.
2. File nhị phân/archive không bao giờ bị quét nội dung.
3. Điểm nội dung luôn thấp hơn khớp tên chính xác; kết quả file không bao giờ nhân đôi.

## Subsystem 56 — File Content Search (ADR-56): **FROZEN** ✔
- Verify suite `tests/tests-verify-contentsearch.mjs`: **20/20 PASS, 0 pageerror**. Bao phủ:
  (A) taskbar Search tìm được `alpha.txt`/`gamma.txt` **chỉ nhờ nội dung** (tên không chứa từ khoá),
  file không khớp bị loại, kết quả kèm **trích đoạn dòng**, file khớp cả tên+nội dung **không nhân
  đôi**; (B) tiền tố `content:` lọc đúng, không lẫn app/settings, needle vô nghĩa **không false
  positive**; (C) Explorer folder-search khớp nội dung, hiện `line N:` và **không** hiện badge cho
  khớp tên; (D) ảnh dataURL **không** bị quét nội dung; (E) tìm theo tên và tìm app **không
  regression**.
- Regression (shared infra: ADR-22 search registry): xaudit coherence **0 suspects**.
- Known limits: (1) quét **tuyến tính khi gõ**, không có index nghịch đảo — đủ nhanh với fs ảo,
  nhưng sẽ chậm nếu số file lớn; (2) chỉ **substring không phân biệt hoa thường**, chưa regex /
  whole-word / `AND OR`; (3) không đọc được nội dung PDF/ZIP/ảnh (đúng: chúng là nhị phân);
  (4) chỉ trả **dòng khớp đầu tiên** làm trích đoạn (số lần khớp có tính, dùng để xếp hạng).

## ADR-57 — Rearchitecture Proposal: Multi-Instance Window Manager (DEP-1)

**Status: FROZEN ✔ — đã triển khai đầy đủ 11 pha (xem các bản ghi freeze Phase 1→11 ở cuối tài
liệu này). DEP-1 ĐÃ ĐƯỢC SỬA.** Ghi chú lịch sử: mục này viết khi ADR-57 còn là đề xuất; giữ lại
phần phân tích bên dưới làm hồ sơ đo đạc ban đầu.
Toàn văn: `docs/ADR-57-REARCHITECTURE-PROPOSAL.md` · migration: `docs/ADR-57-MIGRATION-ANALYSIS.md`.

DEP-1 là blocker kiến trúc thật: không thể làm additive vì nó đổi **mô hình identity** mà 3 ADR
frozen dựa trên. Đo được: 72 call-site `windows.*`, 25 `focusedWinId`, 16 lookup cứng
`windows.get('<app>')`, 16 surface duyệt cửa sổ, và **21 biến state mức module** (blocker sâu hơn
cả 72 call-site).

- **A. Current model** — `appId` gánh 4 vai trò cùng lúc (app · window · process · session);
  multi-instance đòi tách bốn.
- **B. Target model** — `winId = appId + '#' + seq` (appId vẫn suy được bằng prefix ⇒ ADR-9 và mọi
  persist theo appId **không đổi**); `winsByApp` là index dẫn xuất; multi-instance **opt-in theo
  app** qua registry.
- **C. Migration** — `winpos:` dual-key: đọc `winpos:<appId>#<n>` rồi fallback `winpos:<appId>`;
  instance #1 **vẫn ghi key cũ** ⇒ profile cũ mở đúng chỗ, downgrade an toàn, **không script
  migration, không xoá dữ liệu**. Tôn trọng lý do ADR-26 từng từ chối re-key.
- **D. Impact** — supersede **một phần**: ADR-3 (mệnh đề `Map<appId>`), ADR-25 (khoá procTable),
  ADR-26 (một geometry mỗi app). **Không đụng**: ADR-9, ADR-31, ADR-19/20/21/22, ADR-34, ADR-55,
  và mọi ADR app.
- **E. Phases** — 7 pha, **mỗi pha kết thúc ở trạng thái chạy được**; Phase 1-3 cơ học (alias
  `winId === appId`, không đổi hành vi), Phase 4 là chi phí thật (21 biến, 7 app, làm từng app),
  Phase 5 mới bật multi-instance. Có **abort criteria**: app nào không giữ được suite 100% thì
  ở lại single-instance, hệ vẫn ship được.

**Khuyến nghị: Option 2** — Phase 1-3 + bật multi-instance **chỉ cho Notepad** (đúng triệu chứng
DEP-1: mở N file mất N-1), rủi ro ~1/3, các app khác giữ nguyên.

## ADR-57 — Migration Feasibility Analysis (DESIGN ONLY, kèm proposal)

Toàn văn: `docs/ADR-57-MIGRATION-ANALYSIS.md`. **Không có code nào được viết** (`git status src/` = 0).

**Kết luận: ADR-57 thực thi tăng dần được, KHÔNG bao giờ để hệ ở trạng thái hỏng** — với 3 cổng cứng:
(1) P7d trước P8 (tách state trước khi bật multi-instance) — chặn rò buffer giữa 2 cửa sổ;
(2) 0 chỗ dùng trực tiếp `APPS[<id từ window>]` trước P8 — chặn TypeError giết cả shell
(lớp lỗi này ĐÃ từng xảy ra, xem fix fault-injection tại desktop.js:2994);
(3) `tests-lib.mjs` phải hỗ trợ N cửa sổ/app trước P8 — chặn suite xanh giả.

- **11 pha → 17 đơn vị phát hành độc lập.** P1–P6 **không đổi hành vi** (alias `winId===appId`),
  mỗi pha build được, pass suite hiện có, ship và rollback độc lập.
- **Critical path tới bản vá DEP-1**: P1→P2→P3→P4→P5→P6→P7d→P8 = **8 commit, ~160 edit**.
- **Song song hoá**: P2∥P3∥P4∥P5 sau P1; P7a…P7g độc lập nhau (chỉ chung P6).
- **Chi phí thật đo được**: 504 edit nằm ở P7x (tách state), trong đó **Explorer 203 edit** là rủi
  ro lớn nhất và được xếp CUỐI — có abort criterion: giữ `multiInstance:false`, hệ vẫn ship.
- **10 điểm coexistence** được liệt kê kèm cơ chế đồng bộ + tiêu chí xoá; 4 điểm là **cam kết
  tương thích vĩnh viễn** (dual-key `winpos:`, session key per-app, taskbar grouping, alias cho
  app single-instance) chứ không phải nợ kỹ thuật.
- **14 rủi ro** đều có mitigation + verification; R9 (rò state) và R14 (suite xanh giả) là 2 rủi
  ro gây hỏng âm thầm — cả hai được chặn bằng **thứ tự cứng**, không dựa vào kỷ luật.
- **3 điều CHƯA đo (U1-U3)** phải giải quyết trước P8 (không chặn P1–P6): renderer có ghi global
  lúc render không · `__winEl` khớp theo TIÊU ĐỀ có gộp nhầm 2 cửa sổ cùng tên không · `wsApply`
  có đua với animation của cửa sổ thứ 2 không.

**Khuyến nghị giữ nguyên: Option 2** — P1–P6, đo U1–U3, rồi P7d + P8 (chỉ Notepad).

## ADR-57 Phase 1 — winId alias + winsByApp index: **FROZEN** ✔

**Objective.** Dựng KHÁI NIỆM window identity với **zero behaviour change**.

**Measured before.** 4 điểm mutate `windows`: 1 tạo (`windows.set` @2063), 2 xoá
(`windows.delete` @2026 launch-teardown, @2280 closeWin timer), 1 clear (`destroyAllWindows`).

**Implemented.**
- `rec = { el, appId, winId, … }` — cửa sổ TỰ BIẾT app của nó (trước đây chỉ suy từ key).
- `winsByApp: Map<appId, Set<winId>>` — **index dẫn xuất**, mutate CHỈ tại 1 cửa tạo + 3 cửa huỷ
  (thêm `destroyAllWindows` clear) ⇒ không thể rò.
- `appOfWin(winId)` (rec.appId → fallback prefix-strip) · `winOfApp(appId)` (MRU-newest) ·
  `winsOfApp(appId)`.
- `winSeq` khai báo sẵn, **chưa dùng** (Phase 8 mới sinh id mới).

**Phase invariant giữ nguyên: `winId === appId`.** Không call-site nào đổi khoá.

**Verify** `tests/tests-verify-p1-winid.mjs`: **18/18 PASS, 0 pageerror** — window mở/đóng,
relaunch KHÔNG tạo cửa sổ thứ 2, index sạch sau close, **relaunch trong animation đóng không sinh
cửa sổ ma** (cửa huỷ số 2), power-cycle xoá index, minimize/restore + taskbar running không drift.

**Rollback.** Revert 1 commit. Không ghi persist theo shape mới ⇒ không có dữ liệu cần hoàn nguyên.

## ADR-57 Phase 2 — hardcoded lookups → `winOfApp()`: **FROZEN** ✔

**Objective.** Gỡ 16 chỗ hardcode "cửa sổ của app X" thành "**instance đang hoạt động** của app X".

**Measured before.** Đúng 16 site như ADR-57 dự đoán: photos 4 · files 3 · code 2 · edge 2 ·
notepad 2 · taskmgr 2 · terminal 1.

**Implemented.** `windows.get('<app>')` → `windows.get(winOfApp('<app>'))` (biến đổi cơ học,
regex-safe). Sau Phase 2: **0 chỗ** còn hardcode. Kiểm tra null-safety từng site: tất cả đều
hoặc `?.` hoặc gán biến rồi `if (w)` — `winOfApp` trả `null` khi app không chạy nên
`windows.get(null)` → `undefined`, đúng nhánh cũ.

**Semantics.** Khi `winId === appId` đây là **identity transform**; sau Phase 8 nó tự động trở
thành "MRU-newest instance" — đúng ngữ nghĩa Windows, không phải sửa lại.

**Verify** `tests/tests-verify-p2-lookup.mjs`: **20/20 PASS, 0 pageerror**. Bao phủ **cả nhánh
null** (app đã đóng) — thứ Phase 2 mới tạo ra: Ctrl+W khi Explorer đã đóng, tick 1s của Task
Manager sau khi đóng, slideshow Photos tick sau khi đóng app; cùng đường refresh của Notepad khi
mở file từ Explorer.

**Rollback.** Revert 1 commit (thay đổi thuần cơ học, không đụng state/persist).

## ADR-57 Phase 3 — process identity keyed by winId: **FROZEN** ✔

**Objective.** Một PID cho mỗi **cửa sổ**, không phải mỗi app. Giữ nguyên hợp đồng frozen ADR-25.

**Measured before.** 3 call-site vòng đời (`procSpawn` @2108 launch · `procExit` @2068 teardown,
@2326 closeWin timer) + `procReset` @1115. Cả 3 đã truyền `id` mà Phase 1 định nghĩa **chính là
winId** ⇒ không cần đổi. Điểm phải sửa nằm ở `tmProcessList`.

**Implemented.** `tmProcessList` duyệt `windows.keys()` (nay là winId) và tra metadata qua
`appOfWin(winId)` thay vì `APPS[key]`, kèm guard `if (!app) continue`. **Đây chính là mitigation
của R1**: `APPS[winId]` sẽ `undefined` khi winId ≠ appId (Phase 8) và ném TypeError giết cả shell —
đúng lớp lỗi đã từng xảy ra với `tbPinned`. `tmProcessList` **giữ nguyên tên, signature và shape
kết quả** (`{key,name,ico,kind,pid,…}`) theo ADR-25; `tmSel` nay giữ winId và khớp trực tiếp với
`windows.has`/`closeWin`.

**Verify** `tests/tests-verify-p3-proc.mjs`: **17/17 PASS, 0 pageerror** — TM render đúng tên app,
`key` là winId, **PID MỚI sau respawn** (bất biến ADR-25), End task vẫn đi qua `closeWin`, bg
process nguyên vẹn, power-cycle reset sạch bảng.

**R1 REGISTER — 4 site còn dùng `APPS[<id từ window>]` trực tiếp** (chưa sửa vì thuộc Phase 9,
nhưng **cổng grep của Phase 8 yêu cầu chúng phải sạch trước khi bật multi-instance**):
`altTabOrder`/`openAltTab` label · Task View `tv-label` · snap assist `alttab-label` ·
taskbar `tbBtn` + `tbAppIds`. Ghi nhận tại đây để Phase 9 xử lý đúng phạm vi.

**Rollback.** Revert 1 commit; `procTable` là state phiên, không persist.

## ADR-57 Phase 4 — shell collections keyed by winId: **FROZEN** ✔

**Objective.** `focusedWinId` · `mruOrder` · `altTabList` · `_showDeskStash` · `winDesk` (ADR-34)
giữ winId thay vì appId.

**Measured before.** 25 + 8 + 6 + 3 + 13 = ~55 tham chiếu. **Persist = 0** (`uiSet('focusedWin|mru|
altTab|showDesk|winDesk')` không tồn tại) ⇒ **không cần compatibility layer**, đúng như ADR-57 dự đoán.

**Finding (đo, không đoán).** Toàn bộ các collection này được nạp từ `windows.keys()` hoặc từ biến
`id` của `launch()` — thứ mà **Phase 1 đã định nghĩa CHÍNH LÀ winId**. Nghĩa là chúng **đã** khoá
theo winId từ Phase 1; Phase 4 không phải viết lại 55 chỗ.

**Implemented.** Làm **tường minh** ý định tại cửa tạo: `winDesk.set(winId, …)` và
`procSpawn(winId)` (thay vì `id`), để Phase 8 — khi `id ≠ winId` — không phải sửa lại. Giá trị
hôm nay không đổi vì `winId === id`.

**Verify** `tests/tests-verify-p4-shell.mjs`: **16/16 PASS, 0 pageerror** — focus theo click,
**Alt+Tab đúng thứ tự MRU**, virtual desktop gán/chuyển đúng cửa sổ, show-desktop khôi phục đúng
tập đã minimize, và **đóng cửa sổ dọn sạch mọi collection** (Alt+Tab không còn liệt kê).

**Ghi nhận.** `vdeskAssign()` là **dead code** từ ADR-34 (đã bị thay bằng `winDesk.set` trực tiếp
trong `launch`). KHÔNG xoá trong pha này — ngoài phạm vi Phase 4.

**Rollback.** Revert 1 commit; không có state persist liên quan.

## ADR-57 Phase 5 — window session dual-key: **FROZEN** ✔

**Objective.** Geometry per-instance **mà không phá profile cũ**. Đây là pha DUY NHẤT trong
P1–P6 ghi key persist mới.

**Measured before.** 12 call-site `wsSave` + 3 `wsGet` + 2 `wsApply`; tất cả đã truyền winId ⇒
**toàn bộ logic dual-key nằm gọn trong 3 hàm**, không sửa call-site nào.

**Implemented.**
- `wsKeyInstance(winId)` = `'winpos:' + winId` · `wsKeyLegacy(winId)` = `'winpos:' + appOfWin(winId)`.
- `wsGet`: đọc key instance → **fallback key legacy** → cascade default.
- `wsSave`: luôn ghi key instance; **`wsIsPrimary()`** (winId không có `#`, hoặc hậu tố `#1`)
  thì ghi **thêm** key legacy ⇒ build cũ đọc `winpos:<appId>` vẫn thấy geometry HIỆN HÀNH.
- Hôm nay `winId === appId` nên hai key là **cùng một chuỗi** — ghi 1 lần, hành vi y hệt trước.

**Tôn trọng ADR-26 thay vì lật lại.** ADR-26 từ chối re-key vì "phá persist cũ của user";
Phase 5 giữ nguyên kết luận đó: **không script migration, không rewrite, không xoá dữ liệu**,
và key cũ **không bao giờ bị bỏ** (cam kết tương thích vĩnh viễn — coexistence point C3).

**Verify** `tests/tests-verify-p5-session.mjs`: **12/12 PASS, 0 pageerror**. Bao gồm 2 test mà
ADR-57 yêu cầu riêng cho pha này: **(C1) profile LEGACY chỉ có `winpos:<appId>` vẫn khôi phục
đúng vị trí** sau reload; **(D2) key legacy luôn hiện hành** ⇒ hạ cấp build không mất dữ liệu.
Kèm: model `{left,top,width,height,maximized}` không đổi, maximized sống qua close/reopen,
hai app không ghi đè key của nhau.

**Rollback.** Revert 1 commit. Build cũ đọc `winpos:<appId>` — key mà instance #1 vẫn luôn cập
nhật ⇒ **zero data loss khi hạ cấp**.

## ADR-57 Phase 6 — `rec.state` container + `renderAppBody` dual-accept: **FROZEN** ✔

**Objective.** Dựng **CHỖ CHỨA** state per-instance trước khi di chuyển bất kỳ biến nào.

**Implemented.**
- `rec.state = {}` tại cửa tạo · `stateOf(winId)` là cửa đọc DUY NHẤT (Phase 7x sẽ seed lazy từ
  biến global hiện có).
- `renderAppBody(idOrWin, body)` — **shim dual-accept**: `windows.has(x) ? x : winOfApp(x)` ⇒
  **38 call-site giữ nguyên không sửa dòng nào**.
- Bảng `RENDERERS` tách ra; **dispatch theo appId** (`appOfWin(winId)`) thay vì `[id]` — đây là
  R1 thứ hai: `RENDERERS[winId]` sẽ `undefined` ở Phase 8. Thêm guard `if (!fn) return`.
- TDZ audit: cả 10 renderer đều là **function declaration** (hoisted) ⇒ `const RENDERERS` ở
  module scope an toàn (đã kiểm chứng từng hàm).

**Chưa di chuyển biến nào** — 21 biến global vẫn nguyên vị trí, hành vi không đổi.

**Verify** `tests/tests-verify-p6-state.mjs`: **19/19 PASS, 0 pageerror** — **cả 10 renderer**
mở & render đúng, shim nhận cả winId lẫn appId, **id lạ trong `tbPinned` không giết shell**
(R1 guard, đúng lớp lỗi fault-injection cũ), Calculator vẫn tính `7×6=42`, Explorer vẫn điều hướng.

**Rollback.** Revert 1 commit.

---

### ✅ CHECKPOINT: Phases 1–6 hoàn tất — hệ **multi-instance-capable** nhưng hành vi **y hệt** ban đầu

Tổng: 5 commit, **82/82** assertion qua 5 suite chuyên trách (P1 18 · P2 20 · P3 17 · P4 16 ·
P5 12 · P6 19 = **102**). Bất biến `winId === appId` vẫn giữ ⇒ **chưa có thay đổi nào người dùng
thấy được**, đúng hợp đồng ADR-57.

**Trước khi sang Phase 7/8, ADR-57 yêu cầu đo 3 điều chưa biết (U1–U3).** Đây là điểm dừng đã
được lên lịch trong chính bản thiết kế.

### ADR-57 — Đo U1/U2/U3 (điểm dừng đã lên lịch, trước Phase 7)

| # | Câu hỏi | Kết quả ĐO | Ảnh hưởng kế hoạch |
|---|---|---|---|
| **U1** | Renderer có **GHI** vào biến global lúc render không? | State persist **không đổi** qua 3 lần render liên tiếp không có input ⇒ **không có write quan sát được** | ✅ Phase 7x **được phép seed lazy** `stateOf()` như thiết kế — không phải seed eager |
| **U2** | `tests-lib.mjs` có gộp 2 cửa sổ cùng app không? | `__winIds()` trả **`["calc","calc"]`** (liệt kê CẢ HAI, trùng tên); `__winEl()` chỉ trả **cái ĐẦU TIÊN** | ⚠️ **Xác nhận rủi ro R14.** Phải thêm `__winEls(appId)` + phân biệt theo winId **TRƯỚC Phase 8**, nếu không suite sẽ xanh giả |
| **U3** | `wsApply` có đua với animation `opening` (240ms) không? | Trong lúc animation: `left=175px` — sau khi settle: `left=175px` ⇒ **không bị clobber** | ✅ An toàn cho cửa sổ thứ 2; không cần đổi thứ tự hydrate |

**Kết luận:** 2/3 điều chưa biết là **thuận lợi** (không cần đổi thiết kế). U2 **xác nhận** R14 đúng
như dự đoán và là **deliverable bắt buộc của Phase 8** (đã ghi trong ADR-57, không phải phát sinh mới).

**Không có mâu thuẫn kiến trúc nào được phát hiện.** ADR-57 giữ nguyên, không cần sửa.

## ADR-57 Phase 7a — Calculator state relocation: **FROZEN** ✔

**Objective.** App đầu tiên chuyển state vào `rec.state` (ít state nhất = rủi ro thấp nhất).

**Classification (theo ADR-57 §B.5).**
- **PER-INSTANCE**: `calc` (thanh ghi đang tính) · `calcHistOpen` (flyout thuộc về cửa sổ).
- **PER-APP**: `calcMode`, `calcHist`, `calcMem` — Windows cũng **chia sẻ** giữa các cửa sổ, nên
  giữ global là ĐÚNG chứ không phải bỏ sót.

**Implemented.**
- `winIdOfEl(el)` — cửa quy đổi element → winId, **dùng chung cho MỌI pha 7x** (renderer nhận
  `el`, không nhận winId).
- `calcStateOf(winId)` — seed **lazy** từ instance mặc định (U1 đã chứng minh renderer không ghi
  global lúc render nên lazy là an toàn); không có winId ⇒ trả về global (đường gọi ngoài cửa sổ).
- `renderCalc` shadow `calc`/`calcHistOpen` bằng state của instance. **Bắt được lỗi ngay khi
  implement**: 2 chỗ GHI `calcHistOpen` sẽ ném vì biến đã thành `const` shadow ⇒ định tuyến lại
  vào `cst.histOpen`.

**Verify** `tests/tests-verify-p7a-calc.mjs`: **18/18 PASS, 0 pageerror** — số học (42/5/10),
flyout History mở-đóng và hiện đúng lịch sử, **cả 3 mode ADR-52 nguyên vẹn** (5!=120, 12 AND 10=8),
memory per-app sống qua close/reopen, thanh ghi mới sau reopen tính đúng, phím tắt ADR-43 còn nguyên.

**Rollback.** Revert 1 commit; các app khác không bị ảnh hưởng (pha độc lập).

## ADR-57 Phase 7b — Settings state relocation: **FROZEN** ✔

**Objective.** Đưa trang đang xem của Settings vào `rec.state` của **cửa sổ**, giữ nguyên 100%
hành vi hiện có (bất biến `winId === appId` của Phase 1–7 vẫn đúng).

**Measured trước khi sửa (runtime, không đọc tài liệu).**

| Kịch bản | Hành vi ĐO ĐƯỢC hôm nay |
|---|---|
| Deep-link khi Settings **đã đóng** | ghi global → cửa sổ mở đúng trang đó |
| Deep-link khi Settings **đang mở** | ghi global + persist, **DOM KHÔNG đổi ngay** (`launch` đi nhánh `restoreWin`, nhánh này không gọi `renderAppBody`); trang chỉ đổi ở lần re-render kế tiếp |
| Sidebar click trong app | ghi global + `persistShell()` + re-render |
| `store.set` live-refresh | re-render Settings từ global |

Hành vi hàng 2 là **có sẵn từ trước Phase 7b** và được **giữ nguyên** — đây không phải bug do pha
này sinh ra, và ADR-57 cấm sửa hành vi trước pha feature-enable.

**Classification (theo ADR-57 §B.5).**
- **PER-INSTANCE**: `page` (trang điều hướng) — cùng lớp với `filesDir`/`expTabs`.
- **PER-APP**: `settingsToggles`, `userName`, `deviceName`, personalization, printers — Windows
  cũng chia sẻ giữa mọi cửa sổ ⇒ **giữ global là đúng**, không đụng tới.

**Implemented.**
- `settingsStateOf(winId)` — seed **lazy** `st.settings = { page: settingsPage }`; không có winId
  (render trên element đã tháo khỏi registry) ⇒ trả accessor đọc/ghi thẳng global, không ném.
- `settingsGoto(page)` — **một cửa duy nhất** cho 7 deep-link ngoài cửa sổ (2 NC_ACTIONS Wi-Fi/PC,
  1 NC_ACTIONS Print, 2 ctx desktop, 1 ctx taskbar, 1 search result `kind:'settings'`). Quy ước
  ADR-57: instance **MRU-newest** (`winOfApp`) nhận deep-link — giống Windows.
- Biến global `settingsPage` **KHÔNG bị xoá**: đổi vai thành (a) trang mặc định cho instance mới,
  (b) nguồn persist `'settingsPage'` của ADR-12/ADR-37 ⇒ hydrate/persist **không đổi một byte**.
- Self-heal trang không hợp lệ chữa **cả** instance lẫn global, giữ đúng hành vi cũ.

**Verify** `tests/tests-verify-p7b-settings.mjs`: **18/18 PASS, 0 pageerror** — điều hướng sidebar,
`.set-main` khớp trang, live-refresh không mất trang, deep-link cả khi mở lẫn khi đóng, search
provider ADR-22, persist qua reload (ADR-12/ADR-37 không hồi quy).

**Harness bug bắt được (không phải lỗi sản phẩm).** E1 ban đầu có nhánh `: true` khi không tìm thấy
surface search ⇒ **xanh giả**. Siết lại thành strict thì FAIL, truy ra selector sai: surface thật là
`#tbSearch` → `#realSearch` → `.srch-item` (không phải `#startMenu input`). Sửa harness, PASS thật.

**Rollback.** Revert 1 commit; các app khác không bị ảnh hưởng (pha độc lập).

## ADR-57 Phase 7c — Photos state relocation: **FROZEN** ✔

**Objective.** Đưa 9 biến state của Photos (`phView`/`phCur`/`phZoom`/`phFitZ`/`phRot`/`phPan`/
`phSlide`/`phCropOn`/`phCropRect`) vào một container địa chỉ hoá theo **cửa sổ**.

**Measured trước khi sửa (runtime).** Ba hành vi "sống qua close" là **có sẵn**, không phải bug:

| # | Kịch bản đo | Kết quả ĐO trước Phase 7c |
|---|---|---|
| 1 | rotate + zoom → đóng → mở lại | transform **SỐNG** (`rotate(90deg) scale(0.746094)` y hệt) |
| 2 | bật crop → đóng → mở lại | crop layer **VẪN bật** |
| 3 | slideshow đang chạy → đóng → mở lại | interval **SỐNG** và **lái luôn cửa sổ mới** (ảnh vẫn tự đổi mỗi 3s) |

**Quyết định thiết kế (hệ quả trực tiếp của phép đo).** Nếu Phase 7c cấp container **riêng** cho
mỗi cửa sổ thì cả 3 hành vi trên **đổi ngay** — vi phạm luật "hành vi phải y hệt cho tới pha
feature-enable". Vì vậy `photosStateOf()` trả về **`phState0` DÙNG CHUNG** cho mọi instance:
địa chỉ hoá đã đúng kiến trúc (mọi truy cập đi qua winId), nhưng giá trị vẫn là một ⇒ hành vi
**giống hệt theo cách xây dựng**, không phải nhờ may mắn. Phase 10 chỉ cần đổi **một dòng**
(`st.photos = phState0` → `st.photos = {...}`) để tách thật.

**Implemented.**
- `phState0` — container 9 field thay 9 biến module-scope.
- `photosStateOf(winId)` — cửa truy cập duy nhất; không có winId ⇒ trả `phState0` (không ném).
- `phS()` — 7 helper ngoài renderer (`phFindCur`, `phStopSlide`, `phResetView`, `phCropReset`,
  `phCommitCrop`, `phCommitRotation`, `phOpenExternal`) nhận state qua tham số mặc định
  `P = phS()` (instance MRU-newest) ⇒ call-site cũ **không đổi chữ ký**.
- `renderPhotos` bind `const P = photosStateOf(winIdOfEl(el))`; **87 tham chiếu** trong thân
  renderer đổi sang `P.*`, 8 lời gọi helper truyền `P` tường minh.
- Closure `setInterval` của slideshow bắt `P` ⇒ giữ đúng hành vi #3 đã đo.

**Verify** `tests/tests-verify-p7c-photos.mjs`: **24/24 PASS, 0 pageerror** — gallery→viewer,
next/prev, rotate trái/phải, 1:1 / zoom / fit, crop bật-tắt + nút Apply disabled đúng lúc,
**cả 3 hành vi "sống qua close" ở bảng trên tái lập nguyên vẹn**, slideshow tick/adopt/stop,
và seam `phOpenExternal` khi mở ảnh từ Explorer.

**3 lỗi HARNESS bắt được (không phải lỗi sản phẩm).** (a) selector `[data-name]` là **bịa** —
Explorer gắn `row.ondblclick` trực tiếp, row là `.exp-row`/`.exp-tile`; (b) tìm sidebar theo
`textContent` trúng nhầm nhãn khác ⇒ phải khớp `data-nav`; (c) `/\.png$/` **neo cuối** không khớp
vì row còn cột date/size. Sản phẩm không sửa một dòng nào cho 3 lỗi này.

**Rollback.** Revert 1 commit; các app khác không bị ảnh hưởng (pha độc lập).

## ADR-57 Phase 7d — Notepad state relocation: **FROZEN** ✔ *(critical path)*

**Objective.** Đưa document state của Notepad vào `rec.state` **THẬT SỰ theo từng cửa sổ**.
Đây là pha cuối cùng trên đường tới hạn `P1→…→P7d→P8` — Notepad là app đầu tiên được bật
multi-instance ở Phase 8, nên **không** được chia sẻ container như Phase 7c.

**Measured trước khi sửa (runtime).** Gõ text bẩn + mở Find bar → đóng → mở lại:

| Thứ | Kết quả ĐO | Nguồn thật của hành vi |
|---|---|---|
| buffer bẩn `DIRTY-WORK-123` | **sống** | `npSession` persist (ADR-14 hot-exit) — đo được `{"file":null,"buf":"DIRTY-WORK-123"}` |
| dirty marker ● | **sống** | derived từ buffer |
| Find bar đang mở | **sống** | biến module `npFind` |

**Kết luận quan trọng:** hot-exit **KHÔNG** đến từ biến module mà từ `npSession` ⇒ tách container
per-window **không** phá hot-exit (instance mới hydrate lại từ `npSession` y hệt). Chỉ trạng thái
Find bar là do biến module.

**Classification (ADR-57 §B.5).**
- **PER-INSTANCE**: `buf` (working buffer) · `file` (document binding) · `find` (Find/Replace bar).
- **PER-APP**: `npView` (zoom/wrap/font/statusBar) — Windows chia sẻ giữa mọi cửa sổ Notepad.

**Implemented.**
- `npState0` + `notepadStateOf(winId)` + `npS()` (instance MRU-newest cho helper ngoài renderer).
- **Quy tắc seed TẤT ĐỊNH, không phụ thuộc thứ tự mở/đóng:** instance **PRIMARY**
  (`wsIsPrimary(winId)` — không có `#` hoặc hậu tố `1`) dùng chung `npState0` ⇒ với một cửa sổ,
  hành vi y hệt hôm nay **kể cả sau close→reopen** (Find bar vẫn mở lại — đã đo). Instance thứ
  hai trở đi (chỉ tồn tại từ Phase 8) nhận container **sạch**, mở Untitled.
- 5 helper (`npFindFile`, `npDiskText`, `npIsDirty`, `npPersistSession`, `npGuardExternal`) nhận
  state qua tham số mặc định ⇒ call-site cũ không đổi chữ ký.
- `renderNotepad` bind `const P = notepadStateOf(winIdOfEl(el))`; **64 tham chiếu** đổi sang `P.*`.
- `P.file` seed lazy từ global `notepadFile` (nguồn hydrate ADR-14 chạy trước mọi render);
  **cả hai chỗ ghi** (`doSaveAs`, `openDoc`) **mirror ngược lại global** vì `persistShell()` đọc
  global ⇒ persist `'notepadFile'` không đổi một byte.

**Verify** `tests/tests-verify-p7d-notepad.mjs`: **17/17 PASS, 0 pageerror** — buffer/dirty/title,
Find bar + đếm match, **cả 3 hành vi hot-exit ở bảng trên tái lập nguyên vẹn**, Save as… ghi file
thật + mirror global, mở file từ Explorer qua `npOpenExternal`, và hot-exit sống qua reload.

**2 lỗi HARNESS bắt được (không phải lỗi sản phẩm).** Nhãn menu thật là **`Save as…`** (chữ
thường + ellipsis) chứ không phải `Save As`; và matcher nút `/save|ok/i` quá rộng ⇒ siết thành
`/^Save$/i`. Sản phẩm không sửa dòng nào cho hai lỗi này.

**Rollback.** Revert 1 commit; các app khác không bị ảnh hưởng.

> **Đường tới hạn DEP-1 đã thông:** P1→P2→P3→P4→P5→P6→P7d hoàn tất. Phase 8 chỉ còn chờ hai
> cổng chặn đã ghi trong ADR-57: `tests-lib.mjs` phải có `__winEls(appId)` (R14/U2) và 4 vị trí
> `APPS[<id suy từ cửa sổ>]` còn lại (R1) phải sạch.

## ADR-57 Phase 8 — Multi-instance cho Notepad: **FROZEN** ✔ · **DEP-1 ĐÃ ĐƯỢC SỬA**

**Objective.** Giao bản vá THẬT của DEP-1 với bán kính ảnh hưởng nhỏ nhất có thể. Đây là thay đổi
**ĐẦU TIÊN người dùng nhìn thấy** trong toàn bộ ADR-57.

**Hai cổng chặn của ADR-57 — đã thông trước khi merge.**

| Cổng | Yêu cầu | Trạng thái |
|---|---|---|
| **R14 / U2** | `tests-lib.mjs` phải phân biệt được nhiều cửa sổ cùng app | ✅ thêm `__winEls(appId)` + `__winCount(appId)`; `__winEl` giữ nguyên cho 50+ suite cũ |
| **R1** | Không còn `APPS[<id suy từ cửa sổ>]` | ✅ 4 vị trí cuối (Alt+Tab, Task View, snap assist, taskbar preview) đi qua `winTitleOf(winId)` → `appOfWin` |

**Implemented.**
- `APPS.notepad.multiInstance = true` — **rollback = đổi cờ về `false`, KHÔNG cần revert code.**
- `launch(id, opts)` nhận cả appId lẫn winId + `{ newInstance }`. Thứ tự phân giải:
  `newInstance` **thắng tất cả** → winId chỉ đích danh → instance MRU-newest.
- **Cấp winId:** cửa sổ ĐẦU TIÊN của một app vẫn giữ `winId === appId` (mọi khoá persist
  appId-keyed và toàn bộ bất biến Phase 1–7 nguyên vẹn); từ cửa sổ thứ hai mới sinh `appId#n`.
  Đây là chỗ **DUY NHẤT** bất biến bị phá — có chủ đích, đúng một lần.
- `winId` được cấp **TRƯỚC** `wsGet`/`wsApply` (geometry đọc theo cửa sổ, Phase 5 dual-key).
- Taskbar **gộp theo app** đúng Windows: N cửa sổ Notepad = **một** nút, có chỉ báo `.stacked`
  và tooltip `(N windows)`.
- Seam mở cửa sổ mới: `File > New window` (trước đây là stub `disabled: true`) và `Ctrl+Shift+N`
  — nhánh Shift đặt **trước** nhánh `Ctrl+N` vì `e.key` khi giữ Shift là `'N'`.

**BUG bắt được ngay khi implement (không phải lỗi có sẵn).** Điều kiện đích ban đầu đặt
`windows.has(id)` **trước** `wantNew` ⇒ `launch('notepad',{newInstance:true})` trúng cửa sổ đang mở
rồi đi nhánh `restoreWin` ⇒ **không bao giờ có cửa sổ thứ hai** (đo được: sau Ctrl+Shift+N vẫn 1
cửa sổ). Sửa thứ tự ưu tiên; đo lại: 2 cửa sổ.

**Verify** `tests/tests-verify-p8-multiinstance.mjs`: **22/22 PASS, 0 pageerror** — New window tạo
cửa sổ thứ hai, **hai buffer độc lập hoàn toàn** (sửa cửa sổ 1 không đụng cửa sổ 2), Find bar
per-instance, taskbar gộp + stacked, **Task Manager thấy 2 process Notepad**, đóng một cửa sổ
không giết cửa sổ kia, **app chưa bật cờ (Calculator/Settings) vẫn đơn cửa sổ**, Alt+Tab và Task
View không sinh nhãn `undefined` với winId chứa `#`.

**CHECKPOINT DI TRÚ KIẾN TRÚC (ADR-57 quy định chạy validation toàn diện tại đây).**
6 suite bắt buộc của Phase 8 — **288/288 PASS, 0 pageerror**:

| Suite | Kết quả |
|---|---|
| `verify-npkeys` (ADR-38) | 23/23 |
| `verify-npguard` (save-guard xuyên subsystem) | 25/25 |
| `verify-print` (ADR-36) | 32/32 |
| `verify-audit-fixes` (production audit) | 31/31 |
| `verify-vdesk` (ADR-34) | 56/56 |
| `verify-input` (ADR-31) | 121/121 |

**Rollback.** `APPS.notepad.multiInstance = false` — một cờ, không revert code.

## ADR-57 Phase 9 — Taskbar grouping UI: **FROZEN** ✔

**Objective.** Nút taskbar gộp theo app đúng Windows cho N instance.

**Measured.** Phase 8 đã giao phần *chỉ báo* (một nút + `.stacked` + tooltip `(N windows)`).
Phần còn lại của Phase 9 là **máy trạng thái click** và **danh sách instance khi hover** — cả hai
đang đọc `windows.get(id)` với `id` lấy từ `data-l`, mà từ Phase 8 `data-l` mang **appId**.

**Implemented.**
- `showTbPreview(anchor, idOrIds)` nhận một winId **hoặc mảng winId**. **N==1 dựng ĐÚNG markup cũ**
  (một `.tbp-head` + một `.tbp-thumb`, không class `multi`) ⇒ hợp đồng "không diff hình ảnh" của
  ADR-57 được giữ; N>1 dựng `.tb-preview.multi` với mỗi instance một `.tbp-item`.
- Thumbnail vẫn là **clone DOM thật** của từng cửa sổ (không đổi cơ chế ADR-3), chỉ khác là lặp
  qua danh sách.
- **Máy trạng thái ADR-3 giữ NGUYÊN VĂN cho N≤1**: not-running→launch · minimized→restore ·
  running-not-focused→bring-to-front · focused→minimize, **kể cả** hai AUDIT-FIX bug A/bug C.
  Chỉ thêm một nhánh **đứng trước**: `N>1 → hiện danh sách instance` (đúng Windows, không
  minimize mù cả nhóm).
- Hover gom `winsOfApp(appId).filter(vdeskOnCur)` ⇒ tôn trọng ADR-34 (desktop ảo).
- Đóng một instance từ preview ⇒ preview **vẽ lại danh sách còn lại** thay vì đóng hẳn.
- Jump list nhận biết nhóm: thêm `New window` khi app bật cờ, và `Close all N windows` khi N>1
  (N==1 vẫn là `Close window` nguyên như cũ).

**Verify** `tests/tests-verify-p9-grouping.mjs`: **19/19 PASS, 0 pageerror**.
Suite bắt buộc của Phase 9: `verify-audit-fixes` **31/31** (máy trạng thái taskbar) ·
`verify-dragdrop` **15/15** (thả file lên nút taskbar) — **46/46, 0 pageerror**.

**Rollback.** Revert 1 commit; nhóm biến mất, các instance vẫn tới được bằng Alt+Tab.

## ADR-57 Phase 7e — Terminal state relocation: **FROZEN** ✔

**Objective.** Đưa tập tab của Terminal vào `rec.state` của cửa sổ.

**Measured.** State thật của Terminal nhỏ hơn ước lượng trong ADR-57 (27 uses): chỉ `termTabs` +
`termActive`, tập trung trong 3 hàm (`termInitTabs`, `persistTermTabs`, `renderTerminal`). Lần quét
đầu báo `psExec` cũng chạm hai biến này — **đo lại theo biên hàm thật thì không có** (khai báo nằm
ngay dưới `psExec` nên rơi vào cửa sổ quét). Không sửa gì trong `psExec`.

**Classification (ADR-57 §B.5).**
- **PER-INSTANCE**: `tabs` + `active` — mỗi cửa sổ Terminal có bộ tab riêng, đúng Windows Terminal.
- **PER-APP**: `termHist` (chính comment cũ của ADR-13 ghi *"termHist CHUNG"*), `termLog`
  (khoá persist tương thích ngược).

**Implemented.** `termState0` + `terminalStateOf(winId)` + `termS()`; `termInitTabs`/
`persistTermTabs` nhận state qua tham số mặc định; `renderTerminal` bind `P` và đổi **13 tham
chiếu** + 7 lời gọi `persistTermTabs(P)`. Dùng lại **quy tắc seed tất định của Phase 7d**
(`wsIsPrimary`) ⇒ hành vi một-cửa-sổ y hệt kể cả sau close→reopen.

**Verify** `tests/tests-verify-p7e-terminal.mjs`: **16/16 PASS, 0 pageerror** — echo/pwd, tab thứ
hai, **log riêng từng tab**, **cwd riêng từng tab**, `termHist` dùng chung giữa các tab (hợp đồng
ADR-13 cũ), đóng tab, persist qua close→reopen **và** qua reload, Terminal vẫn đơn cửa sổ.

**Rollback.** Revert 1 commit.

## ADR-57 Phase 7f — VS Code state relocation: **FROZEN** ✔

**Objective.** Đưa tab bar + tài liệu đang mở của VS Code vào `rec.state` của cửa sổ.

**Classification (ADR-57 §B.5) — bản đo, không phải phỏng đoán.**
- **PER-INSTANCE**: `tabs` (danh sách tab) + `open` (tab active) — đúng VS Code thật: mỗi window
  có tab bar riêng.
- **PER-APP** (giữ global, KHÔNG đụng): `ideBuffers` (nội dung file dùng chung — sửa ở cửa sổ này
  thì cửa sổ kia thấy, đúng VS Code), `cmStates`/`cmView` (editor create-once của ADR-8),
  `ideExpanded`, `ideWrap`, `ideSidebarOn`, `idePanel`, `ideActivity`, `ideUntitledN`, `ideOutLog`,
  khoá persist `ideState`.

**Implemented.** `ideState0` + `ideStateOf(winId)` + `ideS()`, quy tắc seed tất định `wsIsPrimary`
như 7d/7e. Đổi **95 tham chiếu** `ideTabs`/`ideOpen` → `P.tabs`/`P.open` trong 5 hàm
(`ideHydrate` 16, `persistIde` 3, `ideOpenExternal` 3, `openVsPalette` 4, `renderCode` 70) và
định tuyến **15** lời gọi `persistIde(P)` bên trong renderer để không rơi về MRU. `jumpList` của
registry đọc qua `ideS().tabs`. `openVsPalette` nhận `el` nên tự phân giải đúng instance.

**Verify** `tests/tests-verify-p7f-vscode.mjs`: **13/13 PASS, 0 pageerror** — mount `.ide`,
workspace tree, mở 2 file → 2 tab, chuyển tab, đóng tab, seam `ideOpenExternal` từ Explorer,
hot-exit qua close→reopen **và** qua reload, VS Code vẫn đơn cửa sổ.
Suite bắt buộc của 7f: `verify-appkeys` **17/17, 0 pageerror**.

**1 lỗi HARNESS bắt được.** Selector tree/tab là `[data-file]` và `[data-x]`, không phải
`[data-f]`/`[data-tabx]` như suite viết ban đầu. Sản phẩm không sửa dòng nào.

**Rollback.** Revert 1 commit.

## ADR-57 Phase 7g — Edge + Explorer state relocation: **FROZEN** ✔ *(rủi ro cao nhất)*

**Objective.** Bề mặt LỚN NHẤT của ADR-57 (231 uses; ADR-57 xếp cuối cùng có chủ đích).

**Measured — điểm mấu chốt quyết định thiết kế.** State của Explorer bị đọc-ghi bởi các dịch vụ
**mức SHELL không có ngữ cảnh cửa sổ**: `navTo()` (Photos "Open containing folder", search,
desktop, Terminal đều gọi), `doUndo`/`doRedo` (ADR-42), `persistShell()`, `hydrateShellState()`,
`expTabsEnsure()`. Edge tương tự với `edgeSessionGet`/`edgeActiveTab`/`wireStartPower`.
Ép các hàm đó nhận `winId` sẽ phải sửa hàng chục call-site **NGOÀI** Explorer/Edge ⇒ vi phạm luật
"chỉ đụng subsystem của pha này".

**Quyết định: container của pha này là PROXY, không phải bản sao.** `filesProxy0`/`edgeProxy0`
dùng getter/setter trỏ thẳng vào biến module. Địa chỉ hoá đã đúng kiến trúc (mọi truy cập của
renderer đi qua `filesStateOf(winIdOfEl(el))` / `edgeStateOf(...)`), nhưng giá trị vẫn là một ⇒
hành vi một-cửa-sổ **giống hệt theo cách xây dựng**. Instance thứ hai (chỉ tồn tại nếu Phase 10
bật cờ) nhận ô nhớ riêng.

**Implemented.**
- Edge: `edgeProxy0` + `edgeStateOf` + bind trong `renderEdge` (3 tham chiếu `edgeSession`).
  PER-APP giữ nguyên: `edgePage`/`edgeURL` (*external-intent seam* của ADR-17A), `edgeHist`,
  `edgeFavs`, `edgeSettings`, `edgeDls`, `edgeInPrivate`.
- Explorer: `filesProxy0` (7 field) + `filesStateOf`; `renderFiles` **108 tham chiếu** và
  `wireExplorerNav` **20 tham chiếu** đổi sang `P.*`.

**Verify** `tests/tests-verify-p7g-edge-explorer.mjs`: **21/21 PASS, 0 pageerror**.
6 suite rủi ro cao ADR-57 chỉ định — **142/142, 0 pageerror**: `verify-exptabs` 30/30 ·
`verify-exptabs2` 19/19 · `verify-viewopts` 22/22 · `verify-contentsearch` 20/20 ·
`verify-zip` 35/35 · `verify-inprivate` 16/16.

**Một FAIL được truy tới tận gốc và chứng minh là KHÔNG phải hồi quy.** F1 ("Open containing
folder" không đổi breadcrumb ngay) — revert về `desktop.pre-p7g.bak` rồi đo lại: **kết quả y hệt**;
chạy 3 lần trên code mới thì 2/3 lần trùng baseline ⇒ đây là **đua thời gian có sẵn**, cùng lớp
với deep-link Settings ở Phase 7b (`launch` trên cửa sổ đang mở đi nhánh `restoreWin`, nhánh này
không gọi `renderAppBody`). Sửa **assertion** để kiểm hợp đồng (state đã đổi + đúng sau re-render)
thay vì kiểm thời điểm; **không sửa sản phẩm**.

**3 lỗi HARNESS khác.** Nút Back/Forward là `#xBack`/`#xFwd`; tab Edge là `.edge-tab` (không phải
`.etab`); thanh tab Explorer **chỉ hiện khi ≥2 tab** (ADR-40) nên phải `Ctrl+T` trước khi đếm.

**Rollback.** Revert 1 commit.

## ADR-57 Phase 10 — Bật multi-instance cho các app còn lại: **FROZEN** ✔

**Objective.** Mỗi app là một release riêng: bật cờ, chạy suite của app đó, ship.
Thứ tự ADR-57: Photos → Terminal → VS Code → Explorer/Edge.

**Đã BẬT (`multiInstance: true`).**

| App | Điều kiện | Bằng chứng tách instance (đo được) |
|---|---|---|
| **Photos** | 7c + **tách container** | cửa sổ 1 ở VIEWER, cửa sổ 2 mở ở GALLERY |
| **Terminal** | 7e | `echo SECOND-WINDOW-ONLY` chỉ vào log cửa sổ 2, cửa sổ 1 sạch |
| **VS Code** | 7f | cửa sổ 1 giữ tab, cửa sổ 2 khởi đầu 0 tab |

Với Photos, đây chính là **"một dòng"** mà Phase 7c đã hẹn: `st.photos = phState0` →
`wsIsPrimary(winId) ? phState0 : {…}`. Instance PRIMARY vẫn dùng `phState0` nên **3 hành vi
sống-qua-close đã đo ở 7c không đổi**.

**KHÔNG bật — viện dẫn TIÊU CHÍ ABORT của ADR-57: `Explorer`, `Edge` giữ `multiInstance:false`
vĩnh viễn (cho tới khi có ADR mới).**
Lý do **đo được**, không phải phỏng đoán: container 7g của hai app này là **proxy** vào biến
module, mà các dịch vụ **mức shell** ghi thẳng vào biến đó không qua cửa sổ nào —
`navTo()` (dòng `filesDir = path; navBack.push(...)`), `expTabApply()` (`filesDir = t.dir;
navBack = …`), `expTabsEnsure()`, `hydrateShellState()`. Bật cờ ⇒ cửa sổ Explorer thứ hai sẽ bị
cửa sổ thứ nhất **kéo theo** mỗi lần điều hướng. ADR-57 §7g đã ghi sẵn quyền này:
*"if 7f or 7g cannot hold its suites at 100%, that app keeps `multiInstance:false` and the
migration still ships."* Đây là **giới hạn đã biết**, không phải lỗi.

**Verify** `tests/tests-verify-p10-enable.mjs`: **22/22 PASS, 0 pageerror** — bao gồm cả hai
assertion **phủ định** chứng minh Explorer/Edge không có mục "New window" và vẫn đúng một cửa sổ.
Suite riêng của từng app đã bật — **82/82, 0 pageerror**: `verify-photoedit` 21/21 ·
`verify-photocrop` 22/22 · `verify-pipeline` 22/22 · `verify-appkeys` 17/17.

**Rollback.** Mỗi app một cờ độc lập; đổi `false` là xong, không revert code.

## ADR-57 Phase 11 — Validation toàn diện & FREEZE: **FROZEN** ✔ · **ADR-57 HOÀN TẤT**

**Objective.** Chạy validation đầy đủ rồi chuyển ADR-57 PROPOSED → FROZEN.

### Kết quả regression TOÀN BỘ (30 suite có trước ADR-57 — chưa suite nào chạy kể từ khi di trú bắt đầu)

| Suite | Kết quả | Suite | Kết quả |
|---|---|---|---|
| appkeys | 17/17 | photocrop | 22/22 |
| audit-fixes | 31/31 | photoedit | 21/21 |
| calckeys | 16/16 | pipeline | 22/22 |
| calcmodes | 36/36 | print | 32/32 |
| contentsearch | 20/20 | printers | 33/33 |
| deskkeys | 17/17 | snapnav | 23/23 |
| dragdrop | 15/15 | snip | 22/22 |
| exptabs | 30/30 | undoredo | 33/33 |
| exptabs2 | 19/19 | vdesk | 56/56 |
| **fault** (fault injection) | **53/53** | viewopts | 22/22 |
| inprivate | 16/16 | winz | 16/16 |
| **input** (ADR-31) | **121/121** | zip | 35/35 |
| lockkeys | 22/22 | menuaccel | 27/27 |
| npguard | 25/25 | npkeys | 23/23 |
| paint | 20/20 | persist-race | 20/20 |

**TỔNG: 30/30 suite PASS · 865/865 assertion · 0 FAIL · 0 pageerror.**

### Kết quả 17 suite của chính ADR-57

P1 18/18 · P2 20/20 · P3 17/17 · P4 16/16 · P5 12/12 · P6 19/19 · P7a 18/18 · P7b 18/18 ·
P7c 24/24 · P7d 17/17 · P7e 16/16 · P7f 13/13 · P7g 21/21 · P8 22/22 · P9 19/19 · P10 22/22
**= 292/292 assertion, 0 FAIL, 0 pageerror.**

### Tổng kết ADR-57

**TOÀN HỆ: 1157/1157 assertion PASS, 0 pageerror.** DEP-1 đã được sửa và ship.

**Mô hình định danh cuối cùng (đúng như §B.1 của Proposal).**
`App (appId)` · `Instance (winId = appId | appId#n)` · `Process (pid, 1:1 với winId)` ·
`Session (winpos:<appId> + winpos:<winId>, dual-key)`.
Cửa sổ ĐẦU TIÊN của mọi app giữ `winId === appId` ⇒ toàn bộ khoá persist appId-keyed
(`deskIconPos`, `tbPinned`, `startPinned`, `winpos:*`, `npSession`, `edgeState2`, `termTabs2`,
`ideState`, `phState`, `expTabs`) **không đổi một byte**; profile cũ nạp thẳng, profile mới vẫn
đọc được bởi bản cũ (downgrade-safe — đã đo ở P5).

**Trạng thái multi-instance cuối cùng.**

| App | multiInstance | Ghi chú |
|---|---|---|
| Notepad | ✅ true | bản vá DEP-1 (Phase 8) |
| Photos | ✅ true | Phase 10 |
| Terminal | ✅ true | Phase 10 |
| VS Code | ✅ true | Phase 10 |
| Explorer | ❌ false | tiêu chí ABORT — xem "Giới hạn đã biết" |
| Edge | ❌ false | tiêu chí ABORT |
| Calculator / Settings / Paint / Task Manager | ❌ false | không có nhu cầu; state đã sẵn sàng nếu cần |

**Giới hạn đã biết (ghi nhận, KHÔNG phải lỗi).**
1. **Explorer/Edge đơn cửa sổ.** Container Phase 7g là *proxy* vào biến module vì các dịch vụ
   mức shell (`navTo`, `expTabApply`, `expTabsEnsure`, `hydrateShellState`) ghi thẳng vào đó.
   Bật cờ ⇒ cửa sổ thứ hai bị cửa sổ thứ nhất kéo theo. Muốn bật cần một ADR riêng cho việc
   **window-scope hoá `navTo`** — nằm ngoài phạm vi ADR-57.
2. **Photos chia sẻ state giữa PRIMARY và các instance sau ở 3 hành vi sống-qua-close** (rotate/
   zoom, crop mode, slideshow interval) — cố ý, để không đổi hành vi đã đo.
3. **Deep-link vào cửa sổ đang mở không repaint ngay** (`launch` → `restoreWin` không gọi
   `renderAppBody`). Có sẵn từ trước ADR-57, đã đo ở cả Phase 7b và 7g; ADR-57 cấm sửa hành vi
   ngoài phạm vi nên **giữ nguyên**.
4. `vdeskAssign()` (~dòng 436) là **dead code** đã ghi nhận từ Phase 1, chưa xoá (ngoài phạm vi).

**ADR-57: PROPOSED → FROZEN.**

## ADR-58 — Time & language (Settings page cho ADR-30): **FROZEN** ✔

**Chọn theo thuật toán xếp hạng.** Quét toàn bộ codebase, so với Windows 11: shell/WM/10 app đã
đầy đủ (Start, Search, Task View, Alt+Tab, NC, Quick Settings, Snap, vdesk, jump list, Run,
Win+X, resize, lock…). Khe hở còn lại lớn nhất là **Settings chỉ có 8/11 mục** của Win11.
Trong 3 mục thiếu, **Time & language** thắng vì *architectural leverage*: **ADR-30 (Clock & Time
Service) đã tồn tại đầy đủ** với `clockGet/clockSet/format24/locale/timezone` nhưng **KHÔNG có UI
nào chạm tới** ⇒ giá trị người dùng cao, rủi ro thấp, thuần additive.

**Đo trước khi làm (chứng minh năng lực thực sự thiếu).**

| Phép đo | Kết quả |
|---|---|
| `SETTINGS_PAGES` | 8 trang, **không** có `time` |
| Tìm "time" / "24" trong Settings | **0 kết quả** |
| `uiGet('clockState')` | **`null`** — chưa từng được ghi ⇒ không đường nào đổi được |
| Đồng hồ khay | `9:05 AM` — 12 giờ cứng, không đổi được |
| `clockState.timezone` | có trong `CLOCK_DEFAULTS` từ ADR-30 nhưng **không hàm nào đọc** (trường chết) |

**Implemented.**
- `SETTINGS_PAGES` += `time` (registry ADR-12 ⇒ sidebar **và** search ADR-22 tự có, không sửa logic).
- Trang `time`: múi giờ · công tắc 24 giờ · công tắc "tự động" · regional format · xem trước.
- `TZ_LIST` (7 múi) + `LOCALE_LIST` (6 locale) + `tzOffsetOf()`.
- **`clockShift(t)`** nối `timezone` vào **đúng formatter duy nhất** `clockFormat` ⇒ mọi surface
  thời gian (khay, lịch, Explorer Modified, NC) hưởng chung, **không sinh formatter thứ hai**.
  `clockRelative` vẫn dùng `clockNow()` thô nên khoảng cách thời gian không bị lệch.
- Handler chỉ gọi `clockSet()`; trang **không giữ state riêng**.

**BUG THẬT bắt được — dead code có sẵn bị đánh thức.** Sau khi thêm công tắc, `format24` bật lên
`true` rồi tắt lại thành **`null`** thay vì `false`. Truy: đã có sẵn một handler `#setClk24` từ
ADR-30 nằm ở khối khác — nhưng **chưa trang nào render id đó**, nên nó là **dead code chưa từng
chạy**. ADR-58 tạo ra đúng id ấy ⇒ handler cũ nổ **sau** handler mới và ghi đè. Đã **xoá handler
chết**, gộp logic 24h về một chỗ. (Chứng minh không phải lỗi tầng persist: `uiSet(k,false)` →
`uiGet` trả đúng `false`.)

**1 lỗi HARNESS.** E1 assert "UTC+00:00 phải khác local" — máy chạy test ở **UTC+0** (đo bằng
`date`) nên hai giá trị trùng nhau **hợp lệ**; đổi sang `UTC-05:00`.

**Verify** `tests/tests-verify-adr58-time.mjs`: **29/29 PASS, 0 pageerror**.

**Checkpoint (chạm formatter dùng chung).** `verify-printers` 33/33 · `verify-audit-fixes` 31/31 ·
`verify-exptabs` 30/30. `verify-printers` ban đầu 32/33 vì assert **cứng** `pages.length === 8`;
ý định thật của nó là "thêm printers, không mất trang cũ" ⇒ sửa **assertion** cho đúng ý định
(liệt kê tên trang + `>= 8`), **không sửa sản phẩm**.

**Rollback.** Gỡ 1 entry registry + 1 nhánh `time:` + khối handler; `clockShift` trả nguyên khi
`timezone==='local'` nên vô hại.

## ADR-59 — Accessibility: **FROZEN** ✔

**Chọn theo xếp hạng.** Sau ADR-58, khe hở Tier-2 còn lại lớn nhất là **Accessibility** — mục
Settings mà Windows 11 có còn simulator thì không (đo: `grep` textScale/highContrast/cursorSize/
reduceMotion = **0** ở cả `desktop.js` lẫn `index.html`).

**Đo trước khi làm — chọn cơ chế bằng THỰC NGHIỆM, không phỏng đoán.** Ba phương án phóng chữ:

| PA | Cách | Kết quả ĐO | Kết luận |
|---|---|---|---|
| A | `zoom` trên `#screenEl` | `#screenEl` **1426→1782px**, taskbar 1420→1776 | ❌ phá hình học màn hình |
| B | `font-size` gốc | chữ **12.5px không đổi** | ❌ vô tác dụng: 238 chỗ đặt `font-size` bằng **px tuyệt đối** |
| C | biến CSS `--tscale` nhân vào `em` của các lớp chữ | chữ **12.5→17.5px**, `#screenEl`/taskbar/canvas **giữ nguyên** | ✅ **chọn** |

**Implemented.** Cùng khuôn ADR-12 (`applySettingsToggles`): **một khoá persist** `a11yState` +
**một effect provider** `a11yApply()` bật/tắt class trên `#screenEl`. Không app nào phải sửa.
- `a11yHydrate/a11yGet/a11ySet/a11yApply` — service nhỏ, chống state hỏng (`typeof !== object` →
  default), kẹp `textScale` trong 100–200.
- Trang Settings `access`: text size (slider + ô chữ mẫu) · high contrast · large pointer ·
  focus ring · reduce motion.
- CSS: `.a11y-text` (nhân `--tscale`) · `.a11y-hc` (nền đen/chữ vàng/viền rõ, **không đụng canvas
  3D**) · `.a11y-cursor` (con trỏ SVG 48px) · `.a11y-focus` (viền focus dày).
- **Reduce motion TÁI DÙNG đúng class `no-animations` của ADR-12**, không tạo cơ chế thứ hai; khi
  tắt thì trả quyền lại cho toggle Animation effects sẵn có.
- Khôi phục lúc boot ngay cạnh `applySettingsToggles()`.

**Verify** `tests/tests-verify-adr59-a11y.mjs`: **32/32 PASS, 0 pageerror** ngay lần chạy đầu —
gồm 3 assertion **phủ định** chứng minh phương án C không phá gì: `#screenEl` giữ nguyên kích
thước, taskbar giữ nguyên bề rộng, canvas 3D còn sống.

**Rollback.** Gỡ 1 entry registry + 1 nhánh `access:` + khối handler + khối CSS; `a11yApply()`
không class nào bật ⇒ vô hại.

## ADR-60 — Notepad tabs (Win11): **FROZEN** ✔

**Chọn theo xếp hạng.** Quét lại sau ADR-59: Task Manager đã có 6/7 tab, Explorer/Paint/Edge/Calc
đầy đủ. Khe hở điểm cao nhất là **tab của Notepad** — tính năng chủ lực của Notepad Win11, đo
được là **hoàn toàn chưa có** (`grep npTabs|np-tabs|data-nptab` = 0; runtime: `.np-tabs` không tồn
tại). Leverage cao vì **ADR-57 Phase 7d đã đưa `buf`/`file`/`find` vào `rec.state` theo cửa sổ** —
đúng nền móng mà tab cần.

**Implemented — không sửa một dòng nào của 5 helper ADR-14.**
- `P.tabs[]` thành **source of truth** mới; `P.buf`/`P.file`/`P.find` biến thành **accessor**
  (`Object.defineProperties`) trỏ vào tab đang active ⇒ `npIsDirty`, `npDiskText`, `npFindFile`,
  `npPersistSession`, `npGuardExternal` và **mọi call-site cũ chạy nguyên văn**.
- `npNewTab()` giữ đúng ngữ nghĩa `undefined` = "chưa seed từ `notepadFile`" (hợp đồng 7d), khác
  `null` = Untitled — **không** dùng `??` cho `file`.
- `npTabDirty(t)` — dirty của **một tab bất kỳ** (nhãn tab hiện ● kể cả khi không active), dùng
  lại đúng quy tắc *derived* của ADR-14, không thêm cờ dirty rời.
- Thanh tab **ẩn khi chỉ 1 tab** (Notepad thật + cùng quy ước ADR-40).
- Thao tác: `npSwitchTab` / `npNewTabOp` / `npCloseTab` (**save-guard ADR-14 áp cho đúng tab bị
  đóng**, kể cả tab không active; luôn còn ≥1 tab). Phím: **Ctrl+T · Ctrl+W · Ctrl+Tab /
  Ctrl+Shift+Tab**; menu **File > New tab**.
- CSS tab dùng chung ngôn ngữ hình ảnh với tab Explorer ADR-40, có biến thể dark theme.

**BUG THẬT bắt được.** Sau Save As, nhãn tab vẫn là `Untitled ●`. Nguyên nhân: `doSave`/`doSaveAs`
của ADR-14 **cố ý refresh TỪNG PHẦN** (`refreshTitle`) để giữ buffer + undo + caret, nên thanh tab
mới không bao giờ được cập nhật. Thêm `refreshTabs()` cập nhật **tại chỗ** và nối vào
`refreshTitle()` — giữ nguyên triết lý partial-refresh, không dựng lại DOM.

**GIỚI HẠN ĐÃ BIẾT (có sẵn, KHÔNG phải do ADR-60).** Mở **cửa sổ Notepad mới** khi cửa sổ cũ có
buffer bẩn ⇒ cửa sổ mới **hydrate lại từ `npSession`** và nhân đôi nội dung. Đã chứng minh bằng
revert: chạy cùng probe trên `desktop.pre-adr60.bak` (code ADR-57 P8) cho **kết quả y hệt**
`buffers = ["SOLO","SOLO"]`. Đây là tương tác ADR-14 (hot-exit) × ADR-57 P8 (multi-window); cần
một ADR riêng để `npSession` khoá theo winId. ADR-60 chỉ khẳng định **mỗi cửa sổ có bộ tab riêng**.

**Verify** `tests/tests-verify-adr60-nptabs.mjs`: **25/25 PASS, 0 pageerror**.
Suite sở hữu Notepad: `verify-npkeys` **23/23** · `verify-npguard` **25/25** · `verify-print`
**32/32** — **80/80, 0 pageerror**.

**Rollback.** Revert 1 commit; accessor biến mất, `npState0` trở lại object phẳng.

## ADR-61 — Session restore ownership (sửa lỗi nhân đôi phiên): **FROZEN** ✔

**Chọn theo xếp hạng.** ADR-60 làm lộ một **lỗi đúng-sai trong hạ tầng dùng chung** (Tier 3) —
điểm cao hơn mọi tính năng ứng dụng còn lại.

**Đo trước khi sửa — xác định BÁN KÍNH THẬT trên cả 4 app đã bật multi-instance:**

| App | Đo được trước ADR-61 | Kết luận |
|---|---|---|
| **Notepad** | `buffers = ["NP-DIRTY","NP-DIRTY"]` | ❌ nhân đôi tài liệu chưa lưu |
| **Terminal** | `has mark = [true,true]` | ❌ nhân đôi log phiên |
| VS Code | `tabs = [1,0]` | ✅ vốn đã đúng (từ 7f) |
| Photos | `viewer = [true,false]` | ✅ vốn đã đúng (Phase 10) |

**Nguyên nhân gốc.** Hot-exit của mỗi app (`npSession`, `termTabs2`, `ideState`, `phState`,
`edgeState2`) là **session của APP — chỉ có MỘT bản**. Trước ADR-57 mỗi app chỉ một cửa sổ nên
"khôi phục session" ≡ "khôi phục cửa sổ đó". Từ Phase 8/10, cửa sổ **thứ hai** chạy đúng đoạn
hydrate ấy ⇒ nhân bản tài liệu của cửa sổ thứ nhất. (Đã ghi nhận ở ADR-60 là giới hạn đã biết và
chứng minh có sẵn bằng revert; ADR-61 sửa tận gốc.)

**Implemented — MỘT quy tắc, dùng lại identity sẵn có.**
- `sessionRestoreAllowed(winId)` = `wsIsPrimary(winId)` (ADR-57 Phase 5) ⇒ **không sinh khái niệm
  identity thứ hai**.
- **Đọc**: chỉ instance PRIMARY khôi phục session đã lưu — Notepad (`npSession`) và Terminal
  (`termTabs2`). Cửa sổ thứ hai mở **phiên mới**, đúng Windows.
- **Ghi (đối xứng, quan trọng không kém)**: `npPersistSession`/`persistTermTabs` **bỏ qua** khi
  không phải primary — nếu không, cửa sổ thứ hai sẽ **đè mất** tài liệu chưa lưu của cửa sổ thứ
  nhất. 14 call-site trong 2 renderer truyền `winIdOfEl(el)`.
- `TERM_BANNER` tách thành hằng số: nhánh "phiên mới" **không** được dùng `termLog` vì
  `persistTermTabs` liên tục ghi log tab active vào biến đó ⇒ vẫn rò sang cửa sổ mới.

**Verify** `tests/tests-verify-adr61-session.mjs`: **16/16 PASS, 0 pageerror** — gồm 2 assertion
chứng minh **không đổi hành vi** của VS Code và Photos (vốn đã đúng).

**CHECKPOINT (hạ tầng dùng chung + ADR thứ 4).** 8 suite sở hữu vùng code này — **172/172,
0 pageerror**: `npkeys` 23 · `npguard` 25 · `pipeline` 22 · `p7d-notepad` 17 · `p7e-terminal` 16 ·
`p8-multiinstance` 22 · `p10-enable` 22 · `adr60-nptabs` 25.

**Rollback.** Revert 1 commit; `sessionRestoreAllowed` luôn trả `true` ⇒ về hành vi cũ.

## ADR-62 — Paint: Text tool + mở ảnh có sẵn: **FROZEN** ✔

**Chọn theo xếp hạng.** Quét lại: Explorer đã có preview/details pane, Edge đủ history/downloads/
favorites, Task Manager 6/7 tab. Khe hở điểm cao nhất là **Paint**: đo runtime chỉ có 5 công cụ
(Brush/Eraser/Fill/Line/Rect/Ellipse), **không có Text**, và **registry không khai báo `openFile`**
⇒ Explorer / "Open with" / file-association **không có đường nào** mở ảnh bằng Paint. Đây là lỗ
hổng *workflow* thật: người dùng không thể sửa một ảnh đã có.

**Implemented — tái dùng hạ tầng, không viết bộ giải mã thứ hai.**
- Registry ADR-9: Paint khai báo `exts` + `openWithTest` + `openFile: ptOpenExternal` ⇒ **mọi**
  surface mở file (Explorer double-click, Open with, association, drag&drop ADR-55) tự có.
- `ptLoadInto(dir,name)` dùng **đúng decoder `phBitmap` của ADR-16**; ảnh lớn được fit vào khung
  giữ tỉ lệ. Mở ảnh cũng đi qua `ptPushUndo()` nên **Undo/Redo ADR-49 quản được**.
- `ptDocFile` — document binding: Save **ghi đè chính file đang mở** (đúng Paint thật), có thêm
  **Save a copy**; chưa mở file nào thì giữ nguyên hành vi cũ (tạo `drawing.png` trong Pictures).
  Sau khi ghi luôn `phBitmapCache.clear()` vì cache decoder dùng chung với ADR-16.
- Công cụ **Text**: bấm lên khung → dialog nhập chuỗi → vẽ vào **đúng toạ độ ảnh** (dùng `xy()`
  sẵn có nên tôn trọng tỉ lệ canvas), có slider cỡ chữ, dùng màu hiện hành, đi qua undo stack.
- Nút **Open image** liệt kê ảnh trong Pictures qua Menu Engine ADR-33.

**Verify** `tests/tests-verify-adr62-paint.mjs`: **21/21 PASS, 0 pageerror** ngay lần đầu — trong
đó B3/E2 **đếm pixel khác trắng** trên canvas để chứng minh "có vẽ thật" chứ không chỉ có nút.

**Một assertion CŨ bị THAY THẾ có chủ đích.** `verify-paint` D3 ("saving twice does not
overwrite") mã hoá hành vi *chỉ đúng khi Paint chưa có tài liệu đang mở*. ADR-62 thêm document
binding nên Save lần hai **ghi đè** — đúng Windows Paint, và "Save a copy" mới tạo bản mới. Đã cập
nhật assertion sang hợp đồng mới (ghi rõ *SUPERSEDED BY ADR-62*); **sản phẩm không sửa**.
`verify-paint` **20/20**, `verify-printers` **33/33**.

**Rollback.** Revert 1 commit; Paint trở lại 5 công cụ và không khai báo `openFile`.

### CHECKPOINT sau ADR-62 (5 ADR kể từ lần validation toàn diện trước)

Chạy **toàn bộ 32 suite** (30 suite có trước + ADR-58 + ADR-59), gồm cả `verify-fault` (fault
injection) và `verify-input` (ADR-31):

**32/32 suite PASS · 926/926 assertion · 0 FAIL · 0 pageerror.**

Không có hồi quy nào từ ADR-58→ADR-62. Hai assertion được cập nhật trong giai đoạn này đều là
**assertion cũ mã hoá hành vi đã bị ADR mới thay thế có chủ đích** (`verify-printers` A2 đếm cứng
số trang Settings; `verify-paint` D3 giả định Paint không có document binding) — sản phẩm không
sửa dòng nào cho cả hai.

## ADR-63 — Find-in-page service (consumer đầu tiên: Edge): **FROZEN** ✔

**Chọn theo xếp hạng.** Đo được `Ctrl+F` **chỉ tồn tại trong Notepad**; Edge không có tìm-trong-
trang (kể cả trong menu "Settings and more" — đo runtime: 8 mục, không có Find). Đây là **hạ tầng
dùng chung** (Tier 3): mọi surface có vùng nội dung tĩnh đều dùng lại được.

**Implemented — service trước, consumer sau.**
- `fipHighlight(root,q,{mcase})` — duyệt **text node** bằng `TreeWalker`, bọc `<mark class=fip-hit>`;
  bỏ qua `script/style/input/textarea`; chặn pathological input (>500 khớp/node).
- `fipClear(root)` — gỡ sạch `<mark>` rồi `normalize()` để lần tìm sau không lệch offset.
- `fipFocusHit(root,i)` — chọn khớp thứ i (wrap 2 đầu), cuộn tới, đánh dấu `.cur`.
- **Không đụng DOM gốc vĩnh viễn**: đóng find ⇒ DOM trở lại **y hệt** (suite kiểm bằng so sánh
  `textContent` trước/sau).
- Edge: find bar (ô nhập, đếm `i/n`, prev/next, Match case, đóng), `Ctrl+F`, `F3`/`Shift+F3`,
  mục **Find on page** trong menu `…`, state `find` **per-window** qua container ADR-57 Phase 7g.

**Verify** `tests/tests-verify-adr63-findpage.mjs`: **25/25 PASS, 0 pageerror** — gồm F2/F3/F4
chứng minh đóng find trả DOM về nguyên trạng, không sót thẻ `<mark>`.
Không hồi quy: `verify-inprivate` **16/16**.

**GIỚI HẠN ĐÃ BIẾT (blocker, ghi nhận thay vì đào tiếp).** **Phím `Escape` chưa đóng được find bar
của Edge.** Đã điều tra một lượt: Esc bị `window.escOwned` của ADR-31 nuốt ở scope cửa sổ (đúng
pitfall #34); thử hai cách chữa (handler capture trên ô nhập; xử lý Esc trước guard `HTMLInputElement`
trong `el.onkeydown`) đều **chưa** hiệu quả — đo được thanh find vẫn mở. Theo chính sách điều tra,
dừng lại tại đây thay vì đào sâu: **năng lực vẫn dùng được đầy đủ** vì nút **X** và **Ctrl+F**
đóng bình thường. Suite **không assert** hành vi chưa làm được (không xanh giả). Cần một ADR nhỏ
riêng cho "Esc ownership cho find bar cấp app" nếu muốn hoàn thiện.

**Rollback.** Revert 1 commit; 3 hàm service + find bar Edge biến mất, Notepad không ảnh hưởng.
