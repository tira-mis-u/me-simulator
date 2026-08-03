// ============================================================
// STATE PERSISTENCE & CAUSAL RULES — IndexedDB & Listeners
// ============================================================
import { initialState } from './state-default.js';
  // no electricity → PC cannot be in any powered state (hard cut)
  if (!d.powered.pc && s.pc.power !== 'OFF') {
    s.pc.power = 'OFF';
    notify(s, '⚡', 'Mất điện', 'PC bị ngắt nguồn đột ngột.');
  }
  if (s.pc.power !== 'ON' && s.pc.sleeping) s.pc.sleeping = false;   // ADR-29: sleep chỉ tồn tại khi ON
  // phone reflects network changes with a notification
  const now = derive(s);
  if (prev.phoneOnline !== now.phoneOnline) {
    notify(s, '📶', 'Wi-Fi',
      now.phoneOnline ? 'Đã kết nối "StudyRoom-5G".' : 'Mất kết nối Wi-Fi.');
  }
  if (prev.pcOnline !== now.pcOnline && now.pcOn) {
    notify(s, '🖥', 'PC',
      now.pcOnline ? `PC đã có Internet (${s.ethernet.plugged ? 'Ethernet' : 'Wi-Fi'}).` : 'PC mất Internet.');
  }
  prev = now;
}

// derived state is cached and only recomputed after a mutation —
// tick() reads it every frame; without the cache that was a small
// per-frame GC allocation hotspot.
let derivedCache = null;

// ---------- PERSISTENT STORAGE (IndexedDB) ----------
// Lưu filesystem + desktop state; reload trang giữ nguyên.
const DB_NAME = 'studyroom', DB_STORE = 'kv';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(DB_STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function idbGet(key) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => {
      const t = db.transaction(DB_STORE).objectStore(DB_STORE).get(key);
      t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error);
    });
  } catch { return undefined; }
}
export async function idbSet(key, val) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => {
      const t = db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).put(val, key);
      t.onsuccess = () => res(); t.onerror = () => rej(t.error);
    });
  } catch { /* private mode etc. — bỏ qua */ }
}
let saveTimer = null;
function schedulePersist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => idbSet('fs', JSON.parse(JSON.stringify(state.fs))), 400);
}

// ---------- UI STATE PERSISTENCE (P10: Windows như một OS thật) ----------
// key-value phụ cho shell: vị trí cửa sổ, terminal history, VS Code
// workspace, thư mục Explorer đang mở, settings… Reload trang giữ nguyên.
let uiState = {};
let uiSaveTimer = null;
// AUDIT-FIX (fault injection): uiGet CHỈ rơi về default khi key === undefined, nên
// một giá trị null đã lưu (crash giữa lúc ghi, profile hỏng, downgrade) sẽ đi thẳng
// vào call-site và làm nổ `x.foo`/`x.map`/`x[id]`. Đo được: deskIconPos/settingsToggles
// = null → renderShell + open() ném → desktop KHÔNG mở lại được ở MỌI lần reload
// (brick vĩnh viễn). null không bao giờ là giá trị hợp lệ của ui state ⇒ coi như
// "chưa có" và dùng default. Không đổi ngữ nghĩa của bất kỳ giá trị hợp lệ nào.
export function uiGet(key, def) {
  const v = uiState[key];
  return (v === undefined || v === null) ? def : v;
}
// AUDIT-FIX (chaos): MẤT TOÀN BỘ CÀI ĐẶT NGƯỜI DÙNG do ghi đè trước khi nạp xong.
// loadPersisted() là async và được gọi ở CUỐI app.js, trong khi hydrate cấp module
// (vd. audioHydrateState) chạy NGAY lúc import và gọi uiSet('audioState', …).
// Timer 400ms của uiSet nổ trước khi IndexedDB trả dữ liệu ⇒ ghi đè blob đầy đủ
// bằng uiState CHỈ CÓ 1 KEY. Đo được: 9 key persist bị xoá sạch; user unpin
// Calculator + đổi icon size → sau 2 lần reload bình thường, cài đặt tự quay lại
// mặc định. Sửa: (1) hoãn mọi lần flush cho tới khi load xong; (2) load MERGE
// (giá trị đã ghi trước khi load thắng — chúng mới hơn), không thay nguyên object.
let uiLoaded = false;
let uiDirtyBeforeLoad = false;
const uiPreLoadWrites = new Set();      // key được ghi TRƯỚC khi load xong
function uiFlush() {
  if (!uiLoaded) { uiDirtyBeforeLoad = true; return; }   // chưa nạp xong → chưa ghi
  idbSet('ui', JSON.parse(JSON.stringify(uiState)));
}
export function uiSet(key, val) {
  uiState[key] = val;
  if (!uiLoaded) uiPreLoadWrites.add(key);
  clearTimeout(uiSaveTimer);
  uiSaveTimer = setTimeout(uiFlush, 400);
}

// nạp lại fs + ui đã lưu (gọi sớm từ app; merge async)
export async function loadPersisted() {
  const [fs, u] = await Promise.all([idbGet('fs'), idbGet('ui')]);
  if (u && typeof u === 'object') {
    // MERGE: dữ liệu đã lưu làm nền, giá trị ghi trong lúc đang nạp được giữ lại
    const pending = {};
    for (const k of uiPreLoadWrites) pending[k] = uiState[k];
    uiState = { ...u, ...pending };
  }
  uiPreLoadWrites.clear();
  uiLoaded = true;
  if (fs && fs.Documents) {
    state.fs = fsMigrate(fs).fs;    // tự nâng cấp format phẳng cũ → cây
    derivedCache = null;
  }
  if (uiDirtyBeforeLoad) { uiDirtyBeforeLoad = false; uiFlush(); }   // ghi lại phần đã hoãn
  notifySubs();
}

export const store = {
  get:     () => state,
  derived: () => (derivedCache ??= derive(state)),
  set(mutator) {
    mutator(state);
    applyRules(state);
    derivedCache = null;
    schedulePersist();          // fs tự lưu IndexedDB (debounce 400ms)
    notifySubs();
  },
  subscribe(f) { subs.add(f); return () => subs.delete(f); },
  reset() {
    state = initialState();
    prev = derive(state);
    derivedCache = null;
    notifySubs();
  },
};
