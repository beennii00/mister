// Motor de simulación minuto a minuto. Independiente de la UI y reanudable:
// el estado del partido (LiveMatch) es JSON puro, así que se puede guardar en el descanso.
import type { Approach, Club, Formation, HalftimeChange, KeyMoment, LiveMatch, MatchEvent, MatchResult, Player, PlayerRating, Position, SideState } from './types';
import { APPROACHES, FORMATIONS, MATCHUP, MATCHUP_XG, effRating, slotWeights, teamIndex, type TeamIndex } from './team';
import { clamp, type Rng } from './rng';

export interface Sheet {
  club: Club;
  players: Player[];
  slots: Position[];
  formation: Formation;
  approach: Approach;
  boost: number;
}

export type Side = 'home' | 'away';
export interface MatchClubs { home: Club; away: Club }

export function buildSheet(club: Club, lineup: (string | null)[], formation: Formation, approach: Approach, boost = 0): Sheet {
  const slots = FORMATIONS[formation].map((s) => s.pos);
  const players = lineup.map((id) => club.squad.find((p) => p.id === id)).filter(Boolean) as Player[];
  if (players.length !== 11) throw new Error(`Alineación incompleta para ${club.name}`);
  return { club, players, slots, formation, approach, boost };
}

const other = (s: Side): Side => (s === 'home' ? 'away' : 'home');
const slotsOf = (s: SideState) => FORMATIONS[s.formation].map((x) => x.pos);
const findPlayer = (club: Club, id: string) => club.squad.find((p) => p.id === id)!;
const playersOf = (s: SideState, club: Club) => s.lineup.map((id) => findPlayer(club, id));
/** El showman crece con los focos: ante su público y en las noches de copa. */
const effFor = (p: Player, slot: Position, boost: number, spotlight: boolean) =>
  effRating(p, slot) + boost + (spotlight && p.personality === 'showman' ? SHOWMAN_BONUS : 0);
export const SHOWMAN_BONUS = 1.5;
const spotlightFor = (meta: LiveMatch['meta'], isHome: boolean) => (isHome && !meta.neutral) || !!meta.comp;
/** Ruido de la nota de un jugador: el irregular oscila mucho; el tranquilo, poco. */
export const ratingNoise = (p: Pick<Player, 'personality'>) => (p.personality === 'irregular' ? 0.75 : p.personality === 'tranquilo' ? 0.3 : 0.42);

function indexOf(s: SideState, club: Club): TeamIndex {
  const base = teamIndex(playersOf(s, club), s.formation);
  const b = s.boost;
  return { atk: base.atk + b, mid: base.mid + b, def: base.def + b, gk: base.gk + b, overall: base.overall + b };
}

function possession(live: LiveMatch, clubs: MatchClubs) {
  const iH = indexOf(live.home, clubs.home), iA = indexOf(live.away, clubs.away);
  return clamp(0.5 + (iH.mid - iA.mid) * 0.012 + APPROACHES[live.home.approach].poss - APPROACHES[live.away.approach].poss + (live.meta.neutral ? 0 : 0.02), 0.3, 0.7);
}

/** Ocasiones esperadas por partido para un equipo, según el estado actual. */
function chanceRate(live: LiveMatch, clubs: MatchClubs, side: Side) {
  const L = live[side], O = live[other(side)];
  const iL = indexOf(L, clubs[side]), iO = indexOf(O, clubs[other(side)]);
  const poss = side === 'home' ? live.possH : 1 - live.possH;
  let r = 10.5 * Math.exp((iL.atk - iO.def) * 0.021 + (iL.mid - iO.mid) * 0.012);
  r *= (0.6 + 0.8 * poss) * APPROACHES[L.approach].own * APPROACHES[O.approach].conceded * (MATCHUP[L.approach]?.[O.approach] ?? 1);
  if (!live.meta.neutral) r *= side === 'home' ? (clubs.home.homeAdv ?? 1.1) : 0.92;
  return r * O.concededMult;
}

/** Desgaste en el tramo final: depende del planteamiento y del físico del once. */
function fade(s: SideState, club: Club) {
  const fit = playersOf(s, club).reduce((a, p) => a + p.fitness, 0) / 11;
  return APPROACHES[s.approach].fade * Math.max(0.2, 1.35 - fit / 100);
}

