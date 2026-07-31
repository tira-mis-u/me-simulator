# ADR-57 — COMPLETION REPORT

**Roadmap status: EXHAUSTED.** All 11 phases / 17 releasable units implemented, verified, frozen
and committed. **DEP-1 is fixed and shipped.**

---

## 1. Completed ADR list

| # | Phase | Commit | Verify | Result |
|---|---|---|---|---|
| 1 | `winId` alias + `winsByApp` derived index | `481848d` | p1-winid | 18/18 |
| 2 | Hardcoded lookups → `winOfApp()` | `c62a224` | p2-lookup | 20/20 |
| 3 | Process identity keyed by winId | `0049f22` | p3-proc | 17/17 |
| 4 | Shell collections keyed by winId | `66650ad` | p4-shell | 16/16 |
| 5 | Session persistence dual-key | `d1e522c` | p5-session | 12/12 |
| 6 | `rec.state` container + `renderAppBody` shim | `61e2b20` | p6-state | 19/19 |
| — | U1/U2/U3 scheduled uncertainty measurement | `3f7f266` | (probe) | 3 resolved |
| 7a | Calculator state relocation | `782730d` | p7a-calc | 18/18 |
| 7b | Settings state relocation | `8cf93e6` | p7b-settings | 18/18 |
| 7c | Photos state relocation | `781c646` | p7c-photos | 24/24 |
| 7d | **Notepad state relocation** (critical path) | `5c9b50a` | p7d-notepad | 17/17 |
| 8 | **Enable multi-instance — DEP-1 FIX** | `7f241db` | p8-multiinstance | 22/22 |
| 9 | Taskbar grouping UI | `dd08819` | p9-grouping | 19/19 |
| 7e | Terminal state relocation | `d7c9f83` | p7e-terminal | 16/16 |
| 7f | VS Code state relocation | `a643227` | p7f-vscode | 13/13 |
| 7g | Edge + Explorer state relocation (highest risk) | `b77ede6` | p7g-edge-explorer | 21/21 |
| 10 | Enable Photos / Terminal / VS Code | `9660d8d` | p10-enable | 22/22 |
| 11 | Full production validation + freeze | `b18bfe7` | (all 47 suites) | 1157/1157 |

### Final validation totals

- **30 pre-existing suites: 865/865 assertions, 0 fail, 0 pageerror** (includes `verify-fault`
  53/53 fault injection and `verify-input` 121/121).
- **17 ADR-57 phase suites: 292/292 assertions, 0 fail, 0 pageerror.**
- **Total: 1157/1157.**

### Final multi-instance state

| App | Flag | Rationale |
|---|---|---|
| Notepad | ✅ | DEP-1 fix (Phase 8) |
| Photos | ✅ | Phase 10 |
| Terminal | ✅ | Phase 10 |
| VS Code | ✅ | Phase 10 |
| Explorer | ❌ | abort criterion (see §3.1) |
| Edge | ❌ | abort criterion (see §3.1) |
| Calculator, Settings, Paint, Task Manager | ❌ | no requirement; plumbing ready if ever needed |

---

## 2. Blocked ADR list

**None.** No phase was blocked, and no architectural contradiction was found — ADR-57 shipped
without a single modification to its frozen Proposal or Migration Analysis.

---

## 3. Known limitations

### 3.1 Explorer and Edge remain single-instance *(deliberate, ADR-57-sanctioned)*
Their Phase 7g containers are **proxies** onto module variables, because shell-level services
write those variables with no window context: `navTo()` (called by Photos "Open containing
folder", search, desktop, Terminal), `expTabApply()`, `expTabsEnsure()`, `hydrateShellState()`,
`doUndo`/`doRedo`. Enabling the flag would let window 1 drag window 2 on every navigation.
ADR-57 §7g pre-authorised this outcome. **Lifting it requires a separate ADR that window-scopes
`navTo`** — out of scope here.

### 3.2 Photos shares three survive-close behaviours with its primary window
Rotation/zoom, crop mode and a running slideshow persist across closing the primary Photos
window because measurement showed that was the pre-existing behaviour. Secondary instances get
clean containers.

### 3.3 Deep-link into an already-open window does not repaint immediately
`launch()` on a live window takes the `restoreWin` branch, which never calls `renderAppBody`, so
the change appears on the next re-render. **Pre-existing** — proven by reverting to
`desktop.pre-p7g.bak` and re-measuring identical output. Observed for Settings deep-links (7b)
and Explorer `navTo` (7g). ADR-57 forbids changing behaviour outside a phase's scope, so it was
left untouched.

### 3.4 Dead code retained
`vdeskAssign()` (~line 436) has been superseded by the direct `winDesk.set` in `launch`. Recorded
since Phase 1; removal is out of scope.

### 3.5 Test-lib compatibility
`__winEl(appId)` still returns only the **first** window of an app (kept so 50+ legacy suites
behave unchanged). New multi-window assertions must use `__winEls(appId)` / `__winCount(appId)`.

---

## 4. Recommended final production validation plan

1. **Multi-window soak (highest value, not yet run).** Open 3+ windows each of Notepad, Photos,
   Terminal and VS Code simultaneously, drive them for several minutes, then assert
   `windows.size === winsByApp` totals and that `procTable` has exactly one entry per winId.
   The migration was verified at N=2; N≥3 and mixed-app churn are unexercised.
2. **Multi-instance chaos / fault injection.** Re-run `verify-fault` patterns with two windows of
   the same app open, especially: corrupt `tbPinned`, corrupt `winpos:notepad#2`, and kill a
   window mid-close-animation while its twin is focused.
3. **Persistence downgrade drill.** Save a profile containing `winpos:notepad#2`, load it with
   `multiInstance` flipped to `false`, and confirm the legacy `winpos:notepad` key still drives
   geometry (P5 proved the mechanism at N=1; the N=2→N=1 downgrade path is untested).
4. **Virtual-desktop interaction at N>1.** ADR-34 was validated at 56/56, but with one window per
   app. Verify that two Notepad windows on *different* virtual desktops group correctly on the
   taskbar and that `vdeskOnCur` filtering keeps the stacked indicator accurate.
5. **Memory/interval hygiene.** Confirm the Photos slideshow interval and Terminal timers are
   released when a *secondary* instance closes (Phase 7c intentionally shares the primary's
   interval; secondary instances own theirs).
6. Only after 1–5 are green should Explorer/Edge multi-instance be reconsidered, and that must
   start with a new ADR for window-scoping `navTo` (§3.1).
