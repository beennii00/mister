import type { Career, Club } from '../game/types';
import { LEAGUE_NAME } from '../game/data';
import { club as clubOf, hasPlayed, nextFixture, objectiveLabel, positionLabel, positionOf, table, totalMatchdays, userClub } from '../game/league';
import { APPROACHES, autoLineup, lineupPlayers, teamIndex, type TeamIndex } from '../game/team';
import { fmtMoney, teamMorale } from '../game/common';
import { activePromises, countdown } from '../game/promises';
import { CHALLENGES } from '../game/progression';
import type { Screen } from './Shell';
import { AiBadge, Crest, FormChips, Icon, Meter, PressSeal, seasonLabel, type AiState } from './kit';
import { PlayerFace, Stadium } from './art';
import { dangerMan, matchupHint } from './Matchday';

const NEWS_LABEL: Record<string, string> = {
  cronica: 'Crónica', mercado: 'Mercado', junta: 'Junta', vestuario: 'Vestuario', liga: 'Liga', rumor: 'Rumor',
  prensa: 'Prensa', temporada: 'Temporada', cantera: 'Cantera', finanzas: 'Finanzas',
};
export { NEWS_LABEL };

export function idxFor(c: Career, cl: Club): TeamIndex {
  if (cl.id === c.clubId) return teamIndex(lineupPlayers(cl.squad, c.lineup), cl.formation);
  return teamIndex(lineupPlayers(cl.squad, autoLineup(cl.squad, cl.formation)), cl.formation);
}

export function Compare({ a, b, label, fmt = (v: number) => v.toFixed(0) }: { a: number; b: number; label: string; fmt?: (v: number) => string }) {
  const tot = a + b || 1;
  return (
    <div className="cmp">
      <span className={`cmp-v ${a >= b ? 'lead' : ''}`}>{fmt(a)}</span>
      <div className="cmp-mid">
        <span className="cmp-label">{label}</span>
        <div className="cmp-bar"><i className="cmp-a" style={{ width: `${(a / tot) * 100}%` }} /><i className="cmp-b" style={{ width: `${(b / tot) * 100}%` }} /></div>
      </div>
      <span className={`cmp-v ${b > a ? 'lead' : ''}`}>{fmt(b)}</span>
    </div>
  );
}

/** Lo que dice el palco según la confianza: la cita de portada cuando la noticia no trae una. */
function boardQuote(c: Career, club: string): { text: string; by: string } {
  const conf = c.board.confidence;
  if (c.credibility < 50) return { text: 'En esta casa la palabra se cumple. El míster lo sabe y lo sabrá.', by: `Presidencia del ${club}` };
  const text = conf >= 70 ? 'El proyecto va en la dirección correcta. El míster tiene toda nuestra confianza.'
    : conf >= 45 ? 'Confiamos en el trabajo del cuerpo técnico, pero el objetivo no se negocia.'
      : conf >= 30 ? 'Los resultados tienen que llegar ya. La paciencia de esta casa tiene un límite.'
        : 'Nadie está por encima del club. Tampoco el entrenador.';
  return { text, by: `Presidencia del ${club}` };
}

