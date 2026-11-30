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
import { surfaceAt } from "./ground";
import { createWorldFlight, GROUND, maxFallTicks, MODE, stepWorld } from "./movement";
import { rules2Checker } from "./testkit/rules2Checks";
import { SANDBOX_V2 } from "./world";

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
  const fail = (what: string, t: number) => {
    if (failures.length < 3) failures.push({ what, tick: t, s: { ...s }, input });
  };
  const checker = rules2Checker(W, R);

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
    const broken = checker.step(prev, s, input, contactsBefore);
    for (const what of broken) fail(what, t);
  }
  return { failures, size, log: { version: 2 as const, world: "sandbox-v2" as const, size, ticks: TICKS, changes }, judged: checker.judged() };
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
