// Informe de balance sobre muchas semillas.
// Uso: npx tsx scripts/balance.ts [semillas=24] [temporadas=3] [clubes=a,b] [bots=pasivo,codicioso,tactico] [sin-duelos]
// Compara planteamientos, formaciones y el recorrido de carreras con tres bots (pasivo, codicioso, táctico).
import { makeRng } from '../src/game/rng';
import { makeClub, playerValue } from '../src/game/data';
import { autoLineup, clubStrength } from '../src/game/team';
import { aiApproach, buildSheet, simulateMatch } from '../src/game/sim';
import { createCareer, playMatchday } from '../src/game/career';
import { availableChoices, resolveEvent } from '../src/game/events';
import { expiringPlayers, startNextSeason } from '../src/game/season';
import { acceptOffer, buyPlayer, squadRef } from '../src/game/transfers';
import { club, nextFixture, table, userClub } from '../src/game/league';
import type { Approach, Career } from '../src/game/types';

const SEEDS = Number(process.argv[2] ?? 24);
const SEASONS = Number(process.argv[3] ?? 3);
const N = 2000;
const CLUBS = (process.argv[4] ?? 'montalban,puertoclaro,sierranegra').split(',');
const BOTS = (process.argv[5] ?? 'pasivo,codicioso,tactico').split(',') as Bot[];
const DUELS = process.argv[6] !== 'sin-duelos';
const APPROACHES: Approach[] = ['equilibrado', 'ofensivo', 'defensivo', 'contragolpe'];

function duel(homeId: string, awayId: string) {
  const rng = makeRng(11);
  const H = makeClub(rng, homeId, 0), A = makeClub(rng, awayId, 0);
  const sH = clubStrength(H.squad, H.formation), sA = clubStrength(A.squad, A.formation);
  const aiAp = aiApproach(A, sA, sH, false);
  const row: Record<string, string> = { duelo: `${H.short} ${sH.toFixed(0)} v ${A.short} ${sA.toFixed(0)} (IA: ${aiAp})` };
  for (const ap of APPROACHES) {
    let pts = 0;
    for (let i = 0; i < N; i++) {
      const r = simulateMatch(buildSheet(H, autoLineup(H.squad, H.formation), H.formation, ap), buildSheet(A, autoLineup(A.squad, A.formation), A.formation, aiAp), rng, { season: 1, md: 1, fixtureId: 'x' });
      pts += r.hg > r.ag ? 3 : r.hg === r.ag ? 1 : 0;
    }
    row[ap] = (pts / N).toFixed(2);
  }
  return row;
}

// pasivo: nunca ficha ni cambia nada · codicioso: ficha mejoras y juega siempre ofensivo
// táctico: ficha igual que el codicioso, pero elige el planteamiento que contrarresta el estilo del rival
type Bot = 'pasivo' | 'codicioso' | 'tactico';
const COUNTER: Record<Approach, Approach> = { ofensivo: 'contragolpe', defensivo: 'ofensivo', contragolpe: 'defensivo', equilibrado: 'equilibrado' };

function resolveAll(c: Career, bot: Bot): Career {
  while (c.events.length) {
    const ev = c.events[0];
    // Los bots no saben cumplir promesas (alinear a quien prometieron, fichar el refuerzo...), así que no las hacen.
    // Con MENTIROSO=1 sí prometen: mide lo que cuesta dar la palabra y no cumplirla.
    const all = availableChoices(c, ev);
    const honest = all.filter((ch) => !ch.effects.some((e) => e.promise));
    const enabled = process.env.MENTIROSO === '1' || !honest.length ? all : honest;
    const score = (ch: (typeof enabled)[number]) => ch.effects.filter((e) => e.tone === 'pos').length - ch.effects.filter((e) => e.tone === 'neg').length;
    const pick = bot === 'pasivo' ? enabled[0] : [...enabled].sort((a, b) => score(b) - score(a))[0];
    c = resolveEvent(c, ev.id, pick.id).career;
  }
  return c;
}

function greedyMarket(c: Career): Career {
  for (const o of [...c.offers]) {
    const p = userClub(c).squad.find((x) => x.id === o.playerId);
    if (p && o.amount >= playerValue(p) * 1.15) c = acceptOffer(c, o.id).career;
  }
  const ref = squadRef(userClub(c).squad);
  const target = [...c.market].filter((m) => m.ovr >= ref + 2 && c.balance - m.price > 2_000_000).sort((a, b) => b.ovr - a.ovr)[0];
  if (target && userClub(c).squad.length < 26) {
    const r = buyPlayer(c, target.id, true);
    c = r.career;
    if (!r.ok && c.market.some((m) => m.id === target.id)) c = buyPlayer(c, target.id).career;
  }
  return c;
}

