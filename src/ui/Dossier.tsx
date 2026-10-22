// Dossier de un club: lo esencial para decidir si te sientas en su banquillo.
import type { Division } from '../game/types';
import { BOARD_TRAIT_LABEL, DIVISION_TITLE, boardTrait, clubFinances, profile } from '../game/data';
import { fmtMoney } from '../game/common';
import { objectiveLabel } from '../game/league';
import { Crest, Icon } from './kit';
import { Portrait, Shirt, kitOf } from './art';

// Los clásicos tienen su historia larga para la prensa; en el dossier, dos líneas
const PITCH: Record<string, string> = {
  montalban: 'Catorce ligas y una década sin ganar ninguna. Aquí no basta con competir.',
  puertoclaro: 'Club obrero con la mejor academia del país. Vende talento para sobrevivir.',
  sierranegra: 'Recién ascendido, con deudas y un vestuario de supervivientes. Cada punto vale oro.',
  salinas: 'Doce años en Segunda y una grada que no se rinde. La junta quiere volver a Primera ya.',
};

export function ClubDossier({ id, division, level, target, budget, note, extreme, on, pickLabel, onPick }: {
  id: string; division: Division; level: number; target: number; budget: number; note?: string; extreme?: boolean;
  on?: boolean; pickLabel: string; onPick: () => void;
}) {
  const c = profile(id);
  return (
    // Toda la ficha selecciona solo en el arranque (on definido); aceptar un banquillo exige pulsar el botón
    <article className={`dossier ${on ? 'on' : ''}`} onClick={on === undefined ? undefined : onPick} style={{ ['--club-a' as string]: c.colors[0], ['--club-b' as string]: c.colors[1] }}>
      <div className="dossier-head">
        <Crest club={c} size={64} />
        <Shirt club={c} size={40} />
        <span className="nego-art"><Portrait seed={`${c.id}:presidente`} role="presidente" kit={kitOf(c)} size={44} label={`Presidente del ${c.name}`} /></span>
        <span className={`cc-diff cc-d${division}`}>{DIVISION_TITLE[division]}</span>
      </div>
      <div>
        <h3 className="dossier-name">{c.name}</h3>
        <span className="dossier-demand">Exige: <b>{objectiveLabel(target, division)}</b></span>
        {note && <span className="dossier-note">{note}</span>}
        {extreme && <span className="dossier-extreme"><Icon name="alert" size={13} /><span><b>Reto extremo:</b> uno de los dos clubes más débiles de Tercera. Acabar en los dos últimos puestos cuesta el banquillo (el primer año decide la junta).</span></span>}
      </div>
      <p className="dossier-story">{PITCH[id] ?? clubFinances(id).story}</p>
      <p className="dossier-trait"><Icon name="user" size={13} /> {BOARD_TRAIT_LABEL[boardTrait(id)]}</p>
      <dl className="cc-stats">
        <div><dt>Nivel del once</dt><dd>{level}</dd></div>
        <div><dt>Presupuesto</dt><dd>{fmtMoney(budget)}</dd></div>
      </dl>
      <button type="button" className={`btn ${on ? 'btn-primary' : 'btn-ghost'} dossier-pick`} aria-pressed={on} onClick={(e) => { e.stopPropagation(); onPick(); }}>
        {on ? <><Icon name="check" size={15} /> {pickLabel}</> : pickLabel}
      </button>
    </article>
  );
}
