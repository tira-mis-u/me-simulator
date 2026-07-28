// ============================================================
// AUDIO — synthesized WebAudio, all driven by state (no assets)
// ═══ ADR-28: AUDIO SERVICE — audioState là SOURCE OF TRUTH duy nhất ═══
// {master, muted, device, categories{system,notification,media}} persist 'audioState'.
// audioSet = CỬA GHI DUY NHẤT. setVolume giữ TÊN = alias audioVolume (app.js HUD frozen
// tự đi qua service — diệt desync 2 đường ghi). Mute là CỜ — master giữ vị trí (Windows).
// ============================================================
import { uiGet, uiSet } from '../core/state.js';

let ctx = null, master = null;
let fanNode = null, humNode = null, windNode = null;
const catGain = {};                    // category bus: system / notification / media

const AUDIO_DEFAULTS = {
  master: 0.7, muted: false,
  device: 'Speakers (Realtek High Definition Audio)',
  categories: { system: 1, notification: 1, media: 1 },
};
let audioState = null;
const audioSubs = new Set();
function audioHydrateState() {
  if (audioState) return;
  const saved = uiGet('audioState', null);
  if (saved) { audioState = { ...structuredClone(AUDIO_DEFAULTS), ...saved }; return; }
  // migration MỘT CHIỀU từ key cũ ('volume' 0 nghĩa là đang mute kiểu cũ)
  const oldVol = uiGet('volume', null);
  audioState = structuredClone(AUDIO_DEFAULTS);
  if (typeof oldVol === 'number') {
    audioState.muted = oldVol === 0;
    audioState.master = oldVol > 0 ? oldVol : (uiGet('preMuteVolume', null) || 0.7);
  }
  uiSet('audioState', audioState);
}
// ADR-28 + bug-pattern #1 của project: app.js chạm audio graph (setFan/ensure) TRƯỚC khi
// IndexedDB nạp xong → hydrate sớm ăn default stale. hydrateShellState (chạy SAU load)
// gọi đây để đọc lại state thật — cùng cơ chế mọi service khác của shell.
export function audioRehydrate() {
  audioState = null;
  audioHydrateState();
  applyGain();
}
function applyGain() {
  if (!master) return;
  const eff = audioState.muted ? 0 : audioState.master;
  master.gain.value = eff;
  for (const k of Object.keys(catGain)) catGain[k].gain.value = audioState.categories[k] ?? 1;
}
export function audioGet() {
  audioHydrateState();
  return { ...audioState, effective: audioState.muted ? 0 : audioState.master };
}
export function audioSet(patch) {                     // CỬA GHI DUY NHẤT
  audioHydrateState();
  audioState = { ...audioState, ...patch,
    categories: { ...audioState.categories, ...(patch.categories || {}) } };
  uiSet('audioState', audioState);
  // mirror key cũ (app.js HUD hydrate + rollback) — chiều ghi duy nhất từ service
  uiSet('volume', audioState.muted ? 0 : audioState.master);
  if (audioState.master > 0) uiSet('preMuteVolume', audioState.master);
  applyGain();
  audioSubs.forEach(f => { try { f(audioGet()); } catch {} });
}
export function audioSubscribe(fn) { audioSubs.add(fn); return () => audioSubs.delete(fn); }
export function audioVolume(v) {
  v = Math.max(0, Math.min(1, +v || 0));
  // Windows: kéo slider khi đang mute = unmute
  audioSet({ master: v, muted: v === 0 ? audioGet().muted : false });
}
export function audioMute(force) {
  audioHydrateState();
  audioSet({ muted: force !== undefined ? !!force : !audioState.muted });
}
// registry one-shots + loops cho audioPlay/audioStop (đủ API — tên nội bộ giữ nguyên)
export function audioPlay(name, ...a) { (AUDIO_ONESHOTS[name] || (() => {}))(...a); }
export function audioStop(name) { const l = AUDIO_LOOPS[name]; if (l) l(false); }

