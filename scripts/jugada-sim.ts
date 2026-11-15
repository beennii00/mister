// Calibración de «La última jugada»: tres jugadores automáticos (experto, prudente y al azar) juegan muchos partidos.
// Uso: npx tsx scripts/jugada-sim.ts [partidos=200]
import { act, legalActions, newPartido, nextJugada, preview, solve, gradeOf, type Action, type Partido } from '../src/game/jugada';
import { makeRng, type Rng } from '../src/game/rng';

type Bot = (p: Partido, rng: Rng) => Action;
/** Experto: busca una secuencia ganadora desde la situación actual y juega su primer paso. */
const expert: Bot = (p, rng) => solve(p.jugada, 32)?.[0] ?? prudent(p, rng);
/** Prudente: nunca hace lo que la pizarra marca como pérdida; chuta si ve gol; si no, avanza. */
const prudent: Bot = (p, rng) => {
  const legal = legalActions(p.jugada);
  const safe = legal.filter((a) => { const b = preview(p.jugada, a); return b.ok || b.tags.includes('gol') || b.tags.includes('superada'); });
  const win = safe.find((a) => { const b = preview(p.jugada, a); return b.tags.includes('gol') || b.tags.includes('superada'); });
  if (win) return win;
  const pool = safe.filter((a) => a.type !== 'aguantar');
  return pool.length ? rng.pick(pool) : rng.pick(legal);
};
const random: Bot = (p, rng) => rng.pick(legalActions(p.jugada));

const n = Number(process.argv[2] ?? 200);
const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
let genMs = 0, gens = 0;
for (const [name, bot] of [['experto', expert], ['prudente', prudent], ['azar', random]] as [string, Bot][]) {
  const scores: number[] = [], goals: number[] = [], grades: Record<string, number> = {};
  const byKind: Record<string, [number, number]> = {};
  for (let s = 0; s < n; s++) {
    const rng = makeRng(1000 + s);
    const t0 = performance.now();
    let p = newPartido('libre', 5000 + s);
    genMs += performance.now() - t0; gens++;
    while (!p.done) {
      while (p.jugada.status === 'jugando') p = act(p, bot(p, rng), rng.int(1, 5)).p;
      if (!p.done) { const t1 = performance.now(); p = nextJugada(p); genMs += performance.now() - t1; gens++; }
    }
    scores.push(p.score); goals.push(p.gf);
    grades[gradeOf(p.score)] = (grades[gradeOf(p.score)] ?? 0) + 1;
    for (const o of p.outcomes) { const k = (byKind[o.kind] ??= [0, 0]); k[1]++; if (o.status === 'gol' || o.status === 'superada') k[0]++; }
  }
  console.log(name, JSON.stringify({
    puntos: { p10: pct(scores, 0.1), p50: pct(scores, 0.5), p90: pct(scores, 0.9), max: Math.max(...scores) },
    golesMedios: +(goals.reduce((a, b) => a + b, 0) / n).toFixed(2),
    medallas: grades,
    exitoPorTipo: Object.fromEntries(Object.entries(byKind).map(([k, [w, t]]) => [k, `${Math.round((100 * w) / t)} %`])),
  }));
}
console.log('generación media por jugada', (genMs / gens).toFixed(1), 'ms');
