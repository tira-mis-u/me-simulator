# ADR-57 — Rearchitecture Proposal: Multi-Instance Window Manager (resolves DEP-1)

**Status:** PROPOSED — awaiting decision. **No implementation performed.**
**Supersedes (if accepted):** ADR-3 (partial), ADR-25 (partial), ADR-26 (partial).
**Unchanged:** ADR-9, ADR-31, ADR-19, ADR-20, ADR-21, ADR-22, and all app ADRs.

---

## 0. Why this proposal exists

DEP-1 has been deferred since ADR-3 and re-confirmed as blocked by ADR-25, ADR-26, ADR-34,
ADR-48 and ADR-55. It is the highest Impact Score item remaining, but it cannot be done
additively: it changes the **identity model** that four frozen ADRs are built on.

Measured symptom (the user-visible bug DEP-1 names):

```
openEntry(fileA) → npOpenExternalNow → notepadFile = A; launch('notepad')
openEntry(fileB) → npOpenExternalNow → notepadFile = B; launch('notepad')
                                       → windows.get('notepad') EXISTS → restoreWin()
Result: ONE Notepad window showing file B. File A is silently lost.
```

Selecting N files on the desktop and pressing Enter opens exactly one of them.

---

## A. CURRENT MODEL — why `Map<appId, rec>` cannot hold two windows

### A.1 The identity collapse

```js
const windows = new Map();      // appId -> { el, minimized, maximized, _minT, _closing, ... }
```

`appId` serves **four distinct roles at once**. Multi-instance requires them to separate:

| Role | Today | Consequence |
|---|---|---|
| Application identity ("what program is this") | `appId` | correct, must stay |
| Window identity ("which window") | `appId` | **collapse** — only one window per app |
| Process identity ("which PID") | `appId` (`procTable` key) | two windows would share one PID |
| Session identity ("where was it placed") | `appId` (`winpos:<appId>`) | two windows share one geometry |

### A.2 Measured blast radius

| Coupling | Count | Evidence |
|---|---|---|
| `windows.*` call sites | **72** | `get(46) set(1) has(7) delete(2) keys(5) entries(3) forEach(5) size(3)` |
| `focusedWinId` (holds an appId) | 25 | focus, z-order, Alt+Tab, Win+Arrow, Alt+F4, Alt+Space |
| Hardcoded `windows.get('<app>')` | **16** | `photos(4) files(3) code(2) edge(2) notepad(2) taskmgr(2) terminal(1)` |
| Window enumerations (surfaces) | 16 | taskbar, Alt+Tab, Task View, snap assist, show-desktop, Win+M, vdesk sync, Task Manager |
| `launch(id)` call sites | 35 | every entry point assumes "launch = focus if present" |
| `APPS[...]` registry reads | 33 | ADR-9 — resolve by appId, **stays correct** |

### A.3 The deeper blocker: module-level singleton app state

Even with `Map<instanceId>`, **21 module-level variables** mean two windows of the same app
would share one buffer. This is the part usually underestimated:

```
Explorer   filesDir, filesSel, filesSelSet, navBack, navFwd, expTabs, expTabActive
Notepad    notepadFile, npBuf, npView, npFind
Edge       edgeSession, edgeURL, edgePage
Terminal   termTabs, termActive
VS Code    ideTabs, ideOpen
Photos     phView, phCur, phRot
Calculator calcHist, calcMode          (arguably per-app, not per-window — see B.5)
Settings   settingsPage
```

`renderAppBody(id, body)` dispatches on `appId` and every renderer reads these globals.

### A.4 Persistence coupling

- `winpos:<appId>` — ADR-26, the **only** window-geometry key. ADR-26 explicitly rejected
  re-keying: *"phá persist cũ của user, migration phức tạp không tăng fidelity"*.
- Per-app session keys (`npSession`, `edgeState2`, `termTabs2`, `phState`, `expTabs`, …) are
  **per-app singletons** by design.