export function startMatch(home: Sheet, away: Sheet, rng: Rng, meta: LiveMatch['meta']): LiveMatch {
  const side = (sh: Sheet, isHome: boolean): SideState => ({
    clubId: sh.club.id,
    lineup: sh.players.map((p) => p.id),
    starters: sh.players.map((p) => p.id),
    formation: sh.formation,
    approach: sh.approach,
    openingApproach: sh.approach,
    boost: sh.boost,
    eff: sh.players.map((p, i) => effFor(p, sh.slots[i], sh.boost, spotlightFor(meta, isHome))),
    active: sh.players.map(() => true),
    yellows: [], sentOff: [], reds: 0, goals: 0, shots: 0, onTarget: 0, xg: 0, saves: 0,
    cardMult: 1, concededMult: 1, subs: [],
  });
  const live: LiveMatch = { meta, home: side(home, true), away: side(away, false), possH: 0.5, minute: 0, end: 90 + rng.int(2, 5), events: [], tally: {} };
  live.possH = possession(live, { home: home.club, away: away.club });
  return live;
}

/**
 * Partido jugado en la pizarra: cuántas ocasiones clave se paran (tuyas y del rival), con qué calidad mínima y cada
 * cuántos minutos como mucho. La probabilidad de gol de una jugada resuelta en la pizarra sale de la que habría tenido
 * simulada: `conv × mult + add`, acotada. Calibrado con scripts/pizarra-balance.ts.
 */
export const PIZARRA = { attack: 2, defend: 1, attackXg: 0.1, defendXg: 0.14, gap: 8, mult: 1.35, add: 0.05, min: 0.15, max: 0.75 };
export const momentGoalChance = (m: Pick<KeyMoment, 'conv'>) => clamp(m.conv * PIZARRA.mult + PIZARRA.add, PIZARRA.min, PIZARRA.max);

/**
 * Simula desde el minuto actual hasta `upTo` (incluido). Devuelve true si se ha parado antes en una ocasión clave
 * (solo en los partidos jugados en la pizarra): el minuto de la ocasión queda completo y `live.pizarra.moment` la describe.
 */
