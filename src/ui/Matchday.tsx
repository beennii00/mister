import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Approach, Career, Club, ClubIdentity, HalftimeChange, LiveMatch, MatchEvent, MatchResult, Player } from '../game/types';
import { DIVISION_NAME } from '../game/data';
import { club as clubOf, fixtureLabel, nextFixture, positionLabel, positionOf, table, userClub, userDivision } from '../game/league';
import { APPROACHES, FIT_ORDER, FORMATIONS, MATCHUP, autoLineup, effRating, lineupPlayers, positionFit } from '../game/team';
import { benchFor } from '../game/sim';
import { matchFatigue, userSide, type MatchMode } from '../game/career';
import { MatchMoment } from './MatchMoment';
import { stadiumLevel } from '../game/club';
import { Compare, idxFor } from './Dashboard';
import { RivalBrief, dangerMan, formOf, matchupHint } from './Rival';
import { AiBadge, Crest, FitTag, FormChips, Icon, Ovr, Rating, fmtMin } from './kit';
import { loadPrefs, reducedMotion, savePrefs } from './prefs';
import { Pitch, PlayerFace, Shirt, Stadium, ballAt, ballFlow, eventSpot, hashSeed, possessionAt, teamTargets, type Side, type Spot } from './art';

const EV_ICON: Record<string, string> = { gol: 'ball', amarilla: 'card', roja: 'card', lesion: 'cross', parada: 'glove', palo: 'post', descanso: 'whistle', final: 'whistle', ocasion: 'tactics' };

function commentary(e: MatchEvent, team: string): string {
  switch (e.type) {
    case 'gol': return `¡GOOOL de ${team}! ${e.player}${e.penalty ? ' no perdona desde el punto de penalti' : e.assist ? `, tras el pase de ${e.assist}` : ' firma el tanto'}.`;
    case 'amarilla': return `Tarjeta amarilla para ${e.player} (${team}).`;
    case 'roja': return `¡Expulsión! ${e.player} deja a ${team} con uno menos.`;
    case 'lesion': return `${e.player} se retira lesionado. Mala noticia para ${team}.`;
    case 'parada': return `¡Paradón de ${e.player}! ${team} sostiene el marcador.`;
    case 'palo': return `¡Al palo! ${e.player} rozó el gol para ${team}.`;
    case 'ocasion': return e.pizarra === 'defensa' ? `${team} sale jugando de la presión: se acabó el peligro.` : `Se escapa la ocasión de ${team}.`;
    case 'descanso': return 'Descanso. Los equipos se marchan a los vestuarios.';
    default: return 'Final del partido.';
  }
}

/** «Jornada 5 · Primera» o «Copa Meridional · Cuartos» para un partido ya empezado o jugado. */
function matchLabel(career: Career, r: Pick<MatchResult, 'fixtureId' | 'md' | 'comp'>): string {
  if (!r.comp) return `Jornada ${r.md} · ${DIVISION_NAME[userDivision(career)]}`;
  const cup = career.cups.find((x) => x.id === r.comp);
  const round = cup?.rounds.find((x) => x.ties.some((t) => t.id === r.fixtureId));
  return `${cup?.name ?? 'Copa'} · ${round?.name ?? ''}`;
}

const clubVars = (c: Pick<ClubIdentity, 'colors'>) => ({ ['--ca' as string]: c.colors[0], ['--cb' as string]: c.colors[1] }) as CSSProperties;

