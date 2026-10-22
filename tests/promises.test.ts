import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { availableChoices, choiceBlocker, forceEvent, resolveEvent } from '../src/game/events';
import { userClub } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import { buyPlayer, quickSell, renewContract, renewalTerms } from '../src/game/transfers';
import { LINES, closeSeasonPromises, countdown, memoryFacts, playerBond, promiseBlocker, promiseNoSell, promisePlayingTime, promisePoints, promiseSigning, stanceOf, trackPromises, trust, trusted } from '../src/game/promises';
import type { Career, MatchResult, Player } from '../src/game/types';

const fresh = (seed = 42) => createCareer({ manager: 'Test', clubId: 'puertoclaro', difficulty: 'normal', seed });
const me = (c: Career) => userClub(c);
const find = (c: Career, id: string) => me(c).squad.find((p) => p.id === id);
const promise = (c: Career, id: string) => c.promises.find((p) => p.id === id)!;
const avgMorale = (c: Career) => me(c).squad.reduce((s, p) => s + p.morale, 0) / me(c).squad.length;
/** Juega la jornada de liga (y la eliminatoria que caiga antes) sin decisiones intermedias. */
const next = (c: Career) => {
  const md = c.md;
  while (c.md === md && c.phase === 'season') { c.events = []; c = playMatchday(c).career; }
  return c;
};
/** Un suplente sano que no está en el once. */
const benchPlayer = (c: Career): Player => me(c).squad.find((p) => !c.lineup.includes(p.id) && !p.out && p.pos !== 'POR')!;
/** Un titular de campo del once actual. */
const starter = (c: Career): Player => me(c).squad.find((p) => c.lineup.includes(p.id) && p.pos !== 'POR')!;

/** Resultado del usuario con el marcador que necesite el test (sobre una plantilla real del motor). */
function fakeResult(c: Career, gf: number, ga: number, lineup: string[]): MatchResult {
  const tpl = playMatchday(fresh(7)).result;
  return { ...tpl, home: c.clubId, away: 'brenia', hg: gf, ag: ga, lineups: { home: lineup, away: [] } };
}

describe('promesa de minutos (playing_time)', () => {
  test('pending → kept: titular en 2 de 3; sube la moral, la credibilidad y queda un recuerdo', () => {
    let c = structuredClone(fresh());
    const p = starter(c);
    const pr = promisePlayingTime(c, p, 'test');
    expect(pr).toMatchObject({ status: 'pending', need: 2, window: 3, createdMd: 1, deadlineMd: 3 });
    expect(countdown(c, pr)).toContain(`Titularidad prometida a ${p.name}: 0/2 partidos · quedan 3 jornadas`);
    const moraleBefore = p.morale;
    c = next(c);
    expect(promise(c, pr.id)).toMatchObject({ status: 'pending', progress: 1, counted: 1 });
    c = next(c);
    expect(promise(c, pr.id).status).toBe('kept');
    expect(c.credibility).toBe(76);
    expect(c.memories[0]).toMatchObject({ subjectId: p.id, tone: 'pos', text: expect.stringContaining('Cumplió su palabra') });
    expect(c.news.some((n) => n.title.includes('cumple su palabra') || n.title.includes('Promesa cumplida'))).toBe(true);
    expect(stanceOf(c, p.id)).toBe('confia');
    expect(renewalTerms(find(c, p.id)!, stanceOf(c, p.id)).wage).toBeLessThan(renewalTerms(find(c, p.id)!).wage);
    expect(find(c, p.id)!.morale).toBeGreaterThan(Math.min(100, moraleBefore) - 10); // +12 por cumplir, pese al desgaste de los partidos
  });

  test('pending → broken: banquillo dos veces; cae su moral y la del vestuario, recela y no renueva', () => {
    let c = structuredClone(fresh());
    const p = benchPlayer(c);
    const pr = promisePlayingTime(c, p, 'test');
    c = next(c);
    expect(promise(c, pr.id).status).toBe('pending'); // aún puede cumplirse (2 de los 2 que quedan)
    const vestuario = avgMorale(c);
    c = next(c);
    const after = promise(c, pr.id);
    expect(after.status).toBe('broken'); // matemáticamente imposible: ya no cabe antes del plazo
    expect(c.credibility).toBe(52);
    expect(avgMorale(c)).toBeLessThan(vestuario);
    expect(c.memories[0]).toMatchObject({ subjectId: p.id, tone: 'neg', text: 'Me dejó en el banquillo tras prometerme minutos.' });
    expect(playerBond(c, p.id).memory?.text).toContain('banquillo');
    // Renovaciones: pide un 25% más y, a disgusto, se niega a renovar
    expect(stanceOf(c, p.id)).toBe('recela');
    expect(renewalTerms(find(c, p.id)!, 'recela').wage).toBeGreaterThan(renewalTerms(find(c, p.id)!).wage);
    const unhappy = structuredClone(c);
    Object.assign(find(unhappy, p.id)!, { contract: 1, morale: 30 });
    const r = renewContract(unhappy, p.id);
    expect(r.ok).toBe(false);
    expect(r.msg).toContain('no se fía de tu palabra');
  });
});

