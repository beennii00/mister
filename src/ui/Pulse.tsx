// «El pulso del club»: el presidente, el capitán y la grada, con su cara y una frase directa.
import type { Career } from '../game/types';
import { BOARD_TRAIT_LABEL, boardTrait } from '../game/data';
import { userClub } from '../game/league';
import { teamMorale } from '../game/common';
import { sackLine } from '../game/jobs';
import { PlayerFace, Portrait, kitOf, type Mood } from './art';

const moodOf = (v: number): Mood | undefined => (v >= 65 ? 'pos' : v < 40 ? 'neg' : undefined);

export function PulseList({ career, compact }: { career: Career; compact?: boolean }) {
  const me = userClub(career);
  const conf = Math.round(career.board.confidence);
  const morale = teamMorale(me.squad);
  const fans = Math.round(career.fans);
  const captain = me.squad.find((p) => p.id === me.captainId);
  const leader = [...me.squad].filter((p) => p.personality === 'lider').sort((a, b) => b.ovr - a.ovr)[0];
  const idol = me.squad.find((p) => p.id === career.idolId);
  const size = compact ? 36 : 56;

  const board = conf >= 70 ? 'Confía plenamente en ti' : conf >= 45 ? 'Te respalda, pero vigila el objetivo' : conf >= sackLine(career) + 10 ? 'Empieza a impacientarse' : 'Ya busca sustituto';
  const room = morale >= 70 ? 'Vestuario unido' : morale >= 55 ? 'Ambiente tranquilo' : morale >= 40 ? 'Hay grietas en el grupo' : 'Vestuario roto';
  const stands = fans >= 75 ? 'La grada empuja' : fans >= 55 ? 'Ambiente de domingo normal' : fans >= 35 ? 'Murmullos en la grada' : 'Pitos y pañuelos';

  return (
    <ul className={`pulse ${compact ? 'pulse-compact' : ''}`}>
      <li className="pulse-card">
        <span className="pulse-face"><Portrait seed={`${me.id}:presidente`} role="presidente" kit={kitOf(me)} mood={moodOf(conf)} size={size} label={`Presidente del ${me.name}`} /></span>
        <span className="pulse-txt">
          <span className="label">El presidente · {conf}</span>
          <b>{board}</b>
          {!compact && <small>{BOARD_TRAIT_LABEL[boardTrait(me.id)]}</small>}
        </span>
      </li>
      <li className="pulse-card">
        <span className="pulse-face">{captain ? <PlayerFace p={captain} club={me} size={size} /> : null}</span>
        <span className="pulse-txt">
          <span className="label">El capitán · {morale}</span>
          <b>{room}</b>
          <small>{captain ? `${captain.name}${leader && leader.id !== captain.id ? ` · líder: ${leader.name}` : ''}` : 'Sin capitán'}</small>
        </span>
      </li>
      <li className="pulse-card">
        <span className="pulse-face"><Portrait seed={`${me.id}:grada`} role="aficionado" kit={kitOf(me)} mood={moodOf(fans)} size={size} label="La grada" /></span>
        <span className="pulse-txt">
          <span className="label">La grada · {fans}</span>
          <b>{stands}</b>
          <small>{idol ? `Ídolo: ${idol.name}` : 'Sin ídolo'}</small>
        </span>
      </li>
    </ul>
  );
}
