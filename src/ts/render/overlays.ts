// Menus and panels drawn over the match: play calling, kick meter, messages, game over, pause.
import { drawText, drawTextOutline } from '../font.js';
import {
  DEF_ASSIGN, DEF_CALLS, DEF_FORM, FW, GOAL_HALF_WIDTH, KICK_REACH, KICK_SPREAD, OFF_CALLS, OFF_FORM, kickIsFieldGoal,
} from '../game/rules.js';
import { G, ordinal, spotText, toGoText } from '../game/state.js';
import type { DefCall, Kick, Message, OffCall } from '../game/types.js';
import { TEAMS, pixLine } from '../sprites.js';
import { H, W, clamp } from '../util.js';

export function drawPlaycall(g: CanvasRenderingContext2D): void {
  const userOff = G.poss === 'user';
  const calls: readonly (OffCall | DefCall)[] = userOff ? OFF_CALLS : DEF_CALLS;
  const n = calls.length;
  const bw = 86, bh = 74, gap = 8;
  const total = n * bw + (n - 1) * gap;
  const x0 = Math.round(W / 2 - total / 2);
  const y0 = H - bh - 10;
  g.globalAlpha = 0.72;
  g.fillStyle = '#05081c';
  g.fillRect(0, y0 - 22, W, H - y0 + 22);
  g.globalAlpha = 1;
  drawTextOutline(g, userOff ? 'OFFENSE - CALL A PLAY' : 'DEFENSE - CALL A PLAY', W / 2, y0 - 16, '#ffe23a', 1, 'center');
  calls.forEach((c, i) => {
    const bx = x0 + i * (bw + gap), by = y0;
    const sel = G.menuIdx === i;
    g.fillStyle = sel ? '#1e3480' : '#0e1840';
    g.fillRect(bx, by, bw, bh);
    g.fillStyle = sel ? (Math.floor(G.t * 4) % 2 ? '#ffe23a' : '#ffffff') : '#2a3a70';
    g.fillRect(bx, by, bw, 1); g.fillRect(bx, by + bh - 1, bw, 1);
    g.fillRect(bx, by, 1, bh); g.fillRect(bx + bw - 1, by, 1, bh);
    g.fillStyle = '#ffe23a'; // key badge
    g.fillRect(bx + 3, by + 3, 9, 9);
    drawText(g, String(i + 1), bx + 5, by + 4, '#000');
    let name = c.name;
    if (c.id === 'kick') name = kickIsFieldGoal(G.ballOn) ? `FG ${100 - G.ballOn + 17} YD` : 'PUNT';
    drawText(g, name, bx + bw / 2, by + bh - 10, '#ffffff', 1, 'center');
    if ('type' in c) drawOffDiagram(g, c, bx, by, bw);
    else drawDefDiagram(g, c, bx, by, bw);
  });
  drawText(g, `${ordinal(G.down)} & ${toGoText()}  ${spotText(G.ballOn)}`, x0, H - 8, '#8aa4f0');
  drawText(g, `< > + SPACE  OR  1 2 3${userOff ? ' 4' : ''}`, x0 + total, H - 8, '#8aa4f0', 1, 'right');
}

function drawOffDiagram(g: CanvasRenderingContext2D, call: OffCall, bx: number, by: number, bw: number): void {
  const ox = bx + bw / 2, oy = by + 46;
  const X = (dx: number): number => Math.round(ox + dx * 1.7);
  const Y = (dy: number): number => Math.round(oy + Math.max(-26, dy) * 1.3);
  g.fillStyle = '#5a6aa0';
  g.fillRect(bx + 4, oy - 1, bw - 8, 1);
  if (call.type === 'kick') {
    for (let i = 0; i <= 12; i++) {
      const k = i / 12;
      g.fillStyle = '#ffe23a';
      g.fillRect(Math.round(ox - 18 + k * 36), Math.round(oy + 6 - Math.sin(k * Math.PI) * 26), 2, 2);
    }
  }
  for (const f of OFF_FORM) {
    const x = X(f.dx), y = Math.round(oy + f.dy * 1.6);
    if (call.routes && f.label) {
      let px = x, py = y;
      for (const [dx, dy] of call.routes[f.label]) {
        const nx = X(f.dx + dx), ny = Y(dy);
        pixLine(g, px, py, nx, ny, '#ffe23a');
        px = nx; py = ny;
      }
    }
    g.fillStyle = f.role === 'QB' ? '#ffffff' : '#9ab0ff';
    g.fillRect(x - 1, y - 1, 3, 3);
  }
  if (call.type === 'run') {
    const hx = X(0), hy = Math.round(oy + 6.4 * 1.6);
    pixLine(g, hx, hy, hx + 4, oy - 14, '#ffe23a');
    g.fillStyle = '#ffe23a';
    g.fillRect(hx + 3, oy - 16, 3, 2);
  }
}

