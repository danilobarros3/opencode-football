// The Session assistant: understands short requests in English, Portuguese and Spanish ("rename my team
// to Tigers", "deixa o campo azul", "pon el casco dorado", "run") and turns them into edits of the game's
// source (sprites.ts for the teams, field.ts for the grass). It runs entirely in the browser: no model,
// no network. Pure functions only; the editor applies the result.

export type Lang = 'en' | 'pt' | 'es';
type TeamKey = 'oc' | 'riv';
type Part = 'uniform' | 'helmet' | 'pants' | 'socks' | 'numbers' | 'endzone' | 'field';

export interface Edit {
  readonly file: string;
  readonly source: string;
  /** 1-based line of the (last) change, to scroll the editor to it */
  readonly line: number;
}

export interface Reply {
  readonly lang: Lang;
  /** what the assistant says back */
  readonly text: string;
  readonly edits: readonly Edit[];
  readonly run: boolean;
  readonly reset: boolean;
  readonly understood: boolean;
}

const TEAMS_FILE = 'sprites.ts';
const FIELD_FILE = 'field.ts';

// ---------------------------------------------------------------- text helpers
/** lower case, no accents, single spaces */
const norm = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** true if any of the words / phrases appears as whole words in the (normalized) text */
function has(text: string, words: readonly string[]): boolean {
  return words.some((w) => new RegExp(`(^|[^a-z0-9])${escapeRe(w)}($|[^a-z0-9])`).test(text));
}

function count(text: string, words: readonly string[]): number {
  return words.filter((w) => has(text, [w])).length;
}

// ---------------------------------------------------------------- language
const LANG_WORDS: Readonly<Record<Lang, readonly string[]>> = {
  pt: ['o', 'os', 'do', 'da', 'dos', 'time', 'troque', 'troca', 'trocar', 'mude', 'muda', 'mudar', 'altere', 'cor', 'nome', 'pra', 'para o', 'deixa', 'deixe', 'coloque', 'coloca', 'bota', 'meu', 'minha', 'voce', 'rodar', 'roda', 'rode', 'jogar', 'jogo', 'calca', 'capacete', 'gramado', 'grama', 'preto', 'branco', 'amarelo', 'vermelho', 'laranja', 'roxo', 'oi', 'ola', 'ajuda', 'obrigado', 'e', 'camisa', 'meias', 'adversario', 'chame', 'quero', 'faz', 'faca', 'fica', 'valeu', 'pinta', 'pinte'],
  es: ['el', 'del', 'los', 'las', 'equipo', 'cambia', 'cambiar', 'cambie', 'pon', 'ponle', 'poner', 'nombre', 'cancha', 'cesped', 'mi', 'rojo', 'negro', 'blanco', 'amarillo', 'naranja', 'morado', 'hola', 'ayuda', 'jugar', 'juega', 'ejecuta', 'casco', 'pantalon', 'y', 'gracias', 'que', 'llama', 'quiero', 'haz', 'camiseta', 'medias', 'rival', 'por favor'],
  en: ['the', 'team', 'change', 'make', 'set', 'color', 'colour', 'name', 'rename', 'field', 'my', 'red', 'blue', 'green', 'yellow', 'black', 'white', 'play', 'run', 'to', 'and', 'help', 'uniform', 'jersey', 'helmet', 'hi', 'hello', 'please', 'turn', 'paint', 'call', 'their', 'opponent', 'thanks', 'what', 'can', 'you'],
};

function detectLang(text: string, fallback: Lang): Lang {
  const scores = (Object.keys(LANG_WORDS) as Lang[]).map((l) => [l, count(text, LANG_WORDS[l])] as const);
  scores.sort((a, b) => b[1] - a[1]);
  const best = scores[0];
  if (!best || best[1] === 0) return fallback;
  // on a tie, stay in the language of the conversation
  return scores.some(([l, n]) => l === fallback && n === best[1]) ? fallback : best[0];
}

// ---------------------------------------------------------------- colours
interface Colour { readonly hex: string; readonly names: Readonly<Record<Lang, string>> }

