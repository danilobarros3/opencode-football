// The single source of truth for the match: game state `G` and the current play.
import { TEAMS } from '../sprites.js';
import { InvariantError } from '../util.js';
import { QUARTER_SECONDS } from './rules.js';
import type { Game, Play, Side } from './types.js';

export const G: Game = {
  user: 'oc', cpu: 'riv',
  score: { user: 0, cpu: 0 },
  quarter: 1, clock: QUARTER_SECONDS,
  poss: 'user', ballOn: 25, down: 1, fdLine: 35,
  firstReceiver: 'user',
  state: 'banner', stateT: 0, after: 'resume', bannerTime: 2.2,
  menuIdx: 0,
  msg: null,
  stamina: 1,
  paused: false, pauseIdx: 0,
  pendingKickoff: null,
  final: '',
  t: 0,
};

let current: Play | null = null;

/** Current play, or null before the first play is set up. */
export const playOrNull = (): Play | null => current;

/** Current play; calling this when there is none is a programming error. */
export function cur(): Play {
  if (!current) throw new InvariantError('no active play');
  return current;
}

export function setPlay(p: Play | null): void { current = p; }

export const other = (side: Side): Side => (side === 'user' ? 'cpu' : 'user');
export const teamOf = (side: Side) => (side === 'user' ? G.user : G.cpu);
export const sideName = (side: Side): string => TEAMS[teamOf(side)].name;

export const ordinal = (n: number): string => ['', '1ST', '2ND', '3RD', '4TH'][n] ?? `${n}TH`;

export function fmtClock(sec: number): string {
  const s = Math.ceil(Math.max(0, sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function spotText(onIn: number): string {
  const on = Math.round(onIn);
  if (on === 50) return 'MIDFIELD';
  return on < 50 ? `OWN ${on}` : `OPP ${100 - on}`;
}

export const toGoText = (): string => (G.fdLine >= 100 ? 'GOAL' : String(Math.max(1, Math.round(G.fdLine - G.ballOn))));

/** Whoever carries the ball for the user can throw to receivers 1-4, any number of times. */
export function userCanPass(): boolean {
  const play = current;
  if (!play) return false;
  const b = play.ball;
  return play.offSide === 'user' && play.snapped && !play.kick && !play.over &&
    b.state === 'held' && b.holder !== null && b.holder.side === play.offSide && b.holder === play.controlled;
}

/** Ease settings only help while the user has the ball. */
export const easeOn = (): boolean => current?.offSide === 'user';
