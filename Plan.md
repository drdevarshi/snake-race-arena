# Snake Race Arena: Master Plan

> **What this file is:** the product vision, roadmap and future direction.
> **What it is not:** permission to build anything. Only items marked **APPROVED** in [`Spec.md`](./Spec.md) may be implemented. Current progress lives in [`Tasks.md`](./Tasks.md).
>
> Last updated: 30 Nov 2026 · main at `ce2556d`

## Status labels used in every project document

| Label | Meaning |
|---|---|
| **PROPOSED** | Discussed, not approved. Must not be built. |
| **APPROVED** | Scope **and** acceptance criteria explicitly approved by the owner. May be built on its own branch. |
| **COMPLETED** | Implemented, tested (automated and on devices where required), independently reviewed, and merged into `main` by the owner. |

Approving a roadmap, a vision or a discussion never authorises implementation by itself. When something is approved for planning but not for building, it is written explicitly, for example **M2b: APPROVED (planning only; implementation not authorized)**.

---

## 1. Vision

Snake Race Arena is a **free-to-play** snake game platform with two ways to play:

1. **Classic Mode** (COMPLETED, P3): the 2D, grid-based competitive snake racer at `/play`, with deterministic courses and server-replayable runs.
2. **Dragon Adventure Mode** (in development): a glowing 3D serpent dragon that walks, flies and swims freely through real-world-inspired places. Exploring is the game, and collecting apples and finding secrets is the reward.

The two modes share accounts, Snake Coins, rewards and leaderboards, and one principle: **every result that matters is decided by a deterministic engine and verified by the server, never trusted from the browser.**

### Permanent product rules (approved, apply to everything)

- Free to play: no paid entry, no cash prizes, no wagering.
- Snake Coins have no cash value and cannot be transferred.
- Rewards are written only by the server after it verifies (replays) a result. A guest's browser run earns nothing permanent.
- The dragon is a **pure serpent**: no legs, no wings, no mane (owner decision, 19 Nov).
- No real-world traffic data or live hazards. Traffic and hazards are fixed scripts.
- All user-facing text goes through i18n.
- Phones and desktops are both first-class. Every milestone is tested on the owner's iPhone 13 and laptop.

---

## 2. Two development tracks

The project has two tracks, each with its own milestone names. They share `main`, CI and the review workflow.

> **Naming and history.** The word "Phase" is no longer used for both tracks. Older records keep their original names; this is how they map:
>
> | Original name | Where it was used | Now |
> |---|---|---|
> | Phase 1–8 | README build-status table | P1–P8 (Platform track) |
> | Phase 0 (feasibility report) | Dragon planning artifact | D0 |
> | Phase 1, "Phase 1 M1 first light", branch `phase-1/dragon` | PR #5, commit `2c00c69` | M1 |
> | M2a, branch `m2a/free-flight-sandbox` | PR #6 | M2a (unchanged) |
>
> Existing PR titles, branch names and commits are not renamed.

### Track P: Platform and Classic Mode (phases P1–P8)

| ID | Scope | Status |
|---|---|---|
| P1 | Project setup, theme, i18n, navigation, landing page | COMPLETED |
| P2 | Supabase schema and RLS, register and login, email verification, password reset, roles, player dashboard | COMPLETED |
| P3 | Classic snake engine: Canvas, deterministic courses, water and tunnels, power-ups, touch controls | COMPLETED |
| P4 | Competitions (public and private), invite codes, attempt log, server-side replay validation | PROPOSED (next on the Platform track; needs a spec and approval) |
| P5 | Leaderboards, results, podium, history | PROPOSED |
| P6 | Snake Coins ledger, rewards shop, inventory | PROPOSED |
| P7 | Spin the Wheel, claim codes, referral tracking | PROPOSED |
| P8 | Admin and organiser dashboards, audit logs, rate limiting, deployment | PROPOSED |

Open Classic Mode fixes, not merged: PR #3 `fix(classic): QA-1 to QA-4 pause, countdown and touch fixes` and PR #4 `fix(arena): compact Game Arena layout on phones`. See `Tasks.md`.

### Track D: Dragon Adventure (Dragon Lab, then the game)

**Dragon Lab** (`/dragon-lab`) is the workshop where the dragon, movement, worlds and effects are built and tested before they reach the game. Lab pages are unlisted and `noindex` until the owner approves a public release.

