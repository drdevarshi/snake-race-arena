/**
 * Chase camera for the free-flight sandbox. Visual only: floating point is fine here, and nothing
 * the camera does can change a result.
 *
 * The camera follows behind and above the dragon's head, looks a little ahead, drops below the
 * dragon on steep climbs so the sky ahead stays visible, never rolls, and is pushed out of any solid
 * (pillars, poles, deck, ramps, ground), so the view never goes inside an object.
 *
 * M2b (B11): each mode has a reference framing (Air as in M2a; closer and lower on the Ground;
 * higher and looking down while Falling), blended over 0.8 s on every mode change. Version 1
 * flights (sandbox v1) keep exactly the M2a camera. Version 2 flights, in every mode, follow a
 * critically damped spring that also matches the target's velocity (no lag in steady
 * movement), never moves faster than 55 m/s, changes velocity by at most 1.5 m/s per 20 ms (except
 * while being pushed out of a solid) and turns its view by at most 180°/s.
 */
import { groundHeight, type World } from "../world3d/world";

export type Vec = { x: number; y: number; z: number };

export type RigTarget = {
  /** Head position, metres. */
  head: Vec;
  /** Heading in radians (0 faces +z). */
  yaw: number;
  /** Nose angle in radians (+ up). */
  pitch: number;
  /** Dragon length in metres (12 or 20); the camera stays further back for the big dragon. */
  size: number;
  /** Engine mode: 0 Air (default), 1 Ground, 2 Falling. */
  mode?: number;
};

/** Reference framing, in dragon lengths: how far back and up, and how far to look down. */
export type Framing = { back: number; up: number; down: number };

export const FRAMING: Record<number, Framing> = {
  0: { back: 1.6, up: 0.5, down: 0 }, // Air (M2a)
  1: { back: 1.2, up: 0.35, down: 0 }, // Ground
  2: { back: 1.4, up: 0.6, down: 0.35 }, // Falling: looking down toward the landing area
};

/** Time to blend from one mode's framing to the next (s); B11 asks for 0.6–1.0 s. */
export const BLEND_TIME = 0.8;
/** Largest change of camera velocity: 1.5 m/s per 20 ms tick. */
export const MAX_ACCEL = 75;
/** Fastest the viewing direction turns (radians per second): 180°/s. */
export const MAX_TURN = Math.PI;
/** The view aims at most this far (radians) from the head: 8°. */
const HEAD_AIM = (8 * Math.PI) / 180;
/** Spring rate (1/s) of the camera's follow. */
const FOLLOW = 4;

export type RigState = {
  pos: Vec;
  look: Vec;
  ready: boolean;
  vel: Vec;
  /** Unit viewing direction. */
  dir: Vec;
  mode: number;
  framing: Framing;
  blend: { from: Framing; to: Framing; t: number } | null;
  prevTarget: Vec | null;
  /** True when the last step pushed the camera out of a solid. */
  pushed: boolean;
};

/** Extra space kept between the camera and any solid (m). */
export const CAMERA_CLEARANCE = 1.2;

export function createRig(): RigState {
  return {
    pos: { x: 0, y: 0, z: 0 },
    look: { x: 0, y: 0, z: 0 },
    ready: false,
    vel: { x: 0, y: 0, z: 0 },
    dir: { x: 0, y: 0, z: 1 },
    mode: 0,
    framing: { ...FRAMING[0] },
    blend: null,
    prevTarget: null,
    pushed: false,
  };
}

/** Where the camera wants to be for this target (before smoothing and collision). */
export function desired(t: RigTarget, lookYaw = 0, lookPitch = 0, framing: Framing = FRAMING[0]): { pos: Vec; look: Vec } {
  // Far enough back to see the whole body (it trails the head by its full length) and what is ahead.
  const back = t.size * framing.back;
  const up = t.size * framing.up;
  const yaw = t.yaw + lookYaw;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  // On a steep climb, lower the camera so the sky ahead stays visible.
  const climb = Math.max(0, Math.sin(t.pitch));
  const height = up - climb * back * 0.9 + Math.sin(lookPitch) * back;
  return {
    pos: { x: t.head.x - fx * back, y: t.head.y + height, z: t.head.z - fz * back },
    look: { x: t.head.x + Math.sin(t.yaw) * t.size, y: t.head.y + Math.sin(t.pitch) * t.size - framing.down * t.size, z: t.head.z + Math.cos(t.yaw) * t.size },
  };
}

const solidsCache = new WeakMap<World, World["pillars"]>();
const solids = (w: World) => {
  let s = solidsCache.get(w);
  if (!s) solidsCache.set(w, (s = [...w.pillars, ...w.poles]));
  return s;
};

/**
 * Pushes a point out of every solid in the world (metres), keeping CAMERA_CLEARANCE, by the
 * shortest way out (over the top of a short pillar, or out through its side; out through the
 * nearest face of the deck; up off the ground). Because the camera moves only a short way each
 * step (see MAX_SPEED), the shortest way out is always a small, smooth correction: it slides the
 * camera along the surface instead of jumping.
 */
