import { describe, expect, test } from 'vitest';
import { createCareer, kickoffMatchday, matchClubs, playMatchday, resolveMatchMoment, resumeMatch, userSide } from '../src/game/career';
import { matchMomentJugada, solve, play, solved } from '../src/game/jugada';
import { PIZARRA, autoHalftime, momentGoalChance } from '../src/game/sim';
import { userClub } from '../src/game/league';
import type { Career, MatchResult } from '../src/game/types';

const fresh = (seed = 7, clubId = 'puertoclaro') => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });

/** Juega un partido en la pizarra decidiendo cada ocasión con `decide`; devuelve el resultado y las ocasiones vistas. */
function playBoard(c0: Career, decide: (c: Career) => { ok: boolean; scorer?: string }) {
  let c = kickoffMatchday(c0, 'pizarra').career;
  const moments: { min: number; kind: string; ok: boolean }[] = [];
  let result: MatchResult | undefined;
  for (let guard = 0; guard < 20 && !result; guard++) {
    const pm = c.pendingMatch!;
    if (pm.stage === 'moment') {
      const m = pm.live.pizarra!.moment!;
      const d = decide(c);
      moments.push({ min: m.min, kind: m.kind, ok: d.ok });
      const step = resolveMatchMoment(c, d.ok, d.scorer);
      c = step.career; result = step.result;
    } else {
      const step = resumeMatch(c, autoHalftime(pm.live, matchClubs(c, pm.live), userSide(c, pm.live)));
      c = step.career; result = step.result;
    }
  }
  return { c, result: result!, moments };
}

describe('partido simulado: igual que siempre', () => {
  test('sin pizarra no hay paradas fuera del descanso', () => {
    const k = kickoffMatchday(fresh(), 'sim').career;
    expect(k.pendingMatch?.stage).toBe('halftime');
    expect(k.pendingMatch?.live.pizarra).toBeUndefined();
    // La simulación de una jornada completa sigue siendo la misma de antes
    const a = playMatchday(fresh(3)), b = playMatchday(fresh(3));
    expect(a.result.hg).toBe(b.result.hg);
    expect(a.result.events.some((e) => e.type === 'ocasion' || e.pizarra)).toBe(false);
  });
});

