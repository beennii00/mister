// El club por dentro: ídolo de la grada, acciones de despacho y estadio con ciudad deportiva.
import type { Career, Division, Facilities, Player, ProjectKind } from './types';
import { clubFinances, roundMoney, stadiumLevelFor } from './data';
import { club, userClub } from './league';
import { addNews, board, fans, finances, fmtMoney, money, moraleAll } from './common';
import { makeRng } from './rng';
import type { TxResult } from './transfers';

/** Jornada absoluta (temporada·100 + jornada): sirve para plazos que cruzan el verano. */
export const absMd = (c: Pick<Career, 'season' | 'md'>) => c.season * 100 + c.md;

// ——— Ídolo de la afición ———
const idolScore = (p: Player) => (p.season.goals + p.season.assists) * 2 + p.season.motm * 3 + p.ovr + (p.academy ? 4 : 0) + (p.age >= 27 ? 2 : 0);
/** El jugador al que la grada corea: goles, noches de MVP, nivel y, si es de la casa, un plus. */
export const pickIdol = (squad: Player[]) => [...squad].sort((a, b) => idolScore(b) - idolScore(a) || a.id.localeCompare(b.id))[0]?.id;

// ——— Hitos de un jugador (solo con datos que el juego guarda) ———
export interface Honour { label: string; gold?: boolean }
const yearLabel = (y: number) => `${y}/${String((y + 1) % 100).padStart(2, '0')}`;

/** Premios de temporadas anteriores con este club (MVP, pichichi, revelación), por nombre en el resumen de cada curso. */
export function seasonAwards(c: Career, p: Pick<Player, 'name'>): Honour[] {
  return c.history.filter((h) => !h.clubId || h.clubId === c.clubId).flatMap((h) => [
    h.bestPlayer?.name === p.name ? { label: `MVP ${yearLabel(h.year)}`, gold: true } : null,
    h.topScorer?.name === p.name ? { label: `Pichichi ${yearLabel(h.year)} (${h.topScorer.goals})`, gold: true } : null,
    h.breakout?.name === p.name ? { label: `Revelación ${yearLabel(h.year)}` } : null,
  ].filter((x): x is Honour => !!x));
}

/** Leyenda del club: tres o más premios de temporada con el club, o ídolo de la grada formado en la cantera con algún premio. */
export function isLegend(c: Career, p: Player): boolean {
  const awards = seasonAwards(c, p).length;
  return awards >= 3 || (c.idolId === p.id && p.academy && awards >= 1);
}

export function playerHonours(c: Career, p: Player): Honour[] {
  const me = userClub(c);
  if (!me.squad.some((x) => x.id === p.id)) return [];
  return [
    isLegend(c, p) ? { label: 'Leyenda del club', gold: true } : null,
    me.captainId === p.id ? { label: 'Capitán' } : null,
    c.idolId === p.id ? { label: 'Ídolo de la grada' } : null,
    p.academy ? { label: 'Formado en la cantera' } : null,
    p.signedSeason !== undefined ? { label: `Fichado en la temporada ${p.signedSeason}${p.boughtFor !== undefined ? ` por ${fmtMoney(p.boughtFor)}` : ''}` } : null,
    ...seasonAwards(c, p),
  ].filter((x): x is Honour => !!x);
}

// ——— Acciones de despacho ———
export const OFFICE_COOLDOWN = 6;
export type OfficeKind = 'capitanes' | 'dia_club' | 'margen';

export const officeReady = (c: Career) => absMd(c) >= c.officeNext;
const popularDayCost = (c: Career) => roundMoney(finances(c).gate * gateMult(c.facilities) * 1.5);

