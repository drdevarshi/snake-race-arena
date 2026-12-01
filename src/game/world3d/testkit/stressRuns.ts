/**
 * Test helper (not engine code): the seeded, reproducible M2b stress runs (B7). Run i uses seed
 * BASE_SEED + i; shared by the stress test and the camera tests.
 */
import type { InputFrame } from "../controls";
import { HEAD_RADIUS } from "../flight";
import { surfaceAt } from "../ground";
import { createWorldFlight, GROUND, MODE } from "../movement";
import { SANDBOX_V2 } from "../world";

export const BASE_SEED = 20_261_130;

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

export function setupRun(i: number) {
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

export function nextInput(r: () => number): InputFrame {
  return {
    turn: Math.floor(r() * 17) - 8,
    throttle: r() < 0.6 ? Math.floor(r() * 9) : -Math.floor(r() * 9),
    up: r() < 0.15,
    down: r() < 0.35,
    boost: r() < 0.1,
  };
}

/**
 * Ticks until the next input change: usually 10–99 ticks, but one change in five comes after only
 * 2–9 ticks, so runs include quick reversals (forwards ↔ backing up) and sharp direction changes.
 */
export function nextGap(r: () => number): number {
  return r() < 0.2 ? 2 + Math.floor(r() * 8) : 10 + Math.floor(r() * 90);
}
