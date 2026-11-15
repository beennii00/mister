// Disponibilidad del mercado por puesto a lo largo de varias temporadas, con un míster que compra y vende mucho.
// Uso: npx tsx scripts/market-check.ts [carreras=24] [temporadas=3]
import { createCareer, playMatchday } from '../src/game/career';
import { resolveEvent, availableChoices } from '../src/game/events';
import { startNextSeason, acceptJob } from '../src/game/season';
import { autoRenewIds } from '../src/game/jobs';
import { buyPlayer, quickSell, squadRef, sellBlocker, MAX_SQUAD } from '../src/game/transfers';
import { CLUBS } from '../src/game/data';
import { userClub } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import type { Career, Position } from '../src/game/types';

const POS: Position[] = ['POR', 'DFC', 'LAT', 'MCD', 'MC', 'MCO', 'EXT', 'DC'];
const careers = Number(process.argv[2] ?? 24), seasons = Number(process.argv[3] ?? 3);
let samples = 0, emptyAny = 0, buys = 0;
const zero: Record<string, number> = {}, noStarter: Record<string, number> = {}, minSeen: Record<string, number> = {}, total: Record<string, number> = {};
let sizeSum = 0;
for (const p of POS) { zero[p] = 0; noStarter[p] = 0; minSeen[p] = 99; total[p] = 0; }

function sample(c: Career) {
  const ref = squadRef(userClub(c).squad);
  samples++; sizeSum += c.market.length;
  let anyEmpty = false;
  for (const p of POS) {
    const list = c.market.filter((m) => m.pos === p);
    total[p] += list.length;
    minSeen[p] = Math.min(minSeen[p], list.length);
    if (!list.length) { zero[p]++; anyEmpty = true; }
    if (!list.some((m) => m.ovr >= ref - 2)) noStarter[p]++;
  }
  if (anyEmpty) emptyAny++;
}

const clubs = CLUBS.slice(0, 8).map((x) => x.id);
for (let i = 0; i < careers; i++) {
  let c = createCareer({ manager: 'Bot', clubId: clubs[i % clubs.length], difficulty: 'normal', seed: 9000 + i });
  const rng = makeRng(77 + i);
  c.balance += 40_000_000; // caja de sobra: se mide la oferta, no la economía
  for (let s = 0; s < seasons && c.phase !== 'fired'; s++) {
    while (c.phase === 'season') {
      sample(c);
      // Compra agresiva: un fichaje por jornada en un puesto al azar; si la plantilla está llena, vende antes
      const pos = rng.pick(POS);
      const target = c.market.filter((m) => m.pos === pos).sort((a, b) => b.ovr - a.ovr)[0];
      if (target) {
        if (userClub(c).squad.length >= MAX_SQUAD) {
          const out = [...userClub(c).squad].sort((a, b) => a.ovr - b.ovr).find((p) => !sellBlocker(c, p.id));
          if (out) c = quickSell(c, out.id).career;
        }
        const r = buyPlayer(c, target.id);
        if (r.ok) { c = r.career; buys++; }
      }
      while (c.events.length) { const ev = c.events[0]; c = resolveEvent(c, ev.id, availableChoices(c, ev)[0].id).career; }
      c = playMatchday({ ...c, board: { ...c.board, confidence: 70 } }).career;
    }
    if (c.phase === 'season_end') c = startNextSeason(c, autoRenewIds(c));
    else if (c.phase === 'unemployed' && c.jobOffers.length) c = acceptJob(c, c.jobOffers[0].clubId);
    if (c.phase === 'season_end' || c.phase === 'unemployed') break;
  }
}
const pct = (n: number) => `${((100 * n) / samples).toFixed(1)} %`;
console.log(JSON.stringify({
  jornadasMedidas: samples, fichajes: buys, tamañoMedio: +(sizeSum / samples).toFixed(1),
  jornadasConAlgúnPuestoVacío: pct(emptyAny),
  puestoVacío: Object.fromEntries(POS.map((p) => [p, pct(zero[p])])),
  sinOpciónDeTitular: Object.fromEntries(POS.map((p) => [p, pct(noStarter[p])])),
  mediaPorPuesto: Object.fromEntries(POS.map((p) => [p, +(total[p] / samples).toFixed(1)])),
  mínimoVisto: minSeen,
}, null, 1));
