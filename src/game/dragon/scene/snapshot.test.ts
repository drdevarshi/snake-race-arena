import { describe, expect, it } from "vitest";
import {
  clampAlpha,
  createSnapshot,
  lerpAngleUnits,
  MM_TO_M,
  SPEED_TO_MS,
  TURN_UNITS,
  UNITS_TO_RAD,
  writeSnapshot,
  type EngineFrame,
} from "./snapshot";

const frame = (over: Partial<EngineFrame> = {}): EngineFrame => ({
  tick: 10,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  bank: 0,
  speed: 0,
  vy: 0,
  contacts: 0,
  ...over,
});

describe("render snapshot: unit conversion (K1.1)", () => {
  it("uses the engine's 20 ms tick (SPEED_TO_MS comes from the engine's TICK_MS)", () => {
    expect(SPEED_TO_MS).toBe(1 / 20);
  });

  it("converts millimetres to metres", () => {
    const out = writeSnapshot(createSnapshot(), frame({ tick: 9, x: 1000 }), frame({ x: 1000, y: 2500, z: -4000 }), 1, 0);
    expect(out.x).toBeCloseTo(1, 12);
    expect(out.y).toBeCloseTo(2.5, 12);
    expect(out.z).toBeCloseTo(-4, 12);
    expect(MM_TO_M).toBe(0.001);
  });

  it("converts angle units to radians (a quarter turn is pi/2)", () => {
    const out = writeSnapshot(createSnapshot(), frame({ tick: 9, yaw: 16_384 }), frame({ yaw: 16_384, pitch: 8192, bank: -8192 }), 1, 0);
    expect(out.yaw).toBeCloseTo(Math.PI / 2, 12);
    expect(out.pitch).toBeCloseTo(Math.PI / 4, 12);
    expect(out.bank).toBeCloseTo(-Math.PI / 4, 12);
    expect(UNITS_TO_RAD).toBeCloseTo((2 * Math.PI) / TURN_UNITS, 15);
  });

  it("converts mm per tick to m/s (500 mm/tick is 25 m/s, as the HUD shows)", () => {
    const out = writeSnapshot(createSnapshot(), frame({ tick: 9, speed: 500 }), frame({ speed: 500, vy: -250 }), 1, 0);
    expect(out.speed).toBeCloseTo(25, 12);
    expect(out.vy).toBeCloseTo(-12.5, 12);
  });
});

describe("render snapshot: interpolation (K1.2)", () => {
  const prev = frame({ tick: 9, x: 0, y: 1000, z: 2000, speed: 400, vy: 0 });
  const cur = frame({ tick: 10, x: 1000, y: 3000, z: 0, speed: 600, vy: 100 });

  it("equals prev at alpha 0 and cur at alpha 1", () => {
    const a = writeSnapshot(createSnapshot(), prev, cur, 0, 0);
    expect([a.x, a.y, a.z, a.speed, a.vy]).toEqual([0, 1, 2, 400 / 20, 0]);
    const b = writeSnapshot(createSnapshot(), prev, cur, 1, 0);
    expect([b.x, b.y, b.z, b.speed, b.vy]).toEqual([1, 3, 0, 600 / 20, 100 / 20]);
  });

  it("is linear in between", () => {
    const m = writeSnapshot(createSnapshot(), prev, cur, 0.25, 0);
    expect(m.x).toBeCloseTo(0.25, 12);
    expect(m.y).toBeCloseTo(1 + 0.25 * 2, 12);
    expect(m.z).toBeCloseTo(2 - 0.25 * 2, 12);
    expect(m.speed).toBeCloseTo((400 + 0.25 * 200) / 20, 12);
  });

  it("clamps alpha to [0, 1] and treats NaN as 1", () => {
    expect(clampAlpha(-3)).toBe(0);
    expect(clampAlpha(7)).toBe(1);
    expect(clampAlpha(Number.NaN)).toBe(1);
    expect(clampAlpha(0.4)).toBe(0.4);
    expect(writeSnapshot(createSnapshot(), prev, cur, -1, 0).x).toBe(0);
    expect(writeSnapshot(createSnapshot(), prev, cur, 9, 0).x).toBe(1);
    expect(writeSnapshot(createSnapshot(), prev, cur, Number.NaN, 0).x).toBe(1);
  });

  it("takes tick and contacts from cur, never interpolated, and passes the epoch through", () => {
    const out = writeSnapshot(createSnapshot(), frame({ tick: 9, contacts: 2 }), frame({ tick: 10, contacts: 5 }), 0, 7);
    expect(out.tick).toBe(10);
    expect(out.contacts).toBe(5);
    expect(out.epoch).toBe(7);
    expect(out.discontinuity).toBe(false);
  });
});

