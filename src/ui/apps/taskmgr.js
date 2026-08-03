// ============================================================
// TASK MANAGER (ADR-11/25 REBUILD) — extracted from desktop.js
// ============================================================
// ═══════════════ TASK MANAGER (ADR-11 REBUILD) ═══════════════
// PROCESS PROVIDER duy nhất: apps từ windows Map (WM source of truth) + bg tĩnh.
// Metrics = random-walk có quán tính per-process trong tmMetrics, tick 1s khi TM mở.
let tmTab = 'processes';
let tmSel = null;
let tmSort = { by: 'name', asc: true };
let tmTimer = null;
let tmTick = 0;                       // giây từ khi TM mở (uptime phiên)
let tmHydrated = false;
const tmMetrics = new Map();          // procKey -> {cpu,mem,disk,net, cpuTime, netTotal}
const tmCpuHist = [];                 // 60 mẫu tổng CPU (sparkline Performance)
// Task Manager thật vẽ đồ thị 60 giây cho MỌI tài nguyên, không chỉ CPU
const tmMemHist = [], tmGpuHist = [], tmDiskHist = [], tmNetHist = [];
// ═══════════════ ADR-25: PROCESS & APPLICATION LIFECYCLE SERVICE ═══════════════
// procTable = SOURCE OF TRUTH duy nhất về process identity (PID) + lifetime.
// procSpawn (tại launch) / procExit (tại closeWin + destroyAllWindows) = 2 cửa duy nhất.
// Event-driven — thay lazy cleanup cũ (bug: PID tái sử dụng khi không reader nào chạy
// giữa close→reopen; metrics carry-over giữa 2 instance).
const procTable = new Map();          // key -> { pid, startT }
let procNextPid = 4720;
// background processes — khai báo MỘT lần (name, icon, baseCpu, baseMem)
const TM_BG = [
  ['sys:system', 'System', () => fi('gear', 15), 0.1, 120],
  ['sys:explorer', 'Windows Explorer', () => fc('folder', 15), 0.3, 96],
  ['sys:dwm', 'Desktop Window Manager', () => fi('restoreDown', 15), 0.8, 68],
  ['sys:defender', 'Antimalware Service Executable', () => fi('lock', 15), 0.2, 210],
  ['sys:svchost', 'Service Host: Network Service', () => fi('ethernet', 15), 0.1, 45],
];
function procSpawn(key) {
  // PID MỚI mỗi spawn (invariant 2) + metrics MỚI (invariant 4 — xóa carry-over)
  procTable.set(key, { pid: procNextPid += 4 + Math.floor(Math.random() * 9), startT: Date.now() });
  tmMetrics.delete(key);
  return procTable.get(key).pid;
}
function procExit(key) {
  procTable.delete(key);
  tmMetrics.delete(key);
}
// bg procs: spawn một lần mỗi "phiên máy bật" — PID ổn định suốt phiên (invariant 6)
function procBgEnsure() {
  for (const [key] of TM_BG) if (!procTable.has(key)) procSpawn(key);
}
function procReset() {   // power-cycle = máy mới bật: mọi PID cấp lại từ đầu
  procTable.clear(); tmMetrics.clear();
}
function tmPid(key) {
  // READER — không mutate identity (invariant 1); key lạ (chưa spawn) = 0, không cấp ngầm
  procBgEnsure();
  return procTable.get(key)?.pid || 0;
}
// khởi tạo / random-walk metrics 1 bước (quán tính: giá trị mới gần giá trị cũ)
function tmStep(key, baseCpu, baseMem) {
  let m = tmMetrics.get(key);
  if (!m) {
    m = { cpu: baseCpu + Math.random() * 2, mem: baseMem + Math.random() * 40,
          disk: 0, net: 0, cpuTime: 0, netTotal: 0 };
    tmMetrics.set(key, m);
  }
  m.cpu = Math.max(0, Math.min(35, m.cpu + (Math.random() - 0.5) * 1.6 + (baseCpu - m.cpu) * 0.05));
  m.mem = Math.max(20, m.mem + (Math.random() - 0.5) * 3);
  m.disk = Math.max(0, m.disk * 0.6 + (Math.random() < 0.12 ? Math.random() * 2 : 0));
  const online = store.derived().pcOnline;
  m.net = online ? Math.max(0, m.net * 0.5 + (Math.random() < 0.3 ? Math.random() * 0.4 : 0)) : 0;
  m.cpuTime += m.cpu / 100;           // giây CPU tích lũy THẬT từ simulation
  m.netTotal += m.net / 8;            // KB tích lũy
  return m;
}
// ═══ PROVIDER: danh sách process hiện tại — apps đọc từ windows Map, KHÔNG lưu riêng ═══
function tmProcessList(step) {
  const procs = [];
  // ADR-57 Phase 3: khoá process là winId. Metadata app phải tra qua appOfWin() —
  // APPS[winId] sẽ undefined khi winId != appId (Phase 8) và ném TypeError giết cả shell
  // (đúng lớp lỗi đã từng xảy ra với tbPinned — xem AUDIT-FIX fault injection).
  for (const winId of windows.keys()) {
    const appId = appOfWin(winId);
    const app = APPS[appId];
    if (!app) continue;                     // phòng thủ: id lạ không được làm chết TM
    const m = step ? tmStep(winId, 3, 150) : (tmMetrics.get(winId) || tmStep(winId, 3, 150));
    procs.push({ key: winId, name: app.name, ico: appIcon(appId, 15), kind: 'app',
      pid: tmPid(winId), ...snapM(m) });
  }
  for (const [key, name, ico, bc, bm] of TM_BG) {
    const m = step ? tmStep(key, bc, bm) : (tmMetrics.get(key) || tmStep(key, bc, bm));
    procs.push({ key, name, ico: ico(), kind: 'bg', pid: tmPid(key), ...snapM(m) });
  }
  // ADR-25: KHÔNG lazy cleanup — procExit (event) là nơi dọn duy nhất
  return procs;
  function snapM(m) {
    return { cpu: m.cpu, mem: m.mem, disk: m.disk, net: m.net, cpuTime: m.cpuTime, netTotal: m.netTotal };
  }
}
function tmSorted(procs) {
  const mul = tmSort.asc ? 1 : -1;
  const k = tmSort.by;
  return [...procs].sort((a, b) => {
    let r = 0;
    if (k === 'name') r = a.name.localeCompare(b.name);
    else if (k === 'cpu') r = a.cpu - b.cpu;
    else if (k === 'mem') r = a.mem - b.mem;
    else if (k === 'disk') r = a.disk - b.disk;
    else if (k === 'net') r = a.net - b.net;
    else if (k === 'pid') r = a.pid - b.pid;
    return r * mul;
  });
}
function renderTaskmgr(el, s, d) {
  if (!tmHydrated) {
    tmHydrated = true; tmTab = uiGet('tmTab', 'processes'); tmSort = uiGet('tmSort', tmSort);
    // Task Manager thật mở ra đã có 60 giây lịch sử. Dựng đường nền deterministic
    // (không random mỗi frame) để đồ thị có hình dạng ngay, rồi tick thật ghi đè dần.
    const seed = (buf, base, amp, k) => {
      for (let i = 0; i < 60; i++)
        buf.push(Math.max(0, Math.min(100, Math.round(
          base + Math.sin(i / 5.5 + k) * amp + Math.sin(i / 2.1 + k * 2) * (amp * 0.45)))));
    };
    seed(tmCpuHist, 12, 7, 0); seed(tmMemHist, 13, 3, 1.3);
    seed(tmGpuHist, 6, 4, 2.1); seed(tmDiskHist, 5, 4, 3.4); seed(tmNetHist, 8, 6, 4.2);
  }
  // ═══ UPDATE LOOP 1s (Win11 Normal) — CHỈ khi TM mở, tự tắt khi đóng/minimize ═══
  if (!tmTimer) {
    tmTimer = setInterval(() => {
      const w = windows.get(winOfApp('taskmgr'));
      if (!w) { clearInterval(tmTimer); tmTimer = null; return; }
      if (!visible || w.minimized || store.get().pc.sleeping) return;   // ADR-29: máy ngủ = TM im
      tmTick++;
      tmProcessList(true);                              // step metrics
      const total = Math.min(100, [...tmMetrics.values()].reduce((n, m) => n + m.cpu, 0));
      tmCpuHist.push(total);
      const memG = 8.2 + [...tmMetrics.values()].reduce((n, m) => n + m.mem, 0) / 4096;
      tmMemHist.push(Math.round(memG / 64 * 100));
      tmGpuHist.push(Math.round(3 + total / 4));
      tmDiskHist.push(Math.min(99, Math.round(total / 3)));
      tmNetHist.push(Math.min(100, Math.round([...tmMetrics.values()].reduce((n, m) => n + m.net, 0) * 30)));
      for (const h of [tmCpuHist, tmMemHist, tmGpuHist, tmDiskHist, tmNetHist])
        if (h.length > 60) h.shift();
      const body = w.el.querySelector('.app-body');
      const scroller = body.querySelector('.tm-main');
      const st0 = scroller ? scroller.scrollTop : 0;    // giữ scroll qua re-render
      renderAppBody('taskmgr', body);
      const scroller2 = body.querySelector('.tm-main');
      if (scroller2) scroller2.scrollTop = st0;
    }, 1000);
  }
  const procs = tmSorted(tmProcessList(false));
  const apps = procs.filter(p => p.kind === 'app');
  const bgs = procs.filter(p => p.kind === 'bg');
  const totalCpu = Math.min(100, procs.reduce((n, p) => n + p.cpu, 0));
  const totalMemGB = 8.2 + procs.reduce((n, p) => n + p.mem, 0) / 4096;
  const memPct = Math.round(totalMemGB / 64 * 100);
  const gpu = d.pcOn ? Math.round(3 + (tmCpuHist[tmCpuHist.length - 1] || 8) / 4) : 0;
  const fmtT = sec => {
    const h = Math.floor(sec / 3600), m2 = Math.floor(sec % 3600 / 60), s2 = Math.floor(sec % 60);
    return `${h}:${String(m2).padStart(2, '0')}:${String(s2).padStart(2, '0')}`;
  };
  const rail = [
    ['processes', 'sort', 'Processes'],
    ['performance', 'chart', 'Performance'],
    ['apphistory', 'clock', 'App history'],
    ['startup', 'play', 'Startup apps'],
    ['details', 'info', 'Details'],
    ['users', 'user', 'Users'],
    ['services', 'gear', 'Services'],
  ];
  const arrow = k => tmSort.by === k ? `<span class="exp-sarr">${fi(tmSort.asc ? 'chevU' : 'chevD', 9)}</span>` : '';
  const pRow = p => `
    <div class="tmp-row ${p.kind === 'app' ? 'app' : ''} ${tmSel === p.key ? 'sel' : ''}" data-proc="${p.key}">
      <span class="nm">${p.ico} ${esc(p.name)}</span>
      <span>${p.cpu.toFixed(1)}%</span><span>${p.mem.toFixed(1)} MB</span>
      <span>${p.disk < 0.05 ? '0' : p.disk.toFixed(1)} MB/s</span><span>${p.net < 0.05 ? '0' : p.net.toFixed(1)} Mbps</span></div>`;
  // sparkline SVG từ history thật
  // Đồ thị 60s kiểu Task Manager: lưới + vùng tô + đường viền, mỗi tài nguyên một màu.
  const spark = (hist, max, tone = 'cpu') => {
    const h2 = hist.length ? hist : [0];
    const n = h2.length;
    const xy = (v, i) => `${(n === 1 ? 100 : i / (n - 1) * 100).toFixed(1)},${(34 - Math.min(v, max) / max * 32).toFixed(1)}`;
    const line = h2.map(xy).join(' ');
    const area = `0,34 ${line} 100,34`;
    return `<svg viewBox="0 0 100 36" preserveAspectRatio="none" class="tm-spark tm-spark-${tone}">
      <g class="tm-grid">${[9, 18, 27].map(y => `<line x1="0" y1="${y}" x2="100" y2="${y}"/>`).join('')}
        ${[25, 50, 75].map(x => `<line x1="${x}" y1="0" x2="${x}" y2="36"/>`).join('')}</g>
      <polygon class="tm-fill" points="${area}"/><polyline class="tm-line" points="${line}"/></svg>`;
  };
  const tabs = {
    processes: () => `
      <div class="tm-toolbar"><h3 style="font-size:16px;margin:0">Processes</h3>
        <span style="margin-left:auto"></span>
        <button class="tm-btn" id="tmRun">${fi('play', 12)} Run new task</button>
        <button class="tm-btn tm-end" id="tmEnd" ${tmSel && windows.has(tmSel) ? '' : 'disabled'}>${fi('close', 12)} End task</button></div>
      <div class="tmp-head tmp-head5">
        <span data-tms="name">Name${arrow('name')}</span><span data-tms="cpu">${totalCpu.toFixed(0)}%<br>CPU${arrow('cpu')}</span>
        <span data-tms="mem">${memPct}%<br>Memory${arrow('mem')}</span><span data-tms="disk">Disk${arrow('disk')}</span><span data-tms="net">Network${arrow('net')}</span></div>
      ${tmSort.by === 'name'
        ? `${apps.length ? '<div class="tmp-group">Apps (' + apps.length + ')</div>' : ''}
           ${apps.map(pRow).join('')}
           <div class="tmp-group">Background processes (${bgs.length})</div>
           ${bgs.map(pRow).join('')}`
        : procs.map(pRow).join('')}`,
    performance: () => `
      <h3 style="font-size:16px">Performance</h3>
      <div class="tm-cards">
        <div class="tm-card"><b>CPU</b><span class="tm-sub">Intel Core i9-14900KS</span>
          <div class="tm-val">${totalCpu.toFixed(0)}%</div>
          ${spark(tmCpuHist, 100, 'cpu')}
          <div class="tm-legend"><span>${(4.2 + totalCpu / 50).toFixed(2)} GHz</span><span>${procs.length} processes</span>
            <span>Up time ${fmtT(tmTick)}</span></div></div>
        <div class="tm-card"><b>Memory</b><span class="tm-sub">64.0 GB DDR5-6400</span>
          <div class="tm-val">${totalMemGB.toFixed(1)}/64 GB <small>(${memPct}%)</small></div>
          ${spark(tmMemHist, 100, 'mem')}
          <div class="tm-legend"><span>In use ${totalMemGB.toFixed(1)} GB</span><span>Available ${(64 - totalMemGB).toFixed(1)} GB</span>
            <span>Slots 2 of 4</span></div></div>
        <div class="tm-card"><b>GPU 0</b><span class="tm-sub">NVIDIA GeForce RTX 5070 Ti</span>
          <div class="tm-val">${gpu}%</div>
          ${spark(tmGpuHist, 100, 'gpu')}
          <div class="tm-legend"><span>16 GB GDDR7</span><span>${41 + Math.round(gpu / 4)}°C</span>
            <span>Driver 566.36</span></div></div>
        <div class="tm-card"><b>Disk 0 (C:)</b><span class="tm-sub">NVMe SSD 4 TB</span>
          <div class="tm-val">${Math.min(99, Math.round(totalCpu / 3))}%</div>
          ${spark(tmDiskHist, 100, 'disk')}
          <div class="tm-legend">${(() => { const d0 = driveInfo(store.get().fs, 'C');
            return `<span>Used ${fmtBytes(d0.used)}</span><span>Free ${fmtBytes(d0.free)}</span><span>Avg 0.4 ms</span>`; })()}</div></div>
        <div class="tm-card"><b>Ethernet</b><span class="tm-sub">Realtek Gaming 2.5GbE</span>
          <div class="tm-val ${d.pcOnline ? 'tm-ok' : 'tm-bad'}" style="font-size:19px">${d.pcOnline ? 'Connected' : 'Disconnected'}</div>
          ${spark(tmNetHist, 100, 'net')}
          <div class="tm-legend">${d.pcOnline
            ? `<span>S: ${(procs.reduce((n, p) => n + p.net, 0) * 120).toFixed(0)} Kbps</span>
               <span>R: ${(procs.reduce((n, p) => n + p.net, 0) * 800).toFixed(0)} Kbps</span><span>IPv4 192.168.1.10</span>`
            : `<span>${s.ethernet.plugged ? 'Cable connected — no gateway' : 'Cable unplugged'}</span>`}</div></div>
        <div class="tm-card"><b>Power</b><span class="tm-sub">Room power strip</span>
          <div class="tm-val ${s.strip.on ? 'tm-ok' : 'tm-bad'}" style="font-size:19px">${s.strip.on ? 'On' : 'Off'}</div>
          <div class="tm-legend" style="margin-top:12px"><span>Wall → Strip → PC</span>
            <span>Router ${s.router.on ? 'on' : 'off'}</span><span>Phone Wi-Fi ${d.phoneOnline ? 'up' : 'down'}</span></div></div>
      </div>`,
    apphistory: () => `
      <h3 style="font-size:16px">App history</h3>
      <p style="font-size:11.5px;color:#7c8794;margin:6px 0 12px">Resource usage for apps in this session (accumulated live)</p>
      <div class="tmp-head"><span>Name</span><span>CPU time</span><span>Network</span></div>
      ${apps.length ? apps.map(p => `
        <div class="tmp-row"><span class="nm">${p.ico} ${esc(p.name)}</span>
        <span>${fmtT(p.cpuTime)}</span><span>${p.netTotal < 1024 ? p.netTotal.toFixed(1) + ' KB' : (p.netTotal / 1024).toFixed(1) + ' MB'}</span></div>`).join('')
      : '<div style="padding:10px 4px;color:#7c8794;font-size:12px">No apps have run in this session yet.</div>'}`,
    startup: () => {
      const dis = uiGet('startupDisabled', ['OneDrive', 'Cortana']);
      const rows = [[APPS.edge.name, appIcon('edge', 15), 'High'],
        ['Windows Security', fi('lock', 15), 'Low'],
        ['OneDrive', fi('cloud', 15), 'Medium'],
        ['Cortana', fi('volume', 15), 'Low']];
      return `
      <h3 style="font-size:16px">Startup apps</h3>
      <p style="font-size:11.5px;color:#7c8794;margin:6px 0 12px">Last BIOS time: 2.3 seconds \u00b7 click a row to toggle</p>
      <div class="tmp-head"><span>Name</span><span>Status</span><span>Impact</span></div>
      ${rows.map(([n, ico, im]) => {
        const on = !dis.includes(n);
        return `<div class="tmp-row" data-startup="${escT(n)}" style="cursor:default">
          <span class="nm">${ico} ${n}</span>
          <span style="color:${on ? '#107c41' : '#8a95a3'}">${on ? 'Enabled' : 'Disabled'}</span>
          <span>${on ? im : 'None'}</span></div>`;
      }).join('')}`;
    },
    details: () => `
      <div class="tm-toolbar"><h3 style="font-size:16px;margin:0">Details</h3>
        <span style="margin-left:auto"></span>
        <button class="tm-btn tm-end" id="tmEnd" ${tmSel && windows.has(tmSel) ? '' : 'disabled'}>${fi('close', 12)} End task</button></div>
      <div class="tmp-head tmp-head6">
        <span data-tms="name">Name${arrow('name')}</span><span data-tms="pid">PID${arrow('pid')}</span>
        <span>Status</span><span>User name</span><span data-tms="cpu">CPU${arrow('cpu')}</span>
        <span data-tms="mem">Memory${arrow('mem')}</span></div>
      ${procs.map(p => `
        <div class="tmp-row tmp-head6 ${tmSel === p.key ? 'sel' : ''}" data-proc="${p.key}">
          <span class="nm">${p.ico} ${esc(p.kind === 'app' ? p.key + '.exe' : p.name)}</span>
          <span>${p.pid}</span><span>Running</span>
          <span>${esc(p.kind === 'app' ? uiGet('userName', 'user') : 'SYSTEM')}</span>
          <span>${p.cpu.toFixed(1)}%</span><span>${Math.round(p.mem * 1024).toLocaleString("en-US")} K</span></div>`).join('')}`,
    users: () => {
      const uname = uiGet('userName', 'user');
      const totCpu = procs.reduce((n, p) => n + p.cpu, 0);
      const totMem = procs.reduce((n, p) => n + p.mem, 0);
      const totNet = procs.reduce((n, p) => n + p.net, 0);
      const signedIn = clockFormat(sessionStartedAt, 'datetime');
      return `
      <div class="tm-toolbar"><h3 style="font-size:16px;margin:0">Users</h3>
        <span style="margin-left:auto"></span>
        <button class="tm-btn" id="tmSignOut">${fi('power', 12)} Sign out</button></div>
      <div class="tmp-head tmp-head5">
        <span>User</span><span>Status</span><span>CPU</span><span>Memory</span><span>Network</span></div>
      <div class="tmp-row sel">
        <span class="nm">${fi('user', 15)} ${esc(uname)}</span>
        <span>Active</span><span>${totCpu.toFixed(1)}%</span>
        <span>${totMem.toFixed(1)} MB</span><span>${totNet.toFixed(1)} Mbps</span></div>
      ${apps.length ? apps.map(p => `
        <div class="tmp-row" style="padding-left:22px">
          <span class="nm">${p.ico} ${esc(p.name)}</span>
          <span>Running</span><span>${(p.cpu ?? 0).toFixed(1)}%</span>
          <span>${(p.mem ?? 0).toFixed(1)} MB</span><span>${(p.net ?? 0).toFixed(1)} Mbps</span></div>`).join('')
        : '<div style="padding:10px 4px;color:#7c8794;font-size:12px">No apps running for this user.</div>'}
      <div class="tm-card" style="margin-top:12px"><b>Session</b>Signed in
        <div class="tm-val">${esc(signedIn)}</div>Console session · ID 1</div>`;
    },
    services: () => `
      <h3 style="font-size:16px">Services</h3>
      <div class="tmp-head"><span>Name</span><span>PID</span><span>Status</span></div>
      ${[['Dhcp', 1024, d.pcOnline], ['Dnscache', 1180, d.pcOnline], ['LanmanServer', 1340, true],
         ['Audiosrv', 1422, true], ['Spooler', 1538, true], ['W32Time', 1660, true]]
        .map(([n, pid, run]) => `
        <div class="tmp-row"><span class="nm">${fi('gear', 14)} ${n}</span>
        <span>${pid}</span><span style="color:${run ? '#107c41' : '#c42b1c'}">${run ? 'Running' : 'Stopped'}</span></div>`).join('')}`,
  };
  el.innerHTML = `<div class="tm">
    <div class="tm-rail">
      ${rail.map(([id, ic, label]) =>
        `<div class="${tmTab === id ? 'sel' : ''}" data-tm="${id}" title="${label}">${fi(ic, 16)}</div>`).join('')}
    </div>
    <div class="tm-main">${tabs[tmTab]()}</div></div>`;
  el.querySelectorAll('[data-tm]').forEach(x => x.onclick = () => {
    tmTab = x.dataset.tm; tmSel = null; audio.click(); uiSet('tmTab', tmTab);
    renderAppBody('taskmgr', el);
  });
  // sort columns (Processes + Details dùng chung tmSort — persist)
  el.querySelectorAll('[data-tms]').forEach(h => h.onclick = () => {
    const k = h.dataset.tms;
    // Win11: cột numeric click đầu = DESC (nặng nhất trước); Name = ASC
    tmSort = tmSort.by === k ? { by: k, asc: !tmSort.asc } : { by: k, asc: k === 'name' };
    uiSet('tmSort', tmSort); audio.click();
    renderAppBody('taskmgr', el);
  });
  el.querySelectorAll('.tmp-row[data-proc]').forEach(x => x.onclick = () => {
    tmSel = tmSel === x.dataset.proc ? null : x.dataset.proc;
    renderAppBody('taskmgr', el);
  });
  el.querySelectorAll('[data-startup]').forEach(r => r.onclick = () => {
    const nm = r.dataset.startup;
    const dis = uiGet('startupDisabled', ['OneDrive', 'Cortana']);
    const next = dis.includes(nm) ? dis.filter(x => x !== nm) : [...dis, nm];
    uiSet('startupDisabled', next);
    audio.click();
    renderAppBody('taskmgr', el);
  });
  const signOutBtn = el.querySelector('#tmSignOut');
  if (signOutBtn) signOutBtn.onclick = async () => {
    audio.click();
    const ok = await w11Dialog({ title: 'Sign out', icon: 'power',
      body: 'Signing out closes all your apps. Do you want to continue?',
      buttons: [{ label: 'Sign out', primary: true, value: 'yes' }, { label: 'Cancel', value: 'no' }] });
    if (ok !== 'yes') return;
    [...windows.keys()].forEach(k => closeWin(k));   // đóng qua lifecycle WM duy nhất
    setTimeout(() => powerLock(), 260);              // ADR-29: về màn hình khoá
  };
  const endBtn = el.querySelector('#tmEnd');
  if (endBtn) endBtn.onclick = () => {
    // End task — qua lifecycle WM duy nhất (closeWin); bg process không kill được (zero-fake).
    // closeWin xóa Map SAU closing-animation (160ms) → re-render khi WM đã hoàn tất,
    // không đọc trạng thái trung gian (TM chỉ là READER của provider).
    if (windows.get(tmSel)) { audio.click(); closeWin(tmSel); }
    tmSel = null;
    setTimeout(() => {
      const w0 = windows.get(winOfApp('taskmgr'));
      if (w0 && !w0.minimized) renderAppBody('taskmgr', w0.el.querySelector('.app-body'));
    }, 220);
  };
  const runBtn = el.querySelector('#tmRun');
  if (runBtn) runBtn.onclick = async () => {
    audio.click();
    const res = await w11Dialog({ title: 'Create new task', icon: 'play',
      body: 'Type the name of a program and Windows will create the process for you.',
      input: { value: '' },
      buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: 'cancel' }] });
    if (res.value !== 'ok' || !res.input.trim()) return;
    const q = res.input.trim().toLowerCase().replace(/\.exe$/, '');
    // resolve qua APPS registry: id / exe / name (chỉ ĐỌC registry — ADR-9)
    const id = Object.keys(APPS).find(k => k === q || APPS[k].exe.toLowerCase() === q || APPS[k].name.toLowerCase() === q);
    if (id) { launch(id); renderAppBody('taskmgr', el); }
    else await w11Dialog({ title: 'Create new task', icon: 'info',
      body: `Windows cannot find '<b>${esc(res.input.trim())}</b>'. Make sure you typed the name correctly.`,
      buttons: [{ label: 'OK', primary: true, value: 'ok' }] });
  };
}

// ---------------- Paint (MS Paint style, persistent canvas) ----------------
