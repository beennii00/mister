// Orquestación de la carrera: creación, jornadas y consecuencias.
import type { Career, Club, Cup, CupRound, CupTie, Difficulty, HalftimeChange, LiveMatch, MatchResult, Player } from './types';
import { DIFFICULTY, INITIAL_LEAGUE, SECOND_DIVISION, THIRD_DIVISION, clubFinances, divisionOf, makeClub, roundMoney } from './data';
import { club, lcFirst, nextFixture, objectiveText, positionOf, seasonFixtures, table, totalMatchdays, userClub, userDivision } from './league';
import { gateMult, hasFacility, initFacilities, pickIdol, progressFacilities } from './club';
import { sack, sackLine } from './jobs';
import { CUP_PRIZE, advanceCup, createCups, penalties } from './cups';
import { APPROACHES, autoLineup, clubStrength } from './team';
import { PIZARRA, aiApproach, applyHalftime, autoHalftime, buildSheet, finishMatch, playMinutes, resolveMoment, simulateMatch, startMatch, type MatchClubs, type Side } from './sim';
import { makeRng, clamp, type Rng } from './rng';
import { addNews, board, ensureLineup, fans, finances, fmtMoney, incomeFactor, markSeasonStart, money, moraleAll, moraleFloor, wageBill } from './common';
import { breakoutText, financeText, leaderText, matchReport, moodFrom, type MatchFacts } from './narrative';
import { generateMarket, maybeIncomingOffer } from './transfers';
import { refreshMarket } from './market';
import { maybeTriggerEvent } from './events';
import { runFollowUps } from './events-more';
import { vestuarioTick } from './vestuario';
import { checkChallenges, newChallenges } from './progression';
import { aiTransferWindow, finishSeason, leaguePositions } from './season';
import { memoryFacts, remember, trackPromises } from './promises';
import { reunion } from './front';
import { scenarioOf } from './daily';

export { SCHEMA as SAVE_VERSION } from './migrations';
import { SCHEMA } from './migrations';

export interface NewCareerOptions {
  manager: string; clubId: string; difficulty: Difficulty; seed: number; daily?: boolean; perks?: string[];
  dailyScenario?: string; dailyDate?: string; dailyAttempt?: number;
}

export function createCareer(o: NewCareerOptions): Career {
  const rng = makeRng(o.seed);
  const diff = DIFFICULTY[o.difficulty];
  const perks = o.perks ?? [];
  const fin = clubFinances(o.clubId);
  const clubs = [...INITIAL_LEAGUE, ...SECOND_DIVISION, ...THIRD_DIVISION].map((id) => makeClub(rng, id, id === o.clubId ? 0 : diff.ai));
  const balance = roundMoney(fin.budget * diff.budget * (perks.includes('mecenas') ? 1.15 : 1));
  const c: Career = {
    version: SCHEMA,
    id: `c${o.seed.toString(36)}${Date.now().toString(36)}`,
    seed: rng.state,
    daily: !!o.daily,
    manager: o.manager.trim() || 'Míster',
    clubId: o.clubId,
    difficulty: o.difficulty,
    season: 1,
    year: 2026,
    md: 1,
    phase: 'season',
    clubs,
    guests: [],
    cups: [],
    fixtures: seasonFixtures(clubs, rng, 1),
    results: [],
    lineup: [],
    balance,
    ledger: [],
    board: { confidence: 60 + (perks.includes('confianza') ? 10 : 0), target: fin.objective, originalTarget: fin.objective },
    fans: 62,
    news: [],
    events: [],
    eventLog: {},
    market: [],
    offers: [],
    challenges: [],
    stats: { wins: 0, draws: 0, losses: 0, streak: 0, unbeaten: 0, bestStreak: 0, signedU21: 0, profitSales: 0, bigWins: 0, top3: 0, titles: 0, overObjective: 0, seasonsDone: 0, maxBalance: balance, midTableSierra: 0, cups: 0, euroTitles: 0, promotions: 0 },
    seasonLog: { beatLeader: 0, boldPress: 0 },
    mods: { loanPerMd: 0, loanLeft: 0, staffCuts: false, sponsorClause: 0, oppBoost: 0, pressBold: false, bonusMult: 1, stadiumNamed: false, devPlans: {}, cupBonus: 0 },
    history: [],
    narratives: [],
    perks,
    promises: [],
    memories: [],
    credibility: 70,
    startDivision: divisionOf(o.clubId),
    jobOffers: [],
    facilities: initFacilities(o.clubId, divisionOf(o.clubId)),
    officeNext: 0,
    ...(o.dailyScenario ? { dailyScenario: o.dailyScenario, dailyDate: o.dailyDate, dailyAttempt: o.dailyAttempt } : {}),
  };
  scenarioOf(c)?.setup?.(c);  // el reto del día cambia el punto de partida (caja, junta, plantilla…)
  c.idolId = pickIdol(userClub(c).squad);
  ensureLineup(c);
  markSeasonStart(c);
  c.market = generateMarket(c, rng);
  c.challenges = newChallenges(c, rng);
  Object.assign(c, createCups(c, rng));
  const cl = userClub(c);
  const welcome = {
    title: `${c.manager}, nuevo entrenador de ${cl.name}`,
    body: `${cl.name} ha presentado a ${c.manager} como nuevo míster. La junta le exige un objetivo claro: ${lcFirst(objectiveText(c))}. Presupuesto disponible: ${fmtMoney(c.balance)}.\n\n«${fin.story}»`,
    quote: { text: 'Vengo a trabajar, no a prometer. El escudo merece un equipo que compita cada domingo.', by: c.manager },
  };
  addNews(c, 'junta', welcome, 'neu', {
    kind: 'noticia',
    facts: { tema: 'presentación del nuevo entrenador', club: cl.name, mister: c.manager, ciudad: cl.city, estadio: cl.stadium, objetivo: objectiveText(c), presupuesto: fmtMoney(c.balance), historia: fin.story, dificultad: diff.label },
  });
  c.seed = rng.state;
  return c;
}

