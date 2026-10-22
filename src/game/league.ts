import type { Career, Club, Cup, CupRound, CupTie, Division, Fixture, Player } from './types';
import type { Rng } from './rng';
import { DIVISION_NAME } from './data';

export interface TableRow {
  clubId: string; p: number; w: number; d: number; l: number; gf: number; ga: number; gd: number; pts: number; form: ('W' | 'D' | 'L')[];
}

/** Calendario de ida y vuelta (método del círculo). */
export function makeFixtures(clubIds: string[], rng: Rng, season: number): Fixture[] {
  const ids = rng.shuffle([...clubIds]);
  const n = ids.length;
  const rounds = n - 1;
  const fixtures: Fixture[] = [];
  const rot = ids.slice(1);
  for (let r = 0; r < rounds; r++) {
    const order = [ids[0], ...rot];
    for (let i = 0; i < n / 2; i++) {
      const a = order[i], b = order[n - 1 - i];
      const [home, away] = (r + i) % 2 === 0 ? [a, b] : [b, a];
      fixtures.push({ id: `s${season}m${r + 1}-${home}-${away}`, md: r + 1, home, away });
      fixtures.push({ id: `s${season}m${r + 1 + rounds}-${away}-${home}`, md: r + 1 + rounds, home: away, away: home });
    }
    rot.unshift(rot.pop()!);
  }
  return fixtures.sort((a, b) => a.md - b.md);
}

export const DIVISIONS: Division[] = [1, 2, 3];

/** Calendario de toda la Liga Meridional: cada división juega su propia liguilla en las mismas jornadas. */
export const seasonFixtures = (clubs: Club[], rng: Rng, season: number) =>
  DIVISIONS.filter((d) => clubs.some((x) => x.division === d)).flatMap((d) => makeFixtures(clubs.filter((x) => x.division === d).map((x) => x.id), rng, season)).sort((a, b) => a.md - b.md);

export const divisionClubs = (c: Pick<Career, 'clubs'>, d: Division) => c.clubs.filter((x) => x.division === d);
/** Todas las divisiones tienen el mismo número de clubes: la temporada dura lo mismo en todas. */
export const totalMatchdays = (c: Pick<Career, 'clubs'>) => (divisionClubs(c, 1).length - 1) * 2;

/** Clasificación derivada siempre de los resultados: nunca se desincroniza. */
export function computeTable(clubIds: string[], fixtures: Fixture[]): TableRow[] {
  const rows = new Map<string, TableRow>(clubIds.map((id) => [id, { clubId: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, form: [] }]));
  for (const f of [...fixtures].sort((a, b) => a.md - b.md)) {
    if (!f.result) continue;
    const h = rows.get(f.home), a = rows.get(f.away);
    if (!h || !a) continue;
    const { hg, ag } = f.result;
    h.p++; a.p++; h.gf += hg; h.ga += ag; a.gf += ag; a.ga += hg;
    if (hg > ag) { h.w++; a.l++; h.pts += 3; h.form.push('W'); a.form.push('L'); }
    else if (hg < ag) { a.w++; h.l++; a.pts += 3; a.form.push('W'); h.form.push('L'); }
    else { h.d++; a.d++; h.pts++; a.pts++; h.form.push('D'); a.form.push('D'); }
  }
  const out = [...rows.values()];
  for (const r of out) { r.gd = r.gf - r.ga; r.form = r.form.slice(-5); }
  return out.sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf || x.clubId.localeCompare(y.clubId));
}

export const club = (c: Pick<Career, 'clubs' | 'guests'>, id: string): Club => c.clubs.find((x) => x.id === id) ?? c.guests.find((x) => x.id === id)!;
export const userClub = (c: Career) => club(c, c.clubId);
export const userDivision = (c: Career): Division => userClub(c).division;
/** Clasificación de una división (por defecto, la del usuario). */
export const table = (c: Career, d: Division = userDivision(c)) => computeTable(divisionClubs(c, d).map((x) => x.id), c.fixtures);
export const positionOf = (c: Career, clubId = c.clubId) => table(c, club(c, clubId).division).findIndex((r) => r.clubId === clubId) + 1;
/** Antes de jugar, el orden de la tabla es alfabético: no es una posición real. */
export const hasPlayed = (c: Career, clubId = c.clubId) => c.fixtures.some((f) => f.result && (f.home === clubId || f.away === clubId));
export const positionLabel = (c: Career, clubId = c.clubId) => (hasPlayed(c, clubId) ? `${positionOf(c, clubId)}º` : '—');

