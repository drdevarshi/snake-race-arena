/**
 * B7 (C3) with the actual engine: reversals and collisions as the engine produces them, read the way
 * the stress checker reads them (contact, the direction the input asks for, and whether the speed
 * is exactly the speed rules'), then judged by the B7 judge.
 */
import { describe, expect, it } from "vitest";
import { NEUTRAL, type InputFrame } from "./controls";
import { FLIGHT, HEAD_RADIUS, stepFlight, type FlightState } from "./flight";
import { surfaceAt } from "./ground";
import { createWorldFlight, MODE, stepWorld } from "./movement";
import { judgeWindow, newTurnState, turnStep, WINDOW, type TickSample } from "./stuck";
import { speedByRules } from "./testkit/speedRules";
import { SANDBOX, SANDBOX_V2 as W } from "./world";

const SIZE = 12 as const;
const R = HEAD_RADIUS[SIZE];
const P = W.pillars[0];

/** A head in `mode` just short of pillar P's side (gap mm), heading straight at its centre (+x). */
function atPillar(mode: number, speed: number, gap: number): FlightState {
  const s = createWorldFlight(W, 2);
  const x = P.x - P.r - R - gap;
  Object.assign(s, { x, z: P.z, yaw: 16_384, speed, mode, vy: 0 });
  s.y = mode === MODE.ground ? surfaceAt(W, x, P.z, 200_000, R, true).top + R : 5_000;
  return s;
}

/** Runs the actual engine for WINDOW ticks and samples it as the stress checker does. */
function run(s: FlightState, input: (i: number) => InputFrame): { samples: TickSample[]; contacts: number[]; notRuled: number } {
  const samples: TickSample[] = [{ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact: false }];
  const contacts: number[] = [];
  let notRuled = 0;
  for (let i = 1; i <= WINDOW; i++) {
    const prev = { ...s };
    const inp = input(i);
    stepWorld(s, inp, { world: W, size: SIZE, rules: 2 });
    const ruled = s.speed === speedByRules(prev, inp);
    if (!ruled) notRuled++;
    const contact = s.contacts !== prev.contacts;
    if (contact) contacts.push(i);
    samples.push({ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact, asked: inp.boost ? 1 : Math.sign(inp.throttle), ruled });
  }
  return { samples, contacts, notRuled };
}

/** Ticks on which the travel turned round, and those the judge takes as turns the input drove. */
function turns(samples: TickSample[]): { crossings: number[]; driven: number[] } {
  const st = newTurnState();
  st.travel = Math.sign(samples[0].speed);
  const crossings: number[] = [];
  const driven: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    const b = Math.sign(samples[i].speed);
    if (b !== 0 && st.travel !== 0 && b !== st.travel) crossings.push(i);
    if (turnStep(st, samples[i].speed, samples[i].asked ?? 0, samples[i].ruled === true)) driven.push(i);
  }
  return { crossings, driven };
}

const back: InputFrame = { ...NEUTRAL, throttle: -8 };
const fwd: InputFrame = { ...NEUTRAL, throttle: 8 };

describe("B7 (C3) with the actual engine: collisions never change the speed", () => {
  it("into a pillar at low and high speed, Air and Ground, any input: every tick's speed is the speed rules'", () => {
    let withContact = 0;
    for (const mode of [MODE.air, MODE.ground])
      for (const speed of [8, 40, 100, -40])
        for (const thr of [0, 8, -8]) {
          const s = atPillar(mode, speed, speed > 0 ? 0 : -(2 * P.r + 2 * R)); // backing runs start beyond it
          if (speed < 0) Object.assign(s, { yaw: 49_152 }); // backing toward the pillar
          const r = run(s, () => ({ ...NEUTRAL, throttle: thr }));
          expect(r.notRuled).toBe(0);
          if (r.contacts.length) withContact++;
        }
    expect(withContact).toBeGreaterThan(10); // most of the 24 cases hit the pillar
  });
});

