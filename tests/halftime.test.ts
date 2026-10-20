import { describe, expect, test } from 'vitest';
import { createCareer, kickoffMatchday, matchClubs, playMatchday, resumeMatchday, simulateUntilDecision, userSide } from '../src/game/career';
import { aiTransferWindow } from '../src/game/season';
import { applyHalftime, benchFor } from '../src/game/sim';
import { profile } from '../src/game/data';
import { table, userClub } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import { DIFFICULTY } from '../src/game/data';
import type { Career } from '../src/game/types';

const fresh = (seed = 11, clubId = 'puertoclaro') => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });

describe('descanso jugable', () => {
  test('el partido se detiene en el 45 sin aplicar nada de la jornada', () => {
    const c = fresh();
    const { career, live } = kickoffMatchday(c);
    expect(career.pendingMatch).toBeDefined();
    expect(live.minute).toBe(45);
    expect(live.events.every((e) => e.min <= 45)).toBe(true);
    expect(career.md).toBe(c.md);
    expect(career.fixtures.filter((f) => f.md === c.md).every((f) => !f.result)).toBe(true);
    expect(career.results).toHaveLength(0);
    expect(() => kickoffMatchday(career)).toThrow(/en curso/);
    expect(() => playMatchday(career)).toThrow(/en curso/);
  });

  test('reanudar es determinista, también tras guardar y recargar en el descanso', () => {
    const { career } = kickoffMatchday(fresh(12));
    const reloaded = JSON.parse(JSON.stringify(career)) as Career; // lo que haría localStorage
    const a = resumeMatchday(career, { approach: 'ofensivo' });
    const b = resumeMatchday(reloaded, { approach: 'ofensivo' });
    expect(b.result).toEqual(a.result);
    expect(b.career.balance).toBe(a.career.balance);
    expect(a.career.pendingMatch).toBeUndefined();
    expect(a.career.md).toBe(career.md + 1);
    expect(a.result.events.filter((e) => e.type === 'descanso')).toHaveLength(1);
  });

  test('los cambios del descanso se aplican de verdad', () => {
    const { career, live } = kickoffMatchday(fresh(13));
    const side = userSide(career, live);
    const me = userClub(career);
    const out = live[side].lineup.find((id) => id !== live[side].lineup[0])!; // no el portero
    const inn = benchFor(live, me, side).find((p) => p.pos !== 'POR')!;
    const r = resumeMatchday(career, { approach: 'defensivo', talk: 'exigir', subs: [{ out, in: inn.id }] });
    expect(r.result.approaches![side][1]).toBe('defensivo');
    expect(r.result.subs).toContainEqual(expect.objectContaining({ side, out, in: inn.id }));
    expect(r.result.ratings.some((x) => x.id === inn.id)).toBe(true);
    const after = userClub(r.career);
    expect(after.squad.find((p) => p.id === inn.id)!.season.apps).toBe(1);
    expect(after.squad.find((p) => p.id === out)!.season.apps).toBe(1);
    // la charla «exigir» sube el nivel y las tarjetas
    const probe = structuredClone(live);
    const done = applyHalftime(probe, matchClubs(career, probe), side, { talk: 'exigir' });
    expect(done.talk).toBe('exigir');
    expect(probe[side].boost).toBe(live[side].boost + 2);
    expect(probe[side].cardMult).toBeGreaterThan(1);
  });

  test('cambios no válidos se ignoran y hay un máximo de tres', () => {
    const { career, live } = kickoffMatchday(fresh(14));
    const side = userSide(career, live);
    const probe = structuredClone(live);
    const clubs = matchClubs(career, probe);
    const bench = benchFor(probe, clubs[side], side).filter((p) => p.pos !== 'POR');
    const lineup = probe[side].lineup.slice(1);
    const done = applyHalftime(probe, clubs, side, {
      subs: [
        { out: 'no-existe', in: bench[0].id },
        ...lineup.slice(0, 4).map((out, i) => ({ out, in: bench[i].id })),
      ],
    });
    expect(done.subs).toHaveLength(3);
    expect(probe[side].subs).toHaveLength(3);
  });

  test('dos titulares se intercambian el puesto en el descanso, y después se puede cambiar a uno', () => {
    const { career, live } = kickoffMatchday(fresh(18));
    const side = userSide(career, live);
    const probe = structuredClone(live);
    const clubs = matchClubs(career, probe);
    const S = probe[side];
    const [a, b] = [S.lineup[1], S.lineup[9]];   // un defensa y un delantero
    const effA = S.eff[1], effB = S.eff[9];
    const inn = benchFor(probe, clubs[side], side).find((p) => p.pos !== 'POR')!;
    const done = applyHalftime(probe, clubs, side, { swaps: [[a, b], [a, 'no-existe']], subs: [{ out: a, in: inn.id }] });
    expect(done.swaps).toEqual([[a, b]]);
    expect(S.lineup[1]).toBe(b);
    expect(S.eff[1]).not.toBe(effB);        // rinde distinto en su nuevo puesto
    expect(S.lineup[9]).toBe(inn.id);       // el cambio sigue al jugador a su nuevo sitio
    expect(S.eff[9]).not.toBe(effA);
    expect(S.subs).toHaveLength(1);         // intercambiar no gasta cambios
  });

  test('la decisión del descanso cambia el partido (muchas semillas)', () => {
    let goalsOff = 0, goalsDef = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { career } = kickoffMatchday(fresh(seed));
      const off = resumeMatchday(career, { approach: 'ofensivo' }).result;
      const def = resumeMatchday(career, { approach: 'defensivo' }).result;
      const second = (r: typeof off) => r.events.filter((e) => e.type === 'gol' && e.min > 45).length;
      goalsOff += second(off);
      goalsDef += second(def);
    }
    expect(goalsOff).toBeGreaterThan(goalsDef);
  });

  test('simular hasta la próxima decisión se detiene en un evento, una oferta o el final', () => {
    const r = simulateUntilDecision(fresh(15));
    expect(r.results.length).toBeGreaterThan(0);
    expect(['decision', 'offer', 'season_end', 'fired']).toContain(r.stop);
    if (r.stop === 'decision') expect(r.career.events.length).toBeGreaterThan(0);
    expect(r.career.pendingMatch).toBeUndefined();
    expect(r.career.md).toBe(1 + r.results.filter((x) => !x.comp).length);
  });
});

