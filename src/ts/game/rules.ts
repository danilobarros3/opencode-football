// Field dimensions, balancing and the playbook.
import type { AssignSpec, DefCall, DefCallId, DefId, KickKind, Label, OffCall, Role } from './types.js';

export const FW = 160 / 3;             // field width (53.3 yd)
export const CX = FW / 2;
export const QUARTER_SECONDS = 120;    // game-clock seconds per quarter
export const TACKLE_R = 1.05;
export const ACCEL = 9;

/** Difficulty: these only apply while the USER has the ball (CPU defending). 1 / 0 = no help. */
export const EASE = {
  defSpeed: 0.9,     // CPU defenders' speed multiplier
  manLag: 0.3,       // how far man-coverage defenders trail their receiver (normal 0.1)
  reactT: 0.8,       // seconds defenders stay slow after the snap (normal 0.4)
  blockHold: 1.45,   // your blockers hold their block this much longer
  tackleR: 0.88,     // CPU tackle reach (yards; normal is TACKLE_R)
  breakTackle: 0.13, // extra chance for your carrier to break each tackle
  intMul: 0.5,       // interception chance multiplier on your passes
  coverMul: 0.6,     // how much a nearby defender lowers your catch chance
} as const;

export const ROLE_SPEED: Readonly<Record<Role, number>> = { QB: 5.9, HB: 6.7, WR: 6.9, TE: 6.0, OL: 4.6, DL: 5.3, LB: 6.1, CB: 6.6, S: 6.4 };

export const OFF_CALLS: readonly [OffCall, OffCall, OffCall, OffCall] = [
  { id: 'run', name: 'HB DIVE', type: 'run' },
  {
    id: 'short', name: 'QUICK SLANT', type: 'pass',
    routes: { 1: [[0, -4], [7, -11]], 2: [[0, -5], [-7, -5.5]], 3: [[0, -4], [-7, -11]], 4: [[0, -5], [-4, -8]] },
  },
  {
    id: 'deep', name: 'DEEP SHOT', type: 'pass',
    routes: { 1: [[0, -45]], 2: [[0, -12], [10, -26]], 3: [[0, -14], [6, -26]], 4: [[0, -20]] },
  },
  { id: 'kick', name: 'KICK', type: 'kick' },
];
export const [RUN_CALL, SHORT_CALL, DEEP_CALL, KICK_CALL] = OFF_CALLS;

export const DEF_CALLS: readonly [DefCall, DefCall, DefCall] = [
  { id: 'runstop', name: 'RUN STOP' },
  { id: 'cover', name: 'COVER 2' },
  { id: 'blitz', name: 'BLITZ' },
];
export const [RUNSTOP_CALL, COVER_CALL, BLITZ_CALL] = DEF_CALLS;

export interface OffSlot { readonly role: Role; readonly dx: number; readonly dy: number; readonly label?: Label }
export const OFF_FORM: readonly OffSlot[] = [
  { role: 'OL', dx: -3.3, dy: 0.9 }, { role: 'OL', dx: -1.65, dy: 0.9 }, { role: 'OL', dx: 0, dy: 0.9 },
  { role: 'OL', dx: 1.65, dy: 0.9 }, { role: 'OL', dx: 3.3, dy: 0.9 },
  { role: 'TE', dx: 5.0, dy: 1.1, label: '4' },
  { role: 'WR', dx: -20, dy: 1.0, label: '1' },
  { role: 'WR', dx: -12, dy: 1.6, label: '2' },
  { role: 'WR', dx: 20, dy: 1.0, label: '3' },
  { role: 'QB', dx: 0, dy: 3.6 },
  { role: 'HB', dx: 0, dy: 6.4 },
];

export interface DefSlot { readonly role: Role; readonly dx: number; readonly dy: number; readonly id: DefId }
export const DEF_FORM: readonly DefSlot[] = [
  { role: 'DL', dx: -3.9, dy: -1.2, id: 'DE1' }, { role: 'DL', dx: -1.3, dy: -1.2, id: 'DT1' },
  { role: 'DL', dx: 1.3, dy: -1.2, id: 'DT2' }, { role: 'DL', dx: 3.9, dy: -1.2, id: 'DE2' },
  { role: 'LB', dx: -7, dy: -5, id: 'LB1' }, { role: 'LB', dx: 0, dy: -5.5, id: 'LB2' }, { role: 'LB', dx: 6, dy: -5, id: 'LB3' },
  { role: 'CB', dx: -20, dy: -6, id: 'CB1' }, { role: 'CB', dx: 20, dy: -6, id: 'CB2' },
  { role: 'S', dx: -9, dy: -14, id: 'S1' }, { role: 'S', dx: 9, dy: -14, id: 'S2' },
];

const RUSH = (lane: number): AssignSpec => ({ type: 'rush', lane });
const DL_RUSH = { DE1: RUSH(-1.6), DT1: RUSH(-0.5), DT2: RUSH(0.5), DE2: RUSH(1.6) } as const;

export const DEF_ASSIGN: Readonly<Record<DefCallId, Readonly<Record<DefId, AssignSpec>>>> = {
  runstop: {
    ...DL_RUSH,
    LB1: { type: 'run', zx: -7, zy: -6 }, LB2: { type: 'run', zx: 0, zy: -6 }, LB3: { type: 'run', zx: 7, zy: -6 },
    CB1: { type: 'man', rec: '1', cushion: 1.6 }, CB2: { type: 'man', rec: '3', cushion: 1.6 },
    S1: { type: 'man', rec: '2', cushion: 2.8 }, S2: { type: 'zone', zx: 2, zy: -13 },
  },
  cover: {
    ...DL_RUSH,
    LB1: { type: 'man', rec: '2', cushion: 1.2 }, LB2: { type: 'zone', zx: 0, zy: -8 }, LB3: { type: 'zone', zx: 8, zy: -8 },
    CB1: { type: 'man', rec: '1', cushion: 2.4 }, CB2: { type: 'man', rec: '3', cushion: 2.4 },
    S1: { type: 'zone', zx: -11, zy: -17 }, S2: { type: 'zone', zx: 11, zy: -17 },
  },
  blitz: {
    ...DL_RUSH,
    LB1: { type: 'man', rec: '2', cushion: 0.8 }, LB2: RUSH(-0.2), LB3: RUSH(1.2),
    CB1: { type: 'man', rec: '1', cushion: 0.9 }, CB2: { type: 'man', rec: '3', cushion: 0.9 },
    S1: { type: 'zone', zx: -6, zy: -12 }, S2: { type: 'zone', zx: 6, zy: -17 },
  },
};

export const LABELS: readonly Label[] = ['1', '2', '3', '4'];

// kicks: yards = base + power * range; spread = how far a bad aim pushes the ball sideways
export const KICK_REACH: Readonly<Record<KickKind, readonly [number, number]>> = { fg: [20, 44], punt: [25, 30], kickoff: [40, 30] };
export const KICK_SPREAD: Readonly<Record<KickKind, number>> = { fg: 0.2, punt: 28, kickoff: 30 };
export const GOAL_HALF_WIDTH = 3.08;

export const kickIsFieldGoal = (ballOn: number): boolean => 100 - ballOn + 17 <= 58;
