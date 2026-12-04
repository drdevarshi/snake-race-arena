/**
 * K1.10 / K1.11: non-interference verification.
 *
 * Question: can the visual layer's snapshot, contact and over-speed processing change what the
 * engine does? This test replays the three scripted golden flights with an observer attached and
 * checks that nothing changes.
 *
 * How it works
 * - The baseline run and every observed run use the same scripted-flight input, deep-frozen first
 *   and compared with a clone afterwards.
 * - `replay(log, onTick)` hands the observer the LIVE engine state. The observer never passes that
 *   object to visual-processing code. It makes an independent copy and deep-freezes it, and gives
 *   only that copy to processing, so processing cannot reach the engine object (and any write to
 *   the copy throws). The engine's `FlightState` is currently flat (every field is a number), and a
 *   test below checks that. The copy is a shallow spread for a flat state and a structured clone for
 *   anything else, so a future nested field would never be shared by reference.
 * - Around every observer call, every field of the live state (read from the object itself, so
 *   fields added by later engine work are covered automatically, nested ones included), the key set
 *   and the hash are compared. The comparison runs in a `finally` block, so it still happens, and
 *   still records its findings, if visual processing throws.
 * - Per-tick hash sequences must equal the baseline across a cross product of cosmetic seeds,
 *   epoch patterns and frame groupings, and the final hash must equal GOLDEN.
 * - A deliberately mutating observer is run through the same detector and must be caught.
 *
 * What this shows
 * - For the three scripted flights and the matrix below, running this observer changes no live
 *   engine field that exists at the end of an observer call, no key, no per-tick hash, and no final
 *   result, and it leaves the shared input unchanged.
 * - The detector does catch a persistent mutation (see the "evil observer" test).
 *
 * What this does not show
 * - It is strong code-level evidence, not an absolute proof against every possible mutation.
 * - It cannot see a mutation that is made and restored inside a single observer call (a test below
 *   documents this). Such a change would leave no trace in any value the engine goes on to compute.
 * - It covers only these three flights and this matrix, not other inputs.
 * - It does not cover shared module state, and it does not cover the future flight-scene wiring
 *   (Gate F must check that separately).
 *
 * K3 does not exist yet. The contact tracker and the over-speed intensity below are TEMPORARY K1
 * TEST STAND-INS: small functions with the same shape of work (read a frozen frame, keep private
 * counters). They exercise the non-interference harness only. They do NOT validate K3, and K3 must
 * bring its own tests and replace them.
 *
 * This is the only file allowed the extra engine imports: replay, hashHex, SCRIPTED_FLIGHTS,
 * GOLDEN and the type FlightState (see boundary.test.ts, owner decision V14).
 */
import { describe, expect, it } from "vitest";
import { replay, hashHex } from "../../world3d/replay";
import { SCRIPTED_FLIGHTS, GOLDEN } from "../../world3d/scripted";
import type { FlightState } from "../../world3d/flight";
import { createCosmeticRng } from "./cosmeticRng";
import { createSnapshot, writeSnapshot, type EngineFrame } from "./snapshot";

// K1.11: compile-time canary. If the engine renames or removes a field the visual layer reads,
// `npm run typecheck` fails here (and nowhere in production code).
type Assert<T extends true> = T;
export type FlightStateSatisfiesEngineFrame = Assert<FlightState extends EngineFrame ? true : false>;

const ENGINE_FRAME_KEYS: readonly (keyof EngineFrame)[] = ["tick", "x", "y", "z", "yaw", "pitch", "bank", "speed", "vy", "contacts"];

// The engine's FlightState has 13 fields: the 10 the visual layer reads (EngineFrame) and 3 it does not.
const NON_FRAME_KEYS = ["hash", "mode", "settle"] as const;
type ListedKey = keyof EngineFrame | (typeof NON_FRAME_KEYS)[number];
const FLIGHT_STATE_KEYS: readonly ListedKey[] = [...ENGINE_FRAME_KEYS, ...NON_FRAME_KEYS];
// Compile-time: the list above must equal FlightState's keys exactly, in both directions. A field
// added to or removed from the engine fails the type check here, so the change is looked at on purpose.
export type FlightStateKeysAreExact = Assert<
  [Exclude<keyof FlightState, ListedKey>, Exclude<ListedKey, keyof FlightState>] extends [never, never] ? true : false
>;

// ---------------------------------------------------------------------------------------------
// Helpers

type Bag = Record<string, unknown>;

/**
 * Every field of the live state as a flat map of path to primitive value, with the key set of every
 * object recorded too. Nested objects are walked, so a nested mutation cannot hide.
 */
