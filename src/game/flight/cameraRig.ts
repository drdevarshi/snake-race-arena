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
/** Version 2: how fast the camera swings round behind the dragon (radians per second): 60°/s. */
export const MAX_ORBIT = Math.PI / 3;
/** The view aims at most this far (radians) from the head: 8°. */
const HEAD_AIM = (8 * Math.PI) / 180;
/** Version 2: the furthest round the head (radians) the camera aims at once: 30°. */
const ORBIT_STEP = Math.PI / 6;
/** Version 2: the camera stops this fraction of its framing distance inside the world's hard edge. */
const EDGE_KEEP = 0.5;
/** Version 2: the camera starts braking for the hard edge once it needs this deceleration (m/s²). */
const EDGE_BRAKE = 0.6 * MAX_ACCEL;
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
  /** Version 2: the heading the camera sits behind, following the dragon's at most 60°/s. */
  camYaw: number;
  /** The target's velocity last step (for following its acceleration too). */
  prevTv: Vec | null;
  /** The head's position last step. */
  prevHead: Vec | null;
  /** Version 2: seconds left during which the camera is still steering for a clear view of the head. */
  viewHold: number;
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
    camYaw: 0,
    prevTv: null,
    prevHead: null,
    viewHold: 0,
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

/**
 * The first point of the segment a→b (as a fraction t of its length, 0–1) that lies inside a solid
 * (pillar, pole, deck, ramp or bank, hill, floor), and which solid; null when the segment is clear.
 * Used for the line of sight from the head to the camera (B11 f, as clarified by the owner on
 * 1 Dec 2026: the head must actually be visible, not only inside the view frustum).
 *
 * Contact policy: the solids are closed, and a segment is blocked only where it meets one over a
 * positive length. Touching at a single point is not blocked: ending exactly on a surface, starting
 * on one and moving away from it, or grazing it at a tangent. Starting on a surface and moving into
 * the solid is blocked at t = 0, and running along a face (for example exactly along the floor) is
 * blocked.
 *
 * Precision: geometry is resolved to about 1e-9 m. Contacts, tangents and crossings within about
 * 1e-12 m of a surface are unspecified (they depend on floating-point rounding), as are hill
 * crossings by segments moving 20–50 µm sideways, which are located to within about 6 mm along a
 * 20 m segment. Nothing visible depends on either.
 *
 * Inputs must be finite. A segment with any non-finite coordinate (NaN or ±Infinity) is reported as
 * blocked at t = 0, so a corrupted query can never count as a clear view.
 */