const COLOURS: readonly (readonly [readonly string[], Colour])[] = [
  [['azul marinho', 'azul marino', 'navy blue', 'navy'], { hex: '#1b2a6b', names: { en: 'navy blue', pt: 'azul-marinho', es: 'azul marino' } }],
  [['azul celeste', 'celeste', 'sky blue', 'azul bebe', 'baby blue'], { hex: '#5ab4f0', names: { en: 'sky blue', pt: 'azul-celeste', es: 'celeste' } }],
  [['vermelho', 'vermelha', 'rojo', 'roja', 'red', 'encarnado'], { hex: '#d01e1e', names: { en: 'red', pt: 'vermelho', es: 'rojo' } }],
  [['azul', 'blue'], { hex: '#1e4cc8', names: { en: 'blue', pt: 'azul', es: 'azul' } }],
  [['verde', 'green'], { hex: '#2f9e3a', names: { en: 'green', pt: 'verde', es: 'verde' } }],
  [['amarelo', 'amarela', 'amarillo', 'amarilla', 'yellow'], { hex: '#f2c81e', names: { en: 'yellow', pt: 'amarelo', es: 'amarillo' } }],
  [['laranja', 'naranja', 'orange'], { hex: '#f07818', names: { en: 'orange', pt: 'laranja', es: 'naranja' } }],
  [['roxo', 'roxa', 'purple', 'morado', 'morada', 'violeta', 'violet', 'purpura', 'lilas', 'lila'], { hex: '#7a2cc4', names: { en: 'purple', pt: 'roxo', es: 'morado' } }],
  [['rosa', 'pink', 'rosado', 'rosada'], { hex: '#f05aa8', names: { en: 'pink', pt: 'rosa', es: 'rosa' } }],
  [['preto', 'preta', 'negro', 'negra', 'black'], { hex: '#1a1a1e', names: { en: 'black', pt: 'preto', es: 'negro' } }],
  [['branco', 'branca', 'blanco', 'blanca', 'white'], { hex: '#f2f2f2', names: { en: 'white', pt: 'branco', es: 'blanco' } }],
  [['cinza', 'gris', 'gray', 'grey'], { hex: '#8a8c98', names: { en: 'grey', pt: 'cinza', es: 'gris' } }],
  [['marrom', 'marron', 'cafe', 'brown'], { hex: '#7a4a24', names: { en: 'brown', pt: 'marrom', es: 'marrón' } }],
  [['dourado', 'dourada', 'dorado', 'dorada', 'ouro', 'oro', 'gold', 'golden'], { hex: '#d4a832', names: { en: 'gold', pt: 'dourado', es: 'dorado' } }],
  [['prata', 'prateado', 'prateada', 'plata', 'plateado', 'plateada', 'silver'], { hex: '#c0c4cc', names: { en: 'silver', pt: 'prata', es: 'plateado' } }],
  [['ciano', 'cian', 'cyan', 'turquesa', 'turquoise'], { hex: '#1ec8c8', names: { en: 'turquoise', pt: 'turquesa', es: 'turquesa' } }],
  [['vinho', 'vino', 'bordo', 'burgundy', 'granate', 'maroon'], { hex: '#7a1428', names: { en: 'burgundy', pt: 'vinho', es: 'granate' } }],
  [['limao', 'verde limao', 'verde lima', 'lime'], { hex: '#9ad81e', names: { en: 'lime', pt: 'verde-limão', es: 'verde lima' } }],
];

const DARK_WORDS = ['escuro', 'escura', 'oscuro', 'oscura', 'dark'];
const LIGHT_WORDS = ['claro', 'clara', 'light'];

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function toHex(c: readonly number[]): string {
  return `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
}
/** amount > 0 mixes towards white, < 0 towards black */
function shade(hex: string, amount: number): string {
  const t = amount > 0 ? 255 : 0, a = Math.abs(amount);
  return toHex(rgb(hex).map((v) => v + (t - v) * a));
}
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

interface FoundColour { readonly hex: string; readonly label: string }

function findColour(text: string, raw: string, lang: Lang): FoundColour | null {
  const code = /#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(raw);
  if (code?.[1]) {
    const h = code[1].length === 3 ? code[1].split('').map((c) => c + c).join('') : code[1];
    return { hex: `#${h.toLowerCase()}`, label: `#${h.toLowerCase()}` };
  }
  // the colour mentioned last wins ("troca o azul por vermelho")
  let best: { at: number; colour: Colour } | null = null;
  for (const [words, colour] of COLOURS) {
    for (const w of words) {
      // plurals: azuis / azules / blues, vermelhos, rojas…
      const stem = w.endsWith('l') ? `(${escapeRe(w)}(es|s)?|${escapeRe(w.slice(0, -1))}is)` : `${escapeRe(w)}(es|s)?`;
      const m = new RegExp(`(^|[^a-z0-9])${stem}($|[^a-z0-9])`, 'g');
      for (let r = m.exec(text); r; r = m.exec(text)) {
        if (!best || r.index > best.at) best = { at: r.index, colour };
      }
    }
  }
  if (!best) return null;
  let { hex } = best.colour;
  let label = best.colour.names[lang];
  const dark = { en: 'dark ', pt: ' escuro', es: ' oscuro' }, light = { en: 'light ', pt: ' claro', es: ' claro' };
  if (has(text, DARK_WORDS)) { hex = shade(hex, -0.45); label = lang === 'en' ? dark.en + label : label + dark[lang]; }
  else if (has(text, LIGHT_WORDS)) { hex = shade(hex, 0.4); label = lang === 'en' ? light.en + label : label + light[lang]; }
  return { hex, label };
}

