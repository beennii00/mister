// «La última jugada»: el minijuego de la pizarra. Seis situaciones de un partido (minutos 15 a 90+) que el míster
// resuelve jugada a jugada sobre una pizarra de 7×9 casillas, con el reloj de posesión corriendo.
//
// La regla de oro es visible: cada rival enseña con una flecha roja la casilla que ocupará cuando decidas. Si al
// terminar tu acción el balón está en una casilla a la que llega una flecha roja, lo pierdes. Tus compañeros enseñan
// su desmarque con una flecha de tiza: un pase a esa casilla («al hueco») vale más que un pase al pie.
// Todo es determinista: el azar solo decide cómo arranca cada situación. Ganar depende de leer la pizarra.
import type { Career, KeyMoment } from './types';
import { momentGoalChance } from './sim';
import { userClub, club, nextFixture } from './league';
import { hashString, makeRng, type Rng } from './rng';

export const W = 7, H = 9;
export const JUGADAS_POR_PARTIDO = 6;
export const MINUTOS = [15, 30, 45, 60, 75, 90];

export type JugadaKind = 'contra' | 'ataque' | 'salida' | 'ultima';
export type Mod = 'lluvia' | 'viento' | 'cansancio' | 'superioridad';
export type Role = 'presion' | 'marca' | 'zona' | 'portero';
export interface Cell { x: number; y: number }
export interface Mate extends Cell { id: string; name: string; num: number; run?: Cell; noDribble?: boolean; ref?: string }
export interface Rival extends Cell { id: string; name: string; num: number; role: Role; mark?: string; row?: number; speed: number; to: Cell }
export type Status = 'jugando' | 'gol' | 'superada' | 'perdida' | 'parada' | 'agotada';

export interface Jugada {
  index: number;
  minute: number;
  kind: JugadaKind;
  mod?: Mod;
  /** Salida de presión: fila que hay que alcanzar con el balón controlado. En el resto, -1 (hay que marcar). */
  goalRow: number;
  mates: Mate[];
  rivals: Rival[];
  ball: string;           // id del compañero con el balón
  touches: number;        // toques que quedan
  maxTouches: number;
  clock: number;          // segundos por decisión
  chain: number;          // aciertos encadenados
  pending: number;        // puntos en juego: se cobran si la jugada acaba bien
  timeBonus: number;
  lastPasser?: string;
  status: Status;
  result?: { points: number; text: string };
}

export type Action =
  | { type: 'pase'; to: string }
  | { type: 'hueco'; to: string }
  | { type: 'conducir'; x: number; y: number }
  | { type: 'tiro'; x: number }
  | { type: 'aguantar'; timeout?: boolean };

/** Lo que pasó en una acción: para la animación, el marcador y el resumen. */
export interface Beat {
  action: Action;
  from: Cell;
  path: Cell[];           // recorrido del balón (incluido el destino)
  ok: boolean;
  text: string;           // «Pase al hueco», «Lo corta Pérez», «¡Gol!»…
  tags: Tag[];
  points: number;         // puntos sumados a «en juego» (o cobrados si acaba la jugada)
  by?: string;            // rival que roba, corta o para
}
export type Tag = 'pase' | 'hueco' | 'pared' | 'orientacion' | 'regate' | 'conduccion' | 'gol' | 'lejano' | 'superada';

export const KIND_LABEL: Record<JugadaKind, { name: string; goal: string }> = {
  contra: { name: 'Contragolpe', goal: 'Marca antes de que repliegue: pocos toques y mucho espacio.' },
  ataque: { name: 'Ataque posicional', goal: 'Mueve al bloque rival hasta abrir un hueco y marca.' },
  salida: { name: 'Salida de presión', goal: 'Saca el balón jugado hasta la línea de tiza. Si lo pierdes aquí, es gol en contra.' },
  ultima: { name: 'La última jugada', goal: 'Minuto 90+. Cuatro toques para ganar el partido. Puntos dobles.' },
};
export const MOD_LABEL: Record<Mod, { name: string; desc: string }> = {
  lluvia: { name: 'Lluvia', desc: 'El balón no corre: pases de 3 casillas como mucho.' },
  viento: { name: 'Viento a favor', desc: 'Se puede chutar desde más lejos (hasta la fila 5).' },
  cansancio: { name: 'Piernas cansadas', desc: 'Dos segundos menos para decidir.' },
  superioridad: { name: 'Uno más', desc: 'El rival se ha quedado con diez: un defensor menos.' },
};
export const TAG_LABEL: Record<Tag, string> = {
  pase: 'Pase', hueco: '¡Al hueco!', pared: '¡Pared!', orientacion: 'Cambio de orientación', regate: '¡Se la quita de encima!',
  conduccion: 'Conducción', gol: '¡Gol!', lejano: 'Disparo lejano', superada: '¡Presión superada!',
};
const BASE: Record<Tag, number> = { pase: 50, hueco: 150, pared: 100, orientacion: 100, regate: 120, conduccion: 20, gol: 1000, lejano: 300, superada: 600 };
/** Aciertos que suma cada gesto a la cadena (los difíciles cuentan doble). */
const CHAIN: Partial<Record<Tag, number>> = { pase: 1, conduccion: 1, hueco: 2, pared: 1, orientacion: 1, regate: 1 };
export const multiplier = (chain: number) => Math.min(4, 1 + 0.25 * chain);

