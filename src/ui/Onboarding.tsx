import { useState } from 'react';
import type { Difficulty, Division, Meta } from '../game/types';
import { CLUBS, DIFFICULTY, LEAGUE_NAME, clubFinances, draftOffers, extremeChallenge, profile } from '../game/data';
import { legacyPoints } from '../game/progression';
import { restoreBackup } from '../game/save';
import type { NewCareerOptions } from '../game/career';
import type { Career } from '../game/types';
import { PerkShop } from './Achievements';
import { ImportButton } from './Recovery';
import { Icon } from './kit';
import { ClubDossier } from './Dossier';
import { dailyChallenge } from '../game/daily';

const START: { d: Division; label: string; hint: string }[] = [
  { d: 3, label: 'Tercera', hint: 'Recomendado: del barro a la gloria.' },
  { d: 2, label: 'Segunda', hint: 'Un club con historia que quiere volver arriba.' },
  { d: 1, label: 'Primera', hint: 'Los clásicos: presión desde el primer día.' },
];


export function Onboarding({ meta, setMeta, onStart, onRestore, onError }: { meta: Meta; setMeta: (fn: (m: Meta) => Meta) => void; onStart: (o: NewCareerOptions) => void; onRestore: (c: Career) => void; onError: (msg: string) => void }) {
  const [name, setName] = useState('');
  const [tier, setTier] = useState<Division>(3);
  const [draw, setDraw] = useState(() => Math.floor(Math.random() * 2 ** 31));
  const [picked, setPicked] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [daily, setDaily] = useState(false);
  // Tres banquillos sobre la mesa, que se pueden volver a sortear; en el reto del día, club y dificultad los fija la fecha
  const dc = dailyChallenge();
  const tries = meta.dailyLog?.[dc.date]?.attempts ?? 0;
  const offers = draftOffers(draw, tier);
  const clubId = daily ? dc.clubId : picked && offers.includes(picked) ? picked : offers[0];
  const level = daily ? dc.difficulty : difficulty;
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

      <form className="ob-form" onSubmit={(e) => { e.preventDefault(); if (valid) onStart(daily
        ? { manager: name, clubId, difficulty: dc.difficulty, seed: dc.seed, daily, perks: [], dailyScenario: dc.scenario.id, dailyDate: dc.date, dailyAttempt: tries + 1 }
        : { manager: name, clubId, difficulty, seed: Math.floor(Math.random() * 2 ** 31), daily, perks: meta.perks }); }}>
        {daily ? (
        <section className="ob-step">
          <h2><span>01</span> Reto del día · {dc.date}</h2>
          <div className="daily-card">
            <span className="kicker">El mismo reto para todos hoy · una temporada</span>
            <h3>{dc.scenario.title}</h3>
            <p>{dc.scenario.brief}</p>
            <p className="daily-goal"><Icon name="trophy" size={14} /> <b>Objetivo:</b> {dc.scenario.goal}</p>
            <p className="muted small">{tries === 0 ? 'Primer intento de hoy: es el que cuenta para comparar.' : `Ya lo has intentado ${tries} ${tries === 1 ? 'vez' : 'veces'} hoy: este intento no cuenta para comparar.`} Dificultad Normal y sin ventajas de legado, igual para todos.</p>
          </div>
          <div className="dossiers dossiers-1">
            <ClubDossier id={dc.clubId} division={profile(dc.clubId).division ?? 1} level={profile(dc.clubId).base} target={clubFinances(dc.clubId).objective} extreme={extremeChallenge(CLUBS, dc.clubId)} budget={clubFinances(dc.clubId).budget * DIFFICULTY[dc.difficulty].budget}
              on pickLabel="Banquillo del reto" onPick={() => {}} />
          </div>
        </section>
        ) : (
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
                <ClubDossier key={id} id={id} division={tier} level={profile(id).base} target={fin.objective} extreme={extremeChallenge(CLUBS, id)} budget={fin.budget * DIFFICULTY[difficulty].budget}
                  on={clubId === id} pickLabel={clubId === id ? 'Banquillo elegido' : `Elegir ${profile(id).short}`} onPick={() => setPicked(id)} />
              );
            })}
          </div>
        </section>
        )}

        <section className="ob-step ob-row">
          <div>
            <h2><span>02</span> Dificultad</h2>
            <div className="seg seg-lg" role="radiogroup" aria-label="Dificultad">
              {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                <button type="button" key={d} role="radio" aria-checked={level === d} disabled={daily && d !== level} className={level === d ? 'on' : ''} onClick={() => setDifficulty(d)}>{DIFFICULTY[d].label}</button>
              ))}
            </div>
            <p className="muted small">{DIFFICULTY[level].desc}</p>
            <label className="check">
              <input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} />
              <span><b>Reto del día</b> · {dc.scenario.title.toLowerCase()}, la misma partida para todos hoy</span>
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
