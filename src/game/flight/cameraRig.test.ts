/**
 * B11: the camera. Reference framing per mode, steady state, blending on mode changes, smoothness
 * limits, collision protection and the head always in view, over the three v2 scripted flights and
 * seeded B7 stress runs at both sizes. B11 (f) as clarified by the owner on 1 Dec 2026: the head must
 * be actually visible, not only inside the view frustum; no solid may hide it completely. The line of
 * sight is measured on every tick and reported; the scripted flights must never hide it. (Version 1 flights keep exactly the M2a camera; its own
 * guarantees are checked by the M2a stress test, unchanged.)
 */
import { afterAll, describe, expect, it } from "vitest";
import { decodeInput, NEUTRAL, type InputFrame } from "../world3d/controls";
import { HEAD_RADIUS, type FlightState } from "../world3d/flight";
import { surfaceAt } from "../world3d/ground";
import { createWorldFlight, MODE, stepWorld } from "../world3d/movement";
import { SCRIPTED_FLIGHTS_V2 } from "../world3d/scripted";
import { nextGap, nextInput, setupRun } from "../world3d/testkit/stressRuns";
import { groundHeight, SANDBOX, SANDBOX_V2 } from "../world3d/world";
import { BLEND_TIME, CAMERA_CLEARANCE, clearView, createRig, desired, FRAMING, lineHit, MAX_ACCEL, MAX_SPEED, MAX_TURN, pushOut, stepRig, type RigState, type RigTarget, type Vec } from "./cameraRig";

const W = SANDBOX_V2;
const DT = 0.02;
/**
 * The screens the head must stay visible on (B11 f), with the scene's fields of view (FlightScene:
 * 58° vertical in landscape, 72° in portrait; near plane 0.3 m).
 */
const VIEWS = [
  { name: "laptop 1280×800", aspect: 1280 / 800, fov: 58 },
  { name: "laptop 1920×1080", aspect: 1920 / 1080, fov: 58 },
  { name: "iPhone 13 portrait", aspect: 390 / 844, fov: 72 },
  { name: "iPhone 13 landscape", aspect: 844 / 390, fov: 58 },
];
const NEAR = 0.3;

/**
 * How far inside the camera's view frustum the whole head is (m; negative = some of it is outside),
 * on the narrowest of the screens. The camera never rolls: its up is world up projected.
 */
function headInView(rig: RigState, head: { x: number; y: number; z: number }, R: number): number {
  const f = rig.dir;
  let rx = f.z;
  let rz = -f.x; // a horizontal side vector, square to forward (the camera never rolls)
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  // up = right × forward
  const upx = 0 * f.z - rz * f.y;
  const upy = rz * f.x - rx * f.z;
  const upz = rx * f.y - 0 * f.x;
  const vx = head.x - rig.pos.x;
  const vy = head.y - rig.pos.y;
  const vz = head.z - rig.pos.z;
  const z = vx * f.x + vy * f.y + vz * f.z;
  const x = vx * rx + vz * rz;
  const y = vx * upx + vy * upy + vz * upz;
  let worst = z - NEAR - R;
  for (const v of VIEWS) {
    const tv = Math.tan(((v.fov / 2) * Math.PI) / 180);
    const th = tv * v.aspect;
    // Distance inside each side plane (planes through the eye; a sphere fits when all are ≥ R).
    const inH = (z * th - Math.abs(x)) / Math.hypot(1, th) - R;
    const inV = (z * tv - Math.abs(y)) / Math.hypot(1, tv) - R;
    worst = Math.min(worst, inH, inV);
  }
  return worst;
}

/**
 * Is the head completely hidden from the camera by a solid (B11 f, clarified 1 Dec 2026)? It is when
 * the lines of sight to its centre (stopping at its surface) and to points 0.9 R above, below, left and
 * right of the centre (as seen from the camera) are all blocked. One clear line means part of the head
 * shows.
 */
function headHidden(cam: Vec, head: Vec, R: number): boolean {
  const v = { x: head.x - cam.x, y: head.y - cam.y, z: head.z - cam.z };
  const L = Math.hypot(v.x, v.y, v.z);
  if (L <= R) return false;
  let sx = v.z / L;
  let sz = -v.x / L;
  const sl = Math.hypot(sx, sz) || 1;
  sx /= sl;
  sz /= sl;
  const k = 0.9 * R;
  const pts = [
    { x: head.x - (v.x / L) * R, y: head.y - (v.y / L) * R, z: head.z - (v.z / L) * R },
    { x: head.x, y: head.y + k, z: head.z },
    { x: head.x, y: head.y - k, z: head.z },
    { x: head.x + sx * k, y: head.y, z: head.z + sz * k },
    { x: head.x - sx * k, y: head.y, z: head.z - sz * k },
  ];
  return pts.every((q) => lineHit(cam, q, W) !== null);
}

const target = (s: FlightState, size: number) => ({
  head: { x: s.x / 1000, y: s.y / 1000, z: s.z / 1000 },
  yaw: (s.yaw / 65536) * 2 * Math.PI,
  pitch: (s.pitch / 65536) * 2 * Math.PI,
  size,
  mode: s.mode,
});