// ——— Geometría ———
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const inside = (c: Cell) => c.x >= 0 && c.x < W && c.y >= 0 && c.y < H;
export const dist = (a: Cell, b: Cell) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
/** Casillas que atraviesa el balón entre dos puntos, sin contar el origen ni el destino. */
export function between(a: Cell, b: Cell): Cell[] {
  const n = dist(a, b);
  const out: Cell[] = [];
  for (let i = 1; i < n; i++) {
    const c = { x: Math.round(a.x + ((b.x - a.x) * i) / n), y: Math.round(a.y + ((b.y - a.y) * i) / n) };
    if (!out.some((o) => same(o, c))) out.push(c);
  }
  return out;
}
function stepToward(from: Cell, to: Cell, steps: number): Cell {
  let { x, y } = from;
  for (let i = 0; i < steps && (x !== to.x || y !== to.y); i++) { x += Math.sign(to.x - x); y += Math.sign(to.y - y); }
  return { x, y };
}

const carrierOf = (j: Jugada) => j.mates.find((m) => m.id === j.ball)!;
const maxPass = (j: Jugada) => (j.mod === 'lluvia' ? 3 : 5);
/** Se puede chutar desde el área (o desde más lejos con viento a favor). */
export const canShoot = (j: Jugada, c: Cell = carrierOf(j)) => j.goalRow < 0 && (j.mod === 'viento' ? c.y <= 4 : c.y <= 3 && c.x >= 1 && c.x <= 5);
/** Alcance del portero: desde lejos tapa también los dos palos cercanos a él. */
const gkReach = (c: Cell) => (c.y + 1 >= 3 ? 1 : 0);
const rivalAt = (j: Jugada, c: Cell) => j.rivals.find((r) => same(r, c));
const mateAt = (j: Jugada, c: Cell) => j.mates.find((m) => same(m, c));

// ——— Inteligencia (determinista): primero los desmarques, luego lo que hará cada rival ———
function planRuns(j: Jugada) {
  const carrier = carrierOf(j);
  const claimed: Cell[] = j.mates.map((m) => ({ x: m.x, y: m.y }));
  for (const m of j.mates) {
    m.run = undefined;
    if (m.id === j.ball) continue;
    const score = (c: Cell) => {
      const near = Math.min(...j.rivals.map((r) => dist(r, c)), 9);
      const lane = between(carrier, c).some((b) => rivalAt(j, b)) ? -2 : 0;
      const target = j.goalRow >= 0 ? -Math.abs(c.y - j.goalRow) * 0.8 : -c.y * 0.9 - Math.abs(c.x - 3) * 0.25;
      return target + Math.min(near, 3) * 1.2 + lane + (dist(c, carrier) < 2 ? -1.5 : 0);
    };
    let best: Cell | undefined, bestScore = score(m) + (m.id === j.lastPasser ? -1 : 0.6); // el que acaba de pasar siempre se ofrece
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const c = { x: m.x + dx, y: m.y + dy };
      if ((!dx && !dy) || !inside(c) || rivalAt(j, c) || claimed.some((o) => same(o, c))) continue;
      const s = score(c);
      if (s > bestScore) { best = c; bestScore = s; }
    }
    if (best) { m.run = best; claimed.push(best); }
  }
}

