// Title screen: the artwork (src/assets/title.jpg, 4:3) is an <img> behind the transparent game canvas
// (see index.html). PRESS START is drawn on its own 288x216 canvas laid over the artwork, so it stays
// between "FOOTBALL" and the copyright lines at any window size.
import { Sfx } from '../audio.js';
import { drawTextOutline } from '../font.js';
import { Input } from '../input.js';
import { H, W } from '../util.js';
import { Scenes, type Scene } from './manager.js';

let t = 0;
let flash = 0;
let jingled = false;
let press: CanvasRenderingContext2D | null = null;
let art: HTMLElement | null = null;

export const Title: Scene<'title'> = {
  enter(opts): void {
    t = 0;
    flash = opts.fromIntro ? 1 : 0;
    jingled = false;
    const el = document.getElementById('title-press');
    press = el instanceof HTMLCanvasElement ? el.getContext('2d') : null;
    art = document.getElementById('title-box');
  },

  update(dt: number): void {
    t += dt;
    flash = Math.max(0, flash - dt * 2);
    if (t > 0.3 && !jingled) { jingled = true; Sfx.jingle(); }
    if (t > 0.9) Sfx.startMusic(); // no-op if it's already playing
    if (t > 0.6 && (Input.pressed('start') || Input.pressed('a'))) {
      Sfx.select();
      Scenes.go('select', undefined);
    }
  },

  draw(g: CanvasRenderingContext2D): void {
    g.clearRect(0, 0, W, H);
    if (press) {
      press.clearRect(0, 0, press.canvas.width, press.canvas.height);
      if (t > 0.8 && Math.floor(t * 2.2) % 2 === 0) {
        drawTextOutline(press, 'PRESS START', 120, 162, '#ffe23a', 2, 'center', '#000', 1);
      }
    }
    // fade in from black on the full-window artwork itself (the game canvas is only 16:9, so fading
    // it would leave visible edges where the art extends past it)
    if (art) art.style.opacity = String(1 - flash);
  },
};
