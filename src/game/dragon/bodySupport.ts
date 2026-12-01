/**
 * B5: the body on surfaces, pillars and edges (visual only; the head alone decides gameplay).
 *
 * Runs after the body rings have been laid along the head's trail, in Ground and Falling modes
 * (in Air the body follows the flight path exactly as in M2a). Works in world metres.
 *
 * Definitions (Spec §8.4, B5, with the owner's approved clarification C2 of 30 Nov, Spec §8.6):
 * a walkable top directly beneath a ring's centre, at or below it, with at most 0.5 m between the
 * ring's bottom and that top, is **in support range** (`supportOf`). The 0.5 m is a detection range,
 * not a requirement to force the ring onto the surface: the ring is **supported** only when its
 * resting place there is reachable without breaking the 30° bend limit, i.e. when the ring before it
 * rests too, or (that ring hanging) when a segment of one spacing from it down or up to the resting
 * height turns by at most 30° from the segment before it (`restReachable`). Otherwise it hangs and
 * drapes over the edge.
 *
 * The rings are placed one by one from the head outwards, so every limit holds by construction:
 * - a **supported** ring rests on its surface at its own thickness (a), on the trail. A ring that has
 *   just become supported drops onto it under gravity, within 0.5 s (b);
 * - a **hanging** ring is placed exactly one spacing from the ring before it, in the direction of its
 *   place on the trail sagging under a visual gravity of 10 m/s², and turned by no more than 30° from
 *   the segment before it whenever that ring hangs (c); it is kept clear of every solid and above the
 *   ground (d);
 * - a supported ring that follows a hanging one is placed at exactly one spacing from it too, at its
 *   resting height and within the same 30° (when that is possible; otherwise it hangs this frame).
 * Which rings rest and which hang is read from where they end up, the same way the tests read it.
 * The head is authoritative and never moved. The resulting shape is written back into the trail, so
 * the next frame starts from what was shown.
 *
 * Floating point is fine here: nothing in this file feeds back into the engine.
 */
import { surfaceAt } from "../world3d/ground";
import { groundHeight, type Ramp, type World } from "../world3d/world";
import type { HeadPath, Vec3 } from "./bodyPath";

/** Largest gap (m) between a ring's bottom and a walkable top for the ring to count as supported. */
export const SUPPORT_REACH = 0.5;
/** Visual gravity for hanging and settling rings (m/s²). */
export const BODY_GRAVITY = 10;
/** A ring that becomes supported settles within this time (s). */
export const SETTLE_TIME = 0.5;
/** Largest bend between neighbouring segments of a hanging stretch (radians). */
export const MAX_BEND = (30 * Math.PI) / 180;
/** Hanging rings are kept at least this fraction of their radius clear of solids (B5 d asks 0.9). */
const CLEARANCE = 0.95;
/** Resting rings: on a slope they sit this fraction of their radius clear of it (and no closer to a solid). */
const REST_CLEARANCE = 0.93;
/** A resting ring is kept this fraction of its radius clear of every solid. */
const REST_PUSH = 0.92;

export type BodyContext = { world: World; mode: number; headRadius: number };

export type SupportState = {
  n: number;
  /** Was each ring supported (read from its final position) last frame? */
  supported: boolean[];
  /** The gap (m) a ring that has just become supported still has to drop onto its surface. */
  settle: number[];
  /** Vertical speed (m/s, ≤ 0) of a hanging or settling ring. */
  vy: number[];
};

export function createSupportState(): SupportState {
  return { n: 0, supported: [], settle: [], vy: [] };
}

/** The walkable top (m) directly beneath (x, z) and at or below `yMax`. */
export function walkableTopBelow(w: World, x: number, z: number, yMax: number): number {
  return surfaceAt(w, Math.round(x * 1000), Math.round(z * 1000), Math.floor(yMax * 1000), 0, true).top / 1000;
}

/**
 * How high above a ramp's top a resting ring sits, as a multiple of its radius. On a slope a ring
 * whose centre is r above the surface (measured straight up) is only r × cos(slope) from it; it is
 * raised just enough to keep 0.93 r clear of the slope (B5 d asks 0.9 r), which on a 30° ramp is
 * 1.074 r, inside the 10% that B5 (a) allows.
 */
