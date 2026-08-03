// ============================================================
// PERSONALIZATION + THEME SERVICE (ADR-23/24) — extracted from desktop.js
// ============================================================
// ═══════════════ ADR-23: DESKTOP PERSONALIZATION SERVICE ═══════════════
// persState = SOURCE OF TRUTH duy nhất (persist 'personalization2', migration từ
// 'wallpaper'/'accent' cũ). persSet = CỬA GHI DUY NHẤT · persApply = EFFECT PROVIDER DUY NHẤT.
const PERS_DEFAULTS = {
  bgMode: 'picture',                                    // 'picture' | 'solid' | 'slideshow'
  picture: { kind: 'preset', id: 'blue' },              // | {kind:'file', dir, name}
  fit: 'fill',                                          // 'fill'|'fit'|'stretch'|'center'|'tile'
  solid: '#0078d4',
  slideshow: { dir: 'Pictures', intervalMin: 10 },
  accent: '#0067c0',
};
const PERS_SOLIDS = ['#0078d4', '#c30052', '#7719aa', '#0f7b0f', '#c74634', '#2b2f36', '#000000'];
const PERS_THEMES = [
  { id: 'win11', label: 'Windows (light)', wp: 'blue', accent: '#0067c0' },
  { id: 'dark', label: 'Windows (dark)', wp: 'dark', accent: '#7719aa' },
  { id: 'sunrise', label: 'Sunrise', wp: 'sunrise', accent: '#c74634' },
  { id: 'forest', label: 'Forest', wp: 'forest', accent: '#0f7b0f' },
  { id: 'slate', label: 'Slate', wp: 'slate', accent: '#5c6bc0' },
];
let persState = null;
function persHydrate() {
  if (persState) return;
  const saved = uiGet('personalization2', null);
  if (saved) { persState = { ...structuredClone(PERS_DEFAULTS), ...saved }; return; }
  // migration MỘT CHIỀU từ key cũ (giữ key cũ — rollback an toàn)
  persState = structuredClone(PERS_DEFAULTS);
  const oldWp = uiGet('wallpaper', null), oldAc = uiGet('accent', null);
  if (oldWp && WALLPAPERS[oldWp]) persState.picture = { kind: 'preset', id: oldWp };
  if (oldAc) persState.accent = oldAc;
  uiSet('personalization2', persState);
}
function persGet() { persHydrate(); return persState; }
function persSet(patch) {
  persHydrate();
  persState = { ...persState, ...patch };
  uiSet('personalization2', persState);
  persApply();
}
// seam "Set as desktop background" (Explorer ctx — ADR-23 call-site 2)
// Danh sách fit của Windows — dùng chung cho Settings, Explorer, Photos (một nguồn)
const PERS_FITS = [['fill', 'Fill'], ['fit', 'Fit'], ['stretch', 'Stretch'], ['center', 'Center'], ['tile', 'Tile']];
function persSetPicture(dir, name, fit) {
  persSet({ bgMode: 'picture', picture: { kind: 'file', dir: fsCanon(dir), name }, ...(fit ? { fit } : {}) });
  persPushRecent({ kind: 'file', dir: fsCanon(dir), name });
  showToast({ icon: '🖼️', title: 'Desktop background', body: `${name} — ${(fit || persGet().fit)}` });
}
// "Recent images" của Windows = 6 hình nền ĐÃ DÙNG gần nhất (preset lẫn ảnh riêng)
function persRecent() {
  return uiGet('wpRecent', []).filter(r =>
    r.kind === 'preset' ? !!WALLPAPERS[r.id]
      : !!fsList(store.get().fs, r.dir || 'Pictures').find(x => x.name === r.name));
}
function persPushRecent(pic) {
  const key = p2 => p2.kind === 'preset' ? 'p:' + p2.id : 'f:' + p2.dir + '/' + p2.name;
  const cur = uiGet('wpRecent', []).filter(r => key(r) !== key(pic));
  uiSet('wpRecent', [pic, ...cur].slice(0, 6));
}
// slideshow engine — tick chỉ khi visible + DESKTOP; Next = nút thật của Win11
let persSlideTimer = null, persSlideIdx = 0;
function persSlideNext() {
  const p = persGet();
  const imgs = phListIn(p.slideshow.dir || 'Pictures');
  if (!imgs.length) return false;
  persSlideIdx = (persSlideIdx + 1) % imgs.length;
  persApply();
  return true;
}
function persSlideSchedule() {
  clearInterval(persSlideTimer); persSlideTimer = null;
  const p = persGet();
  if (p.bgMode !== 'slideshow') return;
  persSlideTimer = setInterval(() => {
    if (!visible || store.derived().screen !== 'DESKTOP') return;
    persSlideNext();
  }, Math.max(1, p.slideshow.intervalMin || 10) * 60000);
}
const PERS_FIT_CSS = {
  fill: { size: 'cover', repeat: 'no-repeat', position: 'center' },
  fit: { size: 'contain', repeat: 'no-repeat', position: 'center' },
  stretch: { size: '100% 100%', repeat: 'no-repeat', position: 'center' },
  center: { size: 'auto', repeat: 'no-repeat', position: 'center' },
  tile: { size: 'auto', repeat: 'repeat', position: 'top left' },
};
function persApply() {
  const p = persGet();
  const wpEl = document.getElementById('wallpaper');
  if (wpEl) {
    wpEl.style.backgroundColor = ''; wpEl.style.backgroundImage = '';
    wpEl.style.backgroundSize = ''; wpEl.style.backgroundRepeat = ''; wpEl.style.backgroundPosition = '';
    if (p.bgMode === 'solid') {
      wpEl.style.background = p.solid;
    } else if (p.bgMode === 'slideshow') {
      const imgs = phListIn(p.slideshow.dir || 'Pictures');
      if (imgs.length) {
        const f = imgs[persSlideIdx % imgs.length];
        const bm = phBitmap(f.name, f.content);
        const fit = PERS_FIT_CSS[p.fit] || PERS_FIT_CSS.fill;
        wpEl.style.background = `#0a1828 url("${bm.url}")`;
        wpEl.style.backgroundSize = fit.size; wpEl.style.backgroundRepeat = fit.repeat; wpEl.style.backgroundPosition = fit.position;
      } else wpEl.style.background = WALLPAPERS.blue;   // slideshow rỗng → fallback
    } else if (p.picture.kind === 'file') {
      const f = fsList(store.get().fs, p.picture.dir || 'Pictures').find(x => x.name === p.picture.name);
      if (f) {
        const bm = phBitmap(f.name, f.content);   // decoder chung ADR-16 — không decoder thứ hai
        const fit = PERS_FIT_CSS[p.fit] || PERS_FIT_CSS.fill;
        wpEl.style.background = `#0a1828 url("${bm.url}")`;
        wpEl.style.backgroundSize = fit.size; wpEl.style.backgroundRepeat = fit.repeat; wpEl.style.backgroundPosition = fit.position;
      } else wpEl.style.background = WALLPAPERS.blue;   // file mất → fallback an toàn (invariant 4)
    } else {
      wpEl.style.background = WALLPAPERS[p.picture.id] || WALLPAPERS.blue;
      wpEl.style.backgroundSize = 'cover';           // lớp SVG cánh hoa phủ kín màn hình
      wpEl.style.backgroundPosition = 'center';
      wpEl.style.backgroundRepeat = 'no-repeat';
    }
  }
  document.getElementById('screenEl').style.setProperty('--accent', p.accent);
  persSlideSchedule();
}
// GIỮ TÊN cũ — call-site frozen open() gọi applyPersonalization()
function applyPersonalization() { persApply(); themeApply(); }

