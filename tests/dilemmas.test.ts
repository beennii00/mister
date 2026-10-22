import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { forceEvent, maybeTriggerEvent, queueDilemma, resolveEvent } from '../src/game/events';
import { validateDilemma, type Dilemma } from '../src/game/dilemmas';
import { userClub } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import type { Career } from '../src/game/types';

const fresh = (seed = 31) => createCareer({ manager: 'Test', clubId: 'montalban', difficulty: 'normal', seed });

/** Un dilema bien formado sobre el primer jugador de la plantilla. */
function sample(c: Career, over: Partial<Dilemma> = {}): Dilemma {
  const p = userClub(c).squad[3];
  return {
    topic: 'vestuario', role: 'jugador', player: p.name,
    title: `${p.name} pide jugar de otra manera`,
    body: `${p.name} cree que el equipo le desaprovecha y lo ha dicho delante de todo el vestuario. Espera una respuesta antes del próximo partido.`,
    choices: [
      { label: 'Darle la razón', desc: 'Le das el protagonismo que pide delante de todos.', result: 'Sale del despacho con una sonrisa; algún veterano frunce el ceño.', headline: `El míster da la razón a ${p.name}`, effects: ['jugador_mas', 'vestuario_menos'] },
      { label: 'Mantener el plan', desc: 'El sistema está por encima de cualquier nombre.', result: 'El grupo entiende el mensaje, aunque él no lo comparte.', headline: 'El míster no se mueve de su plan', effects: ['vestuario_mas', 'jugador_menos'] },
      { label: 'Multarle por hablar', desc: 'Lo del vestuario se queda en el vestuario.', result: 'La multa llega a la prensa y la junta aplaude la mano dura.', headline: `Multa para ${p.name} por sus palabras`, effects: ['caja_mas', 'junta_mas', 'jugador_menos'] },
    ],
    ...over,
  };
}

describe('dilemas inventados por la IA', () => {
  test('el validador acepta un dilema equilibrado y rechaza los que descuadran el juego', () => {
    const c = fresh();
    const names = userClub(c).squad.map((p) => p.name);
    const ok = sample(c);
    expect(typeof validateDilemma(ok, names)).toBe('object');
    const bad = (choices: Dilemma['choices']) => validateDilemma({ ...ok, choices }, names);
    const [a, b] = ok.choices;
    expect(bad([a])).toMatch(/2 o 3/);
    expect(bad([a, { ...b, effects: ['vestuario_mas', 'aficion_mas'] }])).toMatch(/a favor y otro en contra/);
    expect(bad([a, { ...b, effects: ['vestuario_mas', 'vestuario_menos'] }])).toMatch(/sube y baja/);
    expect(bad([a, { ...b, effects: ['vestuario_mas', 'ganar_liga' as never] }])).toMatch(/catálogo/);
    expect(bad([a, { ...b, effects: [...a.effects] }])).toMatch(/mismos efectos/);
    expect(validateDilemma({ ...ok, player: 'Pedro Inventado' }, names)).toMatch(/fuera de la plantilla/);
    expect(validateDilemma({ ...ok, role: 'presidente', player: undefined }, names)).toMatch(/jugador sin jugador/);
  });

  test('la reserva guarda como mucho dos dilemas válidos y nunca en el reto del día', () => {
    let c = fresh();
    c = queueDilemma(c, { ...sample(c), choices: [] });
    expect(c.dilemmas ?? []).toHaveLength(0);
    for (let i = 0; i < 3; i++) c = queueDilemma(c, sample(c));
    expect(c.dilemmas).toHaveLength(2);
    const daily = { ...fresh(), daily: true };
    expect(queueDilemma(daily, sample(daily)).dilemmas ?? []).toHaveLength(0);
  });

  test('un dilema de la reserva se convierte en evento y cada opción aplica sus efectos del catálogo', () => {
    const c = queueDilemma(fresh(), sample(fresh()));
    const p = userClub(c).squad[3];
    const ev = forceEvent(c, 'dilema_ia', makeRng(1))!;
    expect(ev.playerId).toBe(p.id);
    expect(c.dilemmas).toHaveLength(0);
    expect(ev.choices.map((x) => x.effects.length)).toEqual([2, 2, 3]);
    expect(ev.choices[2].effects[0].text).toMatch(/€/);   // la cifra la pone el juego
    // Multarle: entra dinero, sube la junta y baja la moral del jugador
    const before = { balance: c.balance, board: c.board.confidence, morale: p.morale };
    const r = resolveEvent(c, ev.id, 'c');
    const p2 = userClub(r.career).squad.find((x) => x.id === p.id)!;
    expect(r.career.balance).toBe(before.balance + Number(ev.data.amount));
    expect(r.career.board.confidence).toBeGreaterThan(before.board);
    expect(p2.morale).toBeLessThan(before.morale);
    expect(r.outcome).toMatch(/multa/i);
    expect(r.career.news[0].title).toBe(`Multa para ${p.name} por sus palabras`);
  });

  test('con dilemas en la reserva el sorteo los saca a veces; sin reserva o en el reto del día, nunca', () => {
    let hits = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const c = queueDilemma(fresh(seed), sample(fresh(seed)));
      c.md = 6;
      maybeTriggerEvent(c, makeRng(seed), 1);
      if (c.events[0]?.def === 'dilema_ia') { hits++; expect(c.events[0].ai).toBe(true); expect(c.narratives.some((n) => n.kind === 'evento')).toBe(false); }
    }
    expect(hits).toBeGreaterThan(5);
    for (let seed = 1; seed <= 30; seed++) {
      const c = fresh(seed);
      c.md = 6;
      maybeTriggerEvent(c, makeRng(seed), 1);
      expect(c.events[0]?.def).not.toBe('dilema_ia');
      const d = { ...queueDilemma(fresh(seed), sample(fresh(seed))), daily: true, md: 6 };
      maybeTriggerEvent(d, makeRng(seed), 1);
      expect(d.events[0]?.def).not.toBe('dilema_ia');
    }
  });

  test('si el protagonista se ha ido, el dilema se descarta sin romper nada', () => {
    const c = queueDilemma(fresh(), sample(fresh()));
    userClub(c).squad.splice(3, 1);
    expect(forceEvent(c, 'dilema_ia', makeRng(1))).toBeNull();
    expect(c.dilemmas).toHaveLength(0);
  });
});

describe('variedad de los eventos propios', () => {
  test('la misma situación se cuenta con redacciones distintas según la partida, y siempre igual en la misma', () => {
    const titles = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      let c = fresh(seed);
      while (c.md < 3) c = playMatchday({ ...c, events: [] }).career;
      const a = forceEvent(structuredClone(c), 'filtracion', makeRng(1))!;
      const b = forceEvent(structuredClone(c), 'filtracion', makeRng(99))!;
      expect(b.title).toBe(a.title);   // no depende del generador de la partida
      titles.add(a.title);
    }
    expect(titles.size).toBe(2);
  });
});
