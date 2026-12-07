# Snake Race Arena: Specification

> **What this file is:** how each system must behave, including rules, controls, edge cases, determinism, security, performance and acceptance criteria. Each milestone has its own section.
> **Only sections marked APPROVED may be implemented.** Vision and roadmap are in [`Plan.md`](./Plan.md); progress is in [`Tasks.md`](./Tasks.md).
> **Approved decisions are never changed silently.** Every change is added to §2 with its date, reason and the owner's approval.
>
> Last updated: 7 Dec 2026 · main at `cd589b4`

## Contents

1. Global requirements
2. Decision and change log
3. Classic Mode (COMPLETED)
4. Platform: accounts and security (COMPLETED parts)
5. Dragon Lab M1: first light (COMPLETED)
6. World engine: shared rules for all 3D milestones (APPROVED)
7. M2a: Free-flight sandbox (COMPLETED; merged into main at ce2556d)
8. M2b: Ground and landing (COMPLETED; merged into main at 99d73ff)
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
| 30 Nov | — | M2b criteria refined after independent review of PR #7: B4 gets explicit per-tick rules derived from the 20 ms tick, approved speeds, gravity and M2a rates; B5 defines support (walkable tops directly beneath, within 0.5 m reach; nothing overhead), support while moving, settling within 0.5 s, and no penetration; B7 gets explicit stuck thresholds (0.5 × E free, 0.2 × E with contact, windows under 1 m not judged). Landing now stops exactly at resting height (no 0.3 s blend), and forward speed eases at the M2a brake rate. M2b remains APPROVED FOR PLANNING only | Independent ChatGPT review findings | Owner |
| 30 Nov | — | Further refinement before applying: B8's maximum fall time now accounts for a positive starting vertical speed from uphill slopes (u = 280 mm × tan 40°), is derived from the world's height range, g, terminal speed and a 1 s steep-face allowance, and is tested from uphill, flat and downhill edges. B7 contact is counted per tick (requirement 0.5 × E_free + 0.2 × E_contact), so a brief collision can't relax a whole window, and the checker is unit-tested. Vertical walls never start Falling | Owner review of the PR #7 patch | Owner |
| 30 Nov | — | PR #7 merged at `b559483`. M2b plan and B1–B14 approved and implementation authorized ("approve M2b plan and authorize implementation") | — | Owner |
| 30 Nov | — | M2b implementation delivered for review on `m2b/ground-and-landing`. Interpretations and known gaps are listed in §8.6 (items 1–14) | Implementation | Superseded by the corrected delivery below |
| 30 Nov | — | M2b corrections after the independent review (B2, B4, B5, B7, B11) delivered for another review. Interpretations and the two decisions needed are listed in §8.6 (items 1–13) | Independent review of the first delivery | **Pending owner** |
| 30 Nov | — | Approved clarifications C1 (B2 precedes B4 (a) for unchanged M2a Air collision resolution only; exceptions reported separately) and C2 (B5: 0.5 m is the support-detection range; supported only when reachable within the 30° bend limit, otherwise drape). Original criteria text unchanged (§8.6) | Owner decision on the second delivery | Owner |
| 30 Nov | — | B7 judge corrected to unsigned travel (reverse movement counts as distance; no window excused). The 10,000-run stress test now fails on windows holding a reversal asked for by the stress input; owner decision needed (§8.6 item 3) | Independent review of v3 | Decided by C3 (1 Dec) |
| 1 Dec | — | Clarification C3 (B7): a window with forward and reverse travel is measured as the sum of its movement phases' displacements; a phase begins only when the direction of commanded travel changes; collisions, slides, wall contact and steering never start one. Thresholds unchanged; no exemption (§8.6) | Owner (proposed clarification, implemented for review) | Owner to confirm after independent review |
| 1 Dec | — | C3 implementation corrected after the independent review of v5: a reversal starts a phase only if the input drove it (every speed change since the input asked to turn round was by the speed rules, toward the asked direction), so a collision can never be taken for one, even when the input already asks for that direction; the return from a collision-induced reversal starts none (§8.6 C3) | Independent review of v5 | Owner to confirm after independent review |
| 1 Dec | — | C3 implementation corrected after the independent review of v6: a turn is the input's only when every tick's speed is exactly the speed rules' (checked on every stress tick against an independent statement of the rules: Ground B4 (g); Air the M2a +6 / −8 rules); any other speed change voids the turn and its automatic return (§8.6 C3) | Independent review of v6 | Owner to confirm after independent review |
| 1 Dec | — | Proposed (not implemented): judge B7 windows that are mixed or falling too, leaving out only E < 1 m (independent review of v6). The approved B7 (c) leaves them out; changing it needs the owner (§8.6 item 3) | Independent review of v6 | **Pending owner** |
| 1 Dec | — | Owner decisions on the M2b open items: C3 and its implementation accepted (the phase count is diagnostic only); B7 windows by mode: **Option A**, B7 (c) unchanged, mixed and falling windows reported and not judged, with run 2659 (seed 20,263,789, 20 m, window ending at tick 849, D = 1,155 mm against 1,174 mm) disclosed; the 369 take-off ticks counted under C1, C1's scope unchanged; part-stick, boost while reversing and the Ground speed crossing zero accepted as built (§8.6) | Owner review of v7 | Owner |
| 1 Dec | — | **Clarification C4 (B11 f):** the head must be actually visible; solid geometry must not hide it completely, and being inside the view frustum is not enough. Targets ("guard today's figures"): no hidden tick in the scripted flights; walking off the deck's far edge, longest hidden stretch ≤ 0.75 s; 10,000 stress runs, hidden on ≤ 1.5% of ticks and for ≤ 6 s at a time. The (d) limits and other B11 thresholds are unchanged (§8.6 C4) | Owner's iPhone report: the dragon hidden behind the deck and ramps | Owner |
| 2–3 Dec | — | Camera line of sight corrected after independent reviews: vertical segments, near-vertical cylinder edges, non-finite inputs and the contact policy, invalid size, mode or follow rate, the follow rate checked for version 1 only, and exact contact along a cylinder's side. No criterion changed (§8.6 C4) | Independent reviews | Owner (each correction authorized) |
| 3 Dec | — | M2b merged into main at `99d73ff` (PR #8: the 22 engine commits of `m2b/ground-and-landing-v7` and 7 camera commits). Not COMPLETED: B11 (g), B12 (e), B13 and B14 are pending (`Tasks.md` §3.3) | — | Owner |
| 7 Dec | — | M2b device checks run by the owner (results in `Tasks.md` §3.3 and §6): the six codes match on laptop Chrome and iPhone 13 Safari (B12 e); camera visual check passed at both sizes (B11 g); benchmarks accepted as a pass by the owner (B13: laptop High 54.3 / 58.1 / 58.5 FPS, mean 57.0; iPhone 13 Medium 59.6–60.0 FPS); three-person test done and feel signed off (B14) | Owner device testing | Owner |
| 7 Dec | — | Owner confirmations: the independent reviews are complete (v7, v8.1–v8.4 and the PR preparation, findings addressed); the remaining §8.6 interpretations (items 2, 4–10 and 12–13) are accepted as built. **M2b is COMPLETED** | — | Owner |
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

**Status: APPROVED. The plan and criteria B1–B14 were approved and implementation was authorized by the owner on 30 Nov. Merged into main at `99d73ff` (PR #8, 3 Dec). COMPLETED (7 Dec): device checks passed and the owner signed off (`Tasks.md` §3.3).**

> History: on 30 Nov the owner approved the five settings first proposed by Claude (§8.2), had criteria B4, B5, B7, B8, B11 and B12 revised and refined, then approved the plan and authorized implementation.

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
  - On the contact tick the head stops exactly at its resting height (the surface plus the head radius). It never sinks into the surface and is never lifted afterwards, so no height correction is needed later.
  - Downward speed is absorbed: vertical speed becomes 0, or the surface's own vertical rate on a slope.
  - Forward speed eases to ground speeds at the M2a brake rate (20 m/s²): from 15 m/s to 5 m/s takes 0.5 s; from 40 m/s, landing with Down held, about 1.75 s.
- **Ground movement:**
  - turning, then forward movement, following the surface;
  - pillar sides, poles and the deck's edges and underside bump and slide;
  - walking under the deck works.
- **Slopes:**
  - 40° or less is walkable.
  - Steeper slopes act as a wall: the dragon bumps and slides along the face.
  - Landing on a too-steep face, that is meeting the landing condition while descending onto a slope steeper than 40° such as the steep bank, slides the dragon down under gravity (Falling) to walkable ground. Vertical walls (pillar sides, the deck's edges and underside) never start Falling; they bump and slide as in M2a.
  - Steps up to 0.3 m are climbed as if they were a short 40° ramp, so a 0.3 m step needs at least 0.36 m of travel and is never climbed in a single tick. Drops of up to 0.5 m are followed in Ground mode, descending under the falling rule (gravity), never instantly.
- **Falling:**
  - Starts when the ground ahead drops more than 0.5 m, or when the dragon touches a too-steep face.
  - Vertical speed starts from the head's vertical speed on its last ground tick (0 on flat ground, slightly downward when leaving a downhill slope), then gravity adds to it each tick. Forward speed is kept, and steering still works.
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

### 8.4 Acceptance criteria (approved 30 Nov)

| # | Criterion | How it is checked |
|---|---|---|
| B1 | Typecheck, tests and build pass; Classic Mode's 16 tests unchanged; `src/game/engine.ts`, `package.json` and the lockfile untouched; no new dependencies | CI and a diff against main |
| B2 | Air rules and speeds unchanged for version 2 flights in Air mode; all M2a behaviour tests pass (see B12 for the replay regression) | Tests |
| B3 | Ground speeds 5 / 8 / 14 m/s, backing up 2 m/s and turning 120°/s at full stick, all within 1% | Tests |
| B4 | **No snapping: explicit per-tick rules.** All values are engine units. One tick is 20 ms. *vy* is vertical speed in mm per tick, and *Δy* is the head's height change in one tick. Every rule follows from the approved speeds, gravity and the 20 ms tick; none is a free threshold. (a) **Every mode, every tick:** height changes only through vertical speed: Δy = vy (after this tick's update). The only exception is a surface pushing the head out, and that only cancels movement made into the surface during the same tick, so it can never move the head further than vy. (b) **Air (unchanged from M2a):** \|vy\| ≤ 240 mm/tick (12 m/s), and vy changes by at most 12 mm/tick per tick (the M2a climb acceleration, 30 m/s²). (c) **Ground:** \|Δy\| ≤ h × tan 40°, where *h* is the horizontal distance moved this tick (at most 280 mm at 14 m/s, so \|Δy\| ≤ 235 mm). Steps up to 0.3 m follow the same rule. Drops of up to 0.5 m follow rule (d). (d) **Falling and the start of a fall:** each tick vy decreases by exactly 4 mm/tick (10 m/s² × 20 ms × 20 ms) until it reaches −600 mm/tick (30 m/s). The first falling tick starts from the head's vertical speed on its last ground tick (which may be upward when leaving an uphill slope; see B8), so the first tick's height change differs from that speed by exactly 4 mm (a 4 mm drop on flat ground). (e) **Landing tick:** the head moves at most \|vy\| and stops exactly at the surface plus the head radius; vy then becomes 0, or the surface's rate on a slope. There is no later correction. (f) **Take-off:** vy starts from the ground's vertical speed and rises by at most 12 mm/tick per tick (rule b), so the first take-off tick lifts the head by at most that speed plus 12 mm. (g) **Forward speed:** it changes by at most 8 mm/tick per tick, the M2a brake rate (20 m/s²), in every mode change; acceleration is at most 6 mm/tick per tick, the M2a rate. Changes of slope (for example floor to ramp) may change vy at once, because that is geometry, but never Δy beyond rule (c). *Approved clarification C1 (30 Nov, §8.6): B2 takes precedence over (a) for unchanged M2a Air collision resolution only.* | Unit tests check (a)–(g) on every transition in the scripted flights and on every tick of the B7 stress runs |
| B5 | **Body on surfaces, pillars and edges (visual only; the head alone decides gameplay).** Definitions: each body segment (ring) has a thickness *r* (its radius at the current size). A segment is **supported** when a walkable surface lies *directly beneath its centre*, with the surface top below the centre, and within reach: the gap between the bottom of the segment and the surface top is at most 0.5 m (the same drop the head follows without falling). Only walkable tops count: the floor, pool surface, hill, ramps, deck **top** and pillar **tops**. Anything above the segment's centre never counts, so the deck overhead is not support when walking underneath it, and the deck's underside is never walkable. (a) **While moving and while still:** every supported segment rests on its supporting surface at its own thickness, with its centre at surface + r, within 10% of r, on every rendered frame, including steady movement over the floor, hill and ramps. (b) **Settling:** when a segment *becomes* supported (after landing, or when a hanging segment sags within reach), it reaches surface + r (within 10% of r) within 0.5 s and then stays there, as in (a), for as long as it is supported. (c) **Unsupported segments** (past a pillar's edge, the deck's edge, Ramp B's drop or a steep face) hang or drape from the last supported segment. They sag under a visual gravity of 10 m/s², keep their normal spacing within ±5%, bend no more than 30° between neighbours, and become supported when they sag within reach of a surface. (d) **No penetration** in Ground and Falling: no segment ever reaches below the walkable surface beneath it (more than 10% of r), and no segment's centre is closer than 0.9 r to the inside of any solid (pillar, deck, ramp or bank). A draping segment is placed outside the edge it hangs over. (e) **Narrow tops:** on a pillar top narrower than the dragon, only the segments above the top are supported and the rest drape over the side. Tested at 12 m and 20 m. (f) Body placement never changes any gameplay result or hash. *Approved clarification C2 (30 Nov, §8.6): the 0.5 m is the support-detection range; a ring is supported only when its resting place is reachable within the 30° bend limit, otherwise it drapes.* | Visual-layer tests on the floor, hill, Ramp A while moving, walking under the deck, deck edge, Ramp B's drop and a narrow pillar top, at both sizes; plus your visual check on laptop and iPhone |
| B6 | Slopes up to 40° are walkable; the steep bank can't be climbed and the dragon slides along it; landing on a too-steep face slides down to walkable ground | Tests |
| B7 | **Reproducible stress test.** (a) 10,000 mixed runs (flying, landing, walking, ramps, hill, deck, pillar tops, under the deck, falling, take-off, both sizes), each 30 s, driven by a seeded generator: run *i* uses seed *base + i*, and the base seed is fixed in the test and printed. (b) Never below a surface or inside a solid. (c) **Never stuck, with explicit thresholds.** Each run is checked in 1 s windows (50 ticks) that are entirely in Air or entirely in Ground; falling is covered by B8. For each window, the expected distance *E* is the sum of the dragon's own speed over the 50 ticks, the distance it would cover moving straight. Windows with E < 1 m (hovering, standing or stopping) are not judged. **Contact is counted per tick, not per window.** A *contact tick* is a tick on which the engine pushed the head out of a solid, slid it along a too-steep face, or steered or clamped it at the world edge (the engine already counts these). Each window's expected distance is split into *E_free*, the sum of own speed over ticks without contact, and *E_contact*, the sum over contact ticks, so E = E_free + E_contact. The required straight-line displacement from the start to the end of the window (3D in Air, horizontal in Ground) is **at least 0.5 × E_free + 0.2 × E_contact**. A single brief collision therefore lowers the requirement only by the distance of those few ticks. A dragon that is mostly stuck fails whether it touched a wall briefly (most of the window is judged at 0.5) or constantly (it covers far less than 0.2 × E). Why these numbers: at the fastest turn rates, a full-stick circle covers 0.90 × E in Air (90°/s) and 0.83 × E on the ground (120°/s), so 0.5 leaves margin for speed changes. A slide along a wall is expected to cover well over 0.2 of its distance, while a pinned dragon covers almost none. This expectation is to be confirmed by the stress test, and the thresholds change only with your approval. **The checker itself is unit-tested** with constructed windows: (i) free movement with one contact tick and almost no displacement must fail; (ii) a dragon pinned against a wall for the whole window must fail; (iii) a genuine slide along a wall and a turn away from it must pass; (iv) a full-stick circle with no contact must pass. (d) On any failure the test reports the seed, run index, size, tick, mode, position, speed, vertical speed, heading, current input, window figures (E and displacement) and the run's full input log. (e) Setting the run index (for example `STRESS_RUN=1234`) replays that run alone and reproduces the identical failure, because the engine is deterministic | Stress test; reproduction checked by deliberately breaking a rule during development and confirming the reported seed reproduces it |
| B8 | **Falling always resolves.** (a) Falling starts smoothly: vertical speed starts from the head's vertical speed on its last Ground tick and then follows B4 (d). That speed is 0 on flat ground, can be negative leaving a downhill slope, and can be **positive leaving an uphill slope** (for example walking off the top end of Ramp B). Falling that starts from landing on a too-steep face always starts with vertical speed ≤ 0, because landing requires descending. (b) **The longest possible fall is derived from the world and the approved constants, not hard-coded:**<br>• *H* = the highest walkable top in the world minus the lowest walkable top (sandbox v2 today: tallest pillar 60 m − floor or pool 0 m = 60 m).<br>• *g* = 4 mm/tick² (10 m/s²); *v* = 600 mm/tick (30 m/s, terminal).<br>• *u* = the largest permitted upward Ground vertical speed = maximum ground speed per tick × tan 40° = 280 mm × tan 40° ≈ 235 mm/tick (11.7 m/s).<br>• Rise before falling: *t_up* = u / g ≈ 58.7 ticks, gaining *u² / 2g* ≈ 6.9 m.<br>• Total drop *D* = H + u² / 2g ≈ 66.9 m.<br>• Fall time from rest through *D*: *t_down* = √(2D / g) if D ≤ v² / 2g (45 m); otherwise v / g + (D − v² / 2g) / v ≈ 150 + 36.5 = 186.5 ticks.<br>• Allowance for sliding down a steep face: 50 ticks (1 s).<br>• Allowance for integer stepping: 2 ticks.<br>• **Limit** = ⌈t_up + t_down⌉ + 50 + 2 ≈ 298 ticks (5.96 s) for sandbox v2 today.<br>The test computes the limit from the world data and these constants every run, so a change to the world or the approved constants updates it automatically; 298 is only today's result. (c) Every Falling episode, in the scripted tests and in every B7 stress run, ends in Ground (landed on walkable ground) or Air (Up pressed) within the limit. Scripted tests cover: walking off a flat edge (deck edge, pillar top); walking off an uphill slope with positive vertical speed (the top end of Ramp B, at walking and boost speed); walking off a downhill slope; landing on the steep bank and sliding down; and pressing Up mid-fall. (d) While Falling and Up is not pressed, vertical speed decreases by exactly 4 mm/tick every tick until terminal speed. So after at most u / g ticks the head descends on every tick and can never stay in Falling indefinitely | Tests plus the stress test |
| B9 | Take-off on the next tick when standing, moving or on a slope | Tests |
| B10 | Landing rules as in §8.2: lands at 15 m/s or slower, or with Down held; faster contacts bump and slide | Tests |
| B11 | **Camera.** (a) Reference framing, behind and above the head and looking ahead of it: **Air:** 1.6 × length back, 0.5 × length up (12 m dragon: 19.2 m back, 6 m up; 20 m dragon: 32 m back, 10 m up) — unchanged from M2a. **Ground:** 1.2 × back, 0.35 × up (12 m: 14.4 m back, 4.2 m up; 20 m: 24 m back, 7 m up). **Falling:** 1.4 × back, 0.6 × up, looking slightly down toward the landing area (12 m: 16.8 m back, 7.2 m up; 20 m: 28 m back, 12 m up). (b) Steady state: after 2 s of steady movement away from solids, the camera is within 15% of its reference offset. (c) Blending: on every mode change the framing moves from the old reference to the new one over 0.6–1.0 s, continuously and without overshooting by more than 10% of the difference. (d) Smoothness, with no visible jumps: the camera's speed never exceeds the M2a cap (55 m/s); its viewing direction turns no faster than 180°/s; and its velocity changes by no more than 1.5 m/s per tick except while being pushed out of a solid. (e) Collision protection from M2a is kept: never inside a solid and never below the ground (with 1.2 m clearance). (f) The head is always inside the camera's view. (g) Visual check on laptop and iPhone at both sizes: landing, walking up Ramp A, falling off Ramp B, take-off, and passing pillars | Camera tests over the scripted transitions and the B7 stress runs; your visual check on both devices. Numeric limits change only with your approval |
| B12 | **Replay (versions 1 and 2).** (a) The actual M2a replay regression tests are kept, not just the three codes: the golden-hash test for `460844fa` / `ef74a4f3` / `5938312f`, the bump checks, the one-tick-change check, the encode/decode and validation tests, the session tests (replay from start, Replay last 60 s, playback), and the M2a stress flights. All run on version 1 logs and must pass unchanged. (b) Version 1 logs always use the original M2a rules and sandbox v1. (c) Version 2 replays the new ground mechanics deterministically: three new scripted v2 flights (landing and walking; Ramp A onto the deck, falling off an edge and take-off while moving; landing on a pillar top, walking off and the steep bank) have golden codes, and replay twice gives the same hash. (d) Replay last 60 s ends on the live hash in Air, Ground and Falling. (e) Run test flights shows all six codes (three v1, three v2), which must match in Node, laptop Chrome and iPhone 13 Safari | Tests; your devices |
| B13 | iPhone 13 Medium ≥ 30 FPS and laptop High ≥ 55 FPS, with actual numbers reported; no quality reduction without a documented trade-off and your approval | 30 s benchmark on your devices |
| B14 | The three-person test is completed with the checklist, and you sign off on landing, walking, slopes, take-off and the camera | Your notes in the PR |

### 8.6 As built, interpretations and decisions (as merged into main at `99d73ff`)

Nothing in this section changes an approved criterion or threshold. The two approved clarifications below are recorded as clarifications of B4 and B5, not as edits of their text in §8.3; every other item says what the implementation does where §8.3–8.4 left room for interpretation, and needs the owner's confirmation before M2b is COMPLETED. (Revised after the independent review of the first delivery: the earlier exemptions for the neck, for hanging-ring gaps, for forward/reverse windows and for the head leaving the view have been removed.)

**Approved clarifications (owner, 30 Nov 2026, after the second delivery).**

- **C1. B2 takes precedence over B4 (a) for unchanged M2a Air collision resolution only.** The unchanged M2a Air collision behaviour is preserved. A vertical displacement caused by the unchanged M2a Air collision resolution is a narrow, explicitly identified exception to B4 (a). It does not extend to ramps, Ground, Falling or landing: on those ticks B4 (a) is fully enforced, as it is for all new M2b movement and collision logic. Each exception is reported separately.
  - *As built:* every Air tick (a tick whose rules are Air, take-off ticks included) falls in exactly one of six classes, decided in this order: `landing` (B4 in full), `ramp` (a ramp or the bank within reach; resolved by the rules 2 contacts; B4 in full), `m2a` (identical to the M2a engine; B4 (a) holds), `m2aVertical` (identical to the M2a engine; M2a's own collision moved the head vertically beyond B4 (a): exception C1), `reversing` (the listed exception in item 2; positions identical to M2a; B4 (a) holds) and `reversingVertical` (both exceptions on one tick). A C1 tick must show an M2a collision (the twin's contact count rises), or the run fails.
  - *Result, 10,000 stress runs:* 8,796,211 Air ticks = landing 22,300 + ramp 33,473 + m2a 8,603,144 + m2aVertical 92,252 + reversing 45,042 + reversingVertical 0. Exception C1 on 92,252 ticks, by M2a surface: floor or hill 92,101, deck top 73, deck underside 57, pillar or pole top 21; largest vertical move beyond the vertical speed 768 mm; 369 of the 92,252 are take-off ticks (M2a's floor lifting the head over rising ground; the vertical speed itself starts from the ground's, B4 f). C1 itself is approved (30 Nov); counting these 369 take-off ticks under it is the implementation's reading, reported to the owner on 30 Nov and not separately confirmed: it stays an open owner confirmation (if take-off ticks are excluded from C1, these 369 ticks fail B4 (a)). First example: run 1 (seed 20,261,131, 20 m) tick 556, the hill lifting the head 157 mm with vertical speed 0.
  - *Owner decision (1 Dec):* the 369 take-off ticks count under C1; C1's scope is unchanged.
  - *Reconciliation of the earlier report:* the second delivery's report gave 8,695,396 "identical to M2a" (this is `m2a` + `m2aVertical`; the 92,252 are part of it) and described 45,042 ticks as "ramps, landings or the exception". That description was wrong: 45,042 is the `reversing` class alone; ramps and landings are the remaining 55,773 (33,473 + 22,300).
- **C2. B5: the 0.5 m distance is the support-detection range.** It is not a requirement to force every ring into a supported position. A ring counts as supported only when its surface is geometrically reachable as a supporting surface without breaking the 30° bend limit; otherwise the body drapes naturally over the edge. The 30° maximum bend, the ±5% spacing, the 10% resting tolerance for supported rings and the no-penetration requirement are unchanged.
  - *As built:* a ring with a walkable top within 0.5 m below it is *in support range*. It is *supported* when the ring before it rests (or is the head), or, that ring hanging, when a resting place exists one spacing from it, at the resting height of its own place, clear of solids, whose segment turns by at most 30° from the segment before. The same function (`supportedAt`) decides it in the body placement and in the tests. Hanging rings above a surface turn toward level early enough that the rings after them can level out, 30° per ring, before reaching it; a ring that cannot clear an edge within the bend limit moves the hanging ring before it.
  - *Result:* every B5 scenario passes every rule on every ring and frame at both sizes, with explicit tests for walking off the deck's far edge and off Ramp B's 15 m drop, and unit tests of the definition.
- **C3. B7: intentional reversals within a stress window (owner, 1 Dec 2026; sent as a proposed clarification and implemented as written for review).** A 50-tick window containing both forward and reverse travel is not measured as one signed start-to-end displacement. It is divided into consecutive movement phases; a new phase begins only when the direction of commanded travel changes between forwards and reverse. A collision, slide, wall contact or automatic steering response does not start a new phase. Each phase's displacement magnitude is measured from its beginning to its end (3D in Air, horizontal on the Ground); the window's measured displacement D is their sum. The per-tick contact accounting and thresholds are unchanged: D ≥ 0.5 × E_free + 0.2 × E_contact; a window is excluded only when E_free + E_contact is below 1 m. All windows remain subject to judgment, including those with intentional reversals; there is no reversal exemption.
  - *As built (v7, after the independent review of v6; the turning-point reading was agreed by the independent review of v5; owner to confirm):* a new phase begins at the actual turning point (the end of the tick before the travel changes direction) of a reversal the input drove; braking distance stays in the phase before it. The engine changes the dragon's own speed only through the speed rules — no collision, slide, edge clamp or steering changes it — and the stress checker now asserts this on every tick of every run against an independent statement of the rules (`testkit/speedRules.ts`: Ground B4 (g), towardSpeed, brake 8 and speed up 6, crossing zero only through a tick at 0; Air the unchanged M2a rules, +6 toward a faster target and −8 toward a slower one, the back throttle at 8 either way; falling holds the speed). A reversal is driven by the input when every tick's speed, from the tick the input asked to turn round (throttle sign; boost asks for forwards) to the tick the travel changes direction, is exactly the speed rules' result. Any other speed, however small the change (a collision taking +8 to −6, or stopping the dragon dead), means no turn is the input's until the input asks anew: not that reversal, not the rest of that turn (a collision's effect can outlast the contact tick), and not the automatic return. The phase also keeps its direction, so a return never starts a phase. A collision that turns the heading (sliding, steering along a wall) changes the direction of the displacement, not the speed, and never starts a phase. No contact tick is left out; the state of a turn carries over from one window to the next. (v6 accepted any speed change within the per-tick limits, so +8 → −6 at a contact could start a phase; shown with the v6 code in the stress report.) Placing the boundary at the tick the input changes instead would fail legitimate reversals, because the dragon keeps braking forwards for up to 37 ticks inside the new phase (measured on the v5 judge: 321 of the first 1,000 stress runs).
  - *Result (v7):* the judge's unit tests (24) and the actual-engine tests (10, `stuckEngine.test.ts`) all pass. They include the mandatory cases (pinned movement, wall bouncing, wall sliding, turning away, full-stick circles, brief contacts, rocking in a pocket, turning round while held) and: the engine's speed is the speed rules' on every tick into a pillar at 8, 40, 100 and −40 mm/tick in Air and Ground with any throttle; Ground at +8 into a pillar with backing up asked for turns +8 → 0 → −6 by the rules, the phase at the turning point, not at the contact; the same with +8 → −6 injected starts no phase (Ground and Air); the automatic return after an injected collision-induced reversal starts no phase (Ground and Air); Air reversals follow the M2a rules in both directions (forwards → back at 8; back → forwards at 6) with the boundary at the turning point, and the version 1 (M2a) engine turns round with exactly the same speeds. The 10,000-run stress test passes, with the speed-rules check on every tick (figures in the stress report). The injected floor fault is still caught and reproduced alone with `STRESS_RUN=<i>`.
  - *Owner decision (1 Dec):* C3 and its implementation are accepted; the phase count is diagnostic only.
- **C4. B11 (f): the head genuinely visible (owner, 1 Dec 2026).** Being inside the camera's view frustum is not enough: the head must be actually visible, and solid geometry must not hide it completely. Targets set by the owner the same day ("guard today's figures"): in the scripted flights the head is never hidden; walking off the deck's far edge (12 m and 20 m), it is hidden for at most 0.75 s at a time; over the 10,000 stress runs it is hidden on at most 1.5% of ticks and for at most 6 s at a time. The (d) limits and every other B11 threshold are unchanged.
  - *How hidden is measured:* on a tick the head counts as hidden when the camera's lines of sight to five points on it are all blocked by the engine's solid shapes: the point nearest the camera and points 0.9 R above, below, left and right of its centre. The measure is conservative: every tick on which those shapes hide the head completely is counted, and some on which a sliver is still visible are counted too (about 3% of hidden ticks in a 1,000-run check), so the results are upper bounds. The dragon's own body and the rendered meshes are not considered.
  - *As built (version 2 camera only; version 1 keeps the M2a camera, item 12):* `lineHit` tests lines of sight against the pillars, poles, deck, ramps and bank, hill and floor; a segment is blocked only where it meets a solid over a positive length, including running exactly along a face. When a solid hides the head from the wanted place or from the camera, now or 0.5 s ahead, the camera aims for the best clear place it can reach in a straight line without passing through a solid or within 0.5 dragon lengths of the head, and brakes so as not to come closer while doing so (and for 1 s after). While the view is clear nothing changes. Invalid input (non-finite values, a size other than 12 or 20, a mode other than 0, 1, 2 or absent, or, for version 1, a follow rate that is not positive and finite) skips the camera step and keeps its last valid state.
  - *Result (main `99d73ff`):* scripted flights 0 hidden ticks; deck edge longest 0.62 s (12 m) and 0.54 s (20 m); stress runs hidden on 1.445% of ticks, longest 5.68 s (v7: 2.1 s and 3.5 s at the deck edge, 2.253% and 11.5 s in the stress runs); the head inside every view on every tick; the (d) limits held. The camera's extra computing cost is tracked as `Tasks.md` F13.

**Engine (rules 2, sandbox v2).** Integer-only, deterministic; version 1 logs replay with the unchanged M2a rules on sandbox v1 (all M2a tests pass unchanged). Golden codes of the three v2 flights: `land-and-walk` `f2ab1a7a`, `ramp-deck-edge-takeoff` `dc9c4098`, `pillar-top-and-steep-bank` `82fe3cd7`. The 10,000-run v2 stress test (base seed 20,261,130; longest possible fall 298 ticks) passes every rule on every tick, collision ticks and reversals included, with the B7 judge as clarified by C3 (figures in the stress report).

Interpretations and decisions (owner to confirm):
1. **B2 vs B4 (a): decided by C1** above. M2a's speed rules (not B4 g) apply in Air for the same reason (B2).
2. **Listed exception to B2: backing into a wall.** In M2a a dragon flying backwards into a wall is turned to face along it, which pins it against the wall. In version 2 the turn applies to the direction of travel (the reverse of the heading) while backing, in every mode; positions are otherwise identical to M2a.
3. **B7 judged with unsigned travel, and reversals by phases (C3).** Travel is the dragon's own speed counted as a distance on every tick (backing up adds, never subtracts), split per tick into E_free and E_contact; the displacement is measured per movement phase as C3 sets out. No window is excused. **Owner decision requested (independent review of v6): windows by mode.** The review asks that no window be left out except those with E < 1 m. The approved B7 (c) judges only windows "entirely in Air or entirely in Ground; falling is covered by B8", so judging mixed and falling windows would change the approved criterion; it is not done without your approval. If approved, the proposal is: judge every window with E ≥ 1 m, measuring displacement in 3D unless the whole window is on the Ground (a falling or mixed window moves in height as well), with the same threshold. Measured on the 10,000 runs without changing anything (stress report): 39,599 windows are left out by mode though E ≥ 1 m; under that proposal 1 would fail — run 2659 (seed 20,263,789, 20 m), the window ending at tick 849: on Ramp A's slope, taking off with Up and Down both held into the slope (vertical speed 0), pressed against it on nearly every tick while sliding sideways, D = 1,155 mm against 1,174 mm needed (E_free 334, E_contact 5,034). That case would need looking at before the change is approved. **Decided (owner, 1 Dec): Option A.** B7 (c) is unchanged; mixed and falling windows are reported, not judged, and run 2659 above is disclosed.
4. **Head support is a ball.** The head rests where a ball of its radius rests: on a slope R / cos θ above it, and lower on the round edge of the deck, a pillar or pole top or a ramp's crest when just beyond it (touching exactly R away is not resting). Ground steps up to 0.3 m are climbed like a 40° ramp, as B4 (c) says; while climbing one onto the deck, a pillar top or a walkable ramp the head may be up to 0.3 m below where it will rest. At the foot of the 55° bank the head touches the face R(1 − cos θ)/sin θ from the foot (0.31 m for the 12 m dragon), not R.
5. **Push-outs are short.** A head pushed out of a solid goes the shortest way out, never further than its travel that tick plus its own diameter; otherwise it slides along the surface or turns away (largest in the 10,000 stress runs: 0.78 m beyond the tick's own travel). The stress test checks this every tick.
6. **Turning at walls:** on the ground a wall turns the dragon along it at about 165°/s; where two surfaces meet in a concave pocket it turns out at about 660°/s toward the clear direction nearest its travel.
7. **Air vertical speed after pressing Up mid-fall** starts from the fall's speed and converges to the M2a climb rules (B4 b) at M2a's rate.
8. **Ramp A** runs from the deck's left side (x = −40 m) to x = +5 m, stopping 6.3 m short of the poles, so no pole stands on its slope.
9. **Settling after landing** (ease to 5 m/s) applies only after landings faster than 5 m/s.

**Body (B5)**, visual only. Every rule is checked on every ring and frame, the neck included; there are no exemptions.
10. **Resting on a ramp:** a ring rests up to 1.1 r above the slope (measured straight up) so that it keeps 0.93 r from it, as rule (d) requires.
11. **B5 (a) vs (c): decided by C2** above. Body placement takes 0.3–0.4 ms per frame on average in the tests (slowest frame after the first half second 2–7 ms, in Node on the build machine); B13 measures it on the devices.

**Camera (B11)**:
12. **Version 1 flights keep exactly the M2a camera** (the unchanged M2a stress test requires the camera within 90 m of the head, which the B11 acceleration limit cannot guarantee in boost-speed U-turns). Version 2 flights use the B11 camera in every mode.
13. **Keeping the head in view (f)** within the (d) limits: the view aims at most 8° from the head and turns at the full 180°/s once the head is off-centre; the camera swings round behind the dragon at most 60°/s; when it is far round from its place (held back by a solid, a sharp turn) it goes round the head at a distance instead of across it; and while following the dragon toward the world's hard edge it brakes to stop half its framing distance inside it (the edge stops the dragon dead and sends it along at up to 52 m/s). Checked with the actual view frustum (58° landscape, 72° portrait, near plane 0.3 m) on laptop 1280×800 and 1920×1080 and iPhone 13 portrait and landscape: the whole head is inside every view on every tick of the scripted flights and of all 10,000 stress runs.

### 8.5 Out of scope
- Swimming (M2c), cars and apples (M2d), Golden Gate (M3), sound, server work, Android.
- The M2a P3 follow-ups.
- Any change to Classic Mode, `engine.ts`, `package.json` or dependencies.

---

## 9. Later milestones (PROPOSED, not specified)

M2c, M2d, M3–M7 and Platform track P4–P8 are outlined in `Plan.md`. None has an approved specification. Each must get its own section here, with scope and acceptance criteria approved by the owner, before any implementation.
