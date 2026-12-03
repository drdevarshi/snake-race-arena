/**
 * Test helper (not engine code): the per-tick rules for rules 2 (B2, B4, B7, B8 and "never inside a
 * solid"), shared by the M2b stress test and the scripted-flight tests. Call step() after every tick
 * with the state before and after and the tick's input; it returns the rules broken on that tick.
 *
 * Every tick is checked, collision ticks and mode changes included; there are no exemptions:
 *
 * - **B2 (Air unchanged from M2a).** An Air tick is replayed with the unchanged M2a engine
 *   (`stepFlight`) on the same world without the ramps. Unless a ramp was within reach or the tick
 *   landed, the result must be identical in every field. Every Air tick falls in exactly one class
 *   (`AirClass`, counted in `airClasses`); the classes add up to all Air ticks.
 * - **Approved exception to B4 (a)** (owner, 30 Nov; Spec §8.6 C1): on a tick resolved by the
 *   unchanged M2a Air collisions (no ramp, no landing), a vertical move by those collisions is kept.
 *   It must come from them: the twin's collision must have registered a contact. It never applies to
 *   ramps, Ground, Falling or landing, where B4 (a) is checked in full.
 * - **B4 (a)** height changes only through vertical speed; a surface may only cancel movement made
 *   into it this tick. **(b)** Air vertical speed follows the M2a climb rules. **(c)** Ground rise or
 *   drop at most the distance moved × tan 40°. **(d)** Falling and small drops: vertical speed
 *   decreases by exactly 4 mm/tick per tick to −600. **(e)** Landing stops exactly at resting
 *   height with vertical speed 0. **(f)** Take-off starts from the ground's vertical speed.
 *   **(g)** Forward speed changes by at most 8 mm/tick per tick and speeds up by at most 6.
 */
import type { InputFrame } from "../controls";
import { approach, FLIGHT, stepFlight, type FlightState } from "../flight";
import { rampWalkable, surfaceAt } from "../ground";
import { FALL, GROUND, maxFallTicks, MODE } from "../movement";
import { judgeWindow, newTurnState, turnStep, WINDOW, type TickSample } from "../stuck";
import { speedByRules } from "./speedRules";
import { inAnyRamp, rampTopUnder } from "../strict";
import { cosQ, mulQ, sinQ, wrapAngle } from "../fixed";
import { groundHeight, type World } from "../world";

export type WindowResult = ReturnType<typeof judgeWindow>;

/**
 * The mutually exclusive classes of an Air tick (a tick whose rules are Air: the dragon was in the air
 * or took off), in the order they are decided:
 * - `landing`: the tick ended on the ground or falling; B4 in full.
 * - `ramp`: a ramp or the bank was within reach; resolved by the rules 2 contacts; B4 in full.
 * - `m2a`: identical to the M2a engine; B4 (a) holds.
 * - `m2aVertical`: identical to the M2a engine; M2a's own collision moved the head vertically beyond
 *   B4 (a) (the approved exception).
 * - `reversing`: the listed exception (backing into a wall turns the direction of travel along it);
 *   positions identical to M2a; B4 (a) holds.
 * - `reversingVertical`: as `reversing`, and M2a's own collision moved the head vertically (both
 *   exceptions on one tick).
 */
export const AIR_CLASSES = ["landing", "ramp", "m2a", "m2aVertical", "reversing", "reversingVertical"] as const;
export type AirClass = (typeof AIR_CLASSES)[number];

const TAN40 = Math.tan((40 * Math.PI) / 180);

