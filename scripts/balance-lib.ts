// Simulación de carreras con bots para medir el balance. La usan scripts/balance.ts (informe) y los tests.
// Los bots NO son personas: sirven para detectar extremos (clubes imposibles, caja sin uso, ceses injustos),
// no para predecir cómo jugará alguien. Limitaciones conocidas: no hacen promesas, no gestionan el descanso
// (usan el automático), no negocian contraofertas y fichan con una regla simple.
import { createCareer, playMatchday } from '../src/game/career';
import { availableChoices, resolveEvent } from '../src/game/events';
import { answerChat, replyOptions } from '../src/game/vestuario';
import { acceptJob, startNextSeason } from '../src/game/season';
import { autoRenewIds, sackLine } from '../src/game/jobs';
import { PROJECTS, officeAction, officeBlocker, projectBlocker, startProject } from '../src/game/club';
import { acceptOffer, buyPlayer, squadRef } from '../src/game/transfers';
import { playerValue } from '../src/game/data';
import { club, nextFixture, positionOf, table, totalMatchdays, userClub, userDivision } from '../src/game/league';
import { teamMorale } from '../src/game/common';
import type { Approach, Career, Difficulty, Division, GameEvent, ProjectKind } from '../src/game/types';

/** pasivo: no ficha ni toca nada · gestor: ficha, vende, renueva, construye y usa el despacho · táctico: gestor + contrarresta el estilo rival. */
export type Strategy = 'pasivo' | 'gestor' | 'tactico';
export const STRATEGIES: Strategy[] = ['pasivo', 'gestor', 'tactico'];

export type Outcome = 'sigue en su club' | 'cesado y recolocado' | 'carrera terminada' | 'retirado';

export interface Sacking { season: number; md: number; clubId: string; division: Division; position: number; target: number; near: boolean }
export interface SeasonRow { season: number; clubId: string; division: Division; position: number; target: number; met: boolean; up: boolean; down: boolean }

export interface CareerRun {
  clubId: string; seed: number; difficulty: Difficulty; strategy: Strategy; seasonsAsked: number;
  rows: SeasonRow[];            // temporadas cerradas (con el club que las terminó)
  sackings: Sacking[];
  clubChanges: number;          // por oferta de emergencia o por mérito
  outcome: Outcome;
  startClubBalanceS1: number | null;  // caja del club inicial al cerrar la primera temporada (null si no la terminó con él)
  finalBalance: number;
  matches: number; events: number;
}

// ——— Decisiones: una política sensata y común para todos los bots ———
const COUNTER: Record<Approach, Approach> = { ofensivo: 'contragolpe', defensivo: 'ofensivo', contragolpe: 'defensivo', equilibrado: 'equilibrado' };
const score = (tones: string[]) => tones.filter((t) => t === 'pos').length - tones.filter((t) => t === 'neg').length;

/** Elige opción: nunca promete (no sabría cumplir), no vende a su estrella por un evento y solo acepta objetivos que ya está cumpliendo. */
export function pickChoice(c: Career, ev: GameEvent): string {
  const all = availableChoices(c, ev);
  let options = all.filter((ch) => !ch.effects.some((e) => e.promise));
  if (ev.def === 'oferta_estrella') options = options.filter((ch) => ch.id !== 'aceptar');
  if (ev.def === 'junta_objetivo' && ev.data.mode === 'subir' && positionOf(c) > Number(ev.data.nt)) options = options.filter((ch) => ch.id !== 'aceptar');
  if (!options.length) options = all;
  return [...options].sort((a, b) => score(b.effects.map((e) => e.tone)) - score(a.effects.map((e) => e.tone)))[0].id;
}

function resolveAll(c: Career, run: CareerRun): Career {
  while (c.events.length) {
    const ev = c.events[0];
    run.events++;
    c = resolveEvent(c, ev.id, pickChoice(c, ev)).career;
  }
  // Los mensajes del vestuario se contestan con el mismo criterio (sin prometer nada)
  for (const id of Object.keys(c.chats ?? {})) {
    const opts = replyOptions(c, id).filter((o) => !o.disabled && !o.effects.some((e) => e.promise));
    if (opts.length) c = answerChat(c, id, [...opts].sort((a, b) => score(b.effects.map((e) => e.tone)) - score(a.effects.map((e) => e.tone)))[0].id).career;
  }
  return c;
}

