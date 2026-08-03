// ============================================================
// ADR-34 TASK VIEW SURFACE — extracted from wm.js
// ============================================================
// ═══════════ ADR-34: TASK VIEW SURFACE (Win+Tab / nút taskbar) ═══════════
// Win11 thật: overlay TOÀN MÀN HÌNH — lưới cửa sổ của desktop hiện hành phía trên,
// dải desktop ảo + "New desktop" phía dưới. Thumbnail = CLONE DOM thật (đúng
// pattern đã dùng ở taskbar preview / Alt+Tab / snap assist — không fake ảnh chụp).
let taskViewEl = null;
function closeTaskView() {
  if (!taskViewEl) return;
  const x = taskViewEl; taskViewEl = null;
  x.classList.remove('open');
  setTimeout(() => x.remove(), 140);
  inputSetFocus('desktop', null);          // ADR-31: trả bàn phím về desktop
}
function toggleTaskView() { taskViewEl ? closeTaskView() : openTaskView(); }
function tvThumb(host, id) {
  const rec = windows.get(id);
  if (!rec) return;
  const wr = rec.el.getBoundingClientRect();
  // cửa sổ minimized hoặc ở desktop khác có width 0 → dùng icon (đúng pattern Alt+Tab)
  if (!rec.minimized && wr.width > 0) {
    const clone = rec.el.cloneNode(true);
    clone.classList.remove('inactive');
    clone.style.cssText = `position:absolute;left:0;top:0;width:${wr.width}px;height:${wr.height}px;`
      + `transform:scale(${Math.min(232 / wr.width, 132 / wr.height)});transform-origin:0 0;`
      + 'pointer-events:none;margin:0;box-shadow:none;display:flex';
    host.appendChild(clone);
  } else {
    host.innerHTML = `<div class="tbp-min">${appIcon(id, 34)}</div>`;
  }
}
function openTaskView() {
  closeTaskView();
  const wrap = document.createElement('div');
  wrap.className = 'taskview';
  const cur = [...windows.keys()].filter(id => vdeskOnCur(id) && !windows.get(id)._closing);
  wrap.innerHTML = `
    <div class="tv-grid">${cur.length
      ? cur.map(id => `<div class="tv-card" data-tvid="${id}" tabindex="0">
          <div class="tv-thumb" data-tvthumb="${id}"></div>
          <div class="tv-label">${appIcon(appOfWin(id), 14)}<span>${esc(winTitleOf(id))}</span>
            <button class="tv-x" data-tvx="${id}" title="Close">${fi('close', 11)}</button></div>
        </div>`).join('')
      : '<div class="tv-empty">No open windows on this desktop</div>'}</div>
    <div class="tv-strip">
      ${vdesks.map((d, i) => `<div class="tv-desk ${i === vdeskCur ? 'sel' : ''}" data-tvd="${i}" tabindex="0">
          <div class="tv-desk-mini"></div>
          <div class="tv-desk-name" data-tvname="${i}">${esc(d.name)}</div>
        </div>`).join('')}
      ${vdesks.length < VDESK_MAX
        ? `<div class="tv-desk tv-newdesk" data-tvnew="1" tabindex="0">
             <div class="tv-desk-mini">${fi('plus', 20)}</div><div class="tv-desk-name">New desktop</div></div>`
        : ''}
    </div>`;
  document.getElementById('screenEl').appendChild(wrap);
  wrap.querySelectorAll('[data-tvthumb]').forEach(t => tvThumb(t, t.dataset.tvthumb));
  requestAnimationFrame(() => wrap.classList.add('open'));
  taskViewEl = wrap;

  // click nền = đóng (light dismiss như Windows)
  wrap.addEventListener('pointerdown', e => { if (e.target === wrap) closeTaskView(); });
  // Chuột phải lên thẻ cửa sổ: chuyển sang desktop khác / đóng (đúng Task View của Windows)
  wrap.querySelectorAll('[data-tvid]').forEach(c => {
    c.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const wid = c.dataset.tvid;
      const others = vdesks.map((d, i) => [d, i]).filter(([, i]) => i !== vdeskCur);
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'view', label: 'Move to', disabled: !others.length, submenu: others.map(([d, i]) => ({
          icon: 'display', label: esc(d.name), action: () => { vdeskMoveWin(wid, i); openTaskView(); } })) },
        ...(vdesks.length < VDESK_MAX ? [{ icon: 'plus', label: 'Move to new desktop', action: () => {
          const ni = vdeskNew();
          if (ni >= 0) { vdeskMoveWin(wid, ni); openTaskView(); }
        } }] : []),
        { sep: true },
        { icon: 'close', label: 'Close window', action: () => { closeWin(wid); setTimeout(() => openTaskView(), 220); } },
      ]);
    };
  });
  // chọn cửa sổ
  wrap.querySelectorAll('[data-tvid]').forEach(c => {
    c.onclick = e => {
      if (e.target.closest('[data-tvx]')) return;
      const id = c.dataset.tvid; closeTaskView(); restoreWin(id);
    };
    // Windows: chuột phải cửa sổ trong Task View = "Move to" desktop khác
    c.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const id = c.dataset.tvid;
      const moves = vdesks.map((d, i) => ({ icon: 'view', label: d.name, disabled: i === vdeskOf(id),
        action: () => { vdeskMoveWin(id, i); if (taskViewEl) openTaskView(); } }));
      if (vdesks.length < VDESK_MAX) moves.push({ sep: true },
        { icon: 'plus', label: 'New desktop', action: () => { const i = vdeskNew(); if (i >= 0) { vdeskMoveWin(id, i); if (taskViewEl) openTaskView(); } } });
      showCtxMenu(e.clientX, e.clientY, [{ icon: 'view', label: 'Move to', submenu: moves }]);
    };
  });
  wrap.querySelectorAll('[data-tvx]').forEach(b => b.onclick = e => {
    e.stopPropagation(); closeWin(b.dataset.tvx);
    setTimeout(() => { if (taskViewEl) openTaskView(); }, 200);
  });
  // chọn / tạo / đóng / đổi tên desktop
  wrap.querySelectorAll('[data-tvd]').forEach(d => {
    d.onclick = e => {
      if (e.target.closest('[data-tvname]') && d.classList.contains('sel')) return;  // click tên desktop đang chọn = rename
      vdeskSwitch(+d.dataset.tvd); if (taskViewEl) openTaskView();
    };
    d.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const i = +d.dataset.tvd;
      showCtxMenu(e.clientX, e.clientY, [
        { icon: 'rename', label: 'Rename', action: () => tvRename(i) },
        { icon: 'close', label: 'Close', disabled: vdesks.length <= 1,
          action: () => { vdeskClose(i); if (taskViewEl) openTaskView(); } },
      ]);
    };
  });
  wrap.querySelectorAll('[data-tvname]').forEach(n => n.ondblclick = e => {
    e.stopPropagation(); tvRename(+n.dataset.tvname);
  });
  const nd = wrap.querySelector('[data-tvnew]');
  if (nd) nd.onclick = () => { const i = vdeskNew(); if (i >= 0) { vdeskSwitch(i); if (taskViewEl) openTaskView(); } };
}
// rename inline ngay trong strip (Windows 11 cho sửa tại chỗ)
function tvRename(i) {
  const host = taskViewEl?.querySelector(`[data-tvname="${i}"]`);
  if (!host || host.querySelector('input')) return;
  const old = vdesks[i].name;
  host.innerHTML = `<input class="tv-rename" value="${escT(old)}" spellcheck="false">`;
  const inp = host.querySelector('input');
  inp.focus(); inp.select();
  let done = false;
  const commit = ok => {
    if (done) return; done = true;
    const v = inp.value;
    if (ok && v.trim() && v.trim() !== old) vdeskRename(i, v);
    if (taskViewEl) openTaskView(); else renderShell();
  };
  inp.onkeydown = e => {
    e.stopPropagation();                       // ADR-31: ô nhập sở hữu phím khi đang gõ
    if (e.key === 'Enter') { e.preventDefault(); commit(true); }
    else if (e.key === 'Escape') { e.preventDefault(); commit(false); }
  };
  inp.onblur = () => commit(true);
}

