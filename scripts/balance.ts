// Informe de balance reproducible: carreras con bots por división, club, dificultad y estrategia.
// Uso:
//   npm run balance -- [--seeds 24] [--seasons 3] [--clubs a,b] [--difficulty normal,dificil]
//                      [--strategies pasivo,gestor,tactico] [--duels] [--out informe.md] [--json datos.json] [--compare antes.json]
// Las semillas son siempre 1000..1000+N-1: dos ejecuciones con los mismos parámetros dan el mismo informe.
// Con --json se guardan los resúmenes; con --compare se añade la diferencia frente a una ejecución anterior.
import { execSync } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { makeRng } from '../src/game/rng';
import { DIFFICULTY, divisionOf, makeClub, profile } from '../src/game/data';
import { autoLineup, clubStrength } from '../src/game/team';
import { aiApproach, buildSheet, simulateMatch } from '../src/game/sim';
import type { Approach, Difficulty } from '../src/game/types';
import { STRATEGIES, runCareer, summarize, type Strategy, type Summary } from './balance-lib';

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string, def: string) => {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return def;
  return argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1] ?? def;
};
// Compatibilidad con el uso antiguo: `balance.ts 24 3`
const positional = argv.filter((a) => /^\d+$/.test(a) && !argv[argv.indexOf(a) - 1]?.startsWith('--'));
const SEEDS = Number(opt('seeds', positional[0] ?? '24'));
const SEASONS = Number(opt('seasons', positional[1] ?? '3'));
const CLUBS = opt('clubs', 'montalban,puertoclaro,sierranegra,salinas,valdeforja,puertoviejo,minera,castrillo').split(',');
const DIFFS = opt('difficulty', 'normal').split(',') as Difficulty[];
const STRATS = opt('strategies', STRATEGIES.join(',')).split(',') as Strategy[];
const OUT = opt('out', '');
const JSON_OUT = opt('json', '');
const COMPARE = opt('compare', '');

