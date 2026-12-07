/**
 * Cosmetic random numbers (K1) for visual effects only: spark spread, ember drift, ripple jitter.
 *
 * This module imports nothing. It shares no code, state or seed with the game engine, and nothing
 * here may ever feed a gameplay result. Visuals are seeded from a caller-supplied epoch and a
 * per-effect salt (see `seedFrom`), never from the platform's random function or a clock.
 *
 * Generator: mulberry32 (32-bit state, public-domain algorithm). Fast, allocation-free per draw,
 * and identical in every browser and in Node.
 */

export type CosmeticRng = {
  /** In [0, 1), with 32-bit resolution (a multiple of 2^-32). Approximately uniform. */
  next(): number;
  /** In [a, b), a scaled `next()`, so the same 32-bit resolution. */
  range(a: number, b: number): number;
  /**
   * Integer in [0, n), computed as floor(next() * n). Approximately uniform, not exactly: next() has
   * 2^32 distinct values, so some integers can be chosen once more often than others, a relative
   * bias of at most about n / 2^32 (negligible for visual effects). No rejection sampling is used.
   * `n` must be an integer of at least 1.
   */
  int(n: number): number;
  /** In [-1, 1), a scaled `next()`, so the same 32-bit resolution. */
  signed(): number;
  /**
   * An independent generator for `label`. It is derived from this generator's original seed, not
   * from its current position, so it is reproducible whatever has been drawn so far, and creating
   * it never advances this generator.
   */
  fork(label: number): CosmeticRng;
  /** The current 32-bit state (for tests and debugging). */
  readonly state: number;
};

const TWO_POW_32 = 4_294_967_296;

/** Mixes two numbers into one well-spread unsigned 32-bit value. */
function mix32(a: number, b: number): number {
  let h = (a >>> 0) ^ Math.imul(b >>> 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A seed for one effect: the same epoch and salt always give the same seed. */
export function seedFrom(epoch: number, salt: number): number {
  return mix32(epoch, salt);
}

export function createCosmeticRng(seed: number): CosmeticRng {
  const root = seed >>> 0;
  let s = root;

  const rng: CosmeticRng = {
    next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / TWO_POW_32;
    },
    range(a, b) {
      return a + (b - a) * rng.next();
    },
    int(n) {
      if (!Number.isInteger(n) || n < 1) throw new RangeError(`int(n): n must be an integer >= 1, got ${n}`);
      return Math.floor(rng.next() * n);
    },
    signed() {
      return rng.next() * 2 - 1;
    },
    fork(label) {
      return createCosmeticRng(mix32(root, label));
    },
    get state() {
      return s;
    },
  };
  return rng;
}