export function restHeightFactor(rp: Ramp | null): number {
  if (!rp) return 1;
  const L = rp.z1 - rp.z0;
  const cos = L / Math.hypot(L, rp.h);
  return Math.min(1.1, Math.max(1, REST_CLEARANCE / cos));
}

/**
 * Is a ring of radius r centred at p supported (B5 definition)? Returns the height its centre rests
 * at (the top plus its thickness, slightly more on a ramp), or null.
 */
export function supportOf(w: World, p: Vec3, r: number): number | null {
  const s = surfaceAt(w, Math.round(p.x * 1000), Math.round(p.z * 1000), Math.floor(p.y * 1000), 0, true);
  const top = s.top / 1000;
  return p.y - r - top <= SUPPORT_REACH ? top + r * restHeightFactor(s.ramp) : null;
}

/**
 * The lowest a hanging ring of radius r may be over (x, z): 0.95 r clear of the walkable top at or
 * below yMax, measured square to it (on a slope, higher by 1 / cos of the slope).
 */
function hangLow(w: World, x: number, z: number, yMax: number, r: number): number {
  const s = surfaceAt(w, Math.round(x * 1000), Math.round(z * 1000), Math.floor(yMax * 1000), 0, true);
  let k = 1;
  if (s.ramp) {
    const L = s.ramp.z1 - s.ramp.z0;
    k = Math.hypot(L, s.ramp.h) / L;
  }
  return s.top / 1000 + CLEARANCE * r * k;
}

/** The height a ring of radius r rests at over (x, z), on the highest walkable top at or below yMax. */
function restingHeight(w: World, x: number, z: number, yMax: number, r: number): number {
  const s = surfaceAt(w, Math.round(x * 1000), Math.round(z * 1000), Math.floor(yMax * 1000), 0, true);
  return s.top / 1000 + r * restHeightFactor(s.ramp);
}

/**
 * Can ring `i`'s resting place be reached from the ring before it (`prev`) within the bend limit?
 * With no hanging ring before it (`axis` null), yes. Otherwise a resting place must exist exactly one
 * spacing (`rest`) from `prev`, at the resting height of its own place (the surface may slope or step
 * there), clear of solids, whose segment turns by at most 30° from `axis` (the direction of the
 * segment before, unit). `near` is where to look first (the ring's own place).
 */
export function restReachable(w: World, prev: Vec3, axis: Vec3 | null, r: number, rest: number, near: Vec3): Vec3 | null {
  if (!axis) return near;
  return onCircle(prev, rest, (x, z, yMax) => restingHeight(w, x, z, yMax, r), near, axis, REST_PUSH * r, w);
}

/**
 * Is ring i of `pos` (world metres; ring 0 the head, which counts as resting) supported, reading the
 * rings as placed (B5 definition, as clarified)? `hanging` holds the readings of rings 0…i − 1.
 * Returns its resting height, or null when it hangs. Shared with the tests.
 */
export function supportedAt(w: World, pos: Vec3[], r: number[], hanging: boolean[], i: number, rest: number): number | null {
  const restY = supportOf(w, pos[i], r[i]);
  if (restY === null) return null;
  const axis = i >= 2 && hanging[i - 1] ? unit(sub(pos[i - 1], pos[i - 2])) : null;
  return restReachable(w, pos[i - 1], axis, r[i], rest, pos[i]) ? restY : null;
}

/**
 * Pushes a sphere (centre p, radius r, metres) out of the world's solids and above the ground.
 * Returns true when it moved. Shared with the tests, which measure clearance the same way.
 */