export function pushOut(p: Vec, w: World): void {
  const c = CAMERA_CLEARANCE;
  for (const s of solids(w)) {
    const r = s.r / 1000 + c;
    const h = s.h / 1000 + c;
    const dx = p.x - s.x / 1000;
    const dz = p.z - s.z / 1000;
    const d = Math.hypot(dx, dz);
    if (d < r && p.y < h) {
      if (h - p.y < r - d) p.y = h;
      else if (d > 1e-6) {
        p.x += (dx / d) * (r - d);
        p.z += (dz / d) * (r - d);
      } else p.x += r;
    }
  }
  const b = w.deck;
  const x0 = b.x0 / 1000 - c, x1 = b.x1 / 1000 + c, z0 = b.z0 / 1000 - c, z1 = b.z1 / 1000 + c, y0 = b.y0 / 1000 - c, y1 = b.y1 / 1000 + c;
  if (p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1 && p.y > y0 && p.y < y1) {
    const exits: [number, () => void][] = [
      [p.x - x0, () => (p.x = x0)],
      [x1 - p.x, () => (p.x = x1)],
      [p.z - z0, () => (p.z = z0)],
      [z1 - p.z, () => (p.z = z1)],
      [p.y - y0, () => (p.y = y0)],
      [y1 - p.y, () => (p.y = y1)],
    ];
    exits.reduce((a, e) => (e[0] < a[0] ? e : a))[1]();
  }
  for (const rp of w.ramps) {
    // A ramp as a solid wedge: out through the nearest face (sides, ends or the slope), with clearance.
    const x0 = rp.x0 / 1000, x1 = rp.x1 / 1000, z0 = rp.z0 / 1000, z1 = rp.z1 / 1000;
    if (p.x <= x0 - c || p.x >= x1 + c || p.z <= z0 - c || p.z >= z1 + c) continue;
    const L = z1 - z0;
    const h = rp.h / 1000;
    const k = h / L;
    const n = Math.hypot(1, k);
    const zc = Math.max(z0, Math.min(z1, p.z));
    const top = rp.rise < 0 ? (h * (z1 - zc)) / L : (h * (zc - z0)) / L;
    const above = (p.y - top) / n; // distance above the slope, measured square to it
    if (above >= c) continue;
    const exits: [number, () => void][] = [
      [p.x - (x0 - c), () => (p.x = x0 - c)],
      [x1 + c - p.x, () => (p.x = x1 + c)],
      [p.z - (z0 - c), () => (p.z = z0 - c)],
      [z1 + c - p.z, () => (p.z = z1 + c)],
      [
        c - above,
        () => {
          const push = c - above;
          p.y += push / n;
          p.z += ((rp.rise < 0 ? k : -k) * push) / n;
        },
      ],
    ];
    exits.reduce((a, e) => (e[0] < a[0] ? e : a))[1]();
  }
  const ground = groundHeight(w, Math.round(p.x * 1000), Math.round(p.z * 1000)) / 1000 + c;
  if (p.y < ground) p.y = ground;
}

/** The camera never moves faster than this (m/s): a little above the dragon's boost speed (52 m/s). */
export const MAX_SPEED = 55;

/**
 * Advances the camera by `dt` seconds toward the target. The result is the same for any frame rate.
 * `stiffness` is the M2a follow rate, used for version 1 flights (sandbox v1).
 */
