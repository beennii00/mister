// Cierre de temporada y transición a la siguiente.
import type { Career, Division, Player, Position, SeasonDecision, SeasonSummary } from './types';
import { DIFFICULTY, DIVISION_NAME, POSITION_LABEL, boardTrait, emptySeason, makePlayer, assignNumbers, profile, roundMoney } from './data';
import { DIVISIONS, OBJ_STEPS, club, divisionClubs, lcFirst, objectiveText, seasonFixtures, table, userClub, userDivision } from './league';
import { hasFacility, pickIdol, progressFacilities } from './club';
import { autoRenewIds, meritOffer, sack, sackLine, switchClub } from './jobs';
import { createCups, cupRun } from './cups';
import { clubStrength } from './team';
import { makeRng, clamp, type Rng } from './rng';
import { addNews, board, ensureLineup, fans, finances, fmtMoney, markSeasonStart, money } from './common';
import { seasonStoryText } from './narrative';
import { MIN_SQUAD, generateMarket, maybeIncomingOffer, renewalTerms, squadRef } from './transfers';
import { newChallenges } from './progression';
import { closeSeasonPromises, memoryFacts, remember, renewBlocker, stanceOf } from './promises';

export const PRIZES = [12, 9, 7, 5.5, 4.5, 3.5, 3, 2.5, 2, 1.5].map((m) => m * 1_000_000);
/** Los premios por posición bajan mucho con cada escalón. */
const PRIZE_DIV: Record<Division, number> = { 1: 1, 2: 0.3, 3: 0.08 };

/** Posición de cada club dentro de su división. */
export function leaguePositions(c: Career): Map<string, number> {
  return new Map(DIVISIONS.flatMap((d) => table(c, d).map((r, i) => [r.clubId, i + 1] as [string, number])));
}

/** Quién sube y quién baja en cada frontera de la pirámide. */
export function movements(c: Career) {
  return {
    relegated: table(c, 1).slice(-2).map((r) => r.clubId),   // 1ª → 2ª
    promoted: table(c, 2).slice(0, 2).map((r) => r.clubId),   // 2ª → 1ª
    down2: table(c, 2).slice(-2).map((r) => r.clubId),       // 2ª → 3ª
    up3: table(c, 3).slice(0, 2).map((r) => r.clubId),       // 3ª → 2ª
  };
}

function develop(p: Player, rng: Rng, penalty: number) {
  const mf = clamp(p.season.apps / 11, 0, 1);
  let g: number;
  if (p.age <= 23) g = (p.pot - p.ovr) * (0.12 + 0.18 * mf) + rng.normal(0, 1.1) - penalty;
  else if (p.age <= 28) g = Math.max(0, p.pot - p.ovr) * 0.35 + rng.normal(0.2, 0.9);
  else if (p.age <= 31) g = rng.normal(-0.6, 1);
  else g = -(p.age - 30) * 0.7 + rng.normal(0, 1);
  g = Math.round(g);
  if (p.age <= 23) g = clamp(g, -1, Math.max(1, p.pot - p.ovr + 1));
  p.ovr = clamp(p.ovr + g, 40, 94);
  p.pot = p.age >= 30 ? p.ovr : Math.max(p.pot, p.ovr);
}