const resultOf = (r: MatchResult, clubId: string) => {
  const home = r.home === clubId;
  const gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
  return { home, gf, ga, res: (gf > ga ? 'W' : gf < ga ? 'L' : 'D') as 'W' | 'D' | 'L' };
};

function applyMatch(c: Career, r: MatchResult, H: Club, A: Club) {
  for (const side of ['home', 'away'] as const) {
    const cl = side === 'home' ? H : A;
    const conceded = side === 'home' ? r.ag : r.hg;
    const { res } = resultOf(r, cl.id);
    const starters = new Set(r.lineups[side]);
    const subs = (r.subs ?? []).filter((s) => s.side === side);
    const subIn = new Map(subs.map((s) => [s.in, s.min]));
    const subOut = new Map(subs.map((s) => [s.out, s.min]));
    const isUser = cl.id === c.clubId;
    const [ap1, ap2] = r.approaches?.[side] ?? [cl.approach, cl.approach];
    const leaderOn = cl.squad.some((p) => p.personality === 'lider' && starters.has(p.id));
    const apFatigue = (APPROACHES[ap1].fatigue + APPROACHES[ap2].fatigue) / 2;
    for (const p of cl.squad) {
      const rating = r.ratings.find((x) => x.id === p.id && x.side === side);
      p.morale = clamp(p.morale + resultMorale(res, leaderOn), Math.min(p.morale, moraleFloor(p)), 100);
      if (!rating || !(starters.has(p.id) || subIn.has(p.id))) {
        if (isUser && !p.out) p.morale = clamp(p.morale - (p.personality === 'ambicioso' ? 3 : p.personality === 'tranquilo' ? 0 : 1), Math.min(p.morale, moraleFloor(p)), 100);
        continue;
      }
      const part = subIn.has(p.id) ? (90 - subIn.get(p.id)!) / 90 : subOut.has(p.id) ? subOut.get(p.id)! / 90 : 1;
      p.season.apps++;
      p.season.ratingSum += rating.rating;
      p.season.goals += rating.goals;
      p.season.assists += rating.assists;
      if (rating.slot === 'POR' && conceded === 0 && part === 1) p.season.cleanSheets++;
      if (r.mvp === p.id) p.season.motm++;
      p.form = Math.round((p.form * 0.6 + rating.rating * 0.4) * 100) / 100;
      p.morale = clamp(p.morale + 1 + (rating.rating >= 8 ? 3 : 0), 5, 100);
      p.fitness = clamp(Math.round(p.fitness - matchFatigue(p, apFatigue, part)), 30, 100);
    }
  }
  for (const e of r.events) {
    if (!e.playerId) continue;
    const p = H.squad.find((x) => x.id === e.playerId) ?? A.squad.find((x) => x.id === e.playerId);
    if (!p) continue;
    if (e.type === 'lesion') {
      const mine = p.id && userClub(c).squad.includes(p);
      const matches = (e.matches ?? 1) - (mine && hasFacility(c, 'rendimiento') && (e.matches ?? 1) <= 2 ? 1 : 0);
      if (matches > 0) p.out = { kind: 'lesion', matches };
    }
    if (e.type === 'roja') { p.season.red++; p.out = { kind: 'sancion', matches: 1 }; }
    if (e.type === 'amarilla') {
      p.season.yellow++;
      if (p.season.yellow % 5 === 0 && !p.out) p.out = { kind: 'sancion', matches: 1 };
    }
  }
}

