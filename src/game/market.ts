// Mercado de fichajes: una oferta viva que se repone jornada a jornada y nunca deja un puesto sin opciones.
// Cada anuncio dura unas jornadas (luego lo ficha otro club); al cerrar cada jornada se reponen los puestos que bajan
// del mínimo y se garantiza, por puesto, una opción de nivel titular y otra asequible (libre, cedida o ganga).
import type { Career, MarketDeal, MarketPlayer, MarketProfile, Player, Position } from './types';
import { FOREIGN_CLUBS, makePlayer, playerValue, roundMoney } from './data';
import { userClub } from './league';
import type { Rng } from './rng';

export const POSITIONS: Position[] = ['POR', 'DFC', 'LAT', 'MCD', 'MC', 'MCO', 'EXT', 'DC'];

/**
 * Mínimo de anuncios por puesto. Sale de la estructura del juego: donde una formación alinea dos o más titulares
 * (laterales, centrales, pivotes, interiores, extremos y delanteros) hay tres opciones; donde solo juega uno
 * (portero y mediapunta), dos. Así cada puesto ofrece a la vez un titular, una opción barata y una apuesta.
 */
export const MARKET_MIN: Record<Position, number> = { POR: 2, DFC: 3, LAT: 3, MCD: 3, MC: 3, MCO: 2, EXT: 3, DC: 3 };
/** Tamaño objetivo: los mínimos (22) más unos pocos según lo que le falta a la plantilla. */
export const MARKET_SIZE = 26;
/** Plantilla deseable por puesto (la misma referencia que usa la IA para completar sus plantillas). */
const DESIRED: Record<Position, number> = { POR: 2, DFC: 4, LAT: 3, MCD: 2, MC: 3, MCO: 1, EXT: 3, DC: 3 };
/** Jornadas que dura un anuncio antes de que lo fiche otro club. */
const LIFE: [number, number] = [4, 8];

/** Nivel de referencia de una plantilla: la media de sus 14 mejores. */
export function squadRef(squad: Player[]): number {
  const top = [...squad].sort((a, b) => b.ovr - a.ovr).slice(0, 14);
  return Math.round(top.reduce((s, p) => s + p.ovr, 0) / Math.max(1, top.length));
}

const absMd = (c: Pick<Career, 'season' | 'md'>) => c.season * 100 + c.md;
/** Nivel a partir del cual un fichaje entra en el once (dos puntos por debajo de la referencia). */
export const starterLevel = (ref: number) => ref - 2;
/** Opción asequible: sin traspaso (libre o cedido) o una ganga clara. */
export const affordableDeal = (m: MarketPlayer) => (m.deal ?? 'traspaso') !== 'traspaso' || m.price <= playerValue(m) * 0.9;

export const DEAL_LABEL: Record<MarketDeal, string> = { traspaso: 'Traspaso', libre: 'Prima de fichaje', cesion: 'Cesión (hasta final de temporada)' };

interface Spec { profile: MarketProfile; deal: MarketDeal }

/** Edad, media y potencial de un perfil, relativos al nivel de la plantilla del míster. */
function shape(rng: Rng, s: Spec, ref: number): { age: number; ovr: number; pot: number } {
  if (s.deal === 'cesion') { const ovr = ref + rng.int(-4, 2); return { age: rng.int(19, 23), ovr, pot: ovr + rng.int(3, 10) }; }
  if (s.deal === 'libre') { const ovr = ref + rng.int(-6, 1); const age = rng.int(25, 33); return { age, ovr, pot: ovr + (age < 28 ? rng.int(0, 2) : 0) }; }
  switch (s.profile) {
    case 'promesa': { const ovr = ref + rng.int(-13, -6); return { age: rng.int(17, 20), ovr, pot: ovr + rng.int(8, 20) }; }
    case 'plenitud': { const ovr = ref + rng.int(-3, 4); return { age: rng.int(23, 29), ovr, pot: ovr + rng.int(0, 3) }; }
    case 'veterano': { const ovr = ref + rng.int(-2, 3); return { age: rng.int(30, 34), ovr, pot: ovr }; }
    case 'estrella': { const ovr = ref + rng.int(6, 9); return { age: rng.int(24, 29), ovr, pot: ovr + rng.int(0, 2) }; }
    default: { const ovr = ref + rng.int(-7, -2); return { age: rng.int(21, 30), ovr, pot: ovr + rng.int(0, 4) }; } // ganga
  }
}

