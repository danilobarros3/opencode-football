// Tiny chiptune-style sound effects synthesised with WebAudio (no audio files needed).

// ---------------------------------------------------------------- TYPES
/** The live audio graph, created lazily on first use (browsers require a user gesture). */
interface Engine {
  readonly ac: AudioContext;
  readonly master: GainNode;
  readonly noiseBuf: AudioBuffer;
}

/** Options of one 2-operator FM voice. */
interface FmVoice {
  readonly ratio: number;   // modulator frequency = carrier * ratio
  readonly index: number;   // modulation depth, relative to the carrier frequency
  readonly vol: number;
  readonly modEnd?: number; // modulation depth at the end of the note (fraction of index), default 0.2
  readonly sus?: number;    // sustain level (fraction of vol), default 0.5
  readonly attack?: number; // seconds, default 0.005
  readonly rel?: number;    // release seconds, default 0.06
  readonly vib?: number;    // vibrato depth (fraction of the frequency), off by default
  readonly wave?: OscillatorType; // carrier waveform, default 'sine'
}

interface MusicState {
  readonly gain: GainNode;
  timer: ReturnType<typeof setInterval> | null;
  step: number;
  next: number;
}

type NoiseDrum = 'snare' | 'hat' | 'open' | 'crash';
type DrumKind = 'tom' | 'kick' | NoiseDrum;
/** [filter type, filter frequency, volume, decay seconds] */
type NoiseDrumParams = readonly [BiquadFilterType, number, number, number];

/** [bass root, power-chord root] (MIDI notes) */
type Chord = readonly [bass: number, power: number];
/** [step in bar, midi note, length in steps] */
type MelodyNote = readonly [step: number, note: number, len: number];
/** [step, +semitones] */
type BassNote = readonly [step: number, semi: number];
/** [step, len] */
type GuitarStab = readonly [step: number, len: number];

type VowelKey = 'a' | 'e' | 'i' | 'o' | 'u' | 'ae';
/** [first formant Hz, second formant Hz] */
type Formants = readonly [f1: number, f2: number];
type VoiceMode = 'talk' | 'shout';
type CrowdKind = 'murmur' | 'excited' | 'roar';

interface CrowdBuffers {
  readonly murmur: AudioBuffer;
  readonly excited: AudioBuffer;
  readonly roar: AudioBuffer;
}

interface CrowdLayer {
  readonly s: AudioBufferSourceNode;
  readonly g: GainNode;
}

interface CrowdLayers {
  readonly murmur: CrowdLayer;
  readonly excited: CrowdLayer;
}

interface CrowdState {
  readonly out: GainNode;
  level: number;
  layers: CrowdLayers | null;
}

type Rng = () => number;

/** Indexed read that fails loudly instead of yielding `undefined` on an out-of-range index. */
function at<T>(arr: ArrayLike<T>, i: number, what: string): T {
  const v = arr[i];
  if (v === undefined) throw new RangeError(`Sfx: ${what} index ${i} out of range (length ${arr.length})`);
  return v;
}

// ---------------------------------------------------------------- ENGINE
let engine: Engine | null = null;
let muted = false;

function ctx(): Engine | null {
  if (!engine) {
    const AC: typeof AudioContext | undefined =
      window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ac = new AC();
    const master = ac.createGain();
    master.gain.value = 0.35;
    master.connect(ac.destination);
    const noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    engine = { ac, master, noiseBuf };
  }
  if (engine.ac.state === 'suspended') void engine.ac.resume();
  return engine;
}

/** The engine, for code that only runs after ctx() has succeeded (music / crowd scheduling). */
function live(): Engine {
  if (!engine) throw new Error('Sfx: audio graph used before the AudioContext was created');
  return engine;
}

