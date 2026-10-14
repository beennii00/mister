import { useEffect, useState, type ReactNode } from 'react';
import type { Approach, Career, Club, HalftimeChange, LiveMatch, MatchEvent, MatchResult } from '../game/types';
import { LEAGUE_NAME, POSITION_LABEL } from '../game/data';
import { club as clubOf, nextFixture, positionLabel, positionOf, table, userClub } from '../game/league';
import { APPROACHES, FORMATIONS, MATCHUP, autoLineup, lineupPlayers } from '../game/team';
import { benchFor } from '../game/sim';
import { userSide } from '../game/career';
import { Compare, idxFor } from './Dashboard';
import { AiBadge, Crest, FormChips, Icon, Ovr, Rating, fmtMin } from './kit';

const EV_ICON: Record<string, string> = { gol: 'ball', amarilla: 'card', roja: 'card', lesion: 'cross', parada: 'glove', palo: 'post', descanso: 'whistle', final: 'whistle' };

function commentary(e: MatchEvent, team: string): string {
  switch (e.type) {
    case 'gol': return `¡GOOOL de ${team}! ${e.player}${e.penalty ? ' no perdona desde el punto de penalti' : e.assist ? `, tras el pase de ${e.assist}` : ' firma el tanto'}.`;
    case 'amarilla': return `Tarjeta amarilla para ${e.player} (${team}).`;
    case 'roja': return `¡Expulsión! ${e.player} deja a ${team} con uno menos.`;
    case 'lesion': return `${e.player} se retira lesionado. Mala noticia para ${team}.`;
    case 'parada': return `¡Paradón de ${e.player}! ${team} sostiene el marcador.`;
    case 'palo': return `¡Al palo! ${e.player} rozó el gol para ${team}.`;
    case 'descanso': return 'Descanso. Los equipos se marchan a los vestuarios.';
    default: return 'Final del partido.';
  }
}

/** Cómo le sienta tu planteamiento al del rival, en palabras (sale de la matriz del motor). */
export function matchupHint(mine: Approach, theirs: Approach): { text: string; tone: 'pos' | 'neg' | 'neu' } {
  const m = MATCHUP[mine]?.[theirs] ?? 1;
  const against = MATCHUP[theirs]?.[mine] ?? 1;
  if (m > 1) return { text: `${APPROACHES[mine].label} castiga a un rival ${APPROACHES[theirs].label.toLowerCase()}`, tone: 'pos' };
  if (m < 1) return { text: `${APPROACHES[mine].label} se atasca contra un rival ${APPROACHES[theirs].label.toLowerCase()}`, tone: 'neg' };
  if (against > 1) return { text: `Un rival ${APPROACHES[theirs].label.toLowerCase()} te castiga si juegas ${APPROACHES[mine].label.toLowerCase()}`, tone: 'neg' };
  return { text: 'Sin ventaja táctica clara: decidirá la calidad', tone: 'neu' };
}

export function Matchday({ career, result, onKickoff, onResume, onClose, onTactics }: {
  career: Career; result: MatchResult | null; onKickoff: () => void; onResume: (c: HalftimeChange) => void; onClose: () => void; onTactics: () => void;
}) {
  const pending = career.pendingMatch;
  let body: ReactNode;
  if (result) {
    body = <Live key="h2" career={career} r={result} from={45} end={result.events[result.events.length - 1].min} onClose={onClose} />;
  } else if (pending) {
    const live = pending.live;
    const firstHalf = { events: live.events, home: live.home.clubId, away: live.away.clubId, md: live.meta.md } as MatchResult;
    body = <Live key="h1" career={career} r={firstHalf} from={0} end={live.end} pauseAt={45} halftime={<Halftime career={career} live={live} onResume={onResume} />} onClose={onClose} />;
  } else {
    body = <Preview career={career} onKickoff={onKickoff} onClose={onClose} onTactics={onTactics} />;
  }
  return (
    <div className="matchday" role="dialog" aria-modal="true" aria-label="Día de partido">
      <div className="md-bg" aria-hidden="true" />
      {body}
    </div>
  );
}

