import { useState } from 'react';
import type { Career, Division, Player, SeasonSummary } from '../game/types';
import { DIFFICULTY, DIVISION_NAME, LEAGUE_NAME, clubFinances } from '../game/data';
import { club as clubOf, objectiveLabel, table, userClub, zoneOf } from '../game/league';
import { fmtMoney } from '../game/common';
import { YOUTH_PER_SEASON, expiringPlayers, retireChance } from '../game/season';
import { renewalTerms } from '../game/transfers';
import { renewBlocker, stanceOf } from '../game/promises';
import { AiBadge, Crest, Icon, Meter, Ovr, seasonLabel } from './kit';
import { Cromo, PlayerFace } from './art';
import { ShareButton, palabraBalance, seasonShareText } from './Share';
import { ClubDossier } from './Dossier';

/** Quién sube y quién baja desde cada división (los resúmenes antiguos solo traen las de 1ª y 2ª). */
function moves(s: SeasonSummary, d: Division) {
  return { up: d === 2 ? s.promoted ?? [] : d === 3 ? s.up3 ?? [] : [], down: d === 1 ? s.relegated : d === 2 ? s.down2 ?? [] : [] };
}
/** División del club el curso que viene, ya con ascensos y descensos aplicados. */
function nextDivision(s: SeasonSummary, id: string, d: Division): Division {
  const m = moves(s, d);
  return (m.up.includes(id) ? d - 1 : m.down.includes(id) ? d + 1 : d) as Division;
}

/** El gran titular del curso, en función de lo que pasó de verdad. */
function headline(s: SeasonSummary, clubId: string): string {
  const d = s.division ?? 1;
  const { up, down } = moves(s, d);
  if (up.includes(clubId)) return s.position === 1 ? `¡Campeones y a ${DIVISION_NAME[(d - 1) as Division]}!` : `¡Ascenso a ${DIVISION_NAME[(d - 1) as Division]}!`;
  if (down.includes(clubId)) return `Descenso a ${DIVISION_NAME[(d + 1) as Division]}`;
  if (s.position === 1) return '¡Campeones!';
  if (s.met && s.target >= 6 && s.position >= s.target - 1) return 'Permanencia heroica';
  if (s.met && s.position < s.target) return 'Por encima de lo exigido';
  if (s.met) return 'Misión cumplida';
  return 'Curso suspendido';
}

