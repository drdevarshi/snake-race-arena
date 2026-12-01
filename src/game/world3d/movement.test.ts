/**
 * M2b ground, falling and landing rules (rules 2 on sandbox v2): B3, B4, B6, B8, B9 and B10.
 * Every scenario is also checked tick by tick against the same rules as the stress test.
 */
import { describe, expect, it } from "vitest";
import { NEUTRAL, type InputFrame } from "./controls";
import { HEAD_RADIUS, type FlightState } from "./flight";
import { surfaceAt } from "./ground";
import { createWorldFlight, FALL, GROUND, maxFallTicks, MODE, stepWorld, towardSpeed } from "./movement";
import { rules2Checker } from "./testkit/rules2Checks";

import { SANDBOX_V2 } from "./world";

const W = SANDBOX_V2;
const [RAMP_A, RAMP_B, BANK] = W.ramps;
const NORTH = 32_768; // yaw facing −z (up every ramp in sandbox v2)
const SOUTH = 0; // facing +z

type Size = 12 | 20;

/** A dragon standing on the walkable surface under (x, z), facing `yaw`, moving at `speed`. */
function standing(x: number, z: number, yaw: number, speed = 0, size: Size = 12): FlightState {
  const R = HEAD_RADIUS[size];
  const s = createWorldFlight(W, 2);
  s.x = x;
  s.z = z;
  s.yaw = yaw;
  s.speed = speed;
  s.mode = MODE.ground;
  s.vy = 0;
  s.y = surfaceAt(W, x, z, 200_000, R, true).top + R;
  return s;
}

/** A dragon in the air at (x, y, z). */
function flying(x: number, y: number, z: number, yaw: number, speed: number, vy = 0): FlightState {
  const s = createWorldFlight(W, 2);
  Object.assign(s, { x, y, z, yaw, speed, vy, mode: MODE.air });
  return s;
}

type Drive = { ticks: number; states: FlightState[] };

/**
 * Steps `n` ticks with `input` (or until `until` holds), checking every per-tick rule. Returns the
 * states after each tick.
 */
function drive(s: FlightState, input: Partial<InputFrame>, n: number, size: Size = 12, until?: (s: FlightState) => boolean): Drive {
  const cfg = { world: W, size, rules: 2 as const };
  const check = rules2Checker(W, HEAD_RADIUS[size]);
  const frame = { ...NEUTRAL, ...input };
  const states: FlightState[] = [];
  for (let t = 0; t < n; t++) {
    const prev = { ...s };
    const before = s.contacts;
    stepWorld(s, frame, cfg);
    const broken = check.step(prev, s, frame, before);
    expect(broken, `tick ${t}: ${broken.join(", ")}`).toEqual([]);
    states.push({ ...s });
    if (until?.(s)) return { ticks: t + 1, states };
  }
  return { ticks: n, states };
}

describe("B3 ground speeds and turning", () => {
  it("W eases from 5 m/s to 8 m/s at the M2a rate and stays there", () => {
    const s = standing(-100_000, 150_000, SOUTH, GROUND.walk);
    const { states } = drive(s, { throttle: 8 }, 60);
    expect(states[9].speed).toBe(160); // 100 → 160 at 6 mm/tick² (15 m/s²): 10 ticks
    expect(states.at(-1)!.speed).toBe(GROUND.max);
    expect(states.every((t) => t.mode === MODE.ground)).toBe(true);
  });

  it("partial forward stick asks for a speed between 5 and 8 m/s", () => {
    const s = standing(-100_000, 150_000, SOUTH, GROUND.walk);
    drive(s, { throttle: 4 }, 60);
    expect(s.speed).toBe(130);
  });

  it("releasing the stick holds the current ground speed", () => {
    const s = standing(-100_000, 150_000, SOUTH, 130);
    drive(s, {}, 100);
    expect(s.speed).toBe(130);
    const still = standing(-100_000, 150_000, SOUTH, 0);
    drive(still, {}, 50);
    expect(still.speed).toBe(0);
    expect(still.x).toBe(-100_000);
    expect(still.z).toBe(150_000);
  });

  it("boost reaches 14 m/s; letting go eases back to the 8 m/s maximum", () => {
    const s = standing(170_000, 150_000, NORTH, GROUND.walk); // open floor
    drive(s, { boost: true }, 60);
    expect(s.speed).toBe(GROUND.boost);
    drive(s, {}, 30);
    expect(s.speed).toBe(GROUND.max);
  });

  it("backing up is 2 m/s", () => {
    const s = standing(-100_000, 150_000, SOUTH, 0);
    const start = s.z;
    drive(s, { throttle: -8 }, 50);
    expect(s.speed).toBe(GROUND.reverse);
    expect(s.z).toBeLessThan(start);
  });

  it("full turn is 120°/s (437 angle units per tick), both ways", () => {
    for (const turn of [8, -8]) {
      const s = standing(-100_000, 150_000, SOUTH, GROUND.walk);
      drive(s, { turn }, 1);
      expect(s.yaw).toBe((65_536 - turn / 8 * 437) % 65_536);
      drive(s, { turn }, 49);
      const degrees = (((SOUTH - s.yaw) * turn) / 8 + 65_536) % 65_536 * (360 / 65_536);
      expect(degrees).toBeGreaterThan(119.5);
      expect(degrees).toBeLessThan(120.5);
    }
  });
});