export function Matchday({ career, result, from = 45, onKickoff, onResume, onMoment, onClose, onTactics }: {
  career: Career; result: MatchResult | null; from?: number; onKickoff: (mode: MatchMode) => void; onResume: (c: HalftimeChange) => void;
  onMoment: (success: boolean, scorerId?: string) => void; onClose: () => void; onTactics: () => void;
}) {
  const pending = career.pendingMatch;
  let body: ReactNode;
  if (result) {
    body = <Live key={`fin-${from}`} career={career} r={result} from={from} end={result.events[result.events.length - 1].min} onClose={onClose} />;
  } else if (pending) {
    // La retransmisión sigue desde la última parada hasta la siguiente: el descanso o una ocasión clave de la pizarra
    const live = pending.live;
    const moment = pending.stage === 'moment';
    const sofar = { events: live.events, home: live.home.clubId, away: live.away.clubId, md: live.meta.md, fixtureId: live.meta.fixtureId, comp: live.meta.comp } as MatchResult;
    body = <Live key={`tramo-${pending.from ?? 0}-${live.minute}`} career={career} r={sofar} from={pending.from ?? 0} end={live.end} pauseAt={live.minute} atMoment={moment}
      halftime={moment ? <MatchMoment career={career} onDone={onMoment} /> : <Halftime career={career} live={live} onResume={onResume} />} onClose={onClose} />;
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

function Preview({ career, onKickoff, onClose, onTactics }: { career: Career; onKickoff: (mode: MatchMode) => void; onClose: () => void; onTactics: () => void }) {
  const [prefs, setPrefs] = useState(loadPrefs);
  const go = (mode: MatchMode) => { const next = { ...prefs, match: mode }; savePrefs(next); onKickoff(mode); };
  const fx = nextFixture(career);
  if (!fx) return null;
  const me = userClub(career);
  const home = fx.home === me.id;
  const opp = clubOf(career, home ? fx.away : fx.home);
  const H = home ? me : opp, A = home ? opp : me;
  const iH = idxFor(career, H), iA = idxFor(career, A);
  const xi = lineupPlayers(me.squad, career.lineup);
  const slots = FORMATIONS[me.formation];
  const tired = xi.filter((p) => p && p.fitness < 75);
  const missing = xi.filter((p) => p?.out);

  return (
    <div className="md-wrap">
      <Stadium club={H} level={stadiumLevel(career, H.id)} className="md-stadium" />
      <div className="md-top">
        <span className="kicker">Previa · {fixtureLabel(career, fx)}</span>
        <button className="icon-btn" onClick={onClose} aria-label="Volver"><Icon name="close" /></button>
      </div>
      <div className="md-board pre">
        <TeamBlock club={H} sub={positionLabel(career, H.id)} form={formOf(career, H.id)} />
        <div className="md-center">
          <span className="md-vs">VS</span>
          <span className="muted small">{fx.neutral ? 'Campo neutral' : H.stadium}</span>
        </div>
        <TeamBlock club={A} sub={positionLabel(career, A.id)} form={formOf(career, A.id)} />
      </div>
      <div className="md-grid">
        <section className="md-panel">
          <h3 className="label">Cara a cara</h3>
          <Compare label="Ataque" a={iH.atk} b={iA.atk} />
          <Compare label="Medio" a={iH.mid} b={iA.mid} />
          <Compare label="Defensa" a={iH.def} b={iA.def} />
          <Compare label="Nivel del once" a={iH.overall} b={iA.overall} fmt={(v) => v.toFixed(1)} />
          <div className="scout">
            <RivalBrief mine={me.approach} opp={opp} />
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
      <div className="md-cta md-modes">
        <div className="md-mode-btns">
          <button className={`btn btn-xl ${prefs.match === 'pizarra' ? 'btn-ghost' : 'btn-play'}`} onClick={() => go('sim')}><Icon name="play" size={16} /> Simular el partido</button>
          <button className={`btn btn-xl ${prefs.match === 'pizarra' ? 'btn-play' : 'btn-ghost'}`} onClick={() => go('pizarra')}><Icon name="bolt" size={16} /> Jugar las ocasiones</button>
        </div>
        <p className="small md-mode-note">Con «Jugar las ocasiones», el partido se para en sus ocasiones clave (hasta tres) y las resuelves tú en la pizarra. Resolverlas sube la probabilidad de gol; perder el balón en una salida de presión le regala un remate al rival.</p>
        <label className="jg-relax md-clock"><input type="checkbox" checked={prefs.boardClock === 'libre'} onChange={(e) => { const next = { ...prefs, boardClock: e.target.checked ? 'libre' as const : 'reloj' as const }; setPrefs(next); savePrefs(next); }} /> Pizarra sin reloj</label>
      </div>
    </div>
  );
}

/** Barra de energía: lo que le queda ahora y, rayado, lo que perderá si juega hasta el 90'. */
function Energy({ now, end }: { now: number; end: number }) {
  const tone = now < 65 ? 'red' : now < 80 ? 'amber' : 'ok';
  return (
    <span className={`energy en-${tone}`} aria-hidden="true">
      <i className="en-keep" style={{ width: `${end}%` }} />
      <i className="en-loss" style={{ left: `${end}%`, width: `${Math.max(0, now - end)}%` }} />
    </span>
  );
}

type OnPitch = { id: string; p: Player; i: number };

/** Pizarra del vestuario: el once sobre el encerado, con puesto, retrato, dorsal, energía y tarjetas. */
function ChalkBoard({ formation, club, players, planned, booked, injured, selected, preview, endFit, onPick }: {
  formation: Club['formation']; club: Club; players: OnPitch[]; planned: Map<string, Player>; booked: Set<string>; injured: Set<string>;
  selected: string; preview?: Player; endFit: (p: Player) => number; onPick: (id: string) => void;
}) {
  const slots = FORMATIONS[formation];
  return (
    <div className="chalk-pitch" role="group" aria-label="Pizarra con tu once">
      <i className="ch-half" /><i className="ch-circle" /><i className="ch-box ch-box-top" /><i className="ch-box ch-box-bot" />
      {players.map(({ id, p, i }) => {
        const sub = planned.get(id);
        const shown = sub ?? p;
        const end = endFit(p);
        const pos = slots[i].pos;
        const tone = sub ? 'in' : injured.has(id) || p.fitness < 65 ? 'red' : p.fitness < 80 ? 'amber' : 'ok';
        const label = sub
          ? `Entra ${sub.name} por ${p.name}, ${pos}`
          : preview
            ? `Que entre ${preview.name} por ${p.name}, ${pos}`
            : `${p.name}, ${pos}, energía ${p.fitness}%, acabaría en ${end}%${booked.has(id) ? ', amonestado' : ''}${injured.has(id) ? ', lesionado' : ''}`;
        return (
          <button key={id} type="button" className={`chalk-token ch-${tone} ${selected === id ? 'is-sel' : ''} ${preview && !sub ? 'is-target' : ''}`}
            style={{ left: `${slots[i].x}%`, top: `${100 - slots[i].y}%` }}
            onClick={() => onPick(id)} disabled={!!sub} aria-pressed={selected === id} aria-label={label} title={label}>
            <span className="ch-pos">{pos}</span>
            <span className="ct-face">
              <PlayerFace p={shown} club={club} size={30} />
              <b className="ct-num">{shown.number}</b>
              {booked.has(id) && !sub && <i className="ch-card" aria-hidden="true" />}
              {injured.has(id) && !sub && <i className="ch-inj" aria-hidden="true">✚</i>}
              {sub && <i className="ch-arrow" aria-hidden="true">↑</i>}
            </span>
            <span className="chk-name">{shown.name.split(' ').slice(-1)[0]}</span>
            {/* Con un suplente elegido, cada ficha muestra cómo encajaría él en ese puesto */}
            {!sub && (preview ? <FitTag pos={preview.pos} slot={pos} compact /> : <Energy now={p.fitness} end={end} />)}
          </button>
        );
      })}
    </div>
  );
}

const TALKS = [
  ['', 'Sin charla', 'Nada cambia.'],
  ['exigir', 'Exigir más', '+2 de nivel en la 2ª parte, pero más tarjetas.'],
  ['calmar', 'Tranquilizar', 'El rival genera un 8% menos y bajan las tarjetas.'],
] as const;

/** Decisiones del descanso: planteamiento, charla, intercambios de puesto y hasta tres cambios. Todo cabe en una pantalla. */
function Halftime({ career, live, onResume }: { career: Career; live: LiveMatch; onResume: (c: HalftimeChange) => void }) {
  const side = userSide(career, live);
  const opp = side === 'home' ? 'away' : 'home';
  const S = live[side], O = live[opp];
  const me: Club = userClub(career);
  const rival = clubOf(career, O.clubId);
  const [approach, setApproach] = useState<Approach>(S.approach);
  const [talk, setTalk] = useState<'' | 'exigir' | 'calmar'>('');
  const [subs, setSubs] = useState<{ out: string; in: string }[]>([]);
  const [swaps, setSwaps] = useState<[string, string][]>([]);
  const [out, setOut] = useState('');   // titular elegido
  const [inn, setInn] = useState('');   // suplente elegido
  const slots = FORMATIONS[S.formation].map((x) => x.pos);
  const find = (id: string) => me.squad.find((p) => p.id === id);
  const name = (id: string) => find(id)?.name ?? '?';

  // Once planeado: los intercambios mueven a los titulares de puesto, como hará el motor antes de los cambios
  const order = [...S.lineup];
  for (const [a, b] of swaps) {
    const i = order.indexOf(a), j = order.indexOf(b);
    if (i >= 0 && j >= 0) [order[i], order[j]] = [b, a];
  }
  const onPitch: OnPitch[] = order.map((id, i) => ({ id, i, p: find(id)! })).filter(({ id, p }) => p && !S.sentOff.includes(id));
  const left = 3 - S.subs.length - subs.length;
  const hint = matchupHint(approach, O.approach);
  const oppChanged = O.approach !== O.openingApproach;
  const subbed = (id: string) => subs.some((s) => s.out === id);
  // Solo los amonestados que seguirán en el campo: ni expulsados ni ya marcados para salir
  const booked = S.yellows.filter((id) => !S.sentOff.includes(id) && !subbed(id));
  const injured = new Set(S.lineup.filter((_id, i) => !S.active[i]));

  // Desgaste: la misma cuenta que aplica el motor al acabar el partido
  const apF = (APPROACHES[S.openingApproach].fatigue + APPROACHES[approach].fatigue) / 2;
  const endFit = (p: Player) => Math.max(30, Math.round(p.fitness - matchFatigue(p, apF, 1)));
  const avgFit = (ids: string[]) => Math.round(ids.reduce((a, id) => a + (find(id)?.fitness ?? 0), 0) / Math.max(1, ids.length));
  const xiNow = onPitch.map((x) => x.id);
  const xiPlanned = xiNow.map((id) => subs.find((s) => s.out === id)?.in ?? id);
  const freshNow = avgFit(xiNow), freshPlanned = avgFit(xiPlanned);

  // Banquillo: disponibles (sin los ya elegidos) y descartados con su motivo
  const sel = onPitch.find((x) => x.id === out && !subbed(x.id));
  const slot = sel ? slots[sel.i] : null;
  const incoming = inn && left > 0 ? find(inn) : undefined;
  const available = benchFor(live, me, side).filter((p) => !subs.some((s) => s.in === p.id)).sort((a, b) =>
    slot ? FIT_ORDER[positionFit(a.pos, slot).fit] - FIT_ORDER[positionFit(b.pos, slot).fit] || effRating(b, slot) - effRating(a, slot) : b.ovr - a.ovr);
  const onField = new Set(xiNow);
  const subbedOut = new Set(S.subs.map((x) => x.out));
  const discarded = me.squad
    .filter((p) => !onField.has(p.id) && !available.some((x) => x.id === p.id) && !subs.some((s) => s.in === p.id))
    .map((p) => ({ p, why: S.sentOff.includes(p.id) ? 'expulsado' : subbedOut.has(p.id) ? 'ya sustituido' : p.out?.kind === 'lesion' ? 'lesionado' : p.out?.kind === 'permiso' ? 'de permiso' : p.out ? 'sancionado' : 'no convocado' }));

  const clear = () => { setOut(''); setInn(''); };
  const addSub = (outId: string, inId: string) => {
    if (left <= 0) return;
    setSubs([...subs, { out: outId, in: inId }]);
    clear();
  };
  // Pizarra: con un suplente elegido entra por ese titular; con otro titular elegido, intercambian el puesto
  const tapPitch = (id: string) => {
    if (incoming) return addSub(id, incoming.id);
    if (sel && sel.id !== id) { setSwaps([...swaps, [sel.id, id]]); return clear(); }
    setInn('');
    setOut(out === id ? '' : id);
  };
  const tapBench = (id: string) => {
    if (sel) return addSub(sel.id, id);
    setOut('');
    setInn(inn === id ? '' : id);
  };
  const posOf = (id: string) => slots[order.indexOf(id)];

  return (
    <section className="halftime" aria-labelledby="ht-title">
      <div className="ht-head">
        <h2 id="ht-title">Vestuario · Descanso</h2>
        <p className="ht-rival">
          <b>{rival.name}:</b>{' '}
          {oppChanged ? <>cambia a <b>{APPROACHES[O.approach].label.toLowerCase()}</b>. </> : <>sigue en {APPROACHES[O.approach].label.toLowerCase()}. </>}
          {O.subs.map((s) => <span key={s.in}>Entra {rival.squad.find((p) => p.id === s.in)?.name} por {rival.squad.find((p) => p.id === s.out)?.name}. </span>)}
        </p>
        <span className="small">Remates {S.shots}-{O.shots} · posesión {Math.round((side === 'home' ? live.possH : 1 - live.possH) * 100)}%</span>
      </div>

      <div className="ht-board">
        <div className="ht-chalk">
          <ChalkBoard formation={S.formation} club={me} players={onPitch} planned={new Map(subs.map((s) => [s.out, find(s.in)!]))} booked={new Set(booked)}
            injured={injured} selected={sel?.id ?? ''} preview={incoming} endFit={endFit} onPick={tapPitch} />
          <p className="ht-legend small">
            <span><i className="legend-bar" aria-hidden="true"><i className="en-keep" /><i className="en-loss" /></i> energía · rayado: lo que perderá hasta el 90'</span>
            <span><i className="ch-card-mini" aria-hidden="true" /> amonestado</span>
          </p>
        </div>

        <div className="ht-bench" aria-live="polite">
          {sel ? (
            <div className="ht-selected">
              <PlayerFace p={sel.p} club={me} size={40} />
              <div>
                <span className="label">Sale · {slots[sel.i]}</span>
                <b>{sel.p.name}</b>
                <span className="small">Energía {sel.p.fitness}% → ~{endFit(sel.p)}% al 90'. {left > 0 ? 'Toca un suplente, u otro titular para intercambiar el puesto.' : 'Toca otro titular para intercambiar el puesto.'}</span>
              </div>
              <button type="button" className="link" onClick={clear}>Cancelar</button>
            </div>
          ) : incoming ? (
            <div className="ht-selected">
              <PlayerFace p={incoming} club={me} size={40} />
              <div>
                <span className="label">Entra · {incoming.pos}</span>
                <b>{incoming.name}</b>
                <span className="small">Toca en la pizarra a quién sustituye: cada ficha muestra cómo encaja en ese puesto.</span>
              </div>
              <button type="button" className="link" onClick={clear}>Cancelar</button>
            </div>
          ) : (
            <p className="ht-prompt">{left > 0 ? 'Toca a un titular o a un suplente para hacer un cambio. Dos titulares seguidos se intercambian el puesto.' : 'Ya no quedan cambios; aún puedes intercambiar el puesto de dos titulares.'}</p>
          )}
          <h3 className="label">{slot ? `Banquillo · para ${slot}` : 'Banquillo'}</h3>
          <ul className="bench-list">
            {available.length === 0 && <li className="small">No queda nadie disponible en el banquillo.</li>}
            {available.map((p) => {
              const fit = slot ? positionFit(p.pos, slot) : null;
              const mine = slot ? Math.round(effRating(p, slot)) : p.ovr;
              const gain = sel && slot ? mine - Math.round(effRating(sel.p, slot)) : 0;
              return (
                <li key={p.id}>
                  <button type="button" className={`bench-card ${fit ? `bc-${fit.fit}` : ''} ${inn === p.id ? 'is-sel' : ''}`} disabled={left <= 0} onClick={() => tapBench(p.id)}
                    aria-pressed={inn === p.id} aria-label={sel ? `Que entre ${p.name} por ${sel.p.name}` : `Elegir a ${p.name} para que entre`}>
                    <PlayerFace p={p} club={me} size={30} />
                    <span className="bc-id"><b>{p.number} · {p.name}</b><small>{p.pos} · media {p.ovr} · energía {p.fitness}%</small></span>
                    {sel && slot && (
                      <span className="bc-gain">
                        <FitTag pos={p.pos} slot={slot} compact />
                        <em className={gain > 0 ? 'pos' : gain < 0 ? 'neg' : ''} title={`Rinde ${mine} en ${slot}`}>{gain > 0 ? `+${gain}` : gain}</em>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {discarded.length > 0 && <p className="ht-off small">No disponibles: {discarded.map(({ p, why }) => `${p.name} (${why})`).join(', ')}.</p>}
        </div>

        <div className="ht-side">
          <fieldset>
            <legend className="label">Planteamiento 2ª parte</legend>
            <div className="seg seg-2x2">
              {(Object.keys(APPROACHES) as Approach[]).map((a) => (
                <button key={a} type="button" className={approach === a ? 'on' : ''} aria-pressed={approach === a} onClick={() => setApproach(a)}>{APPROACHES[a].label}</button>
              ))}
            </div>
            <p className={`scout-hint ${hint.tone} small`}>{hint.text}.</p>
          </fieldset>

          <fieldset>
            <legend className="label">Charla</legend>
            <div className="seg" role="radiogroup" aria-label="Charla">
              {TALKS.map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={talk === id} className={talk === id ? 'on' : ''} onClick={() => setTalk(id)}>{label}</button>
              ))}
            </div>
            <p className="small ht-talk">{TALKS.find(([id]) => id === talk)![2]}</p>
          </fieldset>

          <fieldset>
            <legend className="label">Cambios ({Math.max(0, left)} disponibles)</legend>
            {subs.length === 0 && swaps.length === 0 && <p className="small">Sin cambios todavía.</p>}
            {subs.map((s) => (
              <div key={s.out} className="ht-sub">
                <span><Icon name="arrowDown" size={12} className="neg" /> <b>{name(s.out)}</b> · <Icon name="arrowUp" size={12} className="pos" /> <b>{name(s.in)}</b></span>
                <button type="button" className="link" onClick={() => setSubs(subs.filter((x) => x !== s))}>Quitar</button>
              </div>
            ))}
            {swaps.map((s) => (
              <div key={s.join()} className="ht-sub">
                <span><Icon name="transfers" size={12} /> <b>{name(s[0])}</b> a {posOf(s[0])} · <b>{name(s[1])}</b> a {posOf(s[1])}</span>
                <button type="button" className="link" onClick={() => setSwaps(swaps.filter((x) => x !== s))}>Deshacer</button>
              </div>
            ))}
            {booked.length > 0 && <p className="small ht-booked">Amonestados: {booked.map(name).join(', ')}. Otra amarilla es expulsión.</p>}
            <div className="ht-fresh">
              <span className="label">Frescura del once</span>
              <b>{freshNow}{freshPlanned !== freshNow && <> → {freshPlanned}</>}</b>
              <span className="small">Desde el 60' un once cansado pierde fuelle; {freshPlanned > freshNow ? 'tus cambios lo retrasan.' : 'los cambios de refresco lo retrasan.'}</span>
            </div>
          </fieldset>

          <button className="btn btn-play btn-xl btn-block ht-go" onClick={() => onResume({ approach, talk: talk || undefined, subs, swaps })}>
            <Icon name="play" size={16} /> Reanudar el partido
          </button>
        </div>
      </div>
    </section>
  );
}

function TeamBlock({ club, sub, form }: { club: ClubIdentity; sub?: string; form?: ('W' | 'D' | 'L')[] }) {
  return (
    <div className="md-team">
      <Crest club={club} size={92} />
      <b>{club.name}</b>
      <Shirt club={club} size={30} />
      {sub && <span className="muted small">{sub}</span>}
      {form && <FormChips form={form} />}
    </div>
  );
}

/** Marcador de televisión: escudos, colores de cada club y reloj. */
function Scorebug({ H, A, hg, ag, clock, flash, live, late }: { H: ClubIdentity; A: ClubIdentity; hg: number; ag: number; clock: string; flash: Side | null; live: boolean; late?: boolean }) {
  return (
    <div className={`scorebug ${late ? 'is-late' : ''}`} role="group" aria-label={`${H.name} ${hg}, ${A.name} ${ag}, ${clock}${late ? ', minutos finales' : ''}`}>
      <span className="sb-team" style={clubVars(H)}><Crest club={H} size={30} /><b>{H.short}</b></span>
      <span className={`sb-score ${flash ? 'score-flash' : ''}`} key={`${hg}-${ag}`}><b>{hg}</b><i>-</i><b>{ag}</b></span>
      <span className="sb-team sb-away" style={clubVars(A)}><b>{A.short}</b><Crest club={A} size={30} /></span>
      <span className={`sb-clock ${live ? 'is-live' : ''}`}>{clock}</span>
    </div>
  );
}

/**
 * Retransmisión cenital a 60 fps. React pinta las fichas una vez; cada fotograma solo mueve sus `transform`.
 * El balón sigue `ballFlow` (continuo y determinista); cada jugador persigue su puesto con suavizado y un vaivén propio.
 */
function Broadcast({ r, minute, hold, men, H, A, zone }: { r: MatchResult; minute: number; hold: number; men: Record<Side, number>; H: Club; A: Club; zone: number }) {
  const seed = `${r.home}:${r.away}:${r.md}`;
  const refs = useRef<Record<Side, (SVGGElement | null)[]>>({ home: [], away: [] });
  const ballEl = useRef<SVGGElement>(null);
  const clock = useRef({ minute, start: performance.now(), hold, men });
  useLayoutEffect(() => { clock.current = { minute, start: performance.now(), hold, men }; }, [minute, hold, men]);
  // Posición inicial fija: así un nuevo render por minuto no devuelve las fichas a su sitio entre fotogramas
  const [start] = useState(() => {
    const ball = ballFlow(r.events, minute, seed);
    return { ball, home: teamTargets(H.formation, 'home', 11, ball, true), away: teamTargets(A.formation, 'away', 11, ball, false) };
  });

  useEffect(() => {
    const still = reducedMotion();
    const pos: Record<Side, Spot[]> = { home: [], away: [] };
    const phase = { home: Array.from({ length: 11 }, (_, i) => hashSeed(`${seed}:h${i}`)), away: Array.from({ length: 11 }, (_, i) => hashSeed(`${seed}:a${i}`)) };
    let att: Side = 'home', last = performance.now(), raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const c = clock.current;
      const T = c.minute + Math.min(0.999, (now - c.start) / c.hold);
      const ball = ballFlow(r.events, T, seed);
      att = possessionAt(r.events, T, seed, att);
      const goal = r.events.find((e) => e.type === 'gol' && e.min === Math.floor(T));
      const t = now / 1000, k = 1 - Math.exp(-dt * 7);
      for (const s of ['home', 'away'] as const) {
        const targets = teamTargets((s === 'home' ? H : A).formation, s, c.men[s], ball, att === s, goal?.side === s ? eventSpot(goal, seed) : undefined);
        targets.forEach((tg, i) => {
          // Vaivén de cada jugador: dos ondas con fase propia, más corto en el portero y nulo con movimiento reducido
          const ph = phase[s][i], amp = still ? 0 : i === 0 ? 0.5 : 1.5;
          const x = tg.x + amp * (Math.sin(t * (0.9 + (ph % 7) * 0.12) + ph) * 0.7 + Math.sin(t * 2.1 + ph * 0.37) * 0.3);
          const y = tg.y + amp * (Math.cos(t * (0.8 + (ph % 5) * 0.15) + ph * 1.3) * 0.7 + Math.sin(t * 1.7 + ph) * 0.3);
          const p = (pos[s][i] ??= { x, y });
          p.x += (x - p.x) * k;
          p.y += (y - p.y) * k;
          refs.current[s][i]?.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`);
        });
      }
      ballEl.current?.setAttribute('transform', `translate(${ball.x.toFixed(2)} ${ball.y.toFixed(2)})`);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [r, seed, H, A]);

  return (
    <Pitch night label={`Campo: el balón está en ${['el tercio del local', 'el centro del campo', 'el tercio del visitante'][zone]}`}>
      <rect className="bc-zone" x={zone * 35} y="0" width="35" height="68" />
      {(['home', 'away'] as const).map((s) => {
        const cl = s === 'home' ? H : A;
        return start[s].slice(0, men[s]).map((pt, i) => (
          <g key={`${s}${i}`} ref={(el) => { refs.current[s][i] = el; }} transform={`translate(${pt.x.toFixed(2)} ${pt.y.toFixed(2)})`}>
            <rect x="-1" y="-1" width="2" height="2" fill={cl.colors[0]} stroke={cl.colors[1]} strokeWidth="0.45" />
          </g>
        ));
      })}
      <g ref={ballEl} className="bc-ball" transform={`translate(${start.ball.x.toFixed(2)} ${start.ball.y.toFixed(2)})`}>
        <rect x="-0.8" y="-0.8" width="1.6" height="1.6" fill="#fffdf4" stroke="#16140F" strokeWidth="0.35" />
      </g>
    </Pitch>
  );
}

function Live({ career, r, from, end, pauseAt, atMoment, halftime, onClose }: {
  career: Career; r: MatchResult; from: number; end: number; pauseAt?: number; atMoment?: boolean; halftime?: ReactNode; onClose: () => void;
}) {
  const stopAt = pauseAt ?? end;
  const [minute, setMinute] = useState(from);
  const [speed, setSpeed] = useState<number>(() => loadPrefs().speed);
  const paused = pauseAt !== undefined && minute >= pauseAt;
  const done = pauseAt === undefined && minute >= end;
  const H = clubOf(career, r.home), A = clubOf(career, r.away);
  const tick = 100 / speed; // un partido a x1 dura unos nueve segundos: da tiempo a seguir el balón
  // Los momentos clave congelan el reloj un instante para que el cartel se lea (más corto a más velocidad)
  const here = r.events.filter((e) => e.min === minute);
  const pause = here.some((e) => e.type === 'gol') ? 1600 : here.some((e) => e.type === 'roja') ? 900 : here.some((e) => e.type === 'lesion') ? 700 : 0;
  const hold = Math.max(tick, pause / speed);

  useEffect(() => {
    if (minute >= stopAt) return;
    const t = setTimeout(() => setMinute((m) => m + 1), hold);
    return () => clearTimeout(t);
  }, [minute, hold, stopAt]);

  const shown = r.events.filter((e) => e.min <= minute && e.type !== 'final');
  const hg = shown.filter((e) => e.type === 'gol' && e.side === 'home').length;
  const ag = shown.filter((e) => e.type === 'gol' && e.side === 'away').length;
  const lastGoal = [...shown].reverse().find((e) => e.type === 'gol');
  const flash = lastGoal && minute - lastGoal.min < 4 ? lastGoal.side : null;
  // Expulsión o lesión recientes: su propio cartel, más discreto que el del gol
  const moment = flash ? undefined : [...shown].reverse().find((e) => (e.type === 'roja' || e.type === 'lesion') && minute - e.min < 3);
  // Minutos finales con el marcador ajustado: la retransmisión lo subraya
  const late = !done && !paused && minute >= 85 && Math.abs(hg - ag) <= 1;
  const clock = done ? 'Final' : paused && atMoment ? fmtMin(minute) : paused || (minute === 45 && !atMoment) ? 'Descanso' : fmtMin(Math.max(1, minute));

  // Retransmisión: el tercio del balón (para el resaltado y el lector de pantalla) y los que siguen en el campo
  const ball = ballAt(r.events, minute, `${r.home}:${r.away}:${r.md}`);
  const zone = ball.x < 35 ? 0 : ball.x > 70 ? 2 : 1;
  const reds = (s: Side) => shown.filter((e) => e.type === 'roja' && e.side === s).length;
  const redH = reds('home'), redA = reds('away');
  const men = useMemo(() => ({ home: 11 - redH, away: 11 - redA }), [redH, redA]);

  return (
    <div className="md-wrap bc">
      <div className="md-top">
        <span className="kicker">{matchLabel(career, r)} · {H.stadium}</span>
        {minute < stopAt && (
          <div className="speed" role="group" aria-label="Velocidad">
            {[1, 3, 8].map((s) => <button key={s} className={speed === s ? 'on' : ''} aria-pressed={speed === s} onClick={() => setSpeed(s)}>x{s}</button>)}
            <button onClick={() => setMinute(stopAt)}>{pauseAt === undefined ? 'Final' : atMoment ? 'A la ocasión' : 'Al descanso'}</button>
          </div>
        )}
      </div>

      <Scorebug H={H} A={A} hg={hg} ag={ag} clock={clock} flash={flash} live={!done && !paused} late={late} />
      {r.stats && !paused && !done && (
        <div className="bc-poss" aria-label={`Posesión del partido: ${H.short} ${r.stats.possession[0]} %, ${A.short} ${r.stats.possession[1]} %`}>
          <span>{r.stats.possession[0]} %</span>
          <div className="bc-poss-bar" style={{ ...clubVars(H), ['--poss' as string]: `${r.stats.possession[0]}%` }}><i /></div>
          <span>{r.stats.possession[1]} %</span>
          <em>Posesión</em>
        </div>
      )}
      <Scorers r={r} upto={minute} />

      {paused ? halftime : !done ? (
        <div className="bc-stage">
          <div className={`bc-pitch ${flash ? `goal-now goal-${flash}` : ''}`}>
            <Broadcast r={r} minute={minute} hold={hold} men={men} H={H} A={A} zone={zone} />
            {moment && (
              <div className={`moment-banner mb-${moment.type}`} style={clubVars(moment.side === 'away' ? A : H)} aria-hidden="true">
                <b>{moment.type === 'roja' ? '¡Expulsión!' : 'Lesión'}</b>
                <span>{moment.player} · {(moment.side === 'away' ? A : H).short} · {fmtMin(moment.min)}{moment.type === 'roja' ? ' · con uno menos' : ''}</span>
              </div>
            )}
            {flash && lastGoal && (
              <div className="goal-banner" style={clubVars(flash === 'home' ? H : A)} aria-hidden="true">
                <b>¡GOL!</b>
                <span>{lastGoal.player} · {(flash === 'home' ? H : A).short} · {fmtMin(lastGoal.min)}</span>
              </div>
            )}
          </div>
          <ol className="feed" aria-live="polite">
            {[...shown].reverse().slice(0, 7).map((e, i) => (
              <li key={`${e.min}-${e.type}-${i}`} className={`feed-${e.type} ${e.side ?? ''}`}>
                <span className="feed-min">{fmtMin(e.min)}</span>
                <Icon name={EV_ICON[e.type]} size={15} className={`ev-ico ev-${e.type}`} />
                <span>{commentary(e, e.side === 'home' ? H.name : e.side === 'away' ? A.name : '')}{e.pizarra && <em className="feed-pz">Pizarra</em>}</span>
              </li>
            ))}
            {shown.length === 0 && <li className="muted feed-empty">Rueda el balón en {H.stadium}…</li>}
          </ol>
        </div>
      ) : (
        <Final career={career} r={r} onClose={onClose} />
      )}

      {!paused && <Timeline r={r} upto={minute} end={end} />}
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
  // En una eliminatoria empatada mandan los penaltis
  const pf = r.pens ? (home ? r.pens[0] : r.pens[1]) : 0, pa = r.pens ? (home ? r.pens[1] : r.pens[0]) : 0;
  const res = gf > ga || (r.pens && pf > pa) ? 'win' : gf < ga || (r.pens && pf < pa) ? 'loss' : 'draw';
  const cup = r.comp ? career.cups.find((x) => x.id === r.comp) : undefined;
  const k = cup ? cup.rounds.findIndex((x) => x.ties.some((t) => t.id === r.fixtureId)) : -1;
  const report = career.news.find((n) => n.id === career.lastMatchId);
  const pending = career.narratives.some((n) => n.targetId === career.lastMatchId);
  const side = home ? 'home' : 'away';
  const mine = r.ratings.filter((x) => x.side === side);
  const theirs = r.ratings.filter((x) => x.side !== side).sort((a, b) => b.rating - a.rating).slice(0, 3);
  const myDivision = new Set(career.clubs.filter((x) => x.division === me.division).map((x) => x.id));
  const others = cup && k >= 0
    ? cup.rounds[k].ties.filter((t) => t.id !== r.fixtureId).map((t) => ({ id: t.id, home: t.home, away: t.away, result: t.result }))
    : career.fixtures.filter((f) => f.md === r.md && f.id !== r.fixtureId && myDivision.has(f.home));
  const pos = positionOf(career);
  const s = r.stats;
  const H = clubOf(career, r.home), A = clubOf(career, r.away);
  const verdict = r.pens ? (res === 'win' ? 'Pasa en los penaltis' : 'Fuera en los penaltis') : { win: 'Victoria', draw: 'Empate', loss: 'Derrota' }[res];
  const where = cup && k >= 0
    ? (res === 'win' ? (k === cup.rounds.length - 1 ? `¡Campeón de la ${cup.name}!` : `A ${cup.rounds[k + 1].name.toLowerCase()} de la ${cup.name}`) : `Eliminado de la ${cup.name}`)
    : `${me.name} es ${pos}º en ${DIVISION_NAME[me.division]}`;
  const mvpRating = r.ratings.find((x) => x.id === r.mvp);
  const mvpClub = mvpRating?.side === 'home' ? H : A;
  const mvp = mvpRating && mvpClub.squad.find((p) => p.id === r.mvp);

  return (
    <div className="final">
      <div className={`verdict verdict-${res}`}>
        <b>{verdict}</b>
        <span>{where}{r.pens ? ` · ${pf}-${pa} en los penaltis` : ''}{career.phase === 'season_end' ? ' · Fin de temporada' : career.phase === 'fired' ? ' · La junta tiene algo que decirte' : ''}</span>
        {mvp && (
          <span className="verdict-mvp">
            <PlayerFace p={mvp} club={mvpClub} size={40} />
            <span><span className="label">MVP</span><b>{mvp.name}</b></span>
          </span>
        )}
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
            <h3 className="label">{cup ? 'Resto de la ronda' : 'Resto de la jornada'}</h3>
            <ul className="fixture-list compact">
              {others.map((f) => {
                const h = clubOf(career, f.home), a = clubOf(career, f.away);
                return (
                  <li key={f.id}>
                    <span className="fx-team fx-home">{h.short} <Crest club={h} size={18} /></span>
                    <b className="fx-score">{f.result ? `${f.result.hg} - ${f.result.ag}${'pens' in f.result && f.result.pens ? ' (p)' : ''}` : '–'}</b>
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
