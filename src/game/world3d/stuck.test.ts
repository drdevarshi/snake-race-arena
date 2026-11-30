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

  it("windows that switch between forwards and backing up are not judged", () => {
    const r = judgeWindow(window(GROUND, (i) => (i <= 25 ? { dx: 0, dz: 100, speed: 100 } : { dx: 0, dz: -40, speed: -40 })));
    expect(r.judged).toBe(false);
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
