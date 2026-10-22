// Las personalidades hacen lo que promete su ficha (auditoría 7.8: «Líder» y «Showman» prometían más de lo que hacían).
import { describe, expect, test } from 'vitest';
import { PERSONALITIES, makeClub } from '../src/game/data';
import { SHOWMAN_BONUS, buildSheet, ratingNoise, startMatch } from '../src/game/sim';
import { createCareer, resultMorale } from '../src/game/career';
import { moraleAll } from '../src/game/common';
import { userClub } from '../src/game/league';
import { autoLineup } from '../src/game/team';
import { makeRng } from '../src/game/rng';

describe('personalidades', () => {
  test('líder: con él de titular, la derrota baja menos la moral del vestuario', () => {
    expect(resultMorale('L', false)).toBe(-3);
    expect(resultMorale('L', true)).toBe(-2);
    expect(resultMorale('W', true)).toBe(3);
    expect(resultMorale('D', true)).toBe(0);
    expect(PERSONALITIES.lider.desc).toContain('derrota');
  });

  test('showman: rinde más ante su público y en las noches de copa, no fuera de casa en liga', () => {
    const rng = makeRng(3);
    const H = makeClub(rng, 'montalban', 0), A = makeClub(rng, 'puertoclaro', 0);
    const lineupA = autoLineup(A.squad, A.formation);
    const showman = A.squad.find((p) => p.id === lineupA[9])!;
    showman.personality = 'showman';
    const slot = lineupA.indexOf(showman.id);
    const effAway = (meta: Parameters<typeof startMatch>[3]) =>
      startMatch(buildSheet(H, autoLineup(H.squad, H.formation), H.formation, 'equilibrado'), buildSheet(A, lineupA, A.formation, 'equilibrado'), makeRng(1), meta).away.eff[slot];
    const league = effAway({ season: 1, md: 1, fixtureId: 'l' });
    const cup = effAway({ season: 1, md: 1, fixtureId: 'c', comp: 'copa' });
    const final = effAway({ season: 1, md: 1, fixtureId: 'f', comp: 'copa', neutral: true });
    expect(cup - league).toBeCloseTo(SHOWMAN_BONUS);
    expect(final - league).toBeCloseTo(SHOWMAN_BONUS);
    expect(PERSONALITIES.showman.desc).toContain('copa');
  });

  test('tranquilo e irregular: el ruido de la nota es menor y mayor que el habitual', () => {
    expect(ratingNoise({ personality: 'tranquilo' })).toBeLessThan(ratingNoise({ personality: 'profesional' }));
    expect(ratingNoise({ personality: 'irregular' })).toBeGreaterThan(ratingNoise({ personality: 'profesional' }));
  });
});

describe('leal', () => {
  test('su moral no baja de 30 ni en los golpes colectivos al vestuario', () => {
    const c = createCareer({ manager: 'T', clubId: 'puertoclaro', difficulty: 'normal', seed: 2 });
    const [loyal, other] = userClub(c).squad;
    loyal.personality = 'leal'; loyal.morale = 34;
    other.personality = 'profesional'; other.morale = 34;
    moraleAll(c, -20);
    expect(loyal.morale).toBe(30);
    expect(other.morale).toBe(14);
  });
});
