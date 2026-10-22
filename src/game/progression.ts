// Logros (meta-progresión entre carreras), retos de temporada y ventajas de legado.
import type { Career, CareerRecord, Challenge, Division, Meta } from './types';
import { userClub } from './league';
import { addNews, board, fans, finances, fmtMoney, money } from './common';
import type { Rng } from './rng';

// ——— Retos de temporada ———
const tierMult = (c: Career) => ({ grande: 2, medio: 1.3, modesto: 1 })[finances(c).tier];
const byTier = (c: Career, g: number, m: number, s: number) => ({ grande: g, medio: m, modesto: s })[finances(c).tier];

// Retos de liga: los partidos de copa no cuentan
const res = (c: Career) => c.results.filter((r) => r.season === c.season && !r.friendly && !r.comp).map((r) => {
  const home = r.home === c.clubId;
  return { home, gf: home ? r.hg : r.ag, ga: home ? r.ag : r.hg, lineup: home ? r.lineups.home : r.lineups.away };
});

function bestStreakThisSeason(c: Career) {
  let cur = 0, best = 0;
  for (const r of res(c)) { cur = r.gf > r.ga ? cur + 1 : 0; best = Math.max(best, cur); }
  return best;
}

export const cleanSheetsThisSeason = (c: Career) => res(c).filter((r) => r.ga === 0).length;

interface ChallengeDef {
  id: string;
  label(target: number): string;
  target(c: Career): number;
  progress(c: Career): number;
  reward(c: Career): string;
  apply(c: Career): void;
}

export const CHALLENGES: ChallengeDef[] = [
  {
    id: 'victorias_fuera', label: (t) => `Gana ${t} partidos a domicilio`, target: (c) => byTier(c, 5, 4, 3),
    progress: (c) => res(c).filter((r) => !r.home && r.gf > r.ga).length,
    reward: (c) => fmtMoney(1_200_000 * tierMult(c), true), apply: (c) => money(c, 1_200_000 * tierMult(c), 'Reto: victorias a domicilio'),
  },
  {
    id: 'porterias_cero', label: (t) => `Deja la portería a cero en ${t} partidos`, target: (c) => byTier(c, 6, 5, 4),
    progress: cleanSheetsThisSeason,
    reward: (c) => `Junta +6 · ${fmtMoney(800_000 * tierMult(c), true)}`, apply: (c) => { board(c, 6); money(c, 800_000 * tierMult(c), 'Reto: porterías a cero'); },
  },
  {
    id: 'debut_sub21', label: (t) => `Alinea de titular a ${t} sub-21 distintos`, target: () => 3,
    progress: (c) => {
      const young = new Set(userClub(c).squad.filter((p) => p.age <= 20).map((p) => p.id));
      return new Set(res(c).flatMap((r) => r.lineup).filter((id) => young.has(id))).size;
    },
    reward: () => 'Potencial +2 a tus sub-21', apply: (c) => { for (const p of userClub(c).squad) if (p.age <= 20) p.pot = Math.min(95, p.pot + 2); },
  },
  {
    id: 'goles_liga', label: (t) => `Marca ${t} goles en liga`, target: (c) => byTier(c, 34, 28, 22),
    progress: (c) => res(c).reduce((s, r) => s + r.gf, 0),
    reward: (c) => fmtMoney(1_500_000 * tierMult(c), true), apply: (c) => money(c, 1_500_000 * tierMult(c), 'Reto: goles en liga'),
  },
  {
    id: 'racha', label: (t) => `Encadena ${t} victorias seguidas`, target: () => 3,
    progress: bestStreakThisSeason,
    reward: (c) => `Afición +8 · ${fmtMoney(500_000 * tierMult(c), true)}`, apply: (c) => { fans(c, 8); money(c, 500_000 * tierMult(c), 'Reto: racha de victorias'); },
  },
  {
    id: 'gana_lider', label: () => 'Derrota al líder de la liga', target: () => 1,
    progress: (c) => c.seasonLog.beatLeader,
    reward: () => 'Junta +8', apply: (c) => board(c, 8),
  },
  {
    id: 'casa_invicto', label: (t) => `Suma ${t} partidos sin perder en casa`, target: (c) => byTier(c, 7, 6, 5),
    progress: (c) => res(c).filter((r) => r.home && r.gf >= r.ga).length,
    reward: (c) => fmtMoney(1_000_000 * tierMult(c), true), apply: (c) => money(c, 1_000_000 * tierMult(c), 'Reto: fortín en casa'),
  },
  {
    id: 'fichaje_titular', label: (t) => `Que un fichaje de este verano sea titular ${t} veces`, target: () => 5,
    progress: (c) => {
      const signed = userClub(c).squad.filter((p) => p.signedSeason === c.season).map((p) => p.id);
      const all = res(c).flatMap((r) => r.lineup);
      return Math.max(0, ...signed.map((id) => all.filter((x) => x === id).length));
    },
    reward: () => 'Junta +5', apply: (c) => board(c, 5),
  },
];

