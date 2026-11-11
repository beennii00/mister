// Piezas comunes de los eventos: tipos de definición, etiquetas de efecto, atajos de plantilla y variantes de texto.
import type { Career, EffectTag, EventChoice, GameEvent, NewsKind, Player } from './types';
import { userClub } from './league';
import { fmtMoney } from './common';
import { hashString, type Rng } from './rng';

export interface Draft { kicker: string; title: string; body: string; playerId?: string; data: Record<string, number | string>; choices: EventChoice[] }

export interface EventDef {
  id: string;
  news: NewsKind;
  cooldown: number;
  weight(c: Career): number;
  create(c: Career, rng: Rng): Draft | null;
  resolve(c: Career, ev: GameEvent, choice: string, rng: Rng): string;
  /** Titular de la Gaceta para cada opción, en voz de periódico (se calcula antes de resolver: el jugador puede irse). */
  headlines(c: Career, ev: GameEvent, who: string): Record<string, string>;
  /** Condición que se evalúa en vivo (al mostrar y al resolver), no solo al crear el evento. */
  check?(c: Career, ev: GameEvent, choice: string): string | null;
}

export const pos = (text: string): EffectTag => ({ text, tone: 'pos' });
export const neg = (text: string): EffectTag => ({ text, tone: 'neg' });
export const neu = (text: string): EffectTag => ({ text, tone: 'neu' });
export const needCash = (c: Career, amount: number) => (c.balance < amount ? `Caja insuficiente (necesitas ${fmtMoney(amount)})` : null);
export const squad = (c: Career) => userClub(c).squad;
export const findP = (c: Career, id?: string | number) => squad(c).find((p) => p.id === id);
/** Jornada absoluta (temporada·100 + jornada). */
export const abs = (c: Pick<Career, 'season' | 'md'>) => c.season * 100 + c.md;
/** Titulares disponibles ahora mismo. */
export const starters = (c: Career) => c.lineup.map((id) => findP(c, id ?? undefined)).filter((p): p is Player => !!p && !p.out);
export const lastResults = (c: Career, n: number) =>
  c.results.slice(-n).map((r) => {
    const home = r.home === c.clubId;
    const gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
    return gf > ga ? 'W' : gf < ga ? 'L' : 'D';
  });

/**
 * Una de varias redacciones del mismo hecho. Cada aparición usa la siguiente (empezando en un punto propio de cada
 * carrera), así que una situación que se repite no vuelve a contarse igual hasta agotar sus redacciones.
 * No consume el azar de la partida.
 */
export function vary<T>(c: Career, key: string, versions: T[]): T {
  const used = c.variantUse?.[key] ?? 0;
  c.variantUse = { ...c.variantUse, [key]: used + 1 };
  // En el reto del día todos parten de la misma redacción; en el resto, cada carrera empieza en una distinta
  return versions[(hashString(`${c.dailyDate ?? c.id}:${key}`) + used) % versions.length];
}