describe("B6 slopes: walkable up to 40°, steeper faces are walls", () => {
  it.each([12, 20] as const)("walks up Ramp A (≈ 20°) onto the deck, size %i m", (size) => {
    const R = HEAD_RADIUS[size];
    const s = standing(0, 6_000, NORTH, GROUND.walk, size);
    const { states } = drive(s, { throttle: 8 }, 600, size, (t) => t.z < -45_000);
    expect(states.every((t) => t.mode === MODE.ground)).toBe(true);
    expect(s.y).toBe(W.deck.y1 + R);
  });

  it("walks up Ramp B (≈ 30°) to its top", () => {
    const R = HEAD_RADIUS[12];
    const s = standing(101_000, -90_000, NORTH, GROUND.walk);
    const { states } = drive(s, { throttle: 8 }, 600, 12, (t) => t.z < RAMP_B.z0 + R + 1_000);
    expect(states.every((t) => t.mode === MODE.ground)).toBe(true);
    expect(s.y).toBeGreaterThan(RAMP_B.h - 1_500 + R);
  });

  it.each([12, 20] as const)("cannot climb the steep bank (≈ 55°): slides along its foot, size %i m", (size) => {
    const R = HEAD_RADIUS[size];
    const s = standing(-120_000, -95_000, NORTH + 2_000, GROUND.walk, size);
    const contacts = s.contacts;
    const { states } = drive(s, { throttle: 8 }, 300, size);
    expect(states.every((t) => t.mode === MODE.ground && t.y === R)).toBe(true);
    // The head is a ball: standing at its foot it touches the 55° face (not the foot's edge) when its
    // centre is R(1 − cos θ)/sin θ from the foot, and never comes closer.
    const theta = Math.atan2(BANK.h, BANK.z1 - BANK.z0);
    const touch = (R * (1 - Math.cos(theta))) / Math.sin(theta);
    expect(Math.min(...states.map((t) => t.z))).toBeGreaterThanOrEqual(BANK.z1 + touch);
    expect(s.contacts).toBeGreaterThan(contacts);
  });

  it("walks back down Ramp A from the deck without falling", () => {
    const s = standing(0, -45_000, SOUTH, GROUND.walk);
    const { states } = drive(s, { throttle: 8 }, 600, 12, (t) => t.z > 5_000);
    expect(states.every((t) => t.mode === MODE.ground)).toBe(true);
    expect(s.y).toBe(HEAD_RADIUS[12]);
  });
});

