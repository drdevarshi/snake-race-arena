/**
 * B5: the body on surfaces, pillars and edges. Each scenario drives the real engine (version 2) at
 * 60 Hz, lays the body along the head's trail exactly as the renderer does, applies body support,
 * and checks every frame:
 *  (a, b) a supported ring rests at surface + r within 10% of r once it has been supported for 0.5 s;
 *  (c) hanging rings keep their spacing within ±5% and bend no more than 30° between neighbours;
 *  (d) no ring sinks more than 10% of r below the walkable top beneath it, or comes closer than
 *      0.9 r to the inside of a solid;
 *  (e) on a narrow pillar top, rings past the edge hang (tested at 12 m and 20 m).
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { FlightSession } from "../flight/session";
import { NEUTRAL, type InputFrame } from "../world3d/controls";
import { HEAD_RADIUS, type FlightState } from "../world3d/flight";
import { surfaceAt } from "../world3d/ground";
import { MODE } from "../world3d/movement";
import { SANDBOX_V2 } from "../world3d/world";
import { radiusProfile, samplePathInto, v3, type Vec3 } from "./bodyPath";
import { createSupportState, MAX_BEND, pushOutBody, restReachable, SETTLE_TIME, supportBody, supportedAt, supportOf, walkableTopBelow } from "./bodySupport";
import { BODY_LENGTH, MAX_RADIUS } from "./dragonBuild";
import { createFollowState, followStep } from "./follow";

const W = SANDBOX_V2;
const RINGS = 120; // the Medium (phone) tier
const FRAME = 1 / 60;

type Setup = (s: FlightState) => void;
type Script = (frame: number, s: FlightState) => Partial<InputFrame>;

type Report = {
  frames: number;
  modes: Set<number>;
  hanging: number; // most rings hanging at once
  maxHangDrop: number; // how far below its supported neighbour a hanging ring got (m)
  /** Ring-frames in support range whose resting place was out of reach within 30° (they hang). */
  unreachable: number;
  /** Time spent placing the body (ms): total and the slowest frame. */
  msTotal: number;
  msMax: number;
  /** Frames over 8 ms. */
  slow: number[];
  /** Every B5 limit broken: how many ring-frames, the worst value and where it first happened. */
  violations: Record<string, { count: number; worst: number; limit: number; first: string }>;
  final: { pts: Vec3[]; supported: boolean[]; r: number[] };
};