function drawDefDiagram(g: CanvasRenderingContext2D, call: DefCall, bx: number, by: number, bw: number): void {
  const ox = bx + bw / 2, oy = by + 52;
  const X = (dx: number): number => Math.round(ox + dx * 1.7);
  const Y = (dy: number): number => Math.round(oy + dy * 2.2);
  g.fillStyle = '#5a6aa0';
  g.fillRect(bx + 4, oy, bw - 8, 1);
  const as = DEF_ASSIGN[call.id];
  for (const f of DEF_FORM) {
    const a = as[f.id];
    const x = X(f.dx), y = Y(f.dy);
    if (a.type === 'rush') pixLine(g, x, y, x, oy + 5, '#ff6060');
    else if (a.type === 'run') pixLine(g, x, y, x, oy - 2, '#ff9040');
    else if (a.type === 'zone') {
      g.fillStyle = 'rgba(80,160,255,0.35)';
      g.fillRect(X(a.zx) - 5, Y(a.zy) - 3, 10, 6);
    } else {
      const rf = OFF_FORM.find((o) => o.label === a.rec);
      if (rf) pixLine(g, x, y, X(rf.dx), oy + 2, '#c0c0ff', true);
    }
    g.fillStyle = '#ffffff';
    g.fillRect(x - 1, y - 1, 1, 1); g.fillRect(x + 1, y - 1, 1, 1);
    g.fillRect(x, y, 1, 1);
    g.fillRect(x - 1, y + 1, 1, 1); g.fillRect(x + 1, y + 1, 1, 1);
  }
}

export function drawKickMeter(g: CanvasRenderingContext2D, k: Kick): void {
  if (!k.user || k.phase === 'idle' || k.phase === 'return' || (k.phase === 'flight' && k.t > 0.5)) return;
  const bw = 120;
  const x0 = Math.round(W / 2 - bw / 2) + 14;
  const y0 = H - 36;
  g.globalAlpha = 0.78;
  g.fillStyle = '#05081c';
  g.fillRect(x0 - 44, y0 - 22, bw + 64, 52);
  g.globalAlpha = 1;
  const prompt = k.phase === 'power' ? 'SPACE: SET POWER' : k.phase === 'aim' ? 'SPACE: SET AIM' : '';
  if (prompt) drawText(g, prompt, x0 + bw / 2 - 16, y0 - 16, '#ffffff', 1, 'center');

  // POWER bar
  drawText(g, 'POWER', x0 - 38, y0, k.phase === 'power' ? '#ffe23a' : '#8aa4f0');
  g.fillStyle = '#000';
  g.fillRect(x0 - 1, y0 - 1, bw + 2, 9);
  g.fillStyle = '#2a3460';
  g.fillRect(x0, y0, bw, 7);
  const pw = Math.round(bw * clamp(k.power, 0, 1));
  for (let i = 0; i < pw; i++) {
    const f = i / bw;
    g.fillStyle = f < 0.5 ? '#40d060' : f < 0.8 ? '#ffd23a' : '#ff6a2a';
    g.fillRect(x0 + i, y0, 1, 7);
  }
  if (k.kind === 'fg') { // white tick = minimum power to reach the goal posts
    const need = clamp((k.spot.y - KICK_REACH.fg[0]) / KICK_REACH.fg[1], 0, 1);
    g.fillStyle = '#ffffff';
    g.fillRect(x0 + Math.round(need * bw), y0 - 3, 1, 13);
  }

  // AIM bar
  const y1 = y0 + 14;
  drawText(g, 'AIM', x0 - 38, y1, k.phase === 'aim' ? '#ffe23a' : '#8aa4f0');
  g.fillStyle = '#000';
  g.fillRect(x0 - 1, y1 - 1, bw + 2, 9);
  g.fillStyle = '#2a3460';
  g.fillRect(x0, y1, bw, 7);
  if (k.kind === 'fg') { // green = between the uprights
    const half = Math.round((clamp(GOAL_HALF_WIDTH / (k.spot.y * KICK_SPREAD.fg), 0, 1) * bw) / 2);
    g.fillStyle = '#40d060';
    g.fillRect(x0 + bw / 2 - half, y1, half * 2, 7);
  } else { // red = out of bounds
    const half = Math.round((clamp(FW / 2 / KICK_SPREAD[k.kind], 0, 1) * bw) / 2);
    g.fillStyle = '#ff5050';
    g.fillRect(x0, y1, bw / 2 - half, 7);
    g.fillRect(x0 + bw / 2 + half, y1, bw / 2 - half, 7);
  }
  g.fillStyle = '#5a6aa0';
  g.fillRect(x0 + bw / 2, y1, 1, 7);
  if (k.phase !== 'power') {
    const nx = Math.round(x0 + bw / 2 + (k.aim * bw) / 2);
    g.fillStyle = '#ffffff';
    g.fillRect(nx - 1, y1 - 3, 2, 13);
  }
}