describe("B7 (C3) with the actual engine: low-speed reversals at a wall", () => {
  it("Ground: at +8 into a pillar with backing up already asked for, the turn is the rules' (+8 → 0 → −6), at the turning point, not at the contact", () => {
    // Touching the pillar at 16 with backing up asked for: tick 1 brakes to 8 and presses 8 mm into
    // it (contact); tick 2 brakes to 0; tick 3 backs away at −6.
    const r = run(atPillar(MODE.ground, 16, 0), () => back);
    expect(r.notRuled).toBe(0);
    expect(r.contacts[0]).toBe(1);
    expect(r.samples.slice(1, 5).map((t) => t.speed)).toEqual([8, 0, -6, -12]);
    const t = turns(r.samples);
    expect(t.crossings).toEqual([3]);
    expect(t.driven).toEqual([3]); // the speed rules turned it, as asked
    expect(judgeWindow(r.samples)).toMatchObject({ phases: 2 });
  });

  it("Ground: the same contact with the speed changed by something else (+8 → −6 in one tick) starts no phase", () => {
    // What the engine never does, injected: tick 2's speed taken from +8 straight to −6 (the rules
    // give 0), the input asking to back up throughout; the following ticks are the engine's own.
    const r = run(atPillar(MODE.ground, 16, 0), () => back);
    const injected = r.samples.map((t, i) => (i === 2 ? { ...t, speed: -6, ruled: false } : t));
    const t = turns(injected);
    expect(t.crossings).toEqual([2]);
    expect(t.driven).toEqual([]);
    expect(judgeWindow(injected).phases).toBe(1);
  });

  it("Air: at +8 into a pillar with backing up asked for, the M2a rules turn it at 8 (+8 → 0 → −8); injected +8 → −6 starts no phase", () => {
    const r = run(atPillar(MODE.air, 16, 0), () => back);
    expect(r.notRuled).toBe(0);
    expect(r.contacts[0]).toBe(1);
    expect(r.samples.slice(1, 5).map((t) => t.speed)).toEqual([8, 0, -8, -16]);
    expect(turns(r.samples).driven).toEqual([3]);
    expect(judgeWindow(r.samples)).toMatchObject({ phases: 2 });
    const injected = r.samples.map((t, i) => (i === 2 ? { ...t, speed: -6, ruled: false } : t));
    expect(turns(injected).driven).toEqual([]);
    expect(judgeWindow(injected).phases).toBe(1);
  });

  it("Air: the automatic return after an injected collision-induced reversal starts no phase", () => {
    // Air, the input asking for forwards: a collision (injected) throws the speed from +40 to −40 on
    // tick 5; then the actual engine, from that state, returns to forwards under the M2a rules.
    const s = atPillar(MODE.air, 40, 400);
    const samples: TickSample[] = [{ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact: false }];
    for (let i = 1; i <= WINDOW; i++) {
      const prev = { ...s };
      stepWorld(s, fwd, { world: W, size: SIZE, rules: 2 });
      let ruled = s.speed === speedByRules(prev, fwd);
      if (i === 5) {
        s.speed = -40;
        ruled = false;
      }
      samples.push({ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact: i === 5 || s.contacts !== prev.contacts, asked: 1, ruled });
    }
    const t = turns(samples);
    expect(t.crossings.length).toBe(2);
    expect(t.driven).toEqual([]);
    expect(judgeWindow(samples).phases).toBe(1);
  });

  it("Ground and Air: pressing on into the pillar (no turn asked for), the contacts and the steering along it start no phase, and the speed never changes sign", () => {
    for (const mode of [MODE.ground, MODE.air]) {
      const r = run(atPillar(mode, 100, 0), () => NEUTRAL);
      expect(r.contacts.length).toBeGreaterThan(10);
      expect(r.notRuled).toBe(0);
      expect(r.samples.every((t) => t.speed === 100)).toBe(true);
      expect(judgeWindow(r.samples).phases).toBe(1);
    }
  });

  it("Ground: the automatic return after an injected collision-induced reversal starts no phase", () => {
    // Ground, the input asking for forwards: a collision (injected) throws the speed from +40 to −40
    // on tick 5; then the actual engine, from that state, returns to forwards under the rules.
    const s = atPillar(MODE.ground, 40, 400);
    const samples: TickSample[] = [{ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact: false }];
    for (let i = 1; i <= WINDOW; i++) {
      const prev = { ...s };
      stepWorld(s, fwd, { world: W, size: SIZE, rules: 2 });
      let ruled = s.speed === speedByRules(prev, fwd);
      if (i === 5) {
        s.speed = -40; // the injected throw
        ruled = false;
      }
      samples.push({ x: s.x, y: s.y, z: s.z, speed: s.speed, mode: s.mode, contact: i === 5 || s.contacts !== prev.contacts, asked: 1, ruled });
    }
    const t = turns(samples);
    expect(t.crossings.length).toBe(2); // thrown back, then back to forwards
    expect(t.driven).toEqual([]);
    expect(judgeWindow(samples).phases).toBe(1);
  });
});

