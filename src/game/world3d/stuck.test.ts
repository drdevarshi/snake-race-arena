/** B7: the "never stuck" window judge used by the stress test is itself tested. */
import { describe, expect, it } from "vitest";
import { towardSpeed } from "./movement";
import { judgeWindow, newTurnState, turnStep, WINDOW, type TickSample } from "./stuck";

const GROUND = 1;
const AIR = 0;

/** Builds a window by stepping a head: `move(i)` gives tick i's displacement, speed and contact. */
function window(mode: number, move: (i: number) => { dx: number; dz: number; dy?: number; speed: number; contact?: boolean; asked?: number; ruled?: boolean }): TickSample[] {
  const samples: TickSample[] = [{ x: 0, y: 1_000, z: 0, speed: 0, mode, contact: false }];
  let { x, y, z } = samples[0];
  for (let i = 1; i <= WINDOW; i++) {
    const m = move(i);
    x += m.dx;
    y += m.dy ?? 0;
    z += m.dz;
    // `asked`: the direction of travel the input asks for (default: the way it is going). `ruled`:
    // the speed is exactly the speed rules' (default; a collision changing the speed sets false).
    samples.push({ x, y, z, speed: m.speed, mode, contact: m.contact ?? false, asked: m.asked ?? Math.sign(m.speed), ruled: m.ruled ?? true });
  }
  return samples;
}

/**
 * Ground speeds tick by tick under the speed rules (brake 8, speed up 6, as the engine), starting
 * at `start` and heading for `target(i)` on tick i (1…WINDOW).
 */
