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

> No branch and no code until the owner explicitly approves this section, including the items marked **Proposed by Claude**.

### 8.1 Goal
The dragon can:
- land anywhere walkable and slither along the floor, hill, ramps, deck and pillar tops;
- take off at any moment;
- fall naturally off edges.

The whole body rests on the ground, with no snapping between modes, and everything stays deterministic and integer-based.

### 8.2 Settings

| Setting | Value | Source |
|---|---|---|
| Normal walking speed | 5 m/s | Owner, 30 Nov |
| Maximum ground speed | 8 m/s | Owner |
| Ground boost | 14 m/s | Owner |
| Ground turn rate | 120°/s at full stick | Owner |
| Air settings | Unchanged from M2a | Owner |
| Backing up on the ground | Up to 2 m/s | Proposed by Claude |
| Steepest walkable slope | 40° | Proposed by Claude |
| Gravity when falling | 10 m/s², at most 30 m/s down | Proposed by Claude |
| Landing condition | 15 m/s or slower, or Down held; faster contacts bump and slide | Proposed by Claude |
| Ground speed behaviour | After landing, ease to 5 m/s over about 1 s; releasing the stick holds speed; W toward 8 m/s; boost to 14 m/s while held | Proposed by Claude |

### 8.3 Behaviour
- **Modes:** Air, Ground and Falling, shown in the HUD.
- **Landing:**
  - Ride height blends to the resting height over about 0.3 s.
  - Downward speed is absorbed.
  - Forward speed eases to ground speeds over about 1 s.
- **Ground movement:**
  - turning, then forward movement, following the surface;
  - pillar sides, poles and the deck's edges and underside bump and slide;
  - walking under the deck works.
- **Slopes:**
  - 40° or less is walkable.
  - Steeper slopes act as a wall (bump and slide along the face).
  - Landing on a too-steep face slides down under gravity to walkable ground.
  - Steps up to 0.3 m are climbed; drops up to 0.5 m are followed without leaving the ground.
- **Falling:**
  - Starts when the ground ahead drops more than 0.5 m.
  - Gravity builds from zero; forward speed is kept; steering still works.
  - It always ends by landing or by pressing Up.
- **Take-off:** Up (↑, Space or the button) on the next tick, whether standing, moving or on a slope. Down on the ground does nothing (reserved for diving in M2c).
- **Whole body (visual):**
  - Every body ring settles onto the surface below it, at its own thickness, easing over 0.3–0.5 s and never below the surface.
  - The body follows slopes and drapes over edges.
  - In a vertical landing the body keeps its shape, then settles.
- **Camera on the ground:**
  - lower and closer (about 1.2 × length back, 0.35 × up);
  - blends with the flight camera;
  - keeps every M2a guarantee.
- **Sandbox v2:**
  - adds Ramp A (about 20°, from the floor onto the deck);
  - Ramp B (about 30°, ending in a 15 m drop);
  - a steep bank (about 55°, too steep).
  - Sandbox v1 is kept unchanged.
- **Replay format:**
  - Logs move to version 2 on `sandbox-v2`, and the state hash adds the mode and ground state.
  - Version 1 logs replay with the exact M2a rules on sandbox v1.
  - The M2a codes stay as regression fixtures.

### 8.4 Acceptance criteria (proposed; awaiting approval with the plan)

| # | Criterion |
|---|---|
| B1 | Typecheck, tests and build pass; Classic tests unchanged; `engine.ts`, `package.json` and the lockfile untouched; no new dependencies |
| B2 | M2a codes `460844fa` / `ef74a4f3` / `5938312f` unchanged as regression fixtures; all M2a tests pass; air speeds unchanged |
| B3 | Ground speeds 5 / 8 / 14 m/s, backing up 2 m/s and turning 120°/s, all within 1% |
| B4 | No snapping: per-tick height change bounded in all transitions; speed changes ease |
| B5 | Within 0.5 s of stopping, every body ring rests on the surface (within 10% of its thickness), never below it; the body drapes over edges |
| B6 | Slopes up to 40° are walkable; the steep bank can't be climbed and the dragon slides along it; landing on a too-steep face slides down |
| B7 | 10,000 random mixed runs: never below a surface or inside a solid, never stuck (turning and moving across ramps, hill, deck, pillar tops, under the deck) |
| B8 | Falling: smooth start at every edge; always ends landed or flying; never longer than the longest possible drop |
| B9 | Take-off on the next tick when standing, moving or on a slope |
| B10 | Landing rules as in §8.2 |
| B11 | Camera in Ground and Falling: never inside a solid or below the ground; under 2 m per tick; smooth blend |
| B12 | 3 new v2 flights give the same codes in Node, laptop Chrome and iPhone Safari; Replay last 60 s matches in every mode |
| B13 | iPhone 13 Medium ≥ 30 FPS and laptop High ≥ 55 FPS, actual numbers reported; no quality reduction without a documented trade-off |
| B14 | Three-person test completed with the checklist; owner sign-off |

### 8.5 Out of scope
- Swimming (M2c), cars and apples (M2d), Golden Gate (M3), sound, server work, Android.
- The M2a P3 follow-ups.
- Any change to Classic Mode, `engine.ts`, `package.json` or dependencies.

---

## 9. Later milestones (PROPOSED, not specified)

M2c, M2d, M3–M7 and Platform track P4–P8 are outlined in `Plan.md`. None has an approved specification. Each must get its own section here, with scope and acceptance criteria approved by the owner, before any implementation.