/** Se ejecuta tras la última jornada: evalúa objetivos, premios y desarrollo. */
export function finishSeason(c: Career, rng: Rng) {
  closeSeasonPromises(c, rng);
  const div = userDivision(c);
  const tbl = table(c);
  const pos = tbl.findIndex((r) => r.clubId === c.clubId) + 1;
  const row = tbl[pos - 1];
  const me = userClub(c);
  const fin = finances(c);
  const met = pos <= c.board.target;
  const prize = roundMoney((PRIZES[pos - 1] ?? PRIZES[PRIZES.length - 1]) * PRIZE_DIV[div]);
  const bonus = met ? roundMoney(fin.bonus * c.mods.bonusMult) : 0;
  const sponsorPenalty = met ? 0 : c.mods.sponsorClause;

  const scorer = [...me.squad].sort((a, b) => b.season.goals - a.season.goals)[0];
  const best = me.squad.filter((p) => p.season.apps >= 6).sort((a, b) => b.season.ratingSum / b.season.apps - a.season.ratingSum / a.season.apps)[0];

  // Desarrollo de todos los jugadores de la liga
  const before = new Map(me.squad.map((p) => [p.id, p.ovr]));
  for (const cl of c.clubs) for (const p of cl.squad) develop(p, rng, cl.id === c.clubId && c.mods.staffCuts ? 1 : 0);
  const changes = me.squad
    .map((p) => ({ name: p.name, age: p.age, from: before.get(p.id)!, to: p.ovr }))
    .filter((x) => x.to !== x.from)
    .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from))
    .slice(0, 8);
  const breakout = changes.filter((x) => x.age <= 23 && x.to > x.from).sort((a, b) => b.to - b.from - (a.to - a.from))[0];

  money(c, prize, `Premio por la ${pos}ª posición`);
  if (bonus) money(c, bonus, 'Prima por objetivo cumplido');
  if (sponsorPenalty) money(c, -sponsorPenalty, 'Cláusula de patrocinio');

  const boardDelta = met ? 10 + (pos < c.board.target ? 6 : 0) : -(pos - c.board.target) * 5;
  board(c, boardDelta);
  if (div === 1 && pos <= 3) c.stats.top3++;
  if (div === 1 && pos === 1) c.stats.titles++;
  if (pos < c.board.target) c.stats.overObjective++;
  if (c.clubId === 'sierranegra' && div === 1 && pos <= tbl.length / 2) c.stats.midTableSierra++;
  c.stats.seasonsDone++;

  // Ascensos y descensos en los tres escalones
  const { relegated, promoted, down2, up3 } = movements(c);
  const down = (div === 1 && relegated.includes(c.clubId)) || (div === 2 && down2.includes(c.clubId));
  const up = (div === 2 && promoted.includes(c.clubId)) || (div === 3 && up3.includes(c.clubId));
  const bottomOfTercera = div === 3 && pos > tbl.length - 2;
  const cupRuns = c.cups.map((cup) => cupRun(c, cup)).filter((x) => !!x);
  const yearLabel = `${c.year}/${String((c.year + 1) % 100).padStart(2, '0')}`;
  const facts = {
    club: me.name, mister: c.manager, temporada: yearLabel, posicion: pos, objetivo: objectiveText(c), cumplido: met,
    puntos: row.pts, campeon: club(c, tbl[0].clubId).name,
    maximoGoleador: scorer?.season.goals ? scorer.name : undefined, golesGoleador: scorer?.season.goals,
    revelacion: breakout?.name, premio: fmtMoney(prize + bonus),
  };
  const story = seasonStoryText(facts, rng);
  const summary: SeasonSummary = {
    season: c.season, year: c.year, position: pos, target: c.board.target, met, points: row.pts,
    w: row.w, d: row.d, l: row.l, gf: row.gf, ga: row.ga, prize, bonus, sponsorPenalty,
    topScorer: scorer?.season.goals ? { name: scorer.name, goals: scorer.season.goals } : undefined,
    bestPlayer: best ? { name: best.name, avg: Math.round((best.season.ratingSum / best.season.apps) * 100) / 100 } : undefined,
    breakout: breakout ? { name: breakout.name, from: breakout.from, to: breakout.to, age: breakout.age } : undefined,
    champion: tbl[0].clubId, relegated, promoted, down2, up3, division: div, clubId: c.clubId, club: me.name, cupRuns, boardDelta, changes,
    decisions: keyDecisions(c.seasonLog.decisions ?? []),
    story: { id: `t${c.season}`, title: story.title, body: story.body, ai: false },
  };
  c.pendingSeason = summary;
  c.narratives.push({
    id: `r-t${c.season}`, kind: 'temporada', target: 'season', targetId: summary.story.id,
    facts: { ...facts, victorias: row.w, empates: row.d, derrotas: row.l, golesFavor: row.gf, golesContra: row.ga, mejorJugador: summary.bestPlayer?.name, confianzaJunta: Math.round(c.board.confidence), descendidos: relegated.map((id) => club(c, id).name), ascendidos: promoted.map((id) => club(c, id).name), division: DIVISION_NAME[div], ascenso: up, descenso: down, memoria: memoryFacts(c) },
  });
  addNews(c, 'temporada', story, met ? 'pos' : 'neg');

  const above = DIVISION_NAME[(div - 1) as Division], below = DIVISION_NAME[(div + 1) as Division];
  const hito = (text: string, tone: 'pos' | 'neg') => remember(c, { subjectId: 'aficion', subjectName: `la afición del ${me.name}`, tone, kind: 'hito', clubId: me.id, weight: 3, text });
  if (pos === 1) hito(`${c.manager} ganó la ${DIVISION_NAME[div]} con el ${me.name} en la temporada ${c.season}.`, 'pos');
  else if (up) hito(`${c.manager} subió al ${me.name} a ${above} en la temporada ${c.season}.`, 'pos');
  if (down) hito(`El ${me.name} bajó a ${below} con ${c.manager} en la temporada ${c.season}.`, 'neg');
  if (up) {
    c.stats.promotions++;
    board(c, 12);
    fans(c, 10);
    addNews(c, 'temporada', { title: `¡${me.name} sube a ${above}!`, body: `${me.name} termina ${pos}º en ${DIVISION_NAME[div]} y certifica el ascenso. La ciudad se echa a la calle y la junta ya piensa en ${above}.` }, 'pos');
  }
  // Bajar ya no es el despido automático: la junta decide según la confianza que le queda.
  // En el fondo de Tercera el cese es directo, salvo en el primer año con el club: entonces se trata como un descenso.
  const graceYear = bottomOfTercera && firstSeasonWithClub(c);
  if (down || graceYear) board(c, -10);
  if (bottomOfTercera && !graceYear) {
    sack(c, `${me.name} acaba en el fondo de Tercera. La junta te cesa.`, rng);
  } else if (graceYear && c.board.confidence < sackLine(c)) {
    sack(c, `${me.name} acaba en el fondo de Tercera y la junta ya no confía en ti (confianza ${Math.round(c.board.confidence)}/100).`, rng);
  } else if (down && c.board.confidence < sackLine(c)) {
    sack(c, `${me.name} ha descendido a ${below}. La junta prescinde de tus servicios.`, rng);
  } else if (c.board.confidence < sackLine(c)) {
    sack(c, `Temporada por debajo de lo exigido: la junta te destituye (confianza ${Math.round(c.board.confidence)}/100).`, rng);
  } else {
    c.phase = 'season_end';
    c.jobOffers = [];
    if (graceYear) addNews(c, 'junta', { title: `${me.name} acaba en el fondo de Tercera, pero la junta da otra oportunidad a ${c.manager}`, body: `Primer año de proyecto y última plaza: el consejo traga saliva y mantiene al míster. Si el curso que viene vuelve a acabar en los dos últimos puestos, no habrá más paciencia.` }, 'neg');
    if (down) addNews(c, 'junta', { title: `${me.name} baja a ${below}, pero la junta mantiene a ${c.manager}`, body: `El descenso duele, pero el consejo confía en el proyecto. Objetivo para el próximo curso: volver a ${DIVISION_NAME[div]} cuanto antes.` }, 'neg');
    // Una gran temporada atrae miradas: puede llegar una oferta tentadora de un club superior
    if ((pos === 1 || up || pos <= c.board.target - 2) && c.balance >= 0) {
      const offer = meritOffer(c, rng, (up ? div - 1 : div) as Division);
      if (offer) c.jobOffers = [offer];
    }
  }
}