- `deskIconPos`, `tbPinned`, `startPinned` are appId-keyed and **must remain** appId-keyed.

---

## B. TARGET MODEL — four separated identities

### B.1 Identity types

| Identity | Key | Lifetime | Example |
|---|---|---|---|
| **App** | `appId` (string) | static, from ADR-9 registry | `'notepad'` |
| **Instance/Window** | `winId` (string) | creation → close | `'notepad#3'` |
| **Process** | `pid` (number) | spawn → exit, 1:1 with winId | `4783` |
| **Session** | `winpos:<appId>` (default) + `winpos:<appId>#<n>` (per-instance) | persisted | see C |

**Rule:** `winId = appId + '#' + seq`. The appId remains **recoverable by prefix**, which is
what keeps ADR-9 (33 sites) and all appId-keyed persistence working untouched.

### B.2 Core data structures

```js
const windows   = new Map();   // winId -> { appId, el, minimized, maximized, _minT, _closing, ... }
const winsByApp = new Map();   // appId -> Set<winId>        (derived index, for grouping)
let   focusedWinId = null;     // now holds a winId
```

`winsByApp` is a **derived index**, not a second source of truth — rebuilt only in
`launch`/`closeWin`, the two existing creation/destruction gates.

### B.3 Lifecycle ownership (unchanged gates, new keys)

| Gate | Today | Target |
|---|---|---|
| Create | `launch(appId)` | `launch(appId, {newInstance})` → `winId` |
| Destroy | `closeWin(appId)` | `closeWin(winId)` |
| Destroy all | `destroyAllWindows()` | unchanged, iterates winIds |
| Focus | `focusWin(appId)` | `focusWin(winId)` |
| Process | `procSpawn/procExit(appId)` | `procSpawn/procExit(winId)` |

**The number of gates does not change.** This is what makes the migration tractable: ADR-25's
"one spawn gate, two destroy gates" invariant is preserved verbatim, only the key changes.

### B.4 `launch()` semantics (the behavioural decision)

Windows' actual rule, which we adopt:

- `launch(appId)` from taskbar/Start/desktop icon → **activate existing** instance (MRU-newest).
- `launch(appId, {newInstance:true})` → always create. Triggered by: Shift+click taskbar,
  middle-click taskbar, "New window" jump-list verb, and **opening a file when the current
  instance is busy with a different file**.
- Apps opt in via registry: `APPS[id].multiInstance = true`. Single-instance apps
  (Task Manager, Settings — matching Windows) keep today's exact behaviour.

This makes the change **opt-in per app**, so blast radius is controlled by data, not by code.

### B.5 Per-instance vs per-app state

Not all state should become per-instance. Classification:

| Class | Examples | Target |
|---|---|---|
| **Per-instance** (document state) | `notepadFile`, `npBuf`, `filesDir`, `expTabs`, `ideTabs`, `phCur`, `termTabs`, `edgeSession` | move into `rec.state` |
| **Per-app** (user preference) | `npView` (zoom/wrap), `calcMode`, `calcHist`, `filesView`, `expShowHidden`, `edgeSettings` | stay global — Windows shares these across windows too |
| **Shell-global** | `tbPinned`, `deskIconPos`, personalization, theme | unchanged |

**Mechanism:** `rec.state` object per window; `renderAppBody(winId, body)` binds the renderer
to that instance's state. This is the largest single piece of work (~21 variables, 7 apps).

### B.6 Subsystem behaviour after the change

| Subsystem | Change |
|---|---|
| Taskbar (ADR-3) | Group by appId via `winsByApp`; N>1 → stacked indicator + click opens thumbnail list |
| Alt+Tab / Task View | Enumerate winIds (already enumerates — just a different key) |
| Virtual Desktop (ADR-34) | `winDesk: Map<winId, deskIdx>` — mechanical rename, model unchanged |
| Snap/Session (ADR-26) | Per-instance geometry, see C |
| Task Manager (ADR-11/25) | Shows N rows for N instances — **more correct than today** |
| Input (ADR-31) | `focusOwner.id` becomes a winId — the contract ("window scope owns keys") is unchanged |
| Drag&Drop (ADR-55) | `accept` gate already registry-driven; drop targets bind winId |

