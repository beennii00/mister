import { describe, expect, test } from 'vitest';
import {
  H, JUGADAS_POR_PARTIDO, W, act, applySession, dailySeed, gradeOf, kindsFor, legalActions, multiplier, namesFor, newJugada, newPartido,
  nextJugada, play, preview, sessionDone, sessionSeed, solve, type Action, type Jugada, type Mate, type Partido, type Rival,
} from '../src/game/jugada';
import { createCareer, playMatchday } from '../src/game/career';
import { club, nextFixture, userClub } from '../src/game/league';
import { makeRng, type Rng } from '../src/game/rng';

// ——— Pizarras construidas a mano: cada regla, aislada ———
const mate = (id: string, x: number, y: number, run?: { x: number; y: number }): Mate => ({ id, name: id.toUpperCase(), num: 1, x, y, run });
const rival = (id: string, x: number, y: number, to = { x, y }, role: Rival['role'] = 'zona'): Rival => ({ id, name: `R-${id}`, num: 2, x, y, role, speed: 1, to, row: y });
function board(mates: Mate[], rivals: Rival[], extra: Partial<Jugada> = {}): Jugada {
  return { index: 0, minute: 15, kind: 'ataque', goalRow: -1, mates, rivals, ball: mates[0].id, touches: 6, maxTouches: 6, clock: 10, chain: 0, pending: 0, timeBonus: 0, status: 'jugando', ...extra };
}