export function pushOutBody(p: Vec3, r: number, w: World): boolean {
  let moved = false;
  for (const s of [...w.pillars, ...w.poles]) {
    // A solid upright cylinder with a round top edge (as felt by a ball).
    const pr = s.r / 1000;
    const top = s.h / 1000;
    const dx = p.x - s.x / 1000;
    const dz = p.z - s.z / 1000;
    const d = Math.hypot(dx, dz);
    if (d >= pr + r || p.y >= top + r) continue;
    if (p.y <= top) {
      if (d >= pr) {
        const k = (pr + r - d) / d;
        p.x += dx * k;
        p.z += dz * k;
      } else if (top + r - p.y < pr + r - d) p.y = top + r;
      else if (d > 1e-9) {
        p.x += (dx / d) * (pr + r - d);
        p.z += (dz / d) * (pr + r - d);
      } else p.x += pr + r;
      moved = true;
    } else if (d > pr) {
      const ex = d - pr;
      const ey = p.y - top;
      const e = Math.hypot(ex, ey);
      if (e >= r) continue;
      const k = (r - e) / e;
      const nd = d + ex * k;
      p.x = s.x / 1000 + (dx / d) * nd;
      p.z = s.z / 1000 + (dz / d) * nd;
      p.y += ey * k;
      moved = true;
    } else {
      p.y = top + r;
      moved = true;
    }
  }
  const b = w.deck;
  moved =
    pushOutOfPlanes(p, r, [
      [-1, 0, 0, -b.x0 / 1000],
      [1, 0, 0, b.x1 / 1000],
      [0, 0, -1, -b.z0 / 1000],
      [0, 0, 1, b.z1 / 1000],
      [0, -1, 0, -b.y0 / 1000],
      [0, 1, 0, b.y1 / 1000],
    ]) || moved;
  for (const rp of w.ramps) {
    const L = (rp.z1 - rp.z0) / 1000;
    const h = rp.h / 1000;
    const k = h / L;
    const n = Math.hypot(1, k);
    const slope: Plane = rp.rise < 0 ? [0, 1 / n, k / n, (h + k * (rp.z0 / 1000)) / n] : [0, 1 / n, -k / n, (h - k * (rp.z1 / 1000)) / n];
    moved =
      pushOutOfPlanes(p, r, [
        [-1, 0, 0, -rp.x0 / 1000],
        [1, 0, 0, rp.x1 / 1000],
        [0, 0, -1, -rp.z0 / 1000],
        [0, 0, 1, rp.z1 / 1000],
        slope,
      ]) || moved;
  }
  const ground = groundHeight(w, Math.round(p.x * 1000), Math.round(p.z * 1000)) / 1000 + r;
  if (p.y < ground) {
    p.y = ground;
    moved = true;
  }
  return moved;
}

/** A plane as (nx, ny, nz, d): points inside the solid have nx·x + ny·y + nz·z < d. */
type Plane = [number, number, number, number];

function pushOutOfPlanes(p: Vec3, r: number, planes: Plane[]): boolean {
  let best = -Infinity;
  let bi = -1;
  for (let i = 0; i < planes.length; i++) {
    const [nx, ny, nz, d] = planes[i];
    const s = nx * p.x + ny * p.y + nz * p.z - d;
    if (s >= r) return false;
    if (s > best) {
      best = s;
      bi = i;
    }
  }
  if (best <= 0) {
    const [nx, ny, nz] = planes[bi];
    const push = r - best;
    p.x += nx * push;
    p.y += ny * push;
    p.z += nz * push;
    return true;
  }
  // Centre outside: the exact nearest point of the solid (Dykstra's projection onto the faces), so
  // edges and corners are round, as they are for a ball rolling over them.
  const q = nearestPoint(p, planes);
  const dx = p.x - q.x;
  const dy = p.y - q.y;
  const dz = p.z - q.z;
  const d = Math.hypot(dx, dy, dz);
  if (d >= r) return false;
  const k = (r - d) / d;
  p.x += dx * k;
  p.y += dy * k;
  p.z += dz * k;
  return true;
}

/** Nearest point to p inside the convex solid bounded by `planes` (p is outside it). */
function nearestPoint(p: Vec3, planes: Plane[]): Vec3 {
  let x = p.x;
  let y = p.y;
  let z = p.z;
  const inc = planes.map(() => ({ x: 0, y: 0, z: 0 }));
  for (let it = 0; it < 40; it++) {
    let change = 0;
    for (let i = 0; i < planes.length; i++) {
      const [nx, ny, nz, d] = planes[i];
      const zx = x + inc[i].x;
      const zy = y + inc[i].y;
      const zz = z + inc[i].z;
      const s = nx * zx + ny * zy + nz * zz - d;
      const k = s > 0 ? s : 0;
      const px = zx - nx * k;
      const py = zy - ny * k;
      const pz = zz - nz * k;
      inc[i].x = zx - px;
      inc[i].y = zy - py;
      inc[i].z = zz - pz;
      change += Math.abs(px - x) + Math.abs(py - y) + Math.abs(pz - z);
      x = px;
      y = py;
      z = pz;
    }
    if (change < 1e-7) break;
  }
  return { x, y, z };
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 1e-12 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: -1, z: 0 };
};