export const challengeDef = (id: string) => CHALLENGES.find((d) => d.id === id)!;

export function newChallenges(c: Career, rng: Rng): Challenge[] {
  return rng.shuffle([...CHALLENGES]).slice(0, 3).map((d) => ({ id: d.id, target: d.target(c), done: false }));
}

export function checkChallenges(c: Career) {
  for (const ch of c.challenges) {
    if (ch.done) continue;
    const d = challengeDef(ch.id);
    if (d.progress(c) >= ch.target) {
      ch.done = true;
      d.apply(c);
      addNews(c, 'junta', { title: `Reto cumplido: ${d.label(ch.target).toLowerCase()}`, body: `El club celebra un nuevo hito de la temporada. Recompensa: ${d.reward(c)}.` }, 'pos');
    }
  }
}

// ——— Logros ———
export interface AchievementDef { id: string; name: string; desc: string; points: number; progress(c: Career): [number, number] }

const one = (v: number): [number, number] => [Math.min(v, 1), 1];

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'primera_victoria', name: 'Primera victoria', desc: 'Gana tu primer partido oficial.', points: 10, progress: (c) => one(c.stats.wins) },
  { id: 'racha_5', name: 'Imparables', desc: 'Gana cinco partidos consecutivos.', points: 30, progress: (c) => [Math.min(c.stats.bestStreak, 5), 5] },
  { id: 'goleada', name: 'Manita', desc: 'Gana un partido por cuatro o más goles de diferencia.', points: 15, progress: (c) => one(c.stats.bigWins) },
  { id: 'fichaje_sub21', name: 'Ojo de halcón', desc: 'Ficha a un jugador menor de 21 años.', points: 10, progress: (c) => one(c.stats.signedU21) },
  { id: 'venta_beneficio', name: 'Negociante', desc: 'Vende a un jugador por más de lo que pagaste.', points: 20, progress: (c) => one(c.stats.profitSales) },
  { id: 'muro', name: 'El muro', desc: 'Deja la portería a cero en seis partidos de una misma temporada.', points: 20, progress: (c) => [Math.min(cleanSheetsThisSeason(c), 6), 6] },
  {
    id: 'pichichi', name: 'Killer del área', desc: 'Que un jugador tuyo marque 15 goles en una temporada.', points: 25,
    progress: (c) => [Math.min(15, Math.max(0, ...userClub(c).squad.map((p) => p.season.goals))), 15],
  },
  {
    id: 'joven_estrella', name: 'Fábrica de cracks', desc: 'Que un jugador sub-21 de tu plantilla alcance 78 de media.', points: 40,
    progress: (c) => [Math.min(78, Math.max(0, ...userClub(c).squad.filter((p) => p.age <= 21).map((p) => p.ovr))), 78],
  },
  { id: 'top3', name: 'Podio', desc: 'Termina una temporada entre los tres primeros.', points: 30, progress: (c) => one(c.stats.top3) },
  { id: 'supera_objetivo', name: 'Por encima de lo esperado', desc: 'Termina una temporada por encima del objetivo de la junta.', points: 25, progress: (c) => one(c.stats.overObjective) },
  { id: 'campeon', name: 'Campeón', desc: 'Gana la Primera de la Liga Meridional.', points: 60, progress: (c) => one(c.stats.titles) },
  { id: 'copa', name: 'Rey de copas', desc: 'Gana la Copa Meridional.', points: 40, progress: (c) => one(c.stats.cups) },
  { id: 'europa', name: 'Noche europea', desc: 'Gana la Copa Continental.', points: 80, progress: (c) => one(c.stats.euroTitles) },
  { id: 'ascenso', name: 'Operación Ascenso', desc: 'Consigue un ascenso de división.', points: 40, progress: (c) => one(c.stats.promotions) },
  { id: 'del_barro', name: 'Del barro a la gloria', desc: 'Empieza en Tercera y llega a dirigir en Primera.', points: 80, progress: (c) => one(+(c.startDivision === 3 && userClub(c).division === 1)) },
  { id: 'segunda_temporada', name: 'Proyecto a largo plazo', desc: 'Sobrevive a tu primera temporada y empieza la segunda.', points: 15, progress: (c) => one(c.season - 1) },
  { id: 'caja_fuerte', name: 'Caja fuerte', desc: 'Acumula 60 M€ en caja.', points: 20, progress: (c) => [Math.min(60, Math.floor(c.stats.maxBalance / 1_000_000)), 60] },
  { id: 'milagro', name: 'Milagro en la montaña', desc: 'Termina en la mitad alta con el CD Sierra Negra.', points: 50, progress: (c) => one(c.stats.midTableSierra) },
];