function planRivals(j: Jugada) {
  const carrier = carrierOf(j);
  const taken: Cell[] = [];
  // Un rival no acaba donde ya hay otro, ni donde va otro, ni encima de un compañero que se queda quieto o que llega
  // a esa casilla con su desmarque (dos fichas en la misma casilla no se leerían en la pizarra)
  const free = (c: Cell, self: Rival) => inside(c) && !taken.some((t) => same(t, c)) && !j.rivals.some((r) => r !== self && same(r, c))
    && !j.mates.some((m) => m.run && same(m.run, c))
    && (same(c, carrier) || !j.mates.some((m) => m.id !== j.ball && same(m, c) && !m.run));
  const order: Role[] = ['portero', 'presion', 'marca', 'zona'];
  for (const role of order) for (const r of j.rivals.filter((x) => x.role === role)) {
    let to: Cell;
    if (r.role === 'portero') to = { x: stepToward(r, { x: Math.min(4, Math.max(2, carrier.x)), y: 0 }, 1).x, y: 0 };
    else {
      const marked = r.mark ? j.mates.find((m) => m.id === r.mark) : undefined;
      const hunting = r.role === 'presion' || (marked && marked.id === j.ball) || (r.role === 'zona' && dist(r, carrier) <= 1);
      if (hunting) to = dist(r, carrier) <= r.speed ? { x: carrier.x, y: carrier.y } : stepToward(r, carrier, r.speed);
      else if (r.role === 'marca' && marked) {
        const dest = marked.run ?? marked;
        const goalSide = { x: dest.x, y: Math.max(0, dest.y - 1) };
        to = stepToward(r, goalSide, r.speed);
      } else {
        // Zona: bascula hacia el lado del balón sin salir de su línea
        to = { x: stepToward(r, { x: carrier.x, y: r.y }, 1).x, y: r.row ?? r.y };
      }
    }
    if (!free(to, r)) to = { x: r.x, y: r.y };
    r.to = to;
    taken.push(to);
  }
}

function plan(j: Jugada) { planRuns(j); planRivals(j); }

// ——— Acciones ———
export function legalActions(j: Jugada): Action[] {
  if (j.status !== 'jugando') return [];
  const c = carrierOf(j);
  const out: Action[] = [];
  for (const m of j.mates) {
    if (m.id === j.ball) continue;
    if (dist(c, m) <= maxPass(j)) out.push({ type: 'pase', to: m.id });
    if (m.run && dist(c, m.run) <= maxPass(j) + 1) out.push({ type: 'hueco', to: m.id });
  }
  if (!c.noDribble) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const t = { x: c.x + dx, y: c.y + dy };
    if ((dx || dy) && inside(t) && !rivalAt(j, t) && !mateAt(j, t) && !j.mates.some((m) => m.run && same(m.run, t))) out.push({ type: 'conducir', x: t.x, y: t.y });
  }
  if (canShoot(j)) for (const x of [2, 3, 4]) out.push({ type: 'tiro', x });
  out.push({ type: 'aguantar' });
  return out;
}

const key = (a: Action) => (a.type === 'aguantar' ? 'aguantar' : a.type === 'conducir' ? `conducir:${a.x}:${a.y}` : a.type === 'tiro' ? `tiro:${a.x}` : `${a.type}:${a.to}`);
const isLegal = (j: Jugada, a: Action) => legalActions(j).some((b) => key(b) === key(a));

function close(j: Jugada, status: Status, text: string) {
  j.status = status;
  const won = status === 'gol' || status === 'superada';
  const goal = won ? BASE[status === 'gol' ? 'gol' : 'superada'] * multiplier(j.chain) : 0;
  const points = won ? Math.round((j.pending + goal + j.touches * 100 + j.timeBonus) * (j.kind === 'ultima' ? 2 : 1)) : 0;
  j.result = { points, text };
}

/**
 * Aplica una acción y devuelve la jugada nueva y lo que pasó. `secs` son los segundos que quedaban en el reloj
 * (premian decidir rápido). No muta la jugada recibida.
 */