export function playMinutes(live: LiveMatch, clubs: MatchClubs, rng: Rng, upTo: number): boolean {
  const rates = { home: chanceRate(live, clubs, 'home'), away: chanceRate(live, clubs, 'away') };
  const fades = { home: fade(live.home, clubs.home), away: fade(live.away, clubs.away) };
  // El físico no cambia durante una parte: se precalcula (antes se recorría la plantilla cada minuto).
  const byId = { home: new Map(clubs.home.squad.map((p) => [p.id, p])), away: new Map(clubs.away.squad.map((p) => [p.id, p])) };
  const get = (s: Side, id: string) => byId[s].get(id)!;
  const tiredness = (s: Side) => live[s].lineup.reduce((a, id) => a + (100 - get(s, id).fitness), 0) / 11 / 25;
  const tired = { home: tiredness('home'), away: tiredness('away') };
  const slotCache = { home: slotsOf(live.home), away: slotsOf(live.away) };
  const t = (id: string) => (live.tally[id] ??= { goals: 0, assists: 0, saves: 0, yellow: 0, red: 0 });

  const pick = (s: Side, w: (slot: Position, eff: number, p: Player) => number, exclude?: string) => {
    const S = live[s];
    const slots = slotCache[s];
    const idxs = S.lineup.map((_, i) => i).filter((i) => S.active[i] && S.lineup[i] !== exclude);
    if (!idxs.length) return null;
    return rng.weighted(idxs, (i) => Math.max(0.0001, w(slots[i], S.eff[i], get(s, S.lineup[i]))));
  };

  const shot = (side: Side, min: number) => {
    const L = live[side], D = live[other(side)];
    const si = pick(side, (slot, e) => (slot === 'POR' ? 0 : Math.pow(slotWeights(slot)[0], 1.4) * Math.pow(e / 70, 3) + 0.02));
    if (si === null) return;
    const shooter = findPlayer(clubs[side], L.lineup[si]);
    const penalty = rng.chance(0.03);
    const quality = APPROACHES[L.approach].xg * (MATCHUP_XG[L.approach]?.[D.approach] ?? 1);
    const xg = penalty ? 0.76 : (0.02 + Math.pow(rng.next(), 2.2) * 0.25) * quality;
    const gkIdx = slotsOf(D).indexOf('POR');
    const gkEff = D.active[gkIdx] ? D.eff[gkIdx] : indexOf(D, clubs[other(side)]).gk - 25;
    const conv = xg * clamp(1 + (L.eff[si] - gkEff) * 0.015, 0.75, 1.3);
    // Partido en la pizarra: las ocasiones clave no se simulan, se paran para que las resuelva el míster
    const pz = live.pizarra;
    if (pz && !pz.moment && !penalty && min - pz.last >= PIZARRA.gap) {
      const mine = side === pz.side;
      if ((mine && pz.attack > 0 && xg >= PIZARRA.attackXg) || (!mine && pz.defend > 0 && xg >= PIZARRA.defendXg)) {
        if (mine) pz.attack--; else pz.defend--;
        pz.last = min;
        pz.moment = { min, side, kind: mine ? 'ataque' : 'defensa', shooterId: shooter.id, xg, conv };
        return;
      }
    }
    L.shots++;
    L.xg += xg;
    if (rng.chance(conv)) {
      L.goals++;
      L.onTarget++;
      t(shooter.id).goals++;
      let assist: Player | undefined;
      if (!penalty && rng.chance(0.78)) {
        const ai = pick(side, (slot, e) => (slot === 'POR' ? 0.01 : (slotWeights(slot)[1] + slotWeights(slot)[0]) * Math.pow(e / 70, 2)), shooter.id);
        if (ai !== null) {
          assist = findPlayer(clubs[side], L.lineup[ai]);
          t(assist.id).assists++;
        }
      }
      live.events.push({ min, type: 'gol', side, playerId: shooter.id, player: shooter.name, assist: assist?.name, assistId: assist?.id, penalty });
    } else if (rng.chance(0.36)) {
      L.onTarget++;
      D.saves++;
      const gkId = D.lineup[gkIdx];
      if (gkId) {
        t(gkId).saves++;
        if (xg > 0.25) live.events.push({ min, type: 'parada', side: other(side), playerId: gkId, player: findPlayer(clubs[other(side)], gkId).name });
      }
    } else if (rng.chance(0.07)) {
      live.events.push({ min, type: 'palo', side, playerId: shooter.id, player: shooter.name });
    }
  };

  const sendOff = (side: Side, i: number, min: number) => {
    const S = live[side];
    const p = findPlayer(clubs[side], S.lineup[i]);
    t(p.id).red++;
    S.active[i] = false;
    S.sentOff.push(p.id);
    S.reds++;
    live.events.push({ min, type: 'roja', side, playerId: p.id, player: p.name });
  };

  const discipline = (side: Side, min: number) => {
    const S = live[side];
    const hot = (S.approach === 'ofensivo' ? 1.15 : 1) * S.cardMult;
    if (rng.chance(0.0105 * hot)) {
      const i = pick(side, (slot, _e, p) => (slot === 'POR' ? 0.2 : ['DFC', 'MCD', 'LAT'].includes(slot) ? 1.5 : 1) * (p.personality === 'temperamental' ? 2.4 : 1));
      if (i === null) return;
      const id = S.lineup[i];
      if (S.yellows.includes(id)) return sendOff(side, i, min);
      S.yellows.push(id);
      t(id).yellow++;
      live.events.push({ min, type: 'amarilla', side, playerId: id, player: findPlayer(clubs[side], id).name });
    } else if (rng.chance(0.0006 * S.cardMult)) {
      const i = pick(side, (slot, _e, p) => (slot === 'POR' ? 0.1 : 1) * (p.personality === 'temperamental' ? 3 : 1));
      if (i !== null) sendOff(side, i, min);
    }
  };

  const injury = (side: Side, min: number) => {
    const S = live[side];
    if (!rng.chance(0.0012 * (1 + tired[side]))) return;
    const i = pick(side, (_s, _e, p) => 110 - p.fitness);
    if (i === null) return;
    const p = get(side, S.lineup[i]);
    // Entra un suplente anónimo: el equipo pierde algo de nivel en ese puesto.
    S.eff[i] -= 4;
    if (p.pos !== 'POR') S.active[i] = false;
    live.events.push({ min, type: 'lesion', side, playerId: p.id, player: p.name, matches: rng.weighted([1, 2, 3, 4, 6], (x) => ({ 1: 4, 2: 4, 3: 3, 4: 2, 6: 1 })[x]!) });
  };

  for (let min = live.minute + 1; min <= Math.min(upTo, live.end); min++) {
    if (min === 46) live.events.push({ min: 45, type: 'descanso', side: null });
    const prog = clamp((min - 60) / 30, 0, 1);
    for (const side of ['home', 'away'] as const) {
      const L = live[side], O = live[other(side)];
      let mult = 1;
      const diff = L.goals - O.goals;
      if (min > 60 && diff < 0) mult *= 1.25;
      if (min > 60 && diff > 0) mult *= 0.85;
      mult *= Math.max(0.4, 1 - 0.22 * L.reds) * (1 + 0.15 * O.reds);
      mult *= (1 - fades[side] * prog) * (1 + fades[other(side)] * prog);
      if (rng.chance((rates[side] / 90) * mult)) shot(side, min);
      if (!live.meta.friendly) discipline(side, min);
      injury(side, min);
    }
    live.minute = min;
    if (live.pizarra?.moment) return true;
  }
  return false;
}

