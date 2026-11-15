import { useState } from 'react';
import type { Career, Player, Position } from '../game/types';
import { PERSONALITIES, POSITION_LABEL, playerValue } from '../game/data';
import { userClub } from '../game/league';
import { bondOf, fmtMoney, squadRoles, teamMorale } from '../game/common';
import { quickSalePrice, quickSell, renewContract, renewalTerms, sellBlocker } from '../game/transfers';
import { playerBond, renewBlocker, stanceOf } from '../game/promises';
import { bondLabel } from '../game/vestuario';
import { playerHonours, potentialRange } from '../game/club';
import { BondNote } from './Palabra';
import { Cromo } from './art';
import type { Act } from '../App';
import type { Screen } from './Shell';
import { Icon, Meter, Modal, Nat, Ovr, StatusIcons, Tag, FormValue } from './kit';

const GROUPS: { label: string; pos: Position[] }[] = [
  { label: 'Porteros', pos: ['POR'] },
  { label: 'Defensas', pos: ['DFC', 'LAT'] },
  { label: 'Centrocampistas', pos: ['MCD', 'MC', 'MCO'] },
  { label: 'Delanteros', pos: ['EXT', 'DC'] },
];

const ROLE_TONE: Record<string, 'gold' | 'pos' | 'neu'> = { Estrella: 'gold', Promesa: 'pos' };

