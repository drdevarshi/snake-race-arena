# Snake Race Arena: Specification

> **What this file is:** how each system must behave, including rules, controls, edge cases, determinism, security, performance and acceptance criteria. Each milestone has its own section.
> **Only sections marked APPROVED may be implemented.** Vision and roadmap are in [`Plan.md`](./Plan.md); progress is in [`Tasks.md`](./Tasks.md).
> **Approved decisions are never changed silently.** Every change is added to §2 with its date, reason and the owner's approval.
>
> Last updated: 30 Nov 2026 · main at `ce2556d`

## Contents

1. Global requirements
2. Decision and change log
3. Classic Mode (COMPLETED)
4. Platform: accounts and security (COMPLETED parts)
5. Dragon Lab M1: first light (COMPLETED)
6. World engine: shared rules for all 3D milestones (APPROVED)
7. M2a: Free-flight sandbox (COMPLETED; merged into main at ce2556d)
8. M2b: Ground and landing (APPROVED FOR PLANNING; implementation plan awaiting separate owner approval)
9. Later milestones (PROPOSED, not specified)

---

## 1. Global requirements (APPROVED; apply to all work)

### 1.1 Determinism
- Game engines (`src/game/engine.ts`, `src/game/replay.ts`, `src/game/course.ts`, `src/game/courses/`, `src/game/world3d/`) are pure TypeScript:
  - no browser APIs, wall-clock time, timers or unseeded randomness;
  - no `Math.sin`, `cos`, `random`, `round` or other floating-point maths in `world3d` (checked by `purity.test.ts`).
- Simulation runs in fixed 20 ms ticks. Inputs are logged by tick, and replaying a log gives the identical result and hash on any device or the server.
- Visual layers (`src/game/dragon/`, `src/game/flight/`, `src/components/game/`) may use floats and browser APIs, but never change a result.

### 1.2 Security and fairness
- Browser-submitted results are untrusted. The server re-simulates every run from its input log before ranking or awarding anything.
- Never expose the Supabase service-role key to the client. RLS and server checks are security boundaries.
- Validate all untrusted input at server boundaries (Zod).
- No secrets in the repository. `.env.example` lists names only.
- Free-to-play rules from `Plan.md` §1 always apply.

### 1.3 Quality
- All user-facing text goes through i18n (`src/i18n/messages/en.json`).
- Every PR passes `npm run typecheck`, `npm test` and `npm run build`, locally and in CI.
- No new dependencies and no `package.json` change without explicit approval.
- Behaviour changes come with tests. A test must fail on the old behaviour where practical.

### 1.4 Performance (from M2a onward)
- iPhone 13, production build, Medium: average at least 30 FPS in the 30 s benchmark.
- Laptop, High: average at least 55 FPS.
- Actual numbers are reported in the PR.
- Graphics quality is never lowered to pass a target without a written trade-off and owner approval.
- GPU objects stay stable across page visits and settings switches.

### 1.5 Phones
- On game pages, no page scroll, pinch zoom or double-tap zoom while playing.
- Simultaneous touch controls work (for example joystick and buttons).
- Test with production builds over `http://<laptop-ip>:3000` on the iPhone.

---

## 2. Decision and change log

