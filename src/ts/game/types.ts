// Game data model. World units are yards: x 0..FW across the field, y 0..120 down the field.
// The team with the ball always attacks toward y = 0 (its own goal line is y = 110).
import type { TeamKey } from '../sprites.js';
import type { Vec } from '../util.js';

export type Side = 'user' | 'cpu';
export type Role = 'QB' | 'HB' | 'WR' | 'TE' | 'OL' | 'DL' | 'LB' | 'CB' | 'S';
export type Label = '1' | '2' | '3' | '4';
export type DefId = 'DE1' | 'DT1' | 'DT2' | 'DE2' | 'LB1' | 'LB2' | 'LB3' | 'CB1' | 'CB2' | 'S1' | 'S2';
export type Route = readonly (readonly [number, number])[];

export type OffCallId = 'run' | 'short' | 'deep' | 'kick';
export interface OffCall {
  readonly id: OffCallId;
  readonly name: string;
  readonly type: 'run' | 'pass' | 'kick';
  readonly routes?: Readonly<Record<Label, Route>>;
}
export interface KickoffCall {
  readonly id: 'kickoff';
  readonly name: 'KICKOFF';
  readonly type: 'kickoff';
}
export type DefCallId = 'runstop' | 'cover' | 'blitz';
export interface DefCall {
  readonly id: DefCallId;
  readonly name: string;
}

/** Defensive assignment as written in the playbook (man coverage names a receiver label). */
export type AssignSpec =
  | { readonly type: 'rush'; readonly lane: number }
  | { readonly type: 'man'; readonly rec: Label; readonly cushion: number }
  | { readonly type: 'zone'; readonly zx: number; readonly zy: number }
  | { readonly type: 'run'; readonly zx: number; readonly zy: number };

/** Assignment resolved for a play (man coverage points at the actual receiver). */
export type Assign =
  | { readonly type: 'rush'; readonly lane: number }
  | { readonly type: 'man'; readonly rec: Player; readonly cushion: number }
  | { readonly type: 'zone'; readonly zx: number; readonly zy: number }
  | { readonly type: 'run'; readonly zx: number; readonly zy: number }
  | { readonly type: 'cover' };

export interface Player extends Vec {
  readonly side: Side;
  readonly team: TeamKey;
  readonly role: Role;
  vx: number;
  vy: number;
  speed: number;
  readonly skin: string;
  anim: number;
  engagedBy: Player | null;
  blockTarget: Player | null;
  engageT: number;
  shedCD: number;
  blockCD: number;
  stun: number;
  kickPose: number;
  readonly label: Label | null;
  readonly route: Route | null;
  /** start position (route origin / blocking spot) */
  sx: number;
  sy: number;
  /** current route waypoint */
  wp: number;
  readonly defId: DefId | null;
  readonly assign: Assign | null;
  readonly returner: boolean;
  /** jersey number, assigned lazily by the renderer */
  number: number | null;
}

export interface BallHeld { state: 'held'; holder: Player | null; x: number; y: number; z: number }
export interface BallAir {
  state: 'air'; holder: null; target: Player;
  x: number; y: number; z: number;
  fx: number; fy: number; tx: number; ty: number; t: number; T: number; peak: number;
}
export interface BallLoose { state: 'loose'; holder: null; x: number; y: number; z: number; vx: number; vy: number; t: number }
export interface BallTee { state: 'tee'; holder: null; x: number; y: number; z: number; tx: number; ty: number }
export interface BallKick { state: 'kick'; holder: null; x: number; y: number; z: number; tx: number; ty: number }
export type Ball = BallHeld | BallAir | BallLoose | BallTee | BallKick;

export type KickKind = 'fg' | 'punt' | 'kickoff';
export type KickPhase = 'idle' | 'power' | 'aim' | 'run' | 'flight' | 'return';
export interface Kick {
  readonly kind: KickKind;
  /** the user operates the kick meter */
  readonly user: boolean;
  readonly kicker: Player;
  readonly spot: Vec;
  readonly runTo: Vec;
  phase: KickPhase;
  t: number;
  power: number;
  aim: number;
  // flight (set at launch)
  fx: number; fy: number; tx: number; ty: number; T: number; peak: number;
  // outcome
  yards: number;
  short: boolean;
  good: boolean;
  oob: boolean;
  /** punt landing spot, in the punting team's yards */
  land: number;
  /** where the returner got the ball (receiving team's yards) */
  catchOn: number | null;
}

export type PlayKind = 'normal' | 'kick' | 'kickoff';
export type PlayResult = 'td' | 'safety' | 'int' | 'inc' | 'fg' | 'punt' | 'tackle' | 'oob' | 'touchback' | 'koob';

export type Pending =
  | { readonly type: 'series' }
  | { readonly type: 'kickoff'; readonly receiver: Side }
  | { readonly type: 'poss'; readonly side: Side; readonly ballOn: number };

export interface BenchFigure { readonly team: TeamKey; readonly x: number; readonly y: number; readonly skin: string; readonly number: number; readonly facing: 'front' | 'back' }

export interface Play {
  t: number;
  readonly los: number;
  readonly offCall: OffCall | KickoffCall;
  readonly defCall: DefCall;
  readonly offSide: Side;
  readonly defSide: Side;
  readonly preview: boolean;
  readonly off: Player[];
  readonly def: Player[];
  readonly all: Player[];
  ball: Ball;
  controlled: Player | null;
  handed: boolean;
  thrown: boolean;
  qbRun: boolean;
  over: boolean;
  snapped: boolean;
  readonly kind: PlayKind;
  kick: Kick | null;
  readonly gap: number;
  lastDecision: number;
  note: string | null;
  noteT: number;
  readonly qb: Player | null;
  readonly hb: Player;
  readonly returner: Player | null;
  result: PlayResult | null;
  pending: Pending | null;
  bench: readonly BenchFigure[] | null;
}

export type GameStateId = 'banner' | 'playcall' | 'presnap' | 'live' | 'result' | 'gameover';
export type BannerNext = 'next' | 'resume' | 'gameover';
export interface Message { readonly big: string; readonly small: string; readonly color: string }

export interface Game {
  user: TeamKey;
  cpu: TeamKey;
  score: Record<Side, number>;
  quarter: number;
  clock: number;
  poss: Side;
  /** ball position in the possessing team's yards (0 = own goal line, 100 = opponent's) */
  ballOn: number;
  down: number;
  fdLine: number;
  firstReceiver: Side;
  state: GameStateId;
  stateT: number;
  after: BannerNext;
  bannerTime: number;
  menuIdx: number;
  msg: Message | null;
  stamina: number;
  paused: boolean;
  pauseIdx: number;
  pendingKickoff: Side | null;
  final: string;
  t: number;
}
