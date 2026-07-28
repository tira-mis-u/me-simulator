# WINDOWS 11 FIDELITY QA AUDIT — 2026-07-27 (audit-only, không sửa code)

Phương pháp: đọc lại toàn bộ source từ đầu (không tin báo cáo cũ) + chạy headless
Chrome 151/SwiftShader chụp `audit-start.png`, `audit-windows.png` + đối chiếu DOM runtime.
Quy ước: ✔ = đứng cạnh Windows 11 thật khó phân biệt · ◐ = giống một phần · ✖ = thiếu (kèm priority).

**Kết luận tổng trước, cho đỡ ảo tưởng:** cái shell này là một bản mô phỏng TỐT về
*hành vi* (state machine, menu, clipboard, persistence) nhưng có 4 thứ lộ ngay
trong 5 giây đầu với người dùng Windows 11 thật — liệt kê ở mục "Instant giveaways".

---

## ⚡ INSTANT GIVEAWAYS — lộ ngay "đây không phải Windows 11"

1. **Icon là Font Awesome, không phải Fluent** — nhìn phát biết liền. Recycle Bin là
   icon "recycle" 2 mũi tên FA chứ không phải thùng rác 3D Fluent; folder Explorer là
   folder FA vàng phẳng; Edge dùng fa-edge cũ. Windows 11 dùng Segoe Fluent Icons +
   icon full-color 3D style. Bằng chứng: `audit-start.png` — mọi icon đều sai bộ. **(Critical)**
2. **Taskbar thiếu Widgets / Task View / Copilot** — đo runtime: `hasWidgets:false,
   hasTaskView:false`. Taskbar Win11 mặc định luôn có Task View + Widgets. **(High)**
3. **Calculator mở to như Explorer** (`audit-windows.png`: chiếm ~80% màn) — Calculator
   Win11 thật mở cửa sổ nhỏ cố định ~330×540, không cascade theo size chung. Không app nào
   trong shell có default size riêng. **(High)**
4. **Cửa sổ active/inactive giống hệt nhau** — đo: `titleBarsIdentical:true`. Win11 làm
   mờ text titlebar + đổi màu nút caption của cửa sổ mất focus, shadow cũng nhỏ lại. **(High)**

---

## AUDIT TỪNG SUBSYSTEM

