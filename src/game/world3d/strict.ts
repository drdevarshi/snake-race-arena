/**
 * Rules 2 contacts (sandbox v2): ramps and the bank in Air, and every solid while Falling or on the
 * Ground. Pure and deterministic: whole numbers only.
 *
 * B4 (a): a surface may only cancel movement made into it during this tick. So a push-out is
 * either vertical, stopping the head at a surface it moved down onto (or up into) this tick and
 * never moving it further than its own vertical speed, or purely horizontal (bump and slide). If
 * neither works, the tick's horizontal movement is undone and only the vertical movement remains,
 * stopped at the surface; the position before the tick is always clear, so this always resolves.
 *
 * Shapes, as felt by a head of radius R (they match the resting heights in ground.ts):
 * - pillars and poles: an upright cylinder grown by R, flat on top (as in M2a);
 * - the deck: its rectangle grown by a disc of radius R (round corners), from y0 − R to y1 + R;
 * - ramps and the bank: where a ball of radius R would rest on them (ground.ts rampTop), so a head
 *   resting on a slope or rolling over its edge is exactly touching;
 * - the floor and hill (Falling only): the ground height under the head's centre, plus R.
 */
import { atan2Q, cosQ, isqrt, mulQ, signedAngle, sinQ, wrapAngle } from "./fixed";
import { EDGE_STEER } from "./collide";
import type { FlightState } from "./flight";
import { edgeRise, rampTop, rampWalkable } from "./ground";
import { groundHeight, type Box, type Pillar, type Ramp, type World } from "./world";

/** Turn per tick in a pocket or when every way is blocked (angle units, ≈ 660°/s). */
const BOXED_TURN = 2_400;

export type Kind = "air" | "airAll" | "fall" | "ground";

/** For the Ground: the feet's height and how high a step (or slope underfoot) may be climbed. */
export type GroundReach = { feet: number; stepUp: number; underfoot: Ramp | null; slopeExtra: number };

type Pos = { x: number; y: number; z: number };

/** How far (x, z) lies outside a rectangle: offsets along x and z (0 when within its span). */
function outside(x: number, z: number, x0: number, x1: number, z0: number, z1: number): [number, number] {
  return [x < x0 ? x0 - x : x > x1 ? x - x1 : 0, z < z0 ? z0 - z : z > z1 ? z - z1 : 0];
}

/** Where the head rests on a ramp (ground.ts rampTop): top + R is its resting height, or −1. */
export function rampTopUnder(r: Ramp, x: number, z: number, R: number): number {
  return rampTop(r, x, z, R);
}

/** A solid's description for one tick. */
type Solid = {
  inside: (p: Pos) => boolean;
  /** Resting height on its top at (x, z) (top + R), or null when it has no top there. */
  top?: (x: number, z: number) => number | null;
  /** Height under its underside at (x, z) (bottom − R), or null when it has no underside there. */
  bottom?: (x: number, z: number) => number | null;
  /** Candidate horizontal ways out at height y, as positions. */
  exits: (p: Pos) => [number, number][];
  /** May the head be stopped on its top (false for the bank while falling: it slides). */
  stopOnTop: boolean;
};

