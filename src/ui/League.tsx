import { useState } from 'react';
import type { Career } from '../game/types';
import { club as clubOf, table, topScorers, totalMatchdays } from '../game/league';
import { Crest, FormChips } from './kit';

export function League({ career }: { career: Career }) {
  const [tab, setTab] = useState<'tabla' | 'jornadas' | 'goleadores'>('tabla');
  const [md, setMd] = useState(Math.max(1, Math.min(career.md - 1, totalMatchdays(career))) || 1);
  const tbl = table(career);
  const n = tbl.length;

  return (
    <div className="page">
      <div className="tabs" role="tablist">
        {([['tabla', 'Clasificación'], ['jornadas', 'Jornadas'], ['goleadores', 'Goleadores']] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === 'tabla' && (
        <div className="panel table-wrap">
          <table className="tbl league-tbl">
            <thead>
              <tr><th className="num">#</th><th>Club</th><th className="num">PJ</th><th className="num">G</th><th className="num">E</th><th className="num">P</th><th className="num hide-sm">GF</th><th className="num hide-sm">GC</th><th className="num">DG</th><th className="num">PTS</th><th className="hide-sm">Forma</th></tr>
            </thead>
            <tbody>
              {tbl.map((r, i) => {
                const cl = clubOf(career, r.clubId);
                const zone = i === 0 ? 'champ' : i < 4 ? 'eu' : i >= n - 2 ? 'rel' : 'mid';
                return (
                  <tr key={r.clubId} className={r.clubId === career.clubId ? 'me' : ''}>
                    <td className={`num pos-cell zone-${zone}`}>{r.p ? i + 1 : '–'}</td>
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
            <span><i className="zone-eu" /> Plazas europeas</span>
            <span><i className="zone-rel" /> Descenso</span>
          </div>
        </div>
      )}

      {tab === 'jornadas' && (
        <div className="panel">
          <div className="md-picker">
            <button className="btn btn-ghost btn-sm" disabled={md <= 1} onClick={() => setMd(md - 1)} aria-label="Jornada anterior">‹</button>
            <b>Jornada {md}</b>
            <button className="btn btn-ghost btn-sm" disabled={md >= totalMatchdays(career)} onClick={() => setMd(md + 1)} aria-label="Jornada siguiente">›</button>
          </div>
          <ul className="fixture-list">
            {career.fixtures.filter((f) => f.md === md).map((f) => {
              const h = clubOf(career, f.home), a = clubOf(career, f.away);
              const mine = f.home === career.clubId || f.away === career.clubId;
              return (
                <li key={f.id} className={mine ? 'me' : ''}>
                  <span className="fx-team fx-home">{h.name} <Crest club={h} size={22} /></span>
                  <b className="fx-score">{f.result ? `${f.result.hg} - ${f.result.ag}` : 'vs'}</b>
                  <span className="fx-team"><Crest club={a} size={22} /> {a.name}</span>
                </li>
              );
            })}
          </ul>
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
    </div>
  );
}
