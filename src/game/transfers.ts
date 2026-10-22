// Mercado de fichajes: generación de objetivos, compras, ventas, ofertas y renovaciones.
import type { Career, MarketPlayer, Offer, Player, Position } from './types';
import { FOREIGN_CLUBS, POSITION_LABEL, assignNumbers, boardTrait, baseWage, emptySeason, makePlayer, playerValue, roundMoney, uid } from './data';
import { club, userClub } from './league';
import { makeRng, clamp, type Rng } from './rng';
import { addNews, board, ensureLineup, fans, fmtMoney, money, moraleAll, moraleOne } from './common';
import { pickIdol } from './club';
import { rumorText, saleText, signingText } from './narrative';
import { onSale, onSigning, remember, renewBlocker, stanceOf } from './promises';
import { dailyBlocker } from './daily';

export const MAX_SQUAD = 28;
export const MIN_SQUAD = 16;

const DESIRED: Record<Position, number> = { POR: 2, DFC: 4, LAT: 3, MCD: 2, MC: 3, MCO: 1, EXT: 3, DC: 3 };

export function squadRef(squad: Player[]): number {
  const top = [...squad].sort((a, b) => b.ovr - a.ovr).slice(0, 14);
  return Math.round(top.reduce((s, p) => s + p.ovr, 0) / Math.max(1, top.length));
}

export function generateMarket(c: Career, rng: Rng): MarketPlayer[] {
  const squad = userClub(c).squad;
  const ref = squadRef(squad);
  const count = (pos: Position) => squad.filter((p) => p.pos === pos).length;
  const positions = Object.keys(DESIRED) as Position[];
  const pickPos = () => rng.weighted(positions, (p) => 1 + Math.max(0, DESIRED[p] - count(p)) * 2.5);
  const sellers = [...FOREIGN_CLUBS, ...c.clubs.filter((x) => x.id !== c.clubId).map((x) => x.name)];
  const kinds: ('promesa' | 'top' | 'veterano' | 'ganga' | 'estrella')[] = [
    ...Array(c.perks.includes('ojeadores') ? 7 : 4).fill('promesa'), ...Array(6).fill('top'), 'veterano', 'veterano', 'ganga', 'ganga', 'estrella',
  ];
  return kinds.map((k) => {
    const pos = pickPos();
    let age: number, ovr: number, pot: number;
    if (k === 'promesa') { age = rng.int(17, 20); ovr = ref + rng.int(-13, -6); pot = ovr + rng.int(8, 20); }
    else if (k === 'top') { age = rng.int(23, 28); ovr = ref + rng.int(-4, 5); pot = ovr + rng.int(0, 3); }
    else if (k === 'veterano') { age = rng.int(31, 34); ovr = ref + rng.int(-1, 4); pot = ovr; }
    else if (k === 'estrella') { age = rng.int(25, 29); ovr = ref + rng.int(6, 9); pot = ovr + rng.int(0, 2); }
    else { age = rng.int(21, 30); ovr = ref + rng.int(-7, -2); pot = ovr + rng.int(0, 4); }
    const p = makePlayer(rng, { pos, ovr, age, pot });
    const value = playerValue(p);
    return {
      ...p,
      fromClub: rng.pick(sellers),
      price: roundMoney(value * (k === 'ganga' ? rng.float(0.7, 0.9) : k === 'estrella' ? rng.float(1.5, 1.8) : rng.float(1.05, 1.35))),
      wageDemand: roundMoney(p.wage * (k === 'estrella' ? rng.float(1.4, 1.6) : rng.float(1.05, 1.3))),
      ...(k === 'estrella' ? { star: true } : {}),
    };
  });
}

export interface TxResult { career: Career; ok: boolean; msg: string }

function withRng(career: Career, fn: (c: Career, rng: Rng) => { ok: boolean; msg: string; keep?: boolean }): TxResult {
  const c = structuredClone(career);
  const rng = makeRng(c.seed);
  const r = fn(c, rng);
  c.seed = rng.state;
  return { career: r.ok || r.keep ? c : career, ok: r.ok, msg: r.msg };
}

/** Rebaja que se propone al regatear y probabilidad de que el vendedor la acepte (calibradas en la Fase 1). */
export const HAGGLE_DISCOUNT = 0.15;
export const HAGGLE_PENALTY = 1.2;
export function haggleChance(target: Pick<MarketPlayer, 'age' | 'pot' | 'ovr'>): number {
  return 0.5 + (target.age >= 30 ? 0.15 : 0) - (target.age <= 20 && target.pot - target.ovr >= 12 ? 0.15 : 0);
}
/** Años de contrato que firma un fichaje según su edad. */
export const signingYears = (age: number) => (age <= 21 ? 5 : age >= 31 ? 2 : 4);

