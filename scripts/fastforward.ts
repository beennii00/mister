// Utilidad de desarrollo: genera una partida avanzada (para probar el fin de temporada).
// Uso: npx tsx scripts/fastforward.ts <clubId> <jornadas> > save.json
import { createCareer, playMatchday } from '../src/game/career';
import { availableChoices, resolveEvent } from '../src/game/events';

const [clubId = 'puertoclaro', n = '17', seed = '2024'] = process.argv.slice(2);
let c = createCareer({ manager: 'Lucía Ferrán', clubId, difficulty: 'facil', seed: Number(seed) });
for (let i = 0; i < Number(n) && c.phase === 'season'; i++) {
  while (c.events.length) { const ev = c.events[0]; c = resolveEvent(c, ev.id, (availableChoices(c, ev).find((x) => x.id !== 'aceptar') ?? availableChoices(c, ev)[0]).id).career; }
  c = playMatchday(c).career;
}
c.narratives = [];
process.stdout.write(JSON.stringify(c));
