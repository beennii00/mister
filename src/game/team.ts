import type { Approach, Formation, Player, Position } from './types';

// Slots por formación, con coordenadas (x: 0-100 ancho, y: 0-100 desde la portería propia).
export const FORMATIONS: Record<Formation, { pos: Position; x: number; y: number }[]> = {
  '4-3-3': [
    { pos: 'POR', x: 50, y: 6 },
    { pos: 'LAT', x: 14, y: 28 }, { pos: 'DFC', x: 37, y: 23 }, { pos: 'DFC', x: 63, y: 23 }, { pos: 'LAT', x: 86, y: 28 },
    { pos: 'MCD', x: 50, y: 44 }, { pos: 'MC', x: 30, y: 56 }, { pos: 'MC', x: 70, y: 56 },
    { pos: 'EXT', x: 16, y: 78 }, { pos: 'DC', x: 50, y: 86 }, { pos: 'EXT', x: 84, y: 78 },
  ],
  '4-4-2': [
    { pos: 'POR', x: 50, y: 6 },
    { pos: 'LAT', x: 14, y: 28 }, { pos: 'DFC', x: 37, y: 23 }, { pos: 'DFC', x: 63, y: 23 }, { pos: 'LAT', x: 86, y: 28 },
    { pos: 'EXT', x: 14, y: 58 }, { pos: 'MC', x: 38, y: 52 }, { pos: 'MC', x: 62, y: 52 }, { pos: 'EXT', x: 86, y: 58 },
    { pos: 'DC', x: 38, y: 84 }, { pos: 'DC', x: 62, y: 84 },
  ],
  '4-2-3-1': [
    { pos: 'POR', x: 50, y: 6 },
    { pos: 'LAT', x: 14, y: 28 }, { pos: 'DFC', x: 37, y: 23 }, { pos: 'DFC', x: 63, y: 23 }, { pos: 'LAT', x: 86, y: 28 },
    { pos: 'MCD', x: 37, y: 44 }, { pos: 'MCD', x: 63, y: 44 },
    { pos: 'EXT', x: 16, y: 70 }, { pos: 'MCO', x: 50, y: 66 }, { pos: 'EXT', x: 84, y: 70 },
    { pos: 'DC', x: 50, y: 87 },
  ],
  '3-5-2': [
    { pos: 'POR', x: 50, y: 6 },
    { pos: 'DFC', x: 27, y: 24 }, { pos: 'DFC', x: 50, y: 21 }, { pos: 'DFC', x: 73, y: 24 },
    { pos: 'LAT', x: 10, y: 52 }, { pos: 'MC', x: 34, y: 50 }, { pos: 'MC', x: 66, y: 50 }, { pos: 'LAT', x: 90, y: 52 },
    { pos: 'MCO', x: 50, y: 66 },
    { pos: 'DC', x: 38, y: 85 }, { pos: 'DC', x: 62, y: 85 },
  ],
  '5-3-2': [
    { pos: 'POR', x: 50, y: 6 },
    { pos: 'LAT', x: 10, y: 34 }, { pos: 'DFC', x: 29, y: 23 }, { pos: 'DFC', x: 50, y: 20 }, { pos: 'DFC', x: 71, y: 23 }, { pos: 'LAT', x: 90, y: 34 },
    { pos: 'MCD', x: 50, y: 46 }, { pos: 'MC', x: 30, y: 56 }, { pos: 'MC', x: 70, y: 56 },
    { pos: 'DC', x: 38, y: 84 }, { pos: 'DC', x: 62, y: 84 },
  ],
};

export const FORMATION_DESC: Record<Formation, string> = {
  '4-3-3': 'Control del medio y amplitud con extremos.',
  '4-4-2': 'Clásico y directo: dos puntas y bandas largas.',
  '4-2-3-1': 'Doble pivote sólido y un mediapunta creativo.',
  '3-5-2': 'Superioridad en la medular, carrileros profundos.',
  '5-3-2': 'Bloque bajo con cinco atrás. Difícil de romper.',
};

