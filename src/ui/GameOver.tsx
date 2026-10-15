import type { Career, Meta } from '../game/types';
import { LEAGUE_NAME } from '../game/data';
import { positionOf, userClub } from '../game/league';
import { ACHIEVEMENTS, legacyPoints } from '../game/progression';
import { Crest, Icon, Meter, seasonLabel } from './kit';
import { Cromo, Portrait, kitOf } from './art';
import { ShareButton, careerShareText, palabraBalance } from './Share';

export function GameOver({ career, meta, onNew }: { career: Career; meta: Meta; onNew: () => void }) {
  const me = userClub(career);
  const earned = ACHIEVEMENTS.filter((a) => meta.unlocked[a.id]?.club === me.name);
  const best = Math.min(positionOf(career), ...career.history.map((h) => h.position));
  const relegated = career.firedReason?.includes('descendido');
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
          <h1 className="ed-headline go-headline">{relegated ? 'Descenso y cese' : 'Cese fulminante'}</h1>
          <p className="ed-deck">{career.manager} deja el banquillo tras {career.season} {career.season === 1 ? 'temporada' : 'temporadas'}.</p>
          <blockquote className="go-quote">
            <p>«{career.firedReason}»</p>
            <cite>Presidencia del {me.name}</cite>
          </blockquote>
          <dl className="go-stats">
            <div><dt>Temporadas</dt><dd>{career.season}</dd></div>
            <div><dt>Mejor puesto</dt><dd>{best}º</dd></div>
            <div><dt>Títulos</dt><dd>{career.stats.titles}</dd></div>
            <div><dt>Balance</dt><dd>{career.stats.wins}V {career.stats.draws}E {career.stats.losses}D</dd></div>
          </dl>
          {career.history.length > 0 && (
            <ul className="go-history">
              {career.history.map((h) => <li key={h.season}><span>{seasonLabel(h.year)}</span><b>{h.position}º</b><em className={h.met ? 'pos' : 'neg'}>{h.met ? 'Objetivo cumplido' : 'Objetivo fallado'}</em></li>)}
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
        <ShareButton text={careerShareText(career)} label={career.daily ? 'Compartir el reto del día' : 'Compartir mi carrera'} />
        <div className="se-cta">
          <button className="btn btn-play btn-xl" onClick={onNew}>Buscar nuevo banquillo <Icon name="play" size={14} /></button>
        </div>
      </div>
    </div>
  );
}