export function play(prev: Jugada, a: Action, secs = 0): { j: Jugada; beat: Beat } {
  const j: Jugada = structuredClone(prev);
  const c = carrierOf(j);
  const from = { x: c.x, y: c.y };
  const beat: Beat = { action: a, from, path: [], ok: true, text: '', tags: [], points: 0 };
  if (j.status !== 'jugando' || !isLegal(prev, a)) return { j: prev, beat: { ...beat, ok: false, text: 'No se puede' } };
  j.touches--;
  const gain = (tags: Tag[]) => {
    for (const t of tags) j.chain += CHAIN[t] ?? 0;
    const pts = tags.reduce((s, t) => s + (BASE[t] ?? 0), 0) * multiplier(j.chain);
    j.pending += Math.round(pts);
    j.timeBonus += Math.round(Math.max(0, secs)) * 10;
    beat.tags = tags;
    beat.points = Math.round(pts);
  };
  const lose = (by: Rival | undefined, text: string, status: Status = 'perdida') => {
    beat.ok = false; beat.by = by?.name; beat.text = text;
    close(j, status, text);
    return { j, beat };
  };

  if (a.type === 'tiro') {
    const target = { x: a.x, y: -1 };
    beat.path = [...between(c, target).filter(inside), target];
    const block = between(c, target).filter(inside).map((b) => rivalAt(j, b)).find((r) => r && r.role !== 'portero');
    if (block) return lose(block, `Tapa el disparo ${block.name}`, 'parada');
    const gk = j.rivals.find((r) => r.role === 'portero');
    if (gk && Math.abs(a.x - gk.x) <= gkReach(c)) return lose(gk, `Para ${gk.name}`, 'parada');
    // El gol se cobra al cerrar la jugada (con el multiplicador de la cadena); el disparo lejano suma aparte
    j.timeBonus += Math.round(Math.max(0, secs)) * 10;
    if (c.y >= 2) j.pending += Math.round(BASE.lejano * multiplier(j.chain));
    beat.tags = c.y >= 2 ? ['gol', 'lejano'] : ['gol'];
    beat.text = c.y >= 2 ? '¡Golazo desde lejos!' : '¡Gol!';
    close(j, 'gol', beat.text);
    return { j, beat };
  }

  let receiver = c;
  if (a.type === 'pase' || a.type === 'hueco') {
    const mate = j.mates.find((m) => m.id === a.to)!;
    const dest = a.type === 'hueco' ? mate.run! : { x: mate.x, y: mate.y };
    beat.path = [...between(c, dest), dest];
    const cut = between(c, dest).map((b) => rivalAt(j, b)).find(Boolean);
    if (cut) return lose(cut, `Lo corta ${cut.name}`);
    const tags: Tag[] = [a.type === 'hueco' ? 'hueco' : 'pase'];
    if (a.to === j.lastPasser) tags.push('pared');
    if (Math.abs(dest.x - c.x) >= 4) tags.push('orientacion');
    j.lastPasser = c.id;
    j.ball = mate.id;
    if (a.type === 'hueco') { mate.x = dest.x; mate.y = dest.y; }
    mate.run = undefined; // el que recibe se para (o ya llegó a su desmarque)
    receiver = mate;
    gain(tags);
    beat.text = tags.map((t) => TAG_LABEL[t]).join(' · ');
  } else if (a.type === 'conducir') {
    const escaped = j.rivals.some((r) => same(r.to, c));
    c.x = a.x; c.y = a.y;
    beat.path = [{ x: a.x, y: a.y }];
    j.lastPasser = undefined;
    gain(escaped ? ['conduccion', 'regate'] : ['conduccion']);
    beat.text = escaped ? TAG_LABEL.regate : TAG_LABEL.conduccion;
  } else {
    // Aguantar (o se acabó el reloj): el balón no se mueve y la cadena se rompe si fue por tiempo
    if (a.timeout) j.chain = 0;
    beat.text = a.timeout ? 'Se acabó el tiempo: el equipo duda' : 'Aguanta el balón';
    beat.path = [];
  }

  // Todos se mueven a la vez: los rivales a sus flechas, tus compañeros a sus desmarques
  const before = j.rivals.map((r) => ({ x: r.x, y: r.y }));
  for (const r of j.rivals) { r.x = r.to.x; r.y = r.to.y; }
  for (const m of j.mates) if (m.run && m.id !== j.ball) { m.x = m.run.x; m.y = m.run.y; m.run = undefined; }
  const thief = j.rivals.find((r) => same(r, receiver));
  // El que presionaba al que ya soltó el balón llega tarde: se queda donde estaba (no pisa al compañero)
  if (!thief) j.rivals.forEach((r, i) => { if (j.mates.some((m) => same(m, r))) { r.x = before[i].x; r.y = before[i].y; } });
  if (thief) return lose(thief, a.type === 'conducir' || a.type === 'aguantar' ? `Te la roba ${thief.name}` : `Se anticipa ${thief.name}`);

  if (j.goalRow >= 0 && receiver.y <= j.goalRow) {
    beat.tags = [...beat.tags, 'superada'];
    beat.text = TAG_LABEL.superada;
    close(j, 'superada', beat.text);
    return { j, beat };
  }
  if (j.touches <= 0) {
    beat.ok = false;
    close(j, 'agotada', 'Sin toques: el rival se reorganiza');
    beat.text = j.result!.text;
    return { j, beat };
  }
  plan(j);
  return { j, beat };
}

/** Lo que pasaría con una acción, sin hacerla (para la vista previa de la pizarra). */
export const preview = (j: Jugada, a: Action) => play(j, a, 0).beat;

