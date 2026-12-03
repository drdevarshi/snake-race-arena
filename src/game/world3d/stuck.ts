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
 * The engine changes the dragon's own speed only through the speed rules (the stress checker
 * asserts this on every tick); each sample says whether its speed is exactly what the speed rules
 * give from the previous tick's speed and input (`ruled`). A reversal is driven by the input
 * (`turnStep`) when, from the tick the input asked to turn round (boost asks for forwards) up to
 * and including the tick the travel changes direction, every tick's speed was exactly the speed
 * rules' (Ground B4 g; Air the unchanged M2a rules; falling holds it). Any other change of speed,
 * however small (a collision throwing the dragon back from +8 to −6, or stopping it dead), means
 * that reversal is not driven by the input even when the input already asks for that direction,
 * and neither is any later part of the same turn (a collision's effect can outlast the contact
 * tick). The phase keeps its direction, so the return from a collision-induced reversal does not
 * start a phase either. A collision that turns the dragon's heading (sliding, steering along a
 * wall) changes the direction of its displacement, not its speed, and never starts a phase. Braking
 * distance stays in the phase before the turning point.
 *
 * D is the sum of each phase's displacement from its beginning to its end (3D in Air, horizontal on
 * the Ground; whole millimetres, rounded down). It must be at least 0.5 × E_free + 0.2 × E_contact,
 * so a brief collision only relaxes the ticks it happened on. A window is left out only when
 * E_free + E_contact is under 1 m (standing or hovering); every other window is judged, including
 * those with a reversal.
 */
export const WINDOW = 50;
const MIN_E = 1_000;

/**
 * One tick: where the head ended, its own speed (negative when backing up), mode, whether it touched
 * anything, the direction of travel the input asked for (1 forwards, −1 backing up, 0 neither),
 * and whether its speed is exactly what the speed rules give from the previous tick (`ruled`).
 * The first sample of a window may carry where a turn round stands (`turn`).
 */
export type TickSample = { x: number; y: number; z: number; speed: number; mode: number; contact: boolean; asked?: number; ruled?: boolean; turn?: TurnState };

/**
 * Where a turn round stands, carried from tick to tick (and from one window to the next, on the
 * window's first sample): the direction of travel (1, −1; 0 before any), the direction the input
 * last asked for, and whether every tick's speed since it asked to turn round was the speed rules'.
 */
export type TurnState = { travel: number; asked: number; clean: boolean };
export const newTurnState = (): TurnState => ({ travel: 0, asked: 0, clean: true });

/**
 * Advances a turn by one tick to speed v (the input asking for `asked`; `ruled`: v is exactly the
 * speed rules' result from the previous tick). Returns true when this tick is the turning point of
 * a reversal driven by the input: the travel changes direction to the one asked for, and every
 * tick's speed since the input asked to turn round (this tick's included) was the speed rules'.
 */
export function turnStep(st: TurnState, v: number, asked: number, ruled: boolean): boolean {
  // The input newly asks to turn round: a fresh turn begins, clean so far.
  if (asked !== 0 && asked !== st.asked && st.travel !== 0 && asked === -st.travel) st.clean = true;
  st.asked = asked;
  const turning = st.travel !== 0 && asked === -st.travel;
  // A speed the rules did not give (a collision): no turn until the input asks anew is the input's,
  // including the automatic return from a collision that threw the dragon back.
  if (!ruled) st.clean = false;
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
  /** Left out only because of its modes (mixed or falling), though E ≥ 1 m (report only). */
  modeExcluded: boolean;
  /** Whether it meets the threshold measured as it is (3D unless all Ground; report only). */
  wouldPass: boolean;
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
  // 3D in Air, horizontal on the Ground. (A window that is not all Ground is measured in 3D: that is
  // only used for the report on the windows B7 (c) leaves out by mode, below.)
  const is3d = !samples.every((t) => t.mode === 1);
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
    const driven = turnStep(turn, t.speed, t.asked ?? 0, t.ruled === true);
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
  // B7 (c) as approved: only windows entirely in Air or entirely in Ground are judged ("falling is
  // covered by B8"), and of those only with E ≥ 1 m.
  const judged = sameMode && (first.mode === 0 || first.mode === 1) && eFree + eContact >= MIN_E;
  const ok = !judged || 10 * measured >= required10;
  // For the report only (changes nothing): a window left out because of its modes (mixed, or
  // falling) though E ≥ 1 m, and whether it would meet the same threshold measured in 3D.
  const modeExcluded = !judged && eFree + eContact >= MIN_E;
  const wouldPass = 10 * measured >= required10;
  return { judged, ok, eFree, eContact, displacement2, measured, phases, required10, reversal, modeExcluded, wouldPass };
}