describe("B7 (C3) with the actual engine: Air reversals follow the unchanged M2a rules", () => {
  it("forwards → backing up: braking and speeding up backwards at 8; one phase boundary at the turning point", () => {
    const s = createWorldFlight(W, 2);
    Object.assign(s, { x: 150_000, y: 20_000, z: 150_000, yaw: 32_768, speed: 100 });
    const r = run(s, () => back);
    expect(r.notRuled).toBe(0);
    const v = r.samples.slice(1).map((t) => t.speed);
    expect(v.slice(0, 14)).toEqual([92, 84, 76, 68, 60, 52, 44, 36, 28, 20, 12, 4, -4, -12]);
    expect(turns(r.samples).driven).toEqual([13]);
    expect(judgeWindow(r.samples)).toMatchObject({ phases: 2, ok: true });
  });

  it("backing up → forwards: braking and speeding up forwards at 6; one phase boundary at the turning point", () => {
    const s = createWorldFlight(W, 2);
    Object.assign(s, { x: 150_000, y: 20_000, z: 150_000, yaw: 32_768, speed: -100 });
    const r = run(s, () => fwd);
    expect(r.notRuled).toBe(0);
    const v = r.samples.slice(1).map((t) => t.speed);
    expect(v.slice(0, 18)).toEqual([-94, -88, -82, -76, -70, -64, -58, -52, -46, -40, -34, -28, -22, -16, -10, -4, 2, 8]);
    expect(turns(r.samples).driven).toEqual([17]);
    expect(judgeWindow(r.samples)).toMatchObject({ phases: 2, ok: true });
  });

  it("the original M2a engine (version 1) turns round with exactly the same speeds", () => {
    for (const [start, input] of [
      [100, back],
      [-100, fwd],
    ] as const) {
      const v1 = createWorldFlight(SANDBOX, 1);
      Object.assign(v1, { x: 150_000, y: 20_000, z: 150_000, yaw: 32_768, speed: start });
      const v2 = createWorldFlight(W, 2);
      Object.assign(v2, { x: 150_000, y: 20_000, z: 150_000, yaw: 32_768, speed: start });
      for (let i = 0; i < WINDOW; i++) {
        const before = { ...v1 };
        stepFlight(v1, input, { world: SANDBOX, size: SIZE });
        stepWorld(v2, input, { world: W, size: SIZE, rules: 2 });
        expect(v1.speed).toBe(speedByRules({ ...before, mode: MODE.air }, input));
        expect(v2.speed).toBe(v1.speed);
      }
    }
    expect(FLIGHT.accel).toBe(6);
    expect(FLIGHT.brake).toBe(8);
  });
});
