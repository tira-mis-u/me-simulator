// ============================================================
// NETWORK SERVICE (ADR-27) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-27: NETWORK SERVICE ═══════════════
// networkState = store (s.wifi + s.router + s.ethernet + derived.pcOnline) — nguồn duy nhất.
// netSet = CỬA GHI DUY NHẤT cho wifi adapter; mọi surface CHỈ ĐỌC (netGet/netInternet/netReason).
const NET_KNOWN = [                                   // SSID, bars, cần router phòng?
  ['StudyRoom-5G', 4, true], ['StudyRoom-2.4G', 3, true],
  ['VNPT-Home-A8', 2, false], ['Cafe_KoPass', 1, false],
];
let _netHydrated = false;
function netHydrate() {
  if (_netHydrated) return; _netHydrated = true;
  const saved = uiGet('netState', null);
  if (saved) store.set(st => { st.wifi.on = !!saved.wifiEnabled; st.wifi.ssid = saved.ssid || null; });
}
function netGet() {
  netHydrate();
  const s = store.get(), d = store.derived();
  return { wifiOn: s.wifi.on, ssid: s.wifi.ssid, routerOn: s.router.on,
    ethernet: s.ethernet.plugged, online: d.pcOnline,
    wifiLinked: !!(s.wifi.on && s.wifi.ssid && s.router.on) };
}
function netSet(patch) {                              // cửa ghi duy nhất
  netHydrate();
  store.set(st => { Object.assign(st.wifi, patch); });
  const s = store.get();
  uiSet('netState', { wifiEnabled: s.wifi.on, ssid: s.wifi.ssid });
}
function netSubscribe(fn) { return store.subscribe(fn); }
function netScan() {                                  // broadcast thật: router off → StudyRoom-* mất
  const { wifiOn, routerOn } = netGet();
  if (!wifiOn) return [];
  return NET_KNOWN.filter(([, , needRouter]) => !needRouter || routerOn)
    .map(([ssid, bars]) => ({ ssid, bars }));
}
function netSignal(ssid) {
  const hit = netScan().find(n => n.ssid === ssid);
  return hit ? hit.bars : 0;
}
function netConnect(ssid) {
  if (!netScan().some(n => n.ssid === ssid)) return false;   // hết broadcast = không connect được
  netSet({ on: true, ssid });
  return true;
}
function netDisconnect() { netSet({ ssid: null }); }
function netInternet() { return store.derived().pcOnline; }
// lý do offline dùng chung (Edge/…) — MỘT bản logic thay các bản inline
function netReason() {
  const s = store.get();
  if (!s.router.on) return 'Router trong phòng đang tắt.';
  if (!s.ethernet.plugged && !(s.wifi.on && s.wifi.ssid)) return 'Dây Ethernet đã bị rút khỏi PC.';
  return 'Không có kết nối.';
}