// ---------------------------------------------------------------- what is being talked about
const PART_WORDS: readonly (readonly [Part, readonly string[]])[] = [
  ['endzone', ['end zone', 'endzone', 'end zones', 'zona final', 'zona de anotacion', 'area final', 'zona de pontuacao']],
  ['helmet', ['capacete', 'capacetes', 'casco', 'cascos', 'helmet', 'helmets']],
  ['pants', ['calca', 'calcas', 'calcao', 'calcoes', 'short', 'shorts', 'bermuda', 'pants', 'trousers', 'pantalon', 'pantalones', 'pantaloneta']],
  ['socks', ['meia', 'meias', 'meiao', 'meioes', 'socks', 'sock', 'calcetines', 'medias']],
  ['numbers', ['numero', 'numeros', 'number', 'numbers', 'dorsal', 'dorsales']],
  ['field', ['campo', 'gramado', 'grama', 'gramilla', 'cesped', 'cancha', 'field', 'grass', 'pitch', 'turf', 'estadio', 'stadium']],
  ['uniform', ['uniforme', 'uniformes', 'camisa', 'camisas', 'camiseta', 'camisetas', 'jersey', 'jerseys', 'uniform', 'uniforms', 'kit', 'kits', 'shirt', 'shirts', 'equipacion', 'farda', 'roupa', 'cor do time', 'cores do time', 'color del equipo', 'team color', 'team colour']],
];

function findPart(text: string): Part | null {
  for (const [part, words] of PART_WORDS) if (has(text, words)) return part;
  return null;
}

const RIVAL_WORDS = ['rival', 'rivais', 'rivals', 'rivales', 'adversario', 'adversaria', 'adversarios', 'oponente', 'oponentes', 'opponent', 'opponents', 'visitante', 'visitantes', 'away', 'inimigo', 'enemigo', 'enemy', 'cpu', 'computador', 'computer', 'outro time', 'other team', 'otro equipo', 'segundo time', 'second team', 'segundo equipo', 'time 2', 'team 2', 'equipo 2', 'deles', 'their'];
const BOTH_WORDS = ['ambos', 'ambas', 'os dois', 'as duas', 'both', 'los dos', 'dois times', 'two teams', 'dos equipos', 'todos os times', 'all teams', 'todos los equipos'];
const TEAM_WORDS = ['time', 'times', 'team', 'teams', 'equipo', 'equipos', 'equipe'];

function findTeams(text: string, names: Readonly<Record<TeamKey, readonly string[]>>): TeamKey[] | null {
  if (has(text, BOTH_WORDS)) return ['oc', 'riv'];
  if (has(text, RIVAL_WORDS) || has(text, names.riv)) return ['riv'];
  if (has(text, names.oc)) return ['oc'];
  return null;
}

