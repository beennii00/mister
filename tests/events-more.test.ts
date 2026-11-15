import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { eventEligible, forceEvent, freshness, maybeTriggerEvent, resolveEvent } from '../src/game/events';
import { MORE_DEFS, runFollowUps } from '../src/game/events-more';
import { abs } from '../src/game/eventkit';
import { nextFixture, totalMatchdays, userClub, userCupTie } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import type { Career } from '../src/game/types';

const fresh = (clubId = 'puertoclaro', seed = 7) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });
const step = (c: Career) => playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } }).career;
function play(c: Career, n: number): Career {
  const target = c.md + n;
  while (c.md < target && c.phase === 'season') c = step(c);
  return c;
}

/** Mitad de temporada, próxima jornada de liga, obra en marcha y una plantilla con cada perfil que piden los eventos. */
function stage(): Career {
  let c = play(fresh(), 6);
  while (userCupTie(c)) c = step(c);
  const sq = userClub(c).squad;
  const inXi = sq.filter((p) => c.lineup.includes(p.id));
  const bench = sq.filter((p) => !c.lineup.includes(p.id) && !p.out);
  Object.assign(inXi[0], { age: 33, contract: 1, personality: 'lider' });
  Object.assign(bench[0], { age: 18, ovr: 55, pot: 76 });
  bench[1].personality = 'showman';
  c.facilities.project = { kind: 'palcos', doneAt: abs(c) + 6 };
  c.balance = 50_000_000;
  return c;
}

const fingerprint = (c: Career) => JSON.stringify([c.balance, c.board, c.fans, c.mods, c.facilities, c.followUps, userClub(c).approach,
  userClub(c).squad.map((p) => [p.id, p.ovr, p.pot, p.morale, p.wage, p.contract, p.out, p.fitness, p.form])]);

describe('catálogo ampliado de eventos', () => {
  for (const { id } of MORE_DEFS) {
    test(`cada opción de «${id}» cambia el estado y titula como un periódico`, () => {
      const base = stage();
      const ev = forceEvent(base, id, makeRng(3));
      expect(ev, `«${id}» no se puede crear en el escenario`).toBeTruthy();
      expect(ev!.choices.length).toBeGreaterThanOrEqual(2);
      for (const ch of ev!.choices) {
        const before = structuredClone(base);
        const r = resolveEvent(before, ev!.id, ch.id);
        expect(r.blocked, `${id}/${ch.id} bloqueada: ${r.outcome}`).toBeFalsy();
        expect(r.outcome.length).toBeGreaterThan(5);
        expect(r.career.news[0].title).not.toBe(ev!.title);
        expect(r.career.news[0].title.toLowerCase()).not.toContain(ch.label.toLowerCase());
        expect(fingerprint(r.career), `${id}/${ch.id} no cambia nada`).not.toBe(fingerprint(before));
      }
    });
  }

  test('las situaciones se activan por contexto: rachas, obras, viajes y efemérides', () => {
    const c = stage();
    c.stats.streak = -3;
    expect(eventEligible(c, 'crisis_resultados')).toBe(true);
    expect(eventEligible(c, 'buena_racha')).toBe(false);
    c.stats.streak = 4;
    expect(eventEligible(c, 'buena_racha')).toBe(true);
    expect(eventEligible(c, 'crisis_resultados')).toBe(false);
    expect(eventEligible(c, 'obras_retraso')).toBe(true);
    delete c.facilities.project;
    expect(eventEligible(c, 'obras_retraso')).toBe(false);
    // Fuera de casa hay viaje; en casa, el temporal puede tocar el estadio
    const away = nextFixture(c)!.away === c.clubId;
    expect(eventEligible(c, 'viaje_accidentado')).toBe(away);
    expect(eventEligible(c, 'temporal')).toBe(!away);
    // Lo que solo pasa una vez en la carrera no se repite
    const early = play(fresh(), 4);
    expect(eventEligible(early, 'aniversario')).toBe(true);
    early.eventCount = { aniversario: 1 };
    expect(eventEligible(early, 'aniversario')).toBe(false);
  });

  test('una situación ya vista pierde peso: no se repite mientras haya otras', () => {
    const c = stage();
    // Punto de partida conocido: la situación aún no ha salido en esta carrera
    c.eventCount = {}; delete c.eventLog.beneficencia;
    expect(freshness(c, 'beneficencia')).toBe(1);
    c.eventCount = { beneficencia: 1 };
    c.eventLog.beneficencia = abs(c) - 1;
    expect(freshness(c, 'beneficencia')).toBeCloseTo(0.15);
    // Con el catálogo ampliado, en cada jornada compiten muchas situaciones
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const probe = structuredClone(c);
      maybeTriggerEvent(probe, makeRng(i), 1);
      if (probe.events[0]?.def === 'beneficencia') n++;
    }
    expect(n).toBeLessThan(4);
  });
});