export const OFFICE: Record<OfficeKind, { label: string; effect: (c: Career) => string }> = {
  capitanes: { label: 'Reunión con los capitanes', effect: (c) => (c.credibility >= 60 ? 'Vestuario +6' : c.credibility >= 40 ? 'Vestuario +2' : 'Te ven falso: vestuario −5') },
  dia_club: { label: 'Día del club', effect: (c) => `Afición +8 · −${fmtMoney(popularDayCost(c))} de taquilla` },
  margen: { label: 'Pedir margen a la junta', effect: () => 'Junta +8 · tu palabra −10 · una vez por temporada' },
};

export function officeBlocker(c: Career, kind: OfficeKind): string | null {
  if (!officeReady(c)) return `Disponible en la jornada ${c.officeNext % 100}`;
  if (kind === 'dia_club' && c.balance < popularDayCost(c)) return 'Caja insuficiente';
  if (kind === 'margen' && c.credibility < 20) return 'Tu palabra ya no vale nada en el palco';
  if (kind === 'margen' && c.mods.marginSeason === c.season) return 'La junta ya te dio margen esta temporada';
  return null;
}

/** Una acción por vuelta: tiene coste o riesgo reales y luego seis jornadas de espera. */
export function officeAction(career: Career, kind: OfficeKind): TxResult {
  const blocker = officeBlocker(career, kind);
  if (blocker) return { career, ok: false, msg: blocker };
  const c = structuredClone(career);
  let msg: string;
  if (kind === 'capitanes') {
    const delta = c.credibility >= 60 ? 6 : c.credibility >= 40 ? 2 : -5;
    moraleAll(c, delta);
    msg = delta > 0 ? 'Los capitanes salen convencidos: el vestuario cierra filas.' : 'Los capitanes no se creen una palabra. El vestuario se enfría.';
  } else if (kind === 'dia_club') {
    money(c, -popularDayCost(c), 'Día del club: entradas populares');
    fans(c, 8);
    msg = 'Entradas a precio popular y la grada llena de niños: la afición lo agradece.';
  } else {
    c.credibility = Math.max(0, c.credibility - 10);
    board(c, 8);
    c.mods.marginSeason = c.season;
    msg = 'La junta te da unas semanas más. Lo apunta en tu cuenta.';
  }
  c.officeNext = absMd(c) + OFFICE_COOLDOWN;
  return { career: c, ok: true, msg };
}

// ——— Estadio y ciudad deportiva ———
export const LEVEL_NAME: Record<1 | 2 | 3, string> = { 1: 'Municipal', 2: 'Estadio profesional', 3: 'Coliseo' };

export const initFacilities = (clubId: string, d: Division): Facilities => {
  const level = stadiumLevelFor(clubId, d);
  return { level, baseLevel: level, built: [] };
};
export const hasFacility = (c: Career, k: ProjectKind) => c.facilities.built.includes(k);
/** La taquilla crece con cada ampliación; la grada de animación quita algo de público VIP. */
export const gateMult = (f: Facilities) => (1 + 0.4 * (f.level - f.baseLevel)) * (f.built.includes('animacion') ? 0.95 : 1);
/** Nivel del estadio de cualquier club (para el arte): el tuyo, el que hayas construido. */
export const stadiumLevel = (c: Career, clubId: string) => (clubId === c.clubId ? c.facilities.level : stadiumLevelFor(clubId, club(c, clubId).division));

const budgetOf = (c: Career) => clubFinances(c.clubId).budget;
interface ProjectDef { label: (c: Career) => string; effect: string; days: number; cost: (c: Career) => number; blocker?: (c: Career) => string | null }