/**
 * Resuelve la ocasión clave en curso con lo que pasó en la pizarra. En ataque, resolver la jugada lleva a un remate
 * (gol con `momentGoalChance`) y fallarla deja la ocasión en nada. En defensa, superar la presión la evita y perder el
 * balón regala al rival su remate. `scorerId`: quien acabó la jugada en la pizarra (si sigue en el campo, remata él).
 */
export function resolveMoment(live: LiveMatch, clubs: MatchClubs, rng: Rng, success: boolean, scorerId?: string) {
  const m = live.pizarra?.moment;
  if (!m) return;
  live.pizarra!.moment = undefined;
  const side = m.side, L = live[side], D = live[other(side)];
  const shoots = m.kind === 'ataque' ? success : !success;
  const userSide = m.kind === 'ataque' ? side : other(side);
  if (!shoots) {
    live.events.push({ min: m.min, type: 'ocasion', side: userSide, pizarra: m.kind });
    return;
  }
  const i = scorerId ? L.lineup.indexOf(scorerId) : -1;
  const shooter = findPlayer(clubs[side], m.kind === 'ataque' && i >= 0 && L.active[i] ? scorerId! : m.shooterId);
  const t = (id: string) => (live.tally[id] ??= { goals: 0, assists: 0, saves: 0, yellow: 0, red: 0 });
  L.shots++;
  L.xg += m.xg;
  L.onTarget++;
  if (rng.chance(momentGoalChance(m))) {
    L.goals++;
    t(shooter.id).goals++;
    const mates = L.lineup.map((id, k) => ({ id, k })).filter(({ id, k }) => L.active[k] && id !== shooter.id && slotsOf(L)[k] !== 'POR');
    const a = mates.length && rng.chance(0.78) ? rng.weighted(mates, ({ k }) => Math.max(0.0001, slotWeights(slotsOf(L)[k])[1] + slotWeights(slotsOf(L)[k])[0])) : undefined;
    const assist = a ? findPlayer(clubs[side], a.id) : undefined;
    if (assist) t(assist.id).assists++;
    live.events.push({ min: m.min, type: 'gol', side, playerId: shooter.id, player: shooter.name, assist: assist?.name, assistId: assist?.id, pizarra: m.kind });
  } else {
    D.saves++;
    const gkId = D.lineup[slotsOf(D).indexOf('POR')];
    if (gkId) t(gkId).saves++;
    live.events.push({ min: m.min, type: 'parada', side: other(side), playerId: gkId, player: gkId ? findPlayer(clubs[other(side)], gkId).name : 'el portero', pizarra: m.kind });
  }
}

/** Cambios disponibles en el descanso para un equipo (para la interfaz y la validación). */
export function benchFor(live: LiveMatch, club: Club, side: Side): Player[] {
  const S = live[side];
  const used = new Set([...S.lineup, ...S.subs.map((x) => x.out)]);
  return club.squad.filter((p) => !used.has(p.id) && !p.out);
}

