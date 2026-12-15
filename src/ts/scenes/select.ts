// Team select: big animated players from the match, one panel per team.
import { Sfx } from '../audio.js';
import { drawText, drawTextOutline } from '../font.js';
import { Input } from '../input.js';
import { getBigPlayer, type Pose } from '../players.js';
import { TEAMS, TEAM_KEYS, pixEllipse, pixLine, skinAt, type TeamKey } from '../sprites.js';
import { W, at, fade } from '../util.js';
import { Scenes, type Scene } from './manager.js';

const PANEL: Readonly<Record<TeamKey, { readonly bg: string; readonly band: string; readonly number: number; readonly skin: number }>> = {
  oc: { bg: '#6a1010', band: '#c41e1e', number: 12, skin: 1 },
  riv: { bg: '#14266a', band: '#2f50c0', number: 52, skin: 2 },
};

let t = 0;
let idx = 0;
let done = -1;

export const Select: Scene<'select'> = {
  enter(): void {
    t = 0;
    idx = 0;
    done = -1;
  },

  update(dt: number): void {
    t += dt;
    if (done >= 0) {
      done += dt;
      if (done > 0.6) Scenes.go('football', at(TEAM_KEYS, idx));
      return;
    }
    if (Input.pressed('left') || Input.pressed('right')) {
      idx = 1 - idx;
      Sfx.blip();
    }
    if (Input.pressed('pause')) { Scenes.go('title', { fromIntro: false }); return; }
    if (t > 0.2 && Input.confirm()) {
      Sfx.select();
      Sfx.stopMusic(0.6);
      done = 0;
    }
  },

  draw(g: CanvasRenderingContext2D): void {
    drawChalkboard(g, t);
    drawTextOutline(g, 'CHOOSE YOUR TEAM', W / 2, 14, '#ffd23a', 2, 'center', '#000', 1);

    TEAM_KEYS.forEach((key, i) => {
      const team = TEAMS[key];
      const look = PANEL[key];
      const sel = idx === i;
      const px = i === 0 ? 26 : 226, py = 40, pw = 132, ph = 140;
      g.fillStyle = sel ? look.bg : '#101c44';
      g.fillRect(px, py, pw, ph);
      g.fillStyle = sel ? look.band : '#1a2a5a';
      g.fillRect(px, py, pw, 6);
      g.fillRect(px, py + ph - 6, pw, 6);
      // spotlight
      g.fillStyle = sel ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.03)';
      g.beginPath();
      g.moveTo(px + pw / 2 - 14, py + 6); g.lineTo(px + pw / 2 + 14, py + 6);
      g.lineTo(px + pw / 2 + 44, py + 104); g.lineTo(px + pw / 2 - 44, py + 104);
      g.closePath();
      g.fill();
      // border
      const blink = done >= 0 ? Math.floor(t * 16) % 2 : Math.floor(t * 3) % 2;
      g.fillStyle = sel && blink ? '#ffe060' : sel ? '#ffffff' : '#2a3a70';
      g.fillRect(px - 2, py - 2, pw + 4, 2);
      g.fillRect(px - 2, py + ph, pw + 4, 2);
      g.fillRect(px - 2, py, 2, ph);
      g.fillRect(px + pw, py, 2, ph);

      // big player (same art as in the match)
      const pose: Pose = sel ? (Math.floor(t * 6) % 2 ? 'runA' : 'runB') : 'crouch';
      const size = 84;
      const spr = getBigPlayer(key, 'front', pose, size, skinAt(look.skin), look.number);
      const feet = py + 100;
      pixEllipse(g, px + pw / 2 + 3, feet, 24, 4, 'rgba(0,0,0,0.45)');
      g.drawImage(spr, Math.round(px + pw / 2 - spr.width / 2), Math.round(feet - size - 3));

      drawTextOutline(g, team.name, px + pw / 2, py + 110, sel ? '#ffffff' : '#7080b0', 2, 'center', '#000');
      if (sel) {
        const ax = Math.floor(t * 4) % 2;
        drawText(g, '>', px - 12 - ax, py + ph / 2 - 3, '#ffe060', 1);
        drawText(g, '<', px + pw + 7 + ax, py + ph / 2 - 3, '#ffe060', 1);
      } else {
        g.globalAlpha = 0.45;
        g.fillStyle = '#000';
        g.fillRect(px, py, pw, ph);
        g.globalAlpha = 1;
      }
    });
    drawText(g, 'VS', W / 2, 106, '#ffffff', 2, 'center');
    drawText(g, '< > CHOOSE    SPACE / ENTER CONFIRM', W / 2, 196, '#8aa4f0', 1, 'center');
    fade(g, 1 - t * 4);
    if (done >= 0) fade(g, (done - 0.2) * 2.5);
  },
};

/** Dark-blue background with scrolling X / O play-diagram marks. */
function drawChalkboard(g: CanvasRenderingContext2D, time: number): void {
  g.fillStyle = '#0a1640';
  g.fillRect(0, 0, W, 216);
  const off = Math.floor(time * 8) % 32;
  for (let y = -32; y < 216 + 32; y += 32) {
    for (let x = -32; x < W + 32; x += 32) {
      const px = x + off, py = y + off;
      if (((x + y) / 32) % 2 === 0) {
        pixLine(g, px, py, px + 6, py + 6, '#15275e');
        pixLine(g, px + 6, py, px, py + 6, '#15275e');
      } else {
        g.fillStyle = '#15275e';
        g.fillRect(px + 2, py, 3, 1);
        g.fillRect(px + 2, py + 6, 3, 1);
        g.fillRect(px, py + 2, 1, 3);
        g.fillRect(px + 6, py + 2, 1, 3);
        g.fillRect(px + 1, py + 1, 1, 1);
        g.fillRect(px + 5, py + 1, 1, 1);
        g.fillRect(px + 1, py + 5, 1, 1);
        g.fillRect(px + 5, py + 5, 1, 1);
      }
    }
  }
}