export function lineHit(a: Vec, b: Vec, w: World): { t: number; what: string } | null {
  const finite = Number.isFinite;
  if (!(finite(a.x) && finite(a.y) && finite(a.z) && finite(b.x) && finite(b.y) && finite(b.z))) return { t: 0, what: "invalid" };
  const d = sub(b, a);
  let best: { t: number; what: string } | null = null;
  const take = (lo: number, hi: number, what: string) => {
    lo = Math.max(lo, 0);
    hi = Math.min(hi, 1);
    if (hi > lo && (!best || lo < best.t)) best = { t: lo, what };
  };
  // The part of [lo, hi] where k0 + k1·t ≤ 0.
  const lin = (k0: number, k1: number, lo: number, hi: number): [number, number] => {
    if (Math.abs(k1) < 1e-12) return k0 <= 0 ? [lo, hi] : [1, 0];
    const t0 = -k0 / k1;
    return k1 > 0 ? [lo, Math.min(hi, t0)] : [Math.max(lo, t0), hi];
  };
  for (const [list, what] of [
    [w.pillars, "pillar"],
    [w.poles, "pole"],
  ] as const)
    for (const s of list) {
      // A vertical cylinder from the floor to its top.
      const cx = a.x - s.x / 1000;
      const cz = a.z - s.z / 1000;
      const r = s.r / 1000;
      const A = d.x * d.x + d.z * d.z;
      if (A < 1e-12) {
        // (Nearly) vertical: it moves under 1 µm sideways. It may still cross the circle when it starts
        // within that distance of the edge, so the part of the segment over the circle is solved for,
        // in a form that stays exact for tiny A (the root nearer zero as C / q, not by subtraction).
        const C = cx * cx + cz * cz - r * r;
        let lo: number;
        let hi: number;
        if (A === 0) {
          // Exactly vertical: over the circle for the whole segment or never.
          if (C >= 0) continue;
          [lo, hi] = [0, 1];
        } else {
          const B = 2 * (cx * d.x + cz * d.z);
          const disc = B * B - 4 * A * C;
          if (disc <= 0) continue;
          const q = -0.5 * (B + (B >= 0 ? Math.sqrt(disc) : -Math.sqrt(disc)));
          if (q === 0) continue;
          const t1 = q / A;
          const t2 = C / q;
          [lo, hi] = t1 < t2 ? [t1, t2] : [t2, t1];
        }
        [lo, hi] = lin(a.y - s.h / 1000, d.y, lo, hi);
        take(lo, hi, what);
        continue;
      }
      const B = 2 * (cx * d.x + cz * d.z);
      const disc = B * B - 4 * A * (cx * cx + cz * cz - r * r);
      if (disc <= 0) continue;
      const sq = Math.sqrt(disc);
      const [lo, hi] = lin(a.y - s.h / 1000, d.y, (-B - sq) / (2 * A), (-B + sq) / (2 * A));
      take(lo, hi, what);
    }
  const box = (x0: number, x1: number, z0: number, z1: number, y0: number | null, y1: number | null): [number, number] => {
    let lo = 0;
    let hi = 1;
    const axes: [number, number, number | null, number | null][] = [
      [a.x, d.x, x0, x1],
      [a.z, d.z, z0, z1],
      [a.y, d.y, y0, y1],
    ];
    for (const [p0, dd, m0, m1] of axes) {
      if (m0 !== null) [lo, hi] = lin(m0 - p0, -dd, lo, hi);
      if (m1 !== null) [lo, hi] = lin(p0 - m1, dd, lo, hi);
    }
    return [lo, hi];
  };
  {
    const b = w.deck;
    const [lo, hi] = box(b.x0 / 1000, b.x1 / 1000, b.z0 / 1000, b.z1 / 1000, b.y0 / 1000, b.y1 / 1000);
    take(lo, hi, "deck");
  }
  for (const rp of w.ramps) {
    // A solid wedge on the floor whose top rises (or falls) linearly along z.
    const z0 = rp.z0 / 1000;
    const z1 = rp.z1 / 1000;
    const L = z1 - z0;
    const h = rp.h / 1000;
    const kz = rp.rise < 0 ? -h / L : h / L;
    const c0 = rp.rise < 0 ? (h * z1) / L : (-h * z0) / L;
    let [lo, hi] = box(rp.x0 / 1000, rp.x1 / 1000, z0, z1, null, null);
    [lo, hi] = lin(a.y - (c0 + kz * a.z), d.y - kz * d.z, lo, hi);
    take(lo, hi, "ramp");
  }
  {
    // The hill, a dome: y < H (1 − ((x − hx)² + (z − hz)²) / r²), quadratic along the segment.
    const hl = w.hill;
    const H = hl.h / 1000;
    const r2 = (hl.r / 1000) ** 2;
    const cx = a.x - hl.x / 1000;
    const cz = a.z - hl.z / 1000;
    const qa = (H * (d.x * d.x + d.z * d.z)) / r2;
    const qb = (2 * H * (cx * d.x + cz * d.z)) / r2 + d.y;
    const qc = (H * (cx * cx + cz * cz)) / r2 - H + a.y;
    if (qa > 1e-12) {
      const disc = qb * qb - 4 * qa * qc;
      if (disc > 0) {
        const sq = Math.sqrt(disc);
        take((-qb - sq) / (2 * qa), (-qb + sq) / (2 * qa), "hill");
      }
    } else {
      // Vertical (qa·t² is below 1e-12 m over the segment): the condition is linear, qb·t + qc < 0.
      const [lo, hi] = lin(qc, qb, 0, 1);
      take(lo, hi, "hill");
    }
  }
  {
    const [lo, hi] = lin(a.y, d.y, 0, 1); // below the floor
    take(lo, hi, "floor");
  }
  return best;
}

