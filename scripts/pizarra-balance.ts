// Equilibrio del partido jugado en la pizarra: puntos por temporada simulando el partido o resolviendo sus ocasiones
// clave con un jugador experto (planifica) y uno prudente (no se arriesga, no planifica).
// Uso: npx tsx scripts/pizarra-balance.ts [temporadas por club=12]
import { createCareer, kickoffMatchday, matchClubs, playMatchday, resolveMatchMoment, resumeMatch, userSide } from '../src/game/career';
import { availableChoices, resolveEvent } from '../src/game/events';
import { legalActions, matchMomentJugada, play, preview, solve, solved, type Action, type Jugada } from '../src/game/jugada';
import { autoHalftime } from '../src/game/sim';
import { table } from '../src/game/league';
import { makeRng, type Rng } from '../src/game/rng';
import type { Career } from '../src/game/types';

type Bot = (j: Jugada, rng: Rng) => Action;
const expert: Bot = (j, rng) => solve(j, 32)?.[0] ?? prudent(j, rng);
const prudent: Bot = (j, rng) => {
  const legal = legalActions(j);
  const ok = (a: Action) => { const b = preview(j, a); return b.ok || b.tags.includes('gol') || b.tags.includes('superada'); };
  const win = legal.find((a) => { const b = preview(j, a); return b.tags.includes('gol') || b.tags.includes('superada'); });
  if (win) return win;
  const safe = legal.filter((a) => ok(a) && a.type !== 'aguantar');
  return safe.length ? rng.pick(safe) : rng.pick(legal);
};

const stats = { moments: 0, attack: 0, attackOk: 0, defend: 0, defendOk: 0, matches: 0 };
function season(clubId: string, seed: number, bot: Bot | null) {
  let c: Career = createCareer({ manager: 'Bot', clubId, difficulty: 'normal', seed });
  const rng = makeRng(seed * 7 + 1);
  while (c.phase === 'season') {
    while (c.events.length) { const ev = c.events[0]; c = resolveEvent(c, ev.id, availableChoices(c, ev)[0].id).career; }
    c = { ...c, board: { ...c.board, confidence: 70 } };
    if (!bot) { c = playMatchday(c).career; continue; }
    c = kickoffMatchday(c, 'pizarra').career;
    stats.matches++;
    while (c.pendingMatch) {
      const pm = c.pendingMatch;
      if (pm.stage === 'moment') {
        const mm = matchMomentJugada(c)!;
        let j = mm.jugada;
        while (j.status === 'jugando') j = play(j, bot(j, rng), 3).j;
        const ok = solved(j);
        stats.moments++;
        if (mm.moment.kind === 'ataque') { stats.attack++; if (ok) stats.attackOk++; } else { stats.defend++; if (ok) stats.defendOk++; }
        const scorer = j.status === 'gol' ? j.mates.find((m) => m.id === j.ball)?.ref : undefined;
        c = resolveMatchMoment(c, ok, scorer).career;
      } else {
        c = resumeMatch(c, autoHalftime(pm.live, matchClubs(c, pm.live), userSide(c, pm.live))).career;
      }
    }
  }
  const row = table(c).find((r) => r.clubId === clubId)!;
  return { pts: row.pts, gf: row.gf, ga: row.ga };
}

const per = Number(process.argv[2] ?? 12);
const clubs = ['puertoclaro', 'sierranegra', 'salinas', 'valdeforja', 'puertoviejo', 'castrillo'];
const modes: [string, Bot | null][] = [['simulado', null], ['pizarra experto', expert], ['pizarra prudente', prudent]];
const out: Record<string, { pts: number; gf: number; ga: number }> = {};
for (const [name, bot] of modes) {
  let pts = 0, gf = 0, ga = 0, n = 0;
  for (const club of clubs) for (let i = 0; i < per; i++) { const r = season(club, 700 + i, bot); pts += r.pts; gf += r.gf; ga += r.ga; n++; }
  out[name] = { pts: +(pts / n).toFixed(1), gf: +(gf / n).toFixed(1), ga: +(ga / n).toFixed(1) };
}
console.log(JSON.stringify({
  temporadasPorModo: clubs.length * per, porTemporada: out,
  ocasionesPorPartido: +(stats.moments / Math.max(1, stats.matches)).toFixed(2),
  acierto: { ataque: `${Math.round((100 * stats.attackOk) / Math.max(1, stats.attack))} %`, defensa: `${Math.round((100 * stats.defendOk) / Math.max(1, stats.defend))} %` },
}, null, 1));