// own/conceded: ocasiones propias y del rival · fatigue: desgaste extra tras el partido
// fade: cuánto se cae el equipo en el último tramo (se multiplica por el cansancio del once)
export const APPROACHES: Record<Approach, { label: string; desc: string; own: number; conceded: number; fatigue: number; xg: number; poss: number; fade: number }> = {
  defensivo: { label: 'Defensivo', desc: 'Bloque bajo: concedes muy poco y creas poco. Lo sufre si el rival te encierra.', own: 0.8, conceded: 0.74, fatigue: -2, xg: 1, poss: -0.04, fade: 0.03 },
  equilibrado: { label: 'Equilibrado', desc: 'Sin riesgos: ni desgasta ni expone.', own: 1, conceded: 1, fatigue: 0, xg: 1, poss: 0, fade: 0.05 },
  ofensivo: { label: 'Ofensivo', desc: 'Más ocasiones a favor y en contra. Desgasta mucho, se paga en el tramo final y expone al contragolpe.', own: 1.18, conceded: 1.2, fatigue: 6, xg: 1, poss: 0.03, fade: 0.2 },
  contragolpe: { label: 'Contragolpe', desc: 'Ceder el balón y castigar al espacio. Letal contra equipos volcados, estéril contra un bloque bajo.', own: 0.9, conceded: 0.9, fatigue: 2, xg: 1.2, poss: -0.07, fade: 0.08 },
};

/** Cómo rinde cada planteamiento contra el del rival (multiplica las ocasiones propias). */
export const MATCHUP: Partial<Record<Approach, Partial<Record<Approach, number>>>> = {
  contragolpe: { ofensivo: 1.22, defensivo: 0.78 },
  ofensivo: { defensivo: 1.1 },
};
/** Calidad de las ocasiones según el emparejamiento: atacar a un bloque bajo da tiros peores. */
export const MATCHUP_XG: Partial<Record<Approach, Partial<Record<Approach, number>>>> = {
  ofensivo: { defensivo: 0.88 },
  equilibrado: { defensivo: 0.94 },
};

// Contribución de cada posición a ataque / medio / defensa
const W: Record<Position, [number, number, number]> = {
  POR: [0, 0, 0],
  DFC: [0.05, 0.15, 1],
  LAT: [0.25, 0.35, 0.8],
  MCD: [0.1, 0.8, 0.55],
  MC: [0.3, 1, 0.3],
  MCO: [0.7, 0.8, 0.1],
  EXT: [0.9, 0.4, 0.15],
  DC: [1, 0.15, 0.05],
};
export const slotWeights = (pos: Position) => W[pos];

const NEAR: Record<Position, Partial<Record<Position, number>>> = {
  POR: {},
  DFC: { LAT: 5, MCD: 6 },
  LAT: { DFC: 5, EXT: 6, MC: 8 },
  MCD: { MC: 3, DFC: 6, MCO: 8 },
  MC: { MCD: 3, MCO: 3, LAT: 8, EXT: 7 },
  MCO: { MC: 3, EXT: 5, DC: 6, MCD: 8 },
  EXT: { MCO: 5, DC: 5, LAT: 6, MC: 7 },
  DC: { EXT: 5, MCO: 6 },
};

export function posPenalty(player: Position, slot: Position): number {
  if (player === slot) return 0;
  if (player === 'POR' || slot === 'POR') return 35;
  return NEAR[player][slot] ?? 14;
}

export const isAvailable = (p: Player) => !p.out;

