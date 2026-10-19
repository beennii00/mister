import { expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { availableChoices, resolveEvent } from '../src/game/events';
import { startNextSeason, expiringPlayers } from '../src/game/season';
import { table, totalMatchdays, userClub } from '../src/game/league';

test('humo: 3 temporadas con cada club y varias semillas sin estados rotos', { timeout: 60_000 }, () => {
  for (const clubId of ['montalban', 'puertoclaro', 'sierranegra']) {
    for (const seed of [1, 2, 3]) {
      let c = createCareer({ manager: 'T', clubId, difficulty: 'normal', seed });
      for (let s = 0; s < 3 && c.phase !== 'fired'; s++) {
        while (c.phase === 'season') {
          while (c.events.length) { const ev = c.events[0]; c = resolveEvent(c, ev.id, availableChoices(c, ev)[0].id).career; }
          c = playMatchday(c).career;
          expect(c.lineup.filter(Boolean)).toHaveLength(11);
          expect(Number.isFinite(c.balance)).toBe(true);
        }
        if (c.phase === 'season_end') expect(table(c).every((r) => r.p === totalMatchdays(c))).toBe(true);
        else expect(c.firedReason).toBeTruthy(); // destitución a mitad de temporada: estado válido
        if (c.phase === 'season_end') c = startNextSeason(c, expiringPlayers(c).map((p) => p.id));
      }
      expect(userClub(c).squad.length).toBeGreaterThanOrEqual(16);
      expect(JSON.stringify(c).length).toBeLessThan(600_000); // cabe de sobra en localStorage
    }
  }
});