function capture(live: object): Bag {
  const out: Bag = {};
  const seen = new Set<object>();
  const walk = (v: unknown, path: string): void => {
    if (v !== null && typeof v === "object") {
      if (seen.has(v)) return;
      seen.add(v);
      out[`${path}#keys`] = Object.keys(v).sort().join(",");
      for (const k of Object.keys(v)) walk((v as Bag)[k], path ? `${path}.${k}` : k);
    } else out[path] = v;
  };
  walk(live, "");
  return out;
}

function diffFields(before: Bag, after: Bag): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (Object.is(before[k], after[k])) continue;
    out.push(k.endsWith("#keys") ? `key set changed: [${String(before[k])}] -> [${String(after[k])}]` : `${k}: ${String(before[k])} -> ${String(after[k])}`);
  }
  return out;
}

/** True when every own field is a primitive (nothing nested to share by reference). */
const isFlat = (o: object): boolean => Object.values(o).every((v) => v === null || (typeof v !== "object" && typeof v !== "function"));

/** The only thing visual processing may be given: an independent, deep-frozen copy. */
function independentCopy(live: object): Readonly<EngineFrame> {
  const copy = isFlat(live) ? { ...(live as Bag) } : structuredClone(live);
  return deepFreeze(copy) as unknown as Readonly<EngineFrame>;
}

function deepFreeze<T>(v: T): T {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const child of Object.values(v as Bag)) deepFreeze(child);
  }
  return v;
}

/** The detector: compare the full live state and hash before and after `work`. */
function observe(live: object, violations: string[], tick: number, work: () => void): void {
  const before = capture(live);
  try {
    work();
  } finally {
    // Runs even if `work` throws, so a change made before the throw is still recorded.
    for (const d of diffFields(before, capture(live))) violations.push(`tick ${tick}: ${d}`);
  }
}

/** Index of the first difference between two hash sequences, or -1 if identical. */
function firstDivergence(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
  return -1;
}

// TEMPORARY K1 TEST STAND-INS for K3 (see the file comment). They do not validate K3.
// Pure functions of a frozen frame plus private counters.
function createTempContactStandIn() {
  let seen = 0;
  let epoch = Number.NaN;
  let bursts = 0;
  return {
    get bursts() {
      return bursts;
    },
    step(contacts: number, e: number): void {
      if (e !== epoch || contacts < seen) {
        epoch = e;
        seen = contacts; // resync without emitting
        return;
      }
      if (contacts > seen) bursts++;
      seen = contacts;
    },
  };
}
const tempOverSpeedStandIn = (speedMmPerTick: number): number => Math.min(1, Math.max(0, (speedMmPerTick - 800) / (1040 - 800)));

type EpochPattern = "constant-0" | "constant-7" | "changes-mid-run";
const epochAt = (pattern: EpochPattern, tick: number): number =>
  pattern === "constant-0" ? 0 : pattern === "constant-7" ? 7 : tick < 1500 ? 0 : tick < 2200 ? 1 : 2;

type Grouping = 1 | 2 | 3 | 5 | "mixed";

type RunConfig = {
  seed: number;
  epochs: EpochPattern;
  grouping: Grouping;
  /** Extra behaviour run on the LIVE object inside the detector (used only by the evil tests). */
  evil?: (live: FlightState) => void;
};
type Run = { hashes: number[]; final: FlightState; violations: string[]; frames: number; discontinuities: number; bursts: number };

type Log = (typeof SCRIPTED_FLIGHTS)[number]["log"];

function baselineRun(log: Log): { hashes: number[]; final: FlightState } {
  const hashes: number[] = [];
  const final = replay(log, (s) => {
    hashes.push(s.hash);
  });
  return { hashes, final: { ...final } };
}

