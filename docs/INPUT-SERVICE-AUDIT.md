# INPUT SERVICE — PHASE 0/1 RUNTIME AUDIT (2026-07-28)

Không tin freeze report cũ. Mọi dòng dưới đây là **đo runtime** bằng Playwright/Chromium
trên server thật (`http://localhost:8080`), không suy luận từ source.

Suites đo: `audit-input.mjs`, `audit2..9.mjs`, `mru.mjs`, `drag.mjs`, `probe2..4.mjs`.

## 0. Census listener toàn cục (hook `addEventListener` TRƯỚC khi module chạy)

| type | count | ghi chú |
|------|-------|---------|
| keydown (bubble) | 9 | 6 trong desktop.js, 3 ngoài (app.js, fpscontroller, debug, imewarn) |
| keydown (capture) | 3 | Ctrl+Esc, Esc light-dismiss, lock-screen |
| keyup | 2 | Alt-tab commit, fpscontroller |
| pointerdown (capture) | 2 | light-dismiss, snap-assist |
| pointermove/up/mousedown/mouseup/dblclick/contextmenu (capture) | mỗi loại 1 | 3D raycast |

**Tổng 22 listener toàn cục, 12 trong đó là keydown.** Không có bảng shortcut, không có
priority, không có owner. Thứ tự thắng thua = **thứ tự đăng ký module**, không phải ngữ nghĩa.

Origin 12 keydown toàn cục:
`desktop.js:82` (desktop keys) · `:582` (Alt+Tab/Alt+F4) · `:651` (Win+Arrow) · `:2412`
(Ctrl+Esc, capture) · `:4165` (Win+L) · `:4172` (Win+V) · `:4200` (Esc light-dismiss, capture) ·
`:2691` (lock screen, capture) · `fpscontroller:37` (WASD 3D) · `app.js:1779` (Esc rời màn hình) ·
`app.js:2121` (F10) · `debug.js:71` (F3/F4/F5) · `imewarn.js:30`.

---

## PHASE 1 — BẢNG BUG

