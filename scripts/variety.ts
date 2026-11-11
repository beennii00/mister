// Variedad de eventos (sin IA): tipos distintos por carrera, repeticiones y textos idénticos. Uso: npx tsx scripts/variety.ts
import { createCareer, playMatchday } from '../src/game/career';
import { resolveEvent } from '../src/game/events';
import { acceptJob, startNextSeason } from '../src/game/season';
import { autoRenewIds } from '../src/game/jobs';
import { pickChoice } from './balance-lib';
import type { Career } from '../src/game/types';
const clubs = ['montalban', 'puertoclaro', 'sierranegra', 'salinas', 'valdeforja', 'puertoviejo', 'minera', 'castrillo'];
let careers = 0, total = 0, repeatDef = 0, repeatTitle = 0, distinctSum = 0, seasons = 0, maxSame = 0;
const perDef: Record<string, number> = {};
for (const clubId of clubs) for (let seed = 0; seed < 6; seed++) {
  let c: Career = createCareer({ manager: 'Bot', clubId, difficulty: 'normal', seed: 4000 + seed });
  const seenDef = new Map<string, number>(), seenTitle = new Set<string>();
  while (c.season <= 3) {
    if (c.phase === 'season') {
      while (c.events.length) {
        const ev = c.events[0];
        total++; perDef[ev.def] = (perDef[ev.def] ?? 0) + 1;
        if (seenDef.has(ev.def)) repeatDef++;
        if (seenTitle.has(ev.title)) repeatTitle++;
        seenDef.set(ev.def, (seenDef.get(ev.def) ?? 0) + 1); seenTitle.add(ev.title);
        c = resolveEvent(c, ev.id, pickChoice(c, ev)).career;
      }
      c = playMatchday(c).career;
    } else if (c.phase === 'unemployed') c = acceptJob(c, c.jobOffers[0].clubId);
    else if (c.phase === 'season_end') { seasons++; if (c.season >= 3) break; c = startNextSeason(c, autoRenewIds(c)); }
    else break;
  }
  careers++; distinctSum += seenDef.size; maxSame = Math.max(maxSame, ...seenDef.values());
}
const top = Object.entries(perDef).sort((a, b) => b[1] - a[1]);
console.log(JSON.stringify({
  carreras: careers, eventos: total, eventosPorCarrera: +(total / careers).toFixed(1),
  tiposDistintosPorCarrera: +(distinctSum / careers).toFixed(1), tiposEnCatalogo: top.length,
  pctEventoDeTipoYaVisto: Math.round((100 * repeatDef) / total), pctTituloIdentico: Math.round((100 * repeatTitle) / total),
  maxMismoTipoEnUnaCarrera: maxSame,
  masFrecuentes: top.slice(0, 6).map(([k, v]) => `${k} ${(100 * v / total).toFixed(0)}%`),
  menosFrecuentes: top.slice(-5).map(([k, v]) => `${k} ${(100 * v / total).toFixed(1)}%`),
}, null, 1));
