// ============================================================
// SHELL INIT FUNCTIONS (context menu, run dialog, power user menu)
// extracted from desktop.js
// ============================================================
function shellRunDialog() {
  w11Dialog({
    title: 'Run', icon: 'terminal',
    body: '<p style="font-size:12px;margin:0 0 8px">Type the name of a program, folder, or document, and Windows will open it for you.</p><label style="font-size:12px">Open:</label>',
    input: { value: '' },
    buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: null }],
  }).then(res => {
    if (!res || res.value !== 'ok') return;
    const q = (res.input || '').trim();
    if (!q) return;
    const byExe = Object.entries(APPS).find(([, a]) => a.exe && a.exe.toLowerCase() === q.toLowerCase().replace(/\.exe$/, ''));
    const byName = Object.entries(APPS).find(([id, a]) => id === q.toLowerCase() || a.name.toLowerCase() === q.toLowerCase());
    const hit = byExe || byName;
    if (hit) { launch(hit[0]); return; }
    if (fsResolve(store.get().fs, fsCanon(q))) { navTo(fsCanon(q)); launch('files'); return; }
    w11Dialog({ title: 'Run', icon: 'warning',
      body: `<p style="font-size:12px">Windows cannot find &lsquo;${esc(q)}&rsquo;. Make sure you typed the name correctly, and then try again.</p>`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
  });
}
// Win+D — toggle: thu nhỏ tất cả / khôi phục lại đúng bộ cửa sổ vừa thu
let _showDeskStash = null;
function shellShowDesktop() {
  // ADR-34: show-desktop chỉ tác động desktop ảo hiện hành
  const openIds = [...windows.entries()].filter(([id, w]) => !w.minimized && vdeskOnCur(id)).map(([id]) => id);
  if (openIds.length) { _showDeskStash = openIds; openIds.forEach(id => minimizeWin(id)); return; }
  if (_showDeskStash) { _showDeskStash.forEach(id => { if (windows.has(id) && vdeskOnCur(id)) restoreWin(id); }); _showDeskStash = null; }
}
// Win+X — power user menu (mục THẬT, không fake)
function shellPowerUserMenu() {
  const wa = workArea();
  const sb = screenBounds();
  showCtxMenu(sb.left + 8, sb.top + wa.h - 12, [
    { icon: 'gear', label: 'Settings', action: () => launch('settings') },
    { icon: 'folderOpen', label: 'File Explorer', action: () => { navTo('Home'); launch('files'); } },
    { icon: 'terminal', label: 'Terminal', action: () => launch('terminal') },
    { icon: 'chart', label: 'Task Manager', action: () => launch('taskmgr') },
    { sep: true },
    { icon: 'search', label: 'Search', action: () => { startOpen = false; searchOpen = true; searchQ = ''; searchSelIdx = 0; renderShell(); } },
    // ADR-51: Snipping Tool cũng vào Win+X cho dễ tìm (Windows để ở Start/All apps)
    { icon: 'cut', label: 'Snipping Tool', shortcut: 'Win+Shift+S', action: () => launch('snip') },
    { sep: true },
    { icon: 'power', label: 'Shut down or sign out', submenu: [
      { icon: 'lock', label: 'Lock', action: () => powerLock() },
      { icon: 'moon', label: 'Sleep', action: () => powerSleep() },
      { icon: 'power', label: 'Shut down', action: () => powerShutdown() },
      { icon: 'restart', label: 'Restart', action: () => powerRestart() },
    ] },
  ]);
}
// Shift+F10 — phím context menu: mở menu cho item đang chọn (đúng Windows)
function shellContextKey() {
  const sel = document.querySelector('#deskIcons .dicon.icon-sel');
  if (sel && inputActiveScope() === 'desktop') {
    const r = sel.getBoundingClientRect();
    sel.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    return;
  }
  const w = focusedWinId && windows.get(focusedWinId);
  if (w) {
    const r = w.el.getBoundingClientRect();
    w.el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 40, clientY: r.top + 60 }));
  }
}
// Alt+Space — system menu của cửa sổ đang focus (Win11: Restore/Move/Size/Min/Max/Close)
function shellSystemMenu() {
  const id = focusedWinId, rec = id && windows.get(id);
  if (!rec) return;
  const r = rec.el.getBoundingClientRect();
  showCtxMenu(r.left + 6, r.top + 34, [
    { icon: 'restoreDown', label: 'Restore', disabled: !rec.maximized && !rec.minimized,
      action: () => { if (rec.minimized) restoreWin(id); else rec.el.querySelector('[data-c="max"]')?.click(); } },
    { icon: 'minimize', label: 'Minimize', action: () => minimizeWin(id) },
    { icon: 'maximize', label: 'Maximize', disabled: rec.maximized,
      action: () => rec.el.querySelector('[data-c="max"]')?.click() },
    { sep: true },
    { icon: 'close', label: 'Close', shortcut: 'Alt+F4', action: () => closeWin(id) },
  ]);
}
