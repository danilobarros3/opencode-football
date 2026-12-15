// Match logic: play setup, player AI, passing, kicks, results, downs and the clock.
import { Sfx } from '../audio.js';
import { Input, RECEIVER_ACTIONS } from '../input.js';
import { otherTeam, skinAt, type TeamKey } from '../sprites.js';
import { Scenes, type Scene } from '../scenes/manager.js';
import { assertNever, at, clamp, dist, lerp, rand, type Vec } from '../util.js';
import { drawFootball, snapCamera, updateCamera } from '../render/match.js';
import {
  ACCEL, CX, DEF_ASSIGN, DEF_CALLS, DEF_FORM, EASE, FW, GOAL_HALF_WIDTH, KICK_CALL, KICK_REACH, KICK_SPREAD, LABELS,
  OFF_CALLS, OFF_FORM, QUARTER_SECONDS, ROLE_SPEED, RUNSTOP_CALL, RUN_CALL, SHORT_CALL, DEEP_CALL, TACKLE_R,
  COVER_CALL, BLITZ_CALL, kickIsFieldGoal,
} from './rules.js';
import {
  G, cur, easeOn, ordinal, other, playOrNull, setPlay, sideName, spotText, teamOf, toGoText, userCanPass,
} from './state.js';
import type {
  Assign, BannerNext, DefCall, Kick, KickKind, Label, OffCall, Pending, Play, PlayResult, Player, Role, Route, Side,
} from './types.js';

// ------------------------------------------------------------------ helpers
function banner(big: string, small: string, next: BannerNext, time = 2.2, color = '#ffffff'): void {
  G.msg = { big, small, color };
  G.state = 'banner';
  G.stateT = 0;
  G.bannerTime = time;
  G.after = next;
}

function setPossession(side: Side, ballOn: number): void {
  G.poss = side;
  G.ballOn = clamp(Math.round(ballOn), 1, 99);
  G.down = 1;
  G.fdLine = Math.min(100, G.ballOn + 10);
}

/** Start the next series: a kickoff if one is pending, otherwise a normal play call. */
function nextSeries(): void {
  if (G.pendingKickoff) setupKickoff(G.pendingKickoff);
  else toPlaycall();
}

// ------------------------------------------------------------------ scene
export const Football: Scene<'football'> = {
  enter(teamKey: TeamKey): void {
    G.user = teamKey;
    G.cpu = otherTeam(teamKey);
    G.score = { user: 0, cpu: 0 };
    G.quarter = 1;
    G.clock = QUARTER_SECONDS;
    G.firstReceiver = 'user';
    G.paused = false;
    G.stamina = 1;
    G.t = 0;
    G.final = '';
    setPlay(null);
    G.pendingKickoff = null;
    setupKickoff('user');
    banner('KICKOFF!', `${sideName('user')} RECEIVES`, 'resume', 2.2);
    snapCamera();
    Sfx.crowdStart();
  },

  update(dt: number): void {
    G.t += dt;
    Sfx.crowdLevel(crowdTarget());
    if (G.paused) { updatePause(); return; }
    if (Input.pressed('pause') && G.state !== 'gameover') {
      G.paused = true;
      G.pauseIdx = 0;
      Sfx.blip();
      return;
    }
    G.stateT += dt;
    switch (G.state) {
      case 'banner':
        if (G.stateT > G.bannerTime || (G.stateT > 0.5 && Input.confirm())) {
          if (G.after === 'next') nextSeries();
          else if (G.after === 'resume') { G.state = 'presnap'; G.stateT = 0; }
          else { G.state = 'gameover'; G.stateT = 0; }
        }
        break;
      case 'playcall': updatePlaycall(); break;
      case 'presnap': updatePresnap(); break;
      case 'live': updateLive(dt); break;
      case 'result':
        updateLive(dt);
        if (G.stateT > 2.0 || (G.stateT > 0.6 && Input.confirm())) afterPlay();
        break;
      case 'gameover':
        if (G.stateT > 1.5 && Input.confirm()) { Sfx.select(); Scenes.go('title', { fromIntro: false }); }
        break;
      default: assertNever(G.state, 'game state');
    }
    updateCamera(dt);
  },

  draw(g: CanvasRenderingContext2D): void { drawFootball(g); },

  onBlur(): void { if (G.state === 'live' || G.state === 'presnap') G.paused = true; },
};

/** How excited the crowd is (0..1): murmur between plays, louder in play, on its feet on a breakaway. */
function crowdTarget(): number {
  const play = playOrNull();
  if (G.paused) return 0.25;
  if (G.state === 'gameover') return 0.35;
  if (!play || (G.state !== 'live' && G.state !== 'result')) return 0.5;
  if (G.state === 'result') return 0.6;
  const c = play.ball.holder;
  if (c && c.side === play.offSide && play.snapped) {
    const gained = play.los - c.y;
    if (c.y < 30 || gained > 15) return 1;
    if (gained > 6) return 0.85;
  }
  return 0.7;
}

function updatePause(): void {
  if (Input.pressed('up') || Input.pressed('down')) { G.pauseIdx = 1 - G.pauseIdx; Sfx.blip(); }
  if (Input.pressed('pause')) { G.paused = false; return; }
  if (Input.confirm()) {
    Sfx.select();
    G.paused = false;
    if (G.pauseIdx === 1) Scenes.go('title', { fromIntro: false });
  }
}

// ------------------------------------------------------------------ play calling
function toPlaycall(): void {
  G.state = 'playcall';
  G.stateT = 0;
  G.menuIdx = G.poss === 'user' ? 0 : 1;
  setupPlay(RUN_CALL, RUNSTOP_CALL, true); // show the formation behind the menu
  snapCamera(); // cut to the new line of scrimmage
}

function updatePlaycall(): void {
  const userOff = G.poss === 'user';
  const n = userOff ? OFF_CALLS.length : DEF_CALLS.length;
  if (Input.pressed('left')) { G.menuIdx = (G.menuIdx + n - 1) % n; Sfx.blip(); }
  if (Input.pressed('right')) { G.menuIdx = (G.menuIdx + 1) % n; Sfx.blip(); }
  let pick = -1;
  RECEIVER_ACTIONS.forEach((a, i) => { if (i < n && Input.pressed(a)) pick = i; });
  if (G.stateT > 0.25 && Input.confirm()) pick = G.menuIdx;
  if (pick < 0) return;
  G.menuIdx = pick;
  Sfx.select();
  if (userOff) setupPlay(at(OFF_CALLS, pick), cpuDefCall());
  else setupPlay(cpuOffCall(), at(DEF_CALLS, pick));
  G.state = 'presnap';
  G.stateT = 0;
}

