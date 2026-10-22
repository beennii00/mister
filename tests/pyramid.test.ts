import { beforeEach, describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { acceptJob, startNextSeason, expiringPlayers } from '../src/game/season';
import { retire, sackLine } from '../src/game/jobs';
import { gateMult, officeAction, potentialRange, projectBlocker, startProject } from '../src/game/club';
import { quickSell, renewContract } from '../src/game/transfers';
import { clubFinances, divisionOf, draftOffers, startObjective, tierClubs } from '../src/game/data';
import { divisionClubs, table, userClub, userDivision } from '../src/game/league';
import { ACHIEVEMENTS } from '../src/game/progression';
import { SCHEMA, validateCareer } from '../src/game/migrations';
import { loadCareer } from '../src/game/save';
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

const fresh = (clubId = 'minera', seed = 4) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });

/** Juega hasta la jornada de liga `md` (o el final), sin decisiones y sin que la junta pierda la paciencia. */
function playTo(c: Career, md = Infinity): Career {
  while (c.phase === 'season' && c.md < md) {
    c = { ...c, events: [], board: { ...c.board, confidence: 60 } };
    c = playMatchday(c).career;
  }
  return c;
}

/** Última jornada con el marcador forzado en todos los partidos del usuario (victorias o derrotas). */
function forceSeason(c: Career, win: boolean, confidence: number, credibility = c.credibility): Career {
  c = playTo(c, 18);
  for (const f of c.fixtures) {
    if (!f.result || (f.home !== c.clubId && f.away !== c.clubId)) continue;
    const mineHome = f.home === c.clubId;
    f.result = win === mineHome ? { hg: 4, ag: 0 } : { hg: 0, ag: 4 };
  }
  c = { ...c, events: [], credibility, board: { ...c.board, confidence } };
  while (c.phase === 'season') c = playMatchday({ ...c, events: [] }).career;
  return c;
}

describe('la pirámide de tres divisiones', () => {
  test('una carrera puede empezar en el barro de Tercera', () => {
    const c = fresh('minera', 4);
    expect(userDivision(c)).toBe(3);
    expect(c.startDivision).toBe(3);
    expect(c.facilities).toMatchObject({ level: 1, baseLevel: 1, built: [] });
    expect(c.balance).toBeGreaterThanOrEqual(800_000);
    expect(c.balance).toBeLessThanOrEqual(2_600_000);
    expect(c.board.target).toBe(startObjective('minera'));
    expect(c.cups.map((x) => x.id)).toEqual(['copa']);
    expect(userClub(c).squad.some((p) => p.id === c.idolId)).toBe(true);
    for (const id of tierClubs(3)) expect(clubFinances(id).budget).toBeLessThanOrEqual(2_600_000);
  });

  test('las otras dos divisiones se simulan al día, en ligero y de forma determinista', () => {
    const a = playTo(fresh('minera', 4), 7);
    for (const d of [1, 2, 3] as const) expect(table(a, d).every((r) => r.p === 6)).toBe(true);
    const b = playTo(fresh('minera', 4), 7);
    expect(JSON.stringify(b.fixtures)).toBe(JSON.stringify(a.fixtures));
  });

  test('al cerrar la temporada, los dos de arriba suben y los dos de abajo bajan en cada frontera', () => {
    let c = playTo(fresh('montalban', 21));
    if (c.phase !== 'season_end') c = { ...c, phase: 'season_end', jobOffers: [] };
    const { relegated, promoted = [], down2 = [], up3 = [] } = c.pendingSeason!;
    expect([relegated, promoted, down2, up3].map((x) => x.length)).toEqual([2, 2, 2, 2]);
    expect(down2).toEqual(table(c, 2).slice(-2).map((r) => r.clubId));
    expect(up3).toEqual(table(c, 3).slice(0, 2).map((r) => r.clubId));
    const next = startNextSeason(c, expiringPlayers(c).map((p) => p.id));
    const div = (id: string) => next.clubs.find((x) => x.id === id)!.division;
    for (const id of relegated) expect(div(id)).toBe(2);
    for (const id of promoted) expect(div(id)).toBe(1);
    for (const id of down2) expect(div(id)).toBe(3);
    for (const id of up3) expect(div(id)).toBe(2);
    for (const d of [1, 2, 3] as const) expect(divisionClubs(next, d)).toHaveLength(10);
  });

  test('acabar en el fondo de Tercera es cese directo (desde el segundo año con el club); sin prestigio, también el final', () => {
    const graced = forceSeason(fresh('minera', 4), false, 90, 70);
    expect(graced.phase).toBe('season_end');  // primer año: lo decide la confianza de la junta
    const secondYear = startNextSeason(graced, []);
    const withName = forceSeason(secondYear, false, 90, 70);
    expect(withName.phase).toBe('unemployed');
    expect(withName.firedReason).toMatch(/fondo de Tercera/);
    expect(withName.jobOffers).toHaveLength(2);
    const nobody = forceSeason(secondYear, false, 90, 40);
    expect(nobody.phase).toBe('fired');
    expect(nobody.jobOffers).toHaveLength(0);
  });
});