describe("B8 falls", () => {
  it("the longest possible fall is derived from the world (about 6 s)", () => {
    expect(maxFallTicks(W)).toBe(298);
  });

  /** Walks or boosts off an edge; returns how long the fall lasted. */
  function fallFrom(s: FlightState, input: Partial<InputFrame>, size: Size = 12): number {
    const walk = drive(s, input, 2_000, size, (t) => t.mode === MODE.falling);
    expect(s.mode, "should have walked off the edge").toBe(MODE.falling);
    const fall = drive(s, input, maxFallTicks(W), size, (t) => t.mode !== MODE.falling);
    expect(walk.ticks).toBeGreaterThan(0);
    expect(s.mode).toBe(MODE.ground);
    return fall.ticks;
  }

  it.each([
    ["walking", { throttle: 8 }],
    ["boosting", { boost: true }],
  ] as const)("off Ramp B's high end, uphill, %s: lands within the limit", (_, input) => {
    const ticks = fallFrom(standing(101_000, -100_000, NORTH, GROUND.walk), input);
    expect(ticks).toBeLessThanOrEqual(maxFallTicks(W));
  });

  it.each([
    ["walking", { throttle: 8 }],
    ["boosting", { boost: true }],
  ] as const)("off the deck's far edge, flat, %s", (_, input) => {
    const ticks = fallFrom(standing(0, -55_000, NORTH, GROUND.walk), input);
    expect(ticks).toBeGreaterThan(50); // a real 15 m fall
    expect(ticks).toBeLessThanOrEqual(maxFallTicks(W));
  });

  it("off the tallest pillar (60 m) at boost speed", () => {
    const ticks = fallFrom(standing(80_000, -40_000, SOUTH, GROUND.walk), { boost: true });
    expect(ticks).toBeGreaterThan(150);
    expect(ticks).toBeLessThanOrEqual(maxFallTicks(W));
  });

  it("falls under gravity: 10 m/s², at most 30 m/s down", () => {
    const s = standing(80_000, -40_000, SOUTH, GROUND.walk);
    drive(s, { boost: true }, 500, 12, (t) => t.mode === MODE.falling);
    const { states } = drive(s, {}, 300, 12, (t) => t.mode !== MODE.falling);
    const falling = states.filter((t) => t.mode === MODE.falling);
    for (let i = 1; i < falling.length; i++) expect(falling[i].vy).toBe(Math.max(falling[i - 1].vy - FALL.gravity, FALL.terminal));
    expect(Math.min(...falling.map((t) => t.vy))).toBe(FALL.terminal);
  });

  it("pressing Up mid-fall takes off on that tick", () => {
    const s = standing(0, -55_000, NORTH, GROUND.walk);
    drive(s, { throttle: 8 }, 500, 12, (t) => t.mode === MODE.falling);
    drive(s, {}, 20);
    expect(s.mode).toBe(MODE.falling);
    drive(s, { up: true }, 1);
    expect(s.mode).toBe(MODE.air);
  });
});

describe("B9 take-off", () => {
  it.each([
    ["standing still", () => standing(-100_000, 150_000, SOUTH, 0)],
    ["walking", () => standing(-100_000, 150_000, SOUTH, GROUND.max)],
    ["on Ramp A's slope", () => standing(0, -20_000, NORTH, GROUND.walk)],
  ] as const)("Up from the ground, %s, is Air on the next tick and climbs", (_, make) => {
    const s = make();
    const y0 = s.y;
    drive(s, { up: true }, 1);
    expect(s.mode).toBe(MODE.air);
    expect(s.vy).toBeGreaterThan(0);
    drive(s, { up: true }, 30);
    expect(s.mode).toBe(MODE.air);
    expect(s.y).toBeGreaterThan(y0 + 1_000);
  });
});

