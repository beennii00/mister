// «La palabra del míster» en la interfaz: compromisos en curso, su cuenta atrás y lo que el mundo recuerda.
import type { Career } from '../game/types';
import { CRED_BLOCK, CRED_DOUBT, activePromises, countdown, playerBond, recentResolved } from '../game/promises';
import { Meter } from './kit';

const credLabel = (v: number) => (v >= CRED_DOUBT ? 'Tu palabra vale' : v >= CRED_BLOCK ? 'Recelan de tu palabra' : 'Ya nadie te cree');

/** Bloque de la Portada: credibilidad, promesas activas con cuenta atrás y las últimas resueltas. */
export function PalabraBlock({ career }: { career: Career }) {
  const active = activePromises(career);
  const done = recentResolved(career, 2);
  return (
    <section className="palabra" aria-labelledby="palabra-h">
      <h5 id="palabra-h" className="palabra-head">La palabra del míster</h5>
      <div className="palabra-cred">
        <span>{credLabel(career.credibility)}</span>
        <b>{Math.round(career.credibility)}</b>
        <Meter value={career.credibility} tone="auto" label={`Credibilidad ${Math.round(career.credibility)}/100`} />
      </div>
      <ul className="vows">
        {active.map((p) => (
          <li key={p.id} className="vow vow-pending"><span className="vow-mark" aria-hidden="true">✎</span><span><span className="sr-only">Promesa en curso: </span>{countdown(career, p)}</span></li>
        ))}
        {done.map((p) => (
          <li key={p.id} className={`vow vow-${p.status}`}>
            <span className="vow-mark" aria-hidden="true">{p.status === 'kept' ? '✓' : '✗'}</span>
            <span><span className="vow-state">{p.status === 'kept' ? 'Cumplida' : 'Incumplida'}:</span> «{p.text}»</span>
          </li>
        ))}
      </ul>
      {active.length === 0 && done.length === 0 && <p className="palabra-empty">Sin compromisos en el aire. Tu palabra aún no se ha puesto a prueba.</p>}
    </section>
  );
}

/** Lo que un jugador tiene contigo: promesa en curso y su último recuerdo. */
export function BondNote({ career, playerId }: { career: Career; playerId: string }) {
  const { promise, memory } = playerBond(career, playerId);
  if (!promise && !memory) return null;
  return (
    <div className="bond">
      {promise && <p className="bond-promise"><b>Promesa</b> {countdown(career, promise)}</p>}
      {memory && <p className={`bond-memory tone-${memory.tone}`}>«{memory.text}»</p>}
    </div>
  );
}
