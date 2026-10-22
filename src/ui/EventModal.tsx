import { useState } from 'react';
import type { Career, GameEvent } from '../game/types';
import { choiceBlocker } from '../game/events';
import { userClub } from '../game/league';
import { AiBadge, Icon, Modal } from './kit';
import { Cromo, Portrait, kitOf, type NpcRole } from './art';
import { BondNote } from './Palabra';

/** Quién protagoniza cada escena cuando no hay un jugador implicado. */
const CAST: Record<string, { role: NpcRole; who: string }> = {
  junta_objetivo: { role: 'presidente', who: 'El presidente' },
  presion_financiera: { role: 'director', who: 'La dirección financiera' },
  patrocinador: { role: 'patrocinador', who: 'El patrocinador principal' },
  rueda_prensa: { role: 'periodista', who: 'La prensa local' },
  aficion_critica: { role: 'aficionado', who: 'La peña de animación' },
  amistoso: { role: 'director', who: 'La secretaría técnica' },
};
const PLAYER_ROLE: Record<string, string> = {
  capitan_queja: 'Capitán', canterano_minutos: 'Canterano', joven_explota: 'Promesa', quiere_salir: 'Descontento',
  oferta_estrella: 'Pretendido', lesion_entreno: 'Lesionado', dilema_ia: 'Protagonista',
};
/** En los dilemas de la IA, quién plantea el asunto lo decide ella (dentro de los retratos del juego). */
const DILEMMA_CAST: Record<string, { role: NpcRole; who: string }> = {
  presidente: { role: 'presidente', who: 'El presidente' }, director: { role: 'director', who: 'La dirección deportiva' },
  periodista: { role: 'periodista', who: 'La prensa local' }, aficionado: { role: 'aficionado', who: 'La grada' },
  patrocinador: { role: 'patrocinador', who: 'El patrocinador' }, medico: { role: 'medico', who: 'Los servicios médicos' },
};
const MARK = { pos: '▲', neg: '▼', neu: '•' } as const;
const SR = { pos: 'A favor: ', neg: 'En contra: ', neu: '' } as const;

export function EventModal({ career, event, onChoose, onLater }: { career: Career; event: GameEvent; onChoose: (choiceId: string) => void; onLater: () => void }) {
  // El texto (opciones incluidas) queda fijado al abrir: si la versión de la IA llega después, no cambia mientras se lee.
  const [text] = useState(() => ({ title: event.title, body: event.body, ai: event.ai, choices: event.choices.map((ch) => ({ label: ch.label, desc: ch.desc })) }));
  const me = userClub(career);
  const player = event.playerId ? me.squad.find((p) => p.id === event.playerId) : undefined;
  const cast = (event.def === 'dilema_ia' ? DILEMMA_CAST[String(event.data.role)] : CAST[event.def]) ?? { role: 'director' as NpcRole, who: 'La dirección deportiva' };
  const [place, topic] = event.kicker.split(' · ');

  return (
    <Modal labelledBy="ev-title" wide>
      <div className="scene">
        <div className="scene-cast">
          {player ? (
            <Cromo p={player} club={me} role={PLAYER_ROLE[event.def]} note={<BondNote career={career} playerId={player.id} />} />
          ) : (
            <figure className="npc">
              <div className="npc-art"><Portrait seed={`${me.id}:${cast.role}`} role={cast.role} kit={kitOf(me)} size={128} label={`Retrato: ${cast.who}`} /></div>
              <figcaption><b>{cast.who}</b><span>{me.name}</span></figcaption>
            </figure>
          )}
        </div>
        <article className="clip">
          <div className="clip-head">
            <span className="clip-stamp">{place}</span>
            <span className="small">{topic ? `${topic} · ` : ''}Jornada {event.md - 1 || 1} <AiBadge ai={text.ai} /></span>
          </div>
          <h2 id="ev-title" className="clip-title">{text.title}</h2>
          <p className="clip-body">{text.body}</p>
          <h3 className="label clip-ask">¿Qué decide el míster?</h3>
          <ol className="options">
            {event.choices.map((ch, i) => {
              const blocker = choiceBlocker(career, event, ch.id);
              return (
                <li key={ch.id}>
                  <button className="option" disabled={!!blocker} onClick={() => onChoose(ch.id)}>
                    <span className="opt-key" aria-hidden="true">{'ABCD'[i]}</span>
                    <span className="opt-main">
                      <b className="opt-label">{text.choices[i]?.label ?? ch.label}</b>
                      <span className="opt-desc">{text.choices[i]?.desc ?? ch.desc}</span>
                      <span className="opt-notes">
                        {ch.effects.map((e, k) => e.promise
                          ? <span key={k} className="note note-promise"><i aria-hidden="true">✎</i>{e.text}</span>
                          : <span key={k} className={`note note-${e.tone}`}><i aria-hidden="true">{MARK[e.tone]}</i><span className="sr-only">{SR[e.tone]}</span>{e.text}</span>)}
                      </span>
                      {blocker && <em className="opt-block">No disponible: {blocker}</em>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <button className="link event-later" onClick={onLater}><Icon name="squad" size={14} /> Revisar la plantilla antes de decidir</button>
        </article>
      </div>
    </Modal>
  );
}

export function OutcomeModal({ label, text, onClose }: { label: string; text: string; onClose: () => void }) {
  return (
    <Modal labelledBy="ev-out">
      <div className="event clip">
        <span className="clip-stamp">Consecuencia</span>
        <h2 id="ev-out" className="clip-title">{label}</h2>
        <p className="event-outcome">{text}</p>
        <div className="confirm-actions">
          <button className="btn btn-primary" onClick={onClose} autoFocus>Continuar</button>
        </div>
      </div>
    </Modal>
  );
}
