// Frecuencia de mensajes del vestuario (sin contestar ni tocar la alineación). Uso: npx tsx scripts/chat-freq.ts
import { createCareer, playMatchday } from '../src/game/career';
import { CLUBS } from '../src/game/data';
const by: Record<string, number> = {};
let seasons = 0, total = 0;
for (const { id } of CLUBS.slice(0, 8)) for (let seed = 1; seed <= 3; seed++) {
  let c = createCareer({ manager: 'T', clubId: id, difficulty: 'normal', seed });
  const seen = new Set<string>();
  while (c.phase === 'season') {
    c = playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } }).career;
    for (const [pid, t] of Object.entries(c.chats ?? {})) if (t.prompt && !seen.has(`${pid}${t.prompt.at}`)) { seen.add(`${pid}${t.prompt.at}`); by[t.prompt.topic] = (by[t.prompt.topic] ?? 0) + 1; total++; }
  }
  seasons++;
}
console.log({ temporadas: seasons, mensajesPorTemporada: +(total / seasons).toFixed(1), porTema: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, +(v / seasons).toFixed(1)])) });