/**
 * Direction `d` turned toward `axis` so that it is at most `maxAngle` from it (both unit vectors).
 */
function clampCone(d: Vec3, axis: Vec3, maxAngle: number): Vec3 {
  const c = d.x * axis.x + d.y * axis.y + d.z * axis.z;
  if (c >= Math.cos(maxAngle)) return d;
  // Component of d perpendicular to the axis, as a unit vector.
  let px = d.x - axis.x * c;
  let py = d.y - axis.y * c;
  let pz = d.z - axis.z * c;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-9) {
    // Straight back: any perpendicular will do.
    const t = Math.abs(axis.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    px = t.x - axis.x * (axis.x * t.x + axis.y * t.y + axis.z * t.z);
    py = t.y - axis.y * (axis.x * t.x + axis.y * t.y + axis.z * t.z);
    pz = t.z - axis.z * (axis.x * t.x + axis.y * t.y + axis.z * t.z);
    pl = Math.hypot(px, py, pz);
  }
  const a = maxAngle * 0.999; // a hair inside the limit, against rounding
  return { x: axis.x * Math.cos(a) + (px / pl) * Math.sin(a), y: axis.y * Math.cos(a) + (py / pl) * Math.sin(a), z: axis.z * Math.cos(a) + (pz / pl) * Math.sin(a) };
}

/**
 * Places the body rings (`pts`, Dragon Lab metres, ring 0 at the head) on and around the world's
 * surfaces. `radii` are the rings' radii and `spacing` their spacing, in Dragon Lab metres; `scale`
 * converts to world metres. Updates `pts` in place and, when given, rewrites `path` to match.
 */
