/**
 * B5: the body on surfaces, pillars and edges (visual only; the head alone decides gameplay).
 *
 * Runs after the body rings have been laid along the head's trail, in Ground and Falling modes
 * (in Air the body follows the flight path exactly as in M2a). Works in world metres.
 *
 * - A ring is **supported** when a walkable top (floor, hill, ramp, deck top, pillar top) lies
 *   directly beneath its centre, below the centre, with a gap of at most 0.5 m between the ring's
 *   bottom and that top. A supported ring rests on it at its own thickness (centre = top + r). A ring
 *   that has just become supported settles onto it within 0.5 s.
 * - **Unsupported** rings hang from their neighbours under a visual gravity of 10 m/s², as a chain:
 *   spacing is kept, neighbouring segments bend by at most 30°, and every ring is kept outside the
 *   solids (pillars, deck, ramps and the bank) and above the ground.
 * - The resulting shape is written back into the body's trail, so the next frame starts from what was
 *   shown and nothing jumps sideways when a ring changes between hanging and resting.
 *
 * Floating point is fine here: nothing in this file feeds back into the engine.
 */
import { surfaceAt } from "../world3d/ground";
import { groundHeight, type Ramp, type World } from "../world3d/world";
import type { HeadPath, Vec3 } from "./bodyPath";

/** Largest gap (m) between a ring's bottom and a walkable top for the ring to count as supported. */
export const SUPPORT_REACH = 0.5;
/** Visual gravity for hanging rings (m/s²). */
export const BODY_GRAVITY = 10;
/** A ring that becomes supported settles within this time (s). */
export const SETTLE_TIME = 0.5;
/** Largest bend between neighbouring segments of a hanging stretch (radians). */
export const MAX_BEND = (30 * Math.PI) / 180;

const SUBSTEP = 1 / 120;
const ITERATIONS = 16;
const DAMPING = 2; // 1/s, so hanging rings come to rest instead of swinging forever

/** `headRadius`: the head's collision radius in world metres (the engine's HEAD_RADIUS). */
export type BodyContext = { world: World; mode: number; headRadius: number };

/**
 * Neck: rings closer to the head than NECK × the head's radius ease from the head's height down to
 * their resting height, so the neck meets the head (which the engine may hold higher on a slope)
 * without a kink. Beyond the neck every supported ring rests exactly as B5 (a) says.
 */
export const NECK = 1.5;

export type SupportState = {
  n: number;
  supported: boolean[];
  /** The gap (m) a ring that has just become supported still has to drop onto its surface. */
  settle: number[];
  /** How far (m) the neck easing lifted each ring last frame (taken off before judging support). */
  raise: number[];
  vel: Vec3[];
};

export function createSupportState(): SupportState {
  return { n: 0, supported: [], settle: [], raise: [], vel: [] };
}

/** The walkable top (m) directly beneath (x, z) and at or below `yMax`. */
export function walkableTopBelow(w: World, x: number, z: number, yMax: number): number {
  return surfaceAt(w, Math.round(x * 1000), Math.round(z * 1000), Math.floor(yMax * 1000), 0, true).top / 1000;
}

/**
 * Is a ring of radius r centred at p supported (B5 definition)? Returns the height its centre rests
 * at (the top plus its thickness, slightly more on a ramp: see restHeightFactor), or null.
 */
export function supportOf(w: World, p: Vec3, r: number): number | null {
  const s = surfaceAt(w, Math.round(p.x * 1000), Math.round(p.z * 1000), Math.floor(p.y * 1000), 0, true);
  const top = s.top / 1000;
  return p.y - r - top <= SUPPORT_REACH ? top + r * restHeightFactor(s.ramp) : null;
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
        // Beside it: straight out.
        const k = (pr + r - d) / d;
        p.x += dx * k;
        p.z += dz * k;
      } else if (top + r - p.y < pr + r - d) p.y = top + r; // inside: out the nearer way
      else if (d > 1e-9) {
        p.x += (dx / d) * (pr + r - d);
        p.z += (dz / d) * (pr + r - d);
      } else p.x += pr + r;
      moved = true;
    } else if (d > pr) {
      // Above the top and beyond its rim: away from the rim.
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
      p.y = top + r; // over the top
      moved = true;
    }
  }
  // The deck and the ramps are convex solids bounded by planes: push out through the face with the
  // least penetration.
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
    // Slope: high end at z0 (rise −1) or at z1 (rise +1).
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
  // Signed distance outside each face. If the centre is more than r outside any face, no contact.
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
    // Centre inside the solid: out through the nearest face.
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

