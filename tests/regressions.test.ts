// Regresiones de la auditoría (MISTER_MASTER_AUDIT.md, 13.1): cada test reproduce un fallo documentado.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { acceptJob, seasonStartConfidence, startNextSeason } from '../src/game/season';
import { CLUBS, extremeChallenge } from '../src/game/data';
import { emergencyOffers, retire } from '../src/game/jobs';
import { officeAction, officeBlocker } from '../src/game/club';
import { forceEvent, resolveEvent } from '../src/game/events';
import { club, table, userClub } from '../src/game/league';
import { bestFinish, careerEnd, careerLength, careerRecord, earnedInCareer, seasonsText, upsertCareer } from '../src/game/progression';
import { makeRng } from '../src/game/rng';
import type { Dilemma } from '../src/game/dilemmas';
import type { Career, Meta, SeasonSummary } from '../src/game/types';
import { GameOver } from '../src/ui/GameOver';
import { Achievements } from '../src/ui/Achievements';

const fresh = (clubId = 'puertoclaro', seed = 9) => createCareer({ manager: 'Test', clubId, difficulty: 'normal', seed });
const emptyMeta = (): Meta => ({ unlocked: {}, spent: 0, perks: [], careers: [] });

function playTo(c: Career, md = Infinity): Career {
  while (c.phase === 'season' && c.md < md) c = playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } }).career;
  return c;
}

/** Cese a mitad de temporada con prestigio (llegan ofertas de emergencia). */
function sackedMidSeason(c = fresh()): Career {
  c = playTo(c, 7);
  c = { ...c, events: [], credibility: 70, board: { ...c.board, confidence: 1 } };
  const md = c.md;
  while (c.md === md && c.phase === 'season') c = playMatchday({ ...c, events: [] }).career;
  return c;
}

/** Fuerza el final de la temporada con victorias o derrotas en todos los partidos del usuario. */
function forceSeason(c: Career, win: boolean, confidence: number): Career {
  c = playTo(c, 18);
  for (const f of c.fixtures) {
    if (!f.result || (f.home !== c.clubId && f.away !== c.clubId)) continue;
    f.result = win === (f.home === c.clubId) ? { hg: 4, ag: 0 } : { hg: 0, ag: 4 };
  }
  c = { ...c, events: [], credibility: 70, board: { ...c.board, confidence } };
  while (c.phase === 'season') c = playMatchday({ ...c, events: [] }).career;
  return c;
}

const dilemma = (player?: string): Dilemma => ({
  topic: 'junta', role: 'presidente', player, title: 'El presidente quiere un gesto con la ciudad',
  body: 'El presidente pide al míster que el equipo visite el hospital antes del partido del domingo.',
  choices: [
    { label: 'Ir con toda la plantilla', desc: 'Un gesto que la ciudad agradecerá.', result: 'La visita sale bien.', headline: 'El equipo visita el hospital', effects: ['aficion_mas', 'fisico_menos'] },
    { label: 'Mandar una delegación', desc: 'Cumple sin romper la semana.', result: 'Cumple sin más.', headline: 'Una delegación visita el hospital', effects: ['fisico_mas', 'junta_menos'] },
  ],
});