export function supportBody(st: SupportState, pts: Vec3[], radii: number[], spacing: number, scale: number, dt: number, ctx: BodyContext, path?: HeadPath): void {
  const n = pts.length;
  if (st.n !== n) {
    st.n = n;
    st.supported = Array.from({ length: n }, () => false);
    st.settle = Array.from({ length: n }, () => 0);
    st.vy = Array.from({ length: n }, () => 0);
  }
  const w = ctx.world;
  if (ctx.mode === 0) {
    // Air: the body follows the flight path; forget resting and hanging state.
    st.supported.fill(false);
    st.settle.fill(0);
    st.vy.fill(0);
    return;
  }
  const h = Math.min(Math.max(dt, 0), 0.1);
  const rest = spacing * scale;
  const pos = pts.map((q) => ({ x: q.x * scale, y: q.y * scale, z: q.z * scale }));
  const r = radii.map((q) => q * scale);
  const hanging: boolean[] = new Array(n).fill(false); // final reading; the head counts as resting

  for (let i = 1; i < n; i++) {
    const before = pos[i];
    const prev = pos[i - 1];
    const ri = r[i];
    // Where the trail puts this ring, sagging under gravity if it was hanging.
    const q = { ...before };
    if (!st.supported[i]) {
      st.vy[i] -= BODY_GRAVITY * h;
      q.y += st.vy[i] * h;
    }
    const prevHangs = hanging[i - 1];
    const axis = i >= 2 ? unit(sub(prev, pos[i - 2])) : null;

    // 1. Resting, if there is a surface in range and its resting place there is reachable within the
    //    bend limit from the ring before (B5 as clarified); otherwise it hangs and drapes (2).
    let placed: Vec3 | null = null;
    const restY = supportOf(w, q, ri);
    if (restY !== null && restReachable(w, prev, prevHangs ? axis : null, ri, rest, q)) {
      if (!st.supported[i]) st.settle[i] = Math.max(0, q.y - restY); // just became supported
      if (st.settle[i] > 0) {
        st.vy[i] = Math.min(st.vy[i], 0) - BODY_GRAVITY * h;
        st.settle[i] = Math.max(0, st.settle[i] + st.vy[i] * h);
      }
      const y = restY + st.settle[i];
      if (!prevHangs) placed = { x: q.x, y, z: q.z };
      else {
        const settle = st.settle[i];
        placed = onCircle(prev, rest, (x, z, yMax) => restingHeight(w, x, z, yMax, ri) + settle, q, prevHangs && axis ? axis : null, REST_PUSH * ri, w);
        // No such place on the circle (the surface slopes or steps there): move the hanging ring
        // before it instead (between its own predecessor and this ring, one spacing from each,
        // bends ≤ 30°).
        if (!placed && i >= 2) {
          const want = { x: q.x, y, z: q.z };
          const mid = rehang(pos, r, hanging, i - 1, want, rest, w);
          if (mid) {
            pos[i - 1] = mid;
            placed = want;
          }
        }
      }
      if (placed) {
        pushOutBody(placed, REST_PUSH * ri, w);
        const now = supportOf(w, placed, ri);
        // It must still read as resting where it ended up, at its resting height (or settling),
        // and, after a hanging ring, still exactly one spacing from it.
        if (now === null || (prevHangs && Math.abs(len(sub(placed, pos[i - 1])) - rest) > 1e-6 * rest)) placed = null;
        else if (st.settle[i] === 0) placed.y = Math.max(placed.y, now);
      }
    }

    // 2. Otherwise hanging: one spacing from the ring before, toward its sagging place, bent ≤ 30°.
    let hangs = false;
    if (!placed) {
      hangs = true;
      st.settle[i] = 0;
      let p = q;
      for (let it = 0; it < 6; it++) {
        let d = unit(sub(p, prev));
        if (prevHangs && axis) d = clampCone(d, axis, MAX_BEND);
        d = drape(d, prev, prevHangs ? axis : null, rest, ri, w);
        p = { x: prev.x + d.x * rest, y: prev.y + d.y * rest, z: prev.z + d.z * rest };
        if (!pushOutBody(p, ri, w)) break;
      }
      // Exact spacing and bend last.
      let d = unit(sub(p, prev));
      if (prevHangs && axis) d = clampCone(d, axis, MAX_BEND);
      d = drape(d, prev, prevHangs ? axis : null, rest, ri, w);
      p = { x: prev.x + d.x * rest, y: prev.y + d.y * rest, z: prev.z + d.z * rest };
      // Still too close to a solid (wrapping round an edge): the nearest direction within the bend
      // limit that is clear of it.
      if (pushOutBody({ ...p }, CLEARANCE * ri, w)) {
        const c = clearDirection(d, prev, prevHangs ? axis : null, rest, CLEARANCE * ri, w);
        if (c) p = { x: prev.x + c.x * rest, y: prev.y + c.y * rest, z: prev.z + c.z * rest };
        else if (prevHangs && i >= 2) {
          // None within the bend limit: the hanging ring before it was placed too tight against the
          // edge. Move that ring (one spacing from its own predecessor, within its bend limit,
          // clear) to the nearest place from which this one can clear the edge.
          const back = loosen(pos, r, hanging, i, d, rest, w);
          if (back) {
            pos[i - 1] = back.prev;
            p = back.p;
          }
        }
      }
      placed = p;
      // Its vertical speed: what gravity managed against the body's pull.
      st.vy[i] = Math.min(0, h > 0 ? (p.y - before.y) / h : 0);
    } else st.vy[i] = st.settle[i] > 0 ? st.vy[i] : 0;

    pos[i] = placed;
    // Read where it ended up, as the tests do (in range and reachable within the bend limit).
    const reading = supportedAt(w, pos, r, hanging, i, rest);
    hanging[i] = reading === null;
    st.supported[i] = !hanging[i];
    if (hangs && !hanging[i]) {
      // Came to rest within reach of a surface: it settles from here.
      st.settle[i] = Math.max(0, placed.y - reading!);
      st.vy[i] = Math.min(st.vy[i], 0);
    }
  }

  for (let i = 0; i < n; i++) {
    pts[i].x = pos[i].x / scale;
    pts[i].y = pos[i].y / scale;
    pts[i].z = pos[i].z / scale;
  }
  if (path) {
    // The trail now matches the body as shown: tail first, head last (the newest point).
    path.clear();
    for (let i = n - 1; i >= 0; i--) path.push({ x: pts[i].x, y: pts[i].y, z: pts[i].z });
  }
}

/**
 * How far a hanging stretch heading down at `down` radians below level must still drop before it is
 * level, turning 30° per ring (one spacing `rest` each): Σ rest × sin(down − 30° k), k ≥ 1.
 */
function levelOutDrop(down: number, rest: number): number {
  let sum = 0;
  for (let a = down - MAX_BEND; a > 1e-9; a -= MAX_BEND) sum += rest * Math.sin(a);
  return sum;
}

