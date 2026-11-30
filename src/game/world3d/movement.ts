/**
 * M2b movement rules: Air, Ground and Falling (rules 2). Pure and deterministic: whole numbers
 * only, fixed 20 ms ticks, no clock, no randomness, no browser APIs.
 *
 * `stepWorld` is the single entry point. Rules 1 runs the M2a engine (`stepFlight`) untouched, so
 * version 1 recordings replay exactly as before. Rules 2 adds landing, ground movement, slopes,
 * falling and take-off (Spec.md §8).
 *
 * Units: millimetres and mm per tick; one tick is 20 ms. 50 mm/tick = 2.5 m/s.
 */
import { NEUTRAL, type InputFrame } from "./controls";
import { atan2Q, clamp, cosQ, idiv, isqrt, mulQ, signedAngle, sinQ, wrapAngle } from "./fixed";
import { DEFLECT, deflect, resolveCollisions } from "./collide";
import { approach, createFlight, FLIGHT, HEAD_RADIUS, hashState, mix, stepFlight, type FlightConfig, type FlightState } from "./flight";
import { highestWalkableTop, lowestWalkableTop, steepFaceAt, surfaceAt, TAN40_Q16 } from "./ground";
import type { World } from "./world";

/** Ground and falling settings (owner-approved 30 Nov; Spec.md §8.2). */
export const GROUND = {
  walk: 100, // 5 m/s: normal walking speed, eased to after landing
  max: 160, // 8 m/s: W / stick fully forward
  boost: 280, // 14 m/s while boost is held
  reverse: -40, // 2 m/s backing up
  turnRate: 437, // angle units per tick at full stick ≈ 120°/s
  accel: FLIGHT.accel, // 15 m/s², the M2a rate
  brake: FLIGHT.brake, // 20 m/s², the M2a rate
  stepUp: 300, // steps up to 0.3 m are climbed (like a short 40° ramp)
  stepDown: 500, // drops up to 0.5 m are followed without leaving the ground
  landMaxSpeed: 300, // 15 m/s: slower contacts land; faster ones bump and slide unless Down is held
} as const;

export const FALL = {
  gravity: 4, // mm/tick²: 10 m/s² × (20 ms)²
  terminal: -600, // mm/tick: 30 m/s down
} as const;

export const MODE = { air: 0, ground: 1, falling: 2 } as const;

/** Creates a flight at the world's start, hashed for the given rules. */
export function createWorldFlight(world: World, rules: 1 | 2): FlightState {
  const s = createFlight(world);
  if (rules === 2) s.hash = hashV2(s);
  return s;
}

/** Rules 2 hash: the M2a fields plus the mode and settling flag. */
function hashV2(s: FlightState): number {
  return mix(mix(hashState(s), s.mode), s.settle);
}

/** Advances one 20 ms tick, in place, with the rules in `cfg` (default: M2a rules 1). */
export function stepWorld(s: FlightState, input: InputFrame, cfg: FlightConfig): void {
  if ((cfg.rules ?? 1) === 1) {
    stepFlight(s, input, cfg);
    return;
  }
  const i = input ?? NEUTRAL;
  const r = HEAD_RADIUS[cfg.size];
  const w = cfg.world;

  // Take-off: Up on the ground or while falling switches to Air on this very tick.
  if (s.mode !== MODE.air && i.up) {
    s.mode = MODE.air;
    s.settle = 0;
  }

  if (s.mode === MODE.air) air(s, i, w, r);
  else if (s.mode === MODE.ground) ground(s, i, w, r);
  else falling(s, i, w, r);

  let pitch = atan2Q(s.vy, Math.abs(s.speed) + 60);
  if (pitch >= 32_768) pitch -= 65_536;
  s.pitch = clamp(pitch, -FLIGHT.pitchMax, FLIGHT.pitchMax);

  s.tick++;
  s.hash = hashV2(s);
}

/**
 * Collisions for rules 2. When backing up, the head's movement points opposite its heading, so the
 * heading is flipped while resolving contacts: walls and the world edge then turn the direction of
 * travel along the wall (or toward home), exactly as when moving forwards, and the dragon is never
 * pinned while reversing. The M2a rules (rules 1) are untouched.
 */
