// ============================================================
// SHELL RENDERER (renderShell, renderAppBody) — extracted from taskbar section
// ============================================================
// SHELL (icons, taskbar, start menu)
// ============================================================
function renderShell() {
  const s = store.get(), d = store.derived();

  // ═══ DESKTOP = FILESYSTEM SURFACE THẬT: MỌI icon đọc từ thư mục Desktop ═══
  const deskFiles = dirList('Desktop');
  // ═══ ADR-1v2: render qua LAYOUT ENGINE duy nhất (makeDeskGrid) ═══
  const deskView = uiGet('deskView', 'medium');           // small|medium|large — persist
  const M = DESK_SIZES[deskView] || DESK_SIZES.medium;
  // Không hardcode This PC / Recycle Bin nữa — chúng là shortcut system:true trong fs,
  // nên Explorer\Desktop và màn hình nền luôn hiện đúng cùng một danh sách.
  const iconDefs = deskFiles.map(f => ({
    id: 'file:' + f.name, label: deskIconLabel(f),
    ico: shortcutIcoHtml(f, deskIconArt(f, M.ico)),
    file: f.name,
    // Recycle Bin giữ vai trò drop target: nhận diện qua target đã canon hoá
    sys: f.system ? fsCanon(f.target) : null,
  }));
  const showIcons = uiGet('deskShowIcons', true);         // Show desktop icons — persist
  const autoArrange = uiGet('deskAutoArrange', false);
  const alignGrid = uiGet('deskAlignGrid', true);
  const grid = makeDeskGrid(M);
  const savedPosMap = uiGet('deskIconPos', {});
  let posMapDirty = false;
  deskIcons.style.display = showIcons ? '' : 'none';
  deskIcons.innerHTML = iconDefs.map(d0 => {
    let pos, freePx = null;
    if (autoArrange) {
      pos = grid.claim(null);        // nén column-major, deterministic theo thứ tự iconDefs
      const sv = savedPosMap[d0.id];
      if (!sv || sv.c !== pos.c || sv.r !== pos.r) { savedPosMap[d0.id] = pos; posMapDirty = true; }
    } else {
      const saved = savedPosMap[d0.id];
      if (saved && saved.px !== undefined && !alignGrid) freePx = saved;
      else {
        pos = grid.claim(saved && saved.c !== undefined ? saved : null);
        if (!saved || saved.c !== pos.c || saved.r !== pos.r) { savedPosMap[d0.id] = pos; posMapDirty = true; }
      }
    }
    const P = freePx ? { x: freePx.px, y: freePx.py } : grid.px(pos);
    const selCls = deskSelection.has(d0.id) ? ' icon-sel' : '';
    const focCls = deskFocusId === d0.id ? ' icon-focus' : '';
    return `<button class="dicon dicon-${deskView}${selCls}${focCls}" data-icon-id="${escT(d0.id)}" ${d0.sys ? `data-sys="${escT(d0.sys)}"` : ''} ${d0.file ? `data-file="${escT(d0.file)}"` : ''}
      style="left:${P.x}px;top:${P.y}px;width:${M.w}px;height:${M.h - 4}px;font-size:${M.fs}px">${d0.ico}${esc(d0.label)}</button>`;
  }).join('');
  if (posMapDirty) uiSet('deskIconPos', savedPosMap);
  // animation thả-vào-thùng-rác sống sót qua lần dựng lại do rbDelete kích hoạt
  if (deskBinDropAt && Date.now() - deskBinDropAt < BIN_DROP_MS)
    deskIcons.querySelector('[data-sys="Trash"]')?.classList.add('dd-bin-drop');
  // selection API — state module-level là source of truth, DOM chỉ là view
  const syncSelDom = () => {
    deskIcons.querySelectorAll('.dicon').forEach(x => {
      x.classList.toggle('icon-sel', deskSelection.has(x.dataset.iconId));
      x.classList.toggle('icon-focus', deskFocusId === x.dataset.iconId);
    });
  };
  const gridOrderOf = id => {
    const p = savedPosMap[id];
    return p && p.c !== undefined ? p.c * grid.rows + p.r : 99999;
  };
  const selectIcon = (b, ctrlKey) => {
    const id = b.dataset.iconId;
    if (ctrlKey) { deskSelection.has(id) ? deskSelection.delete(id) : deskSelection.add(id); }
    else deskSelection = new Set([id]);
    deskFocusId = id; deskAnchorId = id;
    syncSelDom(); persistDeskSel();
  };
  // Shift+Click: chọn DẢI theo thứ tự grid từ anchor (Windows range-select)
  const rangeSelect = b => {
    const id = b.dataset.iconId;
    const sorted = [...deskIcons.querySelectorAll('.dicon')]
      .sort((a, b2) => gridOrderOf(a.dataset.iconId) - gridOrderOf(b2.dataset.iconId));
    const ai = sorted.findIndex(x => x.dataset.iconId === (deskAnchorId || id));
    const bi = sorted.findIndex(x => x.dataset.iconId === id);
    const [lo, hi] = ai < bi ? [ai, bi] : [bi, ai];
    deskSelection = new Set(sorted.slice(lo, hi + 1).map(x => x.dataset.iconId));
    deskFocusId = id;
    syncSelDom(); persistDeskSel();
  };
  // ═══ ADR-1v2 DRAG (ISSUE-1): kéo icon TRONG selection = kéo CẢ NHÓM.
  // Nhóm giữ offset tương đối; preview + resolve occupancy NGUYÊN TỬ cho cả nhóm;
  // persist tất cả; undo ghi MỘT op nhóm. Icon ngoài selection → kéo đơn như cũ. ═══
  deskIcons.querySelectorAll('.dicon').forEach(b => {
    b.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const sb = screenBounds();
      const startX = e.clientX, startY = e.clientY;
      const bid = b.dataset.iconId;
      // NHÓM: nếu icon nằm trong selection nhiều phần tử → kéo cả selection
      const groupIds = (deskSelection.has(bid) && deskSelection.size > 1)
        ? [...deskSelection] : [bid];
      const members = groupIds
        .map(id => ({ id, el: deskIcons.querySelector(`[data-icon-id="${CSS.escape(id)}"]`) }))
        .filter(m => m.el)
        .map(m => { const r = m.el.getBoundingClientRect(); return { ...m, x0: r.left - sb.left, y0: r.top - sb.top }; });
      const anchor = members.find(m => m.id === bid);
      let dragging = false;
      let previews = [];
      const aa = uiGet('deskAutoArrange', false);
      const ag = uiGet('deskAlignGrid', true);
      const pmStart = uiGet('deskIconPos', {});
      // offset Ô tương đối của từng member so với anchor (cho resolve nhóm)
      const anchorCell0 = pmStart[bid] && pmStart[bid].c !== undefined
        ? pmStart[bid] : makeDeskGrid(M).cellAt(anchor.x0, anchor.y0);
      const relCells = members.map(m => {
        const p = pmStart[m.id] && pmStart[m.id].c !== undefined
          ? pmStart[m.id] : makeDeskGrid(M).cellAt(m.x0, m.y0);
        return { id: m.id, relC: p.c - anchorCell0.c, relR: p.r - anchorCell0.r };
      });
      // resolver NGUYÊN TỬ: occupancy = mọi icon NGOÀI nhóm; member claim tuần tự
      const resolveGroup = anchorCell => {
        const g = makeDeskGrid(M);
        const pm = uiGet('deskIconPos', {});
        deskIcons.querySelectorAll('.dicon').forEach(o => {
          if (groupIds.includes(o.dataset.iconId)) return;
          const p = pm[o.dataset.iconId];
          if (p && p.c !== undefined) g.occupy(p);
        });
        const out = {};
        for (const rc of relCells) {
          const want = { c: anchorCell.c + rc.relC, r: anchorCell.r + rc.relR };
          const res = g.isFree(want) ? want : g.nearestFree(want);
          g.occupy(res);
          out[rc.id] = res;
        }
        return out;
      };
      const move = ev => {
        if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        if (!dragging) {
          dragging = true;
          members.forEach(m => { m.el.classList.add('dragging'); m.el.__didDrag = true; });
          if (ag && !aa) {
            previews = members.map(() => {
              const pv = document.createElement('div');
              pv.className = 'desk-drop-preview';
              pv.style.width = M.w + 'px'; pv.style.height = (M.h - 4) + 'px';
              deskIcons.appendChild(pv);
              return pv;
            });
          }
        }
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        // CẢ NHÓM di chuyển giữ offset tương đối
        members.forEach(m => {
          m.el.style.left = (m.x0 + dx) + 'px';
          m.el.style.top = (m.y0 + dy) + 'px';
        });
        // Rê qua Recycle Bin ⇒ sáng lên như Windows (chỉ khi nhóm kéo là file/shortcut thật)
        const binEl = deskIcons.querySelector('[data-sys="Trash"]');
        if (binEl && members.some(m => deskDeletable(m.id))) {
          const br = binEl.getBoundingClientRect();
          const over = ev.clientX >= br.left && ev.clientX <= br.right &&
                       ev.clientY >= br.top && ev.clientY <= br.bottom;
          binEl.classList.toggle('dd-bin-over', over);
        }
        // INSERTION PREVIEW cho CẢ NHÓM — ô đã resolve nguyên tử
        if (previews.length) {
          const aCell = makeDeskGrid(M).cellAt(anchor.x0 + dx, anchor.y0 + dy);
          const res = resolveGroup(aCell);
          members.forEach((m, i) => {
            const P = makeDeskGrid(M).px(res[m.id]);
            previews[i].style.left = P.x + 'px'; previews[i].style.top = P.y + 'px';
            previews[i].style.display = 'block';
          });
        }
      };
      const up = ev => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        previews.forEach(pv => pv.remove());
        if (!dragging) return;
        members.forEach(m => m.el.classList.remove('dragging'));
        // ═══ THẢ LÊN RECYCLE BIN ═══ xoá qua service ADR-20: shortcut chỉ mất shortcut,
        // file/folder thật vào thùng rác và Restore được. Không bao giờ đụng target của shortcut.
        const binEl0 = deskIcons.querySelector('[data-sys="Trash"]');
        if (binEl0) {
          binEl0.classList.remove('dd-bin-over');
          const br = binEl0.getBoundingClientRect();
          const onBin = ev.clientX >= br.left && ev.clientX <= br.right &&
                        ev.clientY >= br.top && ev.clientY <= br.bottom;
          // This PC / Recycle Bin là shortcut hệ thống: không kéo vào thùng rác được
          const victims = members.filter(m => deskDeletable(m.id)).map(m => m.id.slice(5));
          if (onBin && victims.length) {
            members.forEach(m => { m.el.style.left = m.x0 + 'px'; m.el.style.top = m.y0 + 'px'; });
            deskBinDropAt = Date.now();          // renderShell gắn class cho thùng rác dựng lại
            binEl0.classList.add('dd-bin-drop');
            setTimeout(() => {
              deskBinDropAt = 0;
              deskIcons.querySelector('[data-sys="Trash"]')?.classList.remove('dd-bin-drop');
            }, BIN_DROP_MS);
            rbDelete(victims.map(nm => ({ name: nm, dir: 'Desktop' })));
            setTimeout(() => members.forEach(m => { m.el.__didDrag = false; }), 50);
            return;
          }
        }
        const posMap = uiGet('deskIconPos', {});
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        // UNDO: MỘT op nhóm — vị trí cũ của mọi member
        const oldPositions = {};
        for (const m of members) oldPositions[m.id] = posMap[m.id] ? { ...posMap[m.id] } : null;
        const clearDrag = () => setTimeout(() => members.forEach(m => { m.el.__didDrag = false; }), 50);
        if (aa) {                                   // Auto arrange: engine re-compact
          clearDrag();
          renderShell();
          return;
        }
        if (!ag) {                                  // free drag (Align OFF) — cả nhóm giữ offset
          members.forEach(m => {
            const px = Math.max(0, Math.min(m.x0 + dx, sb.width - M.w - 4));
            const py = Math.max(0, Math.min(m.y0 + dy, sb.height - M.h - 60));
            m.el.style.left = px + 'px'; m.el.style.top = py + 'px';
            posMap[m.id] = { px, py };
          });
          uiSet('deskIconPos', posMap);
          pushUndo({ type: 'deskmove', positions: oldPositions });
          clearDrag();
          return;
        }
        // Align ON: resolve nhóm nguyên tử — đúng các ô preview đã hiện
        const aCell = makeDeskGrid(M).cellAt(anchor.x0 + dx, anchor.y0 + dy);
        const res = resolveGroup(aCell);
        members.forEach(m => {
          const P = makeDeskGrid(M).px(res[m.id]);
          m.el.style.left = P.x + 'px'; m.el.style.top = P.y + 'px';
          posMap[m.id] = { c: res[m.id].c, r: res[m.id].r };
        });
        uiSet('deskIconPos', posMap);
        pushUndo({ type: 'deskmove', positions: oldPositions });
        clearDrag();
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
  });
  // ═══ RUBBER-BAND SELECTION (P1): kéo trên nền → rectangle chọn icon ═══
  const rb = document.getElementById('rubberBand');
  const wpEl = document.getElementById('wallpaper');
  wpEl.onpointerdown = e => {
    if (e.button !== 0) return;
    blurAllWindows();               // P2: desktop click = window mất focus (không minimize)
    const sb = screenBounds();
    const x0 = e.clientX - sb.left, y0 = e.clientY - sb.top;
    let active = false;
    const move = ev => {
      const x1 = ev.clientX - sb.left, y1 = ev.clientY - sb.top;
      if (!active && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      active = true;
      const L = Math.min(x0, x1), T = Math.min(y0, y1);
      const W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
      rb.style.cssText = `display:block;left:${L}px;top:${T}px;width:${W}px;height:${H}px`;
      // icon giao với rectangle → selected (live) — ghi vào STATE, DOM sync theo
      deskIcons.querySelectorAll('.dicon').forEach(ic => {
        const ir = ic.getBoundingClientRect();
        const il = ir.left - sb.left, it = ir.top - sb.top;
        const hit = il < L + W && il + ir.width > L && it < T + H && it + ir.height > T;
        const id2 = ic.dataset.iconId;
        if (hit) deskSelection.add(id2); else deskSelection.delete(id2);
        ic.classList.toggle('icon-sel', hit);
      });
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      rb.style.display = 'none';
      // thả chuột GIỮ selection (Win11); click đơn (không kéo) → bỏ chọn
      if (!active) {
        deskSelection.clear(); deskFocusId = null;
        deskIcons.querySelectorAll('.dicon').forEach(x => x.classList.remove('icon-sel', 'icon-focus'));
      }
      persistDeskSel();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  // MỌI icon desktop là một entry trong thư mục Desktop (kể cả This PC / Recycle Bin)
  deskIcons.querySelectorAll('[data-file]').forEach(b => {
    const f = dirList('Desktop').find(x => x.name === b.dataset.file);
    if (!f) return;
    b.onclick = e => {
      e.stopPropagation(); if (b.__didDrag) return;
      if (e.shiftKey) rangeSelect(b); else selectIcon(b, e.ctrlKey);
    };
    b.ondblclick = () => { if (b.__didDrag) return; openEntry(f, 'Desktop'); };
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation(); selectIcon(b);
      // Recycle Bin: menu riêng của Windows (Empty / Restore all / Properties)
      if (b.dataset.sys === 'Trash') {
        const n = dirList('Trash').length;
        showCtxMenu(e.clientX, e.clientY, [
          { icon: 'open', label: 'Open', action: () => { navTo('Trash'); launch('files'); } },
          { icon: 'delete', label: 'Empty Recycle Bin', disabled: !n, action: () => rbEmpty() },
          { icon: 'restore', label: 'Restore all items', disabled: !n, action: () => rbRestoreAll() },
          { sep: true },
          { icon: 'info', label: 'Properties', action: () => rbShowProperties() },
        ]);
        return;
      }
      if (b.dataset.sys === 'This PC') {
        showCtxMenu(e.clientX, e.clientY, [
          { icon: 'open', label: 'Open', action: () => { navTo('This PC'); launch('files'); } },
          { icon: 'settings', label: 'Manage', action: () => settingsGoto('system') },
          { sep: true },
          { icon: 'info', label: 'Properties', action: () => settingsGoto('about') },
        ]);
        return;
      }
      // menu file desktop nhưng Rename phải mở INLINE RENAME trên desktop (fix QA)
      const items = fileCtxItems(f, 'Desktop');
      const iconrow = items.find(x => x.iconrow);
      if (iconrow) {
        const ren = iconrow.iconrow.find(x => x.tip?.includes('Rename'));
        if (ren) ren.action = () => deskInlineRename(b, f);
      }
      showCtxMenu(e.clientX, e.clientY, items);
    };
  });
  // ═══ INLINE RENAME trên desktop (F2 / menu) — như Windows thật ═══
  function deskInlineRename(btn, f) {
    const label = [...btn.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
    const inp = document.createElement('input');
    inp.className = 'ren-input ren-desk';
    inp.value = f.name;
    if (label) label.textContent = '';
    btn.appendChild(inp);
    setTimeout(() => {
      inp.focus();
      const d = f.name.lastIndexOf('.');
      inp.setSelectionRange(0, f.type === 'folder' ? f.name.length : (d > 0 ? d : f.name.length));
    }, 20);
    const commit = () => {
      const nv = inp.value.trim();
      if (nv && nv !== f.name) {
        const err = validateRename(nv);
        const dup = dirList('Desktop').some(x => x.name === nv);
        if (err || dup) {
          w11Dialog({ title: 'Rename', icon: 'rename',
            body: esc(err || `The destination already has a file named "${nv}".`),
            buttons: [{ label: 'OK', primary: true, value: 'ok' }] }).then(() => renderShell());
          return;
        }
        // ADR-32 fix (cùng lỗi với Explorer): chốt tên CŨ trước khi store.set,
        // nếu không f.name đã bị đổi và undo ghi from===to ⇒ Undo Rename vô tác dụng.
        const prevName = f.name;
        store.set(st => withDir(st, 'Desktop', ch => {
          const ff = ch.find(x => x.name === prevName);
          if (ff) { ff.name = nv; ff.mtime = clockNow(); }
        }));
        pushUndo({ type: 'rename', dir: 'Desktop', from: prevName, to: nv });
      } else renderShell();
    };
    inp.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') renderShell();
    };
    inp.onblur = commit;
    inp.onclick = e => e.stopPropagation();
  }
  // ═══ ADR-1v2 DESKTOP KEYBOARD — đầy đủ như Windows:
  // F2 · Delete · Shift+Del · Enter · Space · Ctrl+A/C/X/V/Z · Home/End · Arrows ═══
  deskKeyHandler = e => {
    if (e.target instanceof Element &&
        (e.target.closest('.app-window') || e.target.closest('.w11ctx') ||
         e.target.closest('.props-dlg') || e.target.closest('.w11dlg') ||
         e.target.closest('#startMenu') || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const allIcons = [...deskIcons.querySelectorAll('.dicon')];
    if (!allIcons.length) return;
    const pm = uiGet('deskIconPos', {});
    const order = id2 => { const p = pm[id2]; return p && p.c !== undefined ? p.c * 1000 + p.r : 99999; };
    const sorted = [...allIcons].sort((a, b2) => order(a.dataset.iconId) - order(b2.dataset.iconId));
    const syncDom = () => allIcons.forEach(x => {
      x.classList.toggle('icon-sel', deskSelection.has(x.dataset.iconId));
      x.classList.toggle('icon-focus', deskFocusId === x.dataset.iconId);
    });
    const selFiles = () => dirList('Desktop').filter(f => deskSelection.has('file:' + f.name));
    // ---- Ctrl+A: chọn tất cả ----
    if (e.ctrlKey && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      deskSelection = new Set(allIcons.map(x => x.dataset.iconId));
      syncDom(); persistDeskSel(); return;
    }
    // ---- Ctrl+C / Ctrl+X: file desktop vào clipboard shell ----
    if (e.ctrlKey && (e.key === 'c' || e.key === 'x')) {
      const fs2 = selFiles();
      if (!fs2.length) return;
      e.preventDefault();
      setClipboard(fs2.map(f => structuredClone(f)), e.key === 'x', 'Desktop');
      return;
    }
    // ---- Ctrl+V: paste vào Desktop ----
    if (e.ctrlKey && e.key === 'v' && !e.altKey) {
      if (!clipboard) return;
      e.preventDefault();
      pasteClipboard('Desktop');
      return;
    }
    // ---- Ctrl+Z: undo shell (rename/delete/move desktop dùng chung stack) ----
    if (e.ctrlKey && e.key === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); return; }
    // ADR-32: Redo — Ctrl+Y và Ctrl+Shift+Z (Windows chấp nhận cả hai)
    if (e.ctrlKey && (e.key === 'y' || e.key === 'Y' || (e.shiftKey && (e.key === 'z' || e.key === 'Z')))) {
      e.preventDefault(); doRedo(); return;
    }
    // ---- Arrow navigation: di chuyển focus theo GRID (không phải thứ tự DOM) ----
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      let next = null;
      if (e.key === 'Home') next = sorted[0];
      else if (e.key === 'End') next = sorted[sorted.length - 1];
      else if (!deskFocusId) next = sorted[0];
      else {
        const cur = pm[deskFocusId];
        if (cur && cur.c !== undefined) {
          const want = { c: cur.c, r: cur.r };
          if (e.key === 'ArrowUp') want.r--;
          if (e.key === 'ArrowDown') want.r++;
          if (e.key === 'ArrowLeft') want.c--;
          if (e.key === 'ArrowRight') want.c++;
          next = allIcons.find(x => {
            const p = pm[x.dataset.iconId];
            return p && p.c === want.c && p.r === want.r;
          }) || null;
          // Windows: không có icon đúng ô → tìm icon GẦN NHẤT theo hướng đó
          if (!next) {
            let bd = Infinity;
            for (const x of allIcons) {
              const p = pm[x.dataset.iconId];
              if (!p || p.c === undefined) continue;
              const dc = p.c - cur.c, dr = p.r - cur.r;
              const inDir = (e.key === 'ArrowUp' && dr < 0) || (e.key === 'ArrowDown' && dr > 0) ||
                            (e.key === 'ArrowLeft' && dc < 0) || (e.key === 'ArrowRight' && dc > 0);
              if (!inDir) continue;
              const d0 = dc * dc + dr * dr;
              if (d0 < bd) { bd = d0; next = x; }
            }
          }
        } else next = sorted[0];
      }
      if (next) {
        deskFocusId = next.dataset.iconId;
        if (e.shiftKey && deskAnchorId) {
          const ai = sorted.findIndex(x => x.dataset.iconId === deskAnchorId);
          const bi = sorted.findIndex(x => x === next);
          const [lo, hi] = ai < bi ? [ai, bi] : [bi, ai];
          deskSelection = new Set(sorted.slice(lo, hi + 1).map(x => x.dataset.iconId));
        } else if (!e.ctrlKey) {
          deskSelection = new Set([deskFocusId]);
          deskAnchorId = deskFocusId;
        }
        syncDom();
      }
      return;
    }
    // ---- Space: Ctrl+Space TOGGLE · Space plain CHỌN icon focus (Windows) ----
    if (e.key === ' ' && deskFocusId) {
      e.preventDefault();
      if (e.ctrlKey) {
        deskSelection.has(deskFocusId) ? deskSelection.delete(deskFocusId) : deskSelection.add(deskFocusId);
      } else {
        deskSelection.add(deskFocusId);       // Space plain = thêm chọn (Windows)
      }
      syncDom(); persistDeskSel(); return;
    }
    // ---- các phím cần selection file ----
    const files = selFiles();
    const selBtns = allIcons.filter(x => deskSelection.has(x.dataset.iconId) && x.dataset.file);
    // ADR-41: parity với Explorer — Ctrl+Shift+N tạo folder ngay trên Desktop.
    // Dùng CHUNG newEntry() nên tự có Undo (ADR-32) + inline rename như Windows.
    if (e.ctrlKey && e.shiftKey && (e.key === 'N' || e.key === 'n')) {
      e.preventDefault(); newFileOnDesk('folder'); return;
    }
    // ADR-41: Alt+Enter mở Properties (Explorer đã có, Desktop thì chưa).
    // File/folder → showProperties chung; icon app → đúng nhánh Properties của menu chuột phải.
    if (e.altKey && e.key === 'Enter') {
      // Recycle Bin có hộp Properties RIÊNG (ADR-20) — phải xét trước nhánh file chung,
      // vì giờ nó cũng là một entry trong thư mục Desktop.
      const b3 = allIcons.find(x => deskSelection.has(x.dataset.iconId) && x.dataset.sys === 'Trash');
      if (b3) { e.preventDefault(); rbShowProperties(); return; }
      if (files.length === 1) { e.preventDefault(); showProperties(files[0], 'Desktop'); return; }
    }
    // This PC / Recycle Bin không đổi tên / xoá được
    const userFiles = files.filter(f => !f.system);
    if (e.key === 'F2' && files.length === 1 && !files[0].system) {
      e.preventDefault();
      deskInlineRename(selBtns[0], files[0]);
    } else if (e.key === 'Delete' && userFiles.length) {
      e.preventDefault();
      // ADR-20: cả hai nhánh qua rb pipeline (Shift = permanent, confirm trong rbDelete)
      rbDelete(userFiles.map(f => ({ name: f.name, dir: 'Desktop' })), { permanent: e.shiftKey })
        .then(ok => { if (ok) { deskSelection.clear(); persistDeskSel(); renderShell(); } });
    } else if (e.key === 'Enter' && files.length >= 1) {
      e.preventDefault();
      openEntry(files[0], 'Desktop');
    }
  };
  // ═══ WINDOWS: INCREMENTAL SEARCH — gõ chữ cái trên desktop nhảy tới icon
  // khớp prefix; gõ tiếp trong 1s nối chuỗi (type-select như Explorer/Desktop thật)
  deskTypeHandler = e => {
    if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey) return;
    // ISSUE-3: SPACE là phím SELECT trên Windows (không phải ký tự type-select).
    // Windows dùng "Ctrl+Space" toggle và Space chọn item focus — cả hai do
    // deskKeyHandler xử lý. Type-select bỏ qua Space, KHÔNG reset buffer
    // (timeout 1s tự lo — hành vi lặp phím sau đó không đổi).
    if (e.key === ' ') return;
    if (e.target instanceof Element &&
        (e.target.closest('.app-window') || e.target.closest('.w11ctx') ||
         e.target.closest('#startMenu') || e.target.closest('.w11dlg-wrap') ||
         e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const now = Date.now();
    if (now - _typeSelLast > 1000) _typeSelBuf = '';
    _typeSelBuf += e.key.toLowerCase();
    _typeSelLast = now;
    const icons = [...deskIcons.querySelectorAll('.dicon')];
    const hit = icons.find(b => b.textContent.trim().toLowerCase().startsWith(_typeSelBuf));
    if (hit) {
      deskSelection = new Set([hit.dataset.iconId]);        // qua STATE (source of truth)
      deskFocusId = hit.dataset.iconId; deskAnchorId = hit.dataset.iconId;
      icons.forEach(x => {
        x.classList.toggle('icon-sel', deskSelection.has(x.dataset.iconId));
        x.classList.toggle('icon-focus', deskFocusId === x.dataset.iconId);
      });
      persistDeskSel();
    }
  };
  // (bỏ chọn khi click nền do rubber-band up() xử lý)
  const wp = document.getElementById('wallpaper');
  // WIN11 desktop right-click
  // ADR-1: Sort by = one-shot arrange qua engine (sort → gán ô tuần tự → persist)
  const deskSortBy = key => {
    const files = dirList('Desktop');
    const sorted = [...files].sort((a, b) => {
      if (key === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true });
      if (key === 'size') return ((a.content || '').length) - ((b.content || '').length);
      if (key === 'type') return (a.name.split('.').pop() || '').localeCompare(b.name.split('.').pop() || '');
      return (a.mtime || 0) - (b.mtime || 0);
    });
    const posMap = {};
    const g2 = makeDeskGrid(DESK_SIZES[uiGet('deskView', 'medium')] || DESK_SIZES.medium);
    // Windows giữ icon hệ thống (This PC / Recycle Bin) ở đầu, phần còn lại theo khoá sort
    for (const f of sorted.filter(x => x.system)) posMap['file:' + f.name] = g2.claim(null);
    for (const f of sorted.filter(x => !x.system)) posMap['file:' + f.name] = g2.claim(null);
    uiSet('deskIconPos', posMap);
    uiSet('deskSortMode', key);         // persist sort mode
    renderShell();
  };
  const viewSize = (label, v) => ({ label, check: uiGet('deskView', 'medium') === v,
    action: () => { uiSet('deskView', v); renderShell(); } });
  // ═══ THẢ FILE THẬT TỪ MÁY HOST XUỐNG DESKTOP ═══ (import vào fs ảo, không upload)
  const screenEl0 = document.getElementById('screenEl');
  const tipEl = document.getElementById('hostDropTip');
  let hostDragDepth = 0;
  const hostDragOff = () => { hostDragDepth = 0; screenEl0.classList.remove('host-drop'); };
  screenEl0.ondragenter = e => {
    if (!hostDropHasFiles(e)) return;
    e.preventDefault(); hostDragDepth++;
    if (tipEl) tipEl.textContent = 'Drop to copy into Desktop';
    screenEl0.classList.add('host-drop');
  };
  screenEl0.ondragover = e => {
    if (!hostDropHasFiles(e)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  };
  screenEl0.ondragleave = e => {
    if (!hostDropHasFiles(e)) return;
    if (--hostDragDepth <= 0) hostDragOff();
  };
  screenEl0.ondrop = async e => {
    if (!hostDropHasFiles(e)) return;
    e.preventDefault(); hostDragOff();
    // thả lên một cửa sổ Explorer đang mở ⇒ vào ĐÚNG thư mục đang xem, ngược lại vào Desktop
    const overExp = e.target instanceof Element ? e.target.closest('.app-window') : null;
    const expWin = overExp && winOfApp('files') !== null && overExp === windows.get(winOfApp('files'))?.el;
    const dest = expWin ? (filesStateOf(winOfApp('files')).dir || 'Desktop') : 'Desktop';
    const names = await hostImportFiles(e.dataTransfer.files, fsWritable(dest) ? dest : 'Desktop');
    if (names.length) audio.click();
  };
  wp.oncontextmenu = e => {
    e.preventDefault();
    // Undo label tính LÚC MỞ MENU (không phải lúc render shell) — "Undo Rename/Delete/Move"
    // ADR-32: nhãn qua helper chung — trước đây 'new'/'paste'/'deskmove' đều hiện sai "Delete"
    const undoTop = undoPeek();
    const undoLabel = undoTop ? 'Undo ' + undoLabelOf(undoTop) : 'Undo';
    const redoTop = redoPeek();
    const redoLabel = redoTop ? 'Redo ' + undoLabelOf(redoTop) : 'Redo';
    showCtxMenu(e.clientX, e.clientY, [
      { icon: 'eye', label: 'View', submenu: [
          viewSize('Large icons', 'large'),
          viewSize('Medium icons', 'medium'),
          viewSize('Small icons', 'small'),
          { sep: true },
          { label: 'Auto arrange icons', check: uiGet('deskAutoArrange', false), action: () => {
              uiSet('deskAutoArrange', !uiGet('deskAutoArrange', false)); renderShell(); } },
          { label: 'Align icons to grid', check: uiGet('deskAlignGrid', true), action: () => {
              uiSet('deskAlignGrid', !uiGet('deskAlignGrid', true)); renderShell(); } },
          { sep: true },
          { label: 'Show desktop icons', check: uiGet('deskShowIcons', true), action: () => {
              uiSet('deskShowIcons', !uiGet('deskShowIcons', true)); renderShell(); } } ] },
      { icon: 'sort', label: 'Sort by', submenu: [
          { label: 'Name', check: uiGet('deskSortMode', null) === 'name', action: () => deskSortBy('name') },
          { label: 'Size', check: uiGet('deskSortMode', null) === 'size', action: () => deskSortBy('size') },
          { label: 'Item type', check: uiGet('deskSortMode', null) === 'type', action: () => deskSortBy('type') },
          { label: 'Date modified', check: uiGet('deskSortMode', null) === 'date', action: () => deskSortBy('date') } ] },
      { icon: 'refresh', label: 'Refresh', action: () => renderShell() },
      // ADR-23: CHỈ hiện khi slideshow (Win11 thật)
      ...(persGet().bgMode === 'slideshow' ? [{ icon: 'view', label: 'Next desktop background',
        action: () => persSlideNext() }] : []),
      { sep: true },
      { icon: 'paste', label: 'Paste', shortcut: 'Ctrl+V', disabled: !clipboard,
        action: () => pasteClipboard('Desktop') },
      { label: 'Paste shortcut', disabled: !clipboard, action: () => {
          // tạo SHORTCUT THẬT trỏ tới file trong clipboard (entry {shortcut, target})
          if (!clipboard?.files?.length) return;
          store.set(st => withDir(st, 'Desktop', ch => {
            for (const f of clipboard.files) {
              let n = f.name.replace(/\.[^.]+$/, '') + ' - Shortcut', i = 2;
              while (ch.some(x => x.name === n)) n = f.name.replace(/\.[^.]+$/, '') + ' - Shortcut (' + (i++) + ')';
              ch.push({ name: n, type: 'file', shortcut: true,
                target: (clipboard.fromDir || 'Documents') + '/' + f.name, content: '', mtime: Date.now() });
            }
          }));
        } },
      { icon: 'undo', label: undoLabel, shortcut: 'Ctrl+Z', disabled: !undoCanUndo(),
        action: () => doUndo() },
      { icon: 'undo', label: redoLabel, shortcut: 'Ctrl+Y', disabled: !undoCanRedo(),
        action: () => doRedo() },
      { sep: true },
      { icon: 'plus', label: 'New', submenu: [
          { icon: 'foldernew', label: 'Folder', action: () => newFileOnDesk('folder') },
          { icon: 'link', label: 'Shortcut', action: async () => {
              // wizard rút gọn: nhập path đích (validate qua fsResolve) → shortcut thật
              const res = await w11Dialog({ title: 'Create Shortcut', icon: 'link',
                body: 'Type the location of the item:',
                input: { value: 'C:\\Users\\user\\Documents\\notes.txt' },
                buttons: [{ label: 'Create', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
              if (res.value !== 'ok') return;
              const canon = fsCanon(res.input);
              const parent = canon.includes('/') ? canon.slice(0, canon.lastIndexOf('/')) : null;
              const fname = canon.includes('/') ? canon.slice(canon.lastIndexOf('/') + 1) : canon;
              const exists = parent ? fsList(store.get().fs, parent).some(x => x.name === fname)
                : !!fsResolve(store.get().fs, canon);
              if (!exists) {
                await w11Dialog({ title: 'Create Shortcut', icon: 'link',
                  body: `The file <b>${esc(res.input)}</b> cannot be found.`,
                  buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
                return;
              }
              store.set(st => withDir(st, 'Desktop', ch => {
                let n = fname.replace(/\.[^.]+$/, '') + ' - Shortcut', i = 2;
                while (ch.some(x => x.name === n)) n = fname.replace(/\.[^.]+$/, '') + ' - Shortcut (' + (i++) + ')';
                ch.push({ name: n, type: 'file', shortcut: true, target: canon, content: '', mtime: Date.now() });
              }));
            } },
          { sep: true },
          { icon: 'file', label: 'Text Document', action: () => newFileOnDesk('.txt') },
          { icon: 'file', label: 'Markdown Document', action: () => newFileOnDesk('.md') },
          { icon: 'file', label: 'JSON File', action: () => newFileOnDesk('.json') },
        ] },
      { sep: true },
      { icon: 'terminal', label: 'Open in Terminal', action: () => termOpenAt('Desktop') },
      { icon: 'display', label: 'Display settings', action: () => settingsGoto('personal') },
      { icon: 'personalize', label: 'Personalize', action: () => settingsGoto('personal') },
      { sep: true },
      { icon: 'more', label: 'Show more options', shortcut: 'Shift+F10', submenu: [
        { icon: 'chart', label: 'Task Manager', shortcut: 'Ctrl+Shift+Esc', action: () => launch('taskmgr') },
        { icon: 'gear', label: 'Taskbar settings', action: () => settingsGoto('personal') },
        { icon: 'display', label: 'Screen resolution & scale', action: () => settingsGoto('system') },
        { sep: true },
        { icon: 'refresh', label: 'Refresh desktop', action: () => renderShell() },
        { icon: 'delete', label: 'Empty Recycle Bin', disabled: !dirList('Trash').length, action: () => rbEmpty() },
      ] },
    ]);
  };
  // P3: "New" trên desktop tạo file VÀO fs.Desktop → icon hiện ngay trên desktop
  function newFileOnDesk(ext) {
    let made = '';
    store.set(st => withDir(st, 'Desktop', ch => {
      if (ext === 'folder') {
        let n = 'New folder', i = 2;
        while (ch.some(x => x.name === n)) n = `New folder (${i++})`;
        ch.push({ name: n, type: 'folder', children: [], mtime: Date.now() });
        made = n;
      } else {
        const base = ext === '.txt' ? 'New Text Document' : ext === '.md' ? 'New Markdown Document' : 'New JSON File';
        let n = base + ext, i = 2;
        while (ch.some(x => x.name === n)) n = base + ' (' + (i++) + ')' + ext;
        ch.push({ name: n, type: 'file', content: '', mtime: Date.now() });
        made = n;
      }
    }));
    // ADR-41: Undo phải phủ cả "New" trên Desktop (Explorer đã có qua newEntry) — ADR-32
    if (made) pushUndo({ type: 'new', dir: 'Desktop', name: made });
    // Windows: file mới trên desktop vào THẲNG chế độ rename
    setTimeout(() => {
      const btn = deskIcons.querySelector(`[data-file="${CSS.escape(made)}"]`);
      const f = dirList('Desktop').find(x => x.name === made);
      if (btn && f) { deskSelection = new Set(['file:' + made]); deskInlineRename(btn, f); }
    }, 60);
  }
  // ═══ ADR-3: taskbar = pinned ∪ running (BẤT BIẾN: app đang chạy LUÔN có icon).
  // Sửa tận gốc bug "VS Code/Notepad biến mất sau minimize" — trước đây danh sách CỨNG.
  // AUDIT-FIX (fault injection): pinned list persist có thể chứa id KHÔNG còn trong
  // registry (app đổi tên/gỡ giữa 2 phiên bản, profile cũ, state hỏng) hoặc phần tử
  // null. Trước đây APPS[id].name ném TypeError ngay trong renderShell → taskbar
  // trắng + store.set ném theo (mọi state change chết). Lọc về id hợp lệ.
  const tbPinnedRaw = uiGet('tbPinned', TB_PIN_DEFAULT);
  const tbPinnedList = (Array.isArray(tbPinnedRaw) ? tbPinnedRaw : TB_PIN_DEFAULT).filter(id => APPS[id] && appInstalled(id));
  // ADR-34: taskbar chỉ hiện app đang chạy TRÊN DESKTOP HIỆN HÀNH (Win11 default:
  // "Show all the open windows on the taskbar" = On this desktop only).
  // ADR-57 Phase 8: taskbar GỘP THEO APP (đúng Windows) — N cửa sổ Notepad vẫn là MỘT nút.
  // Trước Phase 8 mỗi winId là một appId nên danh sách không đổi; từ Phase 8 phải khử trùng.
  const tbRunning = [...new Set([...windows.keys()].filter(id => vdeskOnCur(id)).map(id => appOfWin(id) ?? id))];
  const tbAppIds = [...tbPinnedList, ...tbRunning.filter(id => !tbPinnedList.includes(id) && APPS[id])];
  const tbBtn = id => {
    // `id` ở đây là APP id. Cửa sổ của app trên desktop hiện hành:
    const wins = winsOfApp(id).filter(vdeskOnCur);
    const w = wins.length ? windows.get(wins[0]) : null;
    const anyOpen = wins.some(k => !windows.get(k)?.minimized);
    const isFocused = wins.includes(focusedWinId);
    const cls = w ? (!anyOpen ? 'running' : (isFocused ? 'running active-app' : 'running')) : '';
    // N>1 ⇒ chỉ báo xếp chồng (Windows vẽ vạch đôi dưới nút)
    const stacked = wins.length > 1 ? ' stacked' : '';
    // Windows vẽ HUY HIỆU số trên nút taskbar (Edge = số tải đang chạy) và VÒNG TIẾN TRÌNH khi tải.
    let badge = '', ring = '';
    if (id === 'edge') {
      const act = edgeDlsGet().filter(x => x.state === 'downloading');
      if (act.length) {
        const pct = Math.round(act.reduce((n, x) => n + x.received / x.size, 0) / act.length * 100);
        ring = `<span class="tb-dlring" style="--dl:${pct}%"></span>`;
        badge = `<span class="tb-badge">${act.length}</span>`;
      }
    }
    return `<button class="tb-ico ${cls}${stacked}" data-l="${id}" title="${APPS[id].name}${wins.length > 1 ? ` (${wins.length} windows)` : ''}">${appIcon(id, 22)}${ring}${badge}</button>`;
  };
  // P7: taskbar layout Win11 — Start · Search · Task View · Widgets · pinned
  tbCenter.innerHTML = `
    <button class="tb-ico" id="tbStart" title="Start">
      <svg width="20" height="20" viewBox="0 0 20 20"><g fill="#4cc2ff">
        <rect x="1" y="1" width="8.4" height="8.4" rx="1"/><rect x="10.6" y="1" width="8.4" height="8.4" rx="1"/>
        <rect x="1" y="10.6" width="8.4" height="8.4" rx="1"/><rect x="10.6" y="10.6" width="8.4" height="8.4" rx="1"/>
      </g></svg></button>
    <button class="tb-ico" id="tbSearch" title="Search">${fi('search', 19)}</button>
    <button class="tb-ico" id="tbTaskview" title="Task View">${fi('taskview', 19)}</button>
    <button class="tb-ico" id="tbWidgets" title="Widgets">${fc('widgets', 19)}</button>
    ${tbAppIds.map(tbBtn).join('')}`;
  // ADR-34: Task View = surface toàn màn hình thật (grid cửa sổ + strip desktop ảo)
  tbCenter.querySelector('#tbTaskview').onclick = e => {
    e.stopPropagation(); audio.click();
    toggleTaskView();
  };
  tbCenter.querySelector('#tbWidgets').onclick = e => {
    e.stopPropagation(); audio.click();
    const t = store.get().time;
    showCtxMenu(e.clientX - 120, e.clientY - 140, [
      { icon: 'clock', label: `<b>${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</b>`, action: () => {} },
      { sep: true },
      { icon: 'moon', label: t === 'day' ? 'Hà Nội — 31°C, trời nắng' : 'Hà Nội — 26°C, đêm quang mây', action: () => {} },
      { icon: 'chart', label: `PC uptime: ${(() => {
          const ms = Date.now() - sessionStartedAt;
          const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
          return h ? `${h}h ${m}m` : m ? `${m}m ${sec}s` : `${sec}s`;
        })()}`, action: () => launch('taskmgr') },
      { icon: 'display', label: `Windows 11 Pro · ${[...windows.keys()].length} window(s) open`, action: () => settingsGoto('about') },
    ]);
  };
  document.getElementById('taskbar').oncontextmenu = e => {
    if (e.target.closest('.tb-ico')) return;
    e.preventDefault();
    // menu mọc LÊN TRÊN từ taskbar (bounds-clamp tự kéo lên vì đụng mép dưới)
    showCtxMenu(e.clientX, e.clientY, [
      { icon: 'chart', label: APPS.taskmgr.name, shortcut: 'Ctrl+Shift+Esc', action: () => launch('taskmgr') },
      { sep: true },
      { icon: 'gear', label: 'Taskbar settings', action: () => settingsGoto('personal') },
    ]);
  };
  tbCenter.querySelector('#tbStart').onclick = () => { audio.click(); toggleStartMenu(); };
  tbCenter.querySelector('#tbSearch').onclick = () => {
    audio.click();
    searchOpen = !searchOpen; startOpen = false;
    if (searchOpen) { searchQ = ''; searchSelIdx = 0; }   // Win11: mở lại = box trống + focus đầu (ADR-22)
    renderShell();
  };
  tbCenter.querySelectorAll('[data-l]').forEach(b => {
    b.onclick = () => {
      hideTbPreview();
      const appId = b.dataset.l;
      audio.click();
      // ADR-57 Phase 9: `data-l` là APP id. Chọn cửa sổ tác động:
      //  N==0 → launch · N==1 → CHÍNH XÁC máy trạng thái ADR-3 cũ · N>1 → mở danh sách instance.
      const wins = winsOfApp(appId).filter(vdeskOnCur);
      if (wins.length > 1) { showTbPreview(b, wins); return; }   // Windows: bấm nhóm = hiện danh sách
      const id = wins.length ? wins[0] : appId;
      const w = windows.get(id);
      // ADR-3 máy trạng thái Windows: not-running→launch · minimized→restore+focus
      // · running-not-focused→bring-to-front · focused→minimize
      // AUDIT-FIX (bug A): trong 180ms animation minimize, w.minimized VẪN false và
      // focusedWinId ĐÃ null → nhánh cũ rơi vào minimizeWin (no-op vì đang minimize)
      // → click của user bị nuốt, rồi timer cũ ẩn cửa sổ. Cửa sổ đang-minimize phải
      // được coi như ĐÃ minimized ⇒ restore.
      if (!w || w._closing) launch(appId);     // AUDIT-FIX (bug C): đang đóng = coi như đã đóng
      else if (w.minimized || w._minT) restoreWin(id);
      else if (focusedWinId !== id) restoreWin(id);            // bring-to-front (fix bug minimize nhầm)
      else minimizeWin(id);
    };
    // ADR-55: thả file lên nút taskbar ⇒ mở bằng app đó (launch nếu chưa chạy)
    ddRegisterTarget(b, {
      accept: () => !!APPS[b.dataset.l]?.openFile,
      effect: 'copy',
      cls: 'dd-tb-over',
      onDrop: entries => { const id = b.dataset.l; launch(id); ddOpenWith(entries, id); },
    });
    // ═══ P3: HOVER PREVIEW — delay 400ms như Win11, thumbnail + title, click focus ═══
    b.addEventListener('mouseenter', () => {
      clearTimeout(tbPrevTimer);
      // ADR-57 Phase 9: hover nhóm ⇒ preview MỌI cửa sổ của app (N==1 giữ nguyên markup cũ)
      const wins = winsOfApp(b.dataset.l).filter(vdeskOnCur);
      if (!wins.length) { hideTbPreview(); return; }       // app không chạy → không preview
      tbPrevTimer = setTimeout(() => showTbPreview(b, wins), 400);
    });
    b.addEventListener('mouseleave', () => {
      clearTimeout(tbPrevTimer);
      tbPrevHide = setTimeout(hideTbPreview, 300);
    });
    // WIN11: right-click icon taskbar = JUMP LIST per-app (PASS3 P4):
    // Explorer → recent folders; Terminal → recent commands; VS Code → recent files
    b.oncontextmenu = e => {
      e.preventDefault(); e.stopPropagation();
      const id = b.dataset.l;
      // ADR-57 Phase 9: `id` là APP id; cửa sổ của app trên desktop hiện hành
      const jlWins = winsOfApp(id).filter(vdeskOnCur);
      const w = jlWins.length ? windows.get(jlWins[0]) : null;
      // ADR-9: jump list = provider của app trong registry (không if-branch per-app)
      const recentSection = [];
      const jlItems = APPS[id].jumpList ? APPS[id].jumpList() : [];
      if (jlItems.length) recentSection.push(
        { label: '<b style="font-size:11.5px;color:#5f6b78">Recent</b>', disabled: true },
        ...jlItems,
        { sep: true });
      showCtxMenu(e.clientX, e.clientY, [
        ...recentSection,
        { icon: 'maximize', label: APPS[id].name, action: () => launch(id) },
        { sep: true },
        (() => {
          const pinned0 = uiGet('tbPinned', TB_PIN_DEFAULT);
          const isPinned = pinned0.includes(id);
          return { icon: 'link', label: isPinned ? 'Unpin from taskbar' : 'Pin to taskbar', action: () => {
            uiSet('tbPinned', isPinned ? pinned0.filter(x => x !== id) : [...pinned0, id]);
            renderShell();
          } };
        })(),
        // app bật multiInstance ⇒ có mục mở cửa sổ mới (đúng Windows)
        ...(APPS[id].multiInstance ? [{ icon: 'maximize', label: 'New window',
          action: () => launch(id, { newInstance: true }) }] : []),
        ...(jlWins.length > 1
          ? [{ icon: 'close', label: `Close all ${jlWins.length} windows`,
               action: () => jlWins.forEach(k => closeWin(k)) }]
          : (w ? [{ icon: 'close', label: 'Close window', action: () => closeWin(jlWins[0]) }] : [])),
      ]);
    };
  });

  tbTray.innerHTML = `
    <button class="tb-ico" id="tbChevron" title="Show hidden icons" style="width:26px;font-size:11px">${fi('chevU', 12)}</button>
    <div class="tray-block" title="${d.pcOnline ? 'Internet access' : 'No internet access'}">
      <span class="${d.pcOnline ? '' : 'net-bad'}">${fi(d.pcOnline ? 'ethernet' : 'nonet', 15)}</span>
      ${fi('volume', 15)}
      ${fi('battery', 15)}</div>
    <div id="trayClock">${clockTime()}<br>${clockDateStr()}</div>`;
  // Quick Settings flyout (click cụm mạng/loa) + Calendar flyout (click đồng hồ)
  // P3: chevron ^ = hidden icons flyout (tray overflow như Win11)
  tbTray.querySelector('#tbChevron').onclick = e => {
    e.stopPropagation(); audio.click();
    const ss = store.get(), dd = store.derived();
    const sb = screenBounds();
    showCtxMenu(e.clientX - 90, sb.bottom - 220, [
      { icon: 'volume', label: `Realtek HD Audio Manager \u2014 ${audio.audioGet().muted ? 'Muted' : Math.round(audio.audioGet().master * 100) + '%'}`,
        action: () => settingsGoto('sound') },
      { icon: 'lock', label: 'Windows Security \u2014 No action needed', action: () => settingsGoto('accounts') },
      { icon: 'cloud', label: 'OneDrive \u2014 Not signed in', action: () => { navTo('OneDrive'); launch('files'); } },
      { icon: dd.pcOnline ? 'ethernet' : 'nonet', label: dd.pcOnline ? 'Ethernet \u2014 Connected' : 'Ethernet \u2014 Disconnected',
        action: () => settingsGoto('network') },
    ]);
  };
  tbTray.querySelector('.tray-block').onclick = e => {
    e.stopPropagation();
    toggleQuickSettings();          // PASS3 P5: panel thật thay menu disabled
  };
  tbTray.querySelector('#trayClock').onclick = e => {
    e.stopPropagation();
    toggleCalFlyout();
  };

  {
    const want = startOpen || searchOpen;
    if (want) { startMenu.classList.remove('hidden'); requestAnimationFrame(() => startMenu.classList.add('sm-open')); }
    else if (!startMenu.classList.contains('hidden')) {
      startMenu.classList.remove('sm-open');
      setTimeout(() => { if (!startOpen && !searchOpen) startMenu.classList.add('hidden'); }, 180);
    }
  }
  if (startOpen) renderStartMenu();
  else if (searchOpen) renderSearch();
  else powerFly.classList.add('hidden');
}

// ---------------- Search (actually searches apps + files + web) ----------------
// ═══ P1 REBUILD: SEARCH SUBSYSTEM — Apps · Files · Folders · Recent · Settings ═══
// Live update, ↑↓ navigation, Enter mở, Esc đóng (light-dismiss đã có sẵn).
let searchSelIdx = 0;
