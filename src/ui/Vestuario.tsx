import { useEffect, useRef, useState } from 'react';
import type { Career, ChatMsg, Player } from '../game/types';
import { PERSONALITIES, POSITION_LABEL } from '../game/data';
import { userClub } from '../game/league';
import { bondOf } from '../game/common';
import { MAX_TALKS, TALKS, answerChat, bondLabel, replyLeft, replyOptions, talkBlocker, talkTo, talksLeft } from '../game/vestuario';
import type { Act } from '../App';
import { AiBadge, Icon, Meter, StatusIcons, Tag } from './kit';
import { PlayerFace } from './art';
import { EffectNotes } from './EventModal';

const wide = () => { try { return window.matchMedia('(min-width: 900px)').matches; } catch { return true; } };
const jornada = (m: ChatMsg) => `J${m.at % 100}`;

/** Primero quien espera respuesta (el que menos tiempo tiene, antes), luego los no leídos, luego por último mensaje. */
function order(c: Career): Player[] {
  const t = (p: Player) => c.chats?.[p.id];
  const lastAt = (p: Player) => t(p)?.msgs.at(-1)?.at ?? -1;
  return [...userClub(c).squad].sort((a, b) =>
    Number(!!t(b)?.prompt) - Number(!!t(a)?.prompt)
    || (t(a)?.prompt?.expires ?? 0) - (t(b)?.prompt?.expires ?? 0)
    || Number(!!t(b)?.unread) - Number(!!t(a)?.unread)
    || lastAt(b) - lastAt(a)
    || (a.number || 99) - (b.number || 99));
}

export function Vestuario({ career, act, mutate }: { career: Career; act: Act; mutate: (fn: (c: Career) => void) => void }) {
  const me = userClub(career);
  const list = order(career);
  const [sel, setSel] = useState<string | null>(() => (wide() ? list[0]?.id ?? null : null));
  const p = me.squad.find((x) => x.id === sel);
  const unread = !!(sel && career.chats?.[sel]?.unread);

  // Abrir una conversación la marca como leída
  useEffect(() => {
    if (sel && unread) mutate((c) => { const t = c.chats?.[sel]; if (t) t.unread = false; });
  }, [sel, unread, mutate]);

  return (
    <div className={`vest ${p ? 'has-sel' : ''}`}>
      <section className="vest-list panel" aria-label="Conversaciones">
        <p className="vest-intro small">Tus jugadores te escriben cuando algo les importa. Contestar (o no) cambia su vínculo contigo: cuánto se fían de ti, lo que piden al renovar y si aguantan los malos momentos.</p>
        <ul>
          {list.map((x) => {
            const t = career.chats?.[x.id];
            const last = t?.msgs.at(-1);
            const b = bondLabel(bondOf(x));
            return (
              <li key={x.id}>
                <button className={`vest-item ${sel === x.id ? 'on' : ''}`} onClick={() => setSel(x.id)} aria-current={sel === x.id ? 'true' : undefined}>
                  <PlayerFace p={x} club={me} size={40} />
                  <span className="vest-who">
                    <b>{x.name}{t?.unread && <i className="vest-dot" aria-label="sin leer" />}</b>
                    <span className="vest-last">{last ? `${last.from === 'mister' ? 'Tú: ' : ''}${last.text}` : `${POSITION_LABEL[x.pos]} · ${PERSONALITIES[x.personality].label}`}</span>
                  </span>
                  <span className="vest-side">
                    {t?.prompt ? <Tag tone="neg">Responder</Tag> : <span className={`vest-bond tone-${b.tone}`}>{bondOf(x)}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      {p ? <Thread key={p.id} career={career} p={p} act={act} onBack={() => setSel(null)} /> : (
        <section className="vest-thread panel vest-empty"><p className="muted">Elige un jugador para ver vuestra conversación.</p></section>
      )}
    </div>
  );
}

function Thread({ career, p, act, onBack }: { career: Career; p: Player; act: Act; onBack: () => void }) {
  const me = userClub(career);
  const t = career.chats?.[p.id];
  const b = bondOf(p), label = bondLabel(b);
  const left = talksLeft(career);
  const blocked = talkBlocker(career, p.id);
  const log = useRef<HTMLOListElement>(null);
  const count = t?.msgs.length ?? 0;
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [count]);

  return (
    <section className="vest-thread panel" aria-labelledby="vest-name">
      <button className="link vest-back" onClick={onBack}><Icon name="chat" size={14} /> Todas las conversaciones</button>
      <header className="vest-head">
        <PlayerFace p={p} club={me} size={56} />
        <div className="vest-id">
          <h2 id="vest-name">{p.name} <StatusIcons p={p} /></h2>
          <span className="small muted">{POSITION_LABEL[p.pos]} · {p.age} años · {PERSONALITIES[p.personality].label}{me.captainId === p.id ? ' · Capitán' : ''}</span>
        </div>
        <div className="vest-meters">
          <div><span>Vínculo</span><b>{b}</b><Meter value={b} tone="auto" label={`Vínculo ${b} de 100`} compact /><em className={`tone-${label.tone}`}>{label.text}</em></div>
          <div><span>Moral</span><b>{p.morale}</b><Meter value={p.morale} tone="auto" label={`Moral ${p.morale} de 100`} compact /></div>
        </div>
      </header>

      <ol className="chat-log" ref={log} aria-live="polite">
        {!count && <li className="chat-note">Aún no habéis hablado. Puedes abrir tú la conversación.</li>}
        {t?.msgs.map((m) => m.from === 'nota'
          ? <li key={m.id} className="chat-note">{m.text} · {jornada(m)}</li>
          : (
            <li key={m.id} className={`chat-msg from-${m.from}`}>
              <p>{m.text}</p>
              <span className="chat-meta">{m.from === 'mister' ? 'Tú' : p.name.split(' ')[0]} · {jornada(m)} {m.ai && <AiBadge ai />}</span>
            </li>
          ))}
      </ol>

      {t?.prompt ? (
        <div className="chat-reply">
          <h3 className="label">Tu respuesta <span className="muted">· {replyLeft(career, p.id) === 1 ? 'última jornada para contestar' : `quedan ${replyLeft(career, p.id)} jornadas para contestar`}</span></h3>
          <ol className="options">
            {replyOptions(career, p.id).map((o, i) => (
              <li key={o.id}>
                <button className="option" disabled={!!o.disabled} onClick={() => act((c) => answerChat(c, p.id, o.id), { quiet: true })}>
                  <span className="opt-key" aria-hidden="true">{'ABC'[i]}</span>
                  <span className="opt-main">
                    <b className="opt-label">{o.label}</b>
                    <span className="opt-desc">{o.desc}</span>
                    <EffectNotes effects={o.effects} />
                    {o.disabled && <em className="opt-block">No disponible: {o.disabled}</em>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p className="small muted">Si no contestas a tiempo, lo tomará como un desplante.</p>
        </div>
      ) : (
        <div className="chat-talk">
          <h3 className="label">Hablar con él <span className="muted">· {left} de {MAX_TALKS} charlas esta jornada</span></h3>
          <div className="chat-talk-btns">
            {TALKS.map((k) => (
              <button key={k.id} className="btn btn-ghost" disabled={!!blocked} title={blocked ?? k.desc} onClick={() => act((c) => talkTo(c, p.id, k.id), { quiet: true })}>
                <b>{k.label}</b><span>{k.desc}</span>
              </button>
            ))}
          </div>
          {blocked && <p className="small muted">{blocked}.</p>}
        </div>
      )}
    </section>
  );
}
