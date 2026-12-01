/**
 * The speed the speed rules alone give for one tick (rules 2), written out independently of the
 * engine for the B7 checker. The engine sets the dragon's own speed only through these rules; no
 * collision, slide, edge clamp or steering changes it. The stress checker asserts that on every
 * tick, and the B7 judge uses it to tell a reversal the input drove from anything else (C3).
 *
 * - Take-off: Up on the ground or while falling switches to Air on this tick (Air rules apply).
 * - Air: the unchanged M2a rules (B2). Boost with no forward throttle heads for the boost maximum
 *   at +6 per tick. Forward throttle heads for its target at +6 toward a faster target, −8 toward a
 *   slower one (so from backing up it speeds up forwards at +6, through zero). Back throttle heads
 *   for its reverse target at 8 per tick either way (so it brakes forwards and speeds up backwards
 *   at 8, through zero in one tick when it can). Neutral holds the speed.
 * - Ground (B4 g): brake at most 8 toward zero, speed up at most 6; crossing zero the braking part
 *   ends at 0 that tick. Boost heads for 280, forward throttle for walk…max, back throttle for the
 *   reverse target; neutral eases a fast landing to walking speed, or a speed above the ground
 *   maximum down to it, and otherwise holds the speed.
 * - Falling: the speed is held.
 */
import type { InputFrame } from "../controls";
import { FLIGHT, approach, type FlightState } from "../flight";
import { GROUND, MODE, towardSpeed } from "../movement";

export function speedByRules(prev: FlightState, i: InputFrame): number {
  const mode = prev.mode !== MODE.air && i.up ? MODE.air : prev.mode;
  const settle = mode === MODE.air ? 0 : prev.settle;
  const v = prev.speed;
  if (mode === MODE.air) {
    const top = i.boost ? FLIGHT.boostMax : FLIGHT.max;
    if (i.boost && i.throttle <= 0) return approach(v, top, FLIGHT.accel);
    if (i.throttle > 0) {
      const target = FLIGHT.cruise + Math.trunc(((top - FLIGHT.cruise) * i.throttle) / 8);
      return approach(v, target, v < target ? FLIGHT.accel : FLIGHT.brake);
    }
    if (i.throttle < 0) return approach(v, Math.trunc((FLIGHT.reverse * -i.throttle) / 8), FLIGHT.brake);
    return v;
  }
  if (mode === MODE.ground) {
    const toward = (target: number) => towardSpeed(v, target, GROUND.accel, GROUND.brake);
    if (i.boost) return toward(GROUND.boost);
    if (i.throttle > 0) return toward(GROUND.walk + Math.trunc(((GROUND.max - GROUND.walk) * i.throttle) / 8));
    if (i.throttle < 0) return toward(Math.trunc((GROUND.reverse * -i.throttle) / 8));
    if (settle) return toward(GROUND.walk);
    if (v > GROUND.max) return toward(GROUND.max);
    return v;
  }
  return v; // falling
}
