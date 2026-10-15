// Mesa de negociación: el fichaje deja de resolverse en seco. El resultado lo decide el motor (buyPlayer,
// mismas probabilidades y penalizaciones de la Fase 1); aquí solo se escenifica con su pausa y su sello.
import { useEffect, useRef, useState } from 'react';
import type { Career, MarketPlayer } from '../game/types';
import { roundMoney } from '../game/data';
import { userClub } from '../game/league';
import { fmtMoney, wageBill } from '../game/common';
import { HAGGLE_DISCOUNT, HAGGLE_PENALTY, MAX_SQUAD, buyPlayer, haggleChance, signingYears } from '../game/transfers';
import type { Act } from '../App';
import { Cromo, Portrait, hashSeed, identityFor, kitOf } from './art';
import { Icon, Meter, Modal } from './kit';

type Phase =
  | { step: 'mesa' }
  | { step: 'deliberando'; haggle: boolean }
  | { step: 'resultado'; outcome: 'cerrado' | 'rota' | 'imposible'; haggle: boolean; msg: string };

const LINES = {
  cerrado: ['«Trato hecho. Mi cliente ya tiene ganas de conocer el vestuario.»', '«Firmamos. Ha sido un placer, míster.»', '«Hay acuerdo: {name} llega con hambre.»'],
  rebaja: ['«Me ha apretado, pero hay acuerdo. No se acostumbre.»', '«Acepto la rebaja. Que conste que {name} vale más.»'],
  rota: ['«Con todo respeto, eso es una falta de respeto. Ahora cuesta más.»', '«El {club} no está para regateos. Si lo quiere, pagará más.»', '«Hemos terminado de rebajar. La próxima oferta, a precio completo.»'],
  imposible: ['«Vuelva cuando tenga la operación cerrada en su club.»'],
};
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function Negotiation({ career, playerId, act, onClose }: { career: Career; playerId: string; act: Act; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>({ step: 'mesa' });
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const me = userClub(career);
  const live = career.market.find((m) => m.id === playerId);
  // Si el fichaje se cierra, el jugador sale del mercado: se conserva su última foto para el sello final
  const snap = useRef<MarketPlayer | undefined>(live);
  if (live) snap.current = live;
  const m = snap.current;
  if (!m) return null;

  const seller = identityFor(m.fromClub, career.clubs);
  const chance = haggleChance(m);
  const haggled = roundMoney(m.price * (1 - HAGGLE_DISCOUNT));
  const years = signingYears(m.age);
  const full = me.squad.length >= MAX_SQUAD;
  const busy = phase.step === 'deliberando';
  const line = (k: keyof typeof LINES) => {
    const list = LINES[k];
    return list[hashSeed(`${m.id}:${k}`) % list.length].replace('{name}', m.name).replace('{club}', m.fromClub);
  };

  const propose = (haggle: boolean) => {
    setPhase({ step: 'deliberando', haggle });
    // El agente delibera; con movimiento reducido la pausa es breve y sin animación
    timer.current = window.setTimeout(() => {
      const r = act((c) => buyPlayer(c, playerId, haggle), { quiet: true });
      const hardenedNow = !r.ok && haggle && !!r.career.market.find((x) => x.id === playerId)?.hardened && !m.hardened;
      setPhase({ step: 'resultado', outcome: r.ok ? 'cerrado' : hardenedNow ? 'rota' : 'imposible', haggle, msg: r.msg });
    }, reduced() ? 450 : 1700);
  };

  const patience = m.hardened ? 0 : chance * 100;
  const speech = phase.step === 'mesa'
    ? (m.hardened ? '«Ya le dije que no hay rebajas. El precio es el que es.»' : `«${m.name} tiene mercado. Escucho su oferta.»`)
    : phase.step === 'deliberando'
      ? 'Consulta con el club por teléfono…'
      : phase.outcome === 'cerrado' ? line(phase.haggle ? 'rebaja' : 'cerrado') : phase.outcome === 'rota' ? line('rota') : line('imposible');

  return (
    <Modal onClose={busy ? undefined : onClose} labelledBy="nego-title" wide>
      <div className={`nego ${busy ? 'is-busy' : ''}`}>
        <header className="nego-head">
          <span className="clip-stamp">Despacho · Fichaje</span>
          <h2 id="nego-title" className="clip-title">Mesa de negociación</h2>
          <p className="small">Con el {m.fromClub} por {m.name}</p>
        </header>

        <div className="nego-table">
          <figure className="nego-side">
            <div className="nego-art"><Portrait seed={`${me.id}:presidente`} role="presidente" kit={kitOf(me)} size={96} label={`Presidente del ${me.name}`} /></div>
            <figcaption><b>Tu presidente</b><span>Caja: {fmtMoney(career.balance)}</span></figcaption>
          </figure>
          <div className="nego-card"><Cromo p={m} club={seller} role="En venta" /></div>
          <figure className="nego-side">
            <div className="nego-art"><Portrait seed={`${m.id}:agente`} role="agente" kit={kitOf(seller)} size={96} label={`Agente de ${m.name}`} /></div>
            <figcaption><b>Su agente</b><span>{m.fromClub}</span></figcaption>
            <p className="nego-speech" aria-live="polite">{speech}{busy && <span className="nego-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>}</p>
          </figure>
        </div>

        <dl className="nego-terms">
          <div><dt>Traspaso</dt><dd>{fmtMoney(m.price)}{m.hardened && <small> (+{Math.round((HAGGLE_PENALTY - 1) * 100)}% tras el regateo)</small>}</dd></div>
          <div><dt>Salario pedido</dt><dd>{fmtMoney(m.wageDemand)}/año</dd></div>
          <div><dt>Contrato</dt><dd>{years} temporadas</dd></div>
          <div><dt>Masa salarial</dt><dd>{live ? <>{fmtMoney(wageBill(career))} → {fmtMoney(wageBill(career) + m.wageDemand)}</> : <>{fmtMoney(wageBill(career))} (ya incluido)</>}</dd></div>
        </dl>

        <div className={`nego-patience ${busy ? 'is-tense' : ''}`}>
          <div className="nego-patience-top">
            <span className="label">Paciencia del vendedor</span>
            <b>{m.hardened ? 'Agotada' : `${Math.round(patience)}%`}</b>
          </div>
          <Meter value={patience} tone={m.hardened ? 'red' : patience >= 60 ? 'green' : 'amber'} label="Probabilidad de que acepte la rebaja" />
          <p className="small">
            {m.hardened
              ? 'Ya no admite rebajas: solo queda pagar el precio completo.'
              : `Si propones una rebaja del ${Math.round(HAGGLE_DISCOUNT * 100)}%, la acepta ${Math.round(chance * 100)} de cada 100 veces. Si la rechaza, el precio sube un ${Math.round((HAGGLE_PENALTY - 1) * 100)}% y se acabaron las rebajas.`}
          </p>
        </div>

        {phase.step === 'resultado' && (
          <div className={`nego-result ${phase.outcome === 'cerrado' ? 'ok' : 'ko'}`} role="status">
            <span className="nego-stamp">{phase.outcome === 'cerrado' ? 'Fichaje cerrado' : phase.outcome === 'rota' ? `Negociación rota (+${Math.round((HAGGLE_PENALTY - 1) * 100)}% precio)` : 'Operación imposible'}</span>
            <p>{phase.msg}</p>
          </div>
        )}

        <div className="nego-actions">
          {phase.step === 'resultado' && phase.outcome === 'cerrado' ? (
            <button className="btn btn-primary" onClick={onClose} autoFocus>Volver al mercado</button>
          ) : (
            <>
              <button className="btn btn-ghost" onClick={onClose} disabled={busy}>Levantarse de la mesa</button>
              {!m.hardened && (
                <button className="btn btn-ghost" disabled={busy || career.balance < haggled || full} onClick={() => propose(true)}
                  title={career.balance < haggled ? 'No te llega ni con la rebaja' : full ? `Plantilla completa (${MAX_SQUAD})` : ''}>
                  Proponer {fmtMoney(haggled)} (−{Math.round(HAGGLE_DISCOUNT * 100)}%)
                </button>
              )}
              <button className="btn btn-play" disabled={busy || career.balance < m.price || full} onClick={() => propose(false)}
                title={career.balance < m.price ? 'Caja insuficiente' : full ? `Plantilla completa (${MAX_SQUAD})` : ''}>
                <Icon name="check" size={15} /> Pagar {fmtMoney(m.price)}
              </button>
            </>
          )}
        </div>
        {full && phase.step !== 'resultado' && <p className="small neg">Plantilla completa ({MAX_SQUAD}): vende antes de fichar.</p>}
      </div>
    </Modal>
  );
}