function tone(
  freq: number,
  dur: number,
  type: OscillatorType = 'square',
  vol = 0.25,
  slideTo: number | null = null,
  delay = 0,
): void {
  const e = ctx();
  if (!e || muted) return;
  const a = e.ac;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g);
  g.connect(e.master);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise(
  dur: number,
  vol: number,
  freq: number,
  delay = 0,
  attack = 0.005,
  type: BiquadFilterType = 'lowpass',
): void {
  const e = ctx();
  if (!e || muted) return;
  const a = e.ac;
  const t0 = a.currentTime + delay;
  const src = a.createBufferSource();
  src.buffer = e.noiseBuf;
  src.loop = true;
  const f = a.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  src.connect(f);
  f.connect(g);
  g.connect(e.master);
  src.start(t0);
  src.stop(t0 + dur + 0.05);
}

// ---------------------------------------------------------------- MUSIC
// Original 16-bar title theme in the style of early-90s 16-bit sports games: a fast rock / TV-sports
// fanfare in D major (A section) and B minor (B section), sequenced in 16th notes.
// Voices: harmonised FM brass lead, distorted FM power chords, driving 8th-note bass, rock kit.
const BPM = 138;
const STEP = 60 / BPM / 4;
const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
// per bar: [bass root, power-chord root]
const CHORDS: readonly Chord[] = [
  [38, 50], [36, 48], [43, 55], [38, 50], [38, 50], [36, 48], [43, 55], [45, 57], // D C G D | D C G A
  [47, 59], [43, 55], [38, 50], [45, 57], [47, 59], [43, 55], [40, 52], [45, 57], // Bm G D A | Bm G E A
];
const MELODY: readonly (readonly MelodyNote[])[] = [ // [step in bar, midi note, length in steps]
  [[0, 74, 4], [4, 74, 2], [6, 76, 2], [8, 78, 6], [14, 76, 2]],
  [[0, 74, 4], [4, 72, 2], [6, 69, 2], [8, 67, 4], [12, 69, 4]],
  [[0, 71, 3], [3, 71, 1], [4, 74, 2], [6, 71, 2], [8, 79, 6], [14, 78, 2]],
  [[0, 76, 4], [4, 74, 4], [8, 69, 8]],
  [[0, 74, 2], [2, 76, 2], [4, 78, 2], [6, 81, 4], [10, 78, 2], [12, 76, 4]],
  [[0, 79, 4], [4, 76, 2], [6, 72, 2], [8, 74, 6], [14, 72, 2]],
  [[0, 71, 2], [2, 74, 2], [4, 79, 2], [6, 83, 6], [12, 81, 4]],
  [[0, 81, 6], [6, 79, 2], [8, 76, 4], [12, 73, 4]],
  [[0, 78, 6], [6, 74, 2], [8, 71, 8]],
  [[0, 79, 6], [6, 78, 2], [8, 74, 4], [12, 71, 4]],
  [[0, 78, 4], [4, 81, 4], [8, 86, 6], [14, 83, 2]],
  [[0, 81, 8], [8, 76, 4], [12, 73, 4]],
  [[0, 74, 2], [2, 78, 2], [4, 83, 4], [8, 81, 2], [10, 78, 2], [12, 74, 4]],
  [[0, 79, 3], [3, 78, 1], [4, 79, 2], [6, 83, 2], [8, 86, 8]],
  [[0, 76, 4], [4, 80, 4], [8, 83, 8]],
  [[0, 73, 2], [2, 76, 2], [4, 81, 4], [8, 85, 8]],
];
const BASS: readonly BassNote[] = [[0, 0], [2, 0], [4, 12], [6, 0], [8, 0], [10, 0], [12, 12], [14, 7]]; // 8ths: [step, +semitones]
const GUITAR: readonly GuitarStab[] = [[0, 3], [6, 2], [10, 6]];                                          // pushed stabs: [step, len]
const TOM_FILL = [210, 175, 145, 115] as const; // tom pitches of the bar-16 fill (steps 8, 10, 12, 14)
// harmony a diatonic third below (D major); notes outside the key drop to a chord tone
const DMAJ = [2, 4, 6, 7, 9, 11, 13] as const;
function thirdBelow(n: number): number {
  const pc = ((n % 12) + 12) % 12;
  const i = DMAJ.findIndex((p) => p % 12 === pc);
  if (i < 0) return n - (pc === 8 ? 4 : 3); // G# (E chord) -> E, C natural (C chord) -> A
  const j = (i + 5) % 7;
  let d = (at(DMAJ, i, 'DMAJ') % 12) - (at(DMAJ, j, 'DMAJ') % 12);
  if (d <= 0) d += 12;
  return n - d;
}

