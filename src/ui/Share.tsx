// Compartir el resumen de una temporada o de una carrera: texto compacto para enviar a los amigos.
import { useState } from 'react';
import type { Career, SeasonSummary } from '../game/types';
import { DIVISION_NAME } from '../game/data';
import { lcFirst, objectiveLabel, userClub } from '../game/league';
import { bestFinish, careerLength, seasonsText } from '../game/progression';
import { dailyOutcome, scenarioOf } from '../game/daily';
import { Icon, seasonLabel } from './kit';

/** Balance de «La palabra del míster» (de una temporada o de toda la carrera). */
export function palabraBalance(c: Career, season?: number) {
  const list = c.promises.filter((p) => season === undefined || p.season === season);
  return { kept: list.filter((p) => p.status === 'kept').length, broken: list.filter((p) => p.status === 'broken').length, list };
}

/** «1 cumplida», «2 cumplidas». */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const palabraLine = (kept: number, broken: number, cred: number) => `La palabra del míster: ${plural(kept, 'cumplida', 'cumplidas')}, ${plural(broken, 'rota', 'rotas')} · credibilidad ${Math.round(cred)}/100`;

const header = (c: Career) => (c.daily ? `MÍSTER · Reto del día ${c.dailyDate ?? new Date().toISOString().slice(0, 10)}` : 'MÍSTER');

/** Línea del reto del día para compartir: escenario, resultado y si fue el primer intento (el que vale para comparar). */
export function dailyLine(c: Career): string {
  const sc = scenarioOf(c), out = dailyOutcome(c);
  if (!sc || !out?.done) return '';
  return `${sc.title}: ${out.success ? '✔ superado' : '✘ no superado'} (${out.detail})${c.dailyAttempt && c.dailyAttempt > 1 ? ` · intento ${c.dailyAttempt}, no cuenta` : ' · primer intento'}`;
}

/** Cartel del resultado del reto del día (fin de temporada y fin de carrera). */
export function DailyResult({ career }: { career: Career }) {
  const sc = scenarioOf(career), out = dailyOutcome(career);
  if (!sc || !out?.done) return null;
  return (
    <p className={`daily-result ${out.success ? 'ok' : 'ko'}`} role="status">
      <b>Reto del día · {sc.title}</b>
      <span>{out.success ? 'Superado' : 'No superado'} · {out.detail}</span>
      <span className="muted small">{career.dailyAttempt && career.dailyAttempt > 1 ? `Intento ${career.dailyAttempt} de hoy: no cuenta para comparar` : 'Primer intento: es el que cuenta'}</span>
    </p>
  );
}

export function seasonShareText(c: Career, s: SeasonSummary): string {
  const me = userClub(c);
  const pb = palabraBalance(c, s.season);
  return [
    `${header(c)} · Temporada ${seasonLabel(s.year)}`,
    dailyLine(c),
    `${me.name}: ${s.position}º en ${DIVISION_NAME[s.division ?? 1]} (objetivo ${lcFirst(objectiveLabel(s.target, s.division ?? 1))} ${s.met ? '✔' : '✘'})`,
    ...(s.cupRuns ?? []).map((run) => `${run.name}: ${run.reached}`),
    `${s.w}V ${s.d}E ${s.l}D · ${s.points} pts · goles ${s.gf}-${s.ga}`,
    [s.topScorer && `Pichichi: ${s.topScorer.name} (${s.topScorer.goals})`, s.bestPlayer && `MVP: ${s.bestPlayer.name} (${s.bestPlayer.avg.toFixed(2)})`].filter(Boolean).join(' · '),
    palabraLine(pb.kept, pb.broken, c.credibility),
  ].filter(Boolean).join('\n');
}

export function careerShareText(c: Career): string {
  const me = userClub(c);
  const pb = palabraBalance(c);
  const best = bestFinish(c);
  const { seasons, partialMd } = careerLength(c);
  const clubs = [...new Set([...c.history.map((h) => h.club), me.name].filter(Boolean))];
  return [
    c.retired ? `${header(c)} · ${c.manager} se retira` : `${header(c)} · Fin de la era ${c.manager} en ${me.name}`,
    dailyLine(c),
    [seasonsText(seasons, partialMd), `${c.stats.wins}V ${c.stats.draws}E ${c.stats.losses}D`, `${c.stats.titles} ${c.stats.titles === 1 ? 'título' : 'títulos'}`, best && `mejor puesto ${best.position}º en ${DIVISION_NAME[best.division]}`].filter(Boolean).join(' · '),
    clubs.length > 1 ? `Banquillos: ${clubs.join(', ')}` : '',
    c.retired ? '' : c.firedReason ?? '',
    palabraLine(pb.kept, pb.broken, c.credibility),
  ].filter(Boolean).join('\n');
}

/** Comparte con el menú nativo si existe (móvil) o copia al portapapeles; si nada funciona, enseña el texto. */
export function ShareButton({ text, label = 'Compartir resumen' }: { text: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // el jugador cerró el menú de compartir
      setState('manual');
    }
  };
  return (
    <div className="share">
      <pre className="share-card" aria-label="Resumen para compartir">{text}</pre>
      <button type="button" className="btn btn-ghost" onClick={share}><Icon name="news" size={15} /> {state === 'copied' ? '¡Copiado!' : label}</button>
      {state === 'manual' && <p className="small muted" role="status">Tu navegador no deja copiar automáticamente: selecciona el texto de la tarjeta y cópialo.</p>}
      {state === 'copied' && <span className="sr-only" role="status">Resumen copiado al portapapeles</span>}
    </div>
  );
}