type Stats = {
  ticks: number;
  worstSpeed: number;
  worstDv: number;
  worstTurn: number;
  worstHead: number;
  inside: number;
  pushedTicks: number;
  outOfView: number;
  outRuns: Set<number>;
  run: number;
  samples: string[];
  /** Line of sight (B11 f, clarified): ticks with the head completely hidden, runs, stretches. */
  hidden: number;
  hiddenRuns: Set<number>;
  streak: number;
  longestHidden: number;
  longestAt: string;
  /** Hidden stretches by length: ≤ 5, 6–15, 16–25, 26–50, over 50 ticks. */
  stretches: number[];
};
const newStats = (): Stats => ({
  ticks: 0,
  worstSpeed: 0,
  worstDv: 0,
  worstTurn: 0,
  worstHead: Infinity,
  inside: 0,
  pushedTicks: 0,
  outOfView: 0,
  outRuns: new Set(),
  run: 0,
  samples: [],
  hidden: 0,
  hiddenRuns: new Set(),
  streak: 0,
  longestHidden: 0,
  longestAt: "none",
  stretches: [0, 0, 0, 0, 0],
});
const endStretch = (st: Stats) => {
  if (st.streak > 0) st.stretches[st.streak <= 5 ? 0 : st.streak <= 15 ? 1 : st.streak <= 25 ? 2 : st.streak <= 50 ? 3 : 4]++;
  st.streak = 0;
};

/** Is p inside a solid or closer than the clearance to one (with 1 cm of slack)? */
function tooClose(p: { x: number; y: number; z: number }): boolean {
  const c = CAMERA_CLEARANCE - 0.01;
  for (const s of [...W.pillars, ...W.poles]) if (Math.hypot(p.x - s.x / 1000, p.z - s.z / 1000) < s.r / 1000 + c && p.y < s.h / 1000 + c) return true;
  const b = W.deck;
  if (p.x > b.x0 / 1000 - c && p.x < b.x1 / 1000 + c && p.z > b.z0 / 1000 - c && p.z < b.z1 / 1000 + c && p.y > b.y0 / 1000 - c && p.y < b.y1 / 1000 + c) return true;
  for (const r of W.ramps) {
    if (p.x <= r.x0 / 1000 || p.x >= r.x1 / 1000 || p.z <= r.z0 / 1000 || p.z >= r.z1 / 1000) continue;
    const L = (r.z1 - r.z0) / 1000;
    const top = r.rise < 0 ? (r.h / 1000) * (r.z1 / 1000 - p.z) / L : (r.h / 1000) * (p.z - r.z0 / 1000) / L;
    if (p.y < top) return true;
  }
  return p.y < groundHeight(W, Math.round(p.x * 1000), Math.round(p.z * 1000)) / 1000 + c;
}

/** Steps the camera after each engine tick and checks the B11 limits. */
function watch(size: number, stats: Stats) {
  const rig = createRig();
  let prevVel = { x: 0, y: 0, z: 0 };
  let prevDir = { x: 0, y: 0, z: 1 };
  let prevPos = { x: 0, y: 0, z: 0 };
  let first = true;
  let tick = 0;
  return (s: FlightState) => {
    stepRig(rig, target(s, size), DT, W);
    const v = rig.vel;
    const moved = Math.hypot(rig.pos.x - prevPos.x, rig.pos.y - prevPos.y, rig.pos.z - prevPos.z) / DT;
    const dv = Math.hypot(v.x - prevVel.x, v.y - prevVel.y, v.z - prevVel.z);
    const turn = (Math.acos(Math.min(1, prevDir.x * rig.dir.x + prevDir.y * rig.dir.y + prevDir.z * rig.dir.z)) * 180) / Math.PI;
    const inside = headInView(rig, { x: s.x / 1000, y: s.y / 1000, z: s.z / 1000 }, HEAD_RADIUS[size as 12 | 20] / 1000);
    if (!first) {
      if (rig.pushed) stats.pushedTicks++;
      else {
        // Speed and velocity changes, except while being pushed out of a solid (B11 d).
        stats.worstSpeed = Math.max(stats.worstSpeed, moved);
        stats.worstDv = Math.max(stats.worstDv, dv);
      }
      stats.worstTurn = Math.max(stats.worstTurn, turn);
    }
    stats.worstHead = Math.min(stats.worstHead, inside);
    if (inside < 0) {
      // Reported with the run and tick, so a failure can be replayed (setupRun(run), tick).
      if (stats.samples.length < 5) stats.samples.push(`run ${stats.run} tick ${tick} mode ${s.mode}: ${(-inside).toFixed(2)} m outside`);
      stats.outOfView++;
      stats.outRuns.add(stats.run);
    }
    if (tooClose(rig.pos)) stats.inside++;
    if (headHidden(rig.pos, { x: s.x / 1000, y: s.y / 1000, z: s.z / 1000 }, HEAD_RADIUS[size as 12 | 20] / 1000)) {
      stats.hidden++;
      stats.hiddenRuns.add(stats.run);
      stats.streak++;
      if (stats.streak > stats.longestHidden) {
        stats.longestHidden = stats.streak;
        stats.longestAt = `run ${stats.run} size ${size} ticks ${tick - stats.streak + 1}–${tick} mode ${s.mode}`;
      }
    } else endStretch(stats);
    stats.ticks++;
    tick++;
    first = false;
    prevVel = { ...v };
    prevDir = { ...rig.dir };
    prevPos = { ...rig.pos };
  };
}

const REPORT: string[] = [];

/**
 * Line-of-sight targets set by the owner on 1 Dec 2026 ("guard today's figures"), with the B11 (d)
 * smoothness limits unchanged: the head is never completely hidden in the scripted flights; walking
 * off the deck's far edge it is hidden for at most 0.75 s at a time; over the stress runs it is hidden
 * on at most 1.5 % of ticks and for at most 6 s at a time.
 */
const HIDDEN_MAX_SHARE = 0.015;
const HIDDEN_MAX_STRETCH = 6;
const DECK_EDGE_MAX_STRETCH = 0.75;