/** Aplica las decisiones del descanso. Devuelve los cambios que realmente se han hecho. */
export function applyHalftime(live: LiveMatch, clubs: MatchClubs, side: Side, change: HalftimeChange): HalftimeChange {
  const S = live[side];
  const club = clubs[side];
  const crowd = spotlightFor(live.meta, side === 'home');
  const done: HalftimeChange = {};
  if (change.approach && change.approach !== S.approach) { S.approach = change.approach; done.approach = change.approach; }
  if (change.talk === 'exigir') {
    S.boost += 2;
    S.eff = S.eff.map((e) => e + 2);
    S.cardMult = 1.4;
    S.talk = 'exigir';
    done.talk = 'exigir';
  } else if (change.talk === 'calmar') {
    S.cardMult = 0.6;
    S.concededMult = 0.92;
    S.talk = 'calmar';
    done.talk = 'calmar';
  }
  const slots = slotsOf(S);
  // Intercambios de puesto: cada uno conserva lo que ya llevaba encima (charla, lesión) sobre su nuevo rendimiento
  for (const [a, b] of change.swaps ?? []) {
    const i = S.lineup.indexOf(a), j = S.lineup.indexOf(b);
    if (i < 0 || j < 0 || i === j || S.sentOff.includes(a) || S.sentOff.includes(b)) continue;
    const pa = findPlayer(club, a), pb = findPlayer(club, b);
    const extraA = S.eff[i] - effFor(pa, slots[i], S.boost, crowd), extraB = S.eff[j] - effFor(pb, slots[j], S.boost, crowd);
    [S.lineup[i], S.lineup[j]] = [b, a];
    [S.active[i], S.active[j]] = [S.active[j], S.active[i]];
    S.eff[i] = effFor(pb, slots[i], S.boost, crowd) + extraB;
    S.eff[j] = effFor(pa, slots[j], S.boost, crowd) + extraA;
    (done.swaps ??= []).push([a, b]);
  }
  for (const sub of change.subs ?? []) {
    if (S.subs.length >= 3) break;
    const i = S.lineup.indexOf(sub.out);
    const incoming = benchFor(live, club, side).find((p) => p.id === sub.in);
    if (i < 0 || !incoming || S.sentOff.includes(sub.out)) continue;
    S.lineup[i] = incoming.id;
    S.eff[i] = effFor(incoming, slots[i], S.boost, crowd);
    S.active[i] = true;
    S.subs.push({ out: sub.out, in: incoming.id, min: Math.max(46, live.minute) });
    (done.subs ??= []).push({ out: sub.out, in: incoming.id });
  }
  live.possH = possession(live, clubs);
  return done;
}

/** Decisión automática del descanso: la usan la IA y la simulación rápida. */
export function autoHalftime(live: LiveMatch, clubs: MatchClubs, side: Side): HalftimeChange {
  const S = live[side], O = live[other(side)];
  const club = clubs[side];
  const diff = S.goals - O.goals;
  const change: HalftimeChange = {};
  if (diff < 0 && S.approach !== 'ofensivo') change.approach = 'ofensivo';
  else if (diff >= 2 && S.approach === 'ofensivo') change.approach = 'equilibrado';
  const slots = slotsOf(S);
  const bench = benchFor(live, club, side);
  const risky = S.lineup
    .map((id, i) => ({ p: findPlayer(club, id), i }))
    .filter(({ p, i }) => slots[i] !== 'POR' && !S.sentOff.includes(p.id) && ((S.yellows.includes(p.id) && ['DFC', 'MCD', 'LAT'].includes(slots[i])) || p.fitness < 62 || !S.active[i]))
    .sort((a, b) => a.p.fitness - b.p.fitness)[0];
  if (risky && bench.length) {
    const best = [...bench].sort((a, b) => effRating(b, slots[risky.i]) - effRating(a, slots[risky.i]))[0];
    if (effRating(best, slots[risky.i]) >= S.eff[risky.i] - 3) change.subs = [{ out: risky.p.id, in: best.id }];
  }
  return change;
}