function ensure() {
  if (ctx) return true;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.connect(ctx.destination);
    for (const k of ['system', 'notification', 'media']) {
      catGain[k] = ctx.createGain();
      catGain[k].connect(master);
    }
    audioHydrateState();
    applyGain();
  } catch (e) { return false; }
  return true;
}
export function unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume(); }
// GIỮ TÊN — alias service (app.js rngVol frozen line 1969 tự qua cửa ghi duy nhất)
export function setVolume(v) { audioVolume(v); }
const bus = k => catGain[k] || master;

function noiseBuffer(seconds = 2) {
  const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

// ---- one-shots ----
export function click(freq = 2200, dur = 0.03, gain = 0.25) {
  if (!ensure()) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g); g.connect(bus('system'));
  o.start(); o.stop(ctx.currentTime + dur);
}
export function switchClick() { click(1400, 0.04, 0.3); }
export function lampClick()   { click(2600, 0.025, 0.22); }
export function keyTap()      { click(900 + Math.random() * 700, 0.02, 0.14); }
export function plugSound(inn){ click(inn ? 500 : 350, 0.06, 0.3); }
export function pageFlip() {
  if (!ensure()) return;
  const s = ctx.createBufferSource(); s.buffer = noiseBuffer(0.12);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3000; f.Q.value = 0.7;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.18, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
  s.connect(f); f.connect(g); g.connect(bus('system')); s.start();
}
export function bootBeep() {
  if (!ensure()) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(880, ctx.currentTime);
  o.frequency.setValueAtTime(1320, ctx.currentTime + 0.12);
  g.gain.setValueAtTime(0.12, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
  o.connect(g); g.connect(bus('system')); o.start(); o.stop(ctx.currentTime + 0.3);
}
export function notifPing() {
  if (!ensure()) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = 1760;
  g.gain.setValueAtTime(0.08, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
  o.connect(g); g.connect(bus('notification')); o.start(); o.stop(ctx.currentTime + 0.25);
}

// ---- loops (state-driven) ----
function makeNoiseLoop(filterFreq, gainVal) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(2); src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq;
  const g = ctx.createGain(); g.gain.value = 0;
  src.connect(f); f.connect(g); g.connect(bus('media')); src.start();
  return { g, target: gainVal };
}
export function setFan(on) {          // PC fan
  if (!ensure()) return;
  if (!fanNode) fanNode = makeNoiseLoop(320, 0.05);
  fanNode.g.gain.linearRampToValueAtTime(on ? fanNode.target : 0, ctx.currentTime + 0.4);
}
export function setHum(on) {          // router electronic hum
  if (!ensure()) return;
  if (!humNode) {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 120;
    const g = ctx.createGain(); g.gain.value = 0;
    o.connect(g); g.connect(bus('media')); o.start();
    humNode = { g, target: 0.012 };
  }
  humNode.g.gain.linearRampToValueAtTime(on ? humNode.target : 0, ctx.currentTime + 0.3);
}
let acNode = null;
export function setAC(on) {           // Mitsubishi AC airflow
  if (!ensure()) return;
  if (!acNode) acNode = makeNoiseLoop(480, 0.03);
  acNode.g.gain.linearRampToValueAtTime(on ? acNode.target : 0, ctx.currentTime + 0.6);
}
export function setWind(on) {         // window open ambience
  if (!ensure()) return;
  if (!windNode) windNode = makeNoiseLoop(600, 0.035);
  windNode.g.gain.linearRampToValueAtTime(on ? windNode.target : 0, ctx.currentTime + 0.8);
}

// ADR-28: registry cho audioPlay/audioStop (đủ API service; call-site cũ giữ tên hàm)
const AUDIO_ONESHOTS = { click, switchClick, lampClick, keyTap, plugSound, pageFlip, bootBeep, notifPing };
const AUDIO_LOOPS = { fan: setFan, hum: setHum, ac: setAC, wind: setWind };