function observedRun(log: Log, cfg: RunConfig): Run {
  const violations: string[] = [];
  const hashes: number[] = [];
  const root = createCosmeticRng(cfg.seed);
  const sizeRng = root.fork(1);
  const alphaRng = root.fork(2);
  const fxRng = root.fork(3);
  const nextFrameSize = (): number => (cfg.grouping === "mixed" ? sizeRng.int(5) + 1 : cfg.grouping);

  const out = createSnapshot();
  const contacts = createTempContactStandIn();
  let last: Readonly<EngineFrame> | null = null; // frozen copy of the state after the previous tick
  let sinceFrame = 0;
  let frameSize = nextFrameSize();
  let frames = 0;
  let discontinuities = 0;

  const final = replay(log, (live) => {
    // The ONLY thing visual processing ever sees is this frozen copy.
    const copy = independentCopy(live);
    if ((copy as unknown) === live || !Object.isFrozen(copy)) violations.push(`tick ${live.tick}: processing was not given an independent frozen copy`);

    observe(live, violations, live.tick, () => {
      cfg.evil?.(live);
      sinceFrame++;
      if (sinceFrame >= frameSize) {
        // A "frame": prev is the state before the final tick of the frame, as the real session keeps it.
        const prev = last ?? copy;
        writeSnapshot(out, prev, copy, alphaRng.next(), epochAt(cfg.epochs, copy.tick));
        contacts.step(out.contacts, out.epoch);
        tempOverSpeedStandIn(copy.speed);
        fxRng.signed(); // cosmetic randomness is consumed every frame
        for (const [k, v] of Object.entries(out)) if (typeof v === "number" && !Number.isFinite(v)) violations.push(`tick ${live.tick}: snapshot.${k} is not finite`);
        if (out.discontinuity) discontinuities++;
        frames++;
        sinceFrame = 0;
        frameSize = nextFrameSize();
      }
      last = copy;
    });
    hashes.push(live.hash);
  });
  return { hashes, final: { ...final }, violations, frames, discontinuities, bursts: contacts.bursts };
}

const SEEDS = [1, 0xdeadbeef, 424242];
const EPOCHS: EpochPattern[] = ["constant-0", "constant-7", "changes-mid-run"];
const GROUPINGS: Grouping[] = [1, 2, 3, 5, "mixed"];

// ---------------------------------------------------------------------------------------------
// Tests

describe("non-interference: type and field canary (K1.11)", () => {
  it("the engine state carries every field the visual layer reads, as numbers", () => {
    const log = SCRIPTED_FLIGHTS[0].log;
    let checked = 0;
    replay({ ...log, ticks: 5, changes: [] }, (s) => {
      for (const k of ENGINE_FRAME_KEYS) expect(typeof (s as unknown as Bag)[k], `field ${k}`).toBe("number");
      checked++;
    });
    expect(checked).toBe(5);
  });
});

describe("non-interference: the engine state is flat (K1.10)", () => {
  it("every FlightState field is a number, so a shallow copy shares nothing with the engine", () => {
    let checked = 0;
    replay({ ...SCRIPTED_FLIGHTS[0].log, ticks: 5, changes: [] }, (s) => {
      expect(isFlat(s)).toBe(true);
      expect(Object.keys(s).sort()).toEqual([...FLIGHT_STATE_KEYS].sort());
      expect(FLIGHT_STATE_KEYS).toHaveLength(13);
      for (const [k, v] of Object.entries(s)) expect(typeof v, `field ${k}`).toBe("number");
      checked++;
    });
    expect(checked).toBe(5);
  });

  it("independentCopy never shares references, even for a nested state", () => {
    const flat = { tick: 1, x: 2 };
    const flatCopy = independentCopy(flat) as unknown as Bag;
    expect(flatCopy).not.toBe(flat);
    expect(Object.isFrozen(flatCopy)).toBe(true);

    const nested = { tick: 1, pos: { x: 2 }, list: [1, 2] };
    expect(isFlat(nested)).toBe(false);
    const copy = independentCopy(nested) as unknown as typeof nested;
    expect(copy.pos).not.toBe(nested.pos);
    expect(copy.list).not.toBe(nested.list);
    expect(Object.isFrozen(copy.pos)).toBe(true);
    expect(Object.isFrozen(copy.list)).toBe(true);
    expect(Object.isFrozen(nested.pos)).toBe(false); // the original is untouched
    expect(() => {
      copy.pos.x = 9;
    }).toThrow(TypeError);
    expect(nested.pos.x).toBe(2);
  });

  it("the detector sees a mutation inside a nested object", () => {
    const live = { tick: 1, pos: { x: 2 } };
    const v: string[] = [];
    observe(live, v, 1, () => {
      live.pos.x = 5;
    });
    expect(v.join()).toContain("pos.x:");
  });
});

