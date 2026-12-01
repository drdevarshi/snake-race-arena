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
import { deflect, resolveCollisions } from "./collide";
import { approach, createFlight, FLIGHT, HEAD_RADIUS, hashState, mix, stepFlight, type FlightConfig, type FlightState } from "./flight";
import { highestWalkableTop, lowestWalkableTop, steepFaceAt, surfaceAt, TAN40_Q16 } from "./ground";
import { groundHeight, type Ramp, type World } from "./world";
import { inAnyRamp, resolveStrict, worldEdge } from "./strict";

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

/** Turn rates along a wall on the ground: ≈ 165°/s, faster than steering (120°/s). */
const WALL_TURN = 600;

/** Like deflect(), with a chosen turn rate: turns the heading toward the wall's tangent. */
function turnAway(s: FlightState, outYaw: number, rate: number): void {
  const diff = signedAngle(s.yaw - outYaw);
  if (diff > 16_384 || diff < -16_384) {
    const dir = diff >= 0 ? 1 : -1;
    s.yaw = wrapAngle(s.yaw - dir * Math.min(rate, Math.abs(diff) - 16_384));
  }
}

/**
 * Turns the direction of travel along a wall whose outward direction is `outYaw`: the heading when
 * moving forwards, the reverse of it when backing up (so backing into a wall slides along it too).
 */
function wallTurner(s: FlightState, rate: number | null): (outYaw: number) => void {
  return (outYaw) => {
    const back = s.speed < 0;
    if (back) s.yaw = wrapAngle(s.yaw + 32_768);
    if (rate === null) deflect(s, outYaw);
    else turnAway(s, outYaw, rate);
    if (back) s.yaw = wrapAngle(s.yaw + 32_768);
  };
}

/** The same world without the ramps: what the M2a engine sees (B2). */
const withoutRamps = new WeakMap<World, World>();
function m2aWorld(w: World): World {
  let m = withoutRamps.get(w);
  if (!m) {
    m = { ...w, ramps: [] };
    withoutRamps.set(w, m);
  }
  return m;
}

/**
 * Air: exactly the M2a flight and M2a collisions (B2). The ramps and the bank, which M2a does not
 * have, are then resolved by the rules 2 contacts (B4 a). Then landing, when the contact qualifies.
 */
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

  const prev = { x: s.x, y: s.y, z: s.z };
  const vy = s.vy;
  s.x += mulQ(s.speed, sinQ(s.yaw));
  s.z += mulQ(s.speed, cosQ(s.yaw));
  s.y += s.vy;
  const moved = { x: s.x, y: s.y, z: s.z, yaw: s.yaw };
  // M2a's collisions, unchanged, with one listed version 2 change (Spec §8.6): M2a turns only a
  // forward heading along a wall (and toward home beyond the soft edge), so backing into one pinned
  // the dragon. Backing up, the same code runs on the reversed heading, so the direction of travel
  // turns along the wall (or toward home). Positions are
  // exactly M2a's; only the heading differs, and only on those ticks.
  const back = s.speed < 0;
  if (back) s.yaw = wrapAngle(s.yaw + 32_768);
  let touched = resolveCollisions(s, m2aWorld(w), r);
  if (back) s.yaw = wrapAngle(s.yaw + 32_768);
  if (inAnyRamp(w, r, moved) || inAnyRamp(w, r, s)) {
    // A ramp or the bank (which M2a does not have) is involved: resolve this tick's contacts with the
    // rules 2 contacts, M2a's shapes for M2a's solids (B4 a).
    s.x = moved.x;
    s.y = moved.y;
    s.z = moved.z;
    s.yaw = moved.yaw;
    s.vy = vy;
    touched = resolveStrict(s, prev, w, r, "airAll", wallTurner(s, null));
    if (worldEdge(s, w, wallTurner(s, null))) touched = true;
    if (s.y > w.ceiling) s.y = w.ceiling;
    if (s.y !== prev.y + vy) s.vy = 0; // stopped by a surface
  }
  if (touched) s.contacts++;

  // Landing: resting exactly on a surface, not climbing, slow enough (or Down held), and only when
  // this tick's height change came from its own vertical speed (B4 a, e).
  if (i.up || vy > 0) return;
  if (Math.abs(s.speed) > GROUND.landMaxSpeed && !i.down) return;
  const dy = s.y - prev.y;
  if (dy < vy || dy > 0) return;
  const sup = surfaceAt(w, s.x, s.z, s.y, r);
  if (s.y !== sup.top + r) return;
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

/**
 * Moves `v` toward `target`: speeding up (away from 0) by at most `accel`, slowing down (toward 0) by
 * at most `brake`, never past the target (B4 g). Crossing zero, the slowing part ends at 0 this tick.
 */
export function towardSpeed(v: number, target: number, accel: number, brake: number): number {
  if (v === target) return v;
  if (v > 0 && target < v) return Math.max(v - brake, Math.max(target, 0));
  if (v < 0 && target > v) return Math.min(v + brake, Math.min(target, 0));
  // Speeding up (from 0, or further from 0 in the same direction).
  return target > v ? Math.min(v + accel, target) : Math.max(v - accel, target);
}