let music: MusicState | null = null;

// 2-operator FM voice: a sine modulator drives the carrier's frequency.
function fm(dest: AudioNode, t: number, freq: number, dur: number, o: FmVoice): void {
  const a = live().ac;
  const car = a.createOscillator();
  const mod = a.createOscillator();
  const mg = a.createGain();
  const g = a.createGain();
  car.type = o.wave || 'sine';
  car.frequency.value = freq;
  mod.frequency.value = freq * o.ratio;
  mg.gain.setValueAtTime(freq * o.index, t);
  mg.gain.exponentialRampToValueAtTime(freq * o.index * (o.modEnd ?? 0.2) + 0.01, t + Math.max(0.03, dur));
  mod.connect(mg);
  mg.connect(car.frequency);
  if (o.vib) {
    const l = a.createOscillator(), lg = a.createGain();
    l.frequency.value = 5.5;
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(freq * o.vib, t + Math.min(dur, 0.35));
    l.connect(lg); lg.connect(car.frequency);
    l.start(t); l.stop(t + dur + 0.2);
  }
  const atk = o.attack || 0.005;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol, t + atk);
  g.gain.exponentialRampToValueAtTime(o.vol * (o.sus ?? 0.5), t + Math.max(atk + 0.01, dur * 0.8));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + (o.rel || 0.06));
  car.connect(g);
  g.connect(dest);
  car.start(t); mod.start(t);
  car.stop(t + dur + 0.15); mod.stop(t + dur + 0.15);
}

const NOISE_DRUMS: Readonly<Record<NoiseDrum, NoiseDrumParams>> = {
  snare: ['bandpass', 1900, 0.5, 0.16],
  hat: ['highpass', 7000, 0.12, 0.04],
  open: ['highpass', 6500, 0.13, 0.2],
  crash: ['highpass', 4500, 0.22, 1.1],
};

function drum(dest: AudioNode, t: number, kind: 'tom', pitch: number): void;
function drum(dest: AudioNode, t: number, kind: Exclude<DrumKind, 'tom'>): void;
function drum(dest: AudioNode, t: number, kind: DrumKind, pitch = 0): void {
  const { ac: a, noiseBuf } = live();
  if (kind === 'tom') {
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.setValueAtTime(pitch, t);
    o.frequency.exponentialRampToValueAtTime(pitch * 0.55, t + 0.2);
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + 0.28);
    return;
  }
  if (kind === 'kick') {
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + 0.25);
    return;
  }
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  const f = a.createBiquadFilter();
  const g = a.createGain();
  const P = NOISE_DRUMS[kind];
  f.type = P[0]; f.frequency.value = P[1];
  g.gain.setValueAtTime(P[2], t);
  g.gain.exponentialRampToValueAtTime(0.001, t + P[3]);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t, Math.random()); src.stop(t + P[3] + 0.02);
  if (kind === 'snare') {
    const o = a.createOscillator(), og = a.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    og.gain.setValueAtTime(0.35, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(og); og.connect(dest);
    o.start(t); o.stop(t + 0.12);
  }
}