describe('historias con continuación', () => {
  const playerOf = (c: Career, id?: string) => userClub(c).squad.find((p) => p.id === id)!;

  test('permiso por asuntos personales: se ausenta dos partidos y vuelve con otra cara', () => {
    const base = stage();
    const ev = forceEvent(base, 'problemas_personales', makeRng(1))!;
    const pid = ev.playerId!;
    let c = resolveEvent(base, ev.id, 'permiso').career;
    expect(playerOf(c, pid).out).toEqual({ kind: 'permiso', matches: 2 });
    expect(c.lineup).not.toContain(pid);
    expect(c.followUps).toHaveLength(1);
    const morale = playerOf(c, pid).morale;
    c = play(c, 2);
    expect(playerOf(c, pid).out).toBeUndefined();
    expect(c.followUps).toBeUndefined();
    expect(c.news.some((n) => n.title.includes('vuelve con otra cara'))).toBe(true);
    expect(playerOf(c, pid).morale).toBeGreaterThan(Math.min(morale, 85));
  });

  test('la sub-21 devuelve al chaval con más potencial', () => {
    const base = stage();
    const ev = forceEvent(base, 'convocatoria', makeRng(1))!;
    const pot = playerOf(base, ev.playerId).pot;
    let c = resolveEvent(base, ev.id, 'liberar').career;
    expect(playerOf(c, ev.playerId).out?.kind).toBe('permiso');
    c = play(c, 2);
    expect(playerOf(c, ev.playerId).pot).toBe(pot + 2);
    expect(c.news.some((n) => n.title.includes('vuelve de la selección'))).toBe(true);
  });

  test('la apuesta táctica se juzga por los puntos de las tres jornadas siguientes', () => {
    const base = stage();
    const ev = forceEvent(base, 'apuesta_tactica', makeRng(1))!;
    let c = resolveEvent(base, ev.id, 'probar').career;
    c = play(c, 3);
    const verdicts = ['La presión alta funciona', 'El experimento táctico fracasa', 'Ni fu ni fa: la presión alta, en el aire'];
    expect(c.news.some((n) => verdicts.includes(n.title))).toBe(true);
    expect(c.followUps).toBeUndefined();
  });

  test('las continuaciones caducan al cambiar de club o de temporada y nunca pasan del final del curso', () => {
    const base = stage();
    const ev = forceEvent(base, 'veterano_mentor', makeRng(1))!;
    const c = resolveEvent(base, ev.id, 'aceptar').career;
    const kid = String(ev.data.kidId), pot = playerOf(c, kid).pot;
    // Otro club: la historia se pierde sin efectos
    const moved = structuredClone(c);
    moved.followUps = moved.followUps!.map((f) => ({ ...f, clubId: 'otro', at: 0 }));
    runFollowUps(moved, makeRng(1));
    expect(moved.followUps).toBeUndefined();
    expect(playerOf(moved, kid).pot).toBe(pot);
    // Programada cerca del final: se cobra en la última jornada, no en la temporada siguiente
    const late = structuredClone(base);
    late.md = totalMatchdays(late);
    const ev2 = forceEvent(late, 'apuesta_tactica', makeRng(1))!;
    const r = resolveEvent(late, ev2.id, 'probar').career;
    expect(r.followUps![0].at).toBe(late.season * 100 + totalMatchdays(late));
  });
});
