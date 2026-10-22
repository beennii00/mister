// Reto del día: escenarios con reglas y objetivo medibles, iguales para todos en la fecha, y registro del primer intento.
import { describe, expect, test } from 'vitest';
import { createCareer } from '../src/game/career';
import { DAILY_SCENARIOS, dailyChallenge, dailyOutcome, recordDailyResult, recordDailyStart } from '../src/game/daily';
import { buyPlayer } from '../src/game/transfers';
import { retire } from '../src/game/jobs';
import { clubFinances } from '../src/game/data';
import { userClub } from '../src/game/league';
import type { Meta, SeasonSummary } from '../src/game/types';

const start = (id: string, clubId = DAILY_SCENARIOS.find((s) => s.id === id)!.clubs[0]) =>
  createCareer({ manager: 'T', clubId, difficulty: 'normal', seed: 77, daily: true, dailyScenario: id, dailyDate: '2026-10-23', dailyAttempt: 1 });

describe('reto del día', () => {
  test('la fecha fija escenario, club, semilla y dificultad; otra fecha puede cambiarlos', () => {
    const a = dailyChallenge('2026-10-23'), b = dailyChallenge('2026-10-23');
    expect(a).toEqual(b);
    expect(a.scenario.clubs).toContain(a.clubId);
    expect(a.difficulty).toBe('normal');
    const days = Array.from({ length: 20 }, (_, i) => dailyChallenge(`2026-11-${String(i + 1).padStart(2, '0')}`).scenario.id);
    expect(new Set(days).size).toBeGreaterThan(2);
  });

  test('cada escenario cambia el punto de partida o las reglas de verdad', () => {
    const rescue = start('rescate');
    expect(rescue.board.confidence).toBe(40);
    expect(rescue.balance).toBeLessThan(clubFinances('calatrava').budget);
    const plain = createCareer({ manager: 'T', clubId: 'olmedo', difficulty: 'normal', seed: 77 });
    const old = start('veteranos', 'olmedo');
    expect(userClub(old).squad[0].age).toBe(userClub(plain).squad[0].age + 4);
    const frozen = start('sin_fichajes');
    const r = buyPlayer({ ...frozen, balance: 1e9 }, frozen.market[0].id);
    expect(r.ok).toBe(false);
    expect(r.msg).toMatch(/Reto del día/);
  });

  test('el resultado se decide al cerrar la temporada, o antes si cesan al míster', () => {
    const c = start('ascenso');
    expect(dailyOutcome(c)).toMatchObject({ done: false });
    const summary = (position: number) => ({ season: 1, position, division: 3, met: false } as SeasonSummary);
    expect(dailyOutcome({ ...c, phase: 'season_end', pendingSeason: summary(2) })).toMatchObject({ done: true, success: true });
    expect(dailyOutcome({ ...c, phase: 'season_end', pendingSeason: summary(5) })).toMatchObject({ done: true, success: false });
    expect(dailyOutcome(retire({ ...c, phase: 'unemployed' }))).toMatchObject({ done: true, success: false });
  });

  test('solo cuenta el primer intento del día', () => {
    let meta: Meta = { unlocked: {}, spent: 0, perks: [], careers: [] };
    meta = recordDailyStart(meta, '2026-10-23', 'ascenso');
    meta = recordDailyResult(meta, '2026-10-23', { done: true, success: false, detail: '5º' });
    meta = recordDailyStart(meta, '2026-10-23', 'ascenso');
    meta = recordDailyResult(meta, '2026-10-23', { done: true, success: true, detail: '1º' });
    expect(meta.dailyLog?.['2026-10-23']).toEqual({ scenario: 'ascenso', attempts: 2, first: { success: false, detail: '5º' } });
  });
});