/**
 * Confianza de la junta al empezar el curso. Las buenas temporadas conservan su crédito (hasta 85); tras una mala, la junta
 * solo recupera una cuarta parte de lo perdido hasta 60, con un suelo de diez puntos sobre la línea de corte.
 * Antes se subía siempre a 45: una temporada desastrosa no tenía consecuencias en la siguiente.
 */
export function seasonStartConfidence(confidence: number, line: number): number {
  if (confidence >= 60) return Math.min(85, confidence);
  return Math.round(Math.max(line + 10, confidence + (60 - confidence) * 0.25));
}

/** Las decisiones que marcaron el curso: las de más consecuencias (a igualdad, las más recientes), en orden cronológico. */
export const keyDecisions = (list: SeasonDecision[], n = 4) =>
  [...list].sort((a, b) => b.weight - a.weight || b.md - a.md).slice(0, n).sort((a, b) => a.md - b.md);

/** ¿Es la primera temporada del míster en este club? (las temporadas cerradas con él están en el historial) */
export const firstSeasonWithClub = (c: Career) => !c.history.some((h) => h.clubId === c.clubId);

/** Probabilidad de retirarse al empezar la temporada con esta edad (ya cumplida). */
export const retireChance = (age: number) => (age >= 34 ? Math.min(1, (age - 33) * 0.25) : 0);
/** Canteranos que suben del filial cada verano. */
export const YOUTH_PER_SEASON = 2;

