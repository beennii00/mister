// Utilidades compartidas por los módulos del motor.
import type { Career, NarrativeRequest, NewsItem, NewsKind, Player, Tone } from './types';
import { clubFinances, divisionOf } from './data';
import { userClub } from './league';
import { autoLineup } from './team';
import { clamp } from './rng';
import type { Text } from './narrative';

export function fmtMoney(v: number, signed = false): string {
  const sign = v < 0 ? '−' : signed ? '+' : '';
  const a = Math.abs(v);
  const s = a >= 1_000_000
    ? `${(a / 1_000_000).toLocaleString('es-ES', { maximumFractionDigits: a >= 10_000_000 ? 1 : 2 })} M€`
    : `${Math.round(a / 1000).toLocaleString('es-ES')} K€`;
  return sign + s;
}

export const finances = (c: Career) => clubFinances(c.clubId);
/** Ingresos de TV y patrocinio según la división en la que juega el club respecto a la suya de origen. */
const DIV_INCOME = { 1: 1, 2: 0.5, 3: 0.2 } as const;
export function incomeFactor(c: Career): number {
  return DIV_INCOME[userClub(c).division] / DIV_INCOME[divisionOf(c.clubId)];
}
export const wageBill = (c: Career) => userClub(c).squad.reduce((s, p) => s + p.wage, 0);
export const teamMorale = (squad: Player[]) => Math.round(squad.reduce((s, p) => s + p.morale, 0) / Math.max(1, squad.length));

/** Suelo de la moral: el leal nunca se hunde del todo. */
export const moraleFloor = (p: Pick<Player, 'personality'>) => (p.personality === 'leal' ? 30 : 5);
export function moraleAll(c: Career, delta: number) {
  for (const p of userClub(c).squad) p.morale = clamp(p.morale + delta, Math.min(p.morale, moraleFloor(p)), 100);
}
/** Vínculo con el míster (0-100, 50 por defecto). */
export const bondOf = (p: Pick<Player, 'bond'>) => p.bond ?? 50;
export function shiftBond(p: Player, delta: number) {
  p.bond = clamp(Math.round(bondOf(p) + delta), 0, 100);
}
export function moraleOne(p: Player, delta: number) {
  p.morale = clamp(p.morale + (p.personality === 'leal' && delta < 0 ? delta * 0.6 : delta), Math.min(p.morale, moraleFloor(p)), 100);
}
export function board(c: Career, delta: number) {
  c.board.confidence = clamp(c.board.confidence + delta, 0, 100);
}
export function fans(c: Career, delta: number) {
  c.fans = clamp(c.fans + delta, 0, 100);
}

/** Foto de cómo empieza el curso (o la etapa en un club nuevo): sirve para contar luego cómo ha cambiado. */
export function markSeasonStart(c: Career) {
  c.seasonLog.start = { board: Math.round(c.board.confidence), fans: Math.round(c.fans), morale: teamMorale(userClub(c).squad), balance: c.balance, md: c.md };
}

export function money(c: Career, amount: number, label: string) {
  c.balance += amount;
  c.ledger.push({ season: c.season, md: c.md, label, amount });
  if (c.ledger.length > 120) c.ledger.splice(0, c.ledger.length - 120);
  c.stats.maxBalance = Math.max(c.stats.maxBalance, c.balance);
}

let newsSeq = 0;
export function addNews(
  c: Career, kind: NewsKind, text: Text, tone: Tone,
  ai?: { kind: NarrativeRequest['kind']; facts: Record<string, unknown> },
): NewsItem {
  const item: NewsItem = { id: `n${c.season}-${c.md}-${Date.now().toString(36)}${(newsSeq++).toString(36)}`, season: c.season, md: c.md, kind, title: text.title, body: text.body, quote: text.quote, tone, ai: false, clubId: c.clubId };
  c.news.unshift(item);
  if (c.news.length > 80) c.news.length = 80;
  if (ai) c.narratives.push({ id: `r-${item.id}`, kind: ai.kind, target: 'news', targetId: item.id, facts: ai.facts });
  return item;
}

/** Garantiza un once válido (sin lesionados ni huecos) respetando las elecciones del usuario. */
export function ensureLineup(c: Career) {
  const club = userClub(c);
  c.lineup = autoLineup(club.squad, club.formation, c.lineup);
}

export function squadRoles(squad: Player[]): Record<string, string> {
  const sorted = [...squad].sort((a, b) => b.ovr - a.ovr);
  const roles: Record<string, string> = {};
  sorted.forEach((p, i) => {
    if (i < 2) roles[p.id] = 'Estrella';
    else if (p.age <= 21 && p.pot >= p.ovr + 7) roles[p.id] = 'Promesa';
    else if (p.age >= 31 && i < 16) roles[p.id] = 'Veterano';
    else if (i < 11) roles[p.id] = 'Titular';
    else if (i < 17) roles[p.id] = 'Rotación';
    else roles[p.id] = p.age <= 21 ? 'Promesa' : 'Suplente';
  });
  return roles;
}
