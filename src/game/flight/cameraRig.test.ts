/**
 * B11: the camera. Reference framing per mode, steady state, blending on mode changes, smoothness
 * limits, collision protection and the head always in view, over the three v2 scripted flights and
 * seeded B7 stress runs at both sizes. (Version 1 flights keep exactly the M2a camera; its own
 * guarantees are checked by the M2a stress test, unchanged.)
 */
import { afterAll, describe, expect, it } from "vitest";
import { decodeInput, NEUTRAL, type InputFrame } from "../world3d/controls";
import { HEAD_RADIUS, type FlightState } from "../world3d/flight";
import { surfaceAt } from "../world3d/ground";
import { createWorldFlight, MODE, stepWorld } from "../world3d/movement";
import { SCRIPTED_FLIGHTS_V2 } from "../world3d/scripted";
import { nextGap, nextInput, setupRun } from "../world3d/testkit/stressRuns";
import { groundHeight, SANDBOX_V2 } from "../world3d/world";
import { BLEND_TIME, CAMERA_CLEARANCE, createRig, desired, FRAMING, MAX_ACCEL, MAX_SPEED, MAX_TURN, stepRig, type RigState } from "./cameraRig";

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

const target = (s: FlightState, size: number) => ({
  head: { x: s.x / 1000, y: s.y / 1000, z: s.z / 1000 },
  yaw: (s.yaw / 65536) * 2 * Math.PI,
  pitch: (s.pitch / 65536) * 2 * Math.PI,
  size,
  mode: s.mode,
});

type Stats = { ticks: number; worstSpeed: number; worstDv: number; worstTurn: number; worstHead: number; inside: number; pushedTicks: number; outOfView: number; outRuns: Set<number>; run: number; samples: string[] };
const newStats = (): Stats => ({ ticks: 0, worstSpeed: 0, worstDv: 0, worstTurn: 0, worstHead: Infinity, inside: 0, pushedTicks: 0, outOfView: 0, outRuns: new Set(), run: 0, samples: [] });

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
    stats.ticks++;
    tick++;
    first = false;
    prevVel = { ...v };
    prevDir = { ...rig.dir };
    prevPos = { ...rig.pos };
  };
}

const REPORT: string[] = [];

function expectLimits(name: string, st: Stats) {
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
  }, 3_600_000);
});
