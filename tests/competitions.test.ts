import { beforeEach, describe, expect, test } from 'vitest';
import { createCareer, playMatchday, simulateUntilDecision } from '../src/game/career';
import { startNextSeason, expiringPlayers } from '../src/game/season';
import { penalties } from '../src/game/cups';
import { EVENT_IDS, availableChoices, forceEvent, resolveEvent } from '../src/game/events';
import { SCHEMA, validateCareer } from '../src/game/migrations';
import { loadCareer } from '../src/game/save';
import { divisionClubs, objectiveText, table, totalMatchdays, userClub, userCupTie, userDivision } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import type { Career } from '../src/game/types';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  get length() { return this.m.size; }
}
const storage = new MemoryStorage();
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = storage;
beforeEach(() => storage.clear());

const fresh = (clubId = 'puertoclaro', seed = 11) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });

/** Juega hasta que la jornada de liga llegue a `md` (o termine la temporada), sin decisiones ni destituciones. */
function playTo(c: Career, md = Infinity): Career {
  while (c.phase === 'season' && c.md < md) {
    c = { ...c, events: [], board: { ...c.board, confidence: 60 } };
    c = playMatchday(c).career;
  }
  return c;
}

describe('dos divisiones', () => {
  test('las tres divisiones tienen diez clubes y su propia liguilla en las mismas jornadas', () => {
    const c = fresh();
    for (const d of [1, 2, 3] as const) expect(divisionClubs(c, d)).toHaveLength(10);
    expect(totalMatchdays(c)).toBe(18);
    for (let md = 1; md <= 18; md++) expect(c.fixtures.filter((f) => f.md === md)).toHaveLength(15);
    const divOf = new Map(c.clubs.map((x) => [x.id, x.division]));
    expect(c.fixtures.every((f) => divOf.get(f.home) === divOf.get(f.away))).toBe(true);
  });

  test('al terminar, los dos últimos de 1ª bajan y los dos primeros de 2ª suben con sus plantillas', () => {
    const c = playTo(fresh('montalban', 21));
    const end = c.phase === 'fired' ? { ...c, phase: 'season_end' as const } : c;
    expect(table(end, 1).every((r) => r.p === 18)).toBe(true);
    expect(table(end, 2).every((r) => r.p === 18)).toBe(true);
    const { relegated, promoted = [] } = end.pendingSeason!;
    expect(promoted).toHaveLength(2);
    expect(relegated).toEqual(table(end, 1).slice(-2).map((r) => r.clubId));
    expect(promoted).toEqual(table(end, 2).slice(0, 2).map((r) => r.clubId));
    const squadOf = (id: string) => end.clubs.find((x) => x.id === id)!.squad.map((p) => p.id);
    const next = startNextSeason(end, expiringPlayers(end).map((p) => p.id));
    for (const id of relegated) expect(next.clubs.find((x) => x.id === id)!.division).toBe(2);
    for (const id of promoted) {
      expect(next.clubs.find((x) => x.id === id)!.division).toBe(1);
      expect(next.clubs.find((x) => x.id === id)!.squad.some((p) => squadOf(id).includes(p.id))).toBe(true);
    }
    expect(next.news.some((n) => n.title.includes('suben a Primera'))).toBe(true);
  });

  /** Lleva a la última jornada con el usuario hundido en la tabla. */
  function lastPlace(confidence: number): Career {
    let c = playTo(fresh('sierranegra', 5), 18);
    for (const f of c.fixtures) {
      if (!f.result || (f.home !== c.clubId && f.away !== c.clubId)) continue;
      f.result = f.home === c.clubId ? { hg: 0, ag: 4 } : { hg: 4, ag: 0 };
    }
    c = { ...c, events: [], board: { ...c.board, confidence } };
    while (c.phase === 'season') c = playMatchday({ ...c, events: [] }).career;
    return c;
  }

  test('descender ya no es el despido automático si la junta aún confía', () => {
    const c = lastPlace(90);
    expect(c.pendingSeason!.relegated).toContain(c.clubId);
    expect(c.phase).toBe('season_end');
    expect(c.news.some((n) => n.title.includes('baja a Segunda'))).toBe(true);
    const next = startNextSeason(c, []);
    expect(userDivision(next)).toBe(2);
    expect(table(next)).toHaveLength(10);
    expect(objectiveText(next)).toMatch(/Segunda|Subir|ascenso|Mitad|descenso/);
  });

  test('si la junta ya no confía, el descenso sí cuesta el puesto (y llegan ofertas de emergencia)', () => {
    const c = lastPlace(20);
    expect(c.phase).toBe('unemployed');
    expect(c.firedReason).toMatch(/descendido/);
    expect(c.jobOffers.map((o) => o.kind)).toEqual(['emergencia', 'emergencia']);
  });

  test('se puede empezar en Segunda con la Operación Ascenso', () => {
    const c = fresh('salinas', 3);
    expect(userDivision(c)).toBe(2);
    expect(c.board.target).toBe(2);
    expect(objectiveText(c)).toBe('Subir a Primera (top 2)');
    expect(c.cups.map((x) => x.id)).toEqual(['copa']);
    const after = playTo(c, 4);
    expect(after.md).toBe(4);
  });
});