describe('regresiones de la auditoría', () => {
  test('F1: cambiar de club o de temporada vacía la reserva de dilemas', () => {
    const sacked = { ...sackedMidSeason(), dilemmas: [dilemma()] };
    expect(sacked.phase).toBe('unemployed');
    const moved = acceptJob(sacked, sacked.jobOffers[0].clubId);
    expect(moved.clubId).not.toBe(sacked.clubId);
    expect(moved.dilemmas).toEqual([]);

    const ended = forceSeason(fresh('montalban', 3), true, 70);
    expect(ended.phase).toBe('season_end');
    const next = startNextSeason({ ...ended, dilemmas: [dilemma()] }, []);
    expect(next.season).toBe(2);
    expect(next.dilemmas).toEqual([]);
  });

  test('F2: el historial de Logros muestra el club de cada temporada, no el actual', () => {
    const c = forceSeason(fresh('sierranegra', 5), false, 20);
    expect(c.phase).toBe('unemployed');
    const n = acceptJob(c, c.jobOffers[0].clubId);
    const html = renderToStaticMarkup(createElement(Achievements, { career: n, meta: emptyMeta(), setMeta: () => {}, notify: () => {} }));
    const history = html.slice(html.indexOf('Historial'));
    expect(history).toContain('CD Sierra Negra');
    expect(history).not.toContain(`<td>${userClub(n).name}</td>`);
  });

  test('F3: el fin de carrera solo cuenta los logros de esta carrera', () => {
    const c = sackedMidSeason();
    const gone = retire(c);
    const meta: Meta = {
      ...emptyMeta(),
      unlocked: {
        primera_victoria: { season: 1, club: userClub(c).name, date: '', career: c.id },     // de esta carrera
        goleada: { season: 1, club: userClub(c).name, date: '', career: 'otra-carrera' },     // mismo club, otra carrera
        manita_antigua: { season: 1, club: 'Club Que Nunca Dirigió', date: '' },               // guardado antiguo sin id
      },
    };
    expect(earnedInCareer(gone, meta).map((a) => a.id)).toEqual(['primera_victoria']);
    // Un guardado antiguo sin id de carrera cuenta si fue con un club que dirigió en esta carrera
    const legacy: Meta = { ...emptyMeta(), unlocked: { racha_5: { season: 1, club: userClub(c).name, date: '' } } };
    expect(earnedInCareer(gone, legacy).map((a) => a.id)).toEqual(['racha_5']);
    const html = renderToStaticMarkup(createElement(GameOver, { career: gone, meta, onNew: () => {} }));
    expect(html).toContain('Primera victoria');
    expect(html).not.toContain('Manita');
  });

  test('F4: retirarse en el paro es una retirada, no un cese', () => {
    const c = sackedMidSeason();
    const gone = retire(c);
    expect(gone.phase).toBe('fired');
    expect(careerEnd(gone)).toBe('Retirado');
    expect(careerEnd({ ...c, phase: 'fired' })).toBe('Destituido');
    const html = renderToStaticMarkup(createElement(GameOver, { career: gone, meta: emptyMeta(), onNew: () => {} }));
    expect(html).toContain('Se retira');
    expect(html).not.toContain('Cese fulminante');
  });

  test('F5: una carrera recuperada que termina deja de figurar como abandonada', () => {
    const c = sackedMidSeason();
    let meta = upsertCareer(emptyMeta(), careerRecord(c, 'Abandonada'));
    meta = upsertCareer(meta, careerRecord(retire(c), careerEnd(retire(c))));
    expect(meta.careers).toHaveLength(1);
    expect(meta.careers[0].end).toBe('Retirado');
  });

  test('F6: la duración cuenta temporadas cerradas y el mejor puesto respeta la división', () => {
    const mid = sackedMidSeason();
    expect(careerLength(mid)).toEqual({ seasons: 0, partialMd: mid.md - 1 });
    expect(bestFinish(mid)).toBeNull();
    expect(seasonsText(0, 7)).toBe('7 jornadas');
    expect(seasonsText(2, 10)).toBe('2 temporadas y 10 jornadas');

    const s = (season: number, division: 1 | 2 | 3, position: number) => ({ season, division, position } as SeasonSummary);
    const c = { ...fresh(), history: [s(1, 3, 1), s(2, 2, 2), s(3, 1, 5)] };
    expect(bestFinish(c)).toEqual({ position: 5, division: 1 });  // un 5º en Primera supera al 1º en Tercera
    expect(careerRecord(c, 'Abandonada')).toMatchObject({ best: 5, bestDiv: 1, seasons: 3 });
    // La temporada recién cerrada (pendiente de pasar al historial) también cuenta
    const ended = forceSeason(fresh('montalban', 3), true, 70);
    expect(careerLength(ended).seasons).toBe(1);
    expect(bestFinish(ended)?.division).toBe(1);
  });

  test('F7: el objetivo dentro de una frase no rompe los nombres propios', () => {
    const c = fresh('minera', 4);  // Tercera: «Subir a Segunda (top 2)»
    const welcome = c.news.find((n) => n.title.includes('nuevo entrenador'))!;
    expect(welcome.body).toContain('subir a Segunda');
    expect(welcome.body).not.toMatch(/subir a segunda/);
  });

  test('F8: un club que ya cesó al míster no vuelve a ofrecerle el banquillo', () => {
    const c = sackedMidSeason();
    expect(c.sackedBy).toEqual(['puertoclaro']);
    // Si el resto de candidatos de su zona ya le cesaron, solo quedan los demás
    const pool = table(c).slice(-4).map((r) => r.clubId).filter((id) => id !== c.clubId);
    const burned = { ...c, sackedBy: [c.clubId, ...pool.slice(0, -1)] };
    for (let seed = 1; seed <= 20; seed++) {
      const offers = emergencyOffers(burned, makeRng(seed));
      expect(offers.length).toBeGreaterThan(0);
      for (const o of offers) expect(burned.sackedBy).not.toContain(o.clubId);
    }
    // Sin alternativa, mejor un club que ya le cesó que acabar la carrera por falta de ofertas
    const all = { ...c, sackedBy: c.clubs.map((x) => x.id) };
    expect(emergencyOffers(all, makeRng(3)).length).toBeGreaterThan(0);
    expect(club(c, c.jobOffers[0].clubId)).toBeTruthy();
  });
});

