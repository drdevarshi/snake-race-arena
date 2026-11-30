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

export type Surface = {
  /** Height of the surface top, mm. */
  top: number;
  walkable: boolean;
  /** The ramp, when the surface is a ramp or bank (for sliding down a steep face). */
  ramp: Ramp | null;
};

/**
 * The highest surface top under a head at (x, z) that is no higher than `yMax`. `reach` is the
 * head's radius: a surface counts when it lies under any part of the head's footprint (a disc of
 * that radius), so the head can rest on an edge and steps onto the deck from a ramp are seen in
 * time. The floor and hill are always there, so a surface is always found.
 */
export function surfaceAt(w: World, x: number, z: number, yMax: number, reach = 0, walkableOnly = false): Surface {
  let best: Surface = { top: groundHeight(w, x, z), walkable: true, ramp: null };
  const consider = (top: number, walkable: boolean, ramp: Ramp | null) => {
    if (walkableOnly && !walkable) return;
    if (top <= yMax && top > best.top) best = { top, walkable, ramp };
  };
  // The footprint is a disc: it overlaps a rectangle when the rectangle's nearest point is closer than
  // `reach` (strictly; touching is not overlapping, matching the collision tests).
  const disc = (x0: number, x1: number, z0: number, z1: number): number => {
    const ox = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
    const oz = z < z0 ? z0 - z : z > z1 ? z - z1 : 0;
    if (reach === 0) return ox === 0 && oz === 0 ? 0 : -1;
    if (ox * ox + oz * oz >= reach * reach) return -1;
    return isqrt(reach * reach - ox * ox); // the disc's half-width along z at the rectangle's nearest x
  };
  const d = w.deck;
  if (disc(d.x0, d.x1, d.z0, d.z1) >= 0) consider(d.y1, true, null);
  for (const p of [...w.pillars, ...w.poles]) {
    const dx = x - p.x;
    const dz = z - p.z;
    const rr = p.r + reach;
    if (reach > 0 ? dx * dx + dz * dz < rr * rr : dx * dx + dz * dz <= rr * rr) consider(p.h, true, null);
  }
  for (const r of w.ramps) {
    const hz = disc(r.x0, r.x1, r.z0, r.z1);
    if (hz < 0) continue;
    // Highest point of the ramp under the footprint: toward its high end, as far as the disc reaches.
    consider(rampHeight(r, r.rise < 0 ? z - hz : z + hz), rampWalkable(r), r);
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
    const ox = x < r.x0 ? r.x0 - x : x > r.x1 ? x - r.x1 : 0;
    const oz = z < r.z0 ? r.z0 - z : z > r.z1 ? z - r.z1 : 0;
    if (ox * ox + oz * oz >= reach * reach) continue;
    const hz = isqrt(reach * reach - ox * ox);
    const top = rampHeight(r, r.rise < 0 ? z - hz : z + hz);
    if (!best || top > best.top) best = { top, walkable: false, ramp: r };
  }
  return best;
}