/**
 * Drapes a hanging ring: the direction `d` (unit, from `prev`), raised toward level just enough that
 * the rings after it can still level out, turning at most 30° each, before reaching the surface
 * below; never more than 30° from `axis` (the segment before, when that ring hangs). A body hanging
 * down a drop so curves onto the surface below instead of running into it (B5 c, d).
 */
function drape(d: Vec3, prev: Vec3, axis: Vec3 | null, rest: number, r: number, w: World): Vec3 {
  const hl = Math.hypot(d.x, d.z);
  // Horizontal heading: the ring's own, or (straight down) the segment before's, or any.
  const hx = hl > 1e-6 ? d.x / hl : axis && Math.hypot(axis.x, axis.z) > 1e-6 ? axis.x / Math.hypot(axis.x, axis.z) : 1;
  const hz = hl > 1e-6 ? d.z / hl : axis && Math.hypot(axis.x, axis.z) > 1e-6 ? axis.z / Math.hypot(axis.x, axis.z) : 0;
  const ok = (e: Vec3) => {
    const p = { x: prev.x + e.x * rest, y: prev.y + e.y * rest, z: prev.z + e.z * rest };
    const low = hangLow(w, p.x, p.z, p.y, r); // lowest it may be
    const down = Math.asin(Math.max(-1, Math.min(1, -e.y)));
    return p.y - low >= levelOutDrop(down, rest) - 1e-9;
  };
  if (d.y >= 0 || ok(d)) return d;
  const start = Math.asin(Math.max(-1, Math.min(1, d.y))); // negative: below level
  for (let e = start; e <= 1e-9; e += MAX_BEND / 30) {
    let c = { x: hx * Math.cos(e), y: Math.sin(e), z: hz * Math.cos(e) };
    if (axis) c = clampCone(c, axis, MAX_BEND);
    if (ok(c)) return c;
  }
  // Cannot level out in time from here: turn up as far as the bend limit allows.
  const up = { x: hx * Math.cos(0), y: 0, z: hz * Math.cos(0) };
  return axis ? clampCone(up, axis, MAX_BEND) : up;
}

/**
 * Re-places hanging ring i − 1 so that ring i (wanting direction `d`) can be placed clear of every
 * solid within the bend limit. Ring i − 1 stays one spacing from ring i − 2, within 30° of the segment
 * before when ring i − 2 hangs, clear of solids and hanging. The nearest such place is taken.
 */