/** Eliminatoria del usuario pendiente en esta jornada (se juega antes que la liga). */
export function userCupTie(c: Career): { cup: Cup; round: CupRound; tie: CupTie } | undefined {
  for (const cup of c.cups) {
    for (const round of cup.rounds) {
      if (round.md !== c.md) continue;
      const tie = round.ties.find((t) => !t.result && (t.home === c.clubId || t.away === c.clubId));
      if (tie) return { cup, round, tie };
    }
  }
  return undefined;
}

/** Próximo partido del usuario: primero la eliminatoria de la jornada, si la hay; luego la liga. */
export function nextFixture(c: Career): Fixture | undefined {
  const cupTie = userCupTie(c);
  if (cupTie) {
    const { cup, round, tie } = cupTie;
    return { id: tie.id, md: round.md, home: tie.home, away: tie.away, comp: cup.id, round: round.name, neutral: tie.neutral };
  }
  return c.fixtures.find((f) => f.md === c.md && !f.result && (f.home === c.clubId || f.away === c.clubId));
}

/** «Jornada 5 · Primera» o «Copa Meridional · Cuartos». */
export function fixtureLabel(c: Career, f: Pick<Fixture, 'md' | 'comp' | 'round'>): string {
  if (f.comp) return `${c.cups.find((x) => x.id === f.comp)?.name ?? 'Copa'} · ${f.round ?? ''}`;
  return `Jornada ${f.md} · ${DIVISION_NAME[userDivision(c)]}`;
}

export function topScorers(c: Career, n = 10, d: Division = userDivision(c)): { player: Player; club: Club }[] {
  return divisionClubs(c, d)
    .flatMap((cl) => cl.squad.map((player) => ({ player, club: cl })))
    .filter((x) => x.player.season.goals > 0)
    .sort((a, b) => b.player.season.goals - a.player.season.goals || b.player.season.assists - a.player.season.assists)
    .slice(0, n);
}

/** Zona de la tabla: en 1ª, título, Europa y descenso; en 2ª y 3ª, título, ascenso y descenso (en 3ª, el cese). */
export function zoneOf(d: Division, pos: number, n: number): 'champ' | 'eu' | 'up' | 'rel' | 'mid' {
  if (pos === 1) return 'champ';
  if (pos > n - 2) return 'rel';
  if (d === 1) return pos <= 4 ? 'eu' : 'mid';
  return pos <= 2 ? 'up' : 'mid';
}

/** Escalones de objetivo de la junta en cada división. */
export const OBJ_STEPS: Record<Division, number[]> = { 1: [1, 3, 4, 6, 8], 2: [1, 2, 4, 6, 8], 3: [1, 2, 4, 6, 8] };

export function objectiveLabel(target: number, d: Division = 1): string {
  if (d > 1) {
    const up = d === 2 ? 'Primera' : 'Segunda';
    if (target <= 1) return `Ganar la ${DIVISION_NAME[d]}`;
    if (target <= 2) return `Subir a ${up} (top 2)`;
    if (target <= 4) return 'Pelear el ascenso (top 4)';
    if (target <= 6) return 'Mitad alta (top 6)';
    return d === 3 ? 'Salvar el puesto (top 8)' : 'Evitar el descenso';
  }
  if (target <= 1) return 'Ganar la liga';
  if (target <= 3) return 'Terminar en el podio';
  if (target <= 4) return 'Plaza europea (top 4)';
  if (target <= 6) return 'Mitad alta (top 6)';
  return 'Evitar el descenso';
}

/** El objetivo actual de la junta, en palabras. */
export const objectiveText = (c: Career) => objectiveLabel(c.board.target, userDivision(c));
/** Para usar una etiqueta dentro de una frase: solo la inicial en minúscula, sin tocar «Primera», «Tercera»… */
export const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