/** Moral de toda la plantilla tras un resultado. Con un líder en el once, la derrota pesa menos (−2 en vez de −3). */
export const resultMorale = (res: 'W' | 'D' | 'L', leaderOn: boolean) => (res === 'W' ? 3 : res === 'L' ? (leaderOn ? -2 : -3) : 0);

/** Desgaste físico de un partido según el planteamiento y la parte jugada (0-1). La pantalla del descanso usa la misma cuenta. */
export function matchFatigue(p: Pick<Player, 'age' | 'personality'>, approachFatigue: number, part: number) {
  return (19 + approachFatigue + (p.age > 30 ? 3 : 0) - (p.personality === 'profesional' ? 3 : 0)) * (0.4 + 0.6 * part);
}

/** Ingreso de palcos por partido en casa, en taquillas del club (9 partidos × 0,6 = lo que antes daban 18 jornadas × 0,3). */
export const PALCOS_PER_HOME_MATCH = 0.6;

export interface MatchdayOutcome { career: Career; result: MatchResult }

export const matchClubs = (c: Career, live: LiveMatch): MatchClubs => ({ home: club(c, live.home.clubId), away: club(c, live.away.clubId) });
export const userSide = (c: Career, live: LiveMatch): Side => (live.home.clubId === c.clubId ? 'home' : 'away');

/**
 * Cómo se juega el partido del usuario: simulado entero, o «en la pizarra» (el motor se para en las ocasiones clave
 * y el míster las resuelve con «La última jugada»).
 */
export type MatchMode = 'sim' | 'pizarra';
/** Un tramo del partido: o se ha parado (descanso u ocasión clave, en `career.pendingMatch`) o ha terminado (`result`). */
export interface MatchStep { career: Career; result?: MatchResult }

/** Primera parte del partido del usuario. El estado queda guardado en `pendingMatch` hasta el descanso (o la primera ocasión clave). */
export function kickoffMatchday(career: Career, mode: MatchMode = 'sim'): { career: Career; live: LiveMatch } {
  const c = structuredClone(career);
  return { career: c, live: kickoffInPlace(c, mode) };
}

function kickoffInPlace(c: Career, mode: MatchMode = 'sim'): LiveMatch {
  if (c.phase !== 'season') throw new Error('La temporada no está en curso.');
  if (c.events.length) throw new Error('Hay decisiones pendientes.');
  if (c.pendingMatch) throw new Error('Ya hay un partido en curso.');
  const rng = makeRng(c.seed);
  ensureLineup(c);
  const f = nextFixture(c);
  if (!f) throw new Error('No hay partido en esta jornada.');
  const H = club(c, f.home), A = club(c, f.away);
  const sheet = (cl: Club, opp: Club, isHome: boolean) => {
    if (cl.id === c.clubId) return buildSheet(cl, c.lineup, cl.formation, cl.approach);
    return buildSheet(cl, autoLineup(cl.squad, cl.formation), cl.formation, aiApproach(cl, clubStrength(cl.squad, cl.formation), clubStrength(opp.squad, opp.formation), isHome, rng), c.mods.oppBoost);
  };
  const live = startMatch(sheet(H, A, true), sheet(A, H, false), rng, { season: c.season, md: c.md, fixtureId: f.id, ...(f.comp ? { comp: f.comp } : {}), ...(f.neutral ? { neutral: true } : {}) });
  if (mode === 'pizarra') live.pizarra = { side: f.home === c.clubId ? 'home' : 'away', attack: PIZARRA.attack, defend: PIZARRA.defend, last: -99 };
  advanceInPlace(c, live, rng, 1, 0);
  return live;
}

/**
 * Sigue el partido hasta la próxima parada. En la primera parte, hasta el descanso (donde el rival decide sus cambios
 * antes que tú); en la segunda, hasta el final. Una ocasión clave lo para antes.
 */
function advanceInPlace(c: Career, live: LiveMatch, rng: Rng, half: 1 | 2, from: number): MatchStep {
  const clubs = matchClubs(c, live);
  const stopped = playMinutes(live, clubs, rng, half === 1 ? 45 : live.end);
  if (stopped) {
    c.pendingMatch = { live, rngState: rng.state, stage: 'moment', half, from };
    return { career: c };
  }
  if (half === 1) {
    const ai: Side = live.home.clubId === c.clubId ? 'away' : 'home';
    applyHalftime(live, clubs, ai, autoHalftime(live, clubs, ai));
    c.pendingMatch = { live, rngState: rng.state, stage: 'halftime', half: 1, from };
    return { career: c };
  }
  const userRes = finishMatch(live, clubs, rng);
  delete c.pendingMatch;
  return completeMatchday(c, userRes, rng);
}