function cpuOffCall(): OffCall {
  const { down, ballOn } = G;
  const toGo = G.fdLine - ballOn;
  const lead = G.score.cpu - G.score.user;
  const late = G.quarter === 4 && G.clock < 60;
  if (down === 4) {
    const goForIt = (late && lead <= 0) || (toGo <= 2 && ballOn >= 45 && ballOn < 62);
    const mustGoForIt = late && lead < -3 && !kickIsFieldGoal(ballOn);
    if (!goForIt && !mustGoForIt) return KICK_CALL;
  }
  if (late && lead < 0 && kickIsFieldGoal(ballOn) && lead >= -3 && down >= 3) return KICK_CALL;
  const r = Math.random();
  if (toGo <= 3) return r < 0.6 ? RUN_CALL : SHORT_CALL;
  if (toGo >= 8) return r < 0.2 ? RUN_CALL : r < 0.6 ? SHORT_CALL : DEEP_CALL;
  return r < 0.4 ? RUN_CALL : r < 0.75 ? SHORT_CALL : DEEP_CALL;
}

function cpuDefCall(): DefCall {
  const toGo = G.fdLine - G.ballOn;
  const r = Math.random();
  if (toGo <= 3) return r < 0.55 ? RUNSTOP_CALL : r < 0.8 ? BLITZ_CALL : COVER_CALL;
  if (toGo >= 8) return r < 0.55 ? COVER_CALL : r < 0.8 ? BLITZ_CALL : RUNSTOP_CALL;
  return r < 1 / 3 ? RUNSTOP_CALL : r < 2 / 3 ? COVER_CALL : BLITZ_CALL;
}

// ------------------------------------------------------------------ play setup
interface PlayerOpts {
  label?: Label | null;
  route?: Route | null;
  defId?: Player['defId'];
  assign?: Assign | null;
  returner?: boolean;
}

function mkPlayer(side: Side, role: Role, x: number, y: number, i: number, o: PlayerOpts = {}): Player {
  return {
    side, team: teamOf(side), role, x, y, vx: 0, vy: 0,
    speed: ROLE_SPEED[role] * rand(0.97, 1.03),
    skin: skinAt(i * 7 + role.charCodeAt(0)),
    anim: Math.random(),
    engagedBy: null, blockTarget: null, engageT: 0, shedCD: 0, blockCD: 0, stun: 0, kickPose: 0,
    label: o.label ?? null, route: o.route ?? null,
    sx: x, sy: y, wp: 0,
    defId: o.defId ?? null, assign: o.assign ?? null,
    returner: o.returner ?? false,
    number: null,
  };
}

function newKick(kind: KickKind, userKicks: boolean, kicker: Player, spot: Vec, runTo: Vec): Kick {
  return {
    kind, user: userKicks, kicker, spot, runTo, phase: 'idle', t: 0,
    power: userKicks ? 0 : kind === 'kickoff' ? rand(0.55, 1) : rand(0.72, 1),
    aim: userKicks ? 0 : kind === 'fg' ? rand(-0.32, 0.32) : rand(-0.45, 0.45),
    fx: spot.x, fy: spot.y, tx: spot.x, ty: spot.y, T: 1, peak: 0,
    yards: 0, short: false, good: false, oob: false, land: 0, catchOn: null,
  };
}

function setupPlay(offCall: OffCall, defCall: DefCall, preview = false): void {
  const los = 110 - G.ballOn;
  const offSide = G.poss;
  const defSide = other(offSide);
  const off: Player[] = OFF_FORM.map((f, i) =>
    mkPlayer(offSide, f.role, CX + f.dx, los + f.dy, i, {
      label: f.label ?? null,
      route: f.label && offCall.routes ? offCall.routes[f.label] : null,
    }));
  const recBy = (lab: Label): Player => {
    const r = off.find((p) => p.label === lab);
    if (!r) throw new Error(`formation has no receiver ${lab}`);
    return r;
  };
  const assigns = DEF_ASSIGN[defCall.id];
  const def: Player[] = DEF_FORM.map((f, i) => {
    let x = CX + f.dx;
    let y = los + f.dy;
    const spec = assigns[f.id];
    let a: Assign;
    if (spec.type === 'man') {
      const rec = recBy(spec.rec);
      a = { type: 'man', rec, cushion: spec.cushion };
      if (f.role !== 'CB') { x = rec.x + (rec.x < CX ? 1 : -1); y = los - (spec.cushion + 4); }
      else y = los - (spec.cushion + 4.5);
    } else {
      a = spec;
    }
    const p = mkPlayer(defSide, f.role, x, y, i + 11, { defId: f.id, assign: a });
    if (defCall.id === 'blitz' && a.type === 'rush') p.speed += 0.35;
    return p;
  });
  const find = (role: Role): Player => {
    const p = off.find((o) => o.role === role);
    if (!p) throw new Error(`formation has no ${role}`);
    return p;
  };
  const qb = find('QB');
  const hb = find('HB');
  const center = off.find((p) => p.role === 'OL' && Math.abs(p.x - CX) < 0.1) ?? null;
  const kind = offCall.type === 'kick' ? 'kick' : 'normal';

  let kick: Kick | null = null;
  if (kind === 'kick') {
    const fg = kickIsFieldGoal(G.ballOn);
    if (fg) {
      hb.x = CX + 0.6; hb.y = los + 7;     // holder
      qb.x = CX - 1.8; qb.y = los + 9.6;   // kicker
      kick = newKick('fg', offSide === 'user', qb, { x: CX, y: los + 7 }, { x: CX - 0.5, y: los + 7.6 });
    } else {
      hb.x = CX - 3; hb.y = los + 6;
      qb.x = CX; qb.y = los + 12;          // punter
      kick = newKick('punt', offSide === 'user', qb, { x: CX, y: los + 10.6 }, { x: CX, y: los + 11 });
    }
  }
  const play: Play = {
    t: 0, los, offCall, defCall, offSide, defSide, preview,
    off, def, all: off.concat(def),
    ball: { state: 'held', holder: center, x: CX, y: los, z: 0 },
    controlled: offSide === 'cpu' ? def.find((p) => p.defId === 'LB2') ?? null : null,
    handed: false, thrown: false, qbRun: false, over: false, snapped: false,
    kind, kick,
    gap: Math.random() < 0.5 ? -1.65 : 1.65,
    lastDecision: 0, note: null, noteT: 0,
    qb, hb, returner: null, result: null, pending: null, bench: null,
  };
  setPlay(play);
  syncBall(play);
}

