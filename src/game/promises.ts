// «La palabra del míster»: promesas que el motor verifica jornada a jornada y un mundo que las recuerda.
// Todo es determinista: el estado de cada promesa sale de los resultados, alineaciones y movimientos reales.
import type { Career, EffectTag, Line, MatchResult, Memory, MisterPromise, Player, Position, PromiseKind } from './types';
import { totalMatchdays, userClub } from './league';
import { lineupPlayers } from './team';
import { addNews, board, bondOf, fans, moraleAll, moraleOne, shiftBond } from './common';
import { clamp, type Rng } from './rng';
import { promiseText } from './narrative';
import { maybeIncomingOffer } from './transfers';

export const LINES: Record<Line, Position[]> = {
  defensa: ['DFC', 'LAT'],
  medio: ['MCD', 'MC', 'MCO'],
  ataque: ['EXT', 'DC'],
};
export const lineOf = (pos: Position): Line | null => (Object.keys(LINES) as Line[]).find((l) => LINES[l].includes(pos)) ?? null;

const MAX_PENDING = 3;
const KEPT_CRED = 6;
const BROKEN_CRED = -18;
export const CRED_DOUBT = 60;   // por debajo, las promesas calman a medias
export const CRED_BLOCK = 35;   // por debajo, ya nadie se las cree

const pending = (c: Career) => c.promises.filter((p) => p.status === 'pending');

/** Cuánto pesa hoy la palabra del míster: 1 entera, 0.5 con recelo, 0 sin credibilidad. */
export function trust(c: Career): number {
  return c.credibility >= CRED_DOUBT ? 1 : c.credibility >= CRED_BLOCK ? 0.5 : 0;
}

/** Motivo por el que ahora no se puede prometer algo (o null). */
export function promiseBlocker(c: Career, kind: PromiseKind, targetId: string): string | null {
  if (c.credibility < CRED_BLOCK) return `Nadie cree ya en tu palabra (credibilidad ${Math.round(c.credibility)}/100)`;
  if (pending(c).some((p) => p.kind === kind && p.targetId === targetId)) return 'Ya hay una promesa igual en marcha';
  if (pending(c).length >= MAX_PENDING) return `Ya tienes ${MAX_PENDING} promesas en el aire`;
  return null;
}

/** Etiqueta de consecuencias para las decisiones que comprometen al míster. */
export const promiseTag = (text: string): EffectTag => ({ text: `PROMESA · ${text}`, tone: 'neu', promise: true });
/** Ganancia inmediata escalada por la credibilidad (con recelo, la mitad). */
export const trusted = (c: Career, v: number) => Math.round(v * trust(c));
export const trustNote = (c: Career) => (trust(c) < 1 ? ' (a medias: recelan de tu palabra)' : '');

interface Spec { kind: PromiseKind; targetId: string; targetName: string; source: string; text: string; window: number; need: number; line?: Line; minOvr?: number; playerId?: string }

export function makePromise(c: Career, s: Spec): MisterPromise {
  const total = totalMatchdays(c);
  const p: MisterPromise = {
    id: `pr${c.season}-${c.md}-${s.kind}-${s.targetId}`,
    kind: s.kind, targetId: s.targetId, targetName: s.targetName, source: s.source, text: s.text,
    season: c.season, createdMd: c.md, deadlineMd: Math.min(total, c.md + s.window - 1),
    status: 'pending', need: s.need, progress: 0, counted: 0, window: s.window,
    line: s.line, minOvr: s.minOvr, playerId: s.playerId,
    baseline: s.kind === 'sign_position' ? userClub(c).squad.map((x) => x.id) : undefined,
  };
  c.promises.push(p);
  if (c.promises.length > 30) c.promises = [...c.promises.filter((x) => x.status === 'pending'), ...c.promises.filter((x) => x.status !== 'pending').slice(-20)];
  return p;
}

