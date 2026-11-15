import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { startNextSeason, expiringPlayers } from '../src/game/season';
import { autoRenewIds } from '../src/game/jobs';
import { MARKET_MIN, MARKET_SIZE, POSITIONS, affordableDeal, generateMarket, marketGaps, refreshMarket, squadRef, starterLevel } from '../src/game/market';
import { MAX_LOANS, MAX_SQUAD, buyPlayer, maybeIncomingOffer, quickSalePrice, quickSell, renewContract, sellBlocker } from '../src/game/transfers';
import { baseWage, playerValue, roundMoney } from '../src/game/data';
import { userClub } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import { SCHEMA, migrate, validateCareer } from '../src/game/migrations';
import type { Career, MarketPlayer } from '../src/game/types';

const fresh = (clubId = 'puertoclaro', seed = 7) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });
const step = (c: Career) => playMatchday({ ...c, events: [], board: { ...c.board, confidence: 70 } }).career;

/** Todo lo que el mercado garantiza en cualquier momento de la temporada. */
function checkMarket(c: Career, where: string) {
  const ref = squadRef(userClub(c).squad);
  for (const pos of POSITIONS) {
    const list = c.market.filter((m) => m.pos === pos);
    expect(list.length, `${where}: ${pos} por debajo del mínimo`).toBeGreaterThanOrEqual(MARKET_MIN[pos]);
    expect(list.some((m) => m.ovr >= starterLevel(ref)), `${where}: ${pos} sin opción de titular`).toBe(true);
    expect(list.some(affordableDeal), `${where}: ${pos} sin opción asequible`).toBe(true);
  }
  expect(marketGaps(c)).toEqual([]);
  // Sin duplicados: ni identificadores ni nombres repetidos, ni alguien que ya está en un club
  const ids = c.market.map((m) => m.id);
  expect(new Set(ids).size, `${where}: identificadores repetidos`).toBe(ids.length);
  const inClubs = new Set([...c.clubs, ...c.guests].flatMap((cl) => cl.squad.map((p) => p.id)));
  expect(ids.some((id) => inClubs.has(id)), `${where}: anuncio de un jugador que ya tiene club`).toBe(false);
  const names = c.market.map((m) => m.name);
  expect(new Set(names).size, `${where}: nombres repetidos en el mercado`).toBe(names.length);
  const squadNames = new Set(userClub(c).squad.map((p) => p.name));
  expect(names.filter((n) => squadNames.has(n)), `${where}: anuncio con el nombre de un jugador de la plantilla`).toEqual([]);
  expect(c.market.length).toBeLessThanOrEqual(MARKET_SIZE + 3 + 2); // pequeño: no cientos de jugadores
}

/** Coherencia de cada anuncio: edad, nivel, potencial, precio y salario según su perfil y su operación. */
function checkListing(m: MarketPlayer, ref: number) {
  const tag = `${m.name} (${m.profile}/${m.deal})`;
  expect(m.ovr, tag).toBeGreaterThanOrEqual(40);
  expect(m.ovr, tag).toBeLessThanOrEqual(92);
  expect(m.pot, tag).toBeGreaterThanOrEqual(m.ovr);
  expect(m.wageDemand, tag).toBeGreaterThan(0);
  expect(m.wageDemand, tag).toBeGreaterThanOrEqual(baseWage(m.ovr, m.age) * 0.45);
  expect(m.until, tag).toBeGreaterThan(0);
  const value = playerValue(m);
  if (m.deal === 'libre') {
    expect(m.fromClub).toBe('Sin equipo');
    expect(m.price, tag).toBeLessThanOrEqual(m.wageDemand);  // prima: menos de un año de sueldo
    expect(m.age).toBeGreaterThanOrEqual(25);
  } else if (m.deal === 'cesion') {
    expect(m.contract).toBe(1);
    expect(m.price, tag).toBeLessThanOrEqual(value * 0.2 + 5_000);
    expect(m.age).toBeLessThanOrEqual(23);
  } else {
    expect(m.price, tag).toBeGreaterThanOrEqual(value * 0.69);
    expect(m.price, tag).toBeLessThanOrEqual(value * 1.81 + 5_000);
  }
  if (m.profile === 'promesa' && m.deal === 'traspaso') { expect(m.age).toBeLessThanOrEqual(20); expect(m.pot - m.ovr).toBeGreaterThanOrEqual(8); }
  if (m.profile === 'veterano' && m.deal === 'traspaso') expect(m.age).toBeGreaterThanOrEqual(30);
  if (m.profile === 'estrella') { expect(m.star).toBe(true); expect(m.ovr).toBeGreaterThanOrEqual(ref + 6); }
}

