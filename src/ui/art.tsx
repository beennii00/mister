// «Cromo y Portada» · generadores pixel art deterministas.
// Todo sale de una semilla de texto (ID del jugador, del club o rol + club): recargar nunca cambia un retrato ni un escudo.
import { memo, type ReactNode } from 'react';
import type { ClubIdentity, CrestPattern, Formation, MatchEvent, Player } from '../game/types';
import { makeRng } from '../game/rng';
import { FORMATIONS } from '../game/team';

export const INK = '#16140F';

/** FNV-1a de 32 bits: la misma cadena da siempre la misma semilla. */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// ——— Rejilla de píxeles ———
export type Grid = string[][]; // '' = transparente; si no, un color

const blank = (w: number, h: number): Grid => Array.from({ length: h }, () => Array<string>(w).fill(''));

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, '0')).join('')}`;
}

export function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

/** Contorno de tinta: cada hueco vacío que toca un píxel pintado. Da el acabado de cromo impreso. */
function outline(g: Grid, color = INK): Grid {
  return g.map((row, y) => row.map((c, x) => c || ([[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => g[y + dy]?.[x + dx]) ? color : '')));
}

const paint = (g: Grid, spans: number[][], color: string) => {
  for (const [y, x0, x1] of spans) for (let x = x0; x <= x1; x++) if (g[y]?.[x] !== undefined) g[y][x] = color;
};

/** Una tira de rectángulos por fila y color: nítido a cualquier escala y con pocos nodos. */
export const PixelArt = memo(function PixelArt({ grid, width, label, className }: { grid: Grid; width: number; label?: string; className?: string }) {
  const h = grid.length, w = grid[0].length;
  const rects: ReactNode[] = [];
  grid.forEach((row, y) => {
    for (let x = 0; x < w;) {
      let e = x + 1;
      while (e < w && row[e] === row[x]) e++;
      // +0.04 de alto tapa las costuras entre filas al escalar
      if (row[x]) rects.push(<rect key={`${y}-${x}`} x={x} y={y} width={e - x} height={1.04} fill={row[x]} />);
      x = e;
    }
  });
  return (
    <svg className={`px ${className ?? ''}`} width={width} height={(width * h) / w} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges"
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {rects}
    </svg>
  );
});

// ——— Retratos (16×16) ———
// S piel · s sombra · E ojo · B ceja · M boca · N cuello · J ropa · K detalle (cuello de la camiseta)
const FACE = [
  '................',
  '................',
  '.....SSSSSS.....',
  '....SSSSSSSS....',
  '....SSSSSSSS....',
  '....SBBSSBBS....',
  '...sSSESSESSs...',
  '...sSSSssSSSs...',
  '....SSSSSSSS....',
  '....SSSMMSSS....',
  '.....SSSSSS.....',
  '......NNNN......',
  '..JJJJKNNKJJJJ..',
  '.JJJJJJKKJJJJJJ.',
  '.JJJJJJJJJJJJJJ.',
  '.JJJJJJJJJJJJJJ.',
];

const SKINS: [string, string][] = [
  ['#f4d6bb', '#dcb08e'], ['#ebc39e', '#cf9f78'], ['#dcac80', '#bd8a60'], ['#c48c5e', '#a26f45'],
  ['#a06a42', '#835332'], ['#7b4d2e', '#633c22'], ['#5a3720', '#452916'],
];
const HAIR_COLORS = ['#17120e', '#2b1d15', '#47301f', '#6a4528', '#9c6b35', '#d3aa58', '#a8502a'];
const HAIR_WEIGHTS = [5, 5, 4, 3, 1.4, 1.2, 0.7];
const GREY = '#9d988e';

type HairStyle = 'corto' | 'raya' | 'flequillo' | 'rapado' | 'rizado' | 'largo' | 'cresta' | 'mono' | 'calvo';
const HAIR: Record<HairStyle, number[][]> = {
  corto: [[1, 5, 10], [2, 4, 11], [3, 4, 4], [3, 11, 11]],
  raya: [[1, 5, 10], [2, 4, 11], [3, 4, 6], [3, 11, 11]],
  flequillo: [[1, 5, 10], [2, 4, 11], [3, 4, 10], [4, 4, 4], [4, 11, 11]],
  rapado: [[2, 5, 10], [3, 4, 4], [3, 11, 11]],
  rizado: [[0, 5, 10], [1, 3, 12], [2, 3, 12], [3, 3, 4], [3, 11, 12], [4, 3, 3], [4, 12, 12], [5, 3, 3], [5, 12, 12]],
  largo: [[1, 5, 10], [2, 4, 11], [3, 3, 4], [3, 11, 12], ...[4, 5, 6, 7, 8, 9].flatMap((y) => [[y, 3, 3], [y, 12, 12]]), [10, 3, 4], [10, 11, 12], [11, 4, 5], [11, 10, 11]],
  cresta: [[0, 7, 8], [1, 7, 8], [2, 7, 8]],
  mono: [[0, 7, 8], [1, 6, 9], [2, 4, 11], [3, 4, 4], [3, 11, 11]],
  calvo: [[5, 3, 3], [5, 12, 12]],
};
const HAIR_STYLES = Object.keys(HAIR) as HairStyle[];
const HAIR_STYLE_W = [5, 3, 3, 3, 2, 1.2, 0.6, 0.6, 1];

type Beard = 'ninguna' | 'bigote' | 'perilla' | 'barba' | 'completa' | 'sombra';
const BEARD: Record<Beard, number[][]> = {
  ninguna: [],
  bigote: [[8, 6, 9]],
  perilla: [[10, 7, 8]],
  barba: [[8, 4, 4], [8, 11, 11], [9, 4, 6], [9, 9, 11], [10, 5, 10]],
  completa: [[8, 4, 11], [9, 4, 6], [9, 9, 11], [10, 5, 10]],
  sombra: [[9, 4, 6], [9, 9, 11], [10, 5, 10]],
};
const BEARDS = Object.keys(BEARD) as Beard[];
const BEARD_W = [9, 1.2, 1, 1.4, 1, 1.6];

export type NpcRole = 'presidente' | 'periodista' | 'aficionado' | 'patrocinador' | 'medico' | 'director' | 'agente';
export interface Kit { primary: string; secondary: string; pattern: CrestPattern }

/** Ropa de los no jugadores: [color principal, detalle, corbata o bufanda]. */
const OUTFIT: Record<NpcRole, [string, string, string | null]> = {
  presidente: ['#262830', '#f1ede2', '#9e2422'],
  periodista: ['#6e5b43', '#d9d2bf', null],
  aficionado: ['', '', ''], // camiseta y bufanda del club
  patrocinador: ['#1d2b45', '#e8e4d8', null],
  medico: ['#eceae4', '#7ea6c6', null],
  director: ['#2f3a33', '#e8e4d8', '#c9a227'],
  agente: ['#4a2f5c', '#f1ede2', '#d8432b'],
};

function kitPattern(g: Grid, pattern: CrestPattern, color: string, rows: [number, number], isBody: (x: number, y: number) => boolean) {
  const hit: Record<CrestPattern, (x: number, y: number) => boolean> = {
    stripes: (x) => [3, 6, 9, 12].includes(x),
    hoops: (_x, y) => y === rows[0] + 2,
    halves: (x) => x >= 8,
    sash: (x, y) => x + y === 16 || x + y === 17,
    chevron: (x, y) => Math.abs(x - 7.5) === 2.5 + (y - rows[0] - 1) * 2 || Math.abs(x - 7.5) === 3.5 + (y - rows[0] - 1) * 2,
    quarters: (x, y) => (x >= 8) !== (y >= rows[0] + 2),
    cross: (x, y) => x === 7 || x === 8 || y === rows[0] + 2,
    plain: () => false,
  };
  for (let y = rows[0]; y <= rows[1]; y++) for (let x = 0; x < 16; x++) if (isBody(x, y) && hit[pattern](x, y)) g[y][x] = color;
}

export interface Look { skin: number; hair: HairStyle; hairColor: string; beard: Beard; glasses: boolean }

/** Rasgos de una cara a partir de su semilla. El orden de las tiradas es fijo: la edad solo decide si encanece. */
export function lookFor(seed: string, o: { age?: number; role?: NpcRole } = {}): Look {
  const rng = makeRng(hashSeed(seed));
  const skin = rng.int(0, SKINS.length - 1);
  let hair = rng.weighted(HAIR_STYLES, (s) => HAIR_STYLE_W[HAIR_STYLES.indexOf(s)]);
  let hairColor = rng.weighted(HAIR_COLORS, (c) => HAIR_WEIGHTS[HAIR_COLORS.indexOf(c)]);
  const beard = rng.weighted(BEARDS, (b) => BEARD_W[BEARDS.indexOf(b)]);
  const greyRoll = rng.next();
  const glassRoll = rng.next();
  const age = o.age ?? 30;
  if (o.role === 'presidente' || o.role === 'patrocinador' || o.role === 'agente') {
    if (['cresta', 'mono', 'largo', 'rizado'].includes(hair)) hair = 'raya';
  }
  if ((age >= 34 && greyRoll < 0.55) || (o.role === 'presidente' && greyRoll < 0.7)) hairColor = GREY;
  const glassChance = o.role ? { periodista: 0.55, presidente: 0.4, patrocinador: 0.45, medico: 0.3, director: 0.3, aficionado: 0.12, agente: 0.6 }[o.role] : 0.03;
  return { skin, hair, hairColor, beard, glasses: glassRoll < glassChance };
}

export type Mood = 'pos' | 'neg';

export function portraitGrid(seed: string, o: { kit?: Kit; role?: NpcRole; age?: number; mood?: Mood } = {}): Grid {
  const look = lookFor(seed, o);
  const [skin, skinShade] = SKINS[look.skin];
  const kit = o.kit ?? { primary: '#3d4a42', secondary: '#e9e4d6', pattern: 'plain' as CrestPattern };
  const outfit = o.role && o.role !== 'aficionado' ? OUTFIT[o.role] : null;
  const J = outfit ? outfit[0] : kit.primary;
  const K = outfit ? outfit[1] : kit.secondary;
  const colors: Record<string, string> = {
    S: skin, s: skinShade, E: '#1b1712', B: shade(look.hairColor, -0.15), M: shade(skinShade, -0.28), N: skinShade, J, K,
  };
  const g: Grid = FACE.map((row) => [...row].map((ch) => colors[ch] ?? ''));
  paint(g, HAIR[look.hair], look.hairColor);
  if (look.hair === 'cresta') paint(g, [[2, 5, 6], [2, 9, 10]], shade(look.hairColor, 0.35));
  paint(g, BEARD[look.beard], look.beard === 'sombra' ? shade(skinShade, -0.12) : shade(look.hairColor, -0.1));
  if (look.glasses) paint(g, [[5, 5, 6], [5, 9, 10], [6, 5, 5], [6, 7, 8], [6, 10, 10]], '#3a3229'); // montura, no antifaz
  // Gesto: comisuras arriba (contento) o abajo (serio)
  if (o.mood) {
    const lip = colors.M;
    g[9][6] = lip; g[9][9] = lip;
    if (o.mood === 'pos') { g[8][5] = lip; g[8][10] = lip; } else { g[10][5] = lip; g[10][10] = lip; }
  }

  const body = (x: number, y: number) => FACE[y][x] === 'J';
  if (!outfit) kitPattern(g, kit.pattern, kit.secondary, [12, 15], body);
  if (outfit?.[2]) paint(g, [[12, 7, 8], [13, 7, 8], [14, 7, 7], [15, 7, 8]], outfit[2]); // corbata
  if (outfit && o.role !== 'medico') paint(g, [[13, 5, 5], [13, 10, 10], [14, 6, 6], [14, 9, 9]], shade(J, 0.18)); // solapas
  if (o.role === 'aficionado') { // bufanda del club a franjas
    paint(g, [[12, 3, 12]], kit.secondary);
    for (let y = 13; y <= 15; y++) g[y][4] = y % 2 ? kit.primary : kit.secondary;
  }
  return outline(g);
}

export const Portrait = memo(function Portrait({ seed, size = 64, kit, role, age, mood, label, className }: {
  seed: string; size?: number; kit?: Kit; role?: NpcRole; age?: number; mood?: Mood; label?: string; className?: string;
}) {
  return <PixelArt grid={portraitGrid(seed, { kit, role, age, mood })} width={size} label={label} className={className} />;
});

export const kitOf = (c: Pick<ClubIdentity, 'colors' | 'pattern'>): Kit => ({ primary: c.colors[0], secondary: c.colors[1], pattern: c.pattern });

/** Retrato de un jugador con la equipación de su club. */
export function PlayerFace({ p, club, size = 64, className }: { p: Pick<Player, 'id' | 'name' | 'age'>; club: Pick<ClubIdentity, 'colors' | 'pattern'>; size?: number; className?: string }) {
  return <Portrait seed={p.id} age={p.age} kit={kitOf(club)} size={size} label={`Retrato de ${p.name}`} className={className} />;
}

// ——— Escudos (17×19) ———
type Shape = 'escudo' | 'redondo' | 'frances' | 'ovalo' | 'almendra' | 'torre';
type Emblem = 'corona' | 'ancla' | 'montes' | 'olas' | 'sol' | 'estrella' | 'arbol' | 'gota' | 'castillo' | 'balon' | 'hoja' | 'puente';

/** Identidad fija de cada club: forma del escudo y emblema. Los clubes nuevos la sacan de su ID. */
export const CREST_STYLE: Record<string, { shape: Shape; emblem: Emblem }> = {
  montalban: { shape: 'escudo', emblem: 'corona' },
  puertoclaro: { shape: 'redondo', emblem: 'ancla' },
  sierranegra: { shape: 'frances', emblem: 'montes' },
  albaran: { shape: 'ovalo', emblem: 'olas' },
  valdeluz: { shape: 'redondo', emblem: 'sol' },
  brenia: { shape: 'escudo', emblem: 'estrella' },
  olmedo: { shape: 'frances', emblem: 'arbol' },
  oriana: { shape: 'almendra', emblem: 'corona' },
  fuenteroja: { shape: 'ovalo', emblem: 'gota' },
  calatrava: { shape: 'torre', emblem: 'castillo' },
  alcores: { shape: 'escudo', emblem: 'balon' },
  mirabel: { shape: 'almendra', emblem: 'hoja' },
  tormes: { shape: 'torre', emblem: 'puente' },
  salinas: { shape: 'ovalo', emblem: 'sol' },
  vegarrubia: { shape: 'escudo', emblem: 'arbol' },
  puebla: { shape: 'redondo', emblem: 'estrella' },
  altamar: { shape: 'almendra', emblem: 'ancla' },
  cardenal: { shape: 'torre', emblem: 'corona' },
  valdeforja: { shape: 'frances', emblem: 'castillo' },
  robledal: { shape: 'redondo', emblem: 'hoja' },
  alameda: { shape: 'escudo', emblem: 'hoja' },
  pedregal: { shape: 'torre', emblem: 'montes' },
  marisma: { shape: 'ovalo', emblem: 'ancla' },
  minera: { shape: 'escudo', emblem: 'castillo' },
  olivares: { shape: 'almendra', emblem: 'arbol' },
  puertoviejo: { shape: 'frances', emblem: 'olas' },
  castrillo: { shape: 'torre', emblem: 'estrella' },
  villafria: { shape: 'redondo', emblem: 'gota' },
  arenales: { shape: 'almendra', emblem: 'sol' },
  riosur: { shape: 'frances', emblem: 'puente' },
};

const EMBLEMS: Record<Emblem, string[]> = {
  corona: ['#..#..#', '##.#.##', '#######', '#######', '#######', '.......', '#######'],
  ancla: ['..###..', '..#.#..', '..###..', '...#...', '#..#..#', '##.#.##', '.#####.'],
  montes: ['.......', '.......', '...#...', '..###.#', '.######', '#######', '.......'],
  olas: ['.......', '##..##.', '..##..#', '.......', '##..##.', '..##..#', '.......'],
  sol: ['#..#..#', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '#..#..#'],
  estrella: ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '#.....#'],
  arbol: ['..###..', '.#####.', '#######', '.#####.', '...#...', '...#...', '..###..'],
  gota: ['...#...', '..###..', '.#####.', '.#####.', '#######', '#######', '.#####.'],
  castillo: ['#.#.#.#', '#######', '#######', '###.###', '##...##', '##...##', '.......'],
  balon: ['..###..', '.#...#.', '#..#..#', '#.###.#', '#..#..#', '.#...#.', '..###..'],
  hoja: ['....###', '..####.', '.#####.', '.####..', '####...', '#......', '#......'],
  puente: ['.......', '.......', '#######', '##...##', '#.....#', '#.....#', '.......'],
};
const SHAPES: Shape[] = ['escudo', 'redondo', 'frances', 'ovalo', 'almendra', 'torre'];

export function crestStyle(id: string) {
  if (CREST_STYLE[id]) return CREST_STYLE[id];
  const h = hashSeed(id);
  return { shape: SHAPES[h % SHAPES.length], emblem: (Object.keys(EMBLEMS) as Emblem[])[(h >>> 8) % 12] };
}

const CW = 17, CH = 19;
function inShape(shape: Shape, px: number, py: number): boolean {
  const dx = Math.abs(px - 8.5), half = 8.1;
  const pointed = (top: number) => py <= top ? dx <= half : dx <= half * (1 - Math.pow((py - top) / (18.6 - top), 1.7));
  switch (shape) {
    case 'redondo': return Math.hypot(px - 8.5, py - 9.5) <= 8.2;
    case 'ovalo': return ((px - 8.5) / 8) ** 2 + ((py - 9.5) / 9.2) ** 2 <= 1;
    case 'escudo': return py >= 0.6 + (dx / half) * 1.6 && pointed(9.5);
    case 'frances': return py >= 0.6 && (py <= 9 ? dx <= half : ((px - 8.5) / half) ** 2 + ((py - 9) / 9.6) ** 2 <= 1);
    case 'almendra': { const t = (py - 0.3) / 18.4; return t > 0 && t < 1 && dx <= half * Math.pow(Math.sin(Math.PI * t), 0.7); }
    case 'torre': return py >= 0.6 && (py > 2.6 || px < 4.25 || (px > 6.4 && px < 10.6) || px > 12.75) && pointed(10);
  }
}

function crestPatternHit(p: CrestPattern, x: number, y: number): boolean {
  switch (p) {
    case 'stripes': return [1, 2, 5, 6, 10, 11, 14, 15].includes(x);
    case 'hoops': return y % 4 === 1 || y % 4 === 2;
    case 'halves': return x >= 9 || (x === 8 && y % 2 === 0);
    case 'sash': return Math.abs(x - 8.5 - (y - 9.5) * 0.9) <= 1.9;
    case 'chevron': return Math.abs(y - (16 - Math.abs(x - 8.5) * 0.8)) <= 1.3;
    case 'quarters': return (x >= 9) !== (y >= 10);
    case 'cross': return Math.abs(x - 8) <= 1 || Math.abs(y - 9) <= 1;
    case 'plain': return false;
  }
}

export function crestGrid(club: Pick<ClubIdentity, 'id' | 'colors' | 'pattern'>): Grid {
  const { shape, emblem } = crestStyle(club.id);
  const [a, b] = club.colors;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < CW && y < CH && inShape(shape, x + 0.5, y + 0.5);
  const g = blank(CW, CH);
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    if (!inside(x, y)) continue;
    const edge = !inside(x + 1, y) || !inside(x - 1, y) || !inside(x, y + 1) || !inside(x, y - 1);
    g[y][x] = edge ? INK : crestPatternHit(club.pattern, x, y) ? b : a;
  }
  // Medallón central color papel con el emblema en el color oscuro del club: se lee igual en todos los escudos
  const ink = luminance(a) < 0.55 ? a : b;
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const d = Math.hypot(x + 0.5 - 8.5, y + 0.5 - 9);
    if (g[y][x] && g[y][x] !== INK && d <= 5.1) g[y][x] = d > 4.3 ? INK : '#F4EEDD';
  }
  EMBLEMS[emblem].forEach((row, ey) => [...row].forEach((ch, ex) => { if (ch === '#') g[ey + 6][ex + 5] = ink; }));
  return g;
}

export const Crest = memo(function Crest({ club, size = 40, className }: { club: Pick<ClubIdentity, 'id' | 'colors' | 'pattern' | 'short'>; size?: number; className?: string }) {
  return <PixelArt grid={crestGrid(club)} width={size * (CW / CH)} label={`Escudo ${club.short}`} className={`crest ${className ?? ''}`} />;
});

/** Identidad visual de un club que no es de la liga (vendedores extranjeros): colores, patrón y escudo salen de su nombre. */
const EXT_COLORS: [string, string][] = [['#1d4e89', '#f1f1ee'], ['#a3201f', '#f6f6f6'], ['#2b2a2e', '#c9a227'], ['#1f7a4a', '#f4f4f0'], ['#5a2a88', '#f2f2f2'], ['#e9a600', '#18181a'], ['#0c3c57', '#ffa62b'], ['#7d1424', '#e3c169']];
const EXT_PATTERNS: CrestPattern[] = ['stripes', 'hoops', 'halves', 'sash', 'plain', 'quarters', 'cross', 'chevron'];
export function identityFor(name: string, league: ClubIdentity[] = []): ClubIdentity {
  const known = league.find((c) => c.name === name);
  if (known) return known;
  const h = hashSeed(name);
  const initials = name.replace(/\(.*\)/g, '').split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)).map((w) => w[0]).join('').slice(0, 3);
  return { id: `ext-${h.toString(36)}`, name, short: initials || name.slice(0, 3).toUpperCase(), city: '', stadium: '', founded: 1900, colors: EXT_COLORS[h % EXT_COLORS.length], pattern: EXT_PATTERNS[(h >>> 4) % EXT_PATTERNS.length] };
}

// ——— Equipación (14×12) ———
const SHIRT = [
  '....JJ..JJ....',
  '..JJJJKKJJJJ..',
  '.JJJJJJJJJJJJ.',
  'JJJJJJJJJJJJJJ',
  'JJJJJJJJJJJJJJ',
  'KK.JJJJJJJJ.KK',
  '...JJJJJJJJ...',
  '...JJJJJJJJ...',
  '...JJJJJJJJ...',
  '...JJJJJJJJ...',
  '...JJJJJJJJ...',
  '...KKKKKKKK...',
];

export function shirtGrid(club: Pick<ClubIdentity, 'colors' | 'pattern'>): Grid {
  const [a, b] = club.colors;
  const g: Grid = SHIRT.map((row, y) => [...row].map((ch, x) => {
    if (ch === 'K') return b;
    if (ch !== 'J') return '';
    // La camiseta reutiliza los patrones del escudo, centrados en el cuerpo (columnas 3-10)
    const hit = crestPatternHit(club.pattern, Math.round(((x - 3) / 7) * 16), Math.round((y / 11) * 18));
    return hit ? b : a;
  }));
  return outline(g);
}

export const Shirt = memo(function Shirt({ club, size = 32, className }: { club: Pick<ClubIdentity, 'colors' | 'pattern' | 'short'>; size?: number; className?: string }) {
  return <PixelArt grid={shirtGrid(club)} width={size} label={`Equipación ${club.short}`} className={className} />;
});

// ——— Estadio (cabeceras): grada nocturna con focos y público en colores del club ———
// Nivel 1: municipal de una altura, valla y dos focos modestos. Nivel 2: tribuna cubierta.
// Nivel 3: coliseo de doble anfiteatro iluminado, noche europea.
export const Stadium = memo(function Stadium({ club, level = 2, className }: { club: Pick<ClubIdentity, 'id' | 'colors'>; level?: 1 | 2 | 3; className?: string }) {
  const W = 200, H = 22;
  const rng = makeRng(hashSeed(`${club.id}:grada`));
  const g = blank(W, H);
  const fan = () => (rng.chance(0.5) ? club.colors[0] : rng.chance(0.6) ? club.colors[1] : '#cfc7b4');
  const density = { 1: 0.32, 2: 0.62, 3: 0.82 }[level];
  for (let x = 0; x < W; x++) {
    const roof = level === 1 ? 11 + Math.round(Math.sin(x / 13)) : level === 2 ? 4 + Math.round(Math.sin(x / 9) * 1.2) : 1 + Math.round(Math.sin(x / 11));
    for (let y = roof; y < H; y++) g[y][x] = y === roof ? (level === 1 ? '#3b463f' : '#2a3a31') : y > 17 ? '#1f5a37' : '#18231d';
    for (let y = roof + 2; y < 17; y += 2) if (rng.chance(density)) g[y][x] = fan();
    if (level === 3 && x % 4 !== 3) g[9][x] = '#fff4c2'; // anillo iluminado entre los dos anfiteatros
    if (level === 1 && x % 3 !== 2) g[17][x] = '#7a7466'; // valla del municipal
  }
  const towers = level === 1 ? [30, 170] : level === 2 ? [10, 62, 137, 189] : [6, 40, 78, 122, 160, 194];
  const height = level === 1 ? 11 : 8;
  for (const fx of towers) { // torres de focos
    const top = level === 1 ? 5 : 0;
    for (let y = top; y < top + height; y++) g[y][fx] = '#3b463f';
    const lamp = level === 1 ? '#d9cf9c' : '#fff4c2';
    for (const [dx, dy] of [[-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) g[top + dy][fx + dx] = lamp;
  }
  return <PixelArt grid={g} width={W * 3} className={`stadium ${className ?? ''}`} />;
});

// ——— Campo cenital (105×68, el local ataca hacia la derecha) ———
export type Side = 'home' | 'away';
export interface Spot { x: number; y: number }
const ACTIONS = new Set(['gol', 'parada', 'palo']);

const jitter = (seed: string, k: string | number) => (hashSeed(`${seed}:${k}`) % 1000) / 1000 - 0.5;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const attackOf = (e: MatchEvent): Side => (e.type === 'parada' ? (e.side === 'home' ? 'away' : 'home') : (e.side ?? 'home'));

/** Dónde acaba la jugada de cada evento. */
export function eventSpot(e: MatchEvent, seed: string): Spot {
  const att = attackOf(e);
  const goalX = att === 'home' ? 104 : 1;
  const j = jitter(seed, `${e.min}-${e.type}`);
  switch (e.type) {
    case 'gol': return { x: goalX, y: 34 + j * 5 };
    case 'palo': return { x: att === 'home' ? 102.6 : 2.4, y: j > 0 ? 30.4 : 37.6 };
    case 'parada': return { x: att === 'home' ? 100.5 : 4.5, y: 34 + j * 7 };
    default: return { x: 52.5 + j * 44, y: 34 + jitter(seed, `${e.min}y`) * 48 };
  }
}

/** Origen del disparo: frontal del área del equipo que ataca. */
function shotOrigin(e: MatchEvent, seed: string): Spot {
  const att = attackOf(e);
  const d = 12 + (jitter(seed, `${e.min}d`) + 0.5) * 12;
  return { x: att === 'home' ? 105 - d : d, y: 34 + jitter(seed, `${e.min}o`) * 26 };
}

/** Balón en un minuto dado: va hacia la próxima ocasión si está cerca; si no, circula por el campo. Determinista. */
export function ballAt(events: MatchEvent[], minute: number, seed: string): Spot & { event: MatchEvent | null } {
  const now = [...events].reverse().find((e) => e.min === minute && e.type !== 'descanso' && e.type !== 'final');
  if (now) return { ...eventSpot(now, seed), event: now };
  // Tras un gol se saca de centro
  if (events.some((e) => e.type === 'gol' && e.min === minute - 1)) return { x: 52.5, y: 34, event: null };
  const wander = (m: number): Spot => ({
    x: clamp(52.5 + Math.sin(m * 0.43 + (hashSeed(seed) % 7)) * 26 + jitter(seed, m) * 14, 8, 97),
    y: clamp(34 + Math.sin(m * 0.29 + (hashSeed(seed) % 5)) * 17 + jitter(seed, `w${m}`) * 12, 6, 62),
  });
  const next = events.find((e) => ACTIONS.has(e.type) && e.min > minute && e.min - minute <= 3);
  if (!next) return { ...wander(minute), event: null };
  const t = 1 - (next.min - minute) / 3.5;
  const a = wander(minute), b = shotOrigin(next, seed);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, event: null };
}

const ease = (u: number) => u * u * (3 - 2 * u);
const mix = (a: Spot, b: Spot, t: number): Spot => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** Ruido suave y determinista en [-0.5, 0.5]: interpola el jitter entre nudos enteros. */
const smoothNoise = (seed: string, k: string, t: number) => {
  const i = Math.floor(t), s = ease(t - i);
  return jitter(seed, `${k}${i}`) * (1 - s) + jitter(seed, `${k}${i + 1}`) * s;
};
const actionAt = (events: MatchEvent[], min: number) => [...events].reverse().find((e) => e.min === min && ACTIONS.has(e.type));

/**
 * Balón en un instante continuo del partido (minutos con decimales): circula sin saltos, va a buscar cada ocasión,
 * viaja del disparo a su destino y, tras un gol, se saca de centro. Determinista.
 */
export function ballFlow(events: MatchEvent[], T: number, seed: string): Spot {
  const m = Math.floor(T), f = T - m;
  const h = hashSeed(seed);
  const wander = (t: number): Spot => ({
    x: clamp(52.5 + Math.sin(t * 0.21 + (h % 7)) * 24 + smoothNoise(seed, 'x', t / 5) * 30, 8, 97),
    y: clamp(34 + Math.sin(t * 0.15 + (h % 5)) * 16 + smoothNoise(seed, 'y', t / 5) * 26, 6, 62),
  });
  const now = actionAt(events, m);
  if (now) return mix(shotOrigin(now, seed), eventSpot(now, seed), ease(Math.min(1, f / 0.35)));
  const before = actionAt(events, m - 1);
  if (before) return mix(before.type === 'gol' ? { x: 52.5, y: 34 } : eventSpot(before, seed), wander(T), ease(f));
  const next = events.find((e) => ACTIONS.has(e.type) && e.min > T && e.min - T <= 3);
  return next ? mix(wander(T), shotOrigin(next, seed), ease(1 - (next.min - T) / 3)) : wander(T);
}

/** Quién lleva la jugada: el que va a disparar si hay ocasión cerca; si no, hacia dónde corre el balón. */
export function possessionAt(events: MatchEvent[], T: number, seed: string, prev: Side): Side {
  const next = events.find((e) => ACTIONS.has(e.type) && e.min >= Math.floor(T) && e.min - T <= 3);
  if (next) return attackOf(next);
  const vx = ballFlow(events, T + 0.4, seed).x - ballFlow(events, T, seed).x;
  return Math.abs(vx) < 1.5 ? prev : vx > 0 ? 'home' : 'away';
}

/**
 * Dónde quiere estar cada jugador: su puesto, con el bloque desplazado hacia el balón (adelantado si ataca,
 * replegado si defiende) y cerrado hacia su banda. El más cercano conduce o presiona; tras un gol, el que marca lo celebra.
 */
export function teamTargets(formation: Formation, side: Side, men: number, ball: Spot, attacking: boolean, celebrate?: Spot): Spot[] {
  const fwd = side === 'home' ? 1 : -1;
  const shift = (ball.x - 52.5) * 0.35 + (attacking ? 5 : -3) * fwd;
  const pts = FORMATIONS[formation].slice(0, men).map((s, i): Spot => {
    const depth = 3 + s.y * 0.56;
    const x = side === 'home' ? depth : 105 - depth;
    const y = 4 + (s.x / 100) * 60;
    if (i === 0) return { x: clamp(x + shift * 0.12, 1, 104), y: clamp(34 + (ball.y - 34) * 0.3, 27, 41) }; // portero
    return { x: clamp(x + shift, 2, 103), y: clamp(y + (ball.y - y) * 0.2, 3, 65) };
  });
  if (celebrate) return pts.map((p, i) => (i === 0 ? p : mix(p, { x: celebrate.x - fwd * (4 + (i % 3) * 2), y: celebrate.y + ((i % 5) - 2) * 2.4 }, 0.75)));
  const near = pts.map((p, i) => ({ i, d: i === 0 ? Infinity : Math.hypot(p.x - ball.x, p.y - ball.y) })).sort((a, b) => a.d - b.d);
  if (attacking) pts[near[0].i] = { x: ball.x - fwd * 1.4, y: ball.y + 0.8 };                 // conduce
  else {
    pts[near[0].i] = mix(pts[near[0].i], { x: ball.x - fwd * 2.2, y: ball.y }, 0.8);           // presiona
    if (near[1]) pts[near[1].i] = mix(pts[near[1].i], { x: ball.x - fwd * 4, y: ball.y }, 0.4); // cubre
  }
  return pts;
}

/** Puestos de un once sobre el campo horizontal; el bloque se desplaza con el balón. */
export function shapeOnPitch(formation: Formation, side: Side, ballX: number, men: number): Spot[] {
  const shift = (ballX - 52.5) * 0.35;
  return FORMATIONS[formation].slice(0, men).map((s, i) => {
    const depth = 3 + s.y * 0.56;
    const x = side === 'home' ? depth : 105 - depth;
    return { x: clamp(x + (i === 0 ? shift * 0.15 : shift), 2, 103), y: 4 + (s.x / 100) * 60 };
  });
}

/** Líneas y franjas de un campo; los hijos se dibujan encima en las mismas coordenadas. */
export function Pitch({ night, className, children, label }: { night?: boolean; className?: string; children?: ReactNode; label?: string }) {
  const [g1, g2] = night ? ['#1d5c36', '#1a5331'] : ['#2f7c48', '#2a7041'];
  const line = 'rgba(244,240,228,0.82)';
  const L = { fill: 'none', stroke: line, strokeWidth: 0.55 } as const;
  return (
    <svg className={`pitch-svg ${className ?? ''}`} viewBox="-3 -3 111 74" shapeRendering="crispEdges" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <rect x="-3" y="-3" width="111" height="74" fill={g2} />
      {Array.from({ length: 10 }, (_, i) => <rect key={i} x={i * 10.5} y="0" width="10.5" height="68" fill={i % 2 ? g2 : g1} />)}
      <rect x="0" y="0" width="105" height="68" {...L} />
      <line x1="52.5" y1="0" x2="52.5" y2="68" {...L} />
      <circle cx="52.5" cy="34" r="9.15" {...L} shapeRendering="auto" />
      <rect x="52" y="33.5" width="1" height="1" fill={line} />
      {[0, 1].map((s) => {
        const x = (v: number) => (s ? 105 - v : v);
        return (
          <g key={s}>
            <rect x={s ? 105 - 16.5 : 0} y="13.84" width="16.5" height="40.32" {...L} />
            <rect x={s ? 105 - 5.5 : 0} y="24.84" width="5.5" height="18.32" {...L} />
            <rect x={x(11) - 0.5} y="33.5" width="1" height="1" fill={line} />
            <rect x={s ? 105 : -2} y="30.34" width="2" height="7.32" fill="rgba(244,240,228,0.25)" stroke={line} strokeWidth="0.45" className={`goal goal-${s ? 'away' : 'home'}`} />
          </g>
        );
      })}
      {children}
    </svg>
  );
}

// ——— Cromo coleccionable ———
export function Cromo({ p, club, role, className, note }: { p: Player; club: ClubIdentity; role?: string; className?: string; note?: ReactNode }) {
  const apps = p.season.apps;
  return (
    <figure className={`cromo ${className ?? ''}`} style={{ ['--ca' as string]: club.colors[0], ['--cb' as string]: club.colors[1] }}>
      <div className="cromo-top">
        <Crest club={club} size={30} />
        <span className="cromo-num">{p.number || "–"}</span>
        <span className="cromo-ovr" title="Media">{p.ovr}</span>
      </div>
      <div className="cromo-art">
        <PlayerFace p={p} club={club} size={128} />
      </div>
      <figcaption>
        <b className="cromo-name">{p.name}</b>
        <span className="cromo-meta">{p.pos} · {p.age} años · {p.nat}{role ? ` · ${role}` : ''}</span>
        <dl className="cromo-stats">
          <div><dt>PJ</dt><dd>{apps}</dd></div>
          <div><dt>Goles</dt><dd>{p.season.goals}</dd></div>
          <div><dt>Nota</dt><dd>{apps ? (p.season.ratingSum / apps).toFixed(1) : '–'}</dd></div>
          <div><dt>Pot.</dt><dd>{p.pot}</dd></div>
        </dl>
        {note}
      </figcaption>
    </figure>
  );
}