// ═══ PASS3 P3: SNAP ASSIST — sau khi snap 1 nửa, nửa còn lại hiện chooser ═══
let snapAssistEl = null;
function hideSnapAssist() {
  if (snapAssistEl) { snapAssistEl.remove(); snapAssistEl = null; }
}
function showSnapAssist(snappedId, zone) {
  hideSnapAssist();
  // chỉ trigger cho snap nửa trái/phải; cần ≥1 cửa sổ khác đang mở
  const others = [...windows.entries()].filter(([id, w]) => id !== snappedId && !w.minimized && vdeskOnCur(id)).map(([id]) => id);
  if (!others.length || zone.w !== .5 || zone.h !== 1) return;
  const wa = workArea();
  const otherX = zone.x === 0 ? wa.w / 2 : 0;
  const wrap = document.createElement('div');
  wrap.className = 'snap-assist';
  wrap.style.cssText = `left:${otherX}px;top:0;width:${wa.w / 2}px;height:${wa.h}px`;
  wrap.innerHTML = `<div class="sa-grid">${others.map(id => {
    const rec = windows.get(id);
    return `<div class="sa-card" data-said="${id}">
      <div class="sa-thumb" data-sathumb="${id}"></div>
      <div class="alttab-label">${appIcon(appOfWin(id), 14)} ${winTitleOf(id)}</div></div>`;
  }).join('')}</div>`;
  document.getElementById('screenEl').appendChild(wrap);
  wrap.querySelectorAll('[data-sathumb]').forEach(t => {
    const rec = windows.get(t.dataset.sathumb);
    const wr = rec.el.getBoundingClientRect();
    if (wr.width > 0) {
      const clone = rec.el.cloneNode(true);
      clone.classList.remove('inactive');
      clone.style.cssText = `position:absolute;left:0;top:0;width:${wr.width}px;height:${wr.height}px;`
        + `transform:scale(${Math.min(180 / wr.width, 104 / wr.height)});transform-origin:0 0;pointer-events:none;box-shadow:none;`;
      t.appendChild(clone);
    }
  });
  requestAnimationFrame(() => wrap.classList.add('open'));
  wrap.querySelectorAll('.sa-card').forEach(c => c.onclick = () => {
    const id = c.dataset.said;
    hideSnapAssist();
    snapWindowTo(windows.get(id), { x: otherX === 0 ? 0 : .5, y: 0, w: .5, h: 1 }, { assist: false });
    focusWin(id);
  });
  // click ngoài / Esc → bỏ qua (Windows behavior); guard target không phải Element
  const dismiss = e => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || !t.closest('.snap-assist')) { hideSnapAssist(); removeEventListener('pointerdown', dismiss, true); }
  };
  addEventListener('pointerdown', dismiss, true);
  snapAssistEl = wrap;
}