/** Resuelve la ocasión clave en curso con lo que pasó en la pizarra y sigue hasta la próxima parada. */
export function resolveMatchMoment(career: Career, success: boolean, scorerId?: string): MatchStep {
  const pm = career.pendingMatch;
  if (!pm?.live.pizarra?.moment) throw new Error('No hay ninguna ocasión pendiente.');
  const c = structuredClone(career);
  const { live, rngState, half = 1 } = c.pendingMatch!;
  const rng = makeRng(rngState);
  const from = live.minute;
  resolveMoment(live, matchClubs(c, live), rng, success, scorerId);
  return advanceInPlace(c, live, rng, half, from);
}

/** Descanso + segunda parte (hasta el final o la próxima ocasión clave). */
export function resumeMatch(career: Career, change: HalftimeChange): MatchStep {
  const pm = career.pendingMatch;
  if (!pm) throw new Error('No hay ningún partido en el descanso.');
  if (pm.stage === 'moment') throw new Error('Antes hay una ocasión que resolver.');
  return resumeInPlace(structuredClone(career), change);
}

/** Descanso + segunda parte + resto de la jornada (partido simulado: siempre termina). */
export function resumeMatchday(career: Career, change: HalftimeChange): MatchdayOutcome {
  const step = resumeMatch(career, change);
  if (!step.result) throw new Error('El partido se ha parado en una ocasión clave: usa resumeMatch.');
  return step as MatchdayOutcome;
}

function resumeInPlace(c: Career, change: HalftimeChange): MatchStep {
  const { live, rngState } = c.pendingMatch!;
  const rng = makeRng(rngState);
  applyHalftime(live, matchClubs(c, live), userSide(c, live), change);
  return advanceInPlace(c, live, rng, 2, 45);
}

/** Jornada completa sin pausa (simulación rápida, tests): el descanso se decide automáticamente. */
export function playMatchday(career: Career, halftime: 'auto' | HalftimeChange = 'auto'): MatchdayOutcome {
  const c = structuredClone(career); // una sola copia para toda la jornada
  const live = kickoffInPlace(c);
  const change = halftime === 'auto' ? autoHalftime(live, matchClubs(c, live), userSide(c, live)) : halftime;
  return resumeInPlace(c, change) as MatchdayOutcome; // simulado: sin ocasiones clave, siempre termina
}

export interface QuickSim { career: Career; results: MatchResult[]; stop: 'decision' | 'offer' | 'season_end' | 'fired' | 'limit' }

/** Recuento oficial de resultados (liga y copas): victorias, rachas y goleadas. */
function tallyResult(c: Career, gf: number, ga: number) {
  const s = c.stats;
  if (gf > ga) { s.wins++; s.streak = Math.max(0, s.streak) + 1; s.unbeaten++; }
  else if (gf < ga) { s.losses++; s.streak = Math.min(0, s.streak) - 1; s.unbeaten = 0; }
  else { s.draws++; s.streak = 0; s.unbeaten++; }
  s.bestStreak = Math.max(s.bestStreak, s.streak);
  if (gf - ga >= 4) s.bigWins++;
}

/** Recuperación a medias tras un partido entre semana. */
function midweekRecovery(clubs: Club[]) {
  for (const cl of clubs) for (const p of cl.squad) p.fitness = clamp(Math.round(p.fitness + (100 - p.fitness) * 0.3), 30, 100);
}

function findTie(c: Career, id: string): { cup: Cup; round: CupRound; k: number; tie: CupTie } | undefined {
  for (const cup of c.cups) for (const [k, round] of cup.rounds.entries()) {
    const tie = round.ties.find((t) => t.id === id);
    if (tie) return { cup, round, k, tie };
  }
  return undefined;
}

/** Cierra una eliminatoria: si hay empate, penaltis. */
function settleTie(tie: CupTie, hg: number, ag: number, rng: Rng) {
  const pens = hg === ag ? penalties(rng) : undefined;
  tie.result = { hg, ag, ...(pens ? { pens } : {}) };
  tie.winner = hg > ag || (pens && pens[0] > pens[1]) ? tie.home : tie.away;
}

/** Simula las eliminatorias de una ronda que no son del usuario. */
function playCupRoundAI(c: Career, cup: Cup, round: CupRound, rng: Rng) {
  const played: Club[] = [];
  for (const tie of round.ties.filter((t) => !t.result)) {
    const H = club(c, tie.home), A = club(c, tie.away);
    const sH = clubStrength(H.squad, H.formation), sA = clubStrength(A.squad, A.formation);
    const r = simulateMatch(
      buildSheet(H, autoLineup(H.squad, H.formation), H.formation, aiApproach(H, sH, sA, !tie.neutral, rng)),
      buildSheet(A, autoLineup(A.squad, A.formation), A.formation, aiApproach(A, sA, sH, false, rng)),
      rng, { season: c.season, md: round.md, fixtureId: tie.id, comp: cup.id, ...(tie.neutral ? { neutral: true } : {}) },
    );
    settleTie(tie, r.hg, r.ag, rng);
    applyMatch(c, r, H, A);
    played.push(H, A);
  }
  midweekRecovery(played.filter((x) => x.id !== c.clubId));
}

