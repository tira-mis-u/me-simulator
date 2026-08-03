// ============================================================
// DEBUG INSTRUMENTATION — F3 overlay · F4 isolation panel · F5 shadow helpers
// Every number here is measured from THE RUNNING APP, not guessed.
// Do not remove until the movement bug is confirmed solved.
// ============================================================
import * as THREE from 'three';

// ---- subsystem kill-switches (Phase 3 binary isolation) ----
export const FLAGS = {
  collision: true,
  hover: true,       // hover raycast + tooltip
  shadows: true,     // light.castShadow
  anims: true,       // fans / doors / flap / window pane
  audio: true,       // state-driven loops
  fovZoom: true,
  dragLook: true,    // mouse-look input
  contact: true,     // contact shadow blobs
  render: true,      // renderer.render itself (isolation only)
};

let ctx = null;      // refs provided by app.js
let overlayEl = null, isoEl = null, graphCv = null, graphCtx = null;
let visible = false;

// per-frame stats fed by app.js
const S = {
  raf: 0, physics: 0, renders: 0,
  dt: 0, frameMs: 0,
  phases: { player: 0, camera: 0, hover: 0, anim: 0, shadow: 0, render: 0 },
  longFrames: [],           // ring buffer of >20ms frames WITH phase breakdown
  history: new Float32Array(120), hIdx: 0,
};
let secTimer = 0, fpsCount = 0, fps = 0;
let helpers = null;

export function initDebug(c) {
  ctx = c;
  window.__FLAGS = FLAGS;      // runtime isolation control (Phase 3)
  window.__DBG = S;            // measured stats readable from console/probe
  window.__applyFlags = applyFlags;
  // ---------- overlay ----------
  overlayEl = document.createElement('div');
  overlayEl.style.cssText =
    'position:fixed;left:10px;top:10px;z-index:99;display:none;padding:10px 12px;' +
    'background:rgba(0,0,0,.82);color:#9fe8a0;font:11px/1.5 Consolas,monospace;' +
    'border-radius:8px;white-space:pre;pointer-events:none;max-width:440px';
  document.body.appendChild(overlayEl);

  graphCv = document.createElement('canvas');
  graphCv.width = 240; graphCv.height = 48;
  graphCv.style.cssText = 'position:fixed;left:10px;top:calc(10px + 380px);z-index:99;display:none;' +
    'background:rgba(0,0,0,.82);border-radius:6px';
  document.body.appendChild(graphCv);
  graphCtx = graphCv.getContext('2d');

  // ---------- isolation panel ----------
  isoEl = document.createElement('div');
  isoEl.style.cssText =
    'position:fixed;right:10px;top:60px;z-index:99;display:none;padding:10px 14px;' +
    'background:rgba(0,0,0,.88);color:#e8edf4;font:12px/1.9 Consolas,monospace;border-radius:8px';
  isoEl.innerHTML = '<b style="color:#ffd98a">PHASE 3 — BINARY ISOLATION</b><br>' +
    Object.keys(FLAGS).map(k =>
      `<label style="display:block;cursor:pointer"><input type="checkbox" data-f="${k}" checked> ${k}</label>`).join('') +
    '<span style="color:#8a97a8;font-size:10px">tắt từng cái → thử di chuyển → tìm thủ phạm</span>';
  document.body.appendChild(isoEl);
  isoEl.querySelectorAll('input').forEach(inp => inp.onchange = () => {
    FLAGS[inp.dataset.f] = inp.checked;
    applyFlags();
  });

  addEventListener('keydown', e => {
    // ADR-31 bug 13: F3/F4/F5 là phím DEBUG của game 3D. Khi người dùng đang ở
    // trong Windows (màn hình PC mở), Windows sở hữu bàn phím — F3=Search,
    // F5=Refresh. Không được bật overlay debug đè lên desktop.
    if (ctx?.isUIOpen && ctx.isUIOpen()) return;
    if (e.code === 'F3') { e.preventDefault(); visible = !visible; show(visible); }
    if (e.code === 'F4') { e.preventDefault(); isoEl.style.display = isoEl.style.display === 'none' ? 'block' : 'none'; }
    if (e.code === 'F5' && e.shiftKey === false) { e.preventDefault(); toggleHelpers(); }
    if (e.code === 'F9') {   // PART 2: MINIMAL MODE — only camera+controller+collision+render
      e.preventDefault();
      const min = !FLAGS.hover ? false : true;   // toggle
      for (const k of ['hover', 'shadows', 'anims', 'audio', 'fovZoom', 'contact']) FLAGS[k] = !min ? true : false;
      applyFlags();
      isoEl.querySelectorAll('input').forEach(i => { i.checked = FLAGS[i.dataset.f]; });
      console.log(min ? 'MINIMAL MODE ON — chỉ camera/controller/collision/render' : 'MINIMAL MODE OFF');
    }
    // BƯỚC 2 — CTRL+1..7: bật DẦN từng subsystem (binary isolation levels)
    // CTRL+1 = controller+collision+render ONLY … CTRL+7 = full room
    if (e.ctrlKey && e.code.startsWith('Digit')) {
      const lvl = +e.code.slice(5);
      if (lvl >= 1 && lvl <= 7) {
        e.preventDefault();
        const order = ['shadows', 'anims', 'hover', 'audio', 'contact', 'fovZoom'];
        order.forEach((k, i) => { FLAGS[k] = i < (lvl - 1); });
        applyFlags();
        isoEl.querySelectorAll('input').forEach(i => { i.checked = FLAGS[i.dataset.f]; });
        console.log(`ISOLATION LEVEL ${lvl}: bật [${order.slice(0, lvl - 1).join(', ') || 'không gì cả — chỉ controller+collision+render'}]`);
      }
    }
  });
}
function show(v) {
  overlayEl.style.display = v ? 'block' : 'none';
  graphCv.style.display = v ? 'block' : 'none';
}
function applyFlags() {
  if (!ctx) return;
  ctx.sun.castShadow = FLAGS.shadows;
  ctx.lampSpot.castShadow = FLAGS.shadows;
  ctx.setContactVisible(FLAGS.contact);
  if (!FLAGS.audio) ctx.audioMute();
}