function collide(s: FlightState, w: World, r: number, steepWalls = false): boolean {
  const back = s.speed < 0;
  if (back) s.yaw = wrapAngle(s.yaw + 32_768);
  const x0 = s.x;
  const z0 = s.z;
  const hits = { n: 0 };
  const touched = resolveCollisions(s, w, r, steepWalls, true, hits);
  // A second pass settles concave pockets (for example under the deck's front, behind a ramp), where
  // one surface's push-out moves the head into another.
  if (touched) resolveCollisions(s, w, r, steepWalls, true, hits);
  const px = s.x - x0;
  const pz = s.z - z0;
  // The world edge has its own steering toward home (in resolveCollisions); don't fight it.
  const atEdge = Math.abs(s.x) >= w.hardEdge || Math.abs(s.z) >= w.hardEdge;
  if (atEdge || (px === 0 && pz === 0)) {
    // nothing more
  } else if (hits.n >= 2) {
    // Two or more surfaces pushed the head (a concave corner, for example a ramp's side and the
    // deck's front): turn out of it quickly (330°/s), faster than any steering, so it is never wedged.
    turnAway(s, atan2Q(px, pz), CORNER_TURN);
  } else if (s.mode !== MODE.air) {
    // On the ground, add to the collision's own deflection (DEFLECT) up to the ground wall turn. In
    // the air the collision's deflection alone applies, exactly as in M2a.
    turnAway(s, atan2Q(px, pz), WALL_TURN - DEFLECT);
  }
  if (back) s.yaw = wrapAngle(s.yaw + 32_768);
  return touched;
}

/** Turns the heading along a wall whose outward direction is `outYaw` (handles backing up). */
const CORNER_TURN = 1_200;
/** Ground wall turn: 600 units per tick (≈ 165°/s), just faster than steering (120°/s). */
const WALL_TURN = 600;

/** Like deflect(), with a chosen turn rate: turns the heading toward the wall's tangent. */
function turnAway(s: FlightState, outYaw: number, rate: number): void {
  const diff = signedAngle(s.yaw - outYaw);
  if (diff > 16_384 || diff < -16_384) {
    const dir = diff >= 0 ? 1 : -1;
    s.yaw = wrapAngle(s.yaw - dir * Math.min(rate, Math.abs(diff) - 16_384));
  }
}

function turnFrom(s: FlightState, outYaw: number): void {
  if (s.speed >= 0) wallTurn(s, outYaw);
  else {
    s.yaw = wrapAngle(s.yaw + 32_768);
    wallTurn(s, outYaw);
    s.yaw = wrapAngle(s.yaw + 32_768);
  }
}

/**
 * Turns the heading along a wall. In the air this is the M2a deflection (unchanged). On the ground
 * a wall turns the dragon along it at ≈ 165°/s, faster than steering (120°/s) can turn it back in, so
 * holding a turn into a wall slides along it instead of creeping.
 */
function wallTurn(s: FlightState, outYaw: number): void {
  if (s.mode === MODE.air) deflect(s, outYaw);
  else turnAway(s, outYaw, WALL_TURN);
}

/** M2a flight, then landing when the contact qualifies. */
function air(s: FlightState, i: InputFrame, w: World, r: number): void {
  const top = i.boost ? FLIGHT.boostMax : FLIGHT.max;
  if (i.boost && i.throttle <= 0) {
    s.speed = approach(s.speed, top, FLIGHT.accel);
  } else if (i.throttle > 0) {
    const target = FLIGHT.cruise + Math.trunc(((top - FLIGHT.cruise) * i.throttle) / 8);
    s.speed = approach(s.speed, target, s.speed < target ? FLIGHT.accel : FLIGHT.brake);
  } else if (i.throttle < 0) {
    s.speed = approach(s.speed, Math.trunc((FLIGHT.reverse * -i.throttle) / 8), FLIGHT.brake);
  }
  s.yaw = wrapAngle(s.yaw - Math.trunc((FLIGHT.turnRate * i.turn) / 8));
  const climb = (i.up ? 1 : 0) - (i.down ? 1 : 0);
  if (climb !== 0) s.vy = approach(s.vy, climb * FLIGHT.climb, FLIGHT.climbAccel);
  else s.vy = approach(s.vy, 0, FLIGHT.levelRate);
  s.bank = approach(s.bank, 0 - Math.trunc((FLIGHT.bankMax * i.turn) / 8), FLIGHT.bankRate);

  s.x += mulQ(s.speed, sinQ(s.yaw));
  s.z += mulQ(s.speed, cosQ(s.yaw));
  s.y += s.vy;
  if (collide(s, w, r)) s.contacts++;

  // Landing: touching a surface while level or descending, not climbing, and slow enough (or Down held).
  if (i.up || s.vy > 0) return;
  if (Math.abs(s.speed) > GROUND.landMaxSpeed && !i.down) return;
  const sup = surfaceAt(w, s.x, s.z, s.y, r);
  if (s.y - r > sup.top + 1) return;
  s.y = sup.top + r;
  if (sup.walkable) {
    s.mode = MODE.ground;
    s.vy = 0;
    // Faster landings ease down to the normal walking speed; a slow or hovering landing keeps its
    // speed (releasing the stick holds speed), so landing gently never starts the dragon walking.
    s.settle = s.speed > GROUND.walk ? 1 : 0;
  } else {
    s.mode = MODE.falling; // a too-steep face: slide down it under gravity
    if (s.vy > 0) s.vy = 0;
  }
}

