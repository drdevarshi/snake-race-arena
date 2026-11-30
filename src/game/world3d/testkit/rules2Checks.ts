/**
 * Test helper (not engine code): the per-tick rules for rules 2 (B4, B7, B8 and "never inside a
 * solid"), shared by the M2b stress test and the scripted-flight tests. Call step() after every tick
 * with the state before and after; it returns the rules broken on that tick.
 */
import type { InputFrame } from "../controls";
import type { FlightState } from "../flight";
import { mulQ } from "../fixed";
import { surfaceAt, TAN40_Q16 } from "../ground";
import { FALL, GROUND, maxFallTicks, MODE } from "../movement";
import { judgeWindow, WINDOW, type TickSample } from "../stuck";
import { groundHeight, rampHeight, type World } from "../world";

export type WindowResult = ReturnType<typeof judgeWindow>;

export function rules2Checker(W: World, R: number) {
  const FALL_LIMIT = maxFallTicks(W);
  const solids = [...W.pillars, ...W.poles];
  let fallTicks = 0;
  let window: TickSample[] = [];
  let judged = 0;

  function step(prev: FlightState, s: FlightState, _input: InputFrame, contactsBefore: number): string[] {
    const out: string[] = [];
    const fail = (what: string) => out.push(what);
    const contact = s.contacts !== contactsBefore || Math.abs(s.x) > W.edge || Math.abs(s.z) > W.edge;

    // Every state field is a finite integer and never -0.
    for (const v of [s.x, s.y, s.z, s.yaw, s.pitch, s.bank, s.speed, s.vy]) if (!Number.isInteger(v) || Object.is(v, -0)) fail("non-integer or -0 state");

    // B7 (b): never below a surface or inside a solid.
    for (const p of solids) {
      const rr = p.r + R;
      if ((s.x - p.x) ** 2 + (s.z - p.z) ** 2 < rr * rr && s.y < p.h + R) fail("inside a pillar or pole");
    }
    const b = W.deck;
    {
      // Rules 2 treat the deck as a solid box against a round head (distance to its nearest point).
      const ex = s.x - Math.max(b.x0, Math.min(b.x1, s.x));
      const ey = s.y - Math.max(b.y0, Math.min(b.y1, s.y));
      const ez = s.z - Math.max(b.z0, Math.min(b.z1, s.z));
      if (ex * ex + ey * ey + ez * ez < R * R) fail("inside the deck");
    }
    for (const rp of W.ramps) {
      // On the ground, climbing onto a ramp's edge is a step (up to 0.3 m, climbed like a 40° ramp, B4 c).
      const allowance = s.mode === MODE.ground ? GROUND.stepUp : 0;
      if (s.x > rp.x0 - R && s.x < rp.x1 + R && s.z > rp.z0 - R && s.z < rp.z1 + R && s.y < rampHeight(rp, s.z) + R - allowance) fail("inside a ramp or the bank");
    }
    if (s.y < groundHeight(W, s.x, s.z) + R) fail("below the floor or hill");
    if (Math.abs(s.x) > W.hardEdge || Math.abs(s.z) > W.hardEdge || s.y > W.ceiling) fail("outside the world");
    // Resting on the ground means exactly on a walkable surface under the head.
    if (s.mode === MODE.ground) {
      const sup = surfaceAt(W, s.x, s.z, s.y, R, true);
      // Resting on it, or within a step's height of it while stepping onto an edge (B4 c).
      if (s.y - R < sup.top - GROUND.stepUp || s.y - R > sup.top + GROUND.stepDown) fail("ground mode not on walkable ground");
    }

    // B4: per-tick rules.
    const h = Math.round(Math.hypot(s.x - prev.x, s.z - prev.z));
    const dy = s.y - prev.y;
    if (Math.abs(s.speed - prev.speed) > GROUND.brake) fail("forward speed jumped");
    if (prev.mode === MODE.ground && s.mode === MODE.ground) {
      const slope = mulQ(h, TAN40_Q16) + 2;
      if (dy > slope) fail("ground rise faster than 40°");
      if (dy < -Math.max(slope, Math.abs(prev.vy) + FALL.gravity + 2)) fail("ground drop too fast");
    }
    if ((prev.mode === MODE.ground || prev.mode === MODE.falling) && s.mode === MODE.falling && !contact) {
      if (s.vy !== Math.max(prev.vy - FALL.gravity, FALL.terminal)) fail("falling speed not gravity");
    }
    if (s.mode === MODE.air) {
      // At most 12 m/s, or (just after leaving the ground or a fall faster than that) converging to it.
      if (Math.abs(s.vy) > 240 && !(prev.mode !== MODE.air || Math.abs(s.vy) < Math.abs(prev.vy))) fail("air vertical speed over 12 m/s");
      if (!contact && s.vy - prev.vy > 12) fail("air climb acceleration over the M2a rate");
      if (prev.mode !== MODE.air && !contact && s.vy - prev.vy > 12) fail("take-off too abrupt");
    }
    if (prev.mode === MODE.air && s.mode === MODE.ground) {
      const sup = surfaceAt(W, s.x, s.z, s.y, R);
      if (s.y !== sup.top + R) fail("landing not at rest height");
    }

    // B8: every fall resolves within the derived limit, and descends once rising has stopped.
    if (s.mode === MODE.falling) {
      fallTicks++;
      if (fallTicks > FALL_LIMIT) fail(`falling longer than ${FALL_LIMIT} ticks`);
    } else fallTicks = 0;

    // B7 (c): never stuck.
    if (window.length === 0) window.push({ x: prev.x, y: prev.y, z: prev.z, speed: 0, mode: prev.mode, contact: false });
    window.push({ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact });
    if (window.length === WINDOW + 1) {
      const res = judgeWindow(window);
      if (res.judged) judged++;
      if (!res.ok) fail(`stuck: moved ${Math.round(Math.sqrt(res.displacement2))} mm, needed ${Math.round(res.required10 / 10)} mm (E_free ${res.eFree}, E_contact ${res.eContact})`);
      window = [{ ...window[window.length - 1], speed: 0, contact: false }];
    }
    return out;
  }
  return { step, judged: () => judged, fallLimit: FALL_LIMIT };
}
