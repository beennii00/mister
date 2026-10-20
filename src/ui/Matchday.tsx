import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { Approach, Career, Club, ClubIdentity, HalftimeChange, LiveMatch, MatchEvent, MatchResult, Player } from '../game/types';
import { DIVISION_NAME } from '../game/data';
import { club as clubOf, fixtureLabel, nextFixture, positionLabel, positionOf, table, userClub, userDivision } from '../game/league';
import { APPROACHES, FIT_ORDER, FORMATIONS, MATCHUP, autoLineup, effRating, lineupPlayers, positionFit } from '../game/team';
import { benchFor } from '../game/sim';
import { matchFatigue, userSide } from '../game/career';
import { stadiumLevel } from '../game/club';
import { Compare, idxFor } from './Dashboard';
import { AiBadge, Crest, FitTag, FormChips, Icon, Ovr, Rating, fmtMin } from './kit';
import { Pitch, PlayerFace, Shirt, Stadium, ballAt, shapeOnPitch, type Side } from './art';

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

const TACTIC_PILL = { pos: '▲ Ventaja táctica', neu: '═ Duelo igualado', neg: '▼ Desventaja táctica' } as const;

/** El rival en una línea (estilo, sistema y su hombre peligroso) y el encaje de tu plan en una píldora. */
export function RivalBrief({ mine, opp }: { mine: Approach; opp: Club }) {
  const hint = matchupHint(mine, opp.style);
  const danger = dangerMan(opp);
  return (
    <div className="rival-brief">
      <span className={`tac-pill tac-${hint.tone}`} title={hint.text}>{TACTIC_PILL[hint.tone]}</span>
      <p className="rival-line">
        Rival: {APPROACHES[opp.style].label} · {opp.formation}
        {danger && <><span className="rival-sep" aria-hidden="true">|</span><span title={`Su jugador más peligroso: ${danger.name}`}>★ {danger.name.split(' ').slice(-1)[0]} ({danger.pos}, {danger.ovr})</span></>}
      </p>
    </div>
  );
}

/** Racha de un club en su propia liga (los rivales europeos no tienen). */
export function formOf(career: Career, id: string) {
  const cl = career.clubs.find((x) => x.id === id);
  return cl ? table(career, cl.division).find((r) => r.clubId === id)?.form ?? [] : [];
}

/** «Jornada 5 · Primera» o «Copa Meridional · Cuartos» para un partido ya empezado o jugado. */
function matchLabel(career: Career, r: Pick<MatchResult, 'fixtureId' | 'md' | 'comp'>): string {
  if (!r.comp) return `Jornada ${r.md} · ${DIVISION_NAME[userDivision(career)]}`;
  const cup = career.cups.find((x) => x.id === r.comp);
  const round = cup?.rounds.find((x) => x.ties.some((t) => t.id === r.fixtureId));
  return `${cup?.name ?? 'Copa'} · ${round?.name ?? ''}`;
}

/** El jugador más peligroso del once probable del rival. */
export function dangerMan(opp: Club): Player | undefined {
  return lineupPlayers(opp.squad, autoLineup(opp.squad, opp.formation)).filter((p): p is Player => !!p).sort((a, b) => b.ovr - a.ovr)[0];
}

const clubVars = (c: Pick<ClubIdentity, 'colors'>) => ({ ['--ca' as string]: c.colors[0], ['--cb' as string]: c.colors[1] }) as CSSProperties;

