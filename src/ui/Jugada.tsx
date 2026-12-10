// «La última jugada»: la pizarra del míster convertida en juego. La lógica vive en game/jugada.ts; aquí solo se pinta,
// se anima y se cronometra. `JugadaBoard` es la pizarra de una jugada y la usan tanto el minijuego como las ocasiones
// clave de los partidos jugados en la pizarra.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Career, Meta } from '../game/types';
import {
  GRADE_AT, GRADE_LABEL, H, JUGADAS_POR_PARTIDO, KIND_LABEL, MOD_LABEL, SESSION_REWARD, W, applySession, canShoot, dailySeed,
  gradeOf, legalActions, multiplier, namesFor, newPartido, nextJugada, play, preview, recordJugada, sessionDone, sessionSeed,
  type Action, type Beat, type Cell, type Jugada as Board, type Mode, type Partido,
} from '../game/jugada';
import { dailyDate } from '../game/daily';
import { club, nextFixture, userClub } from '../game/league';
import { reducedMotion } from './prefs';
import { Icon } from './kit';
import type { Notify } from '../App';

const pct = (v: number, of: number) => `${((v + 0.5) / of) * 100}%`;
const at = (c: Cell): CSSProperties => ({ left: pct(c.x, W), top: pct(c.y, H) });
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const sameAction = (a: Action | null, b: Action) => !!a && JSON.stringify(a) === JSON.stringify(b);
export const fmt = (n: number) => n.toLocaleString('es-ES');
const lc1 = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const good = (b: Beat) => b.ok || b.tags.includes('gol') || b.tags.includes('superada');
const MODE_LABEL: Record<Mode, string> = { sesion: 'Sesión táctica', diario: 'Reto del día', libre: 'Partido libre' };
const minuteText = (m: number) => `${m}${m === 90 ? '+' : ''}'`;

// ——— La pizarra de una jugada ———
export interface BoardResult { stamp: string; win: boolean; title: string; body: ReactNode; button: string }
type Phase = 'intro' | 'play' | 'anim' | 'result';

