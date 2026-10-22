import type { Approach, BoardTrait, Club, ClubIdentity, Division, Formation, Personality, Player, Position } from './types';
import { clamp, type Rng } from './rng';

export const LEAGUE_NAME = 'Liga Meridional';
export const DIVISION_NAME: Record<Division, string> = { 1: 'Primera', 2: 'Segunda', 3: 'Tercera' };
/** Nombre completo de cada escalón de la pirámide. */
export const DIVISION_TITLE: Record<Division, string> = { 1: 'Primera Meridional', 2: 'Segunda de Plata', 3: 'Tercera Regional' };

export interface Playable {
  tier: 'grande' | 'medio' | 'modesto';
  tagline: string;
  story: string;
  budget: number;
  sponsor: number;   // € por temporada
  tv: number;        // € por temporada
  gate: number;      // € por partido en casa
  bonus: number;     // prima por cumplir objetivo
  objective: number; // posición objetivo
  europe?: boolean;  // empieza la carrera clasificado para la Copa Continental
}

export interface ClubProfile extends ClubIdentity {
  division?: Division; // división de origen (por defecto 1ª)
  blurb?: string;      // su historia en dos líneas (los jugables la traen en playable.story)
  base: number;
  formation: Formation;
  playable?: Playable;
}

export const CLUBS: ClubProfile[] = [
  {
    id: 'montalban', name: 'Real Montalbán CF', short: 'RMC', city: 'Montalbán', stadium: 'Estadio del Alcázar', founded: 1902,
    colors: ['#7d1424', '#e3c169'], pattern: 'halves', base: 74, formation: '4-3-3',
    playable: {
      tier: 'grande', tagline: 'El gigante dormido',
      story: 'Catorce ligas en las vitrinas y una década sin levantar ninguna. El Alcázar exige títulos y la junta ha abierto el talonario. Aquí no basta con competir: hay que ganar.',
      budget: 38_000_000, sponsor: 7_500_000, tv: 10_000_000, gate: 720_000, bonus: 6_000_000, objective: 1, europe: true,
    },
  },
  {
    id: 'puertoclaro', name: 'Unión Marítima Puertoclaro', short: 'UMP', city: 'Puertoclaro', stadium: 'La Dársena', founded: 1921,
    colors: ['#123c69', '#eef0e6'], pattern: 'stripes', base: 69, formation: '4-2-3-1',
    playable: {
      tier: 'medio', tagline: 'La cantera del puerto',
      story: 'Club obrero de una ciudad portuaria, famoso por su academia. Vende talento cada verano para sobrevivir, pero la grada de La Dársena sueña con volver a Europa.',
      budget: 15_000_000, sponsor: 3_200_000, tv: 5_400_000, gate: 330_000, bonus: 3_000_000, objective: 4,
    },
  },
  {
    id: 'sierranegra', name: 'CD Sierra Negra', short: 'CSN', city: 'Valdenieve', stadium: 'Campo de La Cumbre', founded: 1948,
    colors: ['#121413', '#2fbf71'], pattern: 'chevron', base: 65, formation: '4-4-2',
    playable: {
      tier: 'modesto', tagline: 'El recién ascendido',
      story: 'Un pueblo de montaña con nieve en las gradas. Recién ascendido tras cuarenta años en el barro regional, con deudas y un vestuario de supervivientes. Cada punto vale oro.',
      budget: 6_500_000, sponsor: 1_100_000, tv: 3_200_000, gate: 110_000, bonus: 1_500_000, objective: 8,
    },
  },
  { id: 'albaran', blurb: 'Puerto, salitre y una cantera de extremos rápidos. Siempre arriba, nunca campeón.', name: 'Racing Albarán', short: 'RAC', city: 'Albarán', stadium: 'El Malecón', founded: 1907, colors: ['#1d6b41', '#f4f4f0'], pattern: 'hoops', base: 73, formation: '4-2-3-1' },
  { id: 'valdeluz', blurb: 'Club de empresa reconvertido en orgullo de barrio. Paga bien y exige más.', name: 'Sporting Valdeluz', short: 'SPV', city: 'Valdeluz', stadium: 'Nuevo Pinar', founded: 1915, colors: ['#e9a600', '#18181a'], pattern: 'stripes', base: 71, formation: '4-3-3' },
  { id: 'brenia', blurb: 'Ciudad minera y equipo de trinchera: defiende como nadie y vive del contragolpe.', name: 'Atlético Brenia', short: 'ATB', city: 'Brenia', stadium: 'Los Arcos', founded: 1926, colors: ['#c4132f', '#f6f6f6'], pattern: 'stripes', base: 69, formation: '4-4-2' },
  { id: 'olmedo', blurb: 'Su afición llena San Ginés aunque pierda. Juega bonito y sufre en defensa.', name: 'Deportivo Olmedo', short: 'DOL', city: 'Olmedo', stadium: 'San Ginés', founded: 1931, colors: ['#5a2a88', '#f2f2f2'], pattern: 'sash', base: 67, formation: '3-5-2' },
  { id: 'oriana', blurb: 'Historia, ribera y deudas antiguas. La grada sueña con volver a Europa.', name: 'Real Oriana', short: 'ROR', city: 'Oriana', stadium: 'La Ribera', founded: 1911, colors: ['#f1f1ee', '#1d4e89'], pattern: 'cross', base: 66, formation: '4-2-3-1' },
  { id: 'fuenteroja', blurb: 'Recién llegado a la élite, se agarra a la categoría con cinco defensas.', name: 'CD Fuenteroja', short: 'CFR', city: 'Fuenteroja', stadium: 'El Manantial', founded: 1952, colors: ['#a3201f', '#f1dfb8'], pattern: 'quarters', base: 63, formation: '5-3-2' },
  { id: 'calatrava', blurb: 'Un castillo en el escudo y un presupuesto de Segunda. Cada punto es una gesta.', name: 'Inter Calatrava', short: 'ICA', city: 'Calatrava', stadium: 'Campo del Castillo', founded: 1960, colors: ['#0c3c57', '#ffa62b'], pattern: 'sash', base: 61, formation: '4-4-2' },
  // ——— Segunda División ———
  {
    id: 'salinas', division: 2, name: 'Atlético Salinas', short: 'ATS', city: 'Salinas del Cabo', stadium: 'El Salitral', founded: 1929,
    colors: ['#e05a1c', '#1b2a4a'], pattern: 'stripes', base: 66, formation: '4-3-3',
    playable: {
      tier: 'modesto', tagline: 'Operación Ascenso',
      story: 'Doce años en Segunda y una afición que no se rinde. La junta quiere volver a Primera ya, con poco dinero y mucho orgullo.',
      budget: 5_000_000, sponsor: 1_000_000, tv: 1_800_000, gate: 80_000, bonus: 1_500_000, objective: 2,
    },
  },
  { id: 'alcores', blurb: 'Club de vega y regadío. Cuatro ascensos fallidos en la última jornada.', division: 2, name: 'Club Alcores', short: 'ALC', city: 'Los Alcores', stadium: 'La Vega', founded: 1944, colors: ['#2a7ab0', '#ffffff'], pattern: 'halves', base: 66, formation: '4-4-2' },
  { id: 'mirabel', blurb: 'Olivares, peñas y un estadio pequeño que aprieta como uno grande.', division: 2, name: 'SD Mirabel', short: 'SDM', city: 'Mirabel', stadium: 'El Olivar', founded: 1957, colors: ['#3d5a1e', '#e8d9a0'], pattern: 'hoops', base: 65, formation: '4-3-3' },
  { id: 'tormes', blurb: 'El club del puente: viejo rival de todos y amigo de nadie.', division: 2, name: 'UD Riberas del Tormes', short: 'URT', city: 'Riberas', stadium: 'El Puente', founded: 1939, colors: ['#e2e2e2', '#8a1538'], pattern: 'sash', base: 66, formation: '4-2-3-1' },
  { id: 'vegarrubia', blurb: 'El aspirante eterno de Segunda. La junta ya no acepta excusas.', division: 2, name: 'Real Vegarrubia', short: 'RVG', city: 'Vegarrubia', stadium: 'Los Sauces', founded: 1934, colors: ['#2d6a4f', '#f4e9c8'], pattern: 'hoops', base: 67, formation: '4-4-2' },
  { id: 'puebla', blurb: 'Fútbol de playa y de ataque. Marca mucho y encaja todavía más.', division: 2, name: 'CD Puebla de Arenas', short: 'CPA', city: 'Puebla de Arenas', stadium: 'El Arenal', founded: 1950, colors: ['#c9a227', '#2b2b2b'], pattern: 'stripes', base: 63, formation: '4-3-3' },
  { id: 'altamar', blurb: 'El faro, la niebla y un equipo que juega a la contra como pocos.', division: 2, name: 'UD Altamar', short: 'UDA', city: 'Altamar', stadium: 'Faro Viejo', founded: 1947, colors: ['#1f6f8b', '#ffffff'], pattern: 'sash', base: 64, formation: '4-2-3-1' },
  { id: 'cardenal', blurb: 'Club de seminaristas fundado en 1926. Austero, ordenado y defensivo.', division: 2, name: 'Deportivo Cardenal', short: 'DCA', city: 'Cardenal', stadium: 'San Rufo', founded: 1926, colors: ['#8c1c13', '#e9d8a6'], pattern: 'chevron', base: 62, formation: '5-3-2' },
  { id: 'valdeforja', blurb: 'La fragua del valle: poco dinero, mucho carácter y una cantera humilde.', division: 2, name: 'SD Valdeforja', short: 'SDV', city: 'Valdeforja', stadium: 'La Fragua', founded: 1962, colors: ['#3a3a3a', '#e85d04'], pattern: 'quarters', base: 61, formation: '4-4-2' },
  { id: 'robledal', blurb: 'Bosque, cantera y un presidente que no despide a nadie a mitad de curso.', division: 2, name: 'CF Robledal', short: 'RBL', city: 'Robledal', stadium: 'El Robledal', founded: 1955, colors: ['#4f772d', '#f2e8cf'], pattern: 'cross', base: 65, formation: '4-3-3' },
  // ——— Tercera Regional («El Barro») ———
  { id: 'alameda', blurb: 'Campo de tierra recién encespedado y un pueblo entero en la grada.', division: 3, name: 'CD Alameda del Río', short: 'ALR', city: 'Alameda del Río', stadium: 'Campo de Los Álamos', founded: 1958, colors: ['#2e7d32', '#f5f5f5'], pattern: 'hoops', base: 58, formation: '4-4-2' },
  { id: 'pedregal', blurb: 'Cinco defensas, mucho barro y ni un balón regalado.', division: 3, name: 'UD Pedregal', short: 'UDP', city: 'Pedregal', stadium: 'El Pedregal', founded: 1966, colors: ['#6d4c41', '#ffd54f'], pattern: 'stripes', base: 55, formation: '5-3-2' },
  { id: 'marisma', blurb: 'Equipo de pescadores y estudiantes. Corre más que nadie en Tercera.', division: 3, name: 'Atlético Marisma', short: 'AMR', city: 'Las Marismas', stadium: 'El Estero', founded: 1949, colors: ['#00838f', '#fff8e1'], pattern: 'sash', base: 57, formation: '4-3-3' },
  { id: 'minera', blurb: 'Fundado por mineros en 1921. Viejo, orgulloso y con ganas de volver arriba.', division: 3, name: 'Racing Minero', short: 'RMN', city: 'Hierroalto', stadium: 'La Bocamina', founded: 1921, colors: ['#37474f', '#ff7043'], pattern: 'halves', base: 59, formation: '4-4-2' },
  { id: 'olivares', blurb: 'El más modesto de la categoría: entrena dos días por semana.', division: 3, name: 'Olivares CF', short: 'OCF', city: 'Los Olivares', stadium: 'El Molino', founded: 1953, colors: ['#827717', '#fafafa'], pattern: 'plain', base: 54, formation: '4-4-2' },
  { id: 'puertoviejo', blurb: 'La lonja, el mar y el favorito de Tercera para subir este año.', division: 3, name: 'Puertoviejo Balompié', short: 'PVB', city: 'Puertoviejo', stadium: 'La Lonja', founded: 1931, colors: ['#1565c0', '#ffeb3b'], pattern: 'stripes', base: 60, formation: '4-2-3-1' },
  { id: 'castrillo', blurb: 'Un torreón medieval y un equipo de veteranos que no se rinde.', division: 3, name: 'SD Castrillo', short: 'SDC', city: 'Castrillo de la Sierra', stadium: 'El Torreón', founded: 1972, colors: ['#4a148c', '#e0e0e0'], pattern: 'chevron', base: 53, formation: '5-3-2' },
  { id: 'villafria', blurb: 'Frío, niebla y un campo pequeño donde nadie gana fácil.', division: 3, name: 'CD Villafría', short: 'CDV', city: 'Villafría', stadium: 'La Escarcha', founded: 1961, colors: ['#90caf9', '#0d47a1'], pattern: 'quarters', base: 56, formation: '4-3-3' },
  { id: 'arenales', blurb: 'Club de verano y turistas: llena el estadio en agosto y lo vacía en febrero.', division: 3, name: 'UD Arenales', short: 'UDR', city: 'Arenales del Sol', stadium: 'Las Dunas', founded: 1977, colors: ['#ffb300', '#3e2723'], pattern: 'cross', base: 55, formation: '4-4-2' },
  { id: 'riosur', blurb: 'El embarcadero de Riosur ve pasar a sus promesas camino de Segunda.', division: 3, name: 'CD Riosur', short: 'CDR', city: 'Riosur', stadium: 'El Embarcadero', founded: 1945, colors: ['#c62828', '#263238'], pattern: 'hoops', base: 57, formation: '4-2-3-1' },
];

