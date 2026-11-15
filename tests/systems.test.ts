import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { EVENT_IDS, eventEligible, forceEvent, resolveEvent } from '../src/game/events';
import { MORE_DEFS } from '../src/game/events-more';
import { expiringPlayers, startNextSeason } from '../src/game/season';
import { MAX_SQUAD, acceptOffer, buyPlayer, counterAmount, counterChance, counterOffer, maybeIncomingOffer, quickSalePrice, quickSell, rejectOffer, renewContract, renewalTerms } from '../src/game/transfers';
import { makePlayer, roundMoney } from '../src/game/data';
import { divisionClubs, positionOf, totalMatchdays, userClub } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import type { Career } from '../src/game/types';

const fresh = (clubId = 'puertoclaro', seed = 7) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });

/** Juega n jornadas de liga (con las eliminatorias que caigan entre medias). */
function play(c: Career, n: number): Career {
  const target = c.md + n;
  while (c.md < target && c.phase === 'season') {
    c = { ...c, events: [], board: { ...c.board, confidence: 60 } };
    c = playMatchday(c).career;
  }
  return c;
}

describe('transacciones', () => {
  test('aceptar una oferta cobra, retira al jugador y cuenta el beneficio', () => {
    const c = fresh();
    const p = userClub(c).squad.find((x) => x.pos === 'DC')!;
    p.boughtFor = 100_000;
    const offer = maybeIncomingOffer(c, makeRng(1), true, p.id, 1.2)!;
    const r = acceptOffer(c, offer.id);
    expect(r.ok).toBe(true);
    expect(r.career.balance).toBe(c.balance + offer.amount);
    expect(userClub(r.career).squad.some((x) => x.id === p.id)).toBe(false);
    expect(r.career.offers).toHaveLength(0);
    expect(r.career.stats.profitSales).toBe(1);
    expect(r.career.lineup.filter(Boolean)).toHaveLength(11);
  });

  test('rechazar una oferta enfada a un ambicioso', () => {
    const c = fresh();
    const p = userClub(c).squad[0];
    p.personality = 'ambicioso';
    p.morale = 70;
    const offer = maybeIncomingOffer(c, makeRng(2), true, p.id, 1.1)!;
    const r = rejectOffer(c, offer.id);
    expect(userClub(r.career).squad.find((x) => x.id === p.id)!.morale).toBe(60);
    expect(r.career.offers).toHaveLength(0);
  });

  test('negociar una oferta recibida: se vende más caro, el comprador se planta o la retira', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 120 && seen.size < 4; seed++) {
      const c = fresh('puertoclaro', seed);
      const p = userClub(c).squad.find((x) => x.pos === 'DC')!;
      const offer = maybeIncomingOffer(c, makeRng(seed), true, p.id, 1)!;
      for (const kind of ['modesta', 'ambiciosa'] as const) {
        const r = counterOffer(c, offer.id, kind);
        const still = r.career.offers.find((o) => o.id === offer.id);
        if (r.ok) {
          expect(r.career.balance).toBe(c.balance + counterAmount(offer, kind));
          expect(userClub(r.career).squad.some((x) => x.id === p.id)).toBe(false);
          seen.add('venta');
        } else if (kind === 'modesta' && still) {
          // Se planta: mantiene su cifra, no admite otra contraoferta y aún se puede aceptar
          expect(still).toMatchObject({ amount: offer.amount, hardened: true });
          expect(counterChance(r.career, still, 'ambiciosa')).toBe(0);
          expect(counterOffer(r.career, offer.id, 'ambiciosa').ok).toBe(false);
          expect(acceptOffer(r.career, offer.id).ok).toBe(true);
          seen.add('firme');
        } else if (kind === 'modesta') {
          // Pedir poco también tiene riesgo: a veces se levanta de la mesa
          expect(userClub(r.career).squad.some((x) => x.id === p.id)).toBe(true);
          seen.add('modesta retirada');
        } else {
          expect(still).toBeUndefined();
          expect(userClub(r.career).squad.some((x) => x.id === p.id)).toBe(true);
          seen.add('retirada');
        }
      }
    }
    expect([...seen].sort()).toEqual(['firme', 'modesta retirada', 'retirada', 'venta']);
  });

  test('quien ya paga de más deja menos margen para apretar', () => {
    const c = fresh();
    const p = userClub(c).squad.find((x) => x.age > 23)!;
    const fair = maybeIncomingOffer(c, makeRng(3), true, p.id, 1)!;
    const generous = { ...fair, amount: fair.amount * 1.4 };
    expect(counterChance(c, generous, 'modesta')).toBeLessThan(counterChance(c, fair, 'modesta'));
    expect(counterChance(c, fair, 'ambiciosa')).toBeLessThan(counterChance(c, fair, 'modesta'));
  });

  test('renovar solo con 2 o menos años y con las condiciones anunciadas', () => {
    const c = fresh();
    const p = userClub(c).squad[3];
    p.contract = 3;
    expect(renewContract(c, p.id).ok).toBe(false);
    p.contract = 1;
    const terms = renewalTerms(p);
    const r = renewContract(c, p.id);
    const after = userClub(r.career).squad.find((x) => x.id === p.id)!;
    expect(after.wage).toBe(terms.wage);
    expect(after.contract).toBe(terms.years);
  });

  test('regatear tiene coste: si falla, el precio sube un 20% y ya no admite rebajas', () => {
    let failed = false, succeeded = false;
    for (let seed = 1; seed <= 40 && !(failed && succeeded); seed++) {
      const c = fresh('montalban', seed);
      const target = [...c.market].filter((m) => m.age > 20 && m.age < 30).sort((a, b) => a.price - b.price)[0];
      const r = buyPlayer(c, target.id, true);
      if (r.ok) {
        succeeded = true;
        expect(r.career.balance).toBe(c.balance - roundMoney(target.price * 0.85));
        expect(userClub(r.career).squad.some((p) => p.id === target.id)).toBe(true);
      } else {
        failed = true;
        const m = r.career.market.find((x) => x.id === target.id)!;
        expect(m.hardened).toBe(true);
        expect(m.price).toBeGreaterThan(target.price);
        expect(r.career.balance).toBe(c.balance);
        expect(buyPlayer(r.career, target.id, true).msg).toMatch(/no admite rebajas/);
        const full = buyPlayer(r.career, target.id);
        expect(full.ok).toBe(true);
        expect(full.career.balance).toBe(r.career.balance - m.price);
      }
    }
    expect(failed && succeeded).toBe(true);
  });

  test('el mercado incluye un fichaje estrella por encima del nivel del once', () => {
    const c = fresh('sierranegra', 5);
    const star = c.market.find((m) => m.star)!;
    expect(star).toBeDefined();
    const ref = [...userClub(c).squad].sort((a, b) => b.ovr - a.ovr).slice(0, 14).reduce((s, p) => s + p.ovr, 0) / 14;
    expect(star.ovr).toBeGreaterThan(ref + 4);
  });

  test('no se puede superar el máximo de plantilla', () => {
    const c = fresh();
    const squad = userClub(c).squad;
    const rng = makeRng(9);
    while (squad.length < MAX_SQUAD) squad.push(makePlayer(rng, { pos: 'MC', ovr: 50, age: 20, pot: 60 }));
    const cheapest = [...c.market].sort((a, b) => a.price - b.price)[0];
    const r = buyPlayer(c, cheapest.id);
    expect(r.ok).toBe(false);
    expect(r.msg).toMatch(/Plantilla completa/);
  });

  test('vender al capitán nombra a otro y mantiene un once válido', () => {
    const c = fresh();
    const cap = userClub(c).captainId!;
    const r = quickSell(c, cap);
    expect(r.ok).toBe(true);
    const cl = userClub(r.career);
    expect(cl.captainId).toBeDefined();
    expect(cl.captainId).not.toBe(cap);
    expect(cl.squad.some((x) => x.id === cl.captainId)).toBe(true);
    expect(r.career.lineup.filter(Boolean)).toHaveLength(11);
    expect(r.career.balance).toBe(c.balance + quickSalePrice(userClub(c).squad.find((x) => x.id === cap)!));
  });
});