describe('exploits de la auditoría (7.11)', () => {
  test('«Pedir margen» solo una vez por temporada y por junta', () => {
    let c = fresh();
    const first = officeAction(c, 'margen');
    expect(first.ok).toBe(true);
    c = { ...first.career, officeNext: 0 };  // pasada la espera de seis jornadas
    expect(officeBlocker(c, 'margen')).toBe('La junta ya te dio margen esta temporada');
    expect(officeBlocker({ ...c, season: c.season + 1 }, 'margen')).toBeNull();
  });

  test('los palcos se cobran en los partidos en casa, no fuera', () => {
    let c = fresh();
    c = { ...c, facilities: { ...c.facilities, level: 2, built: ['palcos'] } };
    let home = 0, away = 0;
    for (let i = 0; i < 4; i++) {
      const out = playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } });
      const isHome = out.result.home === c.clubId;
      const boxes = out.career.ledger.filter((l) => l.label.startsWith('Palcos') && l.md === c.md).length;
      if (!out.result.comp) { if (isHome) home += boxes; else away += boxes; expect(boxes).toBe(isHome ? 1 : 0); }
      c = out.career;
    }
    expect(home).toBeGreaterThan(0);
    expect(away).toBe(0);
  });

  test('un club en números rojos no recibe oferta por mérito', () => {
    const run = (balance: number) => {
      let c = playTo(fresh('puertoclaro', 4), 18);
      for (const f of c.fixtures) if (f.result && (f.home === c.clubId || f.away === c.clubId)) f.result = f.home === c.clubId ? { hg: 4, ag: 0 } : { hg: 0, ag: 4 };
      c = { ...c, events: [], balance, board: { ...c.board, confidence: 70 } };
      while (c.phase === 'season') c = playMatchday({ ...c, events: [], balance }).career;
      return c;
    };
    const ok = run(20_000_000);
    expect(ok.pendingSeason?.position).toBe(1);
    expect(ok.jobOffers.some((o) => o.kind === 'merito')).toBe(true);
    const broke = run(-30_000_000);
    expect(broke.pendingSeason?.position).toBe(1);
    expect(broke.jobOffers).toHaveLength(0);
  });

  test('denunciar la prima a terceros ya no es gratis: el vestuario lo paga', () => {
    const c = playTo(fresh('puertoclaro', 3), 9);
    const ev = forceEvent(structuredClone(c), 'prima_terceros', makeRng(2))!;
    const morale = (x: Career) => userClub(x).squad.reduce((s, p) => s + p.morale, 0) / userClub(x).squad.length;
    const denounce = resolveEvent({ ...structuredClone(c), events: [ev] }, ev.id, 'denunciar').career;
    const quiet = resolveEvent({ ...structuredClone(c), events: [ev] }, ev.id, 'rechazar').career;
    expect(morale(denounce)).toBeLessThan(morale(quiet));
    expect(denounce.board.confidence).toBeGreaterThan(quiet.board.confidence);
  });
});

describe('junta: justicia de los ceses (propuesta 2.4)', () => {
  test('al empezar el curso, una mala temporada deja huella: solo se recupera una cuarta parte, con suelo sobre la línea de corte', () => {
    expect(seasonStartConfidence(90, 15)).toBe(85);
    expect(seasonStartConfidence(70, 15)).toBe(70);
    expect(seasonStartConfidence(40, 15)).toBe(45);
    expect(seasonStartConfidence(20, 15)).toBe(30);   // antes subía a 45
    expect(seasonStartConfidence(16, 31)).toBe(41);   // difícil e impaciente: el suelo sube con la línea
  });

  test('fondo de Tercera: el primer año con el club decide la junta; el segundo, cese directo', () => {
    const first = forceSeason(fresh('castrillo', 6), false, 70);
    expect(first.pendingSeason?.position).toBeGreaterThan(8);
    expect(first.phase).toBe('season_end');
    expect(first.news.some((n) => n.title.includes('da otra oportunidad'))).toBe(true);
    const second = forceSeason(startNextSeason(first, []), false, 70);
    expect(second.pendingSeason?.position).toBeGreaterThan(8);
    expect(second.phase).toBe('unemployed');
    expect(second.firedReason).toContain('fondo de Tercera');
  });

  test('aviso de reto extremo: los dos clubes más débiles de Tercera', () => {
    expect(extremeChallenge(CLUBS, 'castrillo')).toBe(true);
    expect(extremeChallenge(CLUBS, 'olivares')).toBe(true);
    expect(extremeChallenge(CLUBS, 'minera')).toBe(false);
    expect(extremeChallenge(CLUBS, 'sierranegra')).toBe(false);
  });
});