describe("non-interference: the comparison runs even if processing throws", () => {
  it("records a change made before the throw, and still throws", () => {
    const live: Bag = { tick: 1, x: 2, hash: 3 };
    const v: string[] = [];
    expect(() =>
      observe(live, v, 7, () => {
        live.x = 99;
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(v.join()).toContain("tick 7: x:");
  });

  it("records nothing when processing throws without touching the state", () => {
    const live: Bag = { tick: 1, x: 2, hash: 3 };
    const v: string[] = [];
    expect(() =>
      observe(live, v, 7, () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(v).toEqual([]);
  });
});

describe("non-interference: the detector itself", () => {
  it("a frozen copy cannot be written to", () => {
    const copy = Object.freeze({ x: 1, hash: 2 });
    expect(() => {
      (copy as { x: number }).x = 5;
    }).toThrow(TypeError);
  });

  it("reports a field change, a new key, a removed key and a hash change", () => {
    const live: Bag = { tick: 1, x: 2, hash: 3 };
    const mutate = (f: (b: Bag) => void): string[] => {
      const v: string[] = [];
      observe(live, v, 1, () => f(live));
      return v;
    };
    expect(mutate((b) => void (b.x = 99)).join()).toContain("x:");
    expect(mutate((b) => void (b.hash = 4)).join()).toContain("hash:");
    expect(mutate((b) => void (b.extra = 1)).join()).toContain("key set changed");
    expect(mutate((b) => void delete b.extra).join()).toContain("key set changed");
  });

  it("a mutate-and-restore inside one call is NOT seen (documented limit)", () => {
    const live: Bag = { tick: 1, x: 2, hash: 3 };
    const v: string[] = [];
    observe(live, v, 1, () => {
      const old = live.x;
      live.x = 99;
      live.x = old;
    });
    expect(v).toEqual([]);
  });
});

describe.each(SCRIPTED_FLIGHTS.map((f) => [f.name, f] as const))("non-interference on scripted flight %s (K1.10)", (name, flight) => {
  // Identical, deep-frozen input for every run in this block; compared with a clone afterwards.
  const log = deepFreeze(structuredClone(flight.log));
  const cloneJson = JSON.stringify(flight.log);
  const base = baselineRun(log);

  it("the baseline reproduces the existing golden hash", () => {
    expect(hashHex(base.final.hash)).toBe(GOLDEN[name]);
    expect(base.hashes).toHaveLength(log.ticks);
  });

  it(
    `observed runs leave the engine untouched: ${SEEDS.length} seeds x ${EPOCHS.length} epoch patterns x ${GROUPINGS.length} groupings`,
    () => {
      let runs = 0;
      for (const seed of SEEDS) {
        for (const epochs of EPOCHS) {
          for (const grouping of GROUPINGS) {
            const label = `seed ${seed}, epochs ${epochs}, grouping ${grouping}`;
            const run = observedRun(log, { seed, epochs, grouping });
            // 1. The detector saw no change to any live field, the key set or the hash.
            expect(run.violations, label).toEqual([]);
            // 2. Per-tick hash sequence identical to the baseline.
            expect(firstDivergence(run.hashes, base.hashes), `${label}: first diverging tick`).toBe(-1);
            // 3. The whole final state and the final hash match the baseline and GOLDEN.
            expect(run.final, label).toEqual(base.final);
            expect(hashHex(run.final.hash), label).toBe(GOLDEN[name]);
            // 4. The observer really did work, and consecutive-tick frames are never discontinuities.
            expect(run.frames, label).toBeGreaterThan(Math.floor(log.ticks / 5) - 1);
            expect(run.discontinuities, label).toBe(0);
            runs++;
          }
        }
      }
      expect(runs).toBe(SEEDS.length * EPOCHS.length * GROUPINGS.length);
    },
    60_000,
  );

  it("never changes the shared scripted input", () => {
    observedRun(log, { seed: 5, epochs: "changes-mid-run", grouping: "mixed" });
    expect(Object.isFrozen(log)).toBe(true);
    expect(JSON.stringify(log)).toBe(cloneJson);
    expect(JSON.stringify(flight.log)).toBe(cloneJson);
  });

  it("a deliberately mutating observer IS caught: by the detector and by the hash", () => {
    const evil = observedRun(log, {
      seed: 1,
      epochs: "constant-0",
      grouping: 1,
      evil: (live) => {
        if (live.tick === 1000) live.x += 1000; // a persistent 1 m shift, made once
      },
    });
    expect(evil.violations.length).toBeGreaterThan(0);
    expect(evil.violations[0]).toContain("tick 1000");
    expect(evil.violations[0]).toContain("x:");
    expect(firstDivergence(evil.hashes, base.hashes)).toBeGreaterThanOrEqual(0);
    expect(hashHex(evil.final.hash)).not.toBe(GOLDEN[name]);
  });

  it("a mutation made and restored within one call changes no result", () => {
    const quiet = observedRun(log, {
      seed: 1,
      epochs: "constant-0",
      grouping: 1,
      evil: (live) => {
        const old = live.x;
        live.x = old + 123;
        live.x = old;
      },
    });
    expect(quiet.violations).toEqual([]); // the known limit of the detector
    expect(firstDivergence(quiet.hashes, base.hashes)).toBe(-1); // and it cannot alter any engine result
    expect(hashHex(quiet.final.hash)).toBe(GOLDEN[name]);
  });
});