describe('copas', () => {
  test('la Copa Meridional se juega entera entre semana y corona a un campeón', () => {
    const c = playTo(fresh('puertoclaro', 31));
    const copa = c.cups.find((x) => x.id === 'copa')!;
    expect(copa.rounds.map((r) => r.ties.length)).toEqual([14, 8, 4, 2, 1]);
    expect(copa.seeded).toHaveLength(2);
    expect(copa.rounds.every((r) => r.ties.every((t) => t.winner === t.home || t.winner === t.away))).toBe(true);
    for (let k = 1; k < copa.rounds.length; k++) {
      const entrants = new Set(copa.rounds[k].ties.flatMap((t) => [t.home, t.away]));
      for (const t of copa.rounds[k - 1].ties) expect(entrants.has(t.winner!)).toBe(true);
    }
    expect(copa.champion).toBe(copa.rounds.at(-1)!.ties[0].winner);
    expect(copa.rounds.at(-1)!.ties[0].neutral).toBe(true);
    // Los partidos de copa del usuario quedan en sus resultados con la jornada de su ronda
    for (const r of c.results.filter((x) => x.comp === 'copa')) {
      expect(copa.rounds.find((round) => round.ties.some((t) => t.id === r.fixtureId))!.md).toBe(r.md);
    }
    // Un empate en una eliminatoria siempre se decide en los penaltis
    for (const t of copa.rounds.flatMap((r) => r.ties)) {
      if (t.result!.hg !== t.result!.ag) expect(t.result!.pens).toBeUndefined();
      else expect(t.winner).toBe(t.result!.pens![0] > t.result!.pens![1] ? t.home : t.away);
    }
  });

  test('el grande empieza en la Copa Continental ante siete rivales extranjeros', () => {
    const c = fresh('montalban', 8);
    const eu = c.cups.find((x) => x.id === 'europa')!;
    expect(c.guests).toHaveLength(7);
    expect(eu.rounds[0].ties).toHaveLength(4);
    expect(eu.rounds[0].ties.some((t) => t.home === c.clubId || t.away === c.clubId)).toBe(true);
    for (const g of c.guests) expect(g.base).toBeGreaterThanOrEqual(76);
    expect(fresh('puertoclaro').cups.some((x) => x.id === 'europa')).toBe(false);
  });

  test('la eliminatoria va antes que la liga y la jornada solo avanza con la liga', () => {
    let c = playTo(fresh('montalban', 8), 5); // Europa: cuartos antes de la jornada 5
    expect(userCupTie(c)?.cup.id).toBe('europa');
    const out = playMatchday({ ...c, events: [] });
    expect(out.result.comp).toBe('europa');
    expect(out.career.md).toBe(5);
    expect(userCupTie(out.career)).toBeUndefined();
    c = playMatchday({ ...out.career, events: [] }).career;
    expect(c.md).toBe(6);
    expect(c.results.filter((r) => !r.comp)).toHaveLength(5);
  });

  test('superar una ronda cobra el premio y paga la prima prometida', () => {
    const c = playTo(fresh('montalban', 8), 5);
    const prima = { ...c, events: [], mods: { ...c.mods, cupBonus: 400_000 } };
    const out = playMatchday(prima);
    const labels = out.career.ledger.slice(-6).map((l) => l.label);
    const won = out.career.cups.find((x) => x.id === 'europa')!.rounds[0].ties.find((t) => t.id === out.result.fixtureId)!.winner === c.clubId;
    if (won) {
      expect(labels.some((l) => l.startsWith('Copa Continental'))).toBe(true);
      expect(labels).toContain('Prima a la plantilla por pasar de ronda');
    }
    expect(out.career.mods.cupBonus).toBe(0);
  });

  test('la tanda de penaltis nunca acaba en empate', () => {
    const rng = makeRng(5);
    for (let i = 0; i < 200; i++) {
      const [a, b] = penalties(rng);
      expect(a).not.toBe(b);
      expect(Math.min(a, b)).toBeGreaterThanOrEqual(0);
    }
  });

  test('simular hasta la próxima decisión atraviesa jornadas de copa sin romperse', () => {
    let c = fresh('montalban', 13);
    for (let i = 0; i < 40 && c.phase === 'season'; i++) {
      while (c.events.length) c = resolveEvent(c, c.events[0].id, availableChoices(c, c.events[0])[0].id).career;
      c = simulateUntilDecision({ ...c, board: { ...c.board, confidence: 60 } }).career;
      expect(c.pendingMatch).toBeUndefined();
    }
    expect(['season_end', 'fired']).toContain(c.phase);
  });

  test('misma semilla, misma temporada (liga, copas y Europa)', () => {
    const a = playTo(fresh('montalban', 44));
    const b = playTo(fresh('montalban', 44));
    const strip = (c: Career) => JSON.stringify([c.fixtures, c.cups, c.balance, c.results.map((r) => [r.fixtureId, r.hg, r.ag, r.pens])]);
    expect(strip(a)).toBe(strip(b));
  });
});