interface Run { firstPos: number; relegatedS1: boolean; metS1: boolean; firedBy: number | null; firedNear: boolean; target2: number | null; seasons: number; balance: number; gap: number; aiDrift: number }

function career(clubId: string, seed: number, bot: Bot): Run {
  let c = createCareer({ manager: 'Bot', clubId, difficulty: 'normal', seed });
  const ai0 = avgAi(c);
  let firstPos = 0, metS1 = false, relegatedS1 = false, firedBy: number | null = null, firedNear = false, target2: number | null = null;
  for (let s = 0; s < SEASONS; s++) {
    while (c.phase === 'season') {
      c = resolveAll(c, bot);
      if (bot !== 'pasivo') c = greedyMarket(c);
      if (bot === 'codicioso') userClub(c).approach = 'ofensivo';
      if (bot === 'tactico') {
        const f = nextFixture(c);
        if (f) userClub(c).approach = COUNTER[club(c, f.home === clubId ? f.away : f.home).style];
      }
      c = playMatchday(c).career;
    }
    if (s === 0) {
      firstPos = table(c).findIndex((r) => r.clubId === clubId) + 1;
      metS1 = firstPos <= (c.pendingSeason?.target ?? c.board.target);
      relegatedS1 = firstPos >= table(c).length - 1;
    }
    if (c.phase === 'fired') {
      firedBy = c.season;
      // «Injusta»: destituido estando a un puesto o menos del objetivo (sin contar descensos)
      const pos = table(c).findIndex((r) => r.clubId === clubId) + 1;
      firedNear = pos <= c.board.target + 1 && pos < table(c).length - 1;
      break;
    }
    c = startNextSeason(c, expiringPlayers(c).map((p) => p.id));
    if (s === 0) target2 = c.board.target;
  }
  const me = userClub(c);
  return { firstPos, relegatedS1, metS1, firedBy, firedNear, target2, seasons: c.season, balance: c.balance, gap: clubStrength(me.squad, me.formation) - avgAi(c), aiDrift: avgAi(c) - ai0 };
}

function avgAi(c: Career) {
  const ai = c.clubs.filter((x) => x.id !== c.clubId).map((x) => clubStrength(x.squad, x.formation));
  return ai.reduce((a, b) => a + b, 0) / ai.length;
}

const pct = (n: number, d: number) => `${Math.round((100 * n) / d)}%`;
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

console.log(`# Balance · ${SEEDS} semillas · ${SEASONS} temporadas · ${N} partidos por duelo\n`);
console.log('## Puntos por partido según planteamiento (local, el rival juega como la IA)');
if (DUELS) console.table([duel('puertoclaro', 'brenia'), duel('puertoclaro', 'olmedo'), duel('puertoclaro', 'fuenteroja'), duel('puertoclaro', 'albaran'), duel('sierranegra', 'albaran'), duel('montalban', 'calatrava')]);

const rows: Record<string, string | number>[] = [];
for (const clubId of CLUBS) {
  for (const bot of BOTS) {
    const runs = Array.from({ length: SEEDS }, (_, i) => career(clubId, 1000 + i, bot));
    rows.push({
      club: clubId, bot,
      'pos. media T1': (runs.reduce((s, r) => s + r.firstPos, 0) / runs.length).toFixed(1),
      'objetivo T1': pct(runs.filter((r) => r.metS1).length, runs.length),
      'descenso T1': pct(runs.filter((r) => r.relegatedS1).length, runs.length),
      [`destituido ≤T${SEASONS}`]: pct(runs.filter((r) => r.firedBy !== null).length, runs.length),
      'destituido cerca del objetivo': pct(runs.filter((r) => r.firedNear).length, runs.length),
      'objetivo T2 (med.)': (() => { const t = runs.map((r) => r.target2).filter((x): x is number => x !== null); return t.length ? `top ${med(t)}` : '—'; })(),
      'caja final (med.)': `${(med(runs.map((r) => r.balance)) / 1e6).toFixed(0)}M`,
      'ventaja vs IA': med(runs.map((r) => r.gap)).toFixed(1),
      'deriva IA': med(runs.map((r) => r.aiDrift)).toFixed(1),
    });
  }
}
console.log('\n## Carreras');
console.table(rows);
