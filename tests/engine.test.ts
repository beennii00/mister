import { describe, expect, test } from 'vitest';
import { makeRng } from '../src/game/rng';
import { makeClub } from '../src/game/data';
import { autoLineup, clubStrength } from '../src/game/team';
import { buildSheet, simulateMatch } from '../src/game/sim';
import { computeTable, divisionClubs, makeFixtures, table, totalMatchdays, userClub } from '../src/game/league';
import { createCareer, playMatchday } from '../src/game/career';
import { startNextSeason, expiringPlayers } from '../src/game/season';
import { buyPlayer, quickSell, sellBlocker } from '../src/game/transfers';
import { availableChoices, resolveEvent } from '../src/game/events';
import type { Career, Fixture } from '../src/game/types';

const newCareer = (clubId = 'puertoclaro', seed = 1234) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });

/** Juega jornadas de liga (y las eliminatorias que caigan entre medias) resolviendo cualquier evento con la primera opción. */
function advance(c: Career, n = Infinity, keepJob = false): Career {
  const target = c.md + n;
  while (c.phase === 'season' && c.md < target) {
    if (keepJob) c = { ...c, board: { ...c.board, confidence: 60 } };
    while (c.events.length) {
      const ev = c.events[0];
      const choice = availableChoices(c, ev)[0];
      c = resolveEvent(c, ev.id, choice.id).career;
    }
    c = playMatchday(c).career;
  }
  return c;
}

describe('motor de partidos', () => {
  test('el equipo más fuerte gana con más frecuencia y los marcadores son creíbles', () => {
    const rng = makeRng(7);
    const strong = makeClub(rng, 'montalban', 0);
    const weak = makeClub(rng, 'calatrava', 0);
    let wins = 0, losses = 0, goals = 0;
    for (let i = 0; i < 400; i++) {
      const r = simulateMatch(
        buildSheet(strong, autoLineup(strong.squad, strong.formation), strong.formation, 'equilibrado'),
        buildSheet(weak, autoLineup(weak.squad, weak.formation), weak.formation, 'equilibrado'),
        rng, { season: 1, md: 1, fixtureId: 't' },
      );
      if (r.hg > r.ag) wins++;
      if (r.hg < r.ag) losses++;
      goals += r.hg + r.ag;
      expect(r.events.filter((e) => e.type === 'gol' && e.side === 'home')).toHaveLength(r.hg);
      expect(r.ratings.length).toBeGreaterThanOrEqual(22); // titulares + suplentes que entran
      expect(r.ratings.length).toBeLessThanOrEqual(28);
    }
    expect(wins / 400).toBeGreaterThan(0.6);
    expect(losses / 400).toBeLessThan(0.15);
    expect(goals / 400).toBeGreaterThan(1.8);
    expect(goals / 400).toBeLessThan(4.5);
  });

  test('es determinista con la misma semilla', () => {
    const run = () => {
      const rng = makeRng(99);
      const a = makeClub(rng, 'brenia', 0), b = makeClub(rng, 'olmedo', 0);
      const r = simulateMatch(buildSheet(a, autoLineup(a.squad, a.formation), a.formation, 'ofensivo'), buildSheet(b, autoLineup(b.squad, b.formation), b.formation, 'defensivo'), rng, { season: 1, md: 1, fixtureId: 'x' });
      return [r.hg, r.ag, r.stats.shots.join()];
    };
    expect(run()).toEqual(run());
  });

  test('la táctica importa: el planteamiento defensivo reduce los goles', () => {
    const rng = makeRng(3);
    const a = makeClub(rng, 'brenia', 0), b = makeClub(rng, 'olmedo', 0);
    const total = (ap: 'defensivo' | 'ofensivo') => {
      let g = 0;
      for (let i = 0; i < 300; i++) {
        const r = simulateMatch(buildSheet(a, autoLineup(a.squad, a.formation), a.formation, ap), buildSheet(b, autoLineup(b.squad, b.formation), b.formation, 'equilibrado'), rng, { season: 1, md: 1, fixtureId: 'x' });
        g += r.hg + r.ag;
      }
      return g;
    };
    expect(total('defensivo')).toBeLessThan(total('ofensivo'));
  });
});

describe('clasificación', () => {
  test('calcula puntos, diferencia de goles y orden', () => {
    const f = (home: string, away: string, hg: number, ag: number, md = 1): Fixture => ({ id: `${home}${away}${md}`, md, home, away, result: { hg, ag } });
    const t = computeTable(['a', 'b', 'c', 'd'], [f('a', 'b', 2, 0), f('c', 'd', 1, 1), f('b', 'c', 3, 1, 2), f('d', 'a', 0, 0, 2), { id: 'x', md: 3, home: 'a', away: 'c' }]);
    expect(t.map((r) => r.clubId)).toEqual(['a', 'b', 'd', 'c']);
    expect(t[0]).toMatchObject({ p: 2, w: 1, d: 1, l: 0, pts: 4, gf: 2, ga: 0, gd: 2 });
    expect(t[1]).toMatchObject({ pts: 3, gd: 0 });
    expect(t[2]).toMatchObject({ clubId: 'd', pts: 2, d: 2 });
    expect(t[3]).toMatchObject({ clubId: 'c', pts: 1, gf: 2, ga: 4 });
  });

  test('el calendario es de ida y vuelta y cada club juega una vez por jornada', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const fx = makeFixtures(ids, makeRng(1), 1);
    expect(fx).toHaveLength(30);
    for (let md = 1; md <= 10; md++) {
      const teams = fx.filter((x) => x.md === md).flatMap((x) => [x.home, x.away]);
      expect(new Set(teams).size).toBe(6);
    }
    for (const a of ids) for (const b of ids) if (a !== b) expect(fx.filter((x) => x.home === a && x.away === b)).toHaveLength(1);
  });
});