// ---------------------------------------------------------------- intents
const RUN_WORDS = ['run', 'play', 'start', 'go', 'launch', 'rodar', 'roda', 'rode', 'roda ai', 'executar', 'executa', 'execute', 'jogar', 'joga', 'jogue', 'iniciar', 'inicia', 'inicie', 'comecar', 'comeca', 'comece', 'bora', 'vamos jogar', 'ejecutar', 'ejecuta', 'jugar', 'juega', 'juegue', 'correr', 'corre', 'arrancar', 'arranca', 'empezar', 'empieza', 'lanzar', 'dale'];
const RESET_WORDS = ['desfazer', 'desfaz', 'desfaca', 'undo', 'deshacer', 'deshaz', 'reset', 'resetar', 'resetear', 'restaurar', 'restaura', 'restore', 'original', 'originais', 'originales', 'voltar ao normal', 'volta ao normal', 'back to normal', 'como era', 'como antes'];
const RENAME_WORDS = ['nome', 'nomes', 'name', 'names', 'rename', 'renomear', 'renomeie', 'renomeia', 'nombre', 'nombres', 'renombrar', 'renombra', 'chamar', 'chame', 'chama', 'chamado', 'llamar', 'llama', 'llamado', 'call', 'called', 'apelido', 'batizar', 'batize'];
const HELP_WORDS = ['help', 'ajuda', 'ayuda', 'oi', 'ola', 'hola', 'hi', 'hello', 'hey', 'o que voce faz', 'o que voce sabe fazer', 'what can you do', 'que puedes hacer', 'que sabes hacer', 'comandos', 'commands', 'exemplos', 'examples', 'ejemplos'];
const THANKS_WORDS = ['obrigado', 'obrigada', 'valeu', 'thanks', 'thank you', 'gracias', 'perfeito', 'perfect', 'perfecto', 'top', 'show', 'legal', 'nice', 'great', 'genial'];

// ---------------------------------------------------------------- editing the source
interface TeamBlock { readonly start: number; readonly end: number }

function teamBlock(src: string, team: TeamKey): TeamBlock | null {
  const m = new RegExp(`\\n(\\s*)${team}: \\{`).exec(src);
  if (!m) return null;
  const close = src.indexOf(`\n${m[1] ?? ''}},`, m.index + 1);
  return close < 0 ? null : { start: m.index, end: close };
}

const lineAt = (src: string, index: number): number => src.slice(0, index).split('\n').length;

/** set `prop: '...'` inside [from, to) of src */
function setProp(src: string, from: number, to: number, prop: string, value: string): { src: string; at: number } | null {
  const re = new RegExp(`(^|[\\s{,])(${prop}: ')([^']*)(')`, 'g');
  re.lastIndex = from;
  const m = re.exec(src);
  if (!m || m.index >= to) return null;
  const at = m.index + (m[1] ?? '').length + (m[2] ?? '').length;
  return { src: src.slice(0, at) + value + src.slice(at + (m[3] ?? '').length), at };
}

function readProp(src: string, team: TeamKey, prop: string): string | null {
  const b = teamBlock(src, team);
  if (!b) return null;
  return new RegExp(`(^|[\\s{,])${prop}: '([^']*)'`).exec(src.slice(b.start, b.end))?.[2] ?? null;
}

class Draft {
  readonly files = new Map<string, { source: string; line: number }>();
  constructor(private readonly sourceOf: (f: string) => string) {}
  get(f: string): string { return this.files.get(f)?.source ?? this.sourceOf(f); }

  setTeam(team: TeamKey, props: Readonly<Record<string, string>>): boolean {
    let src = this.get(TEAMS_FILE);
    let line = 0;
    for (const [prop, value] of Object.entries(props)) {
      const b = teamBlock(src, team);
      if (!b) return false;
      const r = setProp(src, b.start, b.end, prop, value);
      if (!r) return false;
      src = r.src;
      line = lineAt(src, r.at);
    }
    this.files.set(TEAMS_FILE, { source: src, line });
    return true;
  }

  setField(props: Readonly<Record<string, string>>): boolean {
    let src = this.get(FIELD_FILE);
    let line = 0;
    const start = src.indexOf('FIELD');
    if (start < 0) return false;
    for (const [prop, value] of Object.entries(props)) {
      const r = setProp(src, start, src.length, prop, value);
      if (!r) return false;
      src = r.src;
      line = lineAt(src, r.at);
    }
    this.files.set(FIELD_FILE, { source: src, line });
    return true;
  }
}

function colourProps(part: Exclude<Part, 'field'>, hex: string): Record<string, string> {
  switch (part) {
    case 'uniform':
      return {
        main: hex, dark: shade(hex, -0.38), light: shade(hex, 0.3), stripe: hex, socks: hex,
        number: luminance(hex) > 0.6 ? '#1a1a1e' : '#ffffff', endzone: shade(hex, -0.15), badge: hex,
      };
    case 'helmet': return { helmet: hex };
    case 'pants': return { pants: hex, pantsDark: shade(hex, -0.3) };
    case 'socks': return { socks: hex };
    case 'numbers': return { number: hex };
    case 'endzone': return { endzone: hex };
  }
}

