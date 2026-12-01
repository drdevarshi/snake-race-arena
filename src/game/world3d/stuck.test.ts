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

  it("reversals are judged too: own speed counts with its sign (no exemption)", () => {
    // 25 ticks forwards at 100 mm/tick, then 25 ticks backing at 40 mm/tick along the
    // same line: E = 2,500 − 1,000 = 1,500 mm, required 750 mm; it ends 1,500 mm from the start.
    const straight = judgeWindow(window(GROUND, (i) => (i <= 25 ? { dx: 0, dz: 100, speed: 100 } : { dx: 0, dz: -40, speed: -40 })));
    expect(straight).toMatchObject({ judged: true, ok: true, reversal: true, eFree: 1_500 });
    // The same speeds but pinned while backing (no movement on those ticks, in contact): E_free
    // 2,500, E_contact −1,000 → required |1,250 − 200| = 1,050 mm; it still ends 2,500 mm away.
    const pinnedBack = judgeWindow(window(GROUND, (i) => (i <= 25 ? { dx: 0, dz: 100, speed: 100 } : { dx: 0, dz: 0, speed: -40, contact: true })));
    expect(pinnedBack).toMatchObject({ judged: true, ok: true, reversal: true });
    // Pinned the whole time while backing up fails, exactly as when pinned going forwards.
    const pinned = judgeWindow(window(GROUND, () => ({ dx: 0, dz: 0, speed: -40, contact: true })));
    expect(pinned).toMatchObject({ judged: true, ok: false });
    // Backing up freely in a straight line covers what it should.
    const back = judgeWindow(window(GROUND, () => ({ dx: 0, dz: -40, speed: -40 })));
    expect(back).toMatchObject({ judged: true, ok: true, eFree: -2_000 });
    // Forwards and then back to about where it started covers less than 1 m on balance: not judged
    // (as for any window whose own speed adds up to under 1 m).
    const outAndBack = judgeWindow(window(GROUND, (i) => (i <= 10 ? { dx: 0, dz: 100, speed: 100 } : { dx: 0, dz: -25, speed: -25 })));
    expect(outAndBack.judged).toBe(false);
  });

  it("a window that stops making progress after a reversal fails", () => {
    // Forwards 20 ticks, then backing up but held in place (contact) — net own speed 2,000 − 1,200.
    const r = judgeWindow(window(GROUND, (i) => (i <= 20 ? { dx: 0, dz: 0, speed: 100, contact: true } : { dx: 0, dz: 0, speed: -40, contact: true })));
    expect(r.judged).toBe(false); // |E| = 800 mm < 1 m
    const r2 = judgeWindow(window(GROUND, (i) => (i <= 40 ? { dx: 0, dz: 0, speed: 100, contact: true } : { dx: 0, dz: 0, speed: -40, contact: true })));
    expect(r2).toMatchObject({ judged: true, ok: false }); // |E| = 3,600 mm, moved 0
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