function loosen(pos: Vec3[], r: number[], hanging: boolean[], i: number, d: Vec3, rest: number, w: World): { prev: Vec3; p: Vec3 } | null {
  const a = pos[i - 2];
  const now = unit(sub(pos[i - 1], a));
  const axis = i >= 3 && hanging[i - 2] ? unit(sub(a, pos[i - 3])) : null;
  const t0 = Math.abs(now.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const dot = now.x * t0.x + now.y * t0.y + now.z * t0.z;
  const e1 = unit({ x: t0.x - now.x * dot, y: t0.y - now.y * dot, z: t0.z - now.z * dot });
  const e2 = { x: now.y * e1.z - now.z * e1.y, y: now.z * e1.x - now.x * e1.z, z: now.x * e1.y - now.y * e1.x };
  const cosMax = Math.cos(MAX_BEND) - 1e-9;
  for (let k = 1; k <= 9; k++) {
    const th = (k * Math.PI) / 18; // 10° rings outward from where it is, up to 90°
    for (let b = 0; b < 12; b++) {
      const ph = (b * Math.PI) / 6;
      const c = {
        x: now.x * Math.cos(th) + Math.sin(th) * (Math.cos(ph) * e1.x + Math.sin(ph) * e2.x),
        y: now.y * Math.cos(th) + Math.sin(th) * (Math.cos(ph) * e1.y + Math.sin(ph) * e2.y),
        z: now.z * Math.cos(th) + Math.sin(th) * (Math.cos(ph) * e1.z + Math.sin(ph) * e2.z),
      };
      if (axis && c.x * axis.x + c.y * axis.y + c.z * axis.z < cosMax) continue;
      const q = { x: a.x + c.x * rest, y: a.y + c.y * rest, z: a.z + c.z * rest };
      if (pushOutBody({ ...q }, CLEARANCE * r[i - 1], w)) continue;
      if (supportOf(w, q, r[i - 1]) !== null && restReachable(w, a, axis, r[i - 1], rest, q)) continue; // must still hang
      const cd = clearDirection(d, q, c, rest, CLEARANCE * r[i], w);
      if (cd) return { prev: q, p: { x: q.x + cd.x * rest, y: q.y + cd.y * rest, z: q.z + cd.z * rest } };
    }
  }
  return null;
}

/**
 * The direction nearest `d` (unit) from `prev`, within 30° of `axis` when given (else any), whose
 * point one spacing away keeps `clear` from every solid; null when none of the directions tried does.
 */
function clearDirection(d: Vec3, prev: Vec3, axis: Vec3 | null, rest: number, clear: number, w: World): Vec3 | null {
  const centre = axis ?? d;
  const spread = axis ? MAX_BEND * 0.999 : Math.PI;
  const t0 = Math.abs(centre.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const dot = centre.x * t0.x + centre.y * t0.y + centre.z * t0.z;
  const e1 = unit({ x: t0.x - centre.x * dot, y: t0.y - centre.y * dot, z: t0.z - centre.z * dot });
  const e2 = { x: centre.y * e1.z - centre.z * e1.y, y: centre.z * e1.x - centre.x * e1.z, z: centre.x * e1.y - centre.y * e1.x };
  let best: Vec3 | null = null;
  let bestDot = -Infinity;
  for (let a = 1; a <= 12; a++) {
    const th = (spread * a) / 12;
    for (let b = 0; b < 32; b++) {
      const ph = (b * Math.PI) / 16;
      const c = {
        x: centre.x * Math.cos(th) + Math.sin(th) * (Math.cos(ph) * e1.x + Math.sin(ph) * e2.x),
        y: centre.y * Math.cos(th) + Math.sin(th) * (Math.cos(ph) * e1.y + Math.sin(ph) * e2.y),
        z: centre.z * Math.cos(th) + Math.sin(th) * (Math.cos(ph) * e1.z + Math.sin(ph) * e2.z),
      };
      const k = c.x * d.x + c.y * d.y + c.z * d.z;
      if (k <= bestDot) continue;
      if (pushOutBody({ x: prev.x + c.x * rest, y: prev.y + c.y * rest, z: prev.z + c.z * rest }, clear, w)) continue;
      best = c;
      bestDot = k;
    }
  }
  return best;
}

/**
 * A point exactly `rest` from `prev`, at the height `yAt` gives for its own place (its resting height
 * there; the surface may slope), nearest horizontally to `toward`, and (when `axis` is given) within
 * 30° of it from `prev`. `y` is a first guess at that height. Null when there is none.
 */
function onCircle(prev: Vec3, rest: number, yAt: (x: number, z: number, yMax: number) => number, toward: Vec3, axis: Vec3 | null, clear: number, w: World): Vec3 | null {
  const ok = (p: Vec3) => {
    if (axis) {
      const d = unit(sub(p, prev));
      if (d.x * axis.x + d.y * axis.y + d.z * axis.z < Math.cos(MAX_BEND) - 1e-9) return false;
    }
    // Clear of every solid (a resting ring keeps 0.92 r).
    return !pushOutBody({ ...p }, clear, w);
  };
  const hx = toward.x - prev.x;
  const hz = toward.z - prev.z;
  const base = Math.atan2(hz, hx);
  // Nearest to `toward` first, then further round the circle either way.
  for (let k = 0; k <= 32; k++) {
    for (const sgn of k === 0 ? [1] : [1, -1]) {
      const a = base + (sgn * k * Math.PI) / 32;
      // The height depends on the place and the place on the height: find where they agree, by a
      // scan over the height (from level outward, up and down) and bisection, whatever the guess.
      const at = (dy: number): Vec3 => {
        const rho = Math.sqrt(Math.max(0, rest * rest - dy * dy));
        return { x: prev.x + rho * Math.cos(a), y: prev.y + dy, z: prev.z + rho * Math.sin(a) };
      };
      const f = (dy: number) => {
        const q = at(dy);
        return yAt(q.x, q.z, q.y + SUPPORT_REACH) - q.y;
      };
      // The heights this direction may take: within 30° of the axis (all, with no axis).
      let dyLo = -rest;
      let dyHi = rest;
      if (axis) {
        const H = axis.x * Math.cos(a) + axis.z * Math.sin(a);
        const m = Math.hypot(H, axis.y);
        if (m < Math.cos(MAX_BEND)) continue; // no elevation of this heading is within 30°
        const phi = Math.atan2(axis.y, H);
        const del = Math.acos(Math.min(1, Math.cos(MAX_BEND) / m));
        dyLo = rest * Math.sin(Math.max(-Math.PI / 2, phi - del));
        dyHi = rest * Math.sin(Math.min(Math.PI / 2, phi + del));
      }
      let p: Vec3 | null = null;
      const N = 8;
      let lo = dyLo;
      let flo = f(lo);
      for (let k2 = 1; k2 <= N && !p; k2++) {
        const hi = dyLo + ((dyHi - dyLo) * k2) / N;
        const fhi = f(hi);
        if (flo === 0) p = at(lo);
        else if ((flo < 0) !== (fhi < 0)) {
          let a0 = lo;
          let a1 = hi;
          let f0 = flo;
          for (let it = 0; it < 30; it++) {
            const m = (a0 + a1) / 2;
            const fm = f(m);
            if ((fm < 0) === (f0 < 0)) {
              a0 = m;
              f0 = fm;
            } else a1 = m;
          }
          const c = at(a1);
          // A true resting place, not a jump in the surface (heights are whole millimetres).
          if (Math.abs(yAt(c.x, c.z, c.y + SUPPORT_REACH) - c.y) < 1e-3) p = c;
        }
        lo = hi;
        flo = fhi;
      }
      if (p && ok(p)) return p;
    }
  }
  return null;
}

/**
 * Re-places hanging ring k so that it is exactly `rest` from ring k − 1 and from `next` (the resting
 * ring after it), bends by at most 30° at k and (if it hangs) at k − 1, stays clear of solids and
 * still hangs. Returns its new place, nearest to where it was, or null when there is none.
 */
function rehang(pos: Vec3[], r: number[], hanging: boolean[], k: number, next: Vec3, rest: number, w: World): Vec3 | null {
  const a = pos[k - 1];
  const ax = sub(next, a);
  const d = len(ax);
  if (d < 1e-9 || d > 2 * rest) return null;
  const u = unit(ax);
  const m = { x: (a.x + next.x) / 2, y: (a.y + next.y) / 2, z: (a.z + next.z) / 2 };
  const rho = Math.sqrt(Math.max(0, rest * rest - (d / 2) * (d / 2)));
  // Two unit vectors across the circle's plane.
  const t0 = Math.abs(u.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const dot = u.x * t0.x + u.y * t0.y + u.z * t0.z;
  const e1 = unit({ x: t0.x - u.x * dot, y: t0.y - u.y * dot, z: t0.z - u.z * dot });
  const e2 = { x: u.y * e1.z - u.z * e1.y, y: u.z * e1.x - u.x * e1.z, z: u.x * e1.y - u.y * e1.x };
  const cosMax = Math.cos(MAX_BEND);
  const before = k >= 2 && hanging[k - 1] ? unit(sub(a, pos[k - 2])) : null;
  let best: Vec3 | null = null;
  let bestD = Infinity;
  for (let j = 0; j < 64; j++) {
    const ang = (j * Math.PI) / 32;
    const p = { x: m.x + rho * (Math.cos(ang) * e1.x + Math.sin(ang) * e2.x), y: m.y + rho * (Math.cos(ang) * e1.y + Math.sin(ang) * e2.y), z: m.z + rho * (Math.cos(ang) * e1.z + Math.sin(ang) * e2.z) };
    const din = unit(sub(p, a));
    const dout = unit(sub(next, p));
    if (din.x * dout.x + din.y * dout.y + din.z * dout.z < cosMax - 1e-9) continue; // bend at k
    if (before && before.x * din.x + before.y * din.y + before.z * din.z < cosMax - 1e-9) continue; // bend at k − 1
    const probe = { ...p };
    if (pushOutBody(probe, CLEARANCE * r[k], w)) continue; // clear of solids
    if (supportOf(w, p, r[k]) !== null) continue; // must still hang
    const dd = len(sub(p, pos[k]));
    if (dd < bestD) {
      bestD = dd;
      best = p;
    }
  }
  return best;
}