export function Matchday({ career, result, onKickoff, onResume, onClose, onTactics }: {
  career: Career; result: MatchResult | null; onKickoff: () => void; onResume: (c: HalftimeChange) => void; onClose: () => void; onTactics: () => void;
}) {
  const pending = career.pendingMatch;
  let body: ReactNode;
  if (result) {
    body = <Live key="h2" career={career} r={result} from={45} end={result.events[result.events.length - 1].min} onClose={onClose} />;
  } else if (pending) {
    const live = pending.live;
    const firstHalf = { events: live.events, home: live.home.clubId, away: live.away.clubId, md: live.meta.md, fixtureId: live.meta.fixtureId, comp: live.meta.comp } as MatchResult;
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
      <div className="md-cta">
        <button className="btn btn-play btn-xl" onClick={onKickoff}><Icon name="play" size={16} /> ¡Al campo!</button>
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

/** Pizarra del vestuario: el once sobre el encerado, con retrato, dorsal, energía y tarjetas. */
function ChalkBoard({ formation, club, players, planned, booked, injured, selected, endFit, onPick }: {
  formation: Club['formation']; club: Club; players: OnPitch[]; planned: Map<string, Player>; booked: Set<string>; injured: Set<string>;
  selected: string; endFit: (p: Player) => number; onPick?: (id: string) => void;
}) {
  const slots = FORMATIONS[formation];
  return (
    <div className="chalk-pitch" role="group" aria-label="Pizarra con tu once">
      <i className="ch-half" /><i className="ch-circle" /><i className="ch-box ch-box-top" /><i className="ch-box ch-box-bot" />
      {players.map(({ id, p, i }) => {
        const sub = planned.get(id);
        const shown = sub ?? p;
        const end = endFit(p);
        const tone = sub ? 'in' : injured.has(id) || p.fitness < 65 ? 'red' : p.fitness < 80 ? 'amber' : 'ok';
        const label = sub
          ? `Entra ${sub.name} por ${p.name}, ${slots[i].pos}`
          : `${p.name}, ${slots[i].pos}, energía ${p.fitness}%, acabaría en ${end}%${booked.has(id) ? ', amonestado' : ''}${injured.has(id) ? ', lesionado' : ''}`;
        return (
          <button key={id} type="button" className={`chalk-token ch-${tone} ${selected === id ? 'is-sel' : ''}`} style={{ left: `${slots[i].x}%`, top: `${100 - slots[i].y}%` }}
            onClick={() => onPick?.(id)} disabled={!onPick || !!sub} aria-pressed={selected === id} aria-label={onPick && !sub ? `Cambiar a ${label}` : label} title={label}>
            <span className="ct-face">
              <PlayerFace p={shown} club={club} size={30} />
              <b className="ct-num">{shown.number}</b>
              {booked.has(id) && !sub && <i className="ch-card" aria-hidden="true" />}
              {injured.has(id) && !sub && <i className="ch-inj" aria-hidden="true">✚</i>}
              {sub && <i className="ch-arrow" aria-hidden="true">↑</i>}
            </span>
            <span className="chk-name">{shown.name.split(' ').slice(-1)[0]}</span>
            {!sub && <Energy now={p.fitness} end={end} />}
          </button>
        );
      })}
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
  const slots = FORMATIONS[S.formation].map((x) => x.pos);
  const find = (id: string) => me.squad.find((p) => p.id === id);
  const name = (id: string) => find(id)?.name ?? '?';
  const onPitch: OnPitch[] = S.lineup.map((id, i) => ({ id, i, p: find(id)! })).filter(({ id, p }) => p && !S.sentOff.includes(id));
  const left = 3 - S.subs.length - subs.length;
  const hint = matchupHint(approach, O.approach);
  const oppChanged = O.approach !== O.openingApproach;
  // Solo los amonestados que seguirán en el campo: ni expulsados ni ya marcados para salir
  const booked = S.yellows.filter((id) => !S.sentOff.includes(id) && !subs.some((s) => s.out === id));
  const injured = new Set(S.lineup.filter((_id, i) => !S.active[i]));

  // Desgaste: la misma cuenta que aplica el motor al acabar el partido
  const apF = (APPROACHES[S.openingApproach].fatigue + APPROACHES[approach].fatigue) / 2;
  const endFit = (p: Player) => Math.max(30, Math.round(p.fitness - matchFatigue(p, apF, 1)));
  const avgFit = (ids: string[]) => Math.round(ids.reduce((a, id) => a + (find(id)?.fitness ?? 0), 0) / Math.max(1, ids.length));
  const xiNow = onPitch.map((x) => x.id);
  const xiPlanned = xiNow.map((id) => subs.find((s) => s.out === id)?.in ?? id);
  const freshNow = avgFit(xiNow), freshPlanned = avgFit(xiPlanned);

  // Banquillo: disponibles (sin los ya elegidos) y descartados con su motivo
  const sel = onPitch.find((x) => x.id === out && !subs.some((s) => s.out === x.id));
  const slot = sel ? slots[sel.i] : null;
  const available = benchFor(live, me, side).filter((p) => !subs.some((s) => s.in === p.id)).sort((a, b) =>
    slot ? FIT_ORDER[positionFit(a.pos, slot).fit] - FIT_ORDER[positionFit(b.pos, slot).fit] || effRating(b, slot) - effRating(a, slot) : b.ovr - a.ovr);
  const onField = new Set(xiNow);
  const subbedOut = new Set(S.subs.map((x) => x.out));
  const discarded = me.squad
    .filter((p) => !onField.has(p.id) && !available.some((x) => x.id === p.id) && !subs.some((s) => s.in === p.id))
    .map((p) => ({ p, why: S.sentOff.includes(p.id) ? 'Expulsado' : subbedOut.has(p.id) ? 'Ya sustituido' : p.out?.kind === 'lesion' ? 'Lesionado' : p.out ? 'Sancionado' : 'No convocado' }));

  const pick = (id: string) => setOut(out === id ? '' : id);
  const addSub = (inId: string) => {
    if (!sel || left <= 0) return;
    setSubs([...subs, { out: sel.id, in: inId }]);
    setOut('');
  };

  return (
    <section className="halftime" aria-labelledby="ht-title">
      <div className="ht-head">
        <h2 id="ht-title">Vestuario · Descanso</h2>
        <span className="small">Remates {S.shots}-{O.shots} · posesión {Math.round((side === 'home' ? live.possH : 1 - live.possH) * 100)}%</span>
      </div>
      <p className="ht-rival">
        <b>{rival.name}:</b>{' '}
        {oppChanged ? <>cambia a <b>{APPROACHES[O.approach].label.toLowerCase()}</b>. </> : <>sigue en {APPROACHES[O.approach].label.toLowerCase()}. </>}
        {O.subs.map((s) => <span key={s.in}>Entra {rival.squad.find((p) => p.id === s.in)?.name} por {rival.squad.find((p) => p.id === s.out)?.name}. </span>)}
      </p>

      <div className="ht-board">
        <div className="ht-chalk">
          <ChalkBoard formation={S.formation} club={me} players={onPitch} planned={new Map(subs.map((s) => [s.out, find(s.in)!]))} booked={new Set(booked)}
            injured={injured} selected={sel?.id ?? ''} endFit={endFit} onPick={left > 0 ? pick : undefined} />
          <p className="ht-legend small">
            <span><i className="legend-bar" aria-hidden="true"><i className="en-keep" /><i className="en-loss" /></i> energía · rayado: lo que perderá hasta el 90'</span>
            <span><i className="ch-card-mini" aria-hidden="true" /> amonestado</span>
          </p>
        </div>

        <div className="ht-bench" aria-live="polite">
          {sel ? (
            <div className="ht-selected">
              <PlayerFace p={sel.p} club={me} size={48} />
              <div>
                <span className="label">Sale</span>
                <b>{sel.p.name}</b>
                <span className="small">{slots[sel.i]} · energía {sel.p.fitness}% → ~{endFit(sel.p)}% al 90'{booked.includes(sel.id) ? ' · amonestado' : ''}{injured.has(sel.id) ? ' · lesionado' : ''}</span>
              </div>
              <button type="button" className="link" onClick={() => setOut('')}>Cancelar</button>
            </div>
          ) : (
            <p className="ht-prompt">{left > 0 ? 'Toca a un jugador de la pizarra para ver quién puede sustituirle.' : 'Ya no quedan cambios.'}</p>
          )}
          <h3 className="label">{slot ? `Banquillo · para ${slot}` : 'Banquillo'}</h3>
          <ul className="bench-list">
            {available.length === 0 && <li className="small">No queda nadie disponible en el banquillo.</li>}
            {available.map((p) => {
              const fit = slot ? positionFit(p.pos, slot) : null;
              const mine = slot ? Math.round(effRating(p, slot)) : p.ovr;
              const theirs = sel && slot ? Math.round(effRating(sel.p, slot)) : 0;
              const gain = mine - theirs;
              return (
                <li key={p.id}>
                  <button type="button" className={`bench-card ${fit ? `bc-${fit.fit}` : ''}`} disabled={!sel || left <= 0} onClick={() => addSub(p.id)}
                    aria-label={sel ? `Que entre ${p.name} por ${sel.p.name}` : p.name}>
                    <PlayerFace p={p} club={me} size={34} />
                    <span className="bc-id"><b>{p.number} · {p.name}</b><small>{p.pos} · media {p.ovr}</small></span>
                    {slot && <FitTag pos={p.pos} slot={slot} />}
                    <span className="bc-cmp">
                      <span>Energía <b>{p.fitness}%</b>{sel && <> vs {sel.p.fitness}%</>}</span>
                      {sel && <span>Rinde <b>{mine}</b> vs {theirs} <em className={gain > 0 ? 'pos' : gain < 0 ? 'neg' : ''}>{gain > 0 ? `+${gain}` : gain}</em></span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {discarded.length > 0 && (
            <>
              <h3 className="label">No disponibles</h3>
              <ul className="bench-list">
                {discarded.map(({ p, why }) => (
                  <li key={p.id}>
                    <span className="bench-card is-off">
                      <PlayerFace p={p} club={me} size={28} />
                      <span className="bc-id"><b>{p.name}</b><small>{p.pos} · {why}</small></span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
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
          {subs.length === 0 && <p className="small">Sin cambios todavía.</p>}
          {subs.map((s) => (
            <div key={s.out} className="ht-sub">
              <span><Icon name="arrowDown" size={12} className="neg" /> <b>{name(s.out)}</b> · <Icon name="arrowUp" size={12} className="pos" /> <b>{name(s.in)}</b></span>
              <button type="button" className="link" onClick={() => setSubs(subs.filter((x) => x !== s))}>Quitar</button>
            </div>
          ))}
          {booked.length > 0 && <p className="small ht-booked">Amonestados: {booked.map(name).join(', ')}. Otra amarilla es expulsión.</p>}
          <div className="ht-fresh">
            <span className="label">Frescura del once</span>
            <b>{freshNow}{freshPlanned !== freshNow && <> → {freshPlanned}</>}</b>
            <span className="small">Desde el 60' un once cansado pierde fuelle; {freshPlanned > freshNow ? 'tus cambios lo retrasan.' : 'los cambios de refresco lo retrasan.'}</span>
          </div>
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
function Scorebug({ H, A, hg, ag, clock, flash, live }: { H: ClubIdentity; A: ClubIdentity; hg: number; ag: number; clock: string; flash: Side | null; live: boolean }) {
  return (
    <div className="scorebug" role="group" aria-label={`${H.name} ${hg}, ${A.name} ${ag}, ${clock}`}>
      <span className="sb-team" style={clubVars(H)}><Crest club={H} size={30} /><b>{H.short}</b></span>
      <span className={`sb-score ${flash ? 'score-flash' : ''}`} key={`${hg}-${ag}`}><b>{hg}</b><i>-</i><b>{ag}</b></span>
      <span className="sb-team sb-away" style={clubVars(A)}><b>{A.short}</b><Crest club={A} size={30} /></span>
      <span className={`sb-clock ${live ? 'is-live' : ''}`}>{clock}</span>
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
  const tick = 70 / speed;
  // Un gol congela el reloj un momento para que el cartel se vea (más corto a más velocidad)
  const hold = r.events.some((e) => e.type === 'gol' && e.min === minute) ? Math.max(tick, 1600 / speed) : tick;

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
  const clock = done ? 'Final' : paused || minute === 45 ? 'Descanso' : fmtMin(Math.max(1, minute));

  // Retransmisión: balón y bloques de cada equipo, deterministas a partir del partido
  const seed = `${r.home}:${r.away}:${r.md}`;
  const ball = ballAt(r.events, minute, seed);
  const men = (s: Side) => 11 - shown.filter((e) => e.type === 'roja' && e.side === s).length;
  const glide = { transition: `transform ${Math.round(tick)}ms linear` };
  const zone = ball.x < 35 ? 0 : ball.x > 70 ? 2 : 1;

  return (
    <div className="md-wrap bc">
      <div className="md-top">
        <span className="kicker">{matchLabel(career, r)} · {H.stadium}</span>
        {minute < stopAt && (
          <div className="speed" role="group" aria-label="Velocidad">
            {[1, 3, 8].map((s) => <button key={s} className={speed === s ? 'on' : ''} aria-pressed={speed === s} onClick={() => setSpeed(s)}>x{s}</button>)}
            <button onClick={() => setMinute(stopAt)}>{pauseAt !== undefined ? 'Al descanso' : 'Final'}</button>
          </div>
        )}
      </div>

      <Scorebug H={H} A={A} hg={hg} ag={ag} clock={clock} flash={flash} live={!done && !paused} />
      <Scorers r={r} upto={minute} />

      {paused ? halftime : !done ? (
        <div className="bc-stage">
          <div className={`bc-pitch ${flash ? `goal-now goal-${flash}` : ''}`}>
            <Pitch night label={`Campo: el balón está en ${['el tercio del local', 'el centro del campo', 'el tercio del visitante'][zone]}`}>
              <rect className="bc-zone" x={zone * 35} y="0" width="35" height="68" />
              {(['home', 'away'] as Side[]).map((s) => {
                const cl = s === 'home' ? H : A;
                return shapeOnPitch(cl.formation, s, ball.x, men(s)).map((pt, i) => (
                  <g key={`${s}${i}`} style={{ ...glide, transform: `translate(${pt.x}px, ${pt.y}px)` }}>
                    <rect x="-1" y="-1" width="2" height="2" fill={cl.colors[0]} stroke={cl.colors[1]} strokeWidth="0.45" />
                  </g>
                ));
              })}
              <g className="bc-ball" style={{ ...glide, transform: `translate(${ball.x}px, ${ball.y}px)` }}>
                <rect x="-0.8" y="-0.8" width="1.6" height="1.6" fill="#fffdf4" stroke="#16140F" strokeWidth="0.35" />
              </g>
            </Pitch>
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
                <span>{commentary(e, e.side === 'home' ? H.name : e.side === 'away' ? A.name : '')}</span>
              </li>
            ))}
            {shown.length === 0 && <li className="muted feed-empty">Rueda el balón en {H.stadium}…</li>}
          </ol>
        </div>
      ) : (
        <Final career={career} r={r} onClose={onClose} />
      )}

      <Timeline r={r} upto={minute} end={end} />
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
