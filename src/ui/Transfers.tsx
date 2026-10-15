import { useState } from 'react';
import type { Career, Position } from '../game/types';
import { POSITION_LABEL, playerValue, roundMoney } from '../game/data';
import { userClub } from '../game/league';
import { fmtMoney, wageBill } from '../game/common';
import { MAX_SQUAD, acceptOffer, buyPlayer, quickSalePrice, quickSell, rejectOffer, sellBlocker, type TxResult } from '../game/transfers';
import type { Act } from '../App';
import { PlayerSheet } from './Squad';
import { Icon, Nat, Ovr, Tag } from './kit';

type Tab = 'mercado' | 'ofertas' | 'vender' | 'movimientos';

export function Transfers({ career, act }: { career: Career; act: Act }) {
  const [tab, setTab] = useState<Tab>(career.offers.length ? 'ofertas' : 'mercado');
  const [filter, setFilter] = useState<Position | 'ALL'>('ALL');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [view, setView] = useState<string | null>(null);
  const club = userClub(career);
  const market = career.market.filter((m) => filter === 'ALL' || m.pos === filter).sort((a, b) => b.ovr - a.ovr);
  const viewed = career.market.find((m) => m.id === view) ?? club.squad.find((p) => p.id === view);
  const ref = [...club.squad].sort((a, b) => b.ovr - a.ovr)[10]?.ovr ?? 60;

  const run = (op: (c: Career) => TxResult) => { const r = act(op); setConfirm(null); return r; };

  return (
    <div className="page">
      <div className="page-strip">
        <div><span>Caja disponible</span><b className={career.balance < 0 ? 'neg' : 'pos'}>{fmtMoney(career.balance)}</b></div>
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
              <button key={p} className={`chip ${filter === p ? 'on' : ''}`} onClick={() => setFilter(p)}>{p === 'ALL' ? 'Todos' : p}</button>
            ))}
            <span className="muted small chips-note">El mercado se renueva cada 6 jornadas.</span>
          </div>
          <div className="market-grid">
            {market.length === 0 && <div className="empty">No hay jugadores para ese puesto ahora mismo.</div>}
            {market.map((m) => {
              const afford = career.balance >= m.price;
              const haggle = roundMoney(m.price * 0.85);
              const delta = m.ovr - ref;
              return (
                <article key={m.id} className={`mcard ${afford ? '' : 'poor'}`}>
                  <header onClick={() => setView(m.id)} className="click">
                    <Ovr value={m.ovr} />
                    <div className="mcard-id">
                      <b>{m.name}</b>
                      <span><Nat code={m.nat} /> {POSITION_LABEL[m.pos]} · {m.age} años</span>
                    </div>
                    <div className="mcard-pot"><span>POT</span><b>{m.pot}</b></div>
                  </header>
                  <div className="mcard-tags">
                    {m.star && <Tag tone="gold">Fichaje estrella</Tag>}
                    {m.hardened && <Tag tone="neg">Sin rebajas · +20%</Tag>}
                    {m.age <= 20 && m.pot - m.ovr >= 10 && <Tag tone="pos">Promesa</Tag>}
                    {m.age >= 31 && <Tag>Veterano</Tag>}
                    {m.price < playerValue(m) && <Tag tone="gold">Ganga</Tag>}
                    <Tag tone={delta >= 3 ? 'pos' : delta <= -5 ? 'neg' : 'neu'}>{delta >= 3 ? 'Mejora el once' : delta >= -2 ? 'Nivel de titular' : 'Fondo de armario'}</Tag>
                  </div>
                  <dl className="mcard-money">
                    <div><dt>Procedencia</dt><dd>{m.fromClub}</dd></div>
                    <div><dt>Precio</dt><dd><b>{fmtMoney(m.price)}</b></dd></div>
                    <div><dt>Salario pedido</dt><dd>{fmtMoney(m.wageDemand)}/año</dd></div>
                  </dl>
                  {confirm === m.id ? (
                    <div className="mcard-actions">
                      <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Cancelar</button>
                      <button className="btn btn-primary" onClick={() => run((c) => buyPlayer(c, m.id))}>Confirmar {fmtMoney(m.price)}</button>
                    </div>
                  ) : (
                    <div className="mcard-actions">
                      <button className="btn btn-ghost" disabled={career.balance < haggle || !!m.hardened} onClick={() => run((c) => buyPlayer(c, m.id, true))} title={m.hardened ? 'El club vendedor ya no negocia: el precio subió un 20%.' : 'Rebaja del 15% con un 50% de éxito. Si fracasa, el precio sube un 20% y ya no admite rebajas.'}>
                        {m.hardened ? 'Sin rebajas' : <>Negociar {fmtMoney(haggle)}</>}
                      </button>
                      <button className="btn btn-primary" disabled={!afford} onClick={() => setConfirm(m.id)}>{afford ? 'Fichar' : 'Sin fondos'}</button>
                    </div>
                  )}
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
                  {vow && <Tag tone="neg">{vow.kind === 'no_sell' ? 'Prometiste no venderlo' : 'Le prometiste minutos'}</Tag>}
                </div>
                <div className="offer-actions">
                  <button className="btn btn-ghost" onClick={() => run((c) => rejectOffer(c, o.id))}>Rechazar</button>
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
                    <td className="num">{fmtMoney(quickSalePrice(p))}</td>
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
      {viewed && <PlayerSheet career={career} p={viewed} onClose={() => setView(null)} act={(op) => { const r = run(op); setView(null); return r; }} />}
      <p className="muted small foot-note"><Icon name="alert" size={12} /> Los salarios se pagan cada jornada: cada fichaje pesa en la caja durante toda la temporada.</p>
    </div>
  );
}