/** Drives a version 2 flight and checks the body after every frame. */
function run(size: 12 | 20, setup: Setup, script: Script, seconds: number): Report {
  const scale = size / BODY_LENGTH;
  const session = new FlightSession(size, 2);
  setup(session.state);
  session.prev = { ...session.state };
  const follow = createFollowState(BODY_LENGTH);
  const support = createSupportState();
  const spacing = BODY_LENGTH / (RINGS - 1);
  const radii = Array.from({ length: RINGS }, (_, i) => MAX_RADIUS * radiusProfile(i / (RINGS - 1)));
  const pts = Array.from({ length: RINGS }, () => v3());
  const since = new Array(RINGS).fill(-1); // seconds supported (by the test's own reading), or −1
  const report: Report = { frames: 0, modes: new Set(), hanging: 0, maxHangDrop: 0, unreachable: 0, msTotal: 0, msMax: 0, slow: [], violations: {}, final: { pts, supported: [], r: [] } };
  const frames = Math.round(seconds / FRAME);
  const record = (what: string, value: number, limit: number, f: number, i: number, _unused?: number) => {
    if (value <= limit) return;
    const v = (report.violations[what] ??= { count: 0, worst: value, limit, first: `frame ${f}, ring ${i}` });
    v.count++;
    v.worst = Math.max(v.worst, value);
  };
  for (let f = 0; f < frames; f++) {
    const input = { ...NEUTRAL, ...script(f, session.state) };
    const alpha = session.advance(FRAME * 1000, input);
    const c = session.state;
    const p = session.prev;
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    let dyaw = (c.yaw - p.yaw) % 65536;
    if (dyaw > 32768) dyaw -= 65536;
    if (dyaw < -32768) dyaw += 65536;
    const yaw = ((p.yaw + dyaw * alpha) * 2 * Math.PI) / 65536;
    followStep(follow, { x: lerp(p.x, c.x) / 1000 / scale, y: lerp(p.y, c.y) / 1000 / scale, z: lerp(p.z, c.z) / 1000 / scale, yaw, reset: 0 }, BODY_LENGTH);
    samplePathInto(follow.path, pts, spacing);
    const t0 = performance.now();
    supportBody(support, pts, radii, spacing, scale, FRAME, { world: W, mode: c.mode, headRadius: HEAD_RADIUS[size] / 1000 }, follow.path);
    const ms = performance.now() - t0;
    report.msTotal += ms;
    if (f >= 25) report.msMax = Math.max(report.msMax, ms); // after the first half second (compiling)
    if (ms > 8) report.slow.push(f);
    report.frames++;
    report.modes.add(c.mode);
    if (c.mode === MODE.air) {
      since.fill(-1);
      continue;
    }

    const world = pts.map((q) => ({ x: q.x * scale, y: q.y * scale, z: q.z * scale }));
    const r = radii.map((q) => q * scale);
    const rest = spacing * scale;
    let hanging = 0;
    const supported: boolean[] = [true];
    const hangs: boolean[] = [false];
    for (let i = 1; i < RINGS; i++) {
      const q = world[i];
      // Supported (B5, as clarified 30 Nov): a walkable top within 0.5 m below it, and its resting
      // place there reachable within the 30° bend limit from the ring before it.
      const inRange = supportOf(W, q, r[i]) !== null;
      const top = supportedAt(W, world, r, hangs, i, rest) === null ? null : walkableTopBelow(W, q.x, q.z, q.y);
      supported[i] = top !== null;
      hangs[i] = !supported[i];
      if (inRange && !supported[i]) report.unreachable++;
      // (a, b) resting at surface + r (within 10% of r), once settled.
      if (top !== null) {
        since[i] = since[i] < 0 ? 0 : since[i] + FRAME;
        if (since[i] >= SETTLE_TIME) record("resting at surface + r (±10% r)", Math.abs(q.y - (top + r[i])) / r[i], 0.1, f, i);
      } else {
        since[i] = -1;
        hanging++;
      }
      // (d) never below the walkable top beneath it, never inside a solid.
      const below = walkableTopBelow(W, q.x, q.z, q.y);
      record("sank into the surface (> 10% r)", (0.9 * r[i] - (q.y - below)) / r[i], 1e-6, f, i, 0);
      const probe = { ...q };
      if (pushOutBody(probe, 0.9 * r[i] - 1e-6, W)) record("closer than 0.9 r to a solid", 1, 0, f, i);
    }
    // (c) hanging stretches keep spacing and bend gently.
    for (let i = 1; i < RINGS; i++) {
      if (supported[i] && supported[i - 1]) continue;
      const d = Math.hypot(world[i].x - world[i - 1].x, world[i].y - world[i - 1].y, world[i].z - world[i - 1].z);
      record("hanging spacing (±5%)", Math.abs(d - rest) / rest, 0.05, f, i);
      if (!supported[i] && i < RINGS - 1) {
        const a = sub(world[i], world[i - 1]);
        const b = sub(world[i + 1], world[i]);
        const cos = (a.x * b.x + a.y * b.y + a.z * b.z) / (Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z));
        const bend = Math.acos(Math.min(1, cos));
        record("hanging bend (≤ 30°)", (bend * 180) / Math.PI, (MAX_BEND * 180) / Math.PI, f, i);
      }
      if (!supported[i] && supported[i - 1]) report.maxHangDrop = Math.max(report.maxHangDrop, world[i - 1].y - world[i].y);
    }
    for (let i = 2; i < RINGS; i++) if (!supported[i]) report.maxHangDrop = Math.max(report.maxHangDrop, world[0].y - world[i].y);
    report.hanging = Math.max(report.hanging, hanging);
    report.final = { pts: world, supported, r };
  }
  for (const [what, v] of Object.entries(report.violations))
    GAPS.push(`${size} m ${currentName}: ${what}: ${v.count} ring-frames in ${report.frames} frames, worst ${v.worst.toFixed(3)} (limit ${v.limit.toFixed(3)}), first at ${v.first}`);
  return report;
}

/**
 * Every B5 limit is checked on every frame and every ring, and every violation is recorded with its
 * worst value and where it first happened; each scenario asserts there are none.
 */
const GAPS: string[] = [];

function expectWithin(rep: Report): void {
  const unexpected = Object.entries(rep.violations).map(([what, v]) => `${what}: ${v.count} ring-frames, worst ${v.worst.toFixed(3)} (limit ${v.limit}), first at ${v.first}`);
  expect(unexpected).toEqual([]);
}

