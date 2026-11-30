/**
 * Sandbox collision for the dragon's head (a sphere of `radius` mm). Bump and slide, never stuck:
 * the head is pushed out of any solid along the shortest way, and when it is heading into a wall
 * its heading is turned toward the wall's direction so it slides along instead of stopping.
 * Integers only.
 */
import { atan2Q, idiv, isqrt, signedAngle, wrapAngle } from "./fixed";
import type { FlightState } from "./flight";
import { rampWalkable } from "./ground";
import { groundHeight, rampHeight, type Box, type Pillar, type Ramp, type World } from "./world";

/**
 * How fast the heading turns toward the wall's surface when pushing into it (angle units per tick
 * ≈ 110°/s). Faster than the fastest player turn (328), so the dragon always slides along a wall,
 * even while steering into it, instead of being pinned against it.
 */
export const DEFLECT = 400;
/** How fast the heading turns back toward the centre beyond the soft edge (≈ 110°/s, faster than any player turn). */
const EDGE_STEER = 400;

/**
 * Turns the heading toward the wall's tangent if it points into the wall. `outYaw` is the heading
 * pointing straight out of the wall.
 */
export function deflect(s: FlightState, outYaw: number): void {
  const diff = signedAngle(s.yaw - outYaw); // 0 = flying straight out, ±32,768 = straight in
  if (diff > 16_384 || diff < -16_384) {
    // Reduce |diff| toward 90° (along the wall), without passing it.
    const dir = diff >= 0 ? 1 : -1;
    const room = Math.abs(diff) - 16_384;
    s.yaw = wrapAngle(s.yaw - dir * Math.min(DEFLECT, room));
  }
}

/**
 * Rules 2: the deck as a solid box against a round head. Beside a face the head is pushed straight out
 * of it (as in box()); past an edge or corner it is pushed out from the nearest point, so a head
 * stepping up near the corner is not shoved sideways by the square corner of the expanded box.
 */
function roundBox(s: FlightState, b: Box, radius: number): boolean {
  const cx = Math.max(b.x0, Math.min(b.x1, s.x));
  const cy = Math.max(b.y0, Math.min(b.y1, s.y));
  const cz = Math.max(b.z0, Math.min(b.z1, s.z));
  const dx = s.x - cx;
  const dy = s.y - cy;
  const dz = s.z - cz;
  const outside = (dx !== 0 ? 1 : 0) + (dy !== 0 ? 1 : 0) + (dz !== 0 ? 1 : 0);
  // Inside the box, or beside a single face: the face push-out is exact.
  if (outside <= 1) return box(s, b, radius);
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= radius * radius) return false;
  const d = isqrt(d2);
  // Push out along the line from the nearest point, rounding away from it so the head ends clear.
  const out = (v: number) => (v === 0 ? 0 : v > 0 ? Math.trunc((v * radius + d - 1) / d) : -Math.trunc((-v * radius + d - 1) / d));
  s.x = cx + out(dx);
  s.y = cy + out(dy);
  s.z = cz + out(dz);
  if (dy > 0 && s.vy < 0) s.vy = 0;
  if (dy < 0 && s.vy > 0) s.vy = 0;
  if (dx !== 0 || dz !== 0) deflect(s, atan2Q(dx, dz));
  return true;
}

function pillar(s: FlightState, p: Pillar, radius: number): boolean {
  const rr = p.r + radius;
  const dx = s.x - p.x;
  const dz = s.z - p.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= rr * rr || s.y >= p.h + radius) return false;
  const d = isqrt(d2);
  const fromTop = p.h + radius - s.y;
  if (fromTop < rr - d) {
    // Landing on the top is the shorter way out.
    s.y = p.h + radius;
    if (s.vy < 0) s.vy = 0;
    return true;
  }
  if (d === 0) {
    s.x = p.x + rr;
  } else {
    s.x = p.x + idiv(dx * rr, d);
    s.z = p.z + idiv(dz * rr, d);
    // Rounding toward zero can leave the head a hair inside; step out by one millimetre if so.
    const ex = s.x - p.x;
    const ez = s.z - p.z;
    if (ex * ex + ez * ez < rr * rr) {
      s.x += ex > 0 ? 1 : ex < 0 ? -1 : 0;
      s.z += ez > 0 ? 1 : ez < 0 ? -1 : 0;
    }
  }
  deflect(s, atan2Q(dx, dz));
  return true;
}