function setupKickoff(receiver: Side): void {
  G.pendingKickoff = null;
  setPossession(receiver, 65); // the kicking team kicks from its own 35
  const los = 110 - G.ballOn;
  const offSide = receiver, defSide = other(receiver);
  // kicking team: 10 cover players in a line + the kicker behind the tee
  const roles: readonly Role[] = ['LB', 'CB', 'S'];
  const cover: Assign = { type: 'cover' };
  const def: Player[] = [3, 8.5, 14, 19, 23.5, 29.8, 34.3, 39.3, 44.8, 50.3]
    .map((x, i) => mkPlayer(defSide, at(roles, i % 3), x, los - 1.2, i + 11, { assign: cover }));
  const kicker = mkPlayer(defSide, 'LB', CX, los - 3.5, 21, { assign: cover });
  def.push(kicker);
  // receiving team: two walls of blockers + the returner deep
  const off: Player[] = [];
  [-16, -8, 0, 8, 16].forEach((dx, i) => off.push(mkPlayer(offSide, 'WR', CX + dx, los + 12, i)));
  [-12, -4, 4, 12].forEach((dx, i) => off.push(mkPlayer(offSide, 'WR', CX + dx, los + 32, i + 5)));
  const ret = mkPlayer(offSide, 'HB', CX, los + 58, 9, { returner: true });
  ret.speed = 7.0;
  off.push(ret);

  const play: Play = {
    t: 0, los, offCall: { id: 'kickoff', type: 'kickoff', name: 'KICKOFF' }, defCall: RUNSTOP_CALL,
    offSide, defSide, preview: false, off, def, all: off.concat(def),
    ball: { state: 'tee', holder: null, x: CX, y: los, z: 0.3, tx: CX, ty: los },
    controlled: receiver === 'user' ? ret : null,
    handed: false, thrown: false, qbRun: false, over: false, snapped: false,
    kind: 'kickoff',
    kick: newKick('kickoff', defSide === 'user', kicker, { x: CX, y: los }, { x: CX, y: los - 0.7 }),
    gap: 0, lastDecision: 0, note: null, noteT: 0,
    qb: null, hb: ret, returner: ret, result: null, pending: null, bench: null,
  };
  setPlay(play);
  G.state = 'presnap';
  G.stateT = 0;
  snapCamera();
}

// ------------------------------------------------------------------ pre-snap
function updatePresnap(): void {
  const play = cur();
  const userOff = G.poss === 'user';
  const userStarts = play.kick ? play.kick.user : userOff;
  if (!userOff && !play.kick && Input.pressed('switch')) switchDefender(play);
  if (userStarts ? G.stateT > 0.2 && Input.confirm() : G.stateT > 1.4) snap(play);
}

function snap(play: Play): void {
  Sfx.blip();
  G.state = 'live';
  G.stateT = 0;
  play.snapped = true;
  if (play.kick) {
    const k = play.kick;
    play.ball = { state: 'tee', holder: null, x: k.spot.x, y: k.spot.y, z: 0.3, tx: k.spot.x, ty: k.spot.y };
    k.phase = k.user ? 'power' : 'run';
    k.t = 0;
    return;
  }
  play.ball = { state: 'held', holder: play.qb, x: play.ball.x, y: play.ball.y, z: 0 };
  if (play.offSide === 'user' && play.offCall.type === 'pass') play.controlled = play.qb;
  syncBall(play);
}

function switchDefender(play: Play): void {
  const ref = ballRef(play);
  let best: Player | null = null, bd = Infinity;
  for (const d of play.def) {
    if (d === play.controlled) continue;
    const dd = dist(d, ref);
    if (dd < bd) { bd = dd; best = d; }
  }
  if (best) { play.controlled = best; Sfx.blip(); }
}

// ------------------------------------------------------------------ live play
function updateLive(dt: number): void {
  const play = cur();
  play.t += dt;
  const metering = play.kick !== null && (play.kick.phase === 'power' || play.kick.phase === 'aim');
  if (!play.over && !metering) G.clock = Math.max(0, G.clock - dt);
  if (play.noteT > 0) play.noteT -= dt;

  if (play.kick && play.kick.phase !== 'return') { updateKick(play, play.kick, dt); return; }

  for (const p of play.all) {
    if (p.shedCD > 0) p.shedCD -= dt;
    if (p.blockCD > 0) p.blockCD -= dt;
    if (p.stun > 0) p.stun -= dt;
  }

  if (play.over) {
    for (const p of play.all) { p.vx *= 0.9; p.vy *= 0.9; }
  } else {
    for (const p of play.off) {
      if (p === play.controlled) userMove(play, p, dt);
      else offenseAI(play, p, dt);
    }
    for (const p of play.def) {
      if (p === play.controlled) userMove(play, p, dt);
      else defenseAI(play, p, dt);
    }
    if (play.offSide === 'cpu' && Input.pressed('switch')) switchDefender(play);
  }

  for (const p of play.all) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.anim += Math.hypot(p.vx, p.vy) * dt * 0.9;
    if (p !== play.ball.holder) p.x = clamp(p.x, -3, FW + 3);
    p.y = clamp(p.y, -8, 128);
  }
  separate(play);
  updateBall(play, dt);
  checkLooseKickoff(play);
  if (!play.over) checkBallCarrier(play);
}

function steer(p: Player, tx: number, ty: number, spd: number, dt: number): void {
  const dx = tx - p.x, dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  let dvx = 0, dvy = 0;
  if (d > 0.05) {
    const s = Math.min(spd, d * 5);
    dvx = (dx / d) * s;
    dvy = (dy / d) * s;
  }
  const k = Math.min(1, dt * ACCEL);
  p.vx += (dvx - p.vx) * k;
  p.vy += (dvy - p.vy) * k;
}

function userMove(play: Play, p: Player, dt: number): void {
  const ax = Input.axis.x, ay = Input.axis.y;
  let spd = p.speed + 0.35;
  const sprint = Input.down('a') && G.stamina > 0.02 && play.t > 0.15;
  if (sprint && (ax || ay)) { spd *= 1.22; G.stamina = Math.max(0, G.stamina - dt * 0.55); }
  else G.stamina = Math.min(1, G.stamina + dt * 0.25);

  if (p.engagedBy) {
    spd *= 0.15;
    if (Input.pressed('a')) p.engagedBy.engageT -= 0.3; // mash to shed the block
  }
  if (p.stun > 0) spd *= 0.35;

  const b = play.ball;
  const idle = !ax && !ay;
  if (idle && ((b.state === 'air' && b.target === p) || (b.state === 'kick' && p.returner))) {
    if (b.state === 'air' || b.state === 'kick') steer(p, b.tx, b.ty, spd, dt);
    return;
  }
  if (idle && b.state === 'loose' && p.returner) {
    steer(p, b.x, b.y, spd, dt);
    return;
  }
  steer(p, p.x + ax * 10, p.y + ay * 10, spd * Math.hypot(ax, ay), dt);

  if (p === b.holder && userCanPass()) {
    for (let i = 0; i < RECEIVER_ACTIONS.length; i++) {
      if (!Input.pressed(at(RECEIVER_ACTIONS, i))) continue;
      const rec = play.off.find((o) => o.label === at(LABELS, i));
      if (rec && rec !== p) { throwTo(play, p, rec); break; }
    }
  }
}

