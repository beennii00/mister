// Ocasión clave de un partido jugado en la pizarra: el partido se para y el míster la resuelve con «La última jugada».
// El resultado del remate no se decide aquí: se ve en la retransmisión, en el minuto de la ocasión.
import { useMemo, useState } from 'react';
import type { Career } from '../game/types';
import { matchMomentJugada, solved } from '../game/jugada';
import { club as clubOf } from '../game/league';
import { loadPrefs } from './prefs';
import { JugadaBoard } from './Jugada';

export function MatchMoment({ career, onDone }: { career: Career; onDone: (success: boolean, scorerId?: string) => void }) {
  const key = career.pendingMatch?.live.pizarra?.moment?.min;
  // La pizarra de la ocasión es fija (recargar no la cambia): se calcula una vez por ocasión
  const data = useMemo(() => matchMomentJugada(career), [key]);
  const [relaxed] = useState(() => loadPrefs().boardClock === 'libre');
  if (!data) return null;
  const live = career.pendingMatch!.live;
  const mineSide = live.pizarra!.side, theirSide = mineSide === 'home' ? 'away' : 'home';
  const me = clubOf(career, live[mineSide].clubId), opp = clubOf(career, live[theirSide].clubId);
  const { jugada, moment, chance } = data;
  const attack = moment.kind === 'ataque';
  const pct = `${Math.round(chance * 100)} %`;

  return (
    <div className="mm">
      <JugadaBoard key={`${moment.min}:${moment.kind}`} start={jugada} relaxed={relaxed}
        title={attack ? `Ocasión del ${me.short}` : `Presión del ${opp.short}`}
        subtitle={attack ? `Resuélvela y tu jugador rematará con un ${pct} de gol.` : `Sal jugando. Si pierdes el balón, el ${opp.short} rematará con un ${pct} de gol.`}
        score={{ left: me.short, right: opp.short, gf: live[mineSide].goals, ga: live[theirSide].goals }}
        shotWord="¡Remate!"
        intro={{
          kicker: `Minuto ${moment.min}' · Ocasión clave`,
          extra: <p className="jg-card-mod">{attack
            ? <>Si la resuelves, remata quien acabe la jugada: <b>{pct} de gol</b>. Si pierdes el balón o se acaba el reloj, la ocasión se esfuma.</>
            : <>Si superas la presión, el {opp.short} se queda sin ocasión. Si pierdes el balón, rematará: <b>{pct} de gol</b>.</>}</p>,
        }}
        result={(j) => {
          const ok = solved(j);
          const shooter = j.mates.find((m) => m.id === j.ball)?.name ?? 'Tu delantero';
          if (attack) return ok
            ? { stamp: '¡Ocasión!', win: true, title: `${shooter} se planta ante el portero`, body: `Remata con un ${pct} de gol. Míralo en la retransmisión.`, button: 'Ver el remate' }
            : { stamp: 'Se escapa', win: false, title: j.result?.text ?? 'Se pierde la ocasión', body: 'La ocasión se esfuma sin remate.', button: 'Seguir el partido' };
          return ok
            ? { stamp: 'Superada', win: true, title: '¡Presión superada!', body: `El ${opp.short} se queda sin su ocasión.`, button: 'Seguir el partido' }
            : { stamp: '¡Robo!', win: false, title: j.result?.text ?? 'Pérdida en la salida', body: `El ${opp.short} tiene un remate con un ${pct} de gol.`, button: 'Ver el remate' };
        }}
        onEnd={(j) => onDone(solved(j), j.status === 'gol' ? j.mates.find((m) => m.id === j.ball)?.ref : undefined)}
      />
    </div>
  );
}