// ——— Generación ———
/** Nombres de la pizarra. `ref`: id del jugador real (en un partido, quien acaba la jugada es quien remata). */
export interface Names { mates: { name: string; num: number; ref?: string }[]; rivals: { name: string; num: number }[] }
const GENERIC: Names = {
  mates: ['Ríos', 'Varela', 'Soto', 'Iglesias', 'Mena', 'Cano'].map((name, i) => ({ name, num: [9, 7, 10, 8, 11, 6][i] })),
  rivals: ['Pardo', 'Luque', 'Ferrer', 'Bravo', 'Nieto', 'Rubio', 'Gil', 'Tena'].map((name, i) => ({ name, num: [1, 4, 5, 3, 2, 6, 8, 14][i] })),
};
const surname = (full: string) => full.split(' ').slice(1).join(' ') || full;

/** Nombres de la pizarra: tus jugadores (de ataque primero) y los del próximo rival. */
export function namesFor(c: Career): Names {
  const me = userClub(c);
  const order = ['DC', 'EXT', 'MCO', 'MC', 'MCD', 'LAT', 'DFC'];
  const xi = c.lineup.map((id) => me.squad.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p && p.pos !== 'POR');
  const mates = [...xi].sort((a, b) => order.indexOf(a.pos) - order.indexOf(b.pos)).map((p) => ({ name: surname(p.name), num: p.number || 0 }));
  const f = nextFixture(c);
  const opp = f ? club(c, f.home === c.clubId ? f.away : f.home) : undefined;
  const rivals = opp ? [...opp.squad].sort((a, b) => Number(b.pos === 'POR') - Number(a.pos === 'POR') || b.ovr - a.ovr).slice(0, 9).map((p) => ({ name: surname(p.name), num: p.number || 0 })) : [];
  return { mates: mates.length >= 5 ? mates : GENERIC.mates, rivals: rivals.length >= 8 ? rivals : GENERIC.rivals };
}

function freeCell(rng: Rng, used: Cell[], xs: [number, number], ys: [number, number]): Cell {
  for (let i = 0; i < 40; i++) {
    const c = { x: rng.int(Math.max(0, xs[0]), Math.min(W - 1, xs[1])), y: rng.int(Math.max(0, ys[0]), Math.min(H - 1, ys[1])) };
    if (!used.some((u) => same(u, c))) { used.push(c); return c; }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!used.some((u) => same(u, { x, y }))) { used.push({ x, y }); return { x, y }; }
  throw new Error('pizarra llena');
}

/** Una situación nueva. Se descarta (y se genera otra) si no tiene solución dentro de sus toques. */
export function newJugada(seed: number, index: number, names: Names = GENERIC): Jugada {
  const rng = makeRng(hashString(`jugada:${seed}:${index}`));
  const spec: Spec = { kind: kindsFor(seed)[index], level: index, index, minute: MINUTOS[index], names, mods: true };
  return solvable(rng, spec);
}

/** Qué situación generar: tipo, dificultad (0-5) y de dónde salen los nombres. */
export interface Spec { kind: JugadaKind; level: number; index: number; minute: number; names: Names; mods: boolean }

/** Genera situaciones hasta dar con una que tenga solución dentro de sus toques. */
export function solvable(rng: Rng, spec: Spec): Jugada {
  for (let attempt = 0; attempt < 60; attempt++) {
    const j = build(rng, spec);
    if (solve(j)) return j;
  }
  return build(rng, spec); // en la práctica no llega: siempre hay alguna con solución
}

/** Las seis situaciones de un partido: variadas, sin repetir tipo dos veces seguidas y con la última siempre al final. */
export function kindsFor(seed: number): JugadaKind[] {
  const rng = makeRng(hashString(`jugadas:${seed}`));
  const out: JugadaKind[] = [];
  for (let i = 0; i < JUGADAS_POR_PARTIDO - 1; i++) {
    const opts = (['contra', 'ataque', 'salida'] as JugadaKind[]).filter((k) => k !== out[i - 1]);
    out.push(rng.pick(opts));
  }
  return [...out, 'ultima'];
}

