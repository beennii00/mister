// Reto del día: una situación concreta con reglas y objetivo medibles, la misma para todos en la fecha (UTC).
// Se juega una temporada; el resultado se decide al cerrarla (o antes, si cesan al míster).
import type { Career, Difficulty, Meta, SeasonSummary } from './types';
import { hashString } from './rng';
import { userClub } from './league';

export interface DailyScenario {
  id: string;
  title: string;
  brief: string;
  goal: string;
  clubs: string[];                 // candidatos: la fecha elige uno
  rule?: 'sin_fichajes';
  setup?: (c: Career) => void;     // cambios sobre la carrera recién creada
  check: (s: SeasonSummary) => boolean;
}

const reached = (s: SeasonSummary, cup: string, rounds: string[]) => s.cupRuns?.some((r) => r.name === cup && rounds.includes(r.reached)) ?? false;

export const DAILY_SCENARIOS: DailyScenario[] = [
  {
    id: 'rescate', title: 'Salvar a un club en crisis',
    brief: 'La junta está al límite, la grada enfadada y la caja a medias. Tu trabajo: que el club no baje.',
    goal: 'Acabar la temporada en Primera, 8º o mejor', clubs: ['calatrava', 'fuenteroja', 'oriana'],
    setup: (c) => { c.board.confidence = 40; c.fans = 45; c.balance = Math.round(c.balance * 0.5); },
    check: (s) => (s.division ?? 1) === 1 && s.position <= 8,
  },
  {
    id: 'ascenso', title: 'Ascenso con lo justo',
    brief: 'Un club de Tercera con media caja y la ciudad soñando con Segunda.',
    goal: 'Subir a Segunda (acabar entre los dos primeros de Tercera)', clubs: ['minera', 'marisma', 'riosur', 'villafria'],
    setup: (c) => { c.balance = Math.round(c.balance * 0.6); },
    check: (s) => s.division === 3 && s.position <= 2,
  },
  {
    id: 'copa', title: 'Noches de copa',
    brief: 'Un club de Segunda que vive para las eliminatorias. La liga, que no se tuerza.',
    goal: 'Llegar a las semifinales de la Copa Meridional', clubs: ['alcores', 'mirabel', 'tormes', 'puebla'],
    check: (s) => reached(s, 'Copa Meridional', ['Semifinal', 'Final', 'Campeón']),
  },
  {
    id: 'veteranos', title: 'Plantilla envejecida',
    brief: 'Cuatro años más para todos: más desgaste, menos valor de mercado y un vestuario que pide relevo.',
    goal: 'Cumplir el objetivo de la junta', clubs: ['olmedo', 'valdeluz', 'brenia'],
    setup: (c) => { for (const p of userClub(c).squad) { p.age += 4; if (p.age >= 30) p.pot = p.ovr; } },
    check: (s) => s.met,
  },
  {
    id: 'sin_fichajes', title: 'Con lo que hay',
    brief: 'La junta cierra el mercado de entrada: ni un fichaje en toda la temporada. Ventas, sí.',
    goal: 'Cumplir el objetivo de la junta sin fichar', clubs: ['salinas', 'robledal', 'puertoviejo'], rule: 'sin_fichajes',
    check: (s) => s.met,
  },
];

/** Fecha del reto (UTC: el mismo día para todos) y su escenario, club y semilla. */
export const dailyDate = (now = new Date()) => now.toISOString().slice(0, 10);
export function dailyChallenge(date = dailyDate()): { date: string; scenario: DailyScenario; clubId: string; seed: number; difficulty: Difficulty } {
  const h = hashString(`mister-diario:${date}`);
  const scenario = DAILY_SCENARIOS[h % DAILY_SCENARIOS.length];
  return { date, scenario, clubId: scenario.clubs[(h >>> 8) % scenario.clubs.length], seed: h, difficulty: 'normal' };
}

export const scenarioOf = (c: Pick<Career, 'dailyScenario'>) => DAILY_SCENARIOS.find((s) => s.id === c.dailyScenario);
/** Regla del reto que bloquea una acción (o null). */
export const dailyBlocker = (c: Career, action: 'fichar'): string | null =>
  action === 'fichar' && scenarioOf(c)?.rule === 'sin_fichajes' ? 'Reto del día: este curso no se puede fichar' : null;

export interface DailyOutcome { done: boolean; success: boolean; detail: string }
/** Resultado del reto: se decide al cerrar la primera temporada, o al ser cesado antes. */
export function dailyOutcome(c: Career): DailyOutcome | null {
  const sc = scenarioOf(c);
  if (!sc) return null;
  const s = c.history.find((h) => h.season === 1) ?? (c.pendingSeason?.season === 1 ? c.pendingSeason : undefined);
  if (s) {
    const ok = sc.check(s);
    return { done: true, success: ok, detail: `${s.position}º · ${ok ? 'reto superado' : 'reto no superado'}` };
  }
  if (c.phase === 'unemployed' || c.phase === 'fired') return { done: true, success: false, detail: 'Cesado antes de acabar la temporada' };
  return { done: false, success: false, detail: sc.goal };
}

/** Registro por fecha: intentos y el resultado del primero (el único que vale para comparar). */
export function recordDailyStart(meta: Meta, date: string, scenario: string): Meta {
  const cur = meta.dailyLog?.[date];
  return { ...meta, dailyLog: { ...meta.dailyLog, [date]: { scenario, attempts: (cur?.attempts ?? 0) + 1, first: cur?.first } } };
}
export function recordDailyResult(meta: Meta, date: string, outcome: DailyOutcome): Meta {
  const cur = meta.dailyLog?.[date];
  if (!cur || cur.first || !outcome.done) return meta;
  return { ...meta, dailyLog: { ...meta.dailyLog, [date]: { ...cur, first: { success: outcome.success, detail: outcome.detail } } } };
}