| Date | # | Decision or change | Reason | Approved by |
|---|---|---|---|---|
| 19 Nov | — | Dragon is a pure serpent: no legs, wings or mane | Owner's design choice | Owner |
| 26 Nov | D1 | Free-roaming 3D (ground, air, water); replaces the revision 1 three-lane runner | More fun; exploration is the game | Owner |
| 26 Nov | D2 | Fixed-point integer maths and lookup tables for all results; floats only for drawing | Identical replays in Safari, Chrome and the server | Owner |
| 26 Nov | D3 | Assisted flight: on release, level out gradually; no snapping; player always in control | Easier 3D controls, especially on touch | Owner |
| 26 Nov | D4 | M2a starts only after PR #5 merges; single branch from main; no stacked PR | Simpler review | Owner |
| 26 Nov | — | M2a scope and criteria A1–A13 approved | — | Owner |
| 27 Nov | — | **Intentional post-testing change to the 26 Nov controls.** The approved 26 Nov controls table mapped W/S **or the Up/Down arrows** to forward and back, Space to climb, and Shift or C to descend. After owner device testing, PR #6 changed the Up/Down arrows to climb and descend. W/S remain forward and back (speed), and Space, Shift and C are unchanged. The 26 Nov table is superseded for the arrow keys only | On the laptop the owner expected the arrows to match the phone's Up and Down buttons | Owner (tested and accepted in PR #6) |
| 27 Nov | — | When flying backwards or turning on the spot, the body keeps its shape and moves with the head | Owner device test: the dragon appeared to face the camera | Owner (via PR #6) |
| 30 Nov | — | "Replay last 60 s" replays exactly 60 s (it was 60–70 s) | Independent review finding P2-1 | Owner |
| 30 Nov | — | M2a P3 review findings deferred to a later PR | Keep PR #6 focused | Owner |
| 30 Nov | D7 | Towers and cables: bump and slide, no damage, never pass through or stick | Flying stays fun; only cars crash | Owner |
| 30 Nov | — | M2b approved for planning. Ground speeds: normal 5 m/s, max 8, boost 14, turn 120°/s; air unchanged | Owner settings | Owner |
| 30 Nov | — | Three-person test held during M2b, once the milestone is ready | Owner | Owner |
| 30 Nov | — | **Correction of a reference.** The planning document's traffic section said car hits in Challenge follow "decision D4". The correct reference is **D6**; D4 is the branching decision | Duplicate decision number | Owner (documentation approval, 30 Nov) |
| 30 Nov | — | Documentation system approved: `Plan.md`, `Spec.md` and `Tasks.md` added; `AGENTS.md`, `CLAUDE.md`, `README.md` and the PR template updated. The repository becomes the source of truth; the claude.ai plan document stays as a historical archive | Owner | Owner |
| 30 Nov | — | M2b settings approved: backing up 2 m/s; steepest walkable slope 40°; gravity 10 m/s² (at most 30 m/s down); ground speed behaviour (ease to 5 m/s after landing, release holds speed, W toward 8 m/s, boost 14 m/s); landing at 15 m/s or slower, or with Down held | First proposed by Claude | Owner |
| 30 Nov | — | M2b criteria revised: B5 (supported segments rest, unsupported ones drape, never forced onto a narrow pillar, the head is authoritative); B7 (seeded, reproducible stress runs with failure reports); B8 (computed maximum fall time); B11 (reference camera framing for 12 m and 20 m, blending and smoothness instead of a 2 m-per-tick limit, device checks); B12 (keep the actual M2a v1 regression tests; v2 deterministic; cross-device). M2b remains APPROVED FOR PLANNING only | Owner review of the M2b plan | Owner |
| Open | D5 | Breath limit under water (recommend none at first) | — | Needed by M2c |
| Open | D6 | Car hits in Challenge (recommend stumble and lose time) | — | Needed by M2d |
| Open | D8 | Dragon size next to the bridge, 12 m or 20 m (switch in the sandbox) | — | Needed by M3 |
| Open | D9 | Level name (working title until legal advice) | California law on the bridge's name (not legal advice) | Needed before launch |

### 2.1 Decision status

D1, D2, D3, D4 and D7 are APPROVED. D5, D6, D8 and D9 are open (not decided).

### 2.2 Unresolved historical references

Earlier planning discussions referred to **"Doc 05"** (described there as a reward ledger and server replay endpoint) and **"Doc 06"** (described as defining treasure-wheel spins). Neither file has been located or confirmed, in this repository or elsewhere. Their contents are unknown and must not be assumed. No other specification should be identified as Doc 05 or Doc 06 without evidence. Any reward or economy work needs its own approved section in this file first.

---

## 3. Classic Mode (COMPLETED, Platform track P3)

Routes: `/play` for gameplay and `/arena` for the course list. Practice needs no login.

### 3.1 Engine
- Lives in `src/game/` (`engine.ts`, `replay.ts`, `course.ts`, `types.ts`, `courses/`): pure, deterministic, integer maths.
- Uses 20 ms ticks. The snake moves one cell every N ticks: slow = 8, normal = 6, fast = 5.
- A run is fully described by its course, speed setting and input log (`{ t: tick, d: "U"|"D"|"L"|"R" }`).
- `replay(course, speed, inputs)` returns the verified status, time and apples. A log is rejected if it:
  - is out of order;
  - contains an impossible turn;
  - has inputs after the run ended;
  - is malformed;
  - is longer than 10 minutes.

### 3.2 Rules

| Rule | Behaviour |
|---|---|
| Fixed length | The snake never grows. Collect all 10 apples to finish. |
| Water | Moves take twice as long, unless Extra Energy is active. |
| Bridges | Cross water at full speed. |
| Tunnels | Numbered pairs; you exit the pair keeping the same direction. |
| Crashes | Hitting a wall, rock or your own body ends the attempt. |
| Speed Boost | Moves 2 ticks faster for 3 s. |
| Safety Shield | Absorbs one crash, then a safe 0.4 s stall. |
| Apple Magnet | Collects apples within 2 cells for 5 s. |
| Extra Energy | Full speed in water for 6 s. |
| Fairness | Power-ups at fixed positions; competitions lock the speed setting. |

### 3.3 Controls
- **Keyboard:** arrows or WASD to steer; Space, P or Esc to pause; R to restart; Enter to start.
- **Touch:** swipe or the on-screen pad.
- **Tabs:** the game auto-pauses when you switch tabs.

### 3.4 Acceptance
16 engine tests in `src/game/engine.test.ts`, including a bot completing every course and an identical replay.

**These tests and `engine.ts` must not change without explicit approval.**

---

## 4. Platform: accounts and security (COMPLETED parts: P1, P2)

As described in `README.md` (Supabase setup and security model):
- **Signup and roles:** the role is forced to `player` at signup, and admins are never created through the website.
- **Usernames:** unique regardless of capitalisation; reserved names are blocked.
- **No account enumeration:** login, registration and password reset don't reveal whether an email already has an account.
- **Redirects:** `?next=` only allows paths on this site.
- **Protected routes:** checked in middleware and again in each page; `/admin` also requires the admin role.

P4–P8 have no approved specification yet. Each needs its own section here before work starts.

---

## 5. Dragon Lab M1: first light (COMPLETED; PR #5, merge `36dbae5`)

- **Page:** `/dragon-lab` (unlisted, noindex) shows a 3D neon serpent dragon (pure serpent) slithering along a showcase route.
- **Skins** can be switched. **Quality tiers:** Low, Medium and High (resolution, edge smoothing, bloom, mirror reflection on High).
- **Debug and checks:** a stats panel (FPS, draw calls, triangles, GPU objects) and a 30 s benchmark.
- **Resource tracking:** every geometry and material is disposed exactly once, with no GPU leaks on quality or skin switches (tested).
- **Phone framing:** the dragon stays in view on portrait phones (tested).
- **Body:** a head-led trail followed by the body (`bodyPath.ts`), reused by later milestones.

---

## 6. World engine: shared rules for all 3D milestones (APPROVED; D2)

- **Location:** `src/game/world3d/`.
- **Units:** positions in millimetres (integers); angles in 1/65,536 of a turn; ratios as Q16 (65,536 = 1.0).
- **Trigonometry:** a 1,025-entry quarter-sine table with interpolation, within 1/10,000 of `Math.sin` for every angle; CORDIC atan2; exact integer square root.
- **Input frame per tick:**
  - turn −8…8;
  - throttle −8…8;
  - Up, Down and Boost.
  - Encoded in 13 bits and logged only when it changes.
- **Input log:** `{ version, world, size, ticks, changes: [tick, code][] }`. It is validated strictly (version, world, size, increasing ticks, valid codes), with a 90,000-tick (30 min) limit.
- **State hash:** an FNV-1a running hash over the state fields every tick.
- **Golden flights:** scripted flights with recorded hashes are regression fixtures; they must never change without a recorded decision in §2.
- **Collision:** only the engine's simple shapes count. The visual body never affects results.

---

## 7. M2a: Free-flight sandbox (COMPLETED; merged into main at `ce2556d`, PR #6)

### 7.1 As built
- **Page:** `/dragon-lab/flight` (unlisted, noindex).
- **Flight (Air mode):**

  | Setting | Value |
  |---|---|
  | Cruise | 25 m/s |
  | Maximum | 40 m/s |
  | Boost | 52 m/s |
  | Reverse | 5 m/s |
  | Turn | up to 90°/s |
  | Climb or dive | up to 12 m/s |
  | Pitch | ±60° |
  | Visual bank | up to 35° |

  On release, pitch and bank level out within 1.5 s with no overshoot, and speed holds.
- **Sandbox v1:**
  - a square world with a soft edge at ±185 m from the centre (steers the dragon home), a hard edge at ±200 m, and a 150 m ceiling;
  - a hill;
  - a raised deck at 12–15 m;
  - 6 pillars and 4 thin poles;
  - a pool, whose surface acts as floor.
- **Collision:** bump and slide, never stuck; the dragon is steered home at the edge.
- **Head radius:** 0.6 m (12 m dragon) or 1.0 m (20 m dragon).
- **Camera:**
  - a spring chase camera, capped at 55 m/s;
  - pushed out of every solid, never below the floor;
  - look-around by dragging.
- **Controls:**
  - **Keyboard:**

    | Key | Action |
    |---|---|
    | W / S | Speed |
    | A / D or ← / → | Turn |
    | ↑ or Space | Climb |
    | ↓, Shift or C | Descend |
    | E | Boost |
    | P | Pause and resume |
    | R | Restart |

  - **Phone:** a joystick, plus Up, Down and Boost buttons, usable together.
- **Debug panel:**
  - mode, tick, hash, contacts, FPS, draw calls, GPU objects and quality;
  - Replay last 60 s (exactly 60 s, ends on the live hash);
  - Run test flights;
  - 30 s benchmark;
  - size switch (12 m or 20 m).

### 7.2 Acceptance criteria and results

Where the results come from:
- **Automated checks:** local runs and GitHub CI.
- **Device results:** the owner's laptop and iPhone tests, reported with screenshots during PR #6.
- **Independent ChatGPT review:** covered the code. It did not re-measure the device benchmarks.

| # | Criterion | Result |
|---|---|---|
| A1 | Typecheck, tests and build pass; Classic tests unchanged; `engine.ts` untouched | ✅ 104 tests; CI green |
| A2 | Trigonometry within 1/10,000; exact isqrt | ✅ |
| A3 | No float maths, randomness or time in engine files | ✅ (source scan) |
| A4 | 3 recorded 60 s flights give the same hashes in Node and browsers | ✅ `460844fa` / `ef74a4f3` / `5938312f` in Node, Windows Chrome and iPhone 13 Safari (iOS 26.5.2) |
| A5 | Input takes effect on the next tick | ✅ |
| A6 | Levels out within 1.5 s, no overshoot, speed holds | ✅ |
| A7 | 10,000 random 30 s flights: no pass-through, never stuck | ✅ |
| A8 | Camera never inside a solid; no jumps | ✅ (largest move 1.70 m per tick, limit 2) |
| A9 | Keyboard; joystick and buttons together; no scroll or zoom | ✅ (owner) |
| A10 | iPhone Medium ≥ 30 FPS; laptop High ≥ 55 FPS | ✅ iPhone 60.0; laptop High 56.4, Medium 60.0 |
| A11 | GPU objects stable over visits and switches | ✅ 41 geometries / 18 textures |
| A12 | No new packages | ✅ |
| A13 | Owner sign-off | ✅ "it looks good" |

Known limitations: the P3 review follow-ups are **pending, not completed**. They are listed in `Tasks.md` §4 (F1–F7).

---

## 8. M2b: Ground and landing

**Status: APPROVED FOR PLANNING. The implementation plan is awaiting separate owner approval. M2b implementation is NOT authorized.**

> No branch, code, commits or PR until the owner explicitly approves this section and authorizes implementation. On 30 Nov the owner approved the five settings first proposed by Claude (§8.2) and asked for revised criteria B5, B7, B8, B11 and B12. Those revisions are below.

### 8.1 Goal
The dragon can:
- land anywhere walkable and slither along the floor, hill, ramps, deck and pillar tops;
- take off at any moment;
- fall naturally off edges.

The supported parts of the body rest on the ground, nothing snaps between modes, and every gameplay result stays deterministic and integer-based. The head alone decides gameplay collision; the body is visual only.

### 8.2 Settings (all approved by the owner, 30 Nov)

| Setting | Value |
|---|---|
| Normal walking speed | 5 m/s |
| Maximum ground speed | 8 m/s |
| Ground boost | 14 m/s |
| Ground turn rate | 120°/s at full stick |
| Air settings | Unchanged from M2a |
| Backing up on the ground | Up to 2 m/s |
| Steepest walkable slope | 40° |
| Gravity when falling | 10 m/s², at most 30 m/s down (engine: 4 mm/tick² and 600 mm/tick) |
| Landing condition | 15 m/s or slower, or Down held; faster contacts bump and slide |
| Ground speed behaviour | After landing, ease to 5 m/s over about 1 s; releasing the stick holds speed; W toward 8 m/s; boost to 14 m/s while held |

### 8.3 Behaviour
- **Modes:** Air, Ground and Falling, shown in the HUD.
- **Landing:**
  - Ride height blends to the resting height (surface plus head radius) over about 0.3 s.
  - Downward speed is absorbed.
  - Forward speed eases to ground speeds over about 1 s.
- **Ground movement:**
  - turning, then forward movement, following the surface;
  - pillar sides, poles and the deck's edges and underside bump and slide;
  - walking under the deck works.
- **Slopes:**
  - 40° or less is walkable.
  - Steeper slopes act as a wall: the dragon bumps and slides along the face.
  - Landing on a too-steep face slides the dragon down under gravity (Falling) to walkable ground.
  - Steps up to 0.3 m are climbed; drops up to 0.5 m are followed without leaving the ground.
- **Falling:**
  - Starts when the ground ahead drops more than 0.5 m, or when the dragon touches a too-steep face.
  - Gravity builds from zero; forward speed is kept; steering still works.
  - It always ends by landing on walkable ground or by pressing Up.
  - The Air mode is never subject to gravity (assisted flight, D3).
- **Take-off:** Up (↑, Space or the button) on the next tick, whether standing, moving or on a slope. Down on the ground does nothing (reserved for diving in M2c).
- **Body (visual only; the head is authoritative):**
  - **Supported segments**, with a walkable surface directly below them within reach, settle onto it at their own thickness, easing over 0.3–0.5 s and never below the surface.
  - **Unsupported segments**, past the edge of a pillar top, the deck, a ramp's end or a steep face, hang or drape from the last supported segment. They sag naturally under a visual gravity, keep the body's length, and bend smoothly.
  - The whole dragon is never forced onto a surface too small for it. For example, a 12 m or 20 m dragon on a pillar top a few metres wide rests its supported part on top and drapes the rest over the side.
  - In a vertical landing the body keeps its shape, then settles.
- **Camera:** reference framing and blending as in §8.4 (B11). Every M2a collision guarantee is kept.
- **Sandbox v2:**
  - adds Ramp A (about 20°, from the floor onto the deck);
  - Ramp B (about 30°, ending in a 15 m drop);
  - a steep bank (about 55°, too steep).
  - Sandbox v1 is kept unchanged for M2a regression.
- **Replay format:**
  - **Version 1 logs** (`sandbox-v1`) always replay with the original M2a rules on the original sandbox. The engine selects the rules by log version.
  - **Version 2 logs** (`sandbox-v2`) use the M2b rules; the state hash adds the mode and ground state.
  - Input codes are unchanged.

### 8.4 Acceptance criteria (revised 30 Nov; awaiting owner approval)

| # | Criterion | How it is checked |
|---|---|---|
| B1 | Typecheck, tests and build pass; Classic Mode's 16 tests unchanged; `src/game/engine.ts`, `package.json` and the lockfile untouched; no new dependencies | CI and a diff against main |
| B2 | Air rules and speeds unchanged for version 2 flights in Air mode; all M2a behaviour tests pass (see B12 for the replay regression) | Tests |
| B3 | Ground speeds 5 / 8 / 14 m/s, backing up 2 m/s and turning 120°/s at full stick, all within 1% | Tests |
| B4 | No snapping: during landing, take-off, steps and the start of falling, the head's height changes per tick by no more than its vertical speed allows (a set limit, tested); speed changes ease, never jump | Tests over every transition, plus the stress test |
| B5 | **Body on surfaces, pillars and edges (visual only):** (a) Within 0.5 s of the dragon stopping, every *supported* segment rests on the surface below it, within 10% of its thickness, on the floor, hill, ramps, deck and pillar tops. (b) No segment is ever below a walkable surface, and no draped segment passes inside the solid it hangs from. (c) *Unsupported* segments hang or drape from the last supported one: neighbouring segments stay within ±5% of their normal spacing and bend no more than 30° between neighbours. (d) On a pillar top narrower than the dragon, only the supported part rests on top and the rest drapes; this is tested for both 12 m and 20 m. (e) The head alone decides gameplay collision; body settling never changes a result | Visual-layer tests (floor, hill, Ramp A, deck edge, Ramp B's drop, a narrow pillar top, both sizes), plus your visual check on laptop and iPhone |
| B6 | Slopes up to 40° are walkable; the steep bank can't be climbed and the dragon slides along it; landing on a too-steep face slides down to walkable ground | Tests |
| B7 | **Reproducible stress test:** (a) 10,000 mixed runs (flying, landing, walking, ramps, hill, deck, pillar tops, under the deck, falling, take-off, both sizes), each 30 s, driven by a seeded generator: run *i* uses seed *base + i*, and the base seed is fixed in the test and printed. (b) Pass condition: the dragon never goes below a surface or inside a solid, and is never stuck (in Ground or Air with throttle forward it covers at least a set distance in every 1 s window, unless it is held against a wall while turning away). (c) On any failure the test reports the seed, run index, size, tick, mode, position, speed, vertical speed, heading, current input and the run's full input log. (d) Setting the run index (for example `STRESS_RUN=1234`) replays that run alone and reproduces the identical failure, because the engine is deterministic | Stress test; reproduction checked by deliberately breaking a rule during development and confirming the reported seed reproduces it |
| B8 | **Falling always resolves.** (a) Falling starts smoothly at every edge or steep face: vertical speed starts at 0. (b) The longest possible fall is calculated from the world, not guessed. The drop height *H* is the highest walkable surface in sandbox v2 (currently the tallest pillar top, 60 m) minus the lowest walkable surface (the floor or pool surface at 0 m). With gravity *g* = 10 m/s² and terminal speed *v* = 30 m/s, the fall time is *t* = √(2H/g) if H ≤ v²/2g (45 m), otherwise *t* = v/g + (H − v²/2g)/v. For H = 60 m that is 3.0 + 0.5 = 3.5 s. The limit is *t* plus 1 s for sliding down a steep face: 4.5 s, or 225 ticks. The test computes this from the world data, so changing the world updates the limit. (c) In every stress run and scripted test, every Falling episode ends in Ground (landed on walkable ground) or Air (Up pressed) within that limit. (d) While Falling, the dragon is never stationary: its height decreases every tick unless Up is pressed | Tests plus the stress test |
| B9 | Take-off on the next tick when standing, moving or on a slope | Tests |
| B10 | Landing rules as in §8.2: lands at 15 m/s or slower, or with Down held; faster contacts bump and slide | Tests |
| B11 | **Camera.** (a) Reference framing, behind and above the head and looking ahead of it: **Air:** 1.6 × length back, 0.5 × length up (12 m dragon: 19.2 m back, 6 m up; 20 m dragon: 32 m back, 10 m up) — unchanged from M2a. **Ground:** 1.2 × back, 0.35 × up (12 m: 14.4 m back, 4.2 m up; 20 m: 24 m back, 7 m up). **Falling:** 1.4 × back, 0.6 × up, looking slightly down toward the landing area (12 m: 16.8 m back, 7.2 m up; 20 m: 28 m back, 12 m up). (b) Steady state: after 2 s of steady movement away from solids, the camera is within 15% of its reference offset. (c) Blending: on every mode change the framing moves from the old reference to the new one over 0.6–1.0 s, continuously and without overshooting by more than 10% of the difference. (d) Smoothness, with no visible jumps: the camera's speed never exceeds the M2a cap (55 m/s); its viewing direction turns no faster than 180°/s; and its velocity changes by no more than 1.5 m/s per tick except while being pushed out of a solid. (e) Collision protection from M2a is kept: never inside a solid and never below the ground (with 1.2 m clearance). (f) The head is always inside the camera's view. (g) Visual check on laptop and iPhone at both sizes: landing, walking up Ramp A, falling off Ramp B, take-off, and passing pillars | Camera tests over the scripted transitions and the B7 stress runs; your visual check on both devices. Numeric limits change only with your approval |
| B12 | **Replay (versions 1 and 2).** (a) The actual M2a replay regression tests are kept, not just the three codes: the golden-hash test for `460844fa` / `ef74a4f3` / `5938312f`, the bump checks, the one-tick-change check, the encode/decode and validation tests, the session tests (replay from start, Replay last 60 s, playback), and the M2a stress flights. All run on version 1 logs and must pass unchanged. (b) Version 1 logs always use the original M2a rules and sandbox v1. (c) Version 2 replays the new ground mechanics deterministically: three new scripted v2 flights (landing and walking; Ramp A onto the deck, falling off an edge and take-off while moving; landing on a pillar top, walking off and the steep bank) have golden codes, and replay twice gives the same hash. (d) Replay last 60 s ends on the live hash in Air, Ground and Falling. (e) Run test flights shows all six codes (three v1, three v2), which must match in Node, laptop Chrome and iPhone 13 Safari | Tests; your devices |
| B13 | iPhone 13 Medium ≥ 30 FPS and laptop High ≥ 55 FPS, with actual numbers reported; no quality reduction without a documented trade-off and your approval | 30 s benchmark on your devices |
| B14 | The three-person test is completed with the checklist, and you sign off on landing, walking, slopes, take-off and the camera | Your notes in the PR |

### 8.5 Out of scope
- Swimming (M2c), cars and apples (M2d), Golden Gate (M3), sound, server work, Android.
- The M2a P3 follow-ups.
- Any change to Classic Mode, `engine.ts`, `package.json` or dependencies.

---

## 9. Later milestones (PROPOSED, not specified)

M2c, M2d, M3–M7 and Platform track P4–P8 are outlined in `Plan.md`. None has an approved specification. Each must get its own section here, with scope and acceptance criteria approved by the owner, before any implementation.
