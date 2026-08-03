// ============================================================
// FLUENT ICON SYSTEM — inline SVG theo phong cách Windows 11
// (Segoe Fluent style: mono stroke-rounded cho menu/toolbar,
//  full-color 3D-ish cho app & file icons).
// KHÔNG Font Awesome trong bất kỳ surface Windows nào.
// ============================================================

// ---------- MONO (stroke, currentColor) ----------
const M = {
  // mũi tên shortcut (overlay góc dưới trái, đúng Windows)
  scArrow: '<path d="M6 18V7.5h10.5" stroke-width="2.6"/><path d="M12.5 3.6 17 7.9l-4.6 4.2" stroke-width="2.6"/>',
  // ── công cụ Paint: hình đúng nghĩa để nhìn là biết nút nào ──
  ptBrush: '<path d="M15.5 4.8a2.4 2.4 0 0 1 3.4 3.4l-7.6 7.6-4.2.8.8-4.2z"/><path d="M6.5 15.5c-1.6.5-2 2.2-2 4 1.8 0 3.5-.4 4-2"/>',
  ptEraser: '<path d="M8.5 19.5H19"/><path d="M15.2 4.9 4.9 15.2a1.8 1.8 0 0 0 0 2.6l1.8 1.8a1.8 1.8 0 0 0 2.6 0L19.6 9.3a1.8 1.8 0 0 0 0-2.6l-1.8-1.8a1.8 1.8 0 0 0-2.6 0z"/><path d="M10.5 9.6l4.9 4.9"/>',
  ptFill: '<path d="M11 3.5 4.6 9.9a1.6 1.6 0 0 0 0 2.3l5.2 5.2a1.6 1.6 0 0 0 2.3 0l6.4-6.4z"/><path d="M4 12.2h15.5"/><path d="M20.5 15c1.1 1.6 1.6 2.7 1.6 3.4a1.6 1.6 0 1 1-3.2 0c0-.7.5-1.8 1.6-3.4z"/>',
  ptLine: '<path d="M4.5 19.5 19.5 4.5"/><circle cx="4.5" cy="19.5" r="1.6"/><circle cx="19.5" cy="4.5" r="1.6"/>',
  ptRect: '<rect x="4" y="6" width="16" height="12" rx="1.4"/>',
  ptEllipse: '<ellipse cx="12" cy="12" rx="8" ry="6"/>',
  ptText: '<path d="M5 6.5V4.8h14v1.7"/><path d="M12 4.8v14.4"/><path d="M9 19.2h6"/>',
  cut: '<circle cx="6" cy="6.5" r="2.4"/><circle cx="6" cy="17.5" r="2.4"/><path d="M8.1 8 20 18.5M8.1 16 20 5.5"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.3a2 2 0 0 0-2-2H6.3a2 2 0 0 0-2 2v7.2a2 2 0 0 0 2 2h2.2"/>',
  paste: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9.2 4.5a2.8 2.8 0 0 1 5.6 0"/><path d="M9 11h6M9 15h6"/>',
  rename: '<path d="M4.5 19.5l4.2-.9L19.4 7.9a2 2 0 0 0-2.8-2.8L5.9 15.8l-1.4 3.7z"/><path d="M14.5 6.7l2.8 2.8"/>',
  share: '<path d="M13.5 5.5 19.5 11l-6 5.5v-3.4c-5 0-8 1.6-9.5 5 0-6 3.5-9.6 9.5-10V5.5z"/>',
  delete: '<path d="M4.5 6.8h15M9.8 6.8V5.3c0-.7.6-1.3 1.3-1.3h1.8c.7 0 1.3.6 1.3 1.3v1.5"/><path d="M6.6 6.8l.9 12.2a2 2 0 0 0 2 1.8h5a2 2 0 0 0 2-1.8l.9-12.2"/><path d="M10 10.5v6.5M14 10.5V17"/>',
  restore: '<path d="M5.2 8.5A8 8 0 1 1 4 14.5"/><path d="M4.5 3.5v5h5"/>',
  refresh: '<path d="M18.8 8.5A8 8 0 1 0 20 14.5"/><path d="M19.5 3.5v5h-5"/>',
  sort: '<path d="M7 4.5v14M7 18.5l-3-3.4M7 18.5l3-3.4M17 19.5v-14M17 5.5l3 3.4M17 5.5l-3 3.4"/>',
  view: '<rect x="4" y="4" width="7" height="7" rx="1.4"/><rect x="13" y="4" width="7" height="7" rx="1.4"/><rect x="4" y="13" width="7" height="7" rx="1.4"/><rect x="13" y="13" width="7" height="7" rx="1.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  info: '<circle cx="12" cy="12" r="8.4"/><path d="M12 11.2v5"/><path d="M12 7.8v.3"/>',
  star: '<path d="M12 4.6l2.3 4.6 5.1.8-3.7 3.6.9 5.1L12 16.3l-4.6 2.4.9-5.1-3.7-3.6 5.1-.8L12 4.6z"/>',
  zip: '<path d="M4 8.5V7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8.5z"/><path d="M12 7.5v1.6M12 10.7v1.6M12 13.9v1.6"/>',
  copypath: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9.2 4.5a2.8 2.8 0 0 1 5.6 0"/><path d="M9 12.5h6M9 15.8h3.5"/>',
  more: '<circle cx="5.5" cy="12" r="1.15" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.15" fill="currentColor" stroke="none"/>',
  openwith: '<path d="M13.5 4.5h6v6"/><path d="M19.2 4.8 11 13"/><path d="M19.5 14v4a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2h4"/>',
  open: '<path d="M4 18.5V7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1"/><path d="M4 18.5 6.2 11h15.3l-2.4 7.5H4z"/>',
  foldernew: '<path d="M4 8.5V7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v3"/><path d="M4 8.5V18a2 2 0 0 0 2 2h6"/><path d="M17.5 14.5v6M14.5 17.5h6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>',
  pin: '<path d="M13.2 4.2l6.6 6.6-1.4 1.4-1-.3-3.4 3.4.2 2.4-1.5 1.5-3.5-3.5-4.4 4.4-1.1-1.1 4.4-4.4-3.5-3.5 1.5-1.5 2.4.2 3.4-3.4-.3-1 1.6-1.2z"/>',
  filter: '<path d="M4.5 5.5h15l-5.8 6.9v5.2l-3.4 1.9v-7.1L4.5 5.5z"/>',
  music: '<path d="M9.2 17.5V6.6l9.3-2v10.6"/><circle cx="7" cy="17.5" r="2.2"/><circle cx="16.3" cy="15.2" r="2.2"/>',
  video: '<rect x="3.5" y="6" width="12.5" height="12" rx="2"/><path d="M16 10.8l4.5-2.6v7.6L16 13.2"/>',
  terminal: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7.5 10l3 2.4-3 2.4M12.8 15.2h4"/>',
  display: '<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/>',
  personalize: '<path d="M13.8 5.4l4.8 4.8-8 8c-1 1-3.9 2.1-5.4.6s-.4-4.4.6-5.4l8-8z"/><path d="M13.8 5.4 16 3.6c.8-.7 2-.6 2.8.2l1.4 1.4c.8.8.9 2 .2 2.8l-1.8 2.2"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h9.5a6 6 0 0 1 0 12H10"/>',
  check: '<path d="M5 12.6l4.4 4.4L19 7.4"/>',
  chevR: '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
  chevL: '<path d="M15 5.5 8.5 12l6.5 6.5"/>',
  chevU: '<path d="M5.5 15 12 8.5 18.5 15"/>',
  chevD: '<path d="M5.5 9 12 15.5 18.5 9"/>',
  home: '<path d="M4 11.3 12 4.5l8 6.8"/><path d="M6.4 10.3v8.2c0 .8.7 1.5 1.5 1.5h8.2c.8 0 1.5-.7 1.5-1.5v-8.2"/>',
  cloud: '<path d="M7 18.5a4.3 4.3 0 1 1 .9-8.6A5.8 5.8 0 0 1 19 11.6a3.5 3.5 0 0 1-.7 6.9H7z"/>',
  download: '<path d="M12 4v9.5M12 13.5 8.2 9.7M12 13.5l3.8-3.8"/><path d="M5 16.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1.5"/>',
  drive: '<rect x="3.5" y="9.5" width="17" height="7" rx="1.8"/><path d="M6 9.5l2.1-4h7.8l2.1 4"/><path d="M16.8 13h.01"/>',
  pc: '<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/>',
  search: '<circle cx="11" cy="11" r="6.3"/><path d="M15.7 15.7 20.5 20.5"/>',
  arrowL: '<path d="M19 12H5.5"/><path d="M10.8 6.7 5.5 12l5.3 5.3"/>',
  arrowR: '<path d="M5 12h13.5"/><path d="M13.2 6.7 18.5 12l-5.3 5.3"/>',
  arrowU: '<path d="M12 19V5.5"/><path d="M6.7 10.8 12 5.5l5.3 5.3"/>',
  wifi: '<path d="M4 9.8a12.2 12.2 0 0 1 16 0"/><path d="M7 13.1a8.1 8.1 0 0 1 10 0"/><path d="M9.9 16.2a4.1 4.1 0 0 1 4.2 0"/><circle cx="12" cy="19" r="1" fill="currentColor" stroke="none"/>',
  ethernet: '<rect x="5" y="7.5" width="14" height="9.5" rx="1.5"/><path d="M9 7.5V5h6v2.5"/><path d="M8.5 17v-3.2M12 17v-3.2M15.5 17v-3.2"/>',
  nonet: '<path d="M4 9.8a12.2 12.2 0 0 1 16 0M7 13.1a8.1 8.1 0 0 1 10 0"/><circle cx="12" cy="19" r="1" fill="currentColor" stroke="none"/><path d="M4.5 4.5l15 15"/>',
  volume: '<path d="M4 10v4h3l4.5 3.7V6.3L7 10H4z"/><path d="M15.3 9.2a4.3 4.3 0 0 1 0 5.6M17.8 6.8a7.6 7.6 0 0 1 0 10.4"/>',
  battery: '<rect x="3.5" y="8" width="15.5" height="8" rx="2"/><path d="M21.3 11v2"/><rect x="5.5" y="10" width="8.5" height="4" rx=".8" fill="currentColor" stroke="none"/>',
  power: '<path d="M12 4v7.5"/><path d="M7.2 6.7a7.6 7.6 0 1 0 9.6 0"/>',
  moon: '<path d="M19.5 14.2A8.2 8.2 0 0 1 9.8 4.5 8.2 8.2 0 1 0 19.5 14.2z"/>',
  taskview: '<rect x="4" y="6.5" width="12.5" height="10.5" rx="2"/><path d="M8.5 4.2H18a2 2 0 0 1 2 2v8"/>',
  file: '<path d="M6.5 3.5H14l4.5 4.5v12a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 20V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M14 3.5V8h4.5"/>',
  folder: '<path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 9.8h16M8.5 3.5v4M15.5 3.5v4"/>',
  user: '<circle cx="12" cy="8.2" r="3.7"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 4.2l.9 2.2 2.3-.5 1.4 2 2.3.4-.1 2.4 1.9 1.3-1 2.2 1 2.2-1.9 1.3.1 2.4-2.3.4-1.4 2-2.3-.5-.9 2.2-.9-2.2-2.3.5-1.4-2-2.3-.4.1-2.4-1.9-1.3 1-2.2-1-2.2L5.4 8.3l-.1-2.4 2.3-.4 1.4-2 2.3.5.9-2.2z" stroke-width="1.2"/>',
  play: '<path d="M8 5.5v13l10-6.5-10-6.5z"/>',
  branch: '<circle cx="6.5" cy="6" r="2.2"/><circle cx="6.5" cy="18" r="2.2"/><circle cx="17.5" cy="8.5" r="2.2"/><path d="M6.5 8.2v7.6"/><path d="M15.6 10 9 16"/>',
  extensions: '<rect x="4" y="12.5" width="7" height="7" rx="1.2"/><rect x="13" y="12.5" width="7" height="7" rx="1.2"/><rect x="13" y="3.5" width="7" height="7" rx="1.2"/><rect x="4" y="3.5" width="7" height="7" rx="1.2" transform="rotate(45 7.5 7)"/>',
  bug: '<circle cx="12" cy="13" r="5"/><path d="M12 8V5.5M8.5 9.5 6 7M15.5 9.5 18 7M7 13H4M20 13h-3M8.5 16.5 6 19M15.5 16.5 18 19"/>',
  minimize: '<path d="M5 12h14" stroke-width="1.4"/>',
  maximize: '<rect x="5.5" y="5.5" width="13" height="13" rx="1.5" stroke-width="1.4"/>',
  restoreDown: '<rect x="5" y="8" width="11" height="11" rx="1.5" stroke-width="1.4"/><path d="M8.5 5.2h9a1.6 1.6 0 0 1 1.6 1.6v9" stroke-width="1.4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18" stroke-width="1.4"/>',
  globe: '<circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8M12 3.6c-4.8 4.8-4.8 12 0 16.8 4.8-4.8 4.8-12 0-16.8z"/>',
  lock: '<rect x="6" y="10.5" width="12" height="9" rx="2"/><path d="M8.5 10.5v-3a3.5 3.5 0 0 1 7 0v3"/>',
  book: '<path d="M4.5 5.5A2 2 0 0 1 6.5 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-12z"/><path d="M8.5 4v16"/>',
  chart: '<path d="M4.5 19.5h15"/><path d="M6.5 15.5l3.5-4 3 2.5 4.5-6"/>',
  eye: '<path d="M3.5 12S6.5 6 12 6s8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6z"/><circle cx="12" cy="12" r="2.6"/>',
  clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.5V12l3 2.5"/>',
};