function scheduleStep(dest: AudioNode, s: number, t: number): void {
  const bar = Math.floor(s / 16) % 16;
  const st = s % 16;
  const [root, pr] = at(CHORDS, bar, 'CHORDS');
  const L = STEP;
  // bass: driving 8ths, slap-like FM
  for (const [bs, semi] of BASS) {
    if (bs === st) fm(dest, t, mtof(root + semi), L * 1.7, { ratio: 1, index: 3.4, modEnd: 0.12, vol: 0.3, sus: 0.45 });
  }
  // guitar: power chord (root, fifth, octave) with a hot modulator = crunchy
  for (const [gs, len] of GUITAR) {
    if (gs !== st) continue;
    for (const n of [pr, pr + 7, pr + 12]) {
      fm(dest, t, mtof(n), len * L * 0.95, { ratio: 1, index: 5, modEnd: 0.5, vol: 0.045, attack: 0.004, sus: 0.6, wave: 'square' });
    }
  }
  // brass lead in two voices (melody + a third below)
  for (const [ms, n, len] of at(MELODY, bar, 'MELODY')) {
    if (ms !== st) continue;
    const d = len * L * 0.94;
    fm(dest, t, mtof(n), d, { ratio: 1, index: 2.6, modEnd: 0.9, vol: 0.13, attack: 0.025, sus: 0.75, vib: 0.007, rel: 0.07 });
    fm(dest, t, mtof(n) * 1.003, d, { ratio: 2, index: 0.7, vol: 0.04, attack: 0.025, sus: 0.7, rel: 0.07 });
    fm(dest, t, mtof(thirdBelow(n)), d, { ratio: 1, index: 2.2, modEnd: 0.9, vol: 0.075, attack: 0.03, sus: 0.7, rel: 0.07 });
  }
  // drums
  const fill = bar === 15 && st >= 8;
  if (st === 0 && (bar === 0 || bar === 8)) drum(dest, t, 'crash');
  if (fill) {
    if (st % 2 === 0) drum(dest, t, 'tom', at(TOM_FILL, (st - 8) / 2, 'TOM_FILL'));
    if (st === 15 || st === 13) drum(dest, t, 'snare');
    if (st === 8) drum(dest, t, 'kick');
    return;
  }
  if (st === 0 || st === 8 || st === 10 || (st === 7 && bar % 2)) drum(dest, t, 'kick');
  if (st === 4 || st === 12) drum(dest, t, 'snare');
  if (st % 2 === 0 && !(st === 0 && (bar === 0 || bar === 8))) drum(dest, t, 'hat');
}

function musicTick(): void {
  if (!music || !engine) return;
  while (music.next < engine.ac.currentTime + 0.2) {
    scheduleStep(music.gain, music.step, music.next);
    music.step++;
    music.next += STEP;
  }
}

function startMusic(): void {
  const e = ctx();
  if (!e || music) return;
  const a = e.ac;
  const g = a.createGain();
  g.gain.value = muted ? 0 : 0.8;
  g.connect(e.master);
  const m: MusicState = { gain: g, step: 0, next: a.currentTime + 0.08, timer: null };
  music = m;
  musicTick();
  m.timer = setInterval(musicTick, 40);
}

function stopMusic(fadeSec = 0.6): void {
  if (!music || !engine) return;
  const m = music;
  music = null;
  if (m.timer !== null) clearInterval(m.timer);
  const t = engine.ac.currentTime;
  m.gain.gain.cancelScheduledValues(t);
  m.gain.gain.setValueAtTime(m.gain.gain.value, t);
  m.gain.gain.linearRampToValueAtTime(0, t + fadeSec);
  setTimeout(() => m.gain.disconnect(), (fadeSec + 1.5) * 1000);
}

// ---------------------------------------------------------------- CROWD
// A crowd made of people, not hiss: dozens of synthetic voices (a buzzy "vocal cord" oscillator through
// two vowel formant filters, speaking in random syllables), plus hand claps and the odd whistle, all in
// a stadium-sized reverb. Rendered once in the background with an OfflineAudioContext:
//   murmur  - 8s loop, people chatting
//   excited - 8s loop, people shouting/cheering and clapping
//   roar    - 4s one-shot "ooooh-AH!" for kicks and big moments
const VOWELS: Readonly<Record<VowelKey, Formants>> = {
  a: [800, 1250], e: [520, 1850], i: [320, 2250], o: [520, 900], u: [360, 780], ae: [680, 1650],
};
// same order as the keys of VOWELS (the random vowel pick depends on it)
const VK: readonly VowelKey[] = ['a', 'e', 'i', 'o', 'u', 'ae'];
const CROWD_SR = 22050;
let crowdBufs: CrowdBuffers | null = null; // set once rendered
let crowdRendering = false;