/** Planteamiento habitual de cada club cuando lo dirige la IA (se muestra en la previa). */
export const STYLE: Record<string, Approach> = {
  albaran: 'ofensivo', valdeluz: 'equilibrado', brenia: 'contragolpe', olmedo: 'equilibrado', oriana: 'ofensivo',
  fuenteroja: 'defensivo', calatrava: 'contragolpe', alcores: 'defensivo', mirabel: 'ofensivo', tormes: 'equilibrado',
  vegarrubia: 'equilibrado', puebla: 'ofensivo', altamar: 'contragolpe', cardenal: 'defensivo', valdeforja: 'equilibrado', robledal: 'ofensivo',
  alameda: 'equilibrado', pedregal: 'defensivo', marisma: 'contragolpe', minera: 'equilibrado', olivares: 'defensivo', puertoviejo: 'ofensivo',
  castrillo: 'defensivo', villafria: 'equilibrado', arenales: 'ofensivo', riosur: 'contragolpe',
};
/** Rasgos de estadio: ventaja de local distinta de la normal (1.1). */
export const HOME_ADV: Record<string, number> = { sierranegra: 1.2, montalban: 1.13 };
export const INITIAL_LEAGUE = ['montalban', 'puertoclaro', 'sierranegra', 'albaran', 'valdeluz', 'brenia', 'olmedo', 'oriana', 'fuenteroja', 'calatrava'];
export const SECOND_DIVISION = CLUBS.filter((c) => c.division === 2).map((c) => c.id);
export const THIRD_DIVISION = CLUBS.filter((c) => c.division === 3).map((c) => c.id);
export const profile = (id: string) => CLUBS.find((c) => c.id === id)!;
export const divisionOf = (id: string): Division => profile(id).division ?? 1;
export const tierClubs = (d: Division) => CLUBS.filter((c) => (c.division ?? 1) === d).map((c) => c.id);

