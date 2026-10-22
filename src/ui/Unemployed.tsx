// En el paro: dos clubes en apuros llaman al despacho. Si no aceptas ninguno, la carrera termina.
import { useState } from 'react';
import type { Career } from '../game/types';
import { DIFFICULTY, DIVISION_NAME, clubFinances, extremeChallenge } from '../game/data';
import { club, hasPlayed, positionLabel } from '../game/league';
import { ClubDossier } from './Dossier';

export function Unemployed({ career, onAccept, onRetire }: { career: Career; onAccept: (clubId: string) => void; onRetire: () => void }) {
  // A mitad de temporada el club nuevo tiene media caja; en verano, la de todo un curso
  const cash = career.pendingSeason ? 1 : 0.5;
  const [sure, setSure] = useState(false);
  return (
    <div className="paro edicion">
      <header className="ed-mast">
        <span>{career.manager} · temporada {career.season}</span>
        <h2>En el paro</h2>
        <span className="ed-special">Ofertas de emergencia</span>
      </header>
      <blockquote className="go-quote paro-quote">
        <p>«{career.firedReason}»</p>
        <cite>Comunicado de la junta</cite>
      </blockquote>
      <p className="paro-lead">Dos clubes en apuros te ofrecen su banquillo para salvarlos.</p>
      <div className="dossiers dossiers-2">
        {career.jobOffers.map((o) => {
          const cl = club(career, o.clubId);
          return (
            <ClubDossier key={o.clubId} id={o.clubId} division={cl.division} level={cl.base} target={o.target} extreme={extremeChallenge(career.clubs, o.clubId)}
              budget={clubFinances(o.clubId).budget * DIFFICULTY[career.difficulty].budget * cash}
              note={hasPlayed(career, o.clubId) ? `Ahora: ${positionLabel(career, o.clubId)} en ${DIVISION_NAME[cl.division]}` : undefined}
              pickLabel="Aceptar el banquillo" onPick={() => onAccept(o.clubId)} />
          );
        })}
      </div>
      <div className="paro-cta">
        {sure ? (
          <>
            <span className="muted small">La carrera termina aquí.</span>
            <button className="btn btn-ghost" onClick={() => setSure(false)}>Volver</button>
            <button className="btn btn-danger" onClick={onRetire}>Sí, retirarme</button>
          </>
        ) : <button className="btn btn-ghost" onClick={() => setSure(true)}>Rechazar y retirarme</button>}
      </div>
    </div>
  );
}