function box(s: FlightState, b: Box, radius: number): boolean {
  const x0 = b.x0 - radius;
  const x1 = b.x1 + radius;
  const z0 = b.z0 - radius;
  const z1 = b.z1 + radius;
  const y0 = b.y0 - radius;
  const y1 = b.y1 + radius;
  if (s.x <= x0 || s.x >= x1 || s.z <= z0 || s.z >= z1 || s.y <= y0 || s.y >= y1) return false;
  // Push out along the axis with the smallest overlap.
  const pen = [s.x - x0, x1 - s.x, s.z - z0, z1 - s.z, s.y - y0, y1 - s.y];
  let k = 0;
  for (let i = 1; i < 6; i++) if (pen[i] < pen[k]) k = i;
  switch (k) {
    case 0:
      s.x = x0;
      deflect(s, 49_152); // out toward −x
      break;
    case 1:
      s.x = x1;
      deflect(s, 16_384); // out toward +x
      break;
    case 2:
      s.z = z0;
      deflect(s, 32_768); // out toward −z
      break;
    case 3:
      s.z = z1;
      deflect(s, 0); // out toward +z
      break;
    case 4:
      s.y = y0; // under the deck
      if (s.vy > 0) s.vy = 0;
      break;
    default:
      s.y = y1; // on top of the deck
      if (s.vy < 0) s.vy = 0;
  }
  return true;
}

/**
 * A ramp or bank as a solid wedge (sandbox v2). The head is pushed out the shortest way: up onto
 * the sloping top, or out through a side or the high end.
 */
function ramp(s: FlightState, r: Ramp, radius: number, steepWalls: boolean): boolean {
  const x0 = r.x0 - radius;
  const x1 = r.x1 + radius;
  const z0 = r.z0 - radius;
  const z1 = r.z1 + radius;
  if (s.x <= x0 || s.x >= x1 || s.z <= z0 || s.z >= z1) return false;
  const top = rampHeight(r, s.z) + radius;
  if (s.y >= top) return false;
  // Walking on the ground, a too-steep face is a wall: never pushed up onto it.
  const pen = [s.x - x0, x1 - s.x, s.z - z0, z1 - s.z, steepWalls && !rampWalkable(r) ? Number.MAX_SAFE_INTEGER : top - s.y];
  let k = 0;
  for (let i = 1; i < 5; i++) if (pen[i] < pen[k]) k = i;
  switch (k) {
    case 0:
      s.x = x0;
      deflect(s, 49_152);
      break;
    case 1:
      s.x = x1;
      deflect(s, 16_384);
      break;
    case 2:
      s.z = z0;
      deflect(s, 32_768);
      break;
    case 3:
      s.z = z1;
      deflect(s, 0);
      break;
    default:
      s.y = top; // onto the sloping top
      if (s.vy < 0) s.vy = 0;
  }
  return true;
}

/** Resolves all contacts for this tick. Returns true when the dragon touched anything solid. */
export function resolveCollisions(
  s: FlightState,
  w: World,
  radius: number,
  steepWalls = false,
  rounded = false,
  hits?: { n: number },
): boolean {
  let touched = false;
  // Counts the separate surfaces touched (rules 2 use it to recognise a concave corner).
  const hit = (t: boolean) => {
    if (t) {
      touched = true;
      if (hits) hits.n++;
    }
  };

  for (const p of w.pillars) hit(pillar(s, p, radius));
  for (const p of w.poles) hit(pillar(s, p, radius));
  hit(rounded ? roundBox(s, w.deck, radius) : box(s, w.deck, radius));
  for (const r of w.ramps) hit(ramp(s, r, radius, steepWalls));

  // Ground (floor and hill) last, so nothing above can push the head into it.
  const ground = groundHeight(w, s.x, s.z) + radius;
  if (s.y < ground) {
    s.y = ground;
    if (s.vy < 0) s.vy = 0;
    touched = true;
  }
  if (s.y > w.ceiling) {
    s.y = w.ceiling;
    if (s.vy > 0) s.vy = 0;
  }

  // World edge: steer back beyond the soft edge, clamp at the hard edge.
  if (Math.abs(s.x) > w.edge || Math.abs(s.z) > w.edge) {
    const home = atan2Q(-s.x, -s.z);
    const diff = signedAngle(home - s.yaw);
    if (diff !== 0) s.yaw = wrapAngle(s.yaw + (diff > 0 ? Math.min(EDGE_STEER, diff) : Math.max(-EDGE_STEER, diff)));
    // The hard edge acts like a wall: clamp, and slide along it. Correcting toward home (rather
    // than each wall separately) keeps corners from pinning the dragon between two walls.
    const cx = Math.max(-w.hardEdge, Math.min(w.hardEdge, s.x));
    const cz = Math.max(-w.hardEdge, Math.min(w.hardEdge, s.z));
    if (cx !== s.x || cz !== s.z) {
      s.x = cx;
      s.z = cz;
      deflect(s, home);
    }
  }
  return touched;
}