export function buyPlayer(career: Career, marketId: string, haggle = false): TxResult {
  return withRng(career, (c, rng) => {
    const target = c.market.find((m) => m.id === marketId);
    if (!target) return { ok: false, msg: 'El jugador ya no está disponible.' };
    const squad = userClub(c).squad;
    if (squad.length >= MAX_SQUAD) return { ok: false, msg: `Plantilla completa (máximo ${MAX_SQUAD}). Vende antes de fichar.` };
    const rule = dailyBlocker(c, 'fichar');
    if (rule) return { ok: false, msg: rule };
    if (haggle && target.hardened) return { ok: false, msg: `El ${target.fromClub} ya no admite rebajas por ${target.name}.` };
    const price = haggle ? roundMoney(target.price * (1 - HAGGLE_DISCOUNT)) : target.price;
    if (c.balance < price) return { ok: false, msg: `Presupuesto insuficiente: necesitas ${fmtMoney(price)} y tienes ${fmtMoney(c.balance)}.` };
    if (haggle) {
      if (!rng.chance(haggleChance(target))) {
        // Regatear tiene coste: el vendedor se ofende y sube el precio un 20%.
        target.price = roundMoney(target.price * HAGGLE_PENALTY);
        target.hardened = true;
        return { ok: false, keep: true, msg: `Negociación rota: el ${target.fromClub} endurece su postura y ahora pide ${fmtMoney(target.price)} por ${target.name}.` };
      }
    }
    const { fromClub, price: _p, wageDemand, hardened: _h, star: _s, ...base } = target;
    const p: Player = {
      ...base,
      wage: wageDemand,
      contract: signingYears(base.age),
      morale: 78,
      boughtFor: price,
      signedSeason: c.season,
      number: 0,
      season: emptySeason(),
      startOvr: base.ovr,
    };
    squad.push(p);
    assignNumbers(squad);
    c.market = c.market.filter((m) => m.id !== marketId);
    money(c, -price, `Fichaje: ${p.name}`);
    if (p.age < 21) c.stats.signedU21++;
    ensureLineup(c);
    onSigning(c, rng);
    const facts = {
      jugador: p.name, edad: p.age, posicion: POSITION_LABEL[p.pos], club: userClub(c).name, procedencia: fromClub,
      precio: fmtMoney(price), salario: fmtMoney(wageDemand), contrato: p.contract, media: p.ovr, potencial: p.pot,
    };
    addNews(c, 'mercado', signingText(facts, rng), 'pos', { kind: 'noticia', facts: { tema: 'fichaje oficial', ...facts } });
    return { ok: true, msg: `${p.name} firma por ${p.contract} temporadas por ${fmtMoney(price)}${haggle ? ' (rebaja conseguida)' : ''}.` };
  });
}

export function sellBlocker(c: Career, playerId: string): string | null {
  const squad = userClub(c).squad;
  const p = squad.find((x) => x.id === playerId);
  if (!p) return 'Jugador no encontrado.';
  if (squad.length <= MIN_SQUAD) return `Plantilla mínima de ${MIN_SQUAD} jugadores.`;
  if (p.pos === 'POR' && squad.filter((x) => x.pos === 'POR').length <= 2) return 'Necesitas al menos dos porteros.';
  return null;
}