function ballRef(play: Play): Vec {
  const b = play.ball;
  if (b.state === 'air' || b.state === 'kick') return { x: b.tx, y: b.ty };
  if (b.holder) return b.holder;
  if (b.state === 'loose' || b.state === 'tee' || !play.qb) return { x: b.x, y: b.y };
  return play.qb;
}

// ---- offense AI
function offenseAI(play: Play, p: Player, dt: number): void {
  const b = play.ball;
  const call = play.offCall;
  const carrier = b.holder;
  if (p.returner && b.state === 'loose') { steer(p, b.x, b.y, p.speed, dt); return; }
  if (p === carrier) {
    if (p.role === 'QB' && call.type === 'pass' && !play.thrown && !play.qbRun) { cpuQB(play, p, dt); return; }
    if (p.role === 'QB' && call.type === 'run' && !play.handed) { steer(p, CX + play.gap * 0.3, play.los + 3.4, 3, dt); return; }
    carrierAI(play, p, dt);
    return;
  }
  const runMode = call.type === 'run' || (carrier !== null && carrier !== play.qb) || play.qbRun;
  switch (p.role) {
    case 'TE':
      if (b.state === 'air' && b.target === p) { steer(p, b.tx, b.ty, p.speed, dt); return; }
      if (!runMode && p.route) { runRoute(p, dt); return; }
      blockAI(play, p, dt, runMode ? 'run' : 'pass');
      return;
    case 'OL':
      blockAI(play, p, dt, runMode ? 'run' : 'pass');
      return;
    case 'QB':
      steer(p, CX - play.gap * 1.5, play.los + 4.5, 2.5, dt);
      return;
    case 'HB':
      if (call.type === 'run' && !play.handed) {
        steer(p, CX + play.gap, play.los + 2.2, p.speed * 0.85, dt);
        const qb = play.qb;
        if (play.t > 0.15 && ((qb && dist(p, qb) < 1.6) || play.t > 0.6)) {
          play.handed = true;
          play.ball = { state: 'held', holder: p, x: b.x, y: b.y, z: 0 };
          if (play.offSide === 'user') play.controlled = p;
        }
        return;
      }
      blockAI(play, p, dt, runMode ? 'run' : 'pass');
      return;
    case 'WR':
      if (b.state === 'air' && b.target === p) { steer(p, b.tx, b.ty, p.speed, dt); return; }
      if (runMode) { blockAI(play, p, dt, 'down'); return; }
      runRoute(p, dt);
      return;
    default:
      // defensive roles never run the offense AI (kick coverage players are handled elsewhere)
      steer(p, p.x, p.y, 0, dt);
  }
}

function runRoute(p: Player, dt: number): void {
  const route = p.route;
  if (!route || route.length === 0) { steer(p, p.x, p.y - 5, p.speed, dt); return; }
  let tx: number, ty: number;
  const wp = route[p.wp];
  if (wp) {
    tx = p.sx + wp[0];
    ty = p.sy + wp[1];
    if (Math.hypot(tx - p.x, ty - p.y) < 0.8) p.wp++;
  } else {
    const n = route.length;
    const [ax, ay] = n > 1 ? at(route, n - 2) : [0, 0];
    const [bx, by] = at(route, n - 1);
    const l = Math.hypot(bx - ax, by - ay) || 1;
    tx = p.x + ((bx - ax) / l) * 5;
    ty = p.y + ((by - ay) / l) * 5;
    if (tx < 2 || tx > FW - 2) { tx = clamp(tx, 2, FW - 2); ty = p.y - 5; }
  }
  steer(p, tx, ty, p.speed, dt);
}

type BlockMode = 'run' | 'pass' | 'down';

function blockAI(play: Play, p: Player, dt: number, mode: BlockMode): void {
  const ref = ballRef(play);
  let tgt = p.blockTarget;
  if (tgt) {
    if (tgt.engagedBy === p) {
      p.engageT -= dt;
      if (p.engageT <= 0 || tgt.stun > 0) {
        tgt.engagedBy = null;
        tgt.shedCD = 0.9;
        p.blockTarget = null;
        p.blockCD = 0.6;
        return;
      }
      const dx = ref.x - tgt.x, dy = ref.y - tgt.y;
      const d = Math.hypot(dx, dy) || 1;
      steer(p, tgt.x + (dx / d) * 0.9, tgt.y + (dy / d) * 0.9, p.speed * 1.3, dt);
      if (mode === 'run') { tgt.vx += (p.vx - tgt.vx) * 0.05; tgt.vy += (p.vy - tgt.vy) * 0.05; }
      return;
    }
    if (tgt.engagedBy || tgt.shedCD > 0) p.blockTarget = tgt = null;
  }
  if (!tgt) {
    let bd = mode === 'pass' ? 4.5 : mode === 'run' ? 5 : 9;
    for (const d of play.def) {
      if (d.engagedBy || d.shedCD > 0) continue;
      const dd = dist(p, d);
      if (dd < bd && d.y < ref.y + 2) { bd = dd; tgt = d; }
    }
    p.blockTarget = tgt;
  }
  if (tgt) {
    if (dist(p, tgt) < 1.05 && p.blockCD <= 0) {
      tgt.engagedBy = p;
      const base = p.role === 'OL' ? rand(1.6, 3.4) : p.role === 'WR' ? rand(0.6, 1.5) : rand(0.9, 2.0);
      const blitz = play.defCall.id === 'blitz' ? 0.7 : 1;
      const userDef = tgt === play.controlled ? 0.7 : 1;
      p.engageT = base * blitz * userDef * (easeOn() ? EASE.blockHold : 1);
      return;
    }
    const dx = ref.x - tgt.x, dy = ref.y - tgt.y;
    const d = Math.hypot(dx, dy) || 1;
    steer(p, tgt.x + (dx / d) * 0.8, tgt.y + (dy / d) * 0.8, p.speed, dt);
  } else if (mode === 'pass') {
    steer(p, p.sx, play.los + 1.8, p.speed * 0.6, dt);
  } else {
    steer(p, p.x + (ref.x - p.x) * 0.2, ref.y - 4, p.speed * 0.9, dt);
  }
}

