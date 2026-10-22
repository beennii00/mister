// Memoria selectiva y continuidad entre clubes (propuesta, fase 3): el mundo recuerda hitos, ceses y reencuentros con fuente verificable.
import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { acceptJob } from '../src/game/season';
import { quickSell } from '../src/game/transfers';
import { userClub } from '../src/game/league';
import { leadStory, reunion } from '../src/game/front';
import { MAX_MEMORIES, memoryFacts, memoryScore, remember } from '../src/game/promises';
import type { Career, Memory, NewsItem } from '../src/game/types';

const fresh = (clubId = 'puertoclaro', seed = 9) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });
function playTo(c: Career, md: number): Career {
  while (c.phase === 'season' && c.md < md) c = playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } }).career;
  return c;
}
function sackedMidSeason(): Career {
  let c = playTo(fresh(), 7);
  c = { ...c, events: [], credibility: 70, board: { ...c.board, confidence: 1 } };
  const md = c.md;
  while (c.md === md && c.phase === 'season') c = playMatchday({ ...c, events: [] }).career;
  return c;
}

describe('memoria selectiva', () => {
  test('un cese queda como recuerdo con su club y su momento; la llegada al club nuevo, también', () => {
    const c = sackedMidSeason();
    const sack = c.memories.find((m) => m.kind === 'club' && m.clubId === 'puertoclaro')!;
    expect(sack.text).toMatch(/cesó a Test en la jornada \d+ de la temporada 1/);
    expect(sack.tone).toBe('neg');
    const n = acceptJob(c, c.jobOffers[0].clubId);
    expect(n.memories[0]).toMatchObject({ kind: 'club', clubId: n.clubId, tone: 'neu' });
    expect(n.memories[0].text).toContain('tras su etapa en el Unión Marítima Puertoclaro');
  });

  test('si no caben, sale el recuerdo menos relevante hoy, no el más antiguo', () => {
    const c = fresh();
    const m = (season: number, weight: number, i: number): Memory => ({ id: `x${i}`, season, md: 1, subjectId: `s${i}`, subjectName: 'X', tone: 'pos', text: `r${i}`, weight });
    c.season = 6;
    c.memories = [m(6, 3, 0), ...Array.from({ length: MAX_MEMORIES - 1 }, (_, i) => m(1, 3, i + 1))];  // uno reciente y muchos de hace 5 temporadas
    remember(c, { subjectId: 'nuevo', subjectName: 'Nuevo', tone: 'neg', text: 'nuevo', weight: 1 });
    expect(c.memories).toHaveLength(MAX_MEMORIES);
    expect(c.memories.some((x) => x.text === 'nuevo')).toBe(true);           // 1 punto hoy pesa más que 3 de hace cinco años
    expect(c.memories.some((x) => x.id === 'x0')).toBe(true);               // el reciente importante sigue
    expect(memoryScore(c, m(1, 3, 99))).toBeCloseTo(-0.75);
  });

  test('la narrativa recibe pocos recuerdos, los más relevantes y como mucho dos por protagonista', () => {
    const c = fresh();
    c.memories = [1, 2, 3, 4].map((i): Memory => ({ id: `a${i}`, season: 1, md: i, subjectId: 'capitan', subjectName: 'El capitán', tone: 'pos', text: `capitán ${i}`, weight: 3 }))
      .concat([{ id: 'b', season: 1, md: 1, subjectId: 'aficion', subjectName: 'la afición', tone: 'neg', text: 'grada', weight: 2 }]);
    const r = memoryFacts(c).recuerdos;
    expect(r.filter((x) => x.quien === 'El capitán')).toHaveLength(2);
    expect(r.some((x) => x.quien === 'la afición')).toBe(true);
  });
});

describe('continuidad entre clubes', () => {
  test('la portada no abre con noticias del club anterior', () => {
    const c = fresh();
    const n = (id: string, clubId: string, kind: NewsItem['kind']): NewsItem => ({ id, season: 1, md: 5, kind, title: id, body: id, tone: 'pos', ai: false, clubId });
    const moved = { ...c, news: [n('llegada', c.clubId, 'junta'), n('cronica-vieja', 'otro', 'cronica')] };
    expect(leadStory(moved)?.id).toBe('llegada');
  });

  test('jugar contra el club que te cesó es un reencuentro que la crónica cuenta', () => {
    let c = acceptJob(sackedMidSeason(), sackedMidSeason().jobOffers[0].clubId);
    expect(reunion(c, 'puertoclaro')).toMatch(/^Reencuentro con el Unión Marítima Puertoclaro: El Unión Marítima Puertoclaro cesó a Test/);
    expect(reunion(c, c.clubId)).toBeUndefined();
    let found = false;
    while (c.phase === 'season' && !found) {
      const out = playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } });
      c = out.career;
      if (!out.result.comp && (out.result.home === 'puertoclaro' || out.result.away === 'puertoclaro')) {
        const cronica = c.news.find((x) => x.id === c.lastMatchId)!;
        expect(cronica.body).toContain('Reencuentro con el Unión Marítima Puertoclaro');
        expect(c.narratives.find((x) => x.targetId === cronica.id)?.facts.reencuentro).toBeTruthy();
        found = true;
      }
    }
    expect(found).toBe(true);
  });
});

describe('el club recuerda a sus estrellas vendidas', () => {
  test('vender a uno de los tres mejores deja un recuerdo en la grada', () => {
    const c = fresh();
    const star = [...userClub(c).squad].sort((a, b) => b.ovr - a.ovr)[0];
    const r = quickSell(c, star.id);
    expect(r.ok).toBe(true);
    const m = r.career.memories.find((x) => x.kind === 'hito' && x.text.includes(star.name))!;
    expect(m).toMatchObject({ subjectId: 'aficion', tone: 'neg', clubId: c.clubId });
  });
});
