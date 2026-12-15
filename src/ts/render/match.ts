// Draws the match in the broadcast view: field, players, ball, HUD and overlays.
import { drawBall, TEAMS } from '../sprites.js';
import { drawText, drawTextOutline, makeBandedText, textWidth } from '../font.js';
import { CX, FW } from '../game/rules.js';
import { G, fmtClock, ordinal, playOrNull, spotText, teamOf, toGoText, userCanPass } from '../game/state.js';
import type { Play, Player } from '../game/types.js';
import type { Facing, Pose } from '../players.js';
import { H, W, clamp, fade, lerp } from '../util.js';
import { VIEW, benchFigures, cam, drawField, drawFigure, drawGoalPost, drawRing, project, type DrawnFigure } from './view.js';
import { drawGameOver, drawKickMeter, drawMessage, drawPause, drawPlaycall } from './overlays.js';

// ------------------------------------------------------------------ camera
export function updateCamera(dt: number): void {
  const play = playOrNull();
  if (!play) return;
  const b = play.ball;
  let fy: number, fx: number;
  if (G.state === 'playcall' || G.state === 'banner' || G.state === 'presnap' || (!play.snapped && play.kind !== 'kickoff')) {
    fy = play.kind === 'kickoff' ? play.los + 6 : play.los;
    fx = CX;
  } else if (b.state === 'air' || b.state === 'kick') {
    fy = lerp(b.y, b.ty, 0.45); fx = lerp(b.x, b.tx, 0.45);
  } else if (b.holder) {
    fy = b.holder.y - 3; fx = b.holder.x; // look a little ahead of the carrier
  } else {
    fy = b.y; fx = b.x;
  }
  const k = Math.min(1, dt * 4);
  cam.wy += (clamp(fy + VIEW.BACK, 14, 134) - cam.wy) * k;
  cam.x += (clamp(CX + (fx - CX) * 0.6, CX - 14, CX + 14) - cam.x) * k;
}

/** Cut the camera straight to the line of scrimmage (new play). */
export function snapCamera(): void {
  const play = playOrNull();
  cam.wy = clamp((play?.los ?? 85) + VIEW.BACK, 14, 134);
  cam.x = CX;
}

// ------------------------------------------------------------------ players
const JERSEY: Readonly<Record<Player['role'], readonly number[]>> = {
  QB: [12, 7, 9], HB: [38, 22, 28], WR: [84, 81, 11, 88], TE: [88, 86], OL: [77, 66, 55, 72, 68],
  DL: [90, 94, 92, 99], LB: [52, 54, 56], CB: [21, 24], S: [31, 33],
};

function jerseyFor(play: Play, p: Player): number {
  if (p.number !== null) return p.number;
  const list = JERSEY[p.role];
  const same = (p.side === play.offSide ? play.off : play.def).filter((o) => o.role === p.role);
  p.number = list[Math.max(0, same.indexOf(p)) % list.length] ?? 0;
  return p.number;
}

function poseOf(play: Play, p: Player): Pose {
  if (p.kickPose > 0) return 'kick';
  if (Math.hypot(p.vx, p.vy) > 0.6) return Math.floor(p.anim * 2.2) % 2 ? 'runA' : 'runB';
  if (!play.snapped && play.kind !== 'kickoff') {
    if (p.role === 'OL' || p.role === 'DL' || p.role === 'TE') return 'stance';
    if (p.role !== 'QB') return 'crouch';
  }
  return 'stand';
}

function facingOf(play: Play, p: Player): Facing {
  if (Math.hypot(p.vx, p.vy) > 1 && Math.abs(p.vy) > Math.abs(p.vx) * 0.4) return p.vy > 0 ? 'front' : 'back';
  return p.side === play.offSide ? 'back' : 'front';
}

type Fig =
  | { readonly kind: 'bench'; readonly y: number; readonly i: number }
  | { readonly kind: 'ref'; readonly y: number }
  | { readonly kind: 'player'; readonly y: number; readonly p: Player };