function expectLimits(name: string, st: Stats) {
  endStretch(st);
  REPORT.push(
    `${name}: line of sight (B11 f, clarified): head completely hidden on ${st.hidden} of ${st.ticks} ticks (${((100 * st.hidden) / st.ticks).toFixed(3)}%) in ${st.hiddenRuns.size} runs; hidden stretches ≤5 / 6–15 / 16–25 / 26–50 / >50 ticks: ${st.stretches.join(" / ")}; longest ${st.longestHidden} ticks (${(st.longestHidden * DT).toFixed(2)} s, ${st.longestAt})`,
  );
  REPORT.push(
    `${name}: speed ≤ ${st.worstSpeed.toFixed(1)} m/s, Δv ≤ ${st.worstDv.toFixed(2)} m/s per tick (${st.pushedTicks} of ${st.ticks} ticks pushed out of a solid), view turn ≤ ${(st.worstTurn / DT).toFixed(0)}°/s, whole head at least ${st.worstHead.toFixed(2)} m inside the view on every screen (outside on ${st.outOfView} ticks in ${st.outRuns.size} runs${st.samples.length ? `: ${st.samples.join("; ")}` : ""})`,
  );
  expect(st.worstSpeed).toBeLessThanOrEqual(MAX_SPEED + 1e-6);
  expect(st.worstDv).toBeLessThanOrEqual(MAX_ACCEL * DT + 1e-6);
  expect(st.worstTurn).toBeLessThanOrEqual(((MAX_TURN * DT) * 180) / Math.PI + 1e-6);
  expect(st.outOfView).toBe(0); // the whole head inside the view on every screen, every tick (f)
  expect(st.inside).toBe(0);
}

afterAll(() => console.log(["B11 camera figures:", ...REPORT].join("\n  ")));

describe("B11 camera", () => {
  it("reference framing per mode and size (a)", () => {
    const want: [number, number, number, number][] = [
      // mode, size, back (m), up (m)
      [MODE.air, 12, 19.2, 6],
      [MODE.air, 20, 32, 10],
      [MODE.ground, 12, 14.4, 4.2],
      [MODE.ground, 20, 24, 7],
      [MODE.falling, 12, 16.8, 7.2],
      [MODE.falling, 20, 28, 12],
    ];
    for (const [mode, size, back, up] of want) {
      const d = desired({ head: { x: 0, y: 50, z: 0 }, yaw: 0, pitch: 0, size }, 0, 0, FRAMING[mode]);
      expect(-d.pos.z).toBeCloseTo(back, 6);
      expect(d.pos.y - 50).toBeCloseTo(up, 6);
      // Falling looks down toward the landing area; the others look level, ahead of the head.
      if (mode === MODE.falling) expect(d.look.y).toBeLessThan(50);
      else expect(d.look.y).toBeCloseTo(50, 6);
    }
  });

  it.each([12, 20] as const)("steady state within 15 percent of the reference after 2 s, Air and Ground (b), size %i m", (size) => {
    for (const mode of [MODE.air, MODE.ground]) {
      const s = createWorldFlight(W, 2);
      Object.assign(s, { x: 150_000, z: 150_000, yaw: 32_768, mode, vy: 0, speed: mode === MODE.air ? 500 : 160 });
      s.y = mode === MODE.air ? 60_000 : surfaceAt(W, s.x, s.z, 1e6, HEAD_RADIUS[size], true).top + HEAD_RADIUS[size];
      const rig = createRig();
      const input: InputFrame = { ...NEUTRAL, throttle: mode === MODE.air ? 0 : 8 };
      for (let t = 0; t < 200; t++) {
        stepWorld(s, input, { world: W, size, rules: 2 });
        stepRig(rig, target(s, size), DT, W);
        if (t >= 100) {
          const ref = desired(target(s, size), 0, 0, FRAMING[mode]).pos;
          const off = { x: rig.pos.x - s.x / 1000, y: rig.pos.y - s.y / 1000, z: rig.pos.z - s.z / 1000 };
          const refOff = { x: ref.x - s.x / 1000, y: ref.y - s.y / 1000, z: ref.z - s.z / 1000 };
          const err = Math.hypot(off.x - refOff.x, off.y - refOff.y, off.z - refOff.z) / Math.hypot(refOff.x, refOff.y, refOff.z);
          expect(err, `mode ${mode}, tick ${t}`).toBeLessThanOrEqual(0.15);
        }
      }
    }
  });

  it("blends to the new framing in 0.6–1.0 s without overshooting (c)", () => {
    for (const [from, to] of [
      // Every change between the three modes.
      [MODE.air, MODE.ground],
      [MODE.air, MODE.falling],
      [MODE.ground, MODE.air],
      [MODE.ground, MODE.falling],
      [MODE.falling, MODE.air],
      [MODE.falling, MODE.ground],
    ]) {
      const rig = createRig();
      const t0 = { head: { x: 0, y: 20, z: 100 }, yaw: 0, pitch: 0, size: 12, mode: from };
      stepRig(rig, t0, DT, W);
      for (let i = 0; i < 100; i++) stepRig(rig, t0, DT, W);
      const a = FRAMING[from].back;
      const b = FRAMING[to].back;
      let done = -1;
      for (let i = 1; i <= 100; i++) {
        stepRig(rig, { ...t0, mode: to }, DT, W);
        const x = rig.framing.back;
        // Never beyond either end (no overshoot at all, well inside the 10% allowed).
        expect((x - a) * (b - a)).toBeGreaterThanOrEqual(-1e-9);
        expect((x - b) * (a - b)).toBeGreaterThanOrEqual(-1e-9);
        if (done < 0 && Math.abs(x - b) < 1e-9) done = i * DT;
      }
      expect(done).toBeGreaterThanOrEqual(0.6 - 1e-9);
      expect(done).toBeLessThanOrEqual(1.0 + 1e-9);
      expect(BLEND_TIME).toBeGreaterThanOrEqual(0.6);
    }
  });

  it.each(SCRIPTED_FLIGHTS_V2.map((f) => [f.name, f] as const))("scripted flight %s: smooth, clear of solids, head in view (d–f)", (name, f) => {
    const st = newStats();
    const s = createWorldFlight(W, 2);
    const check = watch(f.log.size, st);
    let input = NEUTRAL;
    let next = 0;
    for (let t = 0; t < f.log.ticks; t++) {
      while (next < f.log.changes.length && f.log.changes[next][0] === t) input = decodeInput(f.log.changes[next++][1]);
      stepWorld(s, input, { world: W, size: f.log.size, rules: 2 });
      check(s);
    }
    expectLimits(name, st);
    expect(st.hidden).toBe(0); // the head is never completely hidden by a solid (f, clarified)
  });

  const CAM_RUNS = Number(process.env.CAM_RUNS ?? 10_000);
  it(`over ${CAM_RUNS} seeded B7 stress runs at both sizes (d–f)`, () => {
    const st = newStats();
    for (let i = 0; i < CAM_RUNS; i++) {
      const { r, size, s } = setupRun(i);
      st.run = i;
      const check = watch(size, st);
      let input = NEUTRAL;
      let nextChange = 0;
      for (let t = 0; t < 1500; t++) {
        if (t === nextChange) {
          input = nextInput(r);
          nextChange = t + nextGap(r);
        }
        stepWorld(s, input, { world: W, size, rules: 2 });
        check(s);
      }
    }
    expectLimits("stress runs", st);
    // The share is a figure of the full set of 10,000 runs (a smaller sample, CAM_RUNS < 10,000, varies).
    if (CAM_RUNS >= 10_000) expect(st.hidden / st.ticks).toBeLessThanOrEqual(HIDDEN_MAX_SHARE);
    expect(st.longestHidden * DT).toBeLessThanOrEqual(HIDDEN_MAX_STRETCH);
  }, 3_600_000);
});