/** Version 2: the camera stays this far (m) in front of the first solid between it and the head. */
const VIEW_MARGIN = 1.5;
/** Version 2: the closest (in dragon lengths) the camera comes to the head to keep it in sight. */
const VIEW_MIN = 0.5;
/** Version 2: how far ahead (s) the camera checks that it will still see the head. */
const VIEW_AHEAD = 0.5;
/** Version 2: how long (s) after steering for a clear view the camera still keeps its distance from the head. */
const VIEW_HOLD = 1;
/** Version 2: other places tried round the head (radians round it, radians of elevation, distance fractions). */
const VIEW_YAWS = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.57, -1.57, 2.1, -2.1, Math.PI];
const VIEW_ELEVS = [0, 0.26, 0.52, 0.79, -0.17];
/** Version 2: the steepest (radians) the camera looks down on the head from a place it moves to: 60°. */
const VIEW_MAX_ELEV = Math.PI / 3;
const VIEW_DISTS = [1, 0.75, 0.5];

/**
 * Version 2 (B11 f, clarified 1 Dec 2026): where the camera should aim to be so that it actually
 * sees the head. `p` is its wanted place (the reference framing) and `from` where it is now. Nothing
 * changes while both the wanted place and the current one see the head. Otherwise the camera aims for
 * the best place that sees the head and that it can reach in a straight line from where it is (so
 * it goes round a solid, not into it): the cost is the distance from the wanted place plus half the
 * distance from the current one. The places tried are in front of the solid on the line to the
 * wanted place, and places round the head at the wanted distance, at its current distance and closer,
 * turned round it and raised or lowered; each is kept clear of solids (pushOut). With no such place
 * that can be reached, it takes the nearest place that sees the head; with none at all, `p`. The
 * camera's smoothness limits (B11 d) still decide how fast it moves there; the tests measure how long
 * the head stays hidden.
 */
export function clearView(head: Vec, p: Vec, w: World, size: number, from: Vec = p, ahead: Vec | null = null): Vec {
  const hitP = lineHit(head, p, w);
  const hidden = lineHit(head, from, w) !== null;
  // Where the head will soon be: a solid about to come between is avoided in good time.
  const soon = ahead !== null && (lineHit(ahead, p, w) !== null || lineHit(ahead, from, w) !== null);
  if (!hitP && !hidden && !soon) return p;
  let best: Vec | null = null;
  let bestCost = Infinity;
  let fallback: Vec | null = null;
  let fallbackCost = Infinity;
  const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const consider = (q: Vec) => {
    pushOut(q, w);
    if (dist(q, head) < VIEW_MIN * size) return;
    const toP = dist(q, p);
    // While the head is hidden from the camera, the quickest way back into sight is the place nearest
    // the camera; otherwise the place nearest the wanted one.
    const cost = hidden ? dist(q, from) + 0.25 * toP : toP + 0.5 * dist(q, from);
    if (cost >= bestCost && toP >= fallbackCost) return;
    if (lineHit(head, q, w)) return;
    const late = ahead !== null && lineHit(ahead, q, w) !== null;
    if (!late && toP < fallbackCost) {
      fallbackCost = toP;
      fallback = q;
    }
    if (late) return;
    // Reachable: a straight way from the camera that does not go through a solid, nor pass closer to the
    // head than the closest the camera may come (from there the view could not turn fast enough).
    if (cost < bestCost && !lineHit(from, q, w) && segDist(head, from, q) >= Math.min(VIEW_MIN * size, dist(from, head) - 0.01)) {
      bestCost = cost;
      best = q;
    }
  };
  if (!hitP) consider({ ...p });
  const v = sub(p, head);
  const L = Math.hypot(v.x, v.y, v.z);
  if (L < 1e-6) return p;
  if (hitP) {
    const near = hitP.t * L - VIEW_MARGIN;
    if (near > 0) consider({ x: head.x + (v.x / L) * near, y: head.y + (v.y / L) * near, z: head.z + (v.z / L) * near });
  }
  // Round the head, centred on the wanted place's direction, and on the camera's own when it is hidden.
  const u = sub(from, head);
  const lf = Math.hypot(u.x, u.y, u.z);
  const centres: [Vec, number[]][] = [[v, [...VIEW_DISTS.map((f) => f * L), lf]]];
  if (hidden && lf > 1e-6) centres.push([u, [lf, 0.75 * lf, L]]);
  for (const [c, radii] of centres) {
    const lc = Math.hypot(c.x, c.y, c.z);
    const yaw0 = Math.atan2(c.x, c.z);
    const el0 = Math.asin(Math.max(-1, Math.min(1, c.y / lc)));
    for (const r of radii)
      for (const de of VIEW_ELEVS)
        for (const dy of VIEW_YAWS) {
          const el = Math.max(-0.5, Math.min(VIEW_MAX_ELEV, el0 + de));
          const yaw = yaw0 + dy;
          consider({ x: head.x + Math.sin(yaw) * Math.cos(el) * r, y: head.y + Math.sin(el) * r, z: head.z + Math.cos(yaw) * Math.cos(el) * r });
        }
  }
  return best ?? fallback ?? p;
}

