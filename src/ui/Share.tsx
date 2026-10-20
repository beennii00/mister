// Compartir el resumen de una temporada o de una carrera: texto compacto para enviar a los amigos.
import { useState } from 'react';
import type { Career, SeasonSummary } from '../game/types';
import { DIVISION_NAME } from '../game/data';
import { objectiveLabel, userClub } from '../game/league';
import { Icon, seasonLabel } from './kit';

/** Balance de «La palabra del míster» (de una temporada o de toda la carrera). */
export function palabraBalance(c: Career, season?: number) {
  const list = c.promises.filter((p) => season === undefined || p.season === season);
  return { kept: list.filter((p) => p.status === 'kept').length, broken: list.filter((p) => p.status === 'broken').length, list };
}

/** «1 cumplida», «2 cumplidas». */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const palabraLine = (kept: number, broken: number, cred: number) => `La palabra del míster: ${plural(kept, 'cumplida', 'cumplidas')}, ${plural(broken, 'rota', 'rotas')} · credibilidad ${Math.round(cred)}/100`;

const header = (c: Career) => (c.daily ? `MÍSTER · Reto del día ${new Date().toLocaleDateString('es-ES')}` : 'MÍSTER');

export function seasonShareText(c: Career, s: SeasonSummary): string {
  const me = userClub(c);
  const pb = palabraBalance(c, s.season);
  return [
    `${header(c)} · Temporada ${seasonLabel(s.year)}`,
    `${me.name}: ${s.position}º en ${DIVISION_NAME[s.division ?? 1]} (objetivo ${objectiveLabel(s.target, s.division ?? 1).toLowerCase()} ${s.met ? '✔' : '✘'})`,
    ...(s.cupRuns ?? []).map((run) => `${run.name}: ${run.reached}`),
    `${s.w}V ${s.d}E ${s.l}D · ${s.points} pts · goles ${s.gf}-${s.ga}`,
    [s.topScorer && `Pichichi: ${s.topScorer.name} (${s.topScorer.goals})`, s.bestPlayer && `MVP: ${s.bestPlayer.name} (${s.bestPlayer.avg.toFixed(2)})`].filter(Boolean).join(' · '),
    palabraLine(pb.kept, pb.broken, c.credibility),
  ].filter(Boolean).join('\n');
}

export function careerShareText(c: Career): string {
  const me = userClub(c);
  const pb = palabraBalance(c);
  const best = Math.min(...c.history.map((h) => h.position), 99);
  return [
    `${header(c)} · Fin de la era ${c.manager} en ${me.name}`,
    `${c.season} ${c.season === 1 ? 'temporada' : 'temporadas'} · ${c.stats.wins}V ${c.stats.draws}E ${c.stats.losses}D · ${c.stats.titles} ${c.stats.titles === 1 ? 'título' : 'títulos'}${best < 99 ? ` · mejor puesto ${best}º` : ''}`,
    c.firedReason ?? '',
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
