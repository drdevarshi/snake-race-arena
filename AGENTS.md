# Snake Race Arena — Project Instructions for AI Coding Agents

These rules are mandatory for every AI coding agent working on this repository.

## Source of truth

| File | Role |
|---|---|
| `AGENTS.md` (this file) | How to work: process, rules, validation |
| `CLAUDE.md` | Claude-specific entry point; points here |
| `Plan.md` | Vision, roadmap, milestones, future features |
| `Spec.md` | Approved behaviour, rules, acceptance criteria, decision log |
| `Tasks.md` | Live status: current milestone, tasks, approvals, bugs, tests, devices, PRs, merge commits |
| `README.md` | Setup, running and deployment instructions only |

If these documents conflict with each other, with the code, or with a request, **stop and ask the owner**. Do not pick one silently.

## Approval categories

Use exactly these three labels:
- **PROPOSED:** discussed, not approved. Never implement.
- **APPROVED:** scope **and** acceptance criteria explicitly approved by the owner (recorded in `Spec.md`). Approval may be limited; respect the wording exactly. For example, "APPROVED (planning only; implementation not authorized)" allows planning documents only, not code.
- **COMPLETED:** implemented, tested, owner-accepted, reviewed and merged by the owner.

Approval of a roadmap, a design or a discussion does not authorise implementation. Never promote a proposed location, mode, economy or social feature without an explicit owner decision.

## Mandatory workflow for every task

1. Read `AGENTS.md`, `CLAUDE.md`, `Plan.md`, `Spec.md` and `Tasks.md` before starting work.
2. Check the current branch, the working tree (`git status`), the latest `main` commit and the existing open PRs. Compare them with `Tasks.md`.
3. Identify the exact approved task and its scope in `Spec.md` / `Tasks.md`.
4. Stop and ask the owner if the approval status or the requirements are unclear, or if documents conflict.
5. Never commit directly to `main`.
6. Work on a separate feature or documentation branch from the latest `main`.
7. Avoid unrelated changes and dependency modifications unless explicitly authorized.
8. Run the applicable typecheck, tests and production build.
9. Report changed files, test results, limitations and outstanding risks.
10. Update the project documentation when approved decisions or milestone status change.
11. Never merge a PR. The owner makes the final merge decision.

## Project overview

Snake Race Arena is a free-to-play snake platform with Classic Mode (2D) and Dragon Adventure Mode (3D, in development via Dragon Lab).

Stack:
- Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Framer Motion
- HTML5 Canvas (Classic)
- three.js with React Three Fiber, drei and postprocessing (Dragon Lab)
- Vitest
- Supabase

## Git and pull requests

- Never commit or push directly to `main`. Create one focused branch from the latest `main` per task or milestone.
- Keep changes small and scoped to the approved task. No unrelated modifications.
- Open a pull request against `main`. Explain the change, reasoning, tests, risks, known limitations and follow-up work.
- Do not merge a pull request. The repository owner makes the final merge decision after CI and independent review.
- Do not disable, bypass or weaken branch rules, CI checks or security controls.
- Do not rewrite shared history or force-push unless the owner explicitly requests it.

## Required validation

For code changes, run these before opening or updating a PR:
- `npm run typecheck`
- `npm test`
- `npm run build`

If a check cannot run, say exactly which one and why. Never claim a check passed unless it actually completed successfully. Add or update tests for behaviour changes and bug fixes; where practical, show that a new test fails on the old behaviour.

## Reporting (every PR and every hand-off)

Report:
- changed files;
- test, typecheck and build results;
- device or manual checks still needed;
- known limitations;
- remaining tasks.

## Documentation upkeep

- When an approved decision, scope or implementation status changes, update `Spec.md` (decision log), `Tasks.md` and, if the roadmap changed, `Plan.md` in the same PR.
- Never change an approved decision silently. Add a dated entry with the reason and the owner's approval.
- Never mark a task complete in `Tasks.md` until its verification is recorded.

## Architecture and implementation rules

- Use the Next.js App Router conventions already present in `src/app/`.
- Keep TypeScript types explicit and preserve existing component and server/client boundaries.

### Deterministic gameplay engines vs visual layers

Not every file under `src/game/` is an engine. Use this split:

**Deterministic gameplay engines**

| Engine | Files |
|---|---|
| Classic Mode | `src/game/engine.ts`, `src/game/replay.ts`, `src/game/course.ts`, `src/game/types.ts`, `src/game/courses/` |
| 3D world engine | `src/game/world3d/` (`fixed.ts`, `tables.ts`, `controls.ts`, `flight.ts`, `collide.ts`, `world.ts`, `replay.ts`, `scripted.ts`) |

Rules for these files:
- They must remain deterministic and independently testable.
- They use integer-based authoritative simulation where the engine requires it. Classic Mode uses integer grid ticks. The world engine uses fixed-point integers only: no `Math.sin`, `cos`, `random`, `round` or other floating-point maths, enforced by `src/game/world3d/purity.test.ts`.
- They must not depend on browser APIs, rendering libraries (three.js, React) or visual frame timing; simulation advances in fixed 20 ms ticks.
- Rendering calculations must never determine competitive gameplay outcomes.

**Visual and presentation layers**

| Layer | Files |
|---|---|
| Classic Mode presentation | `src/components/game/` (canvas renderer, sound, touch pad, game client) |
| Dragon Lab | `src/game/dragon/` |
| Flight sandbox | `src/game/flight/` |

Rules for these files:
- They may use floating-point calculations, browser APIs and rendering-specific code.
- They may use three.js, React Three Fiber, drei and postprocessing.
- They must not become authoritative for competitive gameplay or result verification. They draw what the engine decides.
- `src/game/flight/session.ts` and `input.ts` are plain TypeScript helpers that drive the world engine in the browser and record inputs. Results still come only from the engine and its replay.

**Protected code.** Classic Mode, `src/game/engine.ts` and Classic Mode's tests must not change as part of Dragon milestones, or at all, without explicit owner approval.

### Other implementation rules

- Recorded golden replay hashes are regression fixtures. Change them only with a recorded, approved decision.
- Treat all browser-submitted game results and times as untrusted. Server-side code must validate or replay inputs before ranking or awarding progress.
- Follow the existing Supabase server/client separation in `src/lib/supabase/`. Never expose the service-role key to client code. Database permissions and RLS are security boundaries; do not weaken them to make a feature work.
- Validate untrusted input at server boundaries (use the existing Zod patterns).
- User-facing text must use the i18n system. Do not hardcode new UI copy; update the English dictionary and preserve keys and placeholders.
- Reuse the existing design tokens and UI patterns. Keep the neon visual identity and ensure responsive and touch behaviour.
- Keep the platform free-to-play: no paid entry, cash prizes, or transferable or cash-value Snake Coins.
- Performance targets in `Spec.md` §1.4 apply from M2a onward. Never lower graphics quality to pass them without a documented trade-off and owner approval.

## Security and privacy

- Never commit secrets, API keys, tokens, credentials, private user data or populated environment files. `.env.example` documents variable names only.
- Do not log passwords, authentication tokens, service-role credentials or sensitive personal data.
- Review authorization on both server and database layers for protected actions. Do not rely only on hiding UI or middleware.
- No new dependencies and no `package.json` change without explicit owner approval; explain any approved dependency in the PR.

## Working with AI

- Be explicit about assumptions and unknowns. Do not invent existing APIs, scripts, environment variables or completed functionality.
- Do not silently expand scope, change product rules or remove existing behaviour.
- A separate reviewer must inspect the diff. The author must address review findings, and the repository owner decides whether to merge.