function Preview({ career, onKickoff, onClose, onTactics }: { career: Career; onKickoff: () => void; onClose: () => void; onTactics: () => void }) {
  const fx = nextFixture(career);
  if (!fx) return null;
  const me = userClub(career);
  const home = fx.home === me.id;
  const opp = clubOf(career, home ? fx.away : fx.home);
  const tbl = table(career);
  const row = (id: string) => tbl.find((r) => r.clubId === id)!;
  const H = home ? me : opp, A = home ? opp : me;
  const iH = idxFor(career, H), iA = idxFor(career, A);
  const xi = lineupPlayers(me.squad, career.lineup);
  const slots = FORMATIONS[me.formation];
  const tired = xi.filter((p) => p && p.fitness < 75);
  const missing = xi.filter((p) => p?.out);
  const oppXi = lineupPlayers(opp.squad, autoLineup(opp.squad, opp.formation));
  const danger = [...oppXi].filter(Boolean).sort((a, b) => b!.ovr - a!.ovr)[0];
  const hint = matchupHint(me.approach, opp.style);

  return (
    <div className="md-wrap">
      <div className="md-top">
        <span className="kicker">Previa · Jornada {fx.md} · {LEAGUE_NAME}</span>
        <button className="icon-btn" onClick={onClose} aria-label="Volver"><Icon name="close" /></button>
      </div>
      <div className="md-board pre">
        <TeamBlock club={H} sub={positionLabel(career, H.id)} form={row(H.id).form} />
        <div className="md-center">
          <span className="md-vs">VS</span>
          <span className="muted small">{H.stadium}</span>
        </div>
        <TeamBlock club={A} sub={positionLabel(career, A.id)} form={row(A.id).form} />
      </div>
      <div className="md-grid">
        <section className="md-panel">
          <h3 className="label">Cara a cara</h3>
          <Compare label="Ataque" a={iH.atk} b={iA.atk} />
          <Compare label="Medio" a={iH.mid} b={iA.mid} />
          <Compare label="Defensa" a={iH.def} b={iA.def} />
          <Compare label="Nivel del once" a={iH.overall} b={iA.overall} fmt={(v) => v.toFixed(1)} />
          <div className="scout">
            <span className="label">Informe del rival</span>
            <p>El {opp.name} suele jugar <b>{APPROACHES[opp.style].label.toLowerCase()}</b> · {opp.formation}.</p>
            <p className={`scout-hint ${hint.tone}`}>Tu plan ({APPROACHES[me.approach].label.toLowerCase()}): {hint.text}.</p>
            {danger && <p className="muted small"><Icon name="alert" size={12} /> Peligro: <b>{danger.name}</b> ({danger.pos}, {danger.ovr} de media).</p>}
          </div>
        </section>
        <section className="md-panel">
          <div className="md-panel-head">
            <h3 className="label">Tu once · {me.formation} · {APPROACHES[me.approach].label}</h3>
            <button className="link" onClick={onTactics}>Cambiar táctica</button>
          </div>
          <ul className="xi-list">
            {xi.map((p, i) => p && (
              <li key={p.id} className={p.out ? 'neg' : ''}>
                <span className="pos-chip">{slots[i].pos}</span>
                <span className="xi-name">{p.name}</span>
                {p.fitness < 75 && <span className="tag tag-neg">Físico {p.fitness}%</span>}
                <Ovr value={p.ovr} size="sm" />
              </li>
            ))}
          </ul>
          {(tired.length > 0 || missing.length > 0) && <p className="md-note">{missing.length ? 'Hay bajas en tu once: se sustituirán automáticamente. ' : ''}{tired.length ? `${tired.length} titulares llegan cansados: rendirán menos.` : ''}</p>}
        </section>
      </div>
      <div className="md-cta">
        <button className="btn btn-play btn-xl" onClick={onKickoff}><Icon name="play" size={16} /> ¡Al campo!</button>
      </div>
    </div>
  );
}