export function finishMatch(live: LiveMatch, clubs: MatchClubs, rng: Rng): MatchResult {
  live.events.push({ min: live.end, type: 'final', side: null });
  const ratings: PlayerRating[] = [];
  for (const side of ['home', 'away'] as const) {
    const S = live[side], O = live[other(side)];
    const club = clubs[side];
    const slots = slotsOf(S);
    const avg = S.eff.reduce((a, b) => a + b, 0) / S.eff.length;
    const res = Math.sign(S.goals - O.goals);
    // Titulares y suplentes que entraron, cada uno en el puesto que ocupó.
    const appearances: { id: string; slot: Position; part: number }[] = S.starters.map((id, i) => ({ id, slot: slots[i], part: 1 }));
    for (const sub of S.subs) {
      const i = S.starters.indexOf(sub.out) >= 0 ? S.starters.indexOf(sub.out) : S.lineup.indexOf(sub.in);
      const out = appearances.find((a) => a.id === sub.out);
      if (out) out.part = sub.min / 90;
      appearances.push({ id: sub.in, slot: slots[Math.max(0, i)], part: 1 - sub.min / 90 });
    }
    for (const a of appearances) {
      const p = findPlayer(club, a.id);
      const x = live.tally[a.id] ?? { goals: 0, assists: 0, saves: 0, yellow: 0, red: 0 };
      let r = 6.2 + (effRating(p, a.slot) - avg) * 0.03 + rng.normal(0, ratingNoise(p) * Math.max(0.5, a.part));
      r += x.goals * 1.0 + x.assists * 0.6 + res * 0.35 * a.part;
      if (a.slot === 'POR' || a.slot === 'DFC' || a.slot === 'LAT') r += (O.goals === 0 ? 0.6 : -0.22 * O.goals) * a.part;
      if (a.slot === 'POR') r += x.saves * 0.22;
      r += -0.2 * x.yellow - 1.5 * x.red;
      ratings.push({ id: p.id, name: p.name, side, pos: p.pos, slot: a.slot, rating: Math.round(clamp(r, 3.5, 10) * 10) / 10, goals: x.goals, assists: x.assists });
    }
  }
  const mvp = ratings.reduce((a, b) => (b.rating > a.rating ? b : a));
  const pH = Math.round(clamp(live.possH * 100 + rng.normal(0, 2), 25, 75));
  const H = live.home, A = live.away;
  return {
    fixtureId: live.meta.fixtureId, season: live.meta.season, md: live.meta.md,
    home: H.clubId, away: A.clubId, hg: H.goals, ag: A.goals,
    events: live.events.sort((a, b) => a.min - b.min),
    stats: {
      possession: [pH, 100 - pH],
      shots: [H.shots, A.shots],
      onTarget: [H.onTarget, A.onTarget],
      xg: [Math.round(H.xg * 100) / 100, Math.round(A.xg * 100) / 100],
    },
    ratings, mvp: mvp.id,
    lineups: { home: [...H.starters], away: [...A.starters] },
    subs: [...H.subs.map((s) => ({ side: 'home' as const, ...s })), ...A.subs.map((s) => ({ side: 'away' as const, ...s }))],
    approaches: { home: [H.openingApproach, H.approach], away: [A.openingApproach, A.approach] },
    friendly: live.meta.friendly,
    ...(live.meta.comp ? { comp: live.meta.comp } : {}),
  };
}

/** Partido completo sin pausa: ambos equipos toman decisiones automáticas en el descanso. */
export function simulateMatch(home: Sheet, away: Sheet, rng: Rng, meta: LiveMatch['meta']): MatchResult {
  const clubs = { home: home.club, away: away.club };
  const live = startMatch(home, away, rng, meta);
  playMinutes(live, clubs, rng, 45);
  applyHalftime(live, clubs, 'home', autoHalftime(live, clubs, 'home'));
  applyHalftime(live, clubs, 'away', autoHalftime(live, clubs, 'away'));
  playMinutes(live, clubs, rng, live.end);
  return finishMatch(live, clubs, rng);
}

/**
 * Planteamiento de la IA: parte del estilo del club y lo adapta al rival.
 * Es predecible a propósito (el estilo se ve en la previa), con algo de variación.
 */
export function aiApproach(club: Pick<Club, 'style'>, ownStrength: number, oppStrength: number, isHome: boolean, rng?: Rng): Approach {
  const diff = ownStrength - oppStrength + (isHome ? 1.5 : -1.5);
  let ap: Approach = club.style ?? 'equilibrado';
  if (ap === 'defensivo' && diff > 5) ap = 'equilibrado';
  if (ap === 'ofensivo' && diff < -6) ap = 'equilibrado';
  if (ap === 'equilibrado' && diff > 6) ap = 'ofensivo';
  if (ap === 'equilibrado' && diff < -6) ap = isHome ? 'defensivo' : 'contragolpe';
  if (rng && rng.chance(0.15)) ap = 'equilibrado';
  return ap;
}