/** Rasgo de la junta: los clásicos lo tienen fijado; el resto sale de su identidad. */
const BOARD_TRAITS: Record<string, BoardTrait> = { montalban: 'impaciente', puertoclaro: 'vendedor', sierranegra: 'paciente', salinas: 'impaciente' };
const TRAIT_POOL: BoardTrait[] = ['impaciente', 'paciente', 'vendedor', 'canterano'];
export function boardTrait(id: string): BoardTrait {
  if (BOARD_TRAITS[id]) return BOARD_TRAITS[id];
  let h = 7;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TRAIT_POOL[h % TRAIT_POOL.length];
}
export const BOARD_TRAIT_LABEL: Record<BoardTrait, string> = { impaciente: 'Junta impaciente', paciente: 'Junta paciente', vendedor: 'Junta vendedora', canterano: 'Junta canterana' };

/** Objetivo con el que arranca un club en su división, según su nivel entre los de su escalón. */
export function startObjective(id: string): number {
  const d = divisionOf(id);
  const rank = CLUBS.filter((c) => (c.division ?? 1) === d).sort((a, b) => b.base - a.base).findIndex((c) => c.id === id) + 1;
  if (d === 1) return rank === 1 ? 1 : rank <= 3 ? 3 : rank <= 4 ? 4 : rank <= 6 ? 6 : 8;
  return rank === 1 ? 1 : rank <= 2 ? 2 : rank <= 4 ? 4 : rank <= 6 ? 6 : 8;
}