// ---------- PHASE 4 shadow-camera visualizers (F5) ----------
function toggleHelpers() {
  if (!ctx) return;
  if (helpers) {
    helpers.forEach(h => ctx.scene.remove(h));
    helpers = null;
    return;
  }
  helpers = [
    new THREE.DirectionalLightHelper(ctx.sun, 0.5, 0xff0000),
    new THREE.CameraHelper(ctx.sun.shadow.camera),
    new THREE.SpotLightHelper(ctx.lampSpot, 0x00ff00),
    new THREE.CameraHelper(ctx.lampSpot.shadow.camera),
  ];
  helpers.forEach(h => ctx.scene.add(h));
}

// ---------- called by app.js every frame ----------
export function frame(data) {
  S.raf++;
  fpsCount++;
  S.dt = data.dt;
  S.frameMs = data.frameMs;
  S.phases = data.phases;
  S.physics = data.physics;
  S.renders++;

  S.history[S.hIdx] = data.frameMs;
  S.hIdx = (S.hIdx + 1) % S.history.length;

  if (data.frameMs > 20) {
    const p = data.phases;
    S.longFrames.push(
      `${(performance.now() / 1000).toFixed(1)}s ${data.frameMs.toFixed(1)}ms ` +
      `[ply ${p.player.toFixed(1)} cam ${p.camera.toFixed(1)} hov ${p.hover.toFixed(1)} ` +
      `ani ${p.anim.toFixed(1)} rnd ${p.render.toFixed(1)}]`);
    if (S.longFrames.length > 6) S.longFrames.shift();
  }

  secTimer += data.dt;
  if (secTimer >= 0.5) { fps = Math.round(fpsCount / secTimer); fpsCount = 0; secTimer = 0; }

  if (!visible) return;
  drawOverlay(data);
  drawGraph();
}

function drawOverlay(d) {
  const p = S.phases;
  const info = ctx.renderer.info;
  const keys = Object.entries(d.keys).filter(([, v]) => v).map(([k]) => k).join(' ') || '(none)';
  const spd = d.velocity.length().toFixed(2);
  const dir = spd > 0.01 ? `(${d.velocity.x.toFixed(1)},${d.velocity.z.toFixed(1)})` : '—';
  const hot = S.frameMs > 20;
  overlayEl.style.color = hot ? '#ff7b72' : '#9fe8a0';
  overlayEl.textContent =
`══ DEBUG (F3) · isolation (F4) · light helpers (F5) ══
FPS            ${fps}
Frame Time     ${S.frameMs.toFixed(2)} ms ${hot ? '◄◄◄ >20ms!' : ''}
Delta Time     ${(S.dt * 1000).toFixed(2)} ms
── phases (ms) ─────────────────
 player        ${p.player.toFixed(2)}
 camera        ${p.camera.toFixed(2)}
 hover/raycast ${p.hover.toFixed(2)}
 animations    ${p.anim.toFixed(2)}
 render+shadow ${p.render.toFixed(2)}
── movement ────────────────────
Keys           ${keys}
Speed          ${spd} m/s  dir ${dir}
Pos            ${d.pos.x.toFixed(2)}, ${d.pos.y.toFixed(2)}, ${d.pos.z.toFixed(2)}
Grounded       ${d.grounded}   CollisionHits ${d.collisions}
Yaw/Pitch      ${d.yaw.toFixed(3)} / ${d.pitch.toFixed(3)}
MouseΔ (frame) ${d.mdx}, ${d.mdy}
PointerLock    ${d.locked}
── counters ────────────────────
rAF calls      ${S.raf}
physics steps  ${S.physics}
render calls   ${info.render.calls}   tris ${info.render.triangles}
geometries     ${info.memory.geometries}   textures ${info.memory.textures}
pixel ratio    ${d.pixelRatio ?? '—'}
── frames >20ms (last 6) ───────
${S.longFrames.join('\n') || '(none yet)'}`;
}

function drawGraph() {
  const c = graphCtx, W = 240, H = 48;
  c.clearRect(0, 0, W, H);
  c.fillStyle = 'rgba(255,255,255,.15)';
  c.fillRect(0, H - (16.7 / 40) * H, W, 1);          // 60fps line
  c.fillRect(0, H - (33.3 / 40) * H, W, 1);          // 30fps line
  for (let i = 0; i < S.history.length; i++) {
    const v = S.history[(S.hIdx + i) % S.history.length];
    const h = Math.min(H, (v / 40) * H);
    c.fillStyle = v > 20 ? '#ff5544' : v > 17.5 ? '#e8b93a' : '#39d353';
    c.fillRect(i * 2, H - h, 2, h);
  }
}