describe('promesa de intocable (no_sell)', () => {
  test('pending → broken en el acto al venderlo: afición, junta y vestuario lo pagan', () => {
    const c0 = structuredClone(fresh());
    const star = [...me(c0).squad].sort((a, b) => b.ovr - a.ovr)[0];
    const pr = promiseNoSell(c0, star, 'test');
    expect(pr.deadlineMd).toBe(18);
    const fans = c0.fans, boardConf = c0.board.confidence;
    const r = quickSell(c0, star.id);
    expect(r.ok).toBe(true);
    const c = r.career;
    expect(promise(c, pr.id).status).toBe('broken');
    expect(c.fans).toBeLessThanOrEqual(fans - 10);
    expect(c.board.confidence).toBeLessThan(boardConf);
    expect(c.memories.find((m) => m.promiseId === pr.id)).toMatchObject({ subjectId: 'aficion', tone: 'neg', text: `Prometió que ${star.name} no se vendería y lo vendió.` });
  });

  test('pending → kept al cerrar la temporada si sigue en el club', () => {
    const c = structuredClone(fresh());
    const star = [...me(c).squad].sort((a, b) => b.ovr - a.ovr)[0];
    const pr = promiseNoSell(c, star, 'test');
    const fans = c.fans;
    closeSeasonPromises(c, makeRng(1));
    expect(promise(c, pr.id).status).toBe('kept');
    expect(c.fans).toBe(fans + 4);
    expect(c.credibility).toBe(76);
  });

  test('la temporada real lo cierra sola (finishSeason)', () => {
    let c = structuredClone(fresh(5));
    const star = [...me(c).squad].sort((a, b) => b.ovr - a.ovr)[0];
    const pr = promiseNoSell(c, star, 'test');
    for (let i = 0; i < 40 && c.phase === 'season'; i++) {
      while (c.events.length) {
        const ev = c.events[0];
        const safe = availableChoices(c, ev).filter((ch) => ch.id !== 'aceptar' && ch.id !== 'vender');
        c = resolveEvent(c, ev.id, (safe.at(-1) ?? availableChoices(c, ev)[0]).id).career;
      }
      c.offers = []; // nadie acepta ofertas en este test
      c.board.confidence = 60; // la junta no es el objeto de este test
      if (c.phase === 'season') c = next(c);
    }
    expect(c.pendingSeason).toBeDefined(); // el test exige llegar de verdad al cierre de temporada
    expect(promise(c, pr.id).status).toBe('kept');
  }, 60_000);
});

describe('promesa de puntos (points_target)', () => {
  test('pending → kept: 3 + 1 puntos; la junta lo premia', () => {
    const c = structuredClone(fresh());
    const pr = promisePoints(c, 'junta', 'test');
    const conf = c.board.confidence;
    const rng = makeRng(3);
    trackPromises(c, fakeResult(c, 2, 0, []), rng);
    expect(promise(c, pr.id)).toMatchObject({ status: 'pending', progress: 3, counted: 1 });
    c.md++;
    trackPromises(c, fakeResult(c, 1, 1, []), rng);
    expect(promise(c, pr.id)).toMatchObject({ status: 'kept', progress: 4 });
    expect(c.board.confidence).toBe(conf + 6);
    expect(c.memories[0].subjectId).toBe('junta');
  });

  test('pending → broken en cuanto es imposible: perder el primero ya no deja llegar a 4', () => {
    const c = structuredClone(fresh());
    const pr = promisePoints(c, 'aficion', 'test');
    const fans = c.fans;
    trackPromises(c, fakeResult(c, 0, 1, []), makeRng(3));
    expect(promise(c, pr.id).status).toBe('broken');
    expect(c.fans).toBe(fans - 8);
    expect(c.memories[0]).toMatchObject({ subjectId: 'aficion', text: 'Prometió 4 puntos y sacó 0.' });
  });

  test('el motor la cuenta al jugar la jornada', () => {
    let c = structuredClone(fresh());
    const pr = promisePoints(c, 'junta', 'test');
    c = next(c);
    expect(promise(c, pr.id).counted).toBe(1);
  });
});

