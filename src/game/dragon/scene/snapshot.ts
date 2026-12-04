/**
 * Render snapshot (K1): a read-only, float-valued view of the engine's authoritative state.
 *
 * Data flows one way. The engine's integer `prev` and `cur` states go in; an interpolated
 * snapshot in render units comes out. Nothing here writes to engine state, and a snapshot never
 * holds a reference to it, so visual code reading a snapshot cannot reach the engine.
 *
 * Units in (engine, see Spec.md §6): millimetres, angles in 1/65,536 of a turn, speed in
 * millimetres per tick. Units out: metres, radians, metres per second.
 *
 * Angles are continuous, not wrapped: an interpolated angle may lie outside [0, 2π), and where the
 * shortest path crosses the wrap it equals the engine angle modulo a full turn. Feed angles to
 * sin/cos, or normalise them, before comparing.
 *
 * Only `TICK_MS` is imported from the engine (import rules: boundary.test.ts).
 */
import { TICK_MS } from "../../world3d/flight";

/**
 * What the visual layer needs from one engine state. A structural subset of the engine's
 * `FlightState`, so extra engine fields are ignored. If the engine renames or removes one of
 * these fields, the type check in `nonInterference.test.ts` fails on purpose.
 */
export type EngineFrame = {
  readonly tick: number;
  /** Millimetres. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** 1/65,536 of a turn. */
  readonly yaw: number;
  readonly pitch: number;
  readonly bank: number;
  /** Millimetres per tick. */
  readonly speed: number;
  readonly vy: number;
  /** Cumulative count of ticks that touched something. */
  readonly contacts: number;
};

export type RenderSnapshot = {
  tick: number;
  /** Caller-supplied counter; a change means "start over" (restart, replay, seek). */
  epoch: number;
  /**
   * True when `cur.tick` is earlier than `prev.tick` or more than one tick ahead; the snapshot then
   * equals `cur`. Equal and consecutive ticks are not discontinuities.
   */
  discontinuity: boolean;
  /** Metres. */
  x: number;
  y: number;
  z: number;
  /** Radians (continuous, see the file comment). */
  yaw: number;
  pitch: number;
  bank: number;
  /** Metres per second. */
  speed: number;
  vy: number;
  /** Cumulative, taken from `cur` and never interpolated. */
  contacts: number;
};

/** Anything that can supply the latest snapshot (a ref the scene writes each frame). */
export type SnapshotSource = { readonly current: Readonly<RenderSnapshot> | null };

/** Millimetres to metres. */
export const MM_TO_M = 1 / 1000;
/** Engine angle units in one full turn. */
export const TURN_UNITS = 65_536;
/** Engine angle units to radians. */
export const UNITS_TO_RAD = (2 * Math.PI) / TURN_UNITS;
/** Millimetres per tick to metres per second: (mm / TICK_MS ms) = m/s. */
export const SPEED_TO_MS = 1 / TICK_MS;

export function createSnapshot(): RenderSnapshot {
  return {
    tick: 0,
    epoch: 0,
    discontinuity: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    bank: 0,
    speed: 0,
    vy: 0,
    contacts: 0,
  };
}

/** Clamps to [0, 1]. NaN counts as 1 (show the latest state). */
export function clampAlpha(alpha: number): number {
  if (Number.isNaN(alpha)) return 1;
  if (alpha <= 0) return 0;
  if (alpha >= 1) return 1;
  return alpha;
}

/**
 * Interpolates two engine angles (1/65,536 turn) along the shortest way round. The result is
 * continuous: it can leave [0, 65,536) (for example 65,500 to 20 passes through 65,528). An exact
 * half turn keeps its sign. Works for signed angles such as pitch and bank.
 */
export function lerpAngleUnits(from: number, to: number, t: number): number {
  let d = (to - from) % TURN_UNITS;
  if (d > TURN_UNITS / 2) d -= TURN_UNITS;
  else if (d < -TURN_UNITS / 2) d += TURN_UNITS;
  return from + d * t;
}

/**
 * Writes the state `alpha` of the way from `prev` to `cur` into `out` and returns `out`.
 *
 * - Never mutates `prev` or `cur`.
 * - Allocation-free: it only assigns fields of the object you pass in.
 * - If `cur.tick` is earlier than `prev.tick` or more than one tick ahead, alpha is forced to 1 and
 *   `discontinuity` is set, so an effect never draws a streak between an old and a new position. An
 *   equal tick (the same state shown again) or the next tick is ordinary interpolation and does not
 *   set the flag.
 */
export function writeSnapshot(
  out: RenderSnapshot,
  prev: Readonly<EngineFrame>,
  cur: Readonly<EngineFrame>,
  alpha: number,
  epoch: number,
): RenderSnapshot {
  const dt = cur.tick - prev.tick;
  const discontinuity = dt < 0 || dt > 1;
  const t = discontinuity ? 1 : clampAlpha(alpha);

  out.tick = cur.tick;
  out.epoch = epoch;
  out.discontinuity = discontinuity;
  out.x = (prev.x + (cur.x - prev.x) * t) * MM_TO_M;
  out.y = (prev.y + (cur.y - prev.y) * t) * MM_TO_M;
  out.z = (prev.z + (cur.z - prev.z) * t) * MM_TO_M;
  out.yaw = lerpAngleUnits(prev.yaw, cur.yaw, t) * UNITS_TO_RAD;
  out.pitch = lerpAngleUnits(prev.pitch, cur.pitch, t) * UNITS_TO_RAD;
  out.bank = lerpAngleUnits(prev.bank, cur.bank, t) * UNITS_TO_RAD;
  out.speed = (prev.speed + (cur.speed - prev.speed) * t) * SPEED_TO_MS;
  out.vy = (prev.vy + (cur.vy - prev.vy) * t) * SPEED_TO_MS;
  out.contacts = cur.contacts;
  return out;
}
