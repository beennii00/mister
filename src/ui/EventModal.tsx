import { useState } from 'react';
import type { Career, GameEvent } from '../game/types';
import { choiceBlocker } from '../game/events';
import { userClub } from '../game/league';
import { AiBadge, Crest, Icon, Modal } from './kit';

export function EventModal({ career, event, onChoose, onLater }: { career: Career; event: GameEvent; onChoose: (choiceId: string) => void; onLater: () => void }) {
  // El texto queda fijado al abrir: si la versión de la IA llega después, no cambia mientras se lee.
  const [text] = useState(() => ({ title: event.title, body: event.body, ai: event.ai }));
  return (
    <Modal labelledBy="ev-title" wide>
      <div className="event">
        <div className="event-head">
          <Crest club={userClub(career)} size={40} />
          <div>
            <span className="kicker kicker-amber">{event.kicker}</span>
            <div className="event-sub muted small">Jornada {event.md - 1 || 1} · Decisión del míster <AiBadge ai={text.ai} /></div>
          </div>
        </div>
        <h2 id="ev-title" className="serif event-title">{text.title}</h2>
        <p className="event-body">{text.body}</p>
        <div className="choices">
          {event.choices.map((ch) => {
            const blocker = choiceBlocker(career, event, ch.id);
            return (
              <button key={ch.id} className="choice" disabled={!!blocker} onClick={() => onChoose(ch.id)}>
                <span className="choice-label">{ch.label}{blocker && <em> · {blocker}</em>}</span>
                <span className="choice-desc">{ch.desc}</span>
                <span className="choice-fx">{ch.effects.map((e, i) => <span key={i} className={`fx fx-${e.tone}`}>{e.text}</span>)}</span>
              </button>
            );
          })}
        </div>
        <button className="link event-later" onClick={onLater}><Icon name="squad" size={14} /> Revisar la plantilla antes de decidir</button>
      </div>
    </Modal>
  );
}

export function OutcomeModal({ label, text, onClose }: { label: string; text: string; onClose: () => void }) {
  return (
    <Modal labelledBy="ev-out">
      <div className="event">
        <span className="kicker">Consecuencia</span>
        <h2 id="ev-out" className="serif">{label}</h2>
        <p className="event-outcome">{text}</p>
        <div className="confirm-actions">
          <button className="btn btn-primary" onClick={onClose} autoFocus>Continuar</button>
        </div>
      </div>
    </Modal>
  );
}