// ═══ P4: Win+Arrow (Meta+Arrow; OS thường nuốt phím Win nên hỗ trợ thêm
// Ctrl+Alt+Arrow làm fallback trong browser) — tác động cửa sổ đang focus ═══
// ADR-31: qua registry; fallback Ctrl+Alt nay LOẠI AltGr (bug 17).
let focusedWinId = null;
function winArrowSnap(e) {
  const rec = focusedWinId && windows.get(focusedWinId);
  if (!rec || rec.minimized) return;
  const setMaxCls = on => {
    rec.maximized = on;
    rec.el.classList.add('sizing');
    clearTimeout(rec.el.__sizeT);
    rec.el.__sizeT = setTimeout(() => rec.el.classList.remove('sizing'), 240);
    rec.el.classList.toggle('max', on);
    const mb = rec.el.querySelector('[data-c="max"]');
    if (mb) { mb.innerHTML = on ? fi('restoreDown', 13) : fi('maximize', 13); }
  };
  // Windows: sau khi đã snap NỬA màn hình, Win+↑/↓ chia tiếp thành GÓC PHẦN TƯ.
  const half = rec._snapZone;
  if (e.key === 'ArrowUp') {
    if (half && half.h === 1 && half.w === 0.5) {              // đang nửa trái/phải ⇒ lên góc trên
      snapWindowTo(rec, { x: half.x, y: 0, w: .5, h: .5 });
      wsSave(focusedWinId); return;
    }
    if (half && half.h === 0.5 && half.y === 0.5) {            // đang góc dưới ⇒ về nửa dọc
      snapWindowTo(rec, { x: half.x, y: 0, w: .5, h: 1 });
      wsSave(focusedWinId); return;
    }
    setMaxCls(true); rec._snapZone = null; wsSave(focusedWinId); return;   // ADR-26: keyboard persist như mouse
  }
  if (e.key === 'ArrowDown') {
    if (rec.maximized) { setMaxCls(false); wsSave(focusedWinId); return; }
    if (half && half.h === 1 && half.w === 0.5) {              // nửa dọc ⇒ xuống góc dưới
      snapWindowTo(rec, { x: half.x, y: .5, w: .5, h: .5 });
      wsSave(focusedWinId); return;
    }
    if (half && half.h === 0.5 && half.y === 0) {              // góc trên ⇒ về nửa dọc
      snapWindowTo(rec, { x: half.x, y: 0, w: .5, h: 1 });
      wsSave(focusedWinId); return;
    }
    rec._snapZone = null;
    minimizeWin(focusedWinId);          // ADR-3: lifecycle chung
    return;
  }
  setMaxCls(false);
  // ←/→ khi đang ở góc: giữ nguyên chiều cao, đổi cột (đúng Windows)
  const zone = (half && half.h === 0.5)
    ? { x: e.key === 'ArrowLeft' ? 0 : .5, y: half.y, w: .5, h: .5 }
    : (e.key === 'ArrowLeft' ? { x: 0, y: 0, w: .5, h: 1 } : { x: .5, y: 0, w: .5, h: 1 });
  snapWindowTo(rec, zone);
  wsSave(focusedWinId);                 // ADR-26
}
shortcutRegister({
  id: 'wm.winArrow', scope: 'shell', system: true,
  key: ['Win+ArrowUp', 'Win+ArrowDown', 'Win+ArrowLeft', 'Win+ArrowRight'],
  when: () => !!(focusedWinId && windows.get(focusedWinId)),
  run: winArrowSnap,
});