export function newlyUnlocked(c: Career, meta: Meta): string[] {
  return ACHIEVEMENTS.filter((a) => !meta.unlocked[a.id]).filter((a) => { const [cur, t] = a.progress(c); return cur >= t; }).map((a) => a.id);
}

// ——— Ventajas de legado (roguelike) ———
export const PERKS = [
  { id: 'ojeadores', name: 'Red de ojeadores', desc: 'El mercado incluye tres promesas extra.', cost: 30 },
  { id: 'mecenas', name: 'Mecenas', desc: '+15% de presupuesto inicial.', cost: 40 },
  { id: 'confianza', name: 'Crédito con la junta', desc: '+10 de confianza inicial.', cost: 25 },
  { id: 'cantera', name: 'Cantera de élite', desc: 'Los canteranos llegan con +6 de potencial.', cost: 35 },
];

export const legacyEarned = (meta: Meta) => ACHIEVEMENTS.filter((a) => meta.unlocked[a.id]).reduce((s, a) => s + a.points, 0);
export const legacyPoints = (meta: Meta) => legacyEarned(meta) - meta.spent;

// ——— Balance de una carrera (fin de carrera, historial y compartir) ———
/** Temporadas cerradas (incluida la que acaba de terminar) y jornadas jugadas de la que quedó a medias. */
export function careerLength(c: Career): { seasons: number; partialMd: number } {
  const seasons = c.history.length + (c.pendingSeason ? 1 : 0);
  return { seasons, partialMd: c.pendingSeason ? 0 : Math.max(0, c.md - 1) };
}

/** Temporadas cerradas, sin repetir la pendiente si ya pasó al historial. */
const closedSeasons = (c: Career) => [...c.history, ...(c.pendingSeason ? [c.pendingSeason] : [])];

/** Mejor puesto final de la carrera: manda la división (un 3º en Primera vale más que un 1º en Tercera). */
export function bestFinish(c: Career): { position: number; division: Division } | null {
  const done = closedSeasons(c).map((h) => ({ position: h.position, division: (h.division ?? 1) as Division }));
  return done.sort((a, b) => a.division - b.division || a.position - b.position)[0] ?? null;
}

/** Ficha de la carrera para el historial de `meta`. */
export function careerRecord(c: Career, end: CareerRecord['end']): CareerRecord {
  const best = bestFinish(c);
  return { id: c.id, manager: c.manager, club: userClub(c).name, seasons: careerLength(c).seasons, best: best?.position ?? 0, bestDiv: best?.division, titles: c.stats.titles, end, date: new Date().toISOString() };
}

/** Añade o sustituye la ficha de una carrera (una carrera recuperada que termina deja de figurar como abandonada). */
export const upsertCareer = (meta: Meta, rec: CareerRecord): Meta => ({ ...meta, careers: [...meta.careers.filter((x) => x.id !== rec.id), rec] });

/** Cómo termina una carrera que ya no está en juego. */
export const careerEnd = (c: Career): CareerRecord['end'] => (c.retired ? 'Retirado' : 'Destituido');

/**
 * Logros conseguidos en esta carrera. Los guardados nuevos llevan el id de la carrera; los antiguos solo el club,
 * así que para ellos se acepta cualquier club que haya dirigido el míster en esta carrera.
 */
export function earnedInCareer(c: Career, meta: Meta): AchievementDef[] {
  const clubs = new Set([userClub(c).name, ...closedSeasons(c).map((h) => h.club).filter((x): x is string => !!x)]);
  return ACHIEVEMENTS.filter((a) => {
    const u = meta.unlocked[a.id];
    return u && (u.career ? u.career === c.id : clubs.has(u.club));
  });
}

