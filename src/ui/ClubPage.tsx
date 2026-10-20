// El club por dentro: el pulso, una acción de despacho por vuelta y el estadio con sus obras.
import type { Career, ProjectKind } from '../game/types';
import { userClub } from '../game/league';
import { fmtMoney } from '../game/common';
import { LEVEL_NAME, OFFICE, PROJECTS, hasFacility, officeAction, officeBlocker, officeReady, projectBlocker, startProject, type OfficeKind } from '../game/club';
import type { Act } from '../App';
import { PulseList } from './Pulse';
import { Stadium } from './art';
import { Icon } from './kit';

const KINDS: ProjectKind[] = ['ampliacion', 'animacion', 'palcos', 'residencia', 'rendimiento'];
const OFFICE_KINDS: OfficeKind[] = ['capitanes', 'dia_club', 'margen'];

/** «Jornada 7» o «Jornada 2 de la próxima temporada». */
const whenMd = (c: Career, abs: number) => `jornada ${abs % 100}${Math.floor(abs / 100) > c.season ? ' de la próxima temporada' : ''}`;

export function ClubPage({ career, act }: { career: Career; act: Act }) {
  const me = userClub(career);
  const f = career.facilities;
  const works = f.project;

  return (
    <div className="club-page">
      <section className="panel club-pulse" aria-labelledby="club-pulse">
        <h3 id="club-pulse" className="pt-col-head">El pulso del club</h3>
        <PulseList career={career} />
      </section>

      <section className="panel club-office" aria-labelledby="club-office">
        <h3 id="club-office" className="pt-col-head">Despacho {!officeReady(career) && <span className="muted small">Próxima: {whenMd(career, career.officeNext)}</span>}</h3>
        <ul className="office-list">
          {OFFICE_KINDS.map((k) => {
            const blocker = officeBlocker(career, k);
            return (
              <li key={k}>
                <span><b>{OFFICE[k].label}</b><small>{OFFICE[k].effect(career)}</small></span>
                <button className="btn btn-ghost btn-sm" disabled={!!blocker} title={blocker ?? ''} onClick={() => act((c) => officeAction(c, k))}>Hacerlo</button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="panel club-stadium" aria-labelledby="club-stadium">
        <h3 id="club-stadium" className="pt-col-head">Estadio y ciudad deportiva</h3>
        <Stadium club={me} level={f.level} className="club-stadium-art" />
        <p className="stadium-line"><b>{me.stadium}</b> · {LEVEL_NAME[f.level]}</p>
        {works && <p className="stadium-works"><Icon name="bolt" size={13} /> En obras: {PROJECTS[works.kind].label(career).toLowerCase()} · lista en la {whenMd(career, works.doneAt)}</p>}
        <ul className="project-list">
          {KINDS.map((k) => {
            const def = PROJECTS[k];
            const done = k === 'ampliacion' ? f.level >= 3 : hasFacility(career, k);
            const blocker = projectBlocker(career, k);
            return (
              <li key={k} className={done ? 'done' : ''}>
                <span><b>{def.label(career)}</b><small>{def.effect}</small></span>
                {done ? <span className="tag tag-pos">Hecho</span> : (
                  <button className="btn btn-ghost btn-sm" disabled={!!blocker} title={blocker ?? ''} onClick={() => act((c) => startProject(c, k))}>
                    {fmtMoney(def.cost(career))} · {def.days} j.
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
