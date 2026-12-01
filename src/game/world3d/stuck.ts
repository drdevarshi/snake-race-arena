import { isqrt } from "./fixed";

/**
 * "Never stuck" checker for the stress test (B7). Pure integers, so it lives beside the engine.
 *
 * The run is judged in 1 s windows (50 ticks) that are entirely in Air or entirely on the Ground
 * (falling is covered by the fall-time limit, B8). For each window, the expected travel is the
 * distance the dragon's own speed covers, counted on every tick as a distance (never negative:
 * backing up counts as travel and never cancels travel forwards), split per tick into E_free (no
 * contact) and E_contact (ticks touching a solid, a steep face or the world edge).
 *
 * Measured displacement D (clarification C3, owner, 1 Dec 2026): the window is divided into
 * consecutive movement phases; a new phase begins only when the direction of commanded travel
 * changes between forwards and backing up, at the turning point of a reversal the input drove.
 * A reversal is driven by the input (`turnStep`) when, from the tick the input asked to turn round
 * (boost asks for forwards) up to and including the tick the travel changes direction, every change
 * of speed either was one the speed rules of the mode allow, toward the asked direction, or left
 * the speed as it was (the rules hold it while falling): on the Ground (B4 g) braking at most
 * 8 mm/tick per tick, then speeding up at most 6; in the Air (the unchanged M2a rules, B2) at most
 * 8 either way. A collision that throws the dragon back, or stops
 * it dead, makes a change the rules do not allow, so that reversal is not driven by the input even
 * when the input already asks for that direction, and neither is any later part of the same turn.
 * The phase keeps its direction, so the return from such a reversal does not start a phase either.
 * Braking distance stays in the phase before the turning point.
 *
 * D is the sum of each phase's displacement from its beginning to its end (3D in Air, horizontal on
 * the Ground; whole millimetres, rounded down). It must be at least 0.5 × E_free + 0.2 × E_contact,
 * so a brief collision only relaxes the ticks it happened on. A window is left out only when
 * E_free + E_contact is under 1 m (standing or hovering); every other window is judged, including
 * those with a reversal.
 */
export const WINDOW = 50;
const MIN_E = 1_000;
/** B4 (g): the most the speed may change in one tick, braking and speeding up (mm/tick per tick). */
const BRAKE = 8;
const ACCEL = 6;

/**
 * One tick: where the head ended, its own speed (negative when backing up), mode, whether it touched
 * anything, and the direction of travel the input asked for (1 forwards, −1 backing up, 0 neither).
 */
export type TickSample = { x: number; y: number; z: number; speed: number; mode: number; contact: boolean; asked?: number; turn?: TurnState };

/**
 * Where a turn round stands, carried from tick to tick (and from one window to the next, on the
 * window's first sample): the direction of travel (1, −1; 0 before any), the direction the input
 * last asked for, and whether every speed change since it asked to turn round was by the rules.
 */
export type TurnState = { travel: number; asked: number; clean: boolean };
export const newTurnState = (): TurnState => ({ travel: 0, asked: 0, clean: true });

/**
 * May the speed go from p to v in one tick by the speed rules of the mode? On the Ground, B4 (g):
 * braking at most 8 toward zero, speeding up at most 6. In the Air, the unchanged M2a rules (B2):
 * at most 8 either way (M2a brakes and speeds up backwards at 8, forwards at 6).
 */
function ruleStep(p: number, v: number, mode: number): boolean {
  if (mode === 0) return Math.abs(v - p) <= BRAKE;
  if (p !== 0 && v !== 0 && Math.sign(p) !== Math.sign(v)) return Math.abs(p) <= BRAKE && Math.abs(v) <= ACCEL; // through zero
  return Math.abs(v) < Math.abs(p) ? Math.abs(p) - Math.abs(v) <= BRAKE : Math.abs(v) - Math.abs(p) <= ACCEL;
}

/**
 * Advances a turn by one tick (speed p to v, the input asking for `asked`). Returns true when this
 * tick is the turning point of a reversal driven by the input: the travel changes direction to the
 * one asked for, and every speed change since the input asked to turn round (this tick's included)
 * was one the speed rules allow, toward the asked direction (or none: a speed held as it was).
 */