export function stepRig(rig: RigState, t: RigTarget, dt: number, w: World, lookYaw = 0, lookPitch = 0, stiffness = 5): void {
  const mode = t.mode ?? 0;
  if (!rig.ready) {
    rig.mode = mode;
    rig.framing = { ...FRAMING[mode] };
    rig.blend = null;
    const d = desired(t, lookYaw, lookPitch, rig.framing);
    pushOut(d.pos, w);
    rig.pos = { ...d.pos };
    rig.look = { ...d.look };
    rig.vel = { x: 0, y: 0, z: 0 };
    rig.dir = unit(sub(d.look, d.pos));
    rig.prevTarget = { ...d.pos };
    rig.pushed = false;
    rig.ready = true;
    return;
  }
  const h = Math.max(0, dt);
  if (h === 0) return;

  // Framing: blend smoothly (smoothstep: no overshoot) to the new mode's reference.
  if (mode !== rig.mode) {
    rig.blend = { from: { ...rig.framing }, to: FRAMING[mode], t: 0 };
    rig.mode = mode;
  }
  if (rig.blend) {
    rig.blend.t += h;
    const u = Math.min(1, rig.blend.t / BLEND_TIME);
    const e = u * u * (3 - 2 * u);
    const { from, to } = rig.blend;
    rig.framing = { back: from.back + (to.back - from.back) * e, up: from.up + (to.up - from.up) * e, down: from.down + (to.down - from.down) * e };
    if (u >= 1) rig.blend = null;
  }

  const d = desired(t, lookYaw, lookPitch, rig.framing);
  pushOut(d.pos, w);
  const prev = rig.prevTarget ?? d.pos;
  const tv = capped(scaleV(sub(d.pos, prev), 1 / h), MAX_SPEED);
  rig.prevTarget = { ...d.pos };
  const start = { ...rig.pos };

  if (w.id === "sandbox-v1") {
    // Version 1 flights (M2a rules on sandbox v1): exactly the M2a camera, so every M2a camera
    // guarantee holds as before; position on a spring, at most 55 m/s, look point eased.
    const kk = 1 - Math.exp(-stiffness * h);
    const move = { x: (d.pos.x - rig.pos.x) * kk, y: (d.pos.y - rig.pos.y) * kk, z: (d.pos.z - rig.pos.z) * kk };
    const len = Math.hypot(move.x, move.y, move.z);
    const cap = MAX_SPEED * h;
    const sc = len > cap ? cap / len : 1;
    rig.pos = { x: rig.pos.x + move.x * sc, y: rig.pos.y + move.y * sc, z: rig.pos.z + move.z * sc };
    for (const key of ["x", "y", "z"] as const) rig.look[key] += (d.look[key] - rig.look[key]) * Math.min(1, kk * 1.6);
    const before = { ...rig.pos };
    pushOut(rig.pos, w);
    rig.pushed = rig.pos.x !== before.x || rig.pos.y !== before.y || rig.pos.z !== before.z;
    rig.vel = scaleV(sub(rig.pos, start), 1 / h);
    rig.dir = unit(sub(rig.look, rig.pos));
    return;
  }

  // Version 2 flights, every mode: a critically damped spring toward the target that also matches its
  // velocity, with the B11 limits on speed and on changes of velocity.
  const k = FOLLOW;
  const acc = capped(
    {
      x: k * k * (d.pos.x - rig.pos.x) + 2 * k * (tv.x - rig.vel.x),
      y: k * k * (d.pos.y - rig.pos.y) + 2 * k * (tv.y - rig.vel.y),
      z: k * k * (d.pos.z - rig.pos.z) + 2 * k * (tv.z - rig.vel.z),
    },
    MAX_ACCEL,
  );
  rig.vel = capped({ x: rig.vel.x + acc.x * h, y: rig.vel.y + acc.y * h, z: rig.vel.z + acc.z * h }, MAX_SPEED);
  const before = { x: rig.pos.x + rig.vel.x * h, y: rig.pos.y + rig.vel.y * h, z: rig.pos.z + rig.vel.z * h };
  rig.pos = { ...before };
  pushOut(rig.pos, w);
  const px = rig.pos.x - before.x, py = rig.pos.y - before.y, pz = rig.pos.z - before.z;
  rig.pushed = px !== 0 || py !== 0 || pz !== 0;
  if (rig.pushed) {
    // Sliding along the surface: drop the part of the velocity that goes into it.
    const n = unit({ x: px, y: py, z: pz });
    const into = rig.vel.x * n.x + rig.vel.y * n.y + rig.vel.z * n.z;
    if (into < 0) rig.vel = { x: rig.vel.x - n.x * into, y: rig.vel.y - n.y * into, z: rig.vel.z - n.z * into };
  }

  // View: turn toward the look point, at most 180°/s, but never aim more than 8° away from the head,
  // so the head stays in view even when the camera trails (B11 f).
  let want = unit(sub(d.look, rig.pos));
  const toHead = unit(sub(t.head, rig.pos));
  const off = Math.acos(Math.max(-1, Math.min(1, want.x * toHead.x + want.y * toHead.y + want.z * toHead.z)));
  if (off > HEAD_AIM) want = slerp(toHead, want, HEAD_AIM / off, off);
  const cos = Math.max(-1, Math.min(1, rig.dir.x * want.x + rig.dir.y * want.y + rig.dir.z * want.z));
  const angle = Math.acos(cos);
  if (angle > 1e-9) {
    const step = Math.min(MAX_TURN * h, angle * (1 - Math.exp(-10 * h)));
    rig.dir = slerp(rig.dir, want, step / angle, angle);
  }
  const dist = Math.hypot(d.look.x - rig.pos.x, d.look.y - rig.pos.y, d.look.z - rig.pos.z);
  rig.look = { x: rig.pos.x + rig.dir.x * dist, y: rig.pos.y + rig.dir.y * dist, z: rig.pos.z + rig.dir.z * dist };
}

const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scaleV = (a: Vec, s: number): Vec => ({ x: a.x * s, y: a.y * s, z: a.z * s });
function unit(a: Vec): Vec {
  const l = Math.hypot(a.x, a.y, a.z);
  return l > 1e-12 ? scaleV(a, 1 / l) : { x: 0, y: 0, z: 1 };
}
function capped(a: Vec, max: number): Vec {
  const l = Math.hypot(a.x, a.y, a.z);
  return l > max ? scaleV(a, max / l) : a;
}
/** Rotates unit vector a toward unit vector b by fraction f of the angle between them. */
function slerp(a: Vec, b: Vec, f: number, angle: number): Vec {
  const s = Math.sin(angle);
  if (s < 1e-6) return unit({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });
  const wa = Math.sin((1 - f) * angle) / s;
  const wb = Math.sin(f * angle) / s;
  return unit({ x: a.x * wa + b.x * wb, y: a.y * wa + b.y * wb, z: a.z * wa + b.z * wb });
}