// ---------- COLOR APP/FILE ICONS (viewBox 48) ----------
const C = {
  folder: `<path d="M5 12.5A3.5 3.5 0 0 1 8.5 9h9.2l4.4 4.2H39.5A3.5 3.5 0 0 1 43 16.7v2H5v-6.2z" fill="#d99b2b"/>
    <rect x="5" y="15.5" width="38" height="23.5" rx="3.5" fill="url(#gfo)"/>
    <defs><linearGradient id="gfo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd97e"/><stop offset="1" stop-color="#f0b23e"/></linearGradient></defs>`,
  folderOpen: `<path d="M5 12.5A3.5 3.5 0 0 1 8.5 9h9.2l4.4 4.2H37A3.5 3.5 0 0 1 40.5 17v3H5v-7.5z" fill="#d99b2b"/>
    <path d="M8.2 20h32.6a3 3 0 0 1 2.9 3.8l-3.6 12.5a4 4 0 0 1-3.8 2.9H8.5A3.5 3.5 0 0 1 5 35.7V23.2A3.2 3.2 0 0 1 8.2 20z" fill="url(#gfop)"/>
    <defs><linearGradient id="gfop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe094"/><stop offset="1" stop-color="#f2b73f"/></linearGradient></defs>`,
  recycleEmpty: `<path d="M12 14h24l-2.5 26a4 4 0 0 1-4 3.6h-11a4 4 0 0 1-4-3.6L12 14z" fill="url(#grc)" stroke="#7c99b4" stroke-width="1"/>
    <rect x="9.5" y="10.5" width="29" height="4.5" rx="2.2" fill="#b9cfe3" stroke="#7c99b4" stroke-width="1"/>
    <path d="M24 22l3.4 5.6h-2.1v.1c2.9.5 5 2.4 5.4 5.2l-3.2 1.9c.1-2.4-1-3.9-3.2-4.3v2.1L20.9 29l3.1-7zm-5.6 6.5 3.1 2-.9 1.7c-1 2.1-.4 3.9 1.5 5.1l-1.7 3c-3.3-1.7-4.5-5.5-2.9-8.8l.9-1.9-2.1-1.1h2.1zm12.4 9.9c2.2-.2 3.5-1.4 3.9-3.6l3.4.2c-.3 3.8-3 6.4-6.9 6.6h-2.1l.1 2.4-2.9-5.5h4.5z" fill="#3aa655"/>
    <defs><linearGradient id="grc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ddebf7" stop-opacity=".92"/><stop offset="1" stop-color="#adc6dd" stop-opacity=".92"/></linearGradient></defs>`,
  recycleFull: `<circle cx="18" cy="9" r="4.5" fill="#f4f7fa" stroke="#c3cfdb"/><circle cx="27" cy="7.5" r="3.6" fill="#e9eef4" stroke="#c3cfdb"/>
    <path d="M12 14h24l-2.5 26a4 4 0 0 1-4 3.6h-11a4 4 0 0 1-4-3.6L12 14z" fill="url(#grcf)" stroke="#7c99b4" stroke-width="1"/>
    <rect x="9.5" y="10.5" width="29" height="4.5" rx="2.2" fill="#b9cfe3" stroke="#7c99b4" stroke-width="1"/>
    <path d="M24 22l3.4 5.6h-2.1v.1c2.9.5 5 2.4 5.4 5.2l-3.2 1.9c.1-2.4-1-3.9-3.2-4.3v2.1L20.9 29l3.1-7zm-5.6 6.5 3.1 2-.9 1.7c-1 2.1-.4 3.9 1.5 5.1l-1.7 3c-3.3-1.7-4.5-5.5-2.9-8.8l.9-1.9-2.1-1.1h2.1zm12.4 9.9c2.2-.2 3.5-1.4 3.9-3.6l3.4.2c-.3 3.8-3 6.4-6.9 6.6h-2.1l.1 2.4-2.9-5.5h4.5z" fill="#3aa655"/>
    <defs><linearGradient id="grcf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ddebf7" stop-opacity=".92"/><stop offset="1" stop-color="#adc6dd" stop-opacity=".92"/></linearGradient></defs>`,
  edge: `<circle cx="24" cy="24" r="20" fill="url(#ge1)"/>
    <path d="M43.8 21.5C42.6 11.6 34.2 4 24 4 13.2 4 4.4 12.5 4 23.2c2.6-5.9 8.4-10.6 15.9-11 8.9-.4 15.6 4.6 16.4 10.9.5 4.3-2.2 7.4-6.2 7.4-3 0-5.2-2-4.8-5-2 1.1-3.1 3.2-2.6 5.7.8 3.9 5.6 6.2 10.8 5.1 6.6-1.4 10.9-7.5 10.3-14.8z" fill="url(#ge2)"/>
    <defs><linearGradient id="ge1" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0c59a4"/><stop offset=".6" stop-color="#1088cf"/><stop offset="1" stop-color="#31c1ce"/></linearGradient>
    <linearGradient id="ge2" x1="0" y1="0" x2="1" y2=".7"><stop offset="0" stop-color="#37bdff"/><stop offset="1" stop-color="#42e6a3"/></linearGradient></defs>`,
  terminal: `<rect x="4" y="6" width="40" height="36" rx="6" fill="#2f3136"/>
    <rect x="4" y="6" width="40" height="36" rx="6" fill="url(#gt1)"/>
    <path d="M12 18l8 6-8 6" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M24 30h11" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>
    <defs><linearGradient id="gt1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4d55"/><stop offset="1" stop-color="#26282d"/></linearGradient></defs>`,
  notepad: `<rect x="9" y="5" width="30" height="38" rx="4" fill="#fff" stroke="#c9d1da"/>
    <rect x="9" y="5" width="30" height="8" rx="4" fill="#3f8cd6"/><rect x="9" y="9" width="30" height="4" fill="#3f8cd6"/>
    <path d="M14 20h20M14 25.5h20M14 31h20M14 36.5h13" stroke="#9db4c9" stroke-width="2" stroke-linecap="round"/>`,
  paint: `<path d="M24 5C13 5 4.5 13 4.5 23.5 4.5 34 13 42 23 42c2.8 0 4.6-1.8 4.6-4 0-1.2-.5-2.2-1.2-3-.7-.8-1.2-1.8-1.2-3 0-2.4 2-4.4 4.5-4.4h5.1c5 0 8.7-3.8 8.7-8.6C43.5 11 34.7 5 24 5z" fill="#f4f1ea" stroke="#c9c2b4"/>
    <circle cx="14.5" cy="17" r="3.2" fill="#e33c2b"/><circle cx="24" cy="12.5" r="3.2" fill="#f0a04a"/><circle cx="33.5" cy="17" r="3.2" fill="#3e9e4f"/><circle cx="12.5" cy="27" r="3.2" fill="#3e78c9"/>`,
  code: `<path d="M33.5 4.5 14 22 8 17.2l-3.5 1.7v10.2L8 30.8l6-4.8 19.5 17.5 9-4.4v-30l-9-4.6zM33 32.6 20.4 24 33 15.4v17.2z" fill="url(#gvs)"/>
    <defs><linearGradient id="gvs" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#32b0f4"/><stop offset="1" stop-color="#1a7fd4"/></linearGradient></defs>`,
  calc: `<rect x="8" y="4" width="32" height="40" rx="6" fill="url(#gcal)"/>
    <rect x="13" y="9" width="22" height="9" rx="2.5" fill="#e8eef6"/>
    <g fill="#dfe7f2"><circle cx="16.5" cy="24.5" r="2.6"/><circle cx="24" cy="24.5" r="2.6"/><circle cx="31.5" cy="24.5" r="2.6"/>
    <circle cx="16.5" cy="31.5" r="2.6"/><circle cx="24" cy="31.5" r="2.6"/><circle cx="31.5" cy="31.5" r="2.6"/>
    <circle cx="16.5" cy="38" r="2.6"/><circle cx="24" cy="38" r="2.6"/></g><circle cx="31.5" cy="38" r="2.6" fill="#76b9ed"/>
    <defs><linearGradient id="gcal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#57667e"/><stop offset="1" stop-color="#3b4a63"/></linearGradient></defs>`,
  photos: `<circle cx="24" cy="15" r="8.5" fill="#e74856" opacity=".9"/><circle cx="33" cy="24" r="8.5" fill="#ffb900" opacity=".9"/>
    <circle cx="24" cy="33" r="8.5" fill="#0078d4" opacity=".9"/><circle cx="15" cy="24" r="8.5" fill="#10893e" opacity=".9"/>
    <circle cx="24" cy="24" r="6" fill="#fff"/>`,
  settings: `<g fill="#93a0af"><path d="M21.5 4h5l1 5.2 4 1.6 4.4-3 3.5 3.5-3 4.4 1.7 4 5.1 1v5l-5.1 1-1.7 4 3 4.4-3.5 3.5-4.4-3-4 1.7-1 5.1h-5l-1-5.1-4-1.7-4.4 3-3.5-3.5 3-4.4-1.6-4L4 26.5v-5l5.2-1 1.6-4-3-4.4 3.5-3.5 4.4 3 4-1.6 1-5.2z"/></g><circle cx="24" cy="24" r="7.5" fill="#dfe4ea"/>`,
  snip: `<rect x="6" y="10" width="36" height="28" rx="5" fill="url(#gsn)"/>
    <rect x="12" y="16" width="24" height="16" rx="2.5" fill="#fff" opacity=".92"/>
    <path d="M16 6.5 24 20M32 6.5 24 20" stroke="#5a3ea8" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    <circle cx="15" cy="5.5" r="2.6" fill="#7a5bd0"/><circle cx="33" cy="5.5" r="2.6" fill="#7a5bd0"/>
    <defs><linearGradient id="gsn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9b7ce0"/><stop offset="1" stop-color="#6d4bbd"/></linearGradient></defs>`,
  taskmgr: `<rect x="5" y="7" width="38" height="34" rx="6" fill="url(#gtm)"/>
    <path d="M11 30l7-9 6 5 8-11 5 5" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <defs><linearGradient id="gtm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b8de0"/><stop offset="1" stop-color="#1e63b8"/></linearGradient></defs>`,
  fileTxt: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#9aa9bb" stroke-width="1.6"/>
    <path d="M29 4v8h8" fill="#dbe4ee" stroke="#9aa9bb" stroke-width="1.6"/>
    <path d="M14.5 21h19M14.5 27h19M14.5 33h19M14.5 39h12" stroke="#4a86c5" stroke-width="2.8" stroke-linecap="round"/>`,
  fileImg: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <rect x="13.5" y="19" width="21" height="17" rx="2" fill="#d9ecff"/>
    <circle cx="19" cy="24.5" r="2.3" fill="#ffb900"/><path d="M13.5 33.5 21 27l5 4.5 4.5-3.5 4 4v2a2 2 0 0 1-2 2h-17a2 2 0 0 1-2-2v-.5z" fill="#3e9e4f"/>`,
  fileCode: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <path d="M18 22l-5.5 6 5.5 6M30 22l5.5 6-5.5 6M26 20l-4 16" stroke="#3f8cd6" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  filePdf: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <path d="M6 30h22a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" fill="#d13438"/><text x="17" y="39.4" font-family="Segoe UI,Arial,sans-serif" font-size="10.5" font-weight="700" fill="#fff" text-anchor="middle" letter-spacing="-.3">PDF</text>`,
  fileZip: `<path d="M7 12.5A2.5 2.5 0 0 1 9.5 10h9l3.4 3.6H38a2.5 2.5 0 0 1 2.5 2.5v20A2.5 2.5 0 0 1 38 38.6H9.5A2.5 2.5 0 0 1 7 36.1z" fill="url(#gzipf)" stroke="#c99a2e" stroke-width="1.1"/><rect x="21" y="10" width="6" height="21" rx="1" fill="#fff" stroke="#c99a2e" stroke-width="1"/><path d="M22.6 14h2.8M22.6 18h2.8M22.6 22h2.8M22.6 26h2.8" stroke="#c99a2e" stroke-width="1.7" stroke-linecap="round"/><defs><linearGradient id="gzipf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd77a"/><stop offset="1" stop-color="#f2b53d"/></linearGradient></defs>`,
  fileExe: `<rect x="6" y="8" width="36" height="32" rx="3.5" fill="url(#gexe)" stroke="#3a6ea5"/><rect x="6" y="8" width="36" height="7" rx="3.5" fill="#3a6ea5"/><circle cx="10.5" cy="11.5" r="1.2" fill="#fff" opacity=".9"/><circle cx="14.5" cy="11.5" r="1.2" fill="#fff" opacity=".7"/><path d="M17 21.5 24 26l7-4.5M17 21.5V30l7 4.5V26M31 21.5V30l-7 4.5" fill="none" stroke="#fff" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"/><defs><linearGradient id="gexe" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fa8dc"/><stop offset="1" stop-color="#4a86c5"/></linearGradient></defs>`,
  fileDll: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <path d="M24 20.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 3.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z" fill="#8a95a3"/><path d="M24 17.5v3M24 30.5v3M17.6 21.8l2.6 1.5M27.8 27.7l2.6 1.5M17.6 29.2l2.6-1.5M27.8 23.3l2.6-1.5" stroke="#8a95a3" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M6 30h22a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" fill="#7a8794"/><text x="17" y="39.4" font-family="Segoe UI,Arial,sans-serif" font-size="10.5" font-weight="700" fill="#fff" text-anchor="middle" letter-spacing="-.3">DLL</text>`,
  fileAudio: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <path d="M21 33.2V21.4l11-2.3v11.6" fill="none" stroke="#8557d3" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="18.6" cy="33.6" r="3" fill="#8557d3"/><circle cx="29.6" cy="31.3" r="3" fill="#8557d3"/>`,
  fileVideo: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <rect x="13" y="20" width="21" height="15" rx="2" fill="#2b7cd3"/><path d="M20.5 24.5 28 27.5l-7.5 3z" fill="#fff"/><path d="M13 24h3M13 28h3M13 32h3M31 24h3M31 28h3M31 32h3" stroke="#fff" stroke-width="1.5" opacity=".55" stroke-linecap="round"/>`,
  fileHtml: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <path d="M18 21l-5 6 5 6M30 21l5 6-5 6" fill="none" stroke="#e2603c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M6 30h22a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" fill="#e2603c"/><text x="17" y="39.4" font-family="Segoe UI,Arial,sans-serif" font-size="10.5" font-weight="700" fill="#fff" text-anchor="middle" letter-spacing="-.3">HTM</text>`,
  fileCss: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <path d="M6 30h22a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" fill="#2f6fd0"/><text x="17" y="39.4" font-family="Segoe UI,Arial,sans-serif" font-size="10.5" font-weight="700" fill="#fff" text-anchor="middle" letter-spacing="-.3">CSS</text>`,
  fileJson: `<path d="M11 4h18l8 8v30a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 9 42V6.5A2.5 2.5 0 0 1 11.5 4z" fill="#fff" stroke="#c9d1da"/>
    <path d="M29 4v8h8" fill="#e8edf3" stroke="#c9d1da"/>
    <path d="M20 20.5c-3 0-3.5 2-3.5 3.8s.5 3.2-2 3.7c2.5.5 2 1.9 2 3.7s.5 3.8 3.5 3.8M28 20.5c3 0 3.5 2 3.5 3.8s-.5 3.2 2 3.7c-2.5.5-2 1.9-2 3.7s-.5 3.8-3.5 3.8" fill="none" stroke="#c9a227" stroke-width="2.1" stroke-linecap="round"/>`,
  thispc: `<rect x="5" y="8" width="38" height="26" rx="3.5" fill="url(#gpc)" stroke="#54606e"/>
    <rect x="8" y="11" width="32" height="20" rx="1.5" fill="#2f6fdb"/>
    <path d="M18 40h12M24 34v6" stroke="#8a95a3" stroke-width="3" stroke-linecap="round"/>
    <defs><linearGradient id="gpc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7b8694"/><stop offset="1" stop-color="#535d6a"/></linearGradient></defs>`,
  widgets: `<rect x="5" y="5" width="18" height="18" rx="4" fill="#4cc2ff"/><rect x="25" y="5" width="18" height="18" rx="4" fill="#ffd23e"/>
    <rect x="5" y="25" width="18" height="18" rx="4" fill="#5bd67d"/><rect x="25" y="25" width="18" height="18" rx="4" fill="#7f8cf2"/>`,
  driveC: `<rect x="4" y="14" width="40" height="20" rx="3" fill="url(#gdrv)" stroke="#54606e"/>
    <circle cx="38" cy="24" r="2.2" fill="#3aa655"/>
    <rect x="8" y="19" width="18" height="3" rx="1.5" fill="#9aa7b5"/><rect x="8" y="25" width="12" height="3" rx="1.5" fill="#8593a2"/>
    <path d="M14 14v-3h20v3" stroke="#54606e" fill="none"/>
    <defs><linearGradient id="gdrv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dfe5ec"/><stop offset="1" stop-color="#aeb9c6"/></linearGradient></defs>
    <path d="M10 34 24 8h6L18 34z" fill="#4cc2ff" opacity=".85"/>`,
  driveD: `<rect x="4" y="14" width="40" height="20" rx="3" fill="url(#gdrv2)" stroke="#54606e"/>
    <circle cx="38" cy="24" r="2.2" fill="#3aa655"/>
    <rect x="8" y="19" width="18" height="3" rx="1.5" fill="#9aa7b5"/><rect x="8" y="25" width="12" height="3" rx="1.5" fill="#8593a2"/>
    <defs><linearGradient id="gdrv2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dfe5ec"/><stop offset="1" stop-color="#aeb9c6"/></linearGradient></defs>`,
};