/**
 * Finanzas de cualquier club (para poder dirigirlo). Los cuatro clásicos tienen las suyas calibradas;
 * el resto se calcula a partir de la masa salarial que se espera de su nivel, para que los números cuadren.
 */
export function clubFinances(id: string): Playable {
  const p = profile(id);
  if (p.playable) return p.playable;
  const d = divisionOf(id);
  const wages = 22 * baseWage(p.base, 26);
  const budget = roundMoney(wages * ({ 1: 1.3, 2: 0.9, 3: 0.75 } as const)[d]);
  return {
    tier: p.base >= 72 ? 'grande' : p.base >= 66 ? 'medio' : 'modesto',
    tagline: DIVISION_TITLE[d],
    story: p.blurb ?? '',
    budget,
    sponsor: roundMoney(wages * 0.3),
    tv: roundMoney(wages * 0.55),
    gate: roundMoney(wages * 0.025),
    bonus: roundMoney(wages * 0.2),
    objective: startObjective(id),
  };
}

/** Nivel del estadio de cada club: 3 en Primera, 2 en Segunda, 1 en Tercera (con alguna excepción histórica). */
const STADIUM_LEVEL: Record<string, 1 | 2 | 3> = { sierranegra: 1, puertoclaro: 2 };
export const stadiumLevelFor = (id: string, d: Division): 1 | 2 | 3 => STADIUM_LEVEL[id] ?? (d === 1 ? 3 : d === 2 ? 2 : 1);

/**
 * Reto extremo: uno de los dos clubes de menor nivel de Tercera, donde acabar en los dos últimos puestos cuesta el banquillo.
 * Se calcula con los clubes que se pasen (los perfiles al empezar; los de la partida en el paro).
 */
export function extremeChallenge(clubs: { id: string; base: number; division?: Division }[], id: string): boolean {
  const tercera = clubs.filter((x) => (x.division ?? 1) === 3).sort((a, b) => a.base - b.base || a.id.localeCompare(b.id));
  return tercera.slice(0, 2).some((x) => x.id === id);
}

/** Tres ofertas de banquillo sorteadas de una división: fijas para una misma semilla. */
export function draftOffers(seed: number, d: Division, n = 3): string[] {
  let s = (seed ^ (d * 0x9e3779b1)) >>> 0;
  const ids = tierClubs(d);
  for (let i = ids.length - 1; i > 0; i--) {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
    const j = s % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, n);
}

