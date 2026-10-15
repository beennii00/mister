// Versionado del estado de la carrera: migraciones puras y validación estructural.
// Regla: un guardado nunca se descarta en silencio. Si no se puede migrar o validar, se pone en cuarentena.
import type { Career } from './types';
import { HOME_ADV, STYLE } from './data';

export const SCHEMA = 4;

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const APPROACH_IDS = ['defensivo', 'equilibrado', 'ofensivo', 'contragolpe'];

/** Cada entrada transforma un guardado de la versión N a la N+1. */
const MIGRATIONS: Record<number, (c: Raw) => Raw> = {
  1: (c) => ({
    ...c,
    version: 2,
    mods: { stadiumNamed: false, devPlans: {}, ...c.mods },
  }),
  // v3: estilo táctico de la IA y ventaja de local por club (hubo guardados v2 escritos antes de estos campos).
  2: (c) => ({
    ...c,
    version: 3,
    mods: { stadiumNamed: false, devPlans: {}, ...c.mods },
    clubs: (c.clubs ?? []).map((cl: Raw) => ({
      ...cl,
      style: APPROACH_IDS.includes(cl.style) ? cl.style : STYLE[cl.id] ?? 'equilibrado',
      homeAdv: typeof cl.homeAdv === 'number' ? cl.homeAdv : HOME_ADV[cl.id] ?? 1.1,
    })),
  }),
  // v4: la palabra del míster (promesas, memoria y credibilidad).
  3: (c) => ({
    ...c,
    version: 4,
    promises: Array.isArray(c.promises) ? c.promises : [],
    memories: Array.isArray(c.memories) ? c.memories : [],
    credibility: typeof c.credibility === 'number' ? c.credibility : 70,
  }),
};

export function migrate(raw: Raw): { career: Career; from: number } {
  const from = Number(raw?.version);
  if (!Number.isInteger(from) || from < 1) throw new Error('El guardado no indica su versión');
  let data = raw;
  for (let v = from; v < SCHEMA; v++) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`No hay migración desde la versión ${v}`);
    data = step(data);
  }
  return { career: data as Career, from };
}

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Comprobación estructural mínima para que la interfaz pueda renderizar sin romperse. */
export function validateCareer(c: unknown): string | null {
  if (!c || typeof c !== 'object') return 'El guardado está vacío';
  const k = c as Raw;
  if (k.version !== SCHEMA) return `Versión inesperada (${k.version})`;
  if (typeof k.id !== 'string' || typeof k.clubId !== 'string' || typeof k.manager !== 'string') return 'Faltan datos básicos de la carrera';
  if (!['season', 'season_end', 'fired'].includes(k.phase)) return 'Fase de carrera desconocida';
  for (const f of ['season', 'md', 'balance', 'year', 'seed', 'fans']) if (!num(k[f])) return `Valor no numérico en «${f}»`;
  if (!Array.isArray(k.clubs) || k.clubs.length < 4) return 'La liga está incompleta';
  const me = k.clubs.find((x: Raw) => x?.id === k.clubId);
  if (!me) return 'No se encuentra el club del usuario';
  for (const cl of k.clubs) {
    if (!Array.isArray(cl?.squad) || !Array.isArray(cl?.colors) || cl.colors.some((x: unknown) => typeof x !== 'string')) return `Club dañado (${cl?.id ?? '?'})`;
    if (!APPROACH_IDS.includes(cl.style) || !APPROACH_IDS.includes(cl.approach) || !num(cl.homeAdv)) return `Táctica del club dañada (${cl.id})`;
    for (const p of cl.squad) {
      if (typeof p?.id !== 'string' || typeof p?.name !== 'string' || !num(p?.ovr) || !num(p?.morale) || !num(p?.fitness) || !p?.season) return `Jugador dañado en ${cl.id}`;
    }
  }
  for (const f of ['fixtures', 'results', 'lineup', 'news', 'events', 'market', 'offers', 'challenges', 'ledger', 'history', 'narratives', 'promises', 'memories']) {
    if (!Array.isArray(k[f])) return `Falta la lista «${f}»`;
  }
  for (const n of k.news) if (typeof n?.title !== 'string' || typeof n?.body !== 'string') return 'Noticia dañada';
  if (!k.board || !num(k.board.confidence) || !num(k.board.target)) return 'Datos de la junta dañados';
  if (!num(k.credibility)) return 'Falta la credibilidad del míster';
  for (const p of k.promises) {
    if (typeof p?.id !== 'string' || !['playing_time', 'no_sell', 'points_target', 'sign_position'].includes(p.kind) || !['pending', 'kept', 'broken'].includes(p.status)) return 'Promesa dañada';
    for (const f of ['season', 'createdMd', 'deadlineMd', 'need', 'progress', 'counted', 'window']) if (!num(p[f])) return `Promesa dañada («${f}»)`;
  }
  for (const m of k.memories) if (typeof m?.text !== 'string' || typeof m?.subjectId !== 'string') return 'Recuerdo dañado';
  if (!k.mods || !k.stats) return 'Faltan modificadores o estadísticas';
  if (k.phase === 'season_end' && !k.pendingSeason) return 'Falta el resumen de fin de temporada';
  if (k.pendingMatch && (!k.pendingMatch.live?.home || !num(k.pendingMatch.rngState))) return 'El partido en curso está dañado';
  return null;
}
