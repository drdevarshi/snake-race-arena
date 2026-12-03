/**
 * M2b stress test (B4, B7, B8): 10,000 seeded, reproducible 30 s runs on sandbox v2 that mix flying,
 * landing, walking, ramps, the hill, the deck, pillar tops, the steep bank, falling and take-off, at
 * both dragon sizes.
 *
 * Run i uses seed BASE_SEED + i. On a failure the test prints the seed, run, size, tick, mode,
 * position, speeds, heading, input and the run's full input log. To reproduce one run alone:
 *   STRESS_RUN=1234 npx vitest run src/game/world3d/stress2.test.ts
 */
import { describe, expect, it } from "vitest";
import { encodeInput, NEUTRAL, type InputFrame } from "./controls";
import type { FlightState } from "./flight";
import { maxFallTicks, stepWorld } from "./movement";
import { AIR_CLASSES, rules2Checker, type AirClass } from "./testkit/rules2Checks";
import { BASE_SEED, nextGap, nextInput, setupRun } from "./testkit/stressRuns";
export { BASE_SEED };
import { SANDBOX_V2 } from "./world";

const RUNS = Number(process.env.STRESS_RUNS ?? 10_000);
const TICKS = 1500; // 30 s
const W = SANDBOX_V2;
const FALL_LIMIT = maxFallTicks(W);

type Failure = { what: string; tick: number; s: FlightState; input: InputFrame };
const ONLY = process.env.STRESS_RUN !== undefined ? Number(process.env.STRESS_RUN) : null;

/** Runs one stress run; returns its failures (empty when it passes) and its input log. */
export function runOne(i: number) {
  const { r, size, R, s } = setupRun(i);
  const cfg = { world: W, size, rules: 2 as const };
  const failures: Failure[] = [];
  const changes: [number, number][] = [];
  let input: InputFrame = NEUTRAL;
  let nextChange = 0;
  let otherCount = 0; // failures of rules other than B7 "never stuck" (all counted, not only the first 3)
  const fail = (what: string, t: number) => {
    if (!what.startsWith("stuck:")) otherCount++;
    if (failures.length < 3 || process.env.STRESS_ALL) failures.push({ what, tick: t, s: { ...s }, input });
  };
  const checker = rules2Checker(W, R);
  /** The first tick of each Air class in this run (evidence that can be replayed alone). */
  const firstOf: Partial<Record<AirClass, number>> = {};
  /** The first failing B7 window of each kind in this run. */
  const firstStuck: Record<string, number> = {};
  let firstModeFail = -1;

  for (let t = 0; t < TICKS; t++) {
    if (t === nextChange) {
      input = nextInput(r);
      changes.push([t, encodeInput(input)]);
      nextChange = t + nextGap(r);
    }
    const prev = { ...s };
    const contactsBefore = s.contacts;
    stepWorld(s, input, cfg);
    if (process.env.TRACE_RUN && Number(process.env.TRACE_RUN) === i && t >= Number(process.env.TRACE_FROM ?? 0) && t < Number(process.env.TRACE_FROM ?? 0) + Number(process.env.TRACE_N ?? 40)) console.log(`tr t${t} m${s.mode} (${s.x}, ${s.y}, ${s.z}) spd ${s.speed} vy ${s.vy} yaw ${s.yaw} c${s.contacts} in ${JSON.stringify(input)}`);
    const broken = checker.step(prev, s, input, contactsBefore);
    for (const what of broken) fail(what, t);
    if (checker.lastModeWouldFail() && firstModeFail === -1) firstModeFail = t;
    const st = checker.lastStuck();
    if (st !== null && firstStuck[st] === undefined) firstStuck[st] = t;
    const cls = checker.lastAirClass();
    if (cls !== null && firstOf[cls] === undefined) firstOf[cls] = t;
  }
  return { failures, size, log: { version: 2 as const, world: "sandbox-v2" as const, size, ticks: TICKS, changes }, judged: checker.judged(), reversals: checker.reversalWindows(), multiPhase: checker.multiPhaseWindows(), modeExcluded: checker.modeExcluded(), modeWouldFail: checker.modeExcludedWouldFail(), firstModeFail, m2aPush: checker.m2aPushTicks(), airTicks: checker.airTicks(), edgeReverse: checker.edgeReverseTicks(), identical: checker.identicalTicks(), pushOut: checker.maxPushOut(), classes: checker.airClasses(), takeOff: checker.takeOffTicks(), takeOffVertical: checker.takeOffVertical(), causes: checker.exceptionCauses(), exceptionDy: checker.maxExceptionDy(), firstOf, stuck: checker.stuckWindows(), firstStuck, otherCount };
}

