// Orquestación de la carrera: creación, jornadas y consecuencias.
import type { Career, Club, Difficulty, HalftimeChange, LiveMatch, MatchResult, Player } from './types';
import { DIFFICULTY, INITIAL_LEAGUE, RESERVE, makeClub, profile, roundMoney } from './data';
import { club, makeFixtures, nextFixture, objectiveLabel, positionOf, table, totalMatchdays, userClub } from './league';
import { APPROACHES, autoLineup, clubStrength } from './team';
import { aiApproach, applyHalftime, autoHalftime, buildSheet, finishMatch, playMinutes, simulateMatch, startMatch, type MatchClubs, type Side } from './sim';
import { makeRng, clamp, type Rng } from './rng';
import { addNews, board, ensureLineup, fans, finances, fmtMoney, money, wageBill } from './common';
import { breakoutText, financeText, leaderText, matchReport, moodFrom, type MatchFacts } from './narrative';
import { generateMarket, maybeIncomingOffer } from './transfers';
import { maybeTriggerEvent } from './events';
import { checkChallenges, newChallenges } from './progression';
import { aiTransferWindow, finishSeason } from './season';
import { memoryFacts, trackPromises } from './promises';

export { SCHEMA as SAVE_VERSION } from './migrations';
import { SCHEMA } from './migrations';

export interface NewCareerOptions { manager: string; clubId: string; difficulty: Difficulty; seed: number; daily?: boolean; perks?: string[] }