describe('evolución de los rivales', () => {
  test('mercado de verano: los rivales fichan y cambian de nivel dentro de un margen', () => {
    const c = fresh(16);
    const before = new Map(c.clubs.map((x) => [x.id, x.squad.map((p) => p.id).join()]));
    const userBefore = before.get(c.clubId);
    const positions = new Map(table(c).map((r, i) => [r.clubId, i + 1]));
    const news = c.news.length;
    const top = aiTransferWindow(c, makeRng(3), 'verano', positions);
    expect(top.length).toBeGreaterThan(0);
    for (const cl of c.clubs) {
      if (cl.id === c.clubId) continue;
      expect(cl.squad.map((p) => p.id).join()).not.toBe(before.get(cl.id));
      const target = profile(cl.id).base + DIFFICULTY.normal.ai;
      expect(Math.abs(cl.base - target)).toBeLessThanOrEqual(4);
      expect(cl.squad.length).toBeLessThanOrEqual(25);
    }
    expect(userClub(c).squad.map((p) => p.id).join()).toBe(userBefore);
    expect(c.news.length).toBe(news + 1);
  });

  test('mercado de invierno: los dos últimos se refuerzan a mitad de temporada', () => {
    let c = fresh(17);
    while (c.md < 10) {
      c = { ...c, events: [], board: { ...c.board, confidence: 60 } };
      c = playMatchday(c).career;
    }
    expect(c.md).toBe(10);
    expect(c.news.some((n) => n.title.startsWith('Mercado de invierno'))).toBe(true);
    const tbl = table(c);
    const positions = new Map(tbl.map((r, i) => [r.clubId, i + 1]));
    const bottom = tbl.slice(-2).map((r) => r.clubId).filter((id) => id !== c.clubId);
    const sizes = new Map(c.clubs.map((x) => [x.id, x.squad.map((p) => p.id).join()]));
    aiTransferWindow(c, makeRng(9), 'invierno', positions);
    for (const id of bottom) expect(c.clubs.find((x) => x.id === id)!.squad.map((p) => p.id).join()).not.toBe(sizes.get(id));
  });
});