export const PROJECTS: Record<ProjectKind, ProjectDef> = {
  ampliacion: {
    label: (c) => (c.facilities.level < 3 ? `Ampliación de grada · ${LEVEL_NAME[(c.facilities.level + 1) as 2 | 3]}` : 'Ampliación de grada'),
    effect: 'Más taquilla en casa y un estadio a la altura', days: 6,
    cost: (c) => roundMoney(c.facilities.level === 1 ? Math.max(600_000, budgetOf(c) * 0.5) : Math.max(4_000_000, budgetOf(c) * 0.8)),
    blocker: (c) => (c.facilities.level >= 3 ? 'El estadio ya es un coliseo' : null),
  },
  animacion: {
    label: () => 'Grada de animación', effect: 'Más ventaja en casa, algo menos de taquilla VIP', days: 4,
    cost: (c) => roundMoney(Math.max(250_000, budgetOf(c) * 0.12)),
  },
  palcos: {
    label: () => 'Palcos y área comercial', effect: 'Ingresos extra en cada partido en casa; la grada perdona menos las derrotas en casa', days: 5,
    cost: (c) => roundMoney(Math.max(500_000, budgetOf(c) * 0.25)),
    blocker: (c) => (c.facilities.level < 2 ? 'Necesita un estadio profesional' : null),
  },
  residencia: {
    label: () => 'Residencia de cantera', effect: 'Canteranos mejores y potencial más preciso en el mercado', days: 6,
    cost: (c) => roundMoney(Math.max(400_000, budgetOf(c) * 0.2)),
  },
  rendimiento: {
    label: () => 'Centro de rendimiento físico', effect: 'Menos fatiga entre partidos y menos lesiones leves', days: 6,
    cost: (c) => roundMoney(Math.max(500_000, budgetOf(c) * 0.22)),
  },
};

export function projectBlocker(c: Career, kind: ProjectKind): string | null {
  const def = PROJECTS[kind];
  if (kind !== 'ampliacion' && hasFacility(c, kind)) return 'Ya construido';
  if (c.facilities.project) return 'Ya hay una obra en marcha';
  return def.blocker?.(c) ?? (c.balance < def.cost(c) ? 'Caja insuficiente' : null);
}

/** Una sola obra a la vez: se paga al empezar y tarda varias jornadas de liga. */
export function startProject(career: Career, kind: ProjectKind): TxResult {
  const blocker = projectBlocker(career, kind);
  if (blocker) return { career, ok: false, msg: blocker };
  const c = structuredClone(career);
  const def = PROJECTS[kind];
  const label = def.label(c);
  money(c, -def.cost(c), `Obras: ${label}`);
  c.facilities.project = { kind, doneAt: absMd(c) + def.days };
  return { career: c, ok: true, msg: `Empiezan las obras: ${label.toLowerCase()} (${def.days} jornadas).` };
}

/** Comprueba si la obra en marcha ha terminado (tras cada jornada de liga y al empezar temporada). */
export function progressFacilities(c: Career) {
  const p = c.facilities.project;
  if (!p || absMd(c) < p.doneAt) return;
  const label = PROJECTS[p.kind].label(c);
  if (p.kind === 'ampliacion') c.facilities.level = Math.min(3, c.facilities.level + 1) as 1 | 2 | 3;
  else c.facilities.built.push(p.kind);
  if (p.kind === 'animacion') userClub(c).homeAdv = Math.round((userClub(c).homeAdv + 0.05) * 100) / 100;
  delete c.facilities.project;
  addNews(c, 'finanzas', { title: `Obras terminadas: ${label.toLowerCase()}`, body: `${userClub(c).name} estrena ${label.toLowerCase()}. ${PROJECTS[p.kind].effect}.` }, 'pos');
}

/** Rango de potencial que ve el míster de un jugador joven (más preciso con la residencia de cantera). */
export function potentialRange(c: Career, p: Pick<Player, 'id' | 'age' | 'pot' | 'ovr'>): [number, number] {
  if (p.age > 21) return [p.pot, p.pot];
  const width = hasFacility(c, 'residencia') ? 2 : 5;
  let h = p.pot;
  for (const ch of p.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  // Desplazamiento fijo por jugador: el rango no baila entre pantallas y siempre contiene el potencial real
  const off = Math.floor(makeRng(h).next() * (width + 1)) - Math.floor(width / 2);
  return [Math.max(p.ovr, p.pot - width + off), p.pot + width + off];
}