describe("B11 (f) line of sight (clarified by the owner, 1 Dec 2026)", () => {
  const P = W.pillars[3]; // x −35 m, z 15 m, radius 3.5 m, 30 m tall
  const px = P.x / 1000;
  const pz = P.z / 1000;

  it("lineHit finds each kind of solid between two points, and nothing when the line is clear", () => {
    const cases: [string, Vec, Vec, string | null][] = [
      ["through a pillar", { x: px - 20, y: 5, z: pz }, { x: px + 20, y: 5, z: pz }, "pillar"],
      ["over the pillar's top", { x: px - 20, y: 35, z: pz }, { x: px + 20, y: 35, z: pz }, null],
      ["past the pillar's side", { x: px - 20, y: 5, z: pz + 4 }, { x: px + 20, y: 5, z: pz + 4 }, null],
      ["through the deck", { x: 0, y: 25, z: -50 }, { x: 0, y: 2, z: -50 }, "deck"],
      ["under the deck", { x: -30, y: 6, z: -50 }, { x: 30, y: 6, z: -50 }, null],
      ["through Ramp A", { x: -20, y: 1, z: -10 }, { x: -20, y: 30, z: -50 }, "ramp"],
      ["above Ramp A", { x: -20, y: 16, z: -5 }, { x: -20, y: 30, z: -38 }, null],
      ["through the hill", { x: -150, y: 5, z: 60 }, { x: -30, y: 5, z: 60 }, "hill"],
      ["over the hill", { x: -150, y: 25, z: 60 }, { x: -30, y: 25, z: 60 }, null],
      ["into the floor", { x: 150, y: 5, z: 150 }, { x: 160, y: -1, z: 150 }, "floor"],
    ];
    for (const [name, a, b, what] of cases) expect(lineHit(a, b, W)?.what ?? null, name).toBe(what);
  });

  it("clearView keeps the reference place whenever it and the camera both see the head", () => {
    const head = { x: 150, y: 1, z: 150 };
    const p = { x: 150, y: 5.2, z: 135.6 };
    expect(clearView(head, p, W, 12, p)).toBe(p);
  });

  it("clearView: dragon below the deck's far edge, camera stuck on the deck top: aims for a place that sees the head and that it can reach without going through the deck", () => {
    const head = { x: 0, y: 1, z: -72 };
    const cam = { x: 0, y: 16.2, z: -56 }; // on the deck top, 1.2 m clearance
    const want = { x: 0, y: 8, z: -55 }; // the reference place, under the deck
    pushOut(want, W);
    expect(lineHit(head, cam, W)?.what).toBe("deck");
    const aim = clearView(head, want, W, 20, cam);
    expect(lineHit(head, aim, W)).toBeNull();
    expect(lineHit(cam, aim, W)).toBeNull();
  });

  it("clearView: a pillar between the head and the camera: the aim sees the head and keeps its distance", () => {
    const head = { x: px, y: 8, z: pz - 10 };
    const cam = { x: px, y: 14, z: pz + 22 };
    expect(lineHit(head, cam, W)?.what).toBe("pillar");
    const aim = clearView(head, { ...cam }, W, 20, cam);
    expect(lineHit(head, aim, W)).toBeNull();
    expect(Math.hypot(aim.x - head.x, aim.y - head.y, aim.z - head.z)).toBeGreaterThanOrEqual(0.5 * 20 - 1e-9);
  });

  it.each([12, 20] as const)("walking off the deck's far edge (the 1 Dec iPhone report), size %i m: the camera regains sight of the head within 0.75 s, within the smoothness limits", (size) => {
    // Walking off the deck's far edge at about 5 m/s: the head drops 15 m below the deck's top while
    // the camera is above it. The drop cannot be foreseen while the dragon walks level, so the head may
    // be hidden briefly; the v7 camera kept it hidden 2.1 s (12 m) and 3.5 s (20 m).
    const s = createWorldFlight(W, 2);
    Object.assign(s, { x: 0, z: -45_000, yaw: 32_768, mode: MODE.ground, speed: 100, vy: 0 });
    s.y = surfaceAt(W, s.x, s.z, 1e6, HEAD_RADIUS[size], true).top + HEAD_RADIUS[size];
    const st = newStats();
    const check = watch(size, st);
    for (let t = 0; t < 600; t++) {
      stepWorld(s, { ...NEUTRAL, throttle: 1 }, { world: W, size, rules: 2 });
      check(s);
    }
    expect(s.z).toBeLessThan(-61_000); // it did walk off the edge
    expectLimits(`walking off the deck's far edge, ${size} m`, st);
    expect(st.longestHidden * DT).toBeLessThanOrEqual(DECK_EDGE_MAX_STRETCH);
  });
});