/** Gigantes y aspirantes del continente: los rivales de la Copa Continental. */
export interface GuestProfile extends ClubIdentity { base: number; formation: Formation; style: Approach; nat: string }
export const EURO_CLUBS: GuestProfile[] = [
  { id: 'eu-rheinwald', name: 'Rheinwald 04', short: 'RW4', city: 'Rheinwald', stadium: 'Waldarena', founded: 1904, colors: ['#e30613', '#111111'], pattern: 'hoops', base: 84, formation: '4-2-3-1', style: 'ofensivo', nat: 'GER' },
  { id: 'eu-kingsbridge', name: 'Kingsbridge United', short: 'KBU', city: 'Kingsbridge', stadium: 'Riverside Park', founded: 1878, colors: ['#c8102e', '#ffffff'], pattern: 'halves', base: 82, formation: '4-3-3', style: 'ofensivo', nat: 'ENG' },
  { id: 'eu-brezza', name: 'Calcio Brezza', short: 'CBZ', city: 'Brezza', stadium: 'Stadio del Vento', founded: 1899, colors: ['#002f6c', '#111111'], pattern: 'stripes', base: 81, formation: '3-5-2', style: 'equilibrado', nat: 'ITA' },
  { id: 'eu-riviere', name: 'Olympique Rivière', short: 'OLR', city: 'Rivière', stadium: 'Parc de la Rive', founded: 1897, colors: ['#ffffff', '#1d3c78'], pattern: 'sash', base: 80, formation: '4-2-3-1', style: 'ofensivo', nat: 'FRA' },
  { id: 'eu-montclair', name: 'AS Montclair', short: 'ASM', city: 'Montclair', stadium: 'Stade des Pins', founded: 1919, colors: ['#7a1f5c', '#f0e68c'], pattern: 'quarters', base: 78, formation: '4-3-3', style: 'contragolpe', nat: 'FRA' },
  { id: 'eu-lagos', name: 'Sporting Lagos', short: 'SPL', city: 'Lagos', stadium: 'Estádio do Farol', founded: 1906, colors: ['#00843d', '#ffffff'], pattern: 'hoops', base: 77, formation: '4-3-3', style: 'equilibrado', nat: 'POR' },
  { id: 'eu-nordhavn', name: 'FC Nordhavn', short: 'FCN', city: 'Nordhavn', stadium: 'Havneparken', founded: 1912, colors: ['#0b4f9c', '#f5f5f5'], pattern: 'plain', base: 76, formation: '4-4-2', style: 'defensivo', nat: 'DEN' },
  { id: 'eu-lovran', name: 'Hajduk Lovran', short: 'HJL', city: 'Lovran', stadium: 'Stadion Uvala', founded: 1911, colors: ['#ffffff', '#1e3a8a'], pattern: 'cross', base: 76, formation: '4-2-3-1', style: 'contragolpe', nat: 'CRO' },
];

export const FOREIGN_CLUBS = [
  'Kingsbridge United (ING)', 'Olympique Rivière (FRA)', 'Calcio Brezza (ITA)', 'FC Nordhavn (DIN)',
  'Estrela do Sul (BRA)', 'Dinamo Varna (BUL)', 'Atlético Pampas (ARG)', 'Sporting Lagos (POR)',
  'Hajduk Lovran (CRO)', 'Deportivo Andino (COL)', 'AS Montclair (FRA)', 'Vitória Atlântica (POR)',
];
export const GIANT_CLUBS = ['Kingsbridge United (ING)', 'Calcio Brezza (ITA)', 'Olympique Rivière (FRA)', 'Rheinwald 04 (ALE)'];

export const DIFFICULTY = {
  facil: { label: 'Fácil', budget: 1.35, ai: -2, sackAt: 8, desc: 'Más dinero, rivales más blandos y una junta paciente.' },
  normal: { label: 'Normal', budget: 1, ai: 0, sackAt: 15, desc: 'La experiencia equilibrada. Cada decisión cuenta.' },
  dificil: { label: 'Difícil', budget: 0.7, ai: 2, sackAt: 25, desc: 'Presupuesto recortado, rivales afilados y cero paciencia.' },
} as const;

