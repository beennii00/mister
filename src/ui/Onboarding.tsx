import { useState } from 'react';
import type { Difficulty, Division, Meta } from '../game/types';
import { DIFFICULTY, LEAGUE_NAME, clubFinances, draftOffers, profile } from '../game/data';
import { legacyPoints } from '../game/progression';
import { restoreBackup } from '../game/save';
import type { NewCareerOptions } from '../game/career';
import type { Career } from '../game/types';
import { PerkShop } from './Achievements';
import { ImportButton } from './Recovery';
import { Icon } from './kit';
import { ClubDossier } from './Dossier';

const START: { d: Division; label: string; hint: string }[] = [
  { d: 3, label: 'Tercera', hint: 'Recomendado: del barro a la gloria.' },
  { d: 2, label: 'Segunda', hint: 'Un club con historia que quiere volver arriba.' },
  { d: 1, label: 'Primera', hint: 'Los clásicos: presión desde el primer día.' },
];

const dailySeed = () => {
  const d = new Date().toISOString().slice(0, 10);
  let h = 2166136261;
  for (const ch of d) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
};

export function Onboarding({ meta, setMeta, onStart, onRestore, onError }: { meta: Meta; setMeta: (fn: (m: Meta) => Meta) => void; onStart: (o: NewCareerOptions) => void; onRestore: (c: Career) => void; onError: (msg: string) => void }) {
  const [name, setName] = useState('');
  const [tier, setTier] = useState<Division>(3);
  const [draw, setDraw] = useState(() => Math.floor(Math.random() * 2 ** 31));
  const [picked, setPicked] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [daily, setDaily] = useState(false);
  // Tres banquillos sobre la mesa: fijos en el reto del día; si no, se pueden volver a sortear
  const offers = draftOffers(daily ? dailySeed() : draw, tier);
  const clubId = picked && offers.includes(picked) ? picked : offers[0];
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
          <h2><span>01</span> Tres banquillos sobre la mesa</h2>
          <div className="ob-start">
            <div className="seg seg-lg" role="radiogroup" aria-label="Punto de partida">
              {START.map((x) => (
                <button type="button" key={x.d} role="radio" aria-checked={tier === x.d} className={tier === x.d ? 'on' : ''} onClick={() => setTier(x.d)}>{x.label}</button>
              ))}
            </div>
            <p className="muted small">{START.find((x) => x.d === tier)!.hint}</p>
            {!daily && <button type="button" className="link ob-reroll" onClick={() => { setDraw((n) => n + 1); setPicked(null); }}><Icon name="transfers" size={14} /> Buscar otras 3 ofertas</button>}
          </div>
          <div className="dossiers">
            {offers.map((id) => {
              const fin = clubFinances(id);
              return (
                <ClubDossier key={id} id={id} division={tier} level={profile(id).base} target={fin.objective} budget={fin.budget * DIFFICULTY[difficulty].budget}
                  on={clubId === id} pickLabel={clubId === id ? 'Banquillo elegido' : `Elegir ${profile(id).short}`} onPick={() => setPicked(id)} />
              );
            })}
          </div>
        </section>

        <section className="ob-step ob-row">
          <div>
            <h2><span>02</span> Dificultad</h2>
            <div className="seg seg-lg" role="radiogroup" aria-label="Dificultad">
              {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                <button type="button" key={d} role="radio" aria-checked={difficulty === d} className={difficulty === d ? 'on' : ''} onClick={() => setDifficulty(d)}>{DIFFICULTY[d].label}</button>
              ))}
            </div>
            <p className="muted small">{DIFFICULTY[difficulty].desc}</p>
            <label className="check">
              <input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} />
              <span><b>Reto del día</b> · la misma partida para todos hoy</span>
            </label>
          </div>
          <div>
            <h2>Legado <em className="ob-pts">{legacyPoints(meta)} pts</em></h2>
            <PerkShop meta={meta} setMeta={setMeta} />
          </div>
        </section>

        <section className="ob-step ob-sign">
          <h2><span>03</span> Firma del contrato</h2>
          <div className="ob-sign-row">
            <input className="ob-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre en el banquillo" maxLength={28} aria-label="Tu nombre en el banquillo" />
            <button type="submit" className="btn btn-play btn-xl" disabled={!valid}>Firmar contrato <Icon name="play" size={14} /></button>
          </div>
        </section>
      </form>
    </div>
  );
}