describe("B11 (f) line of sight: vertical and near-vertical segments (v8.1, independent review F1)", () => {
  // Expected first-hit fractions t are worked out by hand from the segment's heights; tolerance 1e-6
  // (the vertical cases are exact up to rounding).
  const P = W.pillars[3]; // x −35 m, z 15 m, radius 3.5 m, 30 m tall
  const px = P.x / 1000;
  const pz = P.z / 1000;
  const ph = P.h / 1000;
  const pr = P.r / 1000;
  const Q = W.poles[0];
  const qx = Q.x / 1000;
  const qz = Q.z / 1000;
  const qh = Q.h / 1000;
  const hx = W.hill.x / 1000; // the hill's centre: dome 22 m high, 60 m radius
  const hz = W.hill.z / 1000;
  const TOL = 1e-6;
  type C = [string, Vec, Vec, string | null, number | null];
  const cases: C[] = [
    // name, from, to, expected solid (null: clear), expected t (null: not checked)
    ["V1 vertical from 10 m above pillar 3 to 5 m below its top", { x: px, y: ph + 10, z: pz }, { x: px, y: ph - 5, z: pz }, "pillar", 10 / 15],
    ["V2 vertical starting inside pillar 3 (5 m up), rising above it", { x: px, y: 5, z: pz }, { x: px, y: ph + 5, z: pz }, "pillar", 0],
    ["V5 vertical from 4 m above pole 0 to 4 m below its top", { x: qx, y: qh + 4, z: qz }, { x: qx, y: qh - 4, z: qz }, "pole", 0.5],
    ["V6 as V1 but 1 µm sideways", { x: px, y: ph + 10, z: pz }, { x: px + 1e-6, y: ph - 5, z: pz }, "pillar", 10 / 15],
    ["H1 vertical at the hill's centre from 30 m to 10 m (top at 22 m)", { x: hx, y: 30, z: hz }, { x: hx, y: 10, z: hz }, "hill", 8 / 20],
    ["H2 vertical starting inside the hill (10 m) rising to 30 m", { x: hx, y: 10, z: hz }, { x: hx, y: 30, z: hz }, "hill", 0],
    ["H4 as H1 but 1 µm sideways", { x: hx, y: 30, z: hz }, { x: hx + 1e-6, y: 10, z: hz }, "hill", 8 / 20],
    ["H1b vertical 30 m from the hill's centre (top 16.5 m), from 20 m to 10 m", { x: hx + 30, y: 20, z: hz }, { x: hx + 30, y: 10, z: hz }, "hill", 3.5 / 10],
    ["V3 vertical above pillar 3's top (both ends outside)", { x: px, y: ph + 10, z: pz }, { x: px, y: ph + 1, z: pz }, null, null],
    ["V4 vertical 0.5 m beside pillar 3, from 40 m to 2 m", { x: px + pr + 0.5, y: 40, z: pz }, { x: px + pr + 0.5, y: 2, z: pz }, null, null],
    ["V4b vertical 0.5 m beside pole 0", { x: qx + Q.r / 1000 + 0.5, y: qh + 4, z: qz }, { x: qx + Q.r / 1000 + 0.5, y: 2, z: qz }, null, null],
    ["H3 vertical above the hill's top, from 40 m to 23 m", { x: hx, y: 40, z: hz }, { x: hx, y: 23, z: hz }, null, null],
    ["H3b vertical just outside the hill's radius (61 m), from 20 m to 1 m", { x: hx + 61, y: 20, z: hz }, { x: hx + 61, y: 1, z: hz }, null, null],
    ["D1 vertical through the deck (12–15 m) from 25 m to 5 m", { x: 0, y: 25, z: -50 }, { x: 0, y: 5, z: -50 }, "deck", 10 / 20],
    // Ramp A rises from the floor at z = +1 m to 15 m at z = −40 m: at z = −20 m its top is 15·21/41 m.
    ["R1 vertical into Ramp A at z −20 m (top 15·21/41 m) from 20 m to 2 m", { x: -20, y: 20, z: -20 }, { x: -20, y: 2, z: -20 }, "ramp", (20 - (15 * 21) / 41) / 18],
    ["T1 tangent to pillar 3's side", { x: px - 20, y: 5, z: pz + pr }, { x: px + 20, y: 5, z: pz + pr }, null, null],
    // Under 1 µm sideways but crossing the circle's edge (0.8 µm in all, a quarter of it on the start's
    // side of the edge): the footprint is solved for, not taken from the start point (v8.1 review).
    // CF1 false positive before: starts over the pillar, leaves it at t = 0.25 while still 6.25 m above
    // the top, and comes below the top (t = 2/3) only once outside: clear.
    ["CF1 0.8 µm sideways, starts over pillar 3, leaves at t 0.25 while above its top", { x: px + pr - 2e-7, y: ph + 10, z: pz }, { x: px + pr + 6e-7, y: ph - 5, z: pz }, null, null],
    // CF2 false negative before: starts beside the pillar, over it from t = 0.25, below its top from
    // t = 2/3: hits the top at t = 2/3.
    ["CF2 0.8 µm sideways, starts beside pillar 3, over it from t 0.25, through its top at t 2/3", { x: px + pr + 2e-7, y: ph + 10, z: pz }, { x: px + pr - 6e-7, y: ph - 5, z: pz }, "pillar", 10 / 15],
    // CF3 below the top all along, beside the pillar, entering its side at t = 0.75.
    ["CF3 0.8 µm sideways below pillar 3's top, entering its side at t 0.75", { x: px + pr + 6e-7, y: ph - 5, z: pz }, { x: px + pr - 2e-7, y: ph - 6, z: pz }, "pillar", 0.75],
    // CF4 as CF2 at pole 0 (radius 0.7 m), crossing its edge in z.
    ["CF4 0.8 µm sideways, starts beside pole 0, over it from t 0.25, through its top at t 0.5", { x: qx, y: qh + 4, z: qz + Q.r / 1000 + 2e-7 }, { x: qx, y: qh - 4, z: qz + Q.r / 1000 - 6e-7 }, "pole", 0.5],
  ];
  it.each(cases)("%s", (_name, a, b, what, t) => {
    const hit = lineHit(a, b, W);
    if (what === null) expect(hit).toBeNull();
    else {
      expect(hit?.what).toBe(what);
      if (t !== null) expect(Math.abs((hit?.t ?? Infinity) - t)).toBeLessThanOrEqual(TOL);
    }
  });

  it("clearView: the head descending vertically onto the hill: the look-ahead point inside the hill is rejected, and the camera still steers to a place that sees the head", () => {
    // The head 0.8 m above the hill's far slope (40 m from the centre: surface 12.22 m), sinking at
    // 6 m/s with no sideways movement; the reference place is on the near side, low, with the dome
    // between it and the head.
    const surf = 22 * (1 - (40 * 40) / (60 * 60));
    const head = { x: hx + 40, y: surf + 0.6 + 0.8, z: hz };
    const ahead = { x: head.x, y: head.y - 6 * 0.5, z: head.z }; // 0.5 s ahead: inside the hill
    const p = { x: hx - 66, y: 4, z: hz };
    expect(lineHit(head, p, W)?.what).toBe("hill"); // the reference place does not see the head
    // stepRig drops a look-ahead point that lies past a solid: the vertical segment must report it.
    const toAhead = lineHit(head, ahead, W);
    expect(toAhead?.what).toBe("hill");
    expect(Math.abs((toAhead?.t ?? Infinity) - (head.y - surf) / (head.y - ahead.y))).toBeLessThanOrEqual(TOL);
    // With the point rejected (null), the camera aims for a place that sees the head and can reach it.
    const aim = clearView(head, p, W, 12, p, null);
    expect(aim).not.toBe(p);
    expect(lineHit(head, aim, W)).toBeNull();
    expect(lineHit(p, aim, W)).toBeNull();
    // Had it been kept, no place could also see a point inside the hill: the camera would not steer.
    expect(clearView(head, p, W, 12, p, ahead)).toBe(p);
  });

  it("stepRig: a vertical descent onto the hill's top (speed 0, Down held): head never hidden, all limits kept", () => {
    const s = createWorldFlight(W, 2);
    Object.assign(s, { x: W.hill.x, z: W.hill.z, y: 30_000, yaw: 0, speed: 0, mode: MODE.air, vy: 0 });
    const st = newStats();
    const check = watch(12, st);
    for (let t = 0; t < 300; t++) {
      stepWorld(s, { ...NEUTRAL, down: true }, { world: W, size: 12, rules: 2 });
      check(s);
    }
    expect([s.x, s.z]).toEqual([W.hill.x, W.hill.z]); // it moved straight down
    expect(s.mode).toBe(MODE.ground); // and landed on the hill's top
    expectLimits("vertical descent onto the hill's top", st);
    expect(st.hidden).toBe(0);
  });
});