// ——— Gestión del gestor y del táctico ———
const PROJECT_ORDER: ProjectKind[] = ['rendimiento', 'residencia', 'palcos', 'ampliacion', 'animacion'];

function manage(c: Career): Career {
  const me = userClub(c);
  const top3 = new Set([...me.squad].sort((a, b) => b.ovr - a.ovr).slice(0, 3).map((p) => p.id));
  // Vende si pagan bien y no es de los imprescindibles
  for (const o of [...c.offers]) {
    const p = userClub(c).squad.find((x) => x.id === o.playerId);
    if (p && !top3.has(p.id) && p.id !== c.idolId && o.amount >= playerValue(p) * 1.15) c = acceptOffer(c, o.id).career;
  }
  // Ficha una mejora si la caja aguanta el precio y el salario del resto de la temporada con colchón
  const cushion = Math.max(500_000, c.balance * 0.15);
  const left = Math.max(1, totalMatchdays(c) - c.md + 1) / totalMatchdays(c);
  const ref = squadRef(userClub(c).squad);
  const target = c.market
    .filter((m) => m.ovr >= ref + 2 && c.balance - m.price - m.wageDemand * left > cushion)
    .sort((a, b) => b.ovr - a.ovr || a.price - b.price)[0];
  if (target && userClub(c).squad.length < 26) {
    const r = buyPlayer(c, target.id, !target.hardened);
    c = r.career;
    if (!r.ok && c.market.some((m) => m.id === target.id && c.balance - m.price > cushion)) c = buyPlayer(c, target.id).career;
  }
  // Obras: una útil si sobra dinero
  if (!c.facilities.project) {
    const kind = PROJECT_ORDER.find((k) => !projectBlocker(c, k) && PROJECTS[k].cost(c) <= c.balance * 0.3);
    if (kind) c = startProject(c, kind).career;
  }
  // Despacho: margen si la junta aprieta; capitanes si el vestuario está bajo y la palabra vale
  if (!officeBlocker(c, 'margen') && c.board.confidence < sackLine(c) + 10 && c.credibility >= 40) c = officeAction(c, 'margen').career;
  else if (!officeBlocker(c, 'capitanes') && c.credibility >= 60 && teamMorale(userClub(c).squad) < 55) c = officeAction(c, 'capitanes').career;
  return c;
}

export interface RunOptions { clubId: string; seed: number; seasons: number; strategy: Strategy; difficulty?: Difficulty }

export function runCareer(o: RunOptions): CareerRun {
  const difficulty = o.difficulty ?? 'normal';
  let c = createCareer({ manager: 'Bot', clubId: o.clubId, difficulty, seed: o.seed });
  const run: CareerRun = {
    clubId: o.clubId, seed: o.seed, difficulty, strategy: o.strategy, seasonsAsked: o.seasons,
    rows: [], sackings: [], clubChanges: 0, outcome: 'sigue en su club', startClubBalanceS1: null, finalBalance: 0, matches: 0, events: 0,
  };
  while (c.season <= o.seasons) {
    if (c.phase === 'season') {
      c = resolveAll(c, run);
      if (c.phase !== 'season') continue;
      if (o.strategy !== 'pasivo') c = manage(c);
      if (o.strategy === 'tactico') {
        const f = nextFixture(c);
        if (f) userClub(c).approach = COUNTER[club(c, f.home === c.clubId ? f.away : f.home).style];
      }
      const before = { clubId: c.clubId, md: c.md, season: c.season, target: c.board.target };
      c = playMatchday(c).career;
      run.matches++;
      if (c.phase === 'unemployed' || c.phase === 'fired') {
        const sackedAtEnd = !!c.pendingSeason;
        const d = club(c, before.clubId).division;
        const pos = sackedAtEnd ? c.pendingSeason!.position : positionOf(c, before.clubId);
        const n = table(c, d).length;
        if (sackedAtEnd) recordSeason(run, c);
        run.sackings.push({ season: before.season, md: before.md, clubId: before.clubId, division: d, position: pos, target: before.target, near: pos <= before.target + 1 && pos <= n - 2 });
        if (c.phase === 'fired') { run.outcome = 'carrera terminada'; break; }
        // En el paro, el bot acepta la primera oferta (la de su división): la carrera sigue
        c = acceptJob(c, c.jobOffers[0].clubId);
        run.clubChanges++;
        continue;
      }
      if (c.phase === 'season_end') {
        recordSeason(run, c);
        if (c.season === 1 && c.clubId === o.clubId) run.startClubBalanceS1 = c.balance;
        if (c.season >= o.seasons) break;
        const merit = c.jobOffers.find((x) => x.kind === 'merito');
        if (merit) { c = startNextSeason(c, [], merit.clubId); run.clubChanges++; }
        else c = startNextSeason(c, autoRenewIds(c));
      }
    } else break;
  }
  if (run.outcome !== 'carrera terminada') run.outcome = run.sackings.length ? 'cesado y recolocado' : 'sigue en su club';
  run.finalBalance = c.balance;
  return run;
}