function m2aPillarSolid(p: Pillar, R: number): Solid {
  const rr = p.r + R;
  return {
    inside: (q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < rr * rr && q.y < p.h + R,
    top: (x, z) => ((x - p.x) ** 2 + (z - p.z) ** 2 < rr * rr ? p.h + R : null),
    exits: (q) => {
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const d = isqrt(dx * dx + dz * dz);
      if (d === 0) return [[p.x + rr, q.z]];
      // Out along the radius, rounding away from the pillar so the head ends clear.
      let x = p.x + Math.trunc((dx * rr) / d);
      let z = p.z + Math.trunc((dz * rr) / d);
      while ((x - p.x) ** 2 + (z - p.z) ** 2 < rr * rr) {
        x += dx > 0 ? 1 : dx < 0 ? -1 : 0;
        z += dz > 0 ? 1 : dz < 0 ? -1 : 0;
      }
      return [[x, z]];
    },
    stopOnTop: true,
  };
}

/**
 * A pillar or pole against a ball of radius R (Ground and Falling): its side is a wall, and its rim
 * is round to the ball (a ball just beyond the rim rests lower, on the rim), as for the ramps.
 */
function pillarSolid(p: Pillar, R: number): Solid {
  const rr = p.r + R;
  /** Resting height of the ball's centre over the top at (x, z), or null when it cannot touch it. */
  const rest = (x: number, z: number): number | null => {
    const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
    if (d2 >= rr * rr) return null;
    if (d2 <= p.r * p.r) return p.h + R;
    const e = isqrt(d2) - p.r; // how far beyond the rim
    return e >= R ? null : p.h + edgeRise(R, e * e);
  };
  return {
    inside: (q) => {
      const top = rest(q.x, q.z);
      return top !== null && q.y < top;
    },
    top: rest,
    exits: m2aPillarSolid(p, R).exits,
    stopOnTop: true,
  };
}

/** Horizontal ways out of a rectangle grown by a disc of radius R, for a point at (x, z). */
function rectExits(x: number, z: number, x0: number, x1: number, z0: number, z1: number, R: number): [number, number][] {
  const [ox, oz] = outside(x, z, x0, x1, z0, z1);
  if (ox === 0 && oz === 0) return [[x0 - R, z], [x1 + R, z], [x, z0 - R], [x, z1 + R]];
  if (ox === 0) return [[x, z < z0 ? z0 - R : z1 + R]];
  if (oz === 0) return [[x < x0 ? x0 - R : x1 + R, z]];
  // Beyond a corner: straight away from the corner, rounding away so the head ends clear.
  const cx = x < x0 ? x0 : x1;
  const cz = z < z0 ? z0 : z1;
  const dx = x - cx;
  const dz = z - cz;
  const d = isqrt(dx * dx + dz * dz);
  let nx = cx + Math.trunc((dx * R) / d);
  let nz = cz + Math.trunc((dz * R) / d);
  while ((nx - cx) ** 2 + (nz - cz) ** 2 < R * R) {
    nx += dx > 0 ? 1 : -1;
    nz += dz > 0 ? 1 : -1;
  }
  return [[nx, nz], [x < x0 ? x0 - R : x1 + R, z], [x, z < z0 ? z0 - R : z1 + R]];
}

/**
 * The deck against a ball of radius R (Ground and Falling): its edges are round to the ball, so a
 * ball just beyond an edge rests lower, on the edge, as for the ramps and pillars.
 */
function deckSolid(b: Box, R: number): Solid {
  /** How far above the top (below the underside) the ball's centre is when touching at (x, z). */
  const reachBeyond = (x: number, z: number): number | null => {
    const [ox, oz] = outside(x, z, b.x0, b.x1, b.z0, b.z1);
    const o2 = ox * ox + oz * oz;
    return o2 >= R * R ? null : edgeRise(R, o2);
  };
  return {
    inside: (q) => {
      // The true distance from the ball's centre to the box is less than R.
      const [ox, oz] = outside(q.x, q.z, b.x0, b.x1, b.z0, b.z1);
      const oy = q.y < b.y0 ? b.y0 - q.y : q.y > b.y1 ? q.y - b.y1 : 0;
      return ox * ox + oy * oy + oz * oz < R * R;
    },
    top: (x, z) => {
      const e = reachBeyond(x, z);
      return e === null ? null : b.y1 + e;
    },
    bottom: (x, z) => {
      const e = reachBeyond(x, z);
      return e === null ? null : b.y0 - e;
    },
    exits: (q) => rectExits(q.x, q.z, b.x0, b.x1, b.z0, b.z1, R),
    stopOnTop: true,
  };
}

function rampSolid(r: Ramp, R: number, stopOnTop: boolean): Solid {
  return {
    inside: (q) => {
      const t = rampTopUnder(r, q.x, q.z, R);
      return t >= 0 && q.y < t + R;
    },
    top: (x, z) => {
      const t = rampTopUnder(r, x, z, R);
      return t >= 0 ? t + R : null;
    },
    exits: (q) => {
      const out = rectExits(q.x, q.z, r.x0, r.x1, r.z0, r.z1, R);
      // Down the slope, horizontally: the smallest shift that clears the slope at this height.
      const dir = r.rise < 0 ? 1 : -1;
      const clear = (d: number) => {
        const t = rampTop(r, q.x, q.z + dir * d, R);
        return t < 0 || q.y >= t + R;
      };
      let hi = 1;
      while (!clear(hi) && hi < 1 << 26) hi *= 2;
      if (clear(hi)) {
        let lo = 0;
        while (hi - lo > 1) {
          const mid = lo + ((hi - lo) >> 1);
          if (clear(mid)) hi = mid;
          else lo = mid;
        }
        out.push([q.x, q.z + dir * hi]);
      }
      return out;
    },
    stopOnTop,
  };
}

/** The floor and hill: stops a fall; no way out sideways. */
function groundSolid(w: World, R: number): Solid {
  return {
    inside: (q) => q.y < groundHeight(w, q.x, q.z) + R,
    top: (x, z) => groundHeight(w, x, z) + R,
    exits: () => [],
    stopOnTop: true,
  };
}

/** The M2a shapes (Air): the deck as a box grown by R with square edges. */
function m2aDeckSolid(b: Box, R: number): Solid {
  return {
    inside: (q) => q.x > b.x0 - R && q.x < b.x1 + R && q.z > b.z0 - R && q.z < b.z1 + R && q.y > b.y0 - R && q.y < b.y1 + R,
    top: (x, z) => (x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R ? b.y1 + R : null),
    bottom: (x, z) => (x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R ? b.y0 - R : null),
    exits: (q) => [[b.x0 - R, q.z], [b.x1 + R, q.z], [q.x, b.z0 - R], [q.x, b.z1 + R]],
    stopOnTop: true,
  };
}

/**
 * The solids that apply for this kind of tick.
 * - Air: the ramps and the bank are resolved here; the M2a solids are resolved by the unchanged M2a
 *   code first (B2) and only checked here, with the M2a shapes.
 * - Falling: everything; the bank never stops the head (it slides down it).
 * - Ground: only walls. A walkable top no higher than a step above the feet is ground to walk onto,
 *   not a wall (Spec §8.3), as is the ramp underfoot rising by this tick's slope.
 */
function solidsFor(w: World, R: number, kind: Kind, reach: GroundReach | null): { act: Solid[]; check: Solid[] } {
  const ramps = w.ramps.map((r) => ({ r, s: rampSolid(r, R, kind !== "fall" || rampWalkable(r)) }));
  if (kind === "air" || kind === "airAll") {
    const m2a = [...w.pillars, ...w.poles].map((p) => m2aPillarSolid(p, R));
    m2a.push(m2aDeckSolid(w.deck, R), groundSolid(w, R));
    const all = [...m2a, ...ramps.map((x) => x.s)];
    return { act: kind === "air" ? ramps.map((x) => x.s) : all, check: all };
  }
  const walls: Solid[] = [...w.pillars, ...w.poles].map((p) => pillarSolid(p, R));
  walls.push(deckSolid(w.deck, R));
  if (kind === "fall") {
    const all = [...walls, ...ramps.map((x) => x.s), groundSolid(w, R)];
    return { act: all, check: all };
  }
  // Ground: a solid whose top is within a step of the feet is walked onto, not bumped.
  const g = reach as GroundReach;
  const asWall = (s: Solid, isStep: (q: Pos) => boolean): Solid => ({ ...s, inside: (q) => s.inside(q) && !isStep(q) });
  const stepTop = (top: number | null) => top !== null && top - R <= g.feet + g.stepUp;
  const groundWalls = walls.map((s) => asWall(s, (q) => stepTop(s.top ? s.top(q.x, q.z) : null)));
  for (const { r, s } of ramps) {
    if (!rampWalkable(r)) groundWalls.push(s);
    else
      groundWalls.push(
        asWall(s, (q) => {
          const t = rampTopUnder(r, q.x, q.z, R);
          return t - g.feet <= g.stepUp || (r === g.underfoot && t - g.feet <= g.stepUp + g.slopeExtra);
        }),
      );
  }
  return { act: groundWalls, check: groundWalls };
}

/**
 * Resolves this tick's contacts for a head that moved from `prev` to `s` (x, y, z). `turn(outYaw)`
 * turns the heading along a wall that was bumped (outYaw points straight out of it). Returns true
 * when the head touched anything.
 */
export function resolveStrict(s: FlightState, prev: Pos, w: World, R: number, kind: Kind, turn: (outYaw: number) => void, reach: GroundReach | null = null): boolean {
  const { act, check } = solidsFor(w, R, kind, reach);
  let touched = false;
  const pushedBy = new Set<Solid>();

  for (let pass = 0; pass < 4; pass++) {
    let any = false;
    for (const solid of act) {
      if (!solid.inside(s)) continue;
      any = true;
      touched = true;
      // Stop on its top if the head moved down onto it this tick (never further than it moved).
      const top = solid.top ? solid.top(s.x, s.z) : null;
      if (solid.stopOnTop && top !== null && s.y < prev.y && top <= prev.y && top > s.y) {
        s.y = top;
        continue;
      }
      // Stop under its underside if the head moved up into it this tick.
      const bottom = solid.bottom ? solid.bottom(s.x, s.z) : null;
      if (bottom !== null && s.y > prev.y && bottom >= prev.y && bottom < s.y) {
        s.y = bottom;
        continue;
      }
      // Otherwise out sideways, the shortest way that clears it.
      // Never further than this tick's travel plus the head's diameter: a head deep in a long solid
      // (such as the end of a ramp) is not carried across it; it slides or turns instead (below).
      const reachOut = Math.abs(s.speed) + 2 * R;
      let best: [number, number] | null = null;
      let bestD = 0;
      for (const [x, z] of solid.exits(s)) {
        if (solid.inside({ x, y: s.y, z })) continue;
        const d = (x - s.x) * (x - s.x) + (z - s.z) * (z - s.z);
        if (d > reachOut * reachOut) continue;
        if (!best || d < bestD) {
          best = [x, z];
          bestD = d;
        }
      }
      if (best) {
        const out = atan2Q(best[0] - s.x, best[1] - s.z);
        s.x = best[0];
        s.z = best[1];
        if (!pushedBy.has(solid)) turn(out); // each surface turns the heading once per tick, as in M2a
        pushedBy.add(solid);
      }
    }
    if (!any) break;
  }
  // Pushed sideways by two different surfaces (a concave pocket, such as between a pole and the
  // rising slope it stands on): each alone turns the heading along itself, which can point into the
  // other. Look around from where the head was, one tick's travel away in eight directions, and
  // turn the direction of travel (660°/s) toward the clear one nearest to it. The way the head came
  // is always clear, so there always is one.
  const pocket = () => {
    const travel = wrapAngle(s.yaw + (s.speed < 0 ? 32_768 : 0));
    const step = Math.max(Math.abs(s.speed), R >> 1);
    let want = -1;
    let wantDiff = 0;
    for (let k = 0; k < 8; k++) {
      const a = k * 8_192;
      const p = { x: prev.x + mulQ(step, sinQ(a)), y: prev.y, z: prev.z + mulQ(step, cosQ(a)) };
      if (check.some((c) => c.inside(p))) continue;
      const d = Math.abs(signedAngle(a - travel));
      if (want < 0 || d < wantDiff) {
        want = a;
        wantDiff = d;
      }
    }
    if (want < 0) want = wrapAngle(atan2Q(prev.x - s.x, prev.z - s.z)); // straight back
    const diff = signedAngle(want - travel);
    s.yaw = wrapAngle(s.yaw + Math.max(-BOXED_TURN, Math.min(BOXED_TURN, diff)));
  };
  if (pushedBy.size >= 2) pocket();
  if (check.some((c) => c.inside(s))) {
    // Could not resolve sideways: undo this tick's horizontal movement (the old place was clear) and
    // keep only the vertical movement, stopped at any surface it reached.
    touched = true;
    // Slide first: keep the movement along x only, or along z only, if that is clear at the old
    // height (so no surface is entered vertically); otherwise stay where the head was.
    const slides: [number, number][] = [
      [s.x, prev.z],
      [prev.x, s.z],
    ];
    let slid = false;
    let bestD = -1;
    for (const [x, z] of slides) {
      if (x === prev.x && z === prev.z) continue;
      const p = { x, y: prev.y, z };
      if (check.some((c) => c.inside(p))) continue;
      const d = (x - prev.x) ** 2 + (z - prev.z) ** 2;
      if (d > bestD) {
        bestD = d;
        s.x = x;
        s.z = z;
        slid = true;
      }
    }
    if (!slid) {
      // Boxed in (for example between a pole and a rising slope): stay, and turn the direction of
      // travel (660°/s) away from what blocked it, so the dragon is never pinned.
      s.x = prev.x;
      s.z = prev.z;
      pocket();
    }
    for (const c of check) {
      if (!c.inside(s)) continue;
      const top = c.top ? c.top(s.x, s.z) : null;
      if (s.y < prev.y && top !== null && top <= prev.y && top > s.y) s.y = top;
      else {
        const bottom = c.bottom ? c.bottom(s.x, s.z) : null;
        if (bottom !== null && s.y > prev.y && bottom >= prev.y && bottom < s.y) s.y = bottom;
      }
    }
    if (check.some((c) => c.inside(s))) s.y = prev.y;
  }
  return touched;
}

/** World edge (rules 2, Ground and Falling): steer back beyond the soft edge, clamp at the hard edge, as in M2a. */
export function worldEdge(s: FlightState, w: World, turn: (outYaw: number) => void): boolean {
  if (Math.abs(s.x) <= w.edge && Math.abs(s.z) <= w.edge) return false;
  const home = atan2Q(-s.x, -s.z);
  // Steer the direction of travel home: the heading, or its reverse when backing up.
  const back = s.speed < 0 ? 32_768 : 0;
  const diff = signedAngle(home - wrapAngle(s.yaw + back));
  if (diff !== 0) s.yaw = wrapAngle(s.yaw + (diff > 0 ? Math.min(EDGE_STEER, diff) : Math.max(-EDGE_STEER, diff)));
  const cx = Math.max(-w.hardEdge, Math.min(w.hardEdge, s.x));
  const cz = Math.max(-w.hardEdge, Math.min(w.hardEdge, s.z));
  if (cx !== s.x || cz !== s.z) {
    s.x = cx;
    s.z = cz;
    turn(home);
    return true;
  }
  return false;
}

/** Is the head inside any ramp or the bank (the footprint shape)? */
export function inAnyRamp(w: World, R: number, p: Pos): boolean {
  return w.ramps.some((r) => {
    const t = rampTopUnder(r, p.x, p.z, R);
    return t >= 0 && p.y < t + R;
  });
}