describe('mercado de banquillos', () => {
  /** Cese a mitad de temporada: confianza por los suelos tras la jornada 6. */
  function sackedMidSeason(credibility: number): Career {
    let c = playTo(fresh('puertoclaro', 9), 7);
    c = { ...c, events: [], credibility, board: { ...c.board, confidence: 1 } };
    const md = c.md;
    while (c.md === md && c.phase === 'season') c = playMatchday({ ...c, events: [] }).career;
    return c;
  }

  test('con cartel, el cese lleva al paro con dos ofertas de clubes en apuros', () => {
    const c = sackedMidSeason(70);
    expect(c.phase).toBe('unemployed');
    expect(c.jobOffers).toHaveLength(2);
    expect(new Set(c.jobOffers.map((o) => o.clubId)).size).toBe(2);
    for (const o of c.jobOffers) {
      expect(o.clubId).not.toBe('puertoclaro');
      expect(o.kind).toBe('emergencia');
      expect(c.clubs.find((x) => x.id === o.clubId)!.division).toBeGreaterThanOrEqual(1);
    }
    expect(validateCareer(c)).toBeNull();
  });

  test('aceptar una oferta de emergencia sienta al míster en otro banquillo y la temporada sigue', () => {
    const c = sackedMidSeason(70);
    const target = c.jobOffers[0].clubId;
    const n = acceptJob(c, target);
    expect(n.clubId).toBe(target);
    expect(n.phase).toBe('season');
    expect(n.md).toBe(c.md);
    expect(n.results).toHaveLength(0);
    expect(n.promises.some((p) => p.status === 'pending')).toBe(false);
    expect(n.board).toMatchObject({ confidence: 55, target: 8 });
    expect(n.lineup.filter(Boolean)).toHaveLength(11);
    expect(userClub(n).squad.some((p) => p.id === n.idolId)).toBe(true);
    expect(n.balance).toBeGreaterThan(0);
    expect(n.credibility).toBe(c.credibility); // la palabra del míster viaja con él
    const after = playTo(n, n.md + 1);
    expect(after.md).toBe(n.md + 1);
    expect(validateCareer(after)).toBeNull();
  });

  test('sin prestigio (palabra bajo 25) el cese es el final; rechazar las ofertas, también', () => {
    expect(sackedMidSeason(20).phase).toBe('fired');
    const offered = sackedMidSeason(70);
    expect(retire(offered).phase).toBe('fired');
  });

  test('cesado al final del curso: aceptar arranca la temporada siguiente con el club nuevo', () => {
    const c = forceSeason(fresh('sierranegra', 5), false, 20, 70);
    expect(c.phase).toBe('unemployed');
    const target = c.jobOffers[0].clubId;
    const n = acceptJob(c, target);
    expect(n.phase).toBe('season');
    expect(n.season).toBe(2);
    expect(n.clubId).toBe(target);
    expect(n.history.at(-1)!.clubId).toBe('sierranegra');
    expect(n.jobOffers).toHaveLength(0);
    expect(validateCareer(n)).toBeNull();
  });

  test('una gran temporada trae una oferta de un club superior: aceptarla o seguir', () => {
    const c = forceSeason(fresh('minera', 4), true, 70);
    expect(c.phase).toBe('season_end');
    expect(c.pendingSeason!.up3).toContain('minera');
    expect(c.jobOffers).toHaveLength(1);
    const offer = c.jobOffers[0];
    expect(offer.kind).toBe('merito');
    expect(divisionOf(offer.clubId)).toBeLessThan(3);
    const stay = startNextSeason(c, []);
    expect(stay.clubId).toBe('minera');
    expect(userDivision(stay)).toBe(2);
    expect(stay.stats.promotions).toBe(1);
    const jump = startNextSeason(c, [], offer.clubId);
    expect(jump.clubId).toBe(offer.clubId);
    expect(jump.history.at(-1)!.clubId).toBe('minera');
    expect(jump.jobOffers).toHaveLength(0);
  });

  test('el carácter de la junta mueve la línea de corte', () => {
    expect(sackLine(fresh('montalban', 1))).toBe(21); // impaciente
    expect(sackLine(fresh('sierranegra', 1))).toBe(9); // paciente
  });
});