/** the team name as the game's pixel font can draw it */
function cleanName(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 .!?&-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14).trim();
}

function abbrOf(name: string): string {
  const words = name.split(' ').filter((w) => /[A-Z0-9]/.test(w));
  const a = words.length >= 2 ? words.map((w) => w.charAt(0)).join('') : name.replace(/[^A-Z0-9]/g, '');
  return a.slice(0, 3);
}

/** "troque o nome do time para Tigres" -> "Tigres" */
function newNameIn(raw: string): string | null {
  const quoted = /["“”'‘’«]([^"“”'‘’»]{1,30})["“”'‘’»]/.exec(raw);
  if (quoted?.[1]) return quoted[1];
  const n = norm(raw);
  // connectives in order of preference; the text after the last one is the name
  for (const c of [' para ', ' pra ', ' to ', ' into ', ' como ', ' por ', ' a ', ' de ', ' called ', ' llamado ', ' chamado ', ': ']) {
    const at = n.lastIndexOf(c);
    if (at < 0) continue;
    // norm() keeps the length of accented letters only after NFD stripping, so map back through words
    const tailWords = n.slice(at + c.length).split(' ').length;
    const rawWords = raw.trim().split(/\s+/);
    const name = rawWords.slice(rawWords.length - tailWords).join(' ').replace(/[.!?,;]+$/, '')
      .replace(/^(o|a|os|as|el|la|los|las)\s+(?=\S)/i, ''); // "para o Tigres" -> "Tigres"
    if (name) return name;
  }
  return null;
}