export const expiringPlayers = (c: Career) => userClub(c).squad.filter((p) => p.contract <= 1 && !p.loan);

const NEEDS: Record<Position, number> = { POR: 2, DFC: 4, LAT: 3, MCD: 2, MC: 3, MCO: 1, EXT: 3, DC: 3 };

export function targetFromStrength(c: Career): number {
  const div = userDivision(c);
  const ranks = divisionClubs(c, div).map((x) => ({ id: x.id, s: clubStrength(x.squad, x.formation) })).sort((a, b) => b.s - a.s);
  const rank = ranks.findIndex((x) => x.id === c.clubId) + 1;
  if (div > 1) return rank === 1 ? 1 : rank <= 2 ? 2 : rank <= 4 ? 4 : rank <= 6 ? 6 : 8;
  return rank === 1 ? 1 : rank <= 3 ? 3 : rank <= 4 ? 4 : rank <= 6 ? 6 : 8;
}

/** La junta solo endurece el objetivo un escalón por temporada; relajarlo sí puede de golpe. Tras cambiar de división o de club, se parte de cero. */
export function nextObjective(c: Career): number {
  const byRank = targetFromStrength(c);
  const div = userDivision(c);
  const last = c.history.at(-1);
  if ((last?.division ?? 1) !== div || (last?.clubId && last.clubId !== c.clubId)) return byRank;
  const steps = OBJ_STEPS[div];
  const prev = c.board.originalTarget;
  const iPrev = steps.findIndex((x) => x >= prev);
  const iRank = steps.indexOf(byRank);
  return iPrev >= 0 && iRank < iPrev ? steps[Math.max(0, iPrev - 1)] : byRank;
}

/**
 * Mercado de la IA: en verano los rivales cambian de nivel, venden y fichan;
 * en invierno se refuerzan sobre todo los que están abajo. Devuelve los fichajes más llamativos.
 */
