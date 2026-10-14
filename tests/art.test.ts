import { describe, expect, it } from 'vitest';
import { CLUBS } from '../src/game/data';
import type { MatchEvent } from '../src/game/types';
import { CREST_STYLE, ballAt, crestGrid, lookFor, portraitGrid, shapeOnPitch, shirtGrid } from '../src/ui/art';

describe('generadores visuales deterministas', () => {
  it('el mismo jugador tiene siempre la misma cara y las caras varían entre jugadores', () => {
    const kit = { primary: '#123c69', secondary: '#eef0e6', pattern: 'stripes' as const };
    expect(portraitGrid('p-42', { kit, age: 24 })).toEqual(portraitGrid('p-42', { kit, age: 24 }));
    const looks = new Set(Array.from({ length: 60 }, (_, i) => JSON.stringify(lookFor(`p-${i}`))));
    expect(looks.size).toBeGreaterThan(45);
    // Envejecer solo puede encanecer: peinado, piel y barba no cambian
    const young = lookFor('p-7', { age: 22 }), old = lookFor('p-7', { age: 36 });
    expect({ ...old, hairColor: young.hairColor }).toEqual(young);
  });

  it('cada club tiene un escudo propio y estable', () => {
    const combos = new Set(CLUBS.map((c) => `${CREST_STYLE[c.id].shape}/${CREST_STYLE[c.id].emblem}`));
    expect(combos.size).toBe(CLUBS.length);
    for (const c of CLUBS) {
      expect(crestGrid(c)).toEqual(crestGrid(c));
      expect(crestGrid(c).flat().filter(Boolean).length).toBeGreaterThan(150);
      expect(shirtGrid(c).flat()).toContain(c.colors[0]);
    }
  });

  it('el balón es determinista, no se sale del campo y entra en la portería al marcar', () => {
    const events: MatchEvent[] = [{ min: 23, type: 'gol', side: 'home', player: 'X' }, { min: 60, type: 'parada', side: 'home', player: 'Y' }];
    for (let m = 0; m <= 93; m++) {
      const a = ballAt(events, m, 'a:b:3'), b = ballAt(events, m, 'a:b:3');
      expect(a).toEqual(b);
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x).toBeLessThanOrEqual(105);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeLessThanOrEqual(68);
    }
    expect(ballAt(events, 23, 'a:b:3').x).toBeGreaterThan(100);       // gol del local: portería derecha
    expect(ballAt(events, 24, 'a:b:3')).toMatchObject({ x: 52.5, y: 34 }); // saque de centro
    expect(ballAt(events, 60, 'a:b:3').x).toBeLessThan(10);           // parada del portero local: en su portería (izquierda)
    expect(shapeOnPitch('4-4-2', 'away', 50, 10)).toHaveLength(10);    // con un expulsado quedan diez
  });
});
