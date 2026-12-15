// Opening shot: the painted field-goal animation (src/assets/intro/f01..f09.png): the holder kneels,
// #22 runs up and kicks, the ball sails through the uprights and both celebrate; then a quick fade to black
// into the title screen.
//
// The frames are <img> elements in #intro-box (index.html), laid over the window like the title art,
// so the browser scales them once, straight from the original pixels (no game-canvas resampling).
import { Sfx } from '../audio.js';
import { Input } from '../input.js';
import { H, W, clamp } from '../util.js';
import { Scenes, type Scene } from './manager.js';

const FRAME_MS = 0.24;      // per frame, as in the original animation
const START_T = 0.35;       // first frame shows after a short fade-in
const KICK_FRAME = 3;       // foot meets the ball
const HOLD_T = 1.1;         // keep the celebration on screen
const FLASH = 0.4;

interface IntroDom { readonly frames: readonly HTMLImageElement[]; readonly flash: HTMLElement }
let dom: IntroDom | null = null;

function getDom(): IntroDom | null {
  if (dom) return dom;
  const box = document.getElementById('intro-box');
  const flash = document.getElementById('intro-flash');
  if (!box || !flash) return null;
  const frames = Array.from(box.querySelectorAll('img'));
  if (frames.length === 0) return null;
  dom = { frames, flash };
  return dom;
}

let t = 0;
let kicked = false;
let shown = -1;

const endT = (frameCount: number): number => START_T + frameCount * FRAME_MS + HOLD_T;

export const Intro: Scene<'intro'> = {
  enter(): void {
    t = 0;
    kicked = false;
    shown = -1;
  },

  update(dt: number): void {
    t += dt;
    if (!kicked && t >= START_T + KICK_FRAME * FRAME_MS) {
      kicked = true;
      Sfx.kick();
      Sfx.roar(0.9);
    }
    const n = getDom()?.frames.length ?? 1;
    if (Input.anyPressed() || t > endT(n)) Scenes.go('title', { fromIntro: true });
  },

  draw(g: CanvasRenderingContext2D): void {
    g.clearRect(0, 0, W, H);
    const d = getDom();
    if (!d) return;
    const n = d.frames.length;
    const idx = clamp(Math.floor((t - START_T) / FRAME_MS), 0, n - 1);
    if (idx !== shown) {
      d.frames.forEach((img, i) => { img.hidden = i !== idx; });
      shown = idx;
    }
    // fade in from black, fade out to black (the title then fades in from black)
    const end = endT(n);
    const out = clamp((t - (end - FLASH)) / FLASH, 0, 1);
    const black = Math.max(out, clamp(1 - t / START_T, 0, 1));
    d.flash.style.background = '#000';
    d.flash.style.opacity = String(black);
  },
};