/** Precio y salario coherentes con el valor del jugador y el tipo de operación. */
function terms(rng: Rng, p: Player, s: Spec): { price: number; wageDemand: number } {
  const value = playerValue(p);
  if (s.deal === 'libre') {
    // Sin traspaso, pero pide más sueldo y una prima por firmar (medio año de salario, más o menos)
    const wageDemand = roundMoney(p.wage * rng.float(1.15, 1.35));
    return { price: roundMoney(wageDemand * rng.float(0.4, 0.7)), wageDemand };
  }
  if (s.deal === 'cesion') return { price: roundMoney(value * rng.float(0.1, 0.2)), wageDemand: roundMoney(p.wage * rng.float(0.6, 1)) };
  const mult = s.profile === 'ganga' ? rng.float(0.7, 0.88) : s.profile === 'estrella' ? rng.float(1.5, 1.8) : s.profile === 'veterano' ? rng.float(0.85, 1.05) : rng.float(1.05, 1.35);
  const wageMult = s.profile === 'estrella' ? rng.float(1.4, 1.6) : rng.float(1.05, 1.3);
  return { price: roundMoney(value * mult), wageDemand: roundMoney(p.wage * wageMult) };
}

/** Vendedores posibles: clubes extranjeros y los de la liga (no el del míster). Los libres no tienen club. */
const sellers = (c: Career) => [...FOREIGN_CLUBS, ...c.clubs.filter((x) => x.id !== c.clubId).map((x) => x.name)];

/** Nombres e identificadores que ya existen en la partida: un anuncio nunca repite ninguno. */
function takenNames(c: Career, market: MarketPlayer[]) {
  const names = new Set<string>(), ids = new Set<string>();
  for (const cl of [...c.clubs, ...(c.guests ?? [])]) for (const p of cl.squad) { names.add(p.name); ids.add(p.id); }
  for (const m of market) { names.add(m.name); ids.add(m.id); }
  return { names, ids };
}

function listing(c: Career, rng: Rng, pos: Position, s: Spec, ref: number, taken: { names: Set<string>; ids: Set<string> }, minOvr = 0): MarketPlayer {
  const shaped = shape(rng, s, ref);
  const { age } = shaped;
  const ovr = Math.max(shaped.ovr, minOvr), pot = Math.max(shaped.pot, ovr);
  let p = makePlayer(rng, { pos, age, ovr, pot });
  // Sin duplicados: otro nombre si ya existe (pocos intentos bastan: hay miles de combinaciones)
  for (let i = 0; i < 6 && (taken.names.has(p.name) || taken.ids.has(p.id)); i++) p = makePlayer(rng, { pos, age, ovr, pot });
  taken.names.add(p.name); taken.ids.add(p.id);
  if (s.deal === 'cesion') p.contract = 1; // cedido hasta final de temporada: se valora (y se paga) como tal
  const { price, wageDemand } = terms(rng, p, s);
  const now = absMd(c);
  return {
    ...p,
    fromClub: s.deal === 'libre' ? 'Sin equipo' : rng.pick(sellers(c)),
    price, wageDemand, profile: s.profile, deal: s.deal,
    until: now + rng.int(LIFE[0], LIFE[1]),
    ...(s.profile === 'estrella' ? { star: true } : {}),
  };
}

/** Perfil para cubrir lo que le falta a un puesto: primero un titular, luego una opción barata, luego variedad. */
function specFor(rng: Rng, have: MarketPlayer[], ref: number, scouts: boolean): Spec {
  if (!have.some((m) => m.ovr >= starterLevel(ref))) return { profile: rng.chance(0.3) ? 'veterano' : 'plenitud', deal: 'traspaso' };
  if (!have.some(affordableDeal)) {
    const r = rng.next();
    return r < 0.4 ? { profile: 'plenitud', deal: 'libre' } : r < 0.7 ? { profile: 'promesa', deal: 'cesion' } : { profile: 'ganga', deal: 'traspaso' };
  }
  const r = rng.next();
  const promesa = scouts ? 0.4 : 0.3;
  return r < promesa ? { profile: 'promesa', deal: 'traspaso' }
    : r < promesa + 0.25 ? { profile: 'plenitud', deal: 'traspaso' }
      : r < promesa + 0.35 ? { profile: 'veterano', deal: rng.chance(0.4) ? 'libre' : 'traspaso' }
        : r < promesa + 0.45 ? { profile: 'promesa', deal: 'cesion' }
          : { profile: 'ganga', deal: 'traspaso' };
}