describe('estadio, despacho e ídolo', () => {
  test('obras: una a la vez, se pagan al empezar y terminan tras sus jornadas', () => {
    let c = fresh('minera', 4);
    expect(projectBlocker(c, 'palcos')).toMatch(/estadio profesional/);
    const before = c.balance;
    const r = startProject(c, 'ampliacion');
    expect(r.ok).toBe(true);
    c = r.career;
    expect(c.balance).toBeLessThan(before);
    expect(c.facilities.project?.kind).toBe('ampliacion');
    expect(startProject(c, 'residencia').ok).toBe(false);
    c = playTo(c, 1 + 6);
    expect(c.facilities.level).toBe(2);
    expect(c.facilities.project).toBeUndefined();
    expect(gateMult(c.facilities)).toBeCloseTo(1.4);
    expect(c.news.some((n) => n.title.startsWith('Obras terminadas'))).toBe(true);
  });

  test('la grada de animación da ventaja en casa y la residencia afina el potencial', () => {
    let c = fresh('minera', 4);
    c.balance = 20_000_000;
    const adv = userClub(c).homeAdv;
    c = startProject(c, 'animacion').career;
    c = playTo(c, 1 + 4);
    expect(userClub(c).homeAdv).toBeCloseTo(adv + 0.05);
    const kid = { id: 'p-test', age: 18, ovr: 55, pot: 74 };
    const [lo, hi] = potentialRange(c, kid);
    expect(hi - lo).toBe(10);
    expect(lo <= 74 && hi >= 74).toBe(true);
    c.balance = 20_000_000;
    c = startProject(c, 'residencia').career;
    c = playTo(c, c.md + 6);
    const [lo2, hi2] = potentialRange(c, kid);
    expect(hi2 - lo2).toBe(4);
    expect(lo2 <= 74 && hi2 >= 74).toBe(true);
  });

  test('acciones de despacho: efecto real y seis jornadas de espera', () => {
    let c = fresh('puertoclaro', 3);
    c.credibility = 70;
    for (const p of userClub(c).squad) p.morale = 50;
    const r = officeAction(c, 'capitanes');
    expect(r.ok).toBe(true);
    expect(userClub(r.career).squad.every((p) => p.morale === 56)).toBe(true);
    expect(officeAction(r.career, 'margen').ok).toBe(false);
    c = playTo(r.career, 7);
    const m = officeAction(c, 'margen');
    expect(m.ok).toBe(true);
    expect(m.career.credibility).toBe(c.credibility - 10);
    expect(m.career.board.confidence).toBe(Math.min(100, c.board.confidence + 8));
    // Con la palabra hundida, la reunión con los capitanes sale cara
    const liar = { ...fresh('puertoclaro', 3), credibility: 30 };
    for (const p of userClub(liar).squad) p.morale = 50;
    expect(userClub(officeAction(liar, 'capitanes').career).squad.every((p) => p.morale === 45)).toBe(true);
  });

  test('vender al ídolo castiga el doble; renovarlo dispara el apoyo', () => {
    const c = fresh('puertoclaro', 3);
    c.fans = 70;
    const top = [...userClub(c).squad].sort((a, b) => b.ovr - a.ovr).slice(0, 3);
    const idol = top.find((p) => p.id === c.idolId) ?? top[0];
    c.idolId = idol.id;
    const other = top.find((p) => p.id !== idol.id)!;
    const soldIdol = quickSell(c, idol.id).career;
    const soldOther = quickSell(c, other.id).career;
    expect(soldIdol.fans).toBe(soldOther.fans - 10);
    expect(soldIdol.idolId).not.toBe(idol.id);
    const renewing = structuredClone(c);
    userClub(renewing).squad.find((p) => p.id === idol.id)!.contract = 1;
    expect(renewContract(renewing, idol.id).career.fans).toBe(74);
  });
});

