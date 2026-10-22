// Resumen del rival: su planteamiento probable frente al tuyo, su sistema y su hombre peligroso.
// Vive aparte de la retransmisión para que la portada y la pizarra no carguen el partido entero.
import type { Approach, Career, Club, Player } from '../game/types';
import { table } from '../game/league';
import { APPROACHES, MATCHUP, autoLineup, lineupPlayers } from '../game/team';

/** Cómo le sienta tu planteamiento al del rival, en palabras (sale de la matriz del motor). */
export function matchupHint(mine: Approach, theirs: Approach): { text: string; tone: 'pos' | 'neg' | 'neu' } {
  const m = MATCHUP[mine]?.[theirs] ?? 1;
  const against = MATCHUP[theirs]?.[mine] ?? 1;
  if (m > 1) return { text: `${APPROACHES[mine].label} castiga a un rival ${APPROACHES[theirs].label.toLowerCase()}`, tone: 'pos' };
  if (m < 1) return { text: `${APPROACHES[mine].label} se atasca contra un rival ${APPROACHES[theirs].label.toLowerCase()}`, tone: 'neg' };
  if (against > 1) return { text: `Un rival ${APPROACHES[theirs].label.toLowerCase()} te castiga si juegas ${APPROACHES[mine].label.toLowerCase()}`, tone: 'neg' };
  return { text: 'Sin ventaja táctica clara: decidirá la calidad', tone: 'neu' };
}

const TACTIC_PILL = { pos: '▲ Ventaja táctica', neu: '═ Duelo igualado', neg: '▼ Desventaja táctica' } as const;

/** El rival en una línea (estilo, sistema y su hombre peligroso) y el encaje de tu plan en una píldora. */
export function RivalBrief({ mine, opp }: { mine: Approach; opp: Club }) {
  const hint = matchupHint(mine, opp.style);
  const danger = dangerMan(opp);
  return (
    <div className="rival-brief">
      <span className={`tac-pill tac-${hint.tone}`} title={hint.text}>{TACTIC_PILL[hint.tone]}</span>
      <p className="rival-line">
        Rival: {APPROACHES[opp.style].label} · {opp.formation}
        {danger && <><span className="rival-sep" aria-hidden="true">|</span><span title={`Su jugador más peligroso: ${danger.name}`}>★ {danger.name.split(' ').slice(-1)[0]} ({danger.pos}, {danger.ovr})</span></>}
      </p>
    </div>
  );
}

/** Racha de un club en su propia liga (los rivales europeos no tienen). */
export function formOf(career: Career, id: string) {
  const cl = career.clubs.find((x) => x.id === id);
  return cl ? table(career, cl.division).find((r) => r.clubId === id)?.form ?? [] : [];
}

/** El jugador más peligroso del once probable del rival. */
export function dangerMan(opp: Club): Player | undefined {
  return lineupPlayers(opp.squad, autoLineup(opp.squad, opp.formation)).filter((p): p is Player => !!p).sort((a, b) => b.ovr - a.ovr)[0];
}