// ——— Plantillas de promesa (usadas por los eventos) ———
export const promisePlayingTime = (c: Career, p: Player, source: string) =>
  makePromise(c, { kind: 'playing_time', targetId: p.id, targetName: p.name, source, window: 3, need: 2, text: `${p.name} será titular en al menos 2 de los próximos 3 partidos` });
export const promiseNoSell = (c: Career, p: Player, source: string) =>
  makePromise(c, { kind: 'no_sell', targetId: p.id, targetName: p.name, source, window: totalMatchdays(c) - c.md + 1, need: 0, text: `${p.name} no se venderá esta temporada` });
export const promisePoints = (c: Career, target: 'junta' | 'aficion', source: string) =>
  makePromise(c, { kind: 'points_target', targetId: target, targetName: target === 'junta' ? 'la junta' : 'la afición', source, window: 2, need: 4, text: 'El equipo sumará al menos 4 puntos en las próximas 2 jornadas' });
export const promiseSigning = (c: Career, captain: Player, line: Line, minOvr: number, source: string) =>
  makePromise(c, { kind: 'sign_position', targetId: captain.id, targetName: captain.name, playerId: captain.id, source, window: 3, need: 1, line, minOvr, text: `Llegará un refuerzo para la ${line} (media ${minOvr} o más) antes de 3 jornadas` });

/** La línea más floja del once y la media que debería superar un refuerzo. */
export function weakestLine(c: Career): { line: Line; minOvr: number } {
  const me = userClub(c);
  const xi = lineupPlayers(me.squad, c.lineup).filter((p): p is Player => !!p);
  const avg = (l: Line) => {
    const ps = xi.filter((p) => LINES[l].includes(p.pos));
    return ps.length ? ps.reduce((s, p) => s + p.ovr, 0) / ps.length : 0;
  };
  const line = (Object.keys(LINES) as Line[]).sort((a, b) => avg(a) - avg(b))[0];
  return { line, minOvr: Math.round(avg(line)) + 1 };
}
export const marketHasUpgrade = (c: Career, line: Line, minOvr: number) => c.market.some((m) => LINES[line].includes(m.pos) && m.ovr >= minOvr);

// ——— Seguimiento ———
const signedUpgrade = (c: Career, pr: MisterPromise) =>
  userClub(c).squad.find((p) => !pr.baseline?.includes(p.id) && pr.line && LINES[pr.line].includes(p.pos) && p.ovr >= (pr.minOvr ?? 0));

/** Partidos que quedan dentro del plazo (incluida la próxima jornada). */
export const remaining = (c: Career, pr: MisterPromise) => Math.max(0, pr.deadlineMd - c.md + 1);

/** Tras cada partido del usuario (con c.md = jornada recién jugada). */
export function trackPromises(c: Career, r: MatchResult, rng: Rng) {
  const me = userClub(c);
  const side = r.home === c.clubId ? 'home' : 'away';
  const gf = side === 'home' ? r.hg : r.ag, ga = side === 'home' ? r.ag : r.hg;
  const pts = gf > ga ? 3 : gf === ga ? 1 : 0;
  for (const pr of pending(c)) {
    if (pr.season !== c.season || pr.createdMd > c.md) continue;
    if (pr.kind === 'playing_time') {
      const p = me.squad.find((x) => x.id === pr.targetId);
      if (!p) { resolve(c, pr, 'broken', rng, 'se marchó del club antes de tener sus minutos'); continue; }
      const started = r.lineups[side].includes(p.id);
      if (!started && p.out) {
        // Baja justificada: ese partido no cuenta y el plazo se alarga una jornada.
        pr.deadlineMd = Math.min(totalMatchdays(c), pr.deadlineMd + 1);
      } else {
        pr.counted++;
        if (started) pr.progress++;
      }
      if (pr.progress >= pr.need) resolve(c, pr, 'kept', rng);
      else if (pr.need - pr.progress > Math.min(pr.window - pr.counted, pr.deadlineMd - c.md)) resolve(c, pr, 'broken', rng);
    } else if (pr.kind === 'points_target') {
      pr.counted++;
      pr.progress += pts;
      if (pr.progress >= pr.need) resolve(c, pr, 'kept', rng);
      else if (pr.progress + 3 * (pr.window - pr.counted) < pr.need) resolve(c, pr, 'broken', rng);
    } else if (pr.kind === 'sign_position') {
      if (signedUpgrade(c, pr)) resolve(c, pr, 'kept', rng);
      else if (c.md >= pr.deadlineMd) resolve(c, pr, 'broken', rng);
    }
  }
}

