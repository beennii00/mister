import { useState } from 'react';
import type { Career } from '../game/types';
import { LEAGUE_NAME } from '../game/data';
import { club as clubOf, objectiveLabel, table, userClub } from '../game/league';
import { fmtMoney } from '../game/common';
import { expiringPlayers } from '../game/season';
import { renewalTerms } from '../game/transfers';
import { renewBlocker, stanceOf } from '../game/promises';
import { AiBadge, Crest, Icon, Ovr, seasonLabel } from './kit';

export function SeasonEnd({ career, onNext }: { career: Career; onNext: (renewIds: string[]) => void }) {
  const s = career.pendingSeason!;
  const me = userClub(career);
  const tbl = table(career);
  const expiring = expiringPlayers(career);
  const [renew, setRenew] = useState<Set<string>>(() => new Set(expiring.filter((p) => p.age <= 30 && p.ovr >= 60).map((p) => p.id)));
  const writing = career.narratives.some((n) => n.targetId === s.story.id);
  const champion = clubOf(career, s.champion);
  const toggle = (id: string) => setRenew((r) => { const n = new Set(r); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const extraWages = expiring.filter((p) => renew.has(p.id) && !renewBlocker(career, p)).reduce((sum, p) => sum + renewalTerms(p, stanceOf(career, p.id)).wage - p.wage, 0);

  return (
    <div className="season-end">
      <header className="se-hero">
        <Crest club={me} size={110} />
        <div>
          <span className="kicker">Fin de temporada {seasonLabel(s.year)} · {LEAGUE_NAME}</span>
          <h1>{s.position}º puesto</h1>
          <div className={`stamp ${s.met ? 'stamp-ok' : 'stamp-ko'}`}>{s.met ? 'Objetivo cumplido' : 'Objetivo fallado'}</div>
          <p className="muted">Objetivo: {objectiveLabel(s.target)} · {s.points} pts · {s.w}V {s.d}E {s.l}D · {s.gf}-{s.ga} en goles</p>
        </div>
      </header>

      <div className="se-grid">
        <section className="panel se-story">
          <div className="report-meta"><span className="label">El Área · Balance</span><AiBadge ai={s.story.ai} />{writing && <span className="muted small writing">Redactando con IA…</span>}</div>
          <h2 className="serif">{s.story.title}</h2>
          {s.story.body.split('\n\n').map((p, i) => <p key={i}>{p}</p>)}
        </section>

        <section className="panel">
          <span className="label">Premios y finanzas</span>
          <dl className="fin-rows">
            <div><dt>Premio por clasificación</dt><dd className="pos">{fmtMoney(s.prize, true)}</dd></div>
            <div><dt>Prima de la junta</dt><dd className={s.bonus ? 'pos' : 'muted'}>{s.bonus ? fmtMoney(s.bonus, true) : '—'}</dd></div>
            {s.sponsorPenalty > 0 && <div><dt>Cláusula de patrocinio</dt><dd className="neg">{fmtMoney(-s.sponsorPenalty)}</dd></div>}
            <div><dt>Confianza de la junta</dt><dd className={s.boardDelta >= 0 ? 'pos' : 'neg'}>{s.boardDelta >= 0 ? '+' : ''}{s.boardDelta} → {Math.round(career.board.confidence)}</dd></div>
            <div className="fin-total"><dt>Caja actual</dt><dd>{fmtMoney(career.balance)}</dd></div>
          </dl>
          <span className="label label-gap">Premios individuales</span>
          <dl className="fin-rows">
            <div><dt>Campeón</dt><dd><Crest club={champion} size={16} /> {champion.name}</dd></div>
            {s.topScorer && <div><dt>Máximo goleador</dt><dd>{s.topScorer.name} · {s.topScorer.goals} goles</dd></div>}
            {s.bestPlayer && <div><dt>Mejor jugador</dt><dd>{s.bestPlayer.name} · {s.bestPlayer.avg.toFixed(2)}</dd></div>}
            {s.breakout && <div><dt>Revelación</dt><dd>{s.breakout.name} · {s.breakout.from} → {s.breakout.to}</dd></div>}
          </dl>
        </section>

        <section className="panel">
          <span className="label">Evolución de la plantilla</span>
          <ul className="dev-list">
            {s.changes.length === 0 && <li className="muted small">Sin cambios notables.</li>}
            {s.changes.map((c) => (
              <li key={c.name}>
                <span>{c.name} <small className="muted">{c.age} años</small></span>
                <span className="dev-num"><Ovr value={c.from} size="sm" /> <Icon name={c.to > c.from ? 'arrowUp' : 'arrowDown'} size={13} className={c.to > c.from ? 'pos' : 'neg'} /> <Ovr value={c.to} size="sm" /></span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <span className="label">Clasificación final</span>
          <table className="tbl tbl-compact">
            <tbody>
              {tbl.map((r, i) => {
                const cl = clubOf(career, r.clubId);
                return (
                  <tr key={r.clubId} className={r.clubId === me.id ? 'me' : ''}>
                    <td className={`pos-cell zone-${i === 0 ? 'champ' : i < 4 ? 'eu' : i >= tbl.length - 2 ? 'rel' : 'mid'}`}>{i + 1}</td>
                    <td className="club-cell"><Crest club={cl} size={18} /><span>{cl.name}</span></td>
                    <td className="num"><b>{r.pts}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">Descienden: {s.relegated.map((id) => clubOf(career, id).name).join(' y ')}.</p>
        </section>

        <section className="panel se-contracts">
          <span className="label">Contratos que terminan</span>
          {expiring.length === 0 ? <p className="muted small">Ningún contrato vence este verano.</p> : (
            <>
              <p className="muted small">Marca a quién quieres renovar. El resto se marchará libre.</p>
              <ul className="contract-list">
                {expiring.map((p) => {
                  const t = renewalTerms(p, stanceOf(career, p.id));
                  const refuses = renewBlocker(career, p);
                  const on = renew.has(p.id) && !refuses;
                  return (
                    <li key={p.id}>
                      <button className={`toggle ${on ? 'on' : ''}`} onClick={() => toggle(p.id)} aria-pressed={on} disabled={!!refuses} title={refuses ?? ''}>
                        <span className="toggle-box">{on && <Icon name="check" size={13} />}</span>
                        <span className="ct-name"><b>{p.name}</b><small>{p.pos} · {p.age} años · <Ovr value={p.ovr} size="sm" /></small></span>
                        <span className="ct-terms">{refuses ? 'No renovará: no se fía de tu palabra' : on ? `${t.years} años · ${fmtMoney(t.wage)}/año` : 'Se marcha libre'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="muted small">Impacto salarial de las renovaciones: {fmtMoney(extraWages, true)}/año.</p>
            </>
          )}
        </section>
      </div>

      <div className="se-cta">
        <button className="btn btn-play btn-xl" onClick={() => onNext([...renew])}>
          Comenzar temporada {seasonLabel(s.year + 1)} <Icon name="play" size={14} />
        </button>
        <span className="muted small">Llegarán dos canteranos, se renovará el mercado y la junta fijará un nuevo objetivo.</span>
      </div>
    </div>
  );
}