describe('cambio de temporada', () => {
  test('contratos, cantera, ascensos y reinicio de la temporada', () => {
    let c = play(fresh('montalban', 21), totalMatchdays(fresh()));
    if (c.phase === 'fired') c = { ...c, phase: 'season_end' };
    expect(c.phase).toBe('season_end');
    const expiring = expiringPlayers(c);
    expect(expiring.length).toBeGreaterThan(0);
    const keep = expiring[0];
    const terms = renewalTerms(keep);
    const relegated = c.pendingSeason!.relegated;
    const promoted = c.pendingSeason!.promoted!;
    const oldIds = new Set(userClub(c).squad.map((p) => p.id));
    const next = startNextSeason(c, [keep.id]);
    const squad = userClub(next).squad;

    expect(next.season).toBe(2);
    expect(squad.find((p) => p.id === keep.id)).toMatchObject({ contract: terms.years, wage: terms.wage });
    for (const p of expiring.slice(1)) expect(squad.some((x) => x.id === p.id)).toBe(false);
    const youth = squad.filter((p) => !oldIds.has(p.id));
    expect(youth).toHaveLength(2);
    for (const y of youth) { expect(y.academy).toBe(true); expect(y.age).toBeLessThanOrEqual(17); }
    for (const id of relegated) expect(next.clubs.find((x) => x.id === id)!.division).toBe(2);
    for (const id of promoted) expect(next.clubs.find((x) => x.id === id)!.division).toBe(1);
    expect(divisionClubs(next, 1)).toHaveLength(10);
    expect(divisionClubs(next, 2)).toHaveLength(10);
    for (const cl of next.clubs) if (cl.id !== next.clubId) expect(cl.squad.length).toBeGreaterThanOrEqual(22);
    for (const cl of next.clubs) for (const p of cl.squad) expect(p.season.apps).toBe(0);
    expect(next.fixtures.every((f) => !f.result)).toBe(true);
    expect(next.results).toHaveLength(0);
    expect(next.pendingSeason).toBeUndefined();
    expect(next.history).toHaveLength(1);
    expect(next.mods).toMatchObject({ sponsorClause: 0, bonusMult: 1, staffCuts: false });
    expect(next.challenges.every((x) => !x.done)).toBe(true);
    expect(next.lineup.filter(Boolean)).toHaveLength(11);
  });
});