// mono icon → svg string
export function fi(name, size = 16, cls = '') {
  const body = M[name];
  if (!body) return '';
  return `<svg class="fic ${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
// color icon → svg string
// BUG ĐÃ SỬA (đo được): mỗi icon màu nhúng <defs><linearGradient id="gvs">… với ID CỐ ĐỊNH.
// Cùng một icon được vẽ ở nhiều nơi (taskbar · title bar · Start · preview clone · Alt+Tab)
// ⇒ tài liệu có 4-6 phần tử TRÙNG ID. Trình duyệt chỉ phân giải `url(#gvs)` về phần tử ĐẦU TIÊN;
// khi bản sao đó bị gỡ (đóng cửa sổ, tắt preview) thì mọi icon còn lại trỏ vào ID không còn
// tồn tại ⇒ logo VS Code biến mất, Task Manager mất gradient thành khối đen.
// Sửa tận gốc: mỗi lần render cấp một hậu tố ID DUY NHẤT cho toàn bộ def + tham chiếu url(#…).
let _gradSeq = 0;
export function fc(name, size = 32, cls = '') {
  const body = C[name];
  if (!body) return '';
  let out = body;
  if (out.includes('url(#')) {
    const uid = 'i' + (++_gradSeq).toString(36);
    // đổi TÊN trong id="…" và mọi url(#…) khớp — chỉ trong chuỗi của chính icon này
    out = out.replace(/id="([\w-]+)"/g, (m, id) => `id="${id}-${uid}"`)
             .replace(/url\(#([\w-]+)\)/g, (m, id) => `url(#${id}-${uid})`);
  }
  return `<svg class="fic ${cls}" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${out}</svg>`;
}
// file icon theo đuôi tên
export function ffile(name, size = 20) {
  const n = (name || '').toLowerCase();
  const ext = n.includes('.') ? n.slice(n.lastIndexOf('.') + 1) : '';
  switch (ext) {
    case 'zip': case 'rar': case '7z': case 'tar': case 'gz': return fc('fileZip', size);
    case 'pdf': case 'xps': return fc('filePdf', size);
    case 'exe': case 'msi': case 'bat': case 'cmd': return fc('fileExe', size);
    case 'dll': case 'sys': case 'ini': case 'dat': case 'log': return fc('fileDll', size);
    case 'mp3': case 'wav': case 'flac': case 'm4a': case 'ogg': return fc('fileAudio', size);
    case 'mp4': case 'mkv': case 'avi': case 'mov': case 'wmv': return fc('fileVideo', size);
    case 'html': case 'htm': return fc('fileHtml', size);
    case 'css': return fc('fileCss', size);
    case 'json': return fc('fileJson', size);
    case 'png': case 'jpg': case 'jpeg': case 'gif': case 'bmp': case 'webp': case 'svg': case 'ico':
      return fc('fileImg', size);
    case 'js': case 'ts': case 'jsx': case 'tsx': case 'py': case 'c': case 'cpp': case 'cc': case 'h':
    case 'hpp': case 'java': case 'rs': case 'go': case 'php': case 'sql': case 'xml': case 'yaml':
    case 'yml': case 'md': case 'sh': case 'ps1':
      return fc('fileCode', size);
    default: return fc('fileTxt', size);
  }
}
export const MONO_NAMES = Object.keys(M);
export const COLOR_NAMES = Object.keys(C);
