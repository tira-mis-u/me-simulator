# Study Corner — 3D Interactive Room (MVP)

Một góc học tập 3D nơi **mọi đồ vật có trạng thái và quan hệ nhân quả**, không phải cảnh 3D tĩnh.

## Chạy

Cần chạy qua HTTP (do dùng ES modules + import map):

```bash
cd study-room
python3 -m http.server 8080
# mở http://localhost:8080
```

Three.js được nạp từ CDN (jsdelivr) — cần Internet lần đầu.

## Kiến trúc

index.html          — shell + CSS + import map
src/
  app.js          — Entry point, Scene 3D, objects, raycasting, syncVisuals (3D chỉ ĐỌC state)
  core/state.js   — STORE duy nhất: state thô + derive() + coherence rules (causal graph)
  engine/audio.js — Âm thanh tổng hợp WebAudio, loop theo state (fan, hum, gió)
  ui/
    desktop.js    — Màn hình PC (Browser / Terminal / Files / System Monitor)
    phone.js      — UI điện thoại
    fluent.js     — Utilities cho UI Fluent
  utils/          — FPS controller, debug tool, cảnh báo IME

Nguyên tắc: click → mutate store → rules chạy → mọi visual/audio/UI tự đồng bộ.
Không object nào gọi trực tiếp object khác.

## Đồ thị phụ thuộc

```
Ổ điện (strip) ──► PC ──► Monitor screen ──► Desktop UI
      │                        ▲
      └──► Đèn bàn             │ signal
Router ──► Wi-Fi ──► Điện thoại
   └────► Ethernet ──► PC online ──► Browser/Terminal/SysMon
```

Coherence rules trong `state.js`:
- Ổ điện OFF ⇒ PC bị cắt cứng về OFF (kèm notification "Mất điện").
- Monitor chỉ hiện desktop khi: có điện + PC ON.
- PC online ⇔ router ON **và** ethernet cắm **và** PC ON.
- Phone online ⇔ router ON (pin riêng).

## Điều khiển (góc nhìn thứ nhất)

- **Bạn chính là camera** — kéo chuột xoay góc nhìn quanh chính mình (có quán tính mượt)
- **WASD / phím mũi tên** — tiến/lùi/trái/phải theo hướng đang nhìn, gia tốc/hãm mượt (Shift chạy)
- **Space** — nhảy · **Lăn chuột** — zoom nhẹ (FOV)
- **Click đồ vật** — tương tác từ mọi khoảng cách
- **Giữ + kéo ghế / hộp đồ chơi** — di chuyển chúng quanh phòng
- **Esc** — đứng dậy / rời màn hình / gấp sách / gấp vở

## Web thật trong Edge

Gõ bất kỳ domain nào vào address bar → trang được nạp qua **iframe thu nhỏ** (scale 80%).
YouTube/Google chặn iframe bằng X-Frame-Options nên được tự động map sang bản nhúng được:
google.com → webhp?igu=1, youtube.com → trình phát youtube-nocookie embed, wikipedia → bản mobile.

Màn hình PC là **Windows 11 với window manager thật**: nhiều cửa sổ mở đồng thời,
kéo cửa sổ theo title bar, minimize/maximize/close, z-order khi click.
Apps: Edge (web thật qua iframe), File Explorer, Terminal (PowerShell:
ipconfig/ping/systeminfo/tasklist/shutdown/restart), Notepad, **Calculator
hoạt động thật**, Photos, Settings (System/Network/Personalization đọc từ
state phòng), Task Manager. Toàn bộ icon dùng Font Awesome 6.

Ngủ: click giường → nhân vật nằm, camera nhìn thẳng **lên trần nhà** (có dầm trần
và đèn trần), màn hình tối dần, tỉnh dậy ngày↔đêm đã đổi.

## Demo flow (mục 19 của spec)

1. Click **ổ điện** dưới sàn (công tắc đỏ → xanh).
2. Click **thùng PC** → BOOTING → ON, quạt quay, LED xanh.
3. Click **màn hình** → vào desktop → mở **Browser** → chưa có mạng.
4. Click **router** trên bàn → LED sáng → Browser vào được `studyroom.net`.
5. Click **đầu dây Ethernet vàng** sau PC → rút → PC offline, điện thoại vẫn Wi-Fi.
6. Cắm lại → online. Tắt router → điện thoại mất Wi-Fi (xem notification trên phone).
7. Click **đèn bàn** → ánh sáng phòng đổi. Bấm 🌙 để thử ban đêm.
8. **Sách**: mở, lật trang (click nửa trái/phải). **Cửa sổ**: mở → có tiếng gió.
9. **Ghế**: click để ngồi vào bàn (camera hạ xuống tầm mắt) — Esc để đứng dậy.
10. **Giường**: click để lên giường đi ngủ — màn hình tối dần, tỉnh dậy thấy ngày↔đêm đã đổi.
11. **Điều hòa Mitsubishi**: click để bật — cánh gió mở, LED xanh, có tiếng gió nhẹ.
12. **PC**: case kính cường lực, nhìn thấy GPU **RTX 5070 Ti** bên trong — RGB và quạt GPU chỉ chạy khi máy có điện và đang bật.

## Kiểm thử

`/tmp/test-state.mjs` chạy 25 assertion trên state.js (power/network/fs/reset) — tất cả PASS.