describe('eventos', () => {
  // Una carrera a mitad de temporada con condiciones variadas para que casi todos los eventos sean elegibles.
  function stage(): Career {
    const c = play(fresh('puertoclaro', 3), 8);
    const sq = userClub(c).squad;
    sq[5].morale = 20; sq[5].personality = 'ambicioso';             // quiere_salir
    const kid = sq.find((p) => p.age <= 20 && p.pot - p.ovr >= 8);  // canterano_minutos
    if (kid) c.lineup = c.lineup.map((id) => (id === kid.id ? null : id));
    c.results = c.results.map((r) => (r.home === c.clubId ? { ...r, hg: 0, ag: 2 } : { ...r, hg: 2, ag: 0 })); // malos resultados
    c.stats.streak = -3;
    return c;
  }

  const fingerprint = (c: Career) => JSON.stringify([c.balance, c.board, c.fans, c.mods, c.offers, c.lineup, userClub(c).squad.map((p) => [p.id, p.ovr, p.pot, p.morale, p.wage, p.contract, p.out, p.fitness, p.form]), userClub(c).approach]);

  test('el escenario cubre casi todos los eventos (los tests no se saltan en silencio)', () => {
    const base = stage();
    const eligible = EVENT_IDS.filter((id) => eventEligible(base, id));
    expect(eligible.length, `elegibles: ${eligible.join(', ')}`).toBeGreaterThanOrEqual(10);
  });

  // Se cubren en otros archivos con su propio escenario (no se pueden dar aquí): así no pasan en silencio
  const COVERED_ELSEWHERE: Record<string, string> = {
    rival_ataca: 'competitions.test.ts (eventos nuevos)', prima_terceros: 'competitions.test.ts (eventos nuevos)',
    presion_financiera: 'systems.test.ts (presión financiera)',
    dilema_ia: 'dilemmas.test.ts', junta_objetivo: 'systems.test.ts (objetivos de la junta)',
    ...Object.fromEntries(MORE_DEFS.map((d) => [d.id, 'events-more.test.ts'])),
  };
  for (const id of EVENT_IDS) {
    test(`cada opción de «${id}» cambia el estado`, (ctx) => {
      const base = stage();
      if (!eventEligible(base, id)) {
        expect(COVERED_ELSEWHERE[id], `«${id}» no es elegible aquí y no está cubierto en otro test`).toBeDefined();
        ctx.skip(`no aplicable en este escenario; cubierto en ${COVERED_ELSEWHERE[id]}`);
      }
      const probe = structuredClone(base);
      const ev = forceEvent(probe, id, makeRng(4));
      if (!ev) return ctx.skip('el evento no se puede crear en este escenario');
      for (const ch of ev.choices) {
        const before = structuredClone(probe);
        const r = resolveEvent(before, ev.id, ch.id);
        if (r.blocked) continue;
        expect(r.career.events.some((e) => e.id === ev.id)).toBe(false);
        expect(r.outcome.length).toBeGreaterThan(5);
        // Titular de periódico propio, no «título: infinitivo del botón»
        expect(r.career.news[0].title, `${id}/${ch.id}`).not.toBe(ev.title);
        expect(r.career.news[0].title.toLowerCase()).not.toContain(ch.label.toLowerCase());
        expect(fingerprint(r.career), `${id}/${ch.id} no cambia nada`).not.toBe(fingerprint(before));
      }
    });
  }
});

