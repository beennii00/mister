import { useState } from 'react';
import type { Difficulty, Meta } from '../game/types';
import { CLUB_TRAIT, DIFFICULTY, LEAGUE_NAME, PLAYABLE } from '../game/data';
import { fmtMoney } from '../game/common';
import { objectiveLabel } from '../game/league';
import { legacyPoints } from '../game/progression';
import { restoreBackup } from '../game/save';
import type { NewCareerOptions } from '../game/career';
import type { Career } from '../game/types';
import { PerkShop } from './Achievements';
import { ImportButton } from './Recovery';
import { Crest, Icon } from './kit';
import { Portrait, Shirt, kitOf } from './art';

const dailySeed = () => {
  const d = new Date().toISOString().slice(0, 10);
  let h = 2166136261;
  for (const ch of d) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
};

export function Onboarding({ meta, setMeta, onStart, onRestore, onError }: { meta: Meta; setMeta: (fn: (m: Meta) => Meta) => void; onStart: (o: NewCareerOptions) => void; onRestore: (c: Career) => void; onError: (msg: string) => void }) {
  const [name, setName] = useState('');
  const [clubId, setClubId] = useState('puertoclaro');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [daily, setDaily] = useState(false);
  const backup = restoreBackup();
  const valid = name.trim().length >= 2;

  return (
    <div className="onboard">
      <div className="ob-bg" aria-hidden="true" />
      <header className="ob-hero">
        <div className="wordmark">MÍSTER<span>.</span></div>
        <p className="ob-tag">Roguelike de gestión futbolística en la {LEAGUE_NAME}</p>
        <p className="ob-pitch">Ficha, decide y compite. Cada carrera es distinta: la prensa escribe tu historia y, si la junta pierde la paciencia, vuelves a empezar.</p>
        <div className="ob-restore">
          {backup && (
            <button className="link" onClick={() => onRestore(backup)}>
              <Icon name="logout" size={14} /> Recuperar la carrera anterior ({backup.manager}, temporada {backup.season})
            </button>
          )}
          <ImportButton onLoaded={onRestore} onError={onError} label="Importar partida (.json)" />
        </div>
      </header>

      <form className="ob-form" onSubmit={(e) => { e.preventDefault(); if (valid) onStart({ manager: name, clubId, difficulty, seed: daily ? dailySeed() : Math.floor(Math.random() * 2 ** 31), daily, perks: meta.perks }); }}>
        <section className="ob-step">
          <h2><span>01</span> Tu nombre en el banquillo</h2>
          <input className="ob-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del entrenador" maxLength={28} autoFocus aria-label="Nombre del entrenador" />
        </section>

        <section className="ob-step">
          <h2><span>02</span> Elige tu club</h2>
          <div className="dossiers">
            {PLAYABLE.map((c) => {
              const p = c.playable!;
              const on = clubId === c.id;
              return (
                <article key={c.id} className={`dossier ${on ? 'on' : ''}`} onClick={() => setClubId(c.id)} style={{ ['--club-a' as string]: c.colors[0], ['--club-b' as string]: c.colors[1] }}>
                  <span className="dossier-tab">Dossier de prensa · {c.short}</span>
                  <span className={`cc-diff cc-${p.tier}`}>{{ grande: 'Presión máxima', medio: 'Equilibrio', modesto: 'Supervivencia' }[p.tier]}</span>
                  <div className="dossier-head">
                    <Crest club={c} size={92} />
                    <div>
                      <span className="kicker">{p.tagline}</span>
                      <h3>{c.name}</h3>
                      <span className="small muted">{c.city} · {c.stadium} · desde {c.founded}</span>
                    </div>
                  </div>
                  <div className="dossier-gallery">
                    <figure><span className="dossier-kit"><Shirt club={c} size={58} /></span><figcaption>Equipación</figcaption></figure>
                    <figure><span className="nego-art"><Portrait seed={`${c.id}:presidente`} role="presidente" kit={kitOf(c)} size={64} label={`Presidente del ${c.name}`} /></span><figcaption>El presidente</figcaption></figure>
                    <div className="dossier-demand"><span className="label">La junta exige</span><b>{objectiveLabel(p.objective)}</b></div>
                  </div>
                  <p className="dossier-story">{p.story}</p>
                  {CLUB_TRAIT[c.id] && <p className="club-trait small">{CLUB_TRAIT[c.id]}</p>}
                  <dl className="cc-stats">
                    <div><dt>Nivel</dt><dd>{c.base}</dd></div>
                    <div><dt>Presupuesto</dt><dd>{fmtMoney(p.budget * DIFFICULTY[difficulty].budget)}</dd></div>
                    <div><dt>Finanzas</dt><dd>{p.financesLabel}</dd></div>
                  </dl>
                  <button type="button" className={`btn ${on ? 'btn-primary' : 'btn-ghost'} dossier-pick`} aria-pressed={on} onClick={(e) => { e.stopPropagation(); setClubId(c.id); }}>
                    {on ? <><Icon name="check" size={15} /> Club elegido</> : <>Elegir {c.name}</>}
                  </button>
                  {on && <span className="dossier-stamp" aria-hidden="true">Elegido</span>}
                </article>
              );
            })}
          </div>
        </section>

        <section className="ob-step ob-row">
          <div>
            <h2><span>03</span> Dificultad</h2>
            <div className="seg seg-lg" role="radiogroup" aria-label="Dificultad">
              {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                <button type="button" key={d} role="radio" aria-checked={difficulty === d} className={difficulty === d ? 'on' : ''} onClick={() => setDifficulty(d)}>{DIFFICULTY[d].label}</button>
              ))}
            </div>
            <p className="muted small">{DIFFICULTY[difficulty].desc}</p>
            <label className="check">
              <input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} />
              <span><b>Reto del día</b> · misma semilla para todos hoy: mismos jugadores, mismo calendario.</span>
            </label>
          </div>
          <div>
            <h2><span>04</span> Legado <em className="ob-pts">{legacyPoints(meta)} pts</em></h2>
            <PerkShop meta={meta} setMeta={setMeta} note="Ganas puntos desbloqueando logros. Las ventajas activas se aplican a esta carrera." />
          </div>
        </section>

        <div className="ob-cta">
          <button type="submit" className="btn btn-play btn-xl" disabled={!valid}>Firmar contrato <Icon name="play" size={14} /></button>
          {!valid && <span className="muted small">Escribe tu nombre para empezar.</span>}
        </div>
      </form>
    </div>
  );
}
