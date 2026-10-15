// «La palabra del míster» en la interfaz: lo que cada jugador recuerda de tu palabra.
import type { Career } from '../game/types';
import { countdown, playerBond } from '../game/promises';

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