describe('ofertas de inicio y guardado v6', () => {
  test('tres ofertas distintas de la división elegida, fijas para una misma semilla', () => {
    for (const d of [1, 2, 3] as const) {
      const offers = draftOffers(1234, d);
      expect(offers).toHaveLength(3);
      expect(new Set(offers).size).toBe(3);
      for (const id of offers) expect(divisionOf(id)).toBe(d);
      expect(draftOffers(1234, d)).toEqual(offers);
    }
    const sets = new Set([1, 2, 3, 4, 5].map((s) => draftOffers(s, 3).join()));
    expect(sets.size).toBeGreaterThan(1);
  });

  test('el logro «Del barro a la gloria» llega al dirigir en Primera tras empezar en Tercera', () => {
    const c = fresh('minera', 4);
    const del = ACHIEVEMENTS.find((a) => a.id === 'del_barro')!;
    expect(del.progress(c)).toEqual([0, 1]);
    userClub(c).division = 1;
    expect(del.progress(c)).toEqual([1, 1]);
  });

  test('un guardado v5 a mitad de temporada migra a v6 con la Tercera creada y al día', () => {
    const c = playTo(fresh('puertoclaro', 9), 4);
    const v5 = structuredClone(c) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const third = new Set(divisionClubs(c, 3).map((x) => x.id));
    v5.version = 5;
    v5.clubs = v5.clubs.filter((cl: { id: string }) => !third.has(cl.id));
    v5.fixtures = v5.fixtures.filter((f: { home: string }) => !third.has(f.home));
    delete v5.startDivision; delete v5.jobOffers; delete v5.facilities; delete v5.idolId; delete v5.officeNext;
    storage.setItem('mister:career', JSON.stringify({ format: 'mister-save', schema: 5, rev: 2, career: v5 }));
    storage.setItem('mister:career:rev', '2');
    const res = loadCareer();
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const m = res.career;
    expect(res.migratedFrom).toBe(5);
    expect(m.version).toBe(SCHEMA);
    expect(validateCareer(m)).toBeNull();
    expect(divisionClubs(m, 3)).toHaveLength(10);
    expect(table(m, 3).every((r) => r.p === m.md - 1)).toBe(true);
    expect(m).toMatchObject({ md: c.md, balance: c.balance, clubId: 'puertoclaro', startDivision: 1, jobOffers: [], officeNext: 0 });
    expect(m.facilities).toEqual({ level: 2, baseLevel: 2, built: [] }); // La Dársena: estadio profesional
    expect(userClub(m).squad.some((p) => p.id === m.idolId)).toBe(true);
    const done = playTo(m);
    expect(['season_end', 'unemployed', 'fired']).toContain(done.phase);
    expect(done.pendingSeason?.up3).toHaveLength(2);
  });
});
