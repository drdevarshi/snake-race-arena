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
 * Measured displacement D (approved clarification C3, owner, 1 Dec 2026): the window is divided
 * into consecutive movement phases; a new phase begins only when the direction of commanded travel
 * changes between forwards and backing up, i.e. on the tick the dragon's travel turns round to the
 * direction the input asks for (boost asks for forwards), when that differs from the phase's own
 * direction. A collision, slide, wall contact or automatic steering never starts a phase: a change
 * of direction the input did not ask for, and the return from it, stay inside the phase. D is the sum of each phase's displacement from its beginning to its
 * end (3D in Air, horizontal on the Ground; whole millimetres, rounded down). It must be at least
 * 0.5 × E_free + 0.2 × E_contact, so a brief collision only relaxes the ticks it happened on. A
 * window is left out only when E_free + E_contact is under 1 m (standing or hovering); every other
 * window is judged, including those with a reversal.
 */
export const WINDOW = 50;
const MIN_E = 1_000;

/**
 * One tick: where the head ended, its own speed (negative when backing up), mode, whether it touched
 * anything, and the direction of travel the input asked for (1 forwards, −1 backing up, 0 neither).
 */
export type TickSample = { x: number; y: number; z: number; speed: number; mode: number; contact: boolean; asked?: number };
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
  let lastSign = 0;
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
  for (let i = 1; i < samples.length; i++) {
    const t = samples[i];
    if (t.mode !== first.mode) sameMode = false;
    const sg = Math.sign(t.speed);
    if (sg !== 0) {
      if (phaseDir === 0) phaseDir = sg; // the first phase goes the way the dragon first travels
      if (lastSign !== 0 && sg !== lastSign) {
        reversal = true;
        // A change of commanded travel ends the phase where the dragon turned round (the end of the
        // previous tick): the input asks for the new direction, and it differs from the phase's own.
        // Any other change (thrown back by a wall, and resuming) stays inside the phase.
        if ((t.asked ?? 0) === sg && sg !== phaseDir) {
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
