// ============================================================
// TERMINAL (ADR-13 REBUILD) — extracted from desktop.js
// ============================================================
// ═══════════════ TERMINAL (ADR-13 REBUILD) ═══════════════
// Session model {cwd} + parser quote-aware + FS adapter qua fsCanon/fsList/store.set.
// psExec(cmd, io, sess?) — sess optional: VS Code panel (frozen) gọi 2 tham số → dùng
// psSharedSess, tự được interpreter mới mà KHÔNG đổi call-site.
const psSharedSess = { cwd: 'C:/Users/user' };
// ADR-13b: danh sách command THẬT (khớp switch psExec) — dùng cho completion, không fake
const PS_COMMANDS = ['cd', 'chdir', 'cls', 'clear', 'echo', 'date', 'ver', 'whoami', 'hostname',
  'set', 'title', 'help', 'pwd', 'dir', 'ls', 'mkdir', 'md', 'touch', 'ni', 'type', 'cat',
  'del', 'rm', 'erase', 'rmdir', 'rd', 'copy', 'cp', 'move', 'mv', 'ren', 'rename',
  'tasklist', 'taskkill', 'tree', 'find', 'systeminfo', 'ipconfig', 'ping', 'shutdown', 'restart'];
const PS_ENV = [
  ['COMPUTERNAME', () => uiGet('deviceName', 'STUDYROOM-PC')],
  ['USERNAME', () => uiGet('userName', 'user')],
  ['USERPROFILE', () => 'C:\\Users\\user'],
  ['OS', () => 'Windows_NT'],
  ['PROCESSOR_IDENTIFIER', () => 'Intel64 Family 6 — Core i9-14900KS'],
  ['NUMBER_OF_PROCESSORS', () => '32'],
  ['SystemRoot', () => 'C:\\Windows'],
  ['TEMP', () => 'C:\\Users\\user\\AppData\\Local\\Temp'],
];
// tokenize quote-aware: type "a b.txt" → ['type','a b.txt']
function psTokens(cmd) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(cmd))) out.push(m[1] !== undefined ? m[1] : m[2]);
  return out;
}
// resolve path argument tương đối với session cwd → canonical (hoặc null)
function psResolvePath(sess, arg) {
  if (!arg) return sess.cwd;
  let p = String(arg).replace(/\//g, '\\');
  if (p === '~') return 'C:/Users/user';
  if (/^[a-zA-Z]:/.test(p) || /^(this ?pc|home|network|recycle ?bin)$/i.test(p)) return fsCanon(p);
  // relative: gộp với cwd rồi xử lý ..
  const base = fsDisplayPath(sess.cwd).split('\\');
  for (const seg of p.split('\\')) {
    if (seg === '' || seg === '.') continue;
    else if (seg === '..') { if (base.length > 1) base.pop(); }
    else base.push(seg);
  }
  return fsCanon(base.join('\\'));
}
// parent dir + tên file từ canonical path
function psSplit(canon) {
  if (!canon || !canon.includes('/')) return { parent: canon === 'This PC' ? null : fsParent(canon), name: canon };
  return { parent: canon.slice(0, canon.lastIndexOf('/')), name: canon.slice(canon.lastIndexOf('/') + 1) };
}
function psFindFile(canon) {
  const { parent, name } = psSplit(canon);
  if (!parent) return null;
  return fsList(store.get().fs, parent).find(x => x.type !== 'folder' && x.name === name) || null;
}
// ═══════════════ ADR-54: SHELL PIPELINE (| > >> && ||) ═══════════════
// Bọc NGOÀI psExec — không sửa một lệnh nào. psExec vốn nhận `io` sink nên chỉ cần
// đổi sink là có pipe/redirect; toán tử chuỗi dựa trên "có lỗi hay không" của từng đoạn.
// Tách theo toán tử ở NGOÀI dấu nháy (không cắt nhầm chuỗi có chứa | hoặc >).
function psSplitTop(str, seps) {
  const out = []; let cur = '', q = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    const hit = seps.find(sp => str.startsWith(sp, i));
    if (hit) { out.push({ text: cur, op: hit }); cur = ''; i += hit.length - 1; continue; }
    cur += ch;
  }
  out.push({ text: cur, op: null });
  return out;
}
// một đoạn bị coi là LỖI nếu in ra dòng có dấu hiệu lỗi của các lệnh sẵn có
const PS_ERR_RE = /(is denied|Cannot find|not recognized|already exists|Missing argument|syntax is incorrect|Illegal characters|not found)/i;
function psRunPipeline(line, io, sess = psSharedSess) {
  const chain = psSplitTop(String(line), ['&&', '||']);
  let prevFailed = false;
  for (let ci = 0; ci < chain.length; ci++) {
    const seg = chain[ci];
    const prevOp = ci > 0 ? chain[ci - 1].op : null;
    if (prevOp === '&&' && prevFailed) continue;          // lệnh trước lỗi ⇒ bỏ qua
    if (prevOp === '||' && !prevFailed) continue;         // lệnh trước OK ⇒ bỏ qua
    prevFailed = psRunRedirect(seg.text, io, sess);
  }
  return prevFailed;
}
// xử lý redirect (> >>) rồi tới pipe (|). Trả về true nếu đoạn này LỖI.
function psRunRedirect(seg, io, sess) {
  const parts = psSplitTop(seg, ['>>', '>']);
  const body = parts[0].text.trim();
  const redirOp = parts[0].op;
  const target = redirOp ? (parts[1]?.text || '').trim() : null;
  const buf = [];
  const sink = redirOp ? { push: (...l) => buf.push(...l), clear: () => { buf.length = 0; } } : io;
  const failed = psRunPipe(body, sink, sess);
  if (!redirOp) return failed;
  if (!target) { io.push('The syntax of the command is incorrect.'); return true; }
  // ghi ra file qua đúng cửa ghi fs của cả hệ
  const canon = psResolvePath(sess, target);
  const { parent, name } = psSplit(canon);
  if (!parent || !fsWritable(parent)) { io.push(`Access to the path '${target}' is denied.`); return true; }
  if (!fsResolve(store.get().fs, parent)) { io.push(`Cannot find path '${parent}'.`); return true; }
  const text = buf.join('\n');
  store.set(st => withDir(st, parent, ch => {
    const hit = ch.find(x => x.name === name);
    if (hit) { hit.content = redirOp === '>>' ? ((hit.content || '') + (hit.content ? '\n' : '') + text) : text; hit.mtime = clockNow(); }
    else ch.push({ name, type: 'file', content: text, mtime: clockNow() });
  }));
  refreshFilesWin();
  return failed;
}
// pipe: stdout của đoạn trước thành đầu vào của đoạn sau (findstr/sort/more nhận stdin)
function psRunPipe(body, io, sess) {
  const stages = psSplitTop(body, ['|']).map(x => x.text.trim()).filter(x => x !== '');
  if (stages.length <= 1) {
    const one = { push: (...l) => io.push(...l), clear: () => io.clear?.() };
    return psExecCollect(stages[0] || body, one, sess);
  }
  let stream = null;                                     // null = chưa có stdin
  let failed = false;
  for (let i = 0; i < stages.length; i++) {
    const outBuf = [];
    const sink = { push: (...l) => outBuf.push(...l), clear: () => { outBuf.length = 0; } };
    const st = stages[i];
    const consumed = psStdinFilter(st, stream, sink);
    if (!consumed) failed = psExecCollect(st, sink, sess) || failed;
    stream = outBuf;
  }
  (stream || []).forEach(l => io.push(l));
  return failed;
}
// lệnh CHỈ xử lý stdin (không tồn tại trong psExec) — thêm ở tầng pipeline
function psStdinFilter(stage, stream, sink) {
  if (stream === null) return false;                     // không có stdin ⇒ để psExec chạy
  const toks = psTokens(stage);
  const c = (toks[0] || '').toLowerCase();
  const args = toks.slice(1);
  if (c === 'findstr' || c === 'find' || c === 'select-string') {
    const needle = (args.find(a => !a.startsWith('/')) || '').replace(/^["']|["']$/g, '');
    const ci = args.some(a => /^\/i$/i.test(a)) || c === 'select-string';
    stream.filter(l => ci ? String(l).toLowerCase().includes(needle.toLowerCase()) : String(l).includes(needle))
      .forEach(l => sink.push(l));
    return true;
  }
  if (c === 'sort') {
    const desc = args.some(a => /^\/r$/i.test(a));
    const sorted = [...stream].sort((a, b) => String(a).localeCompare(String(b)));
    (desc ? sorted.reverse() : sorted).forEach(l => sink.push(l));
    return true;
  }
  if (c === 'measure-object' || c === 'count') {
    sink.push(String(stream.length));
    return true;
  }
  if (c === 'more' || c === 'out-host') { stream.forEach(l => sink.push(l)); return true; }
  return false;
}
// chạy một lệnh đơn qua psExec và cho biết nó có in ra lỗi hay không
function psExecCollect(cmd, sink, sess) {
  const seen = [];
  psExec(cmd, { push: (...l) => { seen.push(...l); sink.push(...l); }, clear: () => sink.clear?.() }, sess);
  return seen.some(l => PS_ERR_RE.test(String(l)));
}
function psExec(cmd, io, sess = psSharedSess) {
  const dd = store.derived(), ss = store.get();
  const toks = psTokens(cmd);
  const c = (toks[0] || '').toLowerCase();
  const args = toks.slice(1);
  const err = m => io.push(m);
  const dispCwd = () => fsDisplayPath(sess.cwd);
  switch (c) {
    case 'help':
      io.push('Commands: cd, dir/ls, pwd, mkdir, touch, type/cat, del, rmdir, copy, move, ren,',
        '  cls, echo, date, ver, whoami, hostname, set, title, help, tree, find,',
        '  systeminfo, tasklist, taskkill, ipconfig, ping, shutdown, restart, <app name>',
        'Pipeline: cmd | findstr <text> | sort | count   ·   cmd > file   ·   cmd >> file',
        '          cmd1 && cmd2 (chạy nếu OK)   ·   cmd1 || cmd2 (chạy nếu lỗi)');
      break;
    case 'cls': case 'clear': io.clear(); break;
    case 'echo': io.push(args.join(' ')); break;
    case 'date': io.push(new Date().toString()); break;
    case 'ver': io.push('', 'Microsoft Windows [Version 10.0.26100.2033]'); break;
    case 'whoami': io.push((uiGet('deviceName', 'STUDYROOM-PC') + '\\' + uiGet('userName', 'user')).toLowerCase()); break;
    case 'hostname': io.push(uiGet('deviceName', 'STUDYROOM-PC')); break;
    case 'set':
      if (args.length) {
        const hit = PS_ENV.filter(([k]) => k.toLowerCase().startsWith(args[0].toLowerCase()));
        if (hit.length) hit.forEach(([k, v]) => io.push(`${k}=${v()}`));
        else err(`Environment variable ${args[0]} not defined`);
      } else PS_ENV.forEach(([k, v]) => io.push(`${k}=${v()}`));
      break;
    case 'title':
      if (sess.setTitle) { sess.setTitle(args.join(' ') || 'Windows PowerShell'); }
      break;
    // ───── FILESYSTEM (adapter: fsCanon/fsList đọc, store.set + fsWritable ghi) ─────
    case 'cd': case 'chdir': {
      if (!args[0]) { io.push(dispCwd()); break; }
      const t = psResolvePath(sess, args[0]);
      const node = t && fsResolve(ss.fs, t);
      if (node && node.type === 'folder') sess.cwd = t;
      else err(`cd : Cannot find path '${args[0]}' because it does not exist.`);
      break;
    }
    case 'pwd': io.push('', 'Path', '----', dispCwd(), ''); break;
    case 'dir': case 'ls': {
      const t = psResolvePath(sess, args[0]);
      const node = t && fsResolve(ss.fs, t);
      if (!node || node.type !== 'folder') { err(`dir : Cannot find path '${args[0] || t}'.`); break; }
      const items = fsList(ss.fs, t);
      io.push('', '    Directory: ' + fsDisplayPath(t), '',
        'Mode                 LastWriteTime         Length Name',
        '----                 -------------         ------ ----');
      if (!items.length) io.push('');
      for (const f of items) {
        const d0 = new Date(f.mtime || CLOCK_EPOCH_FALLBACK);
        const dt = `${d0.toLocaleDateString()}  ${d0.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
        io.push(`${(f.type === 'folder' ? 'd-----' : '-a----').padEnd(13)}${dt.padStart(23)}${(f.type === 'folder' ? '' : String((f.content || '').length)).padStart(15)} ${f.name}`);
      }
      io.push('');
      break;
    }
    case 'mkdir': case 'md': {
      if (!args[0]) { err('mkdir : Missing argument.'); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err(`mkdir : Access to the path '${args[0]}' is denied.`); break; }
      if (!fsResolve(ss.fs, parent)) { err(`mkdir : Cannot find path '${parent}'.`); break; }
      if (fsList(ss.fs, parent).some(x => x.name === name)) { err(`mkdir : An item with the specified name already exists.`); break; }
      if (INVALID_FN.test(name)) { err('mkdir : The filename, directory name, or volume label syntax is incorrect.'); break; }
      store.set(st => withDir(st, parent, ch => ch.push({ name, type: 'folder', children: [], mtime: Date.now() })));
      break;
    }
    case 'touch': case 'ni': {
      if (!args[0]) { err(`${c} : Missing argument.`); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err(`${c} : Access to the path is denied.`); break; }
      if (!fsResolve(ss.fs, parent)) { err(`${c} : Cannot find path '${parent}'.`); break; }
      if (fsList(ss.fs, parent).some(x => x.name === name)) { err(`${c} : The file '${name}' already exists.`); break; }
      if (INVALID_FN.test(name)) { err(`${c} : Illegal characters in path.`); break; }
      store.set(st => withDir(st, parent, ch => ch.push({ name, type: 'file', content: '', mtime: Date.now() })));
      break;
    }
    case 'type': case 'cat': {
      if (!args[0]) { err(`${c} : Missing argument.`); break; }
      const f = psFindFile(psResolvePath(sess, args[0]));
      if (!f) { err(`${c} : Cannot find path '${args[0]}' because it does not exist.`); break; }
      io.push(...(f.content || '').split('\n'));
      break;
    }
    case 'del': case 'rm': case 'erase': {
      if (!args[0]) { err(`${c} : Missing argument.`); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err(`${c} : Access to the path is denied.`); break; }
      const f = psFindFile(t);
      if (!f) { err(`${c} : Cannot find path '${args[0]}'.`); break; }
      store.set(st => withDir(st, parent, ch => { const i = ch.findIndex(x => x.name === name); if (i >= 0) ch.splice(i, 1); }));
      break;
    }
    case 'rmdir': case 'rd': {
      if (!args[0]) { err('rmdir : Missing argument.'); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err('rmdir : Access to the path is denied.'); break; }
      const node = fsResolve(ss.fs, t);
      if (!node || node.type !== 'folder') { err(`rmdir : Cannot find path '${args[0]}'.`); break; }
      store.set(st => withDir(st, parent, ch => { const i = ch.findIndex(x => x.name === name && x.type === 'folder'); if (i >= 0) ch.splice(i, 1); }));
      break;
    }
    case 'copy': case 'cp': case 'move': case 'mv': {
      const isMove = c === 'move' || c === 'mv';
      if (args.length < 2) { err(`${c} : Missing argument.`); break; }
      const srcT = psResolvePath(sess, args[0]);
      const src = psFindFile(srcT);
      if (!src) { err(`${c} : Cannot find path '${args[0]}'.`); break; }
      const { parent: srcParent, name: srcName } = psSplit(srcT);
      let dstT = psResolvePath(sess, args[1]);
      let dstParent, dstName;
      const dstNode = fsResolve(ss.fs, dstT);
      if (dstNode && dstNode.type === 'folder') { dstParent = dstT; dstName = srcName; }
      else ({ parent: dstParent, name: dstName } = psSplit(dstT));
      if (!dstParent || !fsWritable(dstParent) || !fsResolve(ss.fs, dstParent)) { err(`${c} : Access to the path is denied or not found.`); break; }
      if (fsList(ss.fs, dstParent).some(x => x.name === dstName)) { err(`${c} : The file '${dstName}' already exists.`); break; }
      store.set(st => {
        withDir(st, dstParent, ch => ch.push({ ...structuredClone(src), name: dstName, mtime: Date.now() }));
        if (isMove) withDir(st, srcParent, ch => { const i = ch.findIndex(x => x.name === srcName); if (i >= 0) ch.splice(i, 1); });
      });
      if (c === 'copy') io.push('        1 file(s) copied.');
      if (c === 'move') io.push('        1 file(s) moved.');
      break;
    }
    case 'ren': case 'rename': {
      if (args.length < 2) { err('ren : Missing argument.'); break; }
      const t = psResolvePath(sess, args[0]);
      const { parent, name } = psSplit(t);
      if (!parent || !fsWritable(parent)) { err('ren : Access to the path is denied.'); break; }
      if (INVALID_FN.test(args[1])) { err('ren : The filename, directory name, or volume label syntax is incorrect.'); break; }
      if (fsList(ss.fs, parent).some(x => x.name === args[1])) { err('ren : A duplicate file name exists.'); break; }
      let done = false;
      store.set(st => withDir(st, parent, ch => { const f = ch.find(x => x.name === name); if (f) { f.name = args[1]; f.mtime = Date.now(); done = true; } }));
      if (!done) err(`ren : Cannot find path '${args[0]}'.`);
      break;
    }
    // ───── SYSTEM ─────
    case 'tasklist': {
      // ADR-13b: ĐỌC tmProcessList() — Terminal là READER của process provider (ADR-11).
      // PID/Mem khớp Task Manager Details (một source of truth).
      const SYS_EXE = { 'sys:system': 'System', 'sys:explorer': 'explorer.exe', 'sys:dwm': 'dwm.exe',
        'sys:defender': 'MsMpEng.exe', 'sys:svchost': 'svchost.exe' };
      io.push('Image Name                 PID   Mem Usage', '========================= ===== =========');
      for (const pr of tmProcessList(false)) {
        const img = pr.kind === 'app' ? pr.key + '.exe' : (SYS_EXE[pr.key] || pr.name);
        io.push(img.padEnd(26) + String(pr.pid).padStart(5) + '  ' + Math.round(pr.mem).toLocaleString().padStart(7) + ' K');
      }
      break;
    }
    // taskkill /PID <n> | <name> — kết thúc tiến trình THẬT qua lifecycle WM duy nhất
    case 'taskkill': {
      const wantPid = (() => {
        const i = args.findIndex(a => /^\/pid$/i.test(a));
        if (i >= 0 && args[i + 1]) return parseInt(args[i + 1], 10);
        const inline = args.find(a => /^\/pid:/i.test(a));
        return inline ? parseInt(inline.split(':')[1], 10) : NaN;
      })();
      const wantName = (() => {
        const i = args.findIndex(a => /^\/im$/i.test(a));
        return i >= 0 && args[i + 1] ? args[i + 1].replace(/\.exe$/i, '').toLowerCase() : null;
      })();
      if (!wantPid && !wantName) {
        err('ERROR: Invalid syntax. Usage: taskkill /PID <pid> | /IM <name.exe>');
        break;
      }
      const list = tmProcessList(false);
      const hit = list.find(pr => (wantPid && pr.pid === wantPid) ||
        (wantName && (pr.key === wantName || String(pr.name).toLowerCase() === wantName)));
      if (!hit) { err(`ERROR: The process "${wantName || wantPid}" not found.`); break; }
      if (hit.kind !== 'app' || !windows.has(hit.key)) {
        err(`ERROR: The process with PID ${hit.pid} could not be terminated.`,
            'Reason: This is a critical system process.');
        break;
      }
      closeWin(hit.key);
      io.push(`SUCCESS: Sent termination signal to the process "${hit.key}.exe" with PID ${hit.pid}.`);
      break;
    }
    // tree — cây thư mục THẬT từ fs
    case 'tree': {
      const start = args[0] ? psResolvePath(sess, args[0]) : sess.cwd;
      if (!fsResolve(ss.fs, start)) { err(`Invalid path - ${args[0] || start}`); break; }
      io.push(fsDisplayPath(start));
      const walk = (dir, prefix, depth) => {
        if (depth > 6) return;
        const kids = fsList(store.get().fs, dir);
        kids.forEach((f, i) => {
          const last = i === kids.length - 1;
          io.push(prefix + (last ? '└── ' : '├── ') + f.name);
          if (f.type === 'folder') walk(dir + '/' + f.name, prefix + (last ? '    ' : '│   '), depth + 1);
        });
      };
      walk(start, '', 0);
      break;
    }
    // find "text" <file> — đếm/hiện dòng khớp (find của Windows, không phải findstr pipeline)
    case 'find': {
      const needle = (args[0] || '').replace(/^["']|["']$/g, '');
      const target = args[1];
      if (!needle || !target) { err('FIND: Parameter format not correct'); break; }
      const path = psResolvePath(sess, target);
      const dir = path.slice(0, path.lastIndexOf('/')) || sess.cwd;
      const nm = path.slice(path.lastIndexOf('/') + 1);
      const f = fsList(ss.fs, dir).find(x => x.type !== 'folder' && x.name === nm);
      if (!f) { err(`File not found - ${target}`); break; }
      io.push(`---------- ${nm.toUpperCase()}`);
      const hits = String(f.content || '').split('\n').filter(l => l.includes(needle));
      hits.forEach(l => io.push(l));
      if (!hits.length) io.push('');
      break;
    }
    case 'systeminfo':
      io.push('OS Name:      Microsoft Windows 11 Pro',
        'OS Version:   10.0.26100 Build 26100',
        'Host Name:    ' + uiGet('deviceName', 'STUDYROOM-PC'),
        'CPU:          Intel Core i9-14900KS (24C/32T, up to 6.2 GHz)',
        'GPU:          NVIDIA GeForce RTX 5070 Ti (16 GB GDDR7)',
        'RAM:          65,536 MB');
      break;
    case 'ipconfig': {
      io.push('Windows IP Configuration', '', 'Ethernet adapter Ethernet0:', '');
      const net27 = netGet();
      if (dd.pcOnline && ss.ethernet.plugged)
        io.push('   IPv4 Address. . . . . . . . . . . : 192.168.1.10',
                '   Default Gateway . . . . . . . . . : 192.168.1.1');
      else if (!ss.ethernet.plugged)
        io.push('   Media State . . . . . . . . . . . : Media disconnected  (cable unplugged)');
      else
        io.push('   Autoconfiguration IPv4 Address. . : 169.254.7.33  (router off?)');
      if (net27.wifiOn) {
        io.push('', 'Wireless LAN adapter Wi-Fi:', '');
        if (net27.wifiLinked)
          io.push('   IPv4 Address. . . . . . . . . . . : 192.168.1.11',
                  '   Default Gateway . . . . . . . . . : 192.168.1.1',
                  '   SSID  . . . . . . . . . . . . . . : ' + net27.ssid);
        else io.push('   Media State . . . . . . . . . . . : Media disconnected');
      }
    }
      break;
    case 'ping': {
      const host = args[0] || '192.168.1.1';
      if (dd.pcOnline)
        io.push(`Pinging ${host} with 32 bytes of data:`,
          `Reply from ${host}: bytes=32 time=1ms TTL=64`,
          `Reply from ${host}: bytes=32 time<1ms TTL=64`, '',
          `Packets: Sent = 2, Received = 2, Lost = 0 (0% loss)`);
      else io.push(`Ping request could not find host ${host}. Network is unreachable.`);
      break;
    }
    case 'shutdown':
      io.push('Shutting down...');
      powerShutdown();   // ADR-29: qua service (trước tự chế timeline)
      break;
    case 'restart':
      io.push('Restarting...');
      powerRestart();    // ADR-29
      break;
    case '': break;
    default: {
      // app launch qua APPS REGISTRY (id / exe / name) — ADR-9 read-only
      const q = c.replace(/\.exe$/, '');
      const appId = Object.keys(APPS).find(k => k === q || APPS[k].exe.toLowerCase() === q || APPS[k].name.toLowerCase() === cmd.trim().toLowerCase());
      if (appId) { launch(appId); io.push(`Opening ${APPS[appId].name}...`); }
      else err(`${toks[0]} : The term '${toks[0]}' is not recognized as the name of a cmdlet, function, or operable program. Type 'help'.`);
    }
  }
}

// ═══ TAB MODEL (ADR-13): termTabs [{name, log, cwd}] + termActive; termHist CHUNG ═══
// ═══ ADR-57 Phase 7e: TERMINAL — tập tab thuộc về CỬA SỔ ═══
// PER-INSTANCE : `tabs` + `active` (mỗi cửa sổ Terminal có bộ tab riêng — đúng Windows Terminal)
// PER-APP      : `termHist` (lịch sử lệnh dùng chung — code cũ đã ghi rõ "termHist CHUNG"),
//                `termLog` (khoá persist tương thích ngược ADR-13).
const termState0 = { tabs: null, active: 0 };
function terminalStateOf(winId) {
  const st = winId ? stateOf(winId) : null;
  if (!st) return termState0;                    // gọi ngoài cửa sổ
  // cùng quy tắc TẤT ĐỊNH như Phase 7d: instance PRIMARY dùng chung state hiện có ⇒ hành vi
  // một-cửa-sổ y hệt hôm nay kể cả sau close→reopen; instance thứ hai (Phase 10) nhận bộ tab sạch.
  if (!st.terminal) st.terminal = wsIsPrimary(winId) ? termState0 : { tabs: null, active: 0 };
  return st.terminal;
}
function termS() { return terminalStateOf(winOfApp('terminal')); }
function termInitTabs(P = termS(), winId) {
  if (P.tabs) return;
  // ADR-61: cửa sổ Terminal thứ hai KHÔNG nhân bản tab của cửa sổ thứ nhất.
  const saved = sessionRestoreAllowed(winId) ? uiGet('termTabs2', null) : null;
  if (saved && saved.tabs?.length) {
    P.tabs = saved.tabs.map(t => ({ name: t.name || 'Windows PowerShell', log: t.log || [], cwd: t.cwd || 'C:/Users/user' }));
    P.active = Math.min(saved.active || 0, P.tabs.length - 1);
  } else if (sessionRestoreAllowed(winId)) {
    // migration: termLog cũ → tab 0 (chỉ áp cho instance primary)
    P.tabs = [{ name: 'Windows PowerShell', log: termLog.slice(), cwd: 'C:/Users/user' }];
    P.active = 0;
  } else {
    // ADR-61: cửa sổ thứ hai = phiên PowerShell MỚI hoàn toàn. Không dùng `termLog` vì
    // `persistTermTabs` liên tục ghi log của tab active vào biến đó ⇒ vẫn sẽ rò sang.
    P.tabs = [{ name: 'Windows PowerShell', log: TERM_BANNER.slice(), cwd: 'C:/Users/user' }];
    P.active = 0;
  }
}
// Mở Terminal tại MỘT thư mục cụ thể (Explorer/Desktop "Open in Terminal" của Windows).
// Dùng đúng model tab của ADR-13: đổi cwd của tab đang hoạt động rồi in lại prompt.
function termOpenAt(dir) {
  const path = fsCanon(dir) || 'C:/Users/user';
  launch('terminal');
  // launch() dựng cửa sổ + render đồng bộ, nhưng khi Terminal CHƯA chạy thì state của instance
  // chỉ tồn tại sau lần render đầu ⇒ đổi cwd ở microtask kế tiếp rồi vẽ lại.
  const apply = () => {
    const wid = winOfApp('terminal');
    if (!wid) return;
    const P = terminalStateOf(wid);
    termInitTabs(P, wid);
    const tab = P.tabs[P.active];
    if (!tab) return;
    tab.cwd = path;
    tab.log.push(`PS ${fsDisplayPath(path)}> `);
    persistTermTabs(P, wid);
    const w = windows.get(wid);
    if (w) renderAppBody('terminal', w.el.querySelector('.app-body'));
  };
  apply();
  setTimeout(apply, 0);
}
function persistTermTabs(P = termS(), winId) {
  if (winId !== undefined && !sessionRestoreAllowed(winId)) return;   // ADR-61: xem npPersistSession
  uiSet('termTabs2', { tabs: P.tabs.map(t => ({ name: t.name, log: t.log.slice(-120), cwd: t.cwd })), active: P.active });
  // backward-compat: termLog cũ = log tab active (persistTerm giữ nguyên hợp đồng)
  termLog = P.tabs[P.active].log;
  persistTerm();
}
function renderTerminal(el) {
  // ADR-57 Phase 7e: bộ tab của CHÍNH cửa sổ này
  const P = terminalStateOf(winIdOfEl(el));
  termInitTabs(P, winIdOfEl(el));
  const tab = P.tabs[P.active];
  const sess = tab;   // {cwd} nằm ngay trong tab = session model
  el.innerHTML = `
    <div class="wt-tabs">
      ${P.tabs.map((t, i) => `<div class="wt-tab ${i === P.active ? 'act' : ''}" data-ti="${i}">
        ${fi('terminal', 12)} <span class="wt-tab-nm">${esc(t.name)}</span>
        <span class="wt-x" data-tx="${i}" title="Close tab">${fi('close', 11)}</span></div>`).join('')}
      <button class="wt-new" id="wtNew" title="New tab (Ctrl+Shift+T)">${fi('plus', 13)}</button>
    </div>
    <div class="wt-body" id="wtLog"></div>
    <div class="wt-in"><span id="wtPrompt">PS ${escT(fsDisplayPath(sess.cwd))}&gt; </span><input id="wtIn" autocomplete="off" spellcheck="false"></div>
    <div class="wt-fill"></div>`;
  const log = el.querySelector('#wtLog'), input = el.querySelector('#wtIn');
  appKeyBridge(el, () => el.querySelector('#wtIn'));   // ADR-44: gõ được khi focus ở .app-body
  const promptEl = el.querySelector('#wtPrompt');
  const promptStr = () => `PS ${fsDisplayPath(sess.cwd)}> `;
  const draw = () => {
    if (tab.log.length > 300) tab.log.splice(0, tab.log.length - 300);
    log.textContent = tab.log.join('\n'); log.scrollTop = log.scrollHeight;
    promptEl.textContent = promptStr();
  };
  draw(); setTimeout(() => input.focus(), 30);
  el.onclick = e => { if (!getSelection().toString()) input.focus(); };   // giữ selection để copy
  // tab bar handlers — ✕ THẬT
  el.querySelectorAll('[data-ti]').forEach(x => x.onclick = e => {
    if (e.target.closest('.wt-x')) return;
    P.active = +x.dataset.ti; persistTermTabs(P, winIdOfEl(el)); renderTerminal(el);
  });
  // Chuột phải lên tab: đổi tên / nhân đôi / đóng (Windows Terminal)
  el.querySelectorAll('[data-ti]').forEach(x => x.oncontextmenu = e => {
    e.preventDefault(); e.stopPropagation();
    const i = +x.dataset.ti;
    showCtxMenu(e.clientX, e.clientY, [
      { icon: 'rename', label: 'Rename tab', action: async () => {
        const res = await w11Dialog({ title: 'Rename tab', icon: 'rename', body: 'Tab name:',
          input: { value: P.tabs[i].name },
          buttons: [{ label: 'OK', primary: true, value: 'ok' }, { label: 'Cancel', value: null }] });
        if (!res || res.value !== 'ok') return;
        const nv = (res.input || '').trim();
        if (!nv) return;
        P.tabs[i].name = nv;
        persistTermTabs(P, winIdOfEl(el));
        renderTerminal(el);
      } },
      { icon: 'copy', label: 'Duplicate tab', action: () => {
        const src = P.tabs[i];
        P.tabs.splice(i + 1, 0, { name: src.name, log: src.log.slice(), cwd: src.cwd });
        P.active = i + 1;
        persistTermTabs(P, winIdOfEl(el));
        renderTerminal(el);
      } },
      { sep: true },
      { icon: 'close', label: 'Close tab', action: () => el.querySelector(`[data-tx="${i}"]`)?.click() },
    ]);
  });
  el.querySelectorAll('[data-tx]').forEach(x => x.onclick = e => {
    e.stopPropagation();
    const i = +x.dataset.tx;
    P.tabs.splice(i, 1);
    if (!P.tabs.length) {   // đóng tab cuối = đóng cửa sổ (Windows Terminal)
      P.tabs = null;
      uiSet('termTabs2', null);
      windows.get(winOfApp('terminal'))?.el.querySelector('[data-c="x"]').click();
      return;
    }
    if (P.active >= P.tabs.length) P.active = P.tabs.length - 1;
    persistTermTabs(P, winIdOfEl(el)); renderTerminal(el);
  });
  el.querySelector('#wtNew').onclick = () => {
    P.tabs.push({ name: 'Windows PowerShell', log: ['Windows PowerShell', 'Copyright (C) Microsoft Corporation. All rights reserved.', ''], cwd: 'C:/Users/user' });
    P.active = P.tabs.length - 1;
    persistTermTabs(P, winIdOfEl(el)); renderTerminal(el);
  };
  // session hook cho lệnh `title`
  sess.setTitle = t => { tab.name = t; persistTermTabs(P, winIdOfEl(el)); renderTerminal(el); };
  // ═══ ADR-13b COMPLETION ENGINE: token đầu = command/app; token sau = path ĐA CẤP ═══
  let tabCands = null, tabIdx = 0, tabPrefixLen = 0, tabLastVal = null;
  input.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); input.value = ''; tabCands = null; return; }   // PSReadLine
    if (e.key === 'Tab') {
      e.preventDefault();
      // ADR-13b: input bị sửa từ lần completion trước (kể cả paste) → recompute
      if (tabLastVal !== null && input.value !== tabLastVal) tabCands = null;
      if (!tabCands) {
        const val = input.value;
        const sp = val.lastIndexOf(' ');
        const token = val.slice(sp + 1);
        if (!token) return;
        const isFirstToken = sp < 0;
        if (isFirstToken) {
          // command names (bảng thật) + app id/exe từ registry
          const q = token.toLowerCase();
          const apps = Object.entries(APPS).flatMap(([id, a]) => [id, a.exe.toLowerCase()]);
          tabCands = [...new Set([...PS_COMMANDS, ...apps])].filter(x => x.startsWith(q)).sort();
          tabPrefixLen = 0;
        } else {
          // path completion đa cấp: tách dirname/basename theo \ hoặc /
          const norm = token.replace(/\//g, '\\');
          const cut = norm.lastIndexOf('\\');
          const dirPart = cut >= 0 ? norm.slice(0, cut) : '';
          const basePart = norm.slice(cut + 1).toLowerCase();
          const parentCanon = dirPart ? psResolvePath(sess, dirPart) : sess.cwd;
          const listing = parentCanon ? fsList(store.get().fs, parentCanon) : [];
          tabCands = listing
            .filter(f => f.name.toLowerCase().startsWith(basePart))
            .map(f => {
              const full = (dirPart ? dirPart + '\\' : '') + f.name;
              return full.includes(' ') ? `"${full}"` : full;
            });
          tabPrefixLen = sp + 1;
        }
        tabIdx = 0;
      } else tabIdx = (tabIdx + 1) % Math.max(1, tabCands.length);
      if (tabCands.length) { input.value = input.value.slice(0, tabPrefixLen) + tabCands[tabIdx]; tabLastVal = input.value; }
      return;
    }
    tabCands = null; tabLastVal = null;
    // Ctrl+L = clear (WT); Ctrl+C = copy nếu có selection, không thì ^C
    if (e.ctrlKey && e.key === 'l') { e.preventDefault(); tab.log = []; draw(); persistTermTabs(P, winIdOfEl(el)); return; }
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
      const selTxt = getSelection().toString();
      if (selTxt) { navigator.clipboard?.writeText(selTxt).catch(() => {}); return; }
      e.preventDefault();
      tab.log.push(promptStr() + input.value + '^C');
      input.value = ''; draw(); persistTermTabs(P, winIdOfEl(el));
      return;
    }
    if (e.ctrlKey && e.shiftKey && (e.key === 't' || e.key === 'T')) { e.preventDefault(); el.querySelector('#wtNew').click(); return; }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (termHist.length) {
        termHistIdx = termHistIdx < 0 ? termHist.length - 1 : Math.max(0, termHistIdx - 1);
        input.value = termHist[termHistIdx];
        setTimeout(() => input.setSelectionRange(input.value.length, input.value.length), 0);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (termHistIdx >= 0) {
        termHistIdx++;
        if (termHistIdx >= termHist.length) { termHistIdx = -1; input.value = ''; }
        else input.value = termHist[termHistIdx];
      }
      return;
    }
    if (e.key !== 'Enter') { if (e.key.length === 1) audio.keyTap(); return; }
    const cmd = input.value.trim(); input.value = '';
    tab.log.push(promptStr() + cmd);
    if (cmd) {
      psRunPipeline(cmd, { push: (...l) => tab.log.push(...l), clear: () => { tab.log = []; } }, sess);   // ADR-54
      if (termHist[termHist.length - 1] !== cmd) termHist.push(cmd);
    }
    termHistIdx = -1;
    tab.log.push('');
    draw();
    persistTermTabs(P, winIdOfEl(el));
  };
}

// ---------------- File Explorer ----------------
// ---------------- WIN11 CONTEXT MENU + CLIPBOARD (state-driven) ----------------
let clipboard = null;            // { files:[], cut: bool, fromDir }
let renaming = null;             // tên file đang rename inline

// ═══ ADR-19: CLIPBOARD SERVICE — clipHistory là source of truth duy nhất ═══
// [{id, kind:'text'|'files', label, data, t, pinned}] cap 25; dedupe CONSECUTIVE-only;
// eviction bỏ qua pinned; persist 'clipHistory2' (files = metadata, không dead-item);
// clipPush giữ SIGNATURE — mọi call-site (Notepad/Explorer/Edge/Calculator) không đổi.
let clipHistory = [];
let clipSeq = 1;
let _clipHydrated = false;
const CLIP_CAP = 25;
function clipHydrate() {
  if (_clipHydrated) return; _clipHydrated = true;
  const v2 = uiGet('clipHistory2', null);
  if (v2) { clipHistory = v2; return; }
  // migration từ format cũ 'clipHistory' [{kind,label,data,t}] → thêm id/pinned
  const old = uiGet('clipHistory', null) || [];
  clipHistory = old.filter(x => x.kind === 'text' || x.label).map(x => ({
    id: 'cl' + (clipSeq++), kind: x.kind, label: x.label,
    data: x.kind === 'text' ? x.data : null, t: x.t || Date.now(), pinned: false }));
  if (clipHistory.length) clipPersist();
}
function clipPersist() {
  uiSet('clipHistory2', clipHistory.map(x => ({
    ...x,
    // files: chỉ metadata {name,type} — nội dung lấy lại từ fs khi paste
    data: x.kind === 'text' ? x.data : (x.data ? x.data.map(f => ({ name: f.name, type: f.type })) : null),
  })));
}
// ═══ cửa DUY NHẤT ghi vào history ═══
function clipPush(kind, label, data) {
  clipHydrate();
  const head = clipHistory[0];
  if (head && head.kind === kind && head.label === label) {   // dedupe LIÊN TIẾP (Windows)
    head.t = Date.now();
    clipPersist();
    if (clipHistEl) renderClipFlyout();
    return;
  }
  clipHistory.unshift({ id: 'cl' + Date.now() + '_' + (clipSeq++), kind, label, data, t: Date.now(), pinned: false });
  // eviction: bỏ item UNPINNED cuối cùng (pinned không bị đẩy — Windows)
  while (clipHistory.length > CLIP_CAP) {
    const idx = clipHistory.map(x => x.pinned).lastIndexOf(false);
    if (idx < 0) { clipHistory.pop(); break; }   // toàn pinned (không thể xảy ra với cap 25 hợp lý)
    clipHistory.splice(idx, 1);
  }
  clipPersist();
  if (clipHistEl) renderClipFlyout();
}
function setClipboard(files, cut, fromDir) {
  clipboard = { files, cut, fromDir };
  if (!cut) clipPush('files', files.map(f => f.name).join(', '), files.map(f => structuredClone(f)));
}
let clipHistEl = null;
let clipFocusTarget = null;      // textarea/input đang focus khi mở Win+V (paste thẳng)
function closeClipHistory() {
  if (clipHistEl) { clipHistEl.classList.remove('open'); const x = clipHistEl; clipHistEl = null; setTimeout(() => x.remove(), 140); }
}
function renderClipFlyout() {
  if (!clipHistEl) return;
  clipHydrate();
  // pinned trước, giữ thứ tự thời gian trong mỗi nhóm (Windows)
  const items = [...clipHistory.filter(x => x.pinned), ...clipHistory.filter(x => !x.pinned)];
  const relT = t => clockRelative(t, 'clip');   // ADR-30
  clipHistEl.innerHTML = `
    <div class="clip-head"><span>Clipboard</span>
      ${clipHistory.some(x => !x.pinned) ? '<button class="clip-clear" id="clipClearAll">Clear all</button>' : ''}</div>
    ${items.length ? items.map(x => `
      <div class="clip-item ${x.pinned ? 'pinned' : ''}" data-ci="${x.id}">
        <div class="clip-main">
          <span class="clip-txt">${esc(x.label).slice(0, 160)}</span>
          <span class="clip-time">${x.kind === 'files' ? fi('copy', 10) + ' ' : ''}${relT(x.t)}</span>
        </div>
        <div class="clip-btns">
          <button class="clip-b" data-cpin="${x.id}" title="${x.pinned ? 'Unpin' : 'Pin'}">${fi('pin', 12)}</button>
          <button class="clip-b" data-cdel="${x.id}" title="Delete">${fi('delete', 12)}</button>
        </div>
      </div>`).join('')
    : '<div class="clip-empty">Nothing here yet. Copy something to see it in your clipboard history.</div>'}`;
  // ═══ PASTE ROUTING: click item → clipboard + recency + paste thẳng vào caret nếu có target ═══
  clipHistEl.querySelectorAll('.clip-item').forEach(it => it.onclick = e => {
    if (e.target.closest('.clip-b')) return;
    const h = clipHistory.find(x => x.id === it.dataset.ci);
    if (!h) return;
    audio.click();
    // recency: item được paste đưa lên ĐẦU (Windows)
    clipHistory = [h, ...clipHistory.filter(x => x.id !== h.id)];
    h.t = Date.now();
    clipPersist();
    if (h.kind === 'files') {
      // re-materialize từ fs nếu data chỉ là metadata (sau reload)
      const files = (h.data || []).map(f0 => {
        if (f0.content !== undefined || f0.children !== undefined) return structuredClone(f0);
        for (const root of ['Documents', 'Downloads', 'Desktop', 'Pictures', 'Music', 'Videos', 'OneDrive', 'D:']) {
          const hit = fsList(store.get().fs, root).find(x => x.name === f0.name);
          if (hit) return structuredClone(hit);
        }
        return null;
      }).filter(Boolean);
      if (files.length) { clipboard = { files, cut: false, fromDir: 'Documents' }; refreshFilesWin(); }
    } else {
      navigator.clipboard?.writeText(h.data).catch(() => {});
      // Win+V paste thẳng vào ô đang focus (Windows behavior)
      const ta = clipFocusTarget;
      if (ta && ta.isConnected && (ta instanceof HTMLTextAreaElement || ta instanceof HTMLInputElement) && !ta.readOnly && !ta.disabled) {
        ta.focus();
        ta.setRangeText(h.data, ta.selectionStart ?? ta.value.length, ta.selectionEnd ?? ta.value.length, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    closeClipHistory();
  });
  clipHistEl.querySelectorAll('[data-cpin]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    const h = clipHistory.find(x => x.id === b.dataset.cpin);
    if (h) { h.pinned = !h.pinned; clipPersist(); renderClipFlyout(); }
  });
  clipHistEl.querySelectorAll('[data-cdel]').forEach(b => b.onclick = e => {
    e.stopPropagation(); audio.click();
    clipHistory = clipHistory.filter(x => x.id !== b.dataset.cdel);
    clipPersist(); renderClipFlyout();
  });
  const ca = clipHistEl.querySelector('#clipClearAll');
  if (ca) ca.onclick = e => {
    e.stopPropagation(); audio.click();
    clipHistory = clipHistory.filter(x => x.pinned);   // Clear all GIỮ pinned (Windows)
    clipPersist(); renderClipFlyout();
  };
}
function toggleClipHistory() {
  if (clipHistEl) { closeClipHistory(); return; }
  closeCtxMenu();
  clipHydrate();
  clipFocusTarget = document.activeElement;   // nhớ ô đang focus để paste thẳng
  const fly = document.createElement('div');
  fly.className = 'clip-flyout';
  document.getElementById('screenEl').appendChild(fly);
  fly.style.right = '12px'; fly.style.bottom = '56px';
  clipHistEl = fly;
  renderClipFlyout();
  requestAnimationFrame(() => fly.classList.add('open'));
}
