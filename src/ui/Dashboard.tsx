import type { Career, Club } from '../game/types';
import { CLUB_TRAIT, LEAGUE_NAME } from '../game/data';
import { club as clubOf, hasPlayed, nextFixture, objectiveLabel, positionLabel, positionOf, table, totalMatchdays, userClub } from '../game/league';
import { autoLineup, lineupPlayers, teamIndex, type TeamIndex } from '../game/team';
import { fmtMoney, teamMorale, wageBill } from '../game/common';
import { CHALLENGES } from '../game/progression';
import type { Screen } from './Shell';
import { AiBadge, Crest, FormChips, Icon, Meter, SectionHead, Tag } from './kit';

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

export function Dashboard({ career, go, onPlay, onQuickSim }: { career: Career; go: (s: Screen) => void; onPlay: () => void; onQuickSim: () => void }) {
  const me = userClub(career);
  const tbl = table(career);
  const pos = positionOf(career);
  const fx = nextFixture(career);
  const opp = fx ? clubOf(career, fx.home === career.clubId ? fx.away : fx.home) : null;
  const home = fx?.home === career.clubId;
  const myIdx = idxFor(career, me);
  const oppIdx = opp ? idxFor(career, opp) : null;
  const myRow = tbl.find((r) => r.clubId === me.id)!;
  const oppRow = opp ? tbl.find((r) => r.clubId === opp.id)! : null;
  const target = career.board.target;
  const onTrack = pos <= target;
  const lead = career.news[0];
  const others = career.news.slice(1, 4);
  const recent = [...career.results].reverse().slice(0, 5);
  const upcoming = career.fixtures.filter((f) => f.md >= career.md && (f.home === me.id || f.away === me.id)).slice(fx ? 1 : 0, 4);
  const morale = teamMorale(me.squad);
  const injured = me.squad.filter((p) => p.out).length;

  // Mini clasificación: líder + entorno del usuario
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
    <div className="dash">
      {career.offers.length > 0 && (
        <button className="alert-bar" onClick={() => go('fichajes')}>
          <Icon name="transfers" size={16} />
          <span><b>{career.offers.length} {career.offers.length === 1 ? 'oferta' : 'ofertas'}</b> por tus jugadores esperan respuesta</span>
          <span className="alert-go">Revisar</span>
        </button>
      )}

      <section className="hero-match">
        <div className="hero-pitch" aria-hidden="true" />
        {fx && opp && oppIdx ? (
          <>
            <div className="hero-top">
              <span className="kicker">Próximo partido · Jornada {fx.md} · {LEAGUE_NAME}</span>
              <span className="hero-venue">{home ? me.stadium : opp.stadium} · {home ? 'Local' : 'Visitante'}</span>
            </div>
            <div className="hero-teams">
              <div className="hero-team">
                <Crest club={home ? me : opp} size={84} />
                <b>{(home ? me : opp).name}</b>
                <span>{positionLabel(career, (home ? me : opp).id)} · <FormChips form={(home ? myRow : oppRow!).form} /></span>
              </div>
              <div className="hero-vs">
                <span>VS</span>
                <button className={`btn btn-play btn-xl ${career.events.length && !career.pendingMatch ? 'btn-pending' : ''}`} onClick={onPlay}>
                  {career.pendingMatch ? <><Icon name="play" size={16} /> Continuar partido</> : career.events.length ? <><Icon name="alert" size={18} /> Decisión pendiente</> : <><Icon name="play" size={16} /> Jugar partido</>}
                </button>
                {!career.events.length && !career.pendingMatch && (
                  <button className="link hero-quick" onClick={onQuickSim}><Icon name="bolt" size={14} /> Simular hasta la próxima decisión</button>
                )}
              </div>
              <div className="hero-team">
                <Crest club={home ? opp : me} size={84} />
                <b>{(home ? opp : me).name}</b>
                <span>{positionLabel(career, (home ? opp : me).id)} · <FormChips form={(home ? oppRow! : myRow).form} /></span>
              </div>
            </div>
            <div className="hero-cmp">
              <Compare label="Ataque" a={home ? myIdx.atk : oppIdx.atk} b={home ? oppIdx.atk : myIdx.atk} />
              <Compare label="Medio" a={home ? myIdx.mid : oppIdx.mid} b={home ? oppIdx.mid : myIdx.mid} />
              <Compare label="Defensa" a={home ? myIdx.def : oppIdx.def} b={home ? oppIdx.def : myIdx.def} />
            </div>
          </>
        ) : (
          <div className="hero-empty">Temporada completada</div>
        )}
      </section>

      <section className="panel status-card">
        <SectionHead label="Estado del club" />
        <div className="status-pos">
          <div className="big-pos">{hasPlayed(career) ? <>{pos}<sup>º</sup></> : '—'}</div>
          <div>
            <div className="status-obj">{objectiveLabel(target)}</div>
            {!hasPlayed(career)
              ? <Tag>Temporada por empezar</Tag>
              : <Tag tone={onTrack ? 'pos' : pos <= target + 2 ? 'neu' : 'neg'}>{onTrack ? 'En línea con el objetivo' : pos <= target + 2 ? 'Cerca del objetivo' : 'Lejos del objetivo'}</Tag>}
            <div className="muted small">{myRow.pts} pts · {myRow.w}V {myRow.d}E {myRow.l}D · J{career.md - 1}/{totalMatchdays(career)}</div>
          </div>
        </div>
        <div className="status-meters">
          <div><span>Confianza de la junta</span><b>{Math.round(career.board.confidence)}</b><Meter value={career.board.confidence} tone="auto" /></div>
          <div><span>Afición</span><b>{Math.round(career.fans)}</b><Meter value={career.fans} tone="auto" /></div>
          <div><span>Moral del vestuario</span><b>{morale}</b><Meter value={morale} tone="auto" /></div>
          <div><span>Nivel del once</span><b>{myIdx.overall.toFixed(1)}</b><Meter value={myIdx.overall - 50} max={35} tone="green" /></div>
        </div>
        {CLUB_TRAIT[me.id] && <p className="club-trait small">{CLUB_TRAIT[me.id]}</p>}
        {injured > 0 && <div className="muted small status-note"><Icon name="cross" size={12} /> {injured} {injured === 1 ? 'baja' : 'bajas'} en la plantilla</div>}
      </section>

      <section className="panel mini-table">
        <SectionHead label="Clasificación" right={<button className="link" onClick={() => go('liga')}>Ver completa</button>} />
        <table className="tbl tbl-compact">
          <tbody>
            {shown.map((r) => {
              const cl = clubOf(career, r.clubId);
              return (
                <tr key={r.clubId} className={r.clubId === me.id ? 'me' : ''}>
                  <td className={`pos-cell zone-${r.pos === 1 ? 'champ' : r.pos <= 4 ? 'eu' : r.pos > tbl.length - 2 ? 'rel' : 'mid'}`}>{r.p ? r.pos : '–'}</td>
                  <td className="club-cell"><Crest club={cl} size={20} /> <span>{cl.name}</span></td>
                  <td className="num muted">{r.p}</td>
                  <td className="num muted">{r.gd > 0 ? `+${r.gd}` : r.gd}</td>
                  <td className="num"><b>{r.pts}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="panel fixtures-card">
        <SectionHead label="Resultados" />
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
                <span className="res-opp"><Crest club={o} size={18} /> {h ? '' : '@ '}{o.name}</span>
                <b className="res-score">{gf}-{ga}</b>
              </li>
            );
          })}
        </ul>
        <SectionHead label="Calendario" />
        <ul className="res-list">
          {upcoming.length === 0 && <li className="muted small">Sin más partidos esta temporada.</li>}
          {upcoming.map((f) => {
            const h = f.home === me.id;
            const o = clubOf(career, h ? f.away : f.home);
            return (
              <li key={f.id}>
                <span className="md-chip">J{f.md}</span>
                <span className="res-opp"><Crest club={o} size={18} /> {h ? '' : '@ '}{o.name}</span>
                <span className="muted small">{h ? 'Casa' : 'Fuera'}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="panel finance-card">
        <SectionHead label="Finanzas" right={<button className="link" onClick={() => go('fichajes')}>Mercado</button>} />
        <div className="fin-big"><span>Caja</span><b className={career.balance < 0 ? 'neg' : ''}>{fmtMoney(career.balance)}</b></div>
        <Sparkline values={series} />
        <dl className="fin-rows">
          <div><dt>Masa salarial</dt><dd>{fmtMoney(wageBill(career))}/año</dd></div>
          <div><dt>Última jornada</dt><dd className={lastNet >= 0 ? 'pos' : 'neg'}>{fmtMoney(lastNet, true)}</dd></div>
          {career.mods.loanLeft > 0 && <div><dt>Préstamo</dt><dd className="neg">{fmtMoney(-career.mods.loanPerMd)} × {career.mods.loanLeft}</dd></div>}
          {career.mods.sponsorClause > 0 && <div><dt>Cláusula patrocinio</dt><dd className="neg">{fmtMoney(-career.mods.sponsorClause)}</dd></div>}
        </dl>
      </section>

      <section className="panel news-card">
        <SectionHead label="Última hora" right={<button className="link" onClick={() => go('noticias')}>Todas las noticias</button>} />
        {lead && (
          <article className="lead-story" onClick={() => go('noticias')}>
            <div className="story-meta"><Tag>{NEWS_LABEL[lead.kind]}</Tag><span className="muted small">J{lead.md}</span><AiBadge ai={lead.ai} /></div>
            <h2 className="serif">{lead.title}</h2>
            <p>{lead.body.split('\n\n')[0]}</p>
          </article>
        )}
        <div className="side-stories">
          {others.map((n) => (
            <article key={n.id} onClick={() => go('noticias')}>
              <div className="story-meta"><Tag>{NEWS_LABEL[n.kind]}</Tag><AiBadge ai={n.ai} /></div>
              <h4 className="serif">{n.title}</h4>
            </article>
          ))}
        </div>
      </section>

      <section className="panel goals-card">
        <SectionHead label="Objetivos" right={<button className="link" onClick={() => go('logros')}>Logros</button>} />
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
      </section>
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
    <svg className={`spark ${up ? 'up' : 'down'}`} viewBox="0 0 100 36" preserveAspectRatio="none" aria-label="Evolución de la caja">
      <polyline points={`0,36 ${pts} 100,36`} className="spark-area" />
      <polyline points={pts} className="spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