describe('reglas de la pizarra', () => {
  test('un pase se corta si hay un rival en la trayectoria; si no, llega', () => {
    const j = board([mate('a', 3, 6), mate('b', 3, 2)], [rival('x', 3, 4)]);
    const cut = play(j, { type: 'pase', to: 'b' });
    expect(cut.j.status).toBe('perdida');
    expect(cut.beat.text).toMatch(/Lo corta R-x/);
    const clear = play(board([mate('a', 3, 6), mate('b', 1, 4)], [rival('x', 3, 4)]), { type: 'pase', to: 'b' });
    expect(clear.j.status).toBe('jugando');
    expect(clear.j.ball).toBe('b');
  });

  test('la flecha roja manda: si acabas donde llega un rival, te roba; si te vas a tiempo, es un regate', () => {
    const presser = rival('p', 3, 5, { x: 3, y: 6 }, 'presion');
    const stay = play(board([mate('a', 3, 6), mate('b', 0, 6)], [presser]), { type: 'aguantar' });
    expect(stay.j.status).toBe('perdida');
    expect(stay.beat.text).toMatch(/roba R-p/);
    const away = play(board([mate('a', 3, 6), mate('b', 0, 6)], [presser]), { type: 'conducir', x: 4, y: 7 });
    expect(away.j.status).toBe('jugando');
    expect(away.beat.tags).toEqual(['conduccion', 'regate']);
  });

  test('pase al hueco: el balón va al desmarque y el compañero llega a por él', () => {
    const j = board([mate('a', 3, 6), mate('b', 1, 4, { x: 1, y: 3 })], [rival('x', 5, 2)]);
    const r = play(j, { type: 'hueco', to: 'b' });
    expect(r.j.status).toBe('jugando');
    expect(r.j.mates.find((m) => m.id === 'b')).toMatchObject({ x: 1, y: 3 });
    expect(r.beat.tags).toContain('hueco');
    // Si un rival va a esa misma casilla, se anticipa
    const read = play(board([mate('a', 3, 6), mate('b', 1, 4, { x: 1, y: 3 })], [rival('x', 0, 2, { x: 1, y: 3 })]), { type: 'hueco', to: 'b' });
    expect(read.j.status).toBe('perdida');
    expect(read.beat.text).toMatch(/anticipa/);
  });

  test('pared y cambio de orientación puntúan más y alargan la cadena', () => {
    let j = board([mate('a', 0, 5), mate('b', 5, 5)], [rival('x', 3, 1)]);
    const first = play(j, { type: 'pase', to: 'b' });
    expect(first.beat.tags).toEqual(['pase', 'orientacion']);
    j = first.j;
    const back = play(j, { type: 'pase', to: 'a' });
    expect(back.beat.tags).toContain('pared');
    expect(back.j.chain).toBeGreaterThan(first.j.chain + 1);
    expect(multiplier(back.j.chain)).toBeGreaterThan(1);
  });

  test('el portero: desde lejos tapa también los palos de su lado; de cerca solo su sitio', () => {
    const gk = rival('g', 3, 0, { x: 3, y: 0 }, 'portero');
    const far = board([mate('a', 3, 3), mate('b', 0, 6)], [gk]);
    expect(play(far, { type: 'tiro', x: 4 }).j.status).toBe('parada');
    expect(play(far, { type: 'tiro', x: 2 }).j.status).toBe('parada');
    const near = board([mate('a', 4, 1), mate('b', 0, 6)], [gk]);
    expect(play(near, { type: 'tiro', x: 4 }).j.status).toBe('gol');
    expect(play(near, { type: 'tiro', x: 3 }).j.status).toBe('parada');
    // Un defensor en la línea de tiro lo tapa antes que el portero
    const blocked = board([mate('a', 4, 2), mate('b', 0, 6)], [{ ...gk, x: 2, to: { x: 2, y: 0 } }, rival('d', 4, 1)]);
    expect(play(blocked, { type: 'tiro', x: 4 }).beat.text).toMatch(/Tapa el disparo R-d/);
  });

  test('desde fuera del área no se puede chutar (salvo con viento a favor)', () => {
    const j = board([mate('a', 3, 5), mate('b', 0, 6)], [rival('g', 3, 0, { x: 3, y: 0 }, 'portero')]);
    expect(legalActions(j).some((a) => a.type === 'tiro')).toBe(false);
    const wind = board([mate('a', 3, 4), mate('b', 0, 6)], [rival('g', 3, 0, { x: 3, y: 0 }, 'portero')], { mod: 'viento' });
    expect(legalActions(wind).some((a) => a.type === 'tiro')).toBe(true);
  });

  test('los puntos solo se cobran si la jugada acaba bien; la última vale doble', () => {
    const gk = rival('g', 2, 0, { x: 2, y: 0 }, 'portero');
    const lost = play(play(board([mate('a', 3, 3), mate('b', 4, 2)], [gk, rival('x', 0, 5)]), { type: 'pase', to: 'b' }).j, { type: 'tiro', x: 2 }).j;
    expect(lost.status).toBe('parada');
    expect(lost.result!.points).toBe(0);
    const scored = play(play(board([mate('a', 3, 3), mate('b', 4, 2)], [gk, rival('x', 0, 5)]), { type: 'pase', to: 'b' }).j, { type: 'tiro', x: 4 }).j;
    expect(scored.status).toBe('gol');
    const last = play(play(board([mate('a', 3, 3), mate('b', 4, 2)], [gk, rival('x', 0, 5)], { kind: 'ultima' }), { type: 'pase', to: 'b' }).j, { type: 'tiro', x: 4 }).j;
    expect(last.result!.points).toBe(scored.result!.points * 2);
  });

  test('dudar se paga: si se acaba el reloj, el equipo aguanta y se rompe la cadena', () => {
    const j = { ...board([mate('a', 3, 6), mate('b', 0, 6)], [rival('x', 6, 1)]), chain: 5 };
    const r = play(j, { type: 'aguantar', timeout: true });
    expect(r.j.chain).toBe(0);
    expect(r.j.touches).toBe(j.touches - 1);
  });

  test('sin toques se acaba la jugada; en la salida de presión, perder el balón es gol en contra', () => {
    const j = board([mate('a', 3, 6), mate('b', 0, 6)], [rival('x', 6, 1)], { touches: 1 });
    expect(play(j, { type: 'conducir', x: 3, y: 5 }).j.status).toBe('agotada');
    // Salida: perderla en tu campo
    const salida = board([mate('a', 3, 8), mate('b', 3, 5)], [rival('x', 3, 7)], { kind: 'salida', goalRow: 3 });
    const p: Partido = { mode: 'libre', seed: 1, names: { mates: [], rivals: [] }, jugada: salida, outcomes: [], score: 0, gf: 0, ga: 0, done: false };
    const after = act(p, { type: 'pase', to: 'b' }).p;
    expect(after.jugada.status).toBe('perdida');
    expect(after.ga).toBe(1);
    // Y superarla: llegar con el balón a la línea
    const ok = board([mate('a', 3, 5), mate('b', 3, 3)], [rival('x', 6, 8)], { kind: 'salida', goalRow: 3 });
    expect(play(ok, { type: 'pase', to: 'b' }).j.status).toBe('superada');
  });

  test('una acción ilegal no cambia nada', () => {
    const j = board([mate('a', 3, 6), mate('b', 0, 0)], [rival('x', 3, 5)]);
    expect(play(j, { type: 'conducir', x: 3, y: 5 }).j).toBe(j);   // casilla ocupada por un rival
    expect(play(j, { type: 'tiro', x: 3 }).j).toBe(j);             // fuera del área
    expect(play(j, { type: 'pase', to: 'b' }).j).toBe(j);           // demasiado lejos (6 casillas)
    expect(preview(j, { type: 'aguantar' }).ok).toBe(true);
  });
});