| # | Bug | Runtime proof | Root cause | Severity |
|---|-----|--------------|-----------|----------|
| 1 | **Shortcut toàn cục xuyên qua LOCK SCREEN.** Máy đang khóa mà Ctrl+Esc vẫn mở Start, Win+V vẫn mở Clipboard, Ctrl+A vẫn chọn 5 icon desktop, gõ chữ vẫn type-select trên desktop sau lưng màn khóa | `audit4.mjs` C: `LOCK__ctrl_esc_opened_start=true`, `LOCK__win_v_clipboard=true`, `LOCK__ctrl_a_selected_desktop=5`, `LOCK__typeselect_desktop=5` | `powerLock()` chỉ thêm 1 listener capture nuốt phím *đầu tiên* để hiện login pane (`desktop.js:2691`); không có khái niệm input owner nên 11 listener còn lại vẫn chạy song song | **Critical** |
| 2 | **Shortcut toàn cục xuyên qua MODAL DIALOG.** Dialog xác nhận xóa đang mở: Ctrl+Esc mở Start, Ctrl+A chọn icon desktop, Win+V mở clipboard — dialog vẫn nằm đó | `audit4.mjs` D: `MODAL__ctrl_esc_opened_start=true`, `MODAL__ctrl_a_selected_desktop=6`, `MODAL__win_v_clipboard=true`, `modal_still_open=true` | `w11Dialog` không giữ input; chỉ gắn 1 listener Esc rời rạc. Không có modal stack | **Critical** |
| 3 | **Shortcut toàn cục xuyên qua CONTEXT MENU.** Menu chuột phải đang mở, Ctrl+Esc vẫn mở Start (Windows: menu sở hữu bàn phím) | `audit4.mjs` E: `CTX__ctrl_esc_opened_start=true`, `CTX__menu_survived=true` | Menu có focus DOM thật (`DIV.w11ctx`) và `stopPropagation`, nhưng handler Ctrl+Esc đăng ký **capture** (`:2412`) nên chạy TRƯỚC menu — stopPropagation của menu vô nghĩa | **High** |
| 4 | **Ctrl+A / Delete / F2 / type-select của DESKTOP chạy khi cửa sổ app đang focus.** Explorer là cửa sổ focus (`focusedWinId='files'`, titlebar sáng) nhưng Ctrl+A chọn 5 icon desktop, không chọn file trong Explorer | `audit4.mjs` A: `CTRL_A__window_focused_but_dom_not={"explorerSelected":0,"desktopSelected":5}`; `audit7.mjs` truth table: files/notepad/edge/settings đều leak=5 | Desktop handler chỉ guard bằng `e.target.closest('.app-window')`. Cửa sổ **không nhận focus DOM** khi click (`.app-window` không có tabindex) → `e.target` luôn là `BODY` → guard trượt. `focusedWinId` (window manager) và `document.activeElement` (DOM) là **hai sự thật tách rời** | **Critical** |
| 5 | **Explorer ở view Home không có phím nào hoạt động.** Mở Explorer (mặc định Home) → Ctrl+A/Delete/F2/mũi tên đều rơi xuống desktop | `probe4.mjs`: Home `{tabIndex:-1,onkeydown:false}` vs Documents `{tabIndex:0,onkeydown:true}`; `ctrlA` ở Home = desk 5/exp 0, ở Documents = desk 0/exp 2 | `renderFiles()` **return sớm** ở nhánh Home (`:5632`) và This PC (`:5665`), trước dòng `el.tabIndex=0; el.onkeydown=…` ở `:5878` | **High** |
| 6 | **Gõ chữ trên desktop khi Start menu đang mở vẫn type-select icon nền.** | `audit4.mjs` F: `START__ctrl_a_leaked_to_desktop=6`; `audit2.mjs`: `LEAK_start_open__desktop_typeselect=1` | `deskTypeHandler`/`deskKeyHandler` không kiểm tra popup nào đang mở; Start chỉ chặn khi `e.target` nằm trong `#startMenu`, mà Start không giữ focus DOM | **High** |
| 7 | **Alt+Tab chết khi con trỏ đang ở textbox.** Đang gõ trong Terminal/Notepad rồi Alt+Tab → không có switcher; Windows luôn chuyển cửa sổ được | `audit5.mjs` D: `ALTTAB_from_textarea=false`; `audit7.mjs` attempt 4: `switcher=false` với `INPUT#wtIn` | `input.onkeydown` của Terminal `stopPropagation()` vô điều kiện (`:3937`) → handler Alt+Tab ở window (bubble) không bao giờ nhận | **High** |
| 8 | **Win+V / Win+L chết trong textbox.** Windows: đây là shortcut hệ thống, luôn chạy | `audit5.mjs` D: `WINV_in_terminal=false`, `WINL_in_terminal=false`, `WINV_in_notepad_textarea=false` | Cùng root cause #7 — app `stopPropagation` nuốt cả shortcut cấp hệ thống | **High** |
| 9 | **Alt+Tab sai thứ tự MRU.** 3 cửa sổ, đang ở Explorer (vừa dùng Edge trước đó) → Alt+Tab nhảy sang **Terminal**, đúng Windows phải là **Edge** | `mru.mjs`: `current_focus=[files]`, cards `[Explorer, >Terminal, Edge]`, `landed=[terminal]` | `openAltTab()` dựng list bằng `[...windows.entries()]` = **thứ tự tạo cửa sổ**, không có MRU stack; `altTabIdx` hardcode `windows.size>1?1:0` | **Medium** |
| 10 | **Switcher Alt+Tab kẹt lại khi mất focus cửa sổ trình duyệt.** Giữ Alt, Tab, rồi window blur (alt-tab thật của OS) → switcher vẫn hiển thị vì keyup Alt không bao giờ tới | `audit-input.mjs`: `BUG__alttab_stuck_after_blur=true`; `audit3.mjs`: `BUG_alttab_survives_blur=true` | Chỉ có `keyup Alt` commit (`:595`); không có guard `blur`/`visibilitychange`. Đúng lỗi kinh điển mà `fpscontroller.js` đã fix cho WASD nhưng shell không có | **Medium** |
| 11 | **Rò rỉ listener: mỗi dialog đóng bằng NÚT để lại 1 keydown toàn cục vĩnh viễn.** 4 dialog mở/đóng bằng Cancel → listener 12 → 16 | `audit5.mjs` A: `baseline=12`, `after_4_dialogs=16` | `w11Dialog`/`chooseAppDialog` gắn `addEventListener('keydown', esc0)` và **chỉ gỡ trong nhánh `e.key==='Escape'`**; đóng bằng nút/click ra ngoài không gỡ (`:4863`, `:4360`) | **Medium** |
| 12 | **Esc khi cửa sổ đang focus làm ĐĂNG XUẤT cả phiên** (rời màn hình PC) thay vì đi vào app | `audit9.mjs`: `session_after_ESC=false` với `focused_window=[files]`, cửa sổ vẫn còn 1 | `app.js:1779` nghe Esc toàn cục; handler light-dismiss của shell chỉ `stopImmediatePropagation` khi có popup mở, cửa sổ app không tính | **High** |
| 13 | **Phím F3/F4/F5/F10 của debug 3D vẫn hoạt động khi đang trong Windows.** F3 bật overlay debug đè lên desktop; Windows dùng F3=Search, F5=Refresh | `audit9.mjs`: `debug_overlay_after_F3=["block", …]` | `debug.js:71` + `app.js:2121` là listener toàn cục không guard `desktop.isOpen()` | **Medium** |
| 14 | **Kéo cửa sổ không nhả khi mất `pointerup`** (tab switch/blur giữa lúc kéo) → cửa sổ dính chuột vĩnh viễn | `drag.mjs`: `window_follows_after_lost_pointerup={mid:{x:113},after:{x:513}}`; `pointercancel=0`, `lostpointercapture=0`, `setPointerCapture=1` trong toàn file | Drag dùng `addEventListener('pointermove'/'pointerup')` trên window, không `setPointerCapture`, không xử lý `pointercancel`/`blur` (9 chỗ pointermove, 8 chỗ pointerup cùng pattern) | **Medium** |
| 15 | **Phím giữ từ 3D vẫn kẹt `true` sau khi vào Windows.** Giữ W rồi mở màn hình PC → `__KEYS_REF` vẫn `["KeyW"]` | `audit5.mjs` G: `game_key_still_held_after_desktop_opened=["KeyW"]` | `desktop.open()` không gọi release; controller chỉ release khi `blur`/`visibilitychange`, còn chuyển "focus" trong-game không phải biến cố DOM | **Low** |
| 16 | **Không có Win shortcut nào của Windows tồn tại** ngoài Win+L/Win+V/Win+Arrow: Win đơn, Win+E, Win+R, Win+I, Win+S, Win+D, Win+M, Win+N, Win+A, Win+Tab, Win+X, Ctrl+Shift+Esc, Alt+Space, Shift+F10 đều **không bind** | `audit4.mjs` I: toàn bộ `BOUND__*=false`; `audit9.mjs`: `WIN+X=false`, `SHIFT+F10_ctx=false`, `CTRL+SHIFT+ESC=[]` | Không có shortcut registry — mỗi tổ hợp là một listener viết tay, ai nhớ thì thêm | **High** |
| 17 | **Ctrl+Alt+X va chạm với Win+X.** `winKey = metaKey \|\| (ctrlKey && altKey)` nên Ctrl+Alt+Arrow = Win+Arrow, Ctrl+Alt+V = Win+V, Ctrl+Alt+L = Win+L — AltGr trên layout EU sinh đúng `ctrl+alt` → gõ ký tự AltGr sẽ **khóa máy** | source `:653`, `:4167`, `:4174`; `audit9.mjs`: `CTRL+ALT+V_clipboard=true`, `CTRL+ALT+L_lock=true` | Fallback Ctrl+Alt hợp lý (browser nuốt Meta) nhưng không loại trừ AltGr, không có bảng đăng ký để phát hiện đụng độ | **Medium** |
| 18 | Click vào cửa sổ **không trao focus bàn phím**; `document.activeElement` vẫn là `BODY` sau khi click nội dung cửa sổ | `probe3.mjs`: `active_after_clicking_window_content="BODY."` | `.app-window` không có `tabindex`; `focusWin()` chỉ đổi z-index + class `inactive`, không đụng focus DOM | **High** (là nguồn của #4) |
| ✔ | **ĐÚNG, không đụng:** rubber-band select · kéo icon (kẹp trong màn ảo, không ghost) · double-click vs 2 single-click · right-click ctx menu · wheel trên desktop không zoom camera 3D · WASD bị chặn khi desktop mở · Ctrl+Esc/Ctrl+Shift+Esc từ textbox · edge-snap khi thả ở mép · menu arrow-nav + Esc đóng 1 cấp · Terminal/Calc/Notepad/Edge phím nội bộ đúng · 0 pageerror toàn bộ audit | `audit8.mjs`, `drag.mjs`, `audit5.mjs` | — | OK |

### Tổng hợp root cause

Tất cả 18 bug quy về **một khiếm khuyết kiến trúc**: không có input service.

1. **Không có owner** — không ai biết ai đang sở hữu bàn phím. Lock/modal/menu chỉ là DOM element.
2. **Hai sự thật focus** — `focusedWinId` (WM) vs `document.activeElement` (DOM) không đồng bộ.
3. **Routing bằng thứ tự đăng ký** — capture/bubble quyết định thắng thua, không phải ngữ nghĩa.
4. **Guard bằng `e.target.closest()`** — sai nguyên tắc: target là nơi *chuột* chạm, không phải nơi *bàn phím* thuộc về.
5. **`stopPropagation` vô điều kiện trong app** — app cấp thấp nuốt shortcut cấp hệ thống.