describe('partido en la pizarra', () => {
  test('se para en las ocasiones clave (pocas y espaciadas) y termina con un resultado coherente', () => {
    let total = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { c, result, moments } = playBoard(fresh(seed), () => ({ ok: true }));
      total += moments.length;
      expect(moments.filter((m) => m.kind === 'ataque').length).toBeLessThanOrEqual(PIZARRA.attack);
      expect(moments.filter((m) => m.kind === 'defensa').length).toBeLessThanOrEqual(PIZARRA.defend);
      for (let i = 1; i < moments.length; i++) expect(moments[i].min - moments[i - 1].min).toBeGreaterThanOrEqual(PIZARRA.gap);
      // El marcador cuadra con los goles del partido y la jornada avanza
      const goals = (s: 'home' | 'away') => result.events.filter((e) => e.type === 'gol' && e.side === s).length;
      expect([goals('home'), goals('away')]).toEqual([result.hg, result.ag]);
      expect(c.pendingMatch).toBeUndefined();
      expect(c.md).toBe(2);
      // Cada ocasión deja su rastro en el partido, en su minuto
      for (const m of moments) expect(result.events.some((e) => e.min === m.min && e.pizarra === m.kind)).toBe(true);
    }
    expect(total).toBeGreaterThan(12); // de media, más de una ocasión por partido
  });

  test('en ataque, fallar la jugada deja la ocasión en nada; resolverla da un remate con más probabilidad que simulada', () => {
    let tries = 0, goals = 0, expected = 0;
    for (let seed = 1; seed <= 40; seed++) {
      playBoard(fresh(seed), (c) => {
        const m = c.pendingMatch!.live.pizarra!.moment!;
        if (m.kind !== 'ataque') return { ok: true };
        const fail = resolveMatchMoment(c, false);
        const failEvents = fail.result?.events ?? fail.career.pendingMatch!.live.events;
        expect(failEvents.filter((e) => e.min === m.min && e.pizarra === 'ataque').map((e) => e.type)).toEqual(['ocasion']);
        const win = resolveMatchMoment(c, true);
        const after = win.result?.events ?? win.career.pendingMatch!.live.events;
        const shot = after.find((e) => e.min === m.min && e.pizarra === 'ataque')!;
        expect(['gol', 'parada']).toContain(shot.type);
        tries++; expected += momentGoalChance(m); if (shot.type === 'gol') goals++;
        expect(momentGoalChance(m)).toBeGreaterThan(m.conv);
        return { ok: true };
      });
    }
    expect(tries).toBeGreaterThan(30);
    expect(Math.abs(goals - expected) / tries).toBeLessThan(0.15);
  });

  test('en defensa, superar la presión evita la ocasión del rival; perder el balón se la regala', () => {
    let checked = 0;
    for (let seed = 1; seed <= 40 && checked < 6; seed++) {
      playBoard(fresh(seed), (c) => {
        const m = c.pendingMatch!.live.pizarra!.moment!;
        if (m.kind === 'defensa') {
          const evsOf = (s: ReturnType<typeof resolveMatchMoment>) => (s.result?.events ?? s.career.pendingMatch!.live.events).filter((e) => e.min === m.min && e.pizarra === 'defensa');
          const mine = userSide(c, c.pendingMatch!.live);
          expect(evsOf(resolveMatchMoment(c, true)).map((e) => [e.type, e.side])).toEqual([['ocasion', mine]]);
          const lost = evsOf(resolveMatchMoment(c, false));
          expect(lost).toHaveLength(1);
          if (lost[0].type === 'gol') expect(lost[0].side).toBe(m.side);           // marca el rival
          else expect([lost[0].type, lost[0].side]).toEqual(['parada', mine]);    // o la para tu portero
          checked++;
        }
        return { ok: true };
      });
    }
    expect(checked).toBeGreaterThan(0);
  });

  test('quien acaba la jugada en la pizarra es quien remata en el partido', () => {
    let seen = 0;
    for (let seed = 1; seed <= 60 && seen < 3; seed++) {
      playBoard(fresh(seed), (c) => {
        const mm = matchMomentJugada(c)!;
        if (mm.moment.kind !== 'ataque') return { ok: true };
        let j = mm.jugada;
        while (j.status === 'jugando') j = play(j, solve(j, 32)![0], 3).j;
        const scorer = j.mates.find((x) => x.id === j.ball)!.ref!;
        const step = resolveMatchMoment(c, solved(j), scorer);
        const shot = (step.result?.events ?? step.career.pendingMatch!.live.events).find((e) => e.min === mm.moment.min && e.pizarra === 'ataque')!;
        if (shot.type === 'gol') { expect(shot.playerId).toBe(scorer); seen++; }
        return { ok: true, scorer };
      });
    }
    expect(seen).toBeGreaterThan(0);
  });

  test('la pizarra de la ocasión: tus jugadores en el campo contra los del rival, con solución, y la misma tras guardar y cargar', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const k = kickoffMatchday(fresh(seed), 'pizarra').career;
      if (k.pendingMatch?.stage !== 'moment') continue;
      const mm = matchMomentJugada(k)!;
      const live = k.pendingMatch.live;
      const mine = live[live.pizarra!.side].lineup;
      expect(mm.jugada.mates.every((m) => !m.ref || mine.includes(m.ref))).toBe(true);
      expect(mm.jugada.mates.filter((m) => m.ref).length).toBeGreaterThanOrEqual(4);
      expect(solve(mm.jugada)).not.toBeNull();
      expect(mm.jugada.kind).toBe(mm.moment.kind === 'defensa' ? 'salida' : mm.jugada.kind);
      const reloaded = JSON.parse(JSON.stringify(k)) as Career;
      expect(matchMomentJugada(reloaded)!.jugada).toEqual(mm.jugada);
      // Con una ocasión pendiente no se puede saltar al descanso
      expect(() => resumeMatch(k, {})).toThrow();
      return;
    }
    throw new Error('ninguna semilla se paró en la primera parte');
  });

  test('sin ocasión pendiente no hay nada que resolver; el descanso llega igual tras las ocasiones de la primera parte', () => {
    const k = kickoffMatchday(fresh(5), 'pizarra').career;
    let c = k;
    while (c.pendingMatch?.stage === 'moment' && c.pendingMatch.half !== 2) c = resolveMatchMoment(c, true).career;
    expect(c.pendingMatch?.stage).toBe('halftime');
    expect(c.pendingMatch?.live.minute).toBe(45);
    expect(() => resolveMatchMoment(c, true)).toThrow();
    expect(userClub(c).id).toBe(c.clubId);
  });
});