/**
 * Repone el mercado: retira los anuncios caducados y vuelve a llenar cada puesto hasta su mínimo, con un titular y
 * una opción asequible garantizados; después completa hasta el tamaño objetivo según lo que necesita la plantilla.
 * Muta `c.market`. Determinista con el azar de la partida.
 */
export function refreshMarket(c: Career, rng: Rng, opts: { expire?: boolean } = {}) {
  const squad = userClub(c).squad;
  const ref = squadRef(squad);
  const now = absMd(c);
  const scouts = (c.perks ?? []).includes('ojeadores');
  let market = (c.market ?? []).filter((m) => !(opts.expire !== false && m.until !== undefined && m.until <= now));
  // Nadie se anuncia dos veces ni aparece un jugador que ya está en un club (ni otro con su mismo nombre)
  const players = [...c.clubs, ...(c.guests ?? [])].flatMap((cl) => cl.squad);
  const inClubs = new Set(players.flatMap((p) => [p.id, p.name]));
  const seen = new Set<string>();
  market = market.filter((m) => !inClubs.has(m.id) && !inClubs.has(m.name) && !seen.has(m.id) && !seen.has(m.name) && seen.add(m.id).add(m.name));
  const taken = takenNames(c, market);
  const add = (pos: Position, s: Spec, minOvr?: number) => market.push(listing(c, rng, pos, s, ref, taken, minOvr));

  for (const pos of POSITIONS) {
    let have = market.filter((m) => m.pos === pos);
    // Garantías por puesto, aunque ya haya cantidad: alguien que juegue y alguien que se pueda pagar
    if (!have.some((m) => m.ovr >= starterLevel(ref))) add(pos, specFor(rng, have, ref, scouts), starterLevel(ref));
    have = market.filter((m) => m.pos === pos);
    if (!have.some(affordableDeal)) add(pos, specFor(rng, have, ref, scouts));
    while (market.filter((m) => m.pos === pos).length < MARKET_MIN[pos]) add(pos, specFor(rng, market.filter((m) => m.pos === pos), ref, scouts));
  }
  // Una estrella siempre a la vista (cara: es el sueño de la afición, no una ganga)
  if (!market.some((m) => m.star)) add(rng.pick(['EXT', 'DC', 'MCO', 'MC', 'DFC'] as Position[]), { profile: 'estrella', deal: 'traspaso' });
  // El resto, hacia donde cojea la plantilla
  const count = (pos: Position) => squad.filter((p) => p.pos === pos).length;
  const size = MARKET_SIZE + (scouts ? 3 : 0);
  while (market.length < size) {
    const pos = rng.weighted(POSITIONS, (p) => 1 + Math.max(0, DESIRED[p] - count(p)) * 2.5);
    add(pos, specFor(rng, market.filter((m) => m.pos === pos), ref, scouts));
  }
  c.market = market;
}

/** Mercado desde cero (inicio de temporada, banquillo nuevo o partida nueva). */
export function generateMarket(c: Career, rng: Rng): MarketPlayer[] {
  const copy = { ...c, market: [] as MarketPlayer[] };
  refreshMarket(copy, rng, { expire: false });
  return copy.market;
}

/** Puestos que hoy no cumplen el mínimo o no tienen una opción de nivel titular (para tests y avisos). */
export function marketGaps(c: Career): Position[] {
  const ref = squadRef(userClub(c).squad);
  return POSITIONS.filter((pos) => {
    const list = c.market.filter((m) => m.pos === pos);
    return list.length < MARKET_MIN[pos] || !list.some((m) => m.ovr >= starterLevel(ref));
  });
}

