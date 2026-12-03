/**
 * Walkable ground for M2b: what surface lies under a point, and whether it is walkable.
 * Pure and deterministic: whole numbers only.
 *
 * Walkable tops: the floor (and the pool surface, which is floor until swimming in M2c), the hill,
 * the deck top, pillar and pole tops, and ramps no steeper than 40°. Anything above the point never
 * counts, so the deck overhead is not ground when walking underneath it.
 */
import { isqrt } from "./fixed";
import { groundHeight, rampHeight, type Ramp, type World } from "./world";

/** tan 40° in Q16 (0.83910 × 65,536): the steepest walkable slope. */
export const TAN40_Q16 = 54_991;

/** A ramp is walkable when rise / run ≤ tan 40°. */
export function rampWalkable(r: Ramp): boolean {
  return r.h * 65_536 <= (r.z1 - r.z0) * TAN40_Q16;
}

/**
 * How high above an edge or rim the centre of a ball of radius R rests when its centre is a
 * horizontal distance √o2 beyond it: √(R² − o2), rounded up, so the ball is never inside.
 */
export function edgeRise(R: number, o2: number): number {
  const n = R * R - o2;
  const r = isqrt(n);
  return r * r < n ? r + 1 : r;
}

/**
 * Where a ball of radius R centred over (x, z) rests on a ramp or bank, as a "top" height t (its
 * centre rests at t + R), or −1 when the ball cannot touch the ramp's top there. The ball touches the
 * sloping top (or its edges) at the point that holds it highest: on the slope that is R × sin(slope)
 * uphill of the centre, which puts the centre R / cos(slope) above the slope under it; near the
 * ends and sides it rests on the edge, so it rolls smoothly over them. Integers only.
 */
export function rampTop(r: Ramp, x: number, z: number, R: number): number {
  const ox = x < r.x0 ? r.x0 - x : x > r.x1 ? x - r.x1 : 0;
  const rho2 = R * R - ox * ox;
  if (rho2 <= 0) return -1;
  const rho = isqrt(rho2);
  const L = r.z1 - r.z0;
  const hyp = isqrt(L * L + r.h * r.h);
  // Offset t from the centre to the touching point, measured uphill.
  const ideal = Math.trunc((rho * r.h) / hyp);
  const lo = Math.max(r.rise < 0 ? z - r.z1 : r.z0 - z, -rho);
  const hi = Math.min(r.rise < 0 ? z - r.z0 : r.z1 - z, rho);
  if (lo > hi) return -1;
  const t = ideal < lo ? lo : ideal > hi ? hi : ideal;
  const at = rampHeight(r, r.rise < 0 ? z - t : z + t);
  // Only touching the edge (exactly R away) is not resting on it, as for the deck and pillars.
  if (rho2 - t * t <= 0) return -1;
  const top = at + isqrt(rho2 - t * t) - R;
  return top >= 0 ? top : -1;
}

export type Surface = {
  /** Height of the surface top, mm. */
  top: number;
  walkable: boolean;
  /** The ramp, when the surface is a ramp or bank (for sliding down a steep face). */
  ramp: Ramp | null;
};

/**
 * The highest surface top under a head at (x, z) that is no higher than `yMax`. `reach` is the
 * head's radius: every top is where a ball of that radius rests on it, so the head can rest on an
 * edge, a rim or a crest, lower when it is just beyond it (round edges; rampTop for the ramps). The
 * floor and hill are always there, so a surface is always found.
 */
export function surfaceAt(w: World, x: number, z: number, yMax: number, reach = 0, walkableOnly = false): Surface {
  let best: Surface = { top: groundHeight(w, x, z), walkable: true, ramp: null };
  const consider = (top: number, walkable: boolean, ramp: Ramp | null) => {
    if (walkableOnly && !walkable) return;
    if (top <= yMax && top > best.top) best = { top, walkable, ramp };
  };
  // With no reach: the point itself over a rectangle.
  const disc = (x0: number, x1: number, z0: number, z1: number): number => (x >= x0 && x <= x1 && z >= z0 && z <= z1 ? 0 : -1);

  const d = w.deck;
  if (reach === 0) {
    if (disc(d.x0, d.x1, d.z0, d.z1) >= 0) consider(d.y1, true, null);
    for (const p of [...w.pillars, ...w.poles]) if ((x - p.x) ** 2 + (z - p.z) ** 2 <= p.r * p.r) consider(p.h, true, null);
  } else {
    // Where the head (a ball of radius `reach`) rests: on the top, or lower on a round edge or rim
    // when it is just beyond it (it touches the edge before its centre is over it).
    const ox = x < d.x0 ? d.x0 - x : x > d.x1 ? x - d.x1 : 0;
    const oz = z < d.z0 ? d.z0 - z : z > d.z1 ? z - d.z1 : 0;
    const o2 = ox * ox + oz * oz;
    if (o2 < reach * reach) consider(d.y1 + edgeRise(reach, o2) - reach, true, null);
    for (const p of [...w.pillars, ...w.poles]) {
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d2 <= p.r * p.r) consider(p.h, true, null);
      else {
        const e = isqrt(d2) - p.r;
        if (e < reach) consider(p.h + edgeRise(reach, e * e) - reach, true, null);
      }
    }
  }
  for (const r of w.ramps) {
    if (reach === 0) {
      if (disc(r.x0, r.x1, r.z0, r.z1) >= 0) consider(rampHeight(r, z), rampWalkable(r), r);
      continue;
    }
    // Where the head (a ball of radius `reach`) rests on the ramp.
    const t = rampTop(r, x, z, reach);
    if (t >= 0) consider(t, rampWalkable(r), r);
  }
  return best;
}

/** Highest walkable top in the world (for the longest possible fall, B8). */
export function highestWalkableTop(w: World): number {
  let top = w.hill.h;
  top = Math.max(top, w.deck.y1);
  for (const p of w.pillars) top = Math.max(top, p.h);
  for (const p of w.poles) top = Math.max(top, p.h);
  for (const r of w.ramps) if (rampWalkable(r)) top = Math.max(top, r.h);
  return top;
}

/** Lowest walkable top (the floor and pool surface). */
export function lowestWalkableTop(_w: World): number {
  return 0;
}

/**
 * The too-steep face (a bank steeper than 40°) under a footprint of radius `reach`, with no height
 * cap: its highest point under the footprint, or null when no such face is under it. Used to treat a
 * face taller than a step as a wall before the head reaches it.
 */
export function steepFaceAt(w: World, x: number, z: number, reach: number): Surface | null {
  let best: Surface | null = null;
  for (const r of w.ramps) {
    if (rampWalkable(r)) continue;
    const top = rampTop(r, x, z, reach);
    if (top < 0) continue;
    if (!best || top > best.top) best = { top, walkable: false, ramp: r };
  }
  return best;
}