describe('objetivos de la junta (evento junta_objetivo)', () => {
  // A mitad de temporada; el objetivo se fija para forzar cada variante (subir si vas 2+ puestos por encima, bajar si
  // vas 3+ por debajo). La posición depende de la simulación, así que se busca una partida que sirva para cada caso.
  function midSeason(target: number): Career {
    for (let seed = 3; seed < 40; seed++) {
      const c = play(fresh('puertoclaro', seed), 8);
      const p = positionOf(c);
      if ((target > 1 && p <= target - 2) || (target === 1 && p >= target + 3)) return { ...c, board: { ...c.board, target, originalTarget: target, confidence: 50 } };
    }
    throw new Error('ninguna partida sirve para este objetivo');
  }

  test('subir el listón: aceptar endurece el objetivo un escalón con prima ×1,5; rechazar cuesta confianza', () => {
    const c = midSeason(8);
    const ev = forceEvent(structuredClone(c), 'junta_objetivo', makeRng(2))!;
    expect(ev.data.mode).toBe('subir');
    const nt = Number(ev.data.nt);
    expect(nt).toBeLessThan(8);
    const yes = resolveEvent({ ...structuredClone(c), events: [ev] }, ev.id, 'aceptar').career;
    expect(yes.board.target).toBe(nt);
    expect(yes.mods.bonusMult).toBe(1.5);
    expect(yes.board.confidence).toBe(55);
    const no = resolveEvent({ ...structuredClone(c), events: [ev] }, ev.id, 'rechazar').career;
    expect(no.board.target).toBe(8);
    expect(no.board.confidence).toBe(44);
  });

  test('rebajar expectativas: aceptar suaviza el objetivo con recorte de caja; rechazar mantiene la presión', () => {
    const c = midSeason(1);
    const ev = forceEvent(structuredClone(c), 'junta_objetivo', makeRng(2))!;
    expect(ev.data.mode).toBe('bajar');
    const nt = Number(ev.data.nt), cut = Number(ev.data.cut);
    expect(nt).toBeGreaterThan(1);
    const yes = resolveEvent({ ...structuredClone(c), events: [ev] }, ev.id, 'aceptar').career;
    expect(yes.board.target).toBe(nt);
    expect(yes.balance).toBe(c.balance - cut);
    expect(yes.board.confidence).toBe(53);
    const no = resolveEvent({ ...structuredClone(c), events: [ev] }, ev.id, 'rechazar').career;
    expect(no.board.target).toBe(1);
    expect(no.board.confidence).toBe(48);
    const morale = (x: Career) => userClub(x).squad.reduce((s, p) => s + p.morale, 0);
    expect(morale(no)).toBeGreaterThan(morale(c));
  });
});

describe('presión financiera', () => {
  test('no aparece con la caja por encima del presupuesto anual; con la caja justa, cada opción cambia el estado', () => {
    const rich = play(fresh('puertoclaro', 3), 4);
    expect(rich.balance).toBeGreaterThanOrEqual(15_000_000);
    expect(eventEligible(rich, 'presion_financiera')).toBe(false);
    const tight = { ...rich, balance: 3_000_000 };
    expect(eventEligible(tight, 'presion_financiera')).toBe(true);
    const ev = forceEvent(structuredClone(tight), 'presion_financiera', makeRng(4))!;
    for (const ch of ev.choices) {
      const r = resolveEvent({ ...structuredClone(tight), events: [ev] }, ev.id, ch.id);
      expect(r.blocked).toBeFalsy();
      expect(JSON.stringify([r.career.balance, r.career.mods])).not.toBe(JSON.stringify([tight.balance, tight.mods]));
    }
  });
});