| ID | Milestone | What you can do at the end | Size | Status |
|---|---|---|---|---|
| D0 | Feasibility study | Stack chosen, performance budgets agreed | S | COMPLETED |
| M1 | Dragon Lab "first light" | A 3D neon serpent dragon with skins and quality tiers, running on iPhone and laptop | M | COMPLETED (merged into main at `36dbae5`, PR #5) |
| M2a | Free-flight sandbox | Fly anywhere in a test sandbox, with assisted flight, a chase camera and exact replays | M | COMPLETED (merged into main at `ce2556d`, PR #6) |
| M2b | Ground and landing | Land, slither, climb slopes and ramps, take off, fall off edges | M | APPROVED (planning only; implementation not authorized). The implementation plan is awaiting separate owner approval |
| M2c | Swimming | Dive into the pool, swim, surface, leap out | M | PROPOSED |
| M2d | Obstacles and apples (sandbox) | Dodge scripted cars; collect apples in the air, on the ground and under water | M | PROPOSED |
| M3 | Golden Gate greybox | Explore the full bay with simple shapes: bridge, towers, cables, traffic, water, hills | L | PROPOSED |
| M4 | Golden Gate art and sound | The finished look and sound of the first location | L | PROPOSED |
| M5 | Adventure flow | Start screen, pause, saved progress, results, hidden-apple tracker | M | PROPOSED |
| M6 | Challenge and server replay | Timed challenges with server-verified results and rewards | M | PROPOSED |
| M7 | Mobile polish and Android | Tuned touch controls, Android testing, adaptive quality | S | PROPOSED |

Sizes are rough: S is a few days, M is 1–2 weeks, L is 3–4 weeks. Each milestone is its own branch, PR and approval.

---

## 3. Dragon Adventure: the long-term design

### 3.1 Movement

The dragon is always in one movement mode. Changes between modes blend with no snapping.

| Mode | Summary | Milestone |
|---|---|---|
| Air | Free 3D flight with assisted levelling (D3) | M2a, COMPLETED |
| Ground | Slither on walkable surfaces; slopes and ramps | M2b, APPROVED (planning only; implementation not authorized) |
| Falling | Gravity after leaving an edge, until landing or take-off | M2b, APPROVED (planning only; implementation not authorized) |
| Water | Swim, dive, surface, leap out; stronger body wave | M2c, PROPOSED |

**Environmental interactions** (PROPOSED unless stated otherwise):
- Bump-and-slide against solid structures, never stuck. Towers and cables cause no damage (D7, APPROVED 30 Nov).
- Cars hurt only on or just above the deck.
- Wind gusts near towers, fog that hides apples, and ships passing under the bridge.

### 3.2 Two ways to play the same world

| | Explore (Adventure) | Challenge (competitive) |
|---|---|---|
| Goal | Find apples and secrets at your own pace | A set task, for example 20 apples or 10 rings, fastest |
| Time limit | None | Yes |
| Results | Saved progress; coins through the server | Ranked, verified by server replay |
| Dragon length | May grow (an earlier owner decision, recorded in the planning documents) | Fixed |
| Status | PROPOSED (M5) | PROPOSED (M6) |

### 3.3 Locations (adventure worlds)

| Location | Status |
|---|---|
| Test sandbox (Dragon Lab) | In use: M2a COMPLETED, M2b–M2d planned |
| Golden Gate Bridge and bay, about 4 × 4 km, real proportions (main span 1,280 m, towers 227 m above the water) | PROPOSED (M3–M4). The name needs legal advice before any public title (D9) |
| City streets | PROPOSED, not approved |
| Coastal route | PROPOSED, not approved |
| Neon city | PROPOSED, not approved |
| Mountains | PROPOSED, not approved |
| Dragon Temple | PROPOSED, not approved |

Any second location must reuse the engine with no changes to movement, collision or reward code.

### 3.4 Progression, difficulty and goals (all PROPOSED)

- **Level progression:** locations unlock in order. Each has an Explore map and several Challenges.
- **Difficulty:** easier Challenges first (fewer cars, more time), harder later (denser traffic, tighter rings, hidden apples).
- **Missions:** short goals inside a location, for example "find 3 golden apples" or "fly under the deck end to end".
- **Checkpoints:** in longer Challenges; a crash returns you to the last checkpoint and costs time (rule set per challenge).
- **Collectibles:** apples, golden apples, hidden apples, power-ups (boost, shield, magnet, energy) and bubble rings under water. Proposed Golden Gate counts: 120 apples, 8 golden, 12 hidden, 6 power-ups, 10 bubble rings.
- **Stars:** a star rating per Challenge or location, for example 3 stars at 90% of apples.

### 3.5 Economy and rewards (all PROPOSED; must follow the permanent rules)

- **Dragon XP:** earned from verified play and raises a dragon level. Cosmetic and unlock progress only.
- **Snake Coins:** the existing platform currency, granted only by the server ledger (P6).
- **Cosmetics and unlocks:** dragon skins, trails, glow colours and camera styles, unlocked by XP, stars or coins. Dragon Lab (M1) can switch between test skins, but skins as earned or unlockable cosmetics are PROPOSED only.
- **Treasure-wheel spins:** for golden apples. Follows the Spin the Wheel rules (P7).

Earlier planning discussions referred to "Doc 05" (a reward ledger) and "Doc 06" (the treasure wheel). Those files have not been located; see `Spec.md` §2.2.

### 3.6 Social and competition (all PROPOSED)

- **Leaderboards:** per Challenge, verified by replay (builds on P5).
- **Friend challenges:** send a Challenge and your verified time to a friend.
- **Referrals and rewards:** builds on P7 referral tracking. Rewards follow the free-to-play rules.
- **Multiplayer:** a future idea only. It would need its own feasibility study, especially for fairness and determinism.

### 3.7 Mobile and desktop

- Desktop: keyboard (WASD, arrows, Space, Shift or C, E, P, R) and mouse look.
- Phone: a virtual joystick on the left, Up, Down and Boost buttons on the right, usable together; no page scroll or zoom while playing.
- Performance targets (approved for M2a, kept from then on): iPhone 13 production build on Medium averages at least 30 FPS; laptop on High averages at least 55 FPS. Quality is never lowered to pass a target without a documented trade-off and owner approval.
- Open-world budgets (PROPOSED, from M3): Medium under about 120 draw calls and 350k triangles; fog distance, world tiles, instancing and a 20-minute memory soak test.

---

## 4. Architecture direction (approved principles)

- **Classic engine** (`src/game/engine.ts` and related files): pure, integer-based, 20 ms ticks, server-replayable. Must not change without explicit approval.
- **World engine for 3D** (`src/game/world3d/`): fixed-point integers (millimetres, 1/65,536-turn angles), lookup-table trigonometry, 20 ms ticks, change-only input logs, and a state hash every tick (D2, APPROVED).
- **Visual layers** (`src/game/dragon/`, `src/game/flight/`): three.js and React Three Fiber. Floating-point maths is allowed here because they only draw, and never change results.
- **Server:** Supabase. Results are re-simulated server-side before ranking or rewards (P4 and M6).
- **No physics engine.** Arcade movement in the integer engine.

---

## 5. Decision log (summary)

Full wording, dates and rationale are in `Spec.md` §2.

| # | Decision | Status |
|---|---|---|
| D1 | Free-roaming 3D (ground, air, water); no three-lane runner | APPROVED 26 Nov |
| D2 | Fixed-point integer maths for all results; floats only for drawing | APPROVED 26 Nov |
| D3 | Assisted flight: levels out gradually on release, no snapping | APPROVED 26 Nov |
| D4 | Branching: M2a only after PR #5, single branch from main, no stacked PRs | APPROVED 26 Nov |
| D5 | Breath limit under water | OPEN (recommend none at first; for M2c) |
| D6 | Car hits in Challenge mode; rules may be set per challenge | OPEN (recommend stumble and lose time; for M2d) |
| D7 | Towers and cables: bump and slide, no damage, never stuck | APPROVED 30 Nov |
| D8 | Dragon size next to the bridge (12 m or 20 m) | OPEN (judge in the sandbox; for M3) |
| D9 | Level name (Golden Gate) | OPEN (working title until legal advice) |

---

## 6. Risks (summary)

| Risk | Mitigation |
|---|---|
| 3D controls feel hard on touch | Assisted flight; the three-person test during M2b |
| Replays drift between browsers and the server | Integer engine; replay-hash tests in every PR; stress tests |
| The open world is too heavy for phones | Tiles, fog, instancing, soak tests from M3 |
| Camera clips or the body clips | Camera collision against engine shapes; bump-and-slide |
| Motion sickness under water | No roll, steady horizon, reduced-motion option |
| Use of the "Golden Gate Bridge" name | Working title until legal advice (D9) |
