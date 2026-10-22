// Portada: la situación real de la carrera y la noticia que merece abrir el periódico. Todo sale del estado del motor.
import type { Career, Division, NewsItem, NewsKind, SeasonSummary } from './types';
import { DIVISION_NAME } from './data';
import { club, hasPlayed, lcFirst, objectiveText, positionOf, userClub, userDivision } from './league';
import { sackLine } from './jobs';
import { moodFrom, type Mood } from './narrative';
import { dailyOutcome } from './daily';

export interface FrontState {
  mood: Mood;                 // tono de la edición (euforia, positivo, neutral, crítico, crisis)
  edition?: string;           // edición especial, solo si ha pasado algo que la justifique
  facts: string[];            // la situación en datos: racha, puesto frente al objetivo, margen con la junta
  margin: number;             // puntos de confianza por encima de la línea de corte
}

const lastResult = (c: Career): 'W' | 'D' | 'L' | null => {
  const r = c.results.filter((x) => !x.friendly).at(-1);
  if (!r) return null;
  const home = r.home === c.clubId;
  const gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
  return gf > ga ? 'W' : gf < ga ? 'L' : 'D';
};

export function frontState(c: Career): FrontState {
  const played = hasPlayed(c);
  const pos = positionOf(c);
  const target = c.board.target;
  const last = lastResult(c);
  const margin = Math.round(c.board.confidence - sackLine(c));
  const mood: Mood = played && last ? moodFrom(c.stats.streak, pos, target, last, c.md - 1) : 'neutral';
  const div = userDivision(c);
  const me = userClub(c);

  // Edición especial: ascenso o descenso recién vividos, banquillo nuevo, títulos de copa y finales, o el puesto en el aire
  const prev = c.history.at(-1);
  const champion = c.cups.find((cup) => cup.champion === c.clubId);
  const final = c.cups.find((cup) => !cup.champion && cup.rounds.at(-1)!.ties.some((t) => !t.result && (t.home === c.clubId || t.away === c.clubId)) && cup.rounds.at(-1)!.md === c.md);
  let edition: string | undefined;
  if (c.md > 1 && !c.results.length) edition = `Nuevo banquillo: ${me.name}`;
  else if (champion) edition = `Campeón de la ${champion.name}`;
  else if (final) edition = `Noche de final: ${final.name}`;
  else if (c.md <= 3 && prev && prev.clubId === c.clubId && (prev.division ?? 1) > div) edition = `Recién ascendido a ${DIVISION_NAME[div]}`;
  else if (c.md <= 3 && prev && prev.clubId === c.clubId && (prev.division ?? 1) < div) edition = `Tras el descenso a ${DIVISION_NAME[div]}`;
  else if (c.md <= 3 && prev && prev.clubId && prev.clubId !== c.clubId) edition = `Nuevo banquillo: ${me.name}`;
  else if (played && c.md > 4 && margin <= 8) edition = 'El banquillo, en el aire';

  const facts: string[] = [];
  const s = c.stats.streak;
  if (s >= 2) facts.push(`${s} victorias seguidas`);
  else if (s <= -2) facts.push(`${-s} derrotas seguidas`);
  else if (c.stats.unbeaten >= 5) facts.push(`${c.stats.unbeaten} partidos sin perder`);
  facts.push(played ? `${pos}º en ${DIVISION_NAME[div]} · objetivo: ${lcFirst(objectiveText(c))}` : `Objetivo: ${lcFirst(objectiveText(c))}`);
  const daily = dailyOutcome(c);
  if (daily && !daily.done) facts.push(`Reto del día: ${lcFirst(daily.detail)}`);
  if (played && margin <= 15) facts.push(margin <= 0 ? 'La junta, en la línea de corte' : `La junta, a ${margin} ${margin === 1 ? 'punto' : 'puntos'} del cese`);
  return { mood, edition, facts, margin };
}

/** Peso editorial por sección: la crónica abre el periódico tras un partido; un sorteo o un rumor, casi nunca. */
const WEIGHT: Record<NewsKind, number> = { temporada: 10, cronica: 8, junta: 7, mercado: 6, vestuario: 6, prensa: 6, cantera: 5, finanzas: 5, liga: 3, rumor: 1 };

/** La noticia de portada: de las seis más recientes del club actual, la de más peso (a igualdad, la más reciente). */
export function leadStory(c: Career): NewsItem | undefined {
  const recent = c.news.filter((n) => !n.clubId || n.clubId === c.clubId).slice(0, 6);
  let best: NewsItem | undefined, bestScore = -Infinity;
  for (const n of recent) {
    const score = WEIGHT[n.kind] + (n.tone === 'neu' ? 0 : 1);
    if (score > bestScore) { best = n; bestScore = score; }
  }
  return best;
}

/** Si el rival es un club del pasado del míster, la frase que lo cuenta (con la memoria del cese si la hay). */
export function reunion(c: Career, oppId: string): string | undefined {
  if (oppId === c.clubId) return undefined;
  const sacked = c.memories.find((m) => m.kind === 'club' && m.clubId === oppId && m.tone === 'neg');
  if (sacked) return `Reencuentro con el ${club(c, oppId).name}: ${sacked.text}`;
  const seasons = c.history.filter((h) => h.clubId === oppId).map((h) => h.season);
  if (seasons.length) return `${c.manager} se mide al ${club(c, oppId).name}, al que dirigió ${seasons.length === 1 ? `en la temporada ${seasons[0]}` : `${seasons.length} temporadas`}.`;
  return undefined;
}

/** Quién sube y quién baja desde cada división (los resúmenes antiguos solo traen las de 1ª y 2ª). */
export function seasonMoves(s: SeasonSummary, d: Division) {
  return { up: d === 2 ? s.promoted ?? [] : d === 3 ? s.up3 ?? [] : [], down: d === 1 ? s.relegated : d === 2 ? s.down2 ?? [] : [] };
}

/** El gran titular del curso, en función de lo que pasó de verdad. */
export function seasonHeadline(s: SeasonSummary, clubId: string): string {
  const d = (s.division ?? 1) as Division;
  const { up, down } = seasonMoves(s, d);
  if (up.includes(clubId)) return s.position === 1 ? `¡Campeones y a ${DIVISION_NAME[(d - 1) as Division]}!` : `¡Ascenso a ${DIVISION_NAME[(d - 1) as Division]}!`;
  if (down.includes(clubId)) return `Descenso a ${DIVISION_NAME[(d + 1) as Division]}`;
  if (s.position === 1) return '¡Campeones!';
  if (s.met && s.target >= 6 && s.position >= s.target - 1) return 'Permanencia heroica';
  if (s.met && s.position < s.target) return 'Por encima de lo exigido';
  if (s.met) return 'Misión cumplida';
  return 'Curso suspendido';
}
