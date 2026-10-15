import type { Career, Club } from '../game/types';
import { CLUB_TRAIT, LEAGUE_NAME } from '../game/data';
import { club as clubOf, hasPlayed, nextFixture, objectiveLabel, positionLabel, positionOf, table, totalMatchdays, userClub } from '../game/league';
import { APPROACHES, autoLineup, lineupPlayers, teamIndex, type TeamIndex } from '../game/team';
import { fmtMoney, teamMorale, wageBill } from '../game/common';
import { CHALLENGES } from '../game/progression';
import type { Screen } from './Shell';
import { AiBadge, Crest, FormChips, Icon, Meter, PressSeal, seasonLabel, type AiState } from './kit';
import { PlayerFace, Stadium } from './art';
import { dangerMan, matchupHint } from './Matchday';
import { PalabraBlock } from './Palabra';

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
  const myRow = tbl.find((r) => r.clubId === me.id)!;
  const target = career.board.target;
  const onTrack = pos <= target;
  const lead = career.news[0];
  const others = career.news.slice(1, 4);
  const recent = [...career.results].reverse().slice(0, 4);
  const upcoming = career.fixtures.filter((f) => f.md >= career.md && (f.home === me.id || f.away === me.id)).slice(fx ? 1 : 0, 4);
  const morale = teamMorale(me.squad);
  const injured = me.squad.filter((p) => p.out).length;
  const quote = lead?.quote ?? boardQuote(career, me.name);
  const total = totalMatchdays(career);
  const pendingDecision = career.events.length > 0 && !career.pendingMatch;

  // Columna de clasificación: líder + entorno del usuario + colista
  const around = tbl.map((r, i) => ({ ...r, pos: i + 1 })).filter((r) => r.pos <= 2 || Math.abs(r.pos - pos) <= 2 || r.pos === tbl.length);
  const shown = [...new Map(around.map((r) => [r.clubId, r])).values()].slice(0, 7);

  // Evolución de caja por jornada
  const byMd = new Map<string, number>();
  for (const l of career.ledger) byMd.set(`${l.season}-${String(l.md).padStart(2, '0')}`, (byMd.get(`${l.season}-${String(l.md).padStart(2, '0')}`) ?? 0) + l.amount);
  const keys = [...byMd.keys()].sort().slice(-12);
  let run = career.balance;
  const series = [...keys].reverse().map((k) => { const v = run; run -= byMd.get(k)!; return v; }).reverse();
  series.unshift(run);
  const lastNet = keys.length ? byMd.get(keys[keys.length - 1])! : 0;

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

        <section className="pt-col" aria-labelledby="pt-term">
          <h4 id="pt-term" className="pt-col-head">El termómetro</h4>
          <div className="pt-standing">
            <span className="pt-pos">{hasPlayed(career) ? <>{pos}<sup>º</sup></> : '—'}</span>
            <span>
              <b>{objectiveLabel(target)}</b>
              <span className={`pt-verdict ${!hasPlayed(career) ? '' : onTrack ? 'pos' : pos <= target + 2 ? '' : 'neg'}`}>
                {!hasPlayed(career) ? 'Temporada por empezar' : onTrack ? 'En línea con el objetivo' : pos <= target + 2 ? 'Cerca del objetivo' : 'Lejos del objetivo'}
              </span>
              <span className="small muted">{myRow.pts} pts · {myRow.w}V {myRow.d}E {myRow.l}D</span>
            </span>
          </div>
          <dl className="pt-meters">
            <div><dt>Confianza de la junta</dt><dd>{Math.round(career.board.confidence)}</dd><Meter value={career.board.confidence} tone="auto" /></div>
            <div><dt>Afición</dt><dd>{Math.round(career.fans)}</dd><Meter value={career.fans} tone="auto" /></div>
            <div><dt>Moral del vestuario</dt><dd>{morale}</dd><Meter value={morale} tone="auto" /></div>
            <div><dt>Nivel del once</dt><dd>{myIdx.overall.toFixed(1)}</dd><Meter value={myIdx.overall - 50} max={35} tone="green" /></div>
          </dl>
          <PalabraBlock career={career} />
          {CLUB_TRAIT[me.id] && <p className="pt-trait">{CLUB_TRAIT[me.id]}</p>}
          {injured > 0 && <p className="small neg"><Icon name="cross" size={12} /> {injured} {injured === 1 ? 'baja' : 'bajas'} en la plantilla</p>}
        </section>

        <section className="pt-col" aria-labelledby="pt-more">
          <h4 id="pt-more" className="pt-col-head">Resultados</h4>
          <ul className="res-list">
            {recent.length === 0 && <li className="muted small">Aún no se ha disputado ninguna jornada.</li>}
            {recent.map((r) => {
              const h = r.home === me.id;
              const gf = h ? r.hg : r.ag, ga = h ? r.ag : r.hg;
              const o = clubOf(career, h ? r.away : r.home);
              const res = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
              return (
                <li key={r.fixtureId}>
                  <span className={`fc fc-${res}`}>{{ W: 'V', D: 'E', L: 'D' }[res]}</span>
                  <span className="res-opp"><Crest club={o} size={16} /> {h ? '' : '@ '}{o.name}</span>
                  <b className="res-score">{gf}-{ga}</b>
                </li>
              );
            })}
          </ul>
          <h4 className="pt-col-head pt-gap">Calendario</h4>
          <ul className="res-list">
            {upcoming.length === 0 && <li className="muted small">Sin más partidos esta temporada.</li>}
            {upcoming.map((f) => {
              const h = f.home === me.id;
              const o = clubOf(career, h ? f.away : f.home);
              return (
                <li key={f.id}>
                  <span className="md-chip">J{f.md}</span>
                  <span className="res-opp"><Crest club={o} size={16} /> {h ? '' : '@ '}{o.name}</span>
                  <span className="muted small">{h ? 'Casa' : 'Fuera'}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="pt-col" aria-labelledby="pt-cash">
          <h4 id="pt-cash" className="pt-col-head">Caja y objetivos <button className="link" onClick={() => go('fichajes')}>Mercado</button></h4>
          <p className="pt-cash"><b className={career.balance < 0 ? 'neg' : ''}>{fmtMoney(career.balance)}</b><span className="small muted">Masa salarial {fmtMoney(wageBill(career))}/año · Última jornada <span className={lastNet >= 0 ? 'pos' : 'neg'}>{fmtMoney(lastNet, true)}</span></span></p>
          <Sparkline values={series} />
          {career.mods.loanLeft > 0 && <p className="small neg">Préstamo: {fmtMoney(-career.mods.loanPerMd)} × {career.mods.loanLeft} jornadas</p>}
          {career.mods.sponsorClause > 0 && <p className="small neg">Cláusula de patrocinio: {fmtMoney(-career.mods.sponsorClause)}</p>}
          <div className="goal goal-board">
            <div className="goal-top"><span>Junta directiva</span><b>{objectiveLabel(target)}</b></div>
            <Meter value={Math.max(0, tbl.length - pos + 1)} max={Math.max(1, tbl.length - target + 1)} tone={onTrack ? 'green' : 'amber'} />
            <span className="muted small">Ahora: {positionLabel(career)} · Necesitas: {target === 1 ? '1º' : `top ${target}`}{career.mods.bonusMult > 1 ? ' · prima +50%' : ''}</span>
          </div>
          {career.challenges.map((ch) => {
            const d = CHALLENGES.find((x) => x.id === ch.id)!;
            const prog = Math.min(ch.target, d.progress(career));
            return (
              <div key={ch.id} className={`goal ${ch.done ? 'done' : ''}`}>
                <div className="goal-top"><span>{d.label(ch.target)}</span><b>{ch.done ? <Icon name="check" size={15} /> : `${prog}/${ch.target}`}</b></div>
                <Meter value={prog} max={ch.target} tone={ch.done ? 'gold' : 'green'} />
                <span className="muted small">Recompensa: {d.reward(career)}</span>
              </div>
            );
          })}
          <button className="link" onClick={() => go('logros')}>Logros y legado</button>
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

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="spark-empty muted small">La evolución aparecerá tras la primera jornada.</div>;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${36 - ((v - min) / span) * 32 - 2}`).join(' ');
  const up = values[values.length - 1] >= values[0];
  return (
    <svg className={`spark ${up ? 'up' : 'down'}`} viewBox="0 0 100 36" preserveAspectRatio="none" role="img" aria-label="Evolución de la caja">
      <polyline points={`0,36 ${pts} 100,36`} className="spark-area" />
      <polyline points={pts} className="spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