---

## C. MIGRATION STRATEGY — persisted data must survive

### C.1 The `winpos:` problem

ADR-26 rejected re-keying because it breaks existing user data. The proposal **honours that
rejection** with a compatibility layer rather than overturning it:

```
Read  wsGet(winId):
        1. try 'winpos:' + winId           (e.g. 'winpos:notepad#2')  — new, per-instance
        2. fall back to 'winpos:' + appId  (e.g. 'winpos:notepad')    — legacy, still valid
        3. fall back to cascade default

Write wsSave(winId):
        - instance #1 of an app  → writes BOTH 'winpos:notepad' (legacy) and 'winpos:notepad#1'
        - instance #2..N         → writes only 'winpos:notepad#N'
```

**Consequences:**
- Old profiles open exactly where the user left them (legacy key is read).
- A user who downgrades still has a valid `winpos:<appId>` (instance #1 keeps writing it).
- No migration script, no data rewrite, no destructive step. ADR-26's model
  `{left,top,width,height,maximized}` is untouched.

### C.2 Per-app session keys

`npSession`, `edgeState2`, `termTabs2`, `phState`, `expTabs` currently persist the singleton.
Target: **instance #1 continues to own the legacy key** (so reload/hot-exit behaves exactly as
today), instances #2..N are **session-only** and not persisted. This matches ADR-26's frozen
semantics ("reload = reboot; apps do not auto-restore") and avoids inventing a session model
Windows itself does not have here.

### C.3 Compatibility layer

A single helper keeps the 16 hardcoded `windows.get('<app>')` sites working during migration:

```js
function winOfApp(appId) {            // returns the MRU-newest instance, or null
  const set = winsByApp.get(appId);
  return set ? mruOrder.find(w => set.has(w)) ?? [...set][0] : null;
}
```

Phase 1 rewrites those 16 sites to `windows.get(winOfApp('files'))`. They keep working for
single-instance apps and become "the active instance" for multi-instance apps — semantically
correct in both cases.

---

## D. FROZEN ADR IMPACT

### D.1 Superseded (partially — the identity clause only)

| ADR | Clause superseded | Clause retained |
|---|---|---|
| **ADR-3** Window Manager | `windows: Map<appId>`; "one app = one window" | taskbar = `pinned ∪ running`; click state machine; `minimizeWin`/`focusTopWindow` as single paths; running app always has an icon |
| **ADR-25** Process Lifecycle | `procTable` keyed by appId | one spawn gate / two destroy gates; new PID per spawn; no lazy cleanup; bg procs stable |
| **ADR-26** Window Session | "one geometry per app"; the rejection of per-instance keys | `wsSave` as single write gate; `{left,top,width,height,maximized}` model; **`winpos:<appId>` remains valid and still written** |

### D.2 Explicitly NOT superseded

| ADR | Why it survives untouched |
|---|---|
| **ADR-9** App Registry | Resolution is by `appId`, recoverable from `winId` by prefix. All 33 sites unchanged. |
| **ADR-31** Input Service | Contract is "the focused *window* owns the keyboard". Only the id's shape changes; scope priority, capture, system-pierce all unchanged. |
| **ADR-19/20/21/22** Clipboard, Recycle Bin, Associations, Search | No window identity dependency. |
| **ADR-34** Virtual Desktop | Designed additively over a side table; `Map<winId>` is a rename. |
| **ADR-55** Drag & Drop | Registry-driven accept gate; binds whatever id the window has. |
| All app ADRs (8, 13-18, 49-53) | Behaviour unchanged; only *where their state lives* changes (B.5). |