function report(i: number, res: ReturnType<typeof runOne>): string {
  // Every failure recorded for the run (the first 3, or all with STRESS_ALL), each with its state.
  return [
    ...res.failures.flatMap((f) => [
      `FAILED run ${i} (seed ${BASE_SEED + i}, size ${res.size} m) at tick ${f.tick}: ${f.what}`,
      `  mode ${f.s.mode}, position (${f.s.x}, ${f.s.y}, ${f.s.z}) mm, speed ${f.s.speed}, vy ${f.s.vy}, yaw ${f.s.yaw}, input ${JSON.stringify(f.input)}`,
    ]),
    `  reproduce: STRESS_RUN=${i} npx vitest run src/game/world3d/stress2.test.ts`,
    `  input log: ${JSON.stringify(res.log)}`,
  ].join("\n");
}

describe("M2b stress (B4, B7, B8)", () => {
  it(
    ONLY !== null ? `reproduces run ${ONLY}` : `${RUNS.toLocaleString("en")} seeded 30 s runs mixing flying, landing, walking and falling pass every rule`,
    () => {
      console.log(`stress: base seed ${BASE_SEED}; longest possible fall ${FALL_LIMIT} ticks`);
      const runs = ONLY !== null ? [ONLY] : Array.from({ length: RUNS }, (_, i) => i);
      const failed: string[] = [];
      let judged = 0;
      let m2aPush = 0;
      let airTicks = 0;
      let edgeReverse = 0;
      let identical = 0;
      let reversals = 0;
      let multiPhase = 0;
      let modeExcl = 0;
      let modeFail = 0;
      let modeFailRuns = 0;
      let modeFailExample = "";
      let pushOut = 0;
      let takeOff = 0;
      let takeOffVertical = 0;
      const causes: Record<string, number> = {};
      let exceptionDy = 0;
      const classes = Object.fromEntries(AIR_CLASSES.map((c) => [c, 0])) as Record<AirClass, number>;
      const example: Partial<Record<AirClass, string>> = {};
      let failedRuns = 0;
      let otherRuns = 0;
      let otherFailures = 0;
      const stuck: Record<string, number> = {};
      const stuckRuns: Record<string, number> = {};
      const stuckExample: Record<string, string> = {};
      for (const i of runs) {
        const res = runOne(i);
        judged += res.judged;
        m2aPush += res.m2aPush;
        airTicks += res.airTicks;
        edgeReverse += res.edgeReverse;
        identical += res.identical;
        reversals += res.reversals;
        multiPhase += res.multiPhase;
        modeExcl += res.modeExcluded;
        modeFail += res.modeWouldFail;
        if (res.modeWouldFail) {
          modeFailRuns++;
          if (!modeFailExample) modeFailExample = `run ${i} (seed ${BASE_SEED + i}, ${res.size} m) window ending at tick ${res.firstModeFail}`;
        }
        pushOut = Math.max(pushOut, res.pushOut);
        takeOff += res.takeOff;
        takeOffVertical += res.takeOffVertical;
        for (const [k, v] of Object.entries(res.causes)) causes[k] = (causes[k] ?? 0) + v;
        exceptionDy = Math.max(exceptionDy, res.exceptionDy);
        for (const c of AIR_CLASSES) {
          classes[c] += res.classes[c];
          if (example[c] === undefined && res.firstOf[c] !== undefined) example[c] = `run ${i} (seed ${BASE_SEED + i}, ${res.size} m) tick ${res.firstOf[c]}`;
        }
        for (const [k, v] of Object.entries(res.stuck)) {
          stuck[k] = (stuck[k] ?? 0) + v;
          stuckRuns[k] = (stuckRuns[k] ?? 0) + 1;
          if (stuckExample[k] === undefined) stuckExample[k] = `run ${i} (seed ${BASE_SEED + i}, ${res.size} m) window ending at tick ${res.firstStuck[k]}`;
        }
        if (res.failures.length) {
          failedRuns++;
          if (res.otherCount) {
            otherRuns++;
            otherFailures += res.otherCount;
          }
          if (process.env.STRESS_KINDS) for (const f of res.failures) console.log(`KIND ${f.what.replace(/-?[0-9]+/g, "#")} | mode ${f.s.mode}`);
          if (process.env.STRESS_SUMMARY) console.log(`SUM run ${i} size ${res.size} ${res.failures[0].what.replace(/[0-9]+/g, "#")} mode ${res.failures[0].s.mode} at (${Math.round(res.failures[0].s.x / 1000)}, ${Math.round(res.failures[0].s.y / 1000)}, ${Math.round(res.failures[0].s.z / 1000)})`);
          if (failed.length < 5) failed.push(report(i, res));
        }
      }
      if (failed.length) console.log(failed.join("\n\n"));
      console.log(`stress: ${judged.toLocaleString("en")} one-second windows judged for "never stuck", ${reversals.toLocaleString("en")} of them with a reversal (forwards ↔ backing up), ${multiPhase.toLocaleString("en")} of them split into movement phases at a turn the input drove (C3)`);
      // Every Air tick in exactly one class; the classes add up to all Air ticks.
      const total = AIR_CLASSES.reduce((a, c) => a + classes[c], 0);
      console.log(`stress: ${airTicks.toLocaleString("en")} Air ticks (${takeOff.toLocaleString("en")} of them take-off ticks), in mutually exclusive classes:`);
      for (const c of AIR_CLASSES) console.log(`stress:   ${c.padEnd(18)} ${classes[c].toLocaleString("en").padStart(10)}   first: ${example[c] ?? "none"}`);
      console.log(`stress:   ${"total".padEnd(18)} ${total.toLocaleString("en").padStart(10)}`);
      console.log(`stress: approved B4 (a) exception (M2a's own collision moved the head vertically): ${m2aPush.toLocaleString("en")} ticks (m2aVertical + reversingVertical), largest move beyond the vertical speed ${exceptionDy} mm, ${takeOffVertical.toLocaleString("en")} of them take-off ticks (M2a's floor lifting the head over rising ground); listed reversing exception: ${edgeReverse.toLocaleString("en")} ticks (reversing + reversingVertical); identical to M2a: ${identical.toLocaleString("en")} (m2a + m2aVertical)`);
      console.log(`stress: approved exception by M2a surface: ${Object.entries(causes).map(([k, v]) => `${k} ${v.toLocaleString("en")}`).join(", ")}`);
      expect(total).toBe(airTicks);
      console.log(`stress: largest horizontal push-out beyond a tick's own travel ${Math.round(pushOut)} mm (limit: the head's diameter)`);
      console.log(`stress: report only (B7 c leaves these out: "entirely in Air or entirely in Ground; falling is covered by B8"): ${modeExcl.toLocaleString("en")} windows with E ≥ 1 m left out because they are mixed or falling; measured in 3D against the same threshold, ${modeFail.toLocaleString("en")} would fail, in ${modeFailRuns.toLocaleString("en")} runs${modeFailExample ? ` (first: ${modeFailExample})` : ""}`);
      console.log(`stress: B7 windows failing "never stuck": ${Object.keys(stuck).length ? Object.entries(stuck).map(([k, v]) => `${k}: ${v.toLocaleString("en")} windows in ${stuckRuns[k].toLocaleString("en")} runs (first: ${stuckExample[k]})`).join("; ") : "none"}`);
      console.log(`stress: RESULT ${failedRuns === 0 ? "PASS" : "FAIL"}: ${failedRuns.toLocaleString("en")} of ${runs.length.toLocaleString("en")} runs failed at least one rule (first ${failed.length} shown in full above); failures of rules other than B7 "never stuck": ${otherFailures.toLocaleString("en")} in ${otherRuns.toLocaleString("en")} runs`);
      expect(failed).toEqual([]);
    },
    900_000,
  );
});
