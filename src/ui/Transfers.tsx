import { useState } from 'react';
import type { Career, Position } from '../game/types';
import { POSITION_LABEL, playerValue, roundMoney } from '../game/data';
import { userClub } from '../game/league';
import { fmtMoney, wageBill } from '../game/common';
import { HAGGLE_DISCOUNT, MAX_SQUAD, acceptOffer, quickSalePrice, quickSell, rejectOffer, sellBlocker, type TxResult } from '../game/transfers';
import type { Act } from '../App';
import { PlayerSheet, potText } from './Squad';
import { Negotiation, SaleNegotiation } from './Negotiation';
import { Nat, Ovr, Tag } from './kit';
import { DEAL_LABEL } from '../game/market';
import { PlayerFace, identityFor } from './art';

type Tab = 'mercado' | 'ofertas' | 'vender' | 'movimientos';

export function Transfers({ career, act }: { career: Career; act: Act }) {
  const [tab, setTab] = useState<Tab>(career.offers.length ? 'ofertas' : 'mercado');
  const [filter, setFilter] = useState<Position | 'ALL'>('ALL');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [deal, setDeal] = useState<string | null>(null); // mesa de negociación abierta
  const [sale, setSale] = useState<string | null>(null); // mesa de venta de una oferta recibida
  const [view, setView] = useState<string | null>(null);
  const club = userClub(career);
  const market = career.market.filter((m) => filter === 'ALL' || m.pos === filter).sort((a, b) => b.ovr - a.ovr);
  const viewed = career.market.find((m) => m.id === view) ?? club.squad.find((p) => p.id === view);
  const ref = [...club.squad].sort((a, b) => b.ovr - a.ovr)[10]?.ovr ?? 60;

  const run = (op: (c: Career) => TxResult) => { const r = act(op); setConfirm(null); return r; };

  return (
    <div className="page">
      <div className="page-strip">
        <div><span>Masa salarial</span><b>{fmtMoney(wageBill(career))}/año</b></div>
        <div><span>Plantilla</span><b>{club.squad.length}/{MAX_SQUAD}</b></div>
        <div><span>Referencia del once</span><b>{ref} MED</b></div>
      </div>

      <div className="tabs" role="tablist">
        {([['mercado', 'Mercado', career.market.length], ['ofertas', 'Ofertas recibidas', career.offers.length], ['vender', 'Vender', 0], ['movimientos', 'Movimientos', 0]] as const).map(([id, label, n]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}{n > 0 && <em>{n}</em>}
          </button>
        ))}
      </div>

      {tab === 'mercado' && (
        <>
          <div className="chips-row">
            {(['ALL', 'POR', 'DFC', 'LAT', 'MCD', 'MC', 'MCO', 'EXT', 'DC'] as const).map((p) => (
              <button key={p} className={`chip ${filter === p ? 'on' : ''}`} onClick={() => setFilter(p)} aria-label={p === 'ALL' ? 'Todos los puestos' : `${POSITION_LABEL[p]}: ${career.market.filter((m) => m.pos === p).length} disponibles`}>
                {p === 'ALL' ? 'Todos' : p}{p !== 'ALL' && <small className="chip-n">{career.market.filter((m) => m.pos === p).length}</small>}
              </button>
            ))}
            <span className="muted small chips-note">Cada jornada entran y salen jugadores</span>
          </div>
          <div className="market-grid">
            {market.length === 0 && <div className="empty">No hay jugadores para ese puesto ahora mismo.</div>}
            {market.map((m) => {
              // Lo mínimo para sentarse: el precio con rebaja, o el precio entero si ya no hay regateo
              const floor = m.hardened ? m.price : roundMoney(m.price * (1 - HAGGLE_DISCOUNT));
              const afford = career.balance >= floor;
              const delta = m.ovr - ref;
              const seller = identityFor(m.fromClub, career.clubs);
              const left = m.until !== undefined ? m.until - (career.season * 100 + career.md) : undefined;
              return (
                <article key={m.id} className={`mcard ${afford ? '' : 'poor'}`}>
                  <header onClick={() => setView(m.id)} className="click">
                    <span className="mcard-face"><PlayerFace p={m} club={seller} size={52} /></span>
                    <div className="mcard-id">
                      <b>{m.name}</b>
                      <span><Nat code={m.nat} /> {m.pos} · {m.age} años · pot {potText(career, m)}</span>
                      <span className="mcard-from">{m.fromClub}</span>
                    </div>
                    <Ovr value={m.ovr} />
                  </header>
                  <div className="mcard-tags">
                    {m.deal === 'libre' && <Tag tone="pos">Libre</Tag>}
                    {m.deal === 'cesion' && <Tag tone="neu">Cedido · 1 temporada</Tag>}
                    {m.star && <Tag tone="gold">Estrella</Tag>}
                    {m.hardened && <Tag tone="neg">Sin rebajas</Tag>}
                    {m.age <= 20 && m.pot - m.ovr >= 10 && <Tag tone="pos">Promesa</Tag>}
                    {(m.deal ?? 'traspaso') === 'traspaso' && m.price < playerValue(m) && <Tag tone="gold">Ganga</Tag>}
                    {m.age >= 31 && <Tag tone="neu">Veterano</Tag>}
                    {delta >= 3 && <Tag tone="pos">Mejora el once</Tag>}
                    {left !== undefined && left <= 2 && <Tag tone="neg">{left <= 1 ? 'Última jornada' : 'Se va en 2 jornadas'}</Tag>}
                  </div>
                  <p className="mcard-price" title={`${DEAL_LABEL[m.deal ?? 'traspaso']} · salario que pide`}><span className="mcard-deal">{m.deal === 'libre' ? 'Prima' : m.deal === 'cesion' ? 'Canon' : 'Traspaso'}</span> <b>{fmtMoney(m.price)}</b> · {fmtMoney(m.wageDemand)}/año</p>
                  <button className="btn btn-primary btn-block" disabled={!afford} onClick={() => setDeal(m.id)}>{afford ? 'Negociar' : 'Sin fondos'}</button>
                </article>
              );
            })}
          </div>
        </>
      )}

      {tab === 'ofertas' && (
        <div className="offers">
          {career.offers.length === 0 && <div className="empty">Ningún club ha preguntado por tus jugadores. Los buenos partidos atraen ofertas.</div>}
          {career.offers.map((o) => {
            const p = club.squad.find((x) => x.id === o.playerId);
            if (!p) return null;
            const value = playerValue(p);
            const blocker = sellBlocker(career, p.id);
            const vow = career.promises.find((x) => x.status === 'pending' && x.targetId === p.id && (x.kind === 'no_sell' || x.kind === 'playing_time'));
            return (
              <article key={o.id} className="panel offer">
                <div className="offer-main click" onClick={() => setView(p.id)}>
                  <Ovr value={p.ovr} />
                  <div>
                    <span className="kicker">Oferta del {o.fromClub}</span>
                    <h3>{p.name}</h3>
                    <span className="muted small">{POSITION_LABEL[p.pos]} · {p.age} años · valor {fmtMoney(value)}{p.boughtFor !== undefined ? ` · costó ${fmtMoney(p.boughtFor)}` : ''}</span>
                  </div>
                </div>
                <div className="offer-amount">
                  <b>{fmtMoney(o.amount)}</b>
                  <Tag tone={o.amount >= value ? 'pos' : 'neg'}>{o.amount >= value ? `+${Math.round((o.amount / value - 1) * 100)}% sobre su valor` : `${Math.round((o.amount / value - 1) * 100)}% bajo su valor`}</Tag>
                  <span className="muted small">Expira tras la jornada {o.expiresMd - 1}</span>
                  {o.hardened && <Tag tone="neg">No negocia más</Tag>}
                  {vow && <Tag tone="neg">{vow.kind === 'no_sell' ? 'Prometiste no venderlo' : 'Le prometiste minutos'}</Tag>}
                </div>
                <div className="offer-actions">
                  <button className="btn btn-ghost" onClick={() => run((c) => rejectOffer(c, o.id))}>Rechazar</button>
                  <button className="btn btn-ghost" disabled={!!blocker || o.hardened} title={blocker ?? (o.hardened ? 'Ya no mejora su oferta' : 'Pedir más dinero')} onClick={() => setSale(o.id)}>Negociar</button>
                  <button className="btn btn-primary" disabled={!!blocker} title={blocker ?? ''} onClick={() => run((c) => acceptOffer(c, o.id))}>{vow ? 'Aceptar y romper la promesa' : 'Aceptar'}</button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {tab === 'vender' && (
        <div className="panel table-wrap">
          <table className="tbl">
            <thead><tr><th>Jugador</th><th>Pos</th><th className="num">Edad</th><th className="num">MED</th><th className="num hide-sm">Valor</th><th className="num">Venta rápida</th><th /></tr></thead>
            <tbody>
              {[...club.squad].sort((a, b) => playerValue(b) - playerValue(a)).map((p) => {
                const blocker = sellBlocker(career, p.id);
                return (
                  <tr key={p.id}>
                    <td className="click" onClick={() => setView(p.id)}><b>{p.name}</b>{career.lineup.includes(p.id) && <span className="xi-dot">XI</span>}</td>
                    <td><span className="pos-chip">{p.pos}</span></td>
                    <td className="num">{p.age}</td>
                    <td className="num"><Ovr value={p.ovr} size="sm" /></td>
                    <td className="num hide-sm muted">{fmtMoney(playerValue(p))}</td>
                    <td className="num">{fmtMoney(quickSalePrice(p, career.season))}</td>
                    <td className="num">
                      {confirm === p.id
                        ? <button className="btn btn-danger btn-sm" onClick={() => run((c) => quickSell(c, p.id))}>Confirmar</button>
                        : <button className="btn btn-ghost btn-sm" disabled={!!blocker} title={blocker ?? 'Venta inmediata al 80% de su valor'} onClick={() => setConfirm(p.id)}>Vender</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'movimientos' && (
        <div className="panel table-wrap">
          <table className="tbl">
            <thead><tr><th>Temporada</th><th>Jornada</th><th>Concepto</th><th className="num">Importe</th></tr></thead>
            <tbody>
              {career.ledger.length === 0 && <tr><td colSpan={4} className="muted">Todavía no hay movimientos.</td></tr>}
              {[...career.ledger].reverse().slice(0, 60).map((l, i) => (
                <tr key={i}>
                  <td className="muted">T{l.season}</td><td className="muted">J{l.md}</td><td>{l.label}</td>
                  <td className={`num ${l.amount >= 0 ? 'pos' : 'neg'}`}>{fmtMoney(l.amount, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {deal && <Negotiation career={career} playerId={deal} act={act} onClose={() => setDeal(null)} />}
      {sale && <SaleNegotiation career={career} offerId={sale} act={act} onClose={() => setSale(null)} />}
      {viewed && <PlayerSheet career={career} p={viewed} onClose={() => setView(null)} act={(op) => { const r = run(op); setView(null); return r; }} />}
    </div>
  );
}