// ---------------------------------------------------------------- replies
interface Params { readonly team?: string; readonly name?: string; readonly abbr?: string; readonly colour?: string; readonly part?: string; readonly file?: string }
type Msg = (p: Params) => string;
const T: Readonly<Record<string, Readonly<Record<Lang, Msg>>>> = {
  renamed: {
    en: (p) => `Done! ${p.team} is now called ${p.name} (${p.abbr}).`,
    pt: (p) => `Pronto! O time ${p.team} agora se chama ${p.name} (${p.abbr}).`,
    es: (p) => `¡Listo! ${p.team} ahora se llama ${p.name} (${p.abbr}).`,
  },
  field: {
    en: (p) => `Done! The field is ${p.colour} now.`,
    pt: (p) => `Pronto! O campo agora está ${p.colour}.`,
    es: (p) => `¡Listo! La cancha ahora es de color ${p.colour}.`,
  },
  part: {
    en: (p) => `Done! ${p.team} ${(p.part ?? "").toLowerCase()}: ${p.colour}.`,
    pt: (p) => `Pronto! ${p.part} do time ${p.team}: ${p.colour}.`,
    es: (p) => `¡Listo! ${p.part} del equipo ${p.team}: ${p.colour}.`,
  },
  then: {
    en: () => 'Type run to see it in the game.',
    pt: () => 'Digite run pra ver no jogo.',
    es: () => 'Escribe run para verlo en el juego.',
  },
  running: { en: () => 'Starting the game…', pt: () => 'Abrindo o jogo…', es: () => 'Abriendo el juego…' },
  reset: {
    en: () => 'Done! Everything is back to the original code.',
    pt: () => 'Pronto! Voltei tudo pro código original.',
    es: () => '¡Listo! Todo volvió al código original.',
  },
  noName: {
    en: () => 'What should the new name be? For example: rename my team to Tigers',
    pt: () => 'Qual vai ser o novo nome? Por exemplo: troque o nome do meu time para Tigres',
    es: () => '¿Cuál es el nuevo nombre? Por ejemplo: cambia el nombre de mi equipo a Tigres',
  },
  noColour: {
    en: () => 'Which colour? I know red, blue, green, yellow, orange, purple, pink, black, white, grey, gold, silver… or a code like #ff8800.',
    pt: () => 'Qual cor? Conheço vermelho, azul, verde, amarelo, laranja, roxo, rosa, preto, branco, cinza, dourado, prata… ou um código como #ff8800.',
    es: () => '¿Qué color? Conozco rojo, azul, verde, amarillo, naranja, morado, rosa, negro, blanco, gris, dorado, plateado… o un código como #ff8800.',
  },
  noPart: {
    en: (p) => `Where should I use ${p.colour}? The uniform, helmet, pants or the field?`,
    pt: (p) => `Onde eu coloco o ${p.colour}? No uniforme, capacete, calça ou no campo?`,
    es: (p) => `¿Dónde pongo el ${p.colour}? ¿En el uniforme, el casco, el pantalón o la cancha?`,
  },
  failed: {
    en: (p) => `I couldn't find that in ${p.file}. Maybe it was edited by hand; type reset all to go back to the original.`,
    pt: (p) => `Não achei isso em ${p.file}. Talvez tenha sido editado à mão; digite reset all pra voltar ao original.`,
    es: (p) => `No encontré eso en ${p.file}. Quizás se editó a mano; escribe reset all para volver al original.`,
  },
  thanks: { en: () => 'You\'re welcome! Anything else?', pt: () => 'De nada! Quer mudar mais alguma coisa?', es: () => '¡De nada! ¿Algo más?' },
  help: {
    en: () => [
      'Hi! I can change the game for you. Try:',
      '• rename my team to Tigers',
      '• make the field purple',
      '• change the rival uniform to black',
      '• gold helmet · white pants · blue numbers',
      '• undo everything',
      '• run (to play)',
      'I understand English, Português and Español.',
    ].join('\n'),
    pt: () => [
      'Oi! Eu mudo o jogo pra você. Experimente:',
      '• troque o nome do meu time para Tigres',
      '• deixa o campo roxo',
      '• muda o uniforme do adversário pra preto',
      '• capacete dourado · calça branca · números azuis',
      '• desfazer tudo',
      '• run (pra jogar)',
      'Entendo Português, English e Español.',
    ].join('\n'),
    es: () => [
      '¡Hola! Cambio el juego por ti. Prueba:',
      '• cambia el nombre de mi equipo a Tigres',
      '• pon la cancha morada',
      '• cambia el uniforme del rival a negro',
      '• casco dorado · pantalón blanco · números azules',
      '• deshacer todo',
      '• run (para jugar)',
      'Entiendo Español, English y Português.',
    ].join('\n'),
  },
  unknown: {
    en: () => 'Sorry, I didn\'t get that. I can rename a team, change colours (uniform, helmet, pants, field) or run the game. Type help for examples.',
    pt: () => 'Desculpa, não entendi. Eu sei trocar o nome de um time, mudar cores (uniforme, capacete, calça, campo) ou rodar o jogo. Digite ajuda pra ver exemplos.',
    es: () => 'Perdón, no entendí. Sé cambiar el nombre de un equipo, cambiar colores (uniforme, casco, pantalón, cancha) o ejecutar el juego. Escribe ayuda para ver ejemplos.',
  },
};

const PART_NAMES: Readonly<Record<Exclude<Part, 'field'>, Readonly<Record<Lang, string>>>> = {
  uniform: { en: 'Uniform', pt: 'Uniforme', es: 'Uniforme' },
  helmet: { en: 'Helmet', pt: 'Capacete', es: 'Casco' },
  pants: { en: 'Pants', pt: 'Calça', es: 'Pantalón' },
  socks: { en: 'Socks', pt: 'Meias', es: 'Medias' },
  numbers: { en: 'Numbers', pt: 'Números', es: 'Números' },
  endzone: { en: 'End zone', pt: 'End zone', es: 'Zona de anotación' },
};

const say = (key: string, lang: Lang, p: Params = {}): string => T[key]?.[lang](p) ?? '';