function ruleSpeeds(start: number, target: (i: number) => number): number[] {
  const out: number[] = [];
  let v = start;
  for (let i = 1; i <= WINDOW; i++) {
    v = towardSpeed(v, target(i), 6, 8);
    out.push(v);
  }
  return out;
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

describe("B7 never-stuck judge", () => {
  it("walking straight passes", () => {
    const r = judgeWindow(window(GROUND, () => ({ dx: 0, dz: 100, speed: 100 })));
    expect(r).toMatchObject({ judged: true, ok: true, eFree: 5_000, eContact: 0 });
  });

  it("(i) a brief contact does not excuse a window with no progress", () => {
    // Speed 100 every tick, three ticks touching a wall, and the head does not get anywhere.
    const r = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: 0, speed: 100, contact: i <= 3 })));
    expect(r.judged).toBe(true);
    expect(r.eContact).toBe(300);
    expect(r.eFree).toBe(4_700);
    expect(r.ok).toBe(false);
  });

  it("(ii) pinned against a wall for the whole window fails", () => {
    const r = judgeWindow(window(GROUND, () => ({ dx: 0, dz: 0, speed: 160, contact: true })));
    expect(r.judged).toBe(true);
    expect(r.ok).toBe(false);
  });

  it("(iii) sliding along a wall, or turning away from it, passes", () => {
    // In contact every tick but moving along the wall at a third of the speed.
    const slide = judgeWindow(window(GROUND, () => ({ dx: 40, dz: 0, speed: 120, contact: true })));
    expect(slide).toMatchObject({ judged: true, ok: true });
    // Ten ticks pressed into the wall, then turned away and walking off.
    const turn = judgeWindow(window(GROUND, (i) => (i <= 10 ? { dx: 0, dz: 0, speed: 100, contact: true } : { dx: 100, dz: 0, speed: 100 })));
    expect(turn).toMatchObject({ judged: true, ok: true });
  });

  it("(iv) a full-stick turn (120°/s for one second) passes", () => {
    // Heading turns by 120°/50 per tick at 8 m/s: the chord of a 120° arc is 0.83 of its length.
    const r = judgeWindow(
      window(GROUND, (i) => {
        const a = ((i - 0.5) * (2 * Math.PI)) / 3 / WINDOW;
        return { dx: Math.round(160 * Math.sin(a)), dz: Math.round(160 * Math.cos(a)), speed: 160 };
      }),
    );
    expect(r).toMatchObject({ judged: true, ok: true });
  });

  it("full-stick circling in the air (90°/s for one second, 15 m/s) passes", () => {
    const r = judgeWindow(
      window(AIR, (i) => {
        const a = ((i - 0.5) * (Math.PI / 2)) / WINDOW;
        return { dx: Math.round(300 * Math.sin(a)), dz: Math.round(300 * Math.cos(a)), speed: 300 };
      }),
    );
    expect(r).toMatchObject({ judged: true, ok: true });
  });

  it("the threshold is exactly 0.5 × E_free + 0.2 × E_contact", () => {
    // 25 free ticks and 25 contact ticks at 100: E_free 2,500, E_contact 2,500 → 1,250 + 500 = 1,750 mm.
    const at = (dz: number) => judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: i === 1 ? dz : 0, speed: 100, contact: i > 25 })));
    expect(at(1_750).ok).toBe(true);
    expect(at(1_749).ok).toBe(false);
  });

  it("windows under 1 m of travel (standing, hovering) are not judged", () => {
    const r = judgeWindow(window(GROUND, () => ({ dx: 0, dz: 0, speed: 19 })));
    expect(r.judged).toBe(false);
    expect(r.ok).toBe(true);
  });

  // Reversals (approved clarification C3, 1 Dec): the window is divided into movement phases, a new
  // one beginning only where the input turns the dragon round (forwards ↔ backing up); D is the sum
  // of the phases' displacements. A collision, slide, wall contact or steering never starts a phase.

  it("travel is a distance: backing up adds to it and never cancels travel forwards", () => {
    // Forwards at 100 mm/tick; on tick 11 the input asks to back up (target −40): it brakes at 8 per
    // tick to a stop, then backs up, speeding up at 6, under the speed rules.
    const v = ruleSpeeds(100, (i) => (i <= 10 ? 100 : -40));
    const fwd = sum(v.filter((x) => x > 0));
    const back = -sum(v.filter((x) => x < 0));
    const asked = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: v[i - 1], speed: v[i - 1], asked: i <= 10 ? 1 : -1 })));
    expect(asked).toMatchObject({ judged: true, reversal: true, eFree: fwd + back, eContact: 0, required10: 5 * (fwd + back) });
    // Turned round by the input: two phases, D = forwards + backwards ≥ half the travel: passes.
    expect(asked).toMatchObject({ phases: 2, measured: fwd + back, ok: true });
    // The same movement with the input asking for forwards throughout (turned round by something
    // else): one phase, measured from start to end only: fails.
    const unasked = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: v[i - 1], speed: v[i - 1], asked: 1 })));
    expect(unasked).toMatchObject({ phases: 1, measured: fwd - back, ok: false });
  });

  it("equal travel forwards and back, ending near the start, fails unless the input turned it round", () => {
    // 25 ticks forwards and 25 back at 100 mm/tick, the input asking for forwards throughout: one
    // phase, E = 5,000 mm, moved 0: fails.
    const r = judgeWindow(window(GROUND, (i) => (i <= 25 ? { dx: 0, dz: 100, speed: 100, asked: 1 } : { dx: 0, dz: -100, speed: -100, asked: 1 })));
    expect(r).toMatchObject({ judged: true, ok: false, reversal: true, eFree: 5_000, phases: 1, measured: 0 });
    // In the air too (3D), with a little net movement left over.
    const air = judgeWindow(window(AIR, (i) => (i <= 25 ? { dx: 0, dz: 300, speed: 300, asked: 1 } : { dx: 0, dz: -280, speed: -280, asked: 1 })));
    expect(air).toMatchObject({ judged: true, ok: false, reversal: true, phases: 1 });
    // Turned round by the input under the speed rules (forwards at 100, then asked to back up at
    // −100... on the Ground backing up is at most −40): two phases, D = all of its travel: passes.
    const v = ruleSpeeds(100, (i) => (i <= 12 ? 100 : -40));
    const asked = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: v[i - 1], speed: v[i - 1], asked: i <= 12 ? 1 : -1 })));
    expect(asked).toMatchObject({ phases: 2, measured: sum(v.map(Math.abs)), ok: true });
  });

  it("a dragon bouncing between two walls fails: wall collisions never start a phase", () => {
    // Turned round at each wall 1 m apart by the wall (the input asks for forwards throughout): 5
    // ticks at 200 mm/tick, touching the wall on the tick it turns, ten legs. Travel 10 m; it ends
    // where it began.
    const r = judgeWindow(
      window(GROUND, (i) => {
        const leg = Math.floor((i - 1) / 5);
        const dir = leg % 2 === 0 ? 1 : -1;
        return { dx: 0, dz: 200 * dir, speed: 200, contact: i % 5 === 0, asked: 1 };
      }),
    );
    expect(r.judged).toBe(true);
    expect(r.eFree + r.eContact).toBe(10_000);
    expect(r.displacement2).toBe(0);
    expect(r).toMatchObject({ phases: 1, measured: 0, ok: false });
    // The same with the speed reversing at each wall (thrown back by it) while the input asks for
    // forwards: still one phase, and it fails.
    const thrown = judgeWindow(window(GROUND, (i) => ((Math.floor((i - 1) / 5) % 2 === 0 ? { dx: 0, dz: 40, speed: 40, contact: i % 5 === 0, asked: 1 } : { dx: 0, dz: -40, speed: -40, contact: i % 5 === 0, asked: 1 }))));
    expect(thrown).toMatchObject({ judged: true, ok: false, reversal: true, phases: 1 });
  });

  it("turning round with the input while held in place (pinned between walls) fails", () => {
    // The input turns the dragon round every 12 ticks (forwards ↔ backing up, under the speed rules),
    // but it never gets anywhere: every phase has displacement 0.
    const v = ruleSpeeds(100, (i) => (Math.floor((i - 1) / 12) % 2 === 0 ? -40 : 100));
    const r = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: 0, speed: v[i - 1], contact: true, asked: Math.floor((i - 1) / 12) % 2 === 0 ? -1 : 1 })));
    expect(r.phases).toBeGreaterThan(2);
    expect(r).toMatchObject({ judged: true, ok: false, measured: 0 });
  });

  it("rocking back and forth with the input in a pocket fails", () => {
    // Turned round by the input every 10 ticks (under the speed rules), getting only 2 mm each tick
    // whatever its speed.
    const ask = (i: number) => (Math.floor((i - 1) / 10) % 2 === 0 ? 1 : -1);
    const v = ruleSpeeds(0, (i) => 100 * ask(i));
    const r = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: 2 * Math.sign(v[i - 1]), speed: v[i - 1], contact: true, asked: ask(i) })));
    expect(r.phases).toBeGreaterThan(2);
    expect(r.measured).toBeLessThanOrEqual(100); // against 0.2 × 1,136 = 227 mm needed
    expect(r).toMatchObject({ judged: true, ok: false });
  });

  it("a phase ends where the dragon turns round, not where the input changes", () => {
    // Forwards at 160 mm/tick, the input asks for backing up at tick 11: it brakes (8 per tick) for
    // 20 ticks, still going forwards, then backs up (speeding up at 6). The phase boundary is the
    // turning point, so the braking distance counts with the first phase.
    const v = ruleSpeeds(160, (i) => (i <= 10 ? 160 : -40));
    expect(v.indexOf(0)).toBe(29); // stopped on tick 30, after 20 ticks of braking
    const r = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: v[i - 1], speed: v[i - 1], asked: i <= 10 ? 1 : -1 })));
    const forwards = sum(v.filter((x) => x > 0));
    const back = -sum(v.filter((x) => x < 0));
    expect(r).toMatchObject({ judged: true, phases: 2, measured: forwards + back, ok: true });
  });

  // The independent review of v5: a collision must never be taken for a reversal the input drove,
  // even when the input already asks for the direction the collision throws the dragon.
  it("a wall that throws the dragon back while the input asks to back up does not start a phase", () => {
    // Forwards at 100; the input asks to back up from tick 11; braking at 8 (still forwards); on
    // tick 16 it hits a wall that throws it back at −40 (a change the speed rules never make), with
    // the input still asking to back up; it carries on backing up at −40 (the rules hold −40).
    const speed = (i: number) => (i <= 10 ? 100 : i <= 15 ? 100 - 8 * (i - 10) : -40);
    const asked = (i: number) => (i <= 10 ? 1 : -1);
    const r = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: speed(i), speed: speed(i), contact: i === 16, asked: asked(i), ruled: i !== 16 })));
    const fwd = 10 * 100 + (92 + 84 + 76 + 68 + 60);
    const back = 35 * 40;
    expect(r).toMatchObject({ judged: true, reversal: true, phases: 1, measured: Math.abs(fwd - back) });
    // One phase from start to end: 20 mm, far short of half its travel: fails. (Taken for a turn
    // the input drove, two phases would have measured 2,780 mm and passed.)
    expect(r.ok).toBe(false);
    // The tick-by-tick reading: the turn the input asked for stops being "by the rules" at the wall.
    const st = newTurnState();
    const turned: number[] = [];
    for (let i = 1; i <= WINDOW; i++) if (turnStep(st, speed(i), asked(i), i !== 16)) turned.push(i);
    expect(turned).toEqual([]);
  });

  it("at low speed too: a collision taking the speed from +8 to −6 is not a turn the input drove", () => {
    // Braking under the rules (the input asking to back up) down to +8; then a collision changes the
    // speed to −6 in one tick. The Ground rules never do that (crossing zero, braking stops at 0 for
    // that tick: +8 → 0 → −6), so however small the change, it is not the rules': no phase.
    const v = [...ruleSpeeds(48, (i) => (i <= 5 ? -40 : -40)).slice(0, 5)]; // 40, 32, 24, 16, 8
    expect(v).toEqual([40, 32, 24, 16, 8]);
    const speeds = [...v, -6, ...ruleSpeeds(-6, () => -40).slice(0, WINDOW - 6)];
    const thrown = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: speeds[i - 1], speed: speeds[i - 1], contact: i === 6, asked: -1, ruled: i !== 6 })));
    expect(thrown).toMatchObject({ judged: true, reversal: true, phases: 1 });
    // The same speeds where the rules made them (+8 → 0 → −6, no collision) do start a phase.
    const rules = [...v, ...ruleSpeeds(8, () => -40).slice(0, WINDOW - 5)];
    expect(rules.slice(4, 7)).toEqual([8, 0, -6]);
    const driven = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: rules[i - 1], speed: rules[i - 1], asked: -1 })));
    expect(driven).toMatchObject({ judged: true, reversal: true, phases: 2 });
  });

  it("the return from a collision-induced reversal does not start a phase either", () => {
    // As above, the wall throws the dragon back on tick 16 while the input asks to back up; then on
    // tick 26 the input asks for forwards again, and it brakes and turns round under the speed rules.
    const v: number[] = [];
    let s = 100;
    for (let i = 1; i <= WINDOW; i++) {
      s = i <= 10 ? 100 : i <= 15 ? 100 - 8 * (i - 10) : i === 16 ? -40 : i <= 25 ? -40 : towardSpeed(s, 100, 6, 8);
      v.push(s);
    }
    const asked = (i: number) => (i <= 10 ? 1 : i <= 25 ? -1 : 1);
    const r = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: v[i - 1], speed: v[i - 1], contact: i === 16, asked: asked(i), ruled: i !== 16 })));
    expect(v.some((x, k) => k > 25 && x > 0)).toBe(true); // it did turn back to forwards
    expect(r).toMatchObject({ judged: true, reversal: true, phases: 1 });
    // Also when the input asked for forwards throughout (thrown back, then returning by the rules).
    const w: number[] = [];
    s = 100;
    for (let i = 1; i <= WINDOW; i++) {
      s = i <= 10 ? 100 : i === 11 ? -40 : towardSpeed(s, 100, 6, 8);
      w.push(s);
    }
    const r2 = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: w[i - 1], speed: w[i - 1], contact: i === 11, asked: 1, ruled: i !== 11 })));
    expect(r2).toMatchObject({ judged: true, reversal: true, phases: 1 });
  });

  it("a collision that stops the dragon dead is not part of a turn the input drove, though it backs up after", () => {
    // The input asks to back up from tick 11; on tick 13 a wall stops it dead (84 → 0 in one tick,
    // not the rules'); it then backs up under the speed rules. The effect of the collision lasts
    // beyond the contact tick: the reversal is still not one the input drove.
    const v: number[] = [];
    let s = 100;
    for (let i = 1; i <= WINDOW; i++) {
      s = i <= 10 ? 100 : i <= 12 ? s - 8 : i === 13 ? 0 : towardSpeed(s, -40, 6, 8);
      v.push(s);
    }
    const r = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: v[i - 1], speed: v[i - 1], contact: i === 13, asked: i <= 10 ? 1 : -1, ruled: i !== 13 })));
    expect(r).toMatchObject({ judged: true, reversal: true, phases: 1 });
  });

  it("a speed the rules hold (falling) before braking under the rules still makes a turn the input drove", () => {
    // Asked to back up while falling at 130 (the speed held for 10 ticks), then landing and braking
    // at 8 and backing up at 6: the turning point is one the input drove.
    const st = newTurnState();
    turnStep(st, 130, 1, true); // travelling forwards, asking for forwards
    const turned: number[] = [];
    let p = 130;
    for (let i = 1; i <= 40; i++) {
      const v = i <= 10 ? 130 : towardSpeed(p, -40, 6, 8);
      if (turnStep(st, v, -1, true)) turned.push(i); // held while falling, then the Ground rules
      p = v;
    }
    expect(turned).toEqual([28]); // 130 − 8 × 17 = −6: through zero on tick 28
  });

  it("a turn that began in the previous window is judged whole", () => {
    // The window starts mid-turn: braking forwards, asked to back up since before the window.
    const v = ruleSpeeds(60, () => -40);
    const st = { travel: 1, asked: -1, clean: true };
    const samples = window(GROUND, (i) => ({ dx: 0, dz: v[i - 1], speed: v[i - 1], asked: -1 }));
    samples[0] = { ...samples[0], speed: 60, turn: st };
    expect(judgeWindow(samples)).toMatchObject({ phases: 2, ok: true });
    // …and when a wall interfered before the window began, the turn is not one the input drove.
    samples[0] = { ...samples[0], turn: { ...st, clean: false } };
    expect(judgeWindow(samples)).toMatchObject({ phases: 1 });
  });

  it("pinned while backing up fails; backing up freely in a straight line passes", () => {
    const pinned = judgeWindow(window(GROUND, () => ({ dx: 0, dz: 0, speed: -40, contact: true })));
    expect(pinned).toMatchObject({ judged: true, ok: false, eContact: 2_000 });
    const back = judgeWindow(window(GROUND, () => ({ dx: 0, dz: -40, speed: -40 })));
    expect(back).toMatchObject({ judged: true, ok: true, eFree: 2_000 });
  });

  it("a window that stops making progress after a reversal fails", () => {
    // Forwards, then backing up (asked for by the input, under the speed rules), held in place
    // throughout: two phases of 0.
    const v = ruleSpeeds(100, (i) => (i <= 10 ? 100 : -40));
    const r = judgeWindow(window(GROUND, (i) => ({ dx: 0, dz: 0, speed: v[i - 1], contact: true, asked: i <= 10 ? 1 : -1 })));
    expect(r).toMatchObject({ judged: true, ok: false, eContact: sum(v.map(Math.abs)), phases: 2, measured: 0 });
  });

  it("windows that change mode, or are spent falling, are not judged (falls are covered by B8)", () => {
    const mixed = window(GROUND, () => ({ dx: 0, dz: 0, speed: 100 }));
    mixed[30] = { ...mixed[30], mode: AIR };
    expect(judgeWindow(mixed).judged).toBe(false);
    expect(judgeWindow(window(2, () => ({ dx: 0, dz: 0, speed: 100 }))).judged).toBe(false);
  });

  it("in the air, climbing counts as progress; on the ground only horizontal movement does", () => {
    const climb = (mode: number) => judgeWindow(window(mode, () => ({ dx: 0, dz: 0, dy: 240, speed: 100 })));
    expect(climb(AIR).ok).toBe(true);
    expect(climb(GROUND).ok).toBe(false);
  });
});