// ——— Nombres ficticios por nacionalidad ———
const NAMES: Record<string, [string[], string[]]> = {
  ESP: [
    ['Álvaro', 'Iker', 'Marcos', 'Rubén', 'Sergio', 'Pablo', 'Diego', 'Javi', 'Hugo', 'Adrián', 'Raúl', 'Unai', 'Dani', 'Mario', 'Óscar', 'Nacho', 'Gonzalo', 'Aitor', 'Borja', 'Iván', 'Carlos', 'Jorge', 'Mikel', 'Asier', 'Eloy', 'Samu'],
    ['Salvatierra', 'Montero', 'Castaño', 'Rivas', 'Ortega', 'Lozano', 'Cuesta', 'Arrieta', 'Varela', 'Soler', 'Medina', 'Prieto', 'Echeverría', 'Garrido', 'Olmos', 'Bermúdez', 'Ferrer', 'Quintana', 'Aranda', 'Beltrán', 'Cordero', 'Galán', 'Iturbe', 'Luengo', 'Nieto', 'Pastor', 'Robledo', 'Toledo', 'Urquiza', 'Velasco', 'Zamora', 'Escudero'],
  ],
  ARG: [['Facundo', 'Thiago', 'Nahuel', 'Matías', 'Franco', 'Joaquín', 'Agustín', 'Valentín', 'Tomás', 'Bruno'], ['Quiroga', 'Ledesma', 'Ferreyra', 'Arévalo', 'Sosa', 'Villalba', 'Ponce', 'Benítez', 'Coronel', 'Aguirre']],
  BRA: [['Caio', 'Rafael', 'Lucas', 'Matheus', 'Gabriel', 'Igor', 'Wesley', 'Renan', 'Danilo', 'Vitor'], ['Batista', 'Moraes', 'Teixeira', 'Cardoso', 'Nascimento', 'Rocha', 'Barbosa', 'Pimenta', 'Siqueira', 'Lacerda']],
  FRA: [['Théo', 'Mathis', 'Bastien', 'Yanis', 'Enzo', 'Rayan', 'Florian', 'Maxence', 'Quentin'], ['Lefèvre', 'Moreau', 'Girard', 'Fontaine', 'Rousseau', 'Blanchard', 'Marchand', 'Duval', 'Perrin', 'Lemaire']],
  POR: [['Tiago', 'Rúben', 'Diogo', 'Gonçalo', 'Nuno', 'Vasco', 'Rodrigo', 'Afonso'], ['Fonseca', 'Carvalho', 'Magalhães', 'Pires', 'Antunes', 'Correia', 'Tavares', 'Loureiro']],
  URU: [['Federico', 'Rodrigo', 'Nicolás', 'Maximiliano', 'Sebastián', 'Gastón'], ['Olivera', 'Píriz', 'Barreiro', 'Techera', 'Laborda', 'Arismendi']],
  COL: [['Jhon', 'Yerson', 'Duván', 'Wílmar', 'Andrés', 'Brayan', 'Jefferson'], ['Mosquera', 'Palacios', 'Rentería', 'Cuero', 'Caicedo', 'Murillo', 'Arboleda']],
  NGA: [['Chidi', 'Emeka', 'Tobi', 'Ifeanyi', 'Samuel', 'Kelechi'], ['Okafor', 'Adeyemi', 'Nwosu', 'Eze', 'Obi', 'Balogun']],
  SEN: [['Moussa', 'Ibrahima', 'Cheikh', 'Pape', 'Abdou', 'Mamadou'], ['Diallo', 'Ndiaye', 'Sarr', 'Faye', 'Diop', 'Cissé']],
  NED: [['Daan', 'Jesse', 'Milan', 'Bram', 'Thijs', 'Luuk'], ['de Vries', 'Bakker', 'Visser', 'van Leeuwen', 'Mulder', 'de Graaf']],
  ITA: [['Lorenzo', 'Matteo', 'Riccardo', 'Andrea', 'Davide', 'Simone'], ['Bianchi', 'Galli', 'Ferraro', 'Conti', 'Marino', 'Greco']],
  MAR: [['Youssef', 'Hamza', 'Ilias', 'Bilal', 'Zakaria', 'Anas'], ['El Idrissi', 'Benali', 'Amrani', 'Tazi', 'Ouahbi', 'Bennani']],
  CRO: [['Ivan', 'Marko', 'Ante', 'Josip', 'Duje', 'Mateo'], ['Babić', 'Kovač', 'Horvat', 'Perić', 'Vuković', 'Barić']],
  MEX: [['Santiago', 'Emiliano', 'Alejandro', 'Uriel', 'Jesús'], ['Zárate', 'Galindo', 'Treviño', 'Esquivel', 'Arellano']],
  // Solo para los rivales de la Copa Continental
  ENG: [['Jack', 'Harry', 'Oliver', 'George', 'Callum', 'Mason', 'Reece', 'Jordan'], ['Whitmore', 'Ashford', 'Pembroke', 'Hale', 'Thornton', 'Blake', 'Fenwick', 'Carver']],
  GER: [['Lukas', 'Jonas', 'Finn', 'Leon', 'Niklas', 'Felix', 'Timo', 'Moritz'], ['Hartmann', 'Brenner', 'Kessler', 'Vogt', 'Lindner', 'Albrecht', 'Wendt', 'Roth']],
  DEN: [['Mads', 'Rasmus', 'Kasper', 'Mikkel', 'Emil', 'Viktor'], ['Kjær', 'Lindgaard', 'Holm', 'Brandt', 'Vestergaard', 'Juhl']],
};