function groundSpeed(s: FlightState, i: InputFrame): void {
  const toward = (target: number) => {
    s.speed = approach(s.speed, target, s.speed < target ? GROUND.accel : GROUND.brake);
  };
  if (i.boost) {
    s.settle = 0;
    toward(GROUND.boost);
  } else if (i.throttle > 0) {
    s.settle = 0;
    toward(GROUND.walk + Math.trunc(((GROUND.max - GROUND.walk) * i.throttle) / 8));
  } else if (i.throttle < 0) {
    s.settle = 0;
    toward(Math.trunc((GROUND.reverse * -i.throttle) / 8));
  } else if (s.settle) {
    toward(GROUND.walk); // after a landing faster than 5 m/s: ease down to normal walking speed
    if (s.speed === GROUND.walk) s.settle = 0;
  } else if (s.speed > GROUND.max) {
    toward(GROUND.max); // after boost or a fast landing: back to the ground maximum
  }
  // Otherwise: releasing the stick holds the current speed.
}

/** The heading pointing down a ramp's slope (away from its high end). */
function downhillYaw(rise: -1 | 1): number {
  return rise < 0 ? 0 : 32_768;
}

function ground(s: FlightState, i: InputFrame, w: World, r: number): void {
  groundSpeed(s, i);
  s.yaw = wrapAngle(s.yaw - Math.trunc((GROUND.turnRate * i.turn) / 8));
  s.bank = approach(s.bank, 0, FLIGHT.bankRate);

  const x0 = s.x;
  const z0 = s.z;
  const y0 = s.y;
  const feet = s.y - r;
  let nx = s.x + mulQ(s.speed, sinQ(s.yaw));
  let nz = s.z + mulQ(s.speed, cosQ(s.yaw));
  // Rule B4 (c): the head rises or falls by at most (distance moved) × tan 40° per tick.
  const slopeLimit = mulQ(Math.abs(s.speed), TAN40_Q16) + 1; // +1 mm for whole-number rounding
  // Ground ahead: any surface up to a step (0.3 m) above the feet. Only the ramp already underfoot may
  // rise further this tick, by what the movement climbs along it (a slope, not a step).
  const reachUp = feet + GROUND.stepUp;
  const underfoot = surfaceAt(w, s.x, s.z, reachUp, r, true).ramp;
  // A too-steep face (taller than a step or not) under the footprint ahead acts as a wall. A face
  // already under the footprint now only blocks a move that would climb it further.
  const hereFace = steepFaceAt(w, s.x, s.z, r);
  const faceLimit = Math.max(feet + 1, hereFace ? hereFace.top : feet);
  const climbsFace = (fx: number, fz: number) => {
    const f = steepFaceAt(w, fx, fz, r);
    return f !== null && f.top > faceLimit ? f : null;
  };
  const face = climbsFace(nx, nz);
  if (face && face.ramp) {
    // Keep only the movement along the face (slide) and turn the heading along it.
    const rp = face.ramp;
    s.contacts++;
    // Which side of the bank the head is on: its sides and high end are vertical walls, its low end
    // is the slope itself. Cancel the part of the move toward the bank and turn along that face.
    const ox = s.x < rp.x0 ? -1 : s.x > rp.x1 ? 1 : 0;
    const oz = s.z < rp.z0 ? -1 : s.z > rp.z1 ? 1 : 0;
    if (ox !== 0 && (nx - s.x) * ox < 0) nx = s.x;
    if (oz !== 0 && (nz - s.z) * oz < 0) nz = s.z;
    if (ox === 0 && oz === 0 && (rp.rise < 0 ? nz < s.z : nz > s.z)) nz = s.z; // on the slope's toe: no uphill
    turnFrom(s, ox === 0 && oz === 0 ? downhillYaw(rp.rise) : atan2Q(ox, oz));
    if (climbsFace(nx, nz)) {
      s.vy = 0;
      return; // moving straight into the face: stay put this tick
    }
  }
  let sup = surfaceAt(w, nx, nz, reachUp, r, true);
  if (underfoot) {
    const along = surfaceAt(w, nx, nz, reachUp + slopeLimit, r, true);
    if (along.ramp === underfoot && along.top > sup.top) sup = along;
  }

  s.x = nx;
  s.z = nz;
  const target = sup.top + r;
  if (target >= s.y) {
    s.y = Math.min(target, s.y + slopeLimit);
  } else if (s.y - target <= slopeLimit) {
    s.y = target; // downhill on a walkable slope
  } else if (s.y - target <= GROUND.stepDown) {
    // A small drop: follow it under gravity without leaving the ground (rule B4 d).
    s.vy = Math.max(Math.min(s.vy, 0) - FALL.gravity, FALL.terminal);
    s.y = Math.max(s.y + s.vy, target);
  } else {
    // The ground falls away: start falling with the last ground vertical speed (rule B4 d).
    s.mode = MODE.falling;
    s.settle = 0;
    s.vy = Math.max(s.vy - FALL.gravity, FALL.terminal);
    s.y += s.vy;
  }

  if (collide(s, w, r, s.mode === MODE.ground)) s.contacts++;
  if (s.mode !== MODE.ground) return;
  // Rule B4 (c) with the distance actually moved (collisions may have shortened the move); stay on
  // the walkable ground beneath the head within that limit.
  const dx = s.x - x0;
  const dz = s.z - z0;
  const maxRise = mulQ(isqrt(dx * dx + dz * dz), TAN40_Q16) + 1; // +1 mm for whole-number rounding
  const under = surfaceAt(w, s.x, s.z, s.y - r + GROUND.stepUp + maxRise, r, true);
  if (under.top + r > s.y) s.y = under.top + r;
  if (s.y - y0 > maxRise) s.y = y0 + maxRise;
  s.vy = s.y - y0;
}