describe('mercado vivo', () => {
  test('tres temporadas comprando y vendiendo sin parar: ningún puesto se queda sin opciones', () => {
    for (const [clubId, seed] of [['puertoclaro', 3], ['montalban', 11], ['castrillo', 5]] as const) {
      let c = fresh(clubId, seed);
      c.balance += 60_000_000; // se mide la oferta, no la economía
      const rng = makeRng(seed);
      let buys = 0;
      for (let s = 0; s < 3 && c.phase !== 'fired'; s++) {
        while (c.phase === 'season') {
          checkMarket(c, `${clubId} T${c.season} J${c.md}`);
          c.balance = Math.max(c.balance, 50_000_000);
          // Dos fichajes por jornada en puestos al azar (vendiendo si no caben)
          for (let k = 0; k < 2; k++) {
            const pos = rng.pick(POSITIONS);
            const target = c.market.filter((m) => m.pos === pos && m.deal !== 'cesion').sort((a, b) => a.price - b.price)[0];
            if (!target) continue;
            if (userClub(c).squad.length >= MAX_SQUAD) {
              const out = [...userClub(c).squad].sort((a, b) => a.ovr - b.ovr).find((p) => !sellBlocker(c, p.id));
              if (out) c = quickSell(c, out.id).career;
            }
            const r = buyPlayer(c, target.id);
            if (r.ok) { c = r.career; buys++; }
          }
          c = step(c);
        }
        if (c.phase === 'season_end') c = startNextSeason(c, autoRenewIds(c));
        else break;
      }
      expect(buys).toBeGreaterThan(90); // ~2 por jornada durante tres temporadas
    }
  }, 60_000);

  test('cada anuncio es coherente con su perfil, su operación y el nivel del club', () => {
    for (const clubId of ['montalban', 'salinas', 'castrillo']) {
      const c = fresh(clubId, 21);
      const ref = squadRef(userClub(c).squad);
      for (const m of c.market) checkListing(m, ref);
      // Variedad: hay de todo, también libres y cedidos
      const kinds = new Set(c.market.map((m) => m.deal));
      expect(kinds.has('traspaso')).toBe(true);
      const profiles = new Set(c.market.map((m) => m.profile));
      expect(profiles.size).toBeGreaterThanOrEqual(4);
    }
    // En muchos mercados salen libres y cesiones
    const deals = new Set<string>();
    for (let s = 1; s <= 10; s++) for (const m of fresh('puertoclaro', s).market) deals.add(m.deal ?? 'traspaso');
    expect([...deals].sort()).toEqual(['cesion', 'libre', 'traspaso']);
  });

  test('el nivel del mercado acompaña a la división: un club de Tercera no ve el mismo mercado que uno de Primera', () => {
    const top = fresh('montalban', 4), low = fresh('castrillo', 4);
    const avg = (c: Career) => c.market.reduce((s, m) => s + m.ovr, 0) / c.market.length;
    const price = (c: Career) => c.market.reduce((s, m) => s + m.price, 0) / c.market.length;
    expect(avg(top)).toBeGreaterThan(avg(low) + 8);
    expect(price(top)).toBeGreaterThan(price(low) * 3);
  });

  test('si compras todos los de un puesto, en la jornada siguiente vuelve a haber opciones', () => {
    let c = fresh('montalban', 9);
    c.balance += 200_000_000;
    for (const m of c.market.filter((x) => x.pos === 'DC' && x.deal !== 'cesion')) c = buyPlayer(c, m.id).career;
    for (const m of c.market.filter((x) => x.pos === 'DC')) c = buyPlayer(c, m.id).career;
    expect(c.market.filter((m) => m.pos === 'DC').length).toBeLessThan(MARKET_MIN.DC);
    c = step(c);
    checkMarket(c, 'tras vaciar los delanteros');
  });

  test('los anuncios caducan (otro club se los lleva) y el mercado se renueva poco a poco', () => {
    let c = fresh('salinas', 2);
    const first = new Set(c.market.map((m) => m.id));
    c = step(c); c = step(c);
    const stillAfter2 = c.market.filter((m) => first.has(m.id)).length;
    expect(stillAfter2).toBeGreaterThan(first.size * 0.6); // no se rehace entero
    for (let i = 0; i < 8; i++) c = step(c);
    expect(c.market.filter((m) => first.has(m.id)).length).toBe(0); // en ~10 jornadas ha rotado
  });

  test('determinista: la misma partida genera el mismo mercado', () => {
    const a = fresh('puertoclaro', 42), b = fresh('puertoclaro', 42);
    expect(a.market.map((m) => [m.name, m.pos, m.ovr, m.price, m.deal])).toEqual(b.market.map((m) => [m.name, m.pos, m.ovr, m.price, m.deal]));
    const ra = makeRng(5), rb = makeRng(5);
    expect(generateMarket(a, ra).map((m) => m.price)).toEqual(generateMarket(b, rb).map((m) => m.price));
  });
});