describe('situaciones generadas', () => {
  test('cada situación es válida y tiene solución dentro de sus toques', () => {
    for (let seed = 1; seed <= 40; seed++) for (let i = 0; i < JUGADAS_POR_PARTIDO; i++) {
      const j = newJugada(seed, i);
      const cells = [...j.mates, ...j.rivals].map((t) => `${t.x},${t.y}`);
      expect(new Set(cells).size, `seed ${seed}/${i}: fichas superpuestas`).toBe(cells.length);
      for (const t of [...j.mates, ...j.rivals]) { expect(t.x).toBeGreaterThanOrEqual(0); expect(t.x).toBeLessThan(W); expect(t.y).toBeGreaterThanOrEqual(0); expect(t.y).toBeLessThan(H); }
      expect(j.mates.some((m) => m.id === j.ball)).toBe(true);
      expect(solve(j), `seed ${seed}/${i}: sin solución`).not.toBeNull();
      expect(j.clock).toBeGreaterThanOrEqual(4);
    }
  }, 60_000);

  test('variedad: muchas pizarras distintas, tipos mezclados y dificultad creciente', () => {
    const layouts = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) layouts.add(JSON.stringify(newJugada(seed, 1).mates.map((m) => [m.x, m.y])));
    expect(layouts.size).toBeGreaterThan(50);
    const kinds = kindsFor(7);
    expect(kinds).toHaveLength(JUGADAS_POR_PARTIDO);
    expect(kinds.at(-1)).toBe('ultima');
    for (let i = 1; i < kinds.length; i++) expect(kinds[i]).not.toBe(kinds[i - 1]);
    // El reloj aprieta según avanza el partido
    const first = newJugada(3, 0), fifth = newJugada(3, 4);
    expect(fifth.clock).toBeLessThan(first.clock);
  });

  test('determinista: la misma semilla da la misma pizarra (el reto del día es igual para todos)', () => {
    expect(newJugada(dailySeed('2026-11-15'), 2)).toEqual(newJugada(dailySeed('2026-11-15'), 2));
    expect(dailySeed('2026-11-15')).not.toBe(dailySeed('2026-11-16'));
  });
});

describe('legibilidad', () => {
  test('nunca hay dos fichas en la misma casilla, ni durante ni después de cada acción', () => {
    for (let seed = 1; seed <= 25; seed++) {
      let p = newPartido('libre', seed);
      const rng = makeRng(seed);
      while (!p.done) {
        while (p.jugada.status === 'jugando') {
          const j = p.jugada;
          const cells = [...j.mates, ...j.rivals].map((t) => `${t.x},${t.y}`);
          expect(new Set(cells).size, `seed ${seed}, minuto ${j.minute}: fichas superpuestas`).toBe(cells.length);
          // Ningún rival apunta a la llegada de un desmarque
          for (const m of j.mates) if (m.run) expect(j.rivals.some((r) => r.to.x === m.run!.x && r.to.y === m.run!.y)).toBe(false);
          const legal = legalActions(j);
          p = act(p, rng.chance(0.5) ? (solve(j, 16)?.[0] ?? legal[0]) : rng.pick(legal), 2).p;
        }
        if (!p.done) p = nextJugada(p);
      }
    }
  }, 60_000);
});