export function Squad({ career, act, go }: { career: Career; act: Act; go: (s: Screen) => void }) {
  const club = userClub(career);
  const [sel, setSel] = useState<string | null>(null);
  const [sort, setSort] = useState<'pos' | 'ovr' | 'age' | 'value'>('pos');
  const [view, setView] = useState<'tabla' | 'album'>('tabla');
  const roles = squadRoles(club.squad);
  const player = club.squad.find((p) => p.id === sel);
  const sorted = (list: Player[]) =>
    sort === 'pos' ? list.sort((a, b) => b.ovr - a.ovr)
      : sort === 'ovr' ? list.sort((a, b) => b.ovr - a.ovr)
        : sort === 'age' ? list.sort((a, b) => a.age - b.age)
          : list.sort((a, b) => playerValue(b) - playerValue(a));
  const groups = sort === 'pos' ? GROUPS.map((g) => ({ label: g.label, list: sorted(club.squad.filter((p) => g.pos.includes(p.pos))) })) : [{ label: 'Toda la plantilla', list: sorted([...club.squad]) }];
  const totalValue = club.squad.reduce((s, p) => s + playerValue(p), 0);
  const avgAge = club.squad.reduce((s, p) => s + p.age, 0) / club.squad.length;

  return (
    <div className="page">
      <div className="page-strip">
        <div><span>Jugadores</span><b>{club.squad.length}</b></div>
        <div><span>Edad media</span><b>{avgAge.toFixed(1)}</b></div>
        <div><span>Valor de plantilla</span><b>{fmtMoney(totalValue)}</b></div>
        <div><span>Moral media</span><b>{teamMorale(club.squad)}</b></div>
        <div className="strip-actions">
          <div className="seg view-seg" role="radiogroup" aria-label="Vista de la plantilla">
            <button role="radio" aria-checked={view === 'tabla'} className={view === 'tabla' ? 'on' : ''} onClick={() => setView('tabla')}>Tabla</button>
            <button role="radio" aria-checked={view === 'album'} className={view === 'album' ? 'on' : ''} onClick={() => setView('album')}>Álbum</button>
          </div>
          <label className="select">
            <span>Ordenar</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="pos">Por línea</option>
              <option value="ovr">Media</option>
              <option value="age">Edad</option>
              <option value="value">Valor</option>
            </select>
          </label>
          <button className="btn btn-ghost" onClick={() => go('tacticas')}><Icon name="tactics" size={15} /> Elegir once</button>
        </div>
      </div>

      {view === 'album' ? (
        <div className="album">
          {groups.map((g) => (
            <section key={g.label} className="album-page" aria-label={g.label}>
              <h3 className="album-head">{g.label} <span>{g.list.length}</span></h3>
              <ul className="album-grid">
                {g.list.map((p) => (
                  <li key={p.id}>
                    <div className="album-slot" role="button" tabIndex={0} aria-label={`Ficha de ${p.name}`} onClick={() => setSel(p.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(p.id); } }}>
                      <Cromo p={p} club={club} note={
                        <span className="album-foot">
                          <span className="af-row">
                            <Tag tone={ROLE_TONE[roles[p.id]] ?? 'neu'}>{roles[p.id]}</Tag>
                            {career.lineup.includes(p.id) && <span className="xi-dot">XI</span>}
                            {club.captainId === p.id && <span className="cap" title="Capitán">C</span>}
                            <StatusIcons p={p} />
                          </span>
                          <span className="af-row af-stats">
                            <span title={`Moral ${p.morale}/100`}><Icon name="heart" size={12} /><Meter value={p.morale} tone="auto" compact /><b>{p.morale}</b></span>
                            <span title={`Contrato: ${p.contract} ${p.contract === 1 ? 'año' : 'años'}`} className={p.contract <= 1 ? 'neg' : ''}><Icon name="doc" size={12} /><b>{p.contract}a</b></span>
                            <span title={`Físico ${p.fitness}%`}><Icon name="pulse" size={12} /><b>{p.fitness}%</b></span>
                          </span>
                          <BondNote career={career} playerId={p.id} />
                        </span>
                      } />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
      <div className="panel table-wrap">
        <table className="tbl squad-tbl">
          <thead>
            <tr>
              <th className="num">#</th><th>Jugador</th><th>Pos</th><th className="num">Edad</th><th className="num">MED</th><th className="num hide-sm">POT</th>
              <th className="num">Forma</th><th className="hide-sm">Moral</th><th className="hide-sm">Físico</th><th className="num hide-md">Valor</th><th className="num hide-md">Salario</th><th className="num hide-md">Contrato</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.label}>
              <tr className="group-row"><td colSpan={12}>{g.label} <span>{g.list.length}</span></td></tr>
              {g.list.map((p) => (
                <tr key={p.id} className={`click ${career.lineup.includes(p.id) ? 'in-xi' : ''}`} onClick={() => setSel(p.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(p.id)}>
                  <td className="num muted">{p.number}</td>
                  <td>
                    <div className="pl-name">
                      <b>{p.name}</b>
                      {club.captainId === p.id && <span className="cap" title="Capitán">C</span>}
                      <StatusIcons p={p} />
                    </div>
                    <div className="pl-sub"><Nat code={p.nat} /><Tag tone={ROLE_TONE[roles[p.id]] ?? 'neu'}>{roles[p.id]}</Tag>{career.lineup.includes(p.id) && <span className="xi-dot">XI</span>}</div>
                  </td>
                  <td><span className="pos-chip">{p.pos}</span></td>
                  <td className="num">{p.age}</td>
                  <td className="num"><Ovr value={p.ovr} /></td>
                  <td className="num hide-sm muted">{p.pot}</td>
                  <td className="num"><FormValue value={p.form} /></td>
                  <td className="hide-sm"><Meter value={p.morale} tone="auto" compact /></td>
                  <td className="hide-sm"><Meter value={p.fitness} tone="auto" compact /></td>
                  <td className="num hide-md">{fmtMoney(playerValue(p))}</td>
                  <td className="num hide-md muted">{fmtMoney(p.wage)}</td>
                  <td className={`num hide-md ${p.contract <= 1 ? 'neg' : ''}`}>{p.contract} {p.contract === 1 ? 'año' : 'años'}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      )}
      {player && <PlayerSheet career={career} p={player} role={roles[player.id]} onClose={() => setSel(null)} act={(op) => { const r = act(op); if (r.ok && !userClub(r.career).squad.some((x) => x.id === player.id)) setSel(null); return r; }} />}
    </div>
  );
}

/** De los tuyos sabes el techo exacto; de los jóvenes ajenos, un rango (más fino con la residencia de cantera). */
export function potText(c: Career, p: Pick<Player, 'id' | 'age' | 'pot' | 'ovr'>) {
  const [lo, hi] = potentialRange(c, p);
  return lo === hi ? String(lo) : `${lo}-${hi}`;
}

export function PlayerSheet({ career, p, role, onClose, act }: { career: Career; p: Player; role?: string; onClose: () => void; act?: Act }) {
  const [confirmSell, setConfirmSell] = useState(false);
  const own = userClub(career).squad.some((x) => x.id === p.id);
  const pers = PERSONALITIES[p.personality];
  const s = p.season;
  const avg = s.apps ? (s.ratingSum / s.apps).toFixed(2) : '—';
  const blocker = own ? sellBlocker(career, p.id) : null;
  const stance = own ? stanceOf(career, p.id) : null;
  const terms = renewalTerms(p, stance);
  const noRenew = own ? renewBlocker(career, p) : null;
  const vow = own ? playerBond(career, p.id).promise : undefined;
  const breaksVow = vow?.kind === 'no_sell' || vow?.kind === 'playing_time';
  const honours = playerHonours(career, p);
  return (
    <Modal onClose={onClose} labelledBy="ps-name">
      <div className="psheet">
        <div className="ps-head">
          <div className="ps-number">{p.number || '—'}</div>
          <div className="ps-id">
            <span className="kicker">{POSITION_LABEL[p.pos]} · {p.age} años</span>
            <h2 id="ps-name">{p.name}</h2>
            <div className="ps-tags"><Nat code={p.nat} />{role && <Tag tone={ROLE_TONE[role] ?? 'neu'}>{role}</Tag>}{p.academy && <Tag tone="pos">Cantera</Tag>}{own && p.contract <= 1 && !p.loan && <Tag tone="neg">Último año</Tag>}{p.loan && <Tag tone="neu">Cedido por el {p.loan.from}</Tag>}<StatusIcons p={p} /></div>
          </div>
          <div className="ps-ovr">
            <Ovr value={p.ovr} size="lg" />
            <span>POT {own ? p.pot : potText(career, p)}</span>
          </div>
        </div>
        <div className="ps-pers">
          <b>{pers.label}</b>
          <p>{pers.desc}</p>
        </div>
        {own && <BondNote career={career} playerId={p.id} />}
        {honours.length > 0 && (
          <ul className="ps-honours" aria-label="Hitos">
            {honours.map((h) => <li key={h.label} className={h.gold ? 'gold' : ''}>{h.gold && <Icon name="trophy" size={12} />}{h.label}</li>)}
          </ul>
        )}
        <div className="ps-grid">
          <div><span>Forma</span><b><FormValue value={p.form} /></b><Meter value={p.form - 4} max={5.5} tone="auto" /></div>
          <div><span>Moral</span><b>{p.morale}</b><Meter value={p.morale} tone="auto" /></div>
          <div><span>Físico</span><b>{p.fitness}%</b><Meter value={p.fitness} tone="auto" /></div>
          {own && <div><span>Vínculo</span><b title={bondLabel(bondOf(p)).text}>{bondOf(p)}</b><Meter value={bondOf(p)} tone="auto" /></div>}
        </div>
        <dl className="ps-stats">
          <div><dt>Partidos</dt><dd>{s.apps}</dd></div>
          <div><dt>Goles</dt><dd>{s.goals}</dd></div>
          <div><dt>Asist.</dt><dd>{s.assists}</dd></div>
          <div><dt>Nota media</dt><dd>{avg}</dd></div>
          <div><dt>MVP</dt><dd>{s.motm}</dd></div>
          <div><dt>Tarjetas</dt><dd>{s.yellow}/{s.red}</dd></div>
        </dl>
        <dl className="ps-money">
          <div><dt>Valor de mercado</dt><dd>{fmtMoney(playerValue(p))}</dd></div>
          <div><dt>Salario</dt><dd>{fmtMoney(p.wage)}/año</dd></div>
          <div><dt>Contrato</dt><dd className={p.contract <= 1 && !p.loan ? 'neg' : ''}>{p.loan ? 'Cedido hasta final de temporada' : `${p.contract} ${p.contract === 1 ? 'temporada' : 'temporadas'}`}</dd></div>
          {p.boughtFor !== undefined && <div><dt>Coste de fichaje</dt><dd>{fmtMoney(p.boughtFor)}</dd></div>}
        </dl>
        {own && act && (
          <div className="ps-actions">
            <button className="btn btn-ghost" disabled={p.contract > 2 || !!noRenew || !!p.loan} title={noRenew ?? (p.contract > 2 ? 'Solo se puede renovar con 2 o menos años de contrato' : '')} onClick={() => act((c) => renewContract(c, p.id))}>
              Renovar · {terms.years} años a {fmtMoney(terms.wage)}/año{stance === 'recela' ? ' (+25%: recela)' : stance === 'confia' ? ' (−10%: confía en ti)' : ''}
            </button>
            {confirmSell ? (
              <button className="btn btn-danger" onClick={() => act((c) => quickSell(c, p.id))}>Confirmar venta por {fmtMoney(quickSalePrice(p, career.season))}{breaksVow ? ' · rompe tu promesa' : ''}</button>
            ) : (
              <button className="btn btn-ghost btn-sell" disabled={!!blocker} title={blocker ?? ''} onClick={() => setConfirmSell(true)}>
                Venta rápida · {fmtMoney(quickSalePrice(p, career.season))}
              </button>
            )}
          </div>
        )}
        {blocker && own && <p className="muted small">{blocker}</p>}
        {noRenew && <p className="small neg">{noRenew}.</p>}
      </div>
    </Modal>
  );
}
