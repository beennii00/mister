// La portada cuenta la situación real: racha, puesto frente al objetivo, margen con la junta y la noticia con más peso.
import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { frontState, leadStory } from '../src/game/front';
import { sackLine } from '../src/game/jobs';
import { forceEvent, resolveEvent } from '../src/game/events';
import { makeRng } from '../src/game/rng';
import { keyDecisions } from '../src/game/season';
import { positionOf } from '../src/game/league';
import type { Career, NewsItem, SeasonSummary } from '../src/game/types';
import { playerHonours } from '../src/game/club';

const fresh = () => createCareer({ manager: 'T', clubId: 'puertoclaro', difficulty: 'normal', seed: 7 });
function playTo(c: Career, md: number): Career {
  while (c.phase === 'season' && c.md < md) c = playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } }).career;
  return c;
}

describe('portada', () => {
  test('antes de jugar solo cuenta el objetivo; sin edición especial ni margen con la junta', () => {
    const f = frontState(fresh());
    expect(f.mood).toBe('neutral');
    expect(f.edition).toBeUndefined();
    expect(f.facts).toEqual(['Objetivo: plaza europea (top 4)']);
  });

  test('a mitad de temporada: puesto real frente al objetivo y, si aprieta, el margen con la junta', () => {
    const c = playTo(fresh(), 8);
    const calm = frontState({ ...c, board: { ...c.board, confidence: 80 } });
    expect(calm.facts.some((x) => x.startsWith(`${positionOf(c)}º en Primera`))).toBe(true);
    expect(calm.facts.some((x) => x.includes('del cese'))).toBe(false);
    const tight = frontState({ ...c, board: { ...c.board, confidence: sackLine(c) + 6 } });
    expect(tight.facts.at(-1)).toBe('La junta, a 6 puntos del cese');
    expect(tight.edition).toBe('El banquillo, en el aire');
  });

  test('la racha que se cuenta es la del motor', () => {
    const c = playTo(fresh(), 4);
    expect(frontState({ ...c, stats: { ...c.stats, streak: 3 } }).facts[0]).toBe('3 victorias seguidas');
    expect(frontState({ ...c, stats: { ...c.stats, streak: -2 } }).facts[0]).toBe('2 derrotas seguidas');
  });

  test('la noticia de portada es la de más peso, no la última: un sorteo no tapa la crónica', () => {
    const n = (id: string, kind: NewsItem['kind'], tone: NewsItem['tone'] = 'neu'): NewsItem => ({ id, season: 1, md: 3, kind, title: id, body: id, tone, ai: false });
    const c = { ...fresh(), news: [n('sorteo', 'liga'), n('rumor', 'rumor'), n('cronica', 'cronica', 'pos'), n('vieja', 'temporada')] };
    expect(leadStory(c)?.id).toBe('vieja');  // dentro de las seis más recientes, el cierre de temporada pesa más
    expect(leadStory({ ...c, news: c.news.slice(0, 3) })?.id).toBe('cronica');
  });
});

describe('registro del curso (fin de temporada)', () => {
  test('cada decisión queda anotada con su titular, y el curso guarda cómo empezó', () => {
    let c = playTo(fresh(), 5);
    expect(c.seasonLog.start).toMatchObject({ board: 60, fans: 62 });
    const ev = forceEvent(structuredClone(c), 'filtracion', makeRng(1))!;
    c = resolveEvent({ ...c, events: [ev] }, ev.id, ev.choices[0].id).career;
    const d = c.seasonLog.decisions!.at(-1)!;
    expect(d.title).toBe(c.news[0].title);
    expect(d.choice).toBe(ev.choices[0].label);
    const list = [1, 2, 3, 4, 5].map((md) => ({ md, title: `t${md}`, choice: 'x', tone: 'pos' as const, weight: md === 2 ? 5 : 1 }));
    expect(keyDecisions(list, 2).map((x) => x.md)).toEqual([2, 5]);  // la de más peso y, a igualdad, la más reciente; en orden cronológico
  });
});

describe('hitos de un jugador', () => {
  test('solo con datos del juego: capitán, cantera, premios de temporadas anteriores y leyenda con tres premios', () => {
    const c = fresh();
    const me = c.clubs.find((x) => x.id === c.clubId)!;
    const p = me.squad.find((x) => x.id === me.captainId)!;
    expect(playerHonours(c, p).map((h) => h.label)).toContain('Capitán');
    expect(playerHonours(c, p).some((h) => h.label === 'Leyenda del club')).toBe(false);
    const season = (year: number) => ({ season: year - 2025, year, clubId: c.clubId, bestPlayer: { name: p.name, avg: 7.4 } } as unknown as SeasonSummary);
    const legend = { ...c, history: [season(2026), season(2027), season(2028)] };
    const labels = playerHonours(legend, p).map((h) => h.label);
    expect(labels).toContain('Leyenda del club');
    expect(labels).toContain('MVP 2026/27');
    // Premios con otro club no cuentan para este
    const elsewhere = { ...c, history: [season(2026), season(2027), season(2028)].map((h) => ({ ...h, clubId: 'otro' })) };
    expect(playerHonours(elsewhere, p).some((h) => h.label.startsWith('MVP'))).toBe(false);
  });
});