function nearestDefender(play: Play, p: Vec, maxD = Infinity): Player | null {
  let best: Player | null = null, bd = maxD;
  for (const d of play.def) {
    if (d.engagedBy || d.stun > 0) continue;
    const dd = dist(p, d);
    if (dd < bd) { bd = dd; best = d; }
  }
  return best;
}

function cpuQB(play: Play, p: Player, dt: number): void {
  const los = play.los;
  if (play.t < 0.6) steer(p, CX, los + 5.6, 4.5, dt);
  else {
    const near = nearestDefender(play, p, 3);
    if (near) steer(p, p.x + Math.sign(p.x - near.x || 1) * 4, p.y + 0.5, p.speed * 0.9, dt);
    else steer(p, p.x, p.y, 0, dt);
  }
  if (play.t < 1.1 || play.t - play.lastDecision < 0.22) return;
  play.lastDecision = play.t;
  const deep = play.offCall.id === 'deep';
  let best: Player | null = null, bs = -Infinity, bOpen = 0;
  for (const r of play.off) {
    if (!r.label) continue;
    let open = Infinity;
    for (const d of play.def) {
      if (d.engagedBy) continue;
      open = Math.min(open, Math.hypot(r.x + r.vx * 0.5 - d.x - d.vx * 0.5, r.y + r.vy * 0.5 - d.y - d.vy * 0.5));
    }
    const s = open + (deep ? (los - r.y) * 0.08 : 0) + rand(-0.5, 0.5);
    if (s > bs && r.x > 0.5 && r.x < FW - 0.5) { bs = s; best = r; bOpen = open; }
  }
  const pressure = nearestDefender(play, p, 1.7);
  const need = play.t < 2.0 ? 3.2 : play.t < 3.0 ? 2.2 : 1.0;
  if (best && (bOpen >= need || pressure || play.t > 3.8)) throwTo(play, p, best);
}

function carrierAI(play: Play, p: Player, dt: number): void {
  let ax = 0, ay = -1;
  for (const d of play.def) {
    if (d.engagedBy || d.stun > 0) continue;
    const dx = p.x - d.x, dy = p.y - d.y;
    const dd = Math.hypot(dx, dy) || 0.01;
    if (dd < 6 && d.y < p.y + 1.5) {
      const w = (6 - dd) / 6;
      ax += (dx / dd) * w * 1.7;
      ay += (dy / dd) * w * 0.6;
    }
  }
  if (p.x < 4) ax += (4 - p.x) * 0.4;
  if (p.x > FW - 4) ax -= (p.x - (FW - 4)) * 0.4;
  ay = Math.min(ay, -0.4);
  const l = Math.hypot(ax, ay) || 1;
  steer(p, p.x + (ax / l) * 5, p.y + (ay / l) * 5, p.speed, dt);
}

// ---- defense AI
function defenseAI(play: Play, p: Player, dt: number): void {
  const b = play.ball;
  let spd = p.speed;
  let tx = p.x, ty = p.y;
  const carrier = b.holder;
  const runMode = carrier !== null && (carrier !== play.qb || play.qbRun);
  if (b.state === 'air') {
    tx = b.tx; ty = b.ty;
    if (dist(p, { x: tx, y: ty }) > 14) spd *= 0.9;
  } else if (b.state === 'loose') {
    tx = b.x; ty = b.y;
  } else if (runMode) {
    const lead = Math.min(dist(p, carrier) / spd, 0.7);
    tx = carrier.x + carrier.vx * lead;
    ty = carrier.y + carrier.vy * lead;
  } else if (carrier && p.assign) {
    const a = p.assign;
    const passPlay = play.offCall.type === 'pass';
    if (a.type === 'rush') {
      tx = carrier.x + a.lane * clamp((p.y - carrier.y) / -4, 0, 1);
      ty = carrier.y;
    } else if (a.type === 'man') {
      // trail the receiver with a reaction lag, shading toward the middle
      const r = a.rec;
      const inside = r.x < CX ? 0.7 : -0.7;
      const lag = easeOn() ? EASE.manLag : 0.1;
      tx = r.x - r.vx * lag + inside;
      ty = r.y - r.vy * lag * 0.5 - a.cushion * 0.6;
      if (play.t < (easeOn() ? EASE.reactT : 0.4)) spd *= 0.6;
    } else if (a.type === 'zone' || (a.type === 'run' && passPlay && play.t > 1.1)) {
      const zx = CX + a.zx, zy = play.los + a.zy;
      tx = zx; ty = zy;
      let nr: Player | null = null, nd = 7;
      for (const r of play.off) {
        if (!r.label) continue;
        const dd = Math.hypot(r.x - zx, r.y - zy);
        if (dd < nd) { nd = dd; nr = r; }
      }
      if (nr) { tx = (zx + nr.x) / 2; ty = Math.min(zy, nr.y - 1); }
    } else if (a.type === 'run') {
      const hb = play.hb;
      tx = hb.x + (p.x - CX) * 0.3;
      ty = Math.max(play.los - 1, hb.y - 1.5);
    }
  }
  if (easeOn()) spd *= EASE.defSpeed;
  if (p.engagedBy) spd *= 0.14;
  if (p.stun > 0) spd *= 0.3;
  steer(p, tx, ty, spd, dt);
}

// ---- collisions
function separate(play: Play): void {
  const all = play.all;
  const min = 0.75;
  for (let i = 0; i < all.length; i++) {
    const a = at(all, i);
    for (let j = i + 1; j < all.length; j++) {
      const b = at(all, j);
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d < min && d > 0.0001) {
        const push = (min - d) / 2;
        const nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
      }
    }
  }
}

// ---- ball
function syncBall(play: Play): void {
  const b = play.ball;
  if (b.state === 'held' && b.holder) {
    b.x = b.holder.x + (b.holder.side === play.offSide ? 0.35 : -0.35);
    b.y = b.holder.y - 0.6;
    b.z = 0;
  }
}

function throwTo(play: Play, qb: Player, rec: Player): void {
  let lx = rec.x, ly = rec.y, T = 0.5, d = 0;
  for (let i = 0; i < 3; i++) { // lead the receiver
    d = Math.hypot(lx - qb.x, ly - qb.y);
    const spd = Math.min(24, 13 + d * 0.35);
    T = d / spd + 0.08;
    lx = rec.x + rec.vx * T;
    ly = rec.y + rec.vy * T;
  }
  let err = 0.2 + d * 0.018;
  if (nearestDefender(play, qb, 2)) err += 0.9;
  if (Math.hypot(qb.vx, qb.vy) > 3) err += 0.4;
  if (qb.side === 'cpu') err += 0.15;
  const ang = Math.random() * Math.PI * 2;
  const r = Math.random() * err;
  play.ball = {
    state: 'air', holder: null, target: rec,
    fx: qb.x, fy: qb.y - 0.5,
    tx: clamp(lx + Math.cos(ang) * r, -2, FW + 2), ty: ly + Math.sin(ang) * r,
    t: 0, T: Math.max(0.05, T), peak: 0.6 + d * 0.11, x: qb.x, y: qb.y, z: 1,
  };
  play.thrown = true;
  if (play.offSide === 'user') play.controlled = rec;
  Sfx.throw();
}

