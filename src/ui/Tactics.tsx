import { useState } from 'react';
import type { Approach, Career, Formation, Player } from '../game/types';
import { POSITION_LABEL } from '../game/data';
import { club as clubOf, nextFixture, userClub } from '../game/league';
import { APPROACHES, FIT_ORDER, FORMATIONS, FORMATION_DESC, autoLineup, effRating, lineupPlayers, posPenalty, positionFit, teamIndex } from '../game/team';
import { ensureLineup } from '../game/common';
import { activePromises, countdown } from '../game/promises';
import { Compare, idxFor } from './Dashboard';
import { dangerMan, matchupHint } from './Matchday';
import { PlayerFace } from './art';
import { Crest, FitTag, Icon, Meter, Nat, Ovr, StatusIcons } from './kit';

const fitnessTone = (v: number) => (v < 65 ? 'red' : v < 80 ? 'amber' : 'ok');

export function Tactics({ career, mutate }: { career: Career; mutate: (fn: (c: Career) => void) => void }) {
  const club = userClub(career);
  const [slot, setSlot] = useState<number | null>(null);
  const slots = FORMATIONS[club.formation];
  const xi = lineupPlayers(club.squad, career.lineup);
  const idx = teamIndex(xi, club.formation);
  const fx = nextFixture(career);
  const opp = fx ? clubOf(career, fx.home === career.clubId ? fx.away : fx.home) : null;
  const oppIdx = opp ? idxFor(career, opp) : null;
  const danger = opp ? dangerMan(opp) : undefined;
  const hint = opp ? matchupHint(club.approach, opp.style) : null;
  // Promesas de minutos en curso: que no se te olvide alinearlos
  const vows = activePromises(career).filter((p) => p.kind === 'playing_time');
  const promised = new Set(vows.map((p) => p.targetId));
  const forgotten = vows.filter((p) => !career.lineup.includes(p.targetId));

  const update = mutate;

  const setFormation = (f: Formation) => update((c) => {
    const cl = userClub(c);
    const current = lineupPlayers(cl.squad, c.lineup).filter((p): p is Player => !!p);
    cl.formation = f;
    c.lineup = autoLineup(current, f);
    ensureLineup(c);
    setSlot(null);
  });

  const setApproach = (a: Approach) => update((c) => { userClub(c).approach = a; });

  const assign = (id: string) => {
    if (slot === null) return;
    update((c) => {
      const j = c.lineup.indexOf(id);
      if (j >= 0) c.lineup[j] = c.lineup[slot];
      c.lineup[slot] = id;
    });
    setSlot(null);
  };

  const best = () => update((c) => { c.lineup = autoLineup(userClub(c).squad, userClub(c).formation); });

  // Candidatos: primero el banquillo disponible, por idoneidad para el puesto; los no disponibles, abajo y bloqueados;
  // los titulares solo aparecen en una sección aparte para intercambiar posiciones.
  const slotPos = slot === null ? null : slots[slot].pos;
  const score = (p: Player) => (slotPos ? effRating(p, slotPos) : p.ovr);
  const benchAll = club.squad.filter((p) => !career.lineup.includes(p.id));
  const bench = benchAll.filter((p) => !p.out).sort((a, b) =>
    (slotPos ? FIT_ORDER[positionFit(a.pos, slotPos).fit] - FIT_ORDER[positionFit(b.pos, slotPos).fit] : 0) || Number(promised.has(b.id)) - Number(promised.has(a.id)) || score(b) - score(a));
  const unavailable = benchAll.filter((p) => p.out);
  const swaps = slot === null ? [] : xi.map((p, j) => ({ p, j })).filter((x): x is { p: Player; j: number } => !!x.p && x.j !== slot).sort((a, b) => score(b.p) - score(a.p));
  const occupant = slot === null ? null : xi[slot];

  return (
    <div className="tactics">
      <section className="folder" aria-labelledby="folder-title">
        <span className="folder-tab" id="folder-title">Cuerpo técnico · Carpeta táctica</span>
        <div className="tac-block">
          <span className="label">Formación</span>
          <div className="seg" role="radiogroup" aria-label="Formación">
            {(Object.keys(FORMATIONS) as Formation[]).map((f) => (
              <button key={f} role="radio" aria-checked={club.formation === f} className={club.formation === f ? 'on' : ''} onClick={() => setFormation(f)}>{f}</button>
            ))}
          </div>
          <p className="folder-note">{FORMATION_DESC[club.formation]}</p>
        </div>
        <div className="tac-block">
          <span className="label">Planteamiento</span>
          <div className="approach-grid">
            {(Object.keys(APPROACHES) as Approach[]).map((a) => (
              <button key={a} className={`approach ${club.approach === a ? 'on' : ''}`} onClick={() => setApproach(a)} aria-pressed={club.approach === a}>
                <b>{APPROACHES[a].label}</b>
                <span>{APPROACHES[a].desc}</span>
              </button>
            ))}
          </div>
        </div>
        {opp && hint && (
          <div className="folder-rival">
            <span className="label">Próximo rival · J{fx!.md}</span>
            <div className="folder-rival-head">
              <Crest club={opp} size={40} />
              <span><b>{opp.name}</b><small>Suele jugar {APPROACHES[opp.style].label.toLowerCase()} · {opp.formation}</small></span>
            </div>
            <p className={`scout-hint ${hint.tone}`}>Tu plan ({APPROACHES[club.approach].label.toLowerCase()}): {hint.text}.</p>
            {danger && <p className="small">Peligro: <b>{danger.name}</b> ({danger.pos}, {danger.ovr})</p>}
          </div>
        )}
      </section>

      <section className="pitch-wrap">
        {forgotten.length > 0 && (
          <div className="vow-alert" role="status">
            {forgotten.map((v) => <p key={v.id}><span aria-hidden="true">✎</span> {countdown(career, v)}. <b>No está en el once.</b></p>)}
          </div>
        )}
        <div className="pitch" role="group" aria-label="Alineación">
          <div className="pitch-lines" aria-hidden="true">
            <i className="pl-half" /><i className="pl-circle" /><i className="pl-box pl-box-top" /><i className="pl-box pl-box-bot" /><i className="pl-small pl-small-top" /><i className="pl-small pl-small-bot" />
          </div>
          {slots.map((s, i) => {
            const p = xi[i];
            const eff = p ? effRating(p, s.pos) : 0;
            const fit = p ? positionFit(p.pos, s.pos) : null;
            const vow = p && promised.has(p.id);
            const label = p
              ? `${s.pos}: ${p.name}, ${fit!.fit === 'natural' ? 'en su puesto' : `${fit!.fit === 'adaptable' ? 'adaptado' : 'fuera de puesto'} (−${fit!.penalty})`}, rinde ${Math.round(eff)}, físico ${p.fitness}%, forma ${p.form.toFixed(1)}${vow ? ', tiene una promesa de minutos' : ''}`
              : `${s.pos}: vacío`;
            return (
              <button key={i} className={`token ${slot === i ? 'sel' : ''} ${p?.out ? 'out' : ''}`} style={{ left: `${s.x}%`, top: `${95 - s.y * 0.9}%` }}
                onClick={() => setSlot(slot === i ? null : i)} aria-pressed={slot === i} aria-label={label} title={label}>
                <span className="tk-face">
                  {p ? <PlayerFace p={p} club={club} size={34} /> : <span className="tk-empty" />}
                  <b className="tk-num">{p?.number ?? '?'}</b>
                  {vow && <i className="tk-vow" aria-hidden="true">✎</i>}
                  {p?.out && <i className="tk-out" aria-hidden="true">✚</i>}
                </span>
                <span className="token-name">{p ? p.name.split(' ').slice(-1)[0] : 'Vacío'}</span>
                {p && fit && (
                  <span className="tk-meta">
                    <FitTag pos={p.pos} slot={s.pos} compact />
                    <b>{Math.round(eff)}</b>
                  </span>
                )}
                {p && <span className={`tk-bar tk-${fitnessTone(p.fitness)}`} aria-hidden="true"><i style={{ width: `${p.fitness}%` }} /></span>}
              </button>
            );
          })}
        </div>
        <p className="pitch-hint muted small">
          {slot === null ? 'Toca una posición del campo para cambiar al jugador.' : <>Elige quién juega de <b>{POSITION_LABEL[slots[slot].pos].toLowerCase()}</b> en la lista.</>}
        </p>
      </section>

      <section className="panel tac-side">
        <div className="tac-strength">
          <div className="ts-overall"><span>Nivel del once</span><b>{idx.overall.toFixed(1)}</b></div>
          <div className="ts-row"><span>Ataque</span><b>{idx.atk.toFixed(1)}</b><Meter value={idx.atk - 50} max={35} tone="green" /></div>
          <div className="ts-row"><span>Medio</span><b>{idx.mid.toFixed(1)}</b><Meter value={idx.mid - 50} max={35} tone="green" /></div>
          <div className="ts-row"><span>Defensa</span><b>{idx.def.toFixed(1)}</b><Meter value={idx.def - 50} max={35} tone="green" /></div>
          {opp && oppIdx && (
            <div className="ts-vs">
              <span className="label">Frente al {opp.name}</span>
              <Compare label="Ataque" a={idx.atk} b={oppIdx.atk} />
              <Compare label="Medio" a={idx.mid} b={oppIdx.mid} />
              <Compare label="Defensa" a={idx.def} b={oppIdx.def} />
            </div>
          )}
          <button className="btn btn-ghost btn-block" onClick={best}><Icon name="bolt" size={15} /> Mejor once automático</button>
        </div>
        <div className="cand">
          <span className="label">{slotPos ? `Suplentes para ${POSITION_LABEL[slotPos].toLowerCase()}` : 'Banquillo'}</span>
          {slotPos && occupant && <p className="muted small">Sale <b>{occupant.name}</b> (rinde {Math.round(effRating(occupant, slotPos))} en {slotPos}).</p>}
          {!slotPos && <p className="muted small">Toca una posición del campo para ver quién puede jugarla.</p>}
          <ul aria-label="Suplentes disponibles">
            {bench.length === 0 && <li className="muted small">No hay suplentes disponibles.</li>}
            {bench.map((p) => (
              <li key={p.id}>
                <button disabled={!slotPos} onClick={() => assign(p.id)}>
                  <span className="pos-chip">{p.pos}</span>
                  <span className="cand-name">{p.name}{promised.has(p.id) && <span className="cand-vow" title="Le prometiste minutos"> ✎ promesa</span>}<small>{slotPos ? <FitTag pos={p.pos} slot={slotPos} /> : <Nat code={p.nat} />} media {p.ovr} · {p.age} años · físico {p.fitness}%</small></span>
                  <span className="cand-eff"><Ovr value={score(p)} size="sm" label={slotPos ? `Rendimiento en ${slotPos}` : 'Media'} /></span>
                </button>
              </li>
            ))}
          </ul>
          {unavailable.length > 0 && (
            <>
              <span className="label cand-sub">No disponibles</span>
              <ul aria-label="Jugadores no disponibles">
                {unavailable.map((p) => (
                  <li key={p.id}>
                    <button disabled className="is-off">
                      <span className="pos-chip">{p.pos}</span>
                      <span className="cand-name">{p.name} <StatusIcons p={p} /><small>{p.out?.kind === 'lesion' ? `Lesionado · ${p.out.matches} partido${p.out.matches === 1 ? '' : 's'}` : 'Sancionado'}</small></span>
                      <span className="cand-eff"><Ovr value={p.ovr} size="sm" /></span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {slotPos && occupant && swaps.length > 0 && (
            <details className="cand-swaps">
              <summary>Intercambiar con otro titular en el campo</summary>
              <ul aria-label="Titulares para intercambiar">
                {swaps.map(({ p, j }) => (
                  <li key={p.id}>
                    <button onClick={() => assign(p.id)}>
                      <span className="pos-chip">{slots[j].pos}</span>
                      <span className="cand-name">{p.name}<small><FitTag pos={p.pos} slot={slotPos} /> {occupant.name} pasaría a {slots[j].pos} ({posPenalty(occupant.pos, slots[j].pos) ? `−${posPenalty(occupant.pos, slots[j].pos)}` : 'natural'})</small></span>
                      <span className="cand-eff"><Ovr value={score(p)} size="sm" /></span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </section>
    </div>
  );
}