function build(rng: Rng, { kind, level, index, minute, names, mods }: Spec): Jugada {
  // level 0..5: más rivales, menos tiempo y menos margen
  const mod: Mod | undefined = mods && level >= 2 && kind !== 'ultima' && rng.chance(0.6) ? rng.pick(['lluvia', 'viento', 'cansancio', 'superioridad'] as Mod[]) : undefined;
  const used: Cell[] = [];
  const mates: Mate[] = [], rivals: Rival[] = [];
  const mate = (xs: [number, number], ys: [number, number]) => {
    const n = names.mates[mates.length % names.mates.length];
    mates.push({ id: `m${mates.length}`, name: n.name, num: n.num, ...(n.ref ? { ref: n.ref } : {}), ...freeCell(rng, used, xs, ys) });
  };
  let field = 0;
  const rival = (role: Role, xs: [number, number], ys: [number, number], extra: Partial<Rival> = {}) => {
    // El portero lleva el primer nombre de la lista (su portero titular); el resto, los de campo por orden
    const n = role === 'portero' ? names.rivals[0] : names.rivals[1 + (field++ % (names.rivals.length - 1))];
    const cell = role === 'portero' ? { x: 3, y: 0 } : freeCell(rng, used, xs, ys);
    if (role === 'portero') used.push(cell);
    rivals.push({ id: `r${rivals.length}`, name: n.name, num: n.num, role, speed: 1, ...cell, to: cell, ...extra });
  };
  let touches = 6, clock = 10 - level * 0.8, goalRow = -1;
  const extra = level >= 4 ? 1 : 0;

  if (kind === 'contra') {
    mate([2, 4], [6, 7]); mate([0, 1], [4, 6]); mate([5, 6], [4, 6]);
    rival('portero', [3, 3], [0, 0]);
    rival('zona', [1, 2], [2, 3]); rival('zona', [4, 5], [2, 3]);
    if (level >= 2) rival('zona', [2, 4], [1, 2]);
    rival('presion', [2, 4], [8, 8], { speed: 2 });
    rivals.forEach((r) => { if (r.role === 'zona') r.row = r.y; });
    touches = 5;
  } else if (kind === 'ataque') {
    mate([2, 4], [6, 7]); mate([0, 1], [3, 5]); mate([5, 6], [3, 5]); mate([2, 4], [3, 4]); mate([1, 5], [5, 6]);
    rival('portero', [3, 3], [0, 0]);
    for (let i = 0; i < 3 + Math.min(1, extra); i++) rival('zona', [i * 2, Math.min(W - 1, i * 2 + 1)], [1, 2]);
    rival('marca', [2, 4], [2, 3], { mark: mates[3].id });
    rival('presion', [2, 4], [4, 5]);
    if (level >= 3) rival('marca', [0, 6], [2, 4], { mark: mates[1].id });
    rivals.forEach((r) => { if (r.role === 'zona') r.row = r.y; });
    touches = 7;
  } else if (kind === 'salida') {
    goalRow = 3;
    mate([2, 4], [8, 8]); mate([0, 1], [6, 8]); mate([5, 6], [6, 8]); mate([2, 4], [5, 6]);
    rival('presion', [2, 4], [6, 7]); rival('marca', [0, 2], [5, 6], { mark: mates[1].id }); rival('marca', [4, 6], [5, 6], { mark: mates[2].id });
    rival('zona', [1, 5], [4, 4]);
    if (level >= 1) rival('marca', [2, 4], [4, 5], { mark: mates[3].id });
    if (level >= 3) rival('presion', [0, 6], [5, 6]);
    // Presión asfixiante: hay que llevarla más arriba y con menos toques
    if (level >= 4) { goalRow = 2; rival('zona', [1, 5], [3, 3]); }
    rivals.forEach((r) => { if (r.role === 'zona') r.row = r.y; });
    touches = level >= 5 ? 4 : 5;
  } else {
    mate([2, 4], [4, 5]); mate([0, 1], [2, 4]); mate([5, 6], [2, 4]); mate([2, 4], [2, 3]);
    rival('portero', [3, 3], [0, 0]);
    rival('zona', [1, 2], [1, 2]); rival('zona', [4, 5], [1, 2]); rival('zona', [2, 4], [1, 1]);
    rival('marca', [2, 4], [2, 3], { mark: mates[3].id }); rival('presion', [2, 4], [3, 4]);
    rivals.forEach((r) => { if (r.role === 'zona') r.row = r.y; });
    touches = 4; clock -= 1;
  }
  if (mod === 'superioridad') {
    const i = rivals.findIndex((r) => r.role === 'zona' || r.role === 'marca');
    if (i >= 0) rivals.splice(i, 1);
  }
  if (mod === 'cansancio') clock -= 2;
  const j: Jugada = {
    index, minute, kind, mod, goalRow, mates, rivals, ball: mates[0].id,
    touches, maxTouches: touches, clock: Math.max(4, Math.round(clock * 10) / 10), chain: 0, pending: 0, timeBonus: 0, status: 'jugando',
  };
  plan(j);
  return j;
}

// ——— Solucionador: garantiza que cada situación se puede resolver (y sirve de rival para los tests) ———
function heuristic(j: Jugada): number {
  if (j.status === 'gol' || j.status === 'superada') return 1e6 + (j.result?.points ?? 0);
  const c = carrierOf(j);
  const target = j.goalRow >= 0 ? -(c.y - j.goalRow) * 10 : -c.y * 10 - Math.abs(c.x - 3) * 2;
  const safe = !j.rivals.some((r) => same(r.to, c)) ? 5 : 0;
  return target + safe + j.chain;
}

