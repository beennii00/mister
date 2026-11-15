// Techo del premio de la sesión táctica: ¿cuánto rinde un equipo si saca oro TODAS las jornadas?
// Uso: npx tsx scripts/jugada-impact.ts [carreras=40]
import { createCareer, playMatchday } from '../src/game/career';
import { availableChoices, resolveEvent } from '../src/game/events';
import { applySession } from '../src/game/jugada';
import { table } from '../src/game/league';
import type { Career } from '../src/game/types';

const n = Number(process.argv[2] ?? 40);
const clubs = ['puertoclaro', 'sierranegra', 'salinas', 'valdeforja', 'puertoviejo', 'minera'];
function season(clubId: string, seed: number, gold: boolean) {
  let c: Career = createCareer({ manager: 'Bot', clubId, difficulty: 'normal', seed });
  while (c.phase === 'season') {
    while (c.events.length) { const ev = c.events[0]; c = resolveEvent(c, ev.id, availableChoices(c, ev)[0].id).career; }
    if (gold) c = applySession(c, 20000);
    c = playMatchday({ ...c, board: { ...c.board, confidence: 70 } }).career;
  }
  const rows = table(c);
  const row = rows.find((r) => r.clubId === clubId)!;
  return { pts: row.pts, pos: rows.indexOf(row) + 1 };
}
let base = 0, gold = 0, basePos = 0, goldPos = 0, played = 0;
for (let i = 0; i < n; i++) {
  const club = clubs[i % clubs.length];
  try {
    const a = season(club, 300 + i, false), b = season(club, 300 + i, true);
    base += a.pts; gold += b.pts; basePos += a.pos; goldPos += b.pos; played++;
  } catch { /* club que no existe con ese id: se ignora */ }
}
console.log(JSON.stringify({
  temporadas: played,
  puntosSinSesion: +(base / played).toFixed(1), puntosOroSiempre: +(gold / played).toFixed(1),
  diferencia: +((gold - base) / played).toFixed(1),
  puestoSinSesion: +(basePos / played).toFixed(2), puestoOroSiempre: +(goldPos / played).toFixed(2),
}));