// ═══════════════ ADR-24: WINDOWS THEME SERVICE (Light/Dark/Custom) ═══════════════
// themeState = SOURCE OF TRUTH duy nhất (persist 'themeState').
// mode: 'light' (Windows+app light) · 'dark' (Windows+app dark) · 'custom' (Windows dark +
// app light = trạng thái lịch sử của shell — default, zero-regression by construction).
// themeSet = CỬA GHI DUY NHẤT · themeApply = EFFECT PROVIDER DUY NHẤT (2 scope class trên
// #screenEl: th-win-light / th-app-dark). Terminal/VS Code dark riêng (.dark thắng scope).
const THEME_MODES = ['light', 'dark', 'custom'];
let themeState = null;
const themeSubs = new Set();
function themeHydrate() {
  if (themeState) return;
  const saved = uiGet('themeState', null);
  themeState = saved && THEME_MODES.includes(saved.mode) ? { ...saved } : { mode: 'custom' };
}
function themeGet() { themeHydrate(); return themeState; }
function themeSet(mode) {
  if (!THEME_MODES.includes(mode)) return false;
  themeHydrate();
  themeState = { ...themeState, mode };
  uiSet('themeState', themeState);
  themeApply();
  themeSubs.forEach(fn => { try { fn(themeState); } catch {} });
  return true;
}
function themeSubscribe(fn) { themeSubs.add(fn); return () => themeSubs.delete(fn); }
function themeApply() {
  const { mode } = themeGet();
  const scr = document.getElementById('screenEl');
  if (!scr) return;
  // scope kép: #screenEl (mọi surface trong màn hình) + body (ctx menu position:fixed
  // append vào body — Menu Engine frozen, không đổi chỗ append). VẪN một effect provider.
  for (const el of [scr, document.body]) {
    el.classList.toggle('th-win-light', mode === 'light');
    el.classList.toggle('th-app-dark', mode === 'dark');
  }
}
// P7: toggle có TÁC ĐỘNG THẬT lên shell (không phải toggle trưng bày)
function applySettingsToggles(tg) {
  // AUDIT-FIX: uiGet trả về giá trị ĐÃ LƯU kể cả khi nó là null (default chỉ dùng
  // khi key undefined) → `tg` null làm tg.transparency ném, open() chết, desktop
  // KHÔNG BAO GIỜ mở lại được (đo được: brick vĩnh viễn qua mọi lần reload).
  tg = tg || uiGet('settingsToggles', null) || { transparency: true, animations: true };
  if (typeof tg !== 'object') tg = { transparency: true, animations: true };
  const scr = document.getElementById('screenEl');
  scr.classList.toggle('no-transparency', tg.transparency === false);
  scr.classList.toggle('no-animations', tg.animations === false);
  scr.classList.toggle('night-light', tg.nightlight === true);   // ADR-12: hết toggle giả
}

// ═══════════════ TASK MANAGER (ADR-11 REBUILD) ═══════════════