describe("B10 landing", () => {
  const R = HEAD_RADIUS[12];

  it("descending at up to 15 m/s lands on the floor and rests on it", () => {
    const s = flying(-100_000, R + 3_000, 150_000, SOUTH, 200, -100);
    drive(s, { down: true, throttle: -8 }, 200, 12, (t) => t.mode === MODE.ground);
    expect(s.mode).toBe(MODE.ground);
    expect(s.y).toBe(R);
    expect(s.vy).toBe(0);
  });

  it("faster than 15 m/s without Down bumps and slides along instead of landing", () => {
    const s = flying(170_000, R + 300, 150_000, NORTH, 600, -100); // open floor
    const { states } = drive(s, {}, 100);
    expect(states.some((t) => t.y === R)).toBe(true); // it did touch the floor
    expect(states.every((t) => t.mode === MODE.air)).toBe(true);
  });

  it("faster than 15 m/s with Down held lands, then eases to 5 m/s", () => {
    const s = flying(170_000, R + 3_000, 150_000, NORTH, 600, -100); // open floor
    drive(s, { down: true }, 200, 12, (t) => t.mode === MODE.ground);
    expect(s.mode).toBe(MODE.ground);
    expect(s.settle).toBe(1);
    drive(s, {}, 200);
    expect(s.speed).toBe(GROUND.walk);
    expect(s.settle).toBe(0);
  });

  it("a landing at walking pace or slower keeps its speed (nothing to ease)", () => {
    const s = flying(-100_000, R + 2_000, 150_000, SOUTH, 80, -100);
    drive(s, { down: true }, 200, 12, (t) => t.mode === MODE.ground);
    expect(s.settle).toBe(0);
    drive(s, {}, 50);
    expect(s.speed).toBe(80);
  });

  it("lands on a pillar top and on the deck", () => {
    const p = W.pillars[3];
    const top = flying(p.x, p.h + R + 2_000, p.z, SOUTH, 0, -100);
    drive(top, { down: true }, 200, 12, (t) => t.mode === MODE.ground);
    expect(top.y).toBe(p.h + R);
    const deck = flying(0, W.deck.y1 + R + 2_000, -50_000, SOUTH, 100, -100);
    drive(deck, { down: true }, 200, 12, (t) => t.mode === MODE.ground);
    expect(deck.y).toBe(W.deck.y1 + R);
  });

  it("touching the steep bank's face slides down it and lands on the floor below", () => {
    const s = flying(-120_000, 7_000 + R, -103_500, SOUTH, 0, -100);
    const { states } = drive(s, { down: true }, 400, 12, (t) => t.mode === MODE.ground);
    expect(states.some((t) => t.mode === MODE.falling)).toBe(true);
    expect(s.mode).toBe(MODE.ground);
    expect(s.y).toBe(R);
    expect(s.z).toBeGreaterThanOrEqual(BANK.z1);
  });
});

describe("B4 rules are explicit per tick", () => {
  it("the ground rise per tick never exceeds the distance moved × tan 40°", () => {
    // Covered tick by tick in every scenario above and in the stress test; this pins the steepest case.
    const s = standing(101_000, -94_000, NORTH, GROUND.boost);
    const { states } = drive(s, { boost: true }, 200, 12, (t) => t.mode !== MODE.ground);
    const climbs = states.filter((t, i) => i > 0 && t.y > states[i - 1].y);
    expect(climbs.length).toBeGreaterThan(20);
  });

  it("speed changes by at most the M2a braking rate per tick, in every mode", () => {
    const s = standing(0, 6_000, NORTH, GROUND.walk);
    const { states } = drive(s, { boost: true }, 400);
    for (let i = 1; i < states.length; i++) expect(Math.abs(states[i].speed - states[i - 1].speed)).toBeLessThanOrEqual(GROUND.brake);
  });
});

describe("sandbox v2", () => {
  it("Ramp A and Ramp B are walkable, the bank is not", async () => {
    const { rampWalkable } = await import("./ground");
    expect(rampWalkable(RAMP_A)).toBe(true);
    expect(rampWalkable(RAMP_B)).toBe(true);
    expect(rampWalkable(BANK)).toBe(false);
  });
});