describe('promesa de refuerzo (sign_position)', () => {
  test('pending → kept en el acto al fichar a alguien que mejora la línea', () => {
    const c0 = structuredClone(fresh());
    c0.balance = 500_000_000;
    const captain = find(c0, me(c0).captainId!)!;
    const target = c0.market.find((m) => LINES.medio.includes(m.pos) || LINES.defensa.includes(m.pos) || LINES.ataque.includes(m.pos))!;
    const line = (Object.keys(LINES) as (keyof typeof LINES)[]).find((l) => LINES[l].includes(target.pos))!;
    const pr = promiseSigning(c0, captain, line, target.ovr, 'test');
    const r = buyPlayer(c0, target.id);
    expect(r.ok).toBe(true);
    expect(promise(r.career, pr.id).status).toBe('kept');
    expect(r.career.memories[0]).toMatchObject({ subjectId: captain.id, tone: 'pos' });
  });

  test('pending → broken si pasan 3 jornadas sin fichar: capitán, vestuario y junta', () => {
    let c = structuredClone(fresh());
    const captain = find(c, me(c).captainId!)!;
    const pr = promiseSigning(c, captain, 'ataque', 99, 'test');
    for (let i = 0; i < 3; i++) c = next(c);
    expect(promise(c, pr.id).status).toBe('broken');
    expect(c.memories.find((m) => m.promiseId === pr.id)?.text).toBe('Nos prometió un refuerzo que nunca llegó.');
  });
});

describe('credibilidad: romper promesas tiene memoria', () => {
  test('con recelo, las promesas calman a medias; sin credibilidad, ya no se pueden hacer', () => {
    const c = structuredClone(fresh());
    expect(trust(c)).toBe(1);
    expect(trusted(c, 10)).toBe(10);
    c.credibility = 52;
    expect(trust(c)).toBe(0.5);
    expect(trusted(c, 10)).toBe(5);
    c.credibility = 34;
    expect(promiseBlocker(c, 'points_target', 'junta')).toMatch(/Nadie cree ya en tu palabra/);
  });

  test('no se repite la misma promesa ni se acumulan más de tres', () => {
    const c = structuredClone(fresh());
    promisePoints(c, 'junta', 'test');
    expect(promiseBlocker(c, 'points_target', 'junta')).toMatch(/igual/);
    promisePoints(c, 'aficion', 'test');
    promiseNoSell(c, starter(c), 'test');
    expect(promiseBlocker(c, 'playing_time', benchPlayer(c).id)).toMatch(/3 promesas/);
  });

  test('la memoria llega a la narrativa con nombres', () => {
    const c = structuredClone(fresh());
    const p = starter(c);
    promisePlayingTime(c, p, 'test');
    const m = memoryFacts(c);
    expect(m.promesasActivas[0]).toMatchObject({ protagonista: p.name, progreso: 'titular 0/2', quedanJornadas: 3 });
    const after = playMatchday(c).career;
    const cronica = after.news.find((n) => n.id === after.lastMatchId)!;
    expect(cronica.body).toContain(`La palabra de Test sigue en juego`);
    const req = after.narratives.find((n) => n.targetId === after.lastMatchId)!;
    expect(JSON.stringify(req.facts)).toContain(p.name);
  });
});

describe('las decisiones crean promesas', () => {
  test('oferta por la estrella → «intocable»: crea la promesa y la etiqueta dice el compromiso', () => {
    const c = structuredClone(fresh());
    const ev = forceEvent(c, 'oferta_estrella', makeRng(9))!;
    const ch = ev.choices.find((x) => x.id === 'intocable')!;
    expect(ch.effects[0]).toMatchObject({ promise: true, text: 'PROMESA · No se venderá hasta final de temporada' });
    const r = resolveEvent(c, ev.id, 'intocable');
    expect(r.career.promises[0]).toMatchObject({ kind: 'no_sell', targetId: ev.playerId, status: 'pending' });
  });

  test('sin credibilidad, la opción de prometer aparece bloqueada con el motivo', () => {
    const c = structuredClone(fresh());
    c.credibility = 20;
    const ev = forceEvent(c, 'oferta_estrella', makeRng(9))!;
    expect(choiceBlocker(c, ev, 'intocable')).toMatch(/Nadie cree ya en tu palabra/);
    expect(resolveEvent(c, ev.id, 'intocable').blocked).toBe(true);
  });
});