describe('eventos nuevos', () => {
  const NEW_EVENTS = ['filtracion', 'pelea_entreno', 'fiesta_nocturna', 'virus', 'fondo_inversor', 'ultras', 'patrocinador_estilo', 'ojeador_joya', 'rival_ataca', 'arbitraje', 'prima_terceros', 'rotacion_copa', 'prima_ronda'];
  const fingerprint = (c: Career) => JSON.stringify([c.balance, c.board, c.fans, c.mods, c.lineup, userClub(c).approach, userClub(c).squad.map((p) => [p.id, p.ovr, p.pot, p.morale, p.out, p.fitness, p.form])]);

  test('el catálogo tiene 25 eventos propios y el hueco del dilema de la IA', () => {
    expect(EVENT_IDS.filter((id) => id !== 'dilema_ia')).toHaveLength(25);
    expect(EVENT_IDS).toContain('dilema_ia');
    for (const id of NEW_EVENTS) expect(EVENT_IDS).toContain(id);
  });

  test('cada opción de cada evento nuevo cambia el estado y titula como un periódico', () => {
    // Europa pendiente (cuartos antes de la jornada 5), resultados de liga ya jugados y plantilla con hueco
    const stage = playTo(fresh('montalban', 8), 5);
    stage.balance = 50_000_000;
    for (const id of NEW_EVENTS) {
      const probe = structuredClone(stage);
      const ev = forceEvent(probe, id, makeRng(4));
      expect(ev, id).toBeTruthy();
      for (const ch of ev!.choices) {
        const before = structuredClone(probe);
        const r = resolveEvent(before, ev!.id, ch.id);
        expect(r.blocked, `${id}/${ch.id}: ${r.outcome}`).toBeFalsy();
        expect(fingerprint(r.career), `${id}/${ch.id} no cambia nada`).not.toBe(fingerprint(before));
        expect(r.career.news[0].title.toLowerCase()).not.toContain(ch.label.toLowerCase());
        expect(r.career.news[0].title).not.toBe(ev!.title);
      }
    }
  });

  test('«Canterano pide paso» y «Estirón» ya no acaparan las apariciones', () => {
    let c = fresh('puertoclaro', 2);
    const seen: Record<string, number> = {};
    for (let s = 0; s < 3; s++) {
      while (c.phase === 'season') {
        for (const ev of c.events) seen[ev.def] = (seen[ev.def] ?? 0) + 1;
        while (c.events.length) c = resolveEvent(c, c.events[0].id, availableChoices(c, c.events[0])[0].id).career;
        c = playMatchday({ ...c, board: { ...c.board, confidence: 60 } }).career;
      }
      if (c.phase === 'fired') break;
      c = startNextSeason(c, expiringPlayers(c).map((p) => p.id));
    }
    const total = Object.values(seen).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(10);
    expect(((seen.canterano_minutos ?? 0) + (seen.joven_explota ?? 0)) / total).toBeLessThan(0.3);
    expect(Object.keys(seen).length).toBeGreaterThanOrEqual(8);
  });
});

