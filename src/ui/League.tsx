import { useState } from 'react';
import type { Career, Cup, Division } from '../game/types';
import { DIVISION_NAME } from '../game/data';
import { DIVISIONS, club as clubOf, divisionClubs, table, topScorers, totalMatchdays, userDivision, zoneOf } from '../game/league';
import { Crest, FormChips, Icon } from './kit';

type Tab = 'd1' | 'd2' | 'd3' | 'jornadas' | 'goleadores' | 'copa' | 'europa';

export function League({ career }: { career: Career }) {
  const [tab, setTab] = useState<Tab>(`d${userDivision(career)}`);
  const [md, setMd] = useState(Math.max(1, Math.min(career.md - 1, totalMatchdays(career))) || 1);
  const cups = new Map(career.cups.map((x) => [x.id, x]));
  const tabs: [Tab, string][] = [
    ['d1', '1ª División'], ['d2', '2ª División'], ['d3', '3ª División'], ['jornadas', 'Jornadas'], ['goleadores', 'Goleadores'],
    ...(cups.has('copa') ? [['copa', 'Copa'] as [Tab, string]] : []),
    ...(cups.has('europa') ? [['europa', 'Europa'] as [Tab, string]] : []),
  ];
  const mine = userDivision(career);

  return (
    <div className="page">
      <div className="tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {(tab === 'd1' || tab === 'd2' || tab === 'd3') && <DivisionTable career={career} d={Number(tab[1]) as Division} />}

      {tab === 'jornadas' && (
        <div className="panel">
          <div className="md-picker">
            <button className="btn btn-ghost btn-sm" disabled={md <= 1} onClick={() => setMd(md - 1)} aria-label="Jornada anterior">‹</button>
            <b>Jornada {md}</b>
            <button className="btn btn-ghost btn-sm" disabled={md >= totalMatchdays(career)} onClick={() => setMd(md + 1)} aria-label="Jornada siguiente">›</button>
          </div>
          {[mine, ...DIVISIONS.filter((d) => d !== mine)].map((d) => {
            const ids = new Set(divisionClubs(career, d).map((x) => x.id));
            return (
              <section key={d} className="md-division">
                <h3 className="label">{DIVISION_NAME[d]}</h3>
                <ul className="fixture-list">
                  {career.fixtures.filter((f) => f.md === md && ids.has(f.home)).map((f) => {
                    const h = clubOf(career, f.home), a = clubOf(career, f.away);
                    const me = f.home === career.clubId || f.away === career.clubId;
                    return (
                      <li key={f.id} className={me ? 'me' : ''}>
                        <span className="fx-team fx-home">{h.name} <Crest club={h} size={22} /></span>
                        <b className="fx-score">{f.result ? `${f.result.hg} - ${f.result.ag}` : 'vs'}</b>
                        <span className="fx-team"><Crest club={a} size={22} /> {a.name}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {tab === 'goleadores' && (
        <div className="panel table-wrap">
          <table className="tbl">
            <thead><tr><th className="num">#</th><th>Jugador</th><th>Club</th><th className="num">Goles</th><th className="num">Asist.</th><th className="num hide-sm">PJ</th></tr></thead>
            <tbody>
              {topScorers(career, 15).map(({ player, club }, i) => (
                <tr key={player.id} className={club.id === career.clubId ? 'me' : ''}>
                  <td className="num muted">{i + 1}</td>
                  <td><b>{player.name}</b> <span className="muted small">{player.age} años</span></td>
                  <td className="club-cell"><Crest club={club} size={18} /><span>{club.name}</span></td>
                  <td className="num"><b>{player.season.goals}</b></td>
                  <td className="num">{player.season.assists}</td>
                  <td className="num hide-sm muted">{player.season.apps}</td>
                </tr>
              ))}
              {topScorers(career).length === 0 && <tr><td colSpan={6} className="muted">Todavía no se ha marcado ningún gol.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {(tab === 'copa' || tab === 'europa') && cups.get(tab) && <Bracket career={career} cup={cups.get(tab)!} />}
    </div>
  );
}

function DivisionTable({ career, d }: { career: Career; d: Division }) {
  const tbl = table(career, d);
  const n = tbl.length;
  return (
    <div className="panel table-wrap">
      <table className="tbl league-tbl">
        <thead>
          <tr><th className="num">#</th><th>Club</th><th className="num">PJ</th><th className="num">G</th><th className="num">E</th><th className="num">P</th><th className="num hide-sm">GF</th><th className="num hide-sm">GC</th><th className="num">DG</th><th className="num">PTS</th><th className="hide-sm">Forma</th></tr>
        </thead>
        <tbody>
          {tbl.map((r, i) => {
            const cl = clubOf(career, r.clubId);
            return (
              <tr key={r.clubId} className={r.clubId === career.clubId ? 'me' : ''}>
                <td className={`num pos-cell zone-${zoneOf(d, i + 1, n)}`}>{r.p ? i + 1 : '–'}</td>
                <td className="club-cell"><Crest club={cl} size={24} /><span>{cl.name}</span></td>
                <td className="num">{r.p}</td><td className="num">{r.w}</td><td className="num">{r.d}</td><td className="num">{r.l}</td>
                <td className="num hide-sm muted">{r.gf}</td><td className="num hide-sm muted">{r.ga}</td>
                <td className="num">{r.gd > 0 ? `+${r.gd}` : r.gd}</td>
                <td className="num"><b>{r.pts}</b></td>
                <td className="hide-sm"><FormChips form={r.form} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="legend">
        <span><i className="zone-champ" /> Campeón</span>
        {d === 1 ? <span><i className="zone-eu" /> Copa Continental</span> : <span><i className="zone-up" /> Ascenso</span>}
        <span><i className="zone-rel" /> {d === 3 ? 'Zona de cese' : 'Descenso'}</span>
      </div>
    </div>
  );
}

/** Cuadro de eliminatorias: una columna por ronda. */
function Bracket({ career, cup }: { career: Career; cup: Cup }) {
  return (
    <div className="panel bracket-wrap">
      <div className="bracket" style={{ ['--rounds' as string]: cup.rounds.length }}>
        {cup.rounds.map((r) => (
          <section key={r.name} className="br-round" aria-label={r.name}>
            <h3 className="label">{r.name} <span>J{r.md}</span></h3>
            {r.ties.length === 0 ? <p className="br-empty">Por sortear</p> : (
              <ul>
                {r.ties.map((t) => (
                  <li key={t.id} className={`br-tie ${t.home === career.clubId || t.away === career.clubId ? 'me' : ''}`}>
                    {(['home', 'away'] as const).map((side) => {
                      const id = t[side];
                      const cl = clubOf(career, id);
                      return (
                        <span key={side} className={`br-side ${t.winner === id ? 'win' : t.winner ? 'lose' : ''}`}>
                          <Crest club={cl} size={18} />
                          <span className="br-name">{cl.name}</span>
                          <b>{t.result ? (side === 'home' ? t.result.hg : t.result.ag) : ''}</b>
                        </span>
                      );
                    })}
                    {t.result?.pens && <small className="br-pens">{t.result.pens[0]}-{t.result.pens[1]} en los penaltis</small>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      {cup.champion && <p className="br-champ"><Icon name="trophy" size={16} /> {clubOf(career, cup.champion).name}, campeón de la {cup.name}</p>}
    </div>
  );
}