export function Dashboard({ career, go, onPlay, onQuickSim, ai }: { career: Career; go: (s: Screen) => void; onPlay: () => void; onQuickSim: () => void; ai: AiState }) {
  const me = userClub(career);
  const tbl = table(career);
  const pos = positionOf(career);
  const fx = nextFixture(career);
  const opp = fx ? clubOf(career, fx.home === career.clubId ? fx.away : fx.home) : null;
  const home = fx?.home === career.clubId;
  const myIdx = idxFor(career, me);
  const oppIdx = opp ? idxFor(career, opp) : null;
  const target = career.board.target;
  const onTrack = pos <= target;
  const lead = career.news[0];
  const others = career.news.slice(1, 4);
  const upcoming = career.fixtures.filter((f) => f.md >= career.md && (f.home === me.id || f.away === me.id)).slice(fx ? 1 : 0, (fx ? 1 : 0) + 3);
  const morale = teamMorale(me.squad);
  const injured = me.squad.filter((p) => p.out).length;
  const quote = lead?.quote ?? boardQuote(career, me.name);
  const total = totalMatchdays(career);
  const pendingDecision = career.events.length > 0 && !career.pendingMatch;

  // Clasificación resumida: cinco filas centradas en tu puesto
  const from = Math.min(Math.max(0, pos - 3), Math.max(0, tbl.length - 5));
  const shown = tbl.map((r, i) => ({ ...r, pos: i + 1 })).slice(from, from + 5);
  const vows = activePromises(career);

  return (
    <div className="portada">
      {career.offers.length > 0 && (
        <button className="alert-bar" onClick={() => go('fichajes')}>
          <Icon name="transfers" size={16} />
          <span><b>{career.offers.length} {career.offers.length === 1 ? 'oferta' : 'ofertas'}</b> por tus jugadores esperan respuesta</span>
          <span className="alert-go">Revisar</span>
        </button>
      )}

      <header className="pt-mast">
        <span className="pt-mast-side">Temporada {seasonLabel(career.year)} · Jornada {Math.min(career.md, total)} de {total}</span>
        <h2 className="pt-mast-name">Gaceta de {me.city}</h2>
        <span className="pt-mast-side pt-right">{LEAGUE_NAME} · Edición del míster {career.manager}</span>
        <p className="pt-imprint"><PressSeal ai={ai} /></p>
      </header>

      <div className="pt-front">
        <article className="pt-lead">
          {lead ? (
            <>
              <span className="pt-kicker">{NEWS_LABEL[lead.kind]} · Jornada {lead.md} <AiBadge ai={lead.ai} /></span>
              <h3 className="pt-headline">{lead.title}</h3>
              <p className="pt-standfirst">{lead.body.split('\n\n')[0]}</p>
            </>
          ) : (
            <>
              <span className="pt-kicker">Portada</span>
              <h3 className="pt-headline">Arranca la era de {career.manager} en {me.name}</h3>
            </>
          )}
          <blockquote className="pt-quote">
            <p>«{quote.text}»</p>
            <cite>{quote.by}</cite>
          </blockquote>
          <button className="link" onClick={() => go('noticias')}>Leer en la sala de prensa <Icon name="arrowUp" size={12} className="rot90" /></button>
          {others.length > 0 && (
            <ul className="pt-also" aria-label="También en la Gaceta">
              {others.slice(0, 3).map((n) => (
                <li key={n.id}>
                  <button onClick={() => go('noticias')}>
                    <span className="pt-brief-kind">{NEWS_LABEL[n.kind]} <AiBadge ai={n.ai} /></span>
                    <b>{n.title}</b>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </article>

        <aside className="poster" aria-label="Próxima jornada">
          {fx && opp && oppIdx ? (
            <>
              <Stadium club={home ? me : opp} className="poster-stadium" />
              <div className="poster-head"><span>Próxima jornada</span><b>J{fx.md}</b></div>
              <div className="poster-teams">
                {[home ? me : opp, home ? opp : me].map((cl, i) => (
                  <div key={cl.id} className="poster-team">
                    <Crest club={cl} size={78} />
                    <b>{cl.name}</b>
                    <span>{positionLabel(career, cl.id)} · <FormChips form={tbl.find((r) => r.clubId === cl.id)!.form} /></span>
                    {i === 0 && <span className="poster-vs" aria-hidden="true">vs</span>}
                  </div>
                ))}
              </div>
              <p className="poster-venue">{home ? me.stadium : opp.stadium} · {home ? 'En casa' : 'A domicilio'}</p>
              <div className="poster-cmp">
                <Compare label="Ataque" a={home ? myIdx.atk : oppIdx.atk} b={home ? oppIdx.atk : myIdx.atk} />
                <Compare label="Medio" a={home ? myIdx.mid : oppIdx.mid} b={home ? oppIdx.mid : myIdx.mid} />
                <Compare label="Defensa" a={home ? myIdx.def : oppIdx.def} b={home ? oppIdx.def : myIdx.def} />
              </div>
              <Scout career={career} opp={opp} />
              <div className="poster-cta">
                <button className={`btn btn-xl ${pendingDecision ? 'btn-pending' : 'btn-play'}`} onClick={onPlay}>
                  {career.pendingMatch ? <><Icon name="play" size={16} /> Continuar partido</> : pendingDecision ? <><Icon name="alert" size={18} /> Decisión pendiente</> : <><Icon name="play" size={16} /> Jugar partido</>}
                </button>
                {!career.events.length && !career.pendingMatch && (
                  <button className="link" onClick={onQuickSim}><Icon name="bolt" size={14} /> Simular hasta la próxima decisión</button>
                )}
              </div>
              <p className="poster-stub" aria-hidden="true"><span>Entrada · Tribuna</span><span>Fila {fx.md} · Asiento {String(career.seed % 97).padStart(2, '0')}</span></p>
            </>
          ) : (
            <p className="poster-empty">Temporada completada</p>
          )}
        </aside>
      </div>

      <div className="pt-cols">
        <section className="pt-col" aria-labelledby="pt-tbl">
          <h4 id="pt-tbl" className="pt-col-head">Clasificación <button className="link" onClick={() => go('liga')}>Completa</button></h4>
          <table className="pt-table">
            <thead><tr><th>#</th><th>Club</th><th className="num">PJ</th><th className="num">DG</th><th className="num">Pts</th></tr></thead>
            <tbody>
              {shown.map((r) => {
                const cl = clubOf(career, r.clubId);
                return (
                  <tr key={r.clubId} className={r.clubId === me.id ? 'me' : ''}>
                    <td className={`pos-cell zone-${r.pos === 1 ? 'champ' : r.pos <= 4 ? 'eu' : r.pos > tbl.length - 2 ? 'rel' : 'mid'}`}>{r.p ? r.pos : '–'}</td>
                    <td className="club-cell"><Crest club={cl} size={18} /> <span>{cl.name}</span></td>
                    <td className="num">{r.p}</td>
                    <td className="num">{r.gd > 0 ? `+${r.gd}` : r.gd}</td>
                    <td className="num"><b>{r.pts}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className="pt-col" aria-labelledby="pt-club">
          <h4 id="pt-club" className="pt-col-head">El club</h4>
          <p className="pt-goal">
            <b>{objectiveLabel(target)}</b>
            <span className={!hasPlayed(career) ? 'muted' : onTrack ? 'pos' : pos <= target + 2 ? '' : 'neg'}>
              {hasPlayed(career) ? `${pos}º · ${onTrack ? 'en línea' : pos <= target + 2 ? 'cerca' : 'lejos'}` : 'Por empezar'}
            </span>
          </p>
          <dl className="pt-meters">
            <div><dt>Junta</dt><dd>{Math.round(career.board.confidence)}</dd><Meter value={career.board.confidence} tone="auto" compact /></div>
            <div><dt>Vestuario</dt><dd>{morale}</dd><Meter value={morale} tone="auto" compact /></div>
            <div><dt>Afición</dt><dd>{Math.round(career.fans)}</dd><Meter value={career.fans} tone="auto" compact /></div>
            <div><dt>Tu palabra</dt><dd>{Math.round(career.credibility)}</dd><Meter value={career.credibility} tone="auto" compact /></div>
          </dl>
          {vows.length > 0 && (
            <ul className="vows" aria-label="Promesas en curso">
              {vows.map((v) => <li key={v.id} className="vow vow-pending"><span className="vow-mark" aria-hidden="true">✎</span><span>{countdown(career, v)}</span></li>)}
            </ul>
          )}
          {(injured > 0 || career.mods.loanLeft > 0) && (
            <p className="small neg">
              {injured > 0 && <>{injured} {injured === 1 ? 'baja' : 'bajas'}</>}
              {injured > 0 && career.mods.loanLeft > 0 && ' · '}
              {career.mods.loanLeft > 0 && <>Préstamo {fmtMoney(-career.mods.loanPerMd)} × {career.mods.loanLeft}</>}
            </p>
          )}
        </section>

        <section className="pt-col" aria-labelledby="pt-next">
          <h4 id="pt-next" className="pt-col-head">Próximas jornadas</h4>
          <ul className="res-list">
            {upcoming.length === 0 && <li className="muted small">Sin más partidos esta temporada.</li>}
            {upcoming.map((f) => {
              const h = f.home === me.id;
              const o = clubOf(career, h ? f.away : f.home);
              return (
                <li key={f.id}>
                  <span className="md-chip">J{f.md}</span>
                  <span className="res-opp"><Crest club={o} size={16} /> {h ? '' : '@ '}{o.name}</span>
                </li>
              );
            })}
          </ul>
          <h4 className="pt-col-head pt-gap">Retos <button className="link" onClick={() => go('logros')}>Legado</button></h4>
          <ul className="res-list">
            {career.challenges.map((ch) => {
              const d = CHALLENGES.find((x) => x.id === ch.id)!;
              const prog = Math.min(ch.target, d.progress(career));
              return (
                <li key={ch.id} className={ch.done ? 'goal-done' : ''} title={`Recompensa: ${d.reward(career)}`}>
                  <span className="res-opp">{d.label(ch.target)}</span>
                  <b className="res-score">{ch.done ? <Icon name="check" size={14} /> : `${prog}/${ch.target}`}</b>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Informe del rival en el cartel: estilo, encaje con tu plan y su hombre peligroso. */
function Scout({ career, opp }: { career: Career; opp: Club }) {
  const me = userClub(career);
  const hint = matchupHint(me.approach, opp.style);
  const danger = dangerMan(opp);
  return (
    <div className="poster-scout">
      <h4>Informe del rival</h4>
      <p>Suele jugar <b>{APPROACHES[opp.style].label.toLowerCase()}</b> · {opp.formation}</p>
      <p className={`scout-hint ${hint.tone}`}>Tu plan ({APPROACHES[me.approach].label.toLowerCase()}): {hint.text}.</p>
      {danger && (
        <div className="danger">
          <PlayerFace p={danger} club={opp} size={40} />
          <span>Peligro: <b>{danger.name}</b><br /><span className="small">{danger.pos} · {danger.ovr} de media</span></span>
        </div>
      )}
    </div>
  );
}