function updateBall(play: Play, dt: number): void {
  const b = play.ball;
  if (b.state === 'held') { syncBall(play); return; }
  if (b.state === 'air') {
    b.t += dt;
    const k = Math.min(1, b.t / b.T);
    b.x = lerp(b.fx, b.tx, k);
    b.y = lerp(b.fy, b.ty, k);
    b.z = 1.2 + 4 * b.peak * k * (1 - k);
    if (k >= 1) resolveCatch(play, b);
  } else if (b.state === 'loose') {
    b.t += dt;
    b.z = Math.max(0, b.z - dt * 6);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vx *= 0.92;
    b.vy *= 0.92;
  }
}

const CATCHERS: ReadonlySet<Role> = new Set<Role>(['WR', 'TE', 'HB']);

function resolveCatch(play: Play, b: Extract<Play['ball'], { state: 'air' }>): void {
  let bo: Player | null = null, dO = Infinity, bd: Player | null = null, dD = Infinity;
  for (const o of play.off) {
    if (!CATCHERS.has(o.role)) continue;
    const dd = Math.hypot(o.x - b.tx, o.y - b.ty);
    if (dd < dO) { dO = dd; bo = o; }
  }
  for (const d of play.def) {
    if (d.engagedBy) continue;
    let dd = Math.hypot(d.x - b.tx, d.y - b.ty);
    if (d === play.controlled) dd *= 0.75;
    if (dd < dD) { dD = dd; bd = d; }
  }
  const r = Math.random();
  const oob = b.tx < 0 || b.tx > FW || b.ty < 0;
  const easy = easeOn();
  const intK = easy ? EASE.intMul : 1;
  let res: 'catch' | 'int' | 'inc' = 'inc';
  if (oob) res = 'inc';
  else if (bd && dD < 0.9 && dD < dO - 0.3) res = r < 0.3 * intK ? 'int' : 'inc';
  else if (bo && dO < 1.8) {
    let pc = 0.9;
    if (dD < 1.6) pc -= (0.12 + (0.32 * (1.6 - dD)) / 1.6) * (easy ? EASE.coverMul : 1);
    res = r < pc ? 'catch' : 'inc';
  } else if (bd && dD < 1.1 && r < 0.12 * intK) res = 'int';

  if (res === 'catch' && bo) {
    play.ball = { state: 'held', holder: bo, x: b.tx, y: b.ty, z: 0 };
    if (play.offSide === 'user') play.controlled = bo;
    Sfx.catch();
    noteFlash(play, bo.y < play.los - 15 ? 'BIG CATCH!' : 'CATCH!');
  } else if (res === 'int' && bd) {
    play.ball = { state: 'held', holder: bd, x: b.tx, y: b.ty, z: 0 };
    endPlay(play, 'int', b.ty);
  } else {
    play.ball = { state: 'loose', holder: null, x: b.tx, y: b.ty, z: 1, vx: (b.tx - b.fx) * 0.3, vy: (b.ty - b.fy) * 0.3, t: 0 };
    endPlay(play, 'inc', b.ty);
  }
}

function noteFlash(play: Play, text: string): void { play.note = text; play.noteT = 1.0; }

function checkBallCarrier(play: Play): void {
  const b = play.ball;
  const c = b.holder;
  if (!c || b.state !== 'held' || c.side !== play.offSide || !play.snapped) return;
  if (c.role === 'QB' && !play.thrown && !play.qbRun && c.y < play.los - 0.3) play.qbRun = true;
  if (c.x < 0 || c.x > FW) { endPlay(play, 'oob', c.y); return; }
  if (c.y <= 10) { endPlay(play, 'td', c.y); return; }
  for (const d of play.def) {
    if (d.engagedBy || d.stun > 0) continue;
    if (dist(d, c) < (easeOn() ? EASE.tackleR : TACKLE_R)) {
      const isUser = d === play.controlled;
      const userCarrier = c === play.controlled;
      let brk = isUser ? 0.05 : 0.1;
      if (userCarrier) brk += EASE.breakTackle;
      if (userCarrier && Input.down('a') && G.stamina > 0.1) brk += 0.07;
      if (c.role === 'QB' && !play.qbRun) brk = isUser ? 0.03 : 0.1;
      if (Math.random() < brk) {
        d.stun = 0.8;
        Sfx.hit();
        noteFlash(play, 'BROKEN TACKLE!');
        continue;
      }
      Sfx.hit();
      endPlay(play, c.y >= 110 ? 'safety' : 'tackle', c.y);
      return;
    }
  }
}

// ------------------------------------------------------------------ kicks (field goal, punt, kickoff)
// The user kicks with a two-press meter: POWER (distance), then AIM (direction).
// The CPU picks its own power/aim. Then the kicker runs up and kicks.
const tri = (x: number): number => { const f = x % 2; return f < 1 ? f : 2 - f; };

function launchKick(play: Play, k: Kick): void {
  const [base, range] = KICK_REACH[k.kind];
  const reach = base + k.power * range;
  const sp = k.spot;
  let tx: number, ty: number, T: number, peak: number;
  if (k.kind === 'fg') {
    const d = sp.y; // goal posts stand on y = 0
    const off = k.aim * d * KICK_SPREAD.fg;
    k.yards = Math.round(d);
    if (reach >= d) {
      k.short = false;
      k.good = Math.abs(off) < GOAL_HALF_WIDTH;
      tx = CX + (off * (d + 1)) / d;
      ty = -1;
    } else {
      k.short = true;
      k.good = false;
      tx = CX + (off * reach) / d;
      ty = sp.y - reach;
    }
    const travel = sp.y - ty;
    T = 0.7 + travel * 0.022;
    peak = 3 + travel * 0.11;
  } else if (k.kind === 'punt') {
    tx = CX + k.aim * KICK_SPREAD.punt;
    ty = sp.y - reach;
    k.oob = tx < 0 || tx > FW;
    tx = clamp(tx, -1, FW + 1);
    k.land = 110 - ty; // in the punting team's yards
    ty = Math.max(ty, 2);
    T = 1.4 + reach * 0.02;
    peak = 10 + reach * 0.1;
  } else {
    // kickoff travels toward the receiving team (increasing y)
    tx = CX + k.aim * KICK_SPREAD.kickoff;
    ty = sp.y + reach;
    k.oob = tx < 0 || tx > FW;
    tx = clamp(tx, -1, FW + 1);
    T = 1.5 + reach * 0.02;
    peak = 10 + reach * 0.11;
    if (k.user) {
      // after the kick the user runs down with the cover player nearest the middle
      let best: Player | null = null, bd = Infinity;
      for (const p of play.def) {
        if (p === k.kicker) continue;
        const dd = Math.abs(p.x - CX);
        if (dd < bd) { bd = dd; best = p; }
      }
      play.controlled = best;
    }
  }
  Object.assign(k, { fx: sp.x, fy: sp.y, tx, ty, T, peak });
  play.ball = { state: 'kick', holder: null, x: sp.x, y: sp.y, z: 0.3, tx, ty };
  k.kicker.kickPose = 0.45;
  Sfx.kick();
  Sfx.roar();
}