function makeRng(seed: number): Rng {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// one person: talking (syllables with pauses) or shouting (long held vowels, higher pitch)
function crowdVoice(oc: OfflineAudioContext, dest: AudioNode, rnd: Rng, len: number, mode: VoiceMode): void {
  const female = rnd() < 0.45;
  let f0 = female ? 175 + rnd() * 80 : 95 + rnd() * 50;
  if (mode !== 'talk') f0 *= 1.25 + rnd() * 0.25; // people raise their voice when they cheer
  const o = oc.createOscillator();
  o.type = 'sawtooth';
  const f1 = oc.createBiquadFilter(), f2 = oc.createBiquadFilter();
  f1.type = f2.type = 'bandpass';
  f1.Q.value = 5; f2.Q.value = 9;
  const g1 = oc.createGain(), g2 = oc.createGain(), env = oc.createGain();
  g1.gain.value = 1; g2.gain.value = 0.45;
  o.connect(f1); o.connect(f2);
  f1.connect(g1); f2.connect(g2);
  g1.connect(env); g2.connect(env);
  env.connect(dest);
  // stereo-ish placement is lost in mono; vary distance (volume + muffling) instead
  const dist = 0.25 + rnd() * 0.75;
  env.gain.setValueAtTime(0, 0);

  let t = rnd() * 0.8;
  const pitch = o.frequency, F1 = f1.frequency, F2 = f2.frequency;
  pitch.setValueAtTime(f0, 0);
  F1.setValueAtTime(500, 0); F2.setValueAtTime(1500, 0);
  while (t < len) {
    const v = VOWELS[at(VK, Math.floor(rnd() * VK.length), 'VK')];
    const sy = mode === 'talk' ? 0.09 + rnd() * 0.17 : 0.35 + rnd() * 0.9;
    const amp = dist * (mode === 'talk' ? 0.5 + rnd() * 0.5 : 0.7 + rnd() * 0.3);
    const p = f0 * (0.9 + rnd() * 0.2);
    pitch.setTargetAtTime(p, t, 0.02);
    if (mode !== 'talk' && rnd() < 0.4) pitch.setTargetAtTime(p * 1.25, t + sy * 0.3, sy * 0.3); // "wooOO"
    F1.setTargetAtTime(v[0] * (0.92 + rnd() * 0.16), t, 0.025);
    F2.setTargetAtTime(v[1] * (0.92 + rnd() * 0.16), t, 0.025);
    env.gain.setTargetAtTime(amp, t, mode === 'talk' ? 0.015 : 0.06);
    env.gain.setTargetAtTime(amp * 0.15, t + sy * 0.7, sy * 0.2);
    t += sy;
    // pauses between words / breaths between shouts
    if (rnd() < (mode === 'talk' ? 0.28 : 0.35)) {
      env.gain.setTargetAtTime(0, t, 0.03);
      t += mode === 'talk' ? 0.15 + rnd() * 0.6 : 0.2 + rnd() * 0.5;
    }
  }
  env.gain.setTargetAtTime(0, len, 0.05);
  o.start(0); o.stop(len + 0.3);
}

function crowdClap(oc: OfflineAudioContext, dest: AudioNode, nb: AudioBuffer, t: number, vol: number, rnd: Rng): void {
  const s = oc.createBufferSource();
  s.buffer = nb;
  const f = oc.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 900 + rnd() * 1500;
  f.Q.value = 1.2;
  const g = oc.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + rnd() * 0.03);
  s.connect(f); f.connect(g); g.connect(dest);
  s.start(t, rnd() * 0.5); s.stop(t + 0.08);
}

function crowdWhistle(oc: OfflineAudioContext, dest: AudioNode, t: number, rnd: Rng): void {
  const o = oc.createOscillator(), g = oc.createGain();
  o.type = 'sine';
  const f = 1900 + rnd() * 900;
  o.frequency.setValueAtTime(f * 0.85, t);
  o.frequency.linearRampToValueAtTime(f * 1.1, t + 0.25);
  o.frequency.setValueAtTime(f * 1.1, t + 0.5);
  o.frequency.linearRampToValueAtTime(f * 0.8, t + 0.8);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.05, t + 0.05);
  g.gain.setValueAtTime(0.05, t + 0.7);
  g.gain.linearRampToValueAtTime(0, t + 0.85);
  o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + 0.9);
}

