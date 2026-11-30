/**
 * M2b stress test (B4, B7, B8): 10,000 seeded, reproducible 30 s runs on sandbox v2 that mix flying,
 * landing, walking, ramps, the hill, the deck, pillar tops, the steep bank, falling and take-off, at
 * both dragon sizes.
 *
 * Run i uses seed BASE_SEED + i. On a failure the test prints the seed, run, size, tick, mode,
 * position, speeds, heading, input and the run's full input log. To reproduce one run alone:
 *   STRESS_RUN=1234 npx vitest run src/game/world3d/stress2.test.ts
 */
import { describe, expect, it } from "vitest";
import { encodeInput, NEUTRAL, type InputFrame } from "./controls";
import { HEAD_RADIUS, type FlightState } from "./flight";
import { mulQ } from "./fixed";
import { surfaceAt, TAN40_Q16 } from "./ground";
import { createWorldFlight, FALL, GROUND, maxFallTicks, MODE, stepWorld } from "./movement";
import { judgeWindow, WINDOW, type TickSample } from "./stuck";
import { groundHeight, overRamp, rampHeight, SANDBOX_V2 } from "./world";

export const BASE_SEED = 20_261_130;
const RUNS = Number(process.env.STRESS_RUNS ?? 10_000);
const TICKS = 1500; // 30 s
const ONLY = process.env.STRESS_RUN !== undefined ? Number(process.env.STRESS_RUN) : null;

/** Small seeded generator for test inputs only (the engine itself never uses randomness). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = SANDBOX_V2;
const FALL_LIMIT = maxFallTicks(W);

/** Interesting places to start: ramps, the deck, pillar tops, the bank, the hill, open floor. */
const SPOTS: [number, number][] = [
  [0, 10_000], // foot of Ramp A
  [0, -50_000], // the deck
  [101_000, -100_000], // Ramp B
  [-120_000, -95_000], // in front of the steep bank
  [-90_000, 60_000], // the hill
  [-35_000, 15_000], // a pillar
  [80_000, -40_000], // the tallest pillar
  [17_000, 2_000], // among the poles
];

type Failure = { what: string; tick: number; s: FlightState; input: InputFrame };

function setupRun(i: number) {
  const r = rng(BASE_SEED + i);
  const size: 12 | 20 = i % 2 === 0 ? 12 : 20;
  const R = HEAD_RADIUS[size];
  const s = createWorldFlight(W, 2);
  const [sx, sz] = SPOTS[Math.floor(r() * SPOTS.length)];
  s.x = sx + Math.floor((r() - 0.5) * 60_000);
  s.z = sz + Math.floor((r() - 0.5) * 60_000);
  s.yaw = Math.floor(r() * 65536);
  s.speed = Math.floor(r() * 400);
  const onGround = r() < 0.4;
  const sup = surfaceAt(W, s.x, s.z, 200_000, R);
  if (onGround && sup.walkable) {
    s.mode = MODE.ground;
    s.y = sup.top + R;
    s.speed = Math.floor(r() * GROUND.max);
  } else {
    s.y = sup.top + R + 1_000 + Math.floor(r() * 40_000);
  }
  return { r, size, R, s };
}

function nextInput(r: () => number): InputFrame {
  return {
    turn: Math.floor(r() * 17) - 8,
    throttle: r() < 0.6 ? Math.floor(r() * 9) : -Math.floor(r() * 9),
    up: r() < 0.15,
    down: r() < 0.35,
    boost: r() < 0.1,
  };
}