describe('partido completo', () => {
  const expert = (p: Partido): Action => solve(p.jugada, 32)?.[0] ?? legalActions(p.jugada)[0];
  const randomBot = (rng: Rng) => (p: Partido): Action => rng.pick(legalActions(p.jugada));
  function playAll(seed: number, bot: (p: Partido) => Action): Partido {
    let p = newPartido('libre', seed);
    let guard = 0;
    while (!p.done && guard++ < 200) {
      while (p.jugada.status === 'jugando' && guard++ < 200) p = act(p, bot(p), 3).p;
      if (!p.done) p = nextJugada(p);
    }
    return p;
  }

  test('se juega de principio a fin: seis jugadas, marcador, puntos y medalla', () => {
    const p = playAll(11, expert);
    expect(p.done).toBe(true);
    expect(p.outcomes).toHaveLength(JUGADAS_POR_PARTIDO);
    expect(p.outcomes.map((o) => o.minute)).toEqual([15, 30, 45, 60, 75, 90]);
    expect(p.gf).toBeGreaterThan(0);
    expect(p.score).toBe(p.outcomes.reduce((s, o) => s + o.points, 0));
    expect(gradeOf(p.score)).toBe('oro');
    // Acabado el partido no se puede seguir jugando
    expect(nextJugada(p)).toBe(p);
  });

  test('la habilidad manda: quien lee la pizarra saca mucho más que quien juega al azar', () => {
    let good = 0, bad = 0;
    for (let s = 0; s < 12; s++) {
      good += playAll(100 + s, expert).score;
      bad += playAll(100 + s, randomBot(makeRng(s))).score;
    }
    expect(good / 12).toBeGreaterThan(15000);
    expect(bad / 12).toBeLessThan(3000);
  }, 60_000);
});

describe('sesión táctica en la carrera', () => {
  const fresh = () => createCareer({ manager: 'Test', clubId: 'puertoclaro', difficulty: 'normal', seed: 7 });

  test('la pizarra lleva los nombres de tu once y del próximo rival', () => {
    const c = fresh();
    const names = namesFor(c);
    const me = userClub(c);
    const xi = new Set(c.lineup.map((id) => me.squad.find((p) => p.id === id)?.name.split(' ').slice(1).join(' ')));
    expect(names.mates.every((m) => xi.has(m.name))).toBe(true);
    const f = nextFixture(c)!;
    const opp = club(c, f.home === c.clubId ? f.away : f.home);
    const theirs = new Set(opp.squad.map((p) => p.name.split(' ').slice(1).join(' ')));
    expect(names.rivals.every((r) => theirs.has(r.name))).toBe(true);
  });

  test('premio pequeño, una vez por jornada y solo para el próximo partido', () => {
    const c = fresh();
    expect(sessionDone(c)).toBe(false);
    const xi = c.lineup.map((id) => userClub(c).squad.find((p) => p.id === id)!);
    const gold = applySession(c, 20000);
    expect(sessionDone(gold)).toBe(true);
    expect(gold.mods.oppBoost).toBe(c.mods.oppBoost - 1);
    const goldXi = gold.lineup.map((id) => userClub(gold).squad.find((p) => p.id === id)!);
    goldXi.forEach((p, i) => expect(p.form).toBeCloseTo(Math.min(9.5, xi[i].form + 0.15)));
    // Repetir la sesión en la misma jornada no da nada más
    expect(applySession(gold, 25000)).toBe(gold);
    // Sin medalla, no hay premio (pero cuenta como la sesión de la jornada)
    const none = applySession(c, 100);
    expect(none.mods.oppBoost).toBe(c.mods.oppBoost);
    expect(sessionDone(none)).toBe(true);
    // El «rival −1» se gasta en el partido siguiente y la sesión vuelve a estar disponible
    const after = playMatchday({ ...gold, events: [] }).career;
    expect(after.mods.oppBoost).toBe(0);
    if (after.md !== gold.md) expect(sessionDone(after)).toBe(false);
    // La pizarra de la sesión es la misma toda la jornada (no se puede repetir hasta que salga una fácil)
    expect(sessionSeed(c)).toBe(sessionSeed(structuredClone(c)));
  });
});
