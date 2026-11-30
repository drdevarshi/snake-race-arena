/**
 * Three scripted 60 s test flights (A4). They are inputs only; the engine decides what happens.
 * The debug panel runs the same logs in the browser, so their hashes can be compared with Node's.
 */
import { encodeInput, NEUTRAL, type InputFrame, type InputLog } from "./controls";

type Step = [seconds: number, input: Partial<InputFrame>];

function build(name: string, size: 12 | 20, steps: Step[]): { name: string; log: InputLog } {
  const changes: [number, number][] = [];
  let tick = 0;
  let last = -1;
  for (const [sec, p] of steps) {
    const code = encodeInput({ ...NEUTRAL, ...p });
    if (code !== last) changes.push([tick, code]);
    last = code;
    tick += sec * 50;
  }
  return { name, log: { version: 1, world: "sandbox-v1", size, ticks: 3000, changes } };
}

export const SCRIPTED_FLIGHTS = [
  // Straight under the deck, then a climbing right turn into the tall pillars.
  build("under-deck-and-pillars", 12, [
    [9, { throttle: 4 }],
    [3, { turn: 6, up: true }],
    [6, { throttle: 8 }],
    [4, { turn: -8 }],
    [8, { throttle: 8, down: true }],
    [10, { turn: 4 }],
    [20, { throttle: -8, turn: -4 }],
  ]),
  // Low slalom through the poles and over the hill, big dragon.
  build("poles-and-hill", 20, [
    [2, { down: true }],
    [5, { throttle: 8, turn: -3 }],
    [6, { turn: 8 }],
    [6, { turn: -8, boost: true }],
    [8, { up: true, turn: 2 }],
    [10, { throttle: -8 }],
    [23, { throttle: 6, turn: -2, down: true }],
  ]),
  // Hover, reverse, steep climb and dive, then circle the world edge.
  build("hover-climb-edge", 12, [
    [4, { throttle: -8 }],
    [6, { up: true }],
    [6, { down: true, throttle: 8 }],
    [4, {}],
    [20, { throttle: 8, boost: true, turn: 1 }],
    [20, { turn: -6 }],
  ]),
];

/**
 * Golden hashes of the three flights. Node's tests and the browser's debug panel must both produce
 * exactly these. If engine tuning changes on purpose, update them in the same commit.
 */
export const GOLDEN: Record<string, string> = {
  "under-deck-and-pillars": "460844fa",
  "poles-and-hill": "ef74a4f3",
  "hover-climb-edge": "5938312f",
};

/**
 * M2b (version 2) test flights on sandbox v2, built from tick-based segments. The third was
 * recorded from a simple autopilot (steer to a point, slow down, press Down) and frozen here as
 * plain inputs; the engine decides everything that happens.
 */
type TickStep = [ticks: number, input: Partial<InputFrame>];

function buildV2(name: string, size: 12 | 20, steps: TickStep[], extraTicks = 0): { name: string; log: InputLog } {
  const changes: [number, number][] = [];
  let tick = 0;
  let last = -1;
  for (const [n, p] of steps) {
    const code = encodeInput({ ...NEUTRAL, ...p });
    if (code !== last) changes.push([tick, code]);
    last = code;
    tick += n;
  }
  return { name, log: { version: 2, world: "sandbox-v2", size, ticks: tick + extraTicks, changes } };
}

export const SCRIPTED_FLIGHTS_V2 = [
  // Slow down and land on the floor, settle, walk at 8 m/s, boost to 14, turn, back up, take off.
  buildV2("land-and-walk", 12, [
    [120, { throttle: -8, down: true }],
    [150, {}],
    [150, { throttle: 8 }],
    [100, { boost: true }],
    [120, { throttle: 8, turn: -8 }],
    [100, {}],
    [100, { throttle: -8 }],
    [60, { up: true }],
    [100, {}],
  ]),
  // Land, walk up Ramp A onto the deck, walk off its far edge (a 15 m fall), take off while moving. Big dragon.
  buildV2("ramp-deck-edge-takeoff", 20, [
    [60, { throttle: -8, down: true }],
    [20, {}],
    [1300, { throttle: 8 }],
    [200, {}],
    [40, { throttle: 8, up: true }],
    [100, {}],
  ]),
  // Land on a pillar top, walk off it, walk into the steep bank, take off and land on the bank's face (slides down).
  buildV2("pillar-top-and-steep-bank", 12, [
    [7, {turn: -8, up: true}],
    [11, {turn: -2, up: true}],
    [27, {up: true}],
    [1, {turn: -2, up: true}],
    [46, {up: true}],
    [1, {turn: -2, up: true}],
    [11, {up: true}],
    [23, {}],
    [1, {turn: -2}],
    [25, {}],
    [1, {turn: -2}],
    [8, {}],
    [10, {throttle: -8}],
    [1, {turn: -2, throttle: -8}],
    [19, {throttle: -8}],
    [1, {turn: -2, throttle: -8}],
    [17, {throttle: -8}],
    [14, {}],
    [1, {turn: -2}],
    [33, {}],
    [1, {turn: -2}],
    [18, {}],
    [1, {turn: -2}],
    [15, {}],
    [1, {turn: -2}],
    [11, {}],
    [1, {turn: -2}],
    [9, {}],
    [1, {turn: -2}],
    [6, {}],
    [1, {turn: -2}],
    [5, {}],
    [1, {turn: -2}],
    [2, {}],
    [15, {throttle: -8, down: true}],
    [33, {down: true}],
    [61, {}],
    [167, {throttle: 8}],
    [5, {turn: -8, throttle: 8}],
    [7, {turn: -2, throttle: 8}],
    [46, {throttle: 8}],
    [1, {turn: -2, throttle: 8}],
    [240, {throttle: 8}],
    [1, {turn: -2, throttle: 8}],
    [143, {throttle: 8}],
    [1, {turn: -2, throttle: 8}],
    [89, {throttle: 8}],
    [1, {turn: -2, throttle: 8}],
    [65, {throttle: 8}],
    [1, {turn: -2, throttle: 8}],
    [45, {throttle: 8}],
    [1, {turn: -2, throttle: 8}],
    [26, {throttle: 8}],
    [1, {turn: -2, throttle: 8}],
    [15, {throttle: 8}],
    [1, {turn: -2, throttle: 8}],
    [8, {throttle: 8}],
    [18, {turn: 8}],
    [121, {throttle: 8}],
    [62, {throttle: -8, up: true}],
    [24, {turn: 8, throttle: 1}],
    [49, {turn: 8}],
    [9, {turn: 2}],
    [17, {}],
    [1, {turn: 2}],
    [11, {}],
    [1, {turn: 2}],
    [7, {}],
    [1, {turn: 2}],
    [4, {}],
    [6, {throttle: -8, down: true}],
    [84, {down: true}],
    [1281, {}],
  ]),
];

/** Final hashes of the version 2 flights (B12), checked in Node and in the browser. */
export const GOLDEN_V2: Record<string, string> = {
  "land-and-walk": "32987e9c",
  "ramp-deck-edge-takeoff": "d7d10ef8",
  "pillar-top-and-steep-bank": "0d5b291a",
};