export const FLAGS: Record<string, [string, string]> = {
  ESP: ['#c60b1e', '#ffc400'], ARG: ['#74acdf', '#ffffff'], BRA: ['#009c3b', '#ffdf00'], FRA: ['#0055a4', '#ef4135'],
  POR: ['#046a38', '#da291c'], URU: ['#0038a8', '#ffffff'], COL: ['#fcd116', '#003893'], NGA: ['#008751', '#ffffff'],
  SEN: ['#00853f', '#fdef42'], NED: ['#ae1c28', '#21468b'], ITA: ['#009246', '#ce2b37'], MAR: ['#c1272d', '#006233'],
  CRO: ['#ff0000', '#171796'], MEX: ['#006847', '#ce1126'],
  ENG: ['#ffffff', '#c8102e'], GER: ['#1a1a1a', '#dd0000'], DEN: ['#c8102e', '#ffffff'],
};

const NAT_WEIGHTS: [string, number][] = [
  ['ESP', 46], ['ARG', 6], ['BRA', 6], ['FRA', 5], ['POR', 5], ['URU', 4], ['COL', 4], ['NGA', 3],
  ['SEN', 3], ['NED', 3], ['ITA', 3], ['MAR', 4], ['CRO', 3], ['MEX', 3],
];

export const PERSONALITIES: Record<Personality, { label: string; desc: string }> = {
  lider: { label: 'Líder', desc: 'Líder natural: si es titular, una derrota le baja menos la moral al vestuario.' },
  profesional: { label: 'Profesional', desc: 'Profesional ejemplar: se desgasta menos en cada partido y se recupera antes que nadie.' },
  ambicioso: { label: 'Ambicioso', desc: 'Quiere títulos y minutos: el banquillo le pesa mucho, escucha ofertas y pide más al renovar.' },
  temperamental: { label: 'Temperamental', desc: 'Juega al límite: ve muchas más tarjetas que sus compañeros.' },
  leal: { label: 'Leal', desc: 'Leal al escudo: nunca pide salir, su moral no se hunde del todo y renueva sin apretar.' },
  irregular: { label: 'Irregular', desc: 'Talento intermitente: sus notas oscilan mucho más que las del resto.' },
  tranquilo: { label: 'Tranquilo', desc: 'La suplencia no le altera y sus notas apenas dan sobresaltos.' },
  showman: { label: 'Showman', desc: 'Le encantan los focos: rinde más ante su público y en las noches de copa.' },
};

export const POSITION_LABEL: Record<Position, string> = {
  POR: 'Portero', DFC: 'Central', LAT: 'Lateral', MCD: 'Pivote', MC: 'Interior', MCO: 'Mediapunta', EXT: 'Extremo', DC: 'Delantero',
};

let idCounter = 0;
export const uid = (rng: Rng, prefix: string) => `${prefix}${rng.int(0, 46655).toString(36)}${(idCounter++).toString(36)}${rng.int(0, 1295).toString(36)}`;

// ——— Economía de jugadores ———
export function playerValue(p: Pick<Player, 'ovr' | 'pot' | 'age' | 'contract'>): number {
  let v = 600_000 * Math.exp(0.168 * (p.ovr - 60));
  if (p.age <= 21) v *= 1 + Math.max(0, p.pot - p.ovr) * 0.07;
  else if (p.age <= 27) v *= 1.1 + Math.max(0, p.pot - p.ovr) * 0.03;
  else if (p.age <= 30) v *= 0.9;
  else if (p.age <= 32) v *= 0.6;
  else v *= 0.35;
  if (p.contract <= 1) v *= 0.75;
  return roundMoney(Math.max(50_000, v));
}

export function baseWage(ovr: number, age: number): number {
  const w = 150_000 * Math.pow(2, (ovr - 60) / 5) * (age <= 20 ? 0.55 : 1);
  return roundMoney(Math.max(40_000, w));
}

export function roundMoney(v: number): number {
  if (v >= 10_000_000) return Math.round(v / 500_000) * 500_000;
  if (v >= 1_000_000) return Math.round(v / 50_000) * 50_000;
  return Math.round(v / 5_000) * 5_000;
}

// ——— Generación de jugadores ———
// [posición, desviación sobre el nivel del club, edad min, edad max, margen de potencial]
const TEMPLATE: [Position, number, number, number, number][] = [
  ['POR', 1, 26, 31, 2], ['POR', -6, 29, 34, 0], ['POR', -14, 18, 20, 14],
  ['DFC', 2, 25, 30, 2], ['DFC', 0, 27, 32, 0], ['DFC', -3, 22, 26, 4], ['DFC', -11, 18, 20, 13],
  ['LAT', 1, 24, 29, 3], ['LAT', -1, 26, 31, 0], ['LAT', -6, 20, 23, 7],
  ['MCD', 0, 31, 33, 0], ['MCD', -4, 23, 27, 3],
  ['MC', 2, 24, 28, 3], ['MC', 0, 27, 31, 0], ['MC', -8, 17, 19, 15],
  ['MCO', 4, 25, 29, 2],
  ['EXT', 3, 22, 26, 5], ['EXT', 0, 27, 31, 0], ['EXT', -9, 17, 19, 16],
  ['DC', 6, 26, 30, 1], ['DC', -2, 31, 34, 0], ['DC', -7, 19, 22, 10],
];

