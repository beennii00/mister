// Versionado del estado de la carrera: migraciones puras y validación estructural.
// Regla: un guardado nunca se descarta en silencio. Si no se puede migrar o validar, se pone en cuarentena.
import type { Career } from './types';
import { CLUBS, DIFFICULTY, HOME_ADV, STYLE, makeClub } from './data';
import { computeTable, makeFixtures } from './league';
import { makeRng, type Rng } from './rng';

export const SCHEMA = 5;

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const APPROACH_IDS = ['defensivo', 'equilibrado', 'ofensivo', 'contragolpe'];

/** Marcador verosímil (Poisson) para rellenar jornadas ya disputadas de una división que no existía. */
function quickScore(rng: Rng): { hg: number; ag: number } {
  const goals = (lambda: number) => {
    let k = 0, p = Math.exp(-lambda), sum = p;
    const u = rng.next();
    while (u > sum && k < 9) { k++; p *= lambda / k; sum += p; }
    return k;
  };
  return { hg: goals(1.35), ag: goals(1.1) };
}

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
  // v5: dos divisiones, Copa Meridional y Copa Continental. La 2ª se crea con los clubes que no están en
  // la liga y con resultados para las jornadas ya jugadas; los cuadros de copa empiezan la temporada siguiente.
  4: (c) => {
    const clubs: Raw[] = (c.clubs ?? []).map((cl: Raw) => ({ ...cl, division: cl.division === 2 ? 2 : 1 }));
    let fixtures: Raw[] = Array.isArray(c.fixtures) ? c.fixtures : [];
    let second: string[] = clubs.filter((cl) => cl.division === 2).map((cl) => cl.id);
    if (!second.length) {
      const rng = makeRng((Number(c.seed) ^ 0x5eed5) >>> 0);
      const present = new Set(clubs.map((cl) => cl.id));
      const offset = DIFFICULTY[c.difficulty as keyof typeof DIFFICULTY]?.ai ?? 0;
      const created = CLUBS.filter((pr) => !present.has(pr.id)).slice(0, clubs.length).map((pr) => ({ ...makeClub(rng, pr.id, offset), division: 2 }));
      clubs.push(...created);
      second = created.map((cl) => cl.id);
      const played = c.phase === 'season' ? Number(c.md) - 1 : Infinity;
      const f2 = makeFixtures(second, rng, Number(c.season)).map((f) => (f.md <= played ? { ...f, result: quickScore(rng) } : f));
      fixtures = [...fixtures, ...f2].sort((a, b) => a.md - b.md);
    }
    const rest = { ...c };
    delete rest.reserveClubs; // la 2ª ya es una división de verdad
    const promoted = computeTable(second, fixtures as Career['fixtures']).slice(0, 2).map((r) => r.clubId);
    return {
      ...rest,
      version: 5,
      clubs,
      fixtures,
      guests: Array.isArray(c.guests) ? c.guests : [],
      cups: Array.isArray(c.cups) ? c.cups : [],
      stats: { cups: 0, euroTitles: 0, promotions: 0, ...c.stats },
      mods: { cupBonus: 0, ...c.mods },
      ...(c.pendingSeason ? { pendingSeason: { division: 1, promoted, ...c.pendingSeason } } : {}),
    };
  },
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
  if (k.clubs.some((cl: Raw) => cl?.division !== 1 && cl?.division !== 2)) return 'Club sin división';
  if (!Array.isArray(k.guests) || !Array.isArray(k.cups)) return 'Faltan los cuadros de copa';
  for (const g of k.guests) if (!Array.isArray(g?.squad) || typeof g?.id !== 'string') return 'Rival europeo dañado';
  for (const cup of k.cups) if (!['copa', 'europa'].includes(cup?.id) || !Array.isArray(cup?.rounds) || cup.rounds.some((r: Raw) => !Array.isArray(r?.ties) || !num(r?.md))) return 'Cuadro de copa dañado';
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