export function createCareer(o: NewCareerOptions): Career {
  const rng = makeRng(o.seed);
  const diff = DIFFICULTY[o.difficulty];
  const perks = o.perks ?? [];
  const fin = profile(o.clubId).playable!;
  const clubs = INITIAL_LEAGUE.map((id) => makeClub(rng, id, diff.ai));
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
    reserveClubs: [...RESERVE],
    fixtures: makeFixtures(clubs.map((x) => x.id), rng, 1),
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
    stats: { wins: 0, draws: 0, losses: 0, streak: 0, unbeaten: 0, bestStreak: 0, signedU21: 0, profitSales: 0, bigWins: 0, top3: 0, titles: 0, overObjective: 0, seasonsDone: 0, maxBalance: balance, midTableSierra: 0 },
    seasonLog: { beatLeader: 0, boldPress: 0 },
    mods: { loanPerMd: 0, loanLeft: 0, staffCuts: false, sponsorClause: 0, oppBoost: 0, pressBold: false, bonusMult: 1, stadiumNamed: false, devPlans: {} },
    history: [],
    narratives: [],
    perks,
    promises: [],
    memories: [],
    credibility: 70,
  };
  ensureLineup(c);
  c.market = generateMarket(c, rng);
  c.challenges = newChallenges(c, rng);
  const cl = userClub(c);
  const welcome = {
    title: `${c.manager}, nuevo entrenador de ${cl.name}`,
    body: `${cl.name} ha presentado a ${c.manager} como nuevo míster. La junta le exige un objetivo claro: ${objectiveLabel(c.board.target).toLowerCase()}. Presupuesto disponible: ${fmtMoney(balance)}.\n\n«${fin.story}»`,
    quote: { text: 'Vengo a trabajar, no a prometer. El escudo merece un equipo que compita cada domingo.', by: c.manager },
  };
  addNews(c, 'junta', welcome, 'neu', {
    kind: 'noticia',
    facts: { tema: 'presentación del nuevo entrenador', club: cl.name, mister: c.manager, ciudad: cl.city, estadio: cl.stadium, objetivo: objectiveLabel(c.board.target), presupuesto: fmtMoney(balance), historia: fin.story, dificultad: diff.label },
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
    const apFatigue = (APPROACHES[ap1].fatigue + APPROACHES[ap2].fatigue) / 2;
    for (const p of cl.squad) {
      const rating = r.ratings.find((x) => x.id === p.id && x.side === side);
      p.morale = clamp(p.morale + (res === 'W' ? 3 : res === 'L' ? -3 : 0), 5, 100);
      if (!rating || !(starters.has(p.id) || subIn.has(p.id))) {
        if (isUser && !p.out) p.morale = clamp(p.morale - (p.personality === 'ambicioso' ? 3 : p.personality === 'tranquilo' ? 0 : 1), p.personality === 'leal' ? 30 : 5, 100);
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
    if (e.type === 'lesion') p.out = { kind: 'lesion', matches: e.matches ?? 1 };
    if (e.type === 'roja') { p.season.red++; p.out = { kind: 'sancion', matches: 1 }; }
    if (e.type === 'amarilla') {
      p.season.yellow++;
      if (p.season.yellow % 5 === 0 && !p.out) p.out = { kind: 'sancion', matches: 1 };
    }
  }
}

/** Desgaste físico de un partido según el planteamiento y la parte jugada (0-1). La pantalla del descanso usa la misma cuenta. */
export function matchFatigue(p: Pick<Player, 'age' | 'personality'>, approachFatigue: number, part: number) {
  return (19 + approachFatigue + (p.age > 30 ? 3 : 0) - (p.personality === 'profesional' ? 3 : 0)) * (0.4 + 0.6 * part);
}

export interface MatchdayOutcome { career: Career; result: MatchResult }

export const matchClubs = (c: Career, live: LiveMatch): MatchClubs => ({ home: club(c, live.home.clubId), away: club(c, live.away.clubId) });
export const userSide = (c: Career, live: LiveMatch): Side => (live.home.clubId === c.clubId ? 'home' : 'away');

/** Primera parte del partido del usuario. El estado queda guardado en `pendingMatch` hasta el descanso. */
export function kickoffMatchday(career: Career): { career: Career; live: LiveMatch } {
  const c = structuredClone(career);
  return { career: c, live: kickoffInPlace(c) };
}

function kickoffInPlace(c: Career): LiveMatch {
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
  const live = startMatch(sheet(H, A, true), sheet(A, H, false), rng, { season: c.season, md: c.md, fixtureId: f.id });
  const clubs = { home: H, away: A };
  playMinutes(live, clubs, rng, 45);
  // El rival decide su descanso antes que tú: verás sus cambios al elegir los tuyos.
  const ai: Side = f.home === c.clubId ? 'away' : 'home';
  applyHalftime(live, clubs, ai, autoHalftime(live, clubs, ai));
  c.pendingMatch = { live, rngState: rng.state };
  return live;
}

/** Descanso + segunda parte + resto de la jornada. */
export function resumeMatchday(career: Career, change: HalftimeChange): MatchdayOutcome {
  if (!career.pendingMatch) throw new Error('No hay ningún partido en el descanso.');
  return resumeInPlace(structuredClone(career), change);
}

function resumeInPlace(c: Career, change: HalftimeChange): MatchdayOutcome {
  const { live, rngState } = c.pendingMatch!;
  const rng = makeRng(rngState);
  const clubs = matchClubs(c, live);
  applyHalftime(live, clubs, userSide(c, live), change);
  playMinutes(live, clubs, rng, live.end);
  const userRes = finishMatch(live, clubs, rng);
  delete c.pendingMatch;
  return completeMatchday(c, userRes, rng);
}

/** Jornada completa sin pausa (simulación rápida, tests): el descanso se decide automáticamente. */
export function playMatchday(career: Career, halftime: 'auto' | HalftimeChange = 'auto'): MatchdayOutcome {
  const c = structuredClone(career); // una sola copia para toda la jornada
  const live = kickoffInPlace(c);
  const change = halftime === 'auto' ? autoHalftime(live, matchClubs(c, live), userSide(c, live)) : halftime;
  return resumeInPlace(c, change);
}

export interface QuickSim { career: Career; results: MatchResult[]; stop: 'decision' | 'offer' | 'season_end' | 'fired' | 'limit' }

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

function completeMatchday(c: Career, userRes: MatchResult, rng: Rng): MatchdayOutcome {
  const before = table(c);
  const leaderId = c.md > 1 ? before[0].clubId : undefined;
  const strength = new Map(c.clubs.map((x) => [x.id, clubStrength(x.squad, x.formation)]));
  const wasOut = new Set(c.clubs.flatMap((x) => x.squad.filter((p) => p.out).map((p) => p.id)));

  const uf = c.fixtures.find((f) => f.id === userRes.fixtureId)!;
  uf.result = { hg: userRes.hg, ag: userRes.ag };
  applyMatch(c, userRes, club(c, uf.home), club(c, uf.away));
  c.results.push(userRes);

  for (const f of c.fixtures.filter((x) => x.md === c.md && x.id !== uf.id)) {
    const H = club(c, f.home), A = club(c, f.away);
    const sheet = (cl: Club, opp: Club, isHome: boolean) =>
      buildSheet(cl, autoLineup(cl.squad, cl.formation), cl.formation, aiApproach(cl, strength.get(cl.id)!, strength.get(opp.id)!, isHome, rng));
    const r = simulateMatch(sheet(H, A, true), sheet(A, H, false), rng, { season: c.season, md: c.md, fixtureId: f.id });
    f.result = { hg: r.hg, ag: r.ag };
    applyMatch(c, r, H, A);
  }

  // Recuperación física, bajas cumplidas y moral de la IA
  for (const cl of c.clubs) {
    const isUser = cl.id === c.clubId;
    for (const p of cl.squad) {
      const rec = 0.55 - (isUser && c.mods.staffCuts ? 0.15 : 0);
      p.fitness = clamp(Math.round(p.fitness + (100 - p.fitness) * rec + (p.personality === 'profesional' ? 3 : 0)), 30, 100);
      if (p.out && wasOut.has(p.id)) {
        p.out.matches--;
        if (p.out.matches <= 0) delete p.out;
      }
      if (!isUser) p.morale = Math.round(60 + (p.morale - 60) * 0.9);
    }
  }

  postMatchUser(c, userRes, strength, leaderId, before[0]?.clubId, rng);
  if (c.phase === 'season') ensureLineup(c); // sustituye a lesionados y sancionados
  c.seed = rng.state;
  return { career: c, result: userRes };
}

function postMatchUser(c: Career, r: MatchResult, strength: Map<string, number>, leaderId: string | undefined, prevLeader: string | undefined, rng: Rng) {
  const me = userClub(c);
  const { home, gf, ga, res } = resultOf(r, c.clubId);
  const opp = club(c, home ? r.away : r.home);
  const s = c.stats;
  if (res === 'W') { s.wins++; s.streak = Math.max(0, s.streak) + 1; s.unbeaten++; }
  else if (res === 'L') { s.losses++; s.streak = Math.min(0, s.streak) - 1; s.unbeaten = 0; }
  else { s.draws++; s.streak = 0; s.unbeaten++; }
  s.bestStreak = Math.max(s.bestStreak, s.streak);
  if (res === 'W' && gf - ga >= 4) s.bigWins++;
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
  if (home) money(c, roundMoney(fin.gate * (0.7 + (c.fans / 100) * 0.45) * (c.mods.stadiumNamed ? 0.9 : 1)), `Taquilla J${c.md}`);
  money(c, roundMoney((fin.sponsor + fin.tv) / total), `TV y patrocinio J${c.md}`);
  money(c, -roundMoney(wageBill(c) / total), `Salarios J${c.md}`);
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

  // La palabra del míster: el motor comprueba cada promesa con lo que ha pasado en el campo
  trackPromises(c, r, rng);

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
    racha: c.stats.streak, posicion: pos, jornada: c.md, totalJornadas: total, objetivo: objectiveLabel(c.board.target), mister: c.manager,
    remontada: res === 'W' && trailed, golTardio: res !== 'L' && !!lastOurs && lastOurs.min >= 85,
    joyaGoleadora: young ? { jugador: young.name, edad: young.age, golesTemporada: young.season.goals } : undefined,
    confianzaJunta: Math.round(c.board.confidence), animo: mood,
    palabra: memoryFacts(c),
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
  if (c.md % 6 === 0) c.market = generateMarket(c, rng);
  if (c.md === Math.floor(total / 2) + 1) aiTransferWindow(c, rng, 'invierno', new Map(table(c).map((r, i) => [r.clubId, i + 1])));

  if (c.md > total) {
    c.events = [];
    finishSeason(c, rng);
    return;
  }
  maybeIncomingOffer(c, rng);
  maybeTriggerEvent(c, rng, c.difficulty === 'dificil' ? 0.65 : c.difficulty === 'facil' ? 0.5 : 0.58);
  if (c.md > 5 && c.board.confidence < DIFFICULTY[c.difficulty].sackAt) {
    c.phase = 'fired';
    c.firedReason = `La junta ha perdido la confianza en ti (${Math.round(c.board.confidence)}/100) tras la jornada ${c.md - 1}.`;
    c.events = [];
  }
}