// ------------------------------------------------------------------ main draw
export function drawFootball(g: CanvasRenderingContext2D): void {
  const play = playOrNull();
  if (!play) return;
  drawField(g, TEAMS[teamOf(play.offSide)], TEAMS[teamOf(play.defSide)]);

  // line of scrimmage (blue) + first-down line (yellow)
  if (G.state !== 'gameover') {
    const line = (y: number, col: string): void => {
      const p = project(0, y);
      if (!p || p.y > H || p.y < 0) return;
      g.fillStyle = col;
      g.fillRect(Math.floor(p.x), Math.round(p.y), Math.ceil(FW * p.s), p.d < 20 ? 2 : 1);
    };
    line(play.los, '#3a7cff');
    if (G.fdLine < 100 && play.kind === 'normal') line(110 - G.fdLine, '#ffe23a');
  }
  drawGoalPost(g, 0);

  // everything standing on the field, far to near
  const ctl = play.preview ? null : play.controlled;
  const bench = benchFigures(teamOf(play.offSide), teamOf(play.defSide));
  const ref = { x: clamp(play.ball.x, 8, FW - 8), y: play.los - 13 };
  const figs: Fig[] = bench.map((b, i) => ({ kind: 'bench', y: b.y, i }));
  if (play.kind === 'normal') figs.push({ kind: 'ref', y: ref.y });
  for (const p of play.all) figs.push({ kind: 'player', y: p.y, p });
  figs.sort((a, b) => a.y - b.y);
  const drawn = new Map<Player, DrawnFigure>();
  const ringCol = Math.floor(G.t * 6) % 2 ? '#ffe23a' : '#ffc020';
  for (const f of figs) {
    if (f.kind === 'bench') {
      const b = bench[f.i];
      if (b) drawFigure(g, b, b.look);
    } else if (f.kind === 'ref') {
      drawFigure(g, ref, { kit: 'ref', facing: 'front', pose: 'stand', skin: '#f1c27d', number: null });
    } else {
      const p = f.p;
      const d = drawFigure(g, p, {
        kit: p.team, facing: facingOf(play, p), pose: poseOf(play, p), skin: p.skin, number: jerseyFor(play, p),
      }, { ring: p === ctl ? ringCol : null });
      if (d) drawn.set(p, d);
    }
  }

  drawBallLayer(g, play, drawn);
  drawReceiverBadges(g, play, drawn);
  if (play.noteT > 0 && play.note) drawTextOutline(g, play.note, W / 2, 46, '#ffe23a', 2, 'center', '#000');

  drawHUD(g);
  if (G.state === 'playcall') drawPlaycall(g);
  if (play.kick && G.state === 'live') drawKickMeter(g, play.kick);
  drawStatusBox(g, play);
  if (G.state === 'result' && G.stateT > 0.25 && G.msg) drawMessage(g, G.msg);
  if (G.state === 'banner' && G.msg) {
    g.globalAlpha = 0.55;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
    drawMessage(g, G.msg);
  }
  if (G.state === 'gameover') drawGameOver(g);
  if (G.paused) drawPause(g);
  if (G.t < 0.3) fade(g, 1 - G.t / 0.3);
}

function drawBallLayer(g: CanvasRenderingContext2D, play: Play, drawn: ReadonlyMap<Player, DrawnFigure>): void {
  const b = play.ball;
  if (b.state === 'held') {
    const h = b.holder ? drawn.get(b.holder) : undefined;
    if (h) drawBall(g, h.p.x + h.size * 0.22, h.p.y - h.size * 0.5, 0, h.size >= 30, 1);
    return;
  }
  const gp = project(b.x, b.y), bp = project(b.x, b.y, b.z);
  if (gp && bp) {
    g.globalAlpha = 1;
    drawRingShadow(g, gp.x, gp.y, gp.s);
    drawBall(g, bp.x, bp.y, Math.floor(G.t * 14), bp.s > 5, bp.s > 9 ? 2 : 1);
  }
  if (b.state === 'air') { // pass landing marker
    const m = project(b.tx, b.ty);
    if (m) {
      const rx = Math.max(3, m.s * 1.1);
      drawRing(g, m.x, m.y, rx, Math.max(1, rx * 0.3), Math.floor(G.t * 10) % 2 ? '#ffffff' : '#ffe23a');
    }
  }
}

function drawRingShadow(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  g.fillStyle = 'rgba(0,0,0,0.45)';
  const rx = Math.max(1, Math.round(s * 0.5));
  g.fillRect(Math.round(x - rx), Math.round(y), rx * 2, 1);
}

function drawReceiverBadges(g: CanvasRenderingContext2D, play: Play, drawn: ReadonlyMap<Player, DrawnFigure>): void {
  const presnapPass = play.offSide === 'user' && !play.snapped && play.offCall.type === 'pass';
  if (G.state === 'result' || !(presnapPass || userCanPass())) return;
  for (const p of play.off) {
    if (!p.label || p === play.ball.holder) continue;
    const h = drawn.get(p);
    if (!h) continue;
    const x = Math.round(h.p.x), y = Math.round(h.p.y - h.size - 15);
    g.fillStyle = '#000';
    g.fillRect(x - 5, y - 2, 11, 12);
    g.fillStyle = '#ffe23a';
    g.fillRect(x - 4, y - 1, 9, 10);
    drawText(g, p.label, x - 2, y + 1, '#000');
  }
}