const GENERIC_PERS: Personality[] = ['profesional', 'profesional', 'tranquilo', 'tranquilo', 'ambicioso', 'temperamental', 'leal', 'irregular', 'showman'];

export function randomName(rng: Rng, nat: string): string {
  const [first, last] = NAMES[nat] ?? NAMES.ESP;
  return `${rng.pick(first)} ${rng.pick(last)}`;
}

export function randomNat(rng: Rng, spanishBias = 1): string {
  return rng.weighted(NAT_WEIGHTS, ([n, w]) => (n === 'ESP' ? w * spanishBias : w))[0];
}

export const emptySeason = () => ({ apps: 0, goals: 0, assists: 0, ratingSum: 0, cleanSheets: 0, yellow: 0, red: 0, motm: 0 });

export function makePlayer(rng: Rng, o: { pos: Position; ovr: number; age: number; pot: number; personality?: Personality; academy?: boolean; nat?: string }): Player {
  const nat = o.nat ?? randomNat(rng);
  const ovr = clamp(Math.round(o.ovr), 40, 92);
  const pot = clamp(Math.max(ovr, Math.round(o.pot)), ovr, 94);
  return {
    id: uid(rng, 'p'),
    name: randomName(rng, nat),
    age: o.age,
    nat,
    pos: o.pos,
    ovr,
    pot,
    wage: roundMoney(baseWage(ovr, o.age) * rng.float(0.85, 1.15)),
    contract: o.age <= 21 ? rng.int(2, 4) : rng.int(1, 4),
    morale: rng.int(58, 78),
    form: 6.5,
    fitness: 100,
    personality: o.personality ?? rng.pick(GENERIC_PERS),
    number: 0,
    academy: o.academy ?? false,
    season: emptySeason(),
    startOvr: ovr,
  };
}

export function generateSquad(rng: Rng, base: number, academyBias = 0.25): Player[] {
  const squad = TEMPLATE.map(([pos, off, aMin, aMax, potM], i) => {
    const age = rng.int(aMin, aMax);
    const ovr = base + off + rng.int(-2, 2);
    const young = age <= 23;
    const pot = young ? ovr + potM + rng.int(-3, 4) : age >= 29 ? ovr : ovr + rng.int(0, 2);
    let personality: Personality | undefined;
    if (i === 10) personality = 'lider';
    else if (i === 15 || i === 19) personality = rng.pick(['ambicioso', 'showman', 'profesional'] as Personality[]);
    else if (age <= 19) personality = rng.pick(['ambicioso', 'tranquilo', 'profesional', 'irregular'] as Personality[]);
    return makePlayer(rng, { pos, ovr, age, pot, personality, academy: age <= 21 && rng.chance(0.5 + academyBias), nat: age <= 20 && rng.chance(0.6) ? 'ESP' : undefined });
  });
  assignNumbers(squad);
  return squad;
}

const PREFERRED_NUMBERS: Record<Position, number[]> = {
  POR: [1, 13, 25], DFC: [4, 5, 3, 15, 24], LAT: [2, 3, 12, 22], MCD: [6, 16], MC: [8, 14, 18],
  MCO: [10, 20], EXT: [7, 11, 17, 19], DC: [9, 21, 23],
};

export function assignNumbers(squad: Player[]) {
  const used = new Set(squad.filter((p) => p.number).map((p) => p.number));
  for (const p of [...squad].sort((a, b) => b.ovr - a.ovr)) {
    if (p.number) continue;
    const n = PREFERRED_NUMBERS[p.pos].find((x) => !used.has(x)) ?? Array.from({ length: 98 }, (_, i) => i + 26).find((x) => !used.has(x))!;
    p.number = n;
    used.add(n);
  }
}

export function makeClub(rng: Rng, id: string, aiOffset: number): Club {
  const prof = profile(id);
  const base = prof.base + aiOffset;
  const squad = generateSquad(rng, base, id === 'puertoclaro' ? 0.4 : 0.15);
  const captain = squad[10];
  return {
    id: prof.id, name: prof.name, short: prof.short, city: prof.city, stadium: prof.stadium,
    founded: prof.founded, colors: prof.colors, pattern: prof.pattern, division: prof.division ?? 1,
    base, squad, formation: prof.formation, approach: 'equilibrado', style: STYLE[id] ?? 'equilibrado', homeAdv: HOME_ADV[id] ?? 1.1, captainId: captain.id,
  };
}

/** Rival europeo de una temporada: plantilla generada a su nivel, con mayoría de jugadores de su país. */
export function makeGuest(rng: Rng, g: GuestProfile): Club {
  const { base, formation, style, nat, ...id } = g;
  const squad = generateSquad(rng, base, 0.1);
  for (const p of squad) if (rng.chance(0.65)) { p.nat = nat; p.name = randomName(rng, nat); }
  return { ...id, division: 1, base, squad, formation, approach: 'equilibrado', style, homeAdv: 1.1, captainId: squad[10].id };
}