/** Venta efectiva (muta la carrera). La usan el mercado, las ofertas y los eventos. */
export function executeSale(c: Career, p: Player, amount: number, buyer: string, rng: Rng) {
  const cl = userClub(c);
  const star = [...cl.squad].sort((a, b) => b.ovr - a.ovr).slice(0, 3).some((x) => x.id === p.id);
  cl.squad = cl.squad.filter((x) => x.id !== p.id);
  c.offers = c.offers.filter((o) => o.playerId !== p.id);
  money(c, amount, `Venta: ${p.name}`);
  onSale(c, p.id, rng);
  const profit = p.boughtFor !== undefined && amount > p.boughtFor ? amount - p.boughtFor : 0;
  if (profit > 0) c.stats.profitSales++;
  if (star) {
    moraleAll(c, -4);
    fans(c, -5);
    remember(c, { subjectId: 'aficion', subjectName: `la afición del ${cl.name}`, tone: 'neg', kind: 'hito', clubId: cl.id, weight: 2, text: `El ${cl.name} vendió a ${p.name}, una de sus estrellas, al ${buyer} por ${fmtMoney(amount)} en la temporada ${c.season}.` });
  }
  // Vender al ídolo castiga el doble; una junta vendedora celebra cobrar lo que vale
  if (c.idolId === p.id) { fans(c, -10); c.idolId = pickIdol(cl.squad); }
  if (boardTrait(c.clubId) === 'vendedor' && amount >= playerValue(p)) board(c, 3);
  if (cl.captainId === p.id) {
    const next = [...cl.squad].sort((a, b) => Number(b.personality === 'lider') - Number(a.personality === 'lider') || b.age - a.age)[0];
    cl.captainId = next?.id;
  }
  ensureLineup(c);
  const facts = { jugador: p.name, club: cl.name, comprador: buyer, precio: fmtMoney(amount), beneficio: profit ? fmtMoney(profit) : undefined, estrella: star };
  addNews(c, 'mercado', saleText(facts, rng), star ? 'neg' : 'neu', { kind: 'noticia', facts: { tema: 'venta de un jugador', ...facts } });
}

/** Venta inmediata: 80% del valor; un lesionado solo se coloca a mitad de precio. */
export const quickSalePrice = (p: Player) => roundMoney(playerValue(p) * (p.out?.kind === 'lesion' ? 0.5 : 0.8));

export function quickSell(career: Career, playerId: string): TxResult {
  return withRng(career, (c, rng) => {
    const blocker = sellBlocker(c, playerId);
    if (blocker) return { ok: false, msg: blocker };
    const p = userClub(c).squad.find((x) => x.id === playerId)!;
    const buyer = rng.pick([...FOREIGN_CLUBS, ...c.clubs.filter((x) => x.id !== c.clubId).map((x) => x.name)]);
    const amount = quickSalePrice(p);
    executeSale(c, p, amount, buyer, rng);
    return { ok: true, msg: `${p.name} vendido al ${buyer} por ${fmtMoney(amount)}.` };
  });
}

export function acceptOffer(career: Career, offerId: string): TxResult {
  return withRng(career, (c, rng) => {
    const o = c.offers.find((x) => x.id === offerId);
    if (!o) return { ok: false, msg: 'La oferta ya no existe.' };
    const blocker = sellBlocker(c, o.playerId);
    if (blocker) return { ok: false, msg: blocker };
    const p = userClub(c).squad.find((x) => x.id === o.playerId)!;
    executeSale(c, p, o.amount, o.fromClub, rng);
    return { ok: true, msg: `Aceptada: ${p.name} se marcha al ${o.fromClub} por ${fmtMoney(o.amount)}.` };
  });
}

export function rejectOffer(career: Career, offerId: string): TxResult {
  return withRng(career, (c) => {
    const o = c.offers.find((x) => x.id === offerId);
    if (!o) return { ok: false, msg: 'La oferta ya no existe.' };
    const p = userClub(c).squad.find((x) => x.id === o.playerId);
    if (p) moraleOne(p, p.personality === 'ambicioso' ? -10 : -2);
    c.offers = c.offers.filter((x) => x.id !== offerId);
    return { ok: true, msg: p?.personality === 'ambicioso' ? `${p.name} no oculta su enfado: quería salir.` : 'Oferta rechazada.' };
  });
}

/** Contraofertas a quien pregunta por un jugador tuyo: pedir un poco más o apretar fuerte. */
export const COUNTER = { modesta: 0.12, ambiciosa: 0.3 } as const;
/** Si el comprador no acepta: probabilidad de que se levante de la mesa (si no, se planta en su cifra). */
export const COUNTER_WALK = { modesta: 0.3, ambiciosa: 1 } as const;
export type CounterKind = keyof typeof COUNTER;
export const counterAmount = (o: Pick<Offer, 'amount'>, kind: CounterKind) => roundMoney(o.amount * (1 + COUNTER[kind]));

/** Probabilidad de que el comprador acepte: menos margen si ya paga por encima del valor; más ganas si el jugador es joven. */
export function counterChance(c: Career, o: Offer, kind: CounterKind): number {
  const p = userClub(c).squad.find((x) => x.id === o.playerId);
  if (!p || o.hardened) return 0;
  const over = Math.max(0, o.amount / playerValue(p) - 1);
  return clamp((kind === 'modesta' ? 0.65 : 0.35) - over * 0.6 + (p.age <= 23 ? 0.1 : 0), 0.1, 0.85);
}