describe("v8.2 robustness: non-finite inputs, contact policy, determinate near-tangents", () => {
  const P = W.pillars[3]; // x −35 m, z 15 m, radius 3.5 m, 30 m tall: all exact in binary
  const px = P.x / 1000;
  const pz = P.z / 1000;
  const ph = P.h / 1000;
  const pr = P.r / 1000;
  const TOL = 1e-6;

  it("lineHit reports any non-finite coordinate (NaN, +Infinity, −Infinity) in either end as blocked at t = 0, never clear", () => {
    const a = { x: px - 10, y: 5, z: pz + 10 }; // a clear segment when finite
    const b = { x: px + 10, y: 5, z: pz + 10 };
    expect(lineHit(a, b, W)).toBeNull();
    for (const bad of [NaN, Infinity, -Infinity])
      for (const end of ["a", "b"] as const)
        for (const k of ["x", "y", "z"] as const) {
          const aa = { ...a };
          const bb = { ...b };
          (end === "a" ? aa : bb)[k] = bad;
          expect(lineHit(aa, bb, W), `${end}.${k} = ${bad}`).toEqual({ t: 0, what: "invalid" });
        }
  });

  it("stepRig skips a step with any non-finite input: the camera keeps its last valid state, and later valid steps go on exactly as if it had never come", () => {
    const head = { x: 150, y: 1.6, z: 150 };
    const good = (k: number) => ({ head: { x: head.x, y: head.y, z: head.z - 0.3 * k }, yaw: Math.PI, pitch: 0, size: 12, mode: 1 });
    const bads: [string, () => [RigTarget, number, number, number]][] = [
      ["dt NaN", () => [good(5), NaN, 0, 0]],
      ["dt +Infinity", () => [good(5), Infinity, 0, 0]],
      ["head.x NaN", () => [{ ...good(5), head: { ...good(5).head, x: NaN } }, DT, 0, 0]],
      ["head.y +Infinity", () => [{ ...good(5), head: { ...good(5).head, y: Infinity } }, DT, 0, 0]],
      ["head.z −Infinity", () => [{ ...good(5), head: { ...good(5).head, z: -Infinity } }, DT, 0, 0]],
      ["yaw NaN", () => [{ ...good(5), yaw: NaN }, DT, 0, 0]],
      ["pitch +Infinity", () => [{ ...good(5), pitch: Infinity }, DT, 0, 0]],
      ["look yaw NaN", () => [good(5), DT, NaN, 0]],
      ["look pitch −Infinity", () => [good(5), DT, 0, -Infinity]],
    ];
    for (const [name, make] of bads)
      for (const world of [W, SANDBOX]) {
        const rig = createRig();
        const ref = createRig();
        for (let k = 0; k < 5; k++) {
          stepRig(rig, good(k), DT, world);
          stepRig(ref, good(k), DT, world);
        }
        const before = structuredClone(rig);
        const [tg, dt, ly, lp] = make();
        stepRig(rig, tg, dt, world, ly, lp);
        expect(rig, `${name} (${world.id}): unchanged`).toEqual(before);
        for (let k = 5; k < 60; k++) {
          stepRig(rig, good(k), DT, world);
          stepRig(ref, good(k), DT, world);
        }
        expect(rig, `${name} (${world.id}): continues as if never given`).toEqual(ref);
        expect([rig.pos.x, rig.pos.y, rig.pos.z, rig.dir.x, rig.dir.y, rig.dir.z].every(Number.isFinite)).toBe(true);
      }
    // Before the first valid step, a non-finite input leaves the camera unplaced.
    const fresh = createRig();
    stepRig(fresh, { ...good(0), yaw: NaN }, DT, W);
    expect(fresh).toEqual(createRig());
  });

  // Contact policy (see lineHit): blocked only over a positive length.
  const contact: [string, Vec, Vec, string | null, number | null][] = [
    ["E1 ends exactly on pillar 3's side: clear", { x: px + pr + 10, y: 5, z: pz }, { x: px + pr, y: 5, z: pz }, null, null],
    ["E2 starts exactly on pillar 3's side, moving in: blocked at t 0", { x: px + pr, y: 5, z: pz }, { x: px + pr - 5, y: 5, z: pz }, "pillar", 0],
    ["E3 starts exactly on pillar 3's side, moving away: clear", { x: px + pr, y: 5, z: pz }, { x: px + pr + 5, y: 5, z: pz }, null, null],
    ["E5 ends exactly on pillar 3's top face: clear", { x: px, y: ph + 10, z: pz + 10 }, { x: px, y: ph, z: pz }, null, null],
    ["E6 starts exactly on pillar 3's top face, moving down into it: blocked at t 0", { x: px, y: ph, z: pz }, { x: px + 1, y: ph - 5, z: pz }, "pillar", 0],
    ["E9 ends exactly on the floor: clear", { x: 150, y: 5, z: 150 }, { x: 150, y: 0, z: 150 }, null, null],
    ["E10 runs exactly along the floor: blocked at t 0", { x: 140, y: 0, z: 150 }, { x: 160, y: 0, z: 150 }, "floor", 0],
    ["E11 runs exactly along pillar 3's side, vertically, below its top: blocked at t 0", { x: px + pr, y: 5, z: pz }, { x: px + pr, y: 10, z: pz }, "pillar", 0],
    ["E12 the same vertical line above pillar 3's top: clear", { x: px + pr, y: ph + 1, z: pz }, { x: px + pr, y: ph + 5, z: pz }, null, null],
    // Near-vertical near-tangents (0.8 µm sideways along the tangent, 10 m → 5 m, below the top), 1e-9 m
    // from the edge: determinate. (Exactly on the edge is unspecified within rounding: not asserted.)
    // Inside, the chord (half-length √(2·3.5·1e-9) ≈ 84 µm) covers the whole segment: blocked at t 0.
    ["N2 near-vertical, 1e-9 m inside pillar 3's edge: blocked at t 0", { x: px + pr - 1e-9, y: 10, z: pz - 4e-7 }, { x: px + pr - 1e-9, y: 5, z: pz + 4e-7 }, "pillar", 0],
    ["N3 near-vertical, 1e-9 m outside pillar 3's edge: clear", { x: px + pr + 1e-9, y: 10, z: pz - 4e-7 }, { x: px + pr + 1e-9, y: 5, z: pz + 4e-7 }, null, null],
  ];
  it.each(contact)("%s", (_name, a, b, what, t) => {
    const hit = lineHit(a, b, W);
    if (what === null) expect(hit).toBeNull();
    else {
      expect(hit?.what).toBe(what);
      if (t !== null) expect(Math.abs((hit?.t ?? Infinity) - t)).toBeLessThanOrEqual(TOL);
    }
  });
});

