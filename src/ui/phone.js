// ============================================================
// PHONE UI — overlay when phone is picked up. Reflects network
// state from the store; only owns "screen on/off".
// ============================================================
import { store } from '../core/state.js';
import * as audio from '../engine/audio.js';

const overlay = document.getElementById('phoneOverlay');
const screen = document.getElementById('phoneScreen');
const power = document.getElementById('phonePwr');
let visible = false;
let clockTimer;

export function isOpen() { return visible; }
export function open() {
  if (visible) return;
  visible = true;
  overlay.classList.remove('hidden');
  render();
  power.focus({ preventScroll: true });
  clockTimer = setInterval(updateClock, 1000);
}
export function close() {
  if (!visible) return;
  visible = false;
  clearInterval(clockTimer);
  overlay.classList.add('hidden');
  document.querySelector('#c canvas')?.focus({ preventScroll: true });
}

document.getElementById('phoneDown').onclick = () => { audio.click(); close(); };
power.onclick = () => {
  audio.click(800, 0.03, 0.2);
  store.set(s => { s.phone.screenOn = !s.phone.screenOn; });
};
store.subscribe(() => { if (visible) render(); });

function updateClock() {
  const clock = screen.querySelector('.ph-clock');
  if (clock) clock.textContent = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function render() {
  const s = store.get(), d = store.derived();
  const scrollTop = screen.querySelector('.ph-home')?.scrollTop || 0;
  power.setAttribute('aria-pressed', String(s.phone.screenOn));
  if (!s.phone.screenOn) {
    screen.innerHTML = '<div class="ph-off"><b>Màn hình đang tắt</b><span>Bấm nút nguồn bên cạnh để mở.</span></div>';
    return;
  }
  const wifi = d.phoneOnline;
  screen.innerHTML = `
    <div class="ph-status">
      <span class="${wifi ? 'wifi-on' : 'wifi-off'}">${wifi ? '📶 Wi-Fi' : '📵 Mất Wi-Fi'}</span>
      <span class="ph-clock"></span>
    </div>
    <div class="ph-home">
      <div class="ph-card"><b>Wi-Fi</b>
        ${wifi
          ? '<span class="wifi-on">Đã kết nối — StudyRoom-5G</span><br><small style="color:#8a97a8">qua Router trên bàn</small>'
          : '<span class="wifi-off">Không kết nối</span><br><small style="color:#8a97a8">Router đang tắt — hãy bật router trong phòng</small>'}
      </div>
      <div class="ph-card"><b>Thông báo</b>
        <div id="phNotifs">${s.notifications.length ? '' : '<small style="color:#8a97a8">Chưa có thông báo.</small>'}</div>
      </div>
      <div class="ph-card"><b>Trạng thái phòng</b>
        <small style="color:#8a97a8">
        Ổ điện: ${s.strip.on ? 'Bật' : 'Tắt'} · PC: ${s.pc.sleeping ? 'Ngủ' : ({ON:'Bật', OFF:'Tắt', BOOTING:'Đang khởi động', SHUTTING_DOWN:'Đang tắt'})[s.pc.power]} ·
        Router: ${s.router.on ? 'Bật' : 'Tắt'} · Ethernet: ${s.ethernet.plugged ? 'Đã cắm' : 'Đã rút'}
        </small>
      </div>
    </div>`;
  const notifications = screen.querySelector('#phNotifs');
  for (const entry of s.notifications) {
    const item = document.createElement('div');
    item.className = 'ph-notif';
    item.textContent = `${entry.icon} ${entry.title} · ${entry.body}`;
    notifications.append(item);
  }
  screen.querySelector('.ph-home').scrollTop = scrollTop;
  updateClock();
}