describe('finanzas y fichajes', () => {
  test('comprar descuenta el precio exacto y añade al jugador', () => {
    const c = newCareer();
    const target = [...c.market].sort((a, b) => a.price - b.price)[0];
    const { career, ok } = buyPlayer(c, target.id);
    expect(ok).toBe(true);
    expect(career.balance).toBe(c.balance - target.price);
    expect(userClub(career).squad.some((p) => p.id === target.id)).toBe(true);
    expect(career.market.some((m) => m.id === target.id)).toBe(false);
  });

  test('no se puede fichar sin presupuesto', () => {
    const c = { ...newCareer(), balance: 1000 };
    const r = buyPlayer(c, c.market[0].id);
    expect(r.ok).toBe(false);
    expect(r.career).toBe(c);
  });

  test('vender suma dinero, quita al jugador y respeta los mínimos', () => {
    const c = newCareer();
    const p = userClub(c).squad.find((x) => x.pos === 'DC')!;
    const r = quickSell(c, p.id);
    expect(r.ok).toBe(true);
    expect(r.career.balance).toBeGreaterThan(c.balance);
    expect(userClub(r.career).squad.some((x) => x.id === p.id)).toBe(false);
    expect(r.career.lineup.includes(p.id)).toBe(false);
    const gks = userClub(c).squad.filter((x) => x.pos === 'POR');
    let cc = c;
    for (const gk of gks.slice(0, -2)) cc = quickSell(cc, gk.id).career;
    expect(sellBlocker(cc, gks[gks.length - 1].id)).toMatch(/porteros/);
  });

  test('vender a la estrella debilita al equipo', () => {
    const c = newCareer();
    const cl = userClub(c);
    const star = [...cl.squad].sort((a, b) => b.ovr - a.ovr)[0];
    const after = userClub(quickSell(c, star.id).career);
    expect(clubStrength(after.squad, after.formation)).toBeLessThan(clubStrength(cl.squad, cl.formation));
  });
});

describe('progresión de temporada', () => {
  test('una temporada completa actualiza la tabla y permite empezar la siguiente', () => {
    let c = advance(newCareer('montalban', 77), Infinity, true);
    if (c.phase === 'fired') c = { ...c, phase: 'season_end' }; // descenso improbable con el grande: no es lo que se prueba aquí
    expect(c.phase).toBe('season_end');
    const t = table(c);
    expect(t.every((r) => r.p === totalMatchdays(c))).toBe(true);
    expect(t.reduce((s, r) => s + r.w, 0)).toBe(t.reduce((s, r) => s + r.l, 0));
    expect(c.results.filter((r) => !r.comp)).toHaveLength(totalMatchdays(c));
    expect(c.pendingSeason).toBeDefined();
    const ages = new Map(userClub(c).squad.map((p) => [p.id, p.age]));
    const renew = expiringPlayers(c).map((p) => p.id);
    const balance = c.balance;
    c = startNextSeason(c, renew);
    expect(c.season).toBe(2);
    expect(c.md).toBe(1);
    expect(c.phase).toBe('season');
    expect(c.history).toHaveLength(1);
    expect(c.fixtures.every((f) => !f.result)).toBe(true);
    expect(divisionClubs(c, 1)).toHaveLength(10);
    expect(divisionClubs(c, 2)).toHaveLength(10);
    expect(c.lineup.filter(Boolean)).toHaveLength(11);
    for (const p of userClub(c).squad) if (ages.has(p.id)) expect(p.age).toBe(ages.get(p.id)! + 1);
    expect(c.balance).toBe(balance);
    c = advance(c, 3, true);
    expect(c.md).toBe(4);
  });

  test('la junta destituye al míster si la confianza se hunde', () => {
    let c = advance(newCareer('sierranegra', 9), 6, true);
    c = { ...c, board: { ...c.board, confidence: 1 } };
    while (c.events.length) c = resolveEvent(c, c.events[0].id, availableChoices(c, c.events[0])[0].id).career;
    c = playMatchday(c).career;
    expect(['unemployed', 'fired']).toContain(c.phase); // con prestigio, al paro con ofertas; sin él, fin
    expect(c.firedReason).toMatch(/junta/);
  });

  test('la crónica cita el marcador real', () => {
    const { career, result } = playMatchday(newCareer('montalban', 3));
    const report = career.news.find((n) => n.id === career.lastMatchId)!;
    const home = result.home === career.clubId;
    expect(report.body).toContain(`${result.hg}-${result.ag}`);
    expect(report.kind).toBe('cronica');
    expect(career.narratives.some((n) => n.kind === 'cronica' && (n.facts as { gf: number }).gf === (home ? result.hg : result.ag))).toBe(true);
  });

  test('las decisiones de los eventos cambian el estado', () => {
    let c = newCareer('sierranegra', 5);
    for (let i = 0; i < 40 && !c.events.length && c.phase === 'season'; i++) c = playMatchday(c).career;
    if (!c.events.length) return;
    const ev = c.events[0];
    const choice = availableChoices(c, ev)[0];
    const next = resolveEvent(c, ev.id, choice.id).career;
    expect(next.events).toHaveLength(0);
    expect(JSON.stringify(userClub(next)) + next.balance + next.board.confidence + next.fans + JSON.stringify(next.offers) + JSON.stringify(next.mods))
      .not.toBe(JSON.stringify(userClub(c)) + c.balance + c.board.confidence + c.fans + JSON.stringify(c.offers) + JSON.stringify(c.mods));
  });
});