function toggleQuickSettings() {
  if (qsEl) { closeQuickSettings(); return; }
  closeCtxMenu(); closeCalFlyout();
  const ss = store.get(), dd = store.derived();
  const au = audio.audioGet();   // ADR-28: đọc service — slider hiện MASTER (giữ vị trí khi mute)
  const vol = Math.round(au.master * 100);
  // ADR-27: tile = WLAN ADAPTER (fix nút chết — trước đây đọc router, không handler)
  const net = netGet();
  const scan = netScan();
  const fly = document.createElement('div');
  fly.className = 'qs-flyout';
  fly.innerHTML = `
    <div class="qs-tiles">
      <div class="qs-tile ${net.wifiOn ? 'on' : ''}" id="qsWifi">
        ${fi('wifi', 17)}<span>${net.wifiLinked ? esc(net.ssid) : 'Wi-Fi'}</span>
        <button class="qs-chev" id="qsWifiList">${fi('chevR', 11)}</button></div>
      <div class="qs-tile ${dd.pcOnline ? 'on' : ''}">${fi('ethernet', 17)}<span>Ethernet</span></div>
      <div class="qs-tile ${ss.time === 'night' ? 'on' : ''}" id="qsNight">${fi('moon', 17)}<span>Night light</span></div>
      <div class="qs-tile ${themeGet().mode === 'dark' ? 'on' : ''}" id="qsTheme">${fi('personalize', 17)}<span>Dark mode</span></div>
      <div class="qs-tile ${a11yGet().highContrast ? 'on' : ''}" id="qsContrast">${fi('view', 17)}<span>Contrast</span></div>
      <div class="qs-tile ${uiGet('settingsToggles', {}).animations === false ? 'on' : ''}" id="qsAnim">${fi('play', 17)}<span>Reduce motion</span></div>
    </div>
    <div class="qs-wifilist hidden" id="qsWifiPanel">
      ${scan.map(({ ssid, bars }) => { const conn = net.wifiLinked && net.ssid === ssid; return `
        <div class="qs-net ${conn ? 'conn' : ''}" data-ssid="${escT(ssid)}">${fi('wifi', 15)}
          <span style="flex:1">${esc(ssid)}${conn ? '<br><small style="color:#9fb2c8">Connected, secured</small>' : ''}</span>
          ${conn ? fi('check', 13) : `<button class="qs-connect" data-conn="${escT(ssid)}">Connect</button>`}</div>`; }).join('')}
      <div style="padding:6px 12px;font-size:10.5px;color:#8a95a3">${
        !net.wifiOn ? 'Wi-Fi đang tắt — bật tile Wi-Fi để quét mạng.'
        : !net.routerOn ? 'Router trong phòng đang TẮT — bật router để thấy mạng "StudyRoom".'
        : ''}</div>
    </div>
    <div class="qs-slider">
      <button class="qs-mute" id="qsMute" title="Mute">${fi('volume', 16)}</button>
      <input type="range" id="qsVol" min="0" max="100" value="${vol}">
      <span id="qsVolVal" style="width:28px;text-align:right;font-size:11.5px">${vol}</span>
    </div>
    <div class="qs-slider">
      <button class="qs-mute" title="Brightness">${fi('display', 16)}</button>
      <input type="range" id="qsBright" min="30" max="100" value="${uiGet('screenBrightness', 100)}">
      <span id="qsBrightVal" style="width:28px;text-align:right;font-size:11.5px">${uiGet('screenBrightness', 100)}</span>
    </div>
    <div class="qs-foot">
      <span>${fi('battery', 15)} 87%</span>
      <button class="qs-gear" id="qsSettings" title="All settings">${fi('gear', 14)}</button>
    </div>`;
  document.getElementById('screenEl').appendChild(fly);
  requestAnimationFrame(() => fly.classList.add('open'));
  // volume slider = WebAudio master gain THẬT
  const rng = fly.querySelector('#qsVol');
  rng.oninput = () => {
    audio.audioVolume(rng.value / 100);   // ADR-28: cửa ghi duy nhất (persist + gain + mirror)
    fly.querySelector('#qsVolVal').textContent = rng.value;
    const hudRng = document.getElementById('rngVol');
    if (hudRng) hudRng.value = rng.value / 100;   // sync HUD 3D
  };
  rng.onchange = () => audio.click();
  // Brightness — lọc THẬT trên #screenEl, persist qua reload
  const bri = fly.querySelector('#qsBright');
  bri.oninput = () => {
    uiSet('screenBrightness', +bri.value);
    fly.querySelector('#qsBrightVal').textContent = bri.value;
    applyScreenBrightness();
  };
  bri.onchange = () => audio.click();
  fly.querySelector('#qsTheme').onclick = () => {
    audio.click();
    themeSet(themeGet().mode === 'dark' ? 'light' : 'dark');
    closeQuickSettings(); toggleQuickSettings();
  };
  fly.querySelector('#qsContrast').onclick = () => {
    audio.click();
    a11ySet({ highContrast: !a11yGet().highContrast });
    closeQuickSettings(); toggleQuickSettings();
  };
  fly.querySelector('#qsAnim').onclick = () => {
    audio.click();
    const tg = uiGet('settingsToggles', { notifications: true, nightlight: false, transparency: true, animations: true });
    tg.animations = tg.animations === false;
    uiSet('settingsToggles', tg);
    applySettingsToggles(tg);
    closeQuickSettings(); toggleQuickSettings();
  };
  // WINDOWS: mute = CỜ — slider GIỮ vị trí (ADR-28 fix: trước đây volume bị ghi 0)
  fly.querySelector('#qsMute').onclick = e => {
    e.stopPropagation();
    audio.audioMute();
    const a2 = audio.audioGet();
    fly.querySelector('#qsMute').style.opacity = a2.muted ? .45 : 1;
    // slider giữ master; HUD phản ánh effective (âm lượng nghe được thật)
    const hudRng = document.getElementById('rngVol');
    if (hudRng) hudRng.value = a2.effective;
  };
  fly.querySelector('#qsMute').style.opacity = au.muted ? .45 : 1;
  fly.querySelector('#qsWifiList').onclick = e => {
    e.stopPropagation();
    fly.querySelector('#qsWifiPanel').classList.toggle('hidden');
  };
  // ADR-27: tile toggle adapter; connect/disconnect qua service (fix 2 nhóm nút chết)
  const qsReopen = () => { closeQuickSettings(); toggleQuickSettings();
    document.querySelector('#qsWifiPanel')?.classList.remove('hidden'); };
  fly.querySelector('#qsWifi').onclick = e => {
    if (e.target.closest('#qsWifiList')) return;
    audio.click(); netSet({ on: !netGet().wifiOn }); qsReopen();
  };
  fly.querySelectorAll('[data-conn]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click(); netConnect(b.dataset.conn); qsReopen();
  });
  fly.querySelectorAll('.qs-net.conn').forEach(x => x.onclick = e => {
    e.stopPropagation(); audio.click(); netDisconnect(); qsReopen();
  });
  fly.querySelector('#qsNight').onclick = () => {
    store.set(s => { s.time = s.time === 'day' ? 'night' : 'day'; });
    closeQuickSettings();
  };
  fly.querySelector('#qsSettings').onclick = () => { closeQuickSettings(); launch('settings'); };
  qsEl = fly;
}