/** Decisiones del descanso: planteamiento, charla y hasta tres cambios. Todo afecta a la segunda parte. */
function Halftime({ career, live, onResume }: { career: Career; live: LiveMatch; onResume: (c: HalftimeChange) => void }) {
  const side = userSide(career, live);
  const opp = side === 'home' ? 'away' : 'home';
  const S = live[side], O = live[opp];
  const me: Club = userClub(career);
  const rival = clubOf(career, O.clubId);
  const [approach, setApproach] = useState<Approach>(S.approach);
  const [talk, setTalk] = useState<'' | 'exigir' | 'calmar'>('');
  const [subs, setSubs] = useState<{ out: string; in: string }[]>([]);
  const [out, setOut] = useState('');
  const [inn, setInn] = useState('');
  const slots = FORMATIONS[S.formation].map((x) => x.pos);
  const name = (id: string) => me.squad.find((p) => p.id === id)?.name ?? '?';
  const onField = S.lineup.map((id, i) => ({ id, i, p: me.squad.find((x) => x.id === id)! }))
    .filter(({ id }) => !S.sentOff.includes(id) && !subs.some((s) => s.out === id));
  const bench = benchFor(live, me, side).filter((p) => !subs.some((s) => s.in === p.id));
  const left = 3 - S.subs.length - subs.length;
  const hint = matchupHint(approach, O.approach);
  const oppChanged = O.approach !== O.openingApproach;
  // Solo los amonestados que seguirán en el campo: ni expulsados ni ya marcados para salir
  const booked = S.yellows.filter((id) => !S.sentOff.includes(id) && !subs.some((s) => s.out === id));

  return (
    <section className="halftime" aria-labelledby="ht-title">
      <div className="ht-head">
        <h2 id="ht-title">Descanso</h2>
        <span className="muted small">Remates {S.shots}-{O.shots} · posesión {Math.round((side === 'home' ? live.possH : 1 - live.possH) * 100)}%</span>
      </div>
      <div className="ht-rival">
        <b>{rival.name}:</b>{' '}
        {oppChanged ? <>cambia a <b>{APPROACHES[O.approach].label.toLowerCase()}</b>. </> : <>sigue en {APPROACHES[O.approach].label.toLowerCase()}. </>}
        {O.subs.map((s) => <span key={s.in}>Entra {rival.squad.find((p) => p.id === s.in)?.name} por {rival.squad.find((p) => p.id === s.out)?.name}. </span>)}
      </div>

      <div className="ht-grid">
        <fieldset>
          <legend className="label">Planteamiento 2ª parte</legend>
          <div className="seg">
            {(Object.keys(APPROACHES) as Approach[]).map((a) => (
              <button key={a} type="button" className={approach === a ? 'on' : ''} aria-pressed={approach === a} onClick={() => setApproach(a)}>{APPROACHES[a].label}</button>
            ))}
          </div>
          <p className={`scout-hint ${hint.tone} small`}>{hint.text}.</p>
        </fieldset>

        <fieldset>
          <legend className="label">Charla</legend>
          <div className="ht-options">
            {([['', 'Sin charla', 'Nada cambia.'], ['exigir', 'Exigir más', '+2 de nivel en la 2ª parte, pero más tarjetas.'], ['calmar', 'Tranquilizar', 'El rival genera un 8% menos y bajan las tarjetas.']] as const).map(([id, label, desc]) => (
              <label key={id} className={`ht-option ${talk === id ? 'on' : ''}`}>
                <input type="radio" name="talk" checked={talk === id} onChange={() => setTalk(id)} />
                <span><b>{label}</b><small>{desc}</small></span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="label">Cambios ({Math.max(0, left)} disponibles)</legend>
          {subs.map((s) => (
            <div key={s.out} className="ht-sub">
              <span>Sale <b>{name(s.out)}</b> · entra <b>{name(s.in)}</b></span>
              <button type="button" className="link" onClick={() => setSubs(subs.filter((x) => x !== s))}>Quitar</button>
            </div>
          ))}
          {left > 0 && (
            <div className="ht-subform">
              <select value={out} onChange={(e) => setOut(e.target.value)} aria-label="Jugador que sale">
                <option value="">Sale…</option>
                {onField.map(({ id, i, p }) => (
                  <option key={id} value={id}>
                    {slots[i]} · {p.name} · físico {p.fitness}%{S.yellows.includes(id) ? ' · amonestado' : ''}{!S.active[i] ? ' · lesionado' : ''}
                  </option>
                ))}
              </select>
              <select value={inn} onChange={(e) => setInn(e.target.value)} aria-label="Jugador que entra">
                <option value="">Entra…</option>
                {bench.map((p) => <option key={p.id} value={p.id}>{p.pos} · {p.name} · {p.ovr} · físico {p.fitness}%</option>)}
              </select>
              <button type="button" className="btn btn-ghost btn-sm" disabled={!out || !inn} onClick={() => { setSubs([...subs, { out, in: inn }]); setOut(''); setInn(''); }}>Añadir</button>
            </div>
          )}
          {booked.length > 0 && <p className="muted small">Amonestados: {booked.map(name).join(', ')}. Otra amarilla es expulsión.</p>}
        </fieldset>
      </div>

      <div className="md-cta">
        <button className="btn btn-play btn-xl" onClick={() => onResume({ approach, talk: talk || undefined, subs })}>
          <Icon name="play" size={16} /> Reanudar el partido
        </button>
      </div>
    </section>
  );
}

function TeamBlock({ club, sub, form, score, flash }: { club: ReturnType<typeof clubOf>; sub?: string; form?: ('W' | 'D' | 'L')[]; score?: number; flash?: boolean }) {
  return (
    <div className="md-team">
      <Crest club={club} size={92} className={flash ? 'crest-flash' : ''} />
      <b>{club.name}</b>
      {sub && <span className="muted small">{sub}</span>}
      {form && <FormChips form={form} />}
      {score !== undefined && <span className="sr-only">{score}</span>}
    </div>
  );
}

function Live({ career, r, from, end, pauseAt, halftime, onClose }: {
  career: Career; r: MatchResult; from: number; end: number; pauseAt?: number; halftime?: ReactNode; onClose: () => void;
}) {
  const stopAt = pauseAt ?? end;
  const [minute, setMinute] = useState(from);
  const [speed, setSpeed] = useState(1);
  const paused = pauseAt !== undefined && minute >= pauseAt;
  const done = pauseAt === undefined && minute >= end;
  const H = clubOf(career, r.home), A = clubOf(career, r.away);

  useEffect(() => {
    if (minute >= stopAt) return;
    const t = setTimeout(() => setMinute((m) => m + 1), 70 / speed);
    return () => clearTimeout(t);
  }, [minute, speed, stopAt]);

  const shown = r.events.filter((e) => e.min <= minute && e.type !== 'final');
  const hg = shown.filter((e) => e.type === 'gol' && e.side === 'home').length;
  const ag = shown.filter((e) => e.type === 'gol' && e.side === 'away').length;
  const lastGoal = [...shown].reverse().find((e) => e.type === 'gol');
  const flash = lastGoal && minute - lastGoal.min < 4 ? lastGoal.side : null;

  return (
    <div className="md-wrap">
      <div className="md-top">
        <span className="kicker">Jornada {r.md} · {LEAGUE_NAME} · {H.stadium}</span>
        {minute < stopAt && (
          <div className="speed">
            {[1, 3, 8].map((s) => <button key={s} className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>x{s}</button>)}
            <button onClick={() => setMinute(stopAt)}>{pauseAt !== undefined ? 'Al descanso' : 'Final'}</button>
          </div>
        )}
      </div>

      <div className={`md-board ${done ? 'is-final' : 'is-live'}`}>
        <TeamBlock club={H} flash={flash === 'home'} />
        <div className="md-center">
          <div className={`score ${flash ? 'score-flash' : ''}`} key={`${hg}-${ag}`}>
            <span>{hg}</span><i>-</i><span>{ag}</span>
          </div>
          <span className={`clock ${done ? 'clock-final' : ''}`}>{done ? 'Final' : paused || minute === 45 ? 'Descanso' : fmtMin(Math.max(1, minute))}</span>
        </div>
        <TeamBlock club={A} flash={flash === 'away'} />
      </div>

      <Scorers r={r} upto={minute} />
      <Timeline r={r} upto={minute} end={end} />

      {paused ? halftime : !done ? (
        <ol className="feed" aria-live="polite">
          {[...shown].reverse().slice(0, 8).map((e, i) => (
            <li key={`${e.min}-${e.type}-${i}`} className={`feed-${e.type} ${e.side ?? ''}`}>
              <span className="feed-min">{fmtMin(e.min)}</span>
              <Icon name={EV_ICON[e.type]} size={15} className={`ev-ico ev-${e.type}`} />
              <span>{commentary(e, e.side === 'home' ? H.name : e.side === 'away' ? A.name : '')}</span>
            </li>
          ))}
          {shown.length === 0 && <li className="muted feed-empty">Rueda el balón en {H.stadium}…</li>}
        </ol>
      ) : (
        <Final career={career} r={r} onClose={onClose} />
      )}
    </div>
  );
}

function Scorers({ r, upto }: { r: MatchResult; upto: number }) {
  const list = (side: 'home' | 'away') => {
    const g = r.events.filter((e) => e.type === 'gol' && e.side === side && e.min <= upto);
    const by = new Map<string, string[]>();
    for (const e of g) by.set(e.player!, [...(by.get(e.player!) ?? []), fmtMin(e.min) + (e.penalty ? ' (p)' : '')]);
    return [...by.entries()].map(([n, m]) => `${n} ${m.join(', ')}`);
  };
  const reds = (side: 'home' | 'away') => r.events.filter((e) => e.type === 'roja' && e.side === side && e.min <= upto).map((e) => e.player);
  return (
    <div className="scorers">
      <div className="sc-home">{list('home').map((s) => <span key={s}>{s} <Icon name="ball" size={12} /></span>)}{reds('home').map((n) => <span key={n} className="red-name">{n} <Icon name="card" size={11} className="ev-roja" /></span>)}</div>
      <div className="sc-away">{list('away').map((s) => <span key={s}><Icon name="ball" size={12} /> {s}</span>)}{reds('away').map((n) => <span key={n} className="red-name"><Icon name="card" size={11} className="ev-roja" /> {n}</span>)}</div>
    </div>
  );
}

function Timeline({ r, upto, end }: { r: MatchResult; upto: number; end: number }) {
  const marks = r.events.filter((e) => ['gol', 'roja', 'amarilla', 'lesion'].includes(e.type) && e.min <= upto);
  return (
    <div className="timeline" aria-hidden="true">
      <div className="tl-track"><i className="tl-progress" style={{ transform: `scaleX(${Math.min(1, upto / end)})` }} /><i className="tl-half" /></div>
      {marks.map((e, i) => (
        <span key={i} className={`tl-mark tl-${e.side} tl-${e.type}`} style={{ left: `${(Math.min(e.min, end) / end) * 100}%` }} title={`${fmtMin(e.min)} ${e.player}`}>
          <Icon name={EV_ICON[e.type]} size={e.type === 'gol' ? 13 : 10} />
        </span>
      ))}
    </div>
  );
}

function Final({ career, r, onClose }: { career: Career; r: MatchResult; onClose: () => void }) {
  const me = userClub(career);
  const home = r.home === me.id;
  const gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
  const res = gf > ga ? 'win' : gf < ga ? 'loss' : 'draw';
  const report = career.news.find((n) => n.id === career.lastMatchId);
  const pending = career.narratives.some((n) => n.targetId === career.lastMatchId);
  const side = home ? 'home' : 'away';
  const mine = r.ratings.filter((x) => x.side === side);
  const theirs = r.ratings.filter((x) => x.side !== side).sort((a, b) => b.rating - a.rating).slice(0, 3);
  const others = career.fixtures.filter((f) => f.md === r.md && f.id !== r.fixtureId);
  const pos = positionOf(career);
  const s = r.stats;
  const H = clubOf(career, r.home), A = clubOf(career, r.away);
  const verdict = { win: 'Victoria', draw: 'Empate', loss: 'Derrota' }[res];

  return (
    <div className="final">
      <div className={`verdict verdict-${res}`}>
        <b>{verdict}</b>
        <span>{me.name} es {pos}º en la {LEAGUE_NAME}{career.phase === 'season_end' ? ' · Fin de temporada' : career.phase === 'fired' ? ' · La junta tiene algo que decirte' : ''}</span>
      </div>
      <div className="final-grid">
        <div className="final-col">
          <section className="md-panel">
            <h3 className="label">Estadísticas</h3>
            <div className="stat-heads"><span>{H.short}</span><span>{A.short}</span></div>
            <Compare label="Posesión %" a={s.possession[0]} b={s.possession[1]} />
            <Compare label="Remates" a={s.shots[0]} b={s.shots[1]} />
            <Compare label="A puerta" a={s.onTarget[0]} b={s.onTarget[1]} />
            <Compare label="Goles esperados (xG)" a={s.xg[0]} b={s.xg[1]} fmt={(v) => v.toFixed(2)} />
          </section>
          <section className="md-panel">
            <h3 className="label">Notas · {me.name}</h3>
            <RatingList list={mine} mvp={r.mvp} detail />
            <h3 className="label label-gap">Destacados del rival</h3>
            <RatingList list={theirs} mvp={r.mvp} />
          </section>
        </div>
        <div className="final-col">
          <section className="md-panel report">
            <div className="report-meta"><span className="label">Crónica</span><AiBadge ai={!!report?.ai} />{pending && <span className="muted small writing">Redactando con IA…</span>}</div>
            {report && (
              <>
                <h2 className="serif">{report.title}</h2>
                {report.body.split('\n\n').map((p, i) => <p key={i}>{p}</p>)}
                {report.quote && <blockquote><p>«{report.quote.text}»</p><cite>{report.quote.by}</cite></blockquote>}
              </>
            )}
          </section>
          <section className="md-panel">
            <h3 className="label">Resto de la jornada</h3>
            <ul className="fixture-list compact">
              {others.map((f) => {
                const h = clubOf(career, f.home), a = clubOf(career, f.away);
                return (
                  <li key={f.id}>
                    <span className="fx-team fx-home">{h.short} <Crest club={h} size={18} /></span>
                    <b className="fx-score">{f.result ? `${f.result.hg} - ${f.result.ag}` : '–'}</b>
                    <span className="fx-team"><Crest club={a} size={18} /> {a.short}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
      <div className="md-cta">
        <button className="btn btn-primary btn-xl" onClick={onClose}>Continuar</button>
      </div>
    </div>
  );
}

function RatingList({ list, mvp, detail }: { list: MatchResult['ratings']; mvp: string; detail?: boolean }) {
  return (
    <ul className="ratings">
      {list.map((x) => (
        <li key={x.id} className={x.id === mvp ? 'mvp' : ''}>
          <span className="pos-chip">{x.slot}</span>
          <span className="xi-name">
            {x.name}
            {detail && x.goals > 0 && <span className="rt-ev"><Icon name="ball" size={11} />{x.goals > 1 ? `×${x.goals}` : ''}</span>}
            {detail && x.assists > 0 && <span className="rt-ev rt-as">A{x.assists > 1 ? `×${x.assists}` : ''}</span>}
          </span>
          {x.id === mvp && <span className="mvp-tag"><Icon name="star" size={11} /> MVP</span>}
          <Rating value={x.rating} mvp={x.id === mvp} />
        </li>
      ))}
    </ul>
  );
}