/** Al fichar: un refuerzo prometido se da por cumplido en el acto. */
export function onSigning(c: Career, rng: Rng) {
  for (const pr of pending(c)) if (pr.kind === 'sign_position' && signedUpgrade(c, pr)) resolve(c, pr, 'kept', rng);
}

/** Al vender: si era intocable, la promesa salta en el acto. */
export function onSale(c: Career, playerId: string, rng: Rng) {
  for (const pr of pending(c)) {
    if (pr.kind === 'no_sell' && pr.targetId === playerId) resolve(c, pr, 'broken', rng, 'fue vendido');
    if (pr.kind === 'playing_time' && pr.targetId === playerId) resolve(c, pr, 'broken', rng, 'fue vendido antes de tener sus minutos');
  }
}

/** Fin de temporada: lo pendiente se resuelve con lo que haya. */
export function closeSeasonPromises(c: Career, rng: Rng) {
  for (const pr of pending(c)) {
    if (pr.kind === 'no_sell') resolve(c, pr, userClub(c).squad.some((p) => p.id === pr.targetId) ? 'kept' : 'broken', rng);
    else if (pr.kind === 'sign_position') resolve(c, pr, signedUpgrade(c, pr) ? 'kept' : 'broken', rng);
    else resolve(c, pr, pr.progress >= pr.need ? 'kept' : 'broken', rng);
  }
}