export type Fit = 'natural' | 'adaptable' | 'fuera';
/** Idoneidad para un puesto con la penalización real del motor: 0 natural, hasta 8 adaptable, más es fuera de puesto. */
export function positionFit(pos: Position, slot: Position): { fit: Fit; penalty: number } {
  const penalty = posPenalty(pos, slot);
  return { fit: penalty === 0 ? 'natural' : penalty <= 8 ? 'adaptable' : 'fuera', penalty };
}
export const FIT_ORDER: Record<Fit, number> = { natural: 0, adaptable: 1, fuera: 2 };

/** Rendimiento esperado de un jugador en un puesto: media, posición, forma, moral y físico. */
export function effRating(p: Player, slot: Position): number {
  const form = (p.form - 6.5) * 1.2;
  const morale = (p.morale - 60) * 0.05;
  const fatigue = Math.max(0, 92 - p.fitness) * 0.3;
  return p.ovr - posPenalty(p.pos, slot) + form + morale - fatigue;
}

export interface TeamIndex { atk: number; mid: number; def: number; gk: number; overall: number }

const BASE_VOL = { atk: 4.3, mid: 4.3, def: 5.1 };

export function teamIndex(players: (Player | null | undefined)[], formation: Formation): TeamIndex {
  const slots = FORMATIONS[formation];
  let a = 0, aw = 0, m = 0, mw = 0, d = 0, dw = 0, gk = 40, sum = 0;
  slots.forEach((s, i) => {
    const p = players[i];
    const e = p ? effRating(p, s.pos) : 30;
    sum += e;
    if (s.pos === 'POR') { gk = e; return; }
    const [wa, wm, wd] = W[s.pos];
    a += e * wa; aw += wa; m += e * wm; mw += wm; d += e * wd; dw += wd;
  });
  const atk = a / aw + (aw - BASE_VOL.atk) * 2.5;
  const mid = m / mw + (mw - BASE_VOL.mid) * 2.5;
  const def = (d / dw) * 0.8 + gk * 0.2 + (dw - BASE_VOL.def) * 2.5;
  return { atk, mid, def, gk, overall: sum / slots.length };
}

/** Elige el mejor once disponible (voraz por escasez de puesto). */
export function autoLineup(squad: Player[], formation: Formation, keep: (string | null)[] = []): (string | null)[] {
  const slots = FORMATIONS[formation];
  const order = slots.map((s, i) => i).sort((i, j) => rarity(slots[i].pos) - rarity(slots[j].pos));
  const used = new Set<string>();
  const result: (string | null)[] = slots.map((_, i) => {
    const id = keep[i];
    const p = id ? squad.find((x) => x.id === id) : undefined;
    if (p && isAvailable(p) && !used.has(p.id)) { used.add(p.id); return p.id; }
    return null;
  });
  // Segunda pasada sin filtro de disponibilidad: con la plantilla diezmada, juega quien pueda.
  for (const strict of [true, false]) {
    for (const i of order) {
      if (result[i]) continue;
      let best: Player | null = null, bestScore = -Infinity;
      for (const p of squad) {
        if (used.has(p.id) || (strict && !isAvailable(p))) continue;
        const sc = effRating(p, slots[i].pos);
        if (sc > bestScore) { bestScore = sc; best = p; }
      }
      if (best) { used.add(best.id); result[i] = best.id; }
    }
  }
  return result;
}

function rarity(pos: Position) {
  return { POR: 0, DC: 1, MCO: 2, EXT: 3, MCD: 4, LAT: 5, DFC: 6, MC: 7 }[pos];
}

export function lineupPlayers(squad: Player[], lineup: (string | null)[]): (Player | null)[] {
  return lineup.map((id) => (id ? squad.find((p) => p.id === id) ?? null : null));
}

/** Nivel medio del equipo para comparar clubes (mejor once posible). */
export function clubStrength(squad: Player[], formation: Formation): number {
  const norm = squad.map((p) => ({ ...p, form: 6.5, morale: 60, fitness: 100, out: undefined }));
  return teamIndex(lineupPlayers(norm, autoLineup(norm, formation)), formation).overall;
}