export function turnStep(st: TurnState, p: number, v: number, asked: number, mode: number): boolean {
  // The input newly asks to turn round: a fresh turn begins, clean so far.
  if (asked !== 0 && asked !== st.asked && st.travel !== 0 && asked === -st.travel) st.clean = true;
  st.asked = asked;
  const turning = st.travel !== 0 && asked === -st.travel;
  // While turning, the speed may stay as it is (the rules hold it while falling, for instance) or
  // change by a step the rules allow toward the asked direction; anything else is not the rules.
  if (turning && v !== p && !(ruleStep(p, v, mode) && (v - p) * asked > 0)) st.clean = false;
  const sg = Math.sign(v);
  const turned = sg !== 0 && st.travel !== 0 && sg !== st.travel && turning && st.clean;
  if (sg !== 0) st.travel = sg;
  return turned;
}
export type WindowResult = {
  judged: boolean;
  ok: boolean;
  eFree: number;
  eContact: number;
  /** Start-to-end displacement squared (mm²), for the report. */
  displacement2: number;
  /** D: the sum of the phases' displacements (mm). */
  measured: number;
  /** Number of movement phases (1 + changes of commanded direction). */
  phases: number;
  required10: number;
  reversal: boolean;
};

/** Judges one window of WINDOW + 1 samples (start state plus one per tick). */
export function judgeWindow(samples: TickSample[]): WindowResult {
  const first = samples[0];
  const last = samples[samples.length - 1];
  let free = 0;
  let touching = 0;
  let sameMode = true;
  let reversal = false;
  let lastSign = Math.sign(first.speed);
  const is3d = first.mode === 0; // 3D in Air, horizontal on the Ground
  const dist = (a: TickSample, b: TickSample) => {
    const dx = b.x - a.x;
    const dy = is3d ? b.y - a.y : 0;
    const dz = b.z - a.z;
    return isqrt(dx * dx + dy * dy + dz * dz);
  };
  let phaseStart = first;
  let measured = 0;
  let phases = 1;
  /** The direction of travel of the current phase (1 forwards, −1 backing up). */
  let phaseDir = 0;
  const turn: TurnState = { ...(first.turn ?? newTurnState()) };
  for (let i = 1; i < samples.length; i++) {
    const t = samples[i];
    if (t.mode !== first.mode) sameMode = false;
    const sg = Math.sign(t.speed);
    const driven = turnStep(turn, samples[i - 1].speed, t.speed, t.asked ?? 0, t.mode);
    if (sg !== 0) {
      if (phaseDir === 0) phaseDir = sg; // the first phase goes the way the dragon first travels
      if (lastSign !== 0 && sg !== lastSign) {
        reversal = true;
        // A reversal the input drove ends the phase where the dragon turned round (the end of the
        // previous tick), if it turns away from the phase's own direction. Any other reversal (a
        // collision throwing it back, or stopping it dead), and the return from it, stays inside.
        if (driven && sg !== phaseDir) {
          measured += dist(phaseStart, samples[i - 1]);
          phaseStart = samples[i - 1];
          phases++;
          phaseDir = sg;
        }
      }
      lastSign = sg;
    }
    const travel = Math.abs(t.speed); // a distance: backing up adds to it, never subtracts
    if (t.contact) touching += travel;
    else free += travel;
  }
  measured += dist(phaseStart, last);
  const eFree = free;
  const eContact = touching;
  const dx = last.x - first.x;
  const dy = is3d ? last.y - first.y : 0;
  const dz = last.z - first.z;
  const displacement2 = dx * dx + dy * dy + dz * dz;
  const required10 = 5 * eFree + 2 * eContact; // tenths of a millimetre
  const judged = sameMode && (first.mode === 0 || first.mode === 1) && eFree + eContact >= MIN_E;
  const ok = !judged || 10 * measured >= required10;
  return { judged, ok, eFree, eContact, displacement2, measured, phases, required10, reversal };
}