export function aiTransferWindow(c: Career, rng: Rng, window: 'verano' | 'invierno', positions: Map<string, number>) {
  const headlines: { club: string; text: string; ovr: number }[] = [];
  for (const cl of c.clubs) {
    if (cl.id === c.clubId) continue;
    const n = divisionClubs(c, cl.division).length;
    const pos = positions.get(cl.id) ?? Math.ceil(n / 2);
    if (window === 'verano') {
      // Un recién ascendido se refuerza para competir; un descendido pierde nivel
      const home = profile(cl.id).division ?? 1;
      const target = profile(cl.id).base + DIFFICULTY[c.difficulty].ai + (home - cl.division) * 3;
      const drift = (target - cl.base) * 0.35 + rng.normal(0, 1) + (pos <= 3 ? 0.8 : pos >= n - 2 ? -0.6 : 0);
      cl.base = clamp(Math.round(cl.base + drift), target - 4, target + 4);
      if (rng.chance(0.25)) {
        const star = [...cl.squad].sort((a, b) => b.ovr - a.ovr)[0];
        if (star && star.age <= 30) {
          cl.squad = cl.squad.filter((p) => p !== star);
          headlines.push({ club: cl.name, text: `${cl.name} vende a ${star.name} (${star.ovr}) al extranjero`, ovr: star.ovr + 2 });
        }
      }
    }
    const signings = window === 'verano' ? rng.int(1, 3) : pos >= n - 2 ? 1 : rng.chance(0.2) ? 1 : 0;
    for (let i = 0; i < signings; i++) {
      // Refuerza el puesto donde su mejor jugador está más lejos de su nivel
      const need = (Object.keys(NEEDS) as Position[])
        .map((p) => ({ p, best: Math.max(0, ...cl.squad.filter((x) => x.pos === p).map((x) => x.ovr)) }))
        .sort((a, b) => a.best - b.best)[0].p;
      const ovr = cl.base + rng.int(-3, 2);
      const signing = makePlayer(rng, { pos: need, age: rng.int(22, 29), ovr, pot: ovr + rng.int(0, 3) });
      if (cl.squad.length >= 25) {
        const worst = [...cl.squad].sort((a, b) => a.ovr - b.ovr || b.age - a.age)[0];
        cl.squad = cl.squad.filter((p) => p !== worst);
      }
      cl.squad.push(signing);
      headlines.push({ club: cl.name, text: `${cl.name} ficha a ${signing.name} (${POSITION_LABEL[need].toLowerCase()}, ${signing.ovr})`, ovr: signing.ovr });
    }
    assignNumbers(cl.squad);
  }
  const top = headlines.sort((a, b) => b.ovr - a.ovr).slice(0, 4);
  if (top.length) {
    addNews(c, 'mercado', {
      title: window === 'verano' ? 'Así se refuerzan tus rivales este verano' : 'Mercado de invierno: los de abajo mueven ficha',
      body: top.map((h) => h.text).join('.\n\n') + '.',
    }, 'neu');
  }
  return top;
}

/**
 * Arranca la temporada siguiente. Con `newClubId` el míster acepta antes una de las ofertas sobre la mesa
 * (por mérito o, tras un cese, de emergencia): la plantilla nueva renueva a los que rinden.
 */
