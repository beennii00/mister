// Eliminatorias a partido único: Copa Meridional (todos los clubes de la liga) y Copa Continental (Europa).
// Aquí solo vive el cuadro (sorteos, rondas, penaltis y premios); los partidos se simulan en career.ts.
import type { Career, Club, Cup, CupId, CupRound, CupTie } from './types';
import { EURO_CLUBS, makeGuest, profile } from './data';
import { club } from './league';
import type { Rng } from './rng';

export const CUP_NAME: Record<CupId, string> = { copa: 'Copa Meridional', europa: 'Copa Continental' };

// Rondas intercaladas en el calendario: se juegan entre semana, antes de la jornada de liga indicada.
const SCHEDULE: Record<CupId, { name: string; md: number }[]> = {
  copa: [{ name: 'Ronda previa', md: 3 }, { name: 'Octavos', md: 6 }, { name: 'Cuartos', md: 9 }, { name: 'Semifinal', md: 13 }, { name: 'Final', md: 17 }],
  europa: [{ name: 'Cuartos', md: 5 }, { name: 'Semifinal', md: 11 }, { name: 'Final', md: 15 }],
};

/** Premio por superar cada ronda (la última posición es ganar la final). */
export const CUP_PRIZE: Record<CupId, number[]> = {
  copa: [300_000, 500_000, 900_000, 1_500_000, 3_000_000],
  europa: [4_000_000, 7_000_000, 15_000_000],
};

const tieId = (cup: CupId, season: number, k: number, home: string, away: string) => `${cup}-s${season}-r${k}-${home}-${away}`;

/** Empareja a los clubes de dos en dos. En la Copa Meridional juega en casa el modesto; la final, en campo neutral. */
function pair(c: Pick<Career, 'clubs' | 'guests' | 'season'>, cup: CupId, k: number, ids: string[], final: boolean): CupTie[] {
  const ties: CupTie[] = [];
  for (let i = 0; i + 1 < ids.length; i += 2) {
    let [home, away] = [ids[i], ids[i + 1]];
    if (cup === 'copa') {
      const a = club(c, home), b = club(c, away);
      if (a.division < b.division || (a.division === b.division && a.base > b.base)) [home, away] = [away, home];
    }
    ties.push({ id: tieId(cup, c.season, k, home, away), home, away, ...(final ? { neutral: true } : {}) });
  }
  return ties;
}

const emptyRounds = (cup: CupId): CupRound[] => SCHEDULE[cup].map((r) => ({ ...r, ties: [] }));

/** ¿Se clasifica el usuario para Europa esta temporada? El grande empieza dentro; luego, top 4 de 1ª. */
export function qualifiesForEurope(c: Career): boolean {
  const last = c.history.at(-1);
  if (!last) return !!profile(c.clubId).playable?.europe;
  return (last.division ?? 1) === 1 && last.position <= 4;
}

/**
 * Cuadros de la temporada. Copa: con la pirámide entera, los dos mejores entran en octavos y los otros 28
 * juegan los dieciseisavos. Europa: el usuario y siete rivales extranjeros, desde cuartos.
 */
export function createCups(c: Career, rng: Rng): { cups: Cup[]; guests: Club[] } {
  // Octavos tiene 16 plazas: los mejores entran directos y el resto se las juega en la primera ronda
  const ranked = [...c.clubs].sort((a, b) => a.division - b.division || b.base - a.base).map((x) => x.id);
  const direct = Math.max(0, 32 - ranked.length);
  const copa: Cup = { id: 'copa', name: CUP_NAME.copa, rounds: emptyRounds('copa'), seeded: ranked.slice(0, direct) };
  copa.rounds[0].ties = pair(c, 'copa', 0, rng.shuffle(ranked.slice(direct)), false);
  if (copa.rounds[0].ties.length >= 8) copa.rounds[0].name = 'Dieciseisavos';
  if (!qualifiesForEurope(c)) return { cups: [copa], guests: [] };

  const guests = rng.shuffle([...EURO_CLUBS]).slice(0, 7).map((g) => makeGuest(rng, g));
  const europa: Cup = { id: 'europa', name: CUP_NAME.europa, rounds: emptyRounds('europa'), seeded: [] };
  const withGuests = { ...c, guests };
  europa.rounds[0].ties = pair(withGuests, 'europa', 0, rng.shuffle([c.clubId, ...guests.map((g) => g.id)]), false);
  return { cups: [copa, europa], guests };
}

export const roundDone = (r: CupRound) => r.ties.length > 0 && r.ties.every((t) => t.winner);

/** Sortea la ronda siguiente a la última completada (o declara campeón). Devuelve la ronda sorteada, si la hay. */
export function advanceCup(c: Pick<Career, 'clubs' | 'guests' | 'season'>, cup: Cup, rng: Rng): CupRound | undefined {
  const k = cup.rounds.findIndex((r) => !roundDone(r));
  if (k === -1) {
    cup.champion ??= cup.rounds.at(-1)!.ties[0].winner;
    return undefined;
  }
  if (k === 0 || cup.rounds[k].ties.length) return undefined;
  const entrants = [...cup.rounds[k - 1].ties.map((t) => t.winner!), ...(k === 1 ? cup.seeded : [])];
  cup.rounds[k].ties = pair(c, cup.id, k, rng.shuffle(entrants), k === cup.rounds.length - 1);
  return cup.rounds[k];
}

/** Tanda de penaltis: cinco por bando y, si hace falta, muerte súbita. */
export function penalties(rng: Rng): [number, number] {
  let a = 0, b = 0;
  for (let i = 0; i < 5; i++) { if (rng.chance(0.76)) a++; if (rng.chance(0.76)) b++; }
  while (a === b) { const x = rng.chance(0.72), y = rng.chance(0.72); a += +x; b += +y; }
  return [a, b];
}

/** Hasta dónde llegó el usuario en un cuadro: «Cuartos», «Final» o «Campeón». */
export function cupRun(c: Career, cup: Cup): { name: string; reached: string; won: boolean } | undefined {
  const played = cup.rounds.filter((r) => r.ties.some((t) => t.home === c.clubId || t.away === c.clubId));
  if (!played.length) return undefined;
  const won = cup.champion === c.clubId;
  return { name: cup.name, reached: won ? 'Campeón' : played.at(-1)!.name, won };
}

/** El usuario sigue vivo en el cuadro (ha jugado todas sus rondas y ganado, o aún no ha entrado). */
export function stillIn(c: Career, cup: Cup): boolean {
  if (cup.champion) return cup.champion === c.clubId;
  const mine = cup.rounds.flatMap((r) => r.ties).filter((t) => t.home === c.clubId || t.away === c.clubId);
  if (!mine.length) return cup.seeded.includes(c.clubId) || cup.rounds[0].ties.length === 0;
  return mine.every((t) => !t.winner || t.winner === c.clubId);
}