describe('guardado v5', () => {
  /** Reconstruye cómo era un guardado v4: una sola división, clubes de reserva y sin copas. */
  function asV4(c: Career): Record<string, unknown> {
    const v4 = structuredClone(c) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    v4.version = 4;
    const first = new Set(divisionClubs(c, 1).map((x) => x.id));
    v4.clubs = v4.clubs.filter((cl: { id: string }) => first.has(cl.id)).map(({ division: _d, ...cl }: Record<string, unknown>) => cl); // eslint-disable-line @typescript-eslint/no-unused-vars
    v4.fixtures = v4.fixtures.filter((f: { home: string }) => first.has(f.home));
    v4.reserveClubs = ['alcores', 'mirabel', 'tormes'];
    delete v4.guests; delete v4.cups;
    delete v4.stats.cups; delete v4.stats.euroTitles; delete v4.stats.promotions;
    delete v4.mods.cupBonus;
    delete v4.startDivision; delete v4.jobOffers; delete v4.facilities; delete v4.idolId; delete v4.officeNext;
    return v4;
  }

  test('un guardado v4 a mitad de temporada migra (v4 → v5 → v6) con la 2ª y la 3ª creadas y al día', () => {
    const c = playTo(fresh('puertoclaro', 9), 4);
    storage.setItem('mister:career', JSON.stringify({ format: 'mister-save', schema: 4, rev: 3, career: asV4(c) }));
    storage.setItem('mister:career:rev', '3');
    const res = loadCareer();
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const m = res.career;
    expect(res.migratedFrom).toBe(4);
    expect(m.version).toBe(SCHEMA);
    expect(validateCareer(m)).toBeNull();
    for (const d of [1, 2, 3] as const) expect(divisionClubs(m, d)).toHaveLength(10);
    expect(table(m, 2).every((r) => r.p === m.md - 1)).toBe(true);
    expect(table(m, 3).every((r) => r.p === m.md - 1)).toBe(true);
    expect(m.fixtures.filter((f) => f.md === m.md && !f.result)).toHaveLength(15);
    expect(m).toMatchObject({ md: c.md, balance: c.balance, cups: [], guests: [], mods: { cupBonus: 0 } });
    expect(m.stats).toMatchObject({ cups: 0, euroTitles: 0, promotions: 0 });
    expect('reserveClubs' in m).toBe(false);
    expect(userClub(m).squad.map((p) => p.id)).toEqual(userClub(c).squad.map((p) => p.id));
    // Y se puede seguir jugando: la temporada termina y la siguiente ya trae copas
    let next = playTo(m);
    if (next.phase === 'fired') next = { ...next, phase: 'season_end' };
    next = startNextSeason(next, []);
    expect(next.cups.length).toBeGreaterThan(0);
    expect(validateCareer(next)).toBeNull();
  });

  test('un cuadro de copa dañado no pasa la validación (iría a cuarentena, no se borra)', () => {
    const c = fresh() as unknown as Record<string, unknown>;
    c.cups = [{ id: 'copa', rounds: [{ name: 'x', ties: 'no' }] }];
    expect(validateCareer(c)).toMatch(/copa/);
  });
});
