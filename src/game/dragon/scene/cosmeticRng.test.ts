import { describe, expect, it } from "vitest";
import { createCosmeticRng, seedFrom } from "./cosmeticRng";

/** Recorded from the first verified run of this generator (mulberry32, seed 12345). */
const FIXTURE_12345: number[] = [0.9797282677609473, 0.3067522644996643, 0.484205421525985, 0.817934412509203, 0.5094283693470061];
/** First value of createCosmeticRng(12345).fork(1), recorded from the same run. */
const FORK_FIXTURE = 0.4854249295312911;

const take = (seed: number, n: number): number[] => {
  const r = createCosmeticRng(seed);
  return Array.from({ length: n }, () => r.next());
};

describe("cosmetic RNG: determinism (K1.7)", () => {
  it("gives identical sequences for identical seeds (first 1,000 values)", () => {
    expect(take(12345, 1000)).toEqual(take(12345, 1000));
  });

  it("gives different sequences for different seeds", () => {
    expect(take(1, 50)).not.toEqual(take(2, 50));
    expect(take(0, 50)).not.toEqual(take(1, 50));
  });

  it("keeps every value in [0, 1)", () => {
    for (const seed of [0, 1, 42, 0xffffffff, 0x80000000]) {
      for (const v of take(seed, 5000)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
    }
  });

  it("treats seeds as unsigned 32-bit values", () => {
    expect(take(-1, 20)).toEqual(take(0xffffffff, 20));
    expect(take(2 ** 32 + 7, 20)).toEqual(take(7, 20));
  });

  it("is roughly uniform for fixed seeds (deterministic, so never flaky)", () => {
    for (const seed of [1, 2, 3]) {
      const bins = new Array(10).fill(0);
      const n = 20_000;
      for (const v of take(seed, n)) bins[Math.floor(v * 10)]++;
      for (const c of bins) {
        expect(c).toBeGreaterThan(n / 10 - 300);
        expect(c).toBeLessThan(n / 10 + 300);
      }
      const mean = take(seed, n).reduce((a, b) => a + b, 0) / n;
      expect(mean).toBeGreaterThan(0.49);
      expect(mean).toBeLessThan(0.51);
    }
  });
});

describe("cosmetic RNG: helpers", () => {
  it("range stays within [a, b)", () => {
    const r = createCosmeticRng(9);
    for (let i = 0; i < 2000; i++) {
      const v = r.range(0.35, 0.7);
      expect(v).toBeGreaterThanOrEqual(0.35);
      expect(v).toBeLessThan(0.7);
    }
  });

  it("int covers 0..n-1 and nothing else (approximately uniform; no exact-uniformity claim)", () => {
    const r = createCosmeticRng(10);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = r.int(6);
      expect(Number.isInteger(v)).toBe(true);
      seen.add(v);
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(r.int(1)).toBe(0);
  });

  it("int is approximately uniform over a small range (fixed seed, so never flaky)", () => {
    const r = createCosmeticRng(31);
    const bins = new Array(6).fill(0);
    const n = 12_000;
    for (let i = 0; i < n; i++) bins[r.int(6)]++;
    for (const c of bins) {
      expect(c).toBeGreaterThan(n / 6 - 200);
      expect(c).toBeLessThan(n / 6 + 200);
    }
  });

  it("int rejects an invalid n", () => {
    const r = createCosmeticRng(10);
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => r.int(bad)).toThrow(RangeError);
  });

  it("signed stays within [-1, 1)", () => {
    const r = createCosmeticRng(11);
    for (let i = 0; i < 2000; i++) {
      const v = r.signed();
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThan(1);
    }
  });

  it("reports its state, and the state moves with each draw", () => {
    const r = createCosmeticRng(5);
    const s0 = r.state;
    r.next();
    expect(r.state).not.toBe(s0);
  });
});

describe("cosmetic RNG: fork (K1.8)", () => {
  it("is reproducible", () => {
    const a = createCosmeticRng(77).fork(3);
    const b = createCosmeticRng(77).fork(3);
    expect(Array.from({ length: 100 }, () => a.next())).toEqual(Array.from({ length: 100 }, () => b.next()));
  });

  it("does not advance the parent", () => {
    const parent = createCosmeticRng(77);
    const control = createCosmeticRng(77);
    parent.fork(1);
    parent.fork(2).next();
    expect(parent.state).toBe(control.state);
    expect(parent.next()).toBe(control.next());
  });

  it("does not depend on how much the parent has already drawn", () => {
    const fresh = createCosmeticRng(77);
    const used = createCosmeticRng(77);
    for (let i = 0; i < 123; i++) used.next();
    expect(used.fork(9).next()).toBe(fresh.fork(9).next());
  });

  it("gives different streams for different labels and different parents", () => {
    const p = createCosmeticRng(77);
    expect(p.fork(1).next()).not.toBe(p.fork(2).next());
    expect(createCosmeticRng(1).fork(1).next()).not.toBe(createCosmeticRng(2).fork(1).next());
  });
});

describe("cosmetic RNG: seedFrom", () => {
  it("is deterministic and depends on both inputs", () => {
    expect(seedFrom(1, 2)).toBe(seedFrom(1, 2));
    expect(seedFrom(1, 2)).not.toBe(seedFrom(2, 2));
    expect(seedFrom(1, 2)).not.toBe(seedFrom(1, 3));
    expect(seedFrom(1, 2)).not.toBe(seedFrom(2, 1));
  });

  it("returns an unsigned 32-bit integer", () => {
    for (let e = 0; e < 200; e++) {
      const s = seedFrom(e, e * 7);
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(2 ** 32);
    }
  });
});

/**
 * Cosmetic fixtures: they pin this generator's output so an accidental change is noticed. They are
 * unrelated to the engine's golden replay hashes, and changing them never touches the engine.
 */
describe("cosmetic RNG: fixtures", () => {
  it("seed 12345 produces the recorded values", () => {
    expect(take(12345, 5)).toEqual(FIXTURE_12345);
  });

  it("fork(1) of seed 12345 produces the recorded value", () => {
    expect(createCosmeticRng(12345).fork(1).next()).toBe(FORK_FIXTURE);
  });
});