// stadium reverb: decaying noise impulse
function stadiumReverb(oc: OfflineAudioContext, rnd: Rng): ConvolverNode {
  const n = Math.floor(CROWD_SR * 1.6);
  const ir = oc.createBuffer(1, n, CROWD_SR);
  const d = ir.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / n, 3.2);
  const c = oc.createConvolver();
  c.buffer = ir;
  return c;
}

async function renderCrowd(kind: CrowdKind, seed: number): Promise<AudioBuffer> {
  const loop = kind !== 'roar';
  const len = kind === 'roar' ? 4 : 8;
  const XF = 1; // seconds rendered past the end, cross-faded into the start for a seamless loop
  const total = len + (loop ? XF : 0);
  const oc = new OfflineAudioContext(1, Math.ceil(total * CROWD_SR), CROWD_SR);
  const rnd = makeRng(seed);
  const nb = oc.createBuffer(1, CROWD_SR, CROWD_SR);
  const nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 2 - 1;

  const bus = oc.createGain();
  const tone = oc.createBiquadFilter();       // far-away people are muffled
  tone.type = 'lowpass';
  tone.frequency.value = kind === 'murmur' ? 2600 : 3800;
  const lowcut = oc.createBiquadFilter();
  lowcut.type = 'highpass';
  lowcut.frequency.value = 110;
  const rev = stadiumReverb(oc, rnd);
  const dry = oc.createGain(), wet = oc.createGain();
  dry.gain.value = 0.55; wet.gain.value = 0.5;
  bus.connect(tone); tone.connect(lowcut);
  lowcut.connect(dry); lowcut.connect(rev); rev.connect(wet);
  dry.connect(oc.destination); wet.connect(oc.destination);

  if (kind === 'murmur') {
    for (let i = 0; i < 46; i++) crowdVoice(oc, bus, rnd, total, 'talk');
    for (let i = 0; i < 26; i++) crowdClap(oc, bus, nb, rnd() * total, 0.2, rnd);
  } else if (kind === 'excited') {
    for (let i = 0; i < 40; i++) crowdVoice(oc, bus, rnd, total, 'shout');
    for (let i = 0; i < 14; i++) crowdVoice(oc, bus, rnd, total, 'talk');
    for (let i = 0; i < 700; i++) crowdClap(oc, bus, nb, rnd() * total, 0.12 + rnd() * 0.2, rnd);
    for (let i = 0; i < 3; i++) crowdWhistle(oc, bus, rnd() * (total - 1), rnd);
  } else {
    // roar: everybody joins in over ~0.5s, "ooooh" rising into "AH!", then fades
    const swell = oc.createGain();
    swell.gain.setValueAtTime(0.05, 0);
    swell.gain.linearRampToValueAtTime(1, 0.9);
    swell.gain.setValueAtTime(1, 1.6);
    swell.gain.exponentialRampToValueAtTime(0.02, 3.9);
    swell.connect(bus);
    for (let i = 0; i < 60; i++) {
      const female = rnd() < 0.45;
      const f0 = (female ? 220 + rnd() * 90 : 125 + rnd() * 60);
      const o = oc.createOscillator();
      o.type = 'sawtooth';
      const t0 = rnd() * 0.45;
      o.frequency.setValueAtTime(f0 * 0.85, t0);
      o.frequency.linearRampToValueAtTime(f0 * 1.2, 1.0);       // pitch climbs with the ball
      o.frequency.linearRampToValueAtTime(f0 * 1.05, 3.5);
      const f1 = oc.createBiquadFilter(), f2 = oc.createBiquadFilter();
      f1.type = f2.type = 'bandpass'; f1.Q.value = 5; f2.Q.value = 9;
      f1.frequency.setValueAtTime(VOWELS.u[0], 0); f2.frequency.setValueAtTime(VOWELS.u[1], 0);
      f1.frequency.setTargetAtTime(VOWELS.a[0], 0.8 + rnd() * 0.3, 0.12); // "oooh" -> "AH"
      f2.frequency.setTargetAtTime(VOWELS.a[1], 0.8 + rnd() * 0.3, 0.12);
      const g1 = oc.createGain(), g2 = oc.createGain(), env = oc.createGain();
      g2.gain.value = 0.45;
      const amp = 0.3 + rnd() * 0.7;
      env.gain.setValueAtTime(0, t0);
      env.gain.linearRampToValueAtTime(amp, t0 + 0.25);
      o.connect(f1); o.connect(f2); f1.connect(g1); f2.connect(g2); g1.connect(env); g2.connect(env);
      env.connect(swell);
      o.start(t0); o.stop(4);
    }
    for (let i = 0; i < 400; i++) crowdClap(oc, bus, nb, 0.9 + rnd() * 2.8, 0.1 + rnd() * 0.25 * (1 - i / 500), rnd);
    for (let i = 0; i < 3; i++) crowdWhistle(oc, bus, 0.7 + rnd() * 1.5, rnd);
  }

  const out = await oc.startRendering();
  const src = out.getChannelData(0);
  const n = Math.floor(len * CROWD_SR);
  const res = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: CROWD_SR });
  const d = res.getChannelData(0);
  const xf = Math.floor(XF * CROWD_SR);
  for (let i = 0; i < n; i++) {
    d[i] = at(src, i, 'rendered crowd');
    if (loop && i < xf) {
      const k = i / xf;
      d[i] = at(src, i, 'rendered crowd') * k + at(src, n + i, 'rendered crowd tail') * (1 - k);
    }
  }
  // normalise loudness (RMS for loops, peak for the one-shot)
  let acc = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const v = at(d, i, 'crowd buffer');
    acc += v * v; peak = Math.max(peak, Math.abs(v));
  }
  const k = loop ? 0.16 / Math.sqrt(acc / n || 1) : 0.85 / (peak || 1);
  for (let i = 0; i < n; i++) d[i] = at(d, i, 'crowd buffer') * k;
  return res;
}