export function rules2Checker(W: World, R: number) {
  const FALL_LIMIT = maxFallTicks(W);
  const solids = [...W.pillars, ...W.poles];
  const m2aWorld: World = { ...W, id: "sandbox-v1", ramps: [] };
  const size = (R === 600 ? 12 : 20) as 12 | 20;
  let fallTicks = 0;
  let window: TickSample[] = [];
  let judged = 0;
  let reversalWindows = 0;
  /** Judged windows split into more than one movement phase (C3). */
  let multiPhaseWindows = 0;
  /** Report only: windows B7 (c) leaves out by mode though E ≥ 1 m, and how many would fail. */
  let modeExcluded = 0;
  let modeExcludedWouldFail = 0;
  let lastModeWouldFail = false;
  /** Windows that failed B7, by whether they held a reversal and any contact. */
  const stuckWindows: Record<string, number> = {};
  let lastStuck: string | null = null;
  /** Where a turn round stands (B7, C3), carried across windows. */
  const turn = newTurnState();
  /** For the diagnostic above: the last direction of travel, and whether one changed unasked. */
  let lastSpeedSign = 0;
  let uncommandedFlip = false;
  let m2aPushTicks = 0;
  let airTicks = 0;
  let edgeReverseTicks = 0;
  let identicalTicks = 0;
  const airClasses: Record<AirClass, number> = { landing: 0, ramp: 0, m2a: 0, m2aVertical: 0, reversing: 0, reversingVertical: 0 };
  let takeOffTicks = 0;
  let takeOffVertical = 0;
  const exceptionCauses: Record<string, number> = {};
  let lastAirClass: AirClass | null = null;
  /** The largest vertical move beyond B4 (a) on an exception tick (mm). */
  let maxExceptionDy = 0;
  let maxPushOut = 0;

  /** Resting height under the head at (x, z), no higher than yMax. */
  const restAt = (x: number, z: number, yMax: number) => surfaceAt(W, x, z, yMax, R).top + R;

  function step(prev: FlightState, s: FlightState, input: InputFrame, contactsBefore: number): string[] {
    const out: string[] = [];
    const fail = (what: string) => out.push(what);
    const contact = s.contacts !== contactsBefore || Math.abs(s.x) > W.edge || Math.abs(s.z) > W.edge;

    // Every state field is a finite integer and never -0.
    for (const v of [s.x, s.y, s.z, s.yaw, s.pitch, s.bank, s.speed, s.vy]) if (!Number.isInteger(v) || Object.is(v, -0)) fail("non-integer or -0 state");

    // B7 (b): never below a surface or inside a solid.
    // On the ground a walkable top up to 0.3 m above the feet is a step, climbed like a 40° ramp
    // (Spec §8.3): while climbing it the head may be up to that much below where it rests on it, as
    // for the walkable ramps below. Never in the air or while falling.
    const stepAllowance = s.mode === MODE.ground ? GROUND.stepUp : 0;
    const ys = s.y + stepAllowance;
    for (const p of solids) {
      // A pillar or pole as a solid cylinder against a round head (distance to its nearest point).
      if ((s.x - p.x) ** 2 + (s.z - p.z) ** 2 >= (p.r + R) ** 2) continue;
      const e = Math.max(0, Math.hypot(s.x - p.x, s.z - p.z) - p.r);
      const ey = Math.max(0, ys - p.h);
      if (e * e + ey * ey < R * R - 1e-6) fail("inside a pillar or pole");
    }
    {
      // The deck as a solid box against a round head (distance to its nearest point).
      const b = W.deck;
      const ex = s.x - Math.max(b.x0, Math.min(b.x1, s.x));
      const yy = s.y >= b.y1 ? ys : s.y; // the allowance is for stepping onto its top only
      const ey = yy - Math.max(b.y0, Math.min(b.y1, yy));
      const ez = s.z - Math.max(b.z0, Math.min(b.z1, s.z));
      if (ex * ex + ey * ey + ez * ez < R * R) fail("inside the deck");
    }
    for (const rp of W.ramps) {
      // A ramp is solid up to the highest point of its slope under the head's footprint (a disc of
      // radius R); outside that, the head cannot touch the real wedge. On the ground a walkable ramp's
      // edge up to 0.3 m high is a step, climbed like a 40° ramp (Spec §8.3), so the head may be up to
      // that much below it while climbing. Never for the too-steep bank, in the air or while falling.
      const t = rampTopUnder(rp, s.x, s.z, R);
      const allowance = s.mode === MODE.ground && rampWalkable(rp) ? GROUND.stepUp : 0;
      if (t >= 0 && s.y < t + R - allowance) fail("inside a ramp or the bank");
    }
    if (s.y < groundHeight(W, s.x, s.z) + R) fail("below the floor or hill");
    if (Math.abs(s.x) > W.hardEdge || Math.abs(s.z) > W.hardEdge || s.y > W.ceiling) fail("outside the world");
    if (s.mode === MODE.ground) {
      // Resting on walkable ground under the head, or within a step of it while climbing one, or up
      // to 0.5 m above it while following a small drop (Spec §8.3).
      const sup = surfaceAt(W, s.x, s.z, s.y, R, true);
      if (s.y - R < sup.top - GROUND.stepUp || s.y - R > sup.top + GROUND.stepDown) fail("ground mode not on walkable ground");
    }

    // B4: which rules applied this tick.
    const dy = s.y - prev.y;
    const h = Math.hypot(s.x - prev.x, s.z - prev.z);
    const tookOff = prev.mode !== MODE.air && input.up;
    const rule = tookOff ? MODE.air : prev.mode;
    /** (a): Δy lies between 0 and the tick's own vertical speed v (a surface only cancels movement). */
    const onlyCancels = (v: number) => (v < 0 ? dy >= v && dy <= 0 : v > 0 ? dy <= v && dy >= 0 : dy === 0);

    // Horizontal movement: the tick's own travel plus at most the head's diameter of push-out (the
    // shortest way out of a solid the head moved into); never a jump across the world.
    const extra = h - Math.max(Math.abs(prev.speed), Math.abs(s.speed));
    if (extra > maxPushOut) maxPushOut = extra;
    if (extra > 2 * R) fail(`horizontal jump: moved ${Math.round(h)} mm at speed ${prev.speed}`);

    // (g) every tick, every mode: brake at most 8, speed up at most 6.
    const dv = s.speed - prev.speed;
    if (Math.abs(dv) > GROUND.brake) fail("B4 g: forward speed changed by more than 8 mm/tick");
    const speedingUp = Math.abs(s.speed) > Math.abs(prev.speed) && (prev.speed === 0 || Math.sign(s.speed) === Math.sign(prev.speed));
    const airM2a = rule === MODE.air; // Air speed rules are M2a's (B2), checked against the twin below

    lastAirClass = null;
    lastStuck = null;
    lastModeWouldFail = false;
    if (rule === MODE.air) {
      airTicks++;
      // B2: the same tick with the unchanged M2a engine, on the world without the ramps.
      const twin: FlightState = { ...prev, mode: 0, settle: 0 };
      stepFlight(twin, input, { world: m2aWorld, size });
      const climb = (input.up ? 1 : 0) - (input.down ? 1 : 0);
      const vyU = climb !== 0 ? approach(prev.vy, climb * FLIGHT.climb, FLIGHT.climbAccel) : approach(prev.vy, 0, FLIGHT.levelRate);
      const landed = s.mode !== MODE.air;
      // A ramp is involved when the head, after this tick's M2a move or after M2a's collisions, is in a
      // ramp or the bank (the footprint shape): then the rules 2 contacts apply instead (B4 a).
      const top = input.boost ? FLIGHT.boostMax : FLIGHT.max;
      let sp = prev.speed;
      if (input.boost && input.throttle <= 0) sp = approach(sp, top, FLIGHT.accel);
      else if (input.throttle > 0) {
        const tg = FLIGHT.cruise + Math.trunc(((top - FLIGHT.cruise) * input.throttle) / 8);
        sp = approach(sp, tg, sp < tg ? FLIGHT.accel : FLIGHT.brake);
      } else if (input.throttle < 0) sp = approach(sp, Math.trunc((FLIGHT.reverse * -input.throttle) / 8), FLIGHT.brake);
      const yaw = wrapAngle(prev.yaw - Math.trunc((FLIGHT.turnRate * input.turn) / 8));
      const moved = { x: prev.x + mulQ(sp, sinQ(yaw)), y: prev.y + vyU, z: prev.z + mulQ(sp, cosQ(yaw)) };
      const rampInvolved = inAnyRamp(W, R, moved) || inAnyRamp(W, R, twin);
      const same = (["x", "y", "z", "yaw", "pitch", "bank", "speed", "vy"] as const).every((k) => twin[k] === s[k]) && twin.contacts - prev.contacts === s.contacts - prev.contacts;
      if (s.speed !== twin.speed) fail("B2: air speed differs from M2a");
      // The one listed exception (Spec §8.6): backing into a wall turns the direction of travel along
      // it (and beyond the soft edge steers it home), where M2a turns only a forward heading. Positions
      // and everything else must be identical.
      const sameButHeading = (["x", "y", "z", "pitch", "bank", "speed", "vy"] as const).every((k) => twin[k] === s[k]) && twin.contacts === s.contacts;
      const reversingContact = s.speed < 0 && (s.contacts !== prev.contacts || Math.abs(s.x) > W.edge || Math.abs(s.z) > W.edge);
      if (tookOff) takeOffTicks++;
      // Classify (mutually exclusive; see AIR_CLASSES).
      let cls: AirClass;
      if (landed) cls = "landing";
      else if (rampInvolved) cls = "ramp";
      else if (same) cls = onlyCancels(vyU) ? "m2a" : "m2aVertical";
      else if (reversingContact && sameButHeading) cls = onlyCancels(vyU) ? "reversing" : "reversingVertical";
      else {
        fail("B2: air tick differs from the M2a engine");
        cls = onlyCancels(vyU) ? "m2a" : "m2aVertical"; // counted somewhere so the classes still add up
      }
      airClasses[cls]++;
      lastAirClass = cls;
      if (cls === "reversing" || cls === "reversingVertical") edgeReverseTicks++;
      if (cls === "m2a" || cls === "m2aVertical") identicalTicks++;
      if (cls === "m2aVertical" || cls === "reversingVertical") {
        m2aPushTicks++;
        // Which M2a surface made the move (for the report).
        const b = W.deck;
        const overDeck = s.x > b.x0 - R && s.x < b.x1 + R && s.z > b.z0 - R && s.z < b.z1 + R;
        const onPillar = [...W.pillars, ...W.poles].some((p) => (s.x - p.x) ** 2 + (s.z - p.z) ** 2 < (p.r + R) ** 2 && s.y >= p.h);
        const cause = s.y === groundHeight(W, s.x, s.z) + R ? "floor or hill" : overDeck && s.y >= b.y1 ? "deck top" : overDeck && s.y <= b.y0 ? "deck underside" : onPillar ? "pillar or pole top" : "other";
        exceptionCauses[cause] = (exceptionCauses[cause] ?? 0) + 1;
        // On a take-off tick the move and collisions are M2a's too (B4 f is checked separately: the
        // vertical speed starts from the ground's); counted apart for the report.
        if (tookOff) takeOffVertical++;
        // The approved exception covers only a vertical move made by M2a's own collision resolution.
        if (twin.contacts === prev.contacts) fail("B4 a: vertical move beyond vertical speed without an M2a collision");
        const beyond = vyU < 0 ? (dy < vyU ? vyU - dy : dy) : vyU > 0 ? (dy > vyU ? dy - vyU : -dy) : Math.abs(dy);
        if (beyond > maxExceptionDy) maxExceptionDy = beyond;
      }
      if (cls === "landing" || cls === "ramp") {
        // A ramp or a landing is involved: B4 applies in full (no exception).
        if (!onlyCancels(vyU)) fail(`B4 a: air height change ${dy} beyond vertical speed ${vyU}`);
        if (!landed && s.vy !== vyU && !(s.vy === 0 && onlyCancels(vyU))) fail("B4 b: air vertical speed not the M2a climb rule");
      }
      // (b) at most 12 m/s up or down; after pressing Up mid-fall the speed returns to that range at
      // the M2a climb rate (it may start faster; see Spec §8.6).
      if (Math.abs(vyU) > FLIGHT.climb && Math.abs(vyU) >= Math.abs(prev.vy)) fail("B4 b: air vertical speed over 12 m/s and not returning");
      if (landed) {
        // (e) landing: exactly at resting height; vertical speed absorbed.
        if (s.y !== restAt(s.x, s.z, s.y)) fail("B4 e: landing not at resting height");
        if (s.mode === MODE.ground && s.vy !== 0) fail("B4 e: landing kept vertical speed");
        if (s.mode === MODE.falling && s.vy > 0) fail("B4 e: steep-face landing moving up");
      }
    } else if (rule === MODE.ground) {
      if (s.mode === MODE.ground) {
        // (a) on the ground vertical speed is the surface's rate: Δy = vy.
        if (s.vy !== dy) fail("B4 a: ground vertical speed is not the height change");
        // (c) rise or walk down at most h × tan 40°; (d) larger drops (up to 0.5 m) follow gravity.
        const slope = Math.floor(h * TAN40 + 1e-9);
        if (dy > slope) fail(`B4 c: ground rise ${dy} over ${Math.round(h)} mm moved`);
        if (dy < -slope) {
          const g = Math.max(prev.vy - FALL.gravity, FALL.terminal);
          const stopped = s.y === restAt(s.x, s.z, s.y);
          if (!(dy === g || (dy > g && dy < 0 && stopped))) fail(`B4 d: ground drop ${dy} not by gravity (expected ${g})`);
        }
      } else if (s.mode === MODE.falling) {
        // (d) the first falling tick continues from the last ground vertical speed.
        const g = Math.max(prev.vy - FALL.gravity, FALL.terminal);
        if (s.vy !== g) fail("B4 d: fall did not start from the last ground vertical speed");
        if (!onlyCancels(g)) fail(`B4 a: height change ${dy} beyond vertical speed ${g} starting a fall`);
      } else fail("ground became air without Up");
      if (speedingUp && Math.abs(s.speed) - Math.abs(prev.speed) > GROUND.accel) fail("B4 g: ground speed rose by more than 6 mm/tick");
    } else if (rule === MODE.falling) {
      const g = Math.max(prev.vy - FALL.gravity, FALL.terminal);
      if (s.mode === MODE.falling) {
        if (s.vy !== g) fail(`B4 d: falling vertical speed ${s.vy}, expected ${g}`);
        if (!onlyCancels(g)) fail(`B4 a: falling height change ${dy} beyond vertical speed ${g}`);
      } else if (s.mode === MODE.ground) {
        if (!onlyCancels(g)) fail(`B4 a/e: landing height change ${dy} beyond vertical speed ${g}`);
        if (s.y !== restAt(s.x, s.z, s.y)) fail("B4 e: landing not at resting height");
        if (s.vy !== 0) fail("B4 e: landing kept vertical speed");
      } else fail("falling became air without Up");
      if (speedingUp && Math.abs(s.speed) - Math.abs(prev.speed) > GROUND.accel) fail("B4 g: falling speed rose by more than 6 mm/tick");
    }
    void airM2a;

    // B8: every fall resolves within the derived limit.
    if (s.mode === MODE.falling) {
      fallTicks++;
      if (fallTicks > FALL_LIMIT) fail(`falling longer than ${FALL_LIMIT} ticks`);
    } else fallTicks = 0;

    // B7 (c): never stuck.
    // Each window starts from the last state of the one before (its own speed, and where a turn
    // round stands), so a turn that began in the previous window is judged whole.
    if (window.length === 0) window.push({ x: prev.x, y: prev.y, z: prev.z, speed: prev.speed, mode: prev.mode, contact: false, turn: { ...turn } });
    // The direction of travel the input asks for: boost drives forwards whatever the throttle.
    const asked = input.boost ? 1 : Math.sign(input.throttle);
    // The engine changes the dragon's own speed only through the speed rules; checked on every tick,
    // and recorded for the B7 judge (a turn the input drove is one made by the rules, C3).
    const ruleSpeed = speedByRules(prev, input);
    const ruled = s.speed === ruleSpeed;
    if (!ruled) fail(`speed ${s.speed} is not the speed rules' ${ruleSpeed} (from ${prev.speed})`);
    window.push({ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact, asked, ruled });
    turnStep(turn, s.speed, asked, ruled);
    // A change of direction of travel is "asked for" when the input points the new way.
    if (s.speed !== 0) {
      const sg = Math.sign(s.speed);
      if (lastSpeedSign !== 0 && sg !== lastSpeedSign && asked !== sg) uncommandedFlip = true;
      lastSpeedSign = sg;
    }
    if (window.length === WINDOW + 1) {
      const res = judgeWindow(window);
      if (res.judged) judged++;
      if (res.judged && res.reversal) reversalWindows++;
      if (res.judged && res.phases > 1) multiPhaseWindows++;
      if (res.modeExcluded) {
        modeExcluded++;
        if (!res.wouldPass) {
          modeExcludedWouldFail++;
          lastModeWouldFail = true;
        }
      }
      if (!res.ok) {
        // Diagnostic only (never an exemption): did the player's own input ask for both directions?
        const commanded = !uncommandedFlip;
        const cat = `${res.reversal ? (commanded ? "reversal asked for by the input" : "reversal the input did not ask for") : "no reversal"}, ${res.eContact > 0 ? "with contact" : "no contact"}`;
        stuckWindows[cat] = (stuckWindows[cat] ?? 0) + 1;
        lastStuck = cat;
      }
      if (!res.ok) fail(`stuck: moved ${res.measured} mm over ${res.phases} phase${res.phases > 1 ? "s" : ""} (start to end ${Math.round(Math.sqrt(res.displacement2))} mm), needed ${Math.round(res.required10 / 10)} mm (E_free ${res.eFree}, E_contact ${res.eContact}${res.reversal ? ", with a reversal" : ""})`);
      window = [{ ...window[window.length - 1], contact: false, turn: { ...turn } }];
      uncommandedFlip = false;
    }
    return out;
  }
  return { step, judged: () => judged, fallLimit: FALL_LIMIT, m2aPushTicks: () => m2aPushTicks, airTicks: () => airTicks, edgeReverseTicks: () => edgeReverseTicks, identicalTicks: () => identicalTicks, maxPushOut: () => maxPushOut, airClasses: () => ({ ...airClasses }), takeOffTicks: () => takeOffTicks, takeOffVertical: () => takeOffVertical, exceptionCauses: () => ({ ...exceptionCauses }), lastAirClass: () => lastAirClass, maxExceptionDy: () => maxExceptionDy, reversalWindows: () => reversalWindows, multiPhaseWindows: () => multiPhaseWindows, modeExcluded: () => modeExcluded, modeExcludedWouldFail: () => modeExcludedWouldFail, lastModeWouldFail: () => lastModeWouldFail, stuckWindows: () => ({ ...stuckWindows }), lastStuck: () => lastStuck };
}