/** Busca (en haz) una secuencia que acabe bien dentro de los toques. Devuelve las acciones o null. */
export function solve(start: Jugada, beam = 24): Action[] | null {
  let frontier: { j: Jugada; path: Action[] }[] = [{ j: start, path: [] }];
  for (let depth = 0; depth < start.touches; depth++) {
    const next: { j: Jugada; path: Action[] }[] = [];
    for (const node of frontier) {
      for (const a of legalActions(node.j)) {
        const { j } = play(node.j, a, 0);
        if (j.status === 'gol' || j.status === 'superada') return [...node.path, a];
        if (j.status === 'jugando') next.push({ j, path: [...node.path, a] });
      }
    }
    if (!next.length) return null;
    frontier = next.sort((a, b) => heuristic(b.j) - heuristic(a.j)).slice(0, beam);
  }
  return null;
}

// ——— Partido completo ———
export type Mode = 'sesion' | 'diario' | 'libre';
export interface Outcome { minute: number; kind: JugadaKind; status: Status; points: number; text: string }
export interface Partido {
  mode: Mode;
  seed: number;
  names: Names;
  jugada: Jugada;
  outcomes: Outcome[];
  score: number;
  gf: number;
  ga: number;
  done: boolean;
}

export function newPartido(mode: Mode, seed: number, names: Names = GENERIC): Partido {
  return { mode, seed, names, jugada: newJugada(seed, 0, names), outcomes: [], score: 0, gf: 0, ga: 0, done: false };
}

/** Juega una acción del partido. Si la jugada se cierra, se anota (la siguiente se pide con `nextJugada`). */
export function act(p: Partido, a: Action, secs = 0): { p: Partido; beat: Beat } {
  const { j, beat } = play(p.jugada, a, secs);
  return { p: p.jugada.status === 'jugando' && j.status !== 'jugando' ? recordJugada(p, j) : { ...p, jugada: j }, beat };
}

/** Anota en el partido una jugada que ya ha terminado (puntos, marcador y si era la última). */
export function recordJugada(p: Partido, j: Jugada): Partido {
  if (j.status === 'jugando') return { ...p, jugada: j };
  const points = j.result?.points ?? 0;
  return {
    ...p, jugada: j,
    outcomes: [...p.outcomes, { minute: j.minute, kind: j.kind, status: j.status, points, text: j.result?.text ?? '' }],
    score: p.score + points,
    gf: p.gf + (j.status === 'gol' ? 1 : 0),
    ga: p.ga + (j.kind === 'salida' && j.status === 'perdida' ? 1 : 0), // perderla en tu campo se paga
    done: j.index >= JUGADAS_POR_PARTIDO - 1,
  };
}

/** Jugada resuelta: gol en ataque o presión superada en la salida. */
export const solved = (j: Pick<Jugada, 'status'>) => j.status === 'gol' || j.status === 'superada';

// ——— Ocasiones clave de un partido jugado en la pizarra ———
/**
 * La situación de la pizarra para la ocasión clave en curso del partido del usuario (o null si no hay ninguna).
 * Juegan los que están en el campo; la dificultad sube si el rival es mejor o la ocasión es peor.
 * Determinista: recargar la partida no cambia la pizarra.
 */
