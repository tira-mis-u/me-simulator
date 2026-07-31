# ADR-57 — Migration Feasibility Analysis (DESIGN ONLY)

**Companion to** `ADR-57-REARCHITECTURE-PROPOSAL.md`. **No implementation code written.**
**Purpose:** prove ADR-57 can be executed incrementally without ever leaving the simulator broken.

All counts below are **measured**, not estimated:

```
src/ui/desktop.js 11,092 lines · index.html 1,398 · state.js 384 · app.js 2,171
windows.*  72   focusedWinId 25   hardcoded windows.get('<app>') 16
procTable 9 · winDesk 13 · vdeskOnCur 13 · mruOrder 7 · altTabList 6 · _showDeskStash 3
wsSave 12 · wsGet 3 · wsApply 2 · winpos: 4
renderAppBody call sites 38 · APPS[id]-from-window lookups 27 · data-l consumers 10
existing suites: 45
```

---

## PART 1 — PHASE PLAN

Splitting rule applied: **any phase that could not build, pass all existing suites, ship
independently and roll back independently was split further.** This produced **11 phases**
(the proposal's 7 with Phases 1, 4 and 5 subdivided).

---

### Phase 1 — `winId` alias + derived index

1. **Goal.** Introduce window identity as a *concept* with zero behaviour change.
2. **Start.** `windows: Map<appId, rec>`; `rec` has no self-knowledge of its app.
3. **End.** `windows: Map<winId, rec>` where **`winId === appId` always**; `rec.appId` added;
   `winsByApp: Map<appId, Set<winId>>` maintained in `launch`/`closeWin`.
4. **Temporary contract.** `winId === appId` is an *invariant of this phase*. Any code may still
   assume `APPS[winId]` resolves.
5. **Compatibility layer.** `winOfApp(appId) → winId|null` (MRU-newest); `appOfWin(winId) → appId`
   (returns `rec.appId`, falls back to prefix-strip). Both are pure lookups.
6. **Rollback.** Revert one commit. No persisted data written in a new shape.
7. **User-visible behaviour.** **None.** Byte-identical UI.
8. **Risk.** LOW.
9. **Files touched.** 1 (`desktop.js`).
10. **Call sites changed.** ~20 (add `appId` at `windows.set`, index maintenance in 2 destroy
    gates, plus `winsByApp` reads). The other 52 `windows.*` sites are untouched because the key
    is unchanged.
11. **Verification.** `verify-audit-fixes` (WM lifecycle 31) · `verify-vdesk` 56 · `verify-input`
    121 · `verify-exptabs` 30 · `stress-lifecycle`.

---

### Phase 2 — Hardcoded lookups → `winOfApp()`

1. **Goal.** Remove the 16 sites that hardcode an app's window.
2. **Start.** `windows.get('notepad')` etc. (16 sites: photos 4, files 3, code 2, edge 2,
   notepad 2, taskmgr 2, terminal 1).
3. **End.** `windows.get(winOfApp('notepad'))` — "the active instance of this app".
4. **Temporary contract.** Still `winId === appId`, so `winOfApp` is an identity function.
5. **Compatibility layer.** Reuses Phase 1's `winOfApp`. No new layer.
6. **Rollback.** Revert one commit; each site is a mechanical one-line change.
7. **User-visible behaviour.** **None.**
8. **Risk.** LOW (semantics identical while single-instance).
9. **Files touched.** 1.
10. **Call sites changed.** **16.**
11. **Verification.** Per-app suites for the 7 apps touched: `verify-photoedit`,
    `verify-photocrop`, `verify-npkeys`, `verify-npguard`, `verify-exptabs`, `verify-pipeline`,
    `verify-printers`, `verify-inprivate`, `verify-appkeys`.

---

### Phase 3 — Process identity keyed by winId

1. **Goal.** One PID per **window**, not per app.
2. **Start.** `procSpawn(appId)` / `procExit(appId)`; `procTable: Map<appId,…>`;
   `tmMetrics` keyed by appId.
3. **End.** Same functions keyed by winId. Task Manager renders `appOfWin(winId)` for
   name/icon and shows one row per window.
4. **Temporary contract.** `winId === appId` ⇒ PIDs and TM rows are unchanged in practice.
5. **Compatibility layer.** `tmProcessList()` keeps its **name, signature and result shape**
   (ADR-25's frozen clause) — only its internal key changes.
6. **Rollback.** Revert one commit; `procTable` is session-only, never persisted.
7. **User-visible behaviour.** **None** while single-instance.
8. **Risk.** LOW-MEDIUM (Task Manager is a live reader on a 1 s tick).
9. **Files touched.** 1.
10. **Call sites changed.** ~15 (`procTable` 9, `procSpawn/Exit` 6, `tmPid` 3, `tmMetrics` 10
    — overlapping).
11. **Verification.** `verify-audit-fixes` · Task-Manager assertions inside
    `verify-appkeys`/`xaudit-identity` · `stress-lifecycle` (PID churn).

---

### Phase 4 — Shell collections keyed by winId

1. **Goal.** Focus, MRU, Alt+Tab, virtual desktop and show-desktop hold winIds.
2. **Start.** `focusedWinId`, `mruOrder[]`, `altTabList[]`, `_showDeskStash[]`,
   `winDesk: Map<appId,idx>` all hold appIds.
3. **End.** All hold winIds. `vdeskOf/vdeskOnCur` take winIds.
4. **Temporary contract.** `winId === appId` keeps every comparison valid.
5. **Compatibility layer.** **None required** — these are all session-only in-memory
   collections (measured: `uiSet('focusedWin'|'openWins'|'winList')` = **0** occurrences).
6. **Rollback.** Revert one commit.
7. **User-visible behaviour.** **None.**
8. **Risk.** MEDIUM — touches ADR-31 focus and ADR-34 vdesk simultaneously.
9. **Files touched.** 1.
10. **Call sites changed.** ~60 (`focusedWinId` 25, `winDesk` 13, `vdeskOnCur` 13, `mruOrder` 7,
    `altTabList` 6, `_showDeskStash` 3 — some overlap).
11. **Verification.** `verify-input` 121 · `regress-adr31` 40 · `verify-vdesk` 56 ·
    `verify-winz` · `verify-snapnav` · `verify-deskkeys`.

---

### Phase 5 — Session persistence dual-key

1. **Goal.** Per-instance geometry **without breaking existing profiles**.
2. **Start.** `wsSave(appId)` writes `winpos:<appId>`; `wsGet(appId)` reads it.
3. **End.** `wsSave(winId)`: instance #1 writes **both** `winpos:<appId>` and
   `winpos:<appId>#1`; instances #2+ write only `winpos:<appId>#N`.
   `wsGet(winId)`: try `winpos:<appId>#N` → fall back to `winpos:<appId>` → cascade default.
4. **Temporary contract.** `winpos:<appId>` remains **authoritative for instance #1 forever**
   (not a transitional key) — this is what makes downgrade safe permanently.
5. **Compatibility layer.** The read-fallback chain above; **no migration script, no rewrite,
   no deletion** of user data. Honours ADR-26's original rejection reasoning.
6. **Rollback.** Revert one commit. Old build reads `winpos:<appId>`, which instance #1 has
   kept current. **Zero data loss on downgrade.**
7. **User-visible behaviour.** **None** while single-instance.
8. **Risk.** MEDIUM — persistence is the only phase that writes new keys.
9. **Files touched.** 1.
10. **Call sites changed.** ~17 (`wsSave` 12, `wsGet` 3, `wsApply` 2).
11. **Verification.** `verify-persist-race` 20 · `verify-vdesk` (persist section) ·
    **new**: legacy-profile test (seed only `winpos:notepad`, assert restore) ·
    `fault-corrupt-state`.

> **Phases 1–5 are collectively a no-op release.** The system is fully multi-instance-*capable*
> internally while remaining single-instance in behaviour. This is the safest possible
> intermediate state and can ship as one or five releases.

---

### Phase 6 — Per-instance state container (mechanism only)

1. **Goal.** Provide the *place* instance state will live, before moving anything into it.
2. **Start.** `renderAppBody(appId, body)`; renderers read module globals.
3. **End.** `rec.state = {}` exists on every window; `renderAppBody(winId, body)` resolves
   `rec` and passes it. **No variable moved yet.**
4. **Temporary contract.** Renderers still read globals; `rec.state` is empty and unused.
5. **Compatibility layer.** `renderAppBody` accepts **either** a winId or an appId
   (`windows.has(x) ? x : winOfApp(x)`) so all 38 call sites keep working unmodified.
6. **Rollback.** Revert one commit.
7. **User-visible behaviour.** **None.**
8. **Risk.** LOW.
9. **Files touched.** 1.
10. **Call sites changed.** ~5 (the dispatcher itself; the 38 callers are covered by the
    dual-accept shim).
11. **Verification.** `verify-appkeys` 17 (all renderers) · smoke of each app.

---

### Phase 7a-7g — Per-app state relocation (ONE APP PER PHASE)

Ordered by **measured usage count** = ascending risk. Each is an independent, releasable phase.

| Phase | App | Variables (measured uses) | Total uses | Risk | Suites |
|---|---|---|---|---|---|
| 7a | **Calculator** | `calcMode` 5, `calcHist` 10 | 15 | LOW | `verify-calcmodes` 36, `verify-calckeys` 16 |
| 7b | **Settings** | `settingsPage` 15 | 15 | LOW | `verify-printers` 33 |
| 7c | **Photos** | `phView` 10, `phRot` 13, `phCur` 36 | 59 | MEDIUM | `verify-photoedit` 21, `verify-photocrop` 22 |
| 7d | **Notepad** | `npView` 8, `npBuf` 16, `notepadFile` 24, `npFind` 32 | 80 | MEDIUM | `verify-npkeys` 23, `verify-npguard` 25, `verify-print` 32 |
| 7e | **Terminal** | `termActive` 11, `termTabs` 16 | 27 | MEDIUM | `verify-pipeline` 22 |
| 7f | **VS Code** | `ideTabs` 30, `ideOpen` 47 | 77 | HIGH | `verify-appkeys` (IDE section) |
| 7g | **Edge / Explorer** | Edge: `edgeURL` 7, `edgeSession` 8, `edgePage` 13 = 28<br>Explorer: `filesSel` 15, `navBack` 16, `navFwd` 16, `expTabActive` 22, `filesSelSet` 27, `expTabs` 34, `filesDir` **73** = 203 | 231 | **HIGHEST** | `verify-exptabs` 30, `verify-exptabs2` 19, `verify-viewopts` 22, `verify-contentsearch` 20, `verify-zip` 35, `verify-dragdrop` 15, `verify-inprivate` 16 |

For each 7x phase:
2. **Start.** App reads module globals. 3. **End.** App reads `rec.state.*`.
4. **Temporary contract.** Other apps still use globals — mixed model is explicitly legal.
5. **Compatibility layer.** `stateOf(winId)` returns `rec.state`, lazily seeded **from the
   existing global** on first access, so persistence/hydration paths keep working unchanged.
6. **Rollback.** Revert that single app's commit; other apps unaffected.
7. **User-visible behaviour.** **None** (one instance ⇒ one state object).
8. **Risk.** per table.
9. **Files touched.** 1.
10. **Call sites changed.** per table.
11. **Verification.** per table + `verify-appkeys`.

> **Abort criterion:** if 7f or 7g cannot hold its suites at 100%, that app keeps
> `multiInstance:false` and the migration still ships. Explorer at **203 uses** is the single
> largest risk in the entire plan and is deliberately last.

---

### Phase 8 — Enable multi-instance for ONE app (Notepad)

1. **Goal.** Deliver the actual DEP-1 fix, smallest possible blast radius.
2. **Start.** All plumbing done; `winId === appId` still holds because nothing creates a 2nd window.
3. **End.** `APPS.notepad.multiInstance = true`; `launch(appId, {newInstance:true})` creates
   `notepad#2`. **The `winId === appId` invariant is broken here — deliberately, once.**
4. **Temporary contract.** Only Notepad may have N>1. Every other app still satisfies the alias.
5. **Compatibility layer.** `appOfWin()` becomes load-bearing at all 27 `APPS[...]`-from-window
   sites. **Hard requirement:** every such site must already route through `appOfWin` — verified
   by grep gate before this phase merges.
6. **Rollback.** Flip one registry flag to `false`. **No code revert needed.**
7. **User-visible behaviour.** **First visible change:** opening 2 files gives 2 Notepad windows;
   taskbar shows a grouped/stacked Notepad button.
8. **Risk.** MEDIUM (contained by the flag).
9. **Files touched.** 1.
10. **Call sites changed.** ~10 (`launch` signature, open-file seams, jump-list "New window").
11. **Verification.** **New** `verify-multiinstance` suite + `verify-npkeys`, `verify-npguard`,
    `verify-print`, `verify-audit-fixes`, `verify-vdesk`, `verify-input`.

---

### Phase 9 — Taskbar grouping UI

1. **Goal.** Windows-parity grouped taskbar button for N instances.
2. **Start.** Taskbar renders one button per appId; `tbBtn` reads `windows.get(id)`.
3. **End.** Button reads `winsByApp.get(appId)`; N>1 → stacked indicator; click → instance list.
4. **Temporary contract.** none new.
5. **Compatibility layer.** N==1 path renders **exactly** today's markup (no visual diff).
6. **Rollback.** Revert one commit; grouping disappears, instances remain reachable via Alt+Tab.
7. **User-visible behaviour.** Stacked indicator + hover list.
8. **Risk.** MEDIUM (ADR-3's click state machine must be preserved verbatim).
9. **Files touched.** 2 (`desktop.js`, `index.html` for the stack CSS).
10. **Call sites changed.** ~8 (`tbBtn`, taskbar click handler, `data-l` consumers = 10).
11. **Verification.** `verify-audit-fixes` (taskbar state machine) · `verify-dragdrop` (drop on
    taskbar) · new grouping assertions.

---

### Phase 10 — Enable remaining apps (per-app flags)

Each app is its own release: flip `multiInstance` for one app, run that app's suites, ship.
Order: Photos → Terminal → VS Code → Explorer/Edge. **Rollback = flip flag.** Risk MEDIUM,
per-app. Any app may be permanently left `false`.

---

### Phase 11 — Full production validation & freeze

Regression · stress · chaos · fault injection · cross-subsystem audit (the 6-category run).
Then ADR-57 moves PROPOSED → FROZEN.

---

## PART 2 — DEPENDENCY ANALYSIS

### Dependency graph

```
P1 winId alias + winsByApp
 ├─> P2 hardcoded lookups        (needs winOfApp)
 ├─> P3 process identity          (needs winId keys)
 ├─> P4 shell collections         (needs winId keys)
 └─> P5 session dual-key          (needs winId keys)
        │
        └─> P6 rec.state container (needs stable winId)
               └─> P7a..P7g per-app relocation (P6 only; mutually INDEPENDENT)
                      └─> P8 enable Notepad     (needs P7d + P2 + P3 + P4 + P5)
                             ├─> P9 taskbar grouping
                             └─> P10 enable other apps (needs that app's P7x)
                                    └─> P11 validation + freeze
```

### Critical path (longest chain to the DEP-1 fix)

```
P1 → P2 → P3 → P4 → P5 → P6 → P7d(Notepad) → P8   =  8 phases
```
P7a/b/c/e/f/g are **not** on the critical path to shipping the DEP-1 fix.

### Parallelizable work

- **P2, P3, P4, P5** — independent of each other once P1 lands (different subsystems: lookups,
  process, shell collections, persistence). Can be 4 parallel branches.
- **P7a … P7g** — fully independent of one another; only P6 is a shared prerequisite.
- **P9** can be developed against P8 behind the flag.
- The **new legacy-profile test** (P5) and **new multi-instance suite** (P8) can be written early.

### Blockers

| Blocker | Nature | Resolution |
|---|---|---|
| P1 before everything | Hard | Sequence |
| P6 before any P7x | Hard | Sequence |
| P7d before P8 | Hard | Notepad state must be per-instance before 2 windows exist |
| All 27 `APPS[...]`-from-window sites routed through `appOfWin` | **Hard gate before P8** | Grep gate in CI: zero direct `APPS[<window-derived id>]` |
| Explorer 203 uses (P7g) | Soft | May be permanently deferred; not on critical path |

### Frozen ADRs affected

| ADR | Affected in | Clause superseded |
|---|---|---|
| ADR-3 Window Manager | P1, P4, P9 | `Map<appId>` identity; "one app = one window" |
| ADR-25 Process Lifecycle | P3 | `procTable` keyed by appId |
| ADR-26 Window Session | P5 | "one geometry per app" |

### Frozen ADRs preserved (contract unchanged)

ADR-9 (registry resolves by appId — recoverable via `appOfWin`) · ADR-31 (window scope owns
keyboard; only id shape changes) · ADR-19 Clipboard · ADR-20 Recycle Bin · ADR-21 Associations ·
ADR-22 Search · ADR-34 Virtual Desktop (side-table rename) · ADR-55 Drag & Drop (registry-driven
accept) · all app ADRs (8, 13–18, 32, 33, 35–54, 56) — behaviour unchanged; only state location
moves, in P7x.

---

## PART 3 — COEXISTENCE ANALYSIS

Every point where both architectures are simultaneously live.

| # | Location | Old representation | New representation | Synchronization | Deletion criteria |
|---|---|---|---|---|---|
| C1 | `windows` map key | `appId` | `winId` | **Identity alias** `winId===appId` during P1–P7 | Deleted at P8 for enabled apps; alias persists for `multiInstance:false` apps **permanently** (legitimate, not debt) |
| C2 | `APPS[x]` from a window-derived id | `APPS[appId]` direct | `APPS[appOfWin(winId)]` | `rec.appId` stored at creation; prefix-strip fallback | When grep gate shows 0 direct uses (**hard gate before P8**) |
| C3 | `winpos:` keys | `winpos:<appId>` | `winpos:<appId>#<n>` | **Dual-write** by instance #1; read-fallback chain | **Never deleted** — permanent downgrade safety (deliberate) |
| C4 | Per-app session keys (`npSession`, `edgeState2`, `termTabs2`, `phState`, `expTabs`) | singleton persisted | instance #1 owns legacy key; #2+ session-only | Instance #1 continues writing | Never — matches ADR-26 "reload = reboot" |
| C5 | App state variables | module globals | `rec.state.*` | `stateOf(winId)` lazily seeds from the global on first read | Per app, when that app's P7x lands and its suite is green |
| C6 | `renderAppBody(x, body)` | x = appId | x = winId | Dual-accept shim `windows.has(x) ? x : winOfApp(x)` | After all 38 call sites pass winIds (post-P7g) |
| C7 | Taskbar button ↔ window | 1:1 `data-l=appId` | 1:N via `winsByApp` | N==1 renders identical markup | Never — grouping is the permanent end state |
| C8 | `focusedWinId` | appId | winId | Alias during P1–P7 | At P4 (single commit, no coexistence after) |
| C9 | `winDesk` (ADR-34) | `Map<appId, idx>` | `Map<winId, idx>` | Alias | At P4 |
| C10 | `procTable` / `tmMetrics` | keyed appId | keyed winId | Alias; `tmProcessList` shape frozen | At P3 |

**Coexistence debt that is permanent by design:** C3, C4, C7, and C1-for-single-instance-apps.
All four are *compatibility guarantees*, not unfinished work.

---

## PART 4 — RISK ANALYSIS

| # | Risk | Prob | Impact | Mitigation | Verification |
|---|---|---|---|---|---|
| R1 | **`APPS[winId]` undefined → taskbar TypeError → whole shell dies** | **HIGH** | **CRITICAL** | Exactly this class already occurred (fault-injection fix at desktop.js:2994: bad `tbPinned` id threw in `renderShell`, blanking the taskbar *and* killing `store.set`). Route all 27 sites through `appOfWin`; add the same defensive `.filter(id => APPS[id])`; **grep gate before P8** | `fault-corrupt-state`, `verify-fault` 53, taskbar render assertions |
| R2 | appId/instanceId diverge in `data-l` DOM attributes (10 consumers) | MED | HIGH | Taskbar `data-l` stays **appId** (it is an app button); instance lists carry `data-win`. Never overload one attribute | `verify-dragdrop` 15 (drop on taskbar), `verify-audit-fixes` |
| R3 | **Process identity diverges** — 2 windows share a PID, or PID leaks on close | MED | HIGH | P3 keys `procTable` by winId; ADR-25's single-spawn/two-destroy gates unchanged; `procExit` already proven at both gates | `stress-lifecycle` (PID churn), Task Manager row count == window count |
| R4 | **Persistence inconsistency** — instance #2 overwrites instance #1 geometry | MED | MED | Dual-key: #2+ never writes the legacy key | new legacy-profile test; `verify-persist-race` 20 |
| R5 | **Downgrade data loss** after P5 | LOW | HIGH | Instance #1 keeps `winpos:<appId>` current forever ⇒ old build reads valid data | Explicit downgrade test: run P5 build, then pre-P5 build, assert geometry restored |
| R6 | **Taskbar desync** — button shows "running" with no live window, or vice-versa | MED | HIGH | `winsByApp` is a *derived index* mutated only in the 2 existing gates; render reads it, never caches | `verify-audit-fixes` 31 (state machine), `stress-lifecycle` (spam open/close) |
| R7 | **Focus ownership breaks** — `focusedWinId` points at a closed/other-desktop window | MED | HIGH | ADR-3's `focusTopWindow` already skips `_closing`/minimized/other-desktop; P4 changes the key only. Existing 3 lifecycle-race fixes (`_minT`, `_closing`, `_closeT`) are preserved verbatim | `verify-input` 121, `regress-adr31` 40, `verify-audit-fixes` 31 |
| R8 | **Input routing breaks** — ADR-31 `focusOwner.id` no longer matches `windows.has()` | MED | HIGH | `inputActiveScope()` already guards `windows.has(focusOwner.id)`; with winIds this stays literally true | `verify-input` 121, `verify-appkeys` 17, `verify-npkeys` 23, `verify-calckeys` 16 |
| R9 | **Singleton state leaks across instances** (2 Notepads share a buffer) | **HIGH** if P8 lands before P7d | **CRITICAL** (silent data loss — the exact DEP-1 symptom) | Hard sequencing: P7d **must** precede P8. Per-app `multiInstance` flag defaults false | new `verify-multiinstance`: open 2 files, assert **both** buffers distinct and both saved |
| R10 | Virtual desktop mis-assignment (ADR-34) for instance #2 | LOW | MED | `winDesk` keyed by winId at P4; `vdeskAssign` already runs at the single creation gate | `verify-vdesk` 56 |
| R11 | Alt+Tab / Task View list one entry per app instead of per window | LOW | LOW | Both already enumerate `windows.keys()` — becomes per-window automatically | `verify-vdesk` 56, `verify-input` (Alt+Tab MRU) |
| R12 | Explorer (203 uses) relocation introduces subtle tab/nav regressions | **HIGH** | MED | Last phase; 7 suites gate it; **abort criterion** allows permanent `multiInstance:false` | `verify-exptabs` 30 + `exptabs2` 19 + `viewopts` 22 + `contentsearch` 20 + `zip` 35 + `dragdrop` 15 |
| R13 | ADR-55 drop targets bind a stale winId after re-render | LOW | MED | Targets are registered per window element at creation (2 call sites), destroyed with the element | `verify-dragdrop` 15 |
| R14 | Suites themselves assume one window per app (`__winEl(id)` helper) | **HIGH** | MED | `tests-lib.mjs` `__winEl` matches by **title text** → returns the *first* match. Must extend to `__winEls(id)` **before** P8 | Harness update is itself a P8 deliverable |

**Every risk has either a compatibility strategy or a rollback strategy.** R9 and R14 are the
two that would cause silent damage; both are gated by hard sequencing, not by discipline.

---

## PART 5 — ESTIMATES

| Metric | Estimate | Basis |
|---|---|---|
| **Total migration phases** | **11** (P1–P6, P7a–g counted as 7 sub-phases → 17 releasable units) | splitting rule applied until every unit is independently shippable |
| **Expected commits** | **19–23** — 6 (P1–P6) + 7 (P7a–g) + 1 (P8) + 1 (P9) + 4 (P10 per app) + 1 (P11), plus ~2 fix commits | one commit per releasable unit |
| **Expected verification suites** | **45 existing reused** + **3 new** = 48. New: `verify-multiinstance`, `verify-legacy-profile`, `verify-taskbar-grouping`. Plus 1 harness change (`tests-lib.mjs` → `__winEls`) | measured suite inventory |
| **Implementation order** | P1 → (P2 ∥ P3 ∥ P4 ∥ P5) → P6 → P7a → P7b → P7c → **P7d** → **P8** → P9 → P7e → P7f → P7g → P10 → P11 | critical path = P1→P2→P3→P4→P5→P6→P7d→P8 |
| **Engineering effort** | **~530 call-site edits**: P1 20 · P2 16 · P3 15 · P4 60 · P5 17 · P6 5 · P7a-g 504 (measured var uses) · P8 10 · P9 8. Dominated by P7g Explorer (203) and P7d+P7f (157) | measured per-variable usage counts |
| **Effort split** | Phases 1–6 (plumbing, no behaviour change): **~133 edits, LOW risk**. Phase 7x (state relocation): **~504 edits, the real cost**. Phases 8–11: **~20 edits, the actual user value** | — |

**Shortest path to the DEP-1 fix:** P1+P2+P3+P4+P5+P6+P7d+P8 ≈ **80 + 80 = 160 call-site edits**,
8 commits, ships Notepad multi-instance. Explorer/Edge/VS Code (P7f, P7g = 280 edits) are
**not required** for that.

---

## PART 6 — REMAINING UNCERTAINTY (measurement required before implementation)

Three items are **not yet measured** and must be resolved before P8 (none block P1–P6):

| # | Unknown | Why it matters | Measurement required |
|---|---|---|---|
| **U1** | Does any app renderer write to a global **during render** (not just read)? | If yes, `stateOf()` lazy-seeding could copy a half-written value between instances | Instrument each of the 7 renderers; log writes to the 24 tracked globals during one render pass |
| **U2** | Do `tests-lib.mjs` helpers (`__winIds`, `__winEl`, `__focusedIds`) collapse duplicates? | `__winEl` matches by **title text**; two Notepad windows may share a title ⇒ suites silently test the wrong window | Runtime probe: force 2 same-app windows, call `__winIds()`, check for duplicate/missing entries |
| **U3** | Does `wsApply` at launch race the `opening` animation for a 2nd window? | ADR-26 hydrates geometry at launch; a 2nd window cascades — the interaction is unverified | Open instance #2 while #1 animates; measure final geometry of both |

**These are cheap** (one probe each) and are prerequisites only for Phase 8. I recommend
resolving them at the **end of Phase 6**, when the plumbing exists but no behaviour has changed.

---

## VERDICT

**ADR-57 can be implemented incrementally without ever leaving the simulator broken**, subject to
three hard gates:

1. **P7d before P8** (state relocation before multi-instance) — prevents R9 silent data loss.
2. **Zero direct `APPS[<window-derived id>]`** before P8 — prevents R1 shell death.
3. **`tests-lib.mjs` supports N windows per app** before P8 — prevents R14 false-green suites.

Every one of P1–P6 is a **behaviour-identical, independently shippable, independently revertible**
release. The first user-visible change occurs only at P8, behind a per-app registry flag whose
rollback is a one-line data edit rather than a code revert.

**Recommendation stands: Option 2** — execute P1–P6, resolve U1–U3, then P7d + P8 (Notepad only).
That is 8 commits and ~160 edits to resolve the measured DEP-1 symptom, leaving the 280-edit
Explorer/VS Code work optional and deferrable indefinitely.