### 1. Desktop
- **Giống:** 1-click chọn / 2-click mở (đo pass trước); menu chuột phải đủ View/Sort/Refresh/New/Personalize; wallpaper Bloom gradient khá sát; light-dismiss.
- **Khác:** icon FA (xem giveaway #1); grid icon không có ô cố định — icon xếp flex dọc, không kéo-thả được, không auto-arrange.
- **Missing interactions:** ✖ kéo-chọn vùng (rubber band) trên desktop (High) · ✖ kéo icon (Medium) · ✖ F2 rename icon desktop (Low) · ✖ kéo file từ Explorer ra desktop (Medium) — desktop icons là app tĩnh, KHÔNG phải folder Desktop thật: fs không có thư mục Desktop, "New Text Document" trên desktop tạo vào Documents chứ không hiện icon trên desktop → **hành vi sai rõ** (High).
- **Missing shortcuts:** ✖ Win+D (Low — không có phím Win trong game) · ✖ Ctrl+Shift+N (Low).
- **Visual:** text icon 1 dòng cắt cụt, Win11 wrap 2 dòng (Low).

### 2. Taskbar
- **Giống:** căn giữa, acrylic blur, indicator chấm/thanh dưới icon chạy đúng trạng thái, jump list chuột phải (đo pass trước), tray clock locale + flyout lịch thật.
- **Khác:** giveaway #2; tray chỉ là 3 icon tĩnh (mạng/loa/pin) — click mở "Quick Settings" nhưng đó là **context menu items disabled**, không phải panel Quick Settings thật với slider/toggle (High). Chevron ^ không mở overflow (Medium).
- **Missing:** ✖ hover taskbar icon → preview thumbnail cửa sổ (High — người dùng Win11 hover theo phản xạ) · ✖ badge/progress trên icon (Low) · ✖ kéo sắp xếp icon (Low).
- **Animation:** ✖ icon bounce khi launch (Medium); có scale-down khi nhấn (giống).

### 3. File Explorer
- **Giống (có đo):** multi-select Ctrl/Shift/Ctrl+A; sort 4 cột đảo chiều; inline rename chọn tên trước đuôi; cut mờ item; "- Copy (2)" đúng quy tắc; status bar đếm selection; menu nền/file/thùng rác riêng.
- **Khác:** Back/Forward/Up là icon chết — **không có navigation history thật** (High); breadcrumb là text tĩnh không click được từng đoạn (Medium); cột không resize được (Low); "New" trên toolbar không có dropdown như Win11 (Low); date modified format đúng locale nhưng Win11 nhóm "Today/Yesterday" trong sort theo date (Low).
- **Missing:** ✖ rubber-band selection (High) · ✖ drag-drop file giữa folder/sidebar (High) · ✖ folder lồng nhau — fs phẳng 4 thư mục, không tạo được Folder mới (menu item disabled) (High) · ✖ view Icons/List/Tiles/Gallery (Medium) · ✖ grouping (Low) · ✖ search box trong Explorer là decor (Medium) · ✖ Undo Ctrl+Z (Medium) · ✖ Properties là `alert()` — **phá vỡ ảo giác mạnh**, alert là dialog của browser (High) · ✖ tabs Explorer (Medium).
- **Shortcuts thiếu:** Alt+←/→/↑, Ctrl+N, Ctrl+W, Ctrl+Shift+N (folder mới), Alt+Enter (ghi trên menu nhưng KHÔNG bắt phím thật — chỉ là label) (Medium).

### 4. Context Menu ✔ (mạnh nhất shell)
- **Giống (đo):** iconrow 5 nút; hover 300ms; safe-triangle; Esc một cấp; ←/→; ↑↓ skip disabled; Home/End; bounds theo màn ảo; lật submenu; pixel spec item 34px/radius/blur; animation scale-in.
- **Khác:** acrylic không có noise; ✖ **không có "Show more options" mở menu Win32 cổ điển** — item disabled (Low, người dùng ít bấm nhưng nó LÀ đặc trưng Win11); font fallback "Segoe UI Variable" → trên máy không có font sẽ rớt về system-ui (Medium — trên Linux/macOS chữ khác liền); ✖ Shift+F10 không thật (Low).

### 5. Start Menu
- **Giống:** layout Pinned grid 6 cột + Recommended + user + power; mở/đóng có motion; search bar đầu menu; power flyout Sleep/Shutdown/Restart hoạt động thật theo state máy.
- **Khác:** `audit-start.png` — menu hơi hẹp so với Win11 (Win11 ~640px, đây 560px) (Low); nút "All apps" không có (Medium); Recommended chỉ 2 file hard-code notes/project — không phải recent files thật (Medium); không phân trang pinned (Low); click user không làm gì (Low).
- **Missing shortcut:** ✖ phím Win (không khả thi trong browser — chấp nhận) · ✖ gõ để search ngay khi Start mở (Win11: mở Start gõ luôn = search) (High — phản xạ rất phổ biến).

### 6. Search
- **Giống:** search app + file (tên & nội dung) + web thật, Best match.
- **Khác:** UI là panel Start dùng lại, Win11 có search window riêng với tab All/Apps/Documents/Web (Medium); không highlight ký tự khớp (Low).

### 7. Window Manager
- **Giống (đo):** drag titlebar; resize 8 cạnh/góc min 280×200; max ⇄ restore icon đổi; double-click titlebar; z-order; motion open/close/minimize đúng kiểu cubic-bezier Win11; vị trí persist.
- **Khác:** giveaway #4 (inactive window); minimize bay xuống giữa màn chứ không về đúng vị trí icon taskbar (Medium); restore từ minimize không có animation bay lên từ icon (Medium); không có viền snap-preview.
- **Missing:** ✖ **Snap layouts hover nút maximize** (Critical — đây là TÍNH NĂNG NHẬN DIỆN của Win11, thiếu là lộ) · ✖ kéo cửa sổ chạm mép = snap 1/2, 1/4 (High) · ✖ Aero shake (Low) · ✖ Alt+Tab / Win+Tab (Medium — Alt+Tab bị browser chặn một phần nhưng có thể mô phỏng trong màn ảo) · ✖ Alt+F4 (Low — browser nuốt).

### 8. Recycle Bin
- **Giống:** delete → Trash; restore; empty = mất vĩnh viễn (persist qua IndexedDB — đo); menu icon desktop có Empty/Restore all; file trong thùng có menu riêng Restore/Delete.
- **Khác:** icon sai bộ (giveaway #1); không có dialog xác nhận "Are you sure you want to permanently delete" khi Empty (Medium); icon không đổi đầy/rỗng (Medium); không hiện "Original location" trong view Trash (Low).

### 9. Calculator
- **Giống:** state machine đúng (chain 2+3+ hiện 5, CE/C/⌫/±/x²/√/1/x, expr line trên) — đúng logic Calculator Win11 Standard.
- **Khác:** giveaway #3 (size); **KHÔNG nhận bàn phím** — chỉ click chuột, Win11 gõ số/Enter được (High); không có hamburger menu Standard/Scientific (Medium); không có History/Memory (M+, MR…) (Medium); nút không có hover tint đúng màu accent (Low).

### 10. Notepad
- **Giống:** textarea sạch, autosave, tab title tên file.
- **Khác:** menu File/Edit/View là **text chết không bấm được** (High — người dùng bấm File > Save theo phản xạ); "tự lưu khi gõ" là hành vi KHÁC Notepad thật (Notepad 11 có tab + dirty dot + hỏi save) (Medium); không Ctrl+S/Ctrl+F/Ctrl+H (Medium); không status bar Ln,Col + zoom (Low); không dark mode theo theme (Low).

### 11. Paint
- **Giống:** brush/eraser/fill, swatch + picker, size slider, save vào Pictures thật (hiện trong Photos/Explorer).
- **Khác:** ribbon khác xa Paint 11 thật (Paint 11 có toolbar mới với Shapes/Text/Layers/Image tools) (Medium); không undo Ctrl+Z (High trong app vẽ); không shapes/text/select (Medium); không resize canvas (Low).

### 12. Terminal
- **Giống:** tab PowerShell style, prompt PS, lệnh phản ánh state thật (ipconfig/ping/shutdown), history ↑/↓ persist (đo).
- **Khác:** không Tab-completion (Medium); không Ctrl+C hủy (Low); không tab mới/split pane (Low); `cls` hoạt động nhưng không có scrollback riêng (Low); font phụ thuộc máy có Cascadia Mono không (Low).

### 13. VS Code
- **Giống:** CodeMirror6 + oneDark khá sát; tabs + dirty dot; Ln/Col + language name status bar; 18 ngôn ngữ Lezer; workspace persist (đo).
- **Khác:** không Activity Bar trái (5 icon dọc) — sidebar chỉ có Explorer (High — Activity Bar là hình dáng nhận diện VS Code); ✖ minimap (Medium) · ✖ Command Palette Ctrl+Shift+P (Medium) · ✖ breadcrumb (Low) · ✖ Problems/Outline (Low) · ✖ file icons theme (Medium) · ✖ Ctrl+P quick open (Medium). oneDark là theme Atom, **VS Code mặc định là Dark+ / Dark Modern** — dân code nhìn màu keyword biết ngay (Medium).

### 14. Clock (đồng hồ treo tường 3D)
- **Giống (đo):** kim trôi liên tục −0.1435 rad/1.5s; số 1-12 + 60 vạch; đuôi kim + đối trọng; kính clearcoat; tick theo khoảng cách; giờ hệ thống.
- **Khác:** tick sound là click tổng hợp 1900Hz — nghe "điện tử" hơn tick cơ học (Low); bóng kim là bản sao mờ offset cố định, không đổi theo đèn phòng bật/tắt (Low); không phải phạm vi "Windows 11" nên không tính giveaway.

### 15. Calendar flyout
- **Giống (đo):** tháng thật theo Date(), today highlight tròn xanh, thứ Mon-first.
- **Khác:** Win11 flyout là panel có notification center phía trên + nút mũi tên đổi tháng + collapse (Medium); đây render bằng… một context menu item — hover nó highlight như menu item (Medium, hơi lộ); tuần bắt đầu theo locale chứ không phải cứng Mon (Low).

### 16. Settings
- **Giống:** layout sidebar + cards, 3 trang, dữ liệu network phản ánh state thật.
- **Khác:** Win11 Settings có ~13 mục sidebar + search + breadcrumb + toggle thật (High nếu người dùng mở Settings; các toggle ở đây là text tĩnh); không có trang Personalization đổi wallpaper/theme thật (Medium).

### 17. Sleep System (3D)
- **Giống (đo):** chuỗi keyframe đi bộ→ngồi→ngả→gối; holdDrift=0 (không override ẩn); postHandoffDrift=0 (không snap); nhìn trần vì tư thế.
- **Khác:** không có mắt nhắm/mở (fade đen là thay thế chấp nhận được); bước "đi bộ" là lerp thẳng — không có head-bob chân bước (Low); không kiểm tra vật cản trên đường tới giường — có thể xuyên ghế nếu đứng góc khuất (Medium).

### 18. Lighting (3D)
- **Giống:** 1 nguồn shadow sạch, hemi đổi ngày/đêm, LED/lamp/screen light theo state, contact AO.
- **Khác:** không phải phạm vi Win11. Ghi nhận: screen light màu xanh cố định 0x88aaff kể cả khi wallpaper vàng/đỏ (Low); cửa sổ không đổ god-ray (Low).

---

## XẾP HẠNG VIỆC CÒN LẠI (theo độ lộ với người dùng Win11)

**Critical**
1. Bộ icon — thay FA bằng SVG theo phong cách Fluent cho desktop/taskbar/start (lộ trong 1 giây)
2. Snap layouts khi hover nút maximize (tính năng chữ ký của Win11)

**High**
3. Active/inactive window state (titlebar mờ + shadow)
4. Default window size riêng từng app (Calculator nhỏ cố định!)
5. Taskbar: Task View + Widgets button; hover preview thumbnail
6. Explorer: navigation history Back/Forward/Up thật + breadcrumb click được
7. Explorer: rubber-band selection + drag-drop
8. Properties dialog thật thay `alert()` (alert phá ảo giác nặng nhất)
9. Desktop = folder thật (icon file trên desktop, New tạo tại Desktop)
10. Notepad menu bar bấm được (File/Edit/View)
11. Calculator nhận bàn phím
12. Start: gõ là search luôn
13. Kéo cửa sổ chạm mép = snap

**Medium**
14. Quick Settings panel thật (slider/toggle) thay menu disabled
15. Minimize/restore animation về đúng icon taskbar
16. VS Code Activity Bar + Dark Modern theme + Ctrl+P
17. Explorer view modes + folder lồng nhau + Undo
18. Recycle Bin confirm dialog + icon đầy/rỗng
19. Calendar flyout thành panel riêng (không phải menu item)
20. Settings nhiều trang hơn + toggle thật
21. Paint undo + shapes
22. Search window riêng với tabs
23. Font: bundle Segoe UI Variable (WOFF2) để không rớt fallback trên máy ngoài Windows

**Low**
24. Alt+F4/Aero shake/badge/All apps/tab Terminal/minimap/breadcrumb VS Code, v.v. (chi tiết ở từng mục trên)

---

*Không sửa dòng code nào trong pass này. Số đo lấy từ `audit-shots.mjs` (headless, 0 pageerror) + 2 ảnh `audit-start.png`, `audit-windows.png` + đối chiếu source từng renderer.*
