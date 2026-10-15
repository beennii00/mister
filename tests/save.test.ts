import { beforeEach, describe, expect, test } from 'vitest';
import { createCareer, playMatchday } from '../src/game/career';
import { SCHEMA, migrate, validateCareer } from '../src/game/migrations';
import { clearCareer, interpretSave, loadCareer, loadMeta, readRev, restoreBackup, writeCareer } from '../src/game/save';
import { choiceBlocker, forceEvent, resolveEvent } from '../src/game/events';
import { hasPlayed, positionLabel, userClub } from '../src/game/league';
import { makeRng } from '../src/game/rng';
import { quickSell } from '../src/game/transfers';
import type { Career } from '../src/game/types';

// localStorage mínimo en memoria (Node no lo trae)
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

const fresh = () => createCareer({ manager: 'Test', clubId: 'puertoclaro', difficulty: 'normal', seed: 42 });
/** Un guardado con el formato de la versión 1, tal como lo escribía la versión anterior del juego. */
function legacyV1(c: Career): string {
  const old = structuredClone(c) as unknown as Record<string, unknown> & { mods: Record<string, unknown> };
  old.version = 1;
  delete old.mods.stadiumNamed;
  delete old.mods.devPlans;
  return JSON.stringify(old);
}

beforeEach(() => storage.clear());

describe('guardado seguro', () => {
  test('migra un guardado v1 sin perder datos', () => {
    const c = playMatchday(fresh()).career;
    storage.setItem('mister:career:v1', legacyV1(c));
    const res = loadCareer();
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.migratedFrom).toBe(1);
    expect(res.career.version).toBe(SCHEMA);
    expect(res.career.mods.stadiumNamed).toBe(false);
    expect(res.career.results).toHaveLength(1);
    expect(res.career.balance).toBe(c.balance);
    expect(storage.getItem('mister:career:v1')).not.toBeNull(); // el original no se toca
  });

  test('un guardado v2 sin estilos de club (escrito por una versión intermedia) se completa al migrar', () => {
    const c = fresh() as unknown as Record<string, unknown> & { clubs: Record<string, unknown>[] };
    const v2 = structuredClone(c);
    v2.version = 2;
    for (const cl of v2.clubs) { delete cl.style; delete cl.homeAdv; }
    storage.setItem('mister:career', JSON.stringify({ format: 'mister-save', schema: 2, rev: 4, career: v2 }));
    storage.setItem('mister:career:rev', '4');
    const res = loadCareer();
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.migratedFrom).toBe(2);
    expect(res.rev).toBe(4);
    expect(res.career.clubs.find((x) => x.id === 'sierranegra')!.homeAdv).toBe(1.2);
    expect(res.career.clubs.find((x) => x.id === 'albaran')!.style).toBe('ofensivo');
  });

  test('un guardado corrupto se pone en cuarentena y no se borra', () => {
    storage.setItem('mister:career', '{"format":"mister-save","schema":2,"career":{"version":2,"id":');
    const res = loadCareer();
    expect(res.status).toBe('corrupt');
    expect(storage.getItem('mister:career')).not.toBeNull();
    expect(JSON.parse(storage.getItem('mister:quarantine:career')!).raw).toContain('mister-save');
  });

  test('un guardado estructuralmente dañado se detecta antes de llegar a la interfaz', () => {
    const c = fresh() as unknown as Record<string, unknown>;
    (c.news as unknown[]).push({ title: 'x', body: 42 });
    expect(validateCareer(c)).toMatch(/Noticia/);
    const res = interpretSave(JSON.stringify(c));
    expect(res.status).toBe('corrupt');
  });

  test('una versión futura no se carga ni se sobrescribe', () => {
    storage.setItem('mister:career', JSON.stringify({ format: 'mister-save', schema: SCHEMA + 5, rev: 3, career: { version: SCHEMA + 5 } }));
    const res = loadCareer();
    expect(res).toEqual({ status: 'future', schema: SCHEMA + 5 });
    expect(storage.getItem('mister:quarantine:career')).not.toBeNull();
  });

  test('un guardado v3 (antes de las promesas) migra a v4 sin perder nada', () => {
    const c = playMatchday(fresh()).career;
    const v3 = structuredClone(c) as unknown as Record<string, unknown>;
    v3.version = 3;
    delete v3.promises; delete v3.memories; delete v3.credibility;
    storage.setItem('mister:career', JSON.stringify({ format: 'mister-save', schema: 3, rev: 7, career: v3 }));
    storage.setItem('mister:career:rev', '7');
    const res = loadCareer();
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.migratedFrom).toBe(3);
    expect(res.career.version).toBe(SCHEMA);
    expect(res.career).toMatchObject({ promises: [], memories: [], credibility: 70, md: c.md, balance: c.balance });
    expect(res.career.results).toHaveLength(1);
    expect(validateCareer(res.career)).toBeNull();
    // Una promesa dañada no pasa la validación: el guardado iría a cuarentena, no se borra
    const broken = structuredClone(res.career) as unknown as Record<string, unknown>;
    broken.promises = [{ id: 'x', kind: 'inventada', status: 'pending' }];
    expect(validateCareer(broken)).toMatch(/Promesa/);
  });

  test('abandonar la carrera no la reabre al recargar (aunque quede un guardado del formato antiguo)', () => {
    const c = playMatchday(fresh()).career;
    storage.setItem('mister:career:v1', legacyV1(c)); // jugador que empezó con la primera versión del juego
    // Primer arranque: se carga el formato antiguo y la app guarda ya en el nuevo
    const first = loadCareer();
    expect(first.status).toBe('ok');
    if (first.status !== 'ok') return;
    expect(writeCareer(first.career, first.rev).ok).toBe(true);
    // El jugador abandona la carrera…
    clearCareer();
    // …y pulsa F5: el arranque vuelve a leer el almacenamiento y debe quedarse en la pantalla de inicio
    expect(loadCareer().status).toBe('empty');
    expect(loadCareer().status).toBe('empty'); // y en las siguientes recargas también
    // Nada se ha perdido: la copia de seguridad recupera la carrera y el slot antiguo sigue intacto
    expect(restoreBackup()?.id).toBe(c.id);
    expect(storage.getItem('mister:career:v1')).not.toBeNull();
  });

  test('abandonar una carrera del formato nuevo tampoco la reabre', () => {
    const c = fresh();
    expect(writeCareer(c, readRev()).ok).toBe(true);
    clearCareer();
    expect(loadCareer().status).toBe('empty');
  });

  test('migración sin versión o desconocida falla de forma explícita', () => {
    expect(() => migrate({})).toThrow(/versión/);
    expect(() => migrate({ version: 0 })).toThrow();
  });

  test('control de revisión: una pestaña desfasada no puede sobrescribir', () => {
    const c = fresh();
    const a = writeCareer(c, 0);
    expect(a).toEqual({ ok: true, rev: 1 });
    const b = writeCareer(playMatchday(c).career, 1); // pestaña A sigue jugando
    expect(b.ok).toBe(true);
    const stale = writeCareer(c, 1); // pestaña B con la revisión antigua
    expect(stale).toEqual({ ok: false, reason: 'conflict' });
    const loaded = loadCareer();
    expect(loaded.status === 'ok' && loaded.career.results.length).toBe(1);
    expect(readRev()).toBe(2);
  });

  test('el borrado solo ocurre al abandonar y deja copia de seguridad', () => {
    const c = playMatchday(fresh()).career;
    writeCareer(c, 0);
    const rev = clearCareer();
    expect(rev).toBe(2);
    expect(loadCareer().status).toBe('empty');
    expect(restoreBackup()?.results).toHaveLength(1);
  });

  test('una meta-progresión ilegible se conserva en cuarentena', () => {
    storage.setItem('mister:meta:v1', '{roto');
    expect(loadMeta().unlocked).toEqual({});
    expect(storage.getItem('mister:quarantine:meta')).toBe('{roto');
  });
});