export function SeasonEnd({ career, onNext }: { career: Career; onNext: (renewIds: string[], clubId?: string) => void }) {
  const s = career.pendingSeason!;
  const div = s.division ?? 1;
  const mv = moves(s, div);
  const merit = career.jobOffers.find((o) => o.kind === 'merito');
  const meritClub = merit && clubOf(career, merit.clubId);
  const me = userClub(career);
  const tbl = table(career);
  const expiring = expiringPlayers(career);
  const [renew, setRenew] = useState<Set<string>>(() => new Set(expiring.filter((p) => p.age <= 30 && p.ovr >= 60).map((p) => p.id)));
  const writing = career.narratives.some((n) => n.targetId === s.story.id);
  const champion = clubOf(career, s.champion);
  const toggle = (id: string) => setRenew((r) => { const n = new Set(r); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const extraWages = expiring.filter((p) => renew.has(p.id) && !renewBlocker(career, p)).reduce((sum, p) => sum + renewalTerms(p, stanceOf(career, p.id)).wage - p.wage, 0);

  // Protagonistas del curso que siguen en el club (el cromo necesita al jugador)
  const byName = (name?: string) => (name ? me.squad.find((p) => p.name === name) : undefined);
  const mvp = byName(s.bestPlayer?.name) ?? byName(s.topScorer?.name);
  type Award = { label: string; p: Player | undefined; text: string };
  const awards = [
    s.bestPlayer && { label: 'MVP', p: byName(s.bestPlayer.name), text: `${s.bestPlayer.name} · nota media ${s.bestPlayer.avg.toFixed(2)}` },
    s.topScorer && { label: 'Pichichi', p: byName(s.topScorer.name), text: `${s.topScorer.name} · ${s.topScorer.goals} goles` },
    s.breakout && { label: 'Revelación', p: byName(s.breakout.name), text: `${s.breakout.name} · ${s.breakout.from} → ${s.breakout.to} con ${s.breakout.age} años` },
  ].filter((x): x is Award => !!x);
  const mvpLabel = mvp && mvp.name === s.bestPlayer?.name ? 'MVP de la temporada' : 'Pichichi del equipo';

  const pb = palabraBalance(career, s.season);
  const veterans = me.squad.filter((p) => retireChance(p.age + 1) > 0).sort((a, b) => b.age - a.age);
  const academy = me.squad.filter((p) => p.academy && p.age <= 21).sort((a, b) => b.ovr - a.ovr).slice(0, 4);

  return (
    <div className="season-end edicion">
      <header className="ed-mast">
        <span>{LEAGUE_NAME} · Temporada {seasonLabel(s.year)}</span>
        <h2>Gaceta de {me.city}</h2>
        <span className="ed-special">Edición especial · Archivo del curso</span>
      </header>

      <section className="ed-front">
        <div className="ed-lead">
          <span className="pt-kicker"><Crest club={me} size={22} /> {me.name} · {s.position}º en {DIVISION_NAME[s.division ?? 1]}</span>
          <h1 className="ed-headline">{headline(s, me.id)}</h1>
          <p className="ed-deck">{s.points} puntos · {s.w}V {s.d}E {s.l}D · {s.gf}-{s.ga} en goles · objetivo: {objectiveLabel(s.target, s.division ?? 1).toLowerCase()}</p>
          <div className={`stamp ${s.met ? 'stamp-ok' : 'stamp-ko'}`}>{s.met ? 'Objetivo cumplido' : 'Objetivo fallado'}</div>
          <article className="ed-story">
            <div className="report-meta"><span className="label">Crónica del año</span><AiBadge ai={s.story.ai} />{writing && <span className="muted small writing">Redactando con IA…</span>}</div>
            <h2 className="serif">{s.story.title}</h2>
            {s.story.body.split('\n\n').map((p, i) => <p key={i}>{p}</p>)}
          </article>
        </div>
        <aside className="ed-awards" aria-label="Protagonistas de la temporada">
          {mvp ? (
            <div className="ed-cromo">
              <span className="ed-cromo-label">{mvpLabel}</span>
              <Cromo p={mvp} club={me} role={mvpLabel === 'MVP de la temporada' ? 'MVP' : 'Pichichi'} />
            </div>
          ) : <p className="palabra-empty">Los protagonistas del curso ya no están en el club.</p>}
          <ul className="ed-list">
            {awards.map((a) => (
              <li key={a.label}>
                {a.p ? <PlayerFace p={a.p} club={me} size={34} /> : <span className="ed-face-empty" aria-hidden="true" />}
                <span><b>{a.label}</b>{a.text}</span>
              </li>
            ))}
            <li><Crest club={champion} size={30} /><span><b>Campeón</b>{champion.name}</span></li>
          </ul>
        </aside>
      </section>

      <div className="ed-cols">
        <section className="ed-col" aria-labelledby="ed-palabra">
          <h3 id="ed-palabra" className="pt-col-head">La palabra del míster</h3>
          <div className="ed-tally">
            <div><b className="pos">{pb.kept}</b><span>{pb.kept === 1 ? 'cumplida' : 'cumplidas'}</span></div>
            <div><b className="neg">{pb.broken}</b><span>{pb.broken === 1 ? 'rota' : 'rotas'}</span></div>
            <div><b>{Math.round(career.credibility)}</b><span>credibilidad</span></div>
          </div>
          <Meter value={career.credibility} tone="auto" label={`Credibilidad final ${Math.round(career.credibility)}/100`} />
          <ul className="vows">
            {pb.list.filter((p) => p.status !== 'pending').map((p) => (
              <li key={p.id} className={`vow vow-${p.status}`}>
                <span className="vow-mark" aria-hidden="true">{p.status === 'kept' ? '✓' : '✗'}</span>
                <span><span className="vow-state">{p.status === 'kept' ? 'Cumplida' : 'Rota'}:</span> «{p.text}»</span>
              </li>
            ))}
            {pb.list.length === 0 && <li className="palabra-empty">Esta temporada no diste tu palabra a nadie.</li>}
          </ul>
        </section>

        <section className="ed-col" aria-labelledby="ed-vestuario">
          <h3 id="ed-vestuario" className="pt-col-head">El vestuario que viene</h3>
          <span className="label">Evolución de medias</span>
          <ul className="dev-list">
            {s.changes.length === 0 && <li className="muted small">Sin cambios notables.</li>}
            {s.changes.map((c) => (
              <li key={c.name}>
                <span>{c.name} <small className="muted">{c.age} años</small></span>
                <span className="dev-num"><Ovr value={c.from} size="sm" /> <Icon name={c.to > c.from ? 'arrowUp' : 'arrowDown'} size={13} className={c.to > c.from ? 'pos' : 'neg'} /> <Ovr value={c.to} size="sm" /></span>
              </li>
            ))}
          </ul>
          <span className="label label-gap">Cantera</span>
          <p className="small">Este verano suben {YOUTH_PER_SEASON} canteranos del filial (16-17 años).{academy.length > 0 && ' Ya en el primer equipo:'}</p>
          {academy.length > 0 && (
            <ul className="ed-mini">
              {academy.map((p) => <li key={p.id}><PlayerFace p={p} club={me} size={28} /><span>{p.name}<small>{p.pos} · {p.age} años · media {p.ovr}, techo {p.pot}</small></span></li>)}
            </ul>
          )}
          <span className="label label-gap">Posibles retiradas</span>
          {veterans.length === 0 ? <p className="small muted">Nadie en edad de colgar las botas.</p> : (
            <ul className="ed-mini">
              {veterans.map((p) => <li key={p.id}><PlayerFace p={p} club={me} size={28} /><span>{p.name}<small>{p.age} años · {Math.round(retireChance(p.age + 1) * 100)}% de que se retire este verano</small></span></li>)}
            </ul>
          )}
        </section>

        <section className="ed-col" aria-labelledby="ed-caja">
          <h3 id="ed-caja" className="pt-col-head">Caja y clasificación</h3>
          <dl className="fin-rows">
            <div><dt>Premio por clasificación</dt><dd className="pos">{fmtMoney(s.prize, true)}</dd></div>
            {s.cupRuns?.map((run) => <div key={run.name}><dt>{run.name}</dt><dd className={run.won ? 'pos' : ''}>{run.reached}</dd></div>)}
            <div><dt>Prima de la junta</dt><dd className={s.bonus ? 'pos' : 'muted'}>{s.bonus ? fmtMoney(s.bonus, true) : '—'}</dd></div>
            {s.sponsorPenalty > 0 && <div><dt>Cláusula de patrocinio</dt><dd className="neg">{fmtMoney(-s.sponsorPenalty)}</dd></div>}
            <div><dt>Confianza de la junta</dt><dd className={s.boardDelta >= 0 ? 'pos' : 'neg'}>{s.boardDelta >= 0 ? '+' : ''}{s.boardDelta} → {Math.round(career.board.confidence)}</dd></div>
            <div className="fin-total"><dt>Caja actual</dt><dd>{fmtMoney(career.balance)}</dd></div>
          </dl>
          <table className="pt-table ed-table">
            <tbody>
              {tbl.map((r, i) => {
                const cl = clubOf(career, r.clubId);
                return (
                  <tr key={r.clubId} className={r.clubId === me.id ? 'me' : ''}>
                    <td className={`pos-cell zone-${zoneOf(div, i + 1, tbl.length)}`}>{i + 1}</td>
                    <td className="club-cell"><Crest club={cl} size={16} /><span>{cl.name}</span></td>
                    <td className="num"><b>{r.pts}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">
            {mv.up.length > 0 && <>Suben: {mv.up.map((id) => clubOf(career, id).name).join(' y ')}. </>}
            {mv.down.length > 0 && <>Descienden: {mv.down.map((id) => clubOf(career, id).name).join(' y ')}.</>}
          </p>
        </section>
      </div>

      {merit && meritClub && (
        <section className="ed-merit" aria-labelledby="ed-merito">
          <h3 id="ed-merito" className="pt-col-head">Una oferta sobre la mesa</h3>
          <p className="muted small">Tu temporada no ha pasado desapercibida. Si aceptas, el {me.name} renueva sin ti y empiezas el curso en otro banquillo.</p>
          <div className="dossiers dossiers-1">
            <ClubDossier id={merit.clubId} division={nextDivision(s, merit.clubId, meritClub.division)} level={meritClub.base} target={merit.target}
              budget={clubFinances(merit.clubId).budget * DIFFICULTY[career.difficulty].budget}
              pickLabel="Aceptar y empezar allí" onPick={() => onNext([], merit.clubId)} />
          </div>
        </section>
      )}

      <section className="ed-contracts" aria-labelledby="ed-contratos">
        <h3 id="ed-contratos" className="pt-col-head">Contratos que terminan</h3>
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

      <div className="ed-cta">
        <ShareButton text={seasonShareText(career, s)} label={career.daily ? 'Compartir el reto del día' : 'Compartir la temporada'} />
        <div className="se-cta">
          <button className="btn btn-play btn-xl" onClick={() => onNext([...renew])}>
            Comenzar temporada {seasonLabel(s.year + 1)} <Icon name="play" size={14} />
          </button>
          <span className="muted small">Llegarán los canteranos, se renovará el mercado y la junta fijará un nuevo objetivo.</span>
        </div>
      </div>
    </div>
  );
}
