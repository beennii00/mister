// «La última jugada»: la pizarra del míster convertida en juego. La lógica vive en game/jugada.ts; aquí solo se pinta,
// se anima y se cronometra.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Career, Meta } from '../game/types';
import {
  GRADE_AT, GRADE_LABEL, H, JUGADAS_POR_PARTIDO, KIND_LABEL, MOD_LABEL, SESSION_REWARD, W, act, applySession, canShoot, dailySeed,
  gradeOf, legalActions, multiplier, namesFor, newPartido, nextJugada, preview, sessionDone, sessionSeed,
  type Action, type Beat, type Cell, type Jugada as Board, type Mode, type Partido,
} from '../game/jugada';
import { dailyDate } from '../game/daily';
import { club, nextFixture, userClub } from '../game/league';
import { reducedMotion } from './prefs';
import { Icon } from './kit';
import type { Notify } from '../App';

type Phase = 'menu' | 'intro' | 'play' | 'anim' | 'result' | 'final';
const pct = (v: number, of: number) => `${((v + 0.5) / of) * 100}%`;
const at = (c: Cell): CSSProperties => ({ left: pct(c.x, W), top: pct(c.y, H) });
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const sameAction = (a: Action | null, b: Action) => !!a && JSON.stringify(a) === JSON.stringify(b);
const fmt = (n: number) => n.toLocaleString('es-ES');
const lc1 = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const MODE_LABEL: Record<Mode, string> = { sesion: 'Sesión táctica', diario: 'Reto del día', libre: 'Partido libre' };