function prepareCrowd(): void {
  if (crowdBufs || crowdRendering || typeof OfflineAudioContext === 'undefined') return;
  crowdRendering = true;
  Promise.all([renderCrowd('murmur', 1234), renderCrowd('excited', 777), renderCrowd('roar', 4321)])
    .then(([murmur, excited, roar]) => {
      crowdBufs = { murmur, excited, roar };
      if (crowd && !crowd.layers) attachCrowd();
    })
    .catch(() => { crowdRendering = false; });
}

let crowd: CrowdState | null = null;

function attachCrowd(): void {
  const c = crowd, bufs = crowdBufs;
  if (!engine || !c || !bufs) return;
  const a = engine.ac;
  const mk = (buf: AudioBuffer): CrowdLayer => {
    const s = a.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    const g = a.createGain();
    g.gain.value = 0;
    s.connect(g); g.connect(c.out);
    s.start(a.currentTime, Math.random() * buf.duration);
    return { s, g };
  };
  c.layers = { murmur: mk(bufs.murmur), excited: mk(bufs.excited) };
  const lv = c.level; c.level = -1;
  crowdLevel(lv, 1.5);
}

function crowdStart(): void {
  const e = ctx();
  if (!e || crowd) return;
  prepareCrowd();
  const out = e.ac.createGain();
  out.gain.value = muted ? 0 : 1;
  out.connect(e.master);
  crowd = { out, level: 0.5, layers: null };
  if (crowdBufs) attachCrowd();
}