/** Runs one stress run; returns its failures (empty when it passes) and its input log. */
export function runOne(i: number) {
  const { r, size, R, s } = setupRun(i);
  const cfg = { world: W, size, rules: 2 as const };
  const failures: Failure[] = [];
  const changes: [number, number][] = [];
  let input: InputFrame = NEUTRAL;
  let nextChange = 0;
  let fallTicks = 0;
  let window: TickSample[] = [];
  let judged = 0;
  const fail = (what: string, t: number) => {
    if (failures.length < 3) failures.push({ what, tick: t, s: { ...s }, input });
  };
  const solids = [...W.pillars, ...W.poles];

  for (let t = 0; t < TICKS; t++) {
    if (t === nextChange) {
      input = nextInput(r);
      changes.push([t, encodeInput(input)]);
      nextChange = t + 10 + Math.floor(r() * 90);
    }
    const prev = { ...s };
    const contactsBefore = s.contacts;
    stepWorld(s, input, cfg);
    if (process.env.TRACE_RUN && Number(process.env.TRACE_RUN) === i && t >= Number(process.env.TRACE_FROM ?? 0) && t < Number(process.env.TRACE_FROM ?? 0) + Number(process.env.TRACE_N ?? 40)) console.log(`tr t${t} m${s.mode} (${s.x}, ${s.y}, ${s.z}) spd ${s.speed} vy ${s.vy} yaw ${s.yaw} c${s.contacts} in ${JSON.stringify(input)}`);
    const contact = s.contacts !== contactsBefore || Math.abs(s.x) > W.edge || Math.abs(s.z) > W.edge;

    // Every state field is a finite integer and never -0.
    for (const v of [s.x, s.y, s.z, s.yaw, s.pitch, s.bank, s.speed, s.vy]) if (!Number.isInteger(v) || Object.is(v, -0)) fail("non-integer or -0 state", t);

    // B7 (b): never below a surface or inside a solid.
    for (const p of solids) {
      const rr = p.r + R;
      if ((s.x - p.x) ** 2 + (s.z - p.z) ** 2 < rr * rr && s.y < p.h + R) fail("inside a pillar or pole", t);
    }
    const b = W.deck;
    {
      // Rules 2 treat the deck as a solid box against a round head (distance to its nearest point).
      const ex = s.x - Math.max(b.x0, Math.min(b.x1, s.x));
      const ey = s.y - Math.max(b.y0, Math.min(b.y1, s.y));
      const ez = s.z - Math.max(b.z0, Math.min(b.z1, s.z));
      if (ex * ex + ey * ey + ez * ez < R * R) fail("inside the deck", t);
    }
    for (const rp of W.ramps) {
      // On the ground, climbing onto a ramp's edge is a step (up to 0.3 m, climbed like a 40° ramp, B4 c).
      const allowance = s.mode === MODE.ground ? GROUND.stepUp : 0;
      if (s.x > rp.x0 - R && s.x < rp.x1 + R && s.z > rp.z0 - R && s.z < rp.z1 + R && s.y < rampHeight(rp, s.z) + R - allowance) fail("inside a ramp or the bank", t);
    }
    if (s.y < groundHeight(W, s.x, s.z) + R) fail("below the floor or hill", t);
    if (Math.abs(s.x) > W.hardEdge || Math.abs(s.z) > W.hardEdge || s.y > W.ceiling) fail("outside the world", t);
    // Resting on the ground means exactly on a walkable surface under the head.
    if (s.mode === MODE.ground) {
      const sup = surfaceAt(W, s.x, s.z, s.y, R, true);
      // Resting on it, or within a step's height of it while stepping onto an edge (B4 c).
      if (s.y - R < sup.top - GROUND.stepUp || s.y - R > sup.top + GROUND.stepDown) fail("ground mode not on walkable ground", t);
    }

    // B4: per-tick rules.
    const h = Math.round(Math.hypot(s.x - prev.x, s.z - prev.z));
    const dy = s.y - prev.y;
    if (Math.abs(s.speed - prev.speed) > GROUND.brake) fail("forward speed jumped", t);
    if (prev.mode === MODE.ground && s.mode === MODE.ground) {
      const slope = mulQ(h, TAN40_Q16) + 2;
      if (dy > slope) fail("ground rise faster than 40°", t);
      if (dy < -Math.max(slope, Math.abs(prev.vy) + FALL.gravity + 2)) fail("ground drop too fast", t);
    }
    if ((prev.mode === MODE.ground || prev.mode === MODE.falling) && s.mode === MODE.falling && !contact) {
      if (s.vy !== Math.max(prev.vy - FALL.gravity, FALL.terminal)) fail("falling speed not gravity", t);
    }
    if (s.mode === MODE.air) {
      // At most 12 m/s, or (just after leaving the ground or a fall faster than that) converging to it.
      if (Math.abs(s.vy) > 240 && !(prev.mode !== MODE.air || Math.abs(s.vy) < Math.abs(prev.vy))) fail("air vertical speed over 12 m/s", t);
      if (!contact && s.vy - prev.vy > 12) fail("air climb acceleration over the M2a rate", t);
      if (prev.mode !== MODE.air && !contact && s.vy - prev.vy > 12) fail("take-off too abrupt", t);
    }
    if (prev.mode === MODE.air && s.mode === MODE.ground) {
      const sup = surfaceAt(W, s.x, s.z, s.y, R);
      if (s.y !== sup.top + R) fail("landing not at rest height", t);
    }

    // B8: every fall resolves within the derived limit, and descends once rising has stopped.
    if (s.mode === MODE.falling) {
      fallTicks++;
      if (fallTicks > FALL_LIMIT) fail(`falling longer than ${FALL_LIMIT} ticks`, t);
    } else fallTicks = 0;

    // B7 (c): never stuck.
    if (window.length === 0) window.push({ x: prev.x, y: prev.y, z: prev.z, speed: 0, mode: prev.mode, contact: false });
    window.push({ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact });
    if (window.length === WINDOW + 1) {
      const res = judgeWindow(window);
      if (res.judged) judged++;
      if (!res.ok) fail(`stuck: moved ${Math.round(Math.sqrt(res.displacement2))} mm, needed ${Math.round(res.required10 / 10)} mm (E_free ${res.eFree}, E_contact ${res.eContact})`, t);
      window = [{ ...window[window.length - 1], speed: 0, contact: false }];
    }
  }
  return { failures, size, log: { version: 2 as const, world: "sandbox-v2" as const, size, ticks: TICKS, changes }, judged };
}