/** «3 temporadas», «2 temporadas y 10 jornadas», «7 jornadas»… (cadena vacía si no hubo nada). */
export function seasonsText(seasons: number, partialMd: number): string {
  const t = seasons ? `${seasons} ${seasons === 1 ? 'temporada' : 'temporadas'}` : '';
  const j = partialMd ? `${partialMd} ${partialMd === 1 ? 'jornada' : 'jornadas'}` : '';
  return [t, j].filter(Boolean).join(' y ');
}

// ——— Identidad del míster: etiquetas que salen de lo que ha hecho, con el criterio a la vista ———
export interface Identity { id: string; title: string; why: string; score: number }

/** Todas las identidades que cumple la carrera, de la más marcada a la menos. Sin datos suficientes, ninguna. */
export function managerIdentity(c: Career): Identity[] {
  const done = closedSeasons(c);
  const kept = c.promises.filter((p) => p.status === 'kept').length, broken = c.promises.filter((p) => p.status === 'broken').length;
  const clubs = new Set([...done.map((h) => h.clubId ?? c.clubId), c.clubId]);
  const titlesByClub = new Map<string, number>();
  for (const h of done) if (h.position === 1 && (h.division ?? 1) === 1) titlesByClub.set(h.clubId ?? c.clubId, (titlesByClub.get(h.clubId ?? c.clubId) ?? 0) + 1);
  const dynasty = Math.max(0, ...titlesByClub.values());
  const rescues = done.filter((h) => h.met && h.target >= 6).length;
  const deepCups = done.filter((h) => h.cupRuns?.some((r) => ['Semifinal', 'Final', 'Campeón'].includes(r.reached))).length;
  const cupTitles = c.stats.cups + c.stats.euroTitles;
  const breakouts = done.filter((h) => h.breakout).length;
  const list: Identity[] = [
    { id: 'dinastia', title: 'Constructor de dinastías', why: `${dynasty} ligas de Primera con el mismo club`, score: dynasty >= 2 ? 10 + dynasty : 0 },
    { id: 'copas', title: 'Especialista en copas', why: `${cupTitles} ${cupTitles === 1 ? 'copa ganada' : 'copas ganadas'} y ${deepCups} temporadas hasta semifinales o más`, score: cupTitles >= 2 || (cupTitles >= 1 && deepCups >= 2) ? 8 + cupTitles : 0 },
    { id: 'escalador', title: 'Del barro a la gloria', why: `${c.stats.promotions} ascensos`, score: c.stats.promotions >= 2 ? 7 + c.stats.promotions : 0 },
    { id: 'salvador', title: 'Salvador de clubes modestos', why: `${rescues} temporadas cumpliendo un objetivo de permanencia o mitad baja`, score: rescues >= 2 ? 6 + rescues : 0 },
    { id: 'palabra', title: 'Un míster de palabra', why: `${kept} promesas cumplidas y ${broken} rotas`, score: kept >= 4 && broken === 0 ? 6 + kept / 2 : 0 },
    { id: 'cantera', title: 'Ojo para el talento', why: `${breakouts} revelaciones jóvenes y ${c.stats.signedU21} fichajes sub-21`, score: breakouts >= 2 || c.stats.signedU21 >= 4 ? 5 + breakouts : 0 },
    { id: 'trotamundos', title: 'Trotamundos de los banquillos', why: `${clubs.size} clubes dirigidos`, score: clubs.size >= 3 ? 4 + clubs.size : 0 },
    { id: 'negociante', title: 'Negociante', why: `${c.stats.profitSales} ventas con beneficio`, score: c.stats.profitSales >= 4 ? 4 + c.stats.profitSales / 2 : 0 },
  ];
  return list.filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
}

/** Los clubes de la carrera, en orden, con sus temporadas cerradas y su mejor puesto. */
export function careerClubs(c: Career): { clubId: string; name: string; seasons: number; best: { position: number; division: Division } | null }[] {
  const out: { clubId: string; name: string; seasons: number; best: { position: number; division: Division } | null }[] = [];
  for (const h of closedSeasons(c)) {
    const id = h.clubId ?? c.clubId;
    let row = out.at(-1);
    if (!row || row.clubId !== id) { row = { clubId: id, name: h.club ?? userClub(c).name, seasons: 0, best: null }; out.push(row); }
    row.seasons++;
    const d = (h.division ?? 1) as Division;
    if (!row.best || d < row.best.division || (d === row.best.division && h.position < row.best.position)) row.best = { position: h.position, division: d };
  }
  if (out.at(-1)?.clubId !== c.clubId) out.push({ clubId: c.clubId, name: userClub(c).name, seasons: 0, best: null });
  return out;
}