function updateKick(play: Play, k: Kick, dt: number): void {
  const b = play.ball;
  k.t += dt;
  for (const p of play.all) if (p.kickPose > 0) p.kickPose -= dt;

  if (k.phase === 'power') {
    k.power = tri(k.t / 0.9);
    if (Input.pressed('a') || k.t > 5) { k.phase = 'aim'; k.t = 0; Sfx.blip(); }
  } else if (k.phase === 'aim') {
    k.aim = Math.sin(k.t * 4.2);
    if (Input.pressed('a') || k.t > 5) { k.phase = 'run'; k.t = 0; Sfx.blip(); }
  } else if (k.phase === 'run') {
    steer(k.kicker, k.runTo.x, k.runTo.y, 5.5, dt);
    if (k.t > 0.5) { launchKick(play, k); k.phase = 'flight'; k.t = 0; }
  } else if (k.phase === 'flight' && !play.over) {
    const kk = clamp(k.t / k.T, 0, 1);
    b.x = lerp(k.fx, k.tx, kk);
    b.y = lerp(k.fy, k.ty, kk);
    b.z = 4 * k.peak * kk * (1 - kk) + (k.kind === 'fg' && !k.short ? kk * 8 : 0.3);
    kickCoverage(play, k, dt);
    if (kk >= 1) landKick(play, k);
  }
  if (k.phase === 'power' || k.phase === 'aim') steer(k.kicker, k.kicker.x, k.kicker.y, 0, dt);
  if (play.over) for (const p of play.all) { p.vx *= 0.9; p.vy *= 0.9; }

  for (const p of play.all) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.anim += Math.hypot(p.vx, p.vy) * dt * 0.9;
  }
  if (play.kind === 'kickoff') separate(play);
}

function kickCoverage(play: Play, k: Kick, dt: number): void {
  if (k.kind === 'fg') return;
  if (k.kind === 'punt') {
    for (const p of play.off) if (p !== k.kicker) steer(p, p.x, p.y - 6, p.speed * 0.8, dt);
    for (const p of play.def) steer(p, p.x, p.y - 3, p.speed * 0.4, dt);
    return;
  }
  // kickoff: kicking team sprints down, receiving team sets up the return
  for (const p of play.def) {
    if (p === play.controlled) userMove(play, p, dt);
    else if (p !== k.kicker) steer(p, lerp(p.x, k.tx, 0.3), Math.min(k.ty - 4, p.y + 10), p.speed * 0.95, dt);
    else steer(p, p.x, p.y + 5, p.speed * 0.5, dt);
  }
  for (const p of play.off) {
    if (p === play.controlled) userMove(play, p, dt);
    else if (p.returner) steer(p, k.tx, k.ty, p.speed, dt);
    else steer(p, p.x + (k.tx - p.x) * 0.15, p.sy + 8, p.speed * 0.6, dt);
  }
}

function landKick(play: Play, k: Kick): void {
  if (k.kind === 'fg') { endPlay(play, 'fg', k.ty); return; }
  if (k.kind === 'punt') { endPlay(play, 'punt', k.ty); return; }
  if (k.oob) { endPlay(play, 'koob', k.ty); return; }
  if (k.ty >= 110) { endPlay(play, 'touchback', k.ty); return; }
  const r = play.returner;
  if (!r) { endPlay(play, 'touchback', k.ty); return; }
  k.catchOn = 110 - k.ty;
  k.phase = 'return';
  if (dist(r, { x: k.tx, y: k.ty }) < 2.5) {
    play.ball = { state: 'held', holder: r, x: r.x, y: r.y, z: 0 };
    Sfx.catch();
  } else {
    play.ball = { state: 'loose', holder: null, x: k.tx, y: k.ty, z: 1, vx: (k.tx - k.fx) * 0.08, vy: 6, t: 0 };
    noteFlash(play, 'LOOSE BALL!');
  }
}

/** Returner picks up a bouncing kickoff (or it rolls into the end zone for a touchback). */
function checkLooseKickoff(play: Play): void {
  const b = play.ball;
  if (play.kind !== 'kickoff' || b.state !== 'loose' || play.over) return;
  const r = play.returner;
  if (b.y >= 110 || !r) { endPlay(play, 'touchback', b.y); return; }
  if (b.t > 3) { // nobody picked it up: the ball is dead
    if (play.kick) play.kick.catchOn = 110 - b.y;
    endPlay(play, 'tackle', b.y);
    return;
  }
  if (dist(r, b) < 1.1) {
    play.ball = { state: 'held', holder: r, x: r.x, y: r.y, z: 0 };
    if (play.kick) play.kick.catchOn = 110 - r.y;
    Sfx.catch();
  }
}

// ------------------------------------------------------------------ results
type Next =
  | { readonly kind: 'kickoff'; readonly receiver: Side }
  | { readonly kind: 'poss'; readonly side: Side; readonly ballOn: number; readonly msg: string }
  | { readonly kind: 'same'; readonly msg: string };

