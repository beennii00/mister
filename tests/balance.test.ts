// La herramienta de balance debe contar bien: un cese que acaba en el paro es un cese (la auditoría lo detectó a 0 %).
import { describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { forceEvent } from '../src/game/events';
import { makeRng } from '../src/game/rng';
import type { Career } from '../src/game/types';
import { pickChoice, runCareer, summarize } from '../scripts/balance-lib';

describe('herramienta de balance', () => {
  const runs = [1000, 1001, 1002, 1003].map((seed) => runCareer({ clubId: 'castrillo', seed, seasons: 2, strategy: 'pasivo' }));

  test('los ceses que terminan en el paro se cuentan y la carrera sigue en otro club', () => {
    const sacked = runs.filter((r) => r.sackings.length);
    expect(sacked.length).toBeGreaterThan(0);  // el club más débil de Tercera: alguna semilla acaba en cese
    for (const r of runs) {
      if (r.outcome === 'sigue en su club') expect(r.sackings).toHaveLength(0);
      if (r.outcome === 'cesado y recolocado') {
        expect(r.sackings.length).toBeGreaterThan(0);
        expect(r.clubChanges).toBeGreaterThanOrEqual(r.sackings.length);
      }
      if (r.sackings.length) expect(r.sackings[0].clubId).toBe('castrillo');  // el primer cese es siempre en el club inicial
    }
    const s = summarize(runs, 3);
    expect(s.sackedAny).toBeCloseTo(sacked.length / runs.length);
  });

  test('es reproducible: mismos parámetros, mismo resultado', () => {
    const again = runCareer({ clubId: 'castrillo', seed: 1000, seasons: 2, strategy: 'pasivo' });
    expect(JSON.stringify(again)).toBe(JSON.stringify(runs[0]));
  });

  test('la política de los bots no promete, no vende a su estrella por un evento y no acepta objetivos que no cumple', () => {
    let c: Career = createCareer({ manager: 'Bot', clubId: 'puertoclaro', difficulty: 'normal', seed: 5 });
    while (c.md < 8) c = playMatchday({ ...c, events: [], board: { ...c.board, confidence: 60 } }).career;
    const star = forceEvent(structuredClone(c), 'oferta_estrella', makeRng(1))!;
    const pick = pickChoice(c, star);
    expect(pick).not.toBe('aceptar');
    expect(star.choices.find((x) => x.id === pick)!.effects.some((e) => e.promise)).toBe(false);
  });
});
