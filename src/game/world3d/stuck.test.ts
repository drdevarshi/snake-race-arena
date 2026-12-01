/** B7: the "never stuck" window judge used by the stress test is itself tested. */
import { describe, expect, it } from "vitest";
import { judgeWindow, WINDOW, type TickSample } from "./stuck";

const GROUND = 1;
const AIR = 0;

/** Builds a window by stepping a head: `move(i)` gives tick i's displacement, speed and contact. */
function window(mode: number, move: (i: number) => { dx: number; dz: number; dy?: number; speed: number; contact?: boolean }): TickSample[] {
  const samples: TickSample[] = [{ x: 0, y: 1_000, z: 0, speed: 0, mode, contact: false }];
  let { x, y, z } = samples[0];
  for (let i = 1; i <= WINDOW; i++) {
    const m = move(i);
    x += m.dx;
    y += m.dy ?? 0;
    z += m.dz;
    samples.push({ x, y, z, speed: m.speed, mode, contact: m.contact ?? false });
  }
  return samples;
}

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

  it("travel is a distance: backing up adds to it and never cancels travel forwards", () => {
    // 25 ticks forwards at 100 mm/tick, then 25 backing at 40: E_free = 2,500 + 1,000 = 3,500 mm.
    const r = judgeWindow(window(GROUND, (i) => (i <= 25 ? { dx: 0, dz: 100, speed: 100 } : { dx: 0, dz: -40, speed: -40 })));
    expect(r).toMatchObject({ judged: true, reversal: true, eFree: 3_500, eContact: 0, required10: 17_500 });
    // It ends 1,500 mm from the start, short of the 1,750 mm needed: it fails, though nothing held it.
    expect(r.ok).toBe(false);
  });

  it("equal travel forwards and back, ending near the start, fails", () => {
    // 25 ticks forwards and 25 back at 100 mm/tick along the same line: E = 5,000 mm, moved 0.
    const r = judgeWindow(window(GROUND, (i) => (i <= 25 ? { dx: 0, dz: 100, speed: 100 } : { dx: 0, dz: -100, speed: -100 })));
    expect(r).toMatchObject({ judged: true, ok: false, reversal: true, eFree: 5_000 });
    // In the air too (3D), with a little net movement left over.
    const air = judgeWindow(window(AIR, (i) => (i <= 25 ? { dx: 0, dz: 300, speed: 300 } : { dx: 0, dz: -280, speed: -280 })));
    expect(air).toMatchObject({ judged: true, ok: false, reversal: true });
  });

  it("a dragon bouncing between two walls fails", () => {
    // Turned round at each wall 1 m apart: 5 ticks at 200 mm/tick, touching the wall on the tick it
    // turns, then back the other way, ten legs. Travel 10 m; it ends where it began.
    const r = judgeWindow(
      window(GROUND, (i) => {
        const leg = Math.floor((i - 1) / 5);
        const dir = leg % 2 === 0 ? 1 : -1;
        return { dx: 0, dz: 200 * dir, speed: 200, contact: i % 5 === 0 };
      }),
    );
    expect(r.judged).toBe(true);
    expect(r.eFree + r.eContact).toBe(10_000);
    expect(r.displacement2).toBe(0);
    expect(r.ok).toBe(false);
    // The same with the speed reversing at each wall (backing between them) fails too.
    const backing = judgeWindow(window(GROUND, (i) => ((Math.floor((i - 1) / 5) % 2 === 0 ? { dx: 0, dz: 40, speed: 40, contact: i % 5 === 0 } : { dx: 0, dz: -40, speed: -40, contact: i % 5 === 0 }))));
    expect(backing).toMatchObject({ judged: true, ok: false, reversal: true });
  });

  it("pinned while backing up fails; backing up freely in a straight line passes", () => {
    const pinned = judgeWindow(window(GROUND, () => ({ dx: 0, dz: 0, speed: -40, contact: true })));
    expect(pinned).toMatchObject({ judged: true, ok: false, eContact: 2_000 });
    const back = judgeWindow(window(GROUND, () => ({ dx: 0, dz: -40, speed: -40 })));
    expect(back).toMatchObject({ judged: true, ok: true, eFree: 2_000 });
  });

  it("a window that stops making progress after a reversal fails", () => {
    // Forwards 20 ticks, then backing up, held in place throughout: E = 2,000 + 1,200 = 3,200 mm.
    const r = judgeWindow(window(GROUND, (i) => (i <= 20 ? { dx: 0, dz: 0, speed: 100, contact: true } : { dx: 0, dz: 0, speed: -40, contact: true })));
    expect(r).toMatchObject({ judged: true, ok: false, eContact: 3_200 });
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