describe("v8.3 robustness: size, mode and follow rate outside their domain", () => {
  type Call = { tg: RigTarget; stiffness?: number };
  const good = (k: number, size = 12): RigTarget => ({ head: { x: 150, y: 1.6, z: 150 - 0.3 * k }, yaw: Math.PI, pitch: 0, size, mode: 1 });
  // The mode set explicitly, including to undefined (absent).
  const withMode = (k: number, mode: number | undefined): RigTarget => ({ ...good(k), mode });
  const step = (rig: RigState, c: Call, world: typeof W) => stepRig(rig, c.tg, DT, world, 0, 0, ...(c.stiffness === undefined ? [] : [c.stiffness]));

  // Invalid call → the camera stays exactly as it was, and later valid steps go on exactly as for a
  // reference rig that never got it; on a fresh rig it stays unplaced. Both versions.
  const rejects = (name: string, make: () => Call, worlds = [W, SANDBOX]) => {
    for (const world of worlds) {
      const rig = createRig();
      const ref = createRig();
      for (let k = 0; k < 5; k++) {
        stepRig(rig, good(k), DT, world);
        stepRig(ref, good(k), DT, world);
      }
      const before = structuredClone(rig);
      step(rig, make(), world);
      expect(rig, `${name} (${world.id}): unchanged`).toEqual(before);
      for (let k = 5; k < 60; k++) {
        stepRig(rig, good(k), DT, world);
        stepRig(ref, good(k), DT, world);
      }
      expect(rig, `${name} (${world.id}): continues as if never given`).toEqual(ref);
      expect([rig.pos.x, rig.pos.y, rig.pos.z, rig.dir.x, rig.dir.y, rig.dir.z].every(Number.isFinite)).toBe(true);
      const fresh = createRig();
      step(fresh, make(), world);
      expect(fresh, `${name} (${world.id}): fresh rig unplaced`).toEqual(createRig());
    }
  };
  // Valid call → the step is taken: the camera is placed (fresh rig) and moves (placed rig), with a
  // finite state. Both versions.
  const accepts = (name: string, make: (k: number) => Call, worlds = [W, SANDBOX]) => {
    for (const world of worlds) {
      const fresh = createRig();
      step(fresh, make(0), world);
      expect(fresh.ready, `${name} (${world.id}): placed`).toBe(true);
      const rig = createRig();
      for (let k = 0; k < 5; k++) step(rig, make(k), world);
      const before = structuredClone(rig);
      step(rig, make(5), world);
      expect(rig, `${name} (${world.id}): stepped`).not.toEqual(before);
      expect([rig.pos.x, rig.pos.y, rig.pos.z, rig.dir.x, rig.dir.y, rig.dir.z, rig.vel.x, rig.vel.y, rig.vel.z].every(Number.isFinite)).toBe(true);
    }
  };

  it("size: anything but 12 or 20 (NaN, ±Infinity, 0, negative, other lengths) is skipped; 12 and 20 are taken", () => {
    for (const bad of [NaN, Infinity, -Infinity, 0, -0, -12, 11.999999, 12.000001, 16, 19.5, 20.5, 1e9])
      rejects(`size ${bad}`, () => ({ tg: good(5, bad) }));
    for (const size of [12, 20]) accepts(`size ${size}`, (k) => ({ tg: good(k, size) }));
  });

  it("mode: anything but 0, 1, 2 or absent (NaN, ±Infinity, −1, 3, 7, 0.5, 1.5) is skipped; 0, 1, 2 and absent are taken", () => {
    for (const bad of [NaN, Infinity, -Infinity, -1, 3, 7, 0.5, 1.5, 2.000001])
      rejects(`mode ${bad}`, () => ({ tg: withMode(5, bad) }));
    for (const mode of [0, 1, 2, undefined]) accepts(`mode ${mode}`, (k) => ({ tg: withMode(k, mode) }));
    // Absent is Air, exactly: same steps as mode 0, bit for bit, in both versions.
    for (const world of [W, SANDBOX]) {
      const a = createRig();
      const b = createRig();
      for (let k = 0; k < 60; k++) {
        stepRig(a, withMode(k, undefined), DT, world);
        stepRig(b, withMode(k, 0), DT, world);
      }
      expect(a, world.id).toEqual(b);
    }
  });

  it("follow rate (version 1 only): in sandbox v1 anything not positive and finite (NaN, ±Infinity, 0, negative) is skipped and positive finite rates are taken; sandbox v2 ignores it; 5 is the default", () => {
    const BAD = [NaN, Infinity, -Infinity, 0, -0, -5, -1e-9];
    const OK = [1e-9, 0.5, 5, 50, 1e6];
    for (const bad of BAD) rejects(`stiffness ${bad}`, () => ({ tg: good(5), stiffness: bad }), [SANDBOX]);
    for (const s of OK) accepts(`stiffness ${s}`, (k) => ({ tg: good(k), stiffness: s }), [W, SANDBOX]);
    // Version 2 never uses it: any value, valid or not, gives exactly the default's steps, bit for bit,
    // from the first (placing) step on.
    for (const s of [...BAD, ...OK]) {
      const a = createRig();
      const b = createRig();
      for (let k = 0; k < 60; k++) {
        stepRig(a, good(k), DT, W, 0, 0, s);
        stepRig(b, good(k), DT, W);
      }
      expect(a, `stiffness ${s} (${W.id}): same as the default`).toEqual(b);
    }
    // An explicit 5 is the default, bit for bit, in both versions.
    for (const world of [W, SANDBOX]) {
      const a = createRig();
      const b = createRig();
      for (let k = 0; k < 60; k++) {
        stepRig(a, good(k), DT, world);
        stepRig(b, good(k), DT, world, 0, 0, 5);
      }
      expect(a, world.id).toEqual(b);
    }
  });
});