function groundSpeed(s: FlightState, i: InputFrame): void {
  const toward = (target: number) => {
    s.speed = towardSpeed(s.speed, target, GROUND.accel, GROUND.brake);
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
  const vy0 = s.vy;
  const feet = s.y - r;
  let nx = s.x + mulQ(s.speed, sinQ(s.yaw));
  let nz = s.z + mulQ(s.speed, cosQ(s.yaw));
  const turn = wallTurner(s, WALL_TURN);
  let touched = false;

  // A too-steep face (taller than a step or not) under the footprint ahead acts as a wall. A face
  // already under the footprint now only blocks a move that would climb it further.
  const hereFace = steepFaceAt(w, s.x, s.z, r);
  const faceLimit = Math.max(feet + 1, hereFace ? hereFace.top : feet);
  const climbsFace = (fx: number, fz: number) => {
    const f = steepFaceAt(w, fx, fz, r);
    return f !== null && f.top > faceLimit ? f : null;
  };
  const face = climbsFace(nx, nz);
  // In front of the slope itself (within its width, on its low side): the slope is a wall that the
  // head may not climb, so cancel the uphill part of the move and turn along it. Its vertical sides
  // and high end are ordinary walls, resolved below.
  const facingSlope = (rp: Ramp) => s.x >= rp.x0 && s.x <= rp.x1 && (rp.rise < 0 ? s.z >= rp.z0 : s.z <= rp.z1);
  if (face && face.ramp && facingSlope(face.ramp)) {
    const rp = face.ramp;
    touched = true;
    if (rp.rise < 0 ? nz < s.z : nz > s.z) nz = s.z; // no uphill
    turn(downhillYaw(rp.rise));
    if (climbsFace(nx, nz)) {
      nx = s.x;
      nz = s.z;
    }
  }

  // Walls first, at the current height: pillar sides, poles, the deck's edges and underside, ramp
  // sides taller than a step and the bank. Bumping them only moves the head sideways (B4 a).
  const underfoot = surfaceAt(w, s.x, s.z, feet + GROUND.stepUp, r, true).ramp;
  const slopeExtra = mulQ(Math.abs(s.speed), TAN40_Q16);
  s.x = nx;
  s.z = nz;
  if (resolveStrict(s, { x: x0, y: y0, z: z0 }, w, r, "ground", turn, { feet, stepUp: GROUND.stepUp, underfoot, slopeExtra })) touched = true;
  if (worldEdge(s, w, turn)) touched = true;

  // Then the ground under the head where it now is. Rule B4 (c): it rises or falls by at most the
  // distance actually moved × tan 40° (steps up to 0.3 m are climbed the same way).
  const dx = s.x - x0;
  const dz = s.z - z0;
  const maxRise = mulQ(isqrt(dx * dx + dz * dz), TAN40_Q16);
  let sup = surfaceAt(w, s.x, s.z, feet + GROUND.stepUp, r, true);
  if (underfoot) {
    const along = surfaceAt(w, s.x, s.z, feet + GROUND.stepUp + slopeExtra, r, true);
    if (along.ramp === underfoot && along.top > sup.top) sup = along;
  }
  const target = sup.top + r;
  if (target >= y0) {
    s.y = Math.min(target, y0 + maxRise);
    // Never below the floor or hill (a whole-number rounding of the slope): then don't move.
    if (s.y < groundHeight(w, s.x, s.z) + r) {
      s.x = x0;
      s.z = z0;
      s.y = y0;
    }
  } else if (y0 - target <= maxRise) {
    s.y = target; // down a walkable slope
  } else if (y0 - target <= GROUND.stepDown && vy0 <= 0) {
    // A small drop: follow it under gravity without leaving the ground (rule B4 d). (Leaving the
    // ground while still moving up, for example off a ramp's edge, is a fall: see below.)
    s.y = Math.max(y0 + Math.max(vy0 - FALL.gravity, FALL.terminal), target);
  } else {
    // The ground falls away: start falling from the last ground vertical speed (rule B4 d).
    s.mode = MODE.falling;
    s.settle = 0;
    s.vy = Math.max(vy0 - FALL.gravity, FALL.terminal);
    const before = { x: s.x, y: s.y, z: s.z };
    s.y += s.vy;
    if (resolveStrict(s, before, w, r, "fall", wallTurner(s, null))) touched = true;
    if (touched) s.contacts++;
    landIfResting(s, w, r);
    // Landed on the very tick it started to fall: a small drop after all, so on the ground the
    // vertical speed is the height change (B4 a).
    if ((s.mode as number) === MODE.ground) s.vy = s.y - y0;
    return;
  }
  s.vy = s.y - y0; // on the ground, vertical speed is the surface's rate (B4 a)
  if (touched) s.contacts++;
}

/** Lands (Ground) when the head rests exactly on walkable ground (B4 e). */
function landIfResting(s: FlightState, w: World, r: number): void {
  const sup = surfaceAt(w, s.x, s.z, s.y, r, true);
  if (s.y !== sup.top + r) return;
  s.mode = MODE.ground;
  s.vy = 0;
  s.settle = s.speed > GROUND.walk ? 1 : 0;
}

function falling(s: FlightState, i: InputFrame, w: World, r: number): void {
  s.yaw = wrapAngle(s.yaw - Math.trunc((FLIGHT.turnRate * i.turn) / 8));
  s.bank = approach(s.bank, 0, FLIGHT.bankRate);
  s.vy = Math.max(s.vy - FALL.gravity, FALL.terminal);
  const prev = { x: s.x, y: s.y, z: s.z };
  s.x += mulQ(s.speed, sinQ(s.yaw));
  s.z += mulQ(s.speed, cosQ(s.yaw));
  s.y += s.vy;
  // Walls bump sideways; walkable tops stop the fall; a too-steep face never stops it: the head
  // slides down it horizontally while gravity keeps building, so the slide always reaches the bottom.
  const turn = wallTurner(s, null);
  let touched = resolveStrict(s, prev, w, r, "fall", turn);
  if (worldEdge(s, w, turn)) touched = true;
  if (touched) s.contacts++;
  landIfResting(s, w, r);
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