### D.3 Risk register

| Risk | Severity | Mitigation |
|---|---|---|
| 21 globals → per-instance state is the real cost, not the 72 call sites | **High** | Phase 4 per app, one app at a time, each with its own verify run |
| Silent regression in the 16 hardcoded `windows.get('app')` | High | Phase 1 compatibility helper + existing suites |
| Taskbar grouping UX regressions | Medium | ADR-3 click state machine retained verbatim; add grouping on top |
| Persist corruption for existing users | Medium | C.1 dual-write; no rewrite, no deletion |
| Suites assume one window per app | Medium | Run WM/vdesk/tabs suites at every phase boundary |

---

## E. IMPLEMENTATION PHASES — each ends in a shippable state

**Principle:** every phase leaves the system fully functional and verifiable. Multi-instance
is switched on **last**, and per app.

| Phase | Work | End state | Verify |
|---|---|---|---|
| **0** | Freeze this proposal; snapshot suites as the regression baseline | No code change | — |
| **1** | Introduce `winId` as an **alias**: `winId === appId` for every window. Add `winsByApp`, `winOfApp()`. Rewrite the 16 hardcoded lookups. `launch/closeWin/focusWin` accept a winId. | **Behaviour identical.** Multi-instance impossible but the plumbing exists. | WM 31/31, vdesk 56/56, input 121/121, tabs 30/30 |
| **2** | `procTable` and `winDesk` keyed by winId (mechanical). `focusedWinId`, `mruOrder`, `altTabList`, `_showDeskStash` hold winIds. | Identical behaviour; process identity now per window. | WM, Task Manager, vdesk |
| **3** | `wsSave/wsGet` dual-key with legacy fallback (C.1). | Identical geometry behaviour; old profiles verified to still restore. | session suite + a legacy-profile test |
| **4** | Per-app state relocation into `rec.state`, **one app per step**, ordered by isolation: Calculator (least state) → Photos → Notepad → Terminal → VS Code → Edge → Explorer (most). | After each step that app is instance-safe; others unchanged. | That app's suite + WM |
| **5** | Turn on `multiInstance: true` per app in the registry, starting with **Notepad** (the DEP-1 symptom). Add `{newInstance}` triggers: Shift/middle-click taskbar, "New window", multi-file open. | DEP-1 resolved for enabled apps. | New multi-instance suite + full regression |
| **6** | Taskbar grouping UI (stacked indicator, hover list of instances). | Windows-parity grouping. | Taskbar suite |
| **7** | Full production validation (regression · stress · chaos · fault · cross-subsystem). | Freeze ADR-57 as implemented. | All suites |

**Estimated shape:** Phases 1–3 are mechanical and low-risk (~72 + 25 call sites, no behaviour
change). Phase 4 is the real engineering (21 variables across 7 apps). Phase 5 is small but is
where user-visible value finally lands.

**Abort criteria:** if Phase 4 for a given app cannot preserve its frozen suite at 100%, that
app stays single-instance (`multiInstance: false`) and the system still ships — multi-instance
is per-app opt-in precisely so a partial rollout is a valid end state.

---

## F. Decision requested

1. **Accept** — proceed from Phase 1, superseding ADR-3/25/26 identity clauses as scoped in D.1.
2. **Accept, reduced scope** — Phases 1–3 + Phase 5 for **Notepad only** (resolves the literal
   DEP-1 symptom with the least state relocation; Explorer/Edge stay single-instance).
3. **Reject** — keep single-instance permanently; close DEP-1 as an accepted architectural
   limit and record it in the roadmap as WONTFIX.

**Recommendation: option 2.** It resolves the measured DEP-1 symptom (opening N files loses
N-1 of them) at roughly a third of the risk, and leaves Phases 4/6 available later per app.
Notepad has 4 state variables versus Explorer's 7 plus the tab model from ADR-40/47.
