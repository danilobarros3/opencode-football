// Boot: scene registry, fixed-timestep loop (60 Hz) and pixel-perfect scaling.
import { Sfx } from './audio.js';
import { Input } from './input.js';
import { Football } from './game/football.js';
import { Intro } from './scenes/intro.js';
import { Scenes } from './scenes/manager.js';
import { Select } from './scenes/select.js';
import { Title } from './scenes/title.js';
import { H, W, context2d } from './util.js';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;

function requireElement<T extends HTMLElement>(id: string, type: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof type)) throw new Error(`#${id} is missing or is not a ${type.name}`);
  return el;
}

/**
 * 4:3 artwork fills the whole window: stretch it up to 12%, then crop the rest; `topShare` of the crop
 * comes off the top (the title art loses mostly sky, the intro is cropped evenly).
 */
function fitArt(box: HTMLElement, topShare: number): void {
  const vw = window.innerWidth, vh = window.innerHeight;
  const AR = 4 / 3, MAX_STRETCH = 1.12;
  const win = vw / vh;
  let w: number, h: number, x: number, y: number;
  if (win >= AR) {
    w = vw;
    h = vw / Math.min(win, AR * MAX_STRETCH);
    x = 0;
    y = -(h - vh) * topShare;
  } else {
    h = vh;
    w = vh * Math.max(win, AR / MAX_STRETCH);
    x = -(w - vw) / 2;
    y = 0;
  }
  box.style.left = `${x}px`;
  box.style.top = `${y}px`;
  box.style.width = `${w}px`;
  box.style.height = `${h}px`;
}

function boot(): void {
  const canvas = requireElement('game', HTMLCanvasElement);
  const titleArt = requireElement('title-art', HTMLDivElement);
  const titleBox = requireElement('title-box', HTMLDivElement);
  const introArt = requireElement('intro-art', HTMLDivElement);
  const introBox = requireElement('intro-box', HTMLDivElement);
  canvas.width = W;
  canvas.height = H;
  const ctx = context2d(canvas);
  ctx.imageSmoothingEnabled = false;

  const resize = (): void => {
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    const si = Math.floor(s); // integer scale when it still fills most of the window (crisper pixels)
    const scale = si >= 1 && si / s > 0.88 ? si : s;
    canvas.style.width = `${Math.floor(W * scale)}px`;
    canvas.style.height = `${Math.floor(H * scale)}px`;
    fitArt(titleBox, 0.7);
    fitArt(introBox, 0.45);
  };
  window.addEventListener('resize', resize);
  resize();

  Scenes.register({ intro: Intro, title: Title, select: Select, football: Football });
  Scenes.onChange((id) => {
    titleArt.hidden = id !== 'title';
    introArt.hidden = id !== 'intro';
    if (id !== 'football') Sfx.crowdStop(); // stadium ambience only during a match
  });

  Input.init(window);
  Sfx.prepareCrowd(); // render the crowd voices in the background while the intro plays
  window.addEventListener('blur', () => Scenes.current().onBlur?.());

  Scenes.go('intro', undefined);

  let last = performance.now();
  let acc = 0;
  const frame = (now: number): void => {
    acc += Math.min(MAX_FRAME, Math.max(0, (now - last) / 1000));
    last = now;
    while (acc >= STEP) {
      Input.poll();
      Scenes.current().update(STEP);
      Input.endStep();
      acc -= STEP;
    }
    ctx.imageSmoothingEnabled = false;
    Scenes.current().draw(ctx);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot();