export function JugadaBoard({ start, relaxed, title, subtitle, score, total, intro, result, onEnd, overlay, shotWord }: {
  start: Board;
  relaxed: boolean;
  title: string;
  subtitle: string;
  score?: { left: string; right: string; gf: number; ga: number };
  total?: number;
  /** Tarjeta antes de empezar: antetítulo y lo que haga falta contar. */
  intro: { kicker: string; extra?: ReactNode };
  /** Tarjeta al terminar la jugada. */
  result: (j: Board) => BoardResult;
  onEnd: (j: Board) => void;
  overlay?: ReactNode;
  /** Cómo se llama el tiro que bate al portero (en un partido no es gol hasta que se ve el remate). */
  shotWord?: string;
}) {
  const [j, setJ] = useState<Board>(start);
  const [phase, setPhase] = useState<Phase>('intro');
  const [sel, setSel] = useState<Action | null>(null);
  const [beat, setBeat] = useState<Beat | null>(null);
  const [flash, setFlash] = useState(0);              // cambia en cada acción: reinicia la animación del texto flotante
  const [left, setLeft] = useState(start.clock);
  const [paused, setPaused] = useState(false);
  const live = useRef({ j, left, phase });
  live.current = { j, left, phase };
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const doAct = useCallback((a: Action) => {
    const { j: j0, left: l, phase: ph } = live.current;
    if (ph !== 'play') return;
    const { j: next, beat: b } = play(j0, a, relaxed ? 0 : l);
    setSel(null); setBeat(b); setFlash((n) => n + 1); setJ(next); setPhase('anim');
    timers.current.push(window.setTimeout(() => {
      if (next.status !== 'jugando') setPhase('result');
      else { setLeft(next.clock); setPhase('play'); }
    }, reducedMotion() ? 80 : next.status !== 'jugando' ? 900 : 480));
  }, [relaxed]);

  // Reloj de posesión: si se acaba, el equipo duda (aguanta el balón y se rompe la cadena)
  useEffect(() => {
    if (phase !== 'play' || paused || relaxed) return;
    const t0 = performance.now(), from = live.current.left;
    const id = window.setInterval(() => {
      const l = Math.max(0, from - (performance.now() - t0) / 1000);
      setLeft(l);
      if (l <= 0) { window.clearInterval(id); doAct({ type: 'aguantar', timeout: true }); }
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, paused, relaxed, j.touches, doAct]);

  // Si la pestaña se oculta, pausa (y la pizarra se tapa: pausar no sirve para pensar)
  useEffect(() => {
    const onHide = () => { if (document.hidden && live.current.phase === 'play') setPaused(true); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  const legal = phase === 'play' ? legalActions(j) : [];
  const find = (pred: (a: Action) => boolean) => legal.find(pred);
  const carrier = j.mates.find((m) => m.id === j.ball)!;
  const selPreview = sel ? preview(j, sel) : null;
  const choose = (a: Action) => (sameAction(sel, a) ? doAct(a) : setSel(a));
  const label = (a: Action, what: string) => { const b = preview(j, a); return `${what}: ${good(b) ? b.text : `peligro, ${lc1(b.text)}`}`; };
  const danger = j.status === 'jugando' ? j.rivals.filter((r) => !same(r, r.to)).map((r) => r.to) : [];
  const ball = ballCell(j, beat);
  const timePct = relaxed ? 100 : Math.max(0, Math.min(100, (left / j.clock) * 100));
  const res = phase === 'result' ? result(j) : null;

  return (
    <div className={`jg-board ${phase === 'anim' ? 'is-anim' : ''}`}>
      <header className="jg-head">
        <span className="jg-minute" aria-label={`Minuto ${j.minute}`}>{minuteText(j.minute)}</span>
        <div className="jg-title">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {score && (
          <div className="jg-score" aria-label={`Marcador ${score.gf} a ${score.ga}`}>
            <span>{score.left}</span><b>{score.gf}–{score.ga}</b><span>{score.right}</span>
          </div>
        )}
      </header>

      <div className="jg-hud">
        <div className="jg-touches" aria-label={`Quedan ${j.touches} toques de ${j.maxTouches}`}>
          {Array.from({ length: j.maxTouches }, (_, i) => <i key={i} className={i < j.touches ? 'on' : ''} />)}
          <span>toques</span>
        </div>
        <div className="jg-chain" aria-label={`Cadena de ${j.chain}, multiplicador por ${multiplier(j.chain)}`}>
          <b>×{multiplier(j.chain).toFixed(2).replace(/\.?0+$/, '')}</b><span>en juego {fmt(j.pending)}</span>
        </div>
        {total !== undefined && <div className="jg-total"><span>Puntos</span><b>{fmt(total)}</b></div>}
        {j.mod && <span className="jg-mod" title={MOD_LABEL[j.mod].desc}>{MOD_LABEL[j.mod].name}</span>}
      </div>
      <div className={`jg-clock ${timePct < 30 ? 'is-low' : ''}`} aria-hidden="true"><i style={{ transform: `scaleX(${timePct / 100})` }} /></div>

      <div className={`jg-field ${j.goalRow >= 0 ? 'no-goal' : ''}`}>
        {j.goalRow < 0 && <div className="jg-goal" aria-hidden={!canShoot(j)}>
          {[2, 3, 4].map((x) => {
            const a = find((b) => b.type === 'tiro' && b.x === x);
            return (
              <button key={x} type="button" className={`jg-post ${a ? 'is-on' : ''} ${sameAction(sel, { type: 'tiro', x }) ? 'is-sel' : ''}`} style={{ left: pct(x, W) }}
                disabled={!a} onClick={() => a && choose(a)} aria-label={a ? label(a, `Tiro al ${x === 2 ? 'palo izquierdo' : x === 4 ? 'palo derecho' : 'centro'}`) : undefined} tabIndex={a ? 0 : -1} />
            );
          })}
        </div>}
        <div className={`jg-pitch ${j.goalRow >= 0 ? 'is-salida' : ''}`} role="group" aria-label={`Pizarra: ${KIND_LABEL[j.kind].name}, minuto ${j.minute}`}>
          <PitchLines salida={j.goalRow >= 0} goalRow={j.goalRow} />
          {danger.map((c, i) => <i key={`d${i}`} className="jg-danger" style={{ ...at(c), width: `${100 / W}%`, height: `${100 / H}%` }} aria-hidden="true" />)}
          <svg className="jg-arrows" viewBox={`0 0 ${W * 10} ${H * 10}`} preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <marker id="jg-red" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#F2836B" /></marker>
              <marker id="jg-chalk" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#EDE9DC" /></marker>
              <marker id="jg-gold" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#F2C230" /></marker>
            </defs>
            {j.status === 'jugando' && j.rivals.filter((r) => !same(r, r.to)).map((r) => <Arrow key={r.id} from={r} to={r.to} cls="jg-ar-red" marker="jg-red" />)}
            {j.status === 'jugando' && j.mates.filter((m) => m.run).map((m) => <Arrow key={m.id} from={m} to={m.run!} cls="jg-ar-run" marker="jg-chalk" />)}
            {sel && selPreview && <Arrow from={carrier} to={selPreview.path.at(-1) ?? carrier} cls={`jg-ar-sel ${good(selPreview) ? '' : 'is-bad'}`} marker="jg-gold" />}
          </svg>

          {phase === 'play' && !carrier.noDribble && legal.filter((a): a is Extract<Action, { type: 'conducir' }> => a.type === 'conducir').map((a) => (
            <button key={`c${a.x}${a.y}`} type="button" className={`jg-dot ${sameAction(sel, a) ? 'is-sel' : ''}`} style={at(a)} onClick={() => choose(a)} aria-label={label(a, 'Conducir aquí')} />
          ))}
          {j.mates.filter((m) => m.run).map((m) => {
            const a = find((b) => b.type === 'hueco' && b.to === m.id);
            return a && <button key={`h${m.id}`} type="button" className={`jg-hole ${sameAction(sel, a) ? 'is-sel' : ''}`} style={at(m.run!)} onClick={() => choose(a)} aria-label={label(a, `Pase al hueco para ${m.name}`)} />;
          })}

          {j.rivals.map((r) => (
            <span key={r.id} className={`jg-rival ${r.role === 'portero' ? 'is-gk' : ''} ${beat?.by === r.name && !beat.ok ? 'is-hit' : ''}`} style={at(r)} aria-label={`Rival ${r.name}`}>
              <i aria-hidden="true">×</i><small>{r.name}</small>
            </span>
          ))}
          {j.mates.map((m) => {
            const a = find((b) => b.type === 'pase' && b.to === m.id);
            const has = m.id === j.ball;
            return (
              <button key={m.id} type="button" className={`jg-mate ${has ? 'has-ball' : ''} ${a ? 'is-target' : ''} ${a && sameAction(sel, a) ? 'is-sel' : ''}`} style={at(m)}
                disabled={!a} tabIndex={a ? 0 : -1} onClick={() => a && choose(a)} aria-label={a ? label(a, `Pase a ${m.name}`) : `${m.name}${has ? ', con el balón' : ''}`}>
                <b>{m.num || ''}</b><small>{m.name}</small>
              </button>
            );
          })}
          <span className={`jg-ball ${j.status === 'gol' ? 'is-goal' : ''}`} style={at(ball)} aria-hidden="true" />
          {beat && <span key={flash} className={`jg-float ${good(beat) ? '' : 'is-bad'}`} style={at(ball)} aria-hidden="true">{shotWord && beat.tags.includes('gol') ? shotWord : beat.text}{beat.points > 0 && <b> +{fmt(beat.points)}</b>}</span>}

          {phase === 'intro' && (
            <div className="jg-overlay">
              <div className="jg-card" role="dialog" aria-labelledby="jg-intro">
                <span className="jg-card-min">{intro.kicker}</span>
                <h3 id="jg-intro">{KIND_LABEL[j.kind].name}</h3>
                <p>{KIND_LABEL[j.kind].goal}</p>
                {intro.extra}
                {j.mod && <p className="jg-card-mod"><b>{MOD_LABEL[j.mod].name}:</b> {MOD_LABEL[j.mod].desc}</p>}
                <p className="small">{j.maxTouches} toques · {relaxed ? 'sin reloj' : `${j.clock} s por decisión`}</p>
                <button className="btn btn-play" onClick={() => { setLeft(j.clock); setPhase('play'); }} autoFocus>¡A jugar!</button>
              </div>
            </div>
          )}
          {res && (
            <div className="jg-overlay">
              <div className={`jg-card ${res.win ? 'is-win' : 'is-lose'}`} role="dialog" aria-labelledby="jg-res">
                <span className="jg-stamp">{res.stamp}</span>
                <h3 id="jg-res">{res.title}</h3>
                <p>{res.body}</p>
                <button className="btn btn-play" onClick={() => onEnd(j)} autoFocus>{res.button}</button>
              </div>
            </div>
          )}
          {paused && phase === 'play' && (
            <div className="jg-overlay is-solid">
              <div className="jg-card" role="dialog" aria-labelledby="jg-pause">
                <h3 id="jg-pause">Pausa</h3>
                <p>La pizarra se tapa mientras tanto.</p>
                <button className="btn btn-play" onClick={() => setPaused(false)} autoFocus>Seguir</button>
              </div>
            </div>
          )}
          {overlay}
        </div>
      </div>

      <div className="jg-actions">
        <p className={`jg-verdict ${selPreview && !good(selPreview) ? 'is-bad' : ''}`} aria-live="polite">
          {phase === 'play' ? (selPreview ? <>{good(selPreview) ? selPreview.text : `Ojo: ${lc1(selPreview.text)}`}{selPreview.points > 0 && <b> · +{fmt(selPreview.points)}</b>}</> : 'Toca un compañero, una casilla o la portería') : shotWord && beat?.tags.includes('gol') ? shotWord : beat?.text ?? ''}
        </p>
        <div className="jg-buttons">
          <button className="btn btn-ghost btn-sm" disabled={phase !== 'play'} onClick={() => doAct({ type: 'aguantar' })} title="El balón no se mueve; los demás, sí">Aguantar</button>
          {!relaxed && <button className="btn btn-ghost btn-sm" disabled={phase !== 'play'} onClick={() => setPaused(true)}>Pausa</button>}
          <button className="btn btn-play btn-sm" disabled={phase !== 'play' || !sel} onClick={() => sel && doAct(sel)}>Jugar</button>
        </div>
      </div>
    </div>
  );
}

// ——— El minijuego: menú, partido de seis jugadas y final ———
export function Jugada({ career, meta, setMeta, update, notify }: {
  career: Career; meta: Meta; setMeta: (fn: (m: Meta) => Meta) => void; update: (fn: (c: Career) => Career) => void; notify: Notify;
}) {
  const [partido, setPartido] = useState<Partido | null>(null);
  const [relaxed, setRelaxed] = useState(false);       // sin reloj (accesibilidad): no cuenta para récords
  const [ending, setEnding] = useState<{ record: boolean; reward?: string } | null>(null);

  const fixture = nextFixture(career);
  const rival = fixture ? club(career, fixture.home === career.clubId ? fixture.away : fixture.home) : undefined;
  const today = dailyDate();
  const record = meta.jugada?.best ?? 0;
  const todayBest = meta.jugada?.daily?.[today];
  const canTrain = career.phase === 'season' && !!fixture;

  const start = (mode: Mode) => {
    const seed = mode === 'sesion' ? sessionSeed(career) : mode === 'diario' ? dailySeed(today) : (Math.random() * 2 ** 31) >>> 0;
    setPartido(newPartido(mode, seed, namesFor(career)));
    setEnding(null);
  };

  const finish = (p: Partido) => {
    const counts = !relaxed;
    const isRecord = counts && p.score > record;
    setMeta((m) => {
      const prev = m.jugada ?? { best: 0, plays: 0 };
      const daily = p.mode === 'diario' && counts ? Object.fromEntries(Object.entries({ ...prev.daily, [today]: Math.max(prev.daily?.[today] ?? 0, p.score) }).slice(-30)) : prev.daily;
      return { ...m, jugada: { best: counts ? Math.max(prev.best, p.score) : prev.best, plays: prev.plays + 1, daily } };
    });
    let reward: string | undefined;
    if (p.mode === 'sesion' && canTrain) {
      if (sessionDone(career)) reward = 'Ya entrenaste esta jornada: esta sesión no da premio.';
      else { update((c) => applySession(c, p.score)); reward = SESSION_REWARD[gradeOf(p.score)]; notify(`${GRADE_LABEL[gradeOf(p.score)]}: ${reward}`, gradeOf(p.score) === 'nada' ? 'neu' : 'pos'); }
    }
    setEnding({ record: isRecord, reward });
  };

  // ——— Menú ———
  if (!partido) {
    const last = career.jugada;
    return (
      <div className="page jg-menu">
        <header className="jg-hero">
          <span className="kicker">La pizarra del míster</span>
          <h2>La última jugada</h2>
          <p>Seis situaciones de un partido, del minuto 15 al 90+. Lee la pizarra, encadena aciertos y resuélvelas antes de que se acabe el reloj de posesión.</p>
        </header>
        <div className="jg-modes">
          <article className="jg-mode">
            <h3>{MODE_LABEL.sesion}</h3>
            <p>{rival ? <>Prepara el partido ante el <b>{rival.name}</b> con tus jugadores.</> : 'Sin partido a la vista: vuelve cuando haya jornada.'}</p>
            <ul className="jg-rewards">
              <li><b>Oro</b> ({fmt(GRADE_AT.oro)}): rival −1 y tu once en mejor forma</li>
              <li><b>Plata</b> ({fmt(GRADE_AT.plata)}): tu once en mejor forma</li>
              <li><b>Bronce</b> ({fmt(GRADE_AT.bronce)}): un poco de forma</li>
            </ul>
            <p className="small muted">{sessionDone(career) && last ? `Hecha esta jornada: ${GRADE_LABEL[last.grade as keyof typeof GRADE_LABEL] ?? last.grade} (${fmt(last.score)}). Puedes repetirla, sin premio.` : 'Solo la primera de cada jornada da premio. Para el próximo partido.'}</p>
            <button className="btn btn-play" disabled={!canTrain} onClick={() => start('sesion')}><Icon name="tactics" size={16} /> Empezar sesión</button>
          </article>
          <article className="jg-mode">
            <h3>{MODE_LABEL.diario}</h3>
            <p>La misma pizarra para todo el mundo hoy ({today}). Sin premio en la carrera: solo la gloria.</p>
            <p className="jg-best"><span>Tu mejor hoy</span><b>{todayBest !== undefined ? fmt(todayBest) : '—'}</b></p>
            <button className="btn btn-primary" onClick={() => start('diario')}>Jugar el reto</button>
          </article>
          <article className="jg-mode">
            <h3>{MODE_LABEL.libre}</h3>
            <p>Pizarras nuevas cada vez. Para practicar y batir tu récord.</p>
            <p className="jg-best"><span>Récord</span><b>{record ? fmt(record) : '—'}</b></p>
            <button className="btn btn-ghost" onClick={() => start('libre')}>Partido libre</button>
          </article>
        </div>
        <section className="jg-howto panel" aria-labelledby="jg-how">
          <h3 id="jg-how" className="label">Cómo se juega</h3>
          <HowTo />
          <label className="jg-relax"><input type="checkbox" checked={relaxed} onChange={(e) => setRelaxed(e.target.checked)} /> Jugar sin reloj (no cuenta para récords)</label>
        </section>
        <p className="small muted">También puedes jugar las ocasiones clave de tus partidos en la pizarra: elige «Jugar las ocasiones» en la previa del partido.</p>
      </div>
    );
  }

  const j = partido.jugada;
  const me = userClub(career);
  const last = j.index >= JUGADAS_POR_PARTIDO - 1;
  return (
    <div className="page jg-game">
      <JugadaBoard key={`${partido.seed}:${j.index}`} start={j} relaxed={relaxed}
        title={KIND_LABEL[j.kind].name} subtitle={KIND_LABEL[j.kind].goal}
        score={{ left: me.short, right: rival?.short ?? 'Rival', gf: partido.gf, ga: partido.ga }} total={partido.score}
        intro={{ kicker: `Minuto ${minuteText(j.minute)} · ${j.index + 1}/${JUGADAS_POR_PARTIDO}` }}
        result={(end) => ({
          stamp: end.status === 'gol' ? '¡Gol!' : end.status === 'superada' ? 'Superada' : end.status === 'parada' ? 'Fallo' : end.status === 'agotada' ? 'Sin tiempo' : '¡Robo!',
          win: !!end.result?.points,
          title: end.result?.text ?? '',
          body: end.result?.points ? <>+{fmt(end.result.points)} puntos{end.kind === 'ultima' ? ' (dobles)' : ''}</> : end.kind === 'salida' && end.status === 'perdida' ? 'Pérdida en tu campo: gol en contra.' : 'Los puntos en juego se pierden.',
          button: last ? 'Final del partido' : `Siguiente: minuto ${minuteText(end.minute + 15)}`,
        })}
        onEnd={(end) => {
          const p = recordJugada(partido, end);
          if (p.done) { setPartido(p); finish(p); } else setPartido(nextJugada(p));
        }}
        overlay={ending && partido.done ? <Final p={partido} record={ending.record} reward={ending.reward} relaxed={relaxed} onAgain={() => start(partido.mode)} onMenu={() => setPartido(null)} /> : undefined}
      />
      <p className="small muted jg-foot">{MODE_LABEL[partido.mode]}{relaxed ? ' · sin reloj' : ''} · récord {fmt(record)} · <button className="link" onClick={() => setPartido(null)}>Salir</button></p>
    </div>
  );
}

/** Cómo se juega, con la leyenda de la pizarra (también en las ocasiones de los partidos). */
export function HowTo() {
  return (
    <ul className="jg-howto-list">
      <li><Legend kind="rival" /><span><b>Flecha roja:</b> la casilla a la que irá ese rival. Si el balón acaba ahí, lo pierdes.</span></li>
      <li><Legend kind="run" /><span><b>Tiza discontinua:</b> el desmarque de un compañero. Pásale al hueco: vale el triple.</span></li>
      <li><Legend kind="tap" /><span><b>Toca</b> un compañero (pase), una casilla junto al balón (conducir) o la portería (tiro). Vuelve a tocar para ejecutar.</span></li>
      <li><Legend kind="chain" /><span><b>Encadena:</b> cada acierto sube el multiplicador. Paredes, cambios de orientación y regates suman más. Los puntos solo se cobran si la jugada acaba bien.</span></li>
    </ul>
  );
}

/** Dónde se dibuja el balón: en el pie del que lo tiene, en la red, o en el rival que lo ha robado o parado. */
function ballCell(j: Board, beat: Beat | null): Cell {
  if (j.status === 'gol' && beat?.action.type === 'tiro') return { x: beat.action.x, y: -0.75 };
  if ((j.status === 'perdida' || j.status === 'parada') && beat?.by) { const r = j.rivals.find((x) => x.name === beat.by); if (r) return r; }
  return j.mates.find((m) => m.id === j.ball)!;
}

function Arrow({ from, to, cls, marker }: { from: Cell; to: Cell; cls: string; marker: string }) {
  const x1 = from.x * 10 + 5, y1 = from.y * 10 + 5, x2 = to.x * 10 + 5, y2 = Math.max(0.5, to.y * 10 + 5);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const k = Math.max(0, (len - 4) / len); // la punta se queda en el borde de la ficha
  return <line className={cls} x1={x1} y1={y1} x2={x1 + (x2 - x1) * k} y2={y1 + (y2 - y1) * k} markerEnd={`url(#${marker})`} />;
}

function PitchLines({ salida, goalRow }: { salida: boolean; goalRow: number }) {
  return (
    <div className="jg-lines" aria-hidden="true">
      {!salida && <><i className="jg-box" /><i className="jg-small" /><i className="jg-spot" /></>}
      {salida && <><i className="jg-mid" style={{ top: `${((goalRow + 0.5) / H) * 100}%` }} /><span className="jg-mid-label" style={{ top: `${((goalRow + 0.5) / H) * 100}%` }}>Supera la presión</span><i className="jg-own-box" /></>}
    </div>
  );
}

function Legend({ kind }: { kind: 'rival' | 'run' | 'tap' | 'chain' }) {
  return (
    <svg className="jg-legend" viewBox="0 0 44 24" aria-hidden="true">
      {kind === 'rival' && <><text x="4" y="17" fill="#F2836B" fontSize="16" fontWeight="700">×</text><line x1="16" y1="12" x2="36" y2="12" stroke="#F2836B" strokeWidth="2.5" /><path d="M34 6 42 12 34 18z" fill="#F2836B" /></>}
      {kind === 'run' && <><circle cx="8" cy="12" r="6" fill="#EDE9DC" /><line x1="16" y1="12" x2="36" y2="12" stroke="#EDE9DC" strokeWidth="2" strokeDasharray="3 3" /><circle cx="39" cy="12" r="4" fill="none" stroke="#EDE9DC" strokeDasharray="2 2" /></>}
      {kind === 'tap' && <><circle cx="14" cy="12" r="7" fill="#EDE9DC" /><circle cx="14" cy="12" r="10" fill="none" stroke="#F2C230" strokeWidth="2" /><path d="M28 7 36 12 28 17" fill="none" stroke="#F2C230" strokeWidth="2" /></>}
      {kind === 'chain' && <text x="2" y="18" fill="#F2C230" fontSize="15" fontWeight="800" fontFamily="sans-serif">×2,5</text>}
    </svg>
  );
}

function Final({ p, record, reward, relaxed, onAgain, onMenu }: { p: Partido; record: boolean; reward?: string; relaxed: boolean; onAgain: () => void; onMenu: () => void }) {
  const grade = gradeOf(p.score);
  return (
    <div className="jg-overlay is-solid">
      <div className="jg-card jg-final" role="dialog" aria-labelledby="jg-final">
        <span className="jg-card-min">Final del partido · {MODE_LABEL[p.mode]}</span>
        <h3 id="jg-final">{p.gf}–{p.ga} · {fmt(p.score)} puntos</h3>
        <span className={`jg-medal is-${grade}`}>{GRADE_LABEL[grade]}</span>
        {record && <p className="jg-record">¡Nuevo récord personal!</p>}
        {relaxed && <p className="small">Sin reloj: no cuenta para récords.</p>}
        <ol className="jg-log">
          {p.outcomes.map((o) => (
            <li key={o.minute} className={o.points ? 'is-win' : 'is-lose'}>
              <span>{minuteText(o.minute)}</span><span>{KIND_LABEL[o.kind].name}</span><b>{o.points ? `+${fmt(o.points)}` : o.text}</b>
            </li>
          ))}
        </ol>
        {reward && <p className="jg-reward">{reward}</p>}
        <div className="jg-final-actions">
          <button className="btn btn-play" onClick={onAgain} autoFocus>Otra vez</button>
          <button className="btn btn-ghost" onClick={onMenu}>Volver</button>
        </div>
      </div>
    </div>
  );
}