/**
 * How high above a ramp's top a resting ring sits, as a multiple of its radius. On a slope a ring
 * whose centre is r above the surface (measured straight up) is only r × cos(slope) from it; it is
 * raised just enough to keep 0.92 r clear of the slope, and never more than 1.1 r (B5 a and d).
 */
export function restHeightFactor(rp: Ramp | null): number {
  if (!rp) return 1;
  const L = rp.z1 - rp.z0;
  const cos = L / Math.hypot(L, rp.h);
  return Math.min(1.1, Math.max(1, 0.92 / cos));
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
    st.raise = Array.from({ length: n }, () => 0);
    st.vel = Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0 }));
  }
  const w = ctx.world;
  if (ctx.mode === 0) {
    // Air: the body follows the flight path; forget resting and hanging state.
    for (let i = 0; i < n; i++) {
      st.supported[i] = false;
      st.settle[i] = 0;
      st.raise[i] = 0;
      st.vel[i].x = st.vel[i].y = st.vel[i].z = 0;
    }
    return;
  }
  const h = Math.min(Math.max(dt, 0), 0.1);
  const pos = pts.map((q) => ({ x: q.x * scale, y: q.y * scale, z: q.z * scale }));
  const r = radii.map((q) => q * scale);
  const restLen = spacing * scale;
  const fixed: boolean[] = new Array(n).fill(false);
  fixed[0] = true; // the head: authoritative

  // 1. Supported rings rest on their surface. A ring that has just become supported (after hanging)
  //    drops onto it under the same gravity as the hanging rings beside it, so the body stays in one
  //    piece; from a 0.5 m gap that takes about 0.35 s. Once there it stays exactly on the surface.
  const damp = Math.exp(-DAMPING * h);
  const headY = pos[0].y;
  const neck = NECK * ctx.headRadius;
  /** A resting height, eased up toward the head's height within the neck. */
  const neckUp = (i: number, y: number) => {
    const along = i * restLen;
    if (along >= neck || headY <= y) return y;
    const k = 1 - along / neck;
    return y + (headY - y) * k * k;
  };
  for (let i = 1; i < n; i++) {
    const p = pos[i];
    p.y -= st.raise[i]; // judge support from where the ring itself is, not the neck's lift
    st.raise[i] = 0;
    const rest = supportOf(w, p, r[i]);
    const v = st.vel[i];
    if (rest === null) {
      st.supported[i] = false;
      st.settle[i] = 0;
      continue;
    }
    if (!st.supported[i]) {
      // Just became supported: drop the remaining gap under gravity (kept from frame to frame, so
      // re-laying the body along the trail does not restart it).
      st.settle[i] = Math.max(0, p.y - rest);
      v.x = v.z = 0;
      v.y = Math.min(v.y, 0);
    }
    if (st.settle[i] > 0) {
      v.y = (v.y - BODY_GRAVITY * h) * damp;
      st.settle[i] = Math.max(0, st.settle[i] + v.y * h);
    }
    if (st.settle[i] === 0) v.y = 0;
    const base = rest + st.settle[i];
    p.y = neckUp(i, base);
    st.raise[i] = p.y - base;
    st.supported[i] = true;
    fixed[i] = true;
  }

  // 2. The body as a chain: hanging rings fall under gravity; resting rings keep their height on the
  //    surface but can slide along it, so a pulled body drags instead of tearing; the head never
  //    moves. Spacing is kept everywhere, so the trail rebuilt from the rings keeps its length.
  if (h > 0) {
    const steps = Math.max(1, Math.ceil(h / SUBSTEP));
    const sdt = h / steps;
    const minSkip = 2 * restLen * Math.cos(MAX_BEND / 2);
    const wxz = fixed.map((_, i) => (i === 0 ? 0 : 1));
    const wy = fixed.map((f) => (f ? 0 : 1));
    const resnap = () => {
      for (let i = 1; i < n; i++) {
        if (!fixed[i]) continue;
        const rest = supportOf(w, pos[i], r[i]);
        if (rest === null) {
          // Pulled off its surface (over an edge): it hangs from now on, this very frame.
          fixed[i] = false;
          wy[i] = 1;
          st.supported[i] = false;
          st.settle[i] = 0;
          pos[i].y -= st.raise[i];
          st.raise[i] = 0;
          st.vel[i].x = st.vel[i].y = st.vel[i].z = 0;
          continue;
        }
        const base = rest + st.settle[i];
        pos[i].y = neckUp(i, base);
        st.raise[i] = pos[i].y - base;
      }
    };
    for (let k = 0; k < steps; k++) {
      const before = pos.map((q) => ({ ...q }));
      const sdamp = Math.exp(-DAMPING * sdt);
      for (let i = 1; i < n; i++) {
        if (fixed[i]) continue;
        const v = st.vel[i];
        v.y -= BODY_GRAVITY * sdt;
        // Damping only sideways (so a hanging stretch stops swinging); falling is not slowed, so the
        // body keeps up with the head, which falls at up to 30 m/s.
        pos[i].x += v.x * sdamp * sdt;
        pos[i].y += v.y * sdt;
        pos[i].z += v.z * sdamp * sdt;
      }
      for (let it = 0; it < ITERATIONS; it++) {
        // Surfaces first (a full r of clearance), then spacing and bending, so the shape constraints
        // have the last word; what they leave is far less than the 0.1 r margin B5 (d) allows.
        for (let i = 1; i < n; i++) if (!fixed[i]) pushOutBody(pos[i], r[i], w);
        resnap();
        for (let i = 1; i < n; i++) distance(pos[i - 1], pos[i], restLen, wxz[i - 1], wy[i - 1], wxz[i], wy[i], false);
        for (let i = n - 1; i >= 1; i--) distance(pos[i - 1], pos[i], restLen, wxz[i - 1], wy[i - 1], wxz[i], wy[i], false);
        for (let i = 1; i < n - 1; i++) if (!fixed[i]) distance(pos[i - 1], pos[i + 1], minSkip, wxz[i - 1], wy[i - 1], wxz[i + 1], wy[i + 1], true);
        for (let i = n - 2; i >= 1; i--) if (!fixed[i]) distance(pos[i - 1], pos[i + 1], minSkip, wxz[i - 1], wy[i - 1], wxz[i + 1], wy[i + 1], true);
      }
      resnap(); // resting rings that slid in the last pass: back onto the surface where they are
      // Never leave a hanging ring inside a solid (0.9 r, the B5 d limit).
      for (let i = 1; i < n; i++) if (!fixed[i]) pushOutBody(pos[i], 0.9 * r[i], w);
      for (let i = 1; i < n; i++) {
        if (fixed[i]) continue;
        st.vel[i].x = (pos[i].x - before[i].x) / sdt;
        st.vel[i].y = (pos[i].y - before[i].y) / sdt;
        st.vel[i].z = (pos[i].z - before[i].z) / sdt;
      }
    }
  }

  // A hanging ring that ended the frame over a walkable top within reach is supported (B5): from the
  // next frame it settles onto it under gravity, unless the body drags it off again.
  for (let i = 1; i < n; i++) {
    if (fixed[i]) continue;
    const rest = supportOf(w, pos[i], r[i]);
    if (rest === null) continue;
    st.supported[i] = true;
    st.settle[i] = Math.max(0, pos[i].y - rest);
    st.vel[i].x = st.vel[i].z = 0;
    st.vel[i].y = Math.min(st.vel[i].y, 0);
    if (st.settle[i] === 0) pos[i].y = rest;
  }

  // 3. Resting rings never sit inside a solid either (the slither can swing the trail close to one).
  //    0.92 r: a ring resting on a ramp keeps that much clearance from the slope (restHeightFactor).
  for (let i = 1; i < n; i++) if (fixed[i]) pushOutBody(pos[i], 0.92 * r[i], w);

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
 * Moves a and b toward distance `rest` (with `minOnly`, only pushes them apart). Each point has a
 * horizontal and a vertical weight (0 = does not move along those axes).
 */
function distance(a: Vec3, b: Vec3, rest: number, waxz: number, way: number, wbxz: number, wby: number, minOnly: boolean): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-9) return;
  if (minOnly && d >= rest) return;
  const ux = dx / d;
  const uy = dy / d;
  const uz = dz / d;
  const denom = (ux * ux + uz * uz) * (waxz + wbxz) + uy * uy * (way + wby);
  // When only sideways movement is allowed and the pair is nearly vertical, the correction would be
  // huge; skip it (other constraints and the next frames resolve it) and never move a ring by more
  // than a quarter of the spacing at once.
  if (denom < 0.1) return;
  const limit = 0.25 * rest;
  const lambda = Math.max(-limit, Math.min(limit, (d - rest) / denom));
  a.x += ux * lambda * waxz;
  a.y += uy * lambda * way;
  a.z += uz * lambda * waxz;
  b.x -= ux * lambda * wbxz;
  b.y -= uy * lambda * wby;
  b.z -= uz * lambda * wbxz;
}
