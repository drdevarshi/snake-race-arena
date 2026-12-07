# Snake Race Arena: Tasks and Status

> **What this file is:** the live checklist of milestones, approved tasks, pending approvals, bugs, test status, device testing, PRs and merge commits.
> **Rule:** nothing is marked done because code was written. A task is done only when its verification is recorded (tests, device checks, review and merge, as the task requires).
> Status labels (PROPOSED, APPROVED, COMPLETED) are defined in [`Plan.md`](./Plan.md). Requirements are in [`Spec.md`](./Spec.md).
>
> Last updated: 7 Dec 2026 · main at `cd589b4`

## 1. Snapshot

| | |
|---|---|
| `main` | `cd589b4` (Merge PR #9: K1 visual-layer tests). M2b was merged at `99d73ff` (PR #8) |
| Current milestone | None in progress. **M2b Ground and landing: COMPLETED (7 Dec)**, merged into main at `99d73ff` (PR #8). The next milestone is not yet approved |
| Next on the Platform track | P4 Competitions: PROPOSED, no spec yet |
| Open PRs | #3, #4 (Classic Mode phone fixes). See §7 |
| CI | "TypeScript, Tests and Build" on every push and on PRs into main |

## 2. Completed milestones

| ID | Milestone | PR | Merge commit | Verified by |
|---|---|---|---|---|
| P1 | Project setup, theme, i18n, navigation, landing page | — | before PR #1 | Owner (README status) |
| P2 | Supabase auth, roles, dashboard | — | before PR #1 | Owner (README status) |
| P3 | Classic snake engine and gameplay | — | before PR #1 | 16 engine tests; owner |
| — | CI quality checks | #1 | `c184682` | CI |
| — | AI collaboration rules (AGENTS.md, CLAUDE.md, templates) | #2 | `1e92a2f` | Owner |
| — | Documentation system (Plan.md, Spec.md, Tasks.md; updated AGENTS.md, CLAUDE.md, README, PR template) | #7 | `b559483` | CI green; ChatGPT review; owner approval and merge |
| D0 | Dragon feasibility study (Phase 0 report) | — (report artifact) | — | Owner approval |
| M1 | Dragon Lab first light | #5 | `36dbae5` | Automated tests; device benchmarks reported by the owner; ChatGPT code review; owner merge |
| M2a | Free-flight sandbox | #6 | `ce2556d` | **COMPLETED (merged into main at `ce2556d`).** 104 tests and CI green; device results reported by the owner (see §6); ChatGPT code review; owner sign-off ("it looks good") |
| M2b | Ground and landing (with the camera line of sight) | #8 | `99d73ff` | **COMPLETED (7 Dec).** 268 tests and CI green; device checks on the owner's laptop and iPhone 13 (§6); independent ChatGPT reviews; owner merge and sign-off |

## 3. Last milestone: M2b Ground and landing (COMPLETED 7 Dec)

**Status: COMPLETED (7 Dec); merged into main at `99d73ff` (PR #8, 3 Dec).** The owner approved the plan and criteria B1–B14 and authorized implementation ("approve M2b plan and authorize implementation"). The work was published as `m2b/ground-and-landing-v7` (`be7680a`, the engine, 22 commits) and `m2b/camera-line-of-sight` (`589da60`, the camera line of sight, 7 commits on top of it), both merged by PR #8. All the checks in §3.3 are recorded.

### 3.1 Pending approvals (owner)
- [x] Backing up on the ground at up to 2 m/s (approved 30 Nov)
- [x] Steepest walkable slope of 40° (approved 30 Nov)
- [x] Gravity of 10 m/s², at most 30 m/s down (approved 30 Nov)
- [x] Ground speed behaviour (ease to 5 m/s after landing; releasing the stick holds speed; W toward 8; boost 14) (approved 30 Nov)
- [x] Landing condition (15 m/s or slower, or Down held) (approved 30 Nov)
- [x] The revised M2b plan and acceptance criteria B1–B14, as a whole (approved 30 Nov). Revised 30 Nov: B5, B7, B8, B11 and B12 at the owner's request; then B4, B5 and B7 refined after the independent review of PR #7, and B7 and B8 refined again at the owner's review of that patch
- [x] Explicit authorization to start M2b implementation (30 Nov)

### 3.2 Implementation tasks (authorized 30 Nov)
- [x] Branch `m2b/ground-and-landing` from `main` (`b559483`)
- [x] `world3d/ground.ts`: walkable surfaces, integer slope test, ride height
- [x] Sandbox v2 shapes (Ramp A, Ramp B, steep bank); keep sandbox v1
- [x] Engine modes Air, Ground and Falling; landing, ground movement, slopes, falling, take-off
- [x] Log version 2; version 1 logs replay with M2a rules; M2a codes kept as fixtures
- [x] Three v2 scripted flights with golden codes (`f2ab1a7a`, `dc9c4098`, `82fe3cd7`)
- [x] Visual: supported body segments settle (slopes included), unsupported segments drape over edges and narrow pillar tops (support as clarified by C2, `Spec.md` §8.6)
- [x] Ground camera and blending; scene art for ramps and bank; HUD mode; i18n (as built: `Spec.md` §8.6 items 12–13)
- [x] Tests B1–B12, including the per-tick transition rules (B4), body support while moving and support definitions (B5), the seeded, reproducible 10,000-run mixed stress test with per-tick contact accounting and a unit-tested stuck checker (B7, with C3), the derived maximum fall time with uphill, flat and downhill edge cases (B8), and the preserved M2a version 1 regression suite
- [x] Typecheck, tests, build; patch with SHA-256; PR description
- [x] Corrections after the independent review (B2, B4, B5, B7, B11): exemptions removed, every rule checked on every tick, ring and frame, camera checked against the real view frustum
- [x] Owner decisions on B2 vs B4 (a) and on B5 support: approved clarifications C1 and C2 (30 Nov), recorded in `Spec.md` §8.6 without changing the original criteria text
- [x] C1 implemented: every Air tick in one of six mutually exclusive classes (adding up to all Air ticks); the M2a vertical-collision exception counted and attributed separately; B4 (a) in full on ramps, Ground, Falling and landing
- [x] C2 implemented: supported only when the resting place is reachable within the 30° bend limit (same definition in placement and tests); explicit tests for the deck's far edge and Ramp B's 15 m drop at both sizes; all B5 scenarios pass with no exemptions
- [x] B7 judge corrected (v3 review): unsigned travel, every eligible window judged, judge unit tests for reversals, wall bouncing, sliding, turning away, circling and brief contact
- [x] B7 clarification C3 (owner, 1 Dec): reversals measured by movement phases; judge tests for wall collisions never starting a phase, input reversals while held or rocking in a pocket, and the phase boundary; the 10,000-run stress test passes
- [x] C3 corrected after the independent review of v5: only a reversal the input drove (every speed change since the input asked to turn round by the speed rules) starts a phase; regression tests for a collision throwing the dragon back while the input already asks for that direction, for the return from it, for a collision stopping it dead, and for turns spanning windows
- [x] C3 corrected after the independent review of v6 (v7): a turn is the input's only when every tick's speed is exactly the speed rules' (Ground B4 g; Air M2a +6 / −8); the stress checker asserts on every tick that only the speed rules change the speed; actual-engine tests for low-speed reversals at a pillar (Ground and Air), injected +8 → −6 collisions and the automatic return, and Air reversals in both directions matching the version 1 engine
- [x] Owner confirmation of C3 and its implementation (1 Dec): accepted; the phase count is diagnostic only (`Spec.md` §8.6 C3)
- [x] Owner decision on mixed and falling B7 windows (1 Dec): **Option A**, B7 (c) unchanged; mixed and falling windows are reported, not judged; run 2659 is disclosed (`Spec.md` §8.6 item 3)
- [x] Owner confirmation that the 369 take-off ticks count under C1 (1 Dec): accepted; C1's scope unchanged (`Spec.md` §8.6 C1)
- [x] Owner acceptance as built (1 Dec): part-stick, boost while reversing, and the Ground speed crossing zero
- [x] Owner confirmation of the remaining `Spec.md` §8.6 interpretations (items 2, 4–10, 12–13): accepted as built (7 Dec)
- [x] B11 (f) clarified by the owner (1 Dec): the head must be actually visible, not completely hidden by solid geometry, with targets ("guard today's figures") set the same day (`Spec.md` §8.6 C4)
- [x] Camera line of sight implemented and corrected after independent reviews (v8, v8.1 vertical segments, v8.1 cylinder edge, v8.2 non-finite inputs and contact policy, v8.3 invalid size, mode and follow rate, v8.4 follow rate for version 1 only, exact cylinder-side contact); all targets met (`Spec.md` §8.6 C4)

### 3.3 Verification (each must be recorded before M2b is COMPLETED)
- [x] CI green on the PR: PR #8, "TypeScript, Tests and Build" passed (3 Dec)
- [x] Owner: codes match on laptop Chrome and iPhone Safari (B12): all six codes (`460844fa`, `ef74a4f3`, `5938312f`, `f2ab1a7a`, `dc9c4098`, `82fe3cd7`) match on both (7 Dec); "Replay last 60 s" matched the live flight on both
- [x] Owner: benchmarks, with iPhone 13 Medium ≥ 30 and laptop High ≥ 55, actual numbers (B13). **Accepted as a pass by the owner (7 Dec):** laptop High (production build) 54.3, 58.1 and 58.5 FPS (mean 57.0; the first run below 55); iPhone 13 Medium 60.0, 59.8, 59.9 (12 m), 59.6 and 59.9 (20 m) FPS (see §6)
- [x] Owner: camera visual check on laptop and iPhone at both sizes (B11 g), 7 Dec: open flight, low fast flight, Ground walking, under the deck beside a pillar, past the pillars and poles, beside the ramps and bank, on the hill, Falling, landing, walking up Ramp A, falling off Ramp B's end and take-off: head visible, camera never inside a solid (owner: "OK")
- [x] Three-person test with the checklist (B14): done, reported by the owner on 7 Dec; written notes not yet recorded
- [x] Owner sign-off on feel (B14): given by the owner on 7 Dec
- [x] Independent ChatGPT review; findings addressed or deferred by the owner: the v7 and v8.1–v8.4 deliveries and the PR preparation were reviewed and their findings addressed (owner confirmed, 7 Dec)
- [x] Merged by the owner: PR #8, merge commit `99d73ff` (3 Dec)

## 4. Follow-ups and bugs

Items F1–F7 are M2a review follow-ups: **pending, not completed**, deferred by the owner on 30 Nov. Items F8, F11 and F12 are maintenance tasks that each need **separate authorization**; they are not part of any documentation PR.

| # | Item | Type | Priority | Status |
|---|---|---|---|---|
| F1 | Fewer per-frame allocations in the flight loop and body follow (occasional slow frames) | Performance | P3 | Deferred by owner (30 Nov) |
| F2 | Fewer React re-renders from the HUD and stats updates | Performance | P3 | Deferred |
| F3 | Space should still press a focused button on the flight page | Accessibility | P3 | Deferred |
| F4 | Joystick screen-reader label (currently a slider with a fixed value) | Accessibility | P3 | Deferred |
| F5 | Benchmark: warm-up period; lock quality and replay while it runs | Tooling | P3 | Deferred |
| F6 | Run-length limit for full replays over 30 min (needed by M6) | Design | P3 | Deferred to M6 |
| F7 | Dragon's own light glares on nearby surfaces | Visual | P3 | Deferred |
| F8 | `favicon.ico` returns 404 on every page | Maintenance | P3 | Open (separate authorization needed) |
| F9 | Arena page: Play button below the fold on laptops | UX | P3 | Waiting for PR #4 |
| F10 | Dragon Lab: mouse wheel over the canvas zooms instead of scrolling on desktop (proposed Ctrl+wheel) | UX | P3 | Open, no decision |
| F11 | Vitest warns about `__dirname` in `vitest.config.mts` | Maintenance | P3 | Open (separate authorization needed) |
| F12 | `npm run lint` has no ESLint configuration | Maintenance | P3 | Open (separate authorization needed; adding ESLint would change dependencies) |
| F13 | Camera cost: the line-of-sight camera takes about 12× the v7 camera's time per tick in Node (median about 12 µs, p99 0.39 ms, worst about 5 ms); the full test suite takes about 10–14 min instead of about 5 | Performance | P3 | Open: decide after the B13 device benchmarks |

## 5. Automated test status (main `99d73ff`; main `b559483` had 104)

| Suite | Tests | Status |
|---|---|---|
| Classic engine (`src/game/engine.test.ts`) | 16 | ✅ unchanged since P3 |
| Dragon Lab and body (`src/game/dragon/*.test.ts`) | 61 | ✅ (includes B5 body support at 12 m and 20 m, with the C2 drop tests) |
| World engine (`src/game/world3d/*.test.ts`) | 125 | ✅ (includes the M2b 10,000-run v2 stress test with B7 as clarified by C3, and the M2a 10,000-flight stress test) |
| Flight session, controls and camera (`src/game/flight/*.test.ts`) | 66 | ✅ (includes B11 camera, with the line of sight, over all 10,000 seeded stress runs) |
| **Total** | **268** | all pass locally and in CI (PR #8, 3 Dec). Main `cd589b4` also has the K1 visual-layer tests added by PR #9, not counted here |

## 6. Manual device testing status

The results below were reported by the owner from tests on their own devices, with screenshots during PR #5 and PR #6. They were not independently re-measured.

| Milestone | Laptop (Windows, Chrome) | iPhone 13 (iOS 26.5.2, Safari) | Notes |
|---|---|---|---|
| M1 | ✅ | ✅ | Benchmarks recorded in PR #5 |
| M2a | ✅ High 56.4 / Medium 60.0 FPS; keyboard ✅ | ✅ Medium 60.0 FPS; joystick and buttons ✅; no scroll or zoom ✅ | Codes match on all devices; replay matched |
| M2b (7 Dec) | ✅ codes; High (production build) 54.3 / 58.1 / 58.5 FPS, mean 57.0; camera ✅ in the situations listed in §3.3 | ✅ codes; Medium 60.0 / 59.8 / 59.9 (12 m), 59.6 / 59.9 (20 m) FPS; camera ✅ in the situations listed in §3.3; joystick and buttons ✅ | Replay last 60 s matched on both. Single long frames: laptop 181 ms (just after "Run test flights"), iPhone 210 ms (one run). The iPhone screenshots show the Next.js development indicator; the build mode of the iPhone test is not confirmed (the result passes either way, since development builds are slower) |
| Three-person test | — | — | Planned during M2b |

## 7. Pull requests

| PR | Branch | Purpose | Status | Merge commit |
|---|---|---|---|---|
| #1 | `chore/ai-collaboration-setup` | CI quality checks | Merged | `c184682` |
| #2 | `chore/ai-review-workflow` | AGENTS.md, CLAUDE.md, templates | Merged | `1e92a2f` |
| [#3](https://github.com/drdevarshi/snake-race-arena/pull/3) | `fix/classic-mode-pause-and-touch` | `fix(classic): QA-1 to QA-4 pause, countdown and touch fixes` | **OPEN.** Opened against the earlier main `1e92a2f` | — |
| [#4](https://github.com/drdevarshi/snake-race-arena/pull/4) | `fix/arena-mobile-layout` | `fix(arena): compact Game Arena layout on phones` | **OPEN.** Opened against the earlier main `1e92a2f` | — |
| #5 | `phase-1/dragon` | Dragon Lab M1 | Merged | `36dbae5` |
| #6 | `m2a/free-flight-sandbox` | M2a free-flight sandbox | Merged | `ce2556d` |
| [#7](https://github.com/drdevarshi/snake-race-arena/pull/7) | `docs/project-documentation` | Documentation system: `Plan.md`, `Spec.md`, `Tasks.md`; updated `AGENTS.md`, `CLAUDE.md`, `README.md` and the PR template (documentation only) | Merged | `b559483` |
| [#8](https://github.com/drdevarshi/snake-race-arena/pull/8) | `m2b/camera-line-of-sight` | M2b ground and landing (the 22 commits of `m2b/ground-and-landing-v7`) and the camera line of sight (7 commits) | Merged (3 Dec) | `99d73ff` |
| [#9](https://github.com/drdevarshi/snake-race-arena/pull/9) | `k1/boundary-scanner` | `test(k1): visual-layer snapshot, cosmetic RNG and import-boundary scanner` | Merged (7 Dec) | `cd589b4` |

Merged branches (`chore/*`, `phase-1/dragon`, `m2a/free-flight-sandbox`, `m2b/ground-and-landing-v7`, `m2b/camera-line-of-sight`) can be deleted on GitHub whenever the owner wishes.

## 8. Unresolved facts

- "Doc 05" and "Doc 06" are referenced in earlier planning discussions but have not been located. Contents unknown (see `Spec.md` §2.2).
- P1–P3 completion comes from the README's build-status table before this documentation system; no separate PRs exist for them (they predate PR #1).