function recordSeason(run: CareerRun, c: Career) {
  const p = c.pendingSeason!;
  const d = (p.division ?? userDivision(c)) as Division;
  run.rows.push({
    season: p.season, clubId: p.clubId ?? c.clubId, division: d, position: p.position, target: p.target, met: p.met,
    up: (d === 2 && !!p.promoted?.includes(p.clubId ?? c.clubId)) || (d === 3 && !!p.up3?.includes(p.clubId ?? c.clubId)),
    down: (d === 1 && p.relegated.includes(p.clubId ?? c.clubId)) || (d === 2 && !!p.down2?.includes(p.clubId ?? c.clubId)),
  });
}

// ——— Resumen ———
export interface Summary {
  key: string; difficulty: Difficulty; clubId: string; division: Division; strategy: Strategy; runs: number;
  posT1: number | null; metT1: number; upT1: number; downT1: number;
  sackedAny: number; firstSackSeason: number | null; nearSackShare: number; ended: number; stillAtStart: number;
  cashS1: number | null; cashFinal: number; eventsPerMatch: number;
}

const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
const share = (n: number, d: number) => (d ? n / d : 0);

export function summarize(runs: CareerRun[], division: Division): Summary {
  const r0 = runs[0];
  const s1 = runs.map((r) => r.rows.find((x) => x.season === 1 && x.clubId === r.clubId)).filter((x): x is SeasonRow => !!x);
  const sacks = runs.flatMap((r) => r.sackings);
  return {
    key: `${r0.difficulty}|${r0.clubId}|${r0.strategy}`, difficulty: r0.difficulty, clubId: r0.clubId, division, strategy: r0.strategy, runs: runs.length,
    posT1: s1.length ? s1.reduce((a, x) => a + x.position, 0) / s1.length : null,
    metT1: share(s1.filter((x) => x.met).length, runs.length),
    upT1: share(s1.filter((x) => x.up).length, runs.length),
    downT1: share(s1.filter((x) => x.down).length, runs.length),
    sackedAny: share(runs.filter((r) => r.sackings.length).length, runs.length),
    firstSackSeason: median(runs.filter((r) => r.sackings.length).map((r) => r.sackings[0].season)),
    nearSackShare: share(sacks.filter((s) => s.near).length, sacks.length),
    ended: share(runs.filter((r) => r.outcome === 'carrera terminada').length, runs.length),
    stillAtStart: share(runs.filter((r) => r.outcome === 'sigue en su club' && r.clubChanges === 0).length, runs.length),
    cashS1: median(runs.map((r) => r.startClubBalanceS1).filter((x): x is number => x !== null)),
    cashFinal: median(runs.map((r) => r.finalBalance))!,
    eventsPerMatch: share(runs.reduce((a, r) => a + r.events, 0), runs.reduce((a, r) => a + r.matches, 0)),
  };
}