export function drawMessage(g: CanvasRenderingContext2D, m: Message): void {
  const y = 78;
  g.globalAlpha = 0.6;
  g.fillStyle = '#000';
  g.fillRect(0, y - 8, W, m.small ? 44 : 34);
  g.globalAlpha = 1;
  drawTextOutline(g, m.big, W / 2, y, m.color, 3, 'center', '#000', 1);
  if (m.small) drawText(g, m.small, W / 2, y + 26, '#ffffff', 1, 'center');
}

export function drawGameOver(g: CanvasRenderingContext2D): void {
  g.globalAlpha = 0.88;
  g.fillStyle = '#05081c';
  g.fillRect(0, 0, W, H);
  g.globalAlpha = 1;
  drawTextOutline(g, 'FINAL', W / 2, 24, '#8aa4f0', 2, 'center');
  const u = TEAMS[G.user], c = TEAMS[G.cpu];
  drawTextOutline(g, u.name, W / 2 - 80, 64, u.light, 2, 'center');
  drawTextOutline(g, c.name, W / 2 + 80, 64, c.light, 2, 'center');
  drawTextOutline(g, String(G.score.user), W / 2 - 80, 84, '#ffffff', 4, 'center');
  drawTextOutline(g, String(G.score.cpu), W / 2 + 80, 84, '#ffffff', 4, 'center');
  drawText(g, '-', W / 2, 94, '#ffffff', 2, 'center');
  const col = G.final === 'YOU WIN!' ? '#ffe23a' : G.final === 'YOU LOSE' ? '#ff6060' : '#ffffff';
  drawTextOutline(g, G.final, W / 2, 136, col, 3, 'center', '#000', 1);
  if (G.stateT > 1.5 && Math.floor(G.t * 2) % 2 === 0) drawText(g, 'PRESS START', W / 2, 180, '#ffffff', 1, 'center');
}

export function drawPause(g: CanvasRenderingContext2D): void {
  g.globalAlpha = 0.7;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.globalAlpha = 1;
  drawTextOutline(g, 'PAUSED', W / 2, 50, '#ffe23a', 3, 'center');
  ['RESUME', 'QUIT TO TITLE'].forEach((s, i) => {
    const sel = G.pauseIdx === i;
    drawText(g, (sel ? '> ' : '  ') + s, W / 2 - 40, 96 + i * 16, sel ? '#ffffff' : '#7080b0', 1);
  });
  const help = [
    'ARROWS/WASD  MOVE',
    'SPACE  SNAP / SPRINT / SHED BLOCK',
    'KICKS: SPACE = POWER, SPACE = AIM',
    '1 2 3 4  THROW TO RECEIVER',
    'SHIFT/Q  SWITCH DEFENDER',
    'F  FULLSCREEN     M  MUTE',
  ];
  help.forEach((s, i) => drawText(g, s, W / 2, 140 + i * 11, '#8aa4f0', 1, 'center'));
}