function report(i: number, res: ReturnType<typeof runOne>): string {
  const f = res.failures[0];
  const s = f.s;
  return [
    `FAILED run ${i} (seed ${BASE_SEED + i}, size ${res.size} m) at tick ${f.tick}: ${f.what}`,
    `  mode ${s.mode}, position (${s.x}, ${s.y}, ${s.z}) mm, speed ${s.speed}, vy ${s.vy}, yaw ${s.yaw}, input ${JSON.stringify(f.input)}`,
    `  reproduce: STRESS_RUN=${i} npx vitest run src/game/world3d/stress2.test.ts`,
    `  input log: ${JSON.stringify(res.log)}`,
  ].join("\n");
}

describe("M2b stress (B4, B7, B8)", () => {
  it(
    ONLY !== null ? `reproduces run ${ONLY}` : `${RUNS.toLocaleString("en")} seeded 30 s runs mixing flying, landing, walking and falling pass every rule`,
    () => {
      console.log(`stress: base seed ${BASE_SEED}; longest possible fall ${FALL_LIMIT} ticks`);
      const runs = ONLY !== null ? [ONLY] : Array.from({ length: RUNS }, (_, i) => i);
      const failed: string[] = [];
      let judged = 0;
      for (const i of runs) {
        const res = runOne(i);
        judged += res.judged;
        if (res.failures.length) {
          if (process.env.STRESS_SUMMARY) console.log(`SUM run ${i} size ${res.size} ${res.failures[0].what.replace(/[0-9]+/g, "#")} mode ${res.failures[0].s.mode} at (${Math.round(res.failures[0].s.x / 1000)}, ${Math.round(res.failures[0].s.y / 1000)}, ${Math.round(res.failures[0].s.z / 1000)})`);
          if (failed.length < 5) failed.push(report(i, res));
        }
      }
      if (failed.length) console.log(failed.join("\n\n"));
      console.log(`stress: ${judged.toLocaleString("en")} one-second windows judged for "never stuck"`);
      expect(failed).toEqual([]);
    },
    900_000,
  );
});