describe("B4 (g) acceleration (6 mm/tick per tick) and braking (8 mm/tick per tick)", () => {
  /** Speeds after each tick. */
  const speeds = (s: FlightState, input: Partial<InputFrame>, n: number) => drive(s, input, n).states.map((t) => t.speed);
  const steps = (v: number[], from: number) => v.map((x, i) => x - (i === 0 ? from : v[i - 1]));

  it("walking: speeds up by exactly 6 per tick to 8 m/s", () => {
    const v = speeds(standing(-100_000, 150_000, SOUTH, 100), { throttle: 8 }, 12);
    expect(steps(v, 100)).toEqual([6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 0, 0]);
  });

  it("boost: speeds up by 6 per tick to 14 m/s, then brakes by 8 per tick back to 8 m/s", () => {
    const s = standing(170_000, 150_000, NORTH, 160);
    const up = speeds(s, { boost: true }, 25);
    expect(steps(up, 160).every((d) => d === 6 || d === 0)).toBe(true);
    expect(up.at(-1)).toBe(280);
    const down = speeds(s, {}, 16);
    expect(steps(down, 280)).toEqual([-8, -8, -8, -8, -8, -8, -8, -8, -8, -8, -8, -8, -8, -8, -8, 0]);
  });

  it("backing up from standing speeds up (backwards) by 6 per tick, not the braking rate", () => {
    const v = speeds(standing(-100_000, 150_000, SOUTH, 0), { throttle: -8 }, 8);
    expect(v).toEqual([-6, -12, -18, -24, -30, -36, -40, -40]);
  });

  it("from walking forwards to backing up: brakes by 8 to a stop, then speeds up backwards by 6", () => {
    const v = speeds(standing(-100_000, 150_000, SOUTH, 40), { throttle: -8 }, 12);
    expect(v).toEqual([32, 24, 16, 8, 0, -6, -12, -18, -24, -30, -36, -40]);
    expect(towardSpeed(4, -40, 6, 8)).toBe(0); // crossing zero: the braking part ends at 0 this tick
  });

  it("landing fast with Down held: forward speed eases by 8 per tick to 5 m/s", () => {
    const R = HEAD_RADIUS[12];
    const s = flying(170_000, R + 3_000, 150_000, NORTH, 600, -100);
    drive(s, { down: true }, 200, 12, (t) => t.mode === MODE.ground);
    const start = s.speed;
    const v = speeds(s, {}, 80);
    const d = steps(v, start);
    // −8 every tick until the last step, which stops exactly at 5 m/s, then 0.
    const moving = d.filter((x) => x !== 0);
    expect(moving.slice(0, -1).every((x) => x === -8)).toBe(true);
    expect(moving.at(-1)).toBeGreaterThanOrEqual(-8);
    expect(moving.at(-1)).toBeLessThan(0);
    expect(v.at(-1)).toBe(GROUND.walk);
  });

  it("falling keeps forward speed", () => {
    const s = standing(0, -55_000, NORTH, GROUND.walk);
    drive(s, { throttle: 8 }, 500, 12, (t) => t.mode === MODE.falling);
    const v0 = s.speed;
    const { states } = drive(s, {}, 30);
    expect(states.filter((t) => t.mode === MODE.falling).every((t) => t.speed === v0)).toBe(true);
  });

  it("in the air the M2a rates apply unchanged (B2): +6 toward a faster speed, −8 toward a slower one", () => {
    const s = flying(0, 80_000, 150_000, NORTH, 500);
    const up = speeds(s, { throttle: 8 }, 20);
    expect(steps(up, 500).every((d) => d === 6)).toBe(true);
    const down = speeds(s, { throttle: 1 }, 3); // 620 → toward 537
    expect(steps(down, up.at(-1)!)).toEqual([-8, -8, -8]);
  });
});

describe("the per-tick checker catches every B4 violation (it is itself tested)", () => {
  const W2 = SANDBOX_V2;
  const R = HEAD_RADIUS[12];
  const check = (prev: FlightState, s: FlightState, input: Partial<InputFrame> = {}) => rules2Checker(W2, R).step(prev, s, { ...NEUTRAL, ...input }, prev.contacts).join(" | ");

  it("a ground tick rising faster than 40°", () => {
    const p = standing(170_000, 150_000, NORTH, 100);
    const s = { ...p, z: p.z - 100, y: p.y + 90, vy: 90 };
    expect(check(p, s)).toContain("B4 c");
  });
  it("a fall whose vertical speed does not follow gravity, or whose height change exceeds it", () => {
    const p = { ...standing(170_000, 150_000, NORTH, 0), mode: MODE.falling, y: 20_000, vy: -100 } as FlightState;
    expect(check(p, { ...p, y: p.y - 104, vy: -110 })).toContain("B4 d");
    expect(check(p, { ...p, y: p.y - 150, vy: -104 })).toContain("B4 a");
  });
  it("a landing that does not stop exactly at resting height", () => {
    const p = { ...standing(170_000, 150_000, NORTH, 0), mode: MODE.falling, y: R + 50, vy: -60 } as FlightState;
    expect(check(p, { ...p, y: R + 10, vy: 0, mode: MODE.ground })).toContain("B4 e");
  });
  it("forward speed changing too fast", () => {
    const p = standing(170_000, 150_000, NORTH, 100);
    expect(check(p, { ...p, speed: 109 })).toContain("B4 g");
    expect(check(p, { ...p, speed: 107 })).toContain("B4 g: ground speed rose");
  });
  it("an air tick that differs from the M2a engine away from the ramps (B2)", () => {
    const p = flying(170_000, 80_000, 150_000, NORTH, 500);
    const s = { ...p };
    stepWorld(s, NEUTRAL, { world: W2, size: 12, rules: 2 });
    expect(check(p, s)).toBe("");
    expect(check(p, { ...s, x: s.x + 1 })).toContain("B2");
  });
});
