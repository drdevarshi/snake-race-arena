/**
 * "Never stuck" checker for the stress test (B7). Pure integers, so it lives beside the engine.
 *
 * The run is judged in 1 s windows (50 ticks) that are entirely in Air or entirely on the Ground
 * (falling is covered by the fall-time limit, B8). For each window, E is the distance the dragon's
 * own speed would cover moving straight, split per tick into E_free (no contact) and E_contact
 * (ticks touching a solid, a steep face or the world edge). Own speed counts with its sign (forwards
 * +, backing up −), because moving straight forwards and then straight back covers only the
 * difference; every window is judged the same way, reversals included. The straight-line
 * displacement from the window's start to its end must be at least |0.5 × E_free + 0.2 × E_contact|,
 * so a brief collision only relaxes the ticks it happened on; moving in one direction this is the
 * approved 0.5 × E_free + 0.2 × E_contact exactly. Windows with |E| under 1 m (hovering, standing,
 * or going forwards and back by about the same distance) are not judged.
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
  for (let i = 1; i < samples.length; i++) {
    const t = samples[i];
    if (t.mode !== first.mode) sameMode = false;
    if (i > 1 && Math.sign(t.speed) * Math.sign(samples[i - 1].speed) < 0) reversal = true;
    if (t.contact) touching += t.speed;
    else free += t.speed;
  }
  // Signed sums (forwards +, backing up −); for movement in one direction these are exactly
  // E_free and E_contact.
  const eFree = free;
  const eContact = touching;
  const dx = last.x - first.x;
  const dy = first.mode === 0 ? last.y - first.y : 0; // 3D in Air, horizontal on the Ground
  const dz = last.z - first.z;
  const displacement2 = dx * dx + dy * dy + dz * dz;
  const required10 = Math.abs(5 * eFree + 2 * eContact); // tenths of a millimetre
  const judged = sameMode && (first.mode === 0 || first.mode === 1) && Math.abs(eFree + eContact) >= MIN_E;
  // displacement ≥ required10 / 10  ⇔  100 × displacement² ≥ required10²
  const ok = !judged || 100 * displacement2 >= required10 * required10;
  return { judged, ok, eFree, eContact, displacement2, required10, reversal };
}
