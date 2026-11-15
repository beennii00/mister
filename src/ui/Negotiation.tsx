// Mesa de negociación: el fichaje deja de resolverse en seco. El resultado lo decide el motor (buyPlayer,
// mismas probabilidades y penalizaciones de la Fase 1); aquí solo se escenifica con su pausa y su sello.
import { useEffect, useRef, useState } from 'react';
import type { Career, MarketPlayer } from '../game/types';
import { roundMoney } from '../game/data';
import { userClub } from '../game/league';
import { fmtMoney, wageBill } from '../game/common';
import { COUNTER, COUNTER_WALK, HAGGLE_DISCOUNT, HAGGLE_PENALTY, MAX_SQUAD, acceptOffer, buyPlayer, counterAmount, counterChance, counterOffer, haggleChance, rejectOffer, sellBlocker, signingYears, type CounterKind } from '../game/transfers';
import { playerValue } from '../game/data';
import type { Offer, Player } from '../game/types';
import type { Act } from '../App';
import { Cromo, Portrait, hashSeed, identityFor, kitOf } from './art';
import { Icon, Meter, Modal } from './kit';
import { reducedMotion } from './prefs';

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
const reduced = () => typeof window !== 'undefined' && reducedMotion();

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
  const deal = m.deal ?? 'traspaso';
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
          <p className="small">{deal === 'libre' ? `Con el agente de ${m.name}, que llega sin equipo` : deal === 'cesion' ? `Con el ${m.fromClub}, que cede a ${m.name} una temporada` : `Con el ${m.fromClub} por ${m.name}`}</p>
        </header>

        <div className="nego-table">
          <figure className="nego-side">
            <div className="nego-art"><Portrait seed={`${me.id}:presidente`} role="presidente" kit={kitOf(me)} size={96} label={`Presidente del ${me.name}`} /></div>
            <figcaption><b>Tu presidente</b><span>Caja: {fmtMoney(career.balance)}</span></figcaption>
          </figure>
          <div className="nego-card"><Cromo p={m} club={seller} role={deal === 'libre' ? 'Libre' : deal === 'cesion' ? 'Cedible' : 'En venta'} /></div>
          <figure className="nego-side">
            <div className="nego-art"><Portrait seed={`${m.id}:agente`} role="agente" kit={kitOf(seller)} size={96} label={`Agente de ${m.name}`} /></div>
            <figcaption><b>Su agente</b><span>{m.fromClub}</span></figcaption>
            <p className="nego-speech" aria-live="polite">{speech}{busy && <span className="nego-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>}</p>
          </figure>
        </div>

        <dl className="nego-terms">
          <div><dt>{deal === 'libre' ? 'Prima de fichaje' : deal === 'cesion' ? 'Canon de cesión' : 'Traspaso'}</dt><dd>{fmtMoney(m.price)}{m.hardened && <small> (+{Math.round((HAGGLE_PENALTY - 1) * 100)}% tras el regateo)</small>}</dd></div>
          <div><dt>Salario pedido</dt><dd>{fmtMoney(m.wageDemand)}/año</dd></div>
          <div><dt>Contrato</dt><dd>{deal === 'cesion' ? 'Hasta final de temporada (luego vuelve a su club)' : `${years} temporadas`}</dd></div>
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

// ——— Venta: un club pregunta por un jugador tuyo y tú puedes apretar ———
type SalePhase =
  | { step: 'mesa' }
  | { step: 'deliberando' }
  | { step: 'resultado'; outcome: 'vendido' | 'firme' | 'retirada' | 'imposible'; msg: string };

const SALE_LINES = {
  mesa: '«{name} encaja en nuestro proyecto. Esta es nuestra oferta.»',
  firme: '«Es nuestra última palabra. Lo toma o lo deja.»',
  vendido: '«Cerrado. {name} pasa mañana el reconocimiento médico.»',
  retirada: '«Así no hay manera. Buscaremos en otro sitio.»',
};
const STAMP = { vendido: 'Venta cerrada', firme: 'El comprador se planta', retirada: 'Oferta retirada', imposible: 'Operación imposible' };

export function SaleNegotiation({ career, offerId, act, onClose }: { career: Career; offerId: string; act: Act; onClose: () => void }) {
  const [phase, setPhase] = useState<SalePhase>({ step: 'mesa' });
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const me = userClub(career);
  const live = career.offers.find((x) => x.id === offerId);
  const livePlayer = live && me.squad.find((x) => x.id === live.playerId);
  // Al cerrarse la venta o retirarse la oferta desaparecen de la carrera: se conserva la última foto
  const snap = useRef<{ o: Offer; p: Player } | undefined>(live && livePlayer ? { o: live, p: livePlayer } : undefined);
  if (live && livePlayer) snap.current = { o: live, p: livePlayer };
  if (!snap.current) return null;
  const { o, p } = snap.current;

  const buyer = identityFor(o.fromClub, career.clubs);
  const value = playerValue(p);
  const blocker = live ? sellBlocker(career, p.id) : null;
  const vow = career.promises.find((x) => x.status === 'pending' && x.targetId === p.id && (x.kind === 'no_sell' || x.kind === 'playing_time'));
  const busy = phase.step === 'deliberando';
  const closed = phase.step === 'resultado' && (phase.outcome === 'vendido' || phase.outcome === 'retirada');
  const chance = counterChance(career, o, 'modesta');
  const say = (k: keyof typeof SALE_LINES) => SALE_LINES[k].replace('{name}', p.name);
  const pct = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;

  const counter = (kind: CounterKind) => {
    setPhase({ step: 'deliberando' });
    // El director deportivo lo consulta; con movimiento reducido la pausa es breve
    timer.current = window.setTimeout(() => {
      const r = act((c) => counterOffer(c, offerId, kind), { quiet: true });
      const still = r.career.offers.find((x) => x.id === offerId);
      setPhase({ step: 'resultado', outcome: r.ok ? 'vendido' : still?.hardened ? 'firme' : still ? 'imposible' : 'retirada', msg: r.msg });
    }, reduced() ? 450 : 1700);
  };
  const accept = () => {
    const r = act((c) => acceptOffer(c, offerId), { quiet: true });
    setPhase({ step: 'resultado', outcome: r.ok ? 'vendido' : 'imposible', msg: r.msg });
  };
  const reject = () => { act((c) => rejectOffer(c, offerId)); onClose(); };

  const speech = busy
    ? 'Lo consulta con su presidente…'
    : phase.step === 'resultado' && phase.outcome !== 'imposible' ? say(phase.outcome) : say(o.hardened ? 'firme' : 'mesa');

  return (
    <Modal onClose={busy ? undefined : onClose} labelledBy="sale-title" wide>
      <div className={`nego ${busy ? 'is-busy' : ''}`}>
        <header className="nego-head">
          <span className="clip-stamp">Despacho · Venta</span>
          <h2 id="sale-title" className="clip-title">Mesa de negociación</h2>
          <p className="small">El {o.fromClub} quiere a {p.name}</p>
        </header>

        <div className="nego-table">
          <figure className="nego-side">
            <div className="nego-art"><Portrait seed={`${me.id}:presidente`} role="presidente" kit={kitOf(me)} size={96} label={`Presidente del ${me.name}`} /></div>
            <figcaption><b>Tu presidente</b><span>Caja: {fmtMoney(career.balance)}</span></figcaption>
          </figure>
          <div className="nego-card"><Cromo p={p} club={me} role="Le quieren" /></div>
          <figure className="nego-side">
            <div className="nego-art"><Portrait seed={`${o.fromClub}:director`} role="director" kit={kitOf(buyer)} size={96} label={`Director deportivo del ${o.fromClub}`} /></div>
            <figcaption><b>Su director deportivo</b><span>{o.fromClub}</span></figcaption>
            <p className="nego-speech" aria-live="polite">{speech}{busy && <span className="nego-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>}</p>
          </figure>
        </div>

        <dl className="nego-terms">
          <div><dt>Ofrecen</dt><dd>{fmtMoney(o.amount)} <small>({pct(o.amount / value - 1)} sobre su valor)</small></dd></div>
          <div><dt>Valor de mercado</dt><dd>{fmtMoney(value)}</dd></div>
          <div><dt>Te costó</dt><dd>{p.boughtFor !== undefined ? fmtMoney(p.boughtFor) : p.academy ? 'Canterano' : '—'}</dd></div>
          <div><dt>Ahorro salarial</dt><dd>{fmtMoney(p.wage)}/año · {p.contract} {p.contract === 1 ? 'temporada' : 'temporadas'} de contrato</dd></div>
        </dl>

        <div className={`nego-patience ${busy ? 'is-tense' : ''}`}>
          <div className="nego-patience-top">
            <span className="label">Margen del comprador</span>
            <b>{o.hardened ? 'Agotado' : `${Math.round(chance * 100)}%`}</b>
          </div>
          <Meter value={o.hardened ? 0 : chance * 100} tone={o.hardened ? 'red' : chance >= 0.6 ? 'green' : 'amber'} label="Probabilidad de que acepte pagar un poco más" />
          <p className="small">
            {o.hardened
              ? 'Ya no mejora su oferta: solo queda aceptarla o rechazarla.'
              : `Si pides un ${Math.round(COUNTER.modesta * 100)}% más, lo acepta ${Math.round(chance * 100)} de cada 100 veces; si no, ${Math.round(COUNTER_WALK.modesta * 100)} de cada 100 se levanta de la mesa y el resto se planta en su cifra. Si pides un ${Math.round(COUNTER.ambiciosa * 100)}% más, ${Math.round(counterChance(career, o, 'ambiciosa') * 100)} de cada 100; si no, retira la oferta.`}
          </p>
        </div>

        {vow && !closed && <p className="small neg">{vow.kind === 'no_sell' ? `Prometiste no vender a ${p.name}` : `Le prometiste minutos a ${p.name}`}: venderlo rompe tu palabra.</p>}

        {phase.step === 'resultado' && (
          <div className={`nego-result ${phase.outcome === 'vendido' ? 'ok' : 'ko'}`} role="status">
            <span className="nego-stamp">{STAMP[phase.outcome]}</span>
            <p>{phase.msg}</p>
          </div>
        )}

        <div className="nego-actions">
          {closed ? (
            <button className="btn btn-primary" onClick={onClose} autoFocus>Volver a las ofertas</button>
          ) : (
            <>
              <button className="btn btn-ghost" onClick={reject} disabled={busy}>Rechazar</button>
              {!o.hardened && (['modesta', 'ambiciosa'] as const).map((k) => (
                <button key={k} className="btn btn-ghost" disabled={busy || !!blocker} title={blocker ?? ''} onClick={() => counter(k)}>
                  Pedir {fmtMoney(counterAmount(o, k))} (+{Math.round(COUNTER[k] * 100)}%)
                </button>
              ))}
              <button className="btn btn-play" disabled={busy || !!blocker} title={blocker ?? ''} onClick={accept}>
                <Icon name="check" size={15} /> {vow ? 'Aceptar y romper la promesa' : `Aceptar ${fmtMoney(o.amount)}`}
              </button>
            </>
          )}
        </div>
        {blocker && !closed && <p className="small neg">{blocker}</p>}
      </div>
    </Modal>
  );
}