function version() {
  try {
    const hash = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = execSync('git status --porcelain', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() ? ' + cambios sin commit' : '';
    return `${hash}${dirty}`;
  } catch { return 'desconocida'; }
}

// ——— Duelos tácticos: puntos por partido según el planteamiento propio, con el rival jugando como la IA ———
const APPROACHES: Approach[] = ['equilibrado', 'ofensivo', 'defensivo', 'contragolpe'];
function duel(homeId: string, awayId: string, n = 2000) {
  const rng = makeRng(11);
  const H = makeClub(rng, homeId, 0), A = makeClub(rng, awayId, 0);
  const sH = clubStrength(H.squad, H.formation), sA = clubStrength(A.squad, A.formation);
  const aiAp = aiApproach(A, sA, sH, false);
  const pts = APPROACHES.map((ap) => {
    let p = 0;
    for (let i = 0; i < n; i++) {
      const r = simulateMatch(buildSheet(H, autoLineup(H.squad, H.formation), H.formation, ap), buildSheet(A, autoLineup(A.squad, A.formation), A.formation, aiAp), rng, { season: 1, md: 1, fixtureId: 'x' });
      p += r.hg > r.ag ? 3 : r.hg === r.ag ? 1 : 0;
    }
    return (p / n).toFixed(2);
  });
  return `| ${H.name} ${sH.toFixed(0)} v ${A.name} ${sA.toFixed(0)} (IA: ${aiAp}) | ${pts.join(' | ')} |`;
}

// ——— Formato ———
const pct = (x: number) => `${Math.round(x * 100)} %`;
const m = (v: number | null) => (v === null ? '—' : `${(v / 1e6).toFixed(1)} M€`);
const before: Record<string, Summary> = COMPARE ? Object.fromEntries((JSON.parse(readFileSync(COMPARE, 'utf8')).summaries as Summary[]).map((s) => [s.key, s])) : {};
const delta = (s: Summary, k: 'metT1' | 'sackedAny' | 'ended' | 'downT1') => {
  const b = before[s.key];
  if (!b) return '';
  const d = Math.round((s[k] - b[k]) * 100);
  return d ? ` (${d > 0 ? '+' : ''}${d})` : ' (=)';
};

const t0 = Date.now();
const lines: string[] = [];
const log = (s = '') => { lines.push(s); console.log(s); };
log(`# Balance de MÍSTER`);
log('');
log(`Versión ${version()} · ${SEEDS} semillas (1000–${1000 + SEEDS - 1}) · ${SEASONS} temporadas · dificultad: ${DIFFS.join(', ')}${COMPARE ? ` · comparado con \`${COMPARE}\`` : ''}`);
log('');
log('Estrategias: **pasivo** (no ficha ni toca nada), **gestor** (ficha, vende, renueva, construye y usa el despacho), **táctico** (gestor que contrarresta el estilo rival). Todas deciden los eventos con la misma política: no prometen, no venden a su estrella por un evento y solo aceptan objetivos que ya cumplen. En el paro aceptan la primera oferta.');
log('');
log('> Son bots, no personas: sirven para detectar extremos, no para predecir cómo jugará alguien.');

if (flag('duels')) {
  log('');
  log('## Duelos tácticos (puntos por partido, local)');
  log('');
  log(`| Duelo | ${APPROACHES.join(' | ')} |`);
  log(`|---|${APPROACHES.map(() => '---').join('|')}|`);
  for (const [h, a] of [['puertoclaro', 'brenia'], ['puertoclaro', 'olmedo'], ['puertoclaro', 'fuenteroja'], ['puertoclaro', 'albaran'], ['sierranegra', 'albaran'], ['montalban', 'calatrava']]) log(duel(h, a));
}

const summaries: Summary[] = [];
for (const difficulty of DIFFS) {
  log('');
  log(`## Dificultad ${DIFFICULTY[difficulty].label}`);
  for (const division of [1, 2, 3] as const) {
    const clubs = CLUBS.filter((id) => divisionOf(id) === division);
    if (!clubs.length) continue;
    log('');
    log(`### ${['', 'Primera', 'Segunda', 'Tercera'][division]}`);
    log('');
    log('| Club | Estrategia | Pos. T1 | Objetivo T1 | Ascenso T1 | Descenso T1 | Cesado ≤ T' + SEASONS + ' | 1.er cese (T) | Ceses «cerca del objetivo» | Carrera terminada | Sigue en su club | Caja club inicial fin T1 | Caja final | Eventos/partido |');
    log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const clubId of clubs) {
      for (const strategy of STRATS) {
        const runs = Array.from({ length: SEEDS }, (_, i) => runCareer({ clubId, seed: 1000 + i, seasons: SEASONS, strategy, difficulty }));
        const s = summarize(runs, division);
        summaries.push(s);
        log(`| ${profile(clubId).name} | ${strategy} | ${s.posT1?.toFixed(1) ?? '—'} | ${pct(s.metT1)}${delta(s, 'metT1')} | ${pct(s.upT1)} | ${pct(s.downT1)}${delta(s, 'downT1')} | ${pct(s.sackedAny)}${delta(s, 'sackedAny')} | ${s.firstSackSeason ?? '—'} | ${pct(s.nearSackShare)} | ${pct(s.ended)}${delta(s, 'ended')} | ${pct(s.stillAtStart)} | ${m(s.cashS1)} | ${m(s.cashFinal)} | ${s.eventsPerMatch.toFixed(2)} |`);
      }
    }
  }
}
log('');
log('Glosario: «Cesado» incluye los ceses que terminan en el paro (con ofertas) y los que acaban la carrera. «Cerca del objetivo»: cesado a un puesto o menos de su objetivo y fuera del descenso. «Sigue en su club»: nunca cesado ni cambió de club.');
log('');
log(`_Generado en ${((Date.now() - t0) / 1000).toFixed(0)} s._`);

if (OUT) writeFileSync(OUT, lines.join('\n') + '\n');
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ version: version(), seeds: SEEDS, seasons: SEASONS, summaries }, null, 1));