/** Sortea la ronda siguiente y anuncia campeones y emparejamientos del usuario. */
function advanceAndAnnounce(c: Career, cup: Cup, rng: Rng) {
  const hadChampion = !!cup.champion;
  const drawn = advanceCup(c, cup, rng);
  const me = c.clubId;
  if (drawn) {
    const tie = drawn.ties.find((t) => t.home === me || t.away === me);
    if (tie) {
      const rival = club(c, tie.home === me ? tie.away : tie.home);
      addNews(c, 'liga', { title: `Sorteo de la ${cup.name}: ${drawn.name.toLowerCase()} ante el ${rival.name}`, body: `${club(c, tie.home).name} contra ${club(c, tie.away).name}${tie.neutral ? ' en campo neutral' : ''}, entre semana antes de la jornada ${drawn.md}.` }, 'neu');
    }
  }
  if (!hadChampion && cup.champion && cup.champion !== me) {
    addNews(c, 'liga', { title: `El ${club(c, cup.champion).name} gana la ${cup.name}`, body: `El ${club(c, cup.champion).name} levanta el trofeo tras imponerse en la final.` }, 'neu');
  }
}

/** Rondas de copa de esta jornada en las que no juega el usuario. */
function settleCupRounds(c: Career, rng: Rng) {
  for (const cup of c.cups) {
    for (const round of cup.rounds) {
      if (round.md > c.md || !round.ties.some((t) => !t.result)) continue;
      playCupRoundAI(c, cup, round, rng);
      advanceAndAnnounce(c, cup, rng);
    }
  }
}

const ROUND_TO: Record<string, string> = { Octavos: 'los octavos', Cuartos: 'los cuartos', Semifinal: 'semifinales', Final: 'la final' };

/** Partido de copa del usuario ya jugado: resultado, premios, crónica y el resto de la ronda. */
function completeCupTie(c: Career, r: MatchResult, rng: Rng): MatchdayOutcome {
  const { cup, round, k, tie } = findTie(c, r.fixtureId)!;
  const H = club(c, tie.home), A = club(c, tie.away);
  settleTie(tie, r.hg, r.ag, rng);
  if (tie.result!.pens) r.pens = tie.result!.pens;
  applyMatch(c, r, H, A);
  c.results.push(r);
  midweekRecovery([H, A]);

  const me = userClub(c);
  const home = tie.home === c.clubId;
  const gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
  const won = tie.winner === c.clubId;
  const final = k === cup.rounds.length - 1;
  const opp = home ? A : H;
  tallyResult(c, gf, ga);

  const fin = finances(c);
  if (home && !tie.neutral) money(c, roundMoney(fin.gate * 0.8), `Taquilla · ${cup.name}`);
  if (won) {
    money(c, CUP_PRIZE[cup.id][k], `${cup.name}: ${final ? 'campeón' : `supera ${round.name.toLowerCase()}`}`);
    if (c.mods.cupBonus) { money(c, -c.mods.cupBonus, 'Prima a la plantilla por pasar de ronda'); moraleAll(c, 3); }
    fans(c, final ? (cup.id === 'europa' ? 12 : 8) : 2);
    board(c, final ? (cup.id === 'europa' ? 12 : 8) : 1);
    if (final) {
      if (cup.id === 'copa') c.stats.cups++; else c.stats.euroTitles++;
      remember(c, { subjectId: 'aficion', subjectName: `la afición del ${me.name}`, tone: 'pos', kind: 'hito', clubId: me.id, weight: 3, text: `${c.manager} ganó la ${cup.name} con el ${me.name} en la temporada ${c.season}.` });
    }
  } else {
    fans(c, -2);
    board(c, cup.id === 'copa' && opp.division > me.division ? -5 : -1);
  }
  c.mods.cupBonus = 0;

  // Resto de la ronda y sorteo de la siguiente
  playCupRoundAI(c, cup, round, rng);
  advanceAndAnnounce(c, cup, rng);

  const scorers = r.events.filter((e) => e.type === 'gol' && (e.side === 'home') === home).map((e) => e.player!);
  const score = `${H.name} ${r.hg}-${r.ag} ${A.name}${r.pens ? ` (${r.pens[0]}-${r.pens[1]} en los penaltis)` : ''}`;
  const next = cup.rounds[k + 1];
  const title = won
    ? (final ? `¡${me.name}, campeón de la ${cup.name}!` : `${me.name} se mete en ${ROUND_TO[next.name] ?? next.name} de la ${cup.name}`)
    : `${me.name} cae en ${round.name.toLowerCase()} de la ${cup.name}`;
  const body = [
    `${cup.name} · ${round.name}: ${score}.`,
    scorers.length ? `Goles de ${[...new Set(scorers)].join(', ')}.` : '',
    won ? (final ? 'Noche histórica: el trofeo viaja a las vitrinas del club.' : `El club ingresa ${fmtMoney(CUP_PRIZE[cup.id][k])} por pasar de ronda.`) : 'Se acabó el sueño de la copa esta temporada.',
  ].filter(Boolean).join(' ');
  const item = addNews(c, 'cronica', { title, body }, won ? 'pos' : 'neg');
  c.lastMatchId = item.id;

  refreshMarket(c, rng); // tras la copa también se reponen los puestos que se quedaron cortos
  ensureLineup(c);
  c.seed = rng.state;
  return { career: c, result: r };
}