export function startNextSeason(career: Career, renewIds: string[], newClubId?: string): Career {
  if ((career.phase !== 'season_end' && career.phase !== 'unemployed') || !career.pendingSeason) return career;
  if (career.phase === 'unemployed' && !newClubId) return career;
  if (newClubId && !career.jobOffers.some((o) => o.clubId === newClubId)) return career;
  const c = structuredClone(career);
  const rng = makeRng(c.seed);
  const finalPos = leaguePositions(c);
  const summary = c.pendingSeason!;
  c.history.push(summary);
  const moves = movements(c);
  const { relegated, down2, up3 } = { ...moves, ...summary };
  const promoted = summary.promoted ?? moves.promoted;
  c.pendingSeason = undefined;
  if (newClubId) {
    switchClub(c, newClubId, c.jobOffers.find((o) => o.clubId === newClubId)!.target, false);
    renewIds = autoRenewIds(c);
  }
  c.jobOffers = [];
  const idolBefore = c.idolId;

  // Envejecimiento, contratos y retiradas
  for (const cl of c.clubs) {
    const isUser = cl.id === c.clubId;
    const leaving = new Map<Player, 'libre' | 'retiro' | 'cesion'>();
    for (const p of cl.squad) {
      // Los cedidos vuelven a su club (también los que dejó el míster en un banquillo anterior)
      if (p.loan) { leaving.set(p, 'cesion'); continue; }
      if (isUser && p.contract <= 1) {
        if (renewIds.includes(p.id) && !renewBlocker(c, p)) { const t = renewalTerms(p, stanceOf(c, p.id)); p.wage = t.wage; p.contract = t.years; if (p.id === idolBefore) fans(c, 4); }
        else { leaving.set(p, 'libre'); continue; }
      } else if (p.contract <= 1) p.contract = rng.int(2, 4);
      else p.contract--;
      p.age++;
      p.season = emptySeason();
      p.startOvr = p.ovr;
      p.morale = Math.round(65 + (p.morale - 65) * 0.5);
      p.form = 6.5;
      p.fitness = 100;
      delete p.out;
      if (p.age >= 34 && rng.chance(retireChance(p.age))) leaving.set(p, 'retiro');
    }
    cl.squad = cl.squad.filter((p) => !leaving.has(p));
    if (isUser) {
      for (const [p, why] of leaving) {
        if (why === 'cesion') { addNews(c, 'mercado', { title: `${p.name} vuelve al ${p.loan!.from}`, body: `Termina la cesión de ${p.name}. El ${p.loan!.from} recupera a su jugador tras una temporada en ${cl.name}.` }, 'neu'); continue; }
        addNews(c, 'vestuario', why === 'retiro'
          ? { title: `${p.name} cuelga las botas`, body: `A los ${p.age} años, ${p.name} pone fin a su carrera. El club le despide con un homenaje en ${cl.stadium}.` }
          : { title: `${p.name} se despide del club`, body: `${p.name} termina contrato y abandona ${cl.name} con la carta de libertad. Gracias por todo.` }, 'neu');
      }
    } else {
      // La IA rellena su plantilla con fichajes de su nivel
      while (cl.squad.length < 22) {
        const pos = (Object.keys(NEEDS) as Position[]).sort((a, b) => cl.squad.filter((p) => p.pos === a).length - NEEDS[a] - (cl.squad.filter((p) => p.pos === b).length - NEEDS[b]))[0];
        const age = rng.int(19, 29);
        cl.squad.push(makePlayer(rng, { pos, age, ovr: cl.base + rng.int(-6, 2), pot: cl.base + rng.int(-2, 6) }));
      }
      assignNumbers(cl.squad);
    }
  }

  // Ascensos y descensos: los clubes cambian de división con sus plantillas
  for (const id of relegated) club(c, id).division = 2;
  for (const id of promoted) club(c, id).division = 1;
  for (const id of down2 ?? []) club(c, id).division = 3;
  for (const id of up3 ?? []) club(c, id).division = 2;
  const names = (ids: string[]) => ids.map((id) => club(c, id).name).join(' y ');
  addNews(c, 'liga', {
    title: `${names(promoted)} suben a Primera`,
    body: `${names(relegated)} bajan a Segunda. ${names(promoted)} ocupan su lugar con hambre y plantillas por construir.`,
  }, 'neu');
  if (up3?.length) {
    addNews(c, 'liga', {
      title: `${names(up3)} salen del barro y suben a Segunda`,
      body: `${names(down2 ?? [])} caen a Tercera. ${names(up3)} dan el salto desde la Tercera Regional.`,
    }, 'neu');
  }
  aiTransferWindow(c, rng, 'verano', finalPos);

  // Cantera
  const me = userClub(c);
  const ref = squadRef(me.squad);
  const academyBonus = (c.perks.includes('cantera') ? 6 : 0) + (c.clubId === 'puertoclaro' ? 4 : 0)
    + (boardTrait(c.clubId) === 'canterano' ? 4 : 0) + (hasFacility(c, 'residencia') ? 4 : 0);
  // Si la plantilla se ha quedado corta (fin de contratos, retiradas o cesiones que acaban), la cantera tapa los huecos
  const short = Math.max(0, MIN_SQUAD - me.squad.length - YOUTH_PER_SEASON);
  const shortest = () => (Object.keys(NEEDS) as Position[]).sort((a, b) => me.squad.filter((p) => p.pos === a).length - NEEDS[a] - (me.squad.filter((p) => p.pos === b).length - NEEDS[b]))[0];
  const youth = Array.from({ length: YOUTH_PER_SEASON + short }, (_, i) => {
    const ovr = Math.max(45, ref - rng.int(12, 18) + (hasFacility(c, 'residencia') ? 2 : 0));
    const p = makePlayer(rng, { pos: i >= YOUTH_PER_SEASON ? shortest() : rng.pick(['DFC', 'LAT', 'MC', 'MCO', 'EXT', 'DC', 'POR', 'MCD'] as Position[]), age: rng.int(16, 17), ovr, pot: Math.min(92, ovr + rng.int(10, 28) + academyBonus), academy: true, nat: 'ESP' });
    p.contract = 3;
    if (i >= YOUTH_PER_SEASON) me.squad.push(p); // cuenta para el siguiente hueco
    return p;
  });
  me.squad.push(...youth.slice(0, YOUTH_PER_SEASON));
  assignNumbers(me.squad);
  // El ídolo sigue si sigue en el club; si no, la grada elige a otro
  if (!me.squad.some((p) => p.id === c.idolId)) c.idolId = pickIdol(me.squad);
  addNews(c, 'cantera', {
    title: `La cantera presenta a ${youth.map((p) => p.name).join(' y ')}`,
    body: youth.map((p) => `${p.name} (${p.age} años, ${p.pos}): media ${p.ovr}, los técnicos le ven techo de ${p.pot}.`).join('\n\n'),
  }, 'pos');

  // Nueva temporada
  c.season++;
  c.year++;
  c.md = 1;
  c.phase = 'season';
  progressFacilities(c);
  c.results = [];
  c.fixtures = seasonFixtures(c.clubs, rng, c.season);
  c.board.target = nextObjective(c);
  c.board.originalTarget = c.board.target;
  c.board.confidence = seasonStartConfidence(c.board.confidence, sackLine(c));
  c.mods = { ...c.mods, staffCuts: false, sponsorClause: 0, oppBoost: 0, pressBold: false, bonusMult: 1, cupBonus: 0 };
  c.seasonLog = { beatLeader: 0, boldPress: 0 };
  c.events = [];
  c.dilemmas = [];  // escritos con el contexto de la temporada que acaba (racha, puesto, rivales)
  c.offers = [];
  c.challenges = newChallenges(c, rng);
  c.market = generateMarket(c, rng);
  Object.assign(c, createCups(c, rng));
  const star = [...me.squad].sort((a, b) => b.ovr - a.ovr)[0];
  if (star) maybeIncomingOffer(c, rng, true, star.id, rng.float(1.1, 1.4));
  ensureLineup(c);
  markSeasonStart(c);
  addNews(c, 'junta', {
    title: `Temporada ${c.year}/${String((c.year + 1) % 100).padStart(2, '0')}: la junta fija el objetivo`,
    body: `Nuevo curso, nuevas exigencias. El consejo de ${me.name} pide a ${c.manager}: ${lcFirst(objectiveText(c))}. Caja disponible: ${fmtMoney(c.balance)}. Confianza de la junta: ${Math.round(c.board.confidence)}/100.`,
  }, 'neu', { kind: 'noticia', facts: { tema: 'mensaje de la junta al inicio de temporada', club: me.name, mister: c.manager, objetivo: objectiveText(c), caja: fmtMoney(c.balance), confianzaJunta: Math.round(c.board.confidence), temporadaAnterior: c.history.at(-1) && { posicion: c.history.at(-1)!.position, cumplido: c.history.at(-1)!.met } } });
  c.seed = rng.state;
  return c;
}

/** Aceptar un banquillo: a mitad de temporada, el cambio es inmediato; al final, arranca la temporada con el club nuevo. */
export function acceptJob(career: Career, clubId: string): Career {
  const offer = career.jobOffers.find((o) => o.clubId === clubId);
  if (!offer) return career;
  if (career.pendingSeason) return startNextSeason(career, [], clubId);
  const c = structuredClone(career);
  const rng = makeRng(c.seed);
  switchClub(c, clubId, offer.target, true);
  c.phase = 'season';
  c.results = [];
  c.market = generateMarket(c, rng);
  c.challenges = newChallenges(c, rng);
  ensureLineup(c);
  c.seed = rng.state;
  return c;
}
