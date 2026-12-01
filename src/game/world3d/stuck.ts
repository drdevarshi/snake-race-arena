/**
 * "Never stuck" checker for the stress test (B7). Pure integers, so it lives beside the engine.
 *
 * The run is judged in 1 s windows (50 ticks) that are entirely in Air or entirely on the Ground
 * (falling is covered by the fall-time limit, B8). For each window, the expected travel is the
 * distance the dragon's own speed covers, counted on every tick as a distance (never negative:
 * backing up counts as travel and never cancels travel forwards), split per tick into E_free (no
 * contact) and E_contact (ticks touching a solid, a steep face or the world edge). The actual
 * displacement from the window's start to its end (3D in Air, horizontal on the Ground) must be at
 * least 0.5 × E_free + 0.2 × E_contact, so a brief collision only relaxes the ticks it happened on.
 * A window is left out only when E_free + E_contact is under 1 m (standing or hovering); every other
 * window is judged, including those with a reversal (counted for the report, never excused).
 */
export const WINDOW = 50;
const MIN_E = 1_000;

export type TickSample = { x: number; y: number; z: number; speed: number; mode: number; contact: boolean };
export type WindowResult = { judged: boolean; ok: boolean; eFree: number; eContact: number; displacement2: number; required10: number; reversal: boolean };

/** Judges one window of WINDOW + 1 samples (start state plus one per tick). */
export function judgeWindow(samples: TickSample[]): WindowResult {
  const first = samples[0];
  const last = samples[samples.length - 1];
  let free = 0;
  let touching = 0;
  let sameMode = true;
  let reversal = false;
  let lastSign = 0;
  for (let i = 1; i < samples.length; i++) {
    const t = samples[i];
    if (t.mode !== first.mode) sameMode = false;
    // A reversal: the speed's sign changes (through zero or not) within the window.
    const sg = Math.sign(t.speed);
    if (sg !== 0) {
      if (lastSign !== 0 && sg !== lastSign) reversal = true;
      lastSign = sg;
    }
    const travel = Math.abs(t.speed); // a distance: backing up adds to it, never subtracts
    if (t.contact) touching += travel;
    else free += travel;
  }
  const eFree = free;
  const eContact = touching;
  const dx = last.x - first.x;
  const dy = first.mode === 0 ? last.y - first.y : 0; // 3D in Air, horizontal on the Ground
  const dz = last.z - first.z;
  const displacement2 = dx * dx + dy * dy + dz * dz;
  const required10 = 5 * eFree + 2 * eContact; // tenths of a millimetre
  const judged = sameMode && (first.mode === 0 || first.mode === 1) && eFree + eContact >= MIN_E;
  // displacement ≥ required10 / 10  ⇔  100 × displacement² ≥ required10²
  const ok = !judged || 100 * displacement2 >= required10 * required10;
  return { judged, ok, eFree, eContact, displacement2, required10, reversal };
}