// level 0..1: 0.5 = normal chatter, 0.7 = following the play, 1 = on its feet
function crowdLevel(level: number, fade = 0.6): void {
  if (!crowd || Math.abs(level - crowd.level) < 0.01) return;
  crowd.level = level;
  if (!crowd.layers || !engine) return;
  const t = engine.ac.currentTime, tc = fade / 3;
  const ex = clamp01((level - 0.5) / 0.5);              // how much cheering is mixed in
  const vol = 0.25 + level * 0.75;
  crowd.layers.murmur.g.gain.setTargetAtTime(vol * (1 - ex * 0.6) * 0.9, t, tc);
  crowd.layers.excited.g.gain.setTargetAtTime(vol * ex * 1.1, t, tc);
}
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

function crowdStop(fade = 0.8): void {
  if (!crowd || !engine) return;
  const c = crowd;
  crowd = null;
  c.out.gain.setTargetAtTime(0, engine.ac.currentTime, fade / 3);
  setTimeout(() => {
    if (c.layers) for (const l of Object.values(c.layers)) l.s.stop();
    c.out.disconnect();
  }, (fade + 1) * 1000);
}

// the crowd going "ooooh-AH!" when the ball is kicked or something big happens
function roar(big = 1): void {
  const e = ctx();
  if (!e || muted) return;
  prepareCrowd();
  if (!crowdBufs) return; // still rendering (first second after launch)
  const a = e.ac;
  const s = a.createBufferSource();
  s.buffer = crowdBufs.roar;
  s.playbackRate.value = 0.97 + Math.random() * 0.06;
  const g = a.createGain();
  g.gain.value = 0.9 * big;
  s.connect(g); g.connect(e.master);
  s.start();
}

export const Sfx = {
  unlock(): void { if (ctx()) prepareCrowd(); }, // start rendering the crowd early, on the first key press
  toggleMute(): boolean {
    muted = !muted;
    if (engine) {
      if (music) music.gain.gain.setTargetAtTime(muted ? 0 : 0.8, engine.ac.currentTime, 0.02);
      if (crowd) crowd.out.gain.setTargetAtTime(muted ? 0 : 1, engine.ac.currentTime, 0.02);
    }
    return muted;
  },
  prepareCrowd,
  crowdReady: (): boolean => !!crowdBufs,
  crowdStart,
  crowdLevel,
  crowdStop,
  roar,
  startMusic,
  stopMusic,
  blip(): void { tone(880, 0.06, 'square', 0.15); },
  select(): void { tone(660, 0.07, 'square', 0.18); tone(990, 0.12, 'square', 0.18, null, 0.07); },
  kick(): void { tone(170, 0.2, 'sine', 0.7, 45); noise(0.09, 0.5, 1400); },
  hit(): void { noise(0.14, 0.6, 500); tone(95, 0.12, 'sine', 0.5, 40); },
  throw(): void { tone(380, 0.16, 'triangle', 0.22, 950); },
  catch(): void { tone(523, 0.06, 'square', 0.16); tone(784, 0.1, 'square', 0.16, null, 0.06); },
  bad(): void { tone(240, 0.28, 'square', 0.16, 110); },
  whistle(): void {
    const e = ctx();
    if (!e || muted) return;
    const a = e.ac;
    const t0 = a.currentTime;
    const o = a.createOscillator();
    const lfo = a.createOscillator();
    const lg = a.createGain();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.value = 2750;
    lfo.frequency.value = 28;
    lg.gain.value = 140;
    lfo.connect(lg);
    lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02);
    g.gain.setValueAtTime(0.12, t0 + 0.32);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
    o.connect(g);
    g.connect(e.master);
    o.start(t0);
    lfo.start(t0);
    o.stop(t0 + 0.45);
    lfo.stop(t0 + 0.45);
  },
  cheer(): void {
    if (crowdBufs) roar(1.25);
    else { noise(2.6, 0.32, 1800, 0, 0.35, 'bandpass'); noise(2.2, 0.18, 700, 0.1, 0.4); }
  },
  jingle(): void {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'square', 0.16, null, i * 0.11));
    tone(1047, 0.5, 'triangle', 0.2, null, 0.44);
    tone(784, 0.5, 'triangle', 0.14, null, 0.44);
  },
  score(): void {
    [392, 523, 659, 784, 659, 784].forEach((f, i) => tone(f, 0.14, 'square', 0.15, null, i * 0.12));
  },
};