describe('estado coherente', () => {
  test('pretemporada: no hay posición ficticia', () => {
    const c = fresh();
    expect(hasPlayed(c)).toBe(false);
    expect(positionLabel(c)).toBe('—');
    expect(positionLabel(playMatchday(c).career)).toMatch(/^\d+º$/);
  });

  test('una venta pendiente se revalida al resolver el evento', () => {
    let c = fresh();
    const ev = forceEvent(c, 'oferta_estrella', makeRng(1))!;
    expect(choiceBlocker(c, ev, 'aceptar')).toBeNull();
    // Mientras la decisión está pendiente, el usuario vende hasta el mínimo de plantilla
    const others = userClub(c).squad.filter((p) => p.id !== ev.playerId && p.pos !== 'POR');
    for (const p of others) {
      const r = quickSell(c, p.id);
      if (!r.ok) break;
      c = r.career;
    }
    expect(userClub(c).squad.length).toBe(16);
    expect(choiceBlocker(c, ev, 'aceptar')).toMatch(/mínima/);
    const r = resolveEvent(c, ev.id, 'aceptar');
    expect(r.blocked).toBe(true);
    expect(userClub(r.career).squad).toHaveLength(16);
    expect(r.career.events).toHaveLength(1); // la decisión sigue pendiente con otras opciones
    expect(resolveEvent(c, ev.id, 'rechazar').blocked).toBeFalsy();
  });

  test('las opciones con coste se bloquean si falta caja en el momento de decidir', () => {
    const c = fresh();
    const ev = forceEvent(c, 'presion_financiera', makeRng(3))!;
    const poor = { ...c, balance: 0 };
    expect(choiceBlocker(poor, ev, 'pagar')).toMatch(/Caja insuficiente/);
    expect(choiceBlocker(poor, ev, 'prestamo')).toBeNull();
  });
});