export function Jugada({ career, meta, setMeta, update, notify }: {
  career: Career; meta: Meta; setMeta: (fn: (m: Meta) => Meta) => void; update: (fn: (c: Career) => Career) => void; notify: Notify;
}) {
  const [partido, setPartido] = useState<Partido | null>(null);
  const [phase, setPhase] = useState<Phase>('menu');
  const [sel, setSel] = useState<Action | null>(null);
  const [beat, setBeat] = useState<Beat | null>(null);
  const [flash, setFlash] = useState(0);              // cambia en cada acción: reinicia la animación del texto flotante
  const [left, setLeft] = useState(0);
  const [paused, setPaused] = useState(false);
  const [relaxed, setRelaxed] = useState(false);       // sin reloj (accesibilidad): no cuenta para récords
  const [ending, setEnding] = useState<{ record: boolean; reward?: string } | null>(null);
  const live = useRef({ partido, left, phase });
  live.current = { partido, left, phase };
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  const fixture = nextFixture(career);
  const rival = fixture ? club(career, fixture.home === career.clubId ? fixture.away : fixture.home) : undefined;
  const today = dailyDate();
  const record = meta.jugada?.best ?? 0;
  const todayBest = meta.jugada?.daily?.[today];
  const canTrain = career.phase === 'season' && !!fixture;

  const start = (mode: Mode) => {
    const seed = mode === 'sesion' ? sessionSeed(career) : mode === 'diario' ? dailySeed(today) : (Math.random() * 2 ** 31) >>> 0;
    setPartido(newPartido(mode, seed, namesFor(career)));
    setSel(null); setBeat(null); setEnding(null); setPaused(false);
    setPhase('intro');
  };

  const doAct = useCallback((a: Action) => {
    const { partido: p0, left: l, phase: ph } = live.current;
    if (!p0 || ph !== 'play') return;
    const { p, beat: b } = act(p0, a, relaxed ? 0 : l);
    setSel(null); setBeat(b); setFlash((n) => n + 1); setPartido(p); setPhase('anim');
    later(() => {
      if (p.jugada.status !== 'jugando') setPhase('result');
      else { setLeft(p.jugada.clock); setPhase('play'); }
    }, reducedMotion() ? 80 : p.jugada.status !== 'jugando' ? 900 : 480);
  }, [relaxed]);

  // Reloj de posesión: si se acaba, el equipo duda (aguanta el balón y se rompe la cadena)
  const jugadaKey = partido ? `${partido.jugada.index}:${partido.jugada.touches}` : '';
  useEffect(() => {
    if (phase !== 'play' || paused || relaxed) return;
    const t0 = performance.now(), from = live.current.left;
    const id = window.setInterval(() => {
      const l = Math.max(0, from - (performance.now() - t0) / 1000);
      setLeft(l);
      if (l <= 0) { window.clearInterval(id); doAct({ type: 'aguantar', timeout: true }); }
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, paused, relaxed, jugadaKey, doAct]);

  // Si la pestaña se oculta, pausa (y la pizarra se tapa: pausar no sirve para pensar)
  useEffect(() => {
    const onHide = () => { if (document.hidden && live.current.phase === 'play') setPaused(true); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  const begin = () => { if (!partido) return; setLeft(partido.jugada.clock); setPhase('play'); };
  const advance = () => {
    if (!partido) return;
    if (partido.done) return finish(partido);
    setPartido(nextJugada(partido)); setBeat(null); setSel(null); setPhase('intro');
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
    setPhase('final');
  };

  // ——— Menú ———
  if (phase === 'menu' || !partido) {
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
          <ul>
            <li><Legend kind="rival" /><span><b>Flecha roja:</b> la casilla a la que irá ese rival. Si el balón acaba ahí, lo pierdes.</span></li>
            <li><Legend kind="run" /><span><b>Tiza discontinua:</b> el desmarque de un compañero. Pásale al hueco: vale el triple.</span></li>
            <li><Legend kind="tap" /><span><b>Toca</b> un compañero (pase), una casilla junto al balón (conducir) o la portería (tiro). Vuelve a tocar para ejecutar.</span></li>
            <li><Legend kind="chain" /><span><b>Encadena:</b> cada acierto sube el multiplicador. Paredes, cambios de orientación y regates suman más. Los puntos solo se cobran si la jugada acaba bien.</span></li>
          </ul>
          <label className="jg-relax"><input type="checkbox" checked={relaxed} onChange={(e) => setRelaxed(e.target.checked)} /> Jugar sin reloj (no cuenta para récords)</label>
        </section>
      </div>
    );
  }

  const j = partido.jugada;
  const legal = phase === 'play' ? legalActions(j) : [];
  const find = (pred: (a: Action) => boolean) => legal.find(pred);
  const carrier = j.mates.find((m) => m.id === j.ball)!;
  const selPreview = sel ? preview(j, sel) : null;
  const choose = (a: Action) => (sameAction(sel, a) ? doAct(a) : setSel(a));
  const label = (a: Action, what: string) => { const b = preview(j, a); return `${what}: ${b.ok || b.tags.includes('gol') || b.tags.includes('superada') ? b.text : `peligro, ${lc1(b.text)}`}`; };
  const danger = j.status === 'jugando' ? j.rivals.filter((r) => !same(r, r.to)).map((r) => r.to) : [];
  const ball = ballCell(j, beat);
  const kind = KIND_LABEL[j.kind];
  const timePct = relaxed ? 100 : Math.max(0, Math.min(100, (left / j.clock) * 100));
  const me = userClub(career);

  return (
    <div className={`page jg-game ${phase === 'anim' ? 'is-anim' : ''}`}>
      <div className="jg-board">
        <header className="jg-head">
          <span className="jg-minute" aria-label={`Minuto ${j.minute}`}>{j.minute}{j.minute === 90 ? '+' : ''}'</span>
          <div className="jg-title">
            <h2>{kind.name}</h2>
            <p>{kind.goal}</p>
          </div>
          <div className="jg-score" aria-label={`Marcador ${partido.gf} a ${partido.ga}`}>
            <span>{me.short}</span><b>{partido.gf}–{partido.ga}</b><span>{rival?.short ?? 'Rival'}</span>
          </div>
        </header>

        <div className="jg-hud">
          <div className="jg-touches" aria-label={`Quedan ${j.touches} toques de ${j.maxTouches}`}>
            {Array.from({ length: j.maxTouches }, (_, i) => <i key={i} className={i < j.touches ? 'on' : ''} />)}
            <span>toques</span>
          </div>
          <div className="jg-chain" aria-label={`Cadena de ${j.chain}, multiplicador por ${multiplier(j.chain)}`}>
            <b>×{multiplier(j.chain).toFixed(2).replace(/\.?0+$/, '')}</b><span>en juego {fmt(j.pending)}</span>
          </div>
          <div className="jg-total"><span>Puntos</span><b>{fmt(partido.score)}</b></div>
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
          <div className={`jg-pitch ${j.goalRow >= 0 ? 'is-salida' : ''}`} role="group" aria-label={`Pizarra: ${kind.name}, minuto ${j.minute}`}>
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
              {sel && selPreview && <Arrow from={carrier} to={selPreview.path.at(-1) ?? carrier} cls={`jg-ar-sel ${selPreview.ok || selPreview.tags.includes('gol') || selPreview.tags.includes('superada') ? '' : 'is-bad'}`} marker="jg-gold" />}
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
            {beat && <span key={flash} className={`jg-float ${beat.ok || beat.tags.includes('gol') || beat.tags.includes('superada') ? '' : 'is-bad'}`} style={at(ball)} aria-hidden="true">{beat.text}{beat.points > 0 && <b> +{fmt(beat.points)}</b>}</span>}

            {phase === 'intro' && (
              <div className="jg-overlay">
                <div className="jg-card" role="dialog" aria-labelledby="jg-intro">
                  <span className="jg-card-min">Minuto {j.minute}{j.minute === 90 ? '+' : ''} · {j.index + 1}/{JUGADAS_POR_PARTIDO}</span>
                  <h3 id="jg-intro">{kind.name}</h3>
                  <p>{kind.goal}</p>
                  {j.mod && <p className="jg-card-mod"><b>{MOD_LABEL[j.mod].name}:</b> {MOD_LABEL[j.mod].desc}</p>}
                  <p className="small">{j.maxTouches} toques · {relaxed ? 'sin reloj' : `${j.clock} s por decisión`}</p>
                  <button className="btn btn-play" onClick={begin} autoFocus>¡A jugar!</button>
                </div>
              </div>
            )}
            {phase === 'result' && j.result && (
              <div className="jg-overlay">
                <div className={`jg-card ${j.result.points ? 'is-win' : 'is-lose'}`} role="dialog" aria-labelledby="jg-res">
                  <span className="jg-stamp">{j.status === 'gol' ? '¡Gol!' : j.status === 'superada' ? 'Superada' : j.status === 'parada' ? 'Fallo' : j.status === 'agotada' ? 'Sin tiempo' : '¡Robo!'}</span>
                  <h3 id="jg-res">{j.result.text}</h3>
                  <p>{j.result.points ? <>+{fmt(j.result.points)} puntos{j.kind === 'ultima' ? ' (dobles)' : ''}</> : j.kind === 'salida' && j.status === 'perdida' ? 'Pérdida en tu campo: gol en contra.' : 'Los puntos en juego se pierden.'}</p>
                  <button className="btn btn-play" onClick={advance} autoFocus>{partido.done ? 'Final del partido' : `Siguiente: minuto ${j.minute + 15}${j.minute + 15 >= 90 ? '+' : ''}'`}</button>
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
            {phase === 'final' && <Final p={partido} record={ending?.record ?? false} reward={ending?.reward} relaxed={relaxed} onAgain={() => start(partido.mode)} onMenu={() => { setPartido(null); setPhase('menu'); }} />}
          </div>
        </div>

        <div className="jg-actions">
          <p className={`jg-verdict ${selPreview && !(selPreview.ok || selPreview.tags.includes('gol') || selPreview.tags.includes('superada')) ? 'is-bad' : ''}`} aria-live="polite">
            {phase === 'play' ? (selPreview ? <>{selPreview.ok || selPreview.tags.includes('gol') || selPreview.tags.includes('superada') ? selPreview.text : `Ojo: ${lc1(selPreview.text)}`}{selPreview.points > 0 && <b> · +{fmt(selPreview.points)}</b>}</> : 'Toca un compañero, una casilla o la portería') : beat?.text ?? ''}
          </p>
          <div className="jg-buttons">
            <button className="btn btn-ghost btn-sm" disabled={phase !== 'play'} onClick={() => doAct({ type: 'aguantar' })} title="El balón no se mueve; los demás, sí">Aguantar</button>
            {!relaxed && <button className="btn btn-ghost btn-sm" disabled={phase !== 'play'} onClick={() => setPaused(true)}>Pausa</button>}
            <button className="btn btn-play btn-sm" disabled={phase !== 'play' || !sel} onClick={() => sel && doAct(sel)}>Jugar</button>
          </div>
        </div>
      </div>
      <p className="small muted jg-foot">{MODE_LABEL[partido.mode]}{relaxed ? ' · sin reloj' : ''} · récord {fmt(record)} · <button className="link" onClick={() => { setPartido(null); setPhase('menu'); }}>Salir</button></p>
    </div>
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
              <span>{o.minute}{o.minute === 90 ? '+' : ''}'</span><span>{KIND_LABEL[o.kind].name}</span><b>{o.points ? `+${fmt(o.points)}` : o.text}</b>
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