let currentName = "";

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** Puts the dragon on the walkable surface under (x, z) in metres, facing yaw (angle units), at speed. */
function onGround(size: 12 | 20, x: number, z: number, yaw: number, speed = 0): Setup {
  return (s) => {
    const R = HEAD_RADIUS[size];
    s.x = x * 1000;
    s.z = z * 1000;
    s.yaw = yaw;
    s.speed = speed;
    s.mode = MODE.ground;
    s.vy = 0;
    // The head rests on the highest point under its footprint, as the engine places it.
    s.y = surfaceAt(W, s.x, s.z, 1_000_000, R, true).top + R;
  };
}

const NORTH = 32_768;
const EAST = 16_384;

describe.each([12, 20] as const)("B5 body support, %i m dragon", (size) => {
  beforeEach((ctx) => {
    currentName = ctx.task.name;
  });
  it("walking and turning on the floor: every ring rests on it", () => {
    const rep = run(size, onGround(size, 150, 150, NORTH, 100), (f) => ({ throttle: 8, turn: f % 300 < 150 ? 4 : -3 }), 8);
    expectWithin(rep);
    expect(rep.final.supported.every(Boolean)).toBe(true);
  });

  it("walking over the hill", () => {
    const rep = run(size, onGround(size, -150, 60, EAST, 100), () => ({ throttle: 8 }), 9);
    expectWithin(rep);
    expect(rep.final.supported.filter(Boolean).length).toBeGreaterThan(RINGS * 0.9);
  });

  it("walking up Ramp A onto the deck, while moving", () => {
    const rep = run(size, onGround(size, 0, 12, NORTH, 100), () => ({ throttle: 8 }), 9);
    expectWithin(rep);
    expect(rep.modes.has(MODE.falling)).toBe(false);
    expect(rep.final.supported.every(Boolean)).toBe(true);
  });

  it("walking under the deck: the deck overhead is never support", () => {
    const rep = run(size, onGround(size, -70, -50, EAST, 100), () => ({ throttle: 8 }), 12);
    expectWithin(rep);
    // Every ring ends on the floor beneath the deck, not on (or in) it.
    for (const q of rep.final.pts.slice(1)) expect(q.y).toBeLessThan(W.deck.y0 / 1000);
    expect(rep.final.supported.every(Boolean)).toBe(true);
  });

  // The two drops of the approved B5 clarification (30 Nov): rings within 0.5 m of the surface below
  // whose resting place cannot be reached within the 30° bend limit hang and drape (they are not
  // forced down); every other rule holds on every ring and frame, with no exemptions.
  it("walking off the deck's far edge: the body drapes over the edge and comes to rest below", () => {
    const rep = run(size, onGround(size, 0, -45, NORTH, 100), () => ({ throttle: 8 }), 10);
    expectWithin(rep);
    expect(rep.modes.has(MODE.falling)).toBe(true);
    expect(rep.hanging).toBeGreaterThan(5);
    expect(rep.unreachable).toBeGreaterThan(0); // the clarification was exercised
    expect(rep.final.supported.every(Boolean)).toBe(true);
    console.log(`B5 timing: ${size} m deck edge: body placement ${(rep.msTotal / rep.frames).toFixed(2)} ms per frame on average, slowest after the first 0.5 s ${rep.msMax.toFixed(1)} ms; frames over 8 ms: ${rep.slow.join(", ") || "none"}`);
  });

  it("walking off Ramp B's 15 m drop: the body drapes over the crest and comes to rest below", () => {
    const rep = run(size, onGround(size, 101, -100, NORTH, 100), () => ({ throttle: 8 }), 10);
    expectWithin(rep);
    expect(rep.modes.has(MODE.falling)).toBe(true);
    expect(rep.hanging).toBeGreaterThan(5);
    expect(rep.unreachable).toBeGreaterThan(0);
    expect(rep.final.supported.every(Boolean)).toBe(true);
    console.log(`B5 timing: ${size} m Ramp B drop: body placement ${(rep.msTotal / rep.frames).toFixed(2)} ms per frame on average, slowest after the first 0.5 s ${rep.msMax.toFixed(1)} ms; frames over 8 ms: ${rep.slow.join(", ") || "none"}`);
  });

  it("(e) standing on a pillar top narrower than the dragon: rings past the edge hang down its side", () => {
    const p = W.pillars[3]; // 7 m across, 30 m tall
    // Stand still for a while.
    const still = run(
      size,
      (s) => {
        onGround(size, p.x / 1000, p.z / 1000, EAST, 0)(s);
        s.y = p.h + HEAD_RADIUS[size];
      },
      () => ({}),
      4,
    );
    expectWithin(still);
    const { pts, supported } = still.final;
    const top = p.h / 1000;
    const onTop = pts.filter((q, i) => supported[i] && Math.abs(q.y - top) < 1.5).length;
    const hangingBelow = pts.filter((q, i) => !supported[i] && q.y < top).length;
    expect(onTop).toBeGreaterThan(5);
    expect(hangingBelow).toBeGreaterThan(5);
  });
});

