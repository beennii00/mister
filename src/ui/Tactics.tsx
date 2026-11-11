import { useState } from 'react';
import type { Approach, Career, Formation, Player } from '../game/types';
import { POSITION_LABEL } from '../game/data';
import { club as clubOf, nextFixture, userClub } from '../game/league';
import { APPROACHES, FIT_ORDER, FORMATIONS, FORMATION_DESC, autoLineup, effRating, lineupPlayers, posPenalty, positionFit, teamIndex } from '../game/team';
import { ensureLineup } from '../game/common';
import { activePromises, countdown } from '../game/promises';
import { RivalBrief } from './Rival';
import { PlayerFace } from './art';
import { Crest, FitTag, Icon, Ovr, StatusIcons } from './kit';

const fitnessTone = (v: number) => (v < 65 ? 'red' : v < 80 ? 'amber' : 'ok');

export function Tactics({ career, mutate }: { career: Career; mutate: (fn: (c: Career) => void) => void }) {
  const club = userClub(career);
  const [slot, setSlot] = useState<number | null>(null);
  const [benchSel, setBenchSel] = useState<string | null>(null); // suplente elegido antes que el puesto
  const slots = FORMATIONS[club.formation];
  const xi = lineupPlayers(club.squad, career.lineup);
  const idx = teamIndex(xi, club.formation);
  const fx = nextFixture(career);
  const opp = fx ? clubOf(career, fx.home === career.clubId ? fx.away : fx.home) : null;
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
    setBenchSel(null);
  });

  const setApproach = (a: Approach) => update((c) => { userClub(c).approach = a; });

  /** Pone a `id` en el puesto `at`; si ya era titular, intercambian sus sitios. */
  const place = (id: string, at: number) => {
    update((c) => {
      const j = c.lineup.indexOf(id);
      if (j >= 0) c.lineup[j] = c.lineup[at];
      c.lineup[at] = id;
    });
    setSlot(null);
    setBenchSel(null);
  };
  const assign = (id: string) => { if (slot !== null) place(id, slot); };

  // Tocar el campo: con un suplente elegido entra en ese puesto; con otro titular elegido, intercambian; si no, se elige el puesto
  const tapSlot = (i: number) => {
    const here = xi[i];
    if (benchSel) return place(benchSel, i);
    if (slot !== null && slot !== i && here) return place(here.id, slot);
    if (slot !== null && slot !== i && xi[slot]) return place(xi[slot]!.id, i);
    setSlot(slot === i ? null : i);
  };
  const tapBench = (id: string) => {
    if (slot !== null) return assign(id);
    setBenchSel(benchSel === id ? null : id);
  };
  const incoming = benchSel ? club.squad.find((p) => p.id === benchSel) : undefined;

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
          <div className="seg seg-2x2" role="radiogroup" aria-label="Planteamiento">
            {(Object.keys(APPROACHES) as Approach[]).map((a) => (
              <button key={a} role="radio" aria-checked={club.approach === a} className={club.approach === a ? 'on' : ''} onClick={() => setApproach(a)}>{APPROACHES[a].label}</button>
            ))}
          </div>
          <p className="folder-note">{APPROACHES[club.approach].desc}</p>
        </div>
        {opp && fx && (
          <div className="folder-rival">
            <span className="label">{fx.comp ? fx.round : `Próximo rival · J${fx.md}`}</span>
            <div className="folder-rival-head">
              <Crest club={opp} size={36} />
              <b>{opp.name}</b>
            </div>
            <RivalBrief mine={club.approach} opp={opp} />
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
            const label = incoming
              ? `Que entre ${incoming.name} de ${POSITION_LABEL[s.pos].toLowerCase()}${p ? ` por ${p.name}` : ''}`
              : slot !== null && slot !== i && p && xi[slot]
                ? `Intercambiar a ${p.name} (${s.pos}) con ${xi[slot]!.name} (${slots[slot].pos})`
                : p
              ? `${s.pos}: ${p.name}, ${fit!.fit === 'natural' ? 'en su puesto' : `${fit!.fit === 'adaptable' ? 'adaptado' : 'fuera de puesto'} (−${fit!.penalty})`}, rinde ${Math.round(eff)}, físico ${p.fitness}%, forma ${p.form.toFixed(1)}${vow ? ', tiene una promesa de minutos' : ''}`
              : `${s.pos}: vacío`;
            return (
              <button key={i} className={`token ${slot === i ? 'sel' : ''} ${p?.out ? 'out' : ''} ${incoming || (slot !== null && slot !== i) ? 'target' : ''}`} style={{ left: `${s.x}%`, top: `${95 - s.y * 0.9 + (s.pos === 'POR' ? 2 : 0)}%` }}
                onClick={() => tapSlot(i)} aria-pressed={slot === i} aria-label={label} title={label}>
                <span className="tk-pos">{s.pos}</span>
                <span className="tk-face">
                  {p ? <PlayerFace p={p} club={club} size={34} /> : <span className="tk-empty" />}
                  <b className="tk-num">{p?.number ?? '?'}</b>
                  {vow && <i className="tk-vow" aria-hidden="true">✎</i>}
                  {p?.out && <i className="tk-out" aria-hidden="true">✚</i>}
                </span>
                <span className="token-name">{p ? p.name.split(' ').slice(-1)[0] : 'Vacío'}</span>
                {incoming ? (
                  // Vista previa: cómo rendiría el suplente elegido en cada puesto
                  <span className="tk-meta tk-preview">
                    <FitTag pos={incoming.pos} slot={s.pos} compact />
                    <b>{Math.round(effRating(incoming, s.pos))}</b>
                  </span>
                ) : p && fit && (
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
        <p className="pitch-hint muted small" aria-live="polite">
          {incoming
            ? <>Toca el puesto donde entra <b>{incoming.name}</b>: cada ficha muestra cómo rendiría ahí.</>
            : slot !== null
              ? <>Elige quién juega de <b>{POSITION_LABEL[slots[slot].pos].toLowerCase()}</b> en la lista, o toca otro titular para intercambiarlos.</>
              : 'Toca un titular para cambiarlo, o un suplente para elegir dónde entra.'}
        </p>
      </section>

      <section className="panel tac-side">
        <div className="ts-overall">
          <span>Media del XI<b>{idx.overall.toFixed(1)}</b></span>
          <button className="btn btn-ghost btn-sm" onClick={best}><Icon name="bolt" size={14} /> Mejor XI</button>
        </div>
        <div className="cand">
          <span className="label">{slotPos ? `Suplentes para ${POSITION_LABEL[slotPos].toLowerCase()}` : 'Banquillo'}</span>
          {incoming && <p className="muted small">Entra <b>{incoming.name}</b>: toca su puesto en el campo. <button className="link" onClick={() => setBenchSel(null)}>Cancelar</button></p>}
          {slotPos && occupant && <p className="muted small">Sale <b>{occupant.name}</b> (rinde {Math.round(effRating(occupant, slotPos))} en {slotPos}).</p>}
          <ul aria-label="Suplentes disponibles">
            {bench.length === 0 && <li className="muted small">No hay suplentes disponibles.</li>}
            {bench.map((p) => (
              <li key={p.id}>
                <button className={benchSel === p.id ? 'is-sel' : ''} aria-pressed={benchSel === p.id} onClick={() => tapBench(p.id)}>
                  <PlayerFace p={p} club={club} size={30} />
                  <span className="cand-name">{p.name}<small><span className="pos-chip">{p.pos}</span>{slotPos && <FitTag pos={p.pos} slot={slotPos} compact />}{promised.has(p.id) && <span className="cand-vow" title="Le prometiste minutos">✎ promesa</span>}</small></span>
                  <span className={`cand-fit tk-${fitnessTone(p.fitness)}`} title={`Físico ${p.fitness}%`}><i style={{ width: `${p.fitness}%` }} /></span>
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
                      <PlayerFace p={p} club={club} size={30} />
                      <span className="cand-name">{p.name} <StatusIcons p={p} /><small>{p.out?.kind === 'lesion' ? `Lesionado · ${p.out.matches} partido${p.out.matches === 1 ? '' : 's'}` : p.out?.kind === 'permiso' ? 'De permiso' : 'Sancionado'}</small></span>
                      <span />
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
                      <PlayerFace p={p} club={club} size={30} />
                      <span className="cand-name">{p.name}<small><span className="pos-chip">{slots[j].pos}</span><FitTag pos={p.pos} slot={slotPos} compact /> {occupant.name} pasaría a {slots[j].pos} ({posPenalty(occupant.pos, slots[j].pos) ? `−${posPenalty(occupant.pos, slots[j].pos)}` : 'natural'})</small></span>
                      <span />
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