/** The camera never moves faster than this (m/s): a little above the dragon's boost speed (52 m/s). */
export const MAX_SPEED = 55;

/**
 * Advances the camera by `dt` seconds toward the target. The result is the same for any frame rate.
 * `stiffness` is the M2a follow rate, used for version 1 flights (sandbox v1).
 */
export function stepRig(rig: RigState, t: RigTarget, dt: number, w: World, lookYaw = 0, lookPitch = 0, stiffness = 5): void {
  // A non-finite input (NaN or ±Infinity in the time step, the head, its yaw or pitch, or the look
  // angles) would spread into the camera's state; the step is skipped instead, so the camera keeps
  // its last valid state. For finite inputs nothing changes, in both versions.
  if (![dt, t.head.x, t.head.y, t.head.z, t.yaw, t.pitch, lookYaw, lookPitch].every(Number.isFinite)) return;
  const mode = t.mode ?? 0;
  // The same for the other inputs outside their domain: the size must be one of the two dragon
  // lengths (12 or 20 m) and the mode one of the engine's (0 Air, 1 Ground, 2 Falling; absent means
  // Air). Version 1 also needs its follow rate positive and finite (5 in the game; zero never follows,
  // a negative one runs away); version 2 does not use it. Every valid input passes unchanged.
  if ((t.size !== 12 && t.size !== 20) || (mode !== 0 && mode !== 1 && mode !== 2)) return;
  if (w.id === "sandbox-v1" && !(stiffness > 0 && stiffness < Infinity)) return;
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
    rig.camYaw = t.yaw;
    rig.prevTv = null;
    rig.prevHead = { ...t.head };
    rig.viewHold = 0;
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

  // Version 2: the camera swings round behind the dragon at most 60°/s, so its own movement never
  // turns the view faster than the 180°/s allowed (B11 d) and the head stays in view (f).
  if (w.id !== "sandbox-v1") {
    let diff = (t.yaw - rig.camYaw) % (2 * Math.PI);
    if (diff > Math.PI) diff -= 2 * Math.PI;
    if (diff < -Math.PI) diff += 2 * Math.PI;
    const step = MAX_ORBIT * h;
    rig.camYaw += Math.max(-step, Math.min(step, diff));
  } else rig.camYaw = t.yaw;
  const d = desired({ ...t, yaw: rig.camYaw }, lookYaw, lookPitch, rig.framing);
  pushOut(d.pos, w);
  // Version 2: aim for a place from which the head is actually visible (B11 f, clarified 1 Dec 2026),
  // now and VIEW_AHEAD seconds ahead at its present velocity. While the view is clear this changes
  // nothing (clearView returns the reference place itself).
  let ahead: Vec | null = null;
  if (w.id !== "sandbox-v1") {
    if (rig.prevHead) {
      const hv = capped(scaleV(sub(t.head, rig.prevHead), 1 / h), MAX_SPEED);
      ahead = { x: t.head.x + hv.x * VIEW_AHEAD, y: t.head.y + hv.y * VIEW_AHEAD, z: t.head.z + hv.z * VIEW_AHEAD };
      if (lineHit(t.head, ahead, w)) ahead = null; // the head will meet a solid first: no forecast
    }
    const ref = d.pos;
    d.pos = clearView(t.head, d.pos, w, t.size, rig.pos, ahead);
    rig.viewHold = d.pos !== ref ? VIEW_HOLD : Math.max(0, rig.viewHold - h);
  }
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
  // velocity and acceleration (so it follows a turn without falling behind), with the B11 limits on
  // speed and on changes of velocity.
  const k = FOLLOW;
  // Go round the head, not past it: when the camera is far round from where it should be (after
  // being held back by a solid, or after a sharp turn), it aims at a point at most ORBIT_STEP further
  // round the head from where it is, so it swings round at a distance instead of cutting across close
  // to the head, where the view would have to turn faster than allowed to keep the head in it (f).
  let goal = d.pos;
  let goalV = tv;
  const relC = sub(rig.pos, t.head);
  const relD = sub(d.pos, t.head);
  const lc = Math.hypot(relC.x, relC.y, relC.z);
  const ld = Math.hypot(relD.x, relD.y, relD.z);
  const headV = rig.prevHead ? capped(scaleV(sub(t.head, rig.prevHead), 1 / h), MAX_SPEED) : tv;
  rig.prevHead = { ...t.head };
  if (lc > 1e-6 && ld > 1e-6) {
    const ang = Math.acos(Math.max(-1, Math.min(1, (relC.x * relD.x + relC.y * relD.y + relC.z * relD.z) / (lc * ld))));
    if (ang > ORBIT_STEP) {
      const f = ORBIT_STEP / ang;
      const u = slerp(scaleV(relC, 1 / lc), scaleV(relD, 1 / ld), f, ang);
      const r = lc + (ld - lc) * f;
      goal = { x: t.head.x + u.x * r, y: t.head.y + u.y * r, z: t.head.z + u.z * r };
      pushOut(goal, w);
      const before = goal;
      goal = clearView(t.head, goal, w, t.size, rig.pos, ahead);
      if (goal !== before) rig.viewHold = VIEW_HOLD;
      goalV = headV; // keep up with the head while swinging round it
    }
  }
  const ta = rig.prevTv ? capped(scaleV(sub(goalV, rig.prevTv), 1 / h), MAX_ACCEL) : { x: 0, y: 0, z: 0 };
  rig.prevTv = { ...goalV };
  let acc = capped(
    {
      x: ta.x + k * k * (goal.x - rig.pos.x) + 2 * k * (goalV.x - rig.vel.x),
      y: ta.y + k * k * (goal.y - rig.pos.y) + 2 * k * (goalV.y - rig.vel.y),
      z: ta.z + k * k * (goal.z - rig.pos.z) + 2 * k * (goalV.z - rig.vel.z),
    },
    MAX_ACCEL,
  );
  // Version 2, while steering for a clear view (and for VIEW_HOLD seconds after): the camera never
  // closes on the head faster than it can stop at VIEW_MIN dragon lengths from it (from closer, the
  // view could not turn fast enough to keep the head in it, f). The braking goes square to the head
  // and takes priority, within the same acceleration limit. Otherwise the v7 camera is unchanged.
  if (rig.viewHold > 0) {
    const rel = sub(rig.pos, t.head);
    const dh = Math.hypot(rel.x, rel.y, rel.z);
    const keep = VIEW_MIN * t.size;
    if (dh > 1e-6) {
      const n = scaleV(rel, 1 / dh);
      const relV = sub(rig.vel, headV);
      const closing = -(relV.x * n.x + relV.y * n.y + relV.z * n.z);
      const room = dh - keep;
      if (closing > 0) {
        const need = room > 0.05 ? (closing * closing) / (2 * room) : closing / h;
        if (need >= 0.5 * MAX_ACCEL) {
          const want = Math.min(MAX_ACCEL, need);
          const ar = acc.x * n.x + acc.y * n.y + acc.z * n.z;
          if (ar < want) {
            const tan = { x: acc.x - n.x * ar, y: acc.y - n.y * ar, z: acc.z - n.z * ar };
            const tl = capped(tan, Math.sqrt(Math.max(0, MAX_ACCEL * MAX_ACCEL - want * want)));
            acc = { x: n.x * want + tl.x, y: n.y * want + tl.y, z: n.z * want + tl.z };
          }
        }
      }
    }
  }
  // The world's hard edge stops the head dead and sends it along the edge at up to 52 m/s. A camera
  // still closing on it would arrive next to the head as it races sideways, faster than the view may
  // turn (f). So the camera, while following the head toward an edge, brakes in good time to stop
  // half its framing distance inside it.
  {
    const keep = rig.framing.back * t.size * EDGE_KEEP;
    const limit = w.hardEdge / 1000 - keep;
    const brake = { x: 0, z: 0 };
    let braking = false;
    for (const key of ["x", "z"] as const) {
      const sign = Math.sign(rig.vel[key]);
      const vn = Math.abs(rig.vel[key]);
      // Only while following the head toward the edge (the camera between the head and the middle).
      if (vn === 0 || sign * rig.pos[key] >= sign * t.head[key]) continue;
      const rem = limit - sign * rig.pos[key];
      // Deceleration needed to stop at the limit (or at once, beyond it).
      const need = rem > 0 ? (vn * vn) / (2 * rem) : vn / h;
      if (need < EDGE_BRAKE) continue;
      const a = Math.min(MAX_ACCEL, need, vn / h);
      if (sign * acc[key] > -a) {
        brake[key] = -sign * a;
        braking = true;
      }
    }
    if (braking) {
      // The braking takes priority; the rest of the follow gets what the limit leaves.
      // Braking for two edges at once (in a corner) shares the limit between them.
      const bl = Math.hypot(brake.x, brake.z);
      const bs = bl > MAX_ACCEL ? MAX_ACCEL / bl : 1;
      const bx = brake.x !== 0 ? brake.x * bs : null;
      const bz = brake.z !== 0 ? brake.z * bs : null;
      const used = (bx ?? 0) ** 2 + (bz ?? 0) ** 2;
      const free = Math.sqrt(Math.max(0, MAX_ACCEL * MAX_ACCEL - used));
      const rest = capped({ x: bx === null ? acc.x : 0, y: acc.y, z: bz === null ? acc.z : 0 }, free);
      acc = { x: bx ?? rest.x, y: rest.y, z: bz ?? rest.z };
    }
  }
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
    // Ease toward the aim, but turn at the full allowed rate once the head is well off-centre.
    const headOff = Math.acos(Math.max(-1, Math.min(1, rig.dir.x * toHead.x + rig.dir.y * toHead.y + rig.dir.z * toHead.z)));
    const step = Math.min(MAX_TURN * h, headOff > HEAD_AIM ? angle : angle * (1 - Math.exp(-10 * h)));
    rig.dir = slerp(rig.dir, want, step / angle, angle);
  }
  const dist = Math.hypot(d.look.x - rig.pos.x, d.look.y - rig.pos.y, d.look.z - rig.pos.z);
  rig.look = { x: rig.pos.x + rig.dir.x * dist, y: rig.pos.y + rig.dir.y * dist, z: rig.pos.z + rig.dir.z * dist };
}

/** Distance from point c to the segment a→b. */
function segDist(c: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a);
  const l2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((c.x - a.x) * ab.x + (c.y - a.y) * ab.y + (c.z - a.z) * ab.z) / l2)) : 0;
  return Math.hypot(a.x + ab.x * t - c.x, a.y + ab.y * t - c.y, a.z + ab.z * t - c.z);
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
