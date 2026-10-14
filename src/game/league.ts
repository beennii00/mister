import type { Career, Club, Fixture, Player } from './types';
import type { Rng } from './rng';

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

export const totalMatchdays = (c: Pick<Career, 'clubs'>) => (c.clubs.length - 1) * 2;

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

export const table = (c: Career) => computeTable(c.clubs.map((x) => x.id), c.fixtures);
export const positionOf = (c: Career, clubId = c.clubId) => table(c).findIndex((r) => r.clubId === clubId) + 1;
/** Antes de jugar, el orden de la tabla es alfabético: no es una posición real. */
export const hasPlayed = (c: Career, clubId = c.clubId) => c.fixtures.some((f) => f.result && (f.home === clubId || f.away === clubId));
export const positionLabel = (c: Career, clubId = c.clubId) => (hasPlayed(c, clubId) ? `${positionOf(c, clubId)}º` : '—');
export const club = (c: Career, id: string): Club => c.clubs.find((x) => x.id === id)!;
export const userClub = (c: Career) => club(c, c.clubId);
export const nextFixture = (c: Career) => c.fixtures.find((f) => f.md === c.md && (f.home === c.clubId || f.away === c.clubId));

export function topScorers(c: Career, n = 10): { player: Player; club: Club }[] {
  return c.clubs
    .flatMap((cl) => cl.squad.map((player) => ({ player, club: cl })))
    .filter((x) => x.player.season.goals > 0)
    .sort((a, b) => b.player.season.goals - a.player.season.goals || b.player.season.assists - a.player.season.assists)
    .slice(0, n);
}

export function objectiveLabel(target: number): string {
  if (target <= 1) return 'Ganar la liga';
  if (target <= 3) return 'Terminar en el podio';
  if (target <= 4) return 'Plaza europea (top 4)';
  if (target <= 6) return 'Mitad alta (top 6)';
  return 'Evitar el descenso';
}