/**
 * Contraoferta: si el comprador acepta, la venta se cierra a la nueva cifra. Si no, tras pedir mucho se levanta
 * de la mesa y la retira; tras pedir poco, a veces también (COUNTER_WALK) y, si no, se planta y no negocia más.
 */
export function counterOffer(career: Career, offerId: string, kind: CounterKind): TxResult {
  return withRng(career, (c, rng) => {
    const o = c.offers.find((x) => x.id === offerId);
    if (!o) return { ok: false, msg: 'La oferta ya no existe.' };
    if (o.hardened) return { ok: false, msg: `El ${o.fromClub} ya no mejora su oferta.` };
    const blocker = sellBlocker(c, o.playerId);
    if (blocker) return { ok: false, msg: blocker };
    const p = userClub(c).squad.find((x) => x.id === o.playerId)!;
    if (rng.chance(counterChance(c, o, kind))) {
      const amount = counterAmount(o, kind);
      executeSale(c, p, amount, o.fromClub, rng);
      return { ok: true, msg: `El ${o.fromClub} acepta: ${p.name} se marcha por ${fmtMoney(amount)}.` };
    }
    if (rng.chance(COUNTER_WALK[kind])) {
      c.offers = c.offers.filter((x) => x.id !== o.id);
      moraleOne(p, p.personality === 'ambicioso' ? -10 : -2);
      return { ok: false, keep: true, msg: `El ${o.fromClub} se levanta de la mesa y retira su oferta por ${p.name}.` };
    }
    o.hardened = true;
    return { ok: false, keep: true, msg: `El ${o.fromClub} no sube: mantiene ${fmtMoney(o.amount)} y no negociará más.` };
  });
}

/** Condiciones de renovación. Quien recela de tu palabra pide un 25% más; quien confía, un 10% menos. */
export function renewalTerms(p: Player, stance: 'recela' | 'confia' | null = null) {
  const mult = (p.personality === 'ambicioso' ? 1.3 : p.personality === 'leal' ? 1.05 : 1.15) + (stance === 'recela' ? 0.25 : stance === 'confia' ? -0.1 : 0);
  return { wage: roundMoney(Math.max(p.wage, baseWage(p.ovr, p.age)) * mult), years: p.age >= 31 ? 2 : 4 };
}

export function renewContract(career: Career, playerId: string): TxResult {
  return withRng(career, (c) => {
    const p = userClub(c).squad.find((x) => x.id === playerId);
    if (!p) return { ok: false, msg: 'Jugador no encontrado.' };
    if (p.contract > 2) return { ok: false, msg: `A ${p.name} aún le quedan ${p.contract} temporadas.` };
    const blocked = renewBlocker(c, p);
    if (blocked) return { ok: false, msg: blocked };
    const t = renewalTerms(p, stanceOf(c, p.id));
    p.wage = t.wage;
    p.contract = t.years;
    moraleOne(p, 8);
    if (c.idolId === p.id) fans(c, 4); // renovar al ídolo dispara el apoyo
    return { ok: true, msg: `${p.name} renueva ${t.years} temporadas (${fmtMoney(t.wage)}/año).` };
  });
}

/** Ofertas entrantes ocasionales (se llama tras cada jornada). */
export function maybeIncomingOffer(c: Career, rng: Rng, force = false, playerId?: string, mult?: number): Offer | null {
  if (!force && (c.offers.length >= 3 || !rng.chance(0.2))) return null;
  const squad = userClub(c).squad;
  const ref = squadRef(squad);
  const p = playerId ? squad.find((x) => x.id === playerId) : rng.weighted(squad, (x) => Math.pow(clamp(x.ovr - ref + 10, 1, 30), 2) * (x.form / 6.5) * (x.age <= 23 ? 1.5 : 1));
  if (!p || c.offers.some((o) => o.playerId === p.id)) return null;
  const buyer = rng.pick([...FOREIGN_CLUBS, ...c.clubs.filter((x) => x.id !== c.clubId && x.base > userClub(c).base - 3).map((x) => x.name)]);
  const amount = roundMoney(playerValue(p) * (mult ?? rng.float(0.95, 1.35)));
  const offer: Offer = { id: uid(rng, 'o'), playerId: p.id, fromClub: buyer, amount, expiresMd: c.md + 3 };
  c.offers.push(offer);
  addNews(c, 'rumor', rumorText({ jugador: p.name, club: userClub(c).name, interesado: buyer, cifra: fmtMoney(amount) }, rng), 'neu');
  return offer;
}

export const clubName = (c: Career, id: string) => club(c, id)?.name ?? id;