export function matchMomentJugada(c: Career): { jugada: Jugada; moment: KeyMoment; chance: number; rival: string; mine: string } | null {
  const live = c.pendingMatch?.live;
  const m = live?.pizarra?.moment;
  if (!live || !m) return null;
  const mineSide = live.pizarra!.side, theirs = mineSide === 'home' ? 'away' : 'home';
  const me = club(c, live[mineSide].clubId), opp = club(c, live[theirs].clubId);
  const onPitch = (s: 'home' | 'away') => live[s].lineup.map((id, k) => ({ id, k })).filter(({ k }) => live[s].active[k]);
  const avg = (s: 'home' | 'away') => { const xs = onPitch(s).map(({ k }) => live[s].eff[k]); return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length); };
  const player = (cl: typeof me, id: string) => cl.squad.find((p) => p.id === id);
  const order: Record<string, number> = { DC: 0, EXT: 1, MCO: 2, MC: 3, MCD: 4, LAT: 5, DFC: 6, POR: 9 };
  const defense = m.kind === 'defensa';
  // Ataque: arranca quien tuvo la ocasión y le acompañan los de arriba; salida: arranca un central
  const mine = onPitch(mineSide).map(({ id }) => player(me, id)).filter((p): p is NonNullable<typeof p> => !!p && p.pos !== 'POR')
    .sort((a, b) => (defense ? order[b.pos] - order[a.pos] : (b.id === m.shooterId ? 1 : 0) - (a.id === m.shooterId ? 1 : 0) || order[a.pos] - order[b.pos]));
  const theirsP = onPitch(theirs).map(({ id }) => player(opp, id)).filter((p): p is NonNullable<typeof p> => !!p)
    .sort((a, b) => Number(b.pos === 'POR') - Number(a.pos === 'POR') || b.ovr - a.ovr);
  const names: Names = {
    mates: mine.map((p) => ({ name: surname(p.name), num: p.number || 0, ref: p.id })),
    rivals: theirsP.map((p) => ({ name: surname(p.name), num: p.number || 0 })),
  };
  if (names.mates.length < 5) names.mates = [...names.mates, ...GENERIC.mates].slice(0, 6);
  if (names.rivals.length < 8) names.rivals = [...names.rivals, ...GENERIC.rivals].slice(0, 9);
  const goals = (s: 'home' | 'away') => live[s].goals;
  const kind: JugadaKind = defense ? 'salida' : m.min >= 80 && goals(mineSide) <= goals(theirs) ? 'ultima' : m.xg >= 0.18 ? 'contra' : 'ataque';
  const level = Math.max(0, Math.min(5, Math.round((defense ? 4 : 0.5) + (avg(theirs) - avg(mineSide)) / 3 + (0.16 - m.xg) * 10)));
  const rng = makeRng(hashString(`momento:${c.id}:${c.season}:${c.md}:${m.min}:${m.kind}`));
  const jugada = solvable(rng, { kind, level, index: 0, minute: m.min, names, mods: false });
  return { jugada, moment: m, chance: momentGoalChance(m), rival: opp.name, mine: me.name };
}

export function nextJugada(p: Partido): Partido {
  if (p.done || p.jugada.status === 'jugando') return p;
  return { ...p, jugada: newJugada(p.seed, p.jugada.index + 1, p.names) };
}

// ——— Valoración, récords y premio de la sesión ———
export type Grade = 'oro' | 'plata' | 'bronce' | 'nada';
/** Umbrales calibrados con un jugador experto (el solucionador) y uno prudente: ver tests/jugada.test.ts. */
export const GRADE_AT: Record<Exclude<Grade, 'nada'>, number> = { oro: 15000, plata: 9000, bronce: 4000 };
export const gradeOf = (score: number): Grade => (score >= GRADE_AT.oro ? 'oro' : score >= GRADE_AT.plata ? 'plata' : score >= GRADE_AT.bronce ? 'bronce' : 'nada');
export const GRADE_LABEL: Record<Grade, string> = { oro: 'Pizarra de oro', plata: 'Pizarra de plata', bronce: 'Pizarra de bronce', nada: 'Sin medalla' };

/** Semilla del reto del día: la misma para todo el mundo. */
export const dailySeed = (date: string) => hashString(`mister-jugada:${date}`);
/** Semilla de la sesión de la jornada: fija para esa jornada (repetirla no cambia la pizarra). */
export const sessionSeed = (c: Career) => hashString(`sesion:${c.id}:${c.season}:${c.md}`);
const absMd = (c: Pick<Career, 'season' | 'md'>) => c.season * 100 + c.md;
/** La sesión táctica de esta jornada ya cuenta (solo la primera da premio). */
export const sessionDone = (c: Career) => c.jugada?.at === absMd(c);
export const SESSION_REWARD: Record<Grade, string> = {
  oro: 'El equipo llega con la lección aprendida: el próximo rival rinde menos (−1) y tu once, en mejor forma.',
  plata: 'Buena sesión: tu once llega en mejor forma al próximo partido.',
  bronce: 'Sesión aprovechable: un pequeño plus de forma para tu once.',
  nada: 'Sesión sin premio: la próxima jornada, otra oportunidad.',
};

/**
 * Premio de la sesión táctica: una vez por jornada, pequeño y solo para el próximo partido.
 * Repetir la sesión no da nada más (y la pizarra es la misma). Devuelve una copia.
 */
export function applySession(career: Career, score: number): Career {
  if (career.phase !== 'season' || sessionDone(career)) return career;
  const c = structuredClone(career);
  const grade = gradeOf(score);
  const me = userClub(c);
  const xi = c.lineup.map((id) => me.squad.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const form = grade === 'oro' || grade === 'plata' ? 0.15 : grade === 'bronce' ? 0.08 : 0;
  for (const p of xi) p.form = Math.min(9.5, Math.round((p.form + form) * 100) / 100);
  if (grade === 'oro') c.mods.oppBoost -= 1;
  c.jugada = { at: absMd(c), score, grade };
  return c;
}