/** Simula jornadas hasta la próxima decisión importante: un evento, una oferta, el final o una destitución. */
export function simulateUntilDecision(career: Career, max = 99): QuickSim {
  let c = career;
  const results: MatchResult[] = [];
  for (let i = 0; i < max; i++) {
    if (c.phase !== 'season') break;
    if (c.events.length) return { career: c, results, stop: 'decision' };
    const offers = c.offers.length;
    const out = playMatchday(c);
    c = out.career;
    results.push(out.result);
    if (c.phase === 'fired') return { career: c, results, stop: 'fired' };
    if (c.phase === 'season_end') return { career: c, results, stop: 'season_end' };
    if (c.events.length) return { career: c, results, stop: 'decision' };
    if (c.offers.length > offers) return { career: c, results, stop: 'offer' };
  }
  return { career: c, results, stop: 'limit' };
}

/**
 * Partido de otra división, simulado en un instante: goles de Poisson según la fuerza de cada club y la ventaja
 * de campo. Es determinista (usa el mismo generador) y suma la titularidad del once probable para su desarrollo.
 */
function lightMatch(f: { result?: { hg: number; ag: number } }, H: Club, A: Club, strength: Map<string, number>, rng: Rng) {
  const diff = (strength.get(H.id)! - strength.get(A.id)!) * 0.045;
  const goals = (lambda: number) => {
    let k = 0, pr = Math.exp(-lambda), sum = pr;
    const u = rng.next();
    while (u > sum && k < 9) { k++; pr *= lambda / k; sum += pr; }
    return k;
  };
  f.result = { hg: goals(1.3 * Math.exp(diff) * H.homeAdv / 1.1), ag: goals(1.05 * Math.exp(-diff)) };
  for (const cl of [H, A]) for (const id of autoLineup(cl.squad, cl.formation)) {
    const p = id ? cl.squad.find((x) => x.id === id) : undefined;
    if (p) p.season.apps++;
  }
}

function completeMatchday(c: Career, userRes: MatchResult, rng: Rng): MatchdayOutcome {
  if (userRes.comp) return completeCupTie(c, userRes, rng);
  const before = table(c);
  const leaderId = c.md > 1 ? before[0].clubId : undefined;
  const strength = new Map(c.clubs.map((x) => [x.id, clubStrength(x.squad, x.formation)]));
  const wasOut = new Set(c.clubs.flatMap((x) => x.squad.filter((p) => p.out).map((p) => p.id)));

  const uf = c.fixtures.find((f) => f.id === userRes.fixtureId)!;
  uf.result = { hg: userRes.hg, ag: userRes.ag };
  applyMatch(c, userRes, club(c, uf.home), club(c, uf.away));
  c.results.push(userRes);

  const myDivision = userDivision(c);
  for (const f of c.fixtures.filter((x) => x.md === c.md && x.id !== uf.id)) {
    const H = club(c, f.home), A = club(c, f.away);
    if (H.division !== myDivision) { lightMatch(f, H, A, strength, rng); continue; }
    const sheet = (cl: Club, opp: Club, isHome: boolean) =>
      buildSheet(cl, autoLineup(cl.squad, cl.formation), cl.formation, aiApproach(cl, strength.get(cl.id)!, strength.get(opp.id)!, isHome, rng));
    const r = simulateMatch(sheet(H, A, true), sheet(A, H, false), rng, { season: c.season, md: c.md, fixtureId: f.id });
    f.result = { hg: r.hg, ag: r.ag };
    applyMatch(c, r, H, A);
  }
  settleCupRounds(c, rng);

  // Recuperación física, bajas cumplidas y moral de la IA
  const recovered = new Set<string>();
  for (const cl of [...c.clubs, ...c.guests]) {
    const isUser = cl.id === c.clubId;
    for (const p of cl.squad) {
      const rec = 0.55 - (isUser && c.mods.staffCuts ? 0.15 : 0) + (isUser && hasFacility(c, 'rendimiento') ? 0.1 : 0);
      p.fitness = clamp(Math.round(p.fitness + (100 - p.fitness) * rec + (p.personality === 'profesional' ? 3 : 0)), 30, 100);
      if (p.out && wasOut.has(p.id)) {
        p.out.matches--;
        if (p.out.matches <= 0) { if (isUser && p.out.kind === 'lesion') recovered.add(p.id); delete p.out; }
      }
      if (!isUser) p.morale = Math.round(60 + (p.morale - 60) * 0.9);
    }
  }

  postMatchUser(c, userRes, strength, leaderId, before[0]?.clubId, rng, recovered);
  if (c.phase === 'season') ensureLineup(c); // sustituye a lesionados y sancionados
  c.seed = rng.state;
  return { career: c, result: userRes };
}