function endPlay(play: Play, kind: PlayResult, y: number): void {
  if (play.over) return;
  play.over = true;
  play.result = kind;
  G.state = 'result';
  G.stateT = 0;
  const off = play.offSide, def = play.defSide;
  const offName = sideName(off), defName = sideName(def);
  let big = '', small = '', color = '#ffffff';
  const prevOn = G.ballOn;

  if (kind !== 'td' && kind !== 'fg') Sfx.whistle();

  if (play.kind === 'kickoff' && (kind === 'tackle' || kind === 'oob' || kind === 'touchback' || kind === 'koob')) {
    let on: number;
    if (kind === 'touchback') { on = 25; big = 'TOUCHBACK'; }
    else if (kind === 'koob') { on = 40; big = 'KICK OUT OF BOUNDS'; color = '#ff9040'; }
    else {
      on = clamp(Math.round(110 - y), 1, 99);
      const ret = Math.max(0, on - Math.round(play.kick?.catchOn ?? on));
      big = kind === 'oob' ? 'OUT OF BOUNDS' : `${ret} YARD RETURN`;
      if (ret >= 30) color = '#ffe040';
    }
    setPossession(off, on);
    small = `${offName} BALL AT ${spotText(on)}`;
    play.pending = { type: 'series' };
    G.msg = { big, small, color };
    return;
  }

  let next: Next;
  switch (kind) {
    case 'td':
      G.score[off] += 7;
      big = 'TOUCHDOWN!';
      small = `${offName} SCORES  +7`;
      color = '#ffe040';
      Sfx.cheer();
      Sfx.score();
      next = { kind: 'kickoff', receiver: def };
      break;
    case 'safety':
      G.score[def] += 2;
      big = 'SAFETY!';
      small = `${defName} +2`;
      color = '#ff6060';
      Sfx.cheer();
      next = { kind: 'kickoff', receiver: def };
      break;
    case 'int': {
      big = 'INTERCEPTED!';
      color = '#ff6060';
      const spot = 110 - y; // yards from the offense's own goal
      small = spot >= 100 ? 'TOUCHBACK' : `${defName} BALL`;
      next = { kind: 'poss', side: def, ballOn: spot >= 100 ? 20 : 100 - spot, msg: small };
      Sfx.bad();
      break;
    }
    case 'inc':
      big = 'INCOMPLETE';
      next = advanceDowns(0);
      small = next.msg;
      break;
    case 'fg': {
      const k = play.kick;
      if (k?.good) {
        G.score[off] += 3;
        big = "IT'S GOOD!";
        small = `${k.yards} YD FIELD GOAL  +3`;
        color = '#ffe040';
        Sfx.cheer();
        next = { kind: 'kickoff', receiver: def };
      } else {
        big = 'NO GOOD!';
        small = `${k?.yards ?? 0} YD ATTEMPT MISSED`;
        color = '#ff6060';
        Sfx.bad();
        next = { kind: 'poss', side: def, ballOn: Math.max(20, 100 - (prevOn - 7)), msg: small };
      }
      break;
    }
    case 'punt': {
      const k = play.kick;
      big = 'PUNT';
      const land = k?.land ?? 100;
      if (land >= 100) { small = 'TOUCHBACK'; next = { kind: 'poss', side: def, ballOn: 20, msg: small }; }
      else {
        const on = clamp(Math.round(land), 1, 99);
        small = `${on - prevOn} YARDS${k?.oob ? '  OUT OF BOUNDS' : ''}`;
        next = { kind: 'poss', side: def, ballOn: 100 - on, msg: small };
      }
      break;
    }
    case 'tackle':
    case 'oob':
    case 'touchback':
    case 'koob': {
      const spot = clamp(110 - y, 0.5, 99.5);
      const gained = Math.round(spot) - prevOn;
      const sack = play.ball.holder === play.qb && !play.thrown && !play.qbRun && gained < 0;
      big = sack ? 'SACK!' : kind === 'oob' ? 'OUT OF BOUNDS' : gained > 0 ? `+${gained} YARDS` : gained < 0 ? `LOSS OF ${-gained}` : 'NO GAIN';
      if (sack) color = '#ff9040';
      next = advanceDowns(gained);
      small = next.msg;
      if (gained >= 20 && !sack && kind !== 'oob') color = '#ffe040';
      break;
    }
    default:
      return assertNever(kind, 'play result');
  }

  // clock: incomplete passes / scores / changes of possession stop it, otherwise run-off
  if (kind === 'tackle') G.clock = Math.max(0, G.clock - 5);

  let pending: Pending | null = null;
  if (next.kind === 'kickoff') pending = { type: 'kickoff', receiver: next.receiver };
  else if (next.kind === 'poss' && next.side !== G.poss) {
    pending = { type: 'poss', side: next.side, ballOn: next.ballOn };
    if (kind === 'inc' || kind === 'tackle' || kind === 'oob') small = next.msg;
  }
  play.pending = pending;
  G.msg = { big, small, color };
}

function advanceDowns(gained: number): Extract<Next, { kind: 'poss' | 'same' }> {
  const newOn = clamp(G.ballOn + gained, 1, 99);
  if (newOn >= G.fdLine) {
    G.ballOn = newOn;
    G.down = 1;
    G.fdLine = Math.min(100, newOn + 10);
    Sfx.catch();
    return { kind: 'same', msg: 'FIRST DOWN!' };
  }
  if (G.down === 4) return { kind: 'poss', side: other(G.poss), ballOn: 100 - newOn, msg: 'TURNOVER ON DOWNS' };
  G.down++;
  G.ballOn = newOn;
  const toGo = G.fdLine - newOn;
  return { kind: 'same', msg: `${ordinal(G.down)} & ${G.fdLine >= 100 ? 'GOAL' : toGo}` };
}

function afterPlay(): void {
  const pend = cur().pending;
  if (pend?.type === 'kickoff') G.pendingKickoff = pend.receiver;
  else if (pend?.type === 'poss') setPossession(pend.side, pend.ballOn);

  if (G.clock <= 0) { endQuarter(); return; }
  if (G.pendingKickoff) { nextSeries(); return; }
  if (pend && (pend.type === 'poss' || pend.type === 'series')) {
    const s = G.poss;
    banner(s === 'user' ? 'YOUR BALL' : 'DEFENSE!', `${sideName(s)} BALL AT ${spotText(G.ballOn)}`, 'next', 1.6);
    return;
  }
  toPlaycall();
}

function endQuarter(): void {
  if (G.quarter >= 4) {
    const u = G.score.user, c = G.score.cpu;
    banner('FINAL', '', 'gameover', 1.6);
    G.final = u > c ? 'YOU WIN!' : u < c ? 'YOU LOSE' : 'TIE GAME';
    if (u > c) Sfx.score();
    return;
  }
  G.quarter++;
  G.clock = QUARTER_SECONDS;
  if (G.quarter === 3) {
    G.pendingKickoff = other(G.firstReceiver);
    banner('HALFTIME', `${sideName(G.pendingKickoff)} RECEIVES THE KICKOFF`, 'next', 2.4);
  } else {
    const small = G.pendingKickoff ? 'KICKOFF' : `${ordinal(G.down)} & ${toGoText()}  ${spotText(G.ballOn)}`;
    banner(`END OF ${ordinal(G.quarter - 1)} QTR`, small, 'next', 2);
  }
}