describe('libres y cedidos', () => {
  test('un libre cuesta solo su prima y no se puede revender con beneficio en la misma temporada', () => {
    let c = fresh('salinas', 8);
    let free = c.market.find((m) => m.deal === 'libre');
    for (let s = 9; !free && s < 40; s++) { c = fresh('salinas', s); free = c.market.find((m) => m.deal === 'libre'); }
    expect(free).toBeDefined();
    const before = c.balance;
    const r = buyPlayer(c, free!.id);
    expect(r.ok).toBe(true);
    expect(before - r.career.balance).toBe(free!.price);
    const p = userClub(r.career).squad.find((x) => x.id === free!.id)!;
    expect(p.loan).toBeUndefined();
    expect(quickSalePrice(p, r.career.season)).toBeLessThanOrEqual(free!.price);
    // La temporada siguiente vuelve a valer lo que vale
    expect(quickSalePrice(p, r.career.season + 1)).toBe(roundMoney(playerValue(p) * 0.8));
  });

  test('un cedido juega la temporada, no se vende ni se renueva, nadie puja por él y vuelve a su club', () => {
    let c = fresh('salinas', 8);
    let loan = c.market.find((m) => m.deal === 'cesion');
    for (let s = 9; !loan && s < 40; s++) { c = fresh('salinas', s); loan = c.market.find((m) => m.deal === 'cesion'); }
    expect(loan).toBeDefined();
    c = buyPlayer(c, loan!.id).career;
    const p = userClub(c).squad.find((x) => x.id === loan!.id)!;
    expect(p.loan).toEqual({ from: loan!.fromClub, season: c.season });
    expect(p.contract).toBe(1);
    expect(sellBlocker(c, p.id)).toMatch(/cedido/);
    expect(renewContract(c, p.id).ok).toBe(false);
    expect(expiringPlayers(c).some((x) => x.id === p.id)).toBe(false);
    expect(maybeIncomingOffer(structuredClone(c), makeRng(1), true, p.id)).toBeNull();
    // Fin de temporada: vuelve a su club
    while (c.phase === 'season') c = step(c);
    const next = startNextSeason(c, autoRenewIds(c));
    expect(userClub(next).squad.some((x) => x.id === p.id)).toBe(false);
    expect(next.news.some((n) => n.title.includes(`${p.name} vuelve`))).toBe(true);
    expect(userClub(next).squad.length).toBeGreaterThanOrEqual(16);
  });

  test(`como mucho ${MAX_LOANS} cedidos a la vez`, () => {
    let c = fresh('montalban', 3);
    c.balance += 100_000_000;
    let signed = 0;
    for (let i = 0; i < 30 && signed < MAX_LOANS + 1; i++) {
      const loan = c.market.find((m) => m.deal === 'cesion');
      if (!loan) { c.market = generateMarket(c, makeRng(100 + i)); continue; }
      const r = buyPlayer(c, loan.id);
      if (r.ok) { c = r.career; signed++; } else { expect(r.msg).toMatch(/máximo/); break; }
    }
    expect(userClub(c).squad.filter((p) => p.loan).length).toBe(MAX_LOANS);
  });
});

describe('partidas guardadas', () => {
  test('un guardado de la versión anterior (mercado viejo y corto) se migra con el mercado repuesto y sin tocar su azar', () => {
    const c = fresh('puertoclaro', 13);
    // Así eran los guardados v6: 17 anuncios sin tipo de operación ni caducidad (aquí, solo 5)
    const old = structuredClone(c) as unknown as Record<string, unknown>;
    old.version = 6;
    old.market = c.market.slice(0, 5).map(({ deal: _d, profile: _p, until: _u, ...m }) => m);
    const { career, from } = migrate(old);
    expect(from).toBe(6);
    expect(career.version).toBe(SCHEMA);
    expect(validateCareer(career)).toBeNull();
    expect(career.seed).toBe(c.seed);
    // Se conservan los anuncios que había y se repone el resto
    for (const m of (old.market as MarketPlayer[])) expect(career.market.some((x) => x.id === m.id)).toBe(true);
    checkMarket(career, 'tras migrar');
    // Y la partida sigue: los anuncios viejos (sin caducidad) conviven con los nuevos
    const next = step(career);
    checkMarket(next, 'primera jornada tras migrar');
  });

  test('refrescar un mercado que ya cumple no lo rehace', () => {
    const c = fresh('salinas', 30);
    const before = c.market.map((m) => m.id);
    refreshMarket(c, makeRng(1), { expire: false });
    expect(c.market.map((m) => m.id)).toEqual(before);
  });
});
