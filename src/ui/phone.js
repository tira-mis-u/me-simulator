// ============================================================
// PHONE UI — overlay when phone is picked up. Reflects network
// state from the store; only owns "screen on/off".
// ============================================================
import { store } from '../core/state.js';
import * as audio from '../engine/audio.js';

const overlay = document.getElementById('phoneOverlay');
const screen = document.getElementById('phoneScreen');
let visible = false;

export function isOpen() { return visible; }
export function open()  { visible = true; overlay.classList.remove('hidden'); render(); }
export function close() { visible = false; overlay.classList.add('hidden'); }

document.getElementById('phoneDown').onclick = () => { audio.click(); close(); };
document.getElementById('phonePwr').onclick = () => {
  audio.click(800, 0.03, 0.2);
  store.set(s => { s.phone.screenOn = !s.phone.screenOn; });
};
store.subscribe(() => { if (visible) render(); });

function render() {
  const s = store.get(), d = store.derived();
  if (!s.phone.screenOn) {
    screen.innerHTML = `<div class="ph-off">Màn hình tắt<br><small>bấm nút nguồn bên cạnh máy</small></div>`;
    return;
  }
  const wifi = d.phoneOnline;
  screen.innerHTML = `
    <div class="ph-status">
      <span class="${wifi ? 'wifi-on' : 'wifi-off'}">${wifi ? '📶 Wi-Fi' : '📵 No Wi-Fi'}</span>
      <span>🔋 82%</span>
      <span class="ph-clock">${String(new Date().getHours()).padStart(2,'0')}:${String(new Date().getMinutes()).padStart(2,'0')}</span>
    </div>
    <div class="ph-home">
      <div class="ph-card"><b>Wi-Fi</b>
        ${wifi
          ? '<span class="wifi-on">Đã kết nối — StudyRoom-5G</span><br><small style="color:#8a97a8">qua Router trên bàn</small>'
          : '<span class="wifi-off">Không kết nối</span><br><small style="color:#8a97a8">Router đang tắt — hãy bật router trong phòng</small>'}
      </div>
      <div class="ph-card"><b>Thông báo</b>
        <div id="phNotifs">${
          s.notifications.length
            ? s.notifications.map(n => `<div class="ph-notif">${n.icon} <b style="display:inline">${n.title}</b> — ${n.body}<br><small>vừa xong</small></div>`).join('')
            : '<small style="color:#8a97a8">Chưa có thông báo.</small>'
        }</div>
      </div>
      <div class="ph-card"><b>Trạng thái phòng</b>
        <small style="color:#8a97a8">
        Ổ điện: ${s.strip.on ? 'ON ⚡' : 'OFF'} · PC: ${s.pc.power} · Router: ${s.router.on ? 'ON' : 'OFF'} · Ethernet: ${s.ethernet.plugged ? 'cắm' : 'rút'}
        </small>
      </div>
    </div>`;
}
