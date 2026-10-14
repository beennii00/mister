import type { Career, Meta } from '../game/types';
import { positionOf, userClub } from '../game/league';
import { ACHIEVEMENTS, legacyPoints } from '../game/progression';
import { Crest, Icon, seasonLabel } from './kit';

export function GameOver({ career, meta, onNew }: { career: Career; meta: Meta; onNew: () => void }) {
  const me = userClub(career);
  const earned = ACHIEVEMENTS.filter((a) => meta.unlocked[a.id]?.club === me.name);
  const best = Math.min(positionOf(career), ...career.history.map((h) => h.position));
  return (
    <div className="gameover">
      <div className="go-card">
        <Crest club={me} size={96} className="go-crest" />
        <span className="kicker kicker-red">Comunicado oficial</span>
        <h1>Destituido</h1>
        <p className="go-reason">{career.firedReason}</p>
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
        {earned.length > 0 && (
          <div className="go-ach">
            <span className="label">Logros de esta carrera</span>
            <div>{earned.map((a) => <span key={a.id} className="tag tag-gold"><Icon name="trophy" size={11} /> {a.name}</span>)}</div>
          </div>
        )}
        <p className="muted small">Tienes <b>{legacyPoints(meta)}</b> puntos de legado para desbloquear ventajas en tu próxima carrera.</p>
        <button className="btn btn-play btn-xl" onClick={onNew}>Buscar nuevo banquillo <Icon name="play" size={14} /></button>
      </div>
    </div>
  );
}