// ------------------------------------------------------------------ HUD
let hudLogo: readonly [HTMLCanvasElement, HTMLCanvasElement] | null = null;

function hudBox(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill = '#11131e'): void {
  g.fillStyle = '#000';
  g.fillRect(x - 1, y - 1, w + 2, h + 2);
  g.fillStyle = '#8a8c98';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#3a3c48';
  g.fillRect(x + 1, y + 1, w - 1, h - 1);
  g.fillStyle = fill;
  g.fillRect(x + 1, y + 1, w - 2, h - 2);
}

function drawHUD(g: CanvasRenderingContext2D): void {
  hudLogo ??= [
    makeBandedText('OPEN CODE', 1, ['#fff27a', '#ffd23a', '#ffa024', '#ec5410'], '#2a0c00', '#000', 1),
    makeBandedText('FOOTBALL', 1, ['#ffe23a', '#ffc020', '#ff9a10'], '#2a0c00', '#000', 1),
  ];
  hudBox(g, 2, 2, 64, 23, '#14101c');
  g.drawImage(hudLogo[0], 5, 3);
  g.drawImage(hudLogo[1], 13, 13);
  let x = 70;
  for (const side of ['user', 'cpu'] as const) {
    const t = TEAMS[teamOf(side)];
    hudBox(g, x, 4, 60, 17);
    g.fillStyle = t.badge;
    g.fillRect(x + 2, 6, 25, 13);
    g.fillStyle = t.badgeLine;
    g.fillRect(x + 4, 17, 21, 1);
    drawTextOutline(g, t.abbr, x + 14, 9, '#ffffff', 1, 'center', '#000');
    if (G.poss === side) drawBall(g, x + 32, 13, 0);
    drawTextOutline(g, String(G.score[side]), x + 57, 9, '#ffffff', 1, 'right', '#000');
    x += 63;
  }
  hudBox(g, x, 4, 62, 17);
  drawText(g, `${ordinal(Math.min(4, G.quarter))} ${fmtClock(G.clock)}`, x + 31, 9, '#ffffff', 1, 'center');
  x += 65;
  hudBox(g, x, 4, 58, 17);
  const play = playOrNull();
  const dd = play && play.kind === 'kickoff' && !play.over ? 'KICKOFF' : `${ordinal(G.down)} & ${toGoText()}`;
  drawText(g, dd, x + 29, 9, '#ffffff', 1, 'center');
  x += 61;
  hudBox(g, x, 4, W - 2 - x, 17, '#a01818');
  drawTextOutline(g, spotText(G.ballOn), x + (W - 2 - x) / 2, 9, '#ffffff', 1, 'center', '#000');
}

/** Bottom-left box: who you control + what to press now. */
function drawStatusBox(g: CanvasRenderingContext2D, play: Play): void {
  if (G.state === 'playcall' || G.state === 'gameover' || G.paused) return;
  const userOff = play.offSide === 'user';
  let text = '', blink = false;
  if (G.state === 'presnap') {
    if (play.kind === 'kickoff') { text = play.kick?.user ? 'SPACE: KICKOFF' : 'GET READY'; blink = play.kick?.user ?? false; }
    else if (userOff) { text = play.kind === 'kick' ? 'SPACE: KICK' : 'SPACE: SNAP'; blink = true; }
    else text = 'PRE-PLAY  SHIFT/Q';
  } else if (G.state === 'live' && !play.over) {
    if (play.kick && (play.kick.phase === 'power' || play.kick.phase === 'aim')) return;
    if (userCanPass()) text = '1-4: THROW';
    else if (!userOff) text = 'SHIFT/Q: SWITCH';
    else text = 'SPACE: SPRINT';
  } else return;
  const t = TEAMS[G.user];
  const w = 40 + textWidth(text) + 8;
  const y = H - 21;
  hudBox(g, 3, y, w, 17);
  g.fillStyle = t.badge;
  g.fillRect(5, y + 2, 24, 13);
  drawTextOutline(g, t.abbr, 17, y + 5, '#ffffff', 1, 'center', '#000');
  if (!blink || Math.floor(G.t * 2.5) % 2 === 0) drawText(g, text, 34, y + 5, '#ffffff');
  if (G.state === 'live' && play.controlled) { // stamina bar
    g.fillStyle = '#000';
    g.fillRect(3, H - 3, w, 3);
    g.fillStyle = G.stamina > 0.3 ? '#40e060' : '#e04040';
    g.fillRect(4, H - 2, Math.round((w - 2) * G.stamina), 1);
  }
}
