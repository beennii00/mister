import type { Career, Meta } from '../game/types';
import { DIVISION_NAME, LEAGUE_NAME } from '../game/data';
import { userClub } from '../game/league';
import { bestFinish, careerClubs, careerLength, earnedInCareer, legacyPoints, managerIdentity, seasonsText } from '../game/progression';
import { keyDecisions } from '../game/season';
import { ShareCard, careerCard } from './ShareCard';
import { Crest, Icon, Meter, seasonLabel } from './kit';
import { Cromo, Portrait, kitOf } from './art';
import { DailyResult, ShareButton, careerShareText, palabraBalance } from './Share';

export function GameOver({ career, meta, onNew }: { career: Career; meta: Meta; onNew: () => void }) {
  const me = userClub(career);
  const earned = earnedInCareer(career, meta);
  const best = bestFinish(career);
  const { seasons, partialMd } = careerLength(career);
  const span = seasonsText(seasons, partialMd);
  const relegated = career.firedReason?.includes('descendido');
  const headline = career.retired ? 'Se retira' : relegated ? 'Descenso y cese' : 'Cese fulminante';
  const seasonsDone = [...career.history, ...(career.pendingSeason ? [career.pendingSeason] : [])];
  const identity = managerIdentity(career).slice(0, 2);
  const clubs = careerClubs(career);
  const milestones = career.memories.filter((m) => m.kind === 'hito' || (m.kind === 'club' && m.tone === 'neg')).slice(0, 5);
  const defining = keyDecisions(seasonsDone.flatMap((h) => (h.decisions ?? []).map((d) => ({ ...d, md: h.season * 100 + d.md }))), 3);
  const pb = palabraBalance(career);
  const memory = career.memories[0];
  // El último héroe: el jugador que más ha rendido esta temporada
  const hero = [...me.squad].filter((p) => p.season.apps > 0).sort((a, b) => b.season.ratingSum / b.season.apps - a.season.ratingSum / a.season.apps)[0];

  return (
    <div className="gameover edicion">
      <header className="ed-mast">
        <span>{LEAGUE_NAME} · Temporada {seasonLabel(career.year)}</span>
        <h2>Gaceta de {me.city}</h2>
        <span className="ed-special ed-extra">Edición extraordinaria</span>
      </header>

      <section className="ed-front">
        <div className="ed-lead">
          <span className="pt-kicker"><Crest club={me} size={22} className="go-crest" /> Comunicado oficial de {me.name}</span>
          <h1 className="ed-headline go-headline">{headline}</h1>
          <p className="ed-deck">{career.retired
            ? `${career.manager} rechaza las ofertas del paro y pone fin a su carrera ${span ? `tras ${span}` : 'antes de completar una temporada'}.`
            : `${career.manager} deja el banquillo ${span ? `tras ${span}` : 'antes de completar una temporada'}.`}</p>
          {career.firedReason && (
            <blockquote className="go-quote">
              <p>«{career.firedReason}»</p>
              <cite>{career.retired ? 'Su último cese' : `Presidencia del ${me.name}`}</cite>
            </blockquote>
          )}
          <DailyResult career={career} />
          <dl className="go-stats">
            <div><dt>Temporadas</dt><dd>{seasons}{partialMd ? <small> +{partialMd} j.</small> : null}</dd></div>
            <div><dt>Mejor puesto</dt><dd>{best ? <>{best.position}º <small>{DIVISION_NAME[best.division]}</small></> : '—'}</dd></div>
            <div><dt>Títulos</dt><dd>{career.stats.titles}</dd></div>
            <div><dt>Balance</dt><dd>{career.stats.wins}V {career.stats.draws}E {career.stats.losses}D</dd></div>
          </dl>
          {seasonsDone.length > 0 && (
            <ul className="go-history">
              {seasonsDone.map((h) => <li key={h.season}><span>{seasonLabel(h.year)}</span><b>{h.position}º</b><span className="go-club">{h.club ?? me.name}{h.division ? ` · ${DIVISION_NAME[h.division]}` : ''}</span><em className={h.met ? 'pos' : 'neg'}>{h.met ? 'Objetivo cumplido' : 'Objetivo fallado'}</em></li>)}
            </ul>
          )}
        </div>
        <aside className="ed-awards" aria-label="Despedida">
          {hero ? (
            <div className="ed-cromo">
              <span className="ed-cromo-label">El último héroe</span>
              <Cromo p={hero} club={me} role="Mejor nota" />
            </div>
          ) : (
            <div className="ed-cromo">
              <span className="ed-cromo-label">El presidente</span>
              <div className="nego-art"><Portrait seed={`${me.id}:presidente`} role="presidente" kit={kitOf(me)} size={112} label={`Presidente del ${me.name}`} /></div>
            </div>
          )}
        </aside>
      </section>

      <section className="ed-arc go-career" aria-label="La carrera">
        <div>
          <h3 className="pt-col-head">El míster que fue</h3>
          {identity.length ? (
            <ul className="go-identity">
              {identity.map((x) => <li key={x.id}><b>{x.title}</b><small>{x.why}</small></li>)}
            </ul>
          ) : <p className="palabra-empty">Una carrera corta: no dio tiempo a forjar una identidad.</p>}
          <h3 className="pt-col-head pt-gap">Banquillos</h3>
          <ul className="go-clubs">
            {clubs.map((x, i) => <li key={`${x.clubId}-${i}`}><span>{x.name}</span><small>{x.seasons ? `${x.seasons} ${x.seasons === 1 ? 'temporada' : 'temporadas'}${x.best ? ` · mejor ${x.best.position}º en ${DIVISION_NAME[x.best.division]}` : ''}` : 'temporada a medias'}</small></li>)}
          </ul>
        </div>
        <div className="ed-decisions">
          <h3 className="pt-col-head">Lo que se recordará</h3>
          {milestones.length === 0 && defining.length === 0 && <p className="palabra-empty">Sin hitos que contar todavía.</p>}
          <ol>
            {milestones.map((m) => <li key={m.id} className={`tone-${m.tone}`}><span className="md-chip">T{m.season}</span><span><b>{m.text}</b></span></li>)}
            {defining.map((d, i) => <li key={`d${i}`} className={`tone-${d.tone}`}><span className="md-chip">T{Math.floor(d.md / 100)}</span><span><b>{d.title}</b><small>{d.choice}</small></span></li>)}
          </ol>
        </div>
      </section>

      <div className="ed-cols ed-cols-2">
        <section className="ed-col" aria-labelledby="go-palabra">
          <h3 id="go-palabra" className="pt-col-head">La palabra del míster</h3>
          <div className="ed-tally">
            <div><b className="pos">{pb.kept}</b><span>{pb.kept === 1 ? 'cumplida' : 'cumplidas'}</span></div>
            <div><b className="neg">{pb.broken}</b><span>{pb.broken === 1 ? 'rota' : 'rotas'}</span></div>
            <div><b>{Math.round(career.credibility)}</b><span>credibilidad</span></div>
          </div>
          <Meter value={career.credibility} tone="auto" label={`Credibilidad final ${Math.round(career.credibility)}/100`} />
          {memory && <p className={`bond-memory tone-${memory.tone}`}>«{memory.text}» <small>— {memory.subjectName}</small></p>}
        </section>
        <section className="ed-col" aria-labelledby="go-legado">
          <h3 id="go-legado" className="pt-col-head">Legado</h3>
          {earned.length > 0 ? (
            <div className="go-ach">{earned.map((a) => <span key={a.id} className="tag tag-gold"><Icon name="trophy" size={11} /> {a.name}</span>)}</div>
          ) : <p className="palabra-empty">Esta carrera no deja logros nuevos.</p>}
          <p className="small">Tienes <b>{legacyPoints(meta)}</b> puntos de legado para desbloquear ventajas en tu próxima carrera.</p>
        </section>
      </div>

      <div className="ed-cta">
        <div className="share-pair">
          <ShareCard data={careerCard(career)} file="mister-carrera" />
          <ShareButton text={careerShareText(career)} label={career.daily ? 'Compartir el reto del día' : 'Compartir mi carrera (texto)'} />
        </div>
        <div className="se-cta">
          <button className="btn btn-play btn-xl" onClick={onNew}>Buscar nuevo banquillo <Icon name="play" size={14} /></button>
        </div>
      </div>
    </div>
  );
}