function postMatchUser(c: Career, r: MatchResult, strength: Map<string, number>, leaderId: string | undefined, prevLeader: string | undefined, rng: Rng, recovered: Set<string>) {
  const me = userClub(c);
  const { home, gf, ga, res } = resultOf(r, c.clubId);
  const opp = club(c, home ? r.away : r.home);
  tallyResult(c, gf, ga);
  if (res === 'W' && opp.id === leaderId) c.seasonLog.beatLeader++;

  if (c.mods.pressBold) {
    if (res === 'W') fans(c, 4);
    if (res === 'L') { board(c, -4); fans(c, -4); }
    c.mods.pressBold = false;
  }
  c.mods.oppBoost = 0;

  // Finanzas de la jornada
  const fin = finances(c);
  const total = totalMatchdays(c);
  if (home) money(c, Math.round(fin.gate * gateMult(c.facilities) * (0.7 + (c.fans / 100) * 0.45) * (c.mods.stadiumNamed ? 0.9 : 1)), `Taquilla J${c.md}`);
  if (home && hasFacility(c, 'palcos')) money(c, Math.round(fin.gate * PALCOS_PER_HOME_MATCH * incomeFactor(c)), `Palcos y área comercial J${c.md}`);
  money(c, Math.round(((fin.sponsor + fin.tv) * incomeFactor(c)) / total), `TV y patrocinio J${c.md}`);
  money(c, -Math.round(wageBill(c) / total), `Salarios J${c.md}`);
  if (c.mods.loanLeft > 0) {
    money(c, -c.mods.loanPerMd, `Cuota del préstamo J${c.md}`);
    if (--c.mods.loanLeft === 0) c.mods.loanPerMd = 0;
  }

  // Junta y afición
  const pts = res === 'W' ? 3 : res === 'D' ? 1 : 0;
  const expected = clamp(1.4 + (strength.get(c.clubId)! - strength.get(opp.id)!) * 0.12 + (home ? 0.25 : -0.25), 0.3, 2.6);
  board(c, (pts - expected) * 2.3);
  const pos = positionOf(c);
  if (c.md >= 6) board(c, pos > c.board.target + 2 ? -1.0 : pos <= c.board.target ? 0.8 : 0);
  if (c.balance < 0) board(c, -2);
  fans(c, res === 'W' ? 3 + (gf - ga >= 3 ? 2 : 0) : res === 'L' ? -3 : -0.5);
  if (home && res === 'L' && hasFacility(c, 'palcos')) fans(c, -2); // el palco perdona menos
  // El ídolo de la grada: si marca, la afición se dispara; si se queda fuera sin estar de baja, lo castiga
  const idol = me.squad.find((p) => p.id === c.idolId);
  if (idol) {
    if (r.events.some((e) => e.type === 'gol' && e.playerId === idol.id)) fans(c, 2);
    else if (!r.lineups[home ? 'home' : 'away'].includes(idol.id) && !idol.out) fans(c, -1);
  }

  // La palabra del míster: el motor comprueba cada promesa con lo que ha pasado en el campo
  trackPromises(c, r, rng);
  // Decisiones de jornadas atrás que ahora dan su fruto (o su factura)
  runFollowUps(c, rng);
  // El vestuario habla: mensajes de los jugadores y lo que pesa no contestarlos
  vestuarioTick(c, r, recovered, c.md >= total);

  // Crónica
  const goals = r.events.filter((e) => e.type === 'gol');
  const sideOf = (side: 'home' | 'away' | null) => (side === 'home' ? club(c, r.home).name : club(c, r.away).name);
  let ahead = 0, trailed = false;
  for (const g of goals) { ahead += (g.side === 'home') === home ? 1 : -1; if (ahead < 0) trailed = true; }
  const lastOurs = goals.filter((g) => (g.side === 'home') === home).pop();
  const mySide = home ? 'home' : 'away';
  const mvp = r.ratings.find((x) => x.id === r.mvp)!;
  const young = goals
    .filter((g) => (g.side === 'home') === home)
    .map((g) => me.squad.find((p) => p.id === g.playerId))
    .find((p) => p && p.age <= 21 && p.season.goals >= 3);
  const mood = moodFrom(c.stats.streak, pos, c.board.target, res, c.md);
  const facts: MatchFacts = {
    club: me.name, opponent: opp.name, homeTeam: club(c, r.home).name, awayTeam: club(c, r.away).name,
    venue: home ? 'casa' : 'fuera', stadium: club(c, r.home).stadium,
    marcador: `${club(c, r.home).name} ${r.hg}-${r.ag} ${club(c, r.away).name}`, gf, ga,
    goles: goals.map((g) => ({ minuto: g.min, jugador: g.player!, equipo: sideOf(g.side), penalti: g.penalty || undefined, asistencia: g.assist })),
    mvp: { jugador: mvp.name, equipo: sideOf(mvp.side), nota: mvp.rating },
    posesion: r.stats.possession[home ? 0 : 1], tiros: r.stats.shots[home ? 0 : 1], tirosRival: r.stats.shots[home ? 1 : 0],
    xg: r.stats.xg[home ? 0 : 1], xgRival: r.stats.xg[home ? 1 : 0],
    expulsados: r.events.filter((e) => e.type === 'roja' && e.side === mySide).map((e) => e.player!),
    racha: c.stats.streak, posicion: pos, jornada: c.md, totalJornadas: total, objetivo: objectiveText(c), mister: c.manager,
    remontada: res === 'W' && trailed, golTardio: res !== 'L' && !!lastOurs && lastOurs.min >= 85,
    joyaGoleadora: young ? { jugador: young.name, edad: young.age, golesTemporada: young.season.goals } : undefined,
    confianzaJunta: Math.round(c.board.confidence), animo: mood,
    palabra: memoryFacts(c),
    reencuentro: reunion(c, opp.id),
  };
  const text = matchReport(facts, rng);
  const item = addNews(c, 'cronica', text, res === 'W' ? 'pos' : res === 'L' ? 'neg' : 'neu', { kind: 'cronica', facts: facts as unknown as Record<string, unknown> });
  c.lastMatchId = item.id;

  // Una noticia contextual extra por jornada, como mucho
  const breakout = goals
    .filter((g) => (g.side === 'home') === home)
    .map((g) => me.squad.find((p) => p.id === g.playerId))
    .find((p) => p && p.age <= 21 && [5, 10, 15, 20].includes(p.season.goals));
  const newLeader = table(c)[0];
  if (breakout) {
    const f = { jugador: breakout.name, edad: breakout.age, goles: breakout.season.goals, club: me.name, posicion: breakout.pos };
    addNews(c, 'liga', breakoutText(f, rng), 'pos', { kind: 'noticia', facts: { tema: 'irrupción de un goleador joven', ...f } });
  } else if (c.balance < 0 && (c.eventLog.news_fin ?? -99) < c.season * 100 + c.md - 4) {
    c.eventLog.news_fin = c.season * 100 + c.md;
    const f = { club: me.name, caja: fmtMoney(c.balance), masaSalarial: fmtMoney(wageBill(c)) };
    addNews(c, 'finanzas', financeText(f, rng), 'neg', { kind: 'noticia', facts: { tema: 'crisis económica del club', ...f, confianzaJunta: Math.round(c.board.confidence) } });
  } else if (c.md > 1 && newLeader.clubId !== prevLeader) {
    const second = table(c)[1];
    const f = { lider: club(c, newLeader.clubId).name, puntos: newLeader.pts, jornada: c.md, perseguidor: club(c, second.clubId).name, distancia: newLeader.pts - second.pts };
    addNews(c, 'liga', leaderText(f, rng), newLeader.clubId === c.clubId ? 'pos' : 'neu');
  }

  checkChallenges(c);
  c.offers = c.offers.filter((o) => o.expiresMd > c.md);
  c.md++;
  progressFacilities(c);
  // El mercado se mueve cada jornada: se van los que fichan otros y se reponen los puestos que se quedan cortos
  refreshMarket(c, rng);
  if (c.md === Math.floor(total / 2) + 1) aiTransferWindow(c, rng, 'invierno', leaguePositions(c));

  if (c.md > total) {
    c.events = [];
    finishSeason(c, rng);
    return;
  }
  maybeIncomingOffer(c, rng);
  maybeTriggerEvent(c, rng, c.difficulty === 'dificil' ? 0.65 : c.difficulty === 'facil' ? 0.5 : 0.58);
  if (c.md > 5 && c.board.confidence < sackLine(c)) {
    sack(c, `La junta ha perdido la confianza en ti (${Math.round(c.board.confidence)}/100) tras la jornada ${c.md - 1}.`, rng);
  }
}