function falling(s: FlightState, i: InputFrame, w: World, r: number): void {
  s.yaw = wrapAngle(s.yaw - Math.trunc((FLIGHT.turnRate * i.turn) / 8));
  s.bank = approach(s.bank, 0, FLIGHT.bankRate);
  s.vy = Math.max(s.vy - FALL.gravity, FALL.terminal);
  s.x += mulQ(s.speed, sinQ(s.yaw));
  s.z += mulQ(s.speed, cosQ(s.yaw));

  // On a too-steep face: slide down it. Each millimetre of drop moves run/rise down the slope, and
  // the face does not stop the fall (gravity keeps building), so the slide always reaches the bottom.
  const face = surfaceAt(w, s.x, s.z, s.y, r);
  // In contact if this tick's fall reaches the face.
  const sliding = face.ramp !== null && !face.walkable && s.y + s.vy - r <= face.top;
  if (sliding && face.ramp) {
    const rp = face.ramp;
    const run = Math.trunc((-s.vy * (rp.z1 - rp.z0)) / rp.h);
    s.z += rp.rise < 0 ? run : -run;
  }
  s.y += s.vy;
  const vy = s.vy;

  if (collide(s, w, r)) s.contacts++;
  if (sliding) s.vy = vy;

  // Landing: any contact with a surface beneath. Walkable lands; a steep face keeps sliding.
  const sup = surfaceAt(w, s.x, s.z, s.y, r);
  if (s.y - r > sup.top + 1) return;
  s.y = sup.top + r;
  if (sup.walkable) {
    s.mode = MODE.ground;
    s.vy = 0;
    s.settle = s.speed > GROUND.walk ? 1 : 0;
  } else if (s.vy > 0) {
    s.vy = 0;
  }
}

/**
 * The longest possible fall in ticks (B8), derived from the world and the approved constants:
 * the highest minus the lowest walkable top (H), the largest upward ground speed when walking off
 * an uphill slope (u = top ground speed × tan 40°), gravity and terminal speed, plus 50 ticks (1 s)
 * for sliding down a steep face and 2 ticks for whole-tick rounding.
 */
export function maxFallTicks(w: World): number {
  const g = FALL.gravity;
  const v = -FALL.terminal;
  const u = mulQ(GROUND.boost, TAN40_Q16);
  const H = highestWalkableTop(w) - lowestWalkableTop(w);
  const tUp = idiv(u + g - 1, g); // ticks to stop rising (rounded up)
  const D = H + idiv(u * u, 2 * g) + 1; // total drop, rounded up
  const dTerminal = idiv(v * v, 2 * g); // drop needed to reach terminal speed
  let tDown: number;
  if (D <= dTerminal) {
    // From rest: t = √(2D / g), rounded up.
    const n = idiv(2 * D + g - 1, g);
    tDown = isqrt(n);
    if (tDown * tDown < n) tDown++;
  } else {
    tDown = idiv(v, g) + idiv(D - dTerminal + v - 1, v);
  }
  return tUp + tDown + 50 + 2;
}