describe("render snapshot: shortest-path angles (K1.3)", () => {
  const deg = (units: number) => (units / TURN_UNITS) * 360;

  it("crosses the wrap upward (65,500 to 20) instead of spinning the long way", () => {
    // Shortest way is +56 units, so the midpoint is 65,528, not ~32,760.
    expect(lerpAngleUnits(65_500, 20, 0.5)).toBeCloseTo(65_528, 9);
    expect(lerpAngleUnits(65_500, 20, 1)).toBeCloseTo(65_556, 9);
  });

  it("crosses the wrap downward (20 to 65,500)", () => {
    expect(lerpAngleUnits(20, 65_500, 0.5)).toBeCloseTo(-8, 9);
    expect(lerpAngleUnits(20, 65_500, 1)).toBeCloseTo(-36, 9);
  });

  it("endpoints match the engine angle modulo a full turn", () => {
    for (const [a, b] of [[65_500, 20], [20, 65_500], [100, 200], [200, 100], [60_000, 5_000]] as const) {
      expect(lerpAngleUnits(a, b, 0)).toBe(a);
      const end = lerpAngleUnits(a, b, 1);
      expect((((end - b) % TURN_UNITS) + TURN_UNITS) % TURN_UNITS).toBeCloseTo(0, 9);
    }
  });

  it("never moves more than half a turn", () => {
    for (let a = 0; a < TURN_UNITS; a += 4093) {
      for (let b = 0; b < TURN_UNITS; b += 5003) {
        expect(Math.abs(lerpAngleUnits(a, b, 1) - a)).toBeLessThanOrEqual(TURN_UNITS / 2 + 1e-9);
      }
    }
  });

  it("works for signed angles such as pitch and bank", () => {
    expect(lerpAngleUnits(-1000, 1000, 0.5)).toBeCloseTo(0, 9);
    expect(lerpAngleUnits(1000, -1000, 0.5)).toBeCloseTo(0, 9);
    expect(deg(lerpAngleUnits(-100, 100, 1))).toBeCloseTo(deg(100), 9);
  });

  it("applies to yaw, pitch and bank in a snapshot", () => {
    const out = writeSnapshot(
      createSnapshot(),
      frame({ tick: 9, yaw: 65_500, pitch: -500, bank: 65_530 }),
      frame({ tick: 10, yaw: 20, pitch: 500, bank: 10 }),
      0.5,
      0,
    );
    expect(out.yaw).toBeCloseTo(65_528 * UNITS_TO_RAD, 9);
    expect(out.pitch).toBeCloseTo(0, 9);
    expect(out.bank).toBeCloseTo(((65_530 + (10 + 65_536 - 65_530) / 2)) * UNITS_TO_RAD, 9);
  });
});

describe("render snapshot: discontinuities (K1.4)", () => {
  const a = frame({ tick: 100, x: 0 });

  it.each([
    ["tick goes backwards", frame({ tick: 5, x: 9000 }), true],
    ["tick jumps by 2", frame({ tick: 102, x: 9000 }), true],
    ["tick jumps far", frame({ tick: 1000, x: 9000 }), true],
  ])("%s: forces alpha 1 and sets the flag", (_name, cur, flag) => {
    const out = writeSnapshot(createSnapshot(), a, cur, 0, 0);
    expect(out.discontinuity).toBe(flag);
    expect(out.x).toBeCloseTo(9, 12); // the current position, with no streak from the old one
  });

  it.each([
    ["same tick", frame({ tick: 100, x: 4000 })],
    ["next tick", frame({ tick: 101, x: 4000 })],
  ])("%s is not a discontinuity and interpolates normally", (_name, cur) => {
    const out = writeSnapshot(createSnapshot(), a, cur, 0.5, 0);
    expect(out.discontinuity).toBe(false);
    expect(out.x).toBeCloseTo(2, 12);
  });

  it("clears the flag on the next ordinary call into the same object", () => {
    const out = createSnapshot();
    writeSnapshot(out, a, frame({ tick: 500 }), 0, 0);
    expect(out.discontinuity).toBe(true);
    writeSnapshot(out, frame({ tick: 500 }), frame({ tick: 501 }), 0.5, 0);
    expect(out.discontinuity).toBe(false);
  });
});

describe("render snapshot: read-only and allocation-free (K1.5, K1.6)", () => {
  const prev = Object.freeze(frame({ tick: 9, x: 5, yaw: 65_500, speed: 300 }));
  const cur = Object.freeze(frame({ tick: 10, x: 15, yaw: 20, speed: 500, contacts: 3 }));

  it("never mutates its inputs", () => {
    const before = [JSON.stringify(prev), JSON.stringify(cur)];
    expect(() => writeSnapshot(createSnapshot(), prev, cur, 0.3, 4)).not.toThrow(); // frozen: a write would throw in strict mode
    expect([JSON.stringify(prev), JSON.stringify(cur)]).toEqual(before);
  });

  it("writes into the caller's object and returns the same identity", () => {
    const out = createSnapshot();
    expect(writeSnapshot(out, prev, cur, 0.5, 1)).toBe(out);
    expect(writeSnapshot(out, prev, cur, 0.6, 1)).toBe(out);
  });

  it("does not hold on to the engine frames", () => {
    const out = createSnapshot();
    writeSnapshot(out, prev, cur, 0.5, 1);
    for (const value of Object.values(out)) expect(typeof value === "object" && value !== null).toBe(false);
  });

  it("keeps the same set of fields across calls", () => {
    const out = createSnapshot();
    const keys = Object.keys(out).sort();
    writeSnapshot(out, prev, cur, 0.5, 1);
    expect(Object.keys(out).sort()).toEqual(keys);
  });
});