// ——— Consecuencias ———
function resolve(c: Career, pr: MisterPromise, status: 'kept' | 'broken', rng: Rng, why?: string) {
  pr.status = status;
  pr.resolvedMd = c.md;
  const kept = status === 'kept';
  c.credibility = clamp(c.credibility + (kept ? KEPT_CRED : BROKEN_CRED), 0, 100);
  const me = userClub(c);
  const player = me.squad.find((p) => p.id === (pr.playerId ?? pr.targetId));
  let consequence = '';
  let voice = '';
  let subject = { id: pr.targetId, name: pr.targetName };
  // Quien recibió la promesa no lo olvida: cumplirla une; romperla, mucho más
  if (player) shiftBond(player, kept ? 10 : -15);

  switch (pr.kind) {
    case 'playing_time':
      if (kept) {
        if (player) moraleOne(player, 12);
        moraleAll(c, 2);
        consequence = `${pr.targetName} sube su moral y el vestuario toma nota: el míster cumple.`;
        voice = 'Cumplió su palabra: me dio los minutos que me prometió.';
      } else {
        moraleAll(c, -4);
        voice = 'Me dejó en el banquillo tras prometerme minutos.';
        consequence = `El vestuario lo ha visto: la palabra del míster vale menos.`;
        if (player) {
          moraleOne(player, -22);
          // Si se siente engañado y tiene ambición (o ya estaba mal), pide salir: llega una oferta por él.
          if (player.personality === 'ambicioso' || player.morale < 35) {
            const o = maybeIncomingOffer(c, rng, true, player.id, 0.85);
            consequence = `${player.name} pide el traspaso${o ? `: el ${o.fromClub} ofrece por él` : ''}. El vestuario lo ha visto.`;
          }
        }
      }
      break;
    case 'no_sell':
      if (kept) {
        if (player) moraleOne(player, 8);
        fans(c, 4);
        subject = { id: 'aficion', name: 'la afición' };
        voice = `Cumplió: ${pr.targetName} siguió con nosotros toda la temporada.`;
        consequence = 'La grada valora que la palabra del míster se respete.';
      } else {
        fans(c, -10);
        board(c, -3);
        moraleAll(c, -5);
        subject = { id: 'aficion', name: 'la afición' };
        voice = `Prometió que ${pr.targetName} no se vendería y lo vendió.`;
        consequence = 'Pancartas en la grada y un vestuario que ya no se fía.';
      }
      break;
    case 'points_target': {
      const delta = kept ? 6 : -8;
      if (pr.targetId === 'junta') board(c, delta); else fans(c, delta);
      voice = kept ? `Prometió reacción y la hubo: ${pr.progress} puntos en ${pr.counted} jornadas.` : `Prometió 4 puntos y sacó ${pr.progress}.`;
      consequence = kept ? `${pr.targetId === 'junta' ? 'La junta' : 'La afición'} respira.` : `${pr.targetId === 'junta' ? 'En el palco' : 'En la grada'} ya no se escuchan las promesas igual.`;
      break;
    }
    case 'sign_position': {
      const signed = signedUpgrade(c, pr);
      if (kept) {
        moraleAll(c, 3);
        if (player) moraleOne(player, 8);
        voice = `Pedí un refuerzo y llegó${signed ? `: ${signed.name}` : ''}.`;
        consequence = `${pr.targetName} y el vestuario ven que el míster escucha.`;
      } else {
        moraleAll(c, -5);
        board(c, -2);
        if (player) moraleOne(player, -12);
        voice = 'Nos prometió un refuerzo que nunca llegó.';
        consequence = 'El vestuario se siente engañado.';
      }
      break;
    }
  }

  remember(c, { subjectId: subject.id, subjectName: subject.name, tone: kept ? 'pos' : 'neg', text: voice, weight: kept ? 2 : 3, promiseId: pr.id });
  const facts = {
    tema: kept ? 'promesa cumplida por el entrenador' : 'promesa incumplida por el entrenador',
    club: me.name, mister: c.manager, promesa: pr.text, protagonista: pr.targetName,
    estado: (kept ? 'cumplida' : 'incumplida') as 'cumplida' | 'incumplida', motivo: why, progreso: progressLabel(pr), credibilidad: Math.round(c.credibility),
    consecuencia: consequence, memoria: memoryFacts(c),
  };
  addNews(c, newsKind(pr.kind), promiseText(facts, rng), kept ? 'pos' : 'neg', { kind: 'noticia', facts });
}

const newsKind = (k: PromiseKind) => (k === 'points_target' ? 'prensa' : k === 'no_sell' ? 'mercado' : 'vestuario');

/** Relevancia de un recuerdo hoy: su peso, menos tres cuartos de punto por cada temporada que ha pasado. */
export const memoryScore = (c: Pick<Career, 'season'>, m: Memory) => m.weight - 0.75 * (c.season - m.season);
export const MAX_MEMORIES = 24;

/** Guarda un recuerdo con su procedencia. Si no caben, sale el menos relevante (a igualdad, el más antiguo). */
export function remember(c: Career, m: Omit<Memory, 'id' | 'season' | 'md'>) {
  c.memories.unshift({ id: `m${c.season}-${c.md}-${c.memories.length}`, season: c.season, md: c.md, kind: 'promesa', clubId: c.clubId, ...m });
  while (c.memories.length > MAX_MEMORIES) {
    let worst = 0;
    c.memories.forEach((x, i) => { if (memoryScore(c, x) <= memoryScore(c, c.memories[worst])) worst = i; });
    c.memories.splice(worst, 1);
  }
}

// ——— Lectura para la interfaz y la narrativa ———
export const activePromises = (c: Career) => pending(c);
export const recentResolved = (c: Career, n = 3) => c.promises.filter((p) => p.status !== 'pending').sort((a, b) => b.season - a.season || (b.resolvedMd ?? 0) - (a.resolvedMd ?? 0)).slice(0, n);

