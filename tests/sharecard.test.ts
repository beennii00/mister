// Tarjeta para compartir e identidad del míster: solo hechos de la partida, con el criterio explícito.
import { describe, expect, test } from 'vitest';
import { createCareer } from '../src/game/career';
import { careerClubs, managerIdentity } from '../src/game/progression';
import { cardSvg, careerCard, seasonCard, wrap } from '../src/ui/ShareCard';
import type { Career, MisterPromise, SeasonSummary } from '../src/game/types';

const fresh = () => createCareer({ manager: 'Ana <Ruiz>', clubId: 'minera', difficulty: 'normal', seed: 3 });
const season = (n: number, clubId: string, club: string, division: 1 | 2 | 3, position: number, extra: Partial<SeasonSummary> = {}) =>
  ({ season: n, year: 2025 + n, clubId, club, division, position, target: 4, met: position <= 4, points: 40, w: 12, d: 4, l: 2, relegated: [], promoted: [], up3: position <= 2 && division === 3 ? [clubId] : [], ...extra } as unknown as SeasonSummary);

describe('tarjeta para compartir', () => {
  test('el SVG lleva los datos reales y escapa el texto', () => {
    const c = fresh();
    const s = season(1, 'minera', 'Racing Minero', 3, 1, { up3: ['minera'], bestPlayer: { name: 'Iker Ferrer', avg: 7.31 } });
    const data = seasonCard(c, s);
    expect(data.headline).toBe('¡Campeones y a Segunda!');
    expect(data.lines.join(' ')).toContain('1º en Tercera · 40 puntos');
    expect(data.lines.join(' ')).toContain('Iker Ferrer (7.31 de nota)');
    const svg = cardSvg(data);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('Ana &lt;Ruiz&gt;');
    expect(svg).not.toContain('<Ruiz>');
  });

  test('las líneas largas se parten sin cortar palabras', () => {
    expect(wrap('Una temporada para el recuerdo en La Bocamina', 16)).toEqual(['Una temporada', 'para el recuerdo', 'en La Bocamina']);
  });
});

describe('identidad del míster', () => {
  test('sale de criterios explícitos y acumulativos; una carrera corta no tiene etiqueta', () => {
    const c = fresh();
    expect(managerIdentity(c)).toEqual([]);
    const kept = (i: number) => ({ id: `p${i}`, status: 'kept' } as MisterPromise);
    const long: Career = {
      ...c,
      history: [season(1, 'minera', 'Racing Minero', 3, 1), season(2, 'minera', 'Racing Minero', 2, 2), season(3, 'olmedo', 'Deportivo Olmedo', 1, 5)],
      stats: { ...c.stats, promotions: 2 },
      promises: [1, 2, 3, 4].map(kept),
    };
    const ids = managerIdentity(long);
    expect(ids[0]).toMatchObject({ id: 'escalador', why: '2 ascensos' });
    expect(ids.map((x) => x.id)).toContain('palabra');
    expect(careerCard(long).headline).toBe('Del barro a la gloria');
    expect(careerClubs(long).map((x) => [x.name, x.seasons])).toEqual([['Racing Minero', 2], ['Deportivo Olmedo', 1], ['Racing Minero', 0]]);
  });
});
