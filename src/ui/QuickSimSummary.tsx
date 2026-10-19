import type { Career } from '../game/types';
import type { QuickSim } from '../game/career';
import { club as clubOf, positionLabel } from '../game/league';
import { Crest, Modal } from './kit';

const STOP: Record<QuickSim['stop'], string> = {
  decision: 'Hay una decisión esperándote.',
  offer: 'Ha llegado una oferta por uno de tus jugadores.',
  season_end: 'Se ha terminado la temporada.',
  fired: 'La junta tiene algo que decirte.',
  limit: 'Simulación detenida.',
};

/** Resumen de los partidos simulados de golpe (liga y eliminatorias). */
export function QuickSimSummary({ career, sim, onClose }: { career: Career; sim: QuickSim; onClose: () => void }) {
  return (
    <Modal onClose={onClose} labelledBy="qs-title">
      <div className="confirm">
        <span className="kicker">Simulación rápida</span>
        <h2 id="qs-title">{sim.results.length} {sim.results.length === 1 ? 'partido simulado' : 'partidos simulados'}</h2>
        <ul className="res-list qs-list">
          {sim.results.map((r) => {
            const home = r.home === career.clubId;
            const gf = home ? r.hg : r.ag, ga = home ? r.ag : r.hg;
            const o = clubOf(career, home ? r.away : r.home);
            const res = gf > ga ? 'W' : gf < ga ? 'L' : 'D';
            return (
              <li key={r.fixtureId}>
                <span className="md-chip">{r.comp ? (r.comp === 'copa' ? 'Copa' : 'Europa') : `J${r.md}`}</span>
                <span className={`fc fc-${res}`}>{{ W: 'V', D: 'E', L: 'D' }[res]}</span>
                <span className="res-opp"><Crest club={o} size={18} /> {home ? '' : '@ '}{o.name}</span>
                <b className="res-score">{gf}-{ga}{r.pens ? ' (p)' : ''}</b>
              </li>
            );
          })}
        </ul>
        <p><b>{STOP[sim.stop]}</b> {career.phase === 'season' && <>Vas {positionLabel(career)}.</>}</p>
        <div className="confirm-actions">
          <button className="btn btn-primary" onClick={onClose} autoFocus>Continuar</button>
        </div>
      </div>
    </Modal>
  );
}