export function progressLabel(pr: MisterPromise): string {
  switch (pr.kind) {
    case 'playing_time': return `titular ${pr.progress}/${pr.need}`;
    case 'points_target': return `${pr.progress}/${pr.need} puntos`;
    case 'no_sell': return 'intocable';
    case 'sign_position': return pr.status === 'kept' ? 'refuerzo fichado' : 'refuerzo pendiente';
  }
}

/** Cuenta atrás de una promesa activa, en palabras. */
export function countdown(c: Career, pr: MisterPromise): string {
  const left = remaining(c, pr);
  const jornadas = `${left} ${left === 1 ? 'jornada' : 'jornadas'}`;
  switch (pr.kind) {
    case 'playing_time': return `Titularidad prometida a ${pr.targetName}: ${pr.progress}/${pr.need} partidos · ${left ? `quedan ${jornadas}` : 'último partido'}`;
    case 'points_target': return `${pr.progress}/${pr.need} puntos prometidos a ${pr.targetName} · ${left ? `quedan ${jornadas}` : 'último partido'}`;
    case 'no_sell': return `${pr.targetName}, intocable hasta final de temporada (J${pr.deadlineMd})`;
    case 'sign_position': return `Refuerzo para la ${pr.line} (media ${pr.minOvr}+) prometido a ${pr.targetName} · ${left ? `quedan ${jornadas}` : 'última jornada'}`;
  }
}

/** Lo que un jugador recuerda de ti y lo que le has prometido. */
export function playerBond(c: Career, playerId: string): { promise?: MisterPromise; memory?: Memory } {
  return {
    promise: pending(c).find((p) => p.targetId === playerId || p.playerId === playerId),
    memory: c.memories.find((m) => m.subjectId === playerId),
  };
}

/** Disposición a renovar: recela si le rompiste una promesa en la última temporada; confía si se la cumpliste. */
export function stanceOf(c: Career, playerId: string): 'recela' | 'confia' | null {
  const m = c.memories.find((x) => x.subjectId === playerId && x.promiseId && x.season >= c.season - 1);
  if (m) return m.tone === 'neg' ? 'recela' : 'confia';
  // Sin promesas de por medio, manda el vínculo que se ha ido construyendo
  const p = userClub(c).squad.find((x) => x.id === playerId);
  const b = p ? bondOf(p) : 50;
  return b <= 30 ? 'recela' : b >= 70 ? 'confia' : null;
}

/** Hechos de memoria para la narrativa (IA y plantillas locales): promesas y hasta 5 recuerdos con nombre, como mucho dos por protagonista. */
export function memoryFacts(c: Career) {
  const perSubject = new Map<string, number>();
  const top = [...c.memories]
    .sort((a, b) => memoryScore(c, b) - memoryScore(c, a) || b.season - a.season || b.md - a.md)
    .filter((m) => { const n = perSubject.get(m.subjectId) ?? 0; perSubject.set(m.subjectId, n + 1); return n < 2; })
    .slice(0, 5);
  return {
    credibilidad: Math.round(c.credibility),
    promesasActivas: pending(c).map((p) => ({ compromiso: p.text, protagonista: p.targetName, progreso: progressLabel(p), quedanJornadas: remaining(c, p) })),
    promesasRecientes: recentResolved(c).map((p) => ({ compromiso: p.text, protagonista: p.targetName, estado: (p.status === 'kept' ? 'cumplida' : 'incumplida') as 'cumplida' | 'incumplida' })),
    recuerdos: top.map((m) => ({ quien: m.subjectName, recuerdo: m.text.slice(0, 180), temporada: m.season, tipo: m.kind ?? 'promesa' })),
  };
}


/** Quien se siente engañado y está a disgusto no renueva. */
export function renewBlocker(c: Career, p: Player): string | null {
  return stanceOf(c, p.id) === 'recela' && p.morale < 50 ? `${p.name} no se fía de tu palabra y no quiere renovar` : null;
}