// ---------------------------------------------------------------- the assistant
export function ask(input: string, sourceOf: (f: string) => string, lastLang: Lang): Reply {
  const text = norm(input);
  const lang = detectLang(text, lastLang);
  const draft = new Draft(sourceOf);
  const names: Record<TeamKey, string[]> = { oc: [], riv: [] };
  for (const k of ['oc', 'riv'] as const) {
    for (const p of ['name', 'abbr']) {
      const v = readProp(sourceOf(TEAMS_FILE), k, p);
      if (v && v.length >= 2) names[k].push(norm(v));
    }
  }
  const teamName = (k: TeamKey): string => readProp(draft.get(TEAMS_FILE), k, 'name') ?? k;
  const out: string[] = [];
  let run = false, reset = false, understood = false;
  let failed: string | null = null;
  const result = (): Reply => {
    const edits = [...draft.files].map(([file, v]) => ({ file, source: v.source, line: v.line }));
    if (edits.length && !run) out.push(say('then', lang));
    if (failed) out.push(say('failed', lang, { file: failed }));
    return { lang, text: out.join('\n'), edits, run, reset, understood };
  };

  if (has(text, RESET_WORDS)) {
    return { lang, text: say('reset', lang), edits: [], run: false, reset: true, understood: true };
  }

  // renaming takes the whole sentence (the new name may contain "e", "y", "and"…)
  const thenRun = /\s+(?:e|and|y|then|e depois|depois|luego|y luego)\s+(?:run|play|roda|rode|rodar|roda o jogo|joga|jogar|jogue|juega|jugar|ejecuta|ejecutar)\b.*$/i;
  if (has(text, RENAME_WORDS) && !has(text, ['cor', 'color', 'colour', 'cores', 'colores', 'colors'])) {
    understood = true;
    const asked = input.replace(thenRun, '');
    if (asked !== input) run = true;
    const raw = newNameIn(asked);
    const name = raw ? cleanName(raw) : '';
    if (!name) { out.push(say('noName', lang)); return result(); }
    // the team is named in the part before the new name ("rename the rival to …")
    const before = raw ? norm(asked.slice(0, Math.max(0, asked.lastIndexOf(raw)))) : text;
    const teams = findTeams(before, names) ?? ['oc'];
    const team = teams[0] ?? 'oc';
    const old = teamName(team);
    const abbr = abbrOf(name);
    if (draft.setTeam(team, abbr.length >= 2 ? { name, abbr } : { name })) {
      out.push(say('renamed', lang, { team: old, name, abbr: abbr.length >= 2 ? abbr : readProp(draft.get(TEAMS_FILE), team, 'abbr') ?? '' }));
    } else failed = TEAMS_FILE;
    return result();
  }

  // otherwise: one request per clause ("uniforme azul e campo roxo, depois roda")
  const clauses = text.split(/,|;|\.\s| e | and | y | then | depois | entao | luego | despues /).map((c) => c.trim()).filter(Boolean);
  let lastPart: Part | null = null;
  let lastTeams: TeamKey[] | null = null;
  for (const clause of clauses) {
    const colour = findColour(clause, clause, lang);
    let part = findPart(clause);
    const teams = findTeams(clause, names);
    if (!colour) {
      if (has(clause, RUN_WORDS)) { run = true; understood = true; continue; }
      if (part || has(clause, ['cor', 'color', 'colour', 'cores', 'colores', 'colors'])) { out.push(say('noColour', lang)); understood = true; }
      if (teams) lastTeams = teams;
      continue;
    }
    understood = true;
    if (!part) {
      if (lastPart === 'uniform') part = 'pants'; // "uniforme azul e branco": the second colour goes on the pants
      else if (lastPart) part = lastPart;
      else if (teams || has(clause, TEAM_WORDS)) part = 'uniform';
    }
    if (!part) { out.push(say('noPart', lang, { colour: colour.label })); continue; }
    lastPart = part;
    if (part === 'field') {
      if (draft.setField({ stripeA: colour.hex, stripeB: shade(colour.hex, 0.12), sideline: shade(colour.hex, -0.25) })) {
        out.push(say('field', lang, { colour: colour.label }));
      } else failed = FIELD_FILE;
      continue;
    }
    const targets = teams ?? lastTeams ?? ['oc'];
    lastTeams = targets;
    for (const team of targets) {
      if (draft.setTeam(team, colourProps(part, colour.hex))) {
        out.push(say('part', lang, { part: PART_NAMES[part][lang], team: teamName(team), colour: colour.label }));
      } else failed = TEAMS_FILE;
    }
  }
  if (understood || failed !== null) return result();
  if (has(text, THANKS_WORDS)) return { lang, text: say('thanks', lang), edits: [], run: false, reset: false, understood: true };
  if (has(text, HELP_WORDS)) return { lang, text: say('help', lang), edits: [], run: false, reset: false, understood: true };
  return { lang, text: say('unknown', lang), edits: [], run: false, reset: false, understood: false };
}

export function helpText(lang: Lang): string {
  return say('help', lang);
}