afterAll(() => {
  console.log(["B5 violations:", ...(GAPS.length ? GAPS : ["none"])].join("\n  "));
});

describe("B5 support definition (approved clarification, 30 Nov)", () => {
  const rest = 0.1;
  const down = { x: 0, y: -1, z: 0 };
  const level = { x: 0, y: 0, z: 1 };
  it("a ring after a resting ring (or the head) can always rest where it is", () => {
    expect(restReachable(W, { x: 150, y: 0.05, z: 150 }, null, 0.05, rest, { x: 150, y: 0.3, z: 150.1 })).not.toBeNull();
  });
  it("hanging straight down 0.3 m above the floor: in support range, but its resting place is out of reach within 30°", () => {
    const prev = { x: 150, y: 0.05 + 0.3, z: 150 };
    const q = { x: 150, y: prev.y - rest, z: 150 };
    expect(supportOf(W, q, 0.05)).not.toBeNull(); // within the 0.5 m detection range
    expect(restReachable(W, prev, down, 0.05, rest, q)).toBeNull(); // would need a 90° turn
  });
  it("running level just above the floor: reachable, and the place found is one spacing away, within 30°, at resting height", () => {
    const prev = { x: 150, y: 0.07, z: 150 };
    const p = restReachable(W, prev, level, 0.05, rest, { x: 150, y: 0.07, z: 150.1 });
    expect(p).not.toBeNull();
    const d = sub(p!, prev);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(rest, 6);
    expect(Math.acos(d.z / rest)).toBeLessThanOrEqual(MAX_BEND + 1e-9);
    expect(p!.y).toBeCloseTo(0.05, 3);
  });
  it("heading down at 60° 0.08 m above its resting height: reachable by turning 30°", () => {
    const prev = { x: 150, y: 0.05 + 0.08, z: 150 };
    const axis = { x: 0, y: -Math.sin(Math.PI / 3), z: Math.cos(Math.PI / 3) };
    expect(restReachable(W, prev, axis, 0.05, rest, { x: 150, y: 0.05, z: 150.06 })).not.toBeNull();
  });
});

describe("B5 (f): body placement never changes gameplay", () => {
  it("the engine state is the same with and without body support", () => {
    const a = new FlightSession(12, 2);
    const b = new FlightSession(12, 2);
    const st = createSupportState();
    const follow = createFollowState(BODY_LENGTH);
    const pts = Array.from({ length: RINGS }, () => v3());
    const radii = Array.from({ length: RINGS }, (_, i) => MAX_RADIUS * radiusProfile(i / (RINGS - 1)));
    for (let t = 0; t < 1500; t++) {
      const input = { ...NEUTRAL, throttle: t < 100 ? -8 : 8, down: t < 150, turn: t % 200 < 100 ? 3 : 0 };
      a.tick(input);
      b.tick(input);
      const s = b.state;
      followStep(follow, { x: s.x / 1000 / (12 / BODY_LENGTH), y: s.y / 1000 / (12 / BODY_LENGTH), z: s.z / 1000 / (12 / BODY_LENGTH), yaw: (s.yaw * 2 * Math.PI) / 65536, reset: 0 }, BODY_LENGTH);
      samplePathInto(follow.path, pts, BODY_LENGTH / (RINGS - 1));
      supportBody(st, pts, radii, BODY_LENGTH / (RINGS - 1), 12 / BODY_LENGTH, 0.02, { world: W, mode: s.mode, headRadius: HEAD_RADIUS[12] / 1000 }, follow.path);
    }
    expect(b.state).toEqual(a.state);
  });
});
